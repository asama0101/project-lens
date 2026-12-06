// スケジュール画面の右の列の完全版（renderSideFull）: 「今日のタスク」（todayTasks。今日の枠の時刻と札）、Waiting の催促の組、表示中の週のタスク候補（weekTasks のうち未完了を、優先順位 rankTasks の順に 1 つの一覧で、理由つき。完了は見出し「完了」の下で末尾）、行の完了・「今日へ」・催促・編集の入力欄。週の見返しは稼働画面（views/workload.js）。操作の結線は app.js（data-td*・data-tf*・data-tp*）。
// タスク追加の入力欄と、枠の時刻を直す欄（スケジュールの編集欄と共用）も、ここに置く。ファイル名は、なくした ToDo タブの名残（改名はしない）。
import { addDays, toMin, toHHMM } from "../../core/dates.js";
import { rankTasks } from "../../core/schedule.js";
import { weekTasks, todayTasks, chaseTasks } from "../../core/week.js";
import { futurePlanned, actualSlots } from "../../core/sessions.js";
import { isClosed, lockReason } from "../../core/schema.js";
import { timeFieldHtml } from "../timefield.js";
import { parseClock } from "../../core/timefield.js";
import { allChecked, checklistCount } from "../../core/checklist.js";
import { esc, fmtMD, overText, dateInputHtml, suggestWaitHtml, projectChoices } from "../common.js";
import { statusPill, slotHtml, lateBadgesHtml, dueLateHtml, restReasons, doneAskHtml } from "./prio.js";
import { checklistEditorHtml } from "./checklist.js";
import { renderTaskEditPanel } from "./taskpop.js";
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
 * 枠の時刻を直す欄（日付・時刻の部品・「時刻を保存」・見出しの行の右端の「この枠を削除」）。スケジュールの枠の編集欄と、右の列の今日の行の「時刻を直す」で共用。s は件名（title）つきの枠。値は、保存を押したときに画面から読む（app.js）。
 * 実績（actual）を持つ枠は、先に「実績を消す」が要るので、入力欄と「この枠を削除」を無効にして案内を出す。opts.askDel が真なら、削除の確認（S.askDelSess）を出す。opts.lock は、完了したプロジェクトのタスクの理由（あれば、押せなくして理由を出す）
 */
export const retimeForm = (s, { askDel = false, lock = null } = {}) => {
  const hasAct = !!s.actual, off = hasAct || lock, id = esc(s.id);
  const why = hasAct ? "先に実績を消してください" : lock ?? "";
  const dis = off ? ` disabled${why ? ` title="${esc(why)}"` : ""}` : "";
  const date = `<label>日付 <input class="in" type="text" inputmode="numeric" autocomplete="off" data-rt="date" value="${esc(s.date)}" placeholder="2026-10-20"${off ? " disabled" : ""}></label>`;
  const ask = askDel && !hasAct && !lock
    ? `<span class="note ask">${s.kind === "actual" ? `この実績の枠を削除します（実績 ${toMin(s.end) - toMin(s.start)} 分も消えます）` : "この枠だけ削除します。タスクは、候補へ戻ります"}</span><button class="btn danger" data-delsessok="${id}">削除する</button><button class="btn" data-delsessno>やめる</button>`
    : `<button type="button" class="btn danger" data-delsessask="${id}"${dis}>🗑 この枠を削除</button>`;
  const btns = hasAct || lock ? "" : `<button class="btn sm primary" data-retimesave="${id}">時刻を保存</button><button class="btn sm" data-retimecancel>キャンセル</button>`;
  return `<div class="retime" role="group" aria-label="時刻を直す"><div class="rthead"><b>${esc(s.title)}（${s.kind === "actual" ? "実績の枠" : "予定の枠"}）</b><div class="danger-zone">${ask}</div></div><div class="rtrow">${date}${timeFieldHtml({ attr: "rt", start: s.start, end: s.end, disabled: !!off })}</div>${why ? `<span class="note">${esc(why)}</span>` : ""}<div class="acfoot"><div class="acbtns">${btns}</div></div><div class="note">重なり・休みの日・今より後の時間は、保存のときに断ります。</div></div>`;
};

/** 「今日へ」「この日へ」の入力欄の初期値: 見ている日が今日なら、開始は今を 15 分刻みに切り上げた時刻（urgentDefaultStart）。今日以外は 08:00。長さ 60 分 */
export const planDefault = (now, day = now.date) => ({ start: day === now.date ? urgentDefaultStart(now) : "08:00", minutes: 60 });

