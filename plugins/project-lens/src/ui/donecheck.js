// タスクを Done・Cancelled にするとき、確認が要るものを調べる（データは変えない）。changeStatus と、チェックの変更（onChange）が使う。
import { futurePlanned } from "../core/sessions.js";
import { checklistOf, checklistCount } from "../core/checklist.js";
import { isClosed } from "../core/schema.js";

/**
 * open: Done にするとき、未チェックの項目の文言（Cancelled など他の状態では空）
 * future: Done・Cancelled にすると解除される、未来の予定枠の ID
 */
export function planDone(data, id, status, now) {
  const t = data.tasks.find((x) => x.id === id);
  const open = status === "Done" ? checklistOf(t).filter((c) => !c.done).map((c) => c.text) : [];
  const future = status === "Done" || status === "Cancelled" ? futurePlanned(data, id, now) : [];
  return { open, future };
}

/** チェックの変更（before → after）で、未チェックが 1 件以上から 0 件になり、「Done にしますか？」を出すか。完了したタスク・項目 0 件・「続ける」を選んだタスク（kept にある id）では出さない */
export const lastCheckAsk = (before, after, kept) =>
  !isClosed(after) && checklistOf(after).length > 0 && checklistCount(before).open > 0 && checklistCount(after).open === 0 && !kept.has(after.id);
