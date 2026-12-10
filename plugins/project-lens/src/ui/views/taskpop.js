// ガントチャートでタスク名・バーをクリックしたとき、スケジュールの右の列の「編集」を押したときに開く、編集の小さな窓。
// 入力の属性（data-f・data-id・data-addpre・data-rmpre）は、リストの編集欄と同じ。保存と描き直しは、リストと同じ処理が受け持つ。
// 窓を閉じる ×: data-tpopclose / 窓: data-tpop。「リストで開く」は data-goto、削除は data-del（2 度押し。app.js の armDel）
import { esc, fmtMD, dateInputHtml, delNote, lockAttr, lockNoteHtml, projectChoices } from "../common.js";
import { taskStart } from "../../core/metrics.js";
import { lockReason, editLockReason } from "../../core/schema.js";
import { predecessorCandidates } from "../edit.js";
import { checklistEditorHtml } from "./checklist.js";

/** 前のタスクの足し方（選択。上）と外し方（選んだ札の ×。下）。リストの編集欄と共用。ids が false なら ID を出さず件名で出す（スケジュールの編集欄）。
 *  完了したプロジェクトのタスク・Done のタスクは、選択を disabled にし、札の × を出さない（札は読める） */
export function predEditHtml(data, t, { ids = true } = {}) {
  const lock = editLockReason(data, t);
  const label = (id) => (ids ? id : data.tasks.find((u) => u.id === id)?.title ?? id);
  const chips = (t.predecessors ?? []).map((id) => `<span class="chip">${esc(label(id))}${lock ? "" : `<button data-rmpre="${esc(t.id)}|${esc(id)}" aria-label="${esc(id)} を前のタスクから外す">×</button>`}</span>`).join("");
  const add = predecessorCandidates(data, t.id).length ? `<input class="in sm" data-addpre="${esc(t.id)}"${ids ? "" : ' data-predids="0"'} list="predlist" autocomplete="off" placeholder="＋前のタスク" aria-label="前のタスクを追加"${lockAttr(lock)}>` : ""; // 候補は、欄を開いたとき（focusin）に predOptionsHtml で入れる（行ごとに全タスクを描かない）
  return `<div class="chips pred">${add}${chips ? `<div class="chips">${chips}</div>` : ""}</div>`; // 選ぶ欄が上、選んだ前のタスクの札は、その下
}

/** 「＋前のタスク」の候補の文字。ids が false なら、ID を付けず件名だけ */
const predLabel = (u, ids) => (ids ? `${u.id} ` : "") + u.title;

/** 「＋前のタスク」の欄を開いたときに入れる、候補の <option>（共有の <datalist id="predlist"> の中身） */
export function predOptionsHtml(data, taskId, ids = true) {
  const byId = new Map(data.tasks.map((u) => [u.id, u]));
  return predecessorCandidates(data, taskId).map((id) => `<option value="${esc(predLabel(byId.get(id), ids))}">`).join("");
}

/** 欄に入った文字から、前のタスクの候補の ID を探す（候補の文字、または ID そのものに一致）。同じ件名が複数あれば、複数返す */
export function predPick(data, taskId, text, ids = true) {
  const q = text.trim(), byId = new Map(data.tasks.map((u) => [u.id, u]));
  return q ? predecessorCandidates(data, taskId).filter((id) => id === q || predLabel(byId.get(id), ids) === q) : [];
}

/** 開始日の入力。指定がなく前のタスクがあるときは、前のタスクの期限から決まる日を入れて「前のタスクから」と添える（空にすると指定を外す）。
 *  完了したプロジェクトのタスクは disabled */
export function startInputHtml(data, t) {
  const derived = !t.start && (t.predecessors ?? []).length > 0;
  const hint = derived ? ` <small class="muted" title="開始日を指定していないので、前のタスクの期限から決まります">前のタスクから</small>` : "";
  return `${dateInputHtml({ value: t.start || (derived ? taskStart(data, t.id) : ""), attrs: `data-f="start" data-id="${esc(t.id)}" aria-label="${esc(t.id)} の開始日"${lockAttr(editLockReason(data, t))}`, label: "開始日" })}${hint}`;
}

/**
 * 編集の項目 1 つの入力部分（ラベルは含まない）。窓とスケジュールの編集欄が共用する。リストの「繰り返し」の列も使う。
 * name = title|projectId|start|due|memo|party|expected|repeat。party・expected は状態が Waiting のときだけ（expected は待ち先が空なら disabled）。
 * ids が false なら、aria-label に ID を出さない（スケジュールの編集欄）。完了したプロジェクトのタスクは、どの項目も disabled（title に理由）。
 * Done のタスクは、メモ以外の項目が disabled（メモは編集できる）
 */
