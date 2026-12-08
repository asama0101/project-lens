// 稼働の集計（純関数）: 実績の作業枠（タスク）と、確認済みで参加する会議の時間をプロジェクト別に集める。
import { addDays, toMin, weekday } from "./dates.js";
import { allSessions, actualSlots, actualSpans, sessionKind } from "./sessions.js";
import { meetingActualSpan, meetingKind } from "./schedule.js";

export const hours = (x) => (toMin(x.end) - toMin(x.start)) / 60;
const inRange = (d, r) => !r || (d >= r.start && d <= r.end);
const sumBy = (list, f) => list.reduce((a, x) => a + f(x), 0);

/** 実績の区間（タスク）。範囲は区間の日付で絞る */
const actualSessions = (data, range) => actualSpans(data).filter((s) => inRange(s.date, range));
const meetingHours = (m) => hours(meetingActualSpan(m));
/** 稼働の集計に数える会議（確認済みで、「参加しない」でない）。実績の日付・開始（meetingActualSpan）の昇順 */
export const periodMeetings = (data, range) => data.events.filter((m) => m.confirmed === true && !m.skip && inRange(m.date, range))
  .sort((a, b) => a.date.localeCompare(b.date) || meetingActualSpan(a).start.localeCompare(meetingActualSpan(b).start));

/** タスクの、範囲内の実績の区間（実績だけの枠は kind: "actual"、予定の枠の actual は kind: "planned"）。日付・開始の昇順 */
export function periodActuals(data, taskId, range) {
  const t = data.tasks.find((x) => x.id === taskId);
  return (t?.sessions ?? []).flatMap((s) => {
    const a = s.kind === "actual" ? s : s.kind === "planned" ? s.actual : undefined;
    return a && inRange(a.date, range) ? [{ sessionId: s.id, date: a.date, start: a.start, end: a.end, kind: s.kind }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

/** 全期間の、プロジェクトの稼働時間（h）: タスク（実績の作業枠）と会議（確認済み・参加するもの） */
export function projectHours(data, projectId) {
  return {
    task: sumBy(actualSessions(data).filter((s) => s.projectId === projectId), hours),
    meeting: sumBy(periodMeetings(data).filter((m) => m.projectId === projectId), meetingHours),
  };
}

/**
 * 期間内の稼働。rows は data.projects の順（0 時間でも出す）。unassigned は、プロジェクト未設定（null・存在しない）の実績の作業枠（task）と会議（meeting）。
 * unconfirmed は、期間内で過ぎたのに未確認の作業枠と会議の件数（now があるときだけ数える。内訳は unconfirmedTasks・unconfirmedMeetings）
 */
export function workload(data, range, now) {
  const ids = new Set(data.projects.map((p) => p.id));
  const sessions = actualSessions(data, range);
  const meetings = periodMeetings(data, range);
  const rows = data.projects.map((p) => {
    const task = sumBy(sessions.filter((s) => s.projectId === p.id), hours);
    const meeting = sumBy(meetings.filter((m) => m.projectId === p.id), meetingHours);
    return { projectId: p.id, task, meeting, total: task + meeting };
  });
  const unassigned = { task: sumBy(sessions.filter((s) => !ids.has(s.projectId)), hours), meeting: sumBy(meetings.filter((m) => !ids.has(m.projectId)), meetingHours) };
  let unconfirmedTasks = 0, unconfirmedMeetings = 0;
  if (now) {
    const actuals = actualSlots(data);
    unconfirmedTasks = allSessions(data).filter((s) => inRange(s.date, range) && sessionKind(s, now, actuals) === "unconfirmed").length;
    unconfirmedMeetings = data.events.filter((m) => inRange(m.date, range) && meetingKind(m, now) === "unconfirmed").length;
  }
  return { rows, unassigned, total: sumBy(rows, (r) => r.total) + unassigned.task + unassigned.meeting, unconfirmed: unconfirmedTasks + unconfirmedMeetings, unconfirmedTasks, unconfirmedMeetings };
}

/** 日（その日だけ）・週（月曜〜日曜）・月（月初〜月末）の範囲 */
export function periodRange(period, date) {
  if (period === "day") return { start: date, end: date };
  if (period === "week") {
    const start = addDays(date, -((weekday(date) + 6) % 7));
    return { start, end: addDays(start, 6) };
  }
  const [y, m] = date.split("-").map(Number);
  const start = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
  const next = m === 12 ? `${String(y + 1).padStart(4, "0")}-01-01` : `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-01`;
  return { start, end: addDays(next, -1) };
}