/** 見ている日が未来のとき、完了・実績を外すを押せなくする理由（閉じたプロジェクトの読み取り専用と同じ作法: disabled・title・行の注記） */
const FUTURE_REASON = "まだ始まっていない日です";
/** 見ている日の呼び名（文言用）: 今日なら「今日」、それ以外は「この日」 */
const dayLabelOf = (ctx) => (ctx.viewDay === ctx.today ? "今日" : "この日");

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
 * 一覧の 1 行（今日のタスクと候補で共通）。r.slots があれば（今日のタスク）、今日の枠の時刻と札を足す。完了の入力欄は、開いた組（ctx.col）の行にだけ出す。「今日へ」とその入力欄、「今日のタスク」へのドラッグ（data-tdrag）は、候補（week）の未完了の行にだけ出す。
 * ctx.plain（週表示の候補）なら、未完了の行はカレンダーへのドラッグ（data-dragtask）だけ。「今日へ」・完了・編集・入力欄は出さない。
 * 未完了の行は、カレンダーへもドラッグできる（data-dragtask）。今日の行は、各枠に「時刻を直す」（data-rtopen）を付け、ctx.retime の枠の下に、時刻を直す欄を出す。
 * 未来の予定の枠を解除する確認（pendingDone）も、今日の行に出す（スケジュールの編集欄は、今日のタスクの確認を右の列に任せる。行の編集欄を開いていれば、その状態の欄に出る）
 */
