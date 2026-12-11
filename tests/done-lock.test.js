// Done のタスクの読み取り専用（メモ・状態・削除は除く。作業中の欄のチェックだけが例外）。編集の関数・枠の関数・作業中・取り込みの拒否を確かめる
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DONE_LOCK_REASON, editLockReason, validate } from "../plugins/project-lens/src/core/schema.js";
import { addSession, addActual, setActual, clearActual, moveSession, resizeSession, retimeSession, removeSession } from "../plugins/project-lens/src/core/sessions.js";
import {
  updateTask, moveTaskDates, markChased, addPredecessor, moveTask, moveToProject, deleteTask, applyStatus, bulkUpdate, spawnNextRepeat,
  addChecklistItem, updateChecklistItem, removeChecklistItem, moveChecklistItem, checkAllChecklist, recordActual, recordSlotActual, recordDayActual, confirmSlotsAsPlanned, saveWlActual, addWlActual, removeWlActual,
} from "../plugins/project-lens/src/ui/edit.js";
import { finishRunning, cancelRunning, runningInfo } from "../plugins/project-lens/src/ui/running.js";
import { planWbsImport } from "../plugins/project-lens/src/import/wbs.js";
import { planOps } from "../plugins/project-lens/src/ui/inboxops.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const TODAY = "2026-10-20";
const NOW = { date: TODAY, time: "20:00" };
const REASON = "Done のタスクは編集できません。状態を戻すと編集できます（メモと削除はできます）";
const task = (d, id) => d.tasks.find((t) => t.id === id);

/** AB-0002 を Done にし、チェック 2 件・大項目・前のタスク（AB-0001）・予定の枠（S5 未来・S20 今日）・実績（S4）を持たせる。AB-0003（Waiting）も Done にして待ち先を残す */
const doneData = () => {
  const d = load();
  const t = task(d, "AB-0002");
  Object.assign(t, { status: "Done", doneAt: TODAY, group: "G1", predecessors: ["AB-0001"], checklist: [{ id: "c1", text: "a", done: false }, { id: "c2", text: "b", done: true }] });
  return d;
};
const ID = "AB-0002";
const SLOT = { date: TODAY, start: "09:00", end: "10:00" };

/** fn が REASON で投げ、d が変わらない */
const refused = (d, fn) => {
  const before = JSON.stringify(d);
  assert.throws(fn, (e) => e.message === REASON, REASON);
  assert.equal(JSON.stringify(d), before);
};
/** { data, error } 形式の関数が REASON で断り、データを変えない */
const refusedR = (d, r) => {
  assert.equal(r.error, REASON);
  assert.equal(r.data, d);
};

test("editLockReason: Done のタスクは DONE_LOCK_REASON、進行中は null、閉じたプロジェクトが先", () => {
  const d = doneData();
  assert.equal(DONE_LOCK_REASON, REASON);
  assert.equal(editLockReason(d, task(d, ID)), REASON);
  assert.equal(editLockReason(d, task(d, "AB-0005")), null);
  d.projects.find((p) => p.id === "AB").status = "完了";
  assert.match(editLockReason(d, task(d, ID)), /^完了したプロジェクトのタスク/);
});

test("Done: updateTask は、メモ・状態以外のキーを含むと拒否する（件名・期限・開始・繰り返し・大項目・中項目・前のタスク・待ち先）", () => {
  const d = doneData();
  for (const patch of [{ title: "x" }, { due: "2026-12-01" }, { start: "2026-10-01" }, { repeat: { unit: "week" } }, { group: "G9" }, { subgroup: "s" }, { predecessors: [] }, { waitingOn: { party: "p" } }, { memo: "m", title: "x" }, { status: "To Do", title: "x" }]) {
    refused(d, () => updateTask(d, ID, patch, TODAY));
  }
});

test("Done: メモと状態の変更は通る（状態を戻すと、以後は編集できる）", () => {
  const d = doneData();
  assert.equal(task(updateTask(d, ID, { memo: "メモ" }, TODAY), ID).memo, "メモ");
  const back = updateTask(d, ID, { status: "In Progress" }, TODAY);
  assert.equal(task(back, ID).status, "In Progress");
  assert.equal(task(back, ID).doneAt, null);
  assert.doesNotThrow(() => updateTask(back, ID, { title: "x" }, TODAY));
  assert.equal(task(updateTask(d, ID, { status: "Waiting", waitingOn: { party: "ベンダー", since: TODAY } }, TODAY), ID).waitingOn.party, "ベンダー");
  assert.equal(task(updateTask(d, ID, { status: "Done" }, TODAY), ID).doneAt, TODAY, "Done のまま Done を選んでも元の完了日");
  assert.equal(task(updateTask(d, ID, { memo: "m", status: "To Do" }, TODAY), ID).memo, "m");
});

test("Done: 削除は通る", () => {
  const d = doneData();
  assert.equal(deleteTask(d, ID).tasks.some((t) => t.id === ID), false);
});

