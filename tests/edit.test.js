import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate } from "../plugins/project-lens/src/core/schema.js";
import { taskStart } from "../plugins/project-lens/src/core/metrics.js";
import { addDays } from "../plugins/project-lens/src/core/dates.js";
import { groupSections } from "../plugins/project-lens/src/core/groups.js";
import {
  updateTask, updateProject, addMilestone, updateMilestone, deleteMilestone, moveTaskDates, moveProjectDates, moveMilestone,
  addTaskQuick, predecessorCandidates, addTask, deleteTask, addProject, addProjectFull, deleteProject,
  addHoliday, addHolidayRange, holidayRangeDays, removeHoliday, addWorkday, removeWorkday, addPredecessor, moveTask, moveSection,
  nextTaskId, nextProjectId, addTaskFull, moveToProject, markChased, moveProjectOrder, moveProjectTo,
} from "../plugins/project-lens/src/ui/edit.js";

import { addChecklistItem, updateChecklistItem, removeChecklistItem, moveChecklistItem, checkAllChecklist, newChecklist, recordActual, recordSlotActual, recordDayActual } from "../plugins/project-lens/src/ui/edit.js";
import * as editMod from "../plugins/project-lens/src/ui/edit.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const TODAY = "2026-10-20";
const task = (d, id) => d.tasks.find((t) => t.id === id);
const proj = (d, id) => d.projects.find((p) => p.id === id);
const ok = (d) => assert.deepEqual(validate(d, { date: TODAY, time: "10:15" }).errors, []);

test("updateTask: Done にすると doneAt が今日、戻すと null。元のデータは変えない", () => {
  const d = load();
  const a = updateTask(d, "AA-0005", { status: "Done" }, TODAY);
  assert.deepEqual([task(a, "AA-0005").status, task(a, "AA-0005").doneAt], ["Done", TODAY]);
  const b = updateTask(a, "AA-0005", { status: "In Progress" }, TODAY);
  assert.equal(task(b, "AA-0005").doneAt, null);
  assert.equal(task(d, "AA-0005").status, "In Progress");
  ok(a);
});

test("updateTask: Waiting は待ち先が必須、Waiting から外れると waitingOn は null", () => {
  const d = load();
  assert.throws(() => updateTask(d, "AA-0004", { status: "Waiting" }, TODAY));
  assert.throws(() => updateTask(d, "AA-0004", { status: "Waiting", waitingOn: { party: "  ", since: TODAY } }, TODAY));
  const w = updateTask(d, "AA-0004", { status: "Waiting", waitingOn: { party: "ベンダーZ", since: TODAY } }, TODAY);
  assert.equal(task(w, "AA-0004").waitingOn.party, "ベンダーZ");
  const back = updateTask(w, "AA-0004", { status: "To Do" }, TODAY);
  assert.equal(task(back, "AA-0004").waitingOn, null);
  const same = updateTask(d, "AA-0003", { memo: "更新" }, TODAY);
  assert.equal(task(same, "AA-0003").waitingOn.party, "ベンダーX", "Waiting のままなら待ち先を保つ");
});

test("updateTask: 不正な値は例外（件名・日付・開始>期限・循環）", () => {
  const d = load();
  assert.throws(() => updateTask(d, "AA-0004", { title: "  " }, TODAY));
  assert.throws(() => updateTask(d, "AA-0004", { due: "2026/11/27" }, TODAY));
  assert.throws(() => updateTask(d, "AA-0005", { start: "2027-01-10", due: "2026-12-25" }, TODAY), "開始>期限（期限も渡したときは、その期限で判定する）");
  assert.throws(() => updateTask(d, "AA-0004", { predecessors: ["AA-0007"] }, TODAY), "次のタスクを前のタスクにすると循環");
  assert.throws(() => updateTask(d, "ZZ", { memo: "x" }, TODAY));
  assert.equal(task(updateTask(d, "AA-0004", { memo: "m", title: " 新件名 " }, TODAY), "AA-0004").title, "新件名");
});

test("updateTask: 開始が元の期限より後になると、期限が期間を保って動く。そうでなければ期限は変わらない", () => {
  const d = load(); // AA-0005: 2026-10-12〜2026-12-25（74 日）
  const a = task(updateTask(d, "AA-0005", { start: "2027-01-10" }, TODAY), "AA-0005");
  assert.deepEqual([a.start, a.due], ["2027-01-10", "2027-03-25"]);
  const b = task(updateTask(d, "AA-0005", { start: "2026-12-25" }, TODAY), "AA-0005");
  assert.deepEqual([b.start, b.due], ["2026-12-25", "2026-12-25"], "開始＝期限なら動かさない");
  const c = task(updateTask(d, "AA-0005", { start: "2026-10-01" }, TODAY), "AA-0005");
  assert.equal(c.due, "2026-12-25", "前へ動かしても期限は変わらない");
  const e = task(updateTask(d, "AA-0005", { start: "" }, TODAY), "AA-0005");
  assert.deepEqual([e.start, e.due], [null, "2026-12-25"], "開始を空にしても期限は変わらない");
  const f = task(updateTask(d, "AA-0005", { start: "2027-01-10", due: "2027-02-01" }, TODAY), "AA-0005");
  assert.equal(f.due, "2027-02-01", "patch の期限を優先する");
});

test("updateTask: 開始日が空のタスクは、前のタスクから決まる開始日を元に期間を保つ", () => {
  const d = load(); // AA-0004: 開始日なし・期限 2026-11-27
  const s0 = taskStart(d, "AA-0004"), span = (a, b) => Date.parse(b) - Date.parse(a);
  const n = task(updateTask(d, "AA-0004", { start: "2027-01-04" }, TODAY), "AA-0004");
  assert.equal(span("2027-01-04", n.due), span(s0, "2026-11-27"));
});

test("updateTask: 廃止した important は patch にあっても書かない", () => {
  const d = load();
  const on = updateTask(d, "AA-0003", { important: true }, TODAY);
  assert.equal("important" in task(on, "AA-0003"), false);
});

test("updateProject: 状態・期限・開始日。開始>期限と空の名前は例外", () => {
  const d = load();
  const p = updateProject(d, "AB", { status: "保留", due: "2027-01-31" });
  assert.deepEqual([proj(p, "AB").status, proj(p, "AB").due], ["保留", "2027-01-31"]);
  assert.throws(() => updateProject(d, "AB", { start: "2027-01-01" }));
  assert.throws(() => updateProject(d, "AB", { name: " " }));
  ok(p);
});

test("マイルストーン: 追加・更新・削除は日付昇順を保ち、範囲外 index は例外", () => {
  const d = load();
  const a = addMilestone(d, "AA", { name: "中間", date: "2026-12-01" });
  assert.deepEqual(proj(a, "AA").milestones.map((m) => m.name), ["機器発注", "中間", "本番切替"]);
  const u = updateMilestone(a, "AA", 0, { date: "2027-03-01" });
  assert.deepEqual(proj(u, "AA").milestones.map((m) => m.name), ["中間", "本番切替", "機器発注"]);
  assert.equal(proj(deleteMilestone(u, "AA", 1), "AA").milestones.length, 2);
  assert.throws(() => updateMilestone(d, "AA", 9, { name: "x" }));
  assert.throws(() => deleteMilestone(d, "AA", -1));
  assert.throws(() => addMilestone(d, "AA", { name: "x", date: "bad" }));
});

test("moveTaskDates: 前のタスクなしの both / start / due", () => {
  const d = load();
  const b = moveTaskDates(d, "AA-0005", "both", 3);
  assert.deepEqual([task(b.data, "AA-0005").start, task(b.data, "AA-0005").due], ["2026-10-15", "2026-12-28"]);
  const far = moveTaskDates(d, "AA-0005", "start", 999); // 開始が期限を超える: 元の期間を保って期限も動く（followEndDate）
  assert.equal(far.error, undefined);
  const t0 = task(d, "AA-0005"), tf = task(far.data, "AA-0005");
  assert.equal(tf.start, addDays(taskStart(d, "AA-0005"), 999));
  assert.equal(tf.due, addDays(tf.start, (Date.parse(t0.due) - Date.parse(taskStart(d, "AA-0005"))) / 864e5), "期間を保つ");
  assert.equal(task(moveTaskDates(d, "AA-0005", "start", 2).data, "AA-0005").start, "2026-10-14");
  assert.equal(task(moveTaskDates(d, "AA-0005", "due", 2).data, "AA-0005").due, "2026-12-27");
  assert.ok(moveTaskDates(d, "AA-0005", "due", -999).error);
});

test("moveTaskDates: 前のタスクがあっても start/both/due を動かせる。前後の期限は見ない（error・warning なし）", () => {
  const d = load();
  const base = taskStart(d, "AA-0004"); // 前のタスクの期限から決まる開始
  const s = moveTaskDates(d, "AA-0004", "start", 1);
  assert.equal(s.error, undefined);
  assert.equal(task(s.data, "AA-0004").start, addDays(base, 1));
  const b = moveTaskDates(d, "AA-0004", "both", 1);
  assert.equal(task(b.data, "AA-0004").start, addDays(base, 1));
  assert.equal(task(b.data, "AA-0004").due, addDays(task(d, "AA-0004").due, 1));
  const w = moveTaskDates(d, "AA-0004", "due", 80); // 次のタスク AA-0006 の期限より後ろでも、警告しない
  assert.equal(task(w.data, "AA-0004").due, "2027-02-15");
  assert.equal(w.warning, undefined);
  const far = moveTaskDates(d, "AA-0004", "start", 999);
  assert.equal(far.error, undefined, "開始が期限より後になるときは、期限が一緒に動く（error にしない）");
  assert.ok(task(far.data, "AA-0004").due > task(far.data, "AA-0004").start);
});

test("moveTaskDates: start で期限を超えても、期限が空なら動かさない。期限を開始より前へ動かすのは error のまま", () => {
  const d = load();
  const e = { ...d, tasks: d.tasks.map((x) => (x.id === "AA-0005" ? { ...x, due: "" } : x)) };
  const r = moveTaskDates(e, "AA-0005", "start", 999);
  assert.equal(r.error, undefined);
  assert.equal(task(r.data, "AA-0005").due, "", "空のまま");
  assert.equal(task(r.data, "AA-0005").start, addDays(taskStart(e, "AA-0005"), 999));
  assert.ok(moveTaskDates(d, "AA-0005", "due", -999).error);
});

test("moveProjectDates / moveMilestone", () => {
  const d = load();
  assert.equal(proj(moveProjectDates(d, "AB", "due", 7).data, "AB").due, "2026-12-25");
  assert.ok(moveProjectDates(d, "AB", "start", 500).error);
  const m = moveMilestone(d, "AA", 0, 200);
  assert.deepEqual(proj(m, "AA").milestones.map((x) => x.name), ["本番切替", "機器発注"]);
});

test("addTaskQuick: 開始は今日・期限は 7 日後・To Do・前のタスクなし。ID は重複しない", () => {
  const d = load();
  const a = addTaskQuick(d, "AC", "追加タスク", TODAY);
  const t = a.tasks.find((x) => x.title === "追加タスク");
  assert.deepEqual([t.projectId, t.due, t.status, t.predecessors, t.start], ["AC", "2026-10-27", "To Do", [], TODAY]);
  const b = addTaskQuick(a, "AC", "もう1件", TODAY);
  assert.equal(new Set(b.tasks.map((x) => x.id)).size, b.tasks.length);
  ok(b);
});

test("addTaskQuick: place で大項目・中項目を指定でき、空白は null になる", () => {
  const d = load();
  const a = addTaskQuick(d, "AC", "x", TODAY, { group: " 設計 ", subgroup: "" });
  const t = a.tasks.find((y) => y.title === "x");
  assert.deepEqual([t.group, t.subgroup], ["設計", null]);
  assert.equal(addTaskQuick(d, "AC", "y", TODAY).tasks.find((z) => z.title === "y").group, undefined);
  ok(a);
});

test("predecessorCandidates: 自分・既存の前のタスク・次のタスク（孫を含む）を含まない。他プロジェクトも含まない", () => {
  const d = load();
  assert.deepEqual(predecessorCandidates(d, "AA-0004").sort(), ["AA-0001", "AA-0002", "AA-0005"].sort());
  assert.ok(!predecessorCandidates(d, "AA-0005").some((id) => ["AA-0005", "AA-0006", "AA-0007"].includes(id)));
  assert.ok(!predecessorCandidates(d, "AA-0001").includes("AA-0007"));
});

