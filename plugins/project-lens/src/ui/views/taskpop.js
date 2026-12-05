// ガントチャートでタスク名・バーをクリックしたときに開く、編集の小さな窓。
// 入力の属性（data-f・data-id・data-addpre・data-rmpre）は、リストの編集欄と同じ。保存と描き直しは、リストと同じ処理が受け持つ。
// 窓を閉じる ×: data-tpopclose / 窓: data-tpop。「リストで開く」は data-goto、削除は data-del（どちらも既存の処理）
import { esc, fmtMD, dateInputHtml, lockAttr, lockNoteHtml, projectChoices } from "../common.js";
import { taskStart } from "../../core/metrics.js";
import { lockReason, TASK_STATUS } from "../../core/schema.js";
import { isDate, diffDays } from "../../core/dates.js";
import { predecessorCandidates } from "../edit.js";
import { checklistEditorHtml } from "./checklist.js";

/** 前のタスクの足し方（選択。上）と外し方（選んだ札の ×。下）。リストの編集欄と共用。ids が false なら ID を出さず件名で出す（スケジュールの編集欄）。
 *  完了したプロジェクトのタスクは、選択を disabled にし、札の × を出さない（札は読める） */
export function predEditHtml(data, t, { ids = true } = {}) {
  const lock = lockReason(data, t);
  const label = (id) => (ids ? id : data.tasks.find((u) => u.id === id)?.title ?? id);
  const chips = (t.predecessors ?? []).map((id) => `<span class="chip">${esc(label(id))}${lock ? "" : `<button data-rmpre="${esc(t.id)}|${esc(id)}" aria-label="${esc(id)} を前のタスクから外す">×</button>`}</span>`).join("");
  const cand = predecessorCandidates(data, t.id).map((id) => data.tasks.find((u) => u.id === id));
  const add = cand.length ? `<select class="in sm" data-addpre="${esc(t.id)}" aria-label="前のタスクを追加"${lockAttr(lock)}><option value="">＋前のタスク</option>${cand.map((u) => `<option value="${esc(u.id)}">${ids ? `${esc(u.id)} ` : ""}${esc(u.title)}</option>`).join("")}</select>` : "";
  return `<div class="chips pred">${add}${chips ? `<div class="chips">${chips}</div>` : ""}</div>`; // 選ぶ欄が上、選んだ前のタスクの札は、その下
}

/** 開始日の入力。指定がなく前のタスクがあるときは、前のタスクの期限から決まる日を入れて「前のタスクから」と添える（空にすると指定を外す）。
 *  完了したプロジェクトのタスクは disabled */
export function startInputHtml(data, t) {
  const derived = !t.start && (t.predecessors ?? []).length > 0;
  const hint = derived ? ` <small class="muted" title="開始日を指定していないので、前のタスクの期限から決まります">前のタスクから</small>` : "";
  return `${dateInputHtml({ value: t.start || (derived ? taskStart(data, t.id) : ""), attrs: `data-f="start" data-id="${esc(t.id)}" aria-label="${esc(t.id)} の開始日"${lockAttr(lockReason(data, t))}`, label: "開始日" })}${hint}`;
}

/**
 * 編集の項目 1 つの入力部分（ラベルは含まない）。窓とスケジュールの編集欄が共用する。リストの「繰り返し」の列も使う。
 * name = title|projectId|start|due|important|memo|party|expected|repeat。party・expected は状態が Waiting のときだけ（expected は待ち先が空なら disabled）。
 * ids が false なら、aria-label に ID を出さない（スケジュールの編集欄）。完了したプロジェクトのタスクは、どの項目も disabled（title に理由）
 */
