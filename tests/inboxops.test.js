import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate } from "../plugins/project-lens/src/core/schema.js";
import { planOps, applyProposal, summarizeSections } from "../plugins/project-lens/src/ui/inboxops.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const TODAY = "2026-10-21";
const task = (d, id) => d.tasks.find((t) => t.id === id);
const dueRows = (p) => p.sections.find((s) => s.kind === "due")?.rows ?? [];
const rowOf = (p, id) => dueRows(p).find((r) => r.taskId === id);
const apply = (d, ops, extra = {}) => applyProposal(d, planOps(d, ops, { today: TODAY }), { reason: "ベンダーX の納期回答が遅れた", cause: "ベンダー", today: TODAY, ...extra });

test("planOps(moveDue): AA-0003 を +45 日 → AA-0003 は 11/30、次のタスク AA-0004 は前のタスクの期限と同じ日（11/30）まで動く。AA-0006 以降は動かない", () => {
  const p = planOps(load(), [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }], { today: TODAY });
  assert.deepEqual(dueRows(p).map((r) => [r.taskId, r.oldDue, r.newDue]), [["AA-0003", "2026-10-16", "2026-11-30"], ["AA-0004", "2026-11-27", "2026-11-30"]]);
  assert.match(rowOf(p, "AA-0003").reason, /\+45/);
  assert.match(rowOf(p, "AA-0004").reason, /AA-0003/);
});

test("planOps(moveDue): newDue 指定は deltaDays と同じ結果。前倒し＋compress は次のタスクも詰める", () => {
  const a = planOps(load(), [{ op: "moveDue", taskId: "AA-0003", newDue: "2026-11-30" }], { today: TODAY });
  assert.deepEqual(dueRows(a).map((r) => [r.taskId, r.newDue]), [["AA-0003", "2026-11-30"], ["AA-0004", "2026-11-30"]]);
  const c = planOps(load(), [{ op: "moveDue", taskId: "AA-0005", deltaDays: -10, compress: true }], { today: TODAY });
  assert.deepEqual(dueRows(c).map((r) => [r.taskId, r.newDue]), [["AA-0005", "2026-12-15"], ["AA-0006", "2027-01-26"], ["AA-0007", "2027-02-10"]]);
  const n = planOps(load(), [{ op: "moveDue", taskId: "AA-0005", deltaDays: -10 }], { today: TODAY });
  assert.deepEqual(dueRows(n).map((r) => r.taskId), ["AA-0005"], "compress なしは次のタスクを詰めない");
});

test("planOps(moveDue): 新しい期限が、休み（土曜・祝日）・今日より前・前のタスクの期限より前のときは、警告が出る（提案は止めない）。営業日で十分先なら出ない。土日祝を営業日に数える設定なら、休みの警告は出ない", () => {
  const warn = (d, op, today = TODAY) => planOps(d, [{ op: "moveDue", ...op }], { today }).warnings;
  assert.ok(warn(load(), { taskId: "AA-0003", deltaDays: 43 }).some((w) => /AA-0003 の新しい期限 2026-11-28 は休みの日/.test(w)), "土曜");
  const h = load(); h.settings.nationalHolidays = { dates: [{ date: "2026-11-23", name: "勤労感謝の日" }] };
  assert.ok(warn(h, { taskId: "AA-0003", newDue: "2026-11-23" }).some((w) => /2026-11-23 は休みの日/.test(w)), "祝日");
  assert.ok(warn(load(), { taskId: "AA-0003", newDue: "2026-10-20" }).some((w) => /AA-0003 の新しい期限 2026-10-20 は、今日（2026-10-21）より前/.test(w)), "過去");
  assert.ok(warn(load(), { taskId: "AA-0004", newDue: "2026-10-14" }, "2026-10-01").some((w) => /AA-0004 の新しい期限 2026-10-14 は、前のタスク AA-0003 の期限 2026-10-16 より前/.test(w)), "動かしていない前のタスクより前");
  assert.deepEqual(warn(load(), { taskId: "AA-0003", newDue: "2026-11-30" }), [], "営業日・十分先");
  const w = load(); w.settings.countWeekendsAndHolidays = true;
  assert.deepEqual(warn(w, { taskId: "AA-0003", newDue: "2026-11-28" }), [], "土日祝を営業日に数える設定");
});

test("planOps: 循環・自分自身・存在しない ID・他のプロジェクト・完了済みの moveDue・不明な op・日数なし・0 日は例外で、データは変わらない", () => {
  const d = load(); const before = JSON.stringify(d);
  const bad = [
    [{ op: "addTask", ref: "t", projectId: "AA", title: "x", due: "2026-12-10", predecessors: ["ZZ-0009"] }, /ZZ-0009/],
    [{ op: "addTask", ref: "t", projectId: "AA", title: "x", due: "2026-12-10", predecessors: ["AB-0001"] }, /プロジェクト/],
    [{ op: "moveDue", taskId: "ZZ-0009", deltaDays: 3 }, /ZZ-0009/],
    [{ op: "moveDue", taskId: "AA-0002", deltaDays: 3 }, /完了/],
    [{ op: "moveDue", taskId: "AA-0003" }, /deltaDays|newDue/],
    [{ op: "moveDue", taskId: "AA-0003", deltaDays: 0 }, /0/],
    [{ op: "deleteTask", taskId: "AA-0003" }, /deleteTask/],
  ];
  for (const [op, re] of bad) assert.throws(() => planOps(d, [op], { today: TODAY }), re, JSON.stringify(op));
  assert.equal(JSON.stringify(d), before);
});

