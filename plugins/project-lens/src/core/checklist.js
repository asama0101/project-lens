// タスクのチェックリスト（task.checklist = [{ id, text, done }]）の読み取り用の小さな道具。純関数。
// checklist がないタスクは「チェックリストなし」として扱う。

/** タスクの項目の一覧（なければ空の配列） */
export const checklistOf = (t) => t.checklist ?? [];

/** 全体・済み・未チェックの件数 */
export function checklistCount(t) {
  const items = checklistOf(t);
  const done = items.filter((x) => x.done).length;
  return { total: items.length, done, open: items.length - done };
}

/** 未チェックの項目が 0 件（項目が無いタスクも true） */
export const allChecked = (t) => checklistCount(t).open === 0;

/** 実績の入力欄を開いた時点の、チェック済みの項目の ID と、未チェックの件数 */
export const checkBase = (t) => ({ done: checklistOf(t).filter((x) => x.done).map((x) => x.id), open: checklistCount(t).open });

/** 実績を保存できないときの理由（できるなら null）。開いた時点で未チェックがあるなら、開いてから新たに 1 つ以上チェックしていること（未チェックを削除して、今は 0 件なら不要） */
export function actualGate(t, base) {
  if (allChecked(t) || base.open === 0 || checklistOf(t).some((x) => x.done && !base.done.includes(x.id))) return null;
  return "チェックリストの項目を、1 つ以上チェックしてから保存してください";
}

/** 次の項目 ID。既存の c<数字> の最大番号 + 1（なければ c1） */
export function nextChecklistId(items) {
  const max = items.reduce((m, x) => Math.max(m, +(/^c(\d+)$/.exec(x.id)?.[1] ?? 0)), 0);
  return `c${max + 1}`;
}