export function taskFieldHtml(data, t, name, { ids = true } = {}) {
  const id = esc(t.id);
  const lock = lockReason(data, t);
  const attrs = `data-f="${name}" data-id="${id}"${lockAttr(lock)}`;
  switch (name) {
    case "title": return `<input class="in" ${attrs} value="${esc(t.title)}">`;
    case "projectId": {
      const opts = projectChoices(data, t.projectId).map(([v, l]) => `<option value="${esc(v)}" ${(t.projectId ?? "") === v ? "selected" : ""}>${esc(l)}</option>`).join("");
      return `<select class="in sm" ${attrs}>${opts}</select>`;
    }
    case "start": return startInputHtml(data, t);
    case "due": return dateInputHtml({ value: t.due, attrs, label: "期限" });
    case "important": return `<input type="checkbox" ${attrs} ${t.important === true ? "checked" : ""}>`;
    case "memo": return `<input class="in" ${attrs} value="${esc(t.memo ?? "")}" placeholder="メモ">`;
    case "party": return t.status === "Waiting" ? `<input class="in" ${attrs} value="${esc(t.waitingOn?.party ?? "")}" placeholder="ベンダー・部署名"${ids ? ` aria-label="${id} の待ち先"` : ""}>` : "";
    case "expected": return t.status === "Waiting" ? dateInputHtml({ value: t.waitingOn?.expected ?? "", cls: "in sm", attrs: `${attrs}${lock ? "" : ` title="回答予定日"${t.waitingOn?.party ? "" : " disabled"}`}${ids ? ` aria-label="${id} の回答予定日"` : ""}`, label: "回答予定日" }) : "";
    case "repeat": return `<select class="in sm" ${attrs}${ids ? ` aria-label="${id} の繰り返し"` : ""}><option value="">なし</option><option value="week" ${t.repeat?.unit === "week" ? "selected" : ""}>毎週</option><option value="month" ${t.repeat?.unit === "month" ? "selected" : ""}>毎月${t.repeat?.unit === "month" ? `（${esc(t.repeat.day)} 日）` : ""}</option></select>`;
  }
  throw new Error(`taskFieldHtml: 知らない項目 ${name}`);
}

/**
 * 窓の編集の項目の HTML（縦に並べる）。スケジュールの編集欄は別の並べ方（renderTaskEditPanel・attrHtml）。
 * 件名・プロジェクト・状態・（Waiting なら待ち先・回答予定日）・開始・期限・チェックリスト・前のタスク・重要・繰り返し・メモ
 */
function taskFieldsHtml(data, t, { statusHtml }) {
  const f = (name) => taskFieldHtml(data, t, name);
  const lock = lockReason(data, t);
  const field = (label, inner) => `<label class="tp-f"><span class="muted">${label}</span>${inner}</label>`;
  const waiting = t.status === "Waiting" ? `<div class="tp-r">${field("待ち先", f("party"))}${field("回答予定日", f("expected"))}</div>` : "";
  return `${field("件名", f("title"))}
    ${field("プロジェクト", f("projectId"))}
    <div class="tp-f"><span class="muted">状態</span><div>${statusHtml}</div></div>
    ${waiting}
    <div class="tp-r">${field("開始", f("start"))}${field("期限", f("due"))}</div>
    ${checklistEditorHtml(t, { lock })}
    <div class="tp-f"><span class="muted">前のタスク</span>${predEditHtml(data, t)}</div>
    <div class="tp-r">${field("重要", f("important"))}${field("繰り返し", f("repeat"))}</div>
    ${field("メモ", f("memo"))}`;
}

/**
 * @param pop { id, x, y }  クリックした位置（画面の座標）。置き場所の調整は呼び出し側（画面の端に収める）
 * @param statusHtml 状態の欄（リストと同じ。待ち先・Done の確認の表示を含む）
 */
export function renderTaskPop(data, pop, statusHtml) {
  const t = data.tasks.find((x) => x.id === pop.id);
  if (!t) return "";
  const id = esc(t.id);
  const lock = lockReason(data, t); // 完了したプロジェクトのタスクは、開けるが読み取り専用（説明を出し、削除は disabled）
  return `<div class="tpop" role="dialog" aria-label="${id} を編集" data-tpop style="left:${Math.round(pop.x)}px;top:${Math.round(pop.y)}px">
    <div class="tp-h"><b class="mono">${id}</b><span class="muted">${fmtMD(taskStart(data, t.id))}〜${fmtMD(t.due)}</span><button class="gx" data-tpopclose aria-label="編集を閉じる" style="opacity:1">×</button></div>${lockNoteHtml(lock)}
    ${taskFieldsHtml(data, t, { statusHtml })}
    <div class="tp-a"><button class="btn" data-goto="${id}">リストで開く</button><button class="btn danger" data-del="${id}"${lockAttr(lock)}>削除</button></div>
  </div>`;
}

const QUICK_DUE = [["today", "今日"], ["tomorrow", "明日"], ["friday", "金曜"], ["nextTuesday", "来週火曜"]];
const QUICK_EXPECTED = [1, 2, 3, 5, 7];

/** 「開始 → 期限：N 日間」（開始と期限を含む日数）。開始・期限のどちらかが日付でない、または期限が開始より前なら "" */
function spanHtml(data, t) {
  const start = taskStart(data, t.id);
  if (!isDate(start) || !isDate(t.due) || diffDays(t.due, start) < 0) return "";
  return `<div class="te-span muted">開始 → 期限：${diffDays(t.due, start) + 1} 日間</div>`;
}