test("前のタスク: プロジェクトなしのタスクには付けられない。候補は空で、updateTask・addPredecessor は拒む。外すのは妨げない", () => {
  const d = load();
  const x = { ...d, tasks: [...d.tasks, { ...task(d, "AA-0001"), id: "ZZ-0002", projectId: null, predecessors: [], sessions: [] }] };
  x.tasks.find((t) => t.id === "ZZ-0001").predecessors = [];
  assert.deepEqual(predecessorCandidates(x, "ZZ-0001"), []);
  assert.throws(() => updateTask(x, "ZZ-0001", { predecessors: ["ZZ-0002"] }, TODAY), /プロジェクトなしのタスクには前のタスクを付けられません/);
  assert.throws(() => addPredecessor(x, "ZZ-0001", "ZZ-0002", TODAY), /プロジェクトなしのタスクには前のタスクを付けられません/);
  assert.deepEqual(task(updateTask(x, "ZZ-0001", { predecessors: [] }, TODAY), "ZZ-0001").predecessors, []);
  assert.deepEqual(predecessorCandidates(d, "AA-0004").sort(), ["AA-0001", "AA-0002", "AA-0005"].sort());
  ok(addPredecessor(d, "AA-0004", "AA-0001", TODAY));
});

test("addTask: ID を採番し、追加後も validate が通る", () => {
  const d = load();
  const a = addTask(d, { projectId: "AB", title: "追加", due: "2026-11-30", predecessors: ["AB-0002"] });
  const t = a.tasks.find((x) => x.title === "追加");
  assert.match(t.id, /^AB-\d{4}$/);
  assert.equal(t.status, "To Do");
  ok(a);
  assert.throws(() => addTask(d, { projectId: "ZZ", title: "x", due: "2026-11-30" }));
});

test("addTask: 開始日が期限より後なら拒む。同じ日、開始なしは通る", () => {
  const d = load();
  assert.throws(() => addTask(d, { projectId: "AB", title: "逆", start: "2026-12-01", due: "2026-11-30" }), /開始日が期限より後/);
  ok(addTask(d, { projectId: "AB", title: "同日", start: "2026-11-30", due: "2026-11-30" }));
  ok(addTask(d, { projectId: "AB", title: "開始なし", due: "2026-11-30" }));
});

test("addTask: 変更履歴に残る消したタスクの ID は使い回さない", () => {
  const d = load();
  const last = d.tasks.filter((t) => t.projectId === "AB").map((t) => t.id).sort().at(-1);
  const logged = { ...d, changeLog: [...d.changeLog, { at: "2026-11-01", taskIds: [last], reason: "遅れ", cause: "社内", deltaDays: 3 }] };
  const after = addTask(deleteTask(logged, last),{ projectId: "AB", title: "新規", due: "2026-11-30" });
  assert.notEqual(after.tasks.find((x) => x.title === "新規").id, last);
});

test("deleteTask: 削除し、次のタスクの前のタスクからも外す", () => {
  const d = load();
  const f = deleteTask(d, "AA-0004");
  assert.equal(task(f, "AA-0004"), undefined);
  assert.deepEqual(task(f, "AA-0006").predecessors, ["AA-0005"]);
  ok(f);
  assert.equal(task(deleteTask(d, "AA-0007"), "AA-0007"), undefined);
});

test("addProject / deleteProject", () => {
  const d = load();
  const a = addProject(d, { name: "新規" }, TODAY);
  const p = a.projects[a.projects.length - 1];
  assert.deepEqual([p.id, p.status, p.start], ["AD", "進行中", TODAY]);
  ok(a);
  const del = deleteProject(d, "AC");
  assert.ok(!del.projects.some((x) => x.id === "AC") && !del.tasks.some((t) => t.projectId === "AC"));
  ok(del);
});

test("addProjectFull: 名前・開始・終了を入れて、進行中のプロジェクトを 1 件足す。名前の前後の空白は除く", () => {
  const d = load(), n = d.projects.length;
  const a = addProjectFull(d, { name: "  新規案件  ", start: "2026-11-01", due: "2026-12-20" });
  assert.equal(a.projects.length, n + 1);
  assert.deepEqual(a.projects.at(-1), { id: "AD", name: "新規案件", status: "進行中", start: "2026-11-01", due: "2026-12-20", milestones: [] });
  ok(a);
  assert.equal(d.projects.length, n, "元のデータは変えない");
});

test("addProjectFull: 同名（前後の空白だけ違う）・完了したプロジェクトと同名・空・日付の形が違う・開始が終了より後は throw", () => {
  const d = load();
  d.projects.find((p) => p.id === "AB").status = "完了";
  const base = { name: "新規", start: "2026-11-01", due: "2026-12-20" };
  const same = d.projects[0].name, closed = d.projects.find((p) => p.id === "AB").name;
  assert.throws(() => addProjectFull(d, { ...base, name: ` ${same} ` }), /同じ名前のプロジェクトがあります/);
  assert.throws(() => addProjectFull(d, { ...base, name: closed }), /同じ名前のプロジェクトがあります/);
  assert.throws(() => addProjectFull(d, { ...base, name: "   " }), /プロジェクト名を入力してください/);
  assert.throws(() => addProjectFull(d, { ...base, start: "2026/11/01" }), /日付は YYYY-MM-DD の形式で入力してください/);
  assert.throws(() => addProjectFull(d, { ...base, due: "" }), /日付は YYYY-MM-DD の形式で入力してください/);
  assert.throws(() => addProjectFull(d, { ...base, start: "2026-12-21" }), /開始日は期限以前にしてください/);
  assert.equal(addProjectFull(d, { ...base, start: "2026-12-20" }).projects.length, d.projects.length + 1, "同じ日は通る");
});

test("addProjectFull: throw した Error は、赤くする欄の名前（field）を持つ。開始日だけが不正なら start", () => {
  const d = load();
  const base = { name: "新規", start: "2026-11-01", due: "2026-12-20" };
  const fieldOf = (input) => { try { addProjectFull(d, input); } catch (e) { return { field: e.field, message: e.message }; } return null; };
  assert.deepEqual(fieldOf({ ...base, name: "  " }), { field: "name", message: "プロジェクト名を入力してください" });
  assert.deepEqual(fieldOf({ ...base, name: d.projects[0].name }), { field: "name", message: "同じ名前のプロジェクトがあります" });
  assert.deepEqual(fieldOf({ ...base, start: "2026/11/01" }), { field: "start", message: "日付は YYYY-MM-DD の形式で入力してください" });
  assert.deepEqual(fieldOf({ ...base, due: "" }), { field: "due", message: "日付は YYYY-MM-DD の形式で入力してください" });
  assert.deepEqual(fieldOf({ ...base, start: "2026-12-21" }), { field: "due", message: "開始日は期限以前にしてください" });
});

test("addProject は、同名でも足せる（「新しいプロジェクト」を続けて作れる）", () => {
  const a = addProject(addProject(load(), { name: "新しいプロジェクト" }, TODAY), { name: "新しいプロジェクト" }, TODAY);
  assert.equal(a.projects.filter((p) => p.name === "新しいプロジェクト").length, 2);
});

test("updateTask: group/subgroup は trim され、空は null", () => {
  const d = { tasks: [{ id: "AA-0001", projectId: "AA", title: "x", due: "2026-10-20", status: "To Do", predecessors: [], waitingOn: null }], projects: [{ id: "AA" }] };
  const n = updateTask(d, "AA-0001", { group: "  設計 ", subgroup: "   " }).tasks[0];
  assert.deepEqual([n.group, n.subgroup], ["設計", null]);
  assert.equal(updateTask(d, "AA-0001", { group: null }).tasks[0].group, null);
});

test("deleteProject: そのプロジェクトを指す会議のひも付け・規則・WBS の対応も掃除する（ID を再利用しても付け替わらない）", () => {
  const d = {
    settings: { projectRules: [{ keyword: "x", projectId: "AA" }, { keyword: "y", projectId: "AB" }], wbsMappings: { AA: { title: "t" }, AB: { title: "t" } }, wbsImports: { AA: { file: "a.xlsx", at: "2026-10-20", added: 1, updated: 0 }, AB: { file: null, at: "2026-10-20", added: 0, updated: 1 } } },
    projects: [{ id: "AA" }, { id: "AB" }], tasks: [],
    events: [{ id: "m1", projectId: "AA", projectBy: "rule" }, { id: "m2", projectId: "AA", projectBy: "manual" }, { id: "m3", projectId: "AB", projectBy: "manual" }, { id: "m4" }],
    changeLog: [],
  };
  const n = deleteProject(d, "AA");
  assert.deepEqual(n.events.map((e) => [e.projectId ?? null, e.projectBy ?? null]), [[null, null], [null, null], ["AB", "manual"], [null, null]]);
  assert.deepEqual(n.settings.projectRules, [{ keyword: "y", projectId: "AB" }]);
  assert.deepEqual(Object.keys(n.settings.wbsMappings), ["AB"]);
  assert.deepEqual(Object.keys(n.settings.wbsImports), ["AB"], "取り込み記録も消える");
  assert.equal(d.events[0].projectId, "AA", "元のデータは変わらない");
  assert.equal(deleteProject({ ...d, settings: undefined }, "AA").settings, undefined, "settings が無くても落ちない");
});

test("updateSettings: 待ち長期化・呼び名。他の設定は保つ。元のデータは変えない。勤務時間（workday）は受けない", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = load();
  d.settings = { projectRules: [{ keyword: "ベンダーX", projectId: "AA" }] };
  const n = updateSettings(d, { workday: { start: "08:30", end: "17:30" }, waitingLongDays: 3, labels: { group: " フェーズ ", subgroup: "作業" } });
  assert.deepEqual(n.settings, {
    projectRules: [{ keyword: "ベンダーX", projectId: "AA" }], waitingLongDays: 3,
    labels: { group: "フェーズ", subgroup: "作業" },
  });
  assert.deepEqual(d.settings, { projectRules: [{ keyword: "ベンダーX", projectId: "AA" }] });
  assert.deepEqual(validate(n).errors, []);
});

test("updateSettings: 不正な待ち長期化は例外", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = load();
  for (const patch of [{ waitingLongDays: 0 }, { waitingLongDays: 1.5 }, { waitingLongDays: "3" }]) assert.throws(() => updateSettings(d, patch), /待ち長期化/, JSON.stringify(patch));
});

test("updateSettings: 呼び名を空にするとそのキーが消え、両方空なら labels ごと消える", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = { ...load(), settings: { labels: { group: "フェーズ", subgroup: "作業" } } };
  const one = updateSettings(d, { labels: { group: "  " } });
  assert.deepEqual(one.settings.labels, { subgroup: "作業" });
  const both = updateSettings(one, { labels: { subgroup: "" } });
  assert.ok(!("labels" in both.settings));
});

test("updateSettings: 1 項目だけの patch は他の項目を保つ。labels がオブジェクトでないファイルでも、ゴミのキーを残さない", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = { ...load(), settings: { selfNames: ["自分"], waitingLongDays: 3 } };
  assert.deepEqual(updateSettings(d, { waitingLongDays: 5 }).settings, { selfNames: ["自分"], waitingLongDays: 5 });
  assert.deepEqual(updateSettings({ ...d, settings: { labels: "xy" } }, { labels: { group: "G" } }).settings.labels, { group: "G" });
  assert.ok(!("labels" in updateSettings({ ...d, settings: { labels: ["a"] } }, { labels: { group: "" } }).settings));
});

// ---- 休みと営業日の指定 ----
const NH = { fetchedAt: "2026-10-25", source: "u", dates: [{ date: "2026-11-03", name: "文化の日" }] };
const hol = (d) => d.settings.holidays;

test("addHoliday: 昇順・同日は置き換え・区分とメモを持つ。他の設定を保ち、検証に通る", () => {
  let d = { ...load(), settings: { waitingLongDays: 3 } };
  d = addHoliday(d, { date: "2026-11-23", kind: "祝日" });
  d = addHoliday(d, { date: "2026-10-26", kind: "有給", note: " 通院 " });
  d = addHoliday(d, { date: "2026-11-23", kind: "その他", note: "" });
  assert.deepEqual(d.settings, { waitingLongDays: 3, holidays: [{ date: "2026-10-26", kind: "有給", note: "通院" }, { date: "2026-11-23", kind: "その他" }] });
  assert.deepEqual(validate(d, { date: TODAY, time: "10:15" }).errors, []);
  assert.deepEqual(validate(d, { date: TODAY, time: "10:15" }).warnings.filter((m) => m.startsWith("settings.")), []);
});

test("addHoliday: 日付・区分が不正なら例外。配列でない壊れた既存値は空として足し、配列の中の不正な要素は消さずに残す", () => {
  const d = load();
  assert.throws(() => addHoliday(d, { date: "x", kind: "祝日" }), /日付/);
  assert.throws(() => addHoliday(d, { date: "2026-02-30", kind: "祝日" }), /日付/);
  assert.throws(() => addHoliday(d, { date: "2026-10-26", kind: "休暇" }), /区分/);
  assert.deepEqual(hol(addHoliday({ ...d, settings: { holidays: "x" } }, { date: "2026-10-26", kind: "祝日" })), [{ date: "2026-10-26", kind: "祝日" }]);
  const mixed = addHoliday({ ...d, settings: { holidays: ["2026/11/23", { date: "2026-12-01", kind: "祝日" }] } }, { date: "2026-11-03", kind: "有給" });
  assert.deepEqual(hol(mixed), [{ date: "2026-11-03", kind: "有給" }, { date: "2026-12-01", kind: "祝日" }, "2026/11/23"]);
});

