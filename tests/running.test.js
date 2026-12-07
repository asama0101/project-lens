import { test } from "node:test";
import assert from "node:assert/strict";
import { rankTasks, setMeetingActual } from "../plugins/project-lens/src/core/schedule.js";
import { workload, periodRange } from "../plugins/project-lens/src/core/workload.js";
import { futurePlanned } from "../plugins/project-lens/src/core/sessions.js";
import { lockReason } from "../plugins/project-lens/src/core/schema.js";
import { floorQuarter, spansOf, runningInfo, canStart, startRunning, cancelRunning, finishRunning, switchRunning, switchPreview } from "../plugins/project-lens/src/ui/running.js";

const D7 = "2026-12-07", D8 = "2026-12-08";
const task = (d, id = "T1") => d.tasks.find((t) => t.id === id);
/** 最小のデータ。T1 は To Do・進行中のプロジェクト。sessions は T1 の枠 */
const base = ({ sessions = [], t1 = {}, running, events = [], projectStatus = "進行中" } = {}) => ({
  settings: {},
  projects: [{ id: "P", name: "P", status: projectStatus }],
  tasks: [
    { id: "T1", projectId: "P", title: "機器の発注", status: "To Do", due: "2026-12-31", sessions, ...t1 },
    { id: "T2", projectId: "P", title: "ログの収集", status: "To Do", due: "2026-12-31", sessions: [] },
  ],
  events,
  ...(running && { running }),
});
const run = (date, start, extra = {}) => ({ kind: "task", taskId: "T1", date, start, ...extra });
const at = (date, time) => ({ date, time });

// ---- floorQuarter ----
test("floorQuarter: 15 分の区切りへ切り下げる", () => {
  assert.deepEqual(["09:12", "10:05", "23:59", "00:00", "09:15"].map(floorQuarter), ["09:00", "10:00", "23:45", "00:00", "09:15"]);
});

// ---- spansOf ----
const sp = (r, f) => spansOf(r, f);
test("spansOf: 09:12 開始・10:05 終了 → 09:00〜10:00", () => {
  assert.deepEqual(sp(run(D7, floorQuarter("09:12")), at(D7, floorQuarter("10:05"))), { spans: [{ date: D7, start: "09:00", end: "10:00" }], dropped: [] });
});
test("spansOf: 0 分（終了 09:00）→ 開始を 15 分早めて 08:45〜09:00", () => {
  assert.deepEqual(sp(run(D7, "09:00"), at(D7, "09:00")).spans, [{ date: D7, start: "08:45", end: "09:00" }]);
});
test("spansOf: 時計が戻って終了が開始より前 → 終了の 15 分前から", () => {
  assert.deepEqual(sp(run(D7, "09:00"), at(D7, "08:00")).spans, [{ date: D7, start: "07:45", end: "08:00" }]);
});
test("spansOf: 00:00 開始・00:00 終了 → 空で、0 分を dropped", () => {
  assert.deepEqual(sp(run(D7, "00:00"), at(D7, "00:00")), { spans: [], dropped: [{ date: D7, minutes: 0 }] });
});
test("spansOf: 23:45 開始・23:45 終了 → 23:30〜23:45", () => {
  assert.deepEqual(sp(run(D7, "23:45"), at(D7, "23:45")).spans, [{ date: D7, start: "23:30", end: "23:45" }]);
});
test("spansOf: 12/7 23:00 → 12/8 00:15 → 23:00〜23:59 と 00:00〜00:15", () => {
  assert.deepEqual(sp(run(D7, "23:00"), at(D8, "00:15")), { spans: [{ date: D7, start: "23:00", end: "23:59" }, { date: D8, start: "00:00", end: "00:15" }], dropped: [] });
});
test("spansOf: 12/7 23:45 → 12/8 00:15 → 前日の 14 分を dropped、00:00〜00:15 だけ", () => {
  assert.deepEqual(sp(run(D7, "23:45"), at(D8, "00:15")), { spans: [{ date: D8, start: "00:00", end: "00:15" }], dropped: [{ date: D7, minutes: 14 }] });
});
test("spansOf: 12/7 23:00 → 12/8 00:00 → 23:00〜23:59 だけ、当日の 0 分を dropped", () => {
  assert.deepEqual(sp(run(D7, "23:00"), at(D8, "00:00")), { spans: [{ date: D7, start: "23:00", end: "23:59" }], dropped: [{ date: D8, minutes: 0 }] });
});
test("spansOf: 12/7 23:45 → 12/8 00:00 → 0 件、dropped 2 件", () => {
  assert.deepEqual(sp(run(D7, "23:45"), at(D8, "00:00")), { spans: [], dropped: [{ date: D7, minutes: 14 }, { date: D8, minutes: 0 }] });
});

