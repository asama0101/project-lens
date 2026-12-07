// スケジュール画面（週／日）。位置と高さは 1 日（00:00〜24:00）に対する % で表し、カレンダーの高さは CSS で決める。
import { addDays, toMin, weekday } from "../../core/dates.js";
import { meetingKind, meetingActualSpan } from "../../core/schedule.js";
import { offDayChecker } from "../../core/holidays.js";
import { sessionKind, allSessions, actualSlots, LAST_END } from "../../core/sessions.js";
import { isClosed, isTaskLocked, isTaskInactive, lockReason, editLockReason } from "../../core/schema.js";
import { esc, fmtMD, wdJa, STATUS_UI } from "../common.js";
import { statusPill, lateBadgesHtml } from "./prio.js";
import { statusCellHtml } from "./project.js";
import { renderTaskPop } from "./taskpop.js";
import { lateInfoOf } from "../../core/metrics.js";
import { todayTasks } from "../../core/week.js";
import { urgentForm, renderSideFull, renderWeekSide, dayPlanHtml, runText, runBandHtml, dueBandsHtml, dayActions, retimeForm, actualFixForm, meetingSetForm } from "./todo.js";
import { runningInfo, switchPreview } from "../running.js";

const SLOT_STEP = 15;
/** これより短い枠・会議（分）は、時刻と件名を 1 行に並べる（class short） */
const SHORT_MIN = 30;

/** 日表示の 1 列の最小幅（px） */
export const LANE_MIN_W = 220;
/** 枠の最低の高さ（px）。描く高さがこれ以下の枠（15 分以下）のつまみは、CSS で 4px にして枠の下端に重ねる */
export const BLK_MIN_PX = 20;
/** 1 時間の高さ（px）。theme.css の --calh（2112px）と同じ */
export const HOUR_PX = 88;

/** 枠の描いた区間（分）。最低の高さに満たない枠は、その高さまで伸ばして見る */
export const drawnSpan = (a, b) => [a, Math.max(b, a + (BLK_MIN_PX * 60) / HOUR_PX)];

/** 画面上の枠 items（{ key, top }）のうち、top が limit 以上の数 n と、その中で top が最小の key（同じなら先頭）。無ければ { n: 0, first: null } */
export function belowCount(items, limit) {
  const below = items.filter((i) => i.top >= limit);
  const first = below.reduce((m, i) => (m && m.top <= i.top ? m : i), null);
  return { n: below.length, first: first ? first.key : null };
}

/** 「これより後に N 件」の見える範囲の下端（画面の y）。本体（.cal-body）の下端が、窓の下端から下端の依頼の帯を引いた位置より下なら、帯（高さ barH）がそこに貼り付くので、帯の上端。本体の下端が見えているなら、帯は本体の直下に出るので、本体の下端。帯が出ているか否かによらず、同じ入力なら同じ値（出入りで N が揺れない） */
export const belowLimit = ({ innerHeight, ib, bodyBottom, barH }) => (bodyBottom > innerHeight - ib ? innerHeight - ib - barH : bodyBottom);

