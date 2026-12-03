import { test } from "node:test";
import assert from "node:assert/strict";
import { checklistOf, checklistCount, nextChecklistId, checkBase, actualGate, allChecked } from "../plugins/project-lens/src/core/checklist.js";

test("checklistCount: 全体・済み・未チェックの件数。項目なしは 0", () => {
  const t = { checklist: [{ id: "c1", text: "a", done: true }, { id: "c2", text: "b", done: false }] };
  assert.deepEqual(checklistCount(t), { total: 2, done: 1, open: 1 });
  assert.deepEqual(checklistCount({}), { total: 0, done: 0, open: 0 });
  assert.deepEqual(checklistCount({ checklist: [] }), { total: 0, done: 0, open: 0 });
});

test("checklistOf: checklist がないタスクは空の配列", () => {
  assert.deepEqual(checklistOf({}), []);
  assert.deepEqual(checklistOf({ checklist: [{ id: "c1", text: "a", done: false }] }).length, 1);
});

test("nextChecklistId: 既存の最大番号 + 1。なければ c1", () => {
  assert.equal(nextChecklistId([]), "c1");
  assert.equal(nextChecklistId([{ id: "c1" }, { id: "c3" }]), "c4");
});

const GATE_MSG = "チェックリストの項目を、1 つ以上チェックしてから保存してください";
const ck = (...done) => ({ checklist: done.map((d, i) => ({ id: `c${i + 1}`, text: "x", done: d })) });

test("actualGate: 開いた時点で未チェックがあり、新しくチェックしていなければ文言を返す", () => {
  const t = ck(false, false);
  assert.equal(actualGate(t, checkBase(t)), GATE_MSG);
});

test("actualGate: 新しく 1 つチェックすれば null", () => {
  const t = ck(false, false), base = checkBase(t);
  t.checklist[0].done = true;
  assert.equal(actualGate(t, base), null);
});

test("actualGate: チェックして外した（正味で新規なし）は文言", () => {
  const t = ck(false, false), base = checkBase(t);
  t.checklist[0].done = true;
  t.checklist[0].done = false;
  assert.equal(actualGate(t, base), GATE_MSG);
});

test("actualGate: 開いた時点で未チェックが 0 件なら、何もしなくても null（全部済み・項目なし）", () => {
  const all = ck(true, true), none = {};
  assert.equal(actualGate(all, checkBase(all)), null);
  assert.equal(actualGate(none, checkBase(none)), null);
});

test("actualGate: 開いたあとに足した未チェックの項目は、開いた時点の状態を変えない", () => {
  const t = ck(true, true), base = checkBase(t);
  t.checklist.push({ id: "c3", text: "y", done: false });
  assert.equal(actualGate(t, base), null);
});

test("actualGate: 開いたあとに、要らない未チェックの項目をすべて削除したら（今は未チェックが 0 件）、新たなチェックが無くても null", () => {
  const t = ck(false), base = checkBase(t);
  t.checklist = [];
  assert.equal(actualGate(t, base), null);
  const u = ck(true, false), baseU = checkBase(u);
  u.checklist = u.checklist.filter((x) => x.done);
  assert.equal(actualGate(u, baseU), null);
});

test("allChecked: 未チェックが 0 件なら true。項目なしも true。1 件でも未チェックなら false", () => {
  assert.equal(allChecked(ck(true, true)), true);
  assert.equal(allChecked({}), true);
  assert.equal(allChecked(ck(true, false)), false);
});
