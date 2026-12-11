import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupSections, sectionKinds } from "../plugins/project-lens/src/core/groups.js";
import { planDropAt, planOrderAt, planCkOrderAt, planSectionOrderAt, sectionDropMark, planProjOrderAt, blockPressKind, BLOCK_BTN, dropLabel } from "../plugins/project-lens/src/ui/dnd.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const NOW = { date: "2026-11-24", time: "10:15" };
const withSession = () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0004").sessions = [{ id: "s1", date: "2026-11-24", start: "09:00", end: "10:00", kind: "planned" }];
  d.events = [{ id: "m1", date: "2026-11-24", start: "13:00", end: "14:00", title: "定例", source: "manual", skip: false, externalId: null, confirmed: false, projectId: null }];
  return d;
};

test("planDropAt(task): 落とした位置を 15 分に丸めて 1 時間の予定にする。next を当てると枠が増える", () => {
  const d = withSession();
  const p = planDropAt(d, { kind: "task", id: "AA-0005" }, { date: "2026-11-24", at: 11 * 60 + 8 }, NOW);
  assert.deepEqual([p.st, p.end, p.error], [11 * 60 + 15, 12 * 60 + 15, undefined]);
  assert.match(p.msg, /切替手順書の作成 を 11\/24 11:15 に予定として配置しました/);
  const next = p.next(d);
  const count = (x) => (x.tasks.find((t) => t.id === "AA-0005").sessions ?? []).length;
  assert.equal(count(next), count(d) + 1);
});

test("planDropAt(task): 既存の枠と重なる位置は、error か warning が付く", () => {
  const d = withSession();
  const p = planDropAt(d, { kind: "task", id: "AA-0004" }, { date: "2026-11-24", at: 9 * 60 + 30 }, NOW);
  assert.ok(p.error || p.warning);
});

test("planDropAt(sess): 枠の長さを保って動かす。next を当てると、開始が変わる", () => {
  const d = withSession();
  const p = planDropAt(d, { kind: "sess", id: "s1" }, { date: "2026-11-25", at: 14 * 60 }, NOW);
  assert.deepEqual([p.st, p.end], [14 * 60, 15 * 60]);
  assert.match(p.msg, /検証環境の構築 を 11\/25 14:00 に移動しました/);
  const moved = p.next(d).tasks.find((t) => t.id === "AA-0004").sessions[0];
  assert.deepEqual([moved.date, moved.start, moved.end], ["2026-11-25", "14:00", "15:00"]);
});

test("dnd.js: 会議の移動（kind mtg・updateMeeting）を持たない", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/dnd.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /updateMeeting|kind === "mtg"|配置済みの枠と重なっています/);
});

// 行: タスク行は { id, pid }、見出し行は { pid, g, sg }
const rows = [{ pid: "AA", g: "構築", sg: "検証環境" }, { id: "AA-0004", pid: "AA" }, { pid: "AA", g: "構築", sg: "切替準備" }, { id: "AA-0005", pid: "AA" }];

test("planOrderAt: タスク行の上半分ならその前、下半分なら次の行の前（同じセクションに次のタスクがなければ末尾）", () => {
  const d = load();
  assert.deepEqual(planOrderAt(d, "AA-0005", rows, 1, true), { beforeId: "AA-0004", pos: "before" });
  const low = planOrderAt(d, "AA-0005", rows, 1, false);
  assert.deepEqual([low.beforeId, low.group, low.subgroup, low.pos], [null, "構築", "検証環境", "after"], "下の見出しに当たるので、そのセクションの末尾");
});

test("planOrderAt: 見出し行へ落とすと、そのセクションの先頭のタスクの前", () => {
  const p = planOrderAt(load(), "AA-0004", rows, 2, true);
  assert.deepEqual([p.beforeId, p.group, p.subgroup, p.pos], ["AA-0005", "構築", "切替準備", "after"]);
});

test("planOrderAt: 自分自身・別のプロジェクト・動かない落とし先は null", () => {
  const d = load();
  assert.equal(planOrderAt(d, "AA-0004", rows, 1, true), null, "自分の上半分");
  assert.equal(planOrderAt(d, "AB-0001", rows, 1, true), null, "別のプロジェクト");
  assert.equal(planOrderAt(d, "NOPE", rows, 1, true), null, "ドラッグ元がない");
});

