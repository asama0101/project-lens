// クリティカルパス（前のタスクでつながる、最も日数の長い経路）の算出（純関数）
import { diffDays } from "./dates.js";
import { taskStart } from "./metrics.js";

/** taskStart から期限までの日数（期限の日を含む）。開始が期限以後なら 1 */
export function taskDays(data, task) {
  return Math.max(1, diffDays(task.due, taskStart(data, task.id)) + 1);
}

/**
 * プロジェクトの、前のタスクの辺と、赤い経路（critical）。
 * 日数の計算（F・G）には Cancelled を入れない。前のタスクが Cancelled なら、無いものとして扱う（飛ばしてつながない）。
 */
export function criticalPath(data, projectId) {
  const tasks = data.tasks.filter((t) => t.projectId === projectId);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const edges = [];
  for (const t of tasks) for (const p of t.predecessors ?? []) if (byId.has(p)) edges.push({ from: p, to: t.id, critical: false });
  const live = (id) => byId.get(id).status !== "Cancelled";
  const days = new Map(tasks.map((t) => [t.id, taskDays(data, t)]));
  const memo = (next) => {
    const cache = new Map();
    const f = (id) => {
      if (!cache.has(id)) cache.set(id, days.get(id) + Math.max(0, ...next(id).filter(live).map(f)));
      return cache.get(id);
    };
    return f;
  };
  const F = memo((id) => edges.filter((e) => e.to === id).map((e) => e.from));
  const G = memo((id) => edges.filter((e) => e.from === id).map((e) => e.to));
  const level = new Map(); // level は Cancelled も数える（F・G は除く）
  const levelOf = (id) => {
    if (!level.has(id)) level.set(id, Math.max(-1, ...edges.filter((e) => e.to === id).map((e) => levelOf(e.from))) + 1);
    return level.get(id);
  };
  const connected = new Set(edges.flatMap((e) => [e.from, e.to]));
  const alive = tasks.filter((t) => connected.has(t.id) && live(t.id));
  const total = Math.max(0, ...alive.map((t) => F(t.id)));
  const isCritical = (id) => connected.has(id) && live(id) && F(id) + G(id) - days.get(id) === total;
  for (const e of edges) e.critical = live(e.from) && live(e.to) && isCritical(e.from) && isCritical(e.to) && F(e.from) + G(e.to) === total;
  const nodes = tasks
    .filter((t) => connected.has(t.id))
    .map((t) => ({ id: t.id, title: t.title, status: t.status, days: days.get(t.id), level: levelOf(t.id), critical: isCritical(t.id) }));
  return { nodes, edges, total };
}
