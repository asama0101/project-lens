import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planDone, lastCheckAsk, projectCloseAsks, projectCloseTo } from "../plugins/project-lens/src/ui/donecheck.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const NOW = { date: "2026-10-20", time: "10:15" };

test("planDone: Done にするとき、未チェックの項目の文言と、解除される未来の予定枠を返す（AA-0005 は 2/4 済みで、明日の予定枠 S3 がある）", () => {
  assert.deepEqual(planDone(load(), "AA-0005", "Done", NOW), { open: ["作業時間を見積もる", "レビューを受ける"], future: ["S3"] });
});

test("planDone: Cancelled にするとき、未チェックの確認は出さず、解除される未来の予定枠だけを返す", () => {
  assert.deepEqual(planDone(load(), "AA-0005", "Cancelled", NOW), { open: [], future: ["S3"] });
});

test("projectCloseTo: 全部 Done か Cancelled で Done が 1 件以上なら「完了」。全部 Cancelled・未完了が残るなら null", () => {
  const mk = (...st) => ({ projects: [{ id: "P", status: "進行中" }], tasks: st.map((status, i) => ({ id: `T${i}`, projectId: "P", status })) });
  assert.equal(projectCloseTo(mk("Done", "Cancelled"), "P"), "完了");
  assert.equal(projectCloseTo(mk("Cancelled", "Cancelled"), "P"), null);
  assert.equal(projectCloseTo(mk("Done", "To Do"), "P"), null);
});

test("planDone: To Do・In Progress・Waiting へは何も返さない", () => {
  assert.deepEqual(planDone(load(), "AA-0005", "In Progress", NOW), { open: [], future: [] });
  assert.deepEqual(planDone(load(), "AA-0005", "Waiting", NOW), { open: [], future: [] });
});

test("planDone: 全部済み・項目なしのタスクは open が空", () => {
  assert.deepEqual(planDone(load(), "AA-0001", "Done", NOW).open, []); // 3/3
  assert.deepEqual(planDone(load(), "AA-0004", "Done", NOW), { open: [], future: [] }); // 項目なし
});

const ckTask = (done, extra = {}) => ({ id: "T1", status: "In Progress", checklist: done.map((d, i) => ({ id: `c${i + 1}`, text: `項目${i + 1}`, done: d })), ...extra });

test("lastCheckAsk: 最後の未チェックにチェックを入れて 0 件になったら真", () => {
  assert.equal(lastCheckAsk(ckTask([true, false]), ckTask([true, true]), new Set()), true);
});

test("lastCheckAsk: 未チェックが残る・Done・項目 0 件・チェックを外す変更は偽", () => {
  assert.equal(lastCheckAsk(ckTask([false, false]), ckTask([true, false]), new Set()), false, "未チェックが残る");
  assert.equal(lastCheckAsk(ckTask([true, false], { status: "Done" }), ckTask([true, true], { status: "Done" }), new Set()), false, "Done");
  assert.equal(lastCheckAsk(ckTask([]), ckTask([]), new Set()), false, "項目 0 件");
  assert.equal(lastCheckAsk({ id: "T1", status: "Todo" }, { id: "T1", status: "Todo" }, new Set()), false, "checklist なし");
  assert.equal(lastCheckAsk(ckTask([true, true]), ckTask([true, false]), new Set()), false, "チェックを外す");
  assert.equal(lastCheckAsk(ckTask([true, true]), ckTask([true, true]), new Set()), false, "前から全部済み");
});

test("lastCheckAsk: 「続ける」を選んだタスク（kept にある）は偽。別のタスクは kept に影響されない", () => {
  const kept = new Set(["T1"]);
  assert.equal(lastCheckAsk(ckTask([true, false]), ckTask([true, true]), kept), false);
  assert.equal(lastCheckAsk(ckTask([true, false], { id: "T2" }), ckTask([true, true], { id: "T2" }), kept), true);
});

// プロジェクトの完了の確認。st は { タスクの id: 状態 }、ps は { プロジェクトの id: 状態 }
const withStatus = (d, st, ps = {}) => ({ ...d, tasks: d.tasks.map((t) => (st[t.id] ? { ...t, status: st[t.id] } : t)), projects: d.projects.map((p) => (ps[p.id] ? { ...p, status: ps[p.id] } : p)) });
const AC_LAST = { "AC-0001": "Done", "AC-0002": "Done" }; // AC は AC-0003（To Do）だけが未完了

test("projectCloseAsks: 未完了が 1 件から 0 件になった進行中のプロジェクトは、「完了」を聞く", () => {
  const before = withStatus(load(), AC_LAST);
  assert.deepEqual(projectCloseAsks(before, withStatus(before, { "AC-0003": "Done" })), [{ projectId: "AC", to: "完了" }]);
});