// ---- runningInfo ----
test("runningInfo: 作業中が無ければ null", () => {
  assert.equal(runningInfo(base(), at(D7, "10:00")), null);
});
test("runningInfo: 手で壊した作業中（オブジェクトでない・kind/date/start が無い）は、作業中が無いとして null（画面を描けなくしない）", () => {
  for (const r of ["x", 1, [], {}, { kind: "task", taskId: "T1", start: "09:00" }, { kind: "task", taskId: "T1", date: D7 }, { taskId: "T1", date: D7, start: "09:00" }]) {
    assert.equal(runningInfo({ ...base(), running: r }, at(D7, "10:00")), null, JSON.stringify(r));
  }
});
test("runningInfo: 当日・翌日は終了できる", () => {
  const d = base({ running: run(D7, "09:00") });
  assert.deepEqual(runningInfo(d, at(D7, "10:00")), { kind: "task", id: "T1", title: "機器の発注", date: D7, start: "09:00", canFinish: true, reason: "" });
  assert.equal(runningInfo(d, at(D8, "00:10")).canFinish, true);
});
test("runningInfo: タスクの終了できない条件（プロジェクトが完了・削除・2 日以上前・今日より後）", () => {
  const r = run(D7, "09:00");
  const no = (d, now = at(D7, "10:00")) => { const i = runningInfo(d, now); assert.equal(i.canFinish, false); assert.ok(i.reason); return i; };
  no(base({ running: r, projectStatus: "完了" }));
  assert.equal(no({ ...base(), running: { ...r, taskId: "X" } }).title, "（削除されたタスク）");
  no(base({ running: r }), at("2026-12-09", "08:00"));
  no(base({ running: r }), at("2026-12-06", "23:00"));
  assert.equal(runningInfo(base({ running: r, projectStatus: "保留" }), at(D7, "10:00")).canFinish, true); // 保留は含まない
});
test("runningInfo: Done のタスクの作業中は終了できる（閉じたプロジェクトは、いまのまま終了できない）", () => {
  const r = run(D7, "09:00"), done = { status: "Done", doneAt: D7 };
  assert.deepEqual(runningInfo(base({ running: r, t1: done }), at(D7, "10:00")), { kind: "task", id: "T1", title: "機器の発注", date: D7, start: "09:00", canFinish: true, reason: "" });
  const closed = base({ running: r, t1: done, projectStatus: "完了" });
  const i = runningInfo(closed, at(D7, "10:00"));
  assert.deepEqual([i.canFinish, i.reason], [false, lockReason(closed, task(closed))]);
  assert.ok(i.reason);
});
test("runningInfo: 会議の終了できない条件（参加しない・削除・日付が違う）", () => {
  const m = { id: "m1", date: D7, start: "10:00", end: "11:00", title: "定例", skip: false };
  const r = { kind: "meeting", eventId: "m1", date: D7, start: "10:00" };
  assert.deepEqual(runningInfo(base({ running: r, events: [m] }), at(D7, "10:30")), { kind: "meeting", id: "m1", title: "定例", date: D7, start: "10:00", canFinish: true, reason: "" });
  assert.equal(runningInfo(base({ running: r, events: [{ ...m, skip: true }] }), at(D7, "10:30")).canFinish, false);
  const gone = runningInfo(base({ running: r }), at(D7, "10:30"));
  assert.deepEqual([gone.canFinish, gone.title], [false, "（削除された会議）"]);
  assert.equal(runningInfo(base({ running: r, events: [m] }), at(D8, "00:10")).canFinish, false);
});