test("planOps(addTask): ref で別の addTask を前のタスクにできる。ID が既存と重ならない。ref の重複・解決不可は例外", () => {
  const ops = [
    { op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10", group: "構築", subgroup: "検証環境", predecessors: ["AA-0004"] },
    { op: "addTask", ref: "t2", projectId: "AA", title: "切替手順書のレビュー", due: "2026-12-15", predecessors: ["t1"] },
  ];
  const d = load();
  const p = planOps(d, ops, { today: TODAY });
  assert.deepEqual(p.sections.find((s) => s.kind === "add").rows.map((r) => [r.ref, r.title, r.due]), [["t1", "疎通確認テスト", "2026-12-10"], ["t2", "切替手順書のレビュー", "2026-12-15"]]);
  const out = apply(d, ops);
  const added = out.tasks.filter((t) => !d.tasks.some((o) => o.id === t.id));
  assert.equal(new Set(out.tasks.map((t) => t.id)).size, out.tasks.length);
  assert.deepEqual(added.map((t) => t.title), ["疎通確認テスト", "切替手順書のレビュー"]);
  assert.deepEqual(added[0].predecessors, ["AA-0004"]);
  assert.deepEqual(added[1].predecessors, [added[0].id]);
  assert.deepEqual([added[0].group, added[0].subgroup, added[0].start], ["構築", "検証環境", null], "前のタスクがあるタスクは、開始日を入れない（前のタスクから決まる。入れると validate の注意が出る）");
  assert.throws(() => planOps(d, [ops[0], ops[0]], { today: TODAY }), /t1/);
  assert.throws(() => planOps(d, [{ ...ops[1], predecessors: ["zz"] }], { today: TODAY }), /zz/);
  assert.throws(() => planOps(d, [{ op: "addTask", ref: "t3", projectId: "ZZ", title: "x", due: "2026-12-10" }], { today: TODAY }), /ZZ/);
});

test("planOps: 操作の順は、addTask → 前のタスク → 期限。書く順が違っても結果が同じ", () => {
  const ops = [
    { op: "moveDue", taskId: "AA-0003", deltaDays: 45 },
    { op: "addTask", ref: "t1", projectId: "AA", title: "新規", due: "2026-12-10", predecessors: ["AA-0003"] },
  ];
  const a = apply(load(), ops), b = apply(load(), [...ops].reverse());
  assert.deepEqual(a.tasks, b.tasks);
  assert.equal(task(a, "AA-0003").due, "2026-11-30");
  assert.equal(a.tasks.find((t) => t.title === "新規").due, "2026-12-10");
});

test("planOps: 連鎖で上がった期限を、手動の前倒しで前のタスクより前にはしない（遅い方を採り、警告）", () => {
  const ops = [{ op: "addTask", ref: "t1", projectId: "AA", title: "新規", due: "2026-12-30", predecessors: ["AA-0005"] }, { op: "moveDue", taskId: "t1", deltaDays: -20 }];
  const p = planOps(load(), ops, { today: TODAY });
  assert.equal(p.sections.find((s) => s.kind === "add").rows[0].due, "2026-12-25");
  assert.ok(p.warnings.some((w) => w.includes("AA-0005")));
});

test("planOps: プロジェクト期限を超えると警告に出る", () => {
  const p = planOps(load(), [{ op: "moveDue", taskId: "AA-0007", deltaDays: 100 }], { today: TODAY });
  assert.ok(p.warnings.some((w) => w.includes("本社コアSW更改") && w.includes("2027-03-31")));
});

test("applyProposal: tasks が計画どおりになり、changeLog は moveDue ごとに 1 件＋前のタスク・登録の source: inbox が 1 件。validate が通る。元のデータは変わらない", () => {
  const d = load(); const before = JSON.stringify(d);
  const ops = [
    { op: "moveDue", taskId: "AA-0003", deltaDays: 45 },
    { op: "moveDue", taskId: "AA-0005", deltaDays: 3 },
    { op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10" },
  ];
  const out = apply(d, ops);
  assert.equal(JSON.stringify(d), before);
  assert.deepEqual([task(out, "AA-0003").due, task(out, "AA-0004").due, task(out, "AA-0005").due], ["2026-11-30", "2026-11-30", "2026-12-28"]);
  const added = out.changeLog.slice(d.changeLog.length);
  assert.equal(added.length, 3);
  assert.deepEqual(added.slice(0, 2).map((c) => [c.taskIds, c.deltaDays, c.cause, c.reason, c.source ?? null]), [
    [["AA-0003", "AA-0004"], 45, "ベンダー", "ベンダーX の納期回答が遅れた", null],
    [["AA-0005"], 3, "ベンダー", "ベンダーX の納期回答が遅れた", null],
  ]);
  assert.deepEqual([added[2].source, added[2].deltaDays, added[2].cause], ["inbox", 0, null]);
  assert.match(added[2].reason, /登録 1 件・期限の変更 3 件/);
  assert.deepEqual(validate(out, { date: TODAY, time: "10:00" }).errors, []);
});

test("applyProposal: 登録だけなら、source: inbox の 1 件だけ（日程変更の履歴に出ない）。期限だけなら inbox の記録は付かない", () => {
  const a = apply(load(), [{ op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10" }]);
  assert.deepEqual(a.changeLog.slice(load().changeLog.length).map((c) => c.source), ["inbox"]);
  const b = apply(load(), [{ op: "moveDue", taskId: "AA-0005", deltaDays: 3 }]);
  assert.deepEqual(b.changeLog.slice(load().changeLog.length).map((c) => c.source ?? null), [null]);
});

test("applyProposal: 提案のあとに対象のタスクが変わっていたら code: stale の例外で、データは変えない", () => {
  const d = load();
  const p = planOps(d, [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }], { today: TODAY });
  const changed = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0003" ? { ...t, due: "2026-10-20" } : t)) };
  const before = JSON.stringify(changed);
  assert.throws(() => applyProposal(changed, p, { reason: "r", cause: "ベンダー", today: TODAY }), (e) => e.code === "stale");
  assert.equal(JSON.stringify(changed), before);
  const noProject = { ...d, projects: d.projects.filter((x) => x.id !== "AB") };
  const pb = planOps(d, [{ op: "addTask", ref: "t", projectId: "AB", title: "x", due: "2026-12-10" }], { today: TODAY });
  assert.throws(() => applyProposal(noProject, pb, { reason: "r", cause: "社内", today: TODAY }), (e) => e.code === "stale");
});

test("applyProposal: 空の理由・不正な原因は例外", () => {
  const d = load(); const p = planOps(d, [{ op: "moveDue", taskId: "AA-0005", deltaDays: 3 }], { today: TODAY });
  assert.throws(() => applyProposal(d, p, { reason: "  ", cause: "ベンダー", today: TODAY }), /理由/);
  assert.throws(() => applyProposal(d, p, { reason: "r", cause: "不明", today: TODAY }), /原因/);
});

test("summarizeSections: 登録・期限の変更の件数", () => {
  const sections = [
    { kind: "add", rows: [{ ref: "a" }, { ref: "b" }] },
    { kind: "due", rows: [{ taskId: "AA-0003" }, { taskId: "AA-0004" }, { taskId: "AA-0005" }] },
  ];
  assert.equal(summarizeSections(sections), "登録 2 件・期限の変更 3 件");
  assert.equal(summarizeSections([]), "登録 0 件・期限の変更 0 件");
});

test("applyProposal: 提案の表にない次のタスクが動いてしまうほど、データが変わっていたら stale（触らなかったタスクが変わった場合）", () => {
  const d = load();
  const p = planOps(d, [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }], { today: TODAY });
  assert.deepEqual(dueRows(p).map((r) => r.taskId), ["AA-0003", "AA-0004"]);
  // 提案のあとに、AA-0005 が「前のタスク AA-0003・期限 11/05」に変わった（提案の表には入っていないが、承認すると AA-0005 が 11/30 に動いてしまう）
  const changed = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0005" ? { ...t, predecessors: ["AA-0003"], due: "2026-11-05", start: null } : t)) };
  const before = JSON.stringify(changed);
  assert.throws(() => applyProposal(changed, p, { reason: "r", cause: "ベンダー", today: TODAY }), (e) => e.code === "stale");
  assert.equal(JSON.stringify(changed), before);
});

test("applyProposal: 提案した日と承認した日が違っても（登録する開始日の既定が変わるだけなら）stale にならない", () => {
  const d = load();
  const ops = [{ op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10" }];
  const p = planOps(d, ops, { today: "2026-10-21" });
  assert.doesNotThrow(() => applyProposal(d, p, { reason: "r", cause: "社内", today: "2026-10-22" }));
});

test("planOps(addTask): 前のタスクがなければ開始日は今日（期限が今日より前なら null）、start を書けばそのとおり。登録しても validate の注意が増えない", () => {
  const d = load();
  const ops = [
    { op: "addTask", ref: "a", projectId: "AA", title: "前のタスクなし", due: "2026-12-10" },
    { op: "addTask", ref: "b", projectId: "AA", title: "過去の期限", due: "2026-10-01" },
    { op: "addTask", ref: "c", projectId: "AA", title: "開始を指定", due: "2026-12-10", start: "2026-11-01" },
    { op: "addTask", ref: "e", projectId: "AA", title: "前のタスクあり", due: "2026-12-10", predecessors: ["AA-0004"] },
  ];
  const out = apply(d, ops);
  const by = (title) => out.tasks.find((t) => t.title === title);
  assert.deepEqual(["前のタスクなし", "過去の期限", "開始を指定", "前のタスクあり"].map((t) => by(t).start), [TODAY, null, "2026-11-01", null]);
  const warn = (x) => validate(x, { date: TODAY, time: "10:00" }).warnings;
  assert.deepEqual(warn(out).filter((w) => !warn(d).includes(w)), [], "登録で、新しい注意が増えない");
});

// ---- addTask の businessDays（営業日から期限を計算する） ----
const addRows = (p) => p.sections.find((s) => s.kind === "add").rows;
const addOp = (ref, extra) => ({ op: "addTask", ref, projectId: "AA", title: `タスク ${ref}`, ...extra });

test("planOps(addTask businessDays): 前のタスクの期限 + 営業日。前のタスクなしは今日 + 営業日。表の行に businessDays と期限が出る", () => {
  const withPred = planOps(load(), [addOp("t1", { businessDays: 10, predecessors: ["AA-0004"] })], { today: TODAY });
  assert.deepEqual([addRows(withPred)[0].due, addRows(withPred)[0].businessDays], ["2026-12-11", 10]);
  const alone = planOps(load(), [addOp("t1", { businessDays: 10 })], { today: TODAY });
  assert.equal(addRows(alone)[0].due, "2026-11-04");
});

test("planOps(addTask businessDays): 前のタスクがすべて Done なら今日 + 営業日（期限が過去にならない）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0004").status = "Done";
  const p = planOps(d, [addOp("t1", { businessDays: 7, predecessors: ["AA-0004"] })], { today: TODAY });
  assert.equal(addRows(p)[0].due, "2026-10-30");
});

test("planOps(addTask businessDays): ops の書く順が逆でも、ref の前のタスクから順に連鎖する", () => {
  const p = planOps(load(), [addOp("t2", { businessDays: 5, predecessors: ["t1"] }), addOp("t1", { businessDays: 3, predecessors: ["AA-0004"] })], { today: TODAY });
  const due = Object.fromEntries(addRows(p).map((r) => [r.ref, r.due]));
  assert.deepEqual(due, { t1: "2026-12-02", t2: "2026-12-09" });
});

test("planOps(addTask businessDays): due と businessDays の両方・どちらも無い・負・小数・循環する ref は例外", () => {
  const bad = (op) => assert.throws(() => planOps(load(), [op], { today: TODAY }));
  bad(addOp("t1", { businessDays: 3, due: "2026-12-10" }));
  bad(addOp("t1", {}));
  bad(addOp("t1", { businessDays: -1 }));
  bad(addOp("t1", { businessDays: 1.5 }));
  assert.throws(() => planOps(load(), [addOp("a", { businessDays: 1, predecessors: ["b"] }), addOp("b", { businessDays: 1, predecessors: ["a"] })], { today: TODAY }));
});

test("planOps(addTask businessDays): 提案の ops は businessDays を due に固定する。翌日以降に承認しても stale にならない", () => {
  const d = load();
  const plan = planOps(d, [addOp("t1", { businessDays: 10, predecessors: ["AA-0004"] })], { today: TODAY });
  assert.equal(plan.ops[0].due, "2026-12-11");
  assert.ok(!("businessDays" in plan.ops[0]));
  const out = applyProposal(d, plan, { reason: "x", cause: "その他", today: "2026-10-22" });
  assert.equal(out.tasks.at(-1).due, "2026-12-11");
  assert.deepEqual(validate(out).errors, []);
});

test("planOps(addTask businessDays): 前のタスクの期限が引き上げられて営業日が吸収されたときは、注意に出す（表の日数と実際の期限が食い違うため）", () => {
  const p = planOps(load(), [addOp("t1", { due: "2026-10-21", predecessors: ["AA-0007"] }), addOp("t2", { businessDays: 5, predecessors: ["t1"] })], { today: TODAY });
  assert.ok(p.warnings.some((w) => w.includes("t2") && w.includes("営業日")), p.warnings.join(" / "));
  const ok = planOps(load(), [addOp("t1", { businessDays: 10, predecessors: ["AA-0004"] })], { today: TODAY });
  assert.ok(!ok.warnings.some((w) => w.includes("営業日")));
});

test("planOps(addTask businessDays): 前のタスクなしでも、提案の翌日以降に承認して stale にならず、提案の期限のまま登録される", () => {
  const d = load();
  const plan = planOps(d, [addOp("t1", { businessDays: 10 })], { today: TODAY });
  const out = applyProposal(d, plan, { reason: "x", cause: "その他", today: "2026-10-25" });
  assert.equal(out.tasks.at(-1).due, "2026-11-04");
});

test("planOps(addTask businessDays): 手動の休み・日本の祝日を飛ばし、営業日の指定の土曜は数える。キー days は受け付けず例外", () => {
  const due = (settings) => { const d = load(); d.settings = { ...(d.settings ?? {}), ...settings }; return addRows(planOps(d, [addOp("t1", { businessDays: 1, predecessors: ["AA-0004"] })], { today: TODAY }))[0].due; };
  assert.equal(due({}), "2026-11-30"); // AA-0004 の期限（金 11/27）の次の営業日
  assert.equal(due({ holidays: [{ date: "2026-11-30", kind: "有給" }] }), "2026-12-01");
  assert.equal(due({ nationalHolidays: { fetchedAt: "2026-10-25", source: "u", dates: [{ date: "2026-11-30", name: "x" }] } }), "2026-12-01");
  assert.equal(due({ workdays: [{ date: "2026-11-28" }] }), "2026-11-28", "土曜を営業日に指定");
  assert.equal(due({ holidays: [{ date: "2026-11-30", kind: "祝日" }], workdays: [{ date: "2026-11-30" }] }), "2026-11-30", "営業日の指定が勝つ");
  assert.throws(() => planOps(load(), [addOp("t1", { days: 3 })], { today: TODAY }), /businessDays/);
});

test("planOps(addTask): 廃止した days は、due と一緒でも例外（businessDays に変わった）", () => {
  assert.throws(() => planOps(load(), [addOp("t1", { due: "2026-12-10", days: 3 })], { today: TODAY }), /businessDays/);
});

test("planOps(addTask): days を書いたときの例外は、businessDays で指定する旨を伝える（変わったという言い方をしない）", () => {
  assert.throws(() => planOps(load(), [addOp("t1", { due: "2026-12-10", days: 3 })], { today: TODAY }), /days は使えません.*businessDays/);
});

// ---- moveDue と businessDays の addTask の併用はエラー ----
test("planOps: moveDue と businessDays 指定の addTask を同じ依頼に書くと例外（データは変えない）。ほかの組み合わせは通る", () => {
  const d = load();
  const before = JSON.stringify(d);
  const move = { op: "moveDue", taskId: "AA-0004", deltaDays: 10 };
  assert.throws(() => planOps(d, [move, addOp("t1", { businessDays: 3, predecessors: ["AA-0004"] })], { today: TODAY }), /moveDue.*businessDays/);
  assert.throws(() => planOps(d, [addOp("t1", { businessDays: 3 }), move], { today: TODAY }), /moveDue.*businessDays/, "書く順が逆でも");
  assert.throws(() => planOps(d, [move, addOp("t1", { businessDays: 3 }), addOp("t2", { due: "2026-12-30" })], { today: TODAY }), /moveDue.*businessDays/);
  assert.equal(JSON.stringify(d), before);
  assert.doesNotThrow(() => planOps(d, [move, addOp("t1", { due: "2026-12-30", predecessors: ["AA-0004"] })], { today: TODAY }), "moveDue と due 指定の addTask");
  assert.doesNotThrow(() => planOps(d, [addOp("t1", { businessDays: 3, predecessors: ["AA-0004"] })], { today: TODAY }), "businessDays の addTask だけ");
  assert.doesNotThrow(() => planOps(d, [move], { today: TODAY }), "moveDue だけ");
});

test("planOps: moveDue があっても、addTask 自体の誤り（due と businessDays の両方）は、その誤りのまま知らせる", () => {
  const ops = [{ op: "moveDue", taskId: "AA-0004", deltaDays: 10 }, addOp("t1", { due: "2026-12-30", businessDays: 3 })];
  assert.throws(() => planOps(load(), ops, { today: TODAY }), /due か businessDays のどちらか一方/);
});

test("planOps(addTask businessDays): 土日祝を営業日に数える設定がオンなら、土日を飛ばさない。手動の休みは飛ばす", () => {
  const on = (extra = {}) => { const d = load(); d.settings = { ...d.settings, countWeekendsAndHolidays: true, ...extra }; return d; };
  const alone = planOps(on(), [addOp("t1", { businessDays: 10 })], { today: TODAY });
  assert.equal(addRows(alone)[0].due, "2026-10-31", "今日 + 10 暦日（オフなら 2026-11-04）");
  const hol = planOps(on({ holidays: [{ date: "2026-10-23", kind: "有給" }] }), [addOp("t1", { businessDays: 10 })], { today: TODAY });
  assert.equal(addRows(hol)[0].due, "2026-11-01", "手動の休みを 1 日飛ばす");
});

test("planOps(moveDue): 画面で指定した開始日より前へ期限を動かすときは、開始日を外して提案の注意に出す（失敗しない）", () => {
  const d = load();
  task(d, "AA-0006").start = "2026-12-26"; // 画面の左端のドラッグで指定した開始日（AA-0006 の期限は 2027-02-05）
  const p = planOps(d, [{ op: "moveDue", taskId: "AA-0006", deltaDays: -50 }], { today: TODAY });
  assert.ok(p.warnings.some((m) => m.includes("AA-0006") && m.includes("2026-12-26") && m.includes("外します")), p.warnings.join("/"));
  const a = apply(d, [{ op: "moveDue", taskId: "AA-0006", deltaDays: -50 }]);
  assert.equal(task(a, "AA-0006").start ?? null, null);
  assert.equal(task(a, "AA-0006").due, "2026-12-17");
  const b = apply(d, [{ op: "moveDue", taskId: "AA-0006", deltaDays: -5 }]); // 開始日より後の期限なら、開始日はそのまま
  assert.equal(task(b, "AA-0006").start, "2026-12-26");
});

test("planOps・applyProposal: addTask・moveDue 以外の操作は、画面で行うよう伝える例外（データは変わらない）", () => {
  const d = load(); const before = JSON.stringify(d);
  const ops = [{ op: "setStatus", taskId: "AA-0003", status: "Done" }];
  assert.throws(() => planOps(d, ops, { today: TODAY }), /この操作は依頼では受けられません: setStatus（画面で行ってください）/);
  const stored = { ops, sections: [] };
  assert.throws(() => applyProposal(d, stored, { reason: "r", cause: "その他", today: TODAY }), /画面で行ってください/);
  assert.equal(JSON.stringify(d), before);
});

test("planOps・applyProposal: 前のタスクの期限に合わせて引き上げられた次のタスクも、変更履歴の taskIds に載る（表に出た期限変更が、履歴に残る）", () => {
  const T = (id, due, preds = []) => ({ id, projectId: "AA", title: id, due, start: null, status: "To Do", memo: "", predecessors: preds, waitingOn: null, doneAt: null, checklist: [], sessions: [] });
  const d = { version: 1, settings: { workday: { start: "09:00", end: "18:00" }, projectRules: [] }, projects: [{ id: "AA", name: "A", status: "進行中", start: "2026-01-01", due: "2026-12-31", milestones: [] }], tasks: [T("AA-0016", "2026-10-30"), T("AA-0020", "2026-11-05", ["AA-0016"]), T("AA-0021", "2026-11-01", ["AA-0020"])], events: [], changeLog: [] };
  const ops = [{ op: "moveDue", taskId: "AA-0016", deltaDays: 3 }, { op: "moveDue", taskId: "AA-0020", deltaDays: -4 }];
  const plan = planOps(d, ops, { today: "2026-10-20" });
  const shown = plan.sections.find((s) => s.kind === "due").rows.map((r) => r.taskId).sort();
  const out = applyProposal(d, { ops: plan.ops, sections: plan.sections }, { reason: "x", cause: "その他", today: "2026-10-20" });
  const logged = new Set(out.changeLog.flatMap((c) => c.taskIds));
  assert.deepEqual(shown, ["AA-0016", "AA-0020", "AA-0021"]);
  assert.deepEqual(shown.filter((id) => !logged.has(id)), [], "表に出たタスクは、すべて履歴に載る");
});

test("planOps: プロジェクト期限の超過の警告は、後ろへ動かすときだけ。前倒しは、まだ超えていても出さない", () => {
  const T = (id, due) => ({ id, projectId: "AA", title: id, due, start: null, status: "To Do", memo: "", predecessors: [], waitingOn: null, doneAt: null, checklist: [], sessions: [] });
  const d = { version: 1, settings: { workday: { start: "09:00", end: "18:00" }, projectRules: [] }, projects: [{ id: "AA", name: "A", status: "進行中", start: "2026-01-01", due: "2026-11-10", milestones: [] }], tasks: [T("AA-0024", "2026-11-20")], events: [], changeLog: [] };
  const warn = (delta) => planOps(d, [{ op: "moveDue", taskId: "AA-0024", deltaDays: delta }], { today: "2026-10-20" }).warnings.filter((w) => /を超えます/.test(w));
  assert.deepEqual(warn(-1), [], "前倒し（まだ超えている）");
  assert.equal(warn(1).length, 1, "後ろへ動かす");
});

test("planOps(moveDue): プロジェクトなしのタスクがあっても例外にならず、そのタスクは対象にならない", () => {
  const d = load();
  d.tasks.push({ id: "ZZ-0009", projectId: null, title: "突発", due: "2026-10-22", status: "To Do", sessions: [] });
  const p = planOps(d, [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }], { today: TODAY });
  assert.deepEqual(dueRows(p).map((r) => r.taskId), ["AA-0003", "AA-0004"]);
  const out = apply(d, [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }]);
  assert.equal(task(out, "ZZ-0009").due, "2026-10-22");
  assert.equal(validate(out).errors.length, 0);
});

import { approveEdit } from "../plugins/project-lens/src/ui/inboxops.js";
import { submitRequest, claimRequest, setProposal, getRequest } from "../plugins/project-lens/src/core/inbox.js";

const proposed = (d, ops) => {
  const t = "2026-10-21T00:00:00.000Z";
  let x = claimRequest(submitRequest(d, { text: "AA-0003 を 45 日延ばして", now: t }), "R1", t);
  return setProposal(x, "R1", { ...planOps(d, ops, { today: TODAY }), summary: "提案" }, t);
};
const ARG = { reason: "納期回答が遅れた", cause: "ベンダー", today: TODAY, now: "2026-10-21T00:01:00.000Z" };

test("approveEdit: proposed の依頼を適用して applied にする（by: html）。元のデータは変えない", () => {
  const d = proposed(load(), [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }]);
  const out = approveEdit(d, "R1", ARG);
  assert.equal(task(out, "AA-0003").due, "2026-11-30");
  assert.deepEqual([getRequest(out, "R1").status, getRequest(out, "R1").result.by], ["applied", "html"]);
  assert.equal(task(d, "AA-0003").due, "2026-10-16");
});

