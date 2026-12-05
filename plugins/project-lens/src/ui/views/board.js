// 「ボード」画面（カンバン）: 状態の 4 つの列（To Do・In Progress・Waiting・Done）にタスクのカードを並べる。Cancelled と、完了・中止したプロジェクトのタスクは出さない。
// カードを別の列へドラッグすると状態が変わる（落とし先の判定は dnd.js の planStatusAt、変更は app.js の changeStatus＝状態の欄と同じ）。
import { esc, fmtMD, NO_PROJECT } from "../common.js";
import { askHtml } from "./project.js";
import { checklistCount } from "../../core/checklist.js";
import { isImportantMark, isTaskLocked } from "../../core/schema.js";

export const BOARD_COLS = ["To Do", "In Progress", "Waiting", "Done"];

/** カード 1 枚。待ち先の入力・Done の確認（pendingWait・pendingDone）が出ていれば、カードの下に出す */
function cardHtml(data, t, opts) {
  const p = data.projects.find((x) => x.id === t.projectId) ?? NO_PROJECT;
  const { total, done } = checklistCount(t);
  const meta = [t.due ? `期限 ${fmtMD(t.due)}` : "", total ? `チェック ${done}/${total}` : "", t.status === "Waiting" && t.waitingOn?.party ? `待ち: ${esc(t.waitingOn.party)}` : ""].filter(Boolean).join("　");
  return `<div class="kc" draggable="true" data-bcard="${esc(t.id)}"><div class="m">${esc(p.name)}</div><div class="t">${esc(t.title)}${isImportantMark(t) ? ` <span class="pill kimp">重要</span>` : ""}</div>${meta ? `<div class="m">${meta}</div>` : ""}</div>${askHtml(t, opts)}`;
}

/**
 * @param opts.pendingWait  待ち先の入力を出すタスクの ID（Waiting の列へ落としたとき）
 * @param opts.pendingDone  Done・未来の予定の枠の確認 { id, status, stage, open, future, n }（状態の欄と同じ）
 */
export function renderBoard(data, opts = {}) {
  const cols = BOARD_COLS.map((st) => {
    const ts = data.tasks.filter((t) => t.status === st && !isTaskLocked(data, t)); // 完了・中止したプロジェクトのタスクは出さない
    return `<div class="colb" data-bcol="${esc(st)}"><h3>${esc(st)}<span class="cnt">${ts.length}</span></h3>${ts.map((t) => cardHtml(data, t, opts)).join("")}</div>`;
  });
  return `<section class="panel"><p class="note">カードをドラッグして、状態を変えます。Cancelled のタスクは出しません。</p><div class="board">${cols.join("")}</div></section>`;
}