/** 重なる枠を横の列に分ける。items は [{ key, a, b }]（描いた区間の分）。重なりの塊ごとに列数 of を持つ */
export function laneLayout(items) {
  const lanes = new Map();
  let max = 1, group = [], laneEnd = [], groupEnd = -Infinity;
  const close = () => {
    for (const k of group) lanes.get(k).of = laneEnd.length;
    max = Math.max(max, laneEnd.length);
    group = []; laneEnd = [];
  };
  const sorted = [...items].sort((x, y) => x.a - y.a || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  for (const { key, a, b } of sorted) {
    if (group.length && a >= groupEnd) { close(); groupEnd = -Infinity; }
    let i = laneEnd.findIndex((e) => e <= a);
    if (i < 0) i = laneEnd.length;
    laneEnd[i] = b;
    lanes.set(key, { lane: i, of: 0 });
    group.push(key);
    groupEnd = Math.max(groupEnd, b);
  }
  if (group.length) close();
  return { lanes, max };
}

/** 列に置いた枠の style の続き（左端と幅。左右に 2px のすきま） */
export const laneStyle = (lane, of) => `;left:calc(${lane} * 100% / ${of} + 2px);width:calc(100% / ${of} - 4px)`;

/** 枠の大きさの段階。30 分未満は s15、描いた高さが 60px 未満は s30、それ以外は big */
export const blkSize = (lenMin) => (lenMin < SHORT_MIN ? "s15" : (lenMin * HOUR_PX) / 60 < 60 ? "s30" : "big");

/** 浮かぶカードの置き場。枠の直下（下端を超えれば直上）、横は枠の左端（右端を超えれば右端にそろえる） */
export function cardPlace(blk, card, box) {
  const left = Math.max(box.left, Math.min(blk.left, box.right - card.width));
  const top = blk.bottom + card.height <= box.bottom ? blk.bottom : blk.top - card.height;
  return { left, top };
}

/**
 * 日表示の浮かぶカード（予定変更・実績修正・会議の設定のうち、開いている 1 つ。無ければ ""）。data-cardfor は持ち主の枠の data-blk の値（app.js の placeTlCard が、その枠の直下に置く）。
 * side は renderSchedule の opts.side（retime・actFix・mtgSet・cardDraft）。中身は、週表示の行と同じ部品（retimeForm・actualFixForm・meetingSetForm）。cardDraft は、key が data-cardfor と同じときだけ使う
 */
function tlCardHtml(data, side, now) {
  const card = (kind, key, label, inner) => `<div class="tlcard" data-card="${kind}" data-cardfor="${esc(key)}" role="dialog" aria-label="${label}">${inner}</div>`;
  const draft = (key) => (side.cardDraft?.key === key ? side.cardDraft : null);
  const taskOf = (s) => data.tasks.find((t) => t.id === s.taskId);
  if (side.retime) {
    const s = allSessions(data).find((x) => x.id === side.retime && x.kind === "planned");
    return s ? card("rt", s.id, "予定変更", retimeForm(s, { lock: editLockReason(data, taskOf(s)), draft: draft(s.id) })) : "";
  }
  if (side.actFix?.startsWith("m:")) {
    const m = (data.events ?? []).find((e) => `m:${e.id}` === side.actFix);
    if (!m || !dayActions(data, { kind: "meeting", meeting: m }, { day: m.date, today: now.date, now }).actFix) return ""; // 会議の行と同じ: 参加しない会議・始まる前の会議には開かない
    const span = meetingActualSpan(m);
    return card("af", side.actFix, "実績修正", actualFixForm({ id: m.id, kind: "meeting", date: m.date, start: span.start, end: span.end, has: m.confirmed === true }, { draft: draft(side.actFix) }));
  }
  if (side.actFix) {
    const s = allSessions(data).find((x) => x.id === side.actFix && (x.kind === "actual" || x.actual)); // 実績の無い枠には開かない（行と同じ）
    if (!s) return "";
    const act = s.actual ? { date: s.actual.date ?? s.date, start: s.actual.start, end: s.actual.end } : { date: s.date, start: s.start, end: s.end };
    return card("af", s.id, "実績修正", actualFixForm({ id: s.id, kind: s.kind, ...act }, { lock: editLockReason(data, taskOf(s)), draft: draft(s.id) }));
  }
  const m = side.mtgSet ? (data.events ?? []).find((e) => e.id === side.mtgSet && !e.skip) : null;
  return m ? card("mtgset", `m:${m.id}`, "会議の設定", meetingSetForm(data, m)) : "";
}

/** 15 分刻みに丸め、その日（終了が 23:59 まで）に収める（開始の分を返す） */
export function snapStart(minutes, durationMin) {
  const last = Math.floor((LAST_END - durationMin) / SLOT_STEP) * SLOT_STEP;
  return Math.max(0, Math.min(Math.round(minutes / SLOT_STEP) * SLOT_STEP, last));
}

const weekStartOf = (d) => addDays(d, -((weekday(d) + 6) % 7));

/** 時間の軸（00:00〜24:00 の固定）→ 位置計算（すべて % ） */
export function calendarGeometry() {
  const h0 = 0, span = 24 * 60;
  const pc = (m) => ((m - h0) / span) * 100;
  return { h0, span, pc, tp: (m) => `${pc(m).toFixed(3)}%`, ht: (a, b) => `calc(${(pc(b) - pc(a)).toFixed(3)}% - 2px)` };
}

const hoursHtml = (g) => {
  let s = "";
  for (let h = Math.ceil(g.h0 / 60); h * 60 <= g.h0 + g.span; h++) s += `<div class="hour" style="top:${(((h * 60 - g.h0) / g.span) * 100).toFixed(3)}%"><span>${h}:00</span></div>`;
  return s;
};

/** 描いたブロックの区間（span）が、今日の今を含むか（開始ちょうどは含み、終了ちょうどは含まない）。含むなら、ブロックの class と時刻の前の「いま」 */
const nowMark = (ctx, d, span) => {
  const n = toMin(ctx.now.time);
  return d === ctx.now.date && toMin(span.start) <= n && n < toMin(span.end) ? { cls: " now", tag: "<b class=\"nw\">いま</b> " } : { cls: "", tag: "" };
};

/** 実績の区間が予定の区間と違うか（違うときだけ、予定の時刻に影を描く） */
const differs = (p, a) => a.start !== p.start || a.end !== p.end || (a.date ?? p.date) !== p.date;
/**
 * 会議のブロック。確認済み（confirmed: true）で actual を持つ会議（参加しない会議を除く）は、実績の時刻に 1 つ（data-mact）。
 * 戻りは [{ key, a, b, html }]（key は data-blk の値、a・b は描いた区間の分、html(laneCss) はブロック。laneCss は日表示の列の style の続き）
 */
function meetingBlocks(data, d, g, ctx) {
  return (data.events ?? []).filter((m) => m.date === d && (ctx.showSkipped || !m.skip || (ctx.dayView && ctx.mtgSkipped?.has(m.id))))
    .map((m) => (!m.skip && m.confirmed === true && m.actual ? meetingActualBlock(data, m, g, ctx) : meetingBlock(data, m, g, ctx)))
    .filter(Boolean);
}

/** 週表示で、押すと「選んだ日の予定」の行を引く属性（app.js がその行へ移って強調する）。会議の行は、カレンダーに出る会議にいつもある */
const mtgFocus = (m) => ` data-focus="meeting:${esc(m.id)}"`;

/** 日表示の枠の中の文字のボタン。押しても、ドラッグ・つまみは始まらない（app.js が blockPressKind で分ける）。reason があれば押せなくして title に出す */
const tlBtn = (attrs, label, title, reason) => `<button type="button" class="btn tlb" ${attrs} aria-label="${esc(title)} の ${label}"${reason ? ` disabled title="${esc(reason)}"` : ""}>${label}</button>`;
/** 「開始」「終了」「取り消す」。a は dayActions の戻り、target は開始の値（task:<ID> か meeting:<ID>。esc 済み）、slotId は開始する枠 */
const runTlBtns = (a, target, title, slotId) =>
  (a.start ? tlBtn(`data-runstart-block="${target}"${slotId ? ` data-slot="${esc(slotId)}"` : ""}`, "開始", title) : "") +
  (a.finish ? tlBtn("data-runfinish", "終了", title, a.finish.reason) : "") +
  (a.cancel ? tlBtn("data-runcancel", "取り消す", title) : "");
/** 日表示の枠の中身。size は blkSize。15 分の枠（s15）は、件名とボタンだけを 1 行に（ボタンは右寄せ）。ほかは、札などの行（head）の下にボタンの行 */
const tlBody = (size, ttl, head, btns) => {
  const bs = btns ? `<span class="tl-btns">${btns}</span>` : "";
  return size === "s15" ? `<span class="tl-row">${ttl}${bs}</span>` : `<span class="tl-row">${head}</span>${bs}`;
};
/** dayActions に渡す状態（見ている日 d） */
const actCtx = (ctx, d) => ({ day: d, today: ctx.now.date, now: ctx.now });

/**
 * 日表示の会議の枠（札・プロジェクト名・件名・時刻・作業中の札と、dayActions のボタン）。o は { cls, attrs, style, title, tm, len, runOk }。
 * runOk が偽（実績の時刻のブロック）なら「開始」「終了」「取り消す」を出さない。title には予定の時刻を足す
 */
function mtgDayBlk(data, m, o, ctx) {
  const id = esc(m.id), ttl = `<span class="tl-ttl">${esc(m.title)}</span>`;
  const a = dayActions(data, { kind: "meeting", meeting: m }, actCtx(ctx, m.date));
  const run = o.runOk ? a : { start: false, finish: null, cancel: false };
  const btns = runTlBtns(run, `meeting:${id}`, m.title) +
    (a.actFix ? tlBtn(`data-mtgfix="${id}"`, "実績修正", m.title, a.actFix.reason) : "") +
    (a.skip ? tlBtn(`data-mtgskip="${id}"`, "参加しない", m.title) : "") +
    (a.unskip ? tlBtn(`data-mtgunskip="${id}"`, "参加に戻す", m.title) : "") +
    (a.set ? tlBtn(`data-mtgset="${id}"`, "会議の設定", m.title) : "");
  const pname = (data.projects ?? []).find((p) => p.id === m.projectId)?.name;
  const running = !m.skip && data.running?.kind === "meeting" && data.running.eventId === m.id;
  const head = `<span class="pj">${pname ? esc(pname) : "プロジェクト未設定"}</span>${ttl}${o.tm}${running ? `<span class="pill runpill">${esc(runText(data.running, ctx.now.date))}</span>` : ""}`;
  const size = blkSize(o.len);
  return `<div class="${o.cls} tl-${size}" data-blk="m:${id}" ${o.attrs}${run.cancel ? " data-runblk" : ""} style="${o.style}" title="${o.title} 予定 ${esc(m.start)}-${esc(m.end)}">${tlBody(size, ttl, head, btns)}</div>`;
}

/** 実績を持つ会議の、実績の時刻のブロック（実績後の濃い見た目と ✓。ドラッグ・伸縮なし）。span は描いた区間（実績） */
function meetingActualBlock(data, m, g, ctx) {
  const span = meetingActualSpan(m);
  const a = toMin(span.start), b = toMin(span.end);
  const nw = nowMark(ctx, m.date, span);
  const cls = `blk mtg act${nw.cls}${b - a < SHORT_MIN ? " short" : ""}`, style = `top:${g.tp(a)};height:${g.ht(a, b)}`;
  const title = `${esc(m.title)}(予定 ${esc(m.start)}-${esc(m.end)})${m.source === "manual" ? "" : "(予定表から取得)"}`, tm = `<span class="tm">${nw.tag}実績 ${esc(span.start)}-${esc(span.end)} ✓</span>`;
  const html = ctx.dayView
    ? (lane) => mtgDayBlk(data, m, { cls, attrs: `data-mact="${esc(m.id)}" tabindex="0"`, style: style + lane, title, tm, len: b - a, runOk: false }, ctx)
    : () => `<div class="${cls}" data-mact="${esc(m.id)}"${mtgFocus(m)} tabindex="0" style="${style}" title="${title}">${tm}${esc(m.title)}</div>`;
  return { key: `m:${m.id}`, a, b, html };
}

/** 予定の時刻の会議のブロック（actual の無い会議・参加しない会議。描く区間が無ければ null）。confirmed: true なら実績後の見た目（act）。会議のブロックは、ドラッグ・伸縮できない（手動の会議も、題名に「(予定表から取得)」を付けないだけ） */
function meetingBlock(data, m, g, ctx) {
  const a = Math.max(toMin(m.start), g.h0);
  const b = Math.min(toMin(m.end), g.h0 + g.span);
  if (b <= a) return null;
  const manual = m.source === "manual";
  const kind = meetingKind(m, ctx.now);
  const kc = kind === "actual" ? "act" : kind === "unconfirmed" ? "unconf" : "";
  const mark = m.skip ? " 不参加" : kind === "actual" ? " ✓" : kind === "unconfirmed" ? " 未確認" : "";
  const gap = m.actual && (m.actual.start !== m.start || m.actual.end !== m.end) ? ` 実績 ${m.actual.start}-${m.actual.end}` : ""; // 予定とずれた実績（参加しない会議に actual が残っているとき）
  const nw = m.skip ? { cls: "", tag: "" } : nowMark(ctx, m.date, m);
  const cls = `blk mtg ${m.skip ? "skip" : ""} ${kc}${nw.cls}${b - a < SHORT_MIN ? " short" : ""}`, style = `top:${g.tp(a)};height:${g.ht(a, b)}`;
  const title = `${esc(m.title)}${m.skip ? "(参加しない)" : ""}${manual ? "" : "(予定表から取得)"}${esc(gap)}`, tm = `<span class="tm">${nw.tag}${esc(m.start)}-${esc(m.end)}${esc(mark + gap)}</span>`;
  const html = ctx.dayView
    ? (lane) => mtgDayBlk(data, m, { cls, attrs: `data-mtg="${esc(m.id)}" tabindex="0"`, style: style + lane, title, tm, len: b - a, runOk: true }, ctx)
    : () => `<div class="${cls}" data-mtg="${esc(m.id)}"${mtgFocus(m)} tabindex="0" style="${style}" title="${title}">${tm}${esc(m.title)}</div>`;
  return { key: `m:${m.id}`, a, b, html };
}

const KIND_CLS = { actual: "act", unconfirmed: "unconf", planned: "plan" };
const KIND_JA = { act: "実績", unconf: "未確認", plan: "予定" };

/** 2 つの枠（同じ日）の時間が重なるか */
const overlaps = (a, b) => toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

/** 実績のブロックに、予定の時刻を小さな文字で添える長さ（分）。これより短いブロックは title だけ */
const PLAN_NOTE_MIN = 60;

/**
 * その日の描く要素: 実績を持たない枠のブロック（予定の日付がその日）と、実績を持つ予定の枠の実績のブロック（actual.date がその日。ドラッグ・サイズ変更なし）。
 * 週表示では、実績の側（実績だけの枠・実績のブロック）と、実績を持たない予定の枠が重なるときは、予定を左半分・実績を右半分に並べる（重ならなければ全幅。日表示は dayBlocks の列分け）。
 * 各ブロックの t は、描いた区間（実績のブロックなら実績の区間）。戻りは meetingBlocks と同じ形（key は枠の ID）
 */
function sessionBlocks(data, d, g, ctx) {
  const all = allSessions(data);
  const rows = ctx.dayView ? new Map(todayTasks(data, d).map((r) => [r.task.id, r])) : null; // 日表示の枠の札・title に出す、その日の行（前のタスク待ち・チェック・予定分・実績分）
  const withAct = (s) => s.kind === "planned" && s.actual;
  // 完了したプロジェクト・Done のタスクの枠（editLockReason）: 薄く出し（locked）、ドラッグ・つまみ・選ぶ属性を付けない
  const items = all.flatMap((s) => [
    ...(!withAct(s) && s.date === d ? [{ s, t: s, bar: false, isAct: s.kind === "actual" }] : []),
    ...(withAct(s) && s.actual.date === d ? [{ s, t: s.actual, bar: true, isAct: true }] : []),
  ]);
  return items.map(({ s, t, bar, isAct }) => ({ key: s.id, a: toMin(t.start), b: toMin(t.end), html: (lane) => {
    const side = ctx.dayView ? lane : items.some((o) => o.isAct !== isAct && overlaps(o.t, t)) ? (isAct ? ";left:50%;width:50%" : ";left:0;width:50%") : ""; // 左右 50% は週表示だけ
    const c = bar ? "act" : KIND_CLS[sessionKind(s, ctx.now, ctx.actuals)];
    const task = data.tasks.find((x) => x.id === s.taskId);
    const len = toMin(t.end) - toMin(t.start);
    const short = len < SHORT_MIN ? " short" : "";
    const plock = lockReason(data, task), lock = editLockReason(data, task); // 完了したプロジェクト・Done のタスクの枠は、ドラッグ・つまみ・選ぶ属性なし。作業中の「終了」「取り消す」を出すのは、完了したプロジェクトでないときだけ
    const inactive = isTaskInactive(data, task);
    const focus = ctx.dayView || lock || inactive ? "" : ` data-focus="task:${esc(s.taskId)}"`; // 週表示だけ。行の無い枠（完了・保留のプロジェクトのタスク）には付けない
    const attrs = lock ? `tabindex="0"` : bar ? `tabindex="0"${focus} data-actbar="${esc(s.id)}"` : `draggable="true" tabindex="0"${focus}${ctx.dayView ? ` data-drag="${esc(s.id)}"` : ""} data-dragsess="${esc(s.id)}"`;
    const plan = bar ? `予定 ${fmtMD(s.date)} ${s.start}-${s.end}` : ""; // 実績のブロックに添える予定の時刻
    const nw = nowMark(ctx, d, t);
    const cls = `blk task ${c}${short}${nw.cls}${lock ? " locked" : ""}`, style = `top:${g.tp(toMin(t.start))};height:${g.ht(toMin(t.start), toMin(t.end))}${side}`;
    const title = `${esc(s.title)}(${KIND_JA[c]})${bar ? ` ${esc(plan)}` : ""}${lock ? ` ${esc(lock)}` : ""}`;
    const tm = `<span class="tm">${nw.tag}${bar ? "実績 " : ""}${esc(t.start)}-${esc(t.end)}${c === "act" ? " ✓" : c === "unconf" ? " 未確認" : ""}</span>`;
    const rz = bar || lock ? "" : `<i class="rz" data-rz="${esc(s.id)}" aria-label="終了時刻を変更"></i>`;
    if (!ctx.dayView) {
      const note = bar && len >= PLAN_NOTE_MIN && differs(s, s.actual) ? `<span class="pl">${esc(plan)}</span>` : "";
      return `<div class="${cls}" ${attrs} style="${style}" title="${title}">${tm}<span class="ttl">${esc(s.title)}</span>${note}${rz}</div>`;
    }
    // 日表示: 札・プロジェクト名・件名・時刻・状態などの札と、dayActions のボタン。行の無いタスク（完了・保留のプロジェクト）の枠には、ボタンも件名のボタンも出さない
    const r = rows.get(task.id), a = inactive ? null : dayActions(data, { kind: "task", task, slot: s }, actCtx(ctx, d));
    const slot = ctx.btns && !bar && !plock && s.kind === "planned"; // 「開始」「終了」「取り消す」を出す、日表示・今日の、実績の無い予定の枠
    const run = a && slot ? a : { start: false, finish: null, cancel: false };
    const btns = !a ? "" : runTlBtns(run, `task:${esc(s.taskId)}`, s.title, s.id) +
      (a.retime ? tlBtn(`data-rtopen="${esc(s.id)}"`, "予定変更", s.title) : "") +
      (a.actFix ? tlBtn(`data-actfix="${esc(s.id)}"`, "実績修正", s.title, a.actFix.reason) : "");
    const ttl = inactive ? `<span class="tl-ttl">${esc(s.title)}</span>` : `<button class="tl-ttl" data-gedit="${esc(task.id)}">${esc(s.title)}</button>`;
    const pj = (data.projects ?? []).find((p) => p.id === task.projectId)?.name;
    const running = data.running?.kind === "task" && data.running.taskId === task.id;
    const pills = `${running ? `<span class="pill runpill">${esc(runText(data.running, ctx.now.date))}</span>` : statusPill(task)}${lateBadgesHtml(lateInfoOf(data, task, ctx.now.date))}${r?.waiting ? `<span class="pill wait">前のタスク待ち</span>` : ""}${r?.checked ? `<span class="tl-ck mono">${r.checked.done}/${r.checked.total}</span>` : ""}`;
    const head = `<span class="pj">${esc(pj ?? "プロジェクトなし")}</span>${ttl}${tm}${pills}`;
    const more = r ? `${task.due ? ` 期限 ${fmtMD(task.due)}` : ""} 予定 ${r.planned} 分 実績 ${r.actual} 分` : "";
    const size = blkSize(len);
    return `<div class="${cls} tl-${size}" data-blk="${esc(s.id)}" ${attrs}${run.cancel ? " data-runblk" : ""} style="${style}" title="${title}${esc(more)}">${tlBody(size, ttl, head, btns)}${rz}</div>`;
  } }));
}

/**
 * 作業中のブロック（点線。背景は透明で、ほかのブロックを隠さない）。開始〜今の時刻の線。日をまたいだ作業中は、開始の日は開始〜その日の終わり（23:59）、今日は 00:00〜今。
 * それ以外の日（2 日以上またいだ間の日・開始が今日より後）には描かない。ブロックの中に文字は出さず（件名と開始の時刻は title）、押せないので行を引く属性も付けない。
 * 「終了」「取り消す」は、日表示・今日だけ（「終了」は、終了できないとき押せなくして理由を title に出す）。ふつうは「開始」を出していた予定の枠・会議のブロックに出し（carried）、そのブロックが今日に無いときだけ、このブロックの中（.tl-btns）に置く
 */
function runningBlock(data, d, g, ctx, carried = false) {
  const info = runningInfo(data, ctx.now), run = data.running;
  if (!info) return [];
  const today = ctx.now.date, n = toMin(ctx.now.time), st = toMin(info.start);
  const [a, b] = d === info.date && d === today ? [st, n] : d === info.date && d < today ? [st, LAST_END] : d === today && info.date < today ? [0, n] : [null, null];
  if (a === null || b < a) return [];
  const cls = `blk run${run.kind === "meeting" ? " rmtg" : ""}`, style = `top:${g.tp(a)};height:${g.ht(a, b)}`, title = `${esc(info.title)}(${esc(runText(info, today))})`;
  if (!ctx.dayView) return [{ key: "run", a, b, html: () => `<div class="${cls}" style="${style}" title="${title}"></div>` }];
  const show = ctx.btns && d === today && !carried;
  const btns = show ? `<span class="tl-btns">${tlBtn("data-runfinish", "終了", info.title, info.reason)}${tlBtn("data-runcancel", "取り消す", info.title)}</span>` : "";
  return [{ key: "run", a, b, html: (lane) => `<div class="${cls}" data-blk="run"${show ? " data-runblk" : ""} style="${style}${lane}" title="${title}">${btns}</div>` }];
}

/**
 * その日の列の中身。会議・枠のブロック、作業中のブロックを続ける。「終了」「取り消す」を枠・会議のブロックに出したら、作業中のブロックには出さない。
 * 週表示は、この順に連結した文字列（作業中のブロックがいちばん上）。日表示は、描いた区間（drawnSpan）の重なりで列に分け（laneLayout）、開始の時刻・列の順に並べた { html, max, n }（max は列数の最大、n は会議・枠のブロックの数。作業中のブロックは数えない）
 */
function dayBlocks(data, d, g, ctx) {
  const items = [...meetingBlocks(data, d, g, ctx), ...sessionBlocks(data, d, g, ctx)];
  const all = [...items, ...runningBlock(data, d, g, ctx, items.some((x) => x.html("").includes("data-runcancel")))];
  if (!ctx.dayView) return all.map((x) => x.html("")).join("");
  const { lanes, max } = laneLayout(all.map(({ key, a, b }) => { const [x, y] = drawnSpan(a, b); return { key, a: x, b: y }; }));
  const html = all.map((x) => ({ x, ...lanes.get(x.key) })).sort((p, q) => p.x.a - q.x.a || p.lane - q.lane).map(({ x, lane, of }) => x.html(laneStyle(lane, of))).join("");
  return { html, max, n: items.length };
}

/** タスク追加の入力欄の値 → addTaskFull への入力。足りない欄は、欄の名前つきの { field, error }（app.js が通知・赤い欄・フォーカスにする）。期限は、データが日付を要るので、空は断る */
export function urgentInput(f) {
  const title = f.title.trim(), start = f.start.trim(), due = f.due.trim();
  if (!title) return { field: "title", error: "件名が空です" };
  if (!start) return { field: "start", error: "開始日が空です" };
  if (!due) return { field: "due", error: "期限が空です" };
  if (due < start) return { field: "due", error: "期限が開始日より前です" };
  return { input: { title, projectId: f.projectId || null, start, due } };
}

/**
 * 今日の未確認の作業枠のうち、まとめて予定どおりの実績にできるもの（targets。開始の順。完了していないタスクの枠で、完了したプロジェクトのタスクの枠を除く）と、完了済み・完了したプロジェクトのタスクで対象外の枠の数（excluded）。
 * 会議・過去の日は含めない。確認の一覧と、app.js の実行の両方が使う
 */
export function bulkActTargets(data, now) {
  const actuals = actualSlots(data), owner = new Map(data.tasks.map((t) => [t.id, t]));
  const unconf = allSessions(data).filter((s) => s.date === now.date && sessionKind(s, now, actuals) === "unconfirmed");
  const open = unconf.filter((s) => !isClosed(owner.get(s.taskId)) && !isTaskLocked(data, s)).sort((a, b) => toMin(a.start) - toMin(b.start));
  return { targets: open.map((s) => ({ id: s.id, title: s.title, start: s.start, end: s.end, status: owner.get(s.taskId).status })), excluded: unconf.length - open.length };
}

/** まとめて実績にする確認（opts.bulkAct が真で、対象があるとき。枠の ID の配列なら、確認を開いた時点のその枠だけ。true は全部）。対象の枠の一覧を見せて、1 回だけ確認する（行ごとの除外は無い） */
const bulkActAsk = (data, now, open) => {
  const all = open ? bulkActTargets(data, now) : { targets: [] };
  const targets = Array.isArray(open) ? all.targets.filter((x) => open.includes(x.id)) : all.targets, excluded = all.excluded;
  if (!targets.length) return "";
  const n = targets.length, note = (t) => `<span class="note" style="display:block">${t}</span>`;
  const state = targets.some((x) => x.status === "To Do" || x.status === "Waiting") ? note("To Do・Waiting のタスクは In Progress になります（Waiting は待ち先の記録も外れます）") : "";
  return `<div class="ask" role="alert" style="max-width:none">${note(`今日の未確認の作業枠 ${n} 件を、予定どおりの実績にします`)}<ul style="margin:4px 0;padding-left:1.4em">${targets.map((x) => `<li class="mono">${x.start}–${x.end} ${esc(x.title)}</li>`).join("")}</ul>${state}${excluded ? note(`対象外 ${excluded} 件（完了したタスク・完了したプロジェクトのタスクの枠）`) : ""}<div style="display:flex;gap:6px;margin-top:4px"><button class="btn primary" data-bulkactok>${n} 件を予定どおりの実績にする</button><button class="btn" data-bulkactno>やめる</button></div></div>`;
};

/** 色の凡例（上の操作の行に置く）。枠・会議それぞれの予定・実績と、両方に共通の未確認（同じ琥珀の点線）。現在時刻の線、参加しない会議の印（最後。出さないときは見えなくして場所だけ残す。切り替えで凡例の幅が変わり、上の操作の行が折り返すのを防ぐ） */
const legendHtml = (showSkipped) => `<div class="slegend" aria-label="色の凡例"><span><i class="sw plan"></i>予定</span><span><i class="sw unconf"></i>未確認(過ぎた予定・会議)</span><span><i class="sw act"></i>実績(✓)</span><span><i class="sw mtg"></i>会議</span><span><i class="sw mtgact"></i>会議の実績(✓)</span><span><i class="sw now"></i>現在時刻</span>${showSkipped ? '<span><i class="sw skipsw"></i>参加しない会議</span>' : '<span style="visibility:hidden" aria-hidden="true"><i class="sw skipsw"></i>参加しない会議</span>'}</div>`;

/** 現在時刻の赤い線。その日が今日のときだけ（日表示・週表示で共通） */
const nowLineHtml = (d, g, ctx) => d === ctx.now.date && toMin(ctx.now.time) >= g.h0 && toMin(ctx.now.time) <= g.h0 + g.span ? `<span class="nowline" style="top:${g.tp(toMin(ctx.now.time))}" title="現在 ${ctx.now.time}"></span>` : "";

/** カレンダー部分（週または日） */
export function renderCalendar(data, today, opts) {
  const { view = "week", date = today } = opts;
  const ctx = { now: opts.now ?? { date: today, time: "00:00" }, showSkipped: opts.showSkipped === true, actuals: actualSlots(data) };
  ctx.dayView = view !== "week"; // 日表示の枠（中身とボタン）。週表示の枠は、件名と時刻だけ
  ctx.mtgSkipped = ctx.dayView ? opts.side?.mtgSkipped ?? null : null; // 「参加しない」を押した直後の会議 ID（日表示は、設定が切でも枠を残す）
  ctx.btns = ctx.dayView && date === ctx.now.date; // 枠の「開始」「終了」「取り消す」は、見ている日が今日の日表示だけ
  const g = calendarGeometry();
  const isOff = offDayChecker(data.settings);
  let cal;
  if (view === "week") {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekStartOf(date), i));
    const heads = days.map((d) => `<button class="dh ${d === today ? "t" : ""}" data-day="${d}" aria-label="${fmtMD(d)}の1日表示">${fmtMD(d)}(${wdJa(d)})${isOff(d) ? '<small class="mono">—</small>' : ""}</button>`).join("");
    const nowInWeek = days.includes(ctx.now.date); // 今日が週にあれば、全部の列に同じ高さの線を引き、週の中で今の時刻を見比べられるようにする
    const cols = days.map((d) => `<div class="col dz ${d === today ? "today" : ""} ${isOff(d) ? "weekend" : ""}" data-date="${d}">${dayBlocks(data, d, g, ctx)}${nowInWeek ? nowLineHtml(ctx.now.date, g, ctx) : ""}</div>`).join("");
    const dueByDay = days.map((d) => data.tasks.filter((t) => t.due === d && t.status !== "Done" && !isTaskInactive(data, t)));
    // 期限の行: 日付の見出しのすぐ下に固定する（theme.css）。閉じると、各日のセルの代わりに、週の件数の帯だけを出す
    const dueOpen = opts.showDue !== false;
    const dueToggle = `<div class="duehd"><button class="duetg" data-sdue aria-expanded="${dueOpen}" title="期限の行を${dueOpen ? "閉じます" : "開きます"}">期限 ${dueOpen ? "▾" : "▸"}</button></div>`;
    const dues = dueOpen
      ? dueByDay.map((due) => `<div class="duecell">${due.map((t) => `<div style="display:flex;gap:6px;align-items:baseline"><i class="dot ${STATUS_UI[t.status]?.dot ?? ""}${t.due < today ? " is-late" : ""}"></i><span>${esc(t.title)}</span></div>`).join("") || '<span class="muted">—</span>'}</div>`).join("")
      : `<div class="dueoff">この週の期限 ${dueByDay.flat().length} 件</div>`;
    cal = `<div class="cal wk"><div class="week"><div></div>${heads}${dueToggle}${dues}<div class="hrs">${hoursHtml(g)}</div>${cols}</div></div>
      <p class="note" style="margin:8px 0 0">日付を押すと1日表示に切り替わります。枠の時刻の変更・実績の修正は、下の「選んだ日の予定」でできます。</p>`;
  } else {
    const nowLine = nowLineHtml(date, g, ctx);
    const offKinds = data.settings?.countWeekendsAndHolidays === true ? "休み" : "土日・日本の祝日・休み"; // 土日祝を営業日に数える設定のときは、手動の休みだけが休みの日
    const offNote = isOff(date) ? `<p class="note" style="margin:0 0 8px">この日は休みです（${offKinds}）。作業枠は置けません。設定タブの「営業日として扱う日」に指定すると置けます。</p>` : "";
    const { html, max, n } = dayBlocks(data, date, g, ctx); // 時刻のレールは左に固定し、時間軸（.dz）だけを、外側の .tl-scroll で横にスクロールする
    const empty = n || offNote ? "" : `<p class="note tl-empty">この日に予定はありません。候補から「${date === ctx.now.date ? "今日" : "この日"}へ」を押すか、時間軸へドラッグします。</p>`; // 会議も枠も無い日の案内（休みの日は、作業枠を置けないので出さず、休みの案内だけ）
    cal = `${offNote}${empty}<div class="cal tl"><div class="cal-grid tl-grid"><div class="tl-rail">${hoursHtml(g)}</div><div class="tl-scroll"><div class="cal-body dz" id="calbody" data-date="${date}" style="--lanes:${max}">${html}${nowLine}</div></div></div><div class="tl-cards">${tlCardHtml(data, opts.side ?? {}, ctx.now)}</div><div class="tl-more" hidden><button class="btn" data-belowmore>▼ これより後に <b>0</b> 件</button></div></div>`; // 浮かぶカードは、時間軸（.tl-scroll）の外の重ね層（.tl-cards）に置く
  }
  return cal;
}

