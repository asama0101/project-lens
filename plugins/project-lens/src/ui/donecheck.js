// タスクを Done・Cancelled にするとき、確認が要るものを調べる（データは変えない）。changeStatus と、チェックの変更（onChange）と、プロジェクトの完了・中止の確認（queueClose）が使う。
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

const CLOSE_ASK_STATUS = ["計画中", "進行中", "保留"];

/** プロジェクトの完了・中止の確認の行き先。状態が計画中・進行中・保留で、タスクが 1 件以上あり、全部 Done・Cancelled なら、Done が 1 件でもあれば「完了」、なければ「中止」。対象でなければ null（確認を捨てる判定にも使う） */
export function projectCloseTo(data, pid) {
  const p = data.projects.find((x) => x.id === pid), ts = data.tasks.filter((t) => t.projectId === pid);
  if (!p || !CLOSE_ASK_STATUS.includes(p.status) || !ts.length || ts.some((t) => !isClosed(t))) return null;
  return ts.some((t) => t.status === "Done") ? "完了" : "中止";
}

/** 画面でタスクの状態を変えたとき（before → after）、未完了が 1 件以上から 0 件になったプロジェクトの確認。並びは data.projects の順。
 *  定例の次回が作られた・一括で飛ばされたタスクが残るなど、after に未完了があるプロジェクトは出ない */
export const projectCloseAsks = (before, after) =>
  after.projects
    .filter((p) => before.projects.some((b) => b.id === p.id) && before.tasks.some((t) => t.projectId === p.id && !isClosed(t)))
    .map((p) => ({ projectId: p.id, to: projectCloseTo(after, p.id) }))
    .filter((a) => a.to);
