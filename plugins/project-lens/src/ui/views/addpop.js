// 「＋ 追加」の窓（<dialog id="addpop">）の中身。<dialog> 自身は index.html にあり、ここは中身だけを返す。
// 窓の中の知らせ（失敗: data-ap-alert、成功: data-ap-status）は、窓の中に出す（窓が開いている間、トーストは窓の下に隠れる）。
import { esc } from "../common.js";

const notes = `<p role="alert" data-ap-alert hidden></p><p role="status" data-ap-status hidden></p>`;

/** タスク追加の窓。data: 共有データ、draft: 打ちかけの入力、today: 今日（YYYY-MM-DD） */
export function taskDialogHtml(data, draft, today) {
  return `<h2 id="addpop-title">タスク追加</h2>${notes}
<div class="ap-btns"><button class="btn primary" data-ap-submit="close">追加</button><button class="btn" data-ap-submit="more">追加して続ける</button><button class="btn" data-ap-cancel>キャンセル</button></div>`;
}

/** プロジェクト追加の窓 */
export function projectDialogHtml(draft, today) {
  return `<h2 id="addpop-title">プロジェクトを追加</h2>${notes}
<div class="ap-btns"><button class="btn primary" data-ap-submit="close">追加</button><button class="btn" data-ap-cancel>キャンセル</button></div>`;
}
