// 催促の文面の下書き（Claude Code が作り、催促の欄に出す）。すべて不変更新の純関数。送信はしない。
// 下書きは data.chaseDrafts[taskId] = { party, since, expected, text, at }（個人ファイルに入る）。
// 待ち先・待ち始め・回答予定日のどれかが変わったら（「催促した」「待ち先・予定日を直す」）、その下書きは古いので出さない。
import { chaseTasks } from "./week.js";

export const MAX_DRAFT_TEXT = 2000;
const MAX_PER_ROUND = 5;

const keyOf = (w) => ({ party: String(w?.party ?? ""), since: w?.since ?? null, expected: w?.expected ?? null });
const sameKey = (d, k) => d.party === k.party && d.since === k.since && (d.expected ?? null) === k.expected;

/** そのタスクの、いまの待ち先・待ち始め・回答予定日に合う下書きの文面。無い・古いときは null */
export function chaseDraftOf(data, task) {
  const d = data.chaseDrafts?.[task.id];
  return d && typeof d.text === "string" && d.text && sameKey(d, keyOf(task.waitingOn)) ? d.text : null;
}

/** 催促の対象のうち、下書きがまだ無い（古い）もの。1 回に最大 5 件（予定日を過ぎた日数の多い順） */
export function chaseNeedingDraft(data, today) {
  return chaseTasks(data, today).filter((r) => !chaseDraftOf(data, r.task)).slice(0, MAX_PER_ROUND);
}

/** 下書きを保存する。催促の対象でないタスク・空・長すぎる文面は例外。いまの催促の対象でなくなった下書きは、ここで捨てる */
export function setChaseDraft(data, taskId, text, now, today) {
  const rows = chaseTasks(data, today);
  const r = rows.find((x) => x.task.id === taskId);
  if (!r) throw new Error(`タスク ${taskId} は、催促の対象ではありません`);
  const t = String(text ?? "").trim();
  if (!t) throw new Error("下書きの文面がありません");
  if (t.length > MAX_DRAFT_TEXT) throw new Error(`下書きは ${MAX_DRAFT_TEXT} 文字までにしてください`);
  const live = new Set(rows.map((x) => x.task.id));
  const kept = Object.fromEntries(Object.entries(data.chaseDrafts ?? {}).filter(([id]) => live.has(id) && id !== taskId));
  return { ...data, chaseDrafts: { ...kept, [taskId]: { ...keyOf(r.task.waitingOn), text: t, at: now } } };
}
