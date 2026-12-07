import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateGroups } from "../plugins/project-lens/src/core/week.js";
import { dueNowItems, elapsedText, msToNextQuarter } from "../plugins/project-lens/src/ui/running.js";
import { belowCount } from "../plugins/project-lens/src/ui/views/schedule.js";
import { renderSideFull } from "../plugins/project-lens/src/ui/views/todo.js";

const D = "2026-12-09";
const row = (id, group) => ({ task: { id }, group });
const ids = (rows) => rows.map((r) => r.task.id);

test("candidateGroups: 期限超過 → 今週の期限 → 今週に予定あり の順・0 件の組は出ない", () => {
  const rows = [row("A", "due"), row("B", "overdue"), row("C", "overdue")];
  const g = candidateGroups(rows, new Map());
  assert.deepEqual(g.map((x) => x.key), ["overdue", "due"]);
  assert.deepEqual(g.map((x) => x.label), ["期限超過", "今週の期限"]);
  const all = candidateGroups([row("S", "scheduled"), ...rows], new Map());
  assert.deepEqual(all.map((x) => x.label), ["期限超過", "今週の期限", "今週に予定あり"]);
  assert.deepEqual(candidateGroups([row("D", "done")], new Map()), []);
});

test("candidateGroups: 組の中は rankIndex の昇順。順位に無い行は末尾（渡された順）", () => {
  const rows = [row("X", "overdue"), row("C", "overdue"), row("B", "overdue"), row("A", "overdue"), row("Y", "overdue")];
  const g = candidateGroups(rows, new Map([["A", 0], ["B", 1], ["C", 2]]));
  assert.deepEqual(ids(g[0].rows), ["A", "B", "C", "X", "Y"]);
});

const proj = [{ id: "P", name: "P", status: "進行中" }];
const slot = (id, start, end, extra = {}) => ({ id, kind: "planned", date: D, start, end, ...extra });
const tk = (id, sessions, extra = {}) => ({ id, projectId: "P", title: id, status: "To Do", due: "2026-12-31", sessions, ...extra });
const mt = (id, start, end, extra = {}) => ({ id, title: id, date: D, start, end, ...extra });
const mk = (tasks, events = [], running, projects = proj) => ({ settings: {}, projects, tasks, events, ...(running && { running }) });
const keys = (data, time, date = D) => dueNowItems(data, { date, time }).map((i) => i.key);

test("dueNowItems: 開始時刻から終了時刻の前まで。開始・実績のあるもの・Done・参加しない会議・作業中は入らない", () => {
  const data = mk([tk("T1", [slot("S1", "10:00", "11:00")])], [mt("M1", "10:00", "11:00")]);
  assert.deepEqual(keys(data, "09:59"), []);
  assert.deepEqual(keys(data, "10:00"), ["meeting:M1", "task:S1"]);
  assert.deepEqual(keys(data, "10:59"), ["meeting:M1", "task:S1"]);
  assert.deepEqual(keys(data, "11:00"), []);
  const it = dueNowItems(data, { date: D, time: "10:00" });
  assert.equal(it.find((i) => i.kind === "task").task.id, "T1");
  assert.equal(it.find((i) => i.kind === "task").slot.id, "S1");
  assert.equal(it.find((i) => i.kind === "meeting").meeting.id, "M1");
  const act = mk([tk("T1", [slot("S1", "10:00", "11:00", { actual: { date: D, start: "10:00", end: "10:30" } })])]);
  assert.deepEqual(keys(act, "10:10"), []);
  assert.deepEqual(keys(mk([tk("T1", [slot("S1", "10:00", "11:00")], { status: "Done" })]), "10:10"), []);
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00", { skip: true })]), "10:10"), []);
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00", { confirmed: true })]), "10:10"), []);
  const running = { kind: "task", taskId: "T1", date: D, start: "10:00", slotId: "S1" };
  assert.deepEqual(keys(mk([tk("T1", [slot("S1", "10:00", "11:00")])], [], running), "10:10"), []);
  const mrun = { kind: "meeting", eventId: "M1", date: D, start: "10:00" };
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00")], mrun), "10:10"), []);
});

