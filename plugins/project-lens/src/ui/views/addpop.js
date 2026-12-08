// 「＋ 追加」の窓（<dialog id="addpop">）の中身。<dialog> 自身は index.html にあり、ここは中身だけを返す。
// 窓の中の知らせ（失敗: data-ap-alert、成功: data-ap-status）は、窓の中に出す（窓が開いている間、トーストは窓の下に隠れる）。
import { esc, dateInputHtml, projectChoices, openProjects } from "../common.js";
import { isDate, addDays } from "../../core/dates.js";

const notes = `<p role="alert" data-ap-alert hidden></p><p role="status" data-ap-status hidden></p>`;

/** タスク追加の窓。data: 共有データ、draft: 打ちかけの入力（無ければ空）、today: 今日（YYYY-MM-DD）。状態は To Do で固定、作業枠は作らない */
export function taskDialogHtml(data, draft, today) {
  const choices = projectChoices(data, null), cur = choices.some(([v]) => v === draft.projectId) ? draft.projectId : ""; // 完了したプロジェクトは出さない。下書きの値が閉じていれば、プロジェクトなし
  const projOpts = choices.map(([v, l]) => `<option value="${esc(v)}"${cur === v ? " selected" : ""}>${esc(l)}</option>`).join("");
  return `<h2 id="addpop-title">タスク追加</h2>${notes}
<label>件名<input class="in" data-ap="title" data-enter="aptask" value="${esc(draft.title ?? "")}" placeholder="例: 見積書の作成"></label>
<label>プロジェクト<select class="in" data-ap="projectId" aria-label="タスクのプロジェクト">${projOpts}</select></label>
<label>開始日${dateInputHtml({ value: draft.start ?? today, attrs: 'data-ap="start"', label: "開始日" })}</label>
<label>期限${dateInputHtml({ value: draft.due ?? "", attrs: 'data-ap="due"', label: "期限" })}</label>
<p class="note">作業枠は作りません。今日の作業にするときは、追加したあと「今日へ」を押します。</p>
<div class="ap-btns"><button class="btn primary" data-ap-submit="close">追加</button><button class="btn" data-ap-submit="more">追加して続ける</button><button class="btn" data-ap-cancel>キャンセル</button></div>`;
}

/** タスク追加の入力（欄の値）の検査。誤りは { field, error }（field は data-ap の名前）、なければ null。日付の形は、保存の側が見ないので、ここで見る */
export function taskAddError(data, f) {
  if (!f.title.trim()) return { field: "title", error: "件名が空です" };
  const start = f.start.trim(), due = f.due.trim();
  for (const [field, label, v] of [["start", "開始日", start], ["due", "期限", due]]) {
    if (!v) return { field, error: `${label}が空です` };
    if (!isDate(v)) return { field, error: `${label}の形が正しくありません（2026-10-20 の形）` };
  }
  if (due < start) return { field: "due", error: "期限が開始日より前です" };
  if (f.projectId && !openProjects(data).some((p) => p.id === f.projectId)) return { field: "projectId", error: "このプロジェクトは使えません。選び直してください" };
  return null;
}

/** プロジェクト追加の窓。draft: 打ちかけの入力（無ければ空）、today: 今日（YYYY-MM-DD）。開始の初期値は今日、終了は 30 日後 */
export function projectDialogHtml(draft, today) {
  return `<h2 id="addpop-title">プロジェクトを追加</h2>${notes}
<label>プロジェクト名<input class="in" data-ap="name" data-enter="approject" value="${esc(draft.name ?? "")}" placeholder="例: 基幹システム更改"></label>
<label>開始日${dateInputHtml({ value: draft.start ?? today, attrs: 'data-ap="start"', label: "開始日" })}</label>
<label>終了日${dateInputHtml({ value: draft.due ?? addDays(today, 30), attrs: 'data-ap="due"', label: "終了日" })}</label>
<div class="ap-btns"><button class="btn primary" data-ap-submit="close">追加</button><button class="btn" data-ap-cancel>キャンセル</button></div>`;
}
