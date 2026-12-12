import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { taskDays, criticalPath } from "../plugins/project-lens/src/core/critical.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const mk = (tasks) => ({
  projects: [{ id: "P" }],
  tasks: tasks.map((t) => ({ projectId: "P", status: "To Do", start: null, predecessors: [], ...t })),
});
const critIds = (r) => r.nodes.filter((n) => n.critical).map((n) => n.id);

test("taskDays: サンプルの日数と、開始が期限以後なら 1", () => {
  const d = load();
  const days = Object.fromEntries(d.tasks.filter((t) => t.projectId === "AA").map((t) => [t.id, taskDays(d, t)]));
  assert.deepEqual(days, { "AA-0001": 61, "AA-0002": 21, "AA-0003": 58, "AA-0004": 43, "AA-0005": 75, "AA-0006": 43, "AA-0007": 16 });
  assert.equal(taskDays(mk([{ id: "X", start: "2026-10-10", due: "2026-10-05" }]), { id: "X", start: "2026-10-10", due: "2026-10-05" }), 1);
});

test("criticalPath: サンプル AA", () => {
  const r = criticalPath(load(), "AA");
  assert.equal(r.total, 242);
  assert.deepEqual(critIds(r), ["AA-0001", "AA-0002", "AA-0003", "AA-0004", "AA-0006", "AA-0007"]);
  const lv = Object.fromEntries(r.nodes.map((n) => [n.id, n.level]));
  assert.equal(lv["AA-0001"], 0);
  assert.equal(lv["AA-0005"], 0);
  assert.equal(lv["AA-0006"], 4);
  assert.equal(lv["AA-0007"], 5);
  const e = (a, b) => r.edges.find((x) => x.from === a && x.to === b).critical;
  assert.equal(e("AA-0004", "AA-0006"), true);
  assert.equal(e("AA-0005", "AA-0006"), false);
});

test("criticalPath: つながるタスクがないプロジェクトは空", () => {
  const d = load();
  assert.ok(!criticalPath(d, "AB").nodes.some((n) => n.id === "AB-0005"));
  assert.deepEqual(criticalPath(mk([{ id: "A", due: "2026-10-01" }]), "P"), { nodes: [], edges: [], total: 0 });
});

test("criticalPath: Cancelled は計算に入れず、飛ばしてつながない", () => {
  const d = mk([
    { id: "A", start: "2026-10-01", due: "2026-10-10" },
    { id: "C", status: "Cancelled", start: "2026-10-11", due: "2026-10-15", predecessors: ["A"] },
    { id: "B", start: "2026-10-20", due: "2026-10-25", predecessors: ["C"] },
  ]);
  const r = criticalPath(d, "P");
  assert.equal(r.total, 10);
  assert.deepEqual(critIds(r), ["A"]);
  assert.equal(r.nodes.length, 3);
  assert.deepEqual(r.edges.map((x) => x.critical), [false, false]);
});

test("criticalPath: 同じ長さの経路が 2 本なら、どちらも critical", () => {
  const d = mk([
    { id: "A", start: "2026-10-01", due: "2026-10-05" },
    { id: "B", start: "2026-10-01", due: "2026-10-05" },
    { id: "C", start: "2026-10-06", due: "2026-10-08", predecessors: ["A", "B"] },
  ]);
  const r = criticalPath(d, "P");
  assert.deepEqual(critIds(r), ["A", "B", "C"]);
  assert.ok(r.edges.every((x) => x.critical));
});
