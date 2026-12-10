// 優先順位・会議の操作（純関数、不変更新）
import { toMin, diffDays, isDate, isTime } from "./dates.js";
import { assignMeetingProjects } from "./rules.js";
import { isClosed, isTaskInactive } from "./schema.js";
import { checklistCount } from "./checklist.js";

/** 前のタスクの ID → それを前のタスクとするタスクの配列（全タスクで 1 回だけ作る。タスクごとに作り直すと、タスク数の 2 乗の時間がかかる） */
function successorsOf(tasks) {
  const next = new Map();
  for (const t of tasks) for (const p of t.predecessors ?? []) { if (!next.has(p)) next.set(p, []); next.get(p).push(t); }
  return next;
}

/** このタスクを（推移的に）前のタスクとする未完了タスクの数。循環でも終了する。next は successorsOf の結果 */
function openDownstream(next, id) {
  const seen = new Set([id]);
  const stack = [id];
  let n = 0;
  while (stack.length) {
    for (const t of next.get(stack.pop()) ?? []) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      stack.push(t.id);
      if (!isClosed(t)) n++;
    }
  }
  return n;
}

/**
 * 優先順位（右の列とスケジュールの候補の並び順）。対象は Done 以外。前のタスクが未完了（data.tasks にあって完了していない）のものも含め、理由の先頭に「前のタスク待ち」を入れる（点数は変えない）。
 * 点数 = 期限超過 100 + 期限点 × 倍率
 *   期限点 = 残り 30 日以内なら (30−残り日数)×1.5（超過した分も加算）、それより先は 0
 *   倍率   = 1 + min(未チェックの項目数, 10)/10（Waiting は 1）
 * 次のタスクの数は、点数には使わず、理由の表示だけに残す。Waiting の催促は、回答予定日を過ぎたときだけ +40（理由にも出す）。
 */
export function rankTasks(data, today) {
  const byId = new Map(data.tasks.map((t) => [t.id, t]));
  const next = successorsOf(data.tasks);
  const out = [];
  for (const t of data.tasks) {
    if (isClosed(t) || isTaskInactive(data, t)) continue;
    const left = diffDays(t.due, today);
    const reasons = [];
    let score = 0;
    if (left < 0) { score += 100; reasons.push(`期限超過 ${-left}日`); }
    const waiting = t.status === "Waiting";
    const mult = waiting ? 1 : 1 + Math.min(checklistCount(t).open, 10) / 10;
    score += (left <= 30 ? (30 - left) * 1.5 : 0) * mult;
    if (left >= 0 && left <= 30) reasons.push(left === 0 ? "期限は今日" : `期限まで ${left}日`);
    const blocked = openDownstream(next, t.id);
    if (blocked) reasons.push(`次のタスク ${blocked} 件を止めている`);
    let action = "work";
    if (waiting) {
      action = "chase";
      const w = t.waitingOn;
      const lapsed = isDate(w?.expected) && w.expected < today; // 回答予定日を過ぎている
      reasons.unshift(w ? `${w.party} への${left < 0 || lapsed ? "催促" : "確認"}${isDate(w.since) ? `（回答待ち ${diffDays(today, w.since)}日）` : ""}` : "待ち先が未設定");
      if (lapsed) { score += 40; reasons.push(`回答予定日を過ぎています（${diffDays(today, w.expected)}日）`); }
    }
    if ((t.predecessors ?? []).some((p) => byId.has(p) && !isClosed(byId.get(p)))) reasons.unshift("前のタスク待ち");
    out.push({ taskId: t.id, score, reasons, action, due: t.due });
  }
  return out.sort((a, b) => b.score - a.score || (a.due < b.due ? -1 : a.due > b.due ? 1 : a.taskId < b.taskId ? -1 : 1));
}

// ---- 会議の操作 ----
const maxMeetingNo = (events) => events.reduce((m, e) => Math.max(m, +(/^m(\d+)$/.exec(e.id)?.[1] ?? 0)), 0);
const nextMeetingId = (events) => `m${maxMeetingNo(events) + 1}`;

function assertTimes(m) {
  if (!isDate(m.date) || !isTime(m.start) || !isTime(m.end)) throw new Error("日付または時刻の形式が不正です");
  if (toMin(m.end) <= toMin(m.start)) throw new Error("終了は開始より後にしてください");
}

export function addMeeting(data, m) {
  assertTimes(m);
  const id = nextMeetingId(data.events);
  const e = { id, date: m.date, start: m.start, end: m.end, title: (m.title ?? "").trim() || "会議", source: "manual", skip: !!m.skip, externalId: null, confirmed: false, projectId: null };
  if (m.projectId) {
    if (!data.projects.some((p) => p.id === m.projectId)) throw new Error(`プロジェクト ${m.projectId} がありません`);
    e.projectId = m.projectId;
    e.projectBy = "manual";
  }
  return { data: assignMeetingProjects({ ...data, events: [...data.events, e] }), id };
}

