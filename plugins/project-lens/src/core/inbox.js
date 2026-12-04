// 受信箱（HTML から Claude Code への依頼）のデータ操作。すべて不変更新の純関数。now は ISO 日時の文字列（呼び出し側が渡す）。
// 依頼: { id, at, projectId, status, thread: [{ role: "user"|"claude", at, text }], proposal, result, taskId? }。taskId はプロジェクト候補の依頼（submitProjectSuggestion）だけが持つ。状態の遷移は下の表のとおりで、合わない遷移は例外にする。
export const MAX_REQUESTS = 20;
export const MAX_TEXT = 4000;
export const WATCH_FRESH_MS = 90000;
/** 見ている印が、未来の時刻でも許す幅（時計のずれ） */
const WATCH_CLOCK_SKEW_MS = 5 * 60 * 1000;

const FINISHED = ["applied", "rejected", "failed"];
const emptyInbox = (d) => d.inbox ?? { watching: null, requests: [] };
const requestsOf = (d) => emptyInbox(d).requests;
const withInbox = (d, patch) => ({ ...d, inbox: { watching: null, ...emptyInbox(d), ...patch } });

export const getRequest = (data, id) => requestsOf(data).find((r) => r.id === id);

/** 20 件を超えたら、完了（applied・rejected・failed）の古いものから消す。処理中は消さない */
export function pruneRequests(requests) {
  let over = requests.length - MAX_REQUESTS;
  if (over <= 0) return requests;
  const drop = new Set();
  for (const r of requests) {
    if (over <= 0) break;
    if (FINISHED.includes(r.status)) { drop.add(r.id); over--; }
  }
  return requests.filter((r) => !drop.has(r.id));
}

function checkText(text, label) {
  const t = String(text ?? "").trim();
  if (!t) throw new Error(`${label}を入力してください`);
  if (t.length > MAX_TEXT) throw new Error(`${label}は ${MAX_TEXT} 文字までにしてください`);
  return t;
}

const pushThread = (r, role, at, text) => [...r.thread, { role, at, text }];

/** id の依頼を、許された状態からだけ変える。fn(依頼) が新しい依頼を返す */
function transition(data, id, from, to, fn) {
  const r = getRequest(data, id);
  if (!r) throw new Error(`依頼 ${id} がありません`);
  if (!from.includes(r.status)) throw new Error(`依頼 ${id} は ${r.status} なので、${to} にできません`);
  const next = { ...fn(r), status: to };
  return withInbox(data, { requests: requestsOf(data).map((x) => (x.id === id ? next : x)) });
}

/** 依頼を足す（状態 pending）。履歴は 20 件まで */
export function submitRequest(data, { text, projectId = null, now, working = false, taskId }) {
  const t = checkText(text, "依頼");
  if (projectId != null && !data.projects.some((p) => p.id === projectId)) throw new Error(`プロジェクト ${projectId} がありません`);
  const reqs = requestsOf(data);
  const n = reqs.reduce((m, r) => Math.max(m, Number(/^R(\d+)$/.exec(r.id)?.[1] ?? 0)), 0) + 1;
  const r = { id: `R${n}`, at: now, projectId, status: working ? "working" : "pending", thread: [{ role: "user", at: now, text: t }], proposal: null, result: null, ...(working ? { claimedAt: now } : {}), ...(taskId ? { taskId } : {}) };
  return withInbox(data, { requests: pruneRequests([...reqs, r]) });
}

/** プロジェクトなしで追加したタスクの、プロジェクト候補の依頼を積む（件名とプロジェクトの一覧を文章に入れる）。プロジェクトのあるタスクは例外 */
export function submitProjectSuggestion(data, taskId, now) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error(`タスク ${taskId} がありません`);
  if (t.projectId != null) throw new Error(`タスク ${taskId} には、すでにプロジェクトがあります`);
  const list = data.projects.map((p) => `${p.id}（${p.name}）`).join("、") || "（なし）";
  const text = `プロジェクト候補の提案: ${taskId}「${t.title}」をプロジェクトなしで追加しました。合うプロジェクトを、理由つきで提案してください。\nプロジェクト: ${list}`;
  return submitRequest(data, { text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text, now, taskId });
}

const SUGGEST_WAITING = ["pending", "working", "question", "proposed"];
/** 候補の提案を待っているタスクの ID（候補の依頼が終わっていない、プロジェクトなしのタスク）。承認・却下・失敗・手動の付与・削除で外れる */
export function suggestionWaitingIds(data) {
  const open = new Set((data.tasks ?? []).filter((t) => t.projectId == null).map((t) => t.id));
  return new Set(requestsOf(data).filter((r) => r.taskId && open.has(r.taskId) && SUGGEST_WAITING.includes(r.status)).map((r) => r.taskId));
}

export const claimRequest = (data, id, now) => transition(data, id, ["pending"], "working", (r) => ({ ...r, claimedAt: now }));

export const askQuestion = (data, id, text, now) =>
  transition(data, id, ["working"], "question", (r) => ({ ...r, thread: pushThread(r, "claude", now, checkText(text, "質問")) }));

/** 利用者の返信（聞き返しへの答え、提案への修正の依頼）。提案は消えて、pending に戻る */
export const replyToRequest = (data, id, text, now) =>
  transition(data, id, ["question", "proposed", "failed"], "pending", (r) => ({ ...r, thread: pushThread(r, "user", now, checkText(text, "返信")), proposal: null }));

export const setProposal = (data, id, proposal, now) =>
  transition(data, id, ["working", "proposed"], "proposed", (r) => ({ ...r, thread: pushThread(r, "claude", now, checkText(proposal.summary || "提案を作りました", "提案の要約")), proposal }));

export const rejectRequest = (data, id, now) =>
  transition(data, id, ["pending", "working", "question", "proposed"], "rejected", (r) => ({ ...r, result: { at: now, by: null, summary: "却下" } }));

/** 反映済みにする。proposed のときだけ（二重適用の防止）。by: "html" | "claude" */
export const markApplied = (data, id, { by, summary, now }) =>
  transition(data, id, ["proposed"], "applied", (r) => ({ ...r, result: { at: now, by, summary } }));

export const markFailed = (data, id, message, now) =>
  transition(data, id, ["pending", "working", "question", "proposed"], "failed", (r) => ({ ...r, thread: pushThread(r, "claude", now, checkText(message, "理由")), proposal: null }));

/** 失敗した依頼を、もう一度提案してもらう（pending に戻す） */
export const retryRequest = (data, id, now) =>
  transition(data, id, ["failed"], "pending", (r) => ({ ...r, thread: pushThread(r, "user", now, "もう一度提案してください"), proposal: null }));

export const touchWatching = (data, now) => withInbox(data, { watching: { at: now } });

/** Claude Code が見ているか（印が WATCH_FRESH_MS 以内） */
export function isWatching(data, nowMs) {
  const at = Date.parse(emptyInbox(data).watching?.at ?? "");
  const age = nowMs - at;
  return Number.isFinite(at) && age <= WATCH_FRESH_MS && age >= -WATCH_CLOCK_SKEW_MS; // 未来の印（時計のずれ・書き間違い）は、少しのずれまでしか許さない。許すと、いつまでも「見ています」になる
}