const ck = ["c1", "c2", "c3", "c4"]; // AA-0005 のチェックリスト

test("planCkOrderAt: 上半分ならその項目の前、下半分なら次の項目の前（最後は末尾）", () => {
  const d = load();
  assert.deepEqual(planCkOrderAt(d, "AA-0005", "c4", ck, 0, true), { beforeId: "c1", pos: "before" });
  assert.deepEqual(planCkOrderAt(d, "AA-0005", "c1", ck, 1, false), { beforeId: "c3", pos: "after" });
  assert.deepEqual(planCkOrderAt(d, "AA-0005", "c1", ck, 3, false), { beforeId: null, pos: "after" });
});

test("planCkOrderAt: 動かない落とし先（自分の前後）は null", () => {
  const d = load();
  assert.equal(planCkOrderAt(d, "AA-0005", "c1", ck, 0, true), null, "自分の上半分");
  assert.equal(planCkOrderAt(d, "AA-0005", "c1", ck, 0, false), null, "自分の下半分（次の項目の前 = いまの位置）");
  assert.equal(planCkOrderAt(d, "AA-0005", "c2", ck, 0, false), null, "すぐ上の項目の下半分 = いまの位置");
});

const pj = ["AA", "AB", "AC"]; // サンプルのプロジェクトの並び

test("planProjOrderAt: 上半分ならそのプロジェクトの前、下半分なら次のプロジェクトの前（最後は末尾）。完了も動かす", () => {
  const d = load();
  assert.deepEqual(planProjOrderAt(d, "AC", pj, 0, true), { beforeId: "AA", pos: "before" });
  assert.deepEqual(planProjOrderAt(d, "AA", pj, 1, false), { beforeId: "AC", pos: "after" });
  assert.deepEqual(planProjOrderAt(d, "AA", pj, 2, false), { beforeId: null, pos: "after" });
  d.projects[0].status = "完了";
  assert.deepEqual(planProjOrderAt(d, "AA", pj, 2, true), { beforeId: "AC", pos: "before" }, "完了でも動かす");
});

test("planProjOrderAt: 動かない落とし先（自分の前後）は null", () => {
  const d = load();
  assert.equal(planProjOrderAt(d, "AA", pj, 0, true), null, "自分の上半分");
  assert.equal(planProjOrderAt(d, "AA", pj, 0, false), null, "自分の下半分");
  assert.equal(planProjOrderAt(d, "AB", pj, 0, false), null, "すぐ上の下半分");
  assert.equal(planProjOrderAt(d, "AA", pj, 1, true), null, "すぐ下の上半分");
});

test("planDropAt(task): 持ち主の無い ID は、例外でなく error（タスク XX がありません）", () => {
  const p = planDropAt(withSession(), { kind: "task", id: "XX" }, { date: "2026-11-24", at: 11 * 60 }, NOW);
  assert.match(p.error, /タスク XX がありません/);
});

// ---- 見出しの並び替え ----
const T = (id, projectId, group, subgroup) => ({ id, projectId, group: group || null, subgroup: subgroup || null });
const secData = () => ({ tasks: [T("a1", "AA", "G1", "s1"), T("a2", "AA", "G1", "s2"), T("a3", "AA", "G2", "s1"), T("a4", "AA", "G2", "s2"), T("a5", "AA")], projects: [{ id: "AA" }] });
const secRows = [
  { pid: "AA", g: "G1", sg: "s1" }, { id: "a1", pid: "AA" }, { pid: "AA", g: "G1", sg: "s2" }, { id: "a2", pid: "AA" },
  { pid: "AA", g: "G2", sg: "s1" }, { id: "a3", pid: "AA" }, { pid: "AA", g: "G2", sg: "s2" }, { id: "a4", pid: "AA" },
];

test("sectionKinds: 大項目の最初の組は group、ほかは subgroup、大項目が空の組は null", () => {
  const secs = (tasks) => groupSections(tasks);
  assert.deepEqual(sectionKinds(secs(secData().tasks)), ["group", "subgroup", "group", "subgroup", null]);
  assert.deepEqual(sectionKinds(secs([T("x", "AA", "G1", "s1"), T("y", "AA", "G2", "s1")])), ["group", "group"], "中項目が 1 つだけの大項目は group");
});