test("approveEdit: 提案のあとに対象のタスクが変わっていたら、適用せず failed にする（例外にしない）", () => {
  const d = proposed(load(), [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }]);
  const changed = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0003" ? { ...t, due: "2026-10-20" } : t)) };
  const out = approveEdit(changed, "R1", ARG);
  assert.equal(getRequest(out, "R1").status, "failed");
  assert.equal(task(out, "AA-0003").due, "2026-10-20", "データは変えない");
});

test("approveEdit: proposed でない（すでに処理された・ない）依頼は例外", () => {
  const d = proposed(load(), [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }]);
  const done = approveEdit(d, "R1", ARG);
  assert.throws(() => approveEdit(done, "R1", ARG), /すでに処理されています/);
  assert.throws(() => approveEdit(d, "R9", ARG), /すでに処理されています/);
});

// ---- setProject（プロジェクトなしで追加したタスクに、プロジェクトの候補を付ける） ----
import { pickCandidate } from "../plugins/project-lens/src/ui/inboxops.js";

const SP = (projectId, reason = "理由") => ({ op: "setProject", taskId: "ZZ-0001", projectId, reason });
const projRows = (p) => p.sections.find((s) => s.kind === "project")?.rows ?? [];

test("planOps(setProject): 候補（1〜3 件）を表の行にする（件名・プロジェクト・理由）。データは変えない", () => {
  const d = load(); const before = JSON.stringify(d);
  const p = planOps(d, [SP("AC", "VPN の問い合わせ"), SP("AB")], { today: TODAY });
  assert.deepEqual(projRows(p).map((r) => [r.taskId, r.title, r.projectId, r.reason]), [["ZZ-0001", "問い合わせ対応", "AC", "VPN の問い合わせ"], ["ZZ-0001", "問い合わせ対応", "AB", "理由"]]);
  assert.equal(JSON.stringify(d), before);
});

