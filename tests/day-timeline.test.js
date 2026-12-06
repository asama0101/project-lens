import { test } from "node:test";
import assert from "node:assert/strict";
import { laneLayout, laneStyle, drawnSpan, blkSize, cardPlace, LANE_MIN_W } from "../plugins/project-lens/src/ui/views/schedule.js";

const L = (items) => Object.fromEntries([...laneLayout(items).lanes].map(([k, v]) => [k, [v.lane, v.of]]));
test("laneLayout: 重ならない枠は 1 列（受入 4）", () => {
  assert.deepEqual(L([{ key: "a", a: 600, b: 660 }, { key: "b", a: 660, b: 720 }]), { a: [0, 1], b: [0, 1] });
  assert.equal(laneLayout([]).max, 1);
});
test("laneLayout: 同じ時刻の会議とタスクは 2 列、key の順に左から（受入 4・19）", () => {
  assert.deepEqual(L([{ key: "S1", a: 600, b: 660 }, { key: "m:m1", a: 600, b: 660 }]), { S1: [0, 2], "m:m1": [1, 2] });
});
test("laneLayout: 鎖のように重なる 3 枠は 1 つの塊で、列数は最大同時数の 2（空いた列を使い直す）", () => {
  assert.deepEqual(L([{ key: "A", a: 600, b: 700 }, { key: "B", a: 650, b: 720 }, { key: "C", a: 710, b: 760 }]), { A: [0, 2], B: [1, 2], C: [0, 2] });
});
test("laneLayout: 塊ごとに列数を持つ。5 枠の同時は of 5・max 5（見直し 1）", () => {
  const five = ["a", "b", "c", "d", "e"].map((key) => ({ key, a: 600, b: 660 }));
  const r = laneLayout([...five, { key: "z", a: 900, b: 960 }]);
  assert.equal(r.max, 5); assert.deepEqual(r.lanes.get("e"), { lane: 4, of: 5 }); assert.deepEqual(r.lanes.get("z"), { lane: 0, of: 1 });
});
test("drawnSpan: 最低の高さ 20px を含めて重なりを見る（5 分の枠 2 つが 2 分離れていても 2 列）", () => {
  const [a1, b1] = drawnSpan(600, 605), [a2, b2] = drawnSpan(607, 612);
  assert.ok(Math.abs(b1 - (600 + 20 * 60 / 88)) < 1e-9);
  assert.equal(laneLayout([{ key: "x", a: a1, b: b1 }, { key: "y", a: a2, b: b2 }]).max, 2);
});
test("laneStyle: 列の左端と幅（左右 2px のすきま）", () => {
  assert.equal(laneStyle(1, 3), ";left:calc(1 * 100% / 3 + 2px);width:calc(100% / 3 - 4px)");
  assert.equal(LANE_MIN_W, 220);
});
test("blkSize: 30 分未満は s15、60px 未満は s30、60px 以上は big（受入 3）", () => {
  assert.deepEqual([15, 29, 30, 40, 41, 60].map(blkSize), ["s15", "s15", "s30", "s30", "big", "big"]);
});
test("cardPlace: 枠の直下・下端を超えれば直上・右端を超えれば右端にそろえる（受入 7）", () => {
  const box = { left: 0, top: 0, right: 1000, bottom: 2112 }, card = { width: 520, height: 120 };
  assert.deepEqual(cardPlace({ left: 100, top: 200, right: 300, bottom: 242 }, card, box), { left: 100, top: 242 });
  assert.deepEqual(cardPlace({ left: 100, top: 2050, right: 300, bottom: 2092 }, card, box), { left: 100, top: 1930 });
  assert.deepEqual(cardPlace({ left: 700, top: 200, right: 900, bottom: 242 }, card, box), { left: 480, top: 242 });
  assert.deepEqual(cardPlace({ left: 100, top: 200, right: 300, bottom: 242 }, card, { ...box, right: 400 }), { left: 0, top: 242 });
});