test("projectCloseAsks: プロジェクトの状態を「完了」から進行中へ戻す（タスクは変わらない）では、確認を出さない", () => {
  const closed = withStatus(load(), { ...AC_LAST, "AC-0003": "Done" }, { AC: "完了" });
  assert.deepEqual(projectCloseAsks(closed, withStatus(closed, {}, { AC: "進行中" })), []);
});

test("projectCloseAsks: 2 件から 1 件（未完了が残る）は出さない", () => {
  const before = withStatus(load(), { "AC-0001": "Done" });
  assert.deepEqual(projectCloseAsks(before, withStatus(before, { "AC-0002": "Done" })), []);
});

test("projectCloseAsks: 進行中・保留は聞く。完了のプロジェクトは聞かない", () => {
  for (const ps of ["進行中", "保留"]) {
    const before = withStatus(load(), AC_LAST, { AC: ps });
    assert.equal(projectCloseAsks(before, withStatus(before, { "AC-0003": "Done" })).length, 1, ps);
  }
  for (const ps of ["完了"]) {
    const before = withStatus(load(), AC_LAST, { AC: ps });
    assert.deepEqual(projectCloseAsks(before, withStatus(before, { "AC-0003": "Done" })), [], ps);
  }
});

test("projectCloseTo: 全タスクが Done なら「完了」。Done でないタスクが 1 件でもあれば null", () => {
  const all = withStatus(load(), { "AC-0001": "Done", "AC-0002": "Done", "AC-0003": "Done" });
  assert.equal(projectCloseTo(all, "AC"), "完了");
  for (const s of ["To Do", "In Progress", "Waiting"]) assert.equal(projectCloseTo(withStatus(all, { "AC-0003": s }), "AC"), null, s);
});

test("projectCloseAsks: 定例タスクの Done で次回のタスクが作られ、未完了が 0 にならないときは出さない", () => {
  const before = withStatus(load(), AC_LAST);
  const done = withStatus(before, { "AC-0003": "Done" });
  const after = { ...done, tasks: [...done.tasks, { ...done.tasks.find((t) => t.id === "AC-0003"), id: "AC-0004", status: "To Do" }] };
  assert.deepEqual(projectCloseAsks(before, after), []);
});

test("projectCloseAsks: 一括で 2 つのプロジェクトが同時に 0 件になると 2 件。並びは data.projects の順（タスクの並びではない）", () => {
  const ab = { "AB-0001": "Done", "AB-0002": "Done", "AB-0003": "Done", "AB-0005": "Done" }; // AB は AB-0004 だけが未完了
  const before = withStatus(load(), { ...AC_LAST, ...ab });
  const after = withStatus(before, { "AC-0003": "Done", "AB-0004": "Done" });
  assert.deepEqual(after.projects.map((p) => p.id).slice(0, 3), ["AA", "AB", "AC"]);
  assert.deepEqual(projectCloseAsks(before, after), [{ projectId: "AB", to: "完了" }, { projectId: "AC", to: "完了" }]);
  const rev = { ...after, projects: [...after.projects].reverse() };
  assert.deepEqual(projectCloseAsks(before, rev).map((a) => a.projectId), ["AC", "AB"], "data.projects の順に従う");
});

test("projectCloseAsks: 一括が未チェックのある Done を飛ばし、未完了が残るプロジェクトは出さない", () => {
  const before = withStatus(load(), { "AC-0001": "Done" }); // AC-0002・AC-0003 が未完了
  const after = withStatus(before, { "AC-0003": "Done" }); // AC-0002 は飛ばされて Waiting のまま
  assert.deepEqual(projectCloseAsks(before, after), []);
});

test("projectCloseAsks: 前から未完了が 0 件のプロジェクトと、タスク 0 件のプロジェクトは出さない", () => {
  const closed = withStatus(load(), { ...AC_LAST, "AC-0003": "Done" });
  assert.deepEqual(projectCloseAsks(closed, closed), [], "前から 0 件");
  const empty = { ...load(), projects: [...load().projects, { ...load().projects[0], id: "ZY", name: "空", status: "進行中" }] };
  assert.deepEqual(projectCloseAsks(empty, empty), [], "タスク 0 件");
});

test("projectCloseTo: 対象のプロジェクトの行き先。未完了が戻った・状態が変わった・消えた・タスク 0 件は null", () => {
  const closed = withStatus(load(), { ...AC_LAST, "AC-0003": "Done" });
  assert.equal(projectCloseTo(closed, "AC"), "完了");
  assert.equal(projectCloseTo(withStatus(closed, { "AC-0003": "In Progress" }), "AC"), null, "未完了が戻った");
  assert.equal(projectCloseTo(withStatus(closed, {}, { AC: "完了" }), "AC"), null, "状態が変わった");
  assert.equal(projectCloseTo({ ...closed, projects: closed.projects.filter((p) => p.id !== "AC") }, "AC"), null, "消えた");
  assert.equal(projectCloseTo({ ...closed, tasks: closed.tasks.filter((t) => t.projectId !== "AC") }, "AC"), null, "タスク 0 件");
});
