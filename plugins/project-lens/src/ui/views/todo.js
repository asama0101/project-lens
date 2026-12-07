// スケジュール画面の日表示の右の列（renderSideFull）: Waiting の催促の組、表示中の週のタスク候補（weekTasks のうち未完了を、理由の組（期限超過・今週の期限・今週に予定あり。candidateGroups）に分け、組の中は優先順位 rankTasks の順、理由つき。この日に登録済み・完了は、閉じた 1 行。開閉は opts.cgOpen）、行の「今日へ」・催促・編集の入力欄。週の見返しは稼働画面（views/workload.js）。操作の結線は app.js（data-td*・data-tp*）。
// 日表示の時間軸の上の作業中の帯（runBandHtml。今日の日表示で作業中のときだけ。置き場は schedule.js の #runband）も、ここに置く。
// タスク追加の入力欄と、予定変更（retimeForm）・実績修正（actualFixForm）のその場入力（.inl）も、ここに置く。ファイル名は、なくした ToDo タブの名残（改名はしない）。
// 週表示の「選んだ日の予定」（dayPlanHtml。見ている日のタスクの行（todayTasks）と会議の行を時刻順に）の行のボタン・欄の属性（結線は app.js）:
//   開始 data-runstart="task:<タスク ID>" / "meeting:<会議 ID>"、終了 data-runfinish、取り消す data-runcancel（作業中は 1 つなので値なし。作業中の欄 .runpane の中。日表示は作業中の帯 runBandHtml）
//   予定変更 data-rtopen="<枠 ID>"（その枠の時刻の行が retimeForm に変わる: data-rt=date|start|len|end・data-retimesave・data-retimecancel、その横に この枠を削除 data-delsess="<枠 ID>"（確認なし。押すとすぐ消す））
//   実績修正（タスク）data-actfix="<枠 ID>"（その枠の時刻の行が actualFixForm に変わる: data-af=date|start|len|end・data-actfixsave="<枠 ID>"・data-actfixcancel、その横に 実績を外す data-actremove="<枠 ID>"）
//   実績修正（会議）data-mtgfix="<会議 ID>"（会議の行の時刻の行が変わる: data-af=start|len|end・data-mtgfixsave="<会議 ID>"・data-actfixcancel、その横に 実績を消す data-mtgclear="<会議 ID>"）
//   参加しない data-mtgskip="<会議 ID>"、参加に戻す data-mtgunskip="<会議 ID>"、会議の設定 data-mtgset="<会議 ID>"（欄: <select data-mt="projectId" data-mtid="<会議 ID>">）
//   行を引く属性: タスクの行 data-tdrow、会議の行 data-mtgrow
import { addDays, toMin, toHHMM } from "../../core/dates.js";
import { rankTasks, meetingActualSpan } from "../../core/schedule.js";
import { matchProject } from "../../core/rules.js";
import { weekTasks, todayTasks, chaseTasks, candidateGroups } from "../../core/week.js";
import { actualSlots, ACTUAL_PLAN_FIXED } from "../../core/sessions.js";
import { isClosed, lockReason, editLockReason } from "../../core/schema.js";
import { timeFieldHtml } from "../timefield.js";
import { canStart, runningInfo, elapsedText, dueNowItems } from "../running.js";
import { checklistOf } from "../../core/checklist.js";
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
 * その場入力（.inl）の形: 1 行目（.inl-r1。部品の間で折り返す）に日付と時刻の部品、2 行目（.inl-r2。折り返さない）に「保存」「キャンセル」と、予定変更は「この枠を削除」・実績修正は「実績を外す」（会議は「実績を消す」）、最後に案内の文
 */
const inlHtml = (kind, label, date, field, btns, why) =>
  `<div class="inl" data-inl="${kind}" role="group" aria-label="${label}"><div class="inl-r1">${date}${field}</div><div class="inl-r2">${btns}</div>${why ? `<span class="note">${esc(why)}</span>` : ""}</div>`;
/** その場入力の日付の入力欄（attr は rt か af） */
const inlDate = (attr, value, off) => `<input class="in inl-date" type="text" inputmode="numeric" autocomplete="off" data-${attr}="date" value="${esc(value)}" placeholder="2026-10-20" aria-label="日付"${off ? " disabled" : ""}>`;

