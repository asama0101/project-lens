// スケジュール画面の右の列の完全版（renderSideFull）: 「この日の予定」（dayPlanHtml。見ている日のタスクの行（todayTasks）と会議の行を時刻順に 1 つの枠に）、Waiting の催促の組、表示中の週のタスク候補（weekTasks のうち未完了を、優先順位 rankTasks の順に 1 つの一覧で、理由つき。完了は見出し「完了」の下で末尾）、行の完了・「今日へ」・催促・編集の入力欄。週の見返しは稼働画面（views/workload.js）。操作の結線は app.js（data-td*・data-tf*・data-tp*）。
// タスク追加の入力欄と、予定変更の欄（retimeForm）・実績修正の欄（actualFixForm）も、ここに置く。ファイル名は、なくした ToDo タブの名残（改名はしない）。
// 「この日の予定」の行のボタン・欄の属性（結線は app.js）:
//   開始 data-runstart="task:<タスク ID>" / "meeting:<会議 ID>"、終了 data-runfinish、取り消す data-runcancel（作業中は 1 つなので値なし。行の下の作業中の欄 .runpane の中）
//   予定変更 data-rtopen="<枠 ID>"（欄は retimeForm: data-rt=date|start|len|end・data-retimesave・data-retimecancel、この枠を削除 data-delsess="<枠 ID>"（確認なし。押すとすぐ消す））
//   実績修正（タスク）data-actfix="<枠 ID>"（欄は actualFixForm: data-af=date|start|len|end・data-actfixsave="<枠 ID>"・data-actfixcancel、実績を外す data-actremove="<枠 ID>"）
//   実績修正（会議）data-mtgfix="<会議 ID>"（欄: data-af=start|len|end・data-mtgfixsave="<会議 ID>"・data-actfixcancel、実績を消す data-mtgclear="<会議 ID>"）
//   参加しない data-mtgskip="<会議 ID>"、参加に戻す data-mtgunskip="<会議 ID>"、会議の設定 data-mtgset="<会議 ID>"（欄: <select data-mt="projectId" data-mtid="<会議 ID>">）
//   行を引く属性: タスクの行 data-tdrow、会議の行 data-mtgrow
import { addDays, toMin, toHHMM } from "../../core/dates.js";
import { rankTasks, meetingActualSpan } from "../../core/schedule.js";
import { matchProject } from "../../core/rules.js";
import { weekTasks, todayTasks, chaseTasks } from "../../core/week.js";
import { futurePlanned, actualSlots } from "../../core/sessions.js";
import { isClosed, lockReason } from "../../core/schema.js";
import { timeFieldHtml } from "../timefield.js";
import { canStart, runningInfo } from "../running.js";
import { parseClock } from "../../core/timefield.js";
import { allChecked, checklistCount, checklistOf } from "../../core/checklist.js";
import { esc, fmtMD, wdJa, overText, dateInputHtml, suggestWaitHtml, projectChoices } from "../common.js";
import { statusPill, slotHtml, lateBadgesHtml, dueLateHtml, restReasons, doneAskHtml } from "./prio.js";
import { checklistEditorHtml } from "./checklist.js";
import { statusCellHtml } from "./project.js";
import { lateInfoOf } from "../../core/metrics.js";

const SLOT_STEP = 15;

/** 「今日へ」の開始の初期値: 現在時刻を 15 分刻みに切り上げた時刻（23:45 まで） */
export function urgentDefaultStart(now) {
  return toHHMM(Math.min(Math.ceil(toMin(now.time) / SLOT_STEP) * SLOT_STEP, 24 * 60 - SLOT_STEP));
}

/** タスク追加の入力欄（件名・プロジェクト・開始日・期限・状態）。ヘッダーの「＋ 追加」から開く。状態は To Do で固定、作業枠は作らない。下書きがないときは出さない */
export function urgentForm(data, draft) {
  if (!draft) return "";
  const choices = projectChoices(data, null), cur = choices.some(([v]) => v === draft.projectId) ? draft.projectId : ""; // 完了したプロジェクトは出さない。下書きの値が閉じていれば、プロジェクトなし
  const projOpts = choices.map(([v, l]) => `<option value="${esc(v)}"${cur === v ? " selected" : ""}>${esc(l)}</option>`).join("");
  return `<div class="mtgform urgform" role="group" aria-label="タスク追加">
    <label>件名<input class="in" data-ug="title" data-enter="urgent" value="${esc(draft.title)}" placeholder="例: 見積書の作成" style="min-width:200px"></label>
    <label>プロジェクト<select class="in" data-ug="projectId" aria-label="タスクのプロジェクト">${projOpts}</select></label>
    <label>開始日${dateInputHtml({ value: draft.start, attrs: 'data-ug="start"', label: "開始日" })}</label>
    <label>期限${dateInputHtml({ value: draft.due, attrs: 'data-ug="due"', label: "期限" })}</label>
    <label>状態<input class="in" value="To Do" disabled aria-label="状態"></label>
    <div style="display:flex;gap:6px;align-items:center"><button class="btn" data-urgsave>追加</button><button class="btn" data-urgcancel>キャンセル</button></div>
    <span class="note" style="flex-basis:100%;margin:0">作業枠は作りません。今日の作業にするときは、追加したあと「今日へ」を押します。</span>
  </div>`;
}