test("applyProposal(setProject): 承認すると、そのタスクの projectId が変わる（承認前は変わらない）。validate が通る", () => {
  const d = load();
  const p = planOps(d, [SP("AC")], { today: TODAY });
  assert.equal(task(d, "ZZ-0001").projectId, null, "承認前は変わらない");
  const out = applyProposal(d, p, { reason: "候補", cause: "その他", today: TODAY });
  assert.equal(task(out, "ZZ-0001").projectId, "AC");
  assert.deepEqual(validate(out).errors, []);
});

test("pickCandidate・applyProposal(setProject): 候補が複数なら、選んだ 1 件だけを当てる。選ばずに当てると例外", () => {
  const d = load();
  const p = planOps(d, [SP("AC"), SP("AB")], { today: TODAY });
  assert.throws(() => applyProposal(d, p, { reason: "候補", cause: "その他", today: TODAY }), /候補を 1 つ選んで/);
  const out = applyProposal(d, pickCandidate(p, 1), { reason: "候補", cause: "その他", today: TODAY });
  assert.equal(task(out, "ZZ-0001").projectId, "AB");
  assert.throws(() => pickCandidate(p, 2), /候補/);
  assert.equal(pickCandidate(planOps(d, [SP("AC")], { today: TODAY })).ops.length, 1, "1 件なら選ばなくてよい");
});

