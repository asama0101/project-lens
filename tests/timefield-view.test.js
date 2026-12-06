import { test } from "node:test";
import assert from "node:assert/strict";
import { timeFieldHtml, writeTargets, applyEdit, applyStep, applyChip, normalizeClocks, readValues } from "../plugins/project-lens/src/ui/timefield.js";

const v = (start, len, end) => ({ start, len, end });

test("timeFieldHtml: 開始・長さ・終了・長さのボタン・エラー欄を出す", () => {
  const h = timeFieldHtml({ attr: "ac", start: "09:00", end: "10:30" });
  assert.match(h, /class="tfield" data-tfattr="ac"/);
  assert.match(h, /data-ac="start"[^>]*value="09:00"/);
  assert.match(h, /data-ac="len"[^>]*value="90"/);
  assert.match(h, /data-ac="end"[^>]*value="10:30"/);
  for (const m of [15, 30, 45, 60, 90, 120]) assert.match(h, new RegExp(`data-tf-chip="${m}"`));
  assert.match(h, /data-tf-step="-1"/);
  assert.match(h, /data-tf-step="1"/);
  assert.match(h, /data-tf-err/);
  assert.match(h, /role="alert"/);
  assert.doesNotMatch(h, /disabled/);
});

test("timeFieldHtml: disabled は入力・ボタンすべてに付く", () => {
  const h = timeFieldHtml({ attr: "rt", start: "09:00", end: "10:00", disabled: true });
  const tags = h.match(/<(input|button)\b[^>]*>/g);
  assert.ok(tags.length >= 11);
  for (const t of tags) assert.match(t, /disabled/);
});

test("timeFieldHtml: 長さだけなら終了を出し、どちらもなければ 60 分", () => {
  assert.match(timeFieldHtml({ attr: "tp", start: "09:00", len: 45 }), /data-tp="end"[^>]*value="09:45"/);
  const h = timeFieldHtml({ attr: "tp", start: "09:00" });
  assert.match(h, /data-tp="len"[^>]*value="60"/);
  assert.match(h, /data-tp="end"[^>]*value="10:00"/);
});

test("timeFieldHtml: allowEmptyStart で開始が空なら、終了は空・note と印を出す", () => {
  const h = timeFieldHtml({ attr: "tf", start: "", allowEmptyStart: true, note: "空なら時刻なし" });
  assert.match(h, /data-tf-optstart/);
  assert.match(h, /data-tf="end"[^>]*value=""/);
  assert.match(h, /空なら時刻なし/);
});

test("timeFieldHtml: 値は属性としてエスケープする", () => {
  assert.doesNotMatch(timeFieldHtml({ attr: "ac", start: '"><x', end: "" }), /<x/);
});

test("applyEdit: 開始を直すと終了が動く（長さは保つ）", () => {
  const r = applyEdit(v("10:00", "90", "10:30"), "start");
  assert.deepEqual(r.values, v("10:00", "90", "11:30"));
  assert.equal(r.error, null);
});

test("applyEdit: 長さを直すと終了、終了を直すと長さが動く", () => {
  assert.equal(applyEdit(v("09:00", "1:30", "10:00"), "len").values.end, "10:30");
  assert.equal(applyEdit(v("09:00", "60", "11:15"), "end").values.len, "135");
});

test("applyEdit: 不正な値はエラー、ほかの欄は変えない", () => {
  const r = applyEdit(v("abc", "60", "10:00"), "start");
  assert.match(r.error, /開始/);
  assert.deepEqual(r.values, v("abc", "60", "10:00"));
  assert.match(applyEdit(v("09:00", "60", "08:00"), "end").error, /開始より後/);
});

test("applyEdit: allowEmptyStart で開始が空ならエラーなし・値は変えない", () => {
  const r = applyEdit(v("", "xx", "yy"), "start", { allowEmptyStart: true });
  assert.equal(r.error, null);
  assert.deepEqual(r.values, v("", "xx", "yy"));
  assert.match(applyEdit(v("", "60", ""), "start").error, /開始/);
});

test("applyStep: 長さを 15 分刻みで動かし、終了も動く", () => {
  assert.deepEqual(applyStep(v("09:00", "60", "10:00"), 1).values, v("09:00", "75", "10:15"));
  assert.deepEqual(applyStep(v("09:00", "60", "10:00"), -1).values, v("09:00", "45", "09:45"));
  assert.equal(applyStep(v("09:00", "15", "09:15"), -1).values.len, "15");
});