/**
 * 上の固定の段（.stop）の、操作の行の下に出す切り替えの確認（確認が無い・切り替えられないときは空）。作業中そのものは、ここに出さない（日表示は時間軸の上の作業中の帯（#runband）と時間軸、週表示は「選んだ日の予定」の行とカレンダーに出す）。
 * askSwitch は { target, slotId, floored }。本文は switchPreview（時刻は floored）
 */
export function switchAskHtml(data, askSwitch) {
  const ask = askSwitch ? switchPreview(data, askSwitch.target, askSwitch.floored) : null;
  return ask?.canSwitch ? `<div class="runask" role="alert"><span class="note">${esc(ask.text)}</span><button class="btn primary" data-runswitchok>終了して開始する</button><button class="btn" data-runswitchno>やめる</button></div>` : "";
}

/**
 * @param opts.view      "week" | "day"
 * @param opts.date      表示する日（週表示ではその日を含む週）
 * @param opts.now       {date, time}  現在時刻（過ぎた予定の判定に使う）
 * @param opts.urgentDraft 追加中のタスクの下書き / opts.tpop 右の列の「編集」で開く窓 { id, x, y, askDel }
 * @param opts.side      右の列の状態（日表示は renderSideFull に渡す。週表示は、右の列は week だけ読み、「選んだ日の予定」に全体を渡す） { week, plan, chase, retime, actFix, mtgSet, cardDraft }（日表示の retime・actFix・mtgSet は、右の列でなく、時間軸の浮かぶカード（tlCardHtml）に開く）。週の省略は表示中の週（app.js は、カレンダーの週に付いて動く S.todoWeek を渡す）
 * @param opts.showSkipped  true なら「参加しない」の会議も出す（既定は出さない）
 * @param opts.showDue   false なら週表示の期限の行を閉じる（既定は開く）
 * @param opts.askSwitch 切り替えの確認 { target, slotId, floored }（上の固定の段の、操作の行の下に出す。switchAskHtml）
 * @param opts.wkDay     週表示で選んだ日（カレンダーの下の「選んだ日の予定」に出す）。無い・週の外なら、今日（週に今日が無ければ月曜）
 */
