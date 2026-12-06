import { test } from "node:test";
import assert from "node:assert/strict";
import { timeFieldHtml, writeTargets, applyEdit, applyStep, normalizeClocks, readValues, readTimeField } from "../plugins/project-lens/src/ui/timefield.js";

const v = (start, len, end) => ({ start, len, end });

test("timeFieldHtml: 開始・長さ・終了・長さのボタン・エラー欄を出す", () => {
  const h = timeFieldHtml({ attr: "ac", start: "09:00", end: "10:30" });
  assert.match(h, /class="tfield" data-tfattr="ac"/);
  assert.match(h, /data-ac="start"[^>]*value="09:00"/);
  assert.match(h, /data-ac="len"[^>]*value="90"/);
  assert.match(h, /data-ac="end"[^>]*value="10:30"/);
  assert.ok(!h.includes("data-tf-chip"), "長さのボタン（15 分・30 分…）は無い");
  assert.match(h, /data-tf-step="-1"/);
  assert.match(h, /data-tf-step="1"/);
  assert.match(h, /data-tf-err/);
  assert.match(h, /role="alert"/);
  assert.doesNotMatch(h, /disabled/);
});

test("timeFieldHtml: disabled は入力・ボタンすべてに付く", () => {
  const h = timeFieldHtml({ attr: "rt", start: "09:00", end: "10:00", disabled: true });
  const tags = h.match(/<(input|button)\b[^>]*>/g);
  assert.equal(tags.length, 5, "入力 3 つと「−」「＋」");
  for (const t of tags) assert.match(t, /disabled/);
});

test("timeFieldHtml: 長さだけなら終了を出し、どちらもなければ 60 分", () => {
  assert.match(timeFieldHtml({ attr: "tp", start: "09:00", len: 45 }), /data-tp="end"[^>]*value="09:45"/);
  const h = timeFieldHtml({ attr: "tp", start: "09:00" });
  assert.match(h, /data-tp="len"[^>]*value="60"/);
  assert.match(h, /data-tp="end"[^>]*value="10:00"/);
});

test("timeFieldHtml: 開始を空にしてよい印（data-tf-optstart）と注記（tf-note）は持たない（使っていた完了の欄は廃止した）", () => {
  const h = timeFieldHtml({ attr: "tf", start: "", allowEmptyStart: true, note: "空なら時刻なし" });
  assert.ok(!h.includes("data-tf-optstart") && !h.includes("tf-note") && !h.includes("空なら時刻なし"), h);
});

test("受入 9・11: readTimeField は、その場入力（.inl）の箱から、中の時刻の部品を読み、検査する（「0900」も受ける）", () => {
  const vals = { start: "0900", len: "30", end: "09:30" };
  const tf = { dataset: { tfattr: "rt" }, querySelector: (sel) => ({ value: vals[/data-rt="(\w+)"/.exec(sel)[1]] }) };
  const inl = { dataset: { inl: "rt" }, querySelector: (sel) => (sel === '.tfield[data-tfattr="rt"]' ? tf : null) };
  assert.deepEqual(readTimeField(inl, "rt"), { start: "09:00", len: 30, end: "09:30", error: null });
  vals.end = "08:00";
  assert.match(readTimeField(inl, "rt").error, /開始より後/);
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

test("applyEdit: 開始が空ならエラー", () => {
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

test("writeTargets: ボタンは長さを含む全欄に書く。入力中の欄は上書きしない", () => {
  assert.deepEqual(writeTargets(null), ["start", "len", "end"]);
  assert.deepEqual(writeTargets("len"), ["start", "end"]);
  const r = applyStep(v("09:00", "50", "09:50"), 1);
  assert.equal(r.values.len, "60");
  assert.ok(writeTargets(null).includes("len"));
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

test("readValues: 開始が空ならエラー", () => {
  assert.match(readValues(v("", "", "")).error, /開始/);
  assert.match(readValues(v("", "60", "")).error, /開始/);
});

// ---- 実績の結果のバー（予定との差）は無い ----
import * as tfview from "../plugins/project-lens/src/ui/timefield.js";

test("予定と実績の差の表示（バー・「予定より N 分長い」）は持たない", () => {
  assert.equal(tfview.actualBarHtml, undefined);
  assert.equal(tfview.updateActualBar, undefined);
});

test("normalizeClocks: 全角の「９：３０」も半角の 09:30 に書き直す", () => {
  assert.deepEqual(normalizeClocks(v("９：３０", "60", "１０：００")), v("09:30", "60", "10:00"));
});

import { retimeForm } from "../plugins/project-lens/src/ui/views/todo.js";
test("受入 8: 浮かぶカード（.tlcard）の中の .inl からも readTimeField(box, \"rt\") が読める（「0900」も受ける）", () => {
  const html = `<div class="tlcard" data-card="rt" data-cardfor="S1">${retimeForm({ id: "S1", date: "2026-10-20", start: "09:00", end: "10:00" }, { draft: { date: "2026-10-20", start: "0900", len: "30", end: "09:30" } })}</div>`;
  const val = (k) => new RegExp(`data-rt="${k}" value="([^"]*)"`).exec(html)?.[1];
  assert.ok(html.includes('<div class="tfield" data-tfattr="rt">'), html);
  const tf = { dataset: { tfattr: "rt" }, querySelector: (sel) => ({ value: val(/data-rt="(\w+)"/.exec(sel)[1]) }) };
  const inl = { dataset: { inl: "rt" }, querySelector: (sel) => (sel === '.tfield[data-tfattr="rt"]' ? tf : null) };
  assert.deepEqual(readTimeField(inl, "rt"), { start: "09:00", len: 30, end: "09:30", error: null });
});
