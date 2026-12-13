import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validate } from "../plugins/project-lens/src/core/schema.js";
import { splitData, mergeData } from "../plugins/project-lens/src/core/split.js";
import { markChased } from "../plugins/project-lens/src/ui/edit.js";
import { chaseDraftOf, chaseNeedingDraft, setChaseDraft } from "../plugins/project-lens/src/core/chase.js";

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const TODAY = "2026-10-21";
const NOW = "2026-10-21T01:00:00.000Z";
const task = (d, id) => d.tasks.find((t) => t.id === id);

test("chaseNeedingDraft: 催促の対象で下書きが無いものを返す。下書きを保存すると外れ、文面が取れる", () => {
  const d = load();
  assert.deepEqual(chaseNeedingDraft(d, TODAY).map((r) => r.task.id), ["AA-0003"]);
  const out = setChaseDraft(d, "AA-0003", "  お世話になっております。\n納期のご回答をお願いします。 ", NOW, TODAY);
  assert.equal(chaseDraftOf(out, task(out, "AA-0003")), "お世話になっております。\n納期のご回答をお願いします。");
  assert.deepEqual(chaseNeedingDraft(out, TODAY), []);
  assert.deepEqual(validate(out).errors, []);
});

test("下書きは、待ち先・待ち始め・回答予定日が変わると古くなり、出なくなる（催促した・待ち先を直した）", () => {
  const out = setChaseDraft(load(), "AA-0003", "文面", NOW, TODAY);
  const chased = markChased(out, "AA-0003", 3, TODAY);
  assert.equal(chaseDraftOf(chased, task(chased, "AA-0003")), null);
  const moved = { ...out, tasks: out.tasks.map((t) => (t.id === "AA-0003" ? { ...t, waitingOn: { ...t.waitingOn, party: "ベンダーY" } } : t)) };
  assert.equal(chaseDraftOf(moved, task(moved, "AA-0003")), null);
});

test("setChaseDraft: 催促の対象でないタスク・空・2000 文字超は例外。対象でなくなった下書きは捨てる。個人ファイルに入り、読み戻せる", () => {
  const d = load();
  assert.throws(() => setChaseDraft(d, "AA-0004", "文面", NOW, TODAY), /催促の対象ではありません/);
  assert.throws(() => setChaseDraft(d, "AA-0003", "  ", NOW, TODAY), /文面がありません/);
  assert.throws(() => setChaseDraft(d, "AA-0003", "あ".repeat(2001), NOW, TODAY), /2000/);
  const withOld = { ...d, chaseDrafts: { "AA-9999": { party: "x", since: null, expected: null, text: "古い", at: NOW } } };
  assert.deepEqual(Object.keys(setChaseDraft(withOld, "AA-0003", "文面", NOW, TODAY).chaseDrafts), ["AA-0003"]);
  const out = setChaseDraft(d, "AA-0003", "文面", NOW, TODAY);
  const { shared, personal } = splitData(out);
  assert.equal(shared.chaseDrafts, undefined);
  assert.equal(personal.chaseDrafts["AA-0003"].text, "文面");
  assert.deepEqual(mergeData(shared, personal).chaseDrafts, out.chaseDrafts);
});

test("validate: chaseDrafts の形が違うと error", () => {
  const d = { ...load(), chaseDrafts: { "AA-0003": { text: "", party: "x" } } };
  assert.ok(validate(d).errors.some((e) => /chaseDrafts/.test(e)));
});