export function renderSchedule(data, today, opts) {
  const { view = "week", date = today } = opts;
  const now = opts.now ?? { date: today, time: "00:00" };
  const step = view === "week" ? 7 : 1;
  const days = view === "week" ? [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekStartOf(date), i)) : [date];
  const title = view === "week" ? `${fmtMD(days[0])}〜${fmtMD(days[6])} の週` : `${fmtMD(date)}(${wdJa(date)})`;
  const inView = allSessions(data).filter((s) => days.includes(s.date) || days.includes(s.actual?.date)); // 予定の日付か、実績の日付が範囲内
  const actuals = actualSlots(data);
  const kinds = inView.map((s) => sessionKind(s, now, actuals)); // 実績を持つ枠は actual なので、予定・未確認の件数に入らない
  const hours = actuals.filter((a) => days.includes(a.date)).reduce((a, s) => a + toMin(s.end) - toMin(s.start), 0) / 60;
  const planned = kinds.filter((k) => k === "planned").length;
  const unconfS = kinds.filter((k, i) => k === "unconfirmed" && !isTaskLocked(data, inView[i])).length; // 完了したプロジェクトのタスクの枠は数えない
  const unconfM = (data.events ?? []).filter((m) => days.includes(m.date) && meetingKind(m, now) === "unconfirmed").length;
  const unconf = unconfS + unconfM;
  const bulkBtn = days.includes(now.date) && bulkActTargets(data, now).targets.length ? `<button class="btn" data-bulkact title="今日の未確認の作業枠を、予定どおりの時刻で、まとめて実績にします（先に一覧を確認します）">まとめて予定どおりにする</button>` : "";
  const calOpts = { ...opts, view, date, now };

  const nav = `<div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-nav="${-step}" aria-label="前へ">←</button><button class="btn" data-nav="${step}" aria-label="次へ">→</button><button class="btn" data-sgoto>今日</button><span class="ttlbox"><strong class="${view === "day" && date === today ? "dtt" : ""}">${title}</strong></span>${legendHtml(opts.showSkipped === true)}</div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="chip-btn pref" data-sskip aria-pressed="${opts.showSkipped === true}" title="「参加しない」にした会議を、カレンダーに出したり隠したりします">参加しない会議</button><div class="seg" role="group" aria-label="表示"><button data-sview="week" aria-pressed="${view === "week"}">週</button><button data-sview="day" aria-pressed="${view === "day"}">日</button></div></div></div>
    <div class="summary"><span>実績 <b class="mono">${hours.toFixed(1)}時間</b></span><span>予定 <b class="mono">${planned}件</b></span>${unconf ? `<span class="pill wait">未確認 ${unconf}件（作業枠 ${unconfS}・会議 ${unconfM}）</span>` : ""}${bulkBtn}</div>`;
  const pt = opts.tpop ? data.tasks.find((t) => t.id === opts.tpop.id) : null; // 右の列の「編集」で開く窓（ガントと同じ。ID は出さない）
  const pop = pt ? renderTaskPop(data, opts.tpop, statusCellHtml(pt, opts, lateInfoOf(data, pt, today).overdue > 0, { lock: lockReason(data, pt) }), { ids: false }) : "";
  const sideOpts = { ...opts.side, now, showSkipped: opts.showSkipped === true, pendingWait: opts.tpop?.id === opts.pendingWait ? null : opts.pendingWait, pendingDone: opts.tpop?.id === opts.pendingDone?.id ? null : opts.pendingDone }; // 窓を開いているタスクの確認（待ち先の入力も）は、窓の中に出す（行・作業中の欄・作業中の帯のカードと二重にしない）
  const side = view === "week"
    ? renderWeekSide(data, today, { week: opts.side?.week ?? weekStartOf(date), now })
    : renderSideFull(data, today, { ...sideOpts, week: weekStartOf(date), day: date }); // 日表示の右の列は、催促・候補（予定変更・実績修正・会議の設定は、時間軸の浮かぶカード tlCardHtml に開く）
  const head = `<div class="stop">${nav}${switchAskHtml(data, opts.askSwitch)}</div><div id="mtgslot">${urgentForm(data, opts.urgentDraft)}${bulkActAsk(data, now, days.includes(now.date) && opts.bulkAct)}</div>`;
  const cal = `<div id="calslot">${renderCalendar(data, today, calOpts)}</div>`;
  if (view === "day") {
    const band = `<div id="runband">${runBandHtml(data, { now, today, day: date, statusOpts: { pendingWait: sideOpts.pendingWait, pendingDone: sideOpts.pendingDone } })}${date === today ? dueBandsHtml(data, now, opts.dueMore === true) : ""}</div>`; // 作業中の帯（日表示の、#mtgslot の下・時間軸の上の固定の段。帯の下の浮かぶカードも、この中）の下に、「開始の時間です」の帯
    return `<div class="sday"><section class="panel">${head}${band}<div class="dgrid">${cal}${side}</div></section></div>${pop}`;
  }
  const wkDay = days.includes(opts.wkDay) ? opts.wkDay : days.includes(today) ? today : days[0]; // 週表示のカレンダーの下の「選んだ日の予定」（dayPlanHtml の行と、行の下のその場入力）
  const plan = `<section class="panel wkplan" aria-labelledby="h-wp"><h2 id="h-wp">選んだ日の予定（${fmtMD(wkDay)}）</h2>${dayPlanHtml(data, today, wkDay, sideOpts)}</section>`;
  return `<div class="cols"><section class="panel">${head}${cal}${plan}</section>${side}</div>${pop}`;
}