/**
 * 「予定変更」のその場入力（行の、その枠の時刻の行に置く）。s は予定の枠。値は、保存を押したときに画面から読む（app.js）。
 * 「保存」「キャンセル」の横に「この枠を削除」（この枠だけ）。確認を出さない（押すとすぐ実行する）。
 * 実績（actual）を持つ枠は、行に「予定変更」のボタンを出さない（開いている間に実績が入った枠のために、入力欄・保存・「この枠を削除」を無効にして案内を出す）。opts.lock は、完了したプロジェクトのタスクの理由（あれば、同じく押せなくして理由を出す）。
 * opts.draft（{ date, start, len, end }）があれば、欄の値をそれにする（日表示の浮かぶカードの、描き直しをまたいだ入力途中の値。週表示は渡さない）
 */
export const retimeForm = (s, { lock = null, draft = null } = {}) => {
  const hasAct = !!s.actual, off = hasAct || lock, id = esc(s.id);
  const why = hasAct ? ACTUAL_PLAN_FIXED : lock ?? "";
  const dis = off ? ` disabled${why ? ` title="${esc(why)}"` : ""}` : "";
  const btns = `<button class="btn sm primary" data-retimesave="${id}"${dis}>保存</button><button class="btn sm" data-retimecancel>キャンセル</button><button type="button" class="btn sm danger" data-delsess="${id}"${dis}>この枠を削除</button>`;
  return inlHtml("rt", "予定変更", inlDate("rt", draft?.date ?? s.date, off), timeFieldHtml({ attr: "rt", start: draft?.start ?? s.start, end: draft?.end ?? s.end, len: draft?.len, disabled: !!off }), btns, why);
};

/**
 * 「実績修正」のその場入力（行の、その枠の時刻の行に置く。会議は、会議の行の時刻の行）。日付・時刻の部品（data-af）・「保存」「キャンセル」「実績を外す」（確認なし。押すとすぐ外す）。
 * s は { id, kind, date, start, end }（実績の日付・時刻）。kind は実際の枠の種別（"planned" は予定の枠の実績、"actual" は実績だけの枠）。
 * kind が "meeting" なら会議: 日付は会議の日で固定（文字）、s.has（実績あり）のときだけ「保存」「キャンセル」の横に「実績を消す」（確認なし。実績が無ければ出さない）。
 * opts.lock は、完了したプロジェクトのタスクの理由（あれば、押せなくして理由を出す）。opts.draft は retimeForm と同じ
 */
export const actualFixForm = (s, { lock = null, draft = null } = {}) => {
  const id = esc(s.id), mtg = s.kind === "meeting", dis = lock ? ` disabled title="${esc(lock)}"` : "";
  const date = mtg ? `<span class="inl-day">${esc(fmtMD(s.date))}(${wdJa(s.date)})</span>` : inlDate("af", draft?.date ?? s.date, lock);
  const btns = `<button class="btn sm primary" ${mtg ? "data-mtgfixsave" : "data-actfixsave"}="${id}"${dis}>保存</button><button class="btn sm" data-actfixcancel>キャンセル</button>`;
  const clear = mtg && !s.has ? "" : `<button type="button" class="btn sm danger" ${mtg ? "data-mtgclear" : "data-actremove"}="${id}"${dis}>${mtg ? "実績を消す" : "実績を外す"}</button>`;
  return inlHtml("af", "実績修正", date, timeFieldHtml({ attr: "af", start: draft?.start ?? s.start, end: draft?.end ?? s.end, len: draft?.len, disabled: !!lock }), btns + clear, lock);
};

/** 「今日へ」「この日へ」の入力欄の初期値: 見ている日が今日なら、開始は今を 15 分刻みに切り上げた時刻（urgentDefaultStart）。今日以外は 08:00。長さ 60 分 */
export const planDefault = (now, day = now.date) => ({ start: day === now.date ? urgentDefaultStart(now) : "08:00", minutes: 60 });

/** 見ている日が未来のとき、実績修正を押せなくする理由（閉じたプロジェクトの読み取り専用と同じ作法: disabled・title・行の注記） */
const FUTURE_REASON = "まだ始まっていない日です";
/** 見ている日の呼び名（文言用）: 今日なら「今日」、それ以外は「この日」 */
const dayLabelOf = (ctx) => (ctx.viewDay === ctx.today ? "今日" : "この日");
/** 作業中の印の文: 開始の日が今日なら「作業中 09:00〜」、ほかは「12/6 23:00 から作業中」 */
export const runText = (run, today) => (run.date === today ? `作業中 ${run.start}〜` : `${fmtMD(run.date)} ${run.start} から作業中`);
/** 会議が始まっているか（開始が今より前）。「実績修正」を出す条件 */
const meetingStarted = (m, now) => m.date < now.date || (m.date === now.date && m.start <= now.time);