test("applyStep: 長さが空・不正なら何もしない。23:59 を超える＋は長さを変えず、エラーを出す", () => {
  const bad = v("09:00", "abc", "10:00");
  assert.deepEqual(applyStep(bad, 1), { values: bad, error: null });
  const r = applyStep(v("23:00", "45", "23:45"), 1);
  assert.deepEqual(r.values, v("23:00", "45", "23:45"));
  assert.match(r.error, /23:59/);
});

test("applyChip: 長さのボタンは長さを入れて終了を動かす。超えるときはエラー", () => {
  assert.deepEqual(applyChip(v("09:00", "60", "10:00"), 120).values, v("09:00", "120", "11:00"));
  const r = applyChip(v("23:00", "45", "23:45"), 120);
  assert.match(r.error, /23:59/);
  assert.deepEqual(r.values, v("23:00", "45", "23:45")); // 長さも終了も変えない
});

test("writeTargets: ボタンは長さを含む全欄に書く。入力中の欄は上書きしない", () => {
  assert.deepEqual(writeTargets(null), ["start", "len", "end"]);
  assert.deepEqual(writeTargets("len"), ["start", "end"]);
  const r = applyStep(v("09:00", "50", "09:50"), 1);
  assert.equal(r.values.len, "60");
  assert.ok(writeTargets(null).includes("len"));
  assert.equal(applyChip(v("09:00", "50", "09:50"), 120).values.len, "120");
});

test("normalizeClocks: 開始・終了だけ HH:MM にそろえる（不正はそのまま）", () => {
  assert.deepEqual(normalizeClocks(v("9:30", "60", "x")), v("09:30", "60", "x"));
});

test("readValues: 正規化し、開始・終了・長さをそれぞれ検査する", () => {
  assert.deepEqual(readValues(v("9:30", "1:30", "11:00")), { start: "09:30", len: 90, end: "11:00", error: null });
  assert.match(readValues(v("zz", "60", "10:00")).error, /開始/);
  assert.match(readValues(v("09:00", "60", "zz")).error, /終了/);
  assert.match(readValues(v("09:00", "zz", "10:00")).error, /長さ/);
  assert.match(readValues(v("09:00", "60", "09:00")).error, /開始より後/);
  assert.match(readValues(v("09:00", "10", "09:10")).error, /15 分以上/);
  assert.match(readValues(v("23:00", "120", "23:59")).error, /23:59/);
});

test("readValues: 兄弟の欄が不正でも、保存時は各欄を自分で検査する", () => {
  assert.match(readValues(v("09:00", "60", "")).error, /終了/);
});

test("readValues: allowEmptyStart で開始が空ならエラーなし", () => {
  assert.equal(readValues(v("", "", ""), { allowEmptyStart: true }).error, null);
  assert.match(readValues(v("", "60", "")).error, /開始/);
});

// ---- 実績の結果のバー ----
import { actualBarHtml } from "../plugins/project-lens/src/ui/timefield.js";

test("actualBarHtml: 予定の破線・実績の実線と、「開始 → 終了（長さ）」「予定より N 分長い／短い／長さは同じ」", () => {
  const long = actualBarHtml({ plan: { start: "09:00", end: "10:00" }, act: { start: "09:00", end: "10:30" } });
  assert.match(long, /class="acbar"/);
  assert.match(long, /acbar-seg plan/);
  assert.match(long, /acbar-seg act/);
  assert.ok(long.includes("09:00 → 10:30（90 分）"), long);
  assert.ok(long.includes("予定より 30 分長い"), long);
  assert.ok(actualBarHtml({ plan: { start: "09:00", end: "10:00" }, act: { start: "09:00", end: "09:45" } }).includes("予定より 15 分短い"));
  assert.ok(actualBarHtml({ plan: { start: "09:00", end: "10:00" }, act: { start: "09:30", end: "10:30" } }).includes("長さは同じ"));
});

test("actualBarHtml: 軸（8:00〜20:00）の外は、端に「◀ 7:00」「21:00 ▶」の印を出す。中なら出さない", () => {
  const out = actualBarHtml({ plan: { start: "07:00", end: "08:30" }, act: { start: "19:30", end: "21:00" } });
  assert.ok(out.includes("◀ 7:00") && out.includes("21:00 ▶"), out);
  const inside = actualBarHtml({ plan: { start: "08:00", end: "09:00" }, act: { start: "19:00", end: "20:00" } });
  assert.ok(!inside.includes("◀") && !inside.includes("▶"), inside);
});

test("normalizeClocks: 全角の「９：３０」も半角の 09:30 に書き直す", () => {
  assert.deepEqual(normalizeClocks(v("９：３０", "60", "１０：００")), v("09:30", "60", "10:00"));
});
