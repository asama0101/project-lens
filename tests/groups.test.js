import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupLabels, groupSections, filterTasks, foldKey, initialFolded, foldSummary, addedFoldKeys, projectFoldKeys, toggleFolds } from "../plugins/project-lens/src/core/groups.js";

const t = (id, group, subgroup) => ({ id, group, subgroup });

test("groupLabels: 既定と上書き（空文字は無視）", () => {
  assert.deepEqual(groupLabels(undefined), { group: "大項目", subgroup: "中項目" });
  assert.deepEqual(groupLabels({ labels: { group: "フェーズ", subgroup: "  " } }), { group: "フェーズ", subgroup: "中項目" });
});

const shape = (s) => s.map((x) => [x.group, x.subgroup, x.tasks.map((y) => y.id)]);

test("groupSections: 大項目ごとに束ね、中項目は大項目の中で登場順。タスクの順序を保つ", () => {
  const s = groupSections([t("1", "設計", "要件"), t("2", "構築", null), t("3", "設計", "要件"), t("4", undefined, undefined), t("5", "設計", "方式")]);
  assert.deepEqual(shape(s), [
    ["設計", "要件", ["1", "3"]], ["設計", "方式", ["5"]], ["構築", "", ["2"]], ["", "", ["4"]],
  ]);
});

test("groupSections: 大項目が空で中項目だけあるタスクは末尾のブロックに入る", () => {
  const s = groupSections([t("1", "", "メモ"), t("2", "A", "x"), t("3", null, null)]);
  assert.deepEqual(s.map((x) => [x.group, x.subgroup]), [["A", "x"], ["", "メモ"], ["", ""]]);
});

test("groupSections: ensureNone は空の「なし」を末尾に足し、すでにあれば足さない", () => {
  assert.deepEqual(groupSections([], { ensureNone: true }), [{ group: "", subgroup: "", tasks: [] }]);
  assert.deepEqual(shape(groupSections([t("1", "A", "")], { ensureNone: true })), [["A", "", ["1"]], ["", "", []]]);
  assert.deepEqual(shape(groupSections([t("1", null, null)], { ensureNone: true })), [["", "", ["1"]]]);
});

test("filterTasks: 件名・待ち先・状態で絞り込む。大文字小文字と前後の空白は無視する。条件が空なら全件。タスク ID にだけ含まれる文字では当たらない", () => {
  const ts = [
    { id: "AA-0001", title: "Apple の見積", status: "To Do" },
    { id: "AA-0002", title: "発注", status: "Waiting", waitingOn: { party: "ベンダーX", since: "2026-10-01" } },
    { id: "ZZ-0003", title: "確認", status: "Done", waitingOn: null },
  ];
  const ids = (o) => filterTasks(ts, o).map((x) => x.id);
  assert.deepEqual(ids({ q: "  apple " }), ["AA-0001"], "件名。大文字小文字・前後の空白は無視");
  assert.deepEqual(ids({ q: "ベンダー" }), ["AA-0002"], "待ち先");
  assert.deepEqual(ids({ status: "Done" }), ["ZZ-0003"], "状態");
  assert.deepEqual(ids({ q: "発注", status: "Waiting" }), ["AA-0002"], "両方");
  assert.deepEqual(ids({ q: "発注", status: "Done" }), [], "両方に当たるものだけ");
  assert.deepEqual(ids({ q: "ZZ-0003" }), [], "ID は見ない");
  assert.deepEqual(ids({ q: "AA" }), [], "ID にだけ含まれる文字");
  for (const o of [{}, { q: "", status: "" }, { q: "   " }, undefined]) assert.deepEqual(ids(o), ["AA-0001", "AA-0002", "ZZ-0003"], "空の条件は全件");
});

const ft = (id, status, group, subgroup, projectId = "P") => ({ id, status, group, subgroup, projectId });

test("foldKey: プロジェクトなし（null と空文字）は同じキー、大項目・中項目が違えば別のキー", () => {
  assert.equal(foldKey(null, "A", "a"), foldKey("", "A", "a"));
  assert.notEqual(foldKey("P", "A", "a"), foldKey("P", "A", "b"));
  assert.notEqual(foldKey("P", "A", "a"), foldKey("Q", "A", "a"));
  assert.notEqual(foldKey("P", "A", ""), foldKey("P", "", "A"));
});

