// 画面共通の小さな道具（HTML エスケープ、日付・時刻の表示、状態の見た目）。DOM には触れない。
import { weekday } from "../core/dates.js";
import { checklistCount } from "../core/checklist.js";
import { suggestionWaitingIds } from "../core/inbox.js";
import { isProjectClosed, isClosed } from "../core/schema.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** 見出し行の「⠿」（ガント・リスト）。kind は sectionKinds の値（"group" は大項目ごと、"subgroup" はその中項目だけ動かす）。値は { pid, kind, group, subgroup } の JSON */
export const secHandleHtml = (pid, kind, sec) => {
  const what = kind === "group" ? sec.group : `${sec.group} ▸ ${sec.subgroup}`;
  return `<span class="mv" draggable="true" data-mvsec="${esc(JSON.stringify({ pid, kind, group: sec.group, subgroup: sec.subgroup }))}" title="ドラッグで並べ替え" aria-label="${esc(what)} を並べ替え">⠿</span>`;
};

/** プロジェクトの見出しの「すべて畳む／すべて開く」ボタン（ガント・リスト共通）。keys は、そのプロジェクトの見出しの foldKey（空なら出さない）。全部畳んであれば「すべて開く」 */
export const foldAllHtml = (pid, keys, folded, menu = false) => (keys.length ? `<button class="btn foldall" data-foldall="${esc(pid)}"${menu ? ' role="menuitem"' : ""}>${keys.every((k) => folded.has(k)) ? "すべて開く" : "すべて畳む"}</button>` : "");

/** 完了したプロジェクトの入力欄・ボタンに付ける属性（why は lockReason・lockReasonOfProject の戻り値。null なら空） */
/** タスクの削除の 2 度押しの注記（data-del2note）。次のタスクがあれば、前のタスクから外れることを添える */
export const delNote = (dependents) => (dependents.length ? `次のタスク ${dependents.join(", ")} の前のタスクから外れます` : "このタスクと、予定の枠・実績を削除します");
export const lockAttr = (why) => (why ? ` disabled title="${esc(why)}"` : "");

/** 完了したプロジェクトの見出しの、常時の説明（why が null なら空） */
export const lockNoteHtml = (why) => (why ? `<span class="note lock-note">${esc(why)}</span>` : "");

/** タスクの追加・付け替えで選べるプロジェクト（完了したものを除く） */
export const openProjects = (data) => (data.projects ?? []).filter((p) => !isProjectClosed(p));

/** タスクの「プロジェクト」の選択肢 [[値, 名前]]。現在のプロジェクト（cur）が閉じていれば、そのタスクは読み取り専用なので、現在の値だけ */
export const projectChoices = (data, cur) => {
  const c = cur == null ? null : data.projects.find((p) => p.id === cur);
  return isProjectClosed(c) ? [[c.id, c.name]] : [["", NO_PROJECT.name], ...openProjects(data).map((p) => [p.id, p.name])];
};

/** プロジェクトの状態 → バッジの CSS クラス（色は theme.css） */
export const PROJECT_STATUS_CLASS = { 進行中: "prog", 保留: "hold", 完了: "done" };

/** 遅れの日数の表示。「▲ 3 日超過」 */
export const overText = (n) => `▲ ${n} 日超過`;

/** 2026-10-20 → 10/20 */
export const fmtMD = (d) => { const [, m, day] = d.split("-"); return `${+m}/${+day}`; };

const WD_JA = ["日", "月", "火", "水", "木", "金", "土"];
export const wdJa = (d) => WD_JA[weekday(d)];

/** 分 → "9:05"（先頭の 0 なし） */
export const hm = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/**
 * 日付の入力欄。文字の欄（data-date。2026/10/20・2026-10-20・20261020 を打てる。確定で app.js が YYYY-MM-DD に直す）と、
 * ブラウザの日付の選択を開く「📅」（data-datepick）と、選ぶための隠れた日付の欄（.dpick-in）。attrs はエスケープ済みの属性の文字列
 */
export function dateInputHtml({ value = "", attrs = "", cls = "in", label = "" } = {}) {
  const off = /(^|\s)disabled(\s|$)/.test(attrs) ? " disabled" : "";
  return `<span class="dfield"><input class="${cls} din" type="text" inputmode="numeric" autocomplete="off" data-date="1" ${attrs} value="${esc(value)}" placeholder="2026/10/20"><button type="button" class="dpick" data-datepick tabindex="-1" aria-label="${label ? `${esc(label)}を` : ""}カレンダーから選ぶ"${off}>📅</button><input type="date" class="dpick-in" tabindex="-1" aria-hidden="true"></span>`;
}