// ---- canStart ----
test("canStart: 今日に枠のある未完了のタスクだけ開始できる", () => {
  const today = [{ id: "S1", date: D7, start: "09:00", end: "10:00", kind: "planned" }];
  const now = at(D7, "09:10"), t = { kind: "task", taskId: "T1" };
  assert.equal(canStart(base({ sessions: today }), t, now).ok, true);
  assert.equal(canStart(base({ sessions: [{ ...today[0], date: D8 }] }), t, now).ok, false); // 今日に枠が無い
  assert.equal(canStart(base({ sessions: today, t1: { status: "Done" } }), t, now).ok, false);
  assert.equal(canStart(base({ sessions: today, projectStatus: "保留" }), t, now).ok, false);
  assert.equal(canStart(base({ sessions: today, running: run(D7, "09:00") }), t, now).ok, false); // 作業中のタスク
  assert.equal(canStart(base({ sessions: today, running: { ...run(D7, "09:00"), taskId: "T2" } }), t, now).ok, true); // ほかの作業中は切り替え
});
test("canStart: 会議は今日の、参加しない会議でない・実績の無い会議だけ（始まる前でも開始できる）", () => {
  const m = { id: "m1", date: D7, start: "10:00", end: "11:00", title: "定例", skip: false };
  const t = { kind: "meeting", eventId: "m1" }, now = at(D7, "10:07");
  assert.equal(canStart(base({ events: [m] }), t, now).ok, true);
  assert.equal(canStart(base({ events: [m] }), t, at(D7, "09:59")).ok, true); // 始まる前でも開始できる（タスクと同じ）
  assert.equal(canStart(base({ events: [{ ...m, skip: true }] }), t, now).ok, false);
  assert.equal(canStart(base({ events: [{ ...m, confirmed: true, actual: { start: "10:00", end: "10:30" } }] }), t, now).ok, false);
  assert.equal(canStart(base({ events: [{ ...m, date: D8 }] }), t, at(D7, "12:00")).ok, false); // 今日の会議でない
  assert.equal(canStart(base({ events: [m], running: { kind: "meeting", eventId: "m1", date: D7, start: "10:00" } }), t, now).ok, false);
});

// ---- startRunning ----
test("startRunning: running を置き、状態は変えない。slotId は渡したときだけ", () => {
  const d = base();
  const a = startRunning(d, { kind: "task", taskId: "T1" }, at(D7, "09:00"), { expect: null });
  assert.deepEqual(a.running, { kind: "task", taskId: "T1", date: D7, start: "09:00" });
  assert.equal(task(a).status, "To Do");
  assert.equal(d.running, undefined);
  const b = startRunning(d, { kind: "task", taskId: "T1" }, at(D7, "09:00"), { slotId: "S2", expect: null });
  assert.equal(b.running.slotId, "S2");
  const m = startRunning(base({ events: [{ id: "m1", date: D7, start: "10:00", end: "11:00", title: "定例" }] }), { kind: "meeting", eventId: "m1" }, at(D7, "10:00"), { expect: null });
  assert.deepEqual(m.running, { kind: "meeting", eventId: "m1", date: D7, start: "10:00" });
});
test("startRunning: ほかの作業中がある・expect が違うときは Error", () => {
  const busy = base({ running: { ...run(D7, "08:00"), taskId: "T2" } });
  assert.throws(() => startRunning(busy, { kind: "task", taskId: "T1" }, at(D7, "09:00"), { expect: null }));
  assert.throws(() => startRunning(busy, { kind: "task", taskId: "T1" }, at(D7, "09:00"), { expect: busy.running }));
});

// ---- cancelRunning ----
test("cancelRunning: running を消す。実績は触らない。expect が違う・無いは Error", () => {
  const d = base({ running: run(D7, "09:00") });
  const a = cancelRunning(d, { expect: run(D7, "09:00") });
  assert.equal("running" in a, false);
  assert.deepEqual(a.tasks, d.tasks);
  assert.ok(d.running);
  assert.throws(() => cancelRunning(d, { expect: run(D7, "09:15") }));
  assert.throws(() => cancelRunning(d, { expect: { ...run(D7, "09:00"), slotId: "S1" } }));
  assert.throws(() => cancelRunning(base(), { expect: run(D7, "09:00") }));
});

// ---- finishRunning ----
const fin = (d, f) => finishRunning(d, f, { expect: d.running });
const P = (id, date, start, end, extra = {}) => ({ id, date, start, end, kind: "planned", ...extra });

