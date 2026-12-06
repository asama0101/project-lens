import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_LEN } from "../plugins/project-lens/src/core/sessions.js";
import { LEN_CHIPS, parseClock, parseLength, stepLength, relink, quickDates } from "../plugins/project-lens/src/core/timefield.js";

test("relink: 編集した欄が正しく兄弟の欄が不正なら、黙って何も変えない", () => {
  const r = relink({ start: "09:00", len: "abc", end: "10:00" }, "start");
  assert.equal(r.error, null);
  assert.equal(r.end, "10:00");
});

test("MIN_LEN・LEN_CHIPS", () => {
  assert.equal(MIN_LEN, 15);
  assert.deepEqual(LEN_CHIPS, [15, 30, 45, 60, 90, 120]);
});

test("parseClock: 9:30・09:30・930・0930（区切りなしの 3〜4 桁）を受ける", () => {
  assert.equal(parseClock("9:30"), "09:30");
  assert.equal(parseClock("09:30"), "09:30");
  assert.equal(parseClock("0900"), "09:00");
  assert.equal(parseClock("930"), "09:30");
  assert.equal(parseClock("１７３０"), "17:30"); // 全角
  assert.equal(parseClock(" 2359 "), "23:59");
  for (const bad of ["9.5", "24:00", "2400", "0960", "99", "09000", "9", ""]) assert.equal(parseClock(bad), null);
});

test("parseLength: 分・H:MM・Nh", () => {
  assert.equal(parseLength("90"), 90);
  assert.equal(parseLength("1:30"), 90);
  assert.equal(parseLength("1.5h"), 90);
  assert.equal(parseLength("abc"), null);
  assert.equal(parseLength("0"), null);
});

test("stepLength: 15 分刻みで上下する", () => {
  assert.equal(stepLength(50, 1), 60);
  assert.equal(stepLength(50, -1), 45);
  assert.equal(stepLength(15, -1), 15);
  assert.equal(stepLength(60, 1), 75);
});

test("relink: 開始・長さ・終了の連動", () => {
  assert.deepEqual(relink({ start: "09:00", len: "90", end: "" }, "start"), { start: "09:00", len: "90", end: "10:30", error: null });
  const r = relink({ start: "09:00", len: "90", end: "11:00" }, "end");
  assert.equal(r.len, "120");
  assert.equal(r.error, null);
  const s = relink({ start: "09:30", len: r.len, end: "11:00" }, "start");
  assert.equal(s.end, "11:30");
  assert.equal(s.len, "120");
});

test("relink: エラー", () => {
  const over = relink({ start: "23:30", len: "60", end: "23:00" }, "start");
  assert.equal(over.error, "終了は 23:59 までにしてください");
  assert.equal(over.end, "23:00");
  assert.equal(relink({ start: "09:00", len: "10", end: "" }, "len").error, "長さは 15 分以上にしてください");
  assert.equal(relink({ start: "x", len: "30", end: "" }, "start").error, "開始は「9:30」のように入れてください");
  assert.equal(relink({ start: "09:00", len: "30", end: "x" }, "end").error, "終了は「9:30」のように入れてください");
  assert.equal(relink({ start: "09:00", len: "abc", end: "" }, "len").error, "長さは「90」「1:30」「1.5h」のように入れてください");
  assert.equal(relink({ start: "09:00", len: "30", end: "08:00" }, "end").error, "終了は、開始より後にしてください");
  const short = relink({ start: "09:00", len: "30", end: "09:10" }, "end");
  assert.equal(short.error, "長さは 15 分以上にしてください");
  assert.equal(short.len, "10");
});

test("quickDates: 期限のボタンの日付", () => {
  assert.deepEqual(quickDates("2026-10-20"), { today: "2026-10-20", tomorrow: "2026-10-21", friday: "2026-10-23", nextTuesday: "2026-10-27" });
  assert.equal(quickDates("2026-10-23").friday, "2026-10-30");
  assert.equal(quickDates("2026-10-19").nextTuesday, "2026-10-27");
  assert.equal(quickDates("2026-10-24").friday, "2026-10-30");
});

test("全角の数字・記号（IME）も受ける: ９：３０・９０・１：３０・１．５ｈ", () => {
  assert.equal(parseClock("９：３０"), "09:30");
  assert.equal(parseLength("９０"), 90);
  assert.equal(parseLength("１：３０"), 90);
  assert.equal(parseLength("１．５ｈ"), 90);
});
