import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderBoard } from "../plugins/project-lens/src/ui/views/board.js";
import { planStatusAt } from "../plugins/project-lens/src/ui/dnd.js";
import { planDone } from "../plugins/project-lens/src/ui/donecheck.js";
import { applyStatus } from "../plugins/project-lens/src/ui/edit.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const NOW = { date: "2026-11-24", time: "10:15" };
/** 列ごとの HTML（data-bcol の値 → その列の中身） */
const columns = (html) => Object.fromEntries(html.split('data-bcol="').slice(1).map((s) => [s.slice(0, s.indexOf('"')), s]));
const cardIds = (s) => [...s.matchAll(/data-bcard="([^"]+)"/g)].map((m) => m[1]);

test("renderBoard: 列は To Do・In Progress・Waiting・Done の順で、各タスクは自分の状態の列に、件数つきで並ぶ", () => {
  const d = load();
  const cols = columns(renderBoard(d, {}));
  assert.deepEqual(Object.keys(cols), ["To Do", "In Progress", "Waiting", "Done"]);
  for (const [st, s] of Object.entries(cols)) {
    const want = d.tasks.filter((t) => t.status === st).map((t) => t.id);
    assert.deepEqual(cardIds(s), want, st);
    assert.match(s, new RegExp(`<span class="cnt">${want.length}</span>`), `${st} の件数`);
  }
});

test("renderBoard: カードはドラッグでき、プロジェクト名（なしは「プロジェクトなし」）・件名・期限・チェックの数を出す", () => {
  const d = load();
  d.tasks.find((t) => t.id === "ZZ-0001").projectId = null;
  const html = renderBoard(d, {});
  assert.match(html, /<div class="kc" draggable="true" data-bcard="AA-0005"[\s\S]*?本社コアSW更改[\s\S]*?切替手順書の作成[\s\S]*?期限 [\s\S]*?\d+\/\d+/);
  const zz = html.slice(html.indexOf('data-bcard="ZZ-0001"'));
  assert.match(zz.slice(0, 300), /プロジェクトなし/);
});

test("renderBoard: Cancelled のタスクは、どの列にも出ない", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0006").status = "Cancelled";
  const html = renderBoard(d, {});
  assert.ok(!html.includes('data-bcard="AA-0006"'));
  assert.ok(!html.includes('data-bcol="Cancelled"'));
});

test("renderBoard: Waiting へ落としたカード（pendingWait）の下に、状態の欄と同じ待ち先の入力欄が出る", () => {
  const html = renderBoard(load(), { pendingWait: "AA-0004" });
  const s = columns(html)["To Do"];
  assert.match(s, /data-bcard="AA-0004"[\s\S]*data-waitparty="AA-0004" data-enter="wait"/);
  assert.match(s, /data-waitok="AA-0004"/);
});

test("renderBoard: Done へ落としたカードに未完了のチェックがあれば（pendingDone）、状態の欄と同じ警告が出る", () => {
  const d = load();
  const { open, future } = planDone(d, "AA-0005", "Done", NOW);
  assert.ok(open.length > 0);
  const html = renderBoard(d, { pendingDone: { id: "AA-0005", status: "Done", n: future.length, future, open, stage: "check", checkAll: false } });
  const s = columns(html)["In Progress"];
  assert.match(s, /data-bcard="AA-0005"[\s\S]*class="ask warn-ck"[\s\S]*data-ckall="AA-0005"/);
});

test("planStatusAt: 別の列へ落とすと、その列の状態。同じ列・ボードに無い状態・無いタスクは null", () => {
  const d = load();
  assert.equal(planStatusAt(d, "AA-0004", "In Progress"), "In Progress");
  assert.equal(planStatusAt(d, "AA-0004", "Done"), "Done");
  assert.equal(planStatusAt(d, "AA-0004", "To Do"), null);
  assert.equal(planStatusAt(d, "AA-0004", "Cancelled"), null);
  assert.equal(planStatusAt(d, "AA-0004", undefined), null);
  assert.equal(planStatusAt(d, "NOPE", "Done"), null);
});

test("Waiting から別の列へ出すと（状態の欄と同じ applyStatus）、待ち先が外れる", () => {
  const d = load();
  assert.ok(d.tasks.find((t) => t.id === "AA-0003").waitingOn?.party);
  const next = applyStatus(d, "AA-0003", "In Progress", {}, NOW.date);
  assert.equal(next.tasks.find((t) => t.id === "AA-0003").waitingOn, null);
});

test("app.js: ボードの落とし先は dnd.js の planStatusAt で判定し、状態の変更は状態の欄と同じ changeStatus を通す", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  assert.match(src, /planStatusAt\(S\.data, [^)]*\)/);
  assert.match(src, /const st = planStatusAt\([^;]*;[^\n]*changeStatus\(id, st\)/);
  assert.match(src, /S\.screen === "board"\) return renderBoard\(/);
});

test("renderBoard: 完了・中止したプロジェクトのタスクは、カードにも件数にも出ない。プロジェクトなしのタスクは出る", () => {
  for (const st of ["完了", "中止"]) {
    const d = load();
    d.projects.find((p) => p.id === "AA").status = st;
    d.tasks.find((t) => t.id === "ZZ-0001").projectId = null;
    const cols = columns(renderBoard(d, {}));
    for (const [s, html] of Object.entries(cols)) {
      const want = d.tasks.filter((t) => t.status === s && t.projectId !== "AA").map((t) => t.id);
      assert.deepEqual(cardIds(html), want, `${st} ${s}`);
      assert.match(html, new RegExp(`<span class="cnt">${want.length}</span>`), `${s} の件数`);
    }
    assert.ok(cardIds(cols["In Progress"]).includes("ZZ-0001"));
  }
});
