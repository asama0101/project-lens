// 画面の表示の好み（この週のタスク候補・スケジュールの参加しない会議・週表示の期限の行・ガントの完了したタスクを出す／隠す・完了したプロジェクトを出す／隠す）。データではないので、ブラウザ（localStorage）に保存する。
// localStorage が使えない・壊れているときは、既定のまま動く。

const KEY = "project-lens.prefs";
// showPrio は、スケジュールでは使わない。保存済みの値を壊さないため、キーを残す
export const DEFAULT_PREFS = { showPrio: true, showSkipped: false, showDue: true, hideDone: false, showClosed: false };

/** localStorage。サイトのデータが止められているなど、使えないときは null */
const browserStorage = () => {
  try { return window.localStorage; } catch { return null; }
};
/** 保存した JSON。無い・壊れている・storage が使えないときは null */
function readJson(storage, key) {
  try { return JSON.parse(storage?.getItem(key) ?? "null"); } catch { return null; }
}
/** 保存する。保存できない環境では、黙って諦める */
function write(storage, key, text) {
  try { storage?.setItem(key, text); } catch { /* 保存できない環境 */ }
}

/** 保存された好み（真偽値のキーだけ採用）。保存が無い・壊れている・storage が使えないときは既定 */
export function loadPrefs(storage = browserStorage()) {
  const v = readJson(storage, KEY), out = { ...DEFAULT_PREFS };
  for (const k of Object.keys(DEFAULT_PREFS)) if (typeof v?.[k] === "boolean") out[k] = v[k];
  return out;
}

export const savePrefs = (prefs, storage = browserStorage()) => write(storage, KEY, JSON.stringify(prefs));

// 前回開いていたタブ。文字列なので、好み（真偽値だけ）とは別の保存先にする。一覧に無い値（なくした ToDo タブの "todo"・ボードタブの "board" を含む）は、既定の gantt にする。
const SCREEN_KEY = "project-lens.screen";
export const SCREENS = ["schedule", "gantt", "list", "kanban", "workload", "settings"];

export function loadScreen(storage = browserStorage()) {
  try { const v = storage?.getItem(SCREEN_KEY); return SCREENS.includes(v) ? v : "gantt"; } catch { return "gantt"; }
}

export const saveScreen = (screen, storage = browserStorage()) => write(storage, SCREEN_KEY, screen);

// 起動時の画面。"last" は前回の画面（loadScreen）、"schedule" は毎回スケジュール。一覧に無い値は "last"。
const STARTUP_KEY = "project-lens.startup";
const STARTUPS = ["last", "schedule"];

export function loadStartup(storage = browserStorage()) {
  try { const v = storage?.getItem(STARTUP_KEY); return STARTUPS.includes(v) ? v : "last"; } catch { return "last"; }
}

export const saveStartup = (value, storage = browserStorage()) => write(storage, STARTUP_KEY, value);

// Claude Code への依頼の下書き。送るまで、入力の途中の文章を、このブラウザに覚える（閉じても残る）。
const DRAFT_KEY = "project-lens.inboxDraft";

export function loadInboxDraft(storage = browserStorage()) {
  try { return storage?.getItem(DRAFT_KEY) ?? ""; } catch { return ""; }
}

export const saveInboxDraft = (text, storage = browserStorage()) => write(storage, DRAFT_KEY, text);

// 設定タブで閉じている節。次に開いたとき同じ開閉から始められるように覚える。保存が無いときはすべて開いている。
const FOLD_KEY = "project-lens.settingsClosed";
export const SETTINGS_FOLDS = ["basic", "days", "nat", "hol", "wrk", "rules", "cal", "wbs"];

/** 閉じている節の ID の配列。節の ID 以外・形が違う値は捨てる */
export function loadSettingsClosed(storage = browserStorage()) {
  const v = readJson(storage, FOLD_KEY);
  return Array.isArray(v) ? SETTINGS_FOLDS.filter((id) => v.includes(id)) : [];
}

export const saveSettingsClosed = (ids, storage = browserStorage()) => write(storage, FOLD_KEY, JSON.stringify(ids));