/** タスク状態 → ドット／バーの CSS クラス */
export const STATUS_UI = {
  "To Do": { dot: "s-todo", bar: "b-todo" },
  "In Progress": { dot: "s-prog", bar: "b-prog" },
  Waiting: { dot: "s-wait", bar: "b-wait" },
  Done: { dot: "s-done", bar: "b-done" },
  Cancelled: { dot: "s-cancel", bar: "b-cancel" },
};

/** プロジェクトの遅延・リスクのバッジ */
export function flagPills(data, projectId, today, flags) {
  const out = [];
  if (flags.includes("overdue-tasks")) {
    const n = data.tasks.filter((t) => t.projectId === projectId && !isClosed(t) && t.due < today).length;
    out.push(`<span class="pill late">期限超過 ${n}件</span>`);
  }
  if (flags.includes("waiting-long")) out.push(`<span class="pill wait">待ち長期化</span>`);
  if (flags.includes("past-due")) out.push(`<span class="pill late">プロジェクト期限超過</span>`);
  return out.join("");
}

/** チェックリストの進み具合（細い線と「済み/全体」）。項目がなければ空。remain なら「（残り K 件）」を添える */
export function checkMeterHtml(t, { remain = false } = {}) {
  const { total, done, open } = checklistCount(t);
  if (!total) return "";
  const pct = Math.round((done / total) * 100);
  return `<span class="ck-meter"><span class="ck-bar"><i style="width:${pct}%"></i></span><b class="ck-n mono${done === total ? " all" : ""}">${done}/${total}${remain ? `（残り ${open} 件）` : ""}</b></span>`;
}

/** 「候補の提案を待っています」の札（プロジェクトなしで追加したタスクの、候補の依頼が終わっていない間）。待っていなければ空 */
const waitingCache = new WeakMap(); // data → 待っているタスクの ID の集合。編集は新しい data を作るので、古い結果は使われない。行ごとに作り直すと、行数 × プロジェクトなしのタスク数の時間になる
export const suggestWaitHtml = (data, t) => {
  let ids = waitingCache.get(data);
  if (!ids) waitingCache.set(data, (ids = suggestionWaitingIds(data)));
  return ids.has(t.id) ? `<span class="sugwait">候補の提案を待っています</span>` : "";
};

/** 「プロジェクトなし」の区切り（絞り込みの値は "none"）。id が null で、プロジェクトの見出し・進捗・マイルストーンは持たない */
export const NO_PROJECT = { id: null, name: "プロジェクトなし" };

/** バナーの HTML。orphans＝共有ファイルに無いタスクの作業枠の件数（あれば削除のボタン、pending なら確認） */
export function bannerHtml(msg, actions = {}, orphans = 0, pending = false) {
  const orphan = !orphans ? "" : pending
    ? ` ${esc(`${orphans} 件の作業枠を削除します。タスクが戻っていないか、少し待ってから確認してください`)} <button class="btn" data-orphan-ok>削除する</button> <button class="btn" data-orphan-cancel>やめる</button>`
    : ` <button class="btn" data-orphan-clear>該当の枠を削除</button>`;
  if (!msg && !orphan) return "";
  return `<div class="banner">${esc(msg)}${actions.reload ? ` <button class="btn" data-reload>再読込(画面の未保存の変更は破棄)</button>` : ""}${actions.download ? ` <button class="btn" data-download>変更を JSON で書き出す</button>` : ""}${orphan}</div>`;
}

/** プロジェクトの見出しの右端の「⋯」のメニュー（ガント・リスト共通）。ヘッダーの「＋ 追加」のメニューと同じ作り（.menu・.pop）。itemsHtml は、メニューの中身（button は role="menuitem"）。open は、開いているか（S.pmenu が、このプロジェクトか） */
export const projMenuHtml = (pid, itemsHtml, open) =>
  `<div class="menu pmenu${open ? " open" : ""}"><button class="btn" data-pmenu="${esc(pid)}" aria-haspopup="menu" aria-expanded="${!!open}" aria-label="その他の操作" title="その他の操作">⋯</button><div class="pop" role="menu">${itemsHtml}</div></div>`;