test("initialFolded: 配下がすべて Done・Cancelled の見出しだけ畳む", () => {
  const tasks = [
    ft("1", "Done", "A", "a"), ft("2", "Cancelled", "A", "a"),
    ft("3", "Done", "A", "b"), ft("4", "To Do", "A", "b"),
    ft("5", "Done", undefined, undefined, null),
  ];
  const f = initialFolded(tasks);
  assert.deepEqual([...f].sort(), [foldKey("P", "A", "a"), foldKey(null, "", "")].sort());
});

test("initialFolded: 0 件のとき空の Set", () => {
  assert.equal(initialFolded([]).size, 0);
});

test("foldSummary: 件数・Done の件数・最も早い開始と最も遅い終了・遅れ", () => {
  const ts = [{ id: "1", status: "Done" }, { id: "2", status: "Cancelled" }, { id: "3", status: "To Do" }, { id: "4", status: "To Do" }];
  const span = { 1: { start: "2026-10-05", end: "2026-10-10" }, 2: { start: "2026-10-01", end: "2026-10-02" }, 3: { start: "2026-10-08", end: "2026-10-20" } };
  const r = foldSummary(ts, (x) => span[x.id], (x) => x.id === "3");
  assert.deepEqual(r, { count: 4, done: 1, start: "2026-10-01", end: "2026-10-20", late: true });
  assert.deepEqual(foldSummary(ts, () => undefined, () => false), { count: 4, done: 1, start: null, end: null, late: false });
});

test("addedFoldKeys: 新しい ID のタスクのキーだけ、重複なし", () => {
  const before = [ft("1", "Done", "A", "a")];
  const after = [...before, ft("2", "To Do", "A", "a"), ft("3", "To Do", "A", "a"), ft("4", "To Do", "B", "")];
  assert.deepEqual(addedFoldKeys(before, after), [foldKey("P", "A", "a"), foldKey("P", "B", "")]);
  assert.deepEqual(addedFoldKeys(after, after), []);
});

test("foldKey: ソースに生の NUL バイトを置かない（git がバイナリ扱いにし、差分が読めなくなる。区切りは \u0000 の書き方）", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/core/groups.js", import.meta.url), "utf8");
  assert.ok(!src.includes("\0"));
});

test("projectFoldKeys: そのプロジェクトの、タスクが 1 件以上ある見出しのキーだけ（重複なし。プロジェクトなしは null と空文字のどちらでも）", () => {
  const tasks = [ft("1", "Done", "A", "a"), ft("2", "To Do", "A", "a"), ft("3", "To Do", "A", "b"), ft("4", "To Do", "B", "", "Q"), ft("5", "To Do", undefined, undefined, null)];
  assert.deepEqual(projectFoldKeys(tasks, "P"), [foldKey("P", "A", "a"), foldKey("P", "A", "b")]);
  assert.deepEqual(projectFoldKeys(tasks, null), [foldKey(null, "", "")]);
  assert.deepEqual(projectFoldKeys(tasks, ""), [foldKey(null, "", "")]);
  assert.deepEqual(projectFoldKeys(tasks, "ZZ"), []);
});

test("toggleFolds: 1 つでも開いていれば全部畳む。全部畳んでいれば全部開く（ほかのキーは触らない。元の Set は変えない）", () => {
  const keys = ["a", "b"];
  assert.deepEqual([...toggleFolds(new Set(["a", "x"]), keys)].sort(), ["a", "b", "x"], "一部畳んでいる → 全部畳む");
  assert.deepEqual([...toggleFolds(new Set(), keys)].sort(), ["a", "b"], "全部開いている → 全部畳む");
  const all = new Set(["a", "b", "x"]);
  assert.deepEqual([...toggleFolds(all, keys)], ["x"], "全部畳んでいる → 全部開く");
  assert.equal(all.size, 3, "元の Set は変えない");
  assert.deepEqual([...toggleFolds(new Set(["x"]), [])], ["x"], "キーがなければ何もしない");
});
