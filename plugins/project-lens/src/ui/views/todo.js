// 「ToDo」画面: 左に今日の ToDo（その下に、Waiting の催促の組）（todayTasks。今日の枠の時刻と札）、右に表示中の週のタスク候補（weekTasks のうち未完了を、優先順位 rankTasks の順に 1 つの一覧で、理由つき。完了は見出し「完了」の下で末尾）、行の完了の入力欄、右の行の「今日へ」の入力欄。週の見返しは稼働画面（views/workload.js）。操作の結線は app.js（data-td*・data-tf*・data-tp*）。
// 同じ部品（行・入力欄・催促の組・週の候補）で、スケジュール画面の右の列の完全版（renderSideFull）も描く。突発タスクの入力欄と、枠の時刻を直す欄（スケジュールの編集欄と共用）も、ここに置く。
import { addDays, toMin, toHHMM } from "../../core/dates.js";
import { rankTasks } from "../../core/schedule.js";
import { weekTasks, todayTasks, chaseTasks } from "../../core/week.js";
import { futurePlanned, actualSlots } from "../../core/sessions.js";
import { isClosed } from "../../core/schema.js";
import { esc, fmtMD, dateInputHtml } from "../common.js";
import { statusPill, slotHtml, lateBadgesHtml, dueLateHtml, restReasons, doneAskHtml } from "./prio.js";
import { checklistEditorHtml } from "./checklist.js";
import { renderTaskEditPanel } from "./taskpop.js";
import { statusCellHtml } from "./project.js";
import { taskFlags, lateInfo } from "../../core/metrics.js";

/** 完了の入力欄で選べる状態（completeTask と同じ。Waiting は選べない） */
const FORM_STATUSES = ["To Do", "In Progress", "Done", "Cancelled"];

/** 「今日へ」の入力欄で選べる長さ（分） */
const PLAN_MINUTES = [15, 30, 45, 60];

const SLOT_STEP = 15;
/** 今日以外の日に開いたときの、突発タスクの開始の初期値 */
const URGENT_OTHER_DAY_START = "09:00";

/** 突発タスクの開始の初期値: 今日なら現在時刻を 15 分刻みに切り上げた時刻（23:45 まで）、ほかの日は 09:00 */
export function urgentDefaultStart(date, now) {
  if (date !== now.date) return URGENT_OTHER_DAY_START;
  return toHHMM(Math.min(Math.ceil(toMin(now.time) / SLOT_STEP) * SLOT_STEP, 24 * 60 - SLOT_STEP));
}

/** 突発タスクを登録する入力欄（件名・プロジェクト・長さ・日付・開始）。ヘッダーの「＋ 突発タスク」から開く。下書きがないときは出さない */
export function urgentForm(data, draft) {
  if (!draft) return "";
  const projOpts = [`<option value=""${draft.projectId === "" ? " selected" : ""}>プロジェクトなし</option>`, ...(data.projects ?? []).map((p) => `<option value="${esc(p.id)}"${draft.projectId === p.id ? " selected" : ""}>${esc(p.name)}</option>`)].join("");
  const minOpts = [15, 30, 45, 60].map((m) => `<option value="${m}"${draft.minutes === m ? " selected" : ""}>${m} 分</option>`).join("");
  return `<div class="mtgform urgform" role="group" aria-label="突発タスクの追加">
    <label>件名<input class="in" data-ug="title" value="${esc(draft.title)}" placeholder="突発タスクの件名" style="min-width:200px"></label>
    <label>プロジェクト<select class="in" data-ug="projectId" aria-label="突発タスクのプロジェクト">${projOpts}</select></label>
    <label>長さ<select class="in" data-ug="minutes" aria-label="突発タスクの長さ">${minOpts}</select></label>
    <label>日付${dateInputHtml({ value: draft.date, attrs: 'data-ug="date"', label: "突発タスクの日付" })}</label>
    <label>開始<input class="in" type="time" step="900" data-ug="start" value="${esc(draft.start)}"></label>
    <div style="display:flex;gap:6px;align-items:center"><button class="btn" data-urgsave>追加</button><button class="btn" data-urgcancel>キャンセル</button></div>
  </div>`;
}