export function updateMeeting(data, id, patch) {
  const cur = data.events.find((e) => e.id === id);
  if (!cur) throw new Error(`会議 ${id} がありません`);
  const common = ["skip", "projectId", "confirmed"];
  const allowed = cur.source === "manual" ? ["title", "date", "start", "end", ...common] : common;
  for (const k of Object.keys(patch)) {
    if (!allowed.includes(k) && patch[k] !== cur[k]) throw new Error(`この会議は ${k} を変更できません（予定表から取得した会議は「参加しない」のみ）`);
  }
  const next = { ...cur, ...Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k) && k !== "projectId")) };
  if (cur.source === "manual") { assertTimes(next); next.title = (next.title ?? "").trim() || "会議"; }
  // 日時が変わったら、確認済みは外す(別の時間の会議を、確認したことにしない)。confirmed を明示したときは、その値に従う
  if (!("confirmed" in patch) && cur.confirmed === true && (next.date !== cur.date || next.start !== cur.start || next.end !== cur.end)) { next.confirmed = false; delete next.actual; }
  if ("projectId" in patch) {
    if (patch.projectId === "" || patch.projectId == null) { delete next.projectBy; next.projectId = null; }
    else {
      if (!data.projects.some((p) => p.id === patch.projectId)) throw new Error(`プロジェクト ${patch.projectId} がありません`);
      next.projectId = patch.projectId;
      next.projectBy = "manual";
    }
  }
  const out = { ...data, events: data.events.map((e) => (e.id === id ? next : e)) };
  return assignMeetingProjects(out); // 件名が変わったときも、規則で付けたものを付け直す(手動は変わらない)
}

export const meetingPast = (m, now) => m.date < now.date || (m.date === now.date && m.end <= now.time);

/** 会議の状態: 参加しない=skipped / 確認済み=actual / 過ぎて未確認=unconfirmed / それ以外=planned */
export function meetingKind(m, now) {
  if (m.skip) return "skipped";
  if (m.confirmed === true) return "actual";
  return meetingPast(m, now) ? "unconfirmed" : "planned";
}

/** 会議の実際の時間。実績が無ければ予定の時間（confirmed のみ = 予定どおり） */
export const meetingActualSpan = (m) => m.actual ?? { start: m.start, end: m.end };

/** 会議の実績の時間を書く（confirmed も true になる）。参加しない会議と、始まっていない会議は書けない。実績の開始が今より後でも書けない */
export function setMeetingActual(data, id, { start, end }, now) {
  const cur = data.events.find((e) => e.id === id);
  if (!cur) throw new Error(`会議 ${id} がありません`);
  if (cur.skip) throw new Error("参加しない会議は実績にできません");
  if (cur.date > now.date || (cur.date === now.date && cur.start > now.time)) throw new Error("未来の会議は実績にできません");
  assertTimes({ date: cur.date, start, end });
  if (cur.date === now.date && start > now.time) throw new Error("まだ始まっていない時間には実績を入れられません");
  return { ...data, events: data.events.map((e) => (e.id === id ? { ...e, confirmed: true, actual: { start, end } } : e)) };
}

/** 会議の実績を消す（actual を外し、confirmed を false に戻す） */
export function clearMeetingActual(data, id) {
  if (!data.events.some((e) => e.id === id)) throw new Error(`会議 ${id} がありません`);
  return { ...data, events: data.events.map((e) => { if (e.id !== id) return e; const { actual, ...rest } = e; return { ...rest, confirmed: false }; }) };
}

export function deleteMeeting(data, id) {
  const cur = data.events.find((e) => e.id === id);
  if (!cur) throw new Error(`会議 ${id} がありません`);
  if (cur.source !== "manual") throw new Error("予定表から取得した会議は削除できません（「参加しない」にしてください）");
  return { ...data, events: data.events.filter((e) => e.id !== id) };
}

/** 取得結果で、range 内の MCP 由来の会議だけを追加・更新・削除する。手入力の会議と、取得に無いだけの「参加しない」の会議は保つ。excludedIds は、取り込みの対象外になった externalId（その会議は消す） */
export function syncMcpEvents(data, fetched, range, excludedIds = new Set(), keepIds = new Set()) {
  const inRange = (d) => d >= range.start && d <= range.end;
  fetched = fetched.filter((f, k) => fetched.findIndex((x) => x.externalId === f.externalId) === k); // 同じ externalId は 1 件
  let seq = maxMeetingNo(data.events); // 消えた会議の ID を使い回さない
  const seen = new Set(fetched.map((f) => f.externalId));
  const existing = new Map(data.events.filter((e) => e.source === "mcp").map((e) => [e.externalId, e]));
  // keepIds: 取得に含まれていたが、形が不正で取り込めなかった予定の externalId（取り込み済みの会議は、変えずに残す）
  const kept = data.events.filter((e) => e.source !== "mcp" || keepIds.has(e.externalId) || (e.skip === true && !excludedIds.has(e.externalId)) || seen.has(e.externalId) || !inRange(e.date)); // 「参加しない」の印は、取得に無いだけなら消さない(対象外になった会議は消える)
  const events = kept.map((e) => {
    const f = e.source === "mcp" ? fetched.find((x) => x.externalId === e.externalId) : null;
    if (!f) return e;
    const moved = f.date !== e.date || f.start !== e.start || f.end !== e.end;
    const out = { ...e, title: f.title, date: f.date, start: f.start, end: f.end };
    if (moved && e.confirmed) { out.confirmed = false; delete out.actual; } // 日時が変わったら、確認済みと実績は外す
    return out;
  });
  for (const f of fetched) {
    if (existing.has(f.externalId)) continue;
    events.push({ id: `m${++seq}`, date: f.date, start: f.start, end: f.end, title: f.title, source: "mcp", skip: false, externalId: f.externalId });
  }
  return { ...data, events };
}