test("holidayRangeDays: 期間の各日から土日と日本の祝日（取得済みのとき）を除く。不正な期間は例外", () => {
  const d = { ...load(), settings: {} };
  const r = holidayRangeDays(d, "2026-10-26", "2026-11-06"); // 月〜翌々金
  assert.equal(r.days.length, 10);
  assert.equal(r.skipped, 2);
  assert.ok(!r.days.includes("2026-10-31") && !r.days.includes("2026-11-01"));
  const withNH = holidayRangeDays({ ...d, settings: { nationalHolidays: NH } }, "2026-10-26", "2026-11-06");
  assert.equal(withNH.days.length, 9);
  assert.equal(withNH.skipped, 3);
  assert.ok(!withNH.days.includes("2026-11-03"));
  assert.deepEqual(holidayRangeDays(d, "2026-10-26", "2026-10-26"), { days: ["2026-10-26"], skipped: 0 });
  assert.throws(() => holidayRangeDays(d, "2026-11-06", "2026-10-26"), /終了/);
  assert.throws(() => holidayRangeDays(d, "2026-01-01", "2027-01-02"), /366/);
  assert.doesNotThrow(() => holidayRangeDays(d, "2026-01-01", "2027-01-01"));
  assert.throws(() => holidayRangeDays(d, "x", "2026-10-26"), /日付/);
});

test("addHolidayRange: 期間を 1 日ずつの休みにして足す。登録済みの日は区分を置き換え、重複しない。全部除外なら例外", () => {
  let d = { ...load(), settings: { nationalHolidays: NH } };
  d = addHoliday(d, { date: "2026-10-27", kind: "祝日" });
  d = addHolidayRange(d, { from: "2026-10-26", to: "2026-11-03", kind: "有給", note: "夏休み" });
  assert.deepEqual(hol(d).map((h) => h.date), ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-11-02"]);
  assert.ok(hol(d).every((h) => h.kind === "有給" && h.note === "夏休み"));
  assert.throws(() => addHolidayRange(d, { from: "2026-10-31", to: "2026-11-01", kind: "有給" }), /休みにできる日がありません/);
  assert.throws(() => addHolidayRange(d, { from: "2026-10-26", to: "2026-10-27", kind: "休暇" }), /区分/);
  assert.deepEqual(validate(d, { date: TODAY, time: "10:15" }).errors, []);
});

test("removeHoliday: 無い日は変更なし。空になったらキーを消す", () => {
  let d = addHolidayRange({ ...load(), settings: { waitingLongDays: 3 } }, { from: "2026-10-26", to: "2026-10-27", kind: "祝日" });
  assert.deepEqual(hol(removeHoliday(d, "2026-01-01")).length, 2);
  d = removeHoliday(removeHoliday(d, "2026-10-26"), "2026-10-27");
  assert.deepEqual(d.settings, { waitingLongDays: 3 });
});

test("addWorkday・removeWorkday: 営業日の指定。昇順・同日は置き換え・メモ・不正は例外・空になったらキーを消す", () => {
  let d = { ...load(), settings: { waitingLongDays: 3 } };
  d = addWorkday(d, { date: "2026-11-28", note: "休日出勤" });
  d = addWorkday(d, { date: "2026-10-31" });
  d = addWorkday(d, { date: "2026-10-31", note: "試験" });
  assert.deepEqual(d.settings.workdays, [{ date: "2026-10-31", note: "試験" }, { date: "2026-11-28", note: "休日出勤" }]);
  assert.throws(() => addWorkday(d, { date: "x" }), /日付/);
  assert.deepEqual(validate(d, { date: TODAY, time: "10:15" }).errors, []);
  d = removeWorkday(removeWorkday(d, "2026-10-31"), "2026-11-28");
  assert.deepEqual(d.settings, { waitingLongDays: 3 });
  assert.deepEqual(removeWorkday(d, "2026-01-01").settings, { waitingLongDays: 3 });
});

test("updateSettings: countWeekendsAndHolidays は true で保存、false でキーを消す。他の設定を保つ", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = { ...load(), settings: { waitingLongDays: 3, nationalHolidays: NH } };
  const on = updateSettings(d, { countWeekendsAndHolidays: true });
  assert.deepEqual(on.settings, { waitingLongDays: 3, nationalHolidays: NH, countWeekendsAndHolidays: true });
  const back = updateSettings(on, { countWeekendsAndHolidays: false });
  assert.deepEqual(back.settings, { waitingLongDays: 3, nationalHolidays: NH }, "オフに戻しても取得済みの祝日は残る");
});

test("holidayRangeDays・addHolidayRange: オンのとき期間の全日を対象にし、除外は 0。366 日以上は例外のまま", () => {
  const d = { ...load(), settings: { countWeekendsAndHolidays: true, nationalHolidays: NH } };
  const r = holidayRangeDays(d, "2026-10-30", "2026-11-03"); // 金〜火（土・日・祝日を含む）
  assert.equal(r.days.length, 5);
  assert.equal(r.skipped, 0);
  assert.throws(() => holidayRangeDays(d, "2026-01-01", "2027-01-02"), /366/);
  const added = addHolidayRange(d, { from: "2026-10-31", to: "2026-11-01", kind: "有給" });
  assert.deepEqual(hol(added).map((h) => h.date), ["2026-10-31", "2026-11-01"]);
});

test("updateTask: 前のタスクがあるタスクでも、開始日が期限より後になる更新は拒む（期限も渡したとき）（start は前のタスクがあっても有効なため）", () => {
  const d = load();
  assert.throws(() => updateTask(d, "AA-0004", { start: "2027-03-01", due: "2026-11-27" }), /開始日は期限以前/);
  assert.equal(task(updateTask(d, "AA-0004", { start: "2026-11-20" }), "AA-0004").start, "2026-11-20");
});

test("addPredecessor: 前のタスクを足しても、指定してあった開始日は変わらない", () => {
  const d = load();
  assert.equal(task(d, "AA-0005").start, "2026-10-12");
  const n = addPredecessor(d, "AA-0005", "AA-0003");
  assert.deepEqual(task(n, "AA-0005").predecessors, ["AA-0003"]);
  assert.equal(task(n, "AA-0005").start, "2026-10-12");
  assert.equal(taskStart(n, "AA-0005"), "2026-10-12");
  const m = addPredecessor(d, "AA-0004", "AA-0005"); // 開始日の指定がないタスクは、前のタスクが増えるだけ
  assert.deepEqual(task(m, "AA-0004").predecessors, ["AA-0003", "AA-0005"]);
});

// ---- moveTask: 表示順の入れ替え ----
const idsOf = (d, pid) => d.tasks.filter((t) => t.projectId === pid).map((t) => t.id);
const shownOrder = (d, pid) => groupSections(d.tasks.filter((t) => t.projectId === pid)).flatMap((s) => s.tasks.map((t) => t.id));
const place = (d, id) => [task(d, id).group, task(d, id).subgroup];

test("moveTask: 同じセクション内で、指定したタスクの前へ入れ替える。大項目・中項目は変わらない", () => {
  const n = moveTask(load(), "AA-0003", { beforeId: "AA-0002" });
  assert.deepEqual(idsOf(n, "AA"), ["AA-0001", "AA-0003", "AA-0002", "AA-0004", "AA-0005", "AA-0006", "AA-0007"]);
  assert.deepEqual(place(n, "AA-0003"), ["調達", "機器選定"]);
  ok(n);
});

/** AA-0001 を Done でなくした sample（Done のタスクは並べ替えられない） */
const loadOpen = () => { const d = load(); Object.assign(task(d, "AA-0001"), { status: "To Do", doneAt: null }); return d; };

test("moveTask: 別のセクションのタスクの前へ落とすと、そのタスクの大項目・中項目になる。セクションの順は変わらない", () => {
  const n = moveTask(loadOpen(), "AA-0001", { beforeId: "AA-0005" });
  assert.deepEqual(idsOf(n, "AA"), ["AA-0002", "AA-0003", "AA-0004", "AA-0001", "AA-0005", "AA-0006", "AA-0007"]);
  assert.deepEqual(place(n, "AA-0001"), ["構築", "切替準備"]);
  assert.deepEqual(groupSections(n.tasks.filter((t) => t.projectId === "AA")).map((s) => `${s.group}/${s.subgroup}`), ["調達/機器選定", "構築/検証環境", "構築/切替準備"]);
  ok(n);
});

test("moveTask: beforeId が null のときは、指定した大項目・中項目のセクションの末尾へ入る。空の指定は「（なし）」", () => {
  const e = moveTask(loadOpen(), "AA-0001", { beforeId: null, group: "調達", subgroup: "機器選定" });
  assert.deepEqual(idsOf(e, "AA"), ["AA-0002", "AA-0003", "AA-0001", "AA-0004", "AA-0005", "AA-0006", "AA-0007"]);
  assert.deepEqual(place(e, "AA-0001"), ["調達", "機器選定"]);
  const none = moveTask(loadOpen(), "AA-0001", { beforeId: null, group: "", subgroup: "" });
  assert.deepEqual(place(none, "AA-0001"), [null, null]);
  assert.deepEqual(idsOf(none, "AA"), ["AA-0002", "AA-0003", "AA-0004", "AA-0005", "AA-0006", "AA-0007", "AA-0001"]);
  ok(e); ok(none);
});

test("moveTask: 今の位置のままになる移動（すぐ次のタスクの前・自分の前）は、何も変えず同じデータを返す", () => {
  const d = load();
  assert.equal(moveTask(d, "AA-0002", { beforeId: "AA-0003" }), d);
  assert.equal(moveTask(d, "AA-0002", { beforeId: "AA-0002" }), d);
  assert.equal(moveTask(d, "AA-0003", { beforeId: null, group: "調達", subgroup: "機器選定" }), d);
});

test("moveTask: 不正な指定は例外（存在しない ID・別のプロジェクトのタスクの前）。元のデータは変えない", () => {
  const d = loadOpen();
  const before = JSON.stringify(d);
  assert.throws(() => moveTask(d, "ZZ-0009", { beforeId: "AA-0001" }), /ZZ-0009/);
  assert.throws(() => moveTask(d, "AA-0001", { beforeId: "ZZ-0009" }), /ZZ-0009/);
  assert.throws(() => moveTask(d, "AA-0001", { beforeId: "AB-0001" }), /別のプロジェクト/);
  moveTask(d, "AA-0001", { beforeId: "AA-0005" });
  assert.equal(JSON.stringify(d), before);
});

test("moveTask: 他のプロジェクトのタスクの配列上の位置は変えず、動かしたプロジェクトは表示順に整える", () => {
  const d = load();
  const by = new Map(d.tasks.map((t) => [t.id, t]));
  d.tasks = ["AA-0001", "AB-0001", "AA-0002", "AB-0002", "AA-0003", "AC-0001", "AA-0004", "AB-0003", "AA-0005", "AA-0006", "AB-0004", "AA-0007", "AC-0002", "AC-0003"].map((id) => by.get(id)); // AA・AB・AC が交互
  const pos = (x, pid) => x.tasks.map((t, i) => (t.projectId === pid ? i : -1)).filter((i) => i >= 0);
  const n = moveTask(d, "AA-0005", { beforeId: "AA-0002" });
  for (const pid of ["AA", "AB", "AC"]) assert.deepEqual(pos(n, pid), pos(d, pid), `${pid} の占める位置`);
  assert.deepEqual(["AB", "AC"].map((pid) => idsOf(n, pid)), ["AB", "AC"].map((pid) => idsOf(d, pid)));
  assert.deepEqual(idsOf(n, "AA"), shownOrder(n, "AA"), "配列の順 = 表示の順");
  assert.deepEqual(place(n, "AA-0005"), ["調達", "機器選定"]);
  ok(n);
});

test("moveTask: 配列の順が表示の順と違うプロジェクトも、動かしたあとは配列の順 = 表示の順になる", () => {
  const d = load();
  const by = new Map(d.tasks.map((t) => [t.id, t]));
  d.tasks = ["AA-0002", "AA-0004", "AA-0003", "AA-0001", "AA-0005", "AA-0006", "AA-0007", "AB-0001", "AB-0002", "AB-0003", "AB-0004", "AC-0001", "AC-0002", "AC-0003"].map((id) => by.get(id)); // 調達・構築・調達・設計の順
  assert.deepEqual(shownOrder(d, "AA"), ["AA-0002", "AA-0003", "AA-0004", "AA-0005", "AA-0006", "AA-0007", "AA-0001"]);
  const n = moveTask(d, "AA-0007", { beforeId: "AA-0006" });
  assert.deepEqual(idsOf(n, "AA"), ["AA-0002", "AA-0003", "AA-0004", "AA-0005", "AA-0007", "AA-0006", "AA-0001"]);
});

// ---- チェックリスト ----
const items = (d, id) => (task(d, id).checklist ?? []).map((c) => [c.id, c.text, c.done]);