test("finishRunning: 予定の枠が無い → 実績だけの枠。To Do は In Progress、running は消える", () => {
  const d = base({ running: run(D7, "09:00") });
  const r = fin(d, at(D7, "10:00"));
  assert.deepEqual(task(r.data).sessions.map(({ date, start, end, kind }) => ({ date, start, end, kind })), [{ date: D7, start: "09:00", end: "10:00", kind: "actual" }]);
  assert.equal(task(r.data).status, "In Progress");
  assert.equal("running" in r.data, false);
  assert.deepEqual([r.wrote, r.notes], [1, []]);
  assert.ok(d.running); // 入力は変わらない
});
test("finishRunning: 予定の枠があれば、最初の実績の無い枠の actual に書く", () => {
  const d = base({ sessions: [P("S2", D7, "13:00", "14:00"), P("S1", D7, "08:00", "09:00", { actual: { date: D7, start: "08:00", end: "08:30" } }), P("S3", D7, "11:00", "12:00")], running: run(D7, "09:00") });
  const s = task(fin(d, at(D7, "10:00")).data).sessions;
  assert.deepEqual(s.find((x) => x.id === "S3").actual, { date: D7, start: "09:00", end: "10:00" });
  assert.equal(s.find((x) => x.id === "S2").actual, undefined);
});
test("finishRunning: slotId の枠が残っていれば、その枠（2 つ目の枠で開始）", () => {
  const sessions = [P("S1", D7, "09:00", "10:00"), P("S2", D7, "13:00", "14:00")];
  const s = task(fin(base({ sessions, running: run(D7, "13:00", { slotId: "S2" }) }), at(D7, "14:00")).data).sessions;
  assert.deepEqual([s[0].actual, s[1].actual], [undefined, { date: D7, start: "13:00", end: "14:00" }]);
});
test("finishRunning: slotId の枠が消えた・実績が入った・日付が違う → 最初の実績の無い枠", () => {
  const r = run(D7, "13:00", { slotId: "S2" });
  const first = (sessions) => task(fin(base({ sessions, running: r }), at(D7, "14:00")).data).sessions.find((x) => x.id === "S1").actual;
  const want = { date: D7, start: "13:00", end: "14:00" };
  assert.deepEqual(first([P("S1", D7, "09:00", "10:00")]), want);
  assert.deepEqual(first([P("S1", D7, "09:00", "10:00"), P("S2", D7, "13:00", "14:00", { actual: { date: D7, start: "12:00", end: "12:30" } })]), want);
  assert.deepEqual(first([P("S1", D7, "09:00", "10:00"), P("S2", D8, "13:00", "14:00")]), want);
});
test("finishRunning: Waiting は In Progress になり、待ち先が外れる", () => {
  const d = base({ running: run(D7, "09:00"), t1: { status: "Waiting", waitingOn: { party: "ベンダー", since: D7 } } });
  const t = task(fin(d, at(D7, "10:00")).data);
  assert.deepEqual([t.status, t.waitingOn], ["In Progress", null]);
});
test("finishRunning: チェックリストに未完了があっても書ける", () => {
  const d = base({ running: run(D7, "09:00"), t1: { checklist: [{ id: "c1", text: "a", done: false }] } });
  assert.equal(fin(d, at(D7, "10:00")).wrote, 1);
});
test("finishRunning: 重なる実績があれば Error（実績の時刻を出す）で、入力のデータは同じ", () => {
  const d = base({ sessions: [{ id: "S9", date: D7, start: "09:30", end: "10:00", kind: "actual" }], running: run(D7, "09:00") });
  const snap = structuredClone(d);
  assert.throws(() => fin(d, at(D7, "10:00")), /09:30〜10:00/);
  assert.deepEqual(d, snap);
});
test("finishRunning: 短い作業で早めた区間が重なるときも Error（受入 18）", () => {
  const d = base({ sessions: [{ id: "S9", date: D7, start: "09:45", end: "10:00", kind: "actual" }], running: run(D7, "10:00") });
  assert.throws(() => fin(d, at(D7, "10:00")), /09:45〜10:00/);
});
test("finishRunning: expect が違う・作業中が無いは Error", () => {
  const d = base({ running: run(D7, "09:00") });
  assert.throws(() => finishRunning(d, at(D7, "10:00"), { expect: run(D7, "08:45") }));
  assert.throws(() => finishRunning(d, at(D7, "10:00"), { expect: null }));
  assert.throws(() => finishRunning(base(), at(D7, "10:00"), { expect: run(D7, "09:00") }));
});
test("finishRunning: 終了できない作業中（2 日以上前・閉じたプロジェクト）は Error", () => {
  assert.throws(() => fin(base({ running: run(D7, "09:00"), projectStatus: "完了" }), at(D7, "10:00")));
  assert.throws(() => fin(base({ running: run(D7, "09:00") }), at("2026-12-09", "10:00")));
});
const doneSlots = (extra = {}) => base({
  sessions: [P("s1", D7, "09:00", "10:00"), P("s2", "2026-12-09", "09:00", "10:00")],
  t1: { status: "Done", doneAt: D7, ...extra }, running: run(D7, "09:00", { slotId: "s1" }),
});
test("finishRunning: Done のタスクでも実績を書き、状態・完了日・未来の枠を変えない（受入 5）", () => {
  for (const extra of [{}, { repeat: { every: "week" } }]) {
    const d = doneSlots(extra), now = at(D7, "10:05");
    const r = fin(d, at(D7, floorQuarter(now.time))), t = task(r.data);
    assert.deepEqual(t.sessions.find((x) => x.id === "s1").actual, { date: D7, start: "09:00", end: "10:00" });
    assert.deepEqual([t.status, t.doneAt], ["Done", D7]);
    assert.deepEqual(futurePlanned(r.data, "T1", now), ["s2"]);
    assert.equal(r.data.tasks.length, d.tasks.length);
    assert.equal("running" in r.data, false);
  }
});
test("finishRunning: Done のタスクの実績は、稼働に数え、優先順位に出ない", () => {
  const d = doneSlots(), now = at(D7, "10:05"), range = periodRange("day", D7);
  const hours = (x) => workload(x, range, now).rows.find((w) => w.projectId === "P")?.task ?? 0;
  const r = fin(d, at(D7, floorQuarter(now.time)));
  assert.equal(hours(r.data) - hours(d), 1);
  assert.equal(rankTasks(d, D7).some((x) => x.taskId === "T1"), false);
  assert.equal(rankTasks(r.data, D7).some((x) => x.taskId === "T1"), false);
});
test("finishRunning: 00:00〜00:14 の終了で早められない → 0 件、通知、running は消え、状態は変えない", () => {
  const r = fin(base({ running: run(D7, "00:00") }), at(D7, "00:00"));
  assert.deepEqual([r.wrote, r.notes], [0, ["0 分は、15 分未満のため、実績にしませんでした"]]);
  assert.equal("running" in r.data, false);
  assert.equal(task(r.data).status, "To Do");
});
test("finishRunning: 日またぎ。日ごとに書き、slotId は開始の日だけ。翌日は翌日の最初の枠", () => {
  const sessions = [P("S1", D7, "20:00", "21:00"), P("S2", D7, "22:00", "23:00"), P("S3", D8, "09:00", "10:00")];
  const r = fin(base({ sessions, running: run(D7, "23:00", { slotId: "S2" }) }), at(D8, "00:15"));
  const s = task(r.data).sessions;
  assert.deepEqual(s.map((x) => x.actual), [undefined, { date: D7, start: "23:00", end: "23:59" }, { date: D8, start: "00:00", end: "00:15" }]);
  assert.deepEqual([r.wrote, r.notes], [2, []]);
});
test("finishRunning: 日またぎで前日の分が 14 分 → 前日は通知、当日だけ書く", () => {
  const r = fin(base({ running: run(D7, "23:45") }), at(D8, "00:15"));
  assert.deepEqual([r.wrote, r.notes], [1, ["14 分は、15 分未満のため、実績にしませんでした"]]);
  assert.deepEqual(task(r.data).sessions.map(({ date, start, end }) => ({ date, start, end })), [{ date: D8, start: "00:00", end: "00:15" }]);
});
test("finishRunning: 日またぎで両日とも 15 分未満 → 0 件、通知 2 件、running は消え、状態は変えない", () => {
  const r = fin(base({ running: run(D7, "23:45") }), at(D8, "00:00"));
  assert.deepEqual([r.wrote, r.notes.length], [0, 2]);
  assert.equal("running" in r.data, false);
  assert.equal(task(r.data).status, "To Do");
});
test("finishRunning: 日またぎで 1 日でも重なれば 1 件も書かない", () => {
  const d = base({ sessions: [{ id: "S9", date: D8, start: "00:00", end: "00:15", kind: "actual" }], running: run(D7, "23:00") });
  const snap = structuredClone(d);
  assert.throws(() => fin(d, at(D8, "00:15")), /00:00〜00:15/);
  assert.deepEqual(d, snap);
});

