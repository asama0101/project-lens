// プロジェクトのメモの窓（<dialog id="memopop">）の中身と、見出しの「メモ」のボタン。<dialog> 自身は index.html にある。
import { esc } from "../common.js";

/** 見出しの「メモ」のボタン。メモがあれば、文字の終わりに ● を足す（aria-label にも「メモあり」） */
export const memoBtnHtml = (p) => {
  const has = String(p.memo ?? "").trim() !== "";
  return `<button class="btn memo-btn" data-memoopen="${esc(p.id)}"${has ? ` aria-label="${esc(p.name)} のメモ（メモあり）"` : ""} title="プロジェクトのメモを開きます">メモ${has ? "●" : ""}</button>`;
};

/** メモの窓の中身。値は esc する */
export const memoDialogHtml = (p) =>
  `<h2 id="memopop-title">${esc(p.name)} のメモ</h2><textarea class="in" data-memotext rows="10" aria-label="メモ">${esc(p.memo ?? "")}</textarea><div class="ap-btns"><button class="btn primary" data-memosave>保存</button><button class="btn" data-memocancel>キャンセル</button></div>`;