/**
 * タスク・会議のボタンの出る条件（行と日表示の枠が、ここで同じに決める）。item は { kind: "task", task, slot }（slot は todayTasks の枠 { id, kind, actual }。行の単位では null）か { kind: "meeting", meeting }。ctx は { day, today, now }。
 * 戻り: start・cancel・retime・skip・unskip・set は真偽。finish・actFix は、出さないとき null、出すときは { reason }（reason が空でなければ、押せなくして title に出す）
 */
export function dayActions(data, item, ctx) {
  const isToday = ctx.day === ctx.today;
  const none = { start: false, finish: null, cancel: false, retime: false, actFix: null, skip: false, unskip: false, set: false };
  if (item.kind === "task") {
    const t = item.task, slot = item.slot;
    const run = data.running?.kind === "task" && data.running.taskId === t.id;
    const info = isToday && run ? runningInfo(data, ctx.now) : null;
    return {
      ...none,
      start: isToday && !run && t.status !== "Done" && canStart(data, { kind: "task", taskId: t.id }, ctx.now).ok,
      finish: info ? { reason: info.canFinish ? "" : info.reason } : null,
      cancel: isToday && run,
      retime: !!slot && slot.kind === "planned" && !slot.actual,
      actFix: slot && (slot.kind === "actual" || slot.actual) ? { reason: ctx.day > ctx.today ? FUTURE_REASON : "" } : null,
    };
  }
  const m = item.meeting;
  if (m.skip) return { ...none, unskip: true };
  const run = data.running?.kind === "meeting" && data.running.eventId === m.id;
  const info = isToday && run ? runningInfo(data, ctx.now) : null;
  return {
    ...none,
    start: isToday && !run && canStart(data, { kind: "meeting", eventId: m.id }, ctx.now).ok,
    finish: info ? { reason: info.canFinish ? "" : info.reason } : null,
    cancel: isToday && run,
    actFix: meetingStarted(m, ctx.now) ? { reason: "" } : null,
    skip: true,
    set: true,
  };
}

/** 週表示の作業中の行の「終了」（runbtns）。終了できないとき（runningInfo の canFinish が偽）は、「終了」を押せなくして理由を title に出す。「取り消す」は行の下の欄（runPaneHtml） */
const runBtnsHtml = (finish) =>
  `<span class="runbtns"><button class="btn primary" data-runfinish${finish.reason ? ` disabled title="${esc(finish.reason)}"` : ""}>終了</button></span>`;

/**
 * 作業中の行の下の欄（見ている日が今日の、data.running の行にだけ出す。画面の状態は持たない）。item は { kind: "task", task } か { kind: "meeting", meeting }。
 * タスクは、チェックリスト（項目があるときだけ。押すとすぐ保存。閉じたプロジェクトなら押せない）・状態の選択（rp-status。リスト・ガントと同じ statusCellHtml。待ち先の入力・Done の確認も、この中に出す）・「取り消す」。会議は「取り消す」だけ
 */
