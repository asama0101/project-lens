// 作業中（data.running）の開始・取り消す・終了。すべて不変更新で、断るときは例外にする（呼び出し側が理由を表示する）。
import { addDays, diffDays, toMin, toHHMM } from "../core/dates.js";
import { LAST_END, MIN_LEN } from "../core/sessions.js";
import { isClosed, isTaskInactive, lockReason } from "../core/schema.js";
import { setMeetingActual } from "../core/schedule.js";
import { todayTasks } from "../core/week.js";
import { recordDayActual } from "./edit.js";

const DAY = 24 * 60;

/** 時刻を、超えない最大の 15 分の区切りへ切り下げる（"09:12" → "09:00"） */
export const floorQuarter = (time) => toHHMM(Math.floor(toMin(time) / 15) * 15);

/**
 * 「開始の時間です」の対象。now.date の予定のうち、開始時刻 ≦ now.time < 終了時刻で、まだ始めていない（canStart が通る）もの。
 * タスクは予定の枠で actual が無いもの、会議は参加する・確認済みでない・実績の無いもの。並びは開始時刻の昇順、同じなら key（task:<枠の ID>・meeting:<会議の ID>）
 */
export function dueNowItems(data, now) {
  const inside = (start, end) => start <= now.time && now.time < end;
  const items = [];
  for (const { task, slots } of todayTasks(data, now.date)) {
    if (!canStart(data, { kind: "task", taskId: task.id }, now).ok) continue;
    for (const slot of slots) if (slot.kind === "planned" && !slot.actual && inside(slot.start, slot.end)) items.push({ kind: "task", task, slot, key: `task:${slot.id}`, start: slot.start });
  }
  for (const meeting of data.events ?? []) {
    if (meeting.date === now.date && inside(meeting.start, meeting.end) && canStart(data, { kind: "meeting", eventId: meeting.id }, now).ok) items.push({ kind: "meeting", meeting, key: `meeting:${meeting.id}`, start: meeting.start });
  }
  return items.sort((a, b) => a.start.localeCompare(b.start) || a.key.localeCompare(b.key)).map(({ start, ...item }) => item);
}