test("Done: チェックリストの追加・文言・済み・削除・並び替え・全部済みは、すべて拒否する", () => {
  const d = doneData();
  refused(d, () => addChecklistItem(d, ID, "x"));
  refused(d, () => updateChecklistItem(d, ID, "c1", { text: "y" }));
  refused(d, () => updateChecklistItem(d, ID, "c1", { done: true }));
  refused(d, () => removeChecklistItem(d, ID, "c1"));
  refused(d, () => moveChecklistItem(d, ID, "c2", "c1"));
  refused(d, () => checkAllChecklist(d, ID));
});

test("Done + 作業中の欄: updateChecklistItem の { running: true } は、作業中のタスクのチェックだけを通す（文言・ほかのタスク・フラグなしは拒否）", () => {
  const d = doneData();
  d.running = { kind: "task", taskId: ID, date: TODAY, start: "09:00" };
  const r = updateChecklistItem(d, ID, "c1", { done: true }, { running: true });
  assert.equal(task(r, ID).checklist[0].done, true);
  assert.equal(task(r, ID).status, "Done");
  refused(d, () => updateChecklistItem(d, ID, "c1", { done: true }, { running: false }));
  refused(d, () => updateChecklistItem(d, ID, "c1", { done: true }));
  refused(d, () => updateChecklistItem(d, ID, "c1", { text: "y" }, { running: true }));
  refused(d, () => updateChecklistItem(d, ID, "c1", { text: "y", done: true }, { running: true }));
  // 作業中のタスクでない Done のタスクは、フラグがあっても拒否（画面の状態ではなく、データの作業中も見る）
  const other = doneData();
  other.running = { kind: "task", taskId: "AB-0005", date: TODAY, start: "09:00" };
  refused(other, () => updateChecklistItem(other, ID, "c1", { done: true }, { running: true }));
  const none = doneData();
  refused(none, () => updateChecklistItem(none, ID, "c1", { done: true }, { running: true }));
});

test("Done: 催促・前のタスク・期限のドラッグ・並べ替え・付け替えは拒否する", () => {
  const d = doneData();
  refused(d, () => markChased(d, ID, 3, TODAY));
  refused(d, () => addPredecessor(d, ID, "AB-0005", TODAY));
  refusedR(d, moveTaskDates(d, ID, "due", 1));
  assert.doesNotThrow(() => moveTask(d, ID, { beforeId: "AB-0004" }), "並べ替え（見出し・順）は、Done でもできる");
  refused(d, () => moveToProject(d, "AB-0002", null));
});

test("Done: 枠の追加・実績・動かす・伸ばす・時刻の修正・実績を外す・削除は拒否する", () => {
  const d = doneData();
  refusedR(d, addSession(d, ID, { date: "2026-10-23", start: "09:00", end: "10:00" }));
  refusedR(d, addActual(d, ID, SLOT, NOW));
  refusedR(d, setActual(d, "S5", SLOT, NOW));
  refusedR(d, clearActual(d, "S4"));
  refusedR(d, moveSession(d, "S5", { date: "2026-10-23", start: "09:00" }, NOW));
  refusedR(d, resizeSession(d, "S5", "17:00", NOW));
  refused(d, () => retimeSession(d, "S5", { date: "2026-10-22", start: "13:00", end: "14:00" }, NOW));
  refused(d, () => removeSession(d, "S5"));
  refused(d, () => recordActual(d, ID, SLOT, NOW));
  refused(d, () => recordSlotActual(d, "S20", SLOT, NOW));
});

test("Done: まとめて予定どおりにする・一括操作の期限・付け替えは対象外（飛ばす）。一括操作の状態は通る", () => {
  const d = doneData();
  const c = confirmSlotsAsPlanned(d, ["S20"], { date: TODAY, time: "20:00" });
  assert.equal(c.count, 0);
  const r = bulkUpdate(d, [ID], { kind: "dueShift", days: 1 }, NOW);
  assert.deepEqual(r.skipped, [{ id: ID, reason: REASON }]);
  assert.equal(r.data, d);
  assert.deepEqual(bulkUpdate(d, [ID], { kind: "dueTo", date: "2026-12-01" }, NOW).skipped.map((s) => s.reason), [REASON]);
  assert.deepEqual(bulkUpdate(d, [ID], { kind: "project", projectId: "AC" }, NOW).skipped.length, 1);
  const s = bulkUpdate(d, [ID], { kind: "status", status: "To Do" }, NOW);
  assert.deepEqual(s.skipped, []);
  assert.equal(task(s.data, ID).status, "To Do");
});