// ---- 会議の finishRunning ----
const M = (extra = {}) => ({ id: "m1", date: D7, start: "10:00", end: "11:00", title: "定例", skip: false, confirmed: false, ...extra });
const mrun = (start, date = D7) => ({ kind: "meeting", eventId: "m1", date, start });
const mtg = (d) => d.events.find((e) => e.id === "m1");

test("finishRunning: 会議 10:00 開始・10:50 終了 → 10:00〜10:45 の実績、確認済み、running は消える（受入 14）", () => {
  const d = base({ events: [M()], running: mrun("10:00") });
  const r = fin(d, at(D7, floorQuarter("10:50")));
  assert.deepEqual([mtg(r.data).actual, mtg(r.data).confirmed], [{ start: "10:00", end: "10:45" }, true]);
  assert.equal("running" in r.data, false);
  assert.deepEqual([r.wrote, r.notes], [1, []]);
  assert.equal(mtg(d).actual, undefined); // 入力は変わらない
});
test("finishRunning: 会議 10:00 開始・10:05 終了 → 09:45〜10:00（予定の開始より前になる）", () => {
  const r = fin(base({ events: [M()], running: mrun("10:00") }), at(D7, floorQuarter("10:05")));
  assert.deepEqual(mtg(r.data).actual, { start: "09:45", end: "10:00" });
});
test("会議を予定の開始より前に開始（07:40 → 07:30）し、08:10 に終了（08:00）→ 07:30〜08:00 の実績、確認済み", () => {
  const m = M({ start: "08:00", end: "09:00" }), d0 = base({ events: [m] }), tg = { kind: "meeting", eventId: "m1" };
  assert.equal(canStart(d0, tg, at(D7, "07:40")).ok, true);
  const st = startRunning(d0, tg, at(D7, floorQuarter("07:40")), { expect: null });
  assert.deepEqual(st.running, mrun("07:30"));
  const r = fin(st, at(D7, floorQuarter("08:10")));
  assert.deepEqual([mtg(r.data).actual, mtg(r.data).confirmed], [{ start: "07:30", end: "08:00" }, true]);
  assert.equal("running" in r.data, false);
});
test("会議を予定の開始より前に開始（07:30）し、予定の開始より前（07:45）に終了 → 07:30〜07:45 の実績、確認済み。実績の開始が今より後には書けない", () => {
  const m = M({ start: "08:00", end: "09:00" });
  const r = fin(base({ events: [m], running: mrun("07:30") }), at(D7, "07:45"));
  assert.deepEqual([mtg(r.data).actual, mtg(r.data).confirmed], [{ start: "07:30", end: "07:45" }, true]);
  assert.equal("running" in r.data, false);
  assert.throws(() => setMeetingActual(base({ events: [M({ start: "07:00", end: "09:00" })] }), "m1", { start: "07:45", end: "08:15" }, at(D7, "07:40")), /まだ始まっていない時間/);
});
test("finishRunning: 会議に実績が既にある → Error、running は残り、データは同じ", () => {
  for (const extra of [{ confirmed: true, actual: { start: "10:00", end: "10:30" } }, { confirmed: true }]) {
    const d = base({ events: [M(extra)], running: mrun("10:00") });
    const snap = structuredClone(d);
    assert.throws(() => fin(d, at(D7, "10:45")), /実績が既にあります/);
    assert.deepEqual(d, snap);
  }
});
test("finishRunning: 会議 00:00 開始・00:00 終了 → 実績にせず通知、running は消え、会議は変わらない", () => {
  const d = base({ events: [M({ start: "00:00", end: "01:00" })], running: mrun("00:00") });
  const r = fin(d, at(D7, "00:00"));
  assert.deepEqual([r.wrote, r.notes], [0, ["0 分は、15 分未満のため、実績にしませんでした"]]);
  assert.equal("running" in r.data, false);
  assert.deepEqual(mtg(r.data), mtg(d));
});
test("finishRunning: 会議の実績は、タスクの実績と重なっても書ける", () => {
  const d = base({ sessions: [{ id: "S9", date: D7, start: "10:00", end: "10:30", kind: "actual" }], events: [M()], running: mrun("10:00") });
  assert.deepEqual(mtg(fin(d, at(D7, "10:45")).data).actual, { start: "10:00", end: "10:45" });
});