test("addChecklistItem: 末尾に c1, c2… で足す。前後の空白は除き、空は例外。元のデータは変えない", () => {
  const d = load();
  const a = addChecklistItem(d, "AA-0004", "a");
  assert.deepEqual(items(a, "AA-0004"), [["c1", "a", false]]);
  assert.deepEqual(items(addChecklistItem(a, "AA-0004", "  x  "), "AA-0004"), [["c1", "a", false], ["c2", "x", false]]);
  assert.throws(() => addChecklistItem(d, "AA-0004", "  "), /項目を入力/);
  assert.equal(task(d, "AA-0004").checklist, undefined);
  ok(a);
});

test("addChecklistItem: 削除のあとに足しても、同時にある ID は重複しない", () => {
  let d = load();
  for (const t of ["a", "b", "c"]) d = addChecklistItem(d, "AA-0004", t);
  const noC1 = removeChecklistItem(d, "AA-0004", "c1");
  assert.deepEqual(items(addChecklistItem(noC1, "AA-0004", "d"), "AA-0004").map((x) => x[0]), ["c2", "c3", "c4"]);
  const noC3 = removeChecklistItem(d, "AA-0004", "c3");
  assert.equal(new Set(items(addChecklistItem(noC3, "AA-0004", "d"), "AA-0004").map((x) => x[0])).size, 3);
});

test("removeChecklistItem: 項目を外す。存在しない項目は例外", () => {
  const d = addChecklistItem(load(), "AA-0004", "a");
  assert.deepEqual(items(removeChecklistItem(d, "AA-0004", "c1"), "AA-0004"), []);
  assert.throws(() => removeChecklistItem(d, "AA-0004", "c9"), Error);
});

test("updateChecklistItem: done と text を変える。存在しない項目・空の text は例外", () => {
  const d = addChecklistItem(load(), "AA-0004", "a");
  assert.deepEqual(items(updateChecklistItem(d, "AA-0004", "c1", { done: true }), "AA-0004"), [["c1", "a", true]]);
  assert.deepEqual(items(updateChecklistItem(d, "AA-0004", "c1", { text: " b " }), "AA-0004"), [["c1", "b", false]]);
  assert.throws(() => updateChecklistItem(d, "AA-0004", "c9", { done: true }), /項目/);
  assert.throws(() => updateChecklistItem(d, "AA-0004", "c1", { text: "" }), /項目を入力/);
});

test("moveChecklistItem: beforeId の前へ。null は末尾。同じ並びなら同じ data を返す", () => {
  let d = load();
  for (const t of ["a", "b", "c"]) d = addChecklistItem(d, "AA-0004", t);
  assert.deepEqual(items(moveChecklistItem(d, "AA-0004", "c3", "c1"), "AA-0004").map((x) => x[0]), ["c3", "c1", "c2"]);
  assert.deepEqual(items(moveChecklistItem(d, "AA-0004", "c1", null), "AA-0004").map((x) => x[0]), ["c2", "c3", "c1"]);
  assert.equal(moveChecklistItem(d, "AA-0004", "c2", "c3"), d);
  assert.equal(moveChecklistItem(d, "AA-0004", "c3", null), d);
});

test("checkAllChecklist: 全項目を済みにする。newChecklist: 空を除いて c1 から採番", () => {
  let d = load();
  for (const t of ["a", "b"]) d = addChecklistItem(d, "AA-0004", t);
  assert.deepEqual(items(checkAllChecklist(d, "AA-0004"), "AA-0004").map((x) => x[2]), [true, true]);
  assert.deepEqual(newChecklist(["a", "", "b"]), [{ id: "c1", text: "a", done: false }, { id: "c2", text: "b", done: false }]);
});

// ---- コードレビューの指摘（#21 のあと） ----
test("deleteProject: そのプロジェクトを絞り込みに持つ依頼も外す（残すと検証が不明な projectId で保存を止める）", () => {
  const d = load();
  d.inbox = { watching: null, requests: [{ id: "R1", at: "2026-10-20T00:00:00Z", projectId: "AC", status: "pending", thread: [{ role: "user", at: "2026-10-20T00:00:00Z", text: "x" }], proposal: null, result: null }] };
  const del = deleteProject(d, "AC");
  assert.equal(del.inbox.requests[0].projectId, null);
  ok(del);
});

test("updateTask: すでに Done のタスクに Done を渡しても、元の完了日（doneAt）を保つ", () => {
  const d = load();
  const a = updateTask(d, "AA-0005", { status: "Done" }, "2026-10-01");
  const b = updateTask(a, "AA-0005", { status: "Done" }, TODAY);
  assert.equal(task(b, "AA-0005").doneAt, "2026-10-01");
});

test("nextProjectId: AA から、使われていない最初の 2 文字。ZZ は返さない", () => {
  const withIds = (ids) => ({ projects: ids.map((id) => ({ id })), tasks: [] });
  assert.equal(nextProjectId(withIds([])), "AA");
  assert.equal(nextProjectId(withIds(["AA"])), "AB");
  assert.equal(nextProjectId(withIds(["AA", "AB", "AC", "AD", "AE", "AF", "AG", "AH", "AI", "AJ", "AK", "AL", "AM", "AN", "AO", "AP", "AQ", "AR", "AS", "AT", "AU", "AV", "AW", "AX", "AY", "AZ"])), "BA");
  assert.equal(nextProjectId(withIds(["AA", "AC"])), "AB");
  assert.equal(nextProjectId(withIds(["A", "B"])), "AA");
  assert.equal(addProject(withIds(["XA", "XB"]), { name: "x" }, TODAY).projects.at(-1).id, "AA");
  const all = [];
  for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") for (const b of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (a + b !== "ZZ") all.push(a + b);
  assert.equal(all.length, 675);
  assert.equal(nextProjectId(withIds(all.slice(0, -1))), "ZY");
  assert.throws(() => nextProjectId(withIds(all)), /プロジェクトは 675 個までです/);
  assert.throws(() => addProject(withIds(all), { name: "x" }, TODAY), /プロジェクトは 675 個までです/);
  assert.equal(nextProjectId(withIds(all.filter((x) => x !== "XX"))), "XX");
});

test("nextTaskId: 接頭辞-4 桁。null は ZZ。タスクと変更履歴の最大番号 + 1", () => {
  const mk = (ids, log = []) => ({ tasks: ids.map((id) => ({ id })), changeLog: log });
  assert.equal(nextTaskId(mk([]), "AA"), "AA-0001");
  assert.equal(nextTaskId(mk(["AA-0007", "AA-0003"]), "AA"), "AA-0008");
  assert.equal(nextTaskId(mk([]), null), "ZZ-0001");
  assert.equal(nextTaskId(mk(["ZZ-0001"]), null), "ZZ-0002");
  assert.equal(nextTaskId(mk([], [{ taskIds: ["AA-0005"] }]), "AA"), "AA-0006");
  assert.equal(nextTaskId(mk(["P1-0011", "P11-0001", "AA-0002"]), "P1"), "P1-0012");
  assert.equal(nextTaskId(mk(["P1-0011", "P11-0001"]), "P11"), "P11-0002");
  assert.equal(nextTaskId(mk(["A1", "AA-12"]), "AA"), "AA-0001");
  assert.equal(nextTaskId(mk(["AA-9998"]), "AA"), "AA-9999");
  assert.throws(() => nextTaskId(mk(["AA-9999"]), "AA"), /タスクの番号が 9999 を超えます/);
});

const NEWTASK = { title: " 見積書の作成 ", projectId: null, start: TODAY, due: "2026-10-30" };

test("addTaskFull: プロジェクトなしの To Do のタスクを作る。作業枠は作らない", () => {
  const d = load();
  const r = addTaskFull(d, NEWTASK);
  const t = task(r.data, "ZZ-0002");
  assert.equal(r.id, "ZZ-0002");
  assert.deepEqual([t.projectId, t.title, t.start, t.due, t.status], [null, "見積書の作成", TODAY, "2026-10-30", "To Do"]);
  assert.deepEqual(t.sessions, []);
  assert.equal(d.tasks.some((x) => x.id === "ZZ-0002"), false, "元のデータは変わらない");
});

test("addTaskFull: 件名が空白だけ・プロジェクトが不明・期限が開始より前は Error", () => {
  assert.throws(() => addTaskFull(load(), { ...NEWTASK, title: "  " }), /件名を入力してください/);
  assert.throws(() => addTaskFull(load(), { ...NEWTASK, projectId: "ZZ" }), /プロジェクト ZZ がありません/);
  assert.throws(() => addTaskFull(load(), { ...NEWTASK, due: "2026-10-01" }), /期限が開始日より前/);
});

test("addTaskFull: projectId を指定すると、そのプロジェクトの採番になる", () => {
  const d = load();
  assert.equal(addTaskFull(d, NEWTASK).id, nextTaskId(d, null));
  const r2 = addTaskFull(d, { ...NEWTASK, projectId: "AA" });
  assert.equal(r2.id, nextTaskId(d, "AA"));
  assert.equal(task(r2.data, r2.id).projectId, "AA");
});

// ---- プロジェクトの付け替え ----
const lone = (projectId) => { const d = load(); d.tasks.push({ ...task(d, "AA-0005"), id: "AA-0008", projectId, group: "構築", subgroup: "切替準備", predecessors: [] }); return d; };

test("moveToProject: プロジェクトなし → AA。ID はそのまま、大項目・中項目は null、配列の末尾へ", () => {
  const d = load();
  const r = moveToProject(d, "ZZ-0001", "AA");
  assert.equal(r.tasks.at(-1).id, "ZZ-0001");
  assert.equal(r.tasks.at(-1).projectId, "AA");
  assert.equal(r.tasks.at(-1).group, null);
  assert.equal(r.tasks.at(-1).subgroup, null);
  assert.equal(r.tasks.length, d.tasks.length);
  assert.equal(task(d, "ZZ-0001").projectId, null);
});

test("moveToProject: AA → AB、AA → null（大項目・中項目は外れる）", () => {
  const d = lone("AA");
  const b = moveToProject(d, "AA-0008", "AB");
  assert.equal(task(b, "AA-0008").projectId, "AB");
  assert.equal(task(b, "AA-0008").group, null);
  const n = moveToProject(d, "AA-0008", null);
  assert.equal(task(n, "AA-0008").projectId, null);
  assert.equal(task(n, "AA-0008").subgroup, null);
  assert.equal(task(d, "AA-0008").group, "構築");
});

test("moveToProject: 前のタスクがある・次のタスクがある・不明なタスク・不明なプロジェクトは Error で、データは変わらない", () => {
  const d = load(), snap = JSON.stringify(d);
  assert.throws(() => moveToProject(d, "AA-0004", "AB"), /付け替えられません/);
  assert.throws(() => moveToProject(d, "AA-0005", "AB"), /付け替えられません/);
  assert.throws(() => moveToProject(d, "ZZ", "AB"), /ZZ がありません/);
  assert.throws(() => moveToProject(d, "ZZ-0001", "ZZ"), /プロジェクト ZZ がありません/);
  assert.equal(JSON.stringify(d), snap);
});

test("updateTask: 画面で期限を動かしても、履歴（changeLog）は増えない", async () => {
  const { updateTask } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = load();
  const n = updateTask(d, "AA-0003", { due: addDays(d.tasks.find((t) => t.id === "AA-0003").due, 3) }, TODAY);
  assert.equal(n.changeLog.length, d.changeLog.length);
});

test("removeOrphanSessions: orphanSessions だけを空にし、タスクと枠は変えない", async () => {
  const { removeOrphanSessions } = await import("../plugins/project-lens/src/core/split.js");
  const d = load();
  d.orphanSessions = [{ id: "SX1", taskId: "ZZ9", date: TODAY, start: "13:00", end: "14:00", kind: "planned" }];
  const n = removeOrphanSessions(d);
  assert.deepEqual(n.orphanSessions, []);
  assert.deepEqual(n.tasks, d.tasks);
  assert.equal(validate(n, { date: TODAY, time: "10:15" }).warnings.some((w) => w.includes("共有ファイルに無い")), false);
});

const at = (time) => ({ date: TODAY, time });

// ---- 実績を保存する（recordActual） ----
test("「実績にする」の編集（confirmTodaySession）は持たない（実績は recordActual で、予定とは別の枠として入れる）", () => {
  assert.equal("confirmTodaySession" in editMod, false);
});

