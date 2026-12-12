import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFS, loadPrefs, savePrefs, loadInboxDraft, saveInboxDraft, SCREENS, loadScreen, saveScreen, loadStartup, saveStartup } from "../plugins/project-lens/src/ui/prefs.js";

const fake = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m };
};
const boom = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };

test("loadPrefs: 保存が無い／壊れたJSON／getItem が例外を投げるとき、既定を返す", () => {
  assert.deepEqual(loadPrefs(fake()), DEFAULT_PREFS);
  assert.deepEqual(loadPrefs(fake({ "project-lens.prefs": "{oops" })), DEFAULT_PREFS);
  assert.deepEqual(loadPrefs(boom), DEFAULT_PREFS);
  assert.deepEqual(loadPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(DEFAULT_PREFS, { showPrio: true, showSkipped: false, showDue: true, hideDone: false, showClosed: false }); // 閉じたプロジェクトは、初めは隠す // スケジュールの期限の行は、初めは開いている
});

test("loadPrefs: 保存された値だけを使い、真偽値以外や未知のキーは無視する", () => {
  const s = fake({ "project-lens.prefs": JSON.stringify({ showPrio: false, showActual: false, other: 1 }) });
  assert.deepEqual(loadPrefs(s), { showPrio: false, showSkipped: false, showDue: true, hideDone: false, showClosed: false });
});

test("savePrefs→loadPrefs で往復でき、setItem が例外を投げても落ちない", () => {
  const s = fake();
  savePrefs({ showPrio: false, showSkipped: true, showDue: false, hideDone: true, showClosed: true }, s);
  assert.deepEqual(loadPrefs(s), { showPrio: false, showSkipped: true, showDue: false, hideDone: true, showClosed: true });
  assert.doesNotThrow(() => savePrefs({ showPrio: true, showSkipped: false }, boom));
});

test("loadScreen: 保存が無い・壊れた値・一覧に無い値・storage が使えないときは gantt。一覧にある値は採用する", () => {
  assert.deepEqual(SCREENS, ["schedule", "gantt", "list", "kanban", "workload", "settings"]);
  assert.equal(loadScreen(fake()), "gantt");
  assert.equal(loadScreen(fake({ "project-lens.screen": "board" })), "gantt", "なくしたボードタブの値は、既定の gantt にする");
  assert.equal(loadScreen(fake({ "project-lens.screen": "{oops" })), "gantt");
  assert.equal(loadScreen(fake({ "project-lens.screen": "nope" })), "gantt");
  assert.equal(loadScreen(fake({ "project-lens.screen": "__proto__" })), "gantt");
  assert.equal(loadScreen(boom), "gantt");
  assert.equal(loadScreen(null), "gantt");
  for (const v of SCREENS) assert.equal(loadScreen(fake({ "project-lens.screen": v })), v);
});

test("loadScreen: なくした ToDo タブ（保存済みの \"todo\"）は、既定の gantt に戻る", () => {
  assert.ok(!SCREENS.includes("todo"));
  assert.equal(loadScreen(fake({ "project-lens.screen": "todo" })), "gantt");
});

test("saveScreen→loadScreen で往復でき、保存できなくても落ちない", () => {
  const s = fake();
  saveScreen("schedule", s);
  assert.equal(loadScreen(s), "schedule");
  assert.doesNotThrow(() => saveScreen("schedule", boom));
});

test("loadInboxDraft / saveInboxDraft: 依頼の下書きを往復でき、無い・壊れた・storage が使えないときは空。保存の失敗で落ちない", () => {
  const s = fake();
  assert.equal(loadInboxDraft(s), "");
  saveInboxDraft("AA-0003 が 5 日遅れた\n次の行", s);
  assert.equal(loadInboxDraft(s), "AA-0003 が 5 日遅れた\n次の行");
  saveInboxDraft("", s);
  assert.equal(loadInboxDraft(s), "");
  assert.equal(loadInboxDraft(boom), "");
  assert.equal(loadInboxDraft(null), "");
  assert.doesNotThrow(() => saveInboxDraft("x", boom));
});

// ---- 設定タブの節の開閉の保存 ----
import { SETTINGS_FOLDS, loadSettingsClosed, saveSettingsClosed } from "../plugins/project-lens/src/ui/prefs.js";

test("loadSettingsClosed: 保存が無い・壊れている・形が違う・storage が使えないときは、閉じている節なし（すべて開く）", () => {
  assert.deepEqual(loadSettingsClosed(fake()), []);
  assert.deepEqual(loadSettingsClosed(fake({ "project-lens.settingsClosed": "{oops" })), []);
  assert.deepEqual(loadSettingsClosed(fake({ "project-lens.settingsClosed": JSON.stringify({ basic: true }) })), []);
  assert.deepEqual(loadSettingsClosed(boom), []);
  assert.deepEqual(loadSettingsClosed(null), []);
});

test("loadSettingsClosed: 節の ID だけを採用し、順序は SETTINGS_FOLDS に揃える", () => {
  const s = fake({ "project-lens.settingsClosed": JSON.stringify(["wbs", "x", 5, "basic", "wbs"]) });
  assert.deepEqual(loadSettingsClosed(s), ["basic", "wbs"]);
  assert.deepEqual(SETTINGS_FOLDS, ["basic", "days", "nat", "hol", "wrk", "rules", "cal", "wbs"]);
});

test("saveSettingsClosed→loadSettingsClosed で往復でき、保存できなくても落ちない", () => {
  const s = fake();
  saveSettingsClosed(["hol", "rules"], s);
  assert.deepEqual(loadSettingsClosed(s), ["hol", "rules"]);
  assert.doesNotThrow(() => saveSettingsClosed(["hol"], boom));
});

test("loadStartup: 保存が無い・壊れた値・一覧に無い値・storage が使えないときは last。schedule は採用する", () => {
  assert.equal(loadStartup(fake()), "last");
  assert.equal(loadStartup(fake({ "project-lens.startup": "{oops" })), "last");
  assert.equal(loadStartup(fake({ "project-lens.startup": "board" })), "last");
  assert.equal(loadStartup(fake({ "project-lens.startup": "__proto__" })), "last");
  assert.equal(loadStartup(boom), "last");
  assert.equal(loadStartup(null), "last");
  assert.equal(loadStartup(fake({ "project-lens.startup": "schedule" })), "schedule");
});

test("saveStartup→loadStartup で往復でき、保存できなくても落ちない", () => {
  const s = fake();
  saveStartup("schedule", s);
  assert.equal(loadStartup(s), "schedule");
  saveStartup("last", s);
  assert.equal(loadStartup(s), "last");
  assert.doesNotThrow(() => saveStartup("schedule", boom));
});