test("Done にする流れ（applyStatus）: チェックをすべて済みに・未来の枠の解除・定例の次回は、Done にしたあとでも通る", () => {
  const d = load();
  const t = task(d, "AB-0002");
  t.checklist = [{ id: "c1", text: "a", done: false }];
  t.repeat = { unit: "week" };
  const r = applyStatus(d, "AB-0002", "Done", { future: ["S5"], checkAll: true }, TODAY);
  const x = task(r, "AB-0002");
  assert.equal(x.status, "Done");
  assert.equal(x.checklist.every((c) => c.done), true);
  assert.equal(x.sessions.some((s) => s.id === "S5"), false);
  assert.equal(x.repeat.spawned != null && r.tasks.some((y) => y.id === x.repeat.spawned), true, "次回が作られる");
  assert.equal(validate(r, { date: TODAY, time: "10:15" }).errors.length, 0);
});

test("Done: spawnNextRepeat は Done の定例のタスクに次回を作る（印を書くのは内部の処理）", () => {
  const d = doneData();
  task(d, ID).repeat = { unit: "week" };
  const r = spawnNextRepeat(d, ID, TODAY);
  assert.equal(r.tasks.length, d.tasks.length + 1);
});

test("作業中の Done のタスク: 終了は実績を書く（予定の枠の実績・実績だけの枠）。取り消すも通る", () => {
  const d = doneData();
  d.running = { kind: "task", taskId: ID, date: TODAY, start: "13:00", slotId: "S20" };
  const now = { date: TODAY, time: "14:00" };
  assert.equal(runningInfo(d, now).canFinish, true);
  const r = finishRunning(d, now, { expect: d.running });
  assert.equal(r.wrote, 1);
  assert.equal(r.data.running, undefined);
  assert.deepEqual(task(r.data, ID).sessions.find((s) => s.id === "S20").actual, { date: TODAY, start: "13:00", end: "14:00" });
  assert.equal(task(r.data, ID).status, "Done");
  const e = doneData();
  task(e, ID).sessions = task(e, ID).sessions.filter((x) => x.id !== "S20");
  e.running = { kind: "task", taskId: ID, date: TODAY, start: "13:00" };
  const r2 = finishRunning(e, now, { expect: e.running });
  assert.equal(task(r2.data, ID).sessions.filter((s) => s.kind === "actual").length, 2, "枠が無ければ実績だけの枠");
  assert.equal(cancelRunning(e, { expect: e.running }).running, undefined);
});

test("Done: 内部の記録（recordDayActual）は、作業中の終了以外からは拒否する", () => {
  const d = doneData();
  refused(d, () => recordDayActual(d, task(d, ID), SLOT, NOW, undefined));
});

test("取り込み（WBS）: Done のタスクを変える行は、理由つきで弾く。メモ・状態だけの変更は通す", () => {
  const d = load();
  const t = task(d, "AA-0001");
  t.wbsKey = t.title;
  const plan = planWbsImport(d, "AA", [{ title: t.title, due: "2026-08-30" }]);
  assert.deepEqual(plan.update, []);
  assert.deepEqual(plan.rejected.map((r) => [r.key, r.reason]), [[t.title, REASON]]);
  const ok = planWbsImport(d, "AA", [{ title: t.title, due: t.due, memo: "新メモ", status: "To Do" }]);
  assert.equal(ok.update.length, 1);
  assert.deepEqual(ok.rejected, []);
});

test("依頼（inbox）: Done のタスクの期限を動かす・プロジェクトを付ける依頼は、理由つきで断る", () => {
  const d = doneData();
  assert.throws(() => planOps(d, [{ op: "moveDue", taskId: ID, deltaDays: 3 }], { today: TODAY }), /AB-0002 は完了しているので、期限を動かせません/);
  const none = load();
  Object.assign(task(none, "ZZ-0001"), { status: "Done", doneAt: TODAY });
  assert.throws(() => planOps(none, [{ op: "setProject", taskId: "ZZ-0001", projectId: "AA", reason: "x" }], { today: TODAY }), /ZZ-0001 は完了しているので、プロジェクトを付けられません/);
});

test("Done: 稼働タブの実績の操作（saveWlActual・addWlActual・removeWlActual）は通り、status・doneAt・予定の枠は変わらない。予定の枠そのものの変更は断る", () => {
  const d = doneData(), t0 = task(d, ID);
  const planned = (x) => JSON.stringify(task(x, ID).sessions.filter((s) => s.kind === "planned").map(({ actual, ...s }) => s));
  const actual = task(d, ID).sessions.find((s) => s.kind === "actual");
  const a = addWlActual(d, ID, { date: TODAY, start: "05:00", end: "05:30" }, NOW);
  const b = saveWlActual(a.data, actual.id, { date: actual.date, start: actual.start, end: "16:15" }, NOW);
  const c = removeWlActual(b.data, actual.id, NOW);
  for (const x of [a.data, b.data, c]) {
    assert.deepEqual([task(x, ID).status, task(x, ID).doneAt], [t0.status, t0.doneAt]);
    assert.equal(planned(x), planned(d));
  }
  assert.equal(task(c, ID).sessions.some((s) => s.id === actual.id), false);
  refusedR(d, moveSession(d, task(d, ID).sessions.find((s) => s.kind === "planned").id, { date: TODAY, start: "11:00" }, NOW));
});