test("applyProposal(setProject): 提案のあとにタスクが削除・完了・手動でプロジェクト付与されていたら stale で、データは変えない", () => {
  const p = planOps(load(), [SP("AC")], { today: TODAY });
  const mod = (fn) => { const d = load(); d.tasks = fn(d.tasks); return d; };
  for (const [label, d] of [
    ["削除", mod((ts) => ts.filter((t) => t.id !== "ZZ-0001"))],
    ["完了", mod((ts) => ts.map((t) => (t.id === "ZZ-0001" ? { ...t, status: "Done", doneAt: "2026-10-21" } : t)))],
    ["手動付与", mod((ts) => ts.map((t) => (t.id === "ZZ-0001" ? { ...t, projectId: "AB" } : t)))],
  ]) {
    const before = JSON.stringify(d);
    assert.throws(() => applyProposal(d, p, { reason: "候補", cause: "その他", today: TODAY }), (e) => e.code === "stale", label);
    assert.equal(JSON.stringify(d), before, label);
  }
});

test("planOps(setProject): ほかの操作との混在・別のタスク・4 件以上・重複・不明なプロジェクト・プロジェクトありのタスク・前のタスクを持つタスクは例外", () => {
  const plan = (ops, d = load()) => () => planOps(d, ops, { today: TODAY });
  assert.throws(plan([SP("AC"), { op: "moveDue", taskId: "AA-0003", deltaDays: 1 }]), /ほかの操作/);
  assert.throws(plan([SP("AC"), { ...SP("AB"), taskId: "AA-0003" }]), /1 つのタスク/);
  const d4 = load(); d4.projects.push({ ...d4.projects[0], id: "AD", name: "4 つ目" });
  assert.throws(plan([SP("AA"), SP("AB"), SP("AC"), SP("AD")], d4), /3 件まで/);
  assert.throws(plan([SP("AC"), SP("AC")]), /重複/);
  assert.throws(plan([SP("XX")]), /プロジェクト XX がありません/);
  assert.throws(plan([{ ...SP("AC"), taskId: "AA-0003" }]), /すでにプロジェクト/);
  const dp = load(); dp.tasks.push({ ...task(dp, "ZZ-0001"), id: "ZZ-0002", predecessors: ["ZZ-0001"] });
  assert.throws(plan([SP("AC")], dp), /付け替えられません/);
});

