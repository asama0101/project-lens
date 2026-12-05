// ドラッグ&ドロップの「どこへ落とすと何が起きるか」の判断。DOM には触れない（落とし先の読み取りは app.js）。データは変えない。
import { toMin, toHHMM } from "../core/dates.js";
import { allSessions, ownerOf, addSession, moveSession } from "../core/sessions.js";
import { updateMeeting } from "../core/schedule.js";
import { groupSections } from "../core/groups.js";
import { moveTask, moveSection, moveChecklistItem, moveProjectTo } from "./edit.js";
import { snapStart } from "./views/schedule.js";
import { BOARD_COLS } from "./views/board.js";
import { fmtMD, hm } from "./common.js";

/** 試しに当てた結果が元と同じか。投げたとき（完了・中止したプロジェクトなど）も「動かない」として true（落とし先にしない） */
const unchanged = (data, fn) => { try { return fn() === data; } catch { return true; } };

/** { data, error } を返す編集関数を、apply に渡せる形（data → data）にする */
export const asEdit = (fn) => (d) => { const r = fn(d); if (r.error) throw new Error(r.error); return r.data; };

/**
 * 枠・会議・タスクのドロップ先の判定。drag: { kind: "mtg" | "sess" | "task", id }。date: 落とす日、at: 落とした位置の時刻（分）。
 * 戻り値: { st, end, error?, warning, next（data → data）, msg }
 */
export function planDropAt(data, drag, { date, at }, now) {
  if (drag.kind === "mtg") {
    const m = data.events.find((o) => o.id === drag.id), dur = toMin(m.end) - toMin(m.start), st = snapStart(at, dur);
    const clash = allSessions(data).some((s) => s.date === date && toMin(s.start) < st + dur && toMin(s.end) > st);
    return { st, end: st + dur, warning: clash ? "配置済みの枠と重なっています" : "", next: (d) => updateMeeting(d, m.id, { date, start: toHHMM(st), end: toHHMM(st + dur) }), msg: `会議「${m.title}」を ${fmtMD(date)} ${hm(st)} に移動しました` };
  }
  if (drag.kind === "sess") {
    const s = allSessions(data).find((x) => x.id === drag.id), dur = toMin(s.end) - toMin(s.start), st = snapStart(at, dur);
    const to = { date, start: toHHMM(st) };
    const r = moveSession(data, s.id, to, now);
    return { st, end: st + dur, error: r.error, warning: r.warning, next: asEdit((d) => moveSession(d, s.id, to, now)), msg: `${s.title} を ${fmtMD(date)} ${hm(st)} に移動しました` };
  }
  const st = snapStart(at, 60);
  const did = drag.id, put = { date, start: toHHMM(st), end: toHHMM(st + 60) };
  const r = addSession(data, did, put);
  return { st, end: st + 60, error: r.error, warning: r.warning, next: asEdit((d) => addSession(d, did, put)), msg: `${ownerOf(data, did)?.item.title ?? did} を ${fmtMD(date)} ${hm(st)} に予定として配置しました` };
}

/**
 * タスクの並べ替えの落とし先。rows: 同じ親の行を上から順に並べた { id, pid, g, sg }（タスク行は id、見出し行は pid と g・sg を持つ）。
 * i: 落とした行の位置、upper: 行の上半分に落としたか。moveTask に渡す指定（pos つき）を返す。落とせない・動かないときは null
 */
export function planOrderAt(data, dragId, rows, i, upper) {
  const here = rows[i];
  const dragged = data.tasks.find((t) => t.id === dragId);
  const target = here.id ? data.tasks.find((t) => t.id === here.id) : null;
  const pid = target ? target.projectId : here.pid;
  if (!dragged || !pid || pid !== dragged.projectId) return null;
  // その行より下で、同じセクションの先頭のタスク行（見出しに当たったらなし）
  const nextTaskId = () => { for (const r of rows.slice(i + 1)) { if (r.id) return r.id; if (r.pid) return null; } return null; };
  let plan;
  if (target) {
    plan = upper
      ? { beforeId: target.id, pos: "before" }
      : { beforeId: nextTaskId(), group: target.group ?? "", subgroup: target.subgroup ?? "", pos: "after" };
  } else {
    plan = { beforeId: nextTaskId(), group: here.g, subgroup: here.sg, pos: "after" }; // 見出しへ落とすと、そのセクションの先頭
  }
  if (unchanged(data, () => moveTask(data, dragId, plan))) return null;
  return plan;
}