test("planSectionOrderAt: 大項目は、上半分ならその大項目の前、下半分なら次の大項目の前（なければ末尾）", () => {
  const d = secData(), u = { kind: "group", group: "G1", subgroup: "", pid: "AA" };
  assert.deepEqual(planSectionOrderAt(d, u, secRows, 4, false), { beforeGroup: null, beforeSubgroup: null }, "G2 の見出しの下半分 → 末尾");
  assert.equal(planSectionOrderAt(d, u, secRows, 4, true), null, "G2 の前 = 今の並び");
  const g2 = { kind: "group", group: "G2", subgroup: "", pid: "AA" };
  assert.deepEqual(planSectionOrderAt(d, g2, secRows, 0, true), { beforeGroup: "G1", beforeSubgroup: null });
  assert.equal(planSectionOrderAt(d, g2, secRows, 1, false), null, "G1 の下半分 = 次の大項目の前 = G2 自身の前 = 今の並び");
});

test("planSectionOrderAt: 大項目の最初の行の ⠿ を、同じ大項目の行に落とすと、その最初の中項目だけを動かす（別の大項目の行なら大項目ごと）", () => {
  const d = secData(), u = { kind: "group", group: "G1", subgroup: "s1", pid: "AA" };
  assert.deepEqual(planSectionOrderAt(d, u, secRows, 2, false), { beforeGroup: "G1", beforeSubgroup: null, unit: { ...u, kind: "subgroup" } }, "G1 の s2 の下半分 → s1 を G1 の末尾へ（中項目だけ）");
  assert.equal(planSectionOrderAt(d, u, secRows, 0, true), null, "自分の前 = 今の並び");
  assert.deepEqual(planSectionOrderAt(d, u, secRows, 4, false), { beforeGroup: null, beforeSubgroup: null }, "別の大項目の行 → 大項目ごと（unit なし）");
  const one = { tasks: [T("a1", "AA", "G1", "s1"), T("a3", "AA", "G2", "s1")], projects: [{ id: "AA" }] };
  const rows1 = [{ pid: "AA", g: "G1", sg: "s1" }, { id: "a1", pid: "AA" }, { pid: "AA", g: "G2", sg: "s1" }, { id: "a3", pid: "AA" }];
  assert.equal(planSectionOrderAt(one, u, rows1, 1, false), null, "中項目が 1 つの大項目は、自分の行では動かない");
});

test("planSectionOrderAt: 中項目は、上半分ならその中項目の前、下半分なら次の中項目の前（なければ大項目の末尾）。別の大項目は null", () => {
  const d = secData(), u = { kind: "subgroup", group: "G2", subgroup: "s2", pid: "AA" };
  assert.deepEqual(planSectionOrderAt(d, u, secRows, 4, true), { beforeGroup: "G2", beforeSubgroup: "s1" });
  assert.equal(planSectionOrderAt(d, u, secRows, 6, false), null, "自分の下 = 末尾 = 今の並び");
  assert.equal(planSectionOrderAt(d, u, secRows, 2, true), null, "別の大項目");
  const s1 = { kind: "subgroup", group: "G2", subgroup: "s1", pid: "AA" };
  assert.deepEqual(planSectionOrderAt(d, s1, secRows, 7, false), { beforeGroup: "G2", beforeSubgroup: null }, "タスク行の下半分 → 大項目の末尾");
});

test("planSectionOrderAt: 別のプロジェクトの行へ落とすと null（同じ名前の見出しがあっても）。pid がなくても null", () => {
  const d = secData();
  d.tasks.push(T("b1", "AB", "G1", "s1"), T("b2", "AB", "G2", "s1"));
  const rowsB = [{ pid: "AB", g: "G1", sg: "s1" }, { id: "b1", pid: "AB" }, { pid: "AB", g: "G2", sg: "s1" }, { id: "b2", pid: "AB" }];
  assert.equal(planSectionOrderAt(d, { kind: "group", group: "G2", subgroup: "", pid: "AA" }, rowsB, 0, true), null, "大項目");
  assert.equal(planSectionOrderAt(d, { kind: "subgroup", group: "G1", subgroup: "s1", pid: "AA" }, rowsB, 2, true), null, "中項目");
  assert.equal(planSectionOrderAt(d, { kind: "group", group: "G2", subgroup: "" }, secRows, 0, true), null, "pid なし");
  assert.deepEqual(planSectionOrderAt(d, { kind: "group", group: "G2", subgroup: "", pid: "AB" }, rowsB, 0, true), { beforeGroup: "G1", beforeSubgroup: null }, "同じプロジェクトなら動く");
});