/**
 * 「予定変更」の欄（予定の枠の日付・時刻の部品・「時刻を保存」・見出しの行の右端の「この枠を削除」）。s は件名（title）つきの予定の枠。値は、保存を押したときに画面から読む（app.js）。
 * 実績（actual）を持つ枠は、先に実績修正の欄で実績を外すので、入力欄と「この枠を削除」を無効にして案内を出す。「この枠を削除」は確認を出さない（押すとすぐ消す）。opts.lock は、完了したプロジェクトのタスクの理由（あれば、押せなくして理由を出す）
 */
export const retimeForm = (s, { lock = null } = {}) => {
  const hasAct = !!s.actual, off = hasAct || lock, id = esc(s.id);
  const why = hasAct ? "先に、実績修正で実績を外してください" : lock ?? "";
  const dis = off ? ` disabled${why ? ` title="${esc(why)}"` : ""}` : "";
  const date = `<label>日付 <input class="in" type="text" inputmode="numeric" autocomplete="off" data-rt="date" value="${esc(s.date)}" placeholder="2026-10-20"${off ? " disabled" : ""}></label>`;
  const btns = hasAct || lock ? "" : `<button class="btn sm primary" data-retimesave="${id}">時刻を保存</button><button class="btn sm" data-retimecancel>キャンセル</button>`;
  return `<div class="retime" role="group" aria-label="予定変更"><div class="rthead"><b>${esc(s.title)}（予定の枠）</b><div class="danger-zone"><button type="button" class="btn danger" data-delsess="${id}"${dis}>🗑 この枠を削除</button></div></div><div class="rtrow">${date}${timeFieldHtml({ attr: "rt", start: s.start, end: s.end, disabled: !!off })}</div>${why ? `<span class="note">${esc(why)}</span>` : ""}<div class="acfoot"><div class="acbtns">${btns}</div></div><div class="note">重なり・休みの日・今より後の時間は、保存のときに断ります。</div></div>`;
};

/**
 * 「実績修正」の欄。見出しの行に「実績修正: 件名」と、右端に「実績を外す」（確認なし。押すとすぐ外す）。中は日付・時刻の部品（data-af）・「実績を保存」「キャンセル」。
 * s は { id, title, kind, date, start, end }（実績の日付・時刻）。kind は実際の枠の種別（"planned" は予定の枠の実績、"actual" は実績だけの枠）。
 * kind が "meeting" なら会議の欄: 日付は会議の日で固定（文字）、s.has（実績あり）のときだけ右端に「実績を消す」（確認なし）と「実績を更新」。
 * opts.lock は、完了したプロジェクトのタスクの理由（あれば、押せなくして理由を出す）
 */
export const actualFixForm = (s, { lock = null } = {}) => {
  const id = esc(s.id), mtg = s.kind === "meeting", dis = lock ? ` disabled title="${esc(lock)}"` : "";
  const date = mtg
    ? `<span class="acdt">日付<b>${esc(fmtMD(s.date))}(${wdJa(s.date)})</b></span>`
    : `<label>日付 <input class="in" type="text" inputmode="numeric" autocomplete="off" data-af="date" value="${esc(s.date)}" placeholder="2026-10-20"${lock ? " disabled" : ""}></label>`;
  const zone = mtg && !s.has ? "" : `<div class="danger-zone"><button type="button" class="btn danger" ${mtg ? "data-mtgclear" : "data-actremove"}="${id}"${dis}>${mtg ? "実績を消す" : "実績を外す"}</button></div>`;
  const save = lock ? "" : `<button class="btn sm primary" ${mtg ? "data-mtgfixsave" : "data-actfixsave"}="${id}">${mtg && s.has ? "実績を更新" : "実績を保存"}</button><button class="btn sm" data-actfixcancel>キャンセル</button>`;
  return `<div class="retime actfix" role="group" aria-label="実績修正"><div class="rthead"><b>実績修正: ${esc(s.title)}</b>${zone}</div><div class="rtrow">${date}${timeFieldHtml({ attr: "af", start: s.start, end: s.end, disabled: !!lock })}</div>${lock ? `<span class="note">${esc(lock)}</span>` : ""}<div class="acfoot"><div class="acbtns">${save}</div></div><div class="note">${mtg ? "" : "重なり・"}今より後の時間は、保存のときに断ります。</div></div>`;
};

/** 「今日へ」「この日へ」の入力欄の初期値: 見ている日が今日なら、開始は今を 15 分刻みに切り上げた時刻（urgentDefaultStart）。今日以外は 08:00。長さ 60 分 */
export const planDefault = (now, day = now.date) => ({ start: day === now.date ? urgentDefaultStart(now) : "08:00", minutes: 60 });

/** 見ている日が未来のとき、完了・実績を外すを押せなくする理由（閉じたプロジェクトの読み取り専用と同じ作法: disabled・title・行の注記） */
const FUTURE_REASON = "まだ始まっていない日です";
/** 見ている日の呼び名（文言用）: 今日なら「今日」、それ以外は「この日」 */
const dayLabelOf = (ctx) => (ctx.viewDay === ctx.today ? "今日" : "この日");
/** 作業中のタスクの「完了」を押せなくする理由 */
const RUN_REASON = "作業中です。先に終了するか、取り消してください";
/** 作業中の印の文: 開始の日が今日なら「作業中 09:00〜」、ほかは「12/6 23:00 から作業中」 */
export const runText = (run, today) => (run.date === today ? `作業中 ${run.start}〜` : `${fmtMD(run.date)} ${run.start} から作業中`);
/** 作業中の行の「終了」（runbtns）。終了できないとき（runningInfo の canFinish が偽）は、「終了」を押せなくして理由を title に出す。「取り消す」は行の下の欄（runPaneHtml） */
const runBtnsHtml = (data, now) => {
  const info = runningInfo(data, now);
  return `<span class="runbtns"><button class="btn primary" data-runfinish${info.canFinish ? "" : ` disabled title="${esc(info.reason)}"`}>終了</button></span>`;
};