function row(data, r, ctx, why = []) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const done = t.status === "Done";
  const open = ctx.open === t.id && ctx.openCol === ctx.col;
  const canPlan = ctx.col === "week" && !ctx.plain && !isClosed(t), planOpen = canPlan && ctx.plan?.key === t.id;
  const editing = ctx.edit?.id === t.id && ctx.editCol === ctx.col;
  const rtSlot = r.slots ? r.slots.find((s) => s.id === ctx.retime) : null;
  const still = !open && !planOpen && !editing && !rtSlot; // 入力欄を開いた行は、欄の文字を選べるよう動かさない
  const drag = canPlan && still ? ` draggable="true" data-tdrag="${id}" data-dragtask="${id}"` : !isClosed(t) && still ? ` draggable="true" data-dragtask="${id}"` : ""; // 「今日のタスク」へドラッグして「今日へ」。カレンダーへも
  const todayDone = r.slots && !isClosed(t) && r.slots.some((s) => s.kind === "actual" || s.actual); // 今日の実績があれば「今日の分は記録済み」（保存する値は持たない）
  const future = !!r.slots && ctx.day > ctx.today, off = future ? ` disabled title="${FUTURE_REASON}"` : "";
  const late = lateInfoOf(data, t, ctx.today);
  const dayLabel = dayLabelOf(ctx);
  const rtBtn = (s) => `<button class="btn tdrt" data-rtopen="${esc(s.id)}" aria-expanded="${s.id === ctx.retime}" aria-label="${esc(s.start)} の枠の時刻を直す">時刻を直す</button>`;
  const unplanBtn = (s) => { // 実績のない予定の枠だけ「外す」（枠だけ消す。タスクは候補へ戻る）。実績のある枠は、先に「実績を外す」
    if (s.kind !== "planned") return "";
    if (s.actual) return `<span class="note tdunplanwhy">先に実績を消してください</span>`;
    const id = esc(s.id);
    if (ctx.askUnplan === s.id) return `<span class="danger-zone tdunplanask"><span class="note ask">${esc(`${s.start}–${s.end}`)} の枠を外します。タスクは、候補へ戻ります</span><button class="btn danger" data-tdunplanok="${id}">外す</button><button class="btn" data-tdunplanno>やめる</button></span>`;
    return `<button class="btn tdactclear" data-tdunplan="${id}" aria-label="${esc(s.start)} の枠を外す">外す</button>`;
  };
  return `<li class="td-row${done ? " closed" : ""}${todayDone ? " part" : ""}${late.overdue || late.lapsed ? " late" : ""}"${drag} data-tdrow="${id}">
    <div class="td-main"><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${suggestWaitHtml(data, t)}${statusPill(t)}${r.waiting ? `<span class="pill wait">前のタスク待ち</span>` : ""}${lateBadgesHtml(late)}${todayDone ? `<span class="pill tdone">${dayLabel}の分は記録済み</span>` : ""}${done || ctx.col === "week" ? "" : `<button class="btn${todayDone ? "" : " primary"}" data-tdopen="${id}" data-tdcol="${ctx.col}" aria-expanded="${open}"${off}>完了</button>`}${canPlan ? `<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">${dayLabel}へ</button>` : ""}${ctx.plain ? "" : `<button class="btn" data-tdedit="${id}" data-tdcol="${ctx.col}" aria-expanded="${editing}">編集</button>`}</div>
    ${future ? `<span class="note tdwhy">${FUTURE_REASON}</span>` : ""}
    ${r.slots ? `<div class="td-slots mono">${r.slots.map((s) => slotHtml(s, ctx.now, ctx.actuals) + (s.kind === "actual" || s.actual ? `<button class="btn tdactclear" data-tdactclear="${esc(s.id)}" aria-label="${esc(s.actual?.start ?? s.start)} の実績を外す"${off}>実績を外す</button>` : "") + unplanBtn(s) + rtBtn(s)).join("")}</div>` : ""}
    ${rtSlot ? retimeForm({ ...rtSlot, title: t.title }, { askDel: ctx.askDel === rtSlot.id, lock: lockReason(data, t) }) : ""}${r.slots && !editing && ctx.statusOpts.pendingDone?.id === t.id ? doneAskHtml(ctx.statusOpts.pendingDone) : ""}
    ${why.length ? `<div class="td-why">${why.map(esc).join("・")}</div>` : ""}
    <div class="td-meta">${t.due ? dueLateHtml(fmtMD(t.due), late) : ""}${r.checked ? `<span>チェック <b class="mono">${progress(r)}</b></span>` : ""}<span>予定 <b class="mono">${r.planned}</b> 分</span><span>実績 <b class="mono">${r.actual}</b> 分</span></div>
    ${open ? completeForm(data, t, ctx.day, ctx.today, ctx.now, ctx.draft, ctx.askDoneForm?.id === t.id) : planOpen ? planForm(t, ctx.plan, dayLabel) : ""}
    ${editing ? renderTaskEditPanel(data, ctx.edit, statusCellHtml(t, ctx.statusOpts, lateInfoOf(data, t, ctx.today).overdue > 0)) : ""}
  </li>`;
}

/** スケジュールの右の列の「今日のタスクに登録済み」の短い行。今日の枠・完了・編集は「今日のタスク」の行にあるので、二重に出さない（✓・件名・「もう 1 枠入れる」とその入力欄だけ） */
function regdRow(data, r, ctx) {
  const t = r.task, id = esc(t.id);
  const proj = esc(data.projects.find((p) => p.id === t.projectId)?.name ?? "プロジェクトなし");
  const planOpen = ctx.plan?.key === t.id;
  return `<li class="td-row regd"${planOpen ? "" : ` draggable="true" data-tdrag="${id}" data-dragtask="${id}"`} data-regdrow="${id}">
    <div class="td-main"><span class="regchk" title="この日のタスクに登録済み" aria-label="この日のタスクに登録済み">✓</span><span class="pj">${proj}</span><span class="td-title">${esc(t.title)}</span>${suggestWaitHtml(data, t)}<button class="btn" data-tdplan="${id}" aria-expanded="${planOpen}">もう 1 枠入れる</button></div>
    ${planOpen ? planForm(t, ctx.plan, dayLabelOf(ctx)) : ""}
  </li>`;
}

/** 完了の入力欄の下書き → completeTask の入力（状態はいつも Done）。開始が空なら、日付・終了が入っていても実績は送らない（長さ・終了は無視する）。開始があって終了が空なら送って、completeTask の検査で止める */
export const completeInput = (dr) => ({ actual: dr.start ? { date: dr.date, start: dr.start, end: dr.end } : undefined, status: "Done" });

/**
 * 右の列の中身: 週の候補の一覧（list）・今日の行の一覧（tlist）・催促の組（chasePanel）・週の移動（nav）。opts は renderSideFull と同じ。
 * 登録済みの組は短い行（regdRow）にする。opts.plain（週表示）なら、登録済みの組に分けず、候補の行はドラッグだけの簡素な行にする
 */
function todoParts(data, today, opts) {
  const { plain = false, week, now, open = null, col = "week", draft = null, plan = null, chase = null, edit = null, editCol = null, pendingWait = null, pendingDone = null, askDoneForm = null, retime = null, askDel = null, askUnplan = null } = opts;
  const weekEnd = addDays(week, 6);
  const base = { plain, today, open, openCol: col, draft, askDoneForm, plan, now, actuals: actualSlots(data), edit, editCol, retime, askDel, askUnplan, statusOpts: { pendingWait, pendingDone, todayIds: new Set() } };
  const day = opts.day ?? today; // 見ている日（省略は今日）
  const ctx = { ...base, col: "week", day: today >= week && today <= weekEnd ? today : week, viewDay: day };
  const dayCtx = { ...base, col: "today", day, viewDay: day };
  const rows = weekTasks(data, week, today);
  const ranked = rankTasks(data, today);
  const rank = new Map(ranked.map((k, i) => [k.taskId, i]));
  const todo = rows.filter((r) => r.group !== "done").sort((a, b) => (rank.get(a.task.id) ?? Infinity) - (rank.get(b.task.id) ?? Infinity)); // 順位に無い行は、元の順のまま末尾
  const closed = rows.filter((r) => r.group === "done");
  const trows = todayTasks(data, day);
  const inToday = new Set(trows.map((r) => r.task.id)); // 「この日のタスク」に登録済み（見ている日に枠がある）のタスク
  const fresh = plain ? todo : todo.filter((r) => !inToday.has(r.task.id)), regd = plain ? [] : todo.filter((r) => inToday.has(r.task.id));
  const whyOf = (r) => [...(r.group === "scheduled" ? ["今週に予定あり"] : []), ...restReasons(ranked[rank.get(r.task.id)]?.reasons ?? [])];
  const list = rows.length
    ? (fresh.length ? `<ul class="tdlist">${fresh.map((r) => row(data, r, ctx, whyOf(r))).join("")}</ul>` : "") + (regd.length ? `<h3>この日のタスクに登録済み（${regd.length} 件）</h3><ul class="tdlist">${regd.map((r) => regdRow(data, r, ctx)).join("")}</ul>` : "") + (closed.length ? `<h3>完了</h3><ul class="tdlist">${closed.map((r) => row(data, r, ctx)).join("")}</ul>` : "")
    : `<p class="muted">この週のタスクはありません。</p>`;
  const tlist = trows.length
    ? `<ul class="tdlist">${trows.map((r) => row(data, r, dayCtx)).join("")}</ul>`
    : `<p class="muted">この日の枠のあるタスクはありません。候補から「${dayLabelOf(dayCtx)}へ」を押すか、カレンダーへドラッグします。</p>`;
  const crows = chaseTasks(data, today);
  const chasePanel = crows.length
    ? `<section class="panel tdchase" aria-label="催促"><h2>催促（${crows.length} 件）</h2><ul class="tdlist">${crows.map((r) => chaseRow(data, r, chase)).join("")}</ul></section>`
    : "";
  const nav = `<div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-tdweek="-1" aria-label="前の週">←</button><button class="btn" data-tdweek="1" aria-label="次の週">→</button><button class="btn" data-tdweek-today>今週</button><strong style="margin-left:6px">${fmtMD(week)}〜${fmtMD(weekEnd)} の週</strong></div></div>`;
  return { list, tlist, chasePanel, nav };
}

/**
 * スケジュール画面の右の列（完全版）: 「今日のタスク」（今日の枠のあるタスクの 1 つの組。ドロップ先）・「催促」・「この週のタスク候補」（登録済みの組・完了の組。週の移動は無い）。催促の帯 → 2 列（今日のタスク・候補）の並び。
 * 入力欄は data-td*・data-tf・data-tp・data-ch（結線は app.js）
 * @param opts.week  候補の週の月曜日
 * @param opts.day   見ている日（省略は today）。「この日のタスク」・登録済みの組・「この日へ」の文言と入力欄の初期値・完了の入力欄の日付は、この日。催促・候補の並びと理由は today の基準
 * @param opts.now   {date, time} 未来の予定の枠の判定
 * @param opts.open  完了の入力欄を開いているタスクの ID か null
 * @param opts.col   入力欄を開いた組（"today" か "week"。省略は "week"）。この組の行にだけ出す
 * @param opts.draft 完了の入力欄の下書き（{ key: タスクの ID, date, start, end }）か null
 * @param opts.askDoneForm 完了の入力欄の「Done にしますか」の確認を出しているタスク（{ id }）か null
 * @param opts.plan  「今日へ」の入力欄（{ key: タスクの ID, start, minutes }）か null。候補の行にだけ出す
 * @param opts.chase 催促の入力欄（{ key: タスクの ID, mode: "done"|"edit", days, party, expected }）か null。催促の組の行にだけ出す
 * @param opts.retime 「時刻を直す」を開いている枠の ID か null
 */
export function renderSideFull(data, today, opts) {
  const p = todoParts(data, today, opts);
  const day = opts.day ?? today, dayLabel = day === today ? "今日" : "この日";
  return `<div class="side full dayright">
    ${p.chasePanel}
    <div class="dcols">
      <section class="panel todaytasks tdtoday" data-tddrop aria-labelledby="h-td"><h2 id="h-td">この日のタスク（${fmtMD(day)}）</h2>${p.tlist}</section>
      <section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${p.list}<p class="note" style="margin:10px 0 0">候補の行を「この日のタスク」へ落とすと、「${dayLabel}へ」の入力欄が開きます。カレンダーへドラッグしても置けます(15分刻み・長さ1時間)。この日のタスクの行からも、同じタスクをもう 1 つ置けます。配置済みの枠もドラッグで移動できます。</p></section>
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
