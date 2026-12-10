import { test } from "node:test";
import assert from "node:assert/strict";
import { rowPatches } from "../plugins/project-lens/src/ui/patchrows.js";

const page = (rows, head = "<h2>P</h2><b>1/3</b>", tail = "</tbody></table><section>次</section>") =>
  `${head}<table><thead><tr><th>件名</th></tr></thead><tbody>${rows.map((r) => `<tr data-row="${r}"><td>${r}</td></tr>`).join("")}${tail}`;

test("rowPatches: 同じなら、差し替えなし（空の配列）", () => {
  assert.deepEqual(rowPatches(page(["A", "B"]), page(["A", "B"])), []);
});

test("rowPatches: 1 行だけ違うなら、その行（見出しの行も数えた通し番号）だけを返す", () => {
  const p = rowPatches(page(["A", "B", "C"]), page(["A", "B2", "C"]));
  assert.deepEqual(p, [{ at: 2, html: `<tr data-row="B2"><td>B2</td></tr>` }]);
});

test("rowPatches: 離れた 2 行が違うなら、両方を、順に返す", () => {
  const p = rowPatches(page(["A", "B", "C", "D"]), page(["A2", "B", "C", "D2"]));
  assert.deepEqual(p.map((x) => x.at), [1, 4]);
});

test("rowPatches: 最後の行が違っても、行の後ろ（表の終わり・次の見出し）が同じなら、行だけを返す（後ろは含めない）", () => {
  const p = rowPatches(page(["A", "B"]), page(["A", "B2"]));
  assert.deepEqual(p, [{ at: 2, html: `<tr data-row="B2"><td>B2</td></tr>` }]);
});

test("rowPatches: 行の前の部分が違う（見出しの消化率など）なら null（全体を描き直す）", () => {
  assert.equal(rowPatches(page(["A", "B"], "<b>1/3</b>"), page(["A", "B"], "<b>2/3</b>")), null);
});

test("rowPatches: 行の後ろ（次の見出しなど）が違うなら null", () => {
  assert.equal(rowPatches(page(["A", "B"], undefined, "</tbody></table><i>1</i>"), page(["A", "B"], undefined, "</tbody></table><i>2</i>")), null);
});

test("rowPatches: 行の数が変わるなら null", () => {
  assert.equal(rowPatches(page(["A", "B"]), page(["A", "B", "C"])), null);
  assert.equal(rowPatches(page(["A", "B"]), page(["A"])), null);
});

test("rowPatches: <tr に似た文字（<track など）は、行の境にしない", () => {
  const a = `<p>x</p><table><tr><td><track></td></tr></table>`, b = `<p>x</p><table><tr><td><track>2</td></tr></table>`;
  assert.deepEqual(rowPatches(a, b), [{ at: 0, html: `<tr><td><track>2</td></tr>` }]);
});
