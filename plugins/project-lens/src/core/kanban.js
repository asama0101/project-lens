// かんばんの列の計算。保存せず、タスクと今日から、その場で求める純関数。
// 列は KANBAN_STATUSES の 4 つ（Cancelled は出さない）。進行中でないプロジェクトのタスクは出さない。
// Done は doneAt が今日から DONE_DAYS 日以内のものだけ（doneAt がないものは出さない）。
// 列の中は期限の昇順（期限なしは最後）、同じなら ID の昇順。
import { isTaskInactive } from "./schema.js";
import { diffDays } from "./dates.js";

export const KANBAN_STATUSES = ["To Do", "In Progress", "Waiting", "Done"];
export const DONE_DAYS = 14;

const byDue = (a, b) => {
  if (a.due !== b.due) return a.due == null ? 1 : b.due == null ? -1 : a.due < b.due ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** かんばんの列（status・tasks）。projectId は "all"・プロジェクト ID・"none"（projectId が null のタスク） */
export const kanbanColumns = (data, today, projectId = "all") => {
  const shown = (t) => {
    if (t.status === "Cancelled" || isTaskInactive(data, t)) return false;
    if (projectId === "none" ? t.projectId != null : projectId !== "all" && t.projectId !== projectId) return false;
    if (t.status === "Done") {
      if (t.doneAt == null) return false;
      const days = diffDays(today, t.doneAt);
      return days >= 0 && days <= DONE_DAYS;
    }
    return true;
  };
  const tasks = data.tasks.filter(shown);
  return KANBAN_STATUSES.map((status) => ({ status, tasks: tasks.filter((t) => t.status === status).sort(byDue) }));
};