/**
 * 作業中の行の下の欄（見ている日が今日の、data.running の行にだけ出す。画面の状態は持たない）。item は { kind: "task", task } か { kind: "meeting", meeting }。
 * タスクは、チェックリスト（項目があるときだけ。押すとすぐ保存。閉じたプロジェクトなら押せない）・状態の選択（rp-status。リスト・ガントと同じ statusCellHtml。待ち先の入力・Done の確認も、この中に出す）・「取り消す」。会議は「取り消す」だけ
 */
function runPaneHtml(data, item, ctx) {
  const t = item.kind === "task" ? item.task : null;
  const status = t ? statusCellHtml(t, { pendingWait: ctx.statusOpts.pendingWait, pendingDone: ctx.statusOpts.pendingDone, todayIds: new Set() }, false, { inline: true, lock: lockReason(data, t) }) : "";
  const body = t ? `${checklistOf(t).length > 0 ? checklistEditorHtml(t, { lock: lockReason(data, t) }) : ""}<div class="rp-status">${status}</div>` : "";
  return `<div class="runpane" role="group" aria-label="作業中">${body}<button class="btn" data-runcancel>取り消す</button></div>`;
}

/** 「今日へ」「この日へ」の入力欄（見ている日の予定の枠を足す）。値は plan（{ key, start, minutes }） */
function planForm(t, plan, dayLabel) {
  return `<div class="actform tdplan" role="group" aria-label="${dayLabel}へ入れる">
    ${timeFieldHtml({ attr: "tp", start: plan.start, len: plan.minutes })}
    <div style="display:flex;gap:6px;align-items:center"><button class="btn primary" data-tdplansave="${esc(t.id)}">${dayLabel}に入れる</button><button class="btn" data-tdplancancel>キャンセル</button></div>
  </div>`;
}

/** 催促の「次の回答予定日」で選べる日数 */
const CHASE_DAYS = [1, 2, 3, 5, 7];

/** 催促の入力欄。mode が done なら「催促した」の記録（次の回答予定日までの日数）、edit なら待ち先と回答予定日を直す。値は chase（{ key, mode, days, party, expected }） */
function chaseForm(t, chase) {
  const id = esc(t.id);
  const fields = chase.mode === "done"
    ? `<label>次の回答予定<select class="in" data-ch="days">${CHASE_DAYS.map((n) => `<option value="${n}"${n === +chase.days ? " selected" : ""}>${n} 日後</option>`).join("")}</select></label>`
    : `<label>待ち先<input class="in" data-ch="party" value="${esc(chase.party)}"></label><label>回答予定日${dateInputHtml({ value: chase.expected, attrs: 'data-ch="expected"', label: "回答予定日" })}</label>`;
  return `<div class="actform tdchaseform" role="group" aria-label="${chase.mode === "done" ? "催促の記録" : "待ち先・予定日を直す"}">
    ${fields}
    <div style="display:flex;gap:6px;align-items:center"><button class="btn primary" data-chasesave="${id}">${chase.mode === "done" ? "記録する" : "保存"}</button><button class="btn" data-chasecancel>キャンセル</button></div>
  </div>`;
}

/** 催促の組の 1 行（chaseTasks の 1 件） */
function chaseRow(data, r, chase) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const who = r.party.trim() ? `待ち先: ${esc(r.party)}` : "待ち先: 未設定";
  const when = r.lapsedDays != null ? `回答予定 ${esc(fmtMD(r.expected))} <span class="latenote">${overText(r.lapsedDays)}</span>` : `回答待ち ${r.waitedDays} 日`;
  return `<li class="td-row" data-chaserow="${id}">
    <div class="td-main"><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${suggestWaitHtml(data, t)}</div>
    <div class="td-meta"><span>${who} ・ ${when}</span></div>
    <div class="td-main"><button class="btn primary" data-chasedone="${id}">催促した</button><button class="btn" data-chaseedit="${id}">待ち先・予定日を直す</button></div>
    ${chase?.key === t.id ? chaseForm(t, chase) : ""}
  </li>`;
}

const progress = (r) => (r.checked ? `${r.checked.done}/${r.checked.total}` : "—");

/**
 * 完了の入力欄の結果の 1 行。チェックリストが全部済み（項目なしを含む）なら Done、残りがあれば今日の分（dayLabel の分）の実績だけ。
 * span は正しい実績の時刻（{ start, end }）か null（開始が空・入力が正しくない）。app.js も、時刻を入れるたびに、これで書き直す
 */