test("recordActual: 実績の枠を足し、To Do は In Progress にする（statusChanged）。元のデータは変えない", () => {
  const d = load();
  const r = recordActual(d, "AA-0004", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"));
  const s = task(r.data, "AA-0004").sessions.find((x) => x.start === "09:00" && x.end === "10:00");
  assert.equal(s.kind, "actual");
  assert.deepEqual([r.taskId, r.statusChanged, r.from, task(r.data, "AA-0004").status], ["AA-0004", true, "To Do", "In Progress"]);
  assert.equal(task(d, "AA-0004").status, "To Do", "元のデータは変えない");
  ok(r.data);
});

test("recordActual: Waiting は In Progress にし、待ち先を外す（from に元の状態）", () => {
  const w = recordActual(load(), "AC-0002", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"));
  assert.deepEqual([task(w.data, "AC-0002").status, task(w.data, "AC-0002").waitingOn, w.statusChanged, w.from], ["In Progress", null, true, "Waiting"]);
});

test("recordActual: In Progress は状態を変えない（statusChanged は false）", () => {
  const d = load();
  task(d, "AA-0004").status = "In Progress";
  const r = recordActual(d, "AA-0004", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"));
  assert.deepEqual([r.statusChanged, r.from, task(r.data, "AA-0004").status], [false, "In Progress", "In Progress"]);
});

test("recordActual: Done は状態を変えない", () => {
  const d = load();
  task(d, "AA-0004").status = "Done";
  const r = recordActual(d, "AA-0004", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"), { allowDone: true }); // 内部の記録（作業中の終了）だけが、Done のタスクに書ける
  assert.deepEqual([r.statusChanged, task(r.data, "AA-0004").status], [false, "Done"]);
});

test("recordDayActual: Done のタスクにも書き、状態と doneAt を変えない（予定の枠あり・なし）", () => {
  for (const withSlot of [false, true]) {
    const d = load(), t = task(d, "AA-0004");
    t.status = "Done"; t.doneAt = "2026-10-19"; t.sessions = withSlot ? [{ id: "S77", date: TODAY, start: "09:00", end: "10:00", kind: "planned" }] : [];
    const r = recordDayActual(d, t, { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"), undefined, { allowDone: true });
    const u = task(r, "AA-0004");
    assert.deepEqual([u.status, u.doneAt], ["Done", "2026-10-19"]);
    assert.deepEqual(withSlot ? u.sessions[0].actual : u.sessions[0], withSlot ? { date: TODAY, start: "09:00", end: "10:00" } : { ...u.sessions[0], kind: "actual", date: TODAY, start: "09:00", end: "10:00" });
    assert.equal(u.sessions.length, 1);
  }
});

test("recordActual: ほかの実績と重なる・開始が今より後・存在しないタスクは Error で、データは変えない", () => {
  const d = load();
  task(d, "AA-0004").sessions.push({ id: "S43", date: TODAY, start: "10:00", end: "11:00", kind: "actual" });
  const before = JSON.stringify(d);
  assert.throws(() => recordActual(d, "AA-0005", { date: TODAY, start: "10:30", end: "11:30" }, at("12:00")), /他の実績の枠（10:00〜11:00）と重なっています/);
  assert.throws(() => recordActual(d, "AA-0005", { date: TODAY, start: "13:00", end: "14:00" }, at("10:15")), /まだ始まっていない/);
  assert.throws(() => recordActual(d, "ZZ-9999", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15")), /ZZ-9999 がありません/);
  assert.equal(JSON.stringify(d), before);
});

// ---- 予定の枠の実績（recordSlotActual） ----
const plan = (d, owner, s) => { const o = task(d, owner); o.sessions = [...(o.sessions ?? []), { kind: "planned", ...s }]; return d; };
const sessOf = (d, id) => d.tasks.flatMap((t) => t.sessions ?? []).find((s) => s.id === id);

test("recordSlotActual: To Do のタスクは In Progress になり statusChanged が true、実績の枠は予定の枠の actual に入る", () => {
  const d = plan(load(), "AA-0004", { id: "S40", date: TODAY, start: "08:00", end: "09:00" });
  const r = recordSlotActual(d, "S40", { date: TODAY, start: "08:15", end: "09:15" }, at("10:15"));
  assert.deepEqual(sessOf(r.data, "S40"), { id: "S40", date: TODAY, start: "08:00", end: "09:00", kind: "planned", actual: { date: TODAY, start: "08:15", end: "09:15" } });
  assert.deepEqual([r.taskId, r.statusChanged, r.from, task(r.data, "AA-0004").status], ["AA-0004", true, "To Do", "In Progress"]);
  assert.equal(task(d, "AA-0004").sessions.length, task(r.data, "AA-0004").sessions.length, "実績だけの枠は足さない");
  assert.equal(task(d, "AA-0004").status, "To Do", "元のデータは変えない");
  ok(r.data);
});

test("recordSlotActual: Waiting は In Progress にし、待ち先を外す（from に元の状態）", () => {
  const d = plan(load(), "AC-0002", { id: "S40", date: TODAY, start: "08:00", end: "09:00" });
  const w = recordSlotActual(d, "S40", { date: TODAY, start: "08:00", end: "09:00" }, at("10:15"));
  assert.deepEqual([task(w.data, "AC-0002").status, task(w.data, "AC-0002").waitingOn, w.statusChanged, w.from], ["In Progress", null, true, "Waiting"]);
});

test("recordSlotActual: 更新（2 回目）でも、重なりのエラーにならず、値が置き換わる", () => {
  const d = plan(load(), "AA-0004", { id: "S40", date: TODAY, start: "08:00", end: "09:00" });
  const a = recordSlotActual(d, "S40", { date: TODAY, start: "08:00", end: "09:00" }, at("10:15")).data;
  const b = recordSlotActual(a, "S40", { date: TODAY, start: "08:30", end: "09:30" }, at("10:15"));
  assert.deepEqual(sessOf(b.data, "S40").actual, { date: TODAY, start: "08:30", end: "09:30" });
  assert.deepEqual([b.statusChanged, b.from], [false, "In Progress"]);
});

test("recordSlotActual: 開始が今より後・ほかの実績と重なる・枠が無いは Error で、データは変えない", () => {
  const d = plan(load(), "AA-0004", { id: "S40", date: "2026-10-19", start: "10:00", end: "11:00" });
  const before = JSON.stringify(d);
  assert.throws(() => recordSlotActual(d, "S40", { date: TODAY, start: "11:00", end: "12:00" }, at("10:15")), /まだ始まっていない/);
  assert.throws(() => recordSlotActual(d, "S40", { date: "2026-10-19", start: "10:30", end: "11:00" }, at("10:15")), /他の実績（10:00〜11:30）と重なっています/);
  assert.throws(() => recordSlotActual(d, "SX", { date: TODAY, start: "08:00", end: "09:00" }, at("10:15")), /枠 SX がありません/);
  assert.equal(JSON.stringify(d), before);
});

test("applyStatus・bulkUpdate: Done で未来の予定の枠を解除する", () => {
  const d = plan(load(), "AA-0004", { id: "S90", date: "2026-10-22", start: "09:00", end: "10:00" });
  assert.deepEqual(task(applyStatus(d, "AA-0004", "Done", { future: ["S90"] }, TODAY), "AA-0004").sessions.map((s) => s.id), []);
  const r = bulkUpdate(d, ["AA-0004"], { kind: "status", status: "Done" }, at("10:15"));
  assert.ok(!task(r.data, "AA-0004").sessions.some((s) => s.id === "S90"));
});

test("markChased: since が今日、expected が今日 + days。待ち先は変えず、元の data は変えない", () => {
  const d = updateTask(load(), "AA-0004", { status: "Waiting", waitingOn: { party: "ベンダーZ", since: "2026-10-01", expected: "2026-10-10" } }, TODAY);
  const a = markChased(d, "AA-0004", 3, TODAY);
  assert.deepEqual(task(a, "AA-0004").waitingOn, { party: "ベンダーZ", since: TODAY, expected: "2026-10-23" });
  assert.equal(task(d, "AA-0004").waitingOn.since, "2026-10-01");
  ok(a);
});
test("markChased: Waiting 以外・待ち先が空・days が範囲外はエラー", () => {
  const d = updateTask(load(), "AA-0004", { status: "Waiting", waitingOn: { party: "ベンダーZ", since: TODAY } }, TODAY);
  assert.throws(() => markChased(d, "AA-0005", 3, TODAY), /Waiting/);
  const empty = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0004" ? { ...t, waitingOn: { party: " ", since: TODAY } } : t)) };
  assert.throws(() => markChased(empty, "AA-0004", 3, TODAY), /待ち先/);
  for (const days of [0, 31, 1.5]) assert.throws(() => markChased(d, "AA-0004", days, TODAY), /1〜30/);
});
test("markChased: Waiting で waitingOn が無いときはエラー", () => {
  const d = load();
  const w = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0004" ? { ...t, status: "Waiting", waitingOn: null } : t)) };
  assert.throws(() => markChased(w, "AA-0004", 3, TODAY), /待ち先/);
});

// ---- 今日の未確認の枠を、まとめて予定どおりの実績にする（confirmSlotsAsPlanned） ----
const BULK_IDS = ["S60", "S61", "S62", "S63", "S64"];
const bulkData = () => {
  let d = load();
  d = plan(d, "AA-0004", { id: "S60", date: TODAY, start: "07:00", end: "08:00" }); // To Do・未確認
  d = plan(d, "AA-0003", { id: "S61", date: TODAY, start: "08:00", end: "09:00" }); // Waiting・未確認
  d = plan(d, "AA-0001", { id: "S62", date: TODAY, start: "06:00", end: "07:00" }); // Done（完了済み）
  d = plan(d, "AA-0005", { id: "S63", date: TODAY, start: "11:00", end: "12:00" }); // まだ過ぎていない
  d = plan(d, "AA-0006", { id: "S64", date: TODAY, start: "05:00", end: "06:00", actual: { date: TODAY, start: "05:10", end: "06:10" } }); // すでに実績がある
  return d;
};

test("confirmSlotsAsPlanned: 未確認の作業枠だけに、予定と同じ日付・時刻の実績が付く。To Do・Waiting は In Progress になる（Waiting は待ち先が外れる）。完了済み・まだ過ぎていない・実績がすでにある枠は変えない", () => {
  const d = bulkData(), before = JSON.stringify(d);
  const r = editMod.confirmSlotsAsPlanned(d, BULK_IDS, at("10:15"));
  assert.deepEqual(sessOf(r.data, "S60").actual, { date: TODAY, start: "07:00", end: "08:00" });
  assert.deepEqual(sessOf(r.data, "S61").actual, { date: TODAY, start: "08:00", end: "09:00" });
  assert.deepEqual([task(r.data, "AA-0004").status, task(r.data, "AA-0003").status, task(r.data, "AA-0003").waitingOn], ["In Progress", "In Progress", null]);
  assert.equal(sessOf(r.data, "S62").actual, undefined, "完了済みのタスクの枠");
  assert.equal(task(r.data, "AA-0001").status, "Done");
  assert.equal(sessOf(r.data, "S63").actual, undefined, "まだ過ぎていない枠");
  assert.deepEqual(sessOf(r.data, "S64").actual, { date: TODAY, start: "05:10", end: "06:10" }, "実績がすでにある枠は、予定の時刻で上書きしない");
  assert.equal(r.count, 2);
  assert.equal(JSON.stringify(d), before, "元のデータは変えない");
  ok(r.data);
});

test("confirmSlotsAsPlanned: 最新のファイルに当て直しても、そのときに実績が入っている枠は上書きしない・無くなった枠は飛ばす", () => {
  const latest = bulkData();
  sessOf(latest, "S60").actual = { date: TODAY, start: "07:05", end: "07:50" }; // 画面を開いたあとに、ほかが先に入れた実績
  latest.tasks.find((t) => t.id === "AA-0003").sessions = []; // 枠が消えた
  const r = editMod.confirmSlotsAsPlanned(latest, ["S60", "S61"], at("10:15"));
  assert.deepEqual(sessOf(r.data, "S60").actual, { date: TODAY, start: "07:05", end: "07:50" });
  assert.equal(r.count, 0);
});

test("confirmSlotsAsPlanned: 1 件でも失敗したら、例外にして、件名を文言に入れる（データは変わらない）", () => {
  let d = load();
  d = plan(d, "AA-0004", { id: "S70", date: TODAY, start: "09:00", end: "10:00" });
  d = plan(d, "AA-0006", { id: "S71", date: TODAY, start: "09:30", end: "10:10" }); // 予定どうしが重なる不正なデータ。1 件目の実績と、2 件目の実績が重なる
  const before = JSON.stringify(d);
  assert.throws(() => editMod.confirmSlotsAsPlanned(d, ["S70", "S71"], at("10:15")), new RegExp(task(d, "AA-0006").title));
  assert.equal(JSON.stringify(d), before);
});

test("addTaskFull: 期限が空・未指定は Error（schema は task.due に日付を要る）。開始が空は許す", () => {
  assert.throws(() => addTaskFull(load(), { ...NEWTASK, due: "" }), /期限が空です/);
  assert.throws(() => addTaskFull(load(), { title: "x", projectId: null }), /期限が空です/);
  assert.equal(task(addTaskFull(load(), { ...NEWTASK, start: "" }).data, "ZZ-0002").start, null);
});

// ---- リストの一括操作（bulkUpdate） ----
const { bulkUpdate, applyStatus } = editMod;
const reasonOf = (r, id) => r.skipped.find((s) => s.id === id)?.reason;

test("bulkUpdate(status): 未完了のチェックがあるタスクは Done にならず、理由つきで skipped に入る。ほかは変わる", () => {
  const d = load(); // AA-0005 は未完了のチェックあり、AA-0004 はチェックなし
  const r = bulkUpdate(d, ["AA-0004", "AA-0005"], { kind: "status", status: "Done" }, at("10:15"));
  assert.equal(task(r.data, "AA-0004").status, "Done");
  assert.equal(task(r.data, "AA-0004").doneAt, TODAY);
  assert.equal(task(r.data, "AA-0005").status, "In Progress");
  assert.deepEqual(r.skipped.map((s) => s.id), ["AA-0005"]);
  assert.match(reasonOf(r, "AA-0005"), /未完了/);
  assert.equal(task(d, "AA-0004").status, "To Do", "元のデータは変えない");
  ok(r.data);
});

test("bulkUpdate(status): Done で未来の予定の枠が解除され、定例の次回が作られる（状態の欄と同じ処理）", () => {
  let d = plan(load(), "AA-0004", { id: "S90", date: "2026-10-22", start: "09:00", end: "10:00" });
  task(d, "AA-0006").repeat = { unit: "week" };
  const r = bulkUpdate(d, ["AA-0004", "AA-0006"], { kind: "status", status: "Done" }, at("10:15"));
  assert.deepEqual(task(r.data, "AA-0004").sessions, []);
  assert.equal(r.data.tasks.length, d.tasks.length + 1);
  assert.ok(task(r.data, "AA-0006").repeat.spawned);
  assert.deepEqual(r.skipped, []);
  ok(r.data);
});

test("bulkUpdate(status): Waiting は待ち先がないタスクを skipped にする。待ち先のあるタスクはそのまま", () => {
  const r = bulkUpdate(load(), ["AA-0004", "AA-0003"], { kind: "status", status: "Waiting" }, at("10:15"));
  assert.equal(task(r.data, "AA-0004").status, "To Do");
  assert.match(reasonOf(r, "AA-0004"), /待ち先/);
  assert.equal(task(r.data, "AA-0003").waitingOn.party, "ベンダーX");
});

test("bulkUpdate(dueShift): 選んだタスクだけ期限を動かす（前のタスクとの連鎖は動かさない）。開始より前になるタスクは skipped", () => {
  const d = load();
  const r = bulkUpdate(d, ["AA-0004", "AB-0005"], { kind: "dueShift", days: 3 }, at("10:15"));
  assert.equal(task(r.data, "AA-0004").due, addDays(task(d, "AA-0004").due, 3));
  assert.equal(task(r.data, "AA-0006").due, task(d, "AA-0006").due, "次のタスクは動かさない");
  const back = bulkUpdate(d, ["AB-0005"], { kind: "dueShift", days: -10 }, at("10:15")); // 開始 2026-10-12、期限 10-16 → 10-06
  assert.match(reasonOf(back, "AB-0005"), /開始/);
  assert.equal(back.data, d);
  ok(r.data);
});

test("bulkUpdate(dueShift): 期限が空のタスクは対象外で skipped に入る", () => {
  const d = load();
  task(d, "AA-0004").due = "";
  const r = bulkUpdate(d, ["AA-0004", "AA-0007"], { kind: "dueShift", days: 2 }, at("10:15"));
  assert.match(reasonOf(r, "AA-0004"), /期限が空/);
  assert.equal(task(r.data, "AA-0007").due, addDays(task(d, "AA-0007").due, 2));
});

test("bulkUpdate(dueTo): 選んだ日付にそろえる。日数・日付が不正なら例外", () => {
  const r = bulkUpdate(load(), ["AA-0004", "AA-0007"], { kind: "dueTo", date: "2027-03-01" }, at("10:15"));
  assert.deepEqual([task(r.data, "AA-0004").due, task(r.data, "AA-0007").due], ["2027-03-01", "2027-03-01"]);
  assert.throws(() => bulkUpdate(load(), ["AA-0004"], { kind: "dueTo", date: "2027/03/01" }, at("10:15")));
  assert.throws(() => bulkUpdate(load(), ["AA-0004"], { kind: "dueShift", days: 1.5 }, at("10:15")));
  assert.throws(() => bulkUpdate(load(), ["AA-0004"], { kind: "nope" }, at("10:15")));
});

test("bulkUpdate(project): 前のタスク・次のタスクを持つタスクは付け替えず skipped。全部が除外なら data は変わらない", () => {
  const d = load(); // AA-0005 は前のタスクなしだが、AA-0006 の前のタスク → 付け替えられない。AB-0005 は独立
  const r = bulkUpdate(d, ["AB-0005", "AA-0007"], { kind: "project", projectId: "AC" }, at("10:15"));
  assert.equal(task(r.data, "AB-0005").projectId, "AC");
  assert.equal(task(r.data, "AA-0007").projectId, "AA");
  assert.match(reasonOf(r, "AA-0007"), /前のタスク/);
  const none = bulkUpdate(d, ["AA-0007", "AA-0006"], { kind: "project", projectId: "AC" }, at("10:15"));
  assert.equal(none.data, d);
  assert.equal(none.skipped.length, 2);
  const free = bulkUpdate(d, ["AB-0005"], { kind: "project", projectId: null }, at("10:15"));
  assert.equal(task(free.data, "AB-0005").projectId, null);
  ok(r.data);
});

test("applyStatus: 状態・チェックをすべて済み・予定の枠の解除・定例の次回を 1 つにまとめた共通の処理", () => {
  let d = plan(load(), "AA-0005", { id: "S90", date: "2026-10-22", start: "09:00", end: "10:00" });
  const a = applyStatus(d, "AA-0005", "Done", { future: ["S90"], checkAll: true }, TODAY);
  assert.deepEqual([task(a, "AA-0005").status, task(a, "AA-0005").sessions.some((x) => x.id === "S90"), task(a, "AA-0005").checklist.every((c) => c.done)], ["Done", false, true]);
});

test("見直し 3: applyStatus で Done → To Do に戻すと doneAt は null、running は残る", () => {
  const d = load();
  const t = task(d, "AA-0005");
  t.status = "Done"; t.doneAt = TODAY;
  d.running = { kind: "task", taskId: "AA-0005", date: TODAY, start: "09:00" };
  const a = applyStatus(d, "AA-0005", "To Do", {}, TODAY);
  assert.equal(task(a, "AA-0005").status, "To Do");
  assert.equal(task(a, "AA-0005").doneAt, null);
  assert.deepEqual(a.running, d.running);
});

test("bulkUpdate(project): 除外の理由は通知に収まる短さ（moveToProject の長文を使わない）", () => {
  const r = bulkUpdate(load(), ["AA-0007"], { kind: "project", projectId: "AC" }, at("10:15"));
  assert.equal(reasonOf(r, "AA-0007"), "前のタスク・次のタスクがあります");
});

test("プロジェクト種別の廃止: addProject は type を書かず、updateProject は既存の type を残す", () => {
  const a = addProject(load(), { name: "新規" }, TODAY);
  assert.equal(Object.hasOwn(a.projects.at(-1), "type"), false);
  const d = load();
  d.projects[0].type = "legacy-x";
  const u = updateProject(d, d.projects[0].id, { status: "保留" });
  assert.equal(u.projects[0].type, "legacy-x");
});

// ---- moveSection: 大項目・中項目の並び替え ----
const T = (id, projectId, group, subgroup) => ({ id, projectId, group: group || null, subgroup: subgroup || null });
// AA は大項目 G1（s1・s2）・G2（s1・s2）・なし。G1 のタスクはデータの中で離れ、間に別のプロジェクトのタスクが挟まる
const secData = () => ({
  tasks: [T("a1", "AA", "G1", "s1"), T("b1", "AB"), T("a2", "AA", "G2", "s1"), T("b2", "AB"), T("a3", "AA", "G1", "s2"), T("a4", "AA", "G2", "s2"), T("b3", "AB"), T("a5", "AA")],
  projects: [{ id: "AA" }, { id: "AB" }],
});
const unitG = (group) => ({ kind: "group", group, subgroup: "" });
const unitS = (group, subgroup) => ({ kind: "subgroup", group, subgroup });

test("moveSection: 大項目ごと動かすと、配下の全中項目が動く。ほかのプロジェクトの位置は変わらない", () => {
  const d = secData();
  const n = moveSection(d, "AA", unitG("G1"), { beforeGroup: null, beforeSubgroup: null });
  assert.deepEqual(shownOrder(n, "AA"), ["a2", "a4", "a1", "a3", "a5"], "「大項目なし」の前の末尾");
  assert.deepEqual(n.tasks.map((t) => t.id).filter((i) => i.startsWith("b")), ["b1", "b2", "b3"]);
  n.tasks.forEach((t, i) => assert.equal(t.projectId, d.tasks[i].projectId), "AA・AB の位置はそのまま");
  assert.equal(d.tasks[0].id, "a1", "元のデータは変えない");
  const m = moveSection(d, "AA", unitG("G2"), { beforeGroup: "G1", beforeSubgroup: null });
  assert.deepEqual(shownOrder(m, "AA"), ["a2", "a4", "a1", "a3", "a5"]);
});

test("moveSection: 中項目は同じ大項目の中だけ動く", () => {
  const n = moveSection(secData(), "AA", unitS("G1", "s2"), { beforeGroup: "G1", beforeSubgroup: "s1" });
  assert.deepEqual(shownOrder(n, "AA"), ["a3", "a1", "a2", "a4", "a5"]);
  const e = moveSection(secData(), "AA", unitS("G2", "s1"), { beforeGroup: "G2", beforeSubgroup: null });
  assert.deepEqual(shownOrder(e, "AA"), ["a1", "a3", "a4", "a2", "a5"], "beforeSubgroup が null なら、その大項目の末尾");
});

test("moveSection: 中項目を別の大項目へは動かさない（同じ data）", () => {
  const d = secData();
  assert.equal(moveSection(d, "AA", unitS("G1", "s1"), { beforeGroup: "G2", beforeSubgroup: "s1" }), d);
});

test("moveSection: 同じ大項目のタスクがデータの中で離れていても、動かしたあとはつながる", () => {
  const n = moveSection(secData(), "AA", unitG("G2"), { beforeGroup: "G1", beforeSubgroup: null });
  const ids = n.tasks.map((t) => t.id);
  assert.deepEqual(ids, ["a2", "b1", "a4", "b2", "a1", "a3", "b3", "a5"], "AA の位置へ、新しい順に戻る");
});

test("moveSection: 今と同じ並びになる落とし先は、同じ data（===）", () => {
  const d = secData();
  assert.equal(moveSection(d, "AA", unitG("G1"), { beforeGroup: "G2", beforeSubgroup: null }), d);
  assert.equal(moveSection(d, "AA", unitG("G2"), { beforeGroup: null, beforeSubgroup: null }), d);
  assert.equal(moveSection(d, "AA", unitS("G1", "s1"), { beforeGroup: "G1", beforeSubgroup: "s2" }), d);
  assert.equal(moveSection(d, "AA", unitS("G1", "s2"), { beforeGroup: "G1", beforeSubgroup: null }), d);
});

test("moveSection: 「大項目なし」の組・知らないプロジェクトは動かさない（同じ data）", () => {
  const d = secData();
  assert.equal(moveSection(d, "AA", unitG(""), { beforeGroup: "G1", beforeSubgroup: null }), d);
  assert.equal(moveSection(d, "AA", unitS("", ""), { beforeGroup: "G1", beforeSubgroup: "s1" }), d);
  assert.equal(moveSection(d, "ZZ", unitG("G1"), { beforeGroup: null, beforeSubgroup: null }), d);
});

test("moveSection: タスクがすべて別のプロジェクトの間に挟まっていても、そのプロジェクトの位置へ戻る", () => {
  const d = { tasks: [T("b1", "AB"), T("a1", "AA", "G1", "s1"), T("b2", "AB"), T("a2", "AA", "G2", "s1"), T("b3", "AB")], projects: [{ id: "AA" }, { id: "AB" }] };
  const n = moveSection(d, "AA", unitG("G2"), { beforeGroup: "G1", beforeSubgroup: null });
  assert.deepEqual(n.tasks.map((t) => t.id), ["b1", "a2", "b2", "a1", "b3"]);
});

// ---- 完了したプロジェクトの読み取り専用（編集の関数の拒否） ----
const LOCK = (s = "完了") => `${s}したプロジェクトのタスクは編集できません。状態を戻すと編集できます`;
const PLOCK = (s = "完了") => `${s}したプロジェクトは編集できません。状態を戻すと編集できます`;
/** AB を閉じたデータ。AB-0002・ZZ-0001 にチェック、AB-0002・AB-0004 に大項目、AC-0003 は前のタスクなし、プロジェクトが不明な XX-0001 を足す */
const closedData = (status = "完了") => {
  const d = load();
  const items = () => [{ id: "c1", text: "a", done: false }, { id: "c2", text: "b", done: false }];
  task(d, "AB-0002").checklist = items();
  task(d, "ZZ-0001").checklist = items();
  task(d, "AB-0002").group = "G1";
  task(d, "AB-0004").group = "G2";
  task(d, "AC-0003").predecessors = [];
  d.tasks.push({ ...task(d, "ZZ-0001"), id: "XX-0001", projectId: "XX", sessions: [] });
  proj(d, "AB").status = status;
  return d;
};
/** fn が msg で投げ、d が変わらない */
const refused = (d, fn, msg = LOCK()) => {
  const before = JSON.stringify(d);
  assert.throws(fn, (e) => e.message === msg, msg);
  assert.equal(JSON.stringify(d), before);
};
const SLOT = { date: TODAY, start: "09:00", end: "10:00" };
const NOW20 = { date: TODAY, time: "20:00" };

test("閉じたプロジェクト: タスクを直す関数は、lockReason の文言で投げ、データを変えない。進行中・プロジェクトなし・不明なプロジェクトのタスクは通る", () => {
  const d = closedData();
  const ops = {
    updateTask: (x, id) => updateTask(x, id, { memo: "x" }, TODAY),
    addChecklistItem: (x, id) => addChecklistItem(x, id, "x"),
    updateChecklistItem: (x, id) => updateChecklistItem(x, id, "c1", { done: true }),
    removeChecklistItem: (x, id) => removeChecklistItem(x, id, "c1"),
    moveChecklistItem: (x, id) => moveChecklistItem(x, id, "c2", "c1"),
    checkAllChecklist: (x, id) => checkAllChecklist(x, id),
    deleteTask: (x, id) => deleteTask(x, id),
    recordActual: (x, id) => recordActual(x, id, SLOT, NOW20),
    applyStatus: (x, id) => applyStatus(x, id, "To Do", {}, TODAY),
  };
  for (const [name, op] of Object.entries(ops)) {
    refused(d, () => op(d, "AB-0002"), LOCK());
    for (const id of ["ZZ-0001", "XX-0001"]) assert.doesNotThrow(() => op(d, id), `${name} ${id}`);
  }
  assert.doesNotThrow(() => updateTask(d, "AC-0001", { memo: "x" }, TODAY));
});

test("閉じたプロジェクト: 催促・前のタスク・並べ替え（行と見出し）・実績（予定の枠）を拒否する。進行中は通る", () => {
  const d = closedData();
  refused(d, () => markChased(d, "AB-0003", 3, TODAY));
  assert.doesNotThrow(() => markChased(d, "AC-0002", 3, TODAY));
  refused(d, () => addPredecessor(d, "AB-0004", "AB-0005", TODAY));
  assert.doesNotThrow(() => addPredecessor(d, "AA-0007", "AA-0001", TODAY));
  refused(d, () => moveTask(d, "AB-0004", { beforeId: "AB-0002" }));
  assert.notEqual(moveTask(d, "AC-0003", { beforeId: "AC-0001" }), d);
  refused(d, () => moveSection(d, "AB", { kind: "group", group: "G2" }, { beforeGroup: "G1", beforeSubgroup: null }));
  refused(d, () => recordSlotActual(d, "S20", { date: TODAY, start: "18:00", end: "19:00" }, NOW20));
});

test("閉じたプロジェクト: 期限・開始のドラッグ（moveTaskDates）は、{ data, error } で拒否する", () => {
  const d = closedData();
  const r = moveTaskDates(d, "AB-0002", "due", 1);
  assert.equal(r.data, d);
  assert.equal(r.error, LOCK());
  assert.equal(moveTaskDates(d, "ZZ-0001", "due", 1).error, undefined);
});

test("閉じたプロジェクト: 追加（addTask・addTaskQuick・addTaskFull）は、追加先が閉じていれば拒否する", () => {
  const d = closedData();
  refused(d, () => addTask(d, { projectId: "AB", title: "x", due: "2026-11-01" }));
  refused(d, () => addTaskQuick(d, "AB", "x", TODAY));
  refused(d, () => addTaskFull(d, { title: "x", projectId: "AB", due: "2026-11-01" }));
  assert.doesNotThrow(() => addTask(d, { projectId: "AC", title: "x", due: "2026-11-01" }));
  assert.doesNotThrow(() => addTaskQuick(d, "AC", "x", TODAY));
  assert.doesNotThrow(() => addTaskFull(d, { title: "x", projectId: null, due: "2026-11-01" }));
});

test("閉じたプロジェクト: moveToProject は、元・先のどちらが閉じていても拒否する（4 方向）。開いた同士は通る", () => {
  const d = closedData();
  refused(d, () => moveToProject(d, "AB-0005", null)); // 完了 → なし
  refused(d, () => moveToProject(d, "ZZ-0001", "AB")); // なし → 完了
  refused(d, () => moveToProject(d, "AB-0005", "AC")); // 完了 → 進行中
  refused(d, () => moveToProject(d, "AC-0003", "AB")); // 進行中 → 完了
  assert.equal(task(moveToProject(d, "AC-0003", null), "AC-0003").projectId, null);
  assert.equal(task(moveToProject(d, "ZZ-0001", "AC"), "ZZ-0001").projectId, "AC");
});

test("閉じたプロジェクト: bulkUpdate は、閉じたプロジェクトのタスクを理由つきで skipped に入れ、残りを続ける", () => {
  const d = closedData();
  const r = bulkUpdate(d, ["AB-0002", "AA-0004"], { kind: "status", status: "To Do" }, NOW20);
  assert.deepEqual(r.skipped, [{ id: "AB-0002", reason: LOCK() }]);
  assert.equal(task(r.data, "AA-0004").status, "To Do");
  assert.equal(task(r.data, "AB-0002").status, "In Progress");
  const m = bulkUpdate(d, ["ZZ-0001", "AC-0003"], { kind: "project", projectId: "AB" }, NOW20);
  assert.deepEqual(m.skipped.map((s) => s.id), ["ZZ-0001", "AC-0003"]);
  assert.equal(m.data, d);
});

test("閉じたプロジェクト: confirmSlotsAsPlanned は、閉じたプロジェクトのタスクの枠を飛ばす（例外にしない）", () => {
  const d = closedData();
  const r = editMod.confirmSlotsAsPlanned(d, ["S20"], NOW20);
  assert.equal(r.count, 0);
  assert.equal(r.data, d);
});

test("閉じたプロジェクト: spawnNextRepeat は、何も作らず同じ data を返す（例外にしない）。開いていれば作る", () => {
  const d = closedData();
  task(d, "AB-0001").repeat = { unit: "week" };
  assert.equal(editMod.spawnNextRepeat(d, "AB-0001", TODAY), d);
  Object.assign(task(d, "ZZ-0001"), { status: "Done", repeat: { unit: "week" } });
  assert.equal(editMod.spawnNextRepeat(d, "ZZ-0001", TODAY).tasks.length, d.tasks.length + 1);
});

test("閉じたプロジェクト: updateProject は、状態だけのパッチなら通し、ほかのキーを含めば lockReasonOfProject で拒否する", () => {
  const d = closedData();
  assert.equal(proj(updateProject(d, "AB", { status: "進行中" }), "AB").status, "進行中");
  refused(d, () => updateProject(d, "AB", { name: "x" }), PLOCK());
  refused(d, () => updateProject(d, "AB", { status: "進行中", name: "x" }), PLOCK());
  assert.equal(proj(updateProject(d, "AC", { name: "x" }), "AC").name, "x");
});

test("閉じたプロジェクト: マイルストーン・プロジェクトの日付・削除を拒否する。進行中は通る", () => {
  const d = closedData();
  const ops = {
    addMilestone: (x, p) => addMilestone(x, p, { name: "m", date: "2026-11-01" }),
    updateMilestone: (x, p) => updateMilestone(x, p, 0, { name: "x" }),
    deleteMilestone: (x, p) => deleteMilestone(x, p, 0),
    moveMilestone: (x, p) => moveMilestone(x, p, 0, 1),
    deleteProject: (x, p) => deleteProject(x, p),
  };
  for (const [name, op] of Object.entries(ops)) {
    refused(d, () => op(d, "AB"), PLOCK());
    assert.doesNotThrow(() => op(d, "AC"), name);
  }
  const r = moveProjectDates(d, "AB", "due", 1);
  assert.equal(r.data, d);
  assert.equal(r.error, PLOCK());
  assert.equal(moveProjectDates(d, "AC", "due", 1).error, undefined);
});

// ---- moveProjectOrder: プロジェクトの並べ替え ----
test("moveProjectOrder: 1 つ上・1 つ下へ動かす。両端では変えない。タスクは変えない", () => {
  const d = load();
  const ids = (x) => x.projects.map((p) => p.id);
  assert.deepEqual(ids(d), ["AA", "AB", "AC"]);
  assert.deepEqual(ids(moveProjectOrder(d, "AB", -1)), ["AB", "AA", "AC"]);
  assert.deepEqual(ids(moveProjectOrder(d, "AB", 1)), ["AA", "AC", "AB"]);
  assert.equal(moveProjectOrder(d, "AA", -1), d, "先頭の上は変えない");
  assert.equal(moveProjectOrder(d, "AC", 1), d, "末尾の下は変えない");
  const n = moveProjectOrder(d, "AA", 1);
  assert.deepEqual(n.tasks, d.tasks, "タスクは変えない");
  assert.deepEqual(n.projects.find((p) => p.id === "AA"), d.projects[0], "プロジェクトの中身は変えない");
  assert.deepEqual(ids(d), ["AA", "AB", "AC"], "元のデータは変えない");
  ok(n);
});

test("moveProjectOrder: 完了のプロジェクトも動かせる。ないプロジェクトはエラー", () => {
  for (const st of ["完了"]) {
    const d = load();
    d.projects[1].status = st;
    const n = moveProjectOrder(d, "AB", -1);
    assert.deepEqual(n.projects.map((p) => p.id), ["AB", "AA", "AC"], st);
    assert.deepEqual(n.tasks, d.tasks, `${st}: タスクは変えない`);
  }
  assert.throws(() => moveProjectOrder(load(), "ZZ", 1), /プロジェクト ZZ がありません/);
});

// ---- moveProjectTo: プロジェクトの並べ替え（ドラッグ） ----
test("moveProjectTo: beforeId の前へ動かす。null は末尾。位置が変わらないときは同じデータ。タスクは変えない", () => {
  const d = load();
  const ids = (x) => x.projects.map((p) => p.id);
  assert.deepEqual(ids(moveProjectTo(d, "AC", { beforeId: "AB" })), ["AA", "AC", "AB"], "中ほどの前へ");
  assert.deepEqual(ids(moveProjectTo(d, "AC", { beforeId: "AA" })), ["AC", "AA", "AB"], "先頭へ");
  assert.deepEqual(ids(moveProjectTo(d, "AA", { beforeId: null })), ["AB", "AC", "AA"], "null は末尾");
  assert.deepEqual(ids(moveProjectTo(d, "AA", {})), ["AB", "AC", "AA"], "指定なしも末尾");
  assert.equal(moveProjectTo(d, "AB", { beforeId: "AC" }), d, "すぐ後ろの前 = いまの位置");
  assert.equal(moveProjectTo(d, "AB", { beforeId: "AB" }), d, "自分の前 = いまの位置");
  assert.equal(moveProjectTo(d, "AC", { beforeId: null }), d, "末尾を末尾へ");
  const n = moveProjectTo(d, "AA", { beforeId: null });
  assert.deepEqual(n.tasks, d.tasks, "タスクは変えない");
  assert.deepEqual(n.projects.find((p) => p.id === "AA"), d.projects[0], "プロジェクトの中身は変えない");
  assert.deepEqual(ids(d), ["AA", "AB", "AC"], "元のデータは変えない");
  ok(n);
});

test("moveProjectTo: 完了のプロジェクトも動かせる。ないプロジェクトはエラー", () => {
  for (const st of ["完了"]) {
    const d = load();
    d.projects[2].status = st;
    const n = moveProjectTo(d, "AC", { beforeId: "AA" });
    assert.deepEqual(n.projects.map((p) => p.id), ["AC", "AA", "AB"], st);
    assert.deepEqual(n.tasks, d.tasks, `${st}: タスクは変えない`);
  }
  assert.throws(() => moveProjectTo(load(), "ZZ", { beforeId: null }), /プロジェクト ZZ がありません/);
  assert.throws(() => moveProjectTo(load(), "AA", { beforeId: "ZZ" }), /プロジェクト ZZ がありません/);
});

test("マイルストーン: 押した時点の { name, date } を渡すと、最新のデータで位置がずれても、押したものに当たる（保存の競合での当て直し）", () => {
  const d = load();
  const target = { name: "本番切替", date: proj(d, "AA").milestones[1].date };
  const fresh = addMilestone(d, "AA", { name: "設計完了", date: "2026-01-01" }); // 他の人が、より早い日付を足した（位置が 1 つずれる）
  const names = (x) => proj(x, "AA").milestones.map((m) => m.name);
  assert.deepEqual(names(deleteMilestone(fresh, "AA", 1, target)), ["設計完了", "機器発注"], "位置 1 でなく、名前と日付で消す");
  assert.deepEqual(names(deleteMilestone(fresh, "AA", 1)), ["設計完了", "本番切替"], "expect が無ければ、これまでどおり位置（対照）");
  assert.equal(proj(moveMilestone(fresh, "AA", 1, 3, target), "AA").milestones.find((m) => m.name === "本番切替").date, addDays(target.date, 3));
  assert.equal(proj(updateMilestone(fresh, "AA", 1, { name: "新" }, target), "AA").milestones.some((m) => m.name === "新"), true);
  assert.throws(() => deleteMilestone(d, "AA", 1, { name: "本番切替", date: "1999-01-01" }), /見つかりません/);
});

// ---- allowLocked・warning・失敗（稼働タブの実績の操作） ----
const closedAA = (d) => { proj(d, "AA").status = "完了"; return d; };

test("recordActual: allowLocked で、完了したプロジェクトの To Do のタスクに足しても、throw せず、状態は To Do のまま（statusChanged: false）", () => {
  const d = closedAA(load());
  assert.throws(() => recordActual(d, "AA-0004", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15")));
  const r = recordActual(d, "AA-0004", { date: TODAY, start: "11:00", end: "12:00" }, at("12:15"), { allowLocked: true });
  assert.deepEqual([r.statusChanged, r.from, task(r.data, "AA-0004").status], [false, "To Do", "To Do"]);
  assert.equal(task(r.data, "AA-0004").sessions.length, 1);
  const s = recordSlotActual(closedAA((() => { const x = load(); task(x, "AA-0004").sessions = [{ id: "S97", date: TODAY, start: "09:00", end: "10:00", kind: "planned" }]; return x; })()), "S97", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"), { allowLocked: true });
  assert.deepEqual([s.statusChanged, task(s.data, "AA-0004").status], [false, "To Do"]);
});

test("recordActual: 完了していないプロジェクトの To Do のタスクでは、allowLocked: true でも In Progress になる", () => {
  const r = recordActual(load(), "AA-0004", { date: TODAY, start: "09:00", end: "10:00" }, at("10:15"), { allowLocked: true });
  assert.deepEqual([r.statusChanged, task(r.data, "AA-0004").status], [true, "In Progress"]);
});

test("recordActual・recordSlotActual: 会議と重なる実績は、戻り値の warning に文字列を入れる（重ならなければ無い）", () => {
  const d = load(); // m1: 10/20 09:30〜10:30（確認済み）
  const r = recordActual(d, "AA-0004", { date: TODAY, start: "10:00", end: "11:00" }, at("11:15"));
  assert.equal(typeof r.warning, "string");
  assert.equal("warning" in recordActual(d, "AA-0004", { date: TODAY, start: "11:00", end: "12:00" }, at("12:15")), false);
  task(d, "AA-0004").sessions = [{ id: "S98", date: TODAY, start: "10:00", end: "11:00", kind: "planned" }];
  assert.equal(typeof recordSlotActual(d, "S98", { date: TODAY, start: "10:00", end: "11:00" }, at("11:15")).warning, "string");
});

test("recordActual: 実績どうしが重なる・開始が今より後・終了が開始以前・23:59 を超える、のそれぞれで throw し、データは変わらない", () => {
  const d = load(), json = JSON.stringify(d);
  for (const [slot, now] of [
    [{ date: "2026-10-19", start: "10:30", end: "11:30" }, at("12:00")], // AA-0005 の実績 S2（10:00〜11:30）と重なる
    [{ date: TODAY, start: "14:00", end: "15:00" }, at("12:00")],
    [{ date: TODAY, start: "10:00", end: "10:00" }, at("12:00")],
    [{ date: TODAY, start: "23:00", end: "24:30" }, at("23:30")],
  ]) assert.throws(() => recordActual(d, "AA-0004", slot, now, { allowLocked: true }));
  assert.equal(JSON.stringify(d), json);
});

// ---- 稼働タブの実績の編集（saveWlActual・addWlActual・removeWlActual） ----
import { saveWlActual, addWlActual, removeWlActual } from "../plugins/project-lens/src/ui/edit.js";
import { moveSession } from "../plugins/project-lens/src/core/sessions.js";

const wlNow = { date: TODAY, time: "20:00" };
const D17 = "2026-10-17";
/** AA-0004 に、過去の予定の枠の実績（S91）・実績だけの枠（S93）・未来の予定の枠（S90）を持たせる。lock: "done" で Done、"closed" で完了したプロジェクト */
const wlData = (lock) => {
  const d = load();
  Object.assign(task(d, "AA-0004"), { sessions: [
    { id: "S91", date: D17, start: "10:00", end: "11:00", kind: "planned", actual: { date: D17, start: "10:00", end: "11:00" } },
    { id: "S93", date: D17, start: "15:00", end: "16:00", kind: "actual" },
    { id: "S90", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned" },
  ] });
  if (lock === "done") Object.assign(task(d, "AA-0004"), { status: "Done", doneAt: "2026-10-19" });
  if (lock === "closed") closedAA(d);
  return d;
};
const planned = (d) => JSON.stringify(task(d, "AA-0004").sessions.filter((s) => s.kind === "planned").map(({ actual, ...s }) => s));

for (const lock of ["done", "closed"]) {
  test(`saveWlActual: ${lock === "done" ? "Done のタスク" : "完了したプロジェクトのタスク"}の、予定の枠の実績と実績だけの枠を直せる。status・doneAt・予定の枠は変わらない`, () => {
    const d = wlData(lock), t0 = task(d, "AA-0004");
    const a = saveWlActual(d, "S91", { date: D17, start: "10:30", end: "11:30" }, wlNow);
    const b = saveWlActual(a.data, "S93", { date: D17, start: "16:00", end: "17:00" }, wlNow);
    const t = task(b.data, "AA-0004");
    assert.deepEqual(t.sessions.find((s) => s.id === "S91").actual, { date: D17, start: "10:30", end: "11:30" });
    assert.deepEqual(t.sessions.find((s) => s.id === "S93"), { id: "S93", date: D17, start: "16:00", end: "17:00", kind: "actual" });
    assert.deepEqual([t.status, t.doneAt], [t0.status, t0.doneAt]);
    assert.equal(planned(b.data), planned(d));
    assert.throws(() => saveWlActual(d, "S91", { date: D17, start: "10:00", end: "10:00" }, wlNow), "終了が開始以前は断る");
  });

  test(`removeWlActual: ${lock === "done" ? "Done のタスク" : "完了したプロジェクトのタスク"}で、予定の枠の実績は実績だけを消して枠を残し、実績だけの枠は枠ごと消す。status・doneAt・予定の枠は変わらない`, () => {
    const d = wlData(lock), t0 = task(d, "AA-0004");
    const r = removeWlActual(removeWlActual(d, "S91", wlNow), "S93", wlNow), t = task(r, "AA-0004");
    assert.deepEqual(t.sessions.map((s) => s.id), ["S91", "S90"]);
    assert.equal(t.sessions[0].actual, undefined);
    assert.deepEqual([t.status, t.doneAt], [t0.status, t0.doneAt]);
    assert.equal(planned(r), planned(d));
  });

  test(`addWlActual: ${lock === "done" ? "Done のタスク" : "完了したプロジェクトのタスク"}に実績だけの枠を足せる。状態は変わらず、予定の枠は変わらない。予定の枠の変更は断る`, () => {
    const d = wlData(lock), t0 = task(d, "AA-0004");
    const r = addWlActual(d, "AA-0004", { date: D17, start: "12:00", end: "13:00" }, wlNow), t = task(r.data, "AA-0004");
    assert.equal(t.sessions.filter((s) => s.kind === "actual").length, 2);
    assert.deepEqual([t.status, t.doneAt], [t0.status, t0.doneAt]);
    assert.equal(planned(r.data), planned(d));
    assert.ok(moveSession(d, "S90", { date: "2026-10-23", start: "10:00" }, wlNow).error, "allowLocked を渡さない予定の枠の変更は断る");
  });
}

test("addWlActual: 会議と重なるときは warning を返して保存する。重ならなければ warning は無い", () => {
  const d = load(); // m1: 10/20 09:30〜10:30（確認済み）
  const r = addWlActual(d, "AA-0004", { date: TODAY, start: "10:00", end: "11:00" }, wlNow);
  assert.equal(typeof r.warning, "string");
  assert.equal(task(r.data, "AA-0004").sessions.length, 1);
  assert.equal("warning" in addWlActual(d, "AA-0004", { date: TODAY, start: "11:00", end: "12:00" }, wlNow), false);
  assert.throws(() => addWlActual(d, "AA-0004", { date: TODAY, start: "21:00", end: "22:00" }, wlNow), "開始が今より後は断る");
});

test("saveWlActual: 会議と重なる直しは warning を返す", () => {
  const d = wlData();
  const r = saveWlActual(d, "S93", { date: TODAY, start: "10:00", end: "11:00" }, wlNow);
  assert.equal(typeof r.warning, "string");
});

test("removeWlActual: Done のタスクの未来の予定の枠の実績は外せず、理由で throw する。無い枠も throw", () => {
  const d = wlData("done");
  task(d, "AA-0004").sessions.find((s) => s.id === "S90").actual = { date: "2026-10-22", start: "10:00", end: "11:00" };
  assert.throws(() => removeWlActual(d, "S90", wlNow), /未来の予定の枠は外せません/);
  assert.throws(() => removeWlActual(d, "S999", wlNow), /S999/);
});

test("removeWlActual: 実時計でなく、渡した now で未来の枠を判定する", () => {
  const d = wlData("done");
  task(d, "AA-0004").sessions.find((s) => s.id === "S90").actual = { date: "2026-10-22", start: "10:00", end: "11:00" };
  assert.doesNotThrow(() => removeWlActual(d, "S90", { date: "2026-10-23", time: "12:00" }));
});

test("updateTask: Cancelled にしても doneAt は入らず、Done だった doneAt は消える。To Do に戻せる。Cancelled は Done と同じロック（メモ・状態だけ変えられる）", () => {
  const d = load();
  const id = "AA-0004";
  const c = updateTask(d, id, { status: "Cancelled" }, "2026-10-20");
  const t = c.tasks.find((x) => x.id === id);
  assert.equal(t.status, "Cancelled");
  assert.equal(t.doneAt, null);
  assert.throws(() => updateTask(c, id, { title: "x" }, "2026-10-20"), /Cancelled/);
  assert.equal(updateTask(c, id, { memo: "m" }, "2026-10-20").tasks.find((x) => x.id === id).memo, "m");
  assert.equal(updateTask(c, id, { status: "To Do" }, "2026-10-20").tasks.find((x) => x.id === id).status, "To Do");
});

test("applyStatus: Cancelled にすると、未来の予定の枠（future）を解除し、定例の次回は作らない", () => {
  const d = load();
  const id = "AA-0005";
  const t0 = d.tasks.find((x) => x.id === id);
  const d2 = updateTask(d, id, { repeat: { unit: "week" } }, "2026-10-20");
  const r = editMod.applyStatus(d2, id, "Cancelled", { future: ["S3"] }, "2026-10-20");
  assert.ok(!r.tasks.find((x) => x.id === id).sessions.some((s) => s.id === "S3"));
  assert.equal(r.tasks.length, d2.tasks.length, "次回を作らない");
  assert.ok(t0.sessions.some((s) => s.id === "S3"));
});

test("updateSettings: 予定表の除外設定の 4 項目は、カンマ区切りの文字列を配列にして保存する。空の項目は捨て、全部空ならキーを消し、他の項目を保つ", async () => {
  const { updateSettings } = await import("../plugins/project-lens/src/ui/edit.js");
  const d = { ...load(), settings: { waitingLongDays: 3, excludeTitles: ["朝会"] } };
  assert.deepEqual(updateSettings(d, { selfNames: " a, ,b ,, " }).settings.selfNames, ["a", "b"]);
  assert.deepEqual(updateSettings(d, { selfEmails: "x@y" }).settings, { waitingLongDays: 3, excludeTitles: ["朝会"], selfEmails: ["x@y"] });
  assert.ok(!("excludeTitles" in updateSettings(d, { excludeTitles: "" }).settings));
  assert.ok(!("excludeTitles" in updateSettings(d, { excludeTitles: " , ,　" }).settings), "全角空白だけの項目も空として捨てる");
  assert.deepEqual(updateSettings(d, { excludeTitles: "朝会、1on1，定例,週次" }).settings.excludeTitles, ["朝会", "1on1", "定例", "週次"], "全角の読点・コンマも区切りにする（日本語入力のまま打てるように）");
});

test("updateProject: memo を直せる。null は空文字。完了したプロジェクトでも memo だけ（と status）は通る", () => {
  const d = load();
  assert.equal(proj(updateProject(d, "AB", { memo: "連絡先: 〇〇" }), "AB").memo, "連絡先: 〇〇");
  assert.equal(proj(updateProject(d, "AB", { memo: null }), "AB").memo, "");
  ok(updateProject(d, "AB", { memo: "x" }));
  const c = load();
  proj(c, "AB").status = "完了";
  assert.equal(proj(updateProject(c, "AB", { memo: "x" }), "AB").memo, "x");
  const r = proj(updateProject(c, "AB", { memo: "x", status: "進行中" }), "AB");
  assert.equal(r.memo, "x");
  assert.equal(r.status, "進行中");
  assert.throws(() => updateProject(c, "AB", { memo: "x", name: "y" }));
});