export function taskFieldHtml(data, t, name, { ids = true } = {}) {
  const id = esc(t.id);
  const lock = name === "memo" ? lockReason(data, t) : editLockReason(data, t);
  const attrs = `data-f="${name}" data-id="${id}"${lockAttr(lock)}`;
  switch (name) {
    case "title": return `<input class="in" ${attrs} value="${esc(t.title)}">`;
    case "projectId": {
      const opts = projectChoices(data, t.projectId).map(([v, l]) => `<option value="${esc(v)}" ${(t.projectId ?? "") === v ? "selected" : ""}>${esc(l)}</option>`).join("");
      return `<select class="in sm" ${attrs}>${opts}</select>`;
    }
    case "start": return startInputHtml(data, t);
    case "due": return dateInputHtml({ value: t.due, attrs, label: "期限" });
    case "memo": return `<input class="in" ${attrs} value="${esc(t.memo ?? "")}" placeholder="メモ">`;
    case "party": return t.status === "Waiting" ? `<input class="in" ${attrs} value="${esc(t.waitingOn?.party ?? "")}" placeholder="ベンダー・部署名"${ids ? ` aria-label="${id} の待ち先"` : ""}>` : "";
    case "expected": return t.status === "Waiting" ? dateInputHtml({ value: t.waitingOn?.expected ?? "", cls: "in sm", attrs: `${attrs}${lock ? "" : ` title="回答予定日"${t.waitingOn?.party ? "" : " disabled"}`}${ids ? ` aria-label="${id} の回答予定日"` : ""}`, label: "回答予定日" }) : "";
    case "repeat": return `<select class="in sm" ${attrs}${ids ? ` aria-label="${id} の繰り返し"` : ""}><option value="">なし</option><option value="week" ${t.repeat?.unit === "week" ? "selected" : ""}>毎週</option><option value="month" ${t.repeat?.unit === "month" ? "selected" : ""}>毎月${t.repeat?.unit === "month" ? `（${esc(t.repeat.day)} 日）` : ""}</option></select>`;
  }
  throw new Error(`taskFieldHtml: 知らない項目 ${name}`);
}

/**
 * 窓の編集の項目の HTML（縦に並べる）。ids が false なら ID を出さない（スケジュール）。
 * 件名・プロジェクト・状態・（Waiting なら待ち先・回答予定日）・開始・期限・チェックリスト・前のタスク・繰り返し・メモ
 */
function taskFieldsHtml(data, t, { statusHtml, ids = true }) {
  const f = (name) => taskFieldHtml(data, t, name, { ids });
  const lock = editLockReason(data, t);
  const field = (label, inner) => `<label class="tp-f"><span class="muted">${label}</span>${inner}</label>`;
  const waiting = t.status === "Waiting" ? `<div class="tp-r">${field("待ち先", f("party"))}${field("回答予定日", f("expected"))}</div>` : "";
  return `${field("件名", f("title"))}
    ${field("プロジェクト", f("projectId"))}
    <div class="tp-f"><span class="muted">状態</span><div>${statusHtml}</div></div>
    ${waiting}
    <div class="tp-r">${field("開始", f("start"))}${field("期限", f("due"))}</div>
    ${checklistEditorHtml(t, { lock })}
    <div class="tp-f"><span class="muted">前のタスク</span>${predEditHtml(data, t, { ids })}</div>
    ${field("繰り返し", f("repeat"))}
    ${field("メモ", f("memo"))}`;
}

/** 見出しの開始日。前のタスクの期限が自分の期限より後（開始が期限より後）のときは、ガントの棒と同じく期限（逆順にしない） */
const spanStart = (data, t) => { const st = taskStart(data, t.id); return st > t.due ? t.due : st; };

/**
 * @param pop { id, x, y }  クリックした位置（画面の座標）。置き場所の調整は呼び出し側（画面の端に収める）
 * @param statusHtml 状態の欄（リストと同じ。待ち先・Done の確認の表示を含む）
 * @param opts.ids  false なら、ID を出さず件名で表す（スケジュール。見出しの ID も出さない）
 * 削除は 2 度押し（app.js の armDel）
 */
export function renderTaskPop(data, pop, statusHtml, { ids = true } = {}) {
  const t = data.tasks.find((x) => x.id === pop.id);
  if (!t) return "";
  const id = esc(t.id);
  const lock = editLockReason(data, t), delLock = lockReason(data, t); // 完了したプロジェクト・Done のタスクは、開けるが読み取り専用（説明を出す）。削除が disabled になるのは、完了したプロジェクトだけ
  return `<div class="tpop" role="dialog" aria-label="${id} を編集" data-tpop style="left:${Math.round(pop.x)}px;top:${Math.round(pop.y)}px">
    <div class="tp-h">${ids ? `<b class="mono">${id}</b>` : ""}<span class="muted">${fmtMD(spanStart(data, t))}〜${fmtMD(t.due)}</span><button class="gx" data-tpopclose aria-label="編集を閉じる" style="opacity:1">×</button></div>${lockNoteHtml(lock)}
    ${taskFieldsHtml(data, t, { statusHtml, ids })}
    <div class="tp-a"><button class="btn" data-goto="${id}">リストで開く</button><button class="btn danger" data-del="${id}" data-del2note="${esc(delNote(data.tasks.filter((o) => (o.predecessors ?? []).includes(t.id)).map((o) => o.id)))}"${lockAttr(delLock)}>削除</button></div>
  </div>`;
}