export function completeOutcome(t, span, dayLabel) {
  const time = span ? `${span.start}–${span.end}（${toMin(span.end) - toMin(span.start)} 分）` : "";
  if (allChecked(t)) return `→ このタスクは Done になります。${time ? `実績 ${time}を保存し、` : ""}未来の予定の枠があれば解除します`;
  const c = checklistCount(t);
  return `→ ${dayLabel}の分の実績 ${time || "（開始・終了を正しく入れると出ます）"}だけ記録します。状態は、実績の規則どおり（To Do・Waiting は In Progress になります）。チェック ${c.done}/${c.total}`;
}

/**
 * 完了の入力欄（1 つ）。チェックリスト（押すとすぐ保存。app.js）・日付・実績の時刻の部品・結果の 1 行・保存とキャンセル。
 * 種類は allChecked(t) で決める: 真なら Done（「Done にして保存」。開始を空にすると実績なし）、偽なら今日の分の実績だけ（「今日の分を記録」。開始・終了は必須）。
 * 初期値は、日付が day、時刻がその日のそのタスクの、始まった予定の枠（actual なし）の時刻（なければ空）。下書き（key が同じ）があれば、その値。
 * askDone が真なら、保存ボタンの下に「Done にしますか（未来の予定の枠 N 件も解除します）」の確認を出す（N が 0 ならかっこの文は出さない）
 */
function completeForm(data, t, day, todayDate, now, draft, askDone) {
  const dr = draft?.key === t.id ? draft : null, id = esc(t.id);
  const dayLabel = day === todayDate ? "今日" : "この日"; // 見ている日（day）が今日以外のとき「この日」
  const started = (s) => s.date < now.date || (s.date === now.date && s.start <= now.time); // 始まっていない枠の時刻は、実績に入れられないので初期値にしない
  const plan = (t.sessions ?? []).filter((s) => s.kind === "planned" && s.date === day && !s.actual && started(s)).sort((a, b) => a.start.localeCompare(b.start))[0];
  const start = dr ? dr.start : plan?.start ?? "", end = dr ? dr.end : plan?.end ?? "";
  const s = parseClock(start), e = parseClock(end), span = s && e && toMin(e) > toMin(s) ? { start: s, end: e } : null;
  const done = allChecked(t), n = futurePlanned(data, t.id, now).length;
  const ask = askDone ? `<div class="tdaskdone" role="group" aria-label="Done の確認"><span class="note">Done にしますか${n ? `（未来の予定の枠 ${n} 件も解除します）` : ""}</span><button class="btn primary" data-tddoneok="${id}">Done にする</button><button class="btn" data-tddoneno>やめる</button></div>` : "";
  return `<div class="actform tdform" role="group" aria-label="完了の入力">
    <div class="tf-cks">${checklistEditorHtml(t)}${checklistCount(t).open ? `<button class="btn" data-tdckall="${id}">残りをすべてチェック</button>` : ""}</div>
    <label>日付${dateInputHtml({ value: dr ? dr.date : day, attrs: 'data-tf="date"', label: "実績の日付" })}</label>
    ${timeFieldHtml({ attr: "tf", start, end, allowEmptyStart: done, note: done ? "開始を空にすると、実績なしで Done にします" : "" })}
    <p class="note tdout" data-tdout>${esc(completeOutcome(t, span, dayLabel))}</p>
    <div class="tdbtns"><button class="btn primary" data-tdsave="${id}">${done ? "Done にして保存" : `${dayLabel}の分を記録`}</button><button class="btn" data-tdcancel>キャンセル</button></div>
    ${ask}
  </div>`;
}

/**
 * 一覧の 1 行（この日の予定と候補で共通）。r.slots があれば（この日の予定）、その日の枠の時刻と札を足す。完了の入力欄は、開いた組（ctx.col）の行にだけ出す。「今日へ」とその入力欄、「この日の予定」へのドラッグ（data-tdrag）は、候補（week）の未完了の行にだけ出す。
 * ctx.plain（週表示の候補）なら、未完了の行はカレンダーへのドラッグ（data-dragtask）だけ。「今日へ」・完了・件名の編集・入力欄は出さない。
 * 未完了の行は、カレンダーへもドラッグできる（data-dragtask）。この日の予定の行は、枠ごとに「予定変更」（予定の枠。data-rtopen）と「実績修正」（実績のある枠。data-actfix）を付け、ctx.retime・ctx.actFix の枠の下に、その欄を出す。
 * 見ている日が今日の行は、「開始」（canStart）か、作業中のタスクなら「終了」と、行の下の作業中の欄（runPaneHtml。「取り消す」はこの中）。作業中のタスクは「完了」を押せず、完了の入力欄を出さない。
 * 作業中の行（running）は、札（作業中の印も）と理由を 2 行目（td-pills）へ移し、1 行目は件名（「…」で縮む）とボタンだけにする（「終了」が次の行へ落ちないように）。
 * 未来の予定の枠を解除する確認（pendingDone）も、この日の予定の行に出す（行の「編集」の窓を開いているタスクは、その窓の状態の欄に、作業中の欄のある行は、その欄の中に出す）
 */
