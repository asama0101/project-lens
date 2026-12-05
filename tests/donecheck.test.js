import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planDone, lastCheckAsk } from "../plugins/project-lens/src/ui/donecheck.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const NOW = { date: "2026-10-20", time: "10:15" };

test("planDone: Done にするとき、未チェックの項目の文言と、解除される未来の予定枠を返す（AA-0005 は 2/4 済みで、明日の予定枠 S3 がある）", () => {
  assert.deepEqual(planDone(load(), "AA-0005", "Done", NOW), { open: ["作業時間を見積もる", "レビューを受ける"], future: ["S3"] });
});

test("planDone: Cancelled は未来の予定枠だけ。他の状態へは何も返さない", () => {
  assert.deepEqual(planDone(load(), "AA-0005", "Cancelled", NOW), { open: [], future: ["S3"] });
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

test("lastCheckAsk: 未チェックが残る・Done・Cancelled・項目 0 件・チェックを外す変更は偽", () => {
  assert.equal(lastCheckAsk(ckTask([false, false]), ckTask([true, false]), new Set()), false, "未チェックが残る");
  assert.equal(lastCheckAsk(ckTask([true, false], { status: "Done" }), ckTask([true, true], { status: "Done" }), new Set()), false, "Done");
  assert.equal(lastCheckAsk(ckTask([true, false], { status: "Cancelled" }), ckTask([true, true], { status: "Cancelled" }), new Set()), false, "Cancelled");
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