test("validate: 保存済みの提案の ops に setProject があっても通る（OP_KINDS）。addTask・moveDue だけの古い提案も通る", () => {
  const d = load();
  const p = planOps(d, [SP("AC")], { today: TODAY });
  const req = (ops) => ({ id: "R1", at: "2026-10-21T00:00:00.000Z", projectId: null, status: "proposed", thread: [{ role: "user", at: "2026-10-21T00:00:00.000Z", text: "x" }], proposal: { ...p, ops }, result: null });
  assert.deepEqual(validate({ ...d, inbox: { watching: null, requests: [req(p.ops)] } }).errors, []);
  assert.deepEqual(validate({ ...d, inbox: { watching: null, requests: [req([{ op: "addTask" }, { op: "moveDue" }])] } }).errors, []);
});

test("approveEdit(setProject): 選んだ候補（choice）を当てて applied。選ばずに複数候補を承認すると例外（データは変わらない）", () => {
  const t = "2026-10-21T00:00:00.000Z";
  const d0 = load();
  let d = claimRequest(submitRequest(d0, { text: "候補", now: t }), "R1", t);
  d = setProposal(d, "R1", { ...planOps(d0, [SP("AC"), SP("AB")], { today: TODAY }), summary: "候補", reason: "候補", cause: "その他" }, t);
  assert.throws(() => approveEdit(d, "R1", ARG), /候補を 1 つ選んで/);
  const out = approveEdit(d, "R1", { ...ARG, choice: 1 });
  assert.equal(task(out, "ZZ-0001").projectId, "AB");
  assert.equal(getRequest(out, "R1").status, "applied");
  assert.match(getRequest(out, "R1").result.summary, /プロジェクトの付与 1 件/);
});

