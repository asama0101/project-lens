import { test } from "node:test";
import assert from "node:assert/strict";
import { groupLabels, groupSections, filterTasks } from "../plugins/project-lens/src/core/groups.js";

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
