// 1 つのデータ（メモリ上の形）と、共有ファイル（data.json）・個人ファイル（personal.json）の間の変換。純関数。
// 入力は変えず、新しいオブジェクトを返す。
import { LEGACY_PROJECT_STATUS, CALENDAR_FILTER_KEYS } from "./schema.js";

const PERSONAL_SETTINGS = ["holidays", "workdays", ...CALENDAR_FILTER_KEYS];

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));

/** 共有ファイルと個人ファイルへ分ける。共有の設定は、個人の設定のキー以外すべて（未知のキーも共有）。入力に todos があっても、どちらにも書かない */
export function splitData(data) {
  const { tasks, events, inbox, settings = {}, orphanSessions, todos, reviews, running, chaseDrafts, ...rest } = data; // todos（廃止した ToDo）は捨てる
  const sessions = [];
  const sharedTasks = (tasks ?? []).map(({ sessions: ss, ...t }) => {
    for (const s of ss ?? []) sessions.push({ ...s, taskId: t.id });
    return t;
  });
  for (const s of orphanSessions ?? []) sessions.push({ ...s });
  const personalSettings = pick(settings, PERSONAL_SETTINGS);
  const sharedSettings = Object.fromEntries(Object.entries(settings).filter(([k]) => !PERSONAL_SETTINGS.includes(k)));
  const shared = { ...rest, tasks: sharedTasks, settings: sharedSettings };
  const personal = { version: data.version, sessions, events: events ?? [], settings: personalSettings, ...(inbox !== undefined ? { inbox } : {}), ...(running !== undefined ? { running } : {}), ...(reviews && Object.keys(reviews).length ? { reviews } : {}), ...(chaseDrafts && Object.keys(chaseDrafts).length ? { chaseDrafts } : {}) };
  return { shared, personal };
}

/** 2 つのファイルを 1 つのデータへ戻す。共有に無い taskId の枠は orphanSessions に入れる。廃止したプロジェクトの状態（計画中・中止）とタスクの状態（Cancelled）は今の状態にし、廃止したタスクの重要（important）は捨てる（次の保存で書き換わる） */
export function mergeData(shared, personal) {
  const ids = new Set(shared.tasks.map((t) => t.id));
  // 個人ファイルに残っている、廃止した ToDo（personal.todos）と、その ToDo の枠は捨てる（orphanSessions にも入れない）。保存し直すと消える
  const todoIds = new Set((Array.isArray(personal.todos) ? personal.todos : []).map((t) => t?.id));
  const byTask = new Map();
  const orphans = [];
  for (const s of personal.sessions ?? []) {
    const { taskId, ...session } = s;
    if (!ids.has(taskId)) { if (!todoIds.has(taskId)) orphans.push({ ...session, taskId }); continue; }
    if (!byTask.has(taskId)) byTask.set(taskId, []);
    byTask.get(taskId).push(session);
  }
  const { inbox, events, running } = personal;
  return {
    ...shared,
    projects: shared.projects.map((p) => (Object.hasOwn(LEGACY_PROJECT_STATUS, p?.status) ? { ...p, status: LEGACY_PROJECT_STATUS[p.status] } : p)),
    tasks: shared.tasks.map(({ important: _, ...t }) => ({ ...t, sessions: byTask.get(t.id) ?? [] })),
    reviews: personal.reviews ?? {},
    ...(personal.chaseDrafts && Object.keys(personal.chaseDrafts).length ? { chaseDrafts: personal.chaseDrafts } : {}),
    events: events ?? [],
    settings: { ...(shared.settings ?? {}), ...(personal.settings ?? {}) },
    ...(inbox !== undefined ? { inbox } : {}),
    ...(running !== undefined ? { running } : {}),
    ...(orphans.length ? { orphanSessions: orphans } : {}),
  };
}

export function removeOrphanSessions(data) {
  return { ...data, orphanSessions: [] };
}

export function emptyPersonal() {
  return { version: 1, sessions: [], events: [], settings: {} };
}

const checkShape = (x, name, keys) => {
  for (const k of keys) if (!Array.isArray(x?.[k])) throw new Error(`${name}のデータの形が違います（${k} がありません）`);
};
/** 作業枠（tasks[].sessions）・予定（events）を含む、分割前の 1 ファイルの data.json か。splitData は共有ファイルにどちらも書かない */
export const isOldShared = (x) => "events" in x || x.tasks.some((t) => t && typeof t === "object" && "sessions" in t);
/** 旧形式は読まない（読むと、個人の作業枠・予定が空のデータになり、次の保存で共有ファイルから消える。移行は持たない） */
export const checkSharedShape = (x) => {
  checkShape(x, "data.json", ["projects", "tasks", "changeLog"]);
  if (isOldShared(x)) throw new Error("作業枠・予定を含む 1 ファイルの旧形式の data.json です。personal.json へ手で分けてください");
};
export const checkPersonalShape = (x) => checkShape(x, "personal.json", ["sessions", "events"]);

/** 直接保存できないブラウザの「JSON を書き出す」: ダウンロードする 2 つのファイル（名前は固定） */
export function exportFiles(data) {
  const { shared, personal } = splitData(data);
  return [["data.json", shared], ["personal.json", personal]].map(([name, obj]) => ({ name, text: JSON.stringify(obj, null, 2) + "\n" }));
}

/** 直接開けないブラウザで選んだファイルの中身（文字列。names は、同じ順のファイル名）から、共有・個人を形で見分けて 1 つのデータにする。ちょうど共有 1・個人 1 でなければ例外 */
export function dataFromTexts(texts, names = []) {
  const shared = [], personal = [];
  for (const [i, t] of texts.entries()) {
    let x;
    try { x = JSON.parse(t); } catch { throw new Error(`JSON として読めません（${names[i] ?? `${i + 1} つ目のファイル`}）`); }
    if (Array.isArray(x?.projects)) shared.push(x); else personal.push(x);
  }
  if (shared.length !== 1 || personal.length !== 1) throw new Error("共有ファイル（data.json）と個人ファイル（personal.json）を 1 つずつ選んでください");
  checkSharedShape(shared[0]);
  checkPersonalShape(personal[0]);
  return mergeData(shared[0], personal[0]);
}