test("summarizeSections: プロジェクトの候補の件数", () => {
  assert.equal(summarizeSections([{ kind: "project", rows: [{}, {}] }]), "プロジェクトの候補 2 件");
  assert.equal(summarizeSections([{ kind: "project", rows: [{}] }]), "プロジェクトの付与 1 件");
});

// ---- 完了・中止したプロジェクトへの依頼は、断る ----
const closeP = (d, id, status) => { d.projects.find((p) => p.id === id).status = status; return d; };

test("planOps: 完了したプロジェクトへの addTask・そのタスクの moveDue・そこへの／そこからの setProject は、プロジェクトの状態つきの理由で例外。進行中は通る", () => {
  const add = [{ op: "addTask", ref: "n", projectId: "AA", title: "追加", due: "2026-12-10" }];
  const mv = [{ op: "moveDue", taskId: "AA-0003", deltaDays: 5 }];
  assert.doesNotThrow(() => planOps(load(), add, { today: TODAY }));
  assert.doesNotThrow(() => planOps(load(), mv, { today: TODAY }));
  for (const [st, word] of [["完了", "完了"]]) {
    const d = () => closeP(load(), "AA", st);
    assert.throws(() => planOps(d(), add, { today: TODAY }), new RegExp(`プロジェクト AA は${word}しているので、タスクを追加できません`));
    assert.throws(() => planOps(d(), mv, { today: TODAY }), new RegExp(`プロジェクト AA は${word}しているので、AA-0003 の期限を動かせません`));
    assert.throws(() => planOps(closeP(load(), "AB", st), [SP("AB")], { today: TODAY }), new RegExp(`プロジェクト AB は${word}しているので、タスク ZZ-0001 を付けられません`));
  }
  // 閉じたプロジェクトから出す（プロジェクトありのタスクへの setProject は、すでに別の理由で断られるが、閉じた理由が先に出る）
  assert.throws(() => planOps(closeP(load(), "AA", "完了"), [{ op: "setProject", taskId: "AA-0003", projectId: "AB", reason: "r" }], { today: TODAY }), /プロジェクト AA は完了しているので、タスク AA-0003 を付け替えられません/);
});

test("planOps: 同じ依頼に閉じたプロジェクトが 1 件でもあれば、全体を断る（all-or-nothing）", () => {
  const d = closeP(load(), "AB", "完了");
  assert.throws(() => planOps(d, [{ op: "moveDue", taskId: "AA-0003", deltaDays: 5 }, { op: "addTask", ref: "n", projectId: "AB", title: "x", due: "2026-12-10" }], { today: TODAY }), /プロジェクト AB は完了しているので/);
});

test("approveEdit: 提案のあとにプロジェクトが完了されていたら、適用せず failed にする（既存の stale の扱い。データは変えない）", () => {
  const d = proposed(load(), [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }]);
  const closed = closeP(structuredClone(d), "AA", "完了");
  const out = approveEdit(closed, "R1", ARG);
  assert.equal(getRequest(out, "R1").status, "failed");
  assert.equal(task(out, "AA-0003").due, "2026-10-16");
});

test("mergeTasks: 吸収元の項目・メモ・作業枠・次のタスクが残る側へ移り、期限は遅い方に合わせ、次のタスクも引き上がる。吸収元は消える", () => {
  const d = load();
  // AA-0004（検証環境の構築・11/27）に AA-0005（切替手順書・12/25・項目 4 件・作業枠 3 件）を吸収
  const p = planOps(d, [{ op: "mergeTasks", keepId: "AA-0004", mergeIds: ["AA-0005"], title: "検証環境と切替手順書" }], { today: TODAY });
  const row = p.sections.find((s) => s.kind === "merge").rows[0];
  assert.deepEqual([row.keepId, row.mergedIds, row.title, row.due, row.checklist], ["AA-0004", ["AA-0005"], "検証環境と切替手順書", "2026-12-25", 4]);
  assert.deepEqual(dueRows(p).map((r) => [r.taskId, r.newDue]), [["AA-0004", "2026-12-25"]]);
  const out = apply(d, [{ op: "mergeTasks", keepId: "AA-0004", mergeIds: ["AA-0005"], title: "検証環境と切替手順書" }]);
  assert.equal(task(out, "AA-0005"), undefined);
  const k = task(out, "AA-0004");
  assert.equal(k.title, "検証環境と切替手順書");
  assert.equal(k.checklist.length, 4);
  assert.equal(k.sessions.length, 3);
  assert.deepEqual(task(out, "AA-0006").predecessors.sort(), ["AA-0004"]);
  assert.deepEqual(validate(out).errors, []);
  assert.match(out.changeLog.at(-1).reason, /統合 1 件/);
});