function row(data, r, ctx, why = []) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const done = t.status === "Done";
  const run = r.slots && data.running?.kind === "task" && data.running.taskId === t.id ? data.running : null; // 作業中のタスクの行
  const open = ctx.open === t.id && ctx.openCol === ctx.col && !run;
  const canPlan = ctx.col === "week" && !ctx.plain && !isClosed(t), planOpen = canPlan && ctx.plan?.key === t.id;
  const rtSlot = r.slots ? r.slots.find((s) => s.id === ctx.retime) : null;
  const afSlot = r.slots ? r.slots.find((s) => s.id === ctx.actFix) : null;
  const pane = !!run && ctx.day === ctx.today; // 作業中の欄（runPaneHtml）を出す行
  const still = !open && !planOpen && !rtSlot && !afSlot && !pane; // 入力欄を開いた行（作業中の欄を含む）は、欄の文字を選べるよう動かさない
  const drag = canPlan && still ? ` draggable="true" data-tdrag="${id}" data-dragtask="${id}"` : !isClosed(t) && still ? ` draggable="true" data-dragtask="${id}"` : ""; // 「この日の予定」へドラッグして「今日へ」。カレンダーへも
  const todayDone = r.slots && !isClosed(t) && r.slots.some((s) => s.kind === "actual" || s.actual); // 今日の実績があれば「今日の分は記録済み」（保存する値は持たない）
  const future = !!r.slots && ctx.day > ctx.today, off = future ? ` disabled title="${FUTURE_REASON}"` : "";
  const doneOff = off || (run ? ` disabled title="${RUN_REASON}"` : "");
  const late = lateInfoOf(data, t, ctx.today);
  const dayLabel = dayLabelOf(ctx);
  const isToday = !!r.slots && ctx.day === ctx.today;
  const runBtns = !isToday ? "" : run ? runBtnsHtml(data, ctx.now) : !done && canStart(data, { kind: "task", taskId: t.id }, ctx.now).ok ? `<button class="btn primary" data-runstart="task:${id}">開始</button>` : "";
  const slotBtns = (s) => // 予定の枠は「予定変更」、実績のある枠（予定の枠の実績・実績だけの枠）は「実績修正」
    (s.kind === "planned" ? `<button class="btn tdrt" data-rtopen="${esc(s.id)}" aria-expanded="${s.id === ctx.retime}" aria-label="${esc(s.start)} の枠の予定変更">予定変更</button>` : "") +
    (s.kind === "actual" || s.actual ? `<button class="btn tdrt" data-actfix="${esc(s.id)}" aria-expanded="${s.id === ctx.actFix}" aria-label="${esc(s.actual?.start ?? s.start)} の実績修正"${off}>実績修正</button>` : "");
  const real = afSlot && (t.sessions ?? []).find((x) => x.id === afSlot.id); // 確認の文は、行の種別でなく、実際の枠の種別で分ける
  const act = afSlot?.actual ? { date: afSlot.actual.date ?? afSlot.date, start: afSlot.actual.start, end: afSlot.actual.end } : afSlot && { date: afSlot.date, start: afSlot.start, end: afSlot.end };
  const focus = r.slots && ctx.highlight === `task:${t.id}`;
  const pills = `${suggestWaitHtml(data, t)}${lateBadgesHtml(late)}${statusPill(t)}${r.waiting ? `<span class="pill wait">前のタスク待ち</span>` : ""}${run ? `<span class="pill runpill">${esc(runText(run, ctx.today))}</span>` : ""}`;
  const runWhy = run && !done ? `<span class="note tdwhy">${RUN_REASON}</span>` : "";
  return `<li class="td-row${r.slots ? " tkrow" : ""}${done ? " closed" : ""}${todayDone ? " part" : ""}${late.overdue || late.lapsed ? " late" : ""}${focus ? " focus" : ""}${run ? " running" : ""}"${drag} data-tdrow="${id}">
    <div class="td-main">${todayDone ? `<span class="regchk" title="${dayLabel}の分は記録済み" aria-label="${dayLabel}の分は記録済み">✓</span>` : ""}${r.slots ? `<span class="kindtag task">タスク</span>` : ""}<span class="pj">${proj}</span>${ctx.plain ? `<span class="td-title">${esc(t.title)}</span>` : `<button class="td-title g-name" data-gedit="${id}" aria-haspopup="dialog" title="クリックで編集">${esc(t.title)}</button>`}${run ? "" : pills}${runBtns}${done || ctx.col === "week" ? "" : `<button class="btn${todayDone || run ? "" : " primary"}" data-tdopen="${id}" data-tdcol="${ctx.col}" aria-expanded="${open}"${doneOff}>完了</button>`}${canPlan ? `<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">${dayLabel}へ</button>` : ""}</div>
    ${run ? `<div class="td-pills">${pills}${runWhy}</div>` : ""}${future ? `<span class="note tdwhy">${FUTURE_REASON}</span>` : ""}
    ${r.slots ? `<div class="td-slots mono">${r.slots.map((s) => slotHtml(s, ctx.now, ctx.actuals) + slotBtns(s)).join("")}</div>` : ""}${pane ? runPaneHtml(data, { kind: "task", task: t }, ctx) : ""}
    ${rtSlot && rtSlot.kind === "planned" ? retimeForm({ ...rtSlot, title: t.title }, { lock: lockReason(data, t) }) : ""}${real ? actualFixForm({ id: afSlot.id, title: t.title, kind: real.kind, ...act }, { lock: lockReason(data, t) }) : ""}${r.slots && !pane && ctx.statusOpts.pendingDone?.id === t.id ? doneAskHtml(ctx.statusOpts.pendingDone) : ""}
    ${why.length ? `<div class="td-why">${why.map(esc).join("・")}</div>` : ""}
    <div class="td-meta">${t.due ? dueLateHtml(fmtMD(t.due), late) : ""}${r.checked ? `<span>チェック <b class="mono">${progress(r)}</b></span>` : ""}<span>予定 <b class="mono">${r.planned}</b> 分</span><span>実績 <b class="mono">${r.actual}</b> 分</span></div>
    ${open ? completeForm(data, t, ctx.day, ctx.today, ctx.now, ctx.draft, ctx.askDoneForm?.id === t.id) : planOpen ? planForm(t, ctx.plan, dayLabel) : ""}
  </li>`;
}

/** スケジュールの右の列の「この日の予定に登録済み」の短い行。今日の枠・完了・編集は「この日の予定」の行にあるので、二重に出さない（✓・件名・「もう 1 枠入れる」とその入力欄だけ） */
function regdRow(data, r, ctx) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const planOpen = ctx.plan?.key === t.id;
  return `<li class="td-row regd"${planOpen ? "" : ` draggable="true" data-tdrag="${id}" data-dragtask="${id}"`} data-regdrow="${id}">
    <div class="td-main"><span class="regchk" title="この日の予定に登録済み" aria-label="この日の予定に登録済み">✓</span><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${suggestWaitHtml(data, t)}<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">もう 1 枠入れる</button></div>
    ${planOpen ? planForm(t, ctx.plan, dayLabelOf(ctx)) : ""}
  </li>`;
}

/** 会議の設定の欄（行の下）。プロジェクトの選択だけ（自動の規則か、手で選ぶ。選ぶとその場で保存。結線は app.js） */
function meetingSetForm(data, m) {
  const projects = data.projects ?? [];
  const autoId = matchProject(m.title, (data.settings?.projectRules ?? []).filter((r) => projects.some((p) => p.id === r.projectId)));
  const autoName = projects.find((p) => p.id === autoId)?.name ?? "未設定";
  const cur = m.projectBy === "manual" ? m.projectId : "";
  const opts = [`<option value=""${cur === "" ? " selected" : ""}>自動（規則）→ ${esc(autoName)}</option>`, ...projects.map((p) => `<option value="${esc(p.id)}"${cur === p.id ? " selected" : ""}>${esc(p.name)}</option>`)].join("");
  return `<div class="mtgform mtgset" role="group" aria-label="会議の設定"><label>プロジェクト<select class="in" data-mt="projectId" data-mtid="${esc(m.id)}" aria-label="会議のプロジェクト">${opts}</select></label><p class="note" style="flex-basis:100%;margin:0">件名・日付・時刻は、予定表から取った会議のもので、変えられません。</p></div>`;
}

/**
 * 「この日の予定」の会議の行（data-mtgrow）。件名・時刻・プロジェクト名・実績・作業中の印と、ボタン（開始か終了、実績修正、参加しない、会議の設定）。作業中なら、行の下に「取り消す」だけの作業中の欄（runPaneHtml）。
 * 作業中の会議の行（running）は、作業中の印を 2 行目（td-pills）へ移す（タスクの行と同じ）。
 * 実績のある（確認済みの）会議は rec（登録済みの行と同じグレーと ✓ のバッジ）。参加しない会議は、取り消し線（skip）で「参加に戻す」だけ。「開始」は今日の行で canStart を満たす会議、「実績修正」は始まった会議。ctx.actFix が m:<ID> なら実績修正の欄、ctx.mtgSet が ID なら会議の設定の欄を、行の下に出す
 */
function meetingRow(data, m, ctx) {
  const id = esc(m.id), now = ctx.now, key = `m:${m.id}`;
  const run = data.running?.kind === "meeting" && data.running.eventId === m.id ? data.running : null;
  const has = m.confirmed === true; // 確認済み = 実績を持つ（枠の actual と同じ扱い）
  const started = m.date < now.date || (m.date === now.date && m.start <= now.time);
  const span = meetingActualSpan(m);
  const pname = (data.projects ?? []).find((p) => p.id === m.projectId)?.name;
  let btns = `<button class="btn" data-mtgunskip="${id}">参加に戻す</button>`;
  if (!m.skip) {
    const runB = ctx.day !== ctx.today ? "" : run ? runBtnsHtml(data, now) : canStart(data, { kind: "meeting", eventId: m.id }, now).ok ? `<button class="btn primary" data-runstart="meeting:${id}">開始</button>` : "";
    const fix = started ? `<button class="btn" data-mtgfix="${id}" aria-expanded="${ctx.actFix === key}">実績修正</button>` : "";
    btns = `${runB}${fix}<button class="btn" data-mtgskip="${id}">参加しない</button><button class="btn" data-mtgset="${id}" aria-expanded="${ctx.mtgSet === m.id}">会議の設定</button>`;
  }
  const pills = `${m.skip ? `<span class="pill off">参加しない</span>` : ""}${run ? `<span class="pill runpill">${esc(runText(run, ctx.today))}</span>` : ""}`;
  const fixForm = !m.skip && started && ctx.actFix === key ? actualFixForm({ id: m.id, title: m.title, kind: "meeting", date: m.date, start: span.start, end: span.end, has }) : "";
  return `<li class="td-row mtgrow${m.skip ? " skip" : has ? " rec" : ""}${ctx.highlight === `meeting:${m.id}` ? " focus" : ""}${run ? " running" : ""}" data-mtgrow="${id}">
    <div class="td-main">${has && !m.skip ? `<span class="regchk" title="この会議は記録済み" aria-label="この会議は記録済み">✓</span>` : ""}<span class="kindtag mtg">会議</span><span class="pj">${pname ? esc(pname) : "プロジェクト未設定"}</span><span class="td-title"${run ? ` title="${esc(m.title)}"` : ""}>${esc(m.title)}</span>${run ? "" : pills}${btns}</div>
    ${run ? `<div class="td-pills">${pills}</div>` : ""}
    <div class="td-meta"><span>会議 <b class="mono">${esc(m.start)}–${esc(m.end)}</b></span>${has && !m.skip ? `<span class="mono">実績 ${esc(span.start)}–${esc(span.end)}</span>` : ""}</div>
    ${!m.skip && ctx.day === ctx.today && run ? runPaneHtml(data, { kind: "meeting", meeting: m }, ctx) : ""}${fixForm}${!m.skip && ctx.mtgSet === m.id ? meetingSetForm(data, m) : ""}
  </li>`;
}

/** 行の部品に渡す状態（候補とこの日の予定で共通）。opts は renderSideFull と同じ */
const baseCtx = (data, today, opts) => {
  const { now, open = null, col = "week", draft = null, plan = null, pendingWait = null, pendingDone = null, askDoneForm = null, retime = null, actFix = null, mtgSet = null, mtgSkipped = null, highlight = null, showSkipped = false } = opts;
  return { plain: false, today, open, openCol: col, draft, askDoneForm, plan, now, actuals: actualSlots(data), retime, actFix, mtgSet, mtgSkipped, highlight, showSkipped, statusOpts: { pendingWait, pendingDone, todayIds: new Set() } };
};

/**
 * 「この日の予定」の一覧（<ul>）と、タスクの行が無いときの案内だけ（見出しは呼び出し側）。day の、タスクの行（todayTasks）と会議の行（data.events）を時刻順に並べる（同じ時刻は会議が先）。
 * 完了したタスクと参加しない会議は、最下部の組（組の中も時刻順）。タスクの時刻は、その日の最初の枠の開始（実績がその日なら実績の開始。その日の枠が無い作業中のタスクは、作業中の開始）。
 * 参加しない会議は、opts.showSkipped が真か、opts.mtgSkipped（Set。参加しないを押した直後の会議 ID）にあるときだけ出す。
 * opts は renderSideFull と同じ（now・open・col・draft・askDoneForm・retime・actFix・mtgSet・mtgSkipped・highlight・showSkipped・pendingDone）。
 * opts.weekView（週表示の「選んだ日の予定」）なら、案内は「候補をカレンダーへドラッグします」（「今日へ」は無い）
 */
export function dayPlanHtml(data, today, day, opts) {
  const ctx = { ...baseCtx(data, today, opts), col: "today", day, viewDay: day };
  const at = (s) => (s.actual?.date === day ? s.actual.start : s.start);
  const trows = todayTasks(data, day);
  const items = [
    ...trows.map((r, i) => ({ low: r.task.status === "Done", time: r.slots.length ? at(r.slots[0]) : data.running.start, mtg: 1, i, html: row(data, r, ctx) })),
    ...(data.events ?? []).filter((m) => m.date === day && (!m.skip || ctx.showSkipped || ctx.mtgSkipped?.has(m.id)))
      .map((m, i) => ({ low: !!m.skip, time: m.start, mtg: 0, i, html: meetingRow(data, m, ctx) })),
  ].sort((a, b) => a.low - b.low || a.time.localeCompare(b.time) || a.mtg - b.mtg || a.i - b.i);
  const guide = opts.weekView ? "候補をカレンダーへドラッグします" : `候補から「${dayLabelOf(ctx)}へ」を押すか、カレンダーへドラッグします`;
  return (items.length ? `<ul class="tdlist">${items.map((x) => x.html).join("")}</ul>` : "") + (trows.length ? "" : `<p class="muted">この日に予定のあるタスクはありません。${guide}。</p>`);
}

/** 完了の入力欄の下書き → completeTask の入力（状態はいつも Done）。開始が空なら、日付・終了が入っていても実績は送らない（長さ・終了は無視する）。開始があって終了が空なら送って、completeTask の検査で止める */
export const completeInput = (dr) => ({ actual: dr.start ? { date: dr.date, start: dr.start, end: dr.end } : undefined, status: "Done" });

/**
 * 右の列の中身: 週の候補の一覧（list）・今日の行の一覧（tlist）・催促の組（chasePanel）・週の移動（nav）。opts は renderSideFull と同じ。
 * 登録済みの組は短い行（regdRow）にする。opts.plain（週表示）なら、登録済みの組に分けず、候補の行はドラッグだけの簡素な行にする
 */
function todoParts(data, today, opts) {
  const { plain = false, week, chase = null } = opts;
  const weekEnd = addDays(week, 6);
  const day = opts.day ?? today; // 見ている日（省略は今日）
  const ctx = { ...baseCtx(data, today, opts), plain, col: "week", day: today >= week && today <= weekEnd ? today : week, viewDay: day };
  const rows = weekTasks(data, week, today);
  const ranked = rankTasks(data, today);
  const rank = new Map(ranked.map((k, i) => [k.taskId, i]));
  const todo = rows.filter((r) => r.group !== "done").sort((a, b) => (rank.get(a.task.id) ?? Infinity) - (rank.get(b.task.id) ?? Infinity)); // 順位に無い行は、元の順のまま末尾
  const closed = rows.filter((r) => r.group === "done");
  const trows = todayTasks(data, day);
  const inToday = new Set(trows.map((r) => r.task.id)); // 「この日の予定」に登録済み（見ている日に枠がある）のタスク
  const fresh = plain ? todo : todo.filter((r) => !inToday.has(r.task.id)), regd = plain ? [] : todo.filter((r) => inToday.has(r.task.id));
  const whyOf = (r) => [...(r.group === "scheduled" ? ["今週に予定あり"] : []), ...restReasons(ranked[rank.get(r.task.id)]?.reasons ?? [])];
  const list = rows.length
    ? (fresh.length ? `<ul class="tdlist">${fresh.map((r) => row(data, r, ctx, whyOf(r))).join("")}</ul>` : "") + (regd.length ? `<h3>この日の予定に登録済み（${regd.length} 件）</h3><ul class="tdlist">${regd.map((r) => regdRow(data, r, ctx)).join("")}</ul>` : "") + (closed.length ? `<h3>完了</h3><ul class="tdlist">${closed.map((r) => row(data, r, ctx)).join("")}</ul>` : "")
    : `<p class="muted">この週のタスクはありません。</p>`;
  const tlist = plain ? "" : dayPlanHtml(data, today, day, opts);
  const crows = chaseTasks(data, today);
  const chasePanel = crows.length
    ? `<section class="panel tdchase" aria-label="催促"><h2>催促（${crows.length} 件）</h2><ul class="tdlist">${crows.map((r) => chaseRow(data, r, chase)).join("")}</ul></section>`
    : "";
  const nav = `<div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-tdweek="-1" aria-label="前の週">←</button><button class="btn" data-tdweek="1" aria-label="次の週">→</button><button class="btn" data-tdweek-today>今週</button><strong style="margin-left:6px">${fmtMD(week)}〜${fmtMD(weekEnd)} の週</strong></div></div>`;
  return { list, tlist, chasePanel, nav };
}

/**
 * スケジュール画面の右の列（完全版）: 「この日の予定」（dayPlanHtml。見ている日のタスクの行と会議の行。ドロップ先）・「催促」・「この週のタスク候補」（登録済みの組・完了の組。週の移動は無い）。催促の帯 → 2 列（この日の予定・候補）の並び。
 * 入力欄は data-td*・data-tf・data-tp・data-ch（結線は app.js）
 * @param opts.week  候補の週の月曜日
 * @param opts.day   見ている日（省略は today）。「この日の予定」・登録済みの組・「この日へ」の文言と入力欄の初期値・完了の入力欄の日付は、この日。催促・候補の並びと理由は today の基準
 * @param opts.now   {date, time} 未来の予定の枠の判定
 * @param opts.open  完了の入力欄を開いているタスクの ID か null
 * @param opts.col   入力欄を開いた組（"today" か "week"。省略は "week"）。この組の行にだけ出す
 * @param opts.draft 完了の入力欄の下書き（{ key: タスクの ID, date, start, end }）か null
 * @param opts.askDoneForm 完了の入力欄の「Done にしますか」の確認を出しているタスク（{ id }）か null
 * @param opts.plan  「今日へ」の入力欄（{ key: タスクの ID, start, minutes }）か null。候補の行にだけ出す
 * @param opts.chase 催促の入力欄（{ key: タスクの ID, mode: "done"|"edit", days, party, expected }）か null。催促の組の行にだけ出す
 * @param opts.retime 「予定変更」を開いている枠の ID か null
 * @param opts.actFix 「実績修正」を開いている枠の ID か、会議なら "m:<会議 ID>"
 * @param opts.mtgSet 「会議の設定」を開いている会議 ID / opts.mtgSkipped 参加しないを押した直後の会議 ID の Set / opts.showSkipped 参加しない会議を出すか / opts.highlight 強調する行（"task:<ID>"・"meeting:<ID>"）
 */
export function renderSideFull(data, today, opts) {
  const p = todoParts(data, today, opts);
  const day = opts.day ?? today, dayLabel = day === today ? "今日" : "この日";
  return `<div class="side full dayright">
    ${p.chasePanel}
    <div class="dcols">
      <section class="panel todaytasks tdtoday" data-tddrop aria-labelledby="h-td"><h2 id="h-td">この日の予定（${fmtMD(day)}）</h2>${p.tlist}</section>
      <section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${p.list}<p class="note" style="margin:10px 0 0">候補の行を「この日の予定」へ落とすと、「${dayLabel}へ」の入力欄が開きます。カレンダーへドラッグしても置けます(15分刻み・長さ1時間)。この日の予定の行からも、同じタスクをもう 1 つ置けます。配置済みの枠もドラッグで移動できます。</p></section>
    </div>
  </div>`;
}

/**
 * 週表示の右の列: 「この週のタスク候補」だけ（週の移動・一覧・注記）。候補の行は、カレンダーへドラッグするだけ。
 * @param opts.week 候補の週の月曜日 / opts.now {date, time}
 */
export function renderWeekSide(data, today, opts) {
  const p = todoParts(data, today, { ...opts, plain: true });
  return `<div class="side full wkside">
    <section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${p.nav}${p.list}<p class="note" style="margin:10px 0 0">候補の行を、カレンダーへドラッグすると、その時刻に予定の枠を置けます。</p></section>
  </div>`;
}