/**
 * 枠の時刻を直す欄（日付・開始・終了・「時刻を保存」）。スケジュールの枠の編集欄と、右の列の今日の行の「時刻を直す」で共用。s は件名（title）つきの枠。値は、保存を押したときに画面から読む（app.js）。
 * 実績（actual）を持つ枠は、先に「実績を消す」が要るので、案内を出して入力欄を無効にし、保存は出さない
 */
export const retimeForm = (s) => {
  const lock = s.actual ? " disabled" : "";
  const inp = (k, label, v) => `<label>${label} <input class="in" type="text" inputmode="numeric" autocomplete="off" data-rt="${k}" value="${esc(v)}" placeholder="${k === "date" ? "2026-10-20" : "9:30"}"${lock}></label>`;
  return `<div class="retime" role="group" aria-label="時刻を直す"><b>${esc(s.title)}（${s.kind === "actual" ? "実績の枠" : "予定の枠"}）</b><div class="rtrow">${inp("date", "日付", s.date)}${inp("start", "開始", s.start)}${inp("end", "終了", s.end)}${s.actual ? '<span class="note">先に「実績を消す」を押してください</span>' : `<button class="btn sm primary" data-retimesave="${esc(s.id)}">時刻を保存</button>`}</div><div class="note">開始を元の終了より後にすると、終了が期間を保って動きます。重なり・休みの日・23:59 超えは、ドラッグと同じ検査で断ります。</div></div>`;
};

/** 「今日へ」の入力欄の初期値: 開始は今を 15 分刻みに切り上げた時刻（urgentDefaultStart の今日の規則）、長さ 60 分 */
export const planDefault = (now) => ({ start: urgentDefaultStart(now.date, now), minutes: 60 });

