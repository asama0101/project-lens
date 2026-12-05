// 行の部品（札・枠の時間・Done の確認・プロジェクトの完了の確認）と、今日のタスクの id（todayTaskIds）。スケジュール画面の右の列は todo.js の renderSideFull
import { sessionKind, futurePlanned } from "../../core/sessions.js";
import { allChecked, checklistOf } from "../../core/checklist.js";
import { checklistEditorHtml } from "./checklist.js";
import { isClosed } from "../../core/schema.js";
import { esc, fmtMD, overText } from "../common.js";

const PILL = { "To Do": "off", "In Progress": "ok", Waiting: "wait", Done: "done", Cancelled: "off" };
export const statusPill = (t) => `<span class="pill ${PILL[t.status] ?? "off"}">${esc(t.status)}</span>`;

/** 遅れの札（件名の横・下に置く）。期限超過・回答予定日の超過。色だけでなく文字と日数でも伝える。遅れが無ければ空文字 */
export const lateBadgesHtml = (info) =>
  (info.lapsed ? `<span class="latebadge">回答予定 ${overText(info.lapsed)}</span>` : "") + (info.overdue ? `<span class="latebadge">期限超過 ${info.overdue}日</span>` : "");

/** 期限の表示。期限を過ぎていれば、赤の太字で日数を添える（`<b>` の中身は呼び出し側の日付） */
export const dueLateHtml = (dueText, info) => (info.overdue ? `<span class="duelate">期限 <b class="mono">${dueText}</b>（${info.overdue} 日超過）</span>` : `<span>期限 <b class="mono">${dueText}</b></span>`);

/** 理由の文章から、札にした理由（期限超過・回答予定日の超過）を除く */
export const restReasons = (reasons) => reasons.filter((x) => !x.startsWith("期限超過 ") && !x.startsWith("回答予定日を過ぎています"));

/** 枠の種類の札（カレンダーの凡例と同じ色の class。文字でも出す） */
const KIND_TAG = { planned: ["plan", "予定"], actual: ["act", "実績"], unconfirmed: ["unconf", "未確認"] };

/** 今日のタスクの枠の時間（スケジュールの右の列の今日のタスクも使う）。前に予定・実績・未確認の札を付ける（actuals は全タスクの実績の区間。過ぎた予定に重なる実績があれば、未確認にしない）。実績（actual）を持つ予定の枠は、実績の時刻に、予定の時刻を小さく添える（実績が枠と別の日なら、実績の日付も出す） */
export function slotHtml(s, now, actuals) {
  if (s.actual) return `<span class="ts"><span class="ktag act">実績</span>${esc(`${s.actual.date && s.actual.date !== s.date ? `${fmtMD(s.actual.date)} ` : ""}${s.actual.start}–${s.actual.end}`)}<small class="muted">${esc(`予定 ${s.start}–${s.end}`)}</small></span>`;
  const [cls, label] = KIND_TAG[sessionKind(s, now, actuals)];
  return `<span class="ts"><span class="ktag ${cls}">${label}</span>${esc(`${s.start}–${s.end}`)}</span>`;
}

/** Done・Cancelled にする前の確認（今日のタスクの行・リストの確認の行・ガントの編集の窓とスケジュールの編集欄の状態の欄が使う）。
 *  stage が "check" なら、未完了のチェック項目の警告（残りをすべてチェックして Done／やめる。不要な項目は削除してから Done にする）。
 *  stage が "last" なら、最後のチェックを入れたときの「Done にしますか？」（Done にする／続ける）。
 *  それ以外（"future"、または stage なし）は、未来の予定の枠を解除する確認 */