test("mergeTasks: 完了済み・別のプロジェクト・重複・自分自身・不明な ID は例外。循環になる統合も断る", () => {
  const d = load();
  const bad = (op, re) => assert.throws(() => planOps(d, [op], { today: TODAY }), re);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: ["AA-0002"] }, /完了/);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: ["AB-0001"] }, /別のプロジェクト|完了|ありません/);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: ["AA-0003"] }, /重複/);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: ["ZZ-9999"] }, /ZZ-9999/);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: [] }, /mergeIds/);
  bad({ op: "mergeTasks", keepId: "AA-0003", mergeIds: ["AA-0006"] }, /循環/); // AA-0003 → AA-0004 → AA-0006
});

test("splitTask: 元のタスクが 1 つ目になり、残りが前のタスクで順に結ばれる。元の次のタスクは最後の分割の次になり、期限が引き上がる。項目は指定した分割へ移る", () => {
  const d = load();
  const ops = [{ op: "splitTask", taskId: "AA-0005", parts: [{ title: "切替手順書（骨子）", due: "2026-11-30" }, { title: "切替手順書（レビュー）", businessDays: 5, items: ["c3", "c4"] }] }];
  const p = planOps(d, ops, { today: TODAY });
  const row = p.sections.find((s) => s.kind === "split").rows[0];
  assert.equal(row.parts.length, 2);
  assert.equal(row.parts[0].due, "2026-11-30");
  assert.equal(row.parts[0].items, 2);
  assert.equal(row.parts[1].items, 2);
  const out = apply(d, ops);
  assert.equal(task(out, "AA-0005").title, "切替手順書（骨子）");
  assert.equal(task(out, "AA-0005").checklist.length, 2);
  const nid = out.tasks.find((t) => t.title === "切替手順書（レビュー）").id;
  const n = task(out, nid);
  assert.deepEqual(n.predecessors, ["AA-0005"]);
  assert.equal(n.checklist.length, 2);
  assert.equal(n.group, "構築");
  assert.ok(task(out, "AA-0006").predecessors.includes(nid) && !task(out, "AA-0006").predecessors.includes("AA-0005"));
  assert.deepEqual(validate(out).errors, []);
  assert.match(out.changeLog.at(-1).reason, /分割 1 件/);
  assert.equal(p.ops[0].parts[1].businessDays, undefined, "営業日は日付に固定して保存する");
});

test("splitTask: parts が 1 件・件名なし・期限なし・不明な項目・完了済みは例外", () => {
  const d = load();
  const bad = (parts, re, taskId = "AA-0005") => assert.throws(() => planOps(d, [{ op: "splitTask", taskId, parts }], { today: TODAY }), re);
  bad([{ title: "a" }], /2〜10/);
  bad([{ title: "a" }, { title: "" , due: "2026-12-01" }], /title/);
  bad([{ title: "a" }, { title: "b" }], /due か businessDays/);
  bad([{ title: "a" }, { title: "b", due: "2026-12-01", items: ["c9"] }], /c9/);
  bad([{ title: "a" }, { title: "b", due: "2026-12-01" }], /完了/, "AA-0002");
});

test("提案の同一性: 統合・分割は、データが変わると stale になる", () => {
  const d = load();
  const p = planOps(d, [{ op: "mergeTasks", keepId: "AA-0004", mergeIds: ["AA-0005"] }], { today: TODAY });
  const changed = { ...d, tasks: d.tasks.map((t) => (t.id === "AA-0005" ? { ...t, due: "2027-01-31" } : t)) };
  assert.throws(() => applyProposal(changed, p, { reason: "x", cause: "その他", today: TODAY }), (e) => e.code === "stale");
});

test("mergeTasks: 吸収元のメモは【ID 件名】つきで残す側のメモに足される", () => {
  const out = apply(load(), [{ op: "mergeTasks", keepId: "AA-0004", mergeIds: ["AA-0003"] }]);
  assert.equal(task(out, "AA-0004").memo, "【AA-0003 機器の発注（ベンダーX）】\n納期回答待ち");
});

test("addRule: 当たる会議（手動でないもの）にプロジェクトが付き、変更案の表に件数と件名が出る。承認で settings.projectRules に入る。変更履歴は足さない", () => {
  const d = load();
  const ops = [{ op: "addRule", keyword: "部内会議", projectId: "AA", reason: "件名に共通" }];
  const p = planOps(d, ops, { today: TODAY });
  const row = p.sections.find((s) => s.kind === "rule").rows[0];
  assert.deepEqual([row.keyword, row.projectId, row.meetingCount, row.meetings], ["部内会議", "AA", 1, ["部内会議"]]);
  assert.equal(summarizeSections(p.sections), "規則の追加 1 件");
  const out = apply(d, ops);
  assert.deepEqual(out.settings.projectRules.at(-1), { keyword: "部内会議", projectId: "AA" });
  assert.equal(out.events.find((e) => e.title === "部内会議").projectId, "AA");
  assert.equal(out.changeLog.length, d.changeLog.length);
  assert.deepEqual(validate(out).errors, []);
});

test("addRule: 同じキーワード・不明なプロジェクト・空のキーワード・完了したプロジェクトは例外。短い語・当たる会議がないときは警告", () => {
  const d = load();
  const bad = (op, re) => assert.throws(() => planOps(d, [{ op: "addRule", ...op }], { today: TODAY }), re);
  bad({ keyword: "ベンダーX", projectId: "AA" }, /すでに/);
  bad({ keyword: "x会議", projectId: "ZZ" }, /ZZ/);
  bad({ keyword: " ", projectId: "AA" }, /keyword/);
  const w = planOps(d, [{ op: "addRule", keyword: "部内", projectId: "AA" }, { op: "addRule", keyword: "存在しない会議名", projectId: "AA" }], { today: TODAY }).warnings;
  assert.ok(w.some((x) => /「部内」は短い/.test(x)));
  assert.ok(w.some((x) => /「存在しない会議名」に当たる会議は、いまありません/.test(x)));
});