// ---- switchRunning / switchPreview ----
const T2 = { kind: "task", taskId: "T2" }, MT = { kind: "meeting", eventId: "m1" };
const sw = (d, target, f, opt = {}) => switchRunning(d, target, f, { expect: d.running, ...opt });
const spans = (d, id = "T1") => task(d, id).sessions.map((s) => s.actual ?? { date: s.date, start: s.start, end: s.end });

test("switchPreview: A（09:00〜）から 10:05 に B → 確認の本文（受入 17）", () => {
  const d = base({ running: run(D7, "09:00") });
  assert.deepEqual(switchPreview(d, T2, at(D7, floorQuarter("10:05"))), { text: "「機器の発注」を 10:00 で終了して実績にし、「ログの収集」を開始します", canSwitch: true });
});
test("switchRunning: A の 09:00〜10:00 が実績、B が 10:00 から作業中。Done の確認の情報は返さない", () => {
  const d = base({ running: run(D7, "09:00") });
  const r = sw(d, T2, at(D7, "10:00"));
  assert.deepEqual(Object.keys(r).sort(), ["data", "notes"]);
  assert.deepEqual(spans(r.data), [{ date: D7, start: "09:00", end: "10:00" }]);
  assert.deepEqual(r.data.running, { kind: "task", taskId: "T2", date: D7, start: "10:00" });
  assert.deepEqual(r.notes, []);
  assert.deepEqual(d.running, run(D7, "09:00")); // 入力は変わらない
});
test("switchRunning: slotId を渡せば、次の作業中に付く", () => {
  const r = sw(base({ running: run(D7, "09:00") }), T2, at(D7, "10:00"), { slotId: "S5" });
  assert.equal(r.data.running.slotId, "S5");
});
test("switch: A が 10:00 開始・10:05 切り替え → 添え書き、09:45〜10:00", () => {
  const d = base({ running: run(D7, "10:00") });
  assert.equal(switchPreview(d, T2, at(D7, "10:00")).text, "「機器の発注」を 10:00 で終了して実績にし、「ログの収集」を開始します。開始を 09:45 に早めて 15 分にします");
  assert.deepEqual(spans(sw(d, T2, at(D7, "10:00")).data), [{ date: D7, start: "09:45", end: "10:00" }]);
});
test("switch: 00:00〜00:14 の切り替え → 「実績になりません」、前は捨て、次は開始", () => {
  const d = base({ running: run(D7, "00:00") });
  assert.equal(switchPreview(d, T2, at(D7, "00:00")).text, "「機器の発注」を 00:00 で終了して実績にし、「ログの収集」を開始します。15 分未満のため、実績になりません");
  const r = sw(d, T2, at(D7, "00:00"));
  assert.deepEqual([task(r.data).sessions, r.notes, r.data.running.taskId], [[], ["0 分は、15 分未満のため、実績にしませんでした"], "T2"]);
});
test("switchRunning: A の時間が実績と重なる → Error でデータは同じ", () => {
  const d = base({ sessions: [{ id: "S9", date: D7, start: "09:30", end: "10:00", kind: "actual" }], running: run(D7, "09:00") });
  const snap = structuredClone(d);
  assert.throws(() => sw(d, T2, at(D7, "10:00")), /09:30〜10:00/);
  assert.deepEqual(d, snap);
});
test("switchRunning: expect が違えば Error", () => {
  const d = base({ running: run(D7, "09:00") });
  assert.throws(() => switchRunning(d, T2, at(D7, "10:00"), { expect: run(D7, "08:45") }));
});
test("switch: 前の作業が終了できない → canSwitch: false、本文は取り消しの案内。実行は Error（受入 20）", () => {
  const d = base({ running: run(D7, "09:00"), projectStatus: "完了" });
  assert.deepEqual(switchPreview(d, T2, at(D7, "10:00")), { text: "「機器の発注」が作業中です。先に取り消してください", canSwitch: false });
  assert.throws(() => sw(d, T2, at(D7, "10:00")));
});
test("switch: 会議 → タスク。会議の実績を書いて確認済み、タスクが作業中", () => {
  const d = base({ events: [M()], running: mrun("10:00") });
  assert.equal(switchPreview(d, { kind: "task", taskId: "T1" }, at(D7, "10:45")).text, "「定例」を 10:45 で終了して実績にし、「機器の発注」を開始します");
  const r = sw(d, { kind: "task", taskId: "T1" }, at(D7, "10:45"));
  assert.deepEqual([mtg(r.data).actual, mtg(r.data).confirmed], [{ start: "10:00", end: "10:45" }, true]);
  assert.deepEqual(r.data.running, { kind: "task", taskId: "T1", date: D7, start: "10:45" });
});
test("switch: タスク → 会議", () => {
  const d = base({ events: [M()], running: run(D7, "09:00") });
  assert.equal(switchPreview(d, MT, at(D7, "10:00")).text, "「機器の発注」を 10:00 で終了して実績にし、「定例」を開始します");
  const r = sw(d, MT, at(D7, "10:00"));
  assert.deepEqual(spans(r.data), [{ date: D7, start: "09:00", end: "10:00" }]);
  assert.deepEqual(r.data.running, { kind: "meeting", eventId: "m1", date: D7, start: "10:00" });
});
test("switch: 会議に実績が既にある → Error でデータは同じ", () => {
  const d = base({ events: [M({ confirmed: true, actual: { start: "10:00", end: "10:30" } })], running: mrun("10:00") });
  const snap = structuredClone(d);
  assert.throws(() => sw(d, T2, at(D7, "10:45")));
  assert.deepEqual(d, snap);
});
test("switchRunning: 日をまたいだ前の作業は、日ごとに書いて、次を翌日の E で開始", () => {
  const r = sw(base({ running: run(D7, "23:00") }), T2, at(D8, "00:15"));
  assert.deepEqual(spans(r.data), [{ date: D7, start: "23:00", end: "23:59" }, { date: D8, start: "00:00", end: "00:15" }]);
  assert.deepEqual(r.data.running, { kind: "task", taskId: "T2", date: D8, start: "00:15" });
});
test("finishRunning: 10:05 開始の会議を 10:06 に開始・10:10 に終了 → 09:45〜10:00、確認済み", () => {
  const d = base({ events: [M({ start: "10:05" })], running: mrun("10:00") });
  const m = mtg(fin(d, at(D7, floorQuarter("10:10"))).data);
  assert.deepEqual([m.actual, m.confirmed], [{ start: "09:45", end: "10:00" }, true]);
});
test("finishRunning: 10:05 開始の会議を 10:30 に終了 → 10:00〜10:30", () => {
  const d = base({ events: [M({ start: "10:05" })], running: mrun("10:00") });
  assert.deepEqual(mtg(fin(d, at(D7, "10:30")).data).actual, { start: "10:00", end: "10:30" });
});
test("switchPreview: 作業中が無ければ、空の本文で canSwitch: false", () => {
  assert.deepEqual(switchPreview(base(), T2, at(D7, "10:00")), { text: "", canSwitch: false });
});
test("switchPreview: 日をまたぎ、開始の日の分が切れ端（23:50 → 翌日 01:00）→ 「早めて」を添えない", () => {
  const d = base({ running: run(D7, "23:45") });
  const p = switchPreview(d, T2, at(D8, "01:00"));
  assert.equal(p.canSwitch, true);
  assert.equal(p.text.includes("早めて"), false);
});
test("finishRunning: 会議の予定の開始が後へ動いた（14:00）→ 始まる前でも終了でき、開始〜終了（10:00〜10:30）が実績になる", () => {
  const d = base({ events: [M({ start: "14:00", end: "15:00" })], running: mrun("10:00") });
  const r = fin(d, at(D7, "10:30"));
  assert.deepEqual([mtg(r.data).actual, mtg(r.data).confirmed], [{ start: "10:00", end: "10:30" }, true]);
});
test("switchPreview: 前の会議に実績が既にある → canSwitch: false、実績を消すか取り消す案内", () => {
  const d = base({ events: [M({ confirmed: true, actual: { start: "10:00", end: "10:30" } })], running: mrun("10:00") });
  assert.deepEqual(switchPreview(d, T2, at(D7, "10:45")), { text: "「定例」は、すでに実績があります。先に実績を消すか、取り消してください", canSwitch: false });
});
test("受入 8: 2 日以上前の作業中の理由の文に「完了の入力欄」が無く、「取り消してください」がある", () => {
  const i = runningInfo(base({ running: run(D7, "09:00") }), at("2026-12-09", "08:00"));
  assert.equal(i.canFinish, false);
  assert.equal(i.reason, "2 日以上前に開始した作業中です。取り消してください");
  assert.ok(!i.reason.includes("完了の入力欄"), i.reason);
});