function runPaneHtml(data, item, ctx) {
  const t = item.kind === "task" ? item.task : null;
  const status = t ? statusCellHtml(t, { pendingWait: ctx.statusOpts.pendingWait, pendingDone: ctx.statusOpts.pendingDone }, false, { inline: true, lock: lockReason(data, t) }) : "";
  const body = t ? `${checklistOf(t).length > 0 ? checklistEditorHtml(t, { lock: editLockReason(data, t), ticks: !lockReason(data, t) }) : ""}<div class="rp-status">${status}</div>` : "";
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
 * 一覧の 1 行（選んだ日の予定と候補で共通）。r.slots があれば（選んだ日の予定）、その日の枠の時刻と札を足す。「今日へ」とその入力欄は、候補（week）の未完了の行にだけ出す。
 * ctx.plain（週表示の候補）なら、未完了の行はカレンダーへのドラッグ（data-dragtask）だけ。「今日へ」・件名の編集・入力欄は出さない。
 * 未完了の行は、時間軸・カレンダーへドラッグできる（data-dragtask）。選んだ日の予定の行は、枠ごとに「予定変更」（予定の枠。data-rtopen）と「実績修正」（実績のある枠。data-actfix）を付け、ctx.retime・ctx.actFix の枠の時刻の行（と枠のボタン）を、その場入力に置き換える。
 * 見ている日が今日の行は、「開始」（canStart）か、作業中のタスクなら「終了」と、行の下の作業中の欄（runPaneHtml。「取り消す」はこの中）。
 * 作業中の行（running）は、札（作業中の印も）を 2 行目（td-pills）へ移し、1 行目は件名（「…」で縮む）とボタンだけにする（「終了」が次の行へ落ちないように）。
 * 未来の予定の枠を解除する確認（pendingDone）も、選んだ日の予定の行に出す（行の「編集」の窓を開いているタスクは、その窓の状態の欄に、作業中の欄のある行は、その欄の中に出す）
 */
function row(data, r, ctx, why = []) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const done = t.status === "Done";
  const run = r.slots && data.running?.kind === "task" && data.running.taskId === t.id ? data.running : null; // 作業中のタスクの行
  const canPlan = ctx.col === "week" && !ctx.plain && !isClosed(t), planOpen = canPlan && ctx.plan?.key === t.id;
  const rtSlot = r.slots ? r.slots.find((s) => s.id === ctx.retime && s.kind === "planned") : null;
  const afSlot = r.slots ? r.slots.find((s) => s.id === ctx.actFix && (s.kind === "actual" || s.actual)) : null; // 実績の無い枠には、実績修正を開かない（手で実績を入れる入口を作らない）
  const pane = !!run && ctx.day === ctx.today; // 作業中の欄（runPaneHtml）を出す行
  const still = !planOpen && !rtSlot && !afSlot && !pane; // 入力欄を開いた行（作業中の欄を含む）は、欄の文字を選べるよう動かさない
  const drag = !isClosed(t) && still ? ` draggable="true" data-dragtask="${id}"` : ""; // 時間軸・カレンダーへドラッグして、落とした時刻に枠を置く
  const todayDone = r.slots && !isClosed(t) && r.slots.some((s) => s.kind === "actual" || s.actual); // 今日の実績があれば「今日の分は記録済み」（保存する値は持たない）
  const future = !!r.slots && ctx.day > ctx.today;
  const late = lateInfoOf(data, t, ctx.today);
  const dayLabel = dayLabelOf(ctx);
  const rowAct = r.slots ? dayActions(data, { kind: "task", task: t, slot: null }, ctx) : null;
  const runBtns = !rowAct ? "" : rowAct.finish ? runBtnsHtml(rowAct.finish) : rowAct.start ? `<button class="btn primary" data-runstart="task:${id}">開始</button>` : "";
  const slotBtns = (s) => { // 予定の枠は「予定変更」、実績のある枠（予定の枠の実績・実績だけの枠）は「実績修正」
    const a = dayActions(data, { kind: "task", task: t, slot: s }, ctx), off = a.actFix?.reason ? ` disabled title="${esc(a.actFix.reason)}"` : "";
    return (a.retime ? `<button class="btn tdrt" data-rtopen="${esc(s.id)}" aria-expanded="${s.id === ctx.retime}" aria-label="${esc(s.start)} の枠の予定変更">予定変更</button>` : "") +
      (a.actFix ? `<button class="btn tdrt" data-actfix="${esc(s.id)}" aria-expanded="${s.id === ctx.actFix}" aria-label="${esc(s.actual?.start ?? s.start)} の実績修正"${off}>実績修正</button>` : "");
  };
  const lock = editLockReason(data, t);
  const slotLine = (s) => { // その枠の時刻の行。予定変更・実績修正を開いた枠は、その場入力に置き換える
    if (s === rtSlot) return retimeForm(s, { lock });
    if (s !== afSlot) return slotHtml(s, ctx.now, ctx.actuals) + slotBtns(s);
    const real = (t.sessions ?? []).find((x) => x.id === s.id); // 書き方は、行の種別でなく、実際の枠の種別で分ける
    const act = s.actual ? { date: s.actual.date ?? s.date, start: s.actual.start, end: s.actual.end } : { date: s.date, start: s.start, end: s.end };
    return real ? actualFixForm({ id: s.id, kind: real.kind, ...act }, { lock }) : slotHtml(s, ctx.now, ctx.actuals) + slotBtns(s);
  };
  const focus = r.slots && ctx.highlight === `task:${t.id}`;
  const pills = `${suggestWaitHtml(data, t)}${lateBadgesHtml(late, { overdue: !(ctx.col === "week" && !ctx.plain) })}${statusPill(t)}${r.waiting ? `<span class="pill wait">前のタスク待ち</span>` : ""}${run ? `<span class="pill runpill">${esc(runText(run, ctx.today))}</span>` : ""}`;
  return `<li class="td-row${r.slots ? " tkrow" : ""}${done ? " closed" : ""}${todayDone ? " part" : ""}${late.overdue || late.lapsed ? " late" : ""}${focus ? " focus" : ""}${run ? " running" : ""}"${drag} data-tdrow="${id}">
    <div class="td-main">${todayDone ? `<span class="regchk" title="${dayLabel}の分は記録済み" aria-label="${dayLabel}の分は記録済み">✓</span>` : ""}${r.slots ? `<span class="kindtag task">タスク</span>` : ""}<span class="pj">${proj}</span>${ctx.plain ? `<span class="td-title">${esc(t.title)}</span>` : `<button class="td-title g-name" data-gedit="${id}" aria-haspopup="dialog" title="クリックで編集">${esc(t.title)}</button>`}${run ? "" : pills}${runBtns}${canPlan ? `<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">${dayLabel}へ</button>` : ""}</div>
    ${run ? `<div class="td-pills">${pills}</div>` : ""}${future ? `<span class="note tdwhy">${FUTURE_REASON}</span>` : ""}
    ${r.slots ? `<div class="td-slots mono">${r.slots.map(slotLine).join("")}</div>` : ""}${pane ? runPaneHtml(data, { kind: "task", task: t }, ctx) : ""}
    ${r.slots && !pane && ctx.statusOpts.pendingDone?.id === t.id ? doneAskHtml(ctx.statusOpts.pendingDone) : ""}
    ${why.length ? `<div class="td-why">${why.map(esc).join("・")}</div>` : ""}
    <div class="td-meta">${t.due ? dueLateHtml(fmtMD(t.due), late) : ""}${r.checked ? `<span>チェック <b class="mono">${progress(r)}</b></span>` : ""}<span>予定 <b class="mono">${r.planned}</b> 分</span><span>実績 <b class="mono">${r.actual}</b> 分</span></div>
    ${planOpen ? planForm(t, ctx.plan, dayLabel) : ""}
  </li>`;
}

/** スケジュールの右の列の「この日に登録済み」の短い行。その日の枠・編集は時間軸の枠にあるので、二重に出さない（✓・件名・「もう 1 枠入れる」とその入力欄だけ） */
function regdRow(data, r, ctx) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const planOpen = ctx.plan?.key === t.id;
  return `<li class="td-row regd"${planOpen ? "" : ` draggable="true" data-dragtask="${id}"`} data-regdrow="${id}">
    <div class="td-main"><span class="regchk" title="この日に登録済み" aria-label="この日に登録済み">✓</span><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${suggestWaitHtml(data, t)}<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">もう 1 枠入れる</button></div>
    ${planOpen ? planForm(t, ctx.plan, dayLabelOf(ctx)) : ""}
  </li>`;
}

/** 会議の設定の欄（行の下）。プロジェクトの選択だけ（自動の規則か、手で選ぶ。選ぶとその場で保存。結線は app.js） */
export function meetingSetForm(data, m) {
  const projects = data.projects ?? [];
  const autoId = matchProject(m.title, (data.settings?.projectRules ?? []).filter((r) => projects.some((p) => p.id === r.projectId)));
  const autoName = projects.find((p) => p.id === autoId)?.name ?? "未設定";
  const cur = m.projectBy === "manual" ? m.projectId : "";
  const opts = [`<option value=""${cur === "" ? " selected" : ""}>自動（規則）→ ${esc(autoName)}</option>`, ...projects.map((p) => `<option value="${esc(p.id)}"${cur === p.id ? " selected" : ""}>${esc(p.name)}</option>`)].join("");
  return `<div class="mtgform mtgset" role="group" aria-label="会議の設定"><label>プロジェクト<select class="in" data-mt="projectId" data-mtid="${esc(m.id)}" aria-label="会議のプロジェクト">${opts}</select></label><p class="note" style="flex-basis:100%;margin:0">件名・日付・時刻は、予定表から取った会議のもので、変えられません。</p></div>`;
}

/**
 * 選んだ日の予定の会議の行（data-mtgrow）。件名・時刻・プロジェクト名・実績・作業中の印と、ボタン（開始か終了、実績修正、参加しない、会議の設定）。作業中なら、行の下に「取り消す」だけの作業中の欄（runPaneHtml）。
 * 作業中の会議の行（running）は、作業中の印を 2 行目（td-pills）へ移す（タスクの行と同じ）。
 * 実績のある（確認済みの）会議は rec（登録済みの行と同じグレーと ✓ のバッジ）。参加しない会議は、取り消し線（skip）で「参加に戻す」だけ。「開始」は今日の行で canStart を満たす会議、「実績修正」は始まった会議。ctx.actFix が m:<ID> なら時刻の行（td-meta）を実績修正のその場入力に置き換え、ctx.mtgSet が ID なら会議の設定の欄を、行の下に出す
 */
function meetingRow(data, m, ctx) {
  const id = esc(m.id), now = ctx.now, key = `m:${m.id}`;
  const run = data.running?.kind === "meeting" && data.running.eventId === m.id ? data.running : null;
  const has = m.confirmed === true; // 確認済み = 実績を持つ（枠の actual と同じ扱い）
  const started = meetingStarted(m, now);
  const span = meetingActualSpan(m);
  const pname = (data.projects ?? []).find((p) => p.id === m.projectId)?.name;
  let btns = `<button class="btn" data-mtgunskip="${id}">参加に戻す</button>`;
  if (!m.skip) {
    const a = dayActions(data, { kind: "meeting", meeting: m }, ctx);
    const runB = a.finish ? runBtnsHtml(a.finish) : a.start ? `<button class="btn primary" data-runstart="meeting:${id}">開始</button>` : "";
    const fix = a.actFix ? `<button class="btn" data-mtgfix="${id}" aria-expanded="${ctx.actFix === key}">実績修正</button>` : "";
    btns = `${runB}${fix}<button class="btn" data-mtgskip="${id}">参加しない</button><button class="btn" data-mtgset="${id}" aria-expanded="${ctx.mtgSet === m.id}">会議の設定</button>`;
  }
  const pills = `${m.skip ? `<span class="pill off">参加しない</span>` : ""}${run ? `<span class="pill runpill">${esc(runText(run, ctx.today))}</span>` : ""}`;
  const fixForm = !m.skip && started && ctx.actFix === key ? actualFixForm({ id: m.id, kind: "meeting", date: m.date, start: span.start, end: span.end, has }) : ""; // 時刻の行（td-meta）を置き換える
  return `<li class="td-row mtgrow${m.skip ? " skip" : has ? " rec" : ""}${ctx.highlight === `meeting:${m.id}` ? " focus" : ""}${run ? " running" : ""}" data-mtgrow="${id}">
    <div class="td-main">${has && !m.skip ? `<span class="regchk" title="この会議は記録済み" aria-label="この会議は記録済み">✓</span>` : ""}<span class="kindtag mtg">会議</span><span class="pj">${pname ? esc(pname) : "プロジェクト未設定"}</span><span class="td-title"${run ? ` title="${esc(m.title)}"` : ""}>${esc(m.title)}</span>${run ? "" : pills}${btns}</div>
    ${run ? `<div class="td-pills">${pills}</div>` : ""}
    ${fixForm || `<div class="td-meta"><span>会議 <b class="mono">${esc(m.start)}–${esc(m.end)}</b></span>${has && !m.skip ? `<span class="mono">実績 ${esc(span.start)}–${esc(span.end)}</span>` : ""}</div>`}
    ${!m.skip && ctx.day === ctx.today && run ? runPaneHtml(data, { kind: "meeting", meeting: m }, ctx) : ""}${!m.skip && ctx.mtgSet === m.id ? meetingSetForm(data, m) : ""}
  </li>`;
}

/** 行の部品に渡す状態（候補と選んだ日の予定で共通）。opts は renderSideFull と同じ */
const baseCtx = (data, today, opts) => {
  const { now, plan = null, pendingWait = null, pendingDone = null, retime = null, actFix = null, mtgSet = null, mtgSkipped = null, highlight = null, showSkipped = false } = opts;
  return { plain: false, today, plan, now, actuals: actualSlots(data), retime, actFix, mtgSet, mtgSkipped, highlight, showSkipped, statusOpts: { pendingWait, pendingDone } };
};

/**
 * 週表示の「選んだ日の予定」の一覧（<ul>）と、タスクの行が無いときの案内だけ（見出しは呼び出し側）。day の、タスクの行（todayTasks）と会議の行（data.events）を時刻順に並べる（同じ時刻は会議が先）。
 * 完了したタスクと参加しない会議は、最下部の組（組の中も時刻順）。タスクの時刻は、その日の最初の枠の開始（実績がその日なら実績の開始。その日の枠が無い作業中のタスクは、作業中の開始）。
 * 参加しない会議は、opts.showSkipped が真か、opts.mtgSkipped（Set。参加しないを押した直後の会議 ID）にあるときだけ出す。
 * opts は renderSideFull と同じ（now・retime・actFix・mtgSet・mtgSkipped・highlight・showSkipped・pendingDone）。
 * 案内は「候補をカレンダーへドラッグします」（週表示の候補には「今日へ」が無い）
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
  return (items.length ? `<ul class="tdlist">${items.map((x) => x.html).join("")}</ul>` : "") + (trows.length ? "" : `<p class="muted">この日に予定のあるタスクはありません。候補をカレンダーへドラッグします。</p>`);
}

/**
 * 右の列の中身: 週の候補の一覧（list）・催促の組（chasePanel）・週の移動（nav）。opts は renderSideFull と同じ。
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
  const inToday = new Set(trows.map((r) => r.task.id)); // この日に登録済み（見ている日に枠がある）のタスク
  const fresh = plain ? todo : todo.filter((r) => !inToday.has(r.task.id)), regd = plain ? [] : todo.filter((r) => inToday.has(r.task.id));
  const whyOf = (r) => [...(r.group === "scheduled" ? ["今週に予定あり"] : []), ...restReasons(ranked[rank.get(r.task.id)]?.reasons ?? [])];
  const open = (key, dflt) => (opts.cgOpen?.has(key) ? opts.cgOpen.get(key) : dflt); // 組の開閉。覚えが無ければ、先頭の組だけ開く（登録済み・完了は閉じる）
  const cgSection = (key, label, body, isOpen) => `<section class="cg" data-cg="${key}"><h3><button class="cg-h" data-cgtoggle="${key}" aria-expanded="${isOpen}">${label} ${isOpen ? "▾" : "▸"}</button></h3>${isOpen ? body : ""}</section>`;
  const dayList = () => { // 日表示: 候補を理由の組（期限超過・今週の期限・今週に予定あり）に分け、登録済み・完了は閉じた 1 行
    const groups = candidateGroups(fresh, rank);
    return groups.map((g, i) => cgSection(g.key, `${g.label}（${g.rows.length} 件）`, `<ul class="tdlist">${g.rows.map((r) => row(data, r, ctx, whyOf(r))).join("")}</ul>`, open(g.key, i === 0))).join("")
      + (regd.length ? cgSection("regd", `この日に登録済み ${regd.length} 件`, `<ul class="tdlist">${regd.map((r) => regdRow(data, r, ctx)).join("")}</ul>`, open("regd", false)) : "")
      + (closed.length ? cgSection("done", `完了 ${closed.length} 件`, `<ul class="tdlist">${closed.map((r) => row(data, r, ctx)).join("")}</ul>`, open("done", false)) : "");
  };
  const list = rows.length && !plain ? dayList() : rows.length
    ? (fresh.length ? `<ul class="tdlist">${fresh.map((r) => row(data, r, ctx, whyOf(r))).join("")}</ul>` : "") + (regd.length ? `<h3>この日に登録済み（${regd.length} 件）</h3><ul class="tdlist">${regd.map((r) => regdRow(data, r, ctx)).join("")}</ul>` : "") + (closed.length ? `<h3>完了</h3><ul class="tdlist">${closed.map((r) => row(data, r, ctx)).join("")}</ul>` : "")
    : `<p class="muted">この週のタスクはありません。</p>`;
  const crows = chaseTasks(data, today);
  const chasePanel = crows.length
    ? `<section class="panel tdchase" aria-label="催促"><h2>催促（${crows.length} 件）</h2><ul class="tdlist">${crows.map((r) => chaseRow(data, r, chase)).join("")}</ul></section>`
    : "";
  const nav = `<div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-tdweek="-1" aria-label="前の週">←</button><button class="btn" data-tdweek="1" aria-label="次の週">→</button><button class="btn" data-tdweek-today>今週</button><strong style="margin-left:6px">${fmtMD(week)}〜${fmtMD(weekEnd)} の週</strong></div></div>`;
  return { list, chasePanel, nav };
}

/**
 * 日表示の作業中の帯（時間軸の上の固定の段 #runband の中身。見ている日が今日で、作業中のときだけ。ほかは ""）。ctx は { now, today, day, statusOpts: { pendingWait, pendingDone } }。
 * 1 段目（.rb-r1）: 作業中の印・件名・経過時間（elapsedText）・「終了」（runningInfo の canFinish が偽なら押せなくして、理由を title に）・「取り消す」。
 * 2 段目（.rb-r2。タスクだけ）: チェックリスト（項目があるときだけ。Done のタスクでもチェックは押せる。閉じたプロジェクトなら押せない）と、状態の選択（確認は欄に入れない）。
 * 待ち先の入力・Done の確認は、帯の下に重ねて出す浮かぶカード（.rb-card。#runband が帯とカードを包む）。会議は 1 段目だけ
 */
export function runBandHtml(data, ctx) {
  const info = ctx.day === ctx.today ? runningInfo(data, ctx.now) : null;
  if (!info) return "";
  const t = info.kind === "task" ? data.tasks.find((x) => x.id === info.id) : null;
  const r1 = `<div class="rb-r1"><span class="pill runpill">${esc(runText(info, ctx.today))}</span><span class="rb-ttl">${esc(info.title)}</span><span class="rb-el mono" title="経過時間">${elapsedText(info, ctx.now)}</span><button class="btn primary" data-runfinish${info.canFinish ? "" : ` disabled title="${esc(info.reason)}"`}>終了</button><button class="btn" data-runcancel>取り消す</button></div>`;
  const r2 = t ? `<div class="rb-r2">${checklistOf(t).length > 0 ? checklistEditorHtml(t, { lock: editLockReason(data, t), ticks: !lockReason(data, t) }) : ""}${statusCellHtml(t, {}, false, { inline: false, lock: lockReason(data, t) })}</div>` : "";
  const ask = t && (ctx.statusOpts.pendingWait === t.id || ctx.statusOpts.pendingDone?.id === t.id);
  return `<div class="rb" role="group" aria-label="作業中">${r1}${r2}</div>${ask ? `<div class="rb-card" role="dialog" aria-label="状態の確認">${statusCellHtml(t, ctx.statusOpts, false, { inline: true })}</div>` : ""}`;
}

/**
 * 日表示の「開始の時間です」の帯（#runband の中、作業中の帯の下。見ている日が今日（now.date）のときだけ。`dueNowItems` が空なら ""）。1 件 1 本（.rb-due）。閉じる手段は無い（終了時刻で消える）。
 * 「開始」は、枠の「開始」と同じ結線（data-runstart-block・data-slot）。4 件以上は、先頭の 3 本と「ほか N 件」（data-duemore）。more が真なら全件（ボタンは閉じる側）
 */
export function dueBandsHtml(data, now, more) {
  const items = dueNowItems(data, now);
  const shown = more ? items : items.slice(0, 3);
  const band = (it) => {
    const m = it.kind === "meeting", title = m ? it.meeting.title : it.task.title, span = m ? it.meeting : it.slot;
    const target = m ? `meeting:${it.meeting.id}` : `task:${it.task.id}`;
    return `<div class="rb-due" data-due="${esc(it.key)}"><span class="pill">開始の時間です</span><span class="rb-ttl">${esc(title)}</span><span class="mono">${esc(span.start)}–${esc(span.end)}</span><button class="btn primary" data-runstart-block="${esc(target)}"${m ? "" : ` data-slot="${esc(it.slot.id)}"`} aria-label="${esc(title)} の 開始">開始</button></div>`;
  };
  return shown.map(band).join("") + (items.length > 3 ? `<button class="btn rb-more" data-duemore aria-expanded="${more ? "true" : "false"}">${more ? "閉じる" : `ほか ${items.length - 3} 件`}</button>` : "");
}

/**
 * スケジュール画面の日表示の右の列: 「催促」の帯・「この週のタスク候補」（理由の組・この日に登録済み・完了。週の移動は無い）の順。見ている日の予定は、時間軸の枠に出す（この列には無い）。
 * 入力欄は data-td*・data-tp・data-ch（結線は app.js）
 * @param opts.week  候補の週の月曜日
 * @param opts.day   見ている日（省略は today）。登録済みの組・「この日へ」の文言と入力欄の初期値は、この日。催促・候補の並びと理由は today の基準
 * @param opts.now   {date, time} 未来の予定の枠の判定
 * @param opts.plan  「今日へ」の入力欄（{ key: タスクの ID, start, minutes }）か null。候補の行にだけ出す
 * @param opts.chase 催促の入力欄（{ key: タスクの ID, mode: "done"|"edit", days, party, expected }）か null。催促の組の行にだけ出す
 * @param opts.cgOpen  候補の組・登録済み・完了の開閉（Map<"overdue"|"due"|"scheduled"|"regd"|"done", boolean>。無い組は、先頭の組だけ開く）
 */
export function renderSideFull(data, today, opts) {
  const p = todoParts(data, today, opts);
  return `<div class="side full dayright">
    ${p.chasePanel}
    <section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${p.list}<p class="note" style="margin:10px 0 0">候補の行を時間軸へドラッグすると、落とした時刻に予定の枠を置けます(15分刻み・長さ1時間)。もう 1 枠は、登録済みの組の「もう 1 枠入れる」か、候補のドラッグで置けます。配置済みの枠もドラッグで移動できます。</p></section>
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