test("planSectionOrderAt: 大項目を「大項目なし」の行へ落とすと、末尾（beforeGroup が null）", () => {
  const rows = [...secRows, { pid: "AA", g: "", sg: "" }];
  assert.deepEqual(planSectionOrderAt(secData(), { kind: "group", group: "G1", subgroup: "", pid: "AA" }, rows, 8, true), { beforeGroup: null, beforeSubgroup: null });
});

test("sectionDropMark: 線は、落とした行でなく、実際に入る境目の見出し行の上に出す（末尾は「大項目なし」の見出し、なければ最後の行の下）", () => {
  const d = secData();
  // 画面の行: 先頭に見出しでない行（ガントの日付・全体の行）、末尾に「（なし）」の見出しと a5
  const rows = [{}, ...secRows, { pid: "AA", g: "", sg: "" }, { id: "a5" }];
  const at = (u, i, upper) => { const plan = planSectionOrderAt(d, u, rows, i, upper); return plan && sectionDropMark(rows, u, plan); };
  const G1 = { kind: "group", group: "G1", subgroup: "s1", pid: "AA" }, G2 = { kind: "group", group: "G2", subgroup: "s1", pid: "AA" };
  // (a) G1 を G2 の途中のタスク行 a3 の下半分へ → G2 の後ろ = 「（なし）」の見出しの上
  assert.deepEqual(at(G1, 6, false), { i: 9, pos: "before" });
  // (b) G2 を G1 の 2 つ目の中項目の見出しの上半分へ → G1 の最初の見出しの上
  assert.deepEqual(at(G2, 3, true), { i: 1, pos: "before" });
  // (c) 中項目 G1/s1 を G1/s2 のタスク行 a2 の下半分へ → G1 の末尾 = G1 の次の見出し（G2/s1）の上
  assert.deepEqual(at({ kind: "subgroup", group: "G1", subgroup: "s1", pid: "AA" }, 4, false), { i: 5, pos: "before" });
  // 中項目 G2/s2 を G2/s1 のタスク行 a3 の上半分へ → G2/s1 の見出しの上
  assert.deepEqual(at({ kind: "subgroup", group: "G2", subgroup: "s2", pid: "AA" }, 6, true), { i: 5, pos: "before" });
  // 中項目を末尾へ、後ろに別の見出しがない → 最後の行の下
  const noNone = [{}, ...secRows];
  const u = { kind: "subgroup", group: "G2", subgroup: "s1", pid: "AA" };
  assert.deepEqual(sectionDropMark(noNone, u, { beforeGroup: "G2", beforeSubgroup: null }), { i: 8, pos: "after" });
  // 大項目を末尾へ、「大項目なし」の見出しがない → 最後の行の下
  assert.deepEqual(sectionDropMark(noNone, G1, { beforeGroup: null, beforeSubgroup: null }), { i: 8, pos: "after" });
});

test("閉じたプロジェクト: 並べ替え・見出し・チェックの落とし先の判定は、例外を投げず null", () => {
  const d = load();
  d.projects.find((p) => p.id === "AA").status = "完了";
  assert.equal(planOrderAt(d, "AA-0005", rows, 1, true), null);
  const sd = { ...secData(), projects: [{ id: "AA", status: "完了" }] };
  assert.equal(planSectionOrderAt(sd, { kind: "group", group: "G2", subgroup: "", pid: "AA" }, secRows, 0, true), null);
  assert.equal(planCkOrderAt(d, "AA-0005", "c4", ck, 0, true), null);
});