export function doneAskHtml(pd) {
  const id = esc(pd.id);
  if (pd.stage === "last") {
    return `<div class="ask" role="alert" style="max-width:none"><b>すべてチェックしました。Done にしますか？</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn primary" data-lastok="${id}">Done にする</button><button class="btn" data-lastkeep="${id}">続ける</button></div></div>`;
  }
  if (pd.stage === "check") {
    return `<div class="ask warn-ck" role="alert" style="max-width:none"><b>チェックリストに、未完了の項目が ${pd.open.length} 件あります。</b><ul>${pd.open.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><div class="muted">不要な項目は、削除してから ${esc(pd.status)} にできます。</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn" data-ckall="${id}">残りをすべてチェックして ${esc(pd.status)} にする</button><button class="btn" data-doneno>やめる</button></div></div>`;
  }
  return `<div class="ask" style="max-width:none">このタスクの未来の予定の枠 ${pd.n} 件を解除して ${esc(pd.status)} にします。<div style="display:flex;gap:6px;margin-top:4px"><button class="btn danger" data-doneok="${id}">解除して ${esc(pd.status)} にする</button><button class="btn" data-doneno>やめる</button></div></div>`;
}

/** 実績のあとの Done の確認（ask は { id } か null）の対象のタスク。未チェックが無い（項目なしを含む）、完了していないタスクだけ。なければ null */
export function actAskTask(data, ask) {
  const t = ask && data.tasks.find((x) => x.id === ask.id);
  return t && !isClosed(t) && allChecked(t) ? t : null;
}

/**
 * 実績を保存したあとの「Done にしますか？」（ask は { id } か null）。未チェックが無い（チェックリストなしを含む）、完了していないタスクのときだけ出す。
 * チェックリストがあれば、その編集欄（項目の追加欄つき）を中に出す。項目を足す・チェックを外すと、未チェックが残るので、この確認は消える
 */
export function actAskHtml(data, ask, now) {
  const t = actAskTask(data, ask);
  if (!t) return "";
  const id = esc(t.id), n = futurePlanned(data, t.id, now).length, hasList = checklistOf(t).length > 0;
  return `<div class="ask" role="alert" style="max-width:none"><b>「${esc(t.title)}」の実績を保存しました。</b> ${hasList ? "チェックリストはすべて済みです。" : "チェックリストはありません。"}Done にしますか？${n ? `<div class="muted">Done にすると、未来の予定の枠 ${n} 件を解除します。</div>` : ""}${hasList ? `<div class="muted">続けるなら、項目を足せます（足すと、この確認は閉じます）。</div>${checklistEditorHtml(t)}` : ""}<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn primary" data-actdone="${id}">Done にする</button><button class="btn" data-actkeep>続ける</button></div></div>`;
}

/** プロジェクトの完了・中止の確認（画面の先頭）。ask: { projectId, to: "完了" | "中止" } */
export const projectCloseAskHtml = (ask, name) =>
  `<div class="ask" role="alert" style="max-width:none"><b>プロジェクト ${esc(name)} を『${esc(ask.to)}』にしますか？</b> タスクが全部 Done・Cancelled になりました。<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn primary" data-pcok="${esc(ask.projectId)}">${esc(ask.to)}にする</button><button class="btn" data-pcno>続ける</button></div></div>`;

/** 今日の日付に作業枠（予定・実績・未確認）があるタスクを [{ t, slots }] で返す。未完了を最初の枠の開始順に、Done・Cancelled を末尾に */
function todayList(data, today) {
  const rows = data.tasks
    .map((t) => ({ t, slots: (t.sessions ?? []).filter((s) => s.date === today).sort((a, b) => a.start.localeCompare(b.start)) }))
    .filter((r) => r.slots.length);
  return rows.sort((a, b) => isClosed(a.t) - isClosed(b.t) || a.slots[0].start.localeCompare(b.slots[0].start));
}

export const todayTaskIds = (data, today) => todayList(data, today).map((r) => r.t.id);

/** スケジュール画面の、本体と右の列の境界線の取っ手。押すと右の列（今日のタスク・この週のタスク候補）を開け閉めする。閉じても、この取っ手は残る */
export const renderSideToggle = (open) =>
  `<button class="side-toggle" data-pref="prio" aria-expanded="${open}" aria-label="${open ? "この週のタスク候補を閉じる" : "この週のタスク候補を開く"}" title="${open ? "右の「今日のタスク」「この週のタスク候補」を閉じます" : "右の「今日のタスク」「この週のタスク候補」を開きます"}">${open ? "›" : "‹"}</button>`;