/**
 * スケジュールの編集欄の属性（右の列）。状態は 4 つのボタン（data-qst。2×2）。Waiting のときだけ待ち先・回答予定日（と「N 日後」）。
 * 期限の下に「今日」「明日」「金曜」「来週火曜」（data-qdue）。完了したプロジェクトのタスクは、ボタンも disabled
 */
function attrHtml(data, t, statusHtml) {
  const f = (name) => taskFieldHtml(data, t, name, { ids: false });
  const id = esc(t.id);
  const lock = lockReason(data, t);
  const field = (cls, label, inner) => `<label${cls ? ` class="${cls}"` : ""}><span>${label}</span>${inner}</label>`;
  const stBtns = TASK_STATUS.map((o) => `<button type="button" class="btn te-stb" data-qst="${o}" data-id="${id}" aria-pressed="${o === t.status}"${lockAttr(lock)}>${o}</button>`).join("");
  const ask = /class="ask"/.test(statusHtml) ? statusHtml : ""; // 待ち先の入力・Done の確認は、ボタンの下に出す
  const late = statusHtml.match(/<span class="pill late">[^<]*<\/span>/)?.[0] ?? ""; // 期限超過の札は、「状態」の見出しの横に出す
  const waiting = t.status === "Waiting" ? `${field("", "待ち先", f("party"))}<div class="te-qrow">${field("", "回答予定日", f("expected"))}<span class="te-qb">${QUICK_EXPECTED.map((n) => `<button type="button" class="btn te-q" data-qexp="${n}" data-id="${id}"${lock ? lockAttr(lock) : t.waitingOn?.party ? "" : " disabled"}>${n} 日後</button>`).join("")}</span></div>` : "";
  const due = `<div class="te-qrow">${field("", "期限", f("due"))}<span class="te-qb">${QUICK_DUE.map(([k, l]) => `<button type="button" class="btn te-q" data-qdue="${k}" data-id="${id}"${lockAttr(lock)}>${l}</button>`).join("")}</span></div>`;
  return `<div class="te-st"><span>状態${late ? " " + late : ""}</span><div class="te-stg">${stBtns}</div>${ask}</div>
    ${waiting}
    ${due}
    ${field("", "開始", f("start"))}
    ${spanHtml(data, t)}
    <div class="te-row">${field("", "プロジェクト", f("projectId"))}${field("", "繰り返し", f("repeat"))}<label class="chk">${f("important")}重要</label></div>`;
}

/**
 * スケジュール画面の編集欄（#mtgslot に出す）。対象のタスクが無ければ空。見出しに ID は出さない（スケジュールは件名だけで表す）。
 * 左に本文（件名・メモ・チェックリスト・前のタスク）、右に属性。入力は、その場で保存する。HTML の順は、狭い画面（1 列）の順（件名・属性・メモ・チェックリスト・前のタスク）で、2 列は CSS の grid-area で並べる
 * @param edit { id, askDel }  askDel が真なら削除の確認を出す
 */
export function renderTaskEditPanel(data, edit, statusHtml) {
  const t = data.tasks.find((x) => x.id === edit.id);
  if (!t) return "";
  const id = esc(t.id);
  const lock = lockReason(data, t); // 完了したプロジェクトのタスクは、読み取り専用（説明を出し、削除・かんたん入力のボタンも disabled）
  const f = (name) => taskFieldHtml(data, t, name, { ids: false });
  const del = edit.askDel
    ? `<span class="ask">このタスクと、予定の枠・実績を削除します</span><button type="button" class="btn danger" data-delyes="${id}">削除する</button><button type="button" class="btn" data-tedit-delno>やめる</button>`
    : `<button type="button" class="btn danger" data-tedit-del="${id}"${lockAttr(lock)}>🗑 タスクを削除</button>`;
  return `<div class="mtgform tedit" role="group" aria-label="${id} を編集" data-tedit>
    <span class="tp-h"><span class="muted">${fmtMD(taskStart(data, t.id))}〜${fmtMD(t.due)}</span></span>${lockNoteHtml(lock)}
    <div class="te-grid">
      <label class="te-title"><span>件名</span>${f("title")}</label>
      <div class="te-attr">${attrHtml(data, t, statusHtml)}</div>
      <label class="te-memo"><span>メモ</span>${f("memo")}</label>
      <div class="te-ck">${checklistEditorHtml(t, { lock })}</div>
      <div class="te-pre"><span>前のタスク</span>${predEditHtml(data, t, { ids: false })}</div>
    </div>
    <div class="te-foot"><div class="danger-zone">${del}</div><div class="te-right"><div class="tp-a"><button class="btn" data-goto="${id}">リストで開く</button><button class="btn" data-tedit-close>閉じる</button></div><span class="note">入力は、その場で保存されます</span></div></div>
  </div>`;
}
