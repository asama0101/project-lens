import { test } from "node:test";
import assert from "node:assert/strict";
import { kanbanColumns, KANBAN_STATUSES, DONE_DAYS } from "../plugins/project-lens/src/core/kanban.js";
import { addDays } from "../plugins/project-lens/src/core/dates.js";

const TODAY = "2026-11-25";
const task = (id, o = {}) => ({ id, title: id, projectId: "P1", status: "To Do", due: null, predecessors: [], sessions: [], ...o });
const mk = (tasks, extra = {}) => ({ tasks, events: [], settings: {}, projects: [{ id: "P1", status: "進行中" }], ...extra });
const idsOf = (cols, status) => cols.find((c) => c.status === status).tasks.map((t) => t.id);

test("列は 4 つ、KANBAN_STATUSES の順。Cancelled は出ない", () => {
  const cols = kanbanColumns(mk([task("A", { status: "Cancelled" })]), TODAY);
  assert.deepEqual(cols.map((c) => c.status), ["To Do", "In Progress", "Waiting", "Done"]);
  assert.deepEqual(KANBAN_STATUSES, ["To Do", "In Progress", "Waiting", "Done"]);
  assert.equal(DONE_DAYS, 14);
  assert.equal(cols.flatMap((c) => c.tasks).length, 0);
});
test("保留・完了のプロジェクトのタスクは出ない", () => {
  const d = mk([task("A"), task("B", { projectId: "P2" }), task("C", { projectId: "P3" })], {
    projects: [{ id: "P1", status: "進行中" }, { id: "P2", status: "保留" }, { id: "P3", status: "完了" }],
  });
  assert.deepEqual(idsOf(kanbanColumns(d, TODAY), "To Do"), ["A"]);
});
test("Done は doneAt が今日から 14 日以内のものだけ（-14 は出る、-15 は出ない、doneAt:null は出ない）", () => {
  const d = mk([
    task("A", { status: "Done", doneAt: addDays(TODAY, -14) }),
    task("B", { status: "Done", doneAt: addDays(TODAY, -15) }),
    task("C", { status: "Done", doneAt: null }),
    task("D", { status: "Done", doneAt: TODAY }),
  ]);
  assert.deepEqual(idsOf(kanbanColumns(d, TODAY), "Done"), ["A", "D"]);
});
test("projectId で絞る。\"none\" は projectId が null のタスク", () => {
  const d = mk([task("A"), task("B", { projectId: null }), task("C", { projectId: "P2" })], {
    projects: [{ id: "P1", status: "進行中" }, { id: "P2", status: "進行中" }],
  });
  assert.deepEqual(kanbanColumns(d, TODAY, "P1").flatMap((c) => c.tasks).map((t) => t.id), ["A"]);
  assert.deepEqual(kanbanColumns(d, TODAY, "none").flatMap((c) => c.tasks).map((t) => t.id), ["B"]);
  assert.deepEqual(kanbanColumns(d, TODAY, "all").flatMap((c) => c.tasks).map((t) => t.id).sort(), ["A", "B", "C"]);
  assert.deepEqual(kanbanColumns(d, TODAY).flatMap((c) => c.tasks).map((t) => t.id).sort(), ["A", "B", "C"]);
});
test("列の中は期限の昇順（期限なしは最後）、同じなら ID の順", () => {
  const d = mk([
    task("Z", { due: "2026-12-01" }),
    task("N2"),
    task("A", { due: "2026-12-05" }),
    task("N1"),
    task("B", { due: "2026-12-01" }),
  ]);
  assert.deepEqual(idsOf(kanbanColumns(d, TODAY), "To Do"), ["B", "Z", "A", "N1", "N2"]);
});
test("状態ごとに振り分ける", () => {
  const d = mk([task("A", { status: "In Progress" }), task("W", { status: "Waiting" })]);
  const cols = kanbanColumns(d, TODAY);
  assert.deepEqual(idsOf(cols, "In Progress"), ["A"]);
  assert.deepEqual(idsOf(cols, "Waiting"), ["W"]);
  assert.deepEqual(idsOf(cols, "To Do"), []);
});
test("doneAt が今日より後の Done は出さない", () => {
  const d = mk([task("A", { status: "Done", doneAt: addDays(TODAY, 1) })]);
  assert.deepEqual(idsOf(kanbanColumns(d, TODAY), "Done"), []);
});