test("dueNowItems: 進行中でないプロジェクトのタスクと、別の日に実績のある枠は入らない", () => {
  const off = mk([tk("T1", [slot("S1", "10:00", "11:00")])], [], undefined, [{ id: "P", name: "P", status: "保留" }]);
  assert.deepEqual(keys(off, "10:10"), []);
  const other = mk([tk("T1", [slot("S1", "10:00", "11:00", { actual: { date: "2026-12-08", start: "10:00", end: "10:30" } })])]);
  assert.deepEqual(keys(other, "10:10"), []);
});

test("dueNowItems: 今日以外の日の枠は入らない・並びは開始時刻→key", () => {
  const data = mk(
    [tk("T1", [slot("S2", "10:30", "11:30"), slot("S9", "10:00", "11:00", { date: "2026-12-10" })]), tk("T2", [slot("S1", "10:30", "11:30")])],
    [mt("M1", "10:15", "11:00"), mt("M2", "10:00", "11:00", { date: "2026-12-10" })],
  );
  assert.deepEqual(keys(data, "10:40"), ["meeting:M1", "task:S1", "task:S2"]);
});

test("elapsedText: 同じ日・日またぎ", () => {
  assert.equal(elapsedText({ date: "2026-12-09", start: "13:30" }, { date: "2026-12-09", time: "13:42" }), "00:12");
  assert.equal(elapsedText({ date: "2026-12-09", start: "23:00" }, { date: "2026-12-10", time: "01:15" }), "02:15");
  assert.equal(elapsedText({ date: "2026-12-09", start: "13:30" }, { date: "2026-12-09", time: "13:00" }), "00:00");
});

test("msToNextQuarter: 刻みの手前・ちょうど・直後", () => {
  const MIN = 60000;
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 7, 30, 0)), 7.5 * MIN + 500);
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 15, 0, 0)), 15 * MIN + 500);
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 15, 0, 1)), 15 * MIN - 1 + 500);
});

test("belowCount: limit 以上の top を数え、最小の top の key を返す・無ければ n 0", () => {
  const items = [{ key: "a", top: 100 }, { key: "b", top: 500 }, { key: "c", top: 300 }, { key: "d", top: 300 }];
  assert.deepEqual(belowCount(items, 300), { n: 3, first: "c" });
  assert.deepEqual(belowCount(items, 501), { n: 0, first: null });
  assert.deepEqual(belowCount([], 0), { n: 0, first: null });
});

// 右の列（候補の組）。見直し 7: 候補が 0 件の日と、期限超過だけが多い日
const sideOf = (tasks, opts = {}) => renderSideFull({ projects: proj, events: [], settings: {}, tasks }, D, { week: "2026-12-07", now: { date: D, time: "13:30" }, day: D, ...opts });

test("右の列: 候補が 0 件の日は、組の見出しが出ない（案内の文だけ）", () => {
  const h = sideOf([]);
  assert.ok(!h.includes("cg-h") && !h.includes("data-cgtoggle") && h.includes("この週のタスクはありません。"), h);
});

test("右の列: 期限超過だけが 36 件の日は、先頭の組が開き、36 件がすべて出る（あと N 件の省略が無い）。ほかの組の見出しは出ない", () => {
  const tasks = Array.from({ length: 36 }, (_, i) => tk(`T${String(i).padStart(2, "0")}`, [], { due: "2026-11-30" }));
  const h = sideOf(tasks);
  assert.equal(h.match(/data-tdrow="T\d\d"/g)?.length, 36);
  assert.equal(h.match(/data-cgtoggle="(overdue|due|scheduled)"/g)?.length, 1);
  assert.ok(h.includes('data-cgtoggle="overdue" aria-expanded="true">期限超過（36 件） ▾'), h.slice(0, 600));
  assert.ok(!/あと \d+ 件|ほか \d+ 件/.test(h));
  assert.ok(!h.includes("latebadge"), "候補のカードに期限超過の札が無い");
});