/** 「今日へ」の入力欄（今日の予定の枠を足す）。値は plan（{ key, start, minutes }） */
function planForm(t, plan) {
  return `<div class="actform tdplan" role="group" aria-label="今日へ入れる">
    <label>開始<input class="in" type="time" step="900" data-tp="start" value="${esc(plan.start)}"></label>
    <label>長さ<select class="in" data-tp="minutes">${PLAN_MINUTES.map((m) => `<option value="${m}"${m === +plan.minutes ? " selected" : ""}>${m} 分</option>`).join("")}</select></label>
    <div style="display:flex;gap:6px;align-items:center"><button class="btn primary" data-tdplansave="${esc(t.id)}">今日に入れる</button><button class="btn" data-tdplancancel>キャンセル</button></div>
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
  const when = r.lapsedDays != null ? `回答予定 ${fmtMD(r.expected)}（${r.lapsedDays} 日超過）` : `回答待ち ${r.waitedDays} 日`;
  return `<li class="td-row" data-chaserow="${id}">
    <div class="td-main"><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span></div>
    <div class="td-meta"><span>${who} ・ ${when}</span></div>
    <div class="td-main"><button class="btn primary" data-chasedone="${id}">催促した</button><button class="btn" data-chaseedit="${id}">待ち先・予定日を直す</button></div>
    ${chase?.key === t.id ? chaseForm(t, chase) : ""}
  </li>`;
}

const progress = (r) => (r.checked ? `${r.checked.done}/${r.checked.total}` : "—");

/**
 * 完了の入力欄。初期値は、日付が day、時刻がその日のそのタスクの、始まった予定の枠（actual なし）の時刻（なければ空）、状態が Done、チェックがタスクの今の状態。
 * 下書き（key が同じ）があれば、その値（下書きに無い項目は、タスクの状態）。各項目の「×」と末尾の追加の欄は、押すとすぐタスクへ保存する（app.js）。Done・Cancelled で解除される未来の予定の枠があれば、その件数を添える
 */
function completeForm(data, t, day, now, draft, mode) {
  const dr = draft?.key === t.id ? draft : null;
  const today = mode === "today"; // 「今日の分を完了」: 実績だけを保存する（状態・チェックは、その場で保存済み）
  const started = (s) => s.date < now.date || (s.date === now.date && s.start <= now.time); // 始まっていない枠の時刻は、実績に入れられないので初期値にしない
  const plan = (t.sessions ?? []).filter((s) => s.kind === "planned" && s.date === day && !s.actual && started(s)).sort((a, b) => a.start.localeCompare(b.start))[0];
  const time = (k) => `<label>${k === "start" ? "開始" : "終了"}<input class="in" type="time" step="900" data-tf="${k}" value="${esc(dr ? dr[k] : plan?.[k] ?? "")}"></label>`;
  const status = dr?.status || "Done"; // 「今日の分」で開いた下書きの状態は空。「タスクを完了」へ切り替えたら Done から始める
  const n = futurePlanned(data, t.id, now).length;
  const seg = `<span class="seg" role="group" aria-label="入力の種類"><button class="btn${today ? " on" : ""}" data-tdmode="today" aria-pressed="${today}">今日の分を完了</button><button class="btn${today ? "" : " on"}" data-tdmode="done" aria-pressed="${!today}">タスクを完了</button></span>`;
  const state = today ? `<span class="note">状態は変えません</span>` : `<label>状態<select class="in" data-tf="status">${FORM_STATUSES.map((s) => `<option value="${s}"${s === status ? " selected" : ""}>${s}</option>`).join("")}</select></label>`;
  return `<div class="actform tdform" role="group" aria-label="${today ? "今日の分の入力" : "完了の入力"}">
    ${seg}
    <span class="note" style="flex-basis:100%;margin:0">${today ? "今日の実績（開始・終了は必須）を保存します。状態・予定の枠は変えません" : "実績（省略できます）と状態を、まとめて保存します"}。チェックリストの変更は、その場で保存します</span>
    <label>日付${dateInputHtml({ value: dr ? dr.date : day, attrs: 'data-tf="date"', label: "実績の日付" })}</label>
    ${time("start")}${time("end")}
    ${state}
    <div class="tf-cks">${checklistEditorHtml(t)}${today || !(t.checklist ?? []).length ? "" : `<button class="btn" data-tdckall="${esc(t.id)}">残りをすべてチェック</button>`}</div>
    ${!today && n ? `<span class="note" style="flex-basis:100%;margin:0">Done・Cancelled にすると、未来の予定の枠 ${n} 件を解除します</span>` : ""}
    <div style="display:flex;gap:6px;align-items:center"><button class="btn primary" data-tdsave="${esc(t.id)}">保存</button><button class="btn" data-tdcancel>キャンセル</button></div>
  </div>`;
}

/**
 * 一覧の 1 行（左右の列で共通）。r.slots があれば（今日の ToDo）、今日の枠の時刻と札を足す。完了の入力欄は、開いた列（ctx.col）の行にだけ出す。「今日へ」とその入力欄、ドラッグ（data-tdrag）は、右の列（week）の未完了の行にだけ出す。
 * ctx.sched（スケジュールの右の列）なら、未完了の行をカレンダーへもドラッグできる（data-dragtask）。今日の行は、各枠に「時刻を直す」（data-rtopen）を付け、ctx.retime の枠の下に、時刻を直す欄を出す。
 * 未来の予定の枠を解除する確認（pendingDone）も、今日の行に出す（スケジュールの編集欄は、今日のタスクの確認を右の列に任せる。行の編集欄を開いていれば、その状態の欄に出る）
 */
function row(data, r, ctx, why = []) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const done = t.status === "Done";
  const open = ctx.open === t.id && ctx.openCol === ctx.col;
  const canPlan = ctx.col === "week" && !isClosed(t), planOpen = canPlan && ctx.plan?.key === t.id;
  const editing = ctx.edit?.id === t.id && ctx.editCol === ctx.col;
  const rtSlot = ctx.sched && r.slots ? r.slots.find((s) => s.id === ctx.retime) : null;
  const still = !open && !planOpen && !editing && !rtSlot; // 入力欄を開いた行は、欄の文字を選べるよう動かさない
  const drag = canPlan && still ? ` draggable="true" data-tdrag="${id}"${ctx.sched ? ` data-dragtask="${id}"` : ""}` : ctx.sched && !isClosed(t) && still ? ` draggable="true" data-dragtask="${id}"` : ""; // 左の列（今日）へドラッグして「今日へ」。スケジュールでは、カレンダーへも
  const mode = open ? ctx.mode : null;
  const todayDone = r.slots && !isClosed(t) && r.slots.some((s) => s.kind === "actual" || s.actual); // 今日の実績があれば「今日の分は完了」（保存する値は持たない）
  const openBtn = (m, label, cls = "") => `<button class="btn${cls}" data-tdopen="${id}" data-tdcol="${ctx.col}" data-tdmodeopen="${m}" aria-expanded="${open && mode === m}">${label}</button>`;
  const late = lateInfo(t, ctx.today);
  const todayBtn = r.slots && !done && !isClosed(t) ? openBtn("today", "今日の分を完了", todayDone ? "" : " primary") : "";
  const rtBtn = (s) => (ctx.sched ? `<button class="btn tdrt" data-rtopen="${esc(s.id)}" aria-expanded="${s.id === ctx.retime}" aria-label="${esc(s.start)} の枠の時刻を直す">時刻を直す</button>` : "");
  return `<li class="td-row${done ? " closed" : ""}${todayDone ? " part" : ""}${late.overdue || late.lapsed ? " late" : ""}${r.regd ? " regd" : ""}"${drag} data-tdrow="${id}">
    <div class="td-main">${r.regd ? `<span class="regchk" title="今日の ToDo に登録済み" aria-label="今日の ToDo に登録済み">✓</span>` : ""}<span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${statusPill(t)}${r.waiting ? `<span class="pill wait">前のタスク待ち</span>` : ""}${lateBadgesHtml(late)}${todayDone ? `<span class="pill tdone">今日の分は完了</span>` : ""}${todayBtn}${done || ctx.col === "week" ? "" : openBtn("done", "完了")}${canPlan ? `<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">${r.regd ? "もう 1 枠入れる" : "今日へ"}</button>` : ""}<button class="btn" data-tdedit="${id}" data-tdcol="${ctx.col}" aria-expanded="${editing}">編集</button></div>
    ${r.slots ? `<div class="td-slots mono">${r.slots.map((s) => slotHtml(s, ctx.now, ctx.actuals) + (s.kind === "actual" || s.actual ? `<button class="btn tdactclear" data-tdactclear="${esc(s.id)}" aria-label="${esc(s.actual?.start ?? s.start)} の実績を外す">実績を外す</button>` : "") + rtBtn(s)).join("")}</div>` : ""}
    ${rtSlot ? retimeForm({ ...rtSlot, title: t.title }) : ""}${ctx.sched && r.slots && !editing && ctx.statusOpts.pendingDone?.id === t.id ? doneAskHtml(ctx.statusOpts.pendingDone) : ""}
    ${r.regd ? `<div class="td-slots mono">${r.regd.map((s) => slotHtml(s, ctx.now, ctx.actuals)).join("")}</div>` : ""}
    ${why.length ? `<div class="td-why">${why.map(esc).join("・")}</div>` : ""}
    <div class="td-meta">${t.due ? dueLateHtml(fmtMD(t.due), late) : ""}${r.checked ? `<span>チェック <b class="mono">${progress(r)}</b></span>` : ""}<span>予定 <b class="mono">${r.planned}</b> 分</span><span>実績 <b class="mono">${r.actual}</b> 分</span></div>
    ${open ? completeForm(data, t, ctx.day, ctx.now, ctx.draft, ctx.mode) : planOpen ? planForm(t, ctx.plan) : ""}
    ${editing ? renderTaskEditPanel(data, ctx.edit, statusCellHtml(t, ctx.statusOpts, taskFlags(t, ctx.today, data.settings).includes("overdue"))) : ""}
  </li>`;
}

/** スケジュールの右の列の「今日のタスクに登録済み」の短い行。今日の枠・完了・編集は「今日のタスク」の行にあるので、二重に出さない（✓・件名・「もう 1 枠入れる」とその入力欄だけ） */
function regdRow(data, r, ctx) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const planOpen = ctx.plan?.key === t.id;
  return `<li class="td-row regd"${planOpen ? "" : ` draggable="true" data-tdrag="${id}" data-dragtask="${id}"`} data-regdrow="${id}">
    <div class="td-main"><span class="regchk" title="今日のタスクに登録済み" aria-label="今日のタスクに登録済み">✓</span><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span><button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">もう 1 枠入れる</button></div>
    ${planOpen ? planForm(t, ctx.plan) : ""}
  </li>`;
}

/** 完了の入力欄の下書き → completeTask の入力。開始・終了がどちらも空なら、日付が入っていても実績は送らない（日付は初期値で埋まるため）。片方だけなら送って、completeTask の検査で止める */
export const completeInput = (dr) => ({ actual: dr.start || dr.end ? { date: dr.date, start: dr.start, end: dr.end } : undefined, status: dr.status });

/**
 * ToDo 画面と、スケジュールの右の列（完全版）で共通の中身: 週の候補の一覧（list）・今日の行の一覧（tlist）・催促の組（chasePanel）。opts は renderTodo と同じ。
 * opts.sched が true（スケジュールの右の列）なら、行をカレンダーへもドラッグでき、今日の行に「時刻を直す」（opts.retime の枠の下に欄）を付け、登録済みの組は短い行（regdRow）にする
 */
function todoParts(data, today, opts) {
  const { week, now, open = null, col = "week", draft = null, plan = null, chase = null, edit = null, editCol = null, pendingWait = null, pendingDone = null, mode = "done", sched = false, retime = null } = opts;
  const weekEnd = addDays(week, 6);
  const base = { today, open, openCol: col, draft, mode, plan, now, actuals: actualSlots(data), edit, editCol, sched, retime, statusOpts: { pendingWait, pendingDone, todayIds: new Set() } };
  const ctx = { ...base, col: "week", day: today >= week && today <= weekEnd ? today : week };
  const todayCtx = { ...base, col: "today", day: today };
  const rows = weekTasks(data, week, today);
  const ranked = rankTasks(data, today);
  const rank = new Map(ranked.map((k, i) => [k.taskId, i]));
  const todo = rows.filter((r) => r.group !== "done").sort((a, b) => (rank.get(a.task.id) ?? Infinity) - (rank.get(b.task.id) ?? Infinity)); // 順位に無い行は、元の順のまま末尾
  const closed = rows.filter((r) => r.group === "done");
  const trows = todayTasks(data, today);
  const inToday = new Map(trows.map((r) => [r.task.id, r.slots])); // 今日の ToDo に登録済み（今日の日付に枠がある）のタスク
  const fresh = todo.filter((r) => !inToday.has(r.task.id)), regd = todo.filter((r) => inToday.has(r.task.id)).map((r) => ({ ...r, regd: inToday.get(r.task.id) }));
  const whyOf = (r) => [...(r.group === "scheduled" ? ["今週に予定あり"] : []), ...restReasons(ranked[rank.get(r.task.id)]?.reasons ?? [])];
  const regdHead = sched ? "今日のタスクに登録済み" : "今日の ToDo に登録済み";
  const list = rows.length
    ? (fresh.length ? `<ul class="tdlist">${fresh.map((r) => row(data, r, ctx, whyOf(r))).join("")}</ul>` : "") + (regd.length ? `<h3>${regdHead}（${regd.length} 件）</h3><ul class="tdlist">${regd.map((r) => (sched ? regdRow(data, r, ctx) : row(data, r, ctx))).join("")}</ul>` : "") + (closed.length ? `<h3>完了</h3><ul class="tdlist">${closed.map((r) => row(data, r, ctx)).join("")}</ul>` : "")
    : `<p class="muted">この週のタスクはありません。</p>`;
  const tlist = trows.length
    ? `<ul class="tdlist">${trows.map((r) => row(data, r, todayCtx)).join("")}</ul>`
    : `<p class="muted">今日の枠のあるタスクはありません。${sched ? "候補から「今日へ」を押すか、カレンダーへドラッグします。" : ""}</p>`;
  const crows = chaseTasks(data, today);
  const chasePanel = crows.length
    ? `<section class="panel tdchase" aria-label="催促"><h2>催促（${crows.length} 件）</h2><ul class="tdlist">${crows.map((r) => chaseRow(data, r, chase)).join("")}</ul></section>`
    : "";
  const nav = `<div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-tdweek="-1" aria-label="前の週">←</button><button class="btn" data-tdweek="1" aria-label="次の週">→</button><button class="btn" data-tdweek-today>今週</button><strong style="margin-left:6px">${fmtMD(week)}〜${fmtMD(weekEnd)} の週</strong></div></div>`;
  return { list, tlist, chasePanel, nav };
}

/**
 * @param opts.week  表示中の週の月曜日
 * @param opts.now   {date, time} 未来の予定の枠の判定
 * @param opts.open  完了の入力欄を開いているタスクの ID か null
 * @param opts.col   入力欄を開いた列（"today" か "week"。省略は "week"）。同じタスクが左右にあっても、この列の行にだけ出す
 * @param opts.draft 完了の入力欄の下書き（{ key: タスクの ID, date, start, end, status }）か null
 * @param opts.plan  「今日へ」の入力欄（{ key: タスクの ID, start, minutes }）か null。右の列の行にだけ出す
 * @param opts.chase 催促の入力欄（{ key: タスクの ID, mode: "done"|"edit", days, party, expected }）か null。催促の組の行にだけ出す
 */
export function renderTodo(data, today, opts) {
  const { urgentDraft = null } = opts;
  const p = todoParts(data, today, { ...opts, sched: false });
  return `<div class="tdpage">
    <div class="tdcols">
      <div class="tdleft">
      <section class="panel tdtoday" data-tddrop aria-label="今日の ToDo"><div style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap"><h2>今日の ToDo（${fmtMD(today)}）</h2><button class="btn" data-urgent-open title="突発タスクの入力欄を開きます">＋ 突発タスク</button></div>${urgentForm(data, urgentDraft)}${p.tlist}</section>
      ${p.chasePanel}
      </div>
      <section class="panel tdweek" aria-label="この週のタスク候補"><h2>この週のタスク候補</h2>
        ${p.nav}
        ${p.list}</section>
    </div>
  </div>`;
}

/**
 * スケジュール画面の右の列（完全版）: 「今日のタスク」（今日の枠のあるタスクの 1 つの組。ドロップ先）・「催促」・「この週のタスク候補」（週の移動・登録済みの組・完了の組）。
 * ToDo 画面と同じ部品・同じ入力欄（data-td*・data-tf・data-tp・data-ch）で、状態（opts）も ToDo 画面と同じ。opts.retime は「時刻を直す」を開いている枠の ID か null
 */
export function renderSideFull(data, today, opts) {
  const p = todoParts(data, today, { ...opts, sched: true });
  return `<div class="side full">
    <section class="panel todaytasks tdtoday" data-tddrop aria-labelledby="h-td"><h2 id="h-td">今日のタスク（${fmtMD(today)}）</h2>${p.tlist}</section>
    ${p.chasePanel}
    <section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${p.nav}${p.list}<p class="note" style="margin:10px 0 0">候補の行を「今日のタスク」へ落とすと、「今日へ」の入力欄が開きます。タスクをカレンダーへドラッグして配置します(15分刻み・長さ1時間)。今日のタスクの行からも、同じタスクをもう 1 つ置けます。配置済みの枠もドラッグで移動できます。</p></section>
  </div>`;
}