/** 作業中の開始（run.date・run.start）から now（{ date, time }）までの経過 "HH:MM"。負にはしない */
export function elapsedText(run, now) {
  const min = Math.max(0, diffDays(now.date, run.date) * DAY + toMin(now.time) - toMin(run.start));
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** 次の :00・:15・:30・:45 までのミリ秒（ちょうどの刻みでは 15 分後）に 500 を足す（刻みを少し過ぎてから描くため） */
export function msToNextQuarter(date = new Date()) {
  const Q = 15 * 60000;
  const t = (date.getMinutes() * 60 + date.getSeconds()) * 1000 + date.getMilliseconds();
  return Q - (t % Q) + 500;
}

/** 15 分ごとの更新で何をするか。"none" は何もしない（スケジュール以外・固定の時計）、"line" は赤い線だけ動かす（入力・カード・ドラッグなどの最中）、"redraw" は描き直す */
export function tickAction({ screen, busy, fixed }) {
  if (screen !== "schedule" || fixed) return "none";
  return busy ? "line" : "redraw";
}

/** 待ち先の入力・Done の確認の、押す先（入力欄・ボタン）。画面に出ているかの判定に使う */
export const CONFIRM_PROMPT_SEL = "[data-waitparty],[data-doneok],[data-ckall],[data-lastok],[data-lastkeep],[data-doneno]";

/** 待ち先の入力・Done の確認が「開いている」か。状態（pendingWait・pendingDone）が残っていても、確認が画面に出ていなければ（タブの切り替え・窓を閉じたあと）開いていない */
export function confirmOpen({ pendingWait, pendingDone, onScreen }) {
  return !!(pendingWait || pendingDone) && !!onScreen;
}

/** fn を呼び、例外が出ても出なくても、そのあとで arm（次の予約）を呼ぶ。例外は握りつぶさず、そのまま伝える */
export function runThenRearm(fn, arm) {
  try { fn(); } finally { arm(); }
}

/** 作業中が同じか（種別・タスクか会議の ID・日付・開始・枠 ID）。どちらも無ければ同じ */
const sameRun = (a, b) => {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && a.taskId === b.taskId && a.eventId === b.eventId && a.date === b.date && a.start === b.start && a.slotId === b.slotId;
};
const needSame = (data, expect) => {
  if (!sameRun(data.running, expect)) throw new Error("作業中が、ほかの端末で変わりました");
};

/**
 * 作業中の開始（run.date・run.start）から、切り下げた終了（floored）までを、実績の区間にする（データを読まない純計算）。
 * 長さが 15 分に満たなければ、開始を終了の 15 分前へ早める（全体に当ててから日ごとに分ける）。開始の日の 00:00 より前へ早められなければ、空にして dropped。
 * 日ごとの切れ端は、前日は 23:59 まで、当日は 00:00 から。15 分に満たない切れ端は dropped（minutes は切れ端の長さ）
 */
export function spansOf(run, floored) {
  const days = diffDays(floored.date, run.date);
  const end = days * DAY + toMin(floored.time);
  const start = Math.min(toMin(run.start), end - MIN_LEN);
  if (start < 0) return { spans: [], dropped: [{ date: run.date, minutes: Math.max(0, end - toMin(run.start)) }] };
  const spans = [], dropped = [];
  for (let k = 0; k <= days; k++) {
    const date = addDays(run.date, k);
    const lo = Math.max(start - k * DAY, 0), hi = Math.min(end - k * DAY, LAST_END);
    if (hi - lo >= MIN_LEN) spans.push({ date, start: toHHMM(lo), end: toHHMM(hi) });
    else dropped.push({ date, minutes: Math.max(0, hi - lo) });
  }
  return { spans, dropped };
}

/**
 * 作業中の表示と、「終了」を押せるか。作業中が無ければ null（手で壊した作業中＝オブジェクトでない・kind/date/start が無い、も null。検査は validate が報告する）。
 * 終了できない（「取り消す」だけ）: タスクが削除・プロジェクトが完了・開始の日が今日の 2 日以上前か今日より後。会議が削除・参加しない・開始の日が今日でない
 */
export function runningInfo(data, now) {
  const run = data.running;
  if (!run || typeof run !== "object" || !run.kind || !run.date || !run.start) return null;
  const days = diffDays(now.date, run.date);
  let id, title, reason = "";
  if (run.kind === "meeting") {
    const m = data.events.find((e) => e.id === run.eventId);
    [id, title] = [run.eventId, m?.title ?? "（削除された会議）"];
    if (!m) reason = "削除された会議です";
    else if (m.skip) reason = "参加しない会議です";
    else if (days !== 0) reason = "今日でない日の会議です";
  } else {
    const t = data.tasks.find((x) => x.id === run.taskId);
    [id, title] = [run.taskId, t?.title ?? "（削除されたタスク）"];
    if (!t) reason = "削除されたタスクです";
    else if (lockReason(data, t)) reason = lockReason(data, t);
    else if (days >= 2) reason = "2 日以上前に開始した作業中です。取り消してください";
    else if (days < 0) reason = "開始の日が今日より後です";
  }
  return { kind: run.kind, id, title, date: run.date, start: run.start, canFinish: !reason, reason };
}

/**
 * 今日の行に「開始」を出すか。target は { kind: "task", taskId } か { kind: "meeting", eventId }。ほかの作業中があっても開始できる（切り替え）。
 * タスク: 今日に予定の枠か実績があり、完了していない、進行中のプロジェクトのタスクで、作業中でない。会議: 今日の、始まった、参加しない会議でない、実績の無い、作業中でない会議
 */
export function canStart(data, target, now) {
  const run = data.running;
  if (target.kind === "meeting") {
    const m = data.events.find((e) => e.id === target.eventId);
    if (!m || m.date !== now.date || m.skip || m.confirmed === true || m.actual) return { ok: false, reason: "開始できない会議です" };
    if (run?.kind === "meeting" && run.eventId === m.id) return { ok: false, reason: "作業中です" };
    return { ok: true };
  }
  const t = data.tasks.find((x) => x.id === target.taskId);
  const today = (s) => s.date === now.date || s.actual?.date === now.date;
  if (!t || isClosed(t) || isTaskInactive(data, t) || !(t.sessions ?? []).some(today)) return { ok: false, reason: "開始できないタスクです" };
  if (run?.kind === "task" && run.taskId === t.id) return { ok: false, reason: "作業中です" };
  return { ok: true };
}

/** 作業中にする（開始は floored）。expect（押した時点の作業中）が最新と違う・ほかの作業中がある・対象が無いは Error。状態は変えない */
export function startRunning(data, target, floored, { slotId, expect } = {}) {
  needSame(data, expect);
  if (data.running) throw new Error("ほかの作業中があります");
  if (target.kind === "meeting") {
    if (!data.events.some((e) => e.id === target.eventId)) throw new Error(`会議 ${target.eventId} がありません`);
    return { ...data, running: { kind: "meeting", eventId: target.eventId, date: floored.date, start: floored.time } };
  }
  if (!data.tasks.some((t) => t.id === target.taskId)) throw new Error(`タスク ${target.taskId} がありません`);
  return { ...data, running: { kind: "task", taskId: target.taskId, date: floored.date, start: floored.time, ...(slotId && { slotId }) } };
}

/** 作業中を捨てる（実績は残らない）。最新の作業中が expect と違う・無いは Error */
export function cancelRunning(data, { expect }) {
  needSame(data, expect);
  if (!data.running) throw new Error("作業中はありません");
  const { running, ...rest } = data;
  return rest;
}

/**
 * 作業中を終了し、開始〜floored を実績にする。タスクは、日ごとに recordDayActual で書き（slotId は開始の日だけ）、1 日でも失敗したら Error（入力のデータは変わらない）。
 * 会議は、setMeetingActual で書いて確認済みにする（ほかの実績との重なりは見ない）。会議に実績が既にあれば Error（作業中は残る）。
 * 15 分に満たない切れ端は書かず、notes に通知文を入れる。成功すれば、書いた分か実績にしなかった分が必ずあるので、作業中を消す。wrote は書いた実績の数（0 なら状態は変わらない）
 */
export function finishRunning(data, floored, { expect }) {
  needSame(data, expect);
  const run = data.running;
  if (!run) throw new Error("作業中はありません");
  const info = runningInfo(data, floored);
  if (!info.canFinish) throw new Error(info.reason);
  const { spans, dropped } = spansOf(run, floored);
  let d = data;
  if (run.kind === "meeting") {
    const m = data.events.find((e) => e.id === run.eventId);
    if (m.confirmed === true || m.actual) throw new Error(`「${m.title}」に実績が既にあります`);
    // 会議は始まる前でも開始・終了できる。「未来の会議」の検査には、終了が予定の開始より前なら予定の開始を渡す（実績は開始〜切り下げた終了で、それより後にはならない）
    const now = { date: floored.date, time: floored.time < m.start ? m.start : floored.time };
    for (const s of spans) d = setMeetingActual(d, m.id, s, now);
  } else {
    for (const s of spans) d = recordDayActual(d, d.tasks.find((t) => t.id === run.taskId), s, floored, s.date === run.date ? run.slotId : undefined, { allowDone: true }); // 作業中に Done にしたタスクの終了も、実績を書く（内部の記録は Done の拒否を通す）
  }
  const { running, ...rest } = d;
  return { data: rest, notes: dropped.map((x) => `${x.minutes} 分は、15 分未満のため、実績にしませんでした`), wrote: spans.length };
}

/**
 * 切り替え。前の作業中を floored で終了し、続けて target を floored で開始する。どちらかが Error なら全体が Error（入力のデータは変わらない）。
 * expect は押した時点の作業中（前の作業の終了で確かめる）。Done の確認用の情報は返さない
 */
export function switchRunning(data, target, floored, { expect, slotId } = {}) {
  const { data: d, notes } = finishRunning(data, floored, { expect });
  return { data: startRunning(d, target, floored, { slotId, expect: null }), notes };
}

/** 切り替えの確認の本文。前の作業が終了できない・前の会議に実績が既にある・作業中が無いときは canSwitch: false */
export function switchPreview(data, target, floored) {
  const info = runningInfo(data, floored);
  if (!info) return { text: "", canSwitch: false };
  if (!info.canFinish) return { text: `「${info.title}」が作業中です。先に取り消してください`, canSwitch: false };
  const m = info.kind === "meeting" && data.events.find((e) => e.id === info.id);
  if (m && (m.confirmed === true || m.actual)) return { text: `「${info.title}」は、すでに実績があります。先に実績を消すか、取り消してください`, canSwitch: false };
  const next = target.kind === "meeting" ? data.events.find((e) => e.id === target.eventId)?.title : data.tasks.find((t) => t.id === target.taskId)?.title;
  const run = data.running, { spans } = spansOf(run, floored);
  const early = spans[0]?.date === run.date && spans[0].start < run.start;
  const note = !spans.length ? "。15 分未満のため、実績になりません" : early ? `。開始を ${spans[0].start} に早めて 15 分にします` : "";
  return { text: `「${info.title}」を ${floored.time} で終了して実績にし、「${next}」を開始します${note}`, canSwitch: true };
}