test("blockPressKind: .tlb は button、つまみは rz、data-drag のブロックは drag、それ以外は null（週表示・日表示で同じ。受入 19）", () => {
  const at = (...hits) => (sel) => (hits.includes(sel) ? {} : null);
  assert.equal(BLOCK_BTN, ".tlb");
  assert.equal(blockPressKind(at(".tlb", ".blk[data-drag]")), "button", "枠の中のボタンは、枠より先（ドラッグを始めない）");
  assert.equal(blockPressKind(at("[data-rz]", ".blk[data-drag]")), "rz");
  assert.equal(blockPressKind(at(".blk[data-drag]")), "drag", "ドラッグできる枠");
  assert.equal(blockPressKind(at(".blk[data-focus]")), null, "data-focus は、もう押下の種類にならない");
  assert.equal(blockPressKind(at()), null, "ドラッグできないブロック（会議・実績・ロック）");
});

test("planDropAt(sess): 週表示の別の日の列へ落とすと、落とした列の日付と、15 分に丸めた時刻へ動かす。Done のタスクの枠は error で、next は当てない", () => {
  const d = withSession();
  const p = planDropAt(d, { kind: "sess", id: "s1" }, { date: "2026-11-26", at: 14 * 60 + 8 }, NOW);
  assert.deepEqual([p.st, p.end, p.error], [14 * 60 + 15, 15 * 60 + 15, undefined]);
  const moved = p.next(d).tasks.find((t) => t.id === "AA-0004").sessions[0];
  assert.deepEqual([moved.date, moved.start, moved.end], ["2026-11-26", "14:15", "15:15"]);
  const done = withSession();
  done.tasks.find((t) => t.id === "AA-0004").status = "Done";
  const q = planDropAt(done, { kind: "sess", id: "s1" }, { date: "2026-11-26", at: 14 * 60 }, NOW);
  assert.ok(q.error, "Done のタスクの枠は動かせない");
  assert.throws(() => q.next(done));
});

test("dropLabel: タスクの並べ替え — 行の前へ・見出しの末尾へ（別の見出しへ動くときは、見出しも示す）", () => {
  const d = load();
  const t = (id) => d.tasks.find((x) => x.id === id);
  const b = t("AA-0002");
  const same = dropLabel(d, { kind: "order", id: b.id === "AA-0002" ? "AA-0003" : "AA-0002" }, { beforeId: "AA-0002" });
  assert.ok(same.includes(`「${b.title}」の前へ移動`), same);
  const other = dropLabel(d, { kind: "order", id: "AA-0001" }, { beforeId: "AA-0005" });
  assert.ok(other.startsWith(`「${t("AA-0005").title}」の前へ移動`) && other.includes("へ）"), other);
  assert.equal(dropLabel(d, { kind: "order", id: "AA-0001" }, { beforeId: null, group: "調達", subgroup: "機器選定" }), "「調達 ▸ 機器選定」の末尾へ移動");
  assert.equal(dropLabel(d, { kind: "order", id: "AA-0001" }, { beforeId: null, group: "", subgroup: "" }), "「（なし）」の末尾へ移動");
});

test("dropLabel: 見出しの並べ替え — 大項目・中項目を、どの見出しの前・どこの末尾へ動かすか", () => {
  const d0 = load();
  assert.equal(dropLabel(d0, { kind: "secorder", unit: { kind: "group", group: "構築", subgroup: "検証環境" } }, { beforeGroup: "構築", beforeSubgroup: null, unit: { kind: "subgroup", group: "構築", subgroup: "検証環境" } }), "「構築 ▸ 検証環境」を「構築」の末尾へ移動", "plan.unit があれば、中項目として示す");
  const d = load();
  const g = { kind: "group", group: "設計", subgroup: "要件整理" }, sg = { kind: "subgroup", group: "構築", subgroup: "切替準備" };
  assert.equal(dropLabel(d, { kind: "secorder", unit: g }, { beforeGroup: "構築", beforeSubgroup: null }), "「設計」を「構築」の前へ移動");
  assert.equal(dropLabel(d, { kind: "secorder", unit: g }, { beforeGroup: null, beforeSubgroup: null }), "「設計」を末尾へ移動");
  assert.equal(dropLabel(d, { kind: "secorder", unit: sg }, { beforeGroup: "構築", beforeSubgroup: "検証環境" }), "「構築 ▸ 切替準備」を「構築 ▸ 検証環境」の前へ移動");
  assert.equal(dropLabel(d, { kind: "secorder", unit: sg }, { beforeGroup: "構築", beforeSubgroup: null }), "「構築 ▸ 切替準備」を「構築」の末尾へ移動");
});
