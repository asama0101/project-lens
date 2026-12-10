import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestWaitHtml } from "../plugins/project-lens/src/ui/common.js";
import { submitProjectSuggestion } from "../plugins/project-lens/src/core/inbox.js";

const NOW = { date: "2026-10-20", time: "10:15" };
const noProject = (n) => Array.from({ length: n }, (_, i) => ({ id: `ZZ-${String(i + 1).padStart(4, "0")}`, projectId: null, title: `t${i}`, status: "To Do" }));
const base = (n) => ({ projects: [{ id: "AA", name: "p" }], tasks: noProject(n), events: [], changeLog: [] });

test("suggestWaitHtml: 候補の提案を待っているタスクだけに札を出し、編集してデータが変われば、出し直す", () => {
  const d = submitProjectSuggestion(base(3), "ZZ-0002", NOW);
  assert.match(suggestWaitHtml(d, d.tasks[1]), /候補の提案を待っています/);
  assert.equal(suggestWaitHtml(d, d.tasks[0]), "");
  const rejected = { ...d, inbox: { ...d.inbox, requests: d.inbox.requests.map((r) => ({ ...r, status: "rejected" })) } };
  assert.equal(suggestWaitHtml(rejected, rejected.tasks[1]), "", "別のデータ（編集のあと）では、前の結果を使わない");
});

test("suggestWaitHtml: 同じデータの全行を描いても、プロジェクトなしのタスクの走査は 1 回だけ（行ごとに表を作り直す 2 乗の時間にしない）", () => {
  let scans = 0;
  class Counting extends Array { filter(...a) { scans++; return super.filter(...a); } }
  const d = base(0);
  d.tasks = Counting.from(noProject(300));
  for (const t of d.tasks) suggestWaitHtml(d, t);
  assert.ok(scans <= 1, `走査 ${scans} 回（300 行）`);
});