/**
 * 見出しの並び替えの落とし先。unit: { kind, group, subgroup, pid }（pid は動かす見出しのプロジェクト。落とした行のプロジェクトと違えば null）、rows・i・upper は planOrderAt と同じ（落とした行から、プロジェクトと落とし先の大項目・中項目を読む）。
 * moveSection に渡す { beforeGroup, beforeSubgroup }（null は末尾）を返す。動かせない・動かないときは null
 */
export function planSectionOrderAt(data, unit, rows, i, upper) {
  const here = rows[i];
  const target = here.id ? data.tasks.find((t) => t.id === here.id) : null;
  const pid = target ? target.projectId : here.pid;
  const g = target ? (target.group ?? "") : here.g, sg = target ? (target.subgroup ?? "") : here.sg;
  if (!pid || !unit.pid || pid !== unit.pid || !unit.group) return null;
  const secs = groupSections(data.tasks.filter((t) => t.projectId === pid));
  const at = secs.findIndex((s) => s.group === g && s.subgroup === sg);
  if (at < 0) return null;
  let plan;
  if (unit.kind === "subgroup") {
    if (g !== unit.group) return null;
    const next = secs[at + 1];
    plan = { beforeGroup: g, beforeSubgroup: upper ? sg : next && next.group === g ? next.subgroup : null };
  } else {
    const next = upper ? secs[at] : secs.slice(at + 1).find((s) => s.group !== g);
    plan = { beforeGroup: next?.group || null, beforeSubgroup: null };
  }
  return unchanged(data, () => moveSection(data, pid, unit, plan)) ? null : plan;
}

/**
 * 見出しの並び替えの線の位置。rows は planSectionOrderAt と同じ、plan はその戻り値。落とした行でなく、実際に入る境目に出す:
 * 入る前の見出し行の上（{ i, pos: "before" }）。末尾へ入るときは、大項目は「大項目なし」の見出し、中項目はその大項目の次の見出しの上。
 * その見出しがなければ、そのプロジェクトの最後の行の下（pos: "after"）
 */
export function sectionDropMark(rows, unit, plan) {
  const heads = rows.map((r, i) => ({ ...r, i })).filter((r) => !r.id && r.pid === unit.pid);
  let h;
  if (unit.kind === "subgroup") {
    if (plan.beforeSubgroup !== null) h = heads.find((r) => r.g === unit.group && r.sg === plan.beforeSubgroup);
    else h = heads.slice(heads.findLastIndex((r) => r.g === unit.group) + 1)[0];
  } else h = heads.find((r) => r.g === (plan.beforeGroup ?? ""));
  return h ? { i: h.i, pos: "before" } : { i: rows.findLastIndex((r) => r.id || r.pid === unit.pid), pos: "after" };
}

/**
 * チェックリストの項目の落とし先。ckIds: 同じタスクの項目 ID を上から順に並べたもの、i: 落とした項目の位置、upper: 上半分か。
 * 上半分ならその前、下半分なら次の項目の前（なければ末尾）。動かない・落とせないときは null
 */
export function planCkOrderAt(data, tid, iid, ckIds, i, upper) {
  const beforeId = upper ? ckIds[i] : (ckIds[i + 1] ?? null);
  if (beforeId === iid || unchanged(data, () => moveChecklistItem(data, tid, iid, beforeId))) return null;
  return { beforeId, pos: upper ? "before" : "after" };
}

/**
 * プロジェクトの並べ替えの窓の落とし先。ids: 窓の行のプロジェクト ID を上から順に並べたもの、i: 落とした行の位置、upper: 上半分か。
 * 上半分ならその前、下半分なら次の行の前（なければ末尾）。完了・中止も動かす。動かない・落とせないときは null
 */
export function planProjOrderAt(data, pid, ids, i, upper) {
  const beforeId = upper ? ids[i] : (ids[i + 1] ?? null);
  if (unchanged(data, () => moveProjectTo(data, pid, { beforeId }))) return null;
  return { beforeId, pos: upper ? "before" : "after" };
}

/** ボードのカードの落とし先。col: 落とした列の状態。ボードの列で、いまと違う状態ならその状態、動かない・落とせないときは null */
export function planStatusAt(data, id, col) {
  const t = data.tasks.find((x) => x.id === id);
  return t && BOARD_COLS.includes(col) && t.status !== col ? col : null;
}
