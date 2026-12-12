// 画面からの編集（追加・削除・更新）。すべて不変更新で、不正な入力は例外にする（呼び出し側が理由を表示する）。
import { addDays, diffDays, isDate, isWeekend, nowLocal, followEndDate } from "../core/dates.js";
import { calendarOf } from "../core/holidays.js";
import { taskStart } from "../core/metrics.js";
import { groupSections } from "../core/groups.js";
import { addActual, setActual, allSessions, futurePlanned, removeSession, retimeSession, clearActual, sessionKind, actualSlots } from "../core/sessions.js";
import { nextChecklistId } from "../core/checklist.js";
import { isRepeat, nextRepeatDue } from "../core/repeat.js";
import { HOLIDAY_KINDS, CALENDAR_FILTER_KEYS, isClosed, isTaskLocked, lockReason, lockReasonOfProject, editLockReason, DONE_LOCK_REASON } from "../core/schema.js";

/** 完了したプロジェクトの拒否の理由（lockReason・lockReasonOfProject の戻り値）があれば、それで投げる */
const refuse = (reason) => {
  if (reason) throw new Error(reason);
};
/** allowDone: Done のタスクでも通す（メモ・状態の変更、Done にする流れの中の処理、作業中の欄・作業中の帯のチェック）。閉じたプロジェクトは、これでも通さない */
const mapTask = (data, id, fn, { allowDone = false } = {}) => {
  const cur = data.tasks.find((t) => t.id === id);
  if (!cur) throw new Error(`タスク ${id} がありません`);
  refuse(allowDone ? lockReason(data, cur) : editLockReason(data, cur));
  return { ...data, tasks: data.tasks.map((t) => (t.id === id ? fn(t) : t)) };
};
/** guard が false のときだけ、閉じたプロジェクトも直せる（状態だけを変える updateProject の再開） */
const mapProject = (data, id, fn, guard = true) => {
  const cur = data.projects.find((p) => p.id === id);
  if (!cur) throw new Error(`プロジェクト ${id} がありません`);
  if (guard) refuse(lockReasonOfProject(cur));
  return { ...data, projects: data.projects.map((p) => (p.id === id ? fn(p) : p)) };
};
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** このタスクの次のタスク（推移的）の ID 集合 */
function downstream(data, id) {
  const down = new Set();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    for (const t of data.tasks) {
      if ((t.predecessors ?? []).includes(cur) && !down.has(t.id)) { down.add(t.id); stack.push(t.id); }
    }
  }
  return down;
}

/** 前のタスクにできるタスク（プロジェクトなしのタスクには付けられないので空。同一プロジェクトで、自分・既に前のタスク・自分の次のタスクを除く。循環を作らせない） */
export function predecessorCandidates(data, taskId) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (t.projectId == null) return [];
  const down = downstream(data, taskId);
  return data.tasks
    .filter((u) => u.projectId === t.projectId && u.id !== taskId && !(t.predecessors ?? []).includes(u.id) && !down.has(u.id))
    .map((u) => u.id);
}

/**
 * patch: title / status / due / start / memo / group / subgroup / predecessors / waitingOn
 * 状態を Done にすると doneAt に today、他へ戻すと null。Waiting は待ち先が必須で、外れると waitingOn は null。
 */
export function updateTask(data, taskId, patch, today = nowLocal().date) {
  // Done のタスクは、メモと状態（Waiting に戻すときの待ち先を含む）の変更だけ通す。ほかのキーを含むパッチは、まるごと断る
  const cur = data.tasks.find((t) => t.id === taskId);
  const allowDone = !!cur && isClosed(cur) && Object.keys(patch).every((k) => k === "memo" || k === "status" || (k === "waitingOn" && "status" in patch));
  return mapTask(data, taskId, (t) => {
    const n = { ...t };
    if ("title" in patch) {
      const title = String(patch.title ?? "").trim();
      if (!title) throw new Error("件名を入力してください");
      n.title = title;
    }
    if ("due" in patch) {
      if (!isDate(patch.due)) throw new Error("期限は YYYY-MM-DD の形式で入力してください");
      n.due = patch.due;
    }
    if ("start" in patch) {
      if (patch.start != null && patch.start !== "" && !isDate(patch.start)) throw new Error("開始日は YYYY-MM-DD の形式で入力してください");
      n.start = patch.start || null;
      // 新しい開始が元の期限より後なら、期限が期間を保って動く（patch に期限があるときは、その期限を使う）
      if (n.start && !("due" in patch) && isDate(t.due)) n.due = followEndDate(t.start || taskStart(data, taskId), t.due, n.start);
    }
    if ("repeat" in patch) {
      const r = patch.repeat;
      if (r == null) delete n.repeat;
      else if (!isRepeat(r)) throw new Error("繰り返しは、毎週か、毎月（1〜31 日）で指定してください");
      else n.repeat = { unit: r.unit, ...(r.unit === "month" ? { day: r.day } : {}), ...(t.repeat?.spawned ? { spawned: t.repeat.spawned } : {}) };
    }
    if ("memo" in patch) n.memo = String(patch.memo ?? "");
    for (const k of ["group", "subgroup"]) if (k in patch) n[k] = String(patch[k] ?? "").trim() || null;
    if ("predecessors" in patch) {
      const ids = [...new Set(patch.predecessors)];
      if (ids.length && t.projectId == null) throw new Error("プロジェクトなしのタスクには前のタスクを付けられません");
      for (const id of ids) {
        if (!data.tasks.some((x) => x.id === id)) throw new Error(`前のタスク ${id} がありません`);
        if (id === taskId || downstream(data, taskId).has(id)) throw new Error(`${id} を前のタスクにすると循環します`);
      }
      n.predecessors = ids;
    }
    if ("status" in patch) {
      n.status = patch.status;
      n.doneAt = patch.status === "Done" ? (t.status === "Done" && t.doneAt ? t.doneAt : today) : null; // すでに Done なら、元の完了日を保つ
    }
    if (n.status === "Waiting") {
      const w = "waitingOn" in patch ? patch.waitingOn : t.waitingOn;
      if (w && String(w.party ?? "").trim()) {
        n.waitingOn = { party: String(w.party).trim(), since: w.since ?? t.waitingOn?.since ?? today };
        const expected = "expected" in w ? w.expected : t.waitingOn?.expected;
        if (expected) {
          if (!isDate(expected)) throw new Error("回答予定日は YYYY-MM-DD の形式で入力してください");
          n.waitingOn.expected = expected;
        }
      }
      else if ("status" in patch || "waitingOn" in patch) throw new Error("Waiting にするときは待ち先を入力してください");
      else n.waitingOn = t.waitingOn; // 既存データの待ち先なしは、他の項目の編集を妨げない(validate が警告する)
    } else {
      n.waitingOn = null;
    }
    if (n.start && n.start > n.due) throw new Error("開始日は期限以前にしてください");
    return n;
  }, { allowDone });
}

/** 催促を記録する: 待ち始めを today、回答予定日を today + days 日にする（待ち先は変えない）。days は 1〜30 の整数 */
export function markChased(data, taskId, days, today = nowLocal().date) {
  return mapTask(data, taskId, (t) => {
    if (t.status !== "Waiting") throw new Error("Waiting のタスクだけ、催促を記録できます");
    const party = String(t.waitingOn?.party ?? "").trim();
    if (!party) throw new Error("待ち先が空です。先に待ち先を入力してください");
    if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error("次の回答予定日は、1〜30 日後の整数で指定してください");
    return { ...t, waitingOn: { party, since: today, expected: addDays(today, days) } };
  });
}

// ---- チェックリスト（task.checklist = [{ id, text, done }]） ----
const itemText = (text) => {
  const s = String(text ?? "").trim();
  if (!s) throw new Error("項目を入力してください");
  return s;
};
const mapChecklist = (data, taskId, fn, opts) => mapTask(data, taskId, (t) => ({ ...t, checklist: fn(t.checklist ?? []) }), opts);
const needItem = (items, itemId) => {
  if (!items.some((c) => c.id === itemId)) throw new Error(`項目 ${itemId} がありません`);
};

/** 末尾に項目を足す。ID は、いまある最大番号 + 1（c1, c2…） */
export function addChecklistItem(data, taskId, text) {
  const s = itemText(text);
  return mapChecklist(data, taskId, (items) => [...items, { id: nextChecklistId(items), text: s, done: false }]);
}

/**
 * patch: { text?, done? }。opts.running: 作業中の欄（.runpane）・作業中の帯（.rb）のチェックから呼ぶときだけ true。作業中のタスクの「済み」の変更に限り、Done のタスクでも通す
 * （画面の状態ではなく、呼び出しの引数で決める。ガント・リストの窓から呼ぶ処理は渡さないので、Done のタスクは断る）
 */
export function updateChecklistItem(data, taskId, itemId, patch, { running = false } = {}) {
  const isRun = data.running?.kind === "task" && data.running.taskId === taskId;
  const allowDone = running && isRun && Object.keys(patch).every((k) => k === "done");
  return mapChecklist(data, taskId, (items) => {
    needItem(items, itemId);
    return items.map((c) => {
      if (c.id !== itemId) return c;
      const n = { ...c };
      if ("text" in patch) n.text = itemText(patch.text);
      if ("done" in patch) n.done = !!patch.done;
      return n;
    });
  }, { allowDone });
}

export function removeChecklistItem(data, taskId, itemId) {
  return mapChecklist(data, taskId, (items) => {
    needItem(items, itemId);
    return items.filter((c) => c.id !== itemId);
  });
}

/** itemId を beforeId の前へ（null は末尾）。動かしても並びが同じなら、同じ data を返す */
export function moveChecklistItem(data, taskId, itemId, beforeId = null) {
  const cur = data.tasks.find((t) => t.id === taskId)?.checklist ?? [];
  needItem(cur, itemId);
  if (beforeId !== null) needItem(cur, beforeId);
  if (beforeId === itemId) return data;
  const moving = cur.find((c) => c.id === itemId);
  const rest = cur.filter((c) => c.id !== itemId);
  const at = beforeId === null ? rest.length : rest.findIndex((c) => c.id === beforeId);
  const next = [...rest.slice(0, at), moving, ...rest.slice(at)];
  if (next.every((c, i) => c === cur[i])) return data;
  return mapChecklist(data, taskId, () => next);
}

/** 全項目を済みにする。allowDone は、Done にする流れ（applyStatus）の中だけ true */
export const checkAllChecklist = (data, taskId, { allowDone = false } = {}) => mapChecklist(data, taskId, (items) => items.map((c) => ({ ...c, done: true })), { allowDone });

/** 文言の一覧から、c1 から採番した項目を作る（空は除く）。addTask に付ける項目用 */
export const newChecklist = (texts) => texts.map((s) => s.trim()).filter(Boolean).map((text, i) => ({ id: `c${i + 1}`, text, done: false }));

/** patch: name / status / start / due / memo。完了したプロジェクトは、status と memo だけのパッチ（再開・メモ）なら直せる */
export function updateProject(data, projectId, patch) {
  const keys = Object.keys(patch);
  const openable = keys.length > 0 && keys.every((k) => k === "status" || k === "memo");
  return mapProject(data, projectId, (p) => {
    const n = { ...p };
    if ("name" in patch) {
      const name = String(patch.name ?? "").trim();
      if (!name) throw new Error("プロジェクト名を入力してください");
      n.name = name;
    }
    if ("status" in patch) n.status = patch.status;
    if ("memo" in patch) n.memo = String(patch.memo ?? "");
    for (const k of ["start", "due"]) {
      if (k in patch) {
        if (!isDate(patch[k])) throw new Error("日付は YYYY-MM-DD の形式で入力してください");
        n[k] = patch[k];
      }
    }
    if (n.start > n.due) throw new Error("開始日は期限以前にしてください");
    return n;
  }, !openable);
}

// ---- マイルストーン（日付昇順を保つ） ----
const sortedMs = (list) => [...list].sort(byDate);
const checkIndex = (p, index) => {
  if (!Number.isInteger(index) || index < 0 || index >= (p.milestones ?? []).length) throw new Error(`マイルストーン ${index} がありません`);
};
/** 編集の対象の位置。expect（押した時点の { name, date }）があれば、最新のデータから名前と日付で探し直す
 *  （保存の競合で当て直すとき、他の人が足した・消したマイルストーンで位置がずれても、別のものに当たらない）。見つからなければ throw。 */
const msIndex = (p, index, expect) => {
  if (!expect) { checkIndex(p, index); return index; }
  const i = (p.milestones ?? []).findIndex((m) => m.name === expect.name && m.date === expect.date);
  if (i < 0) throw new Error(`マイルストーン「${expect.name}」が見つかりません（他の変更で、名前か日付が変わったか、消えました）`);
  return i;
};

export function addMilestone(data, projectId, m) {
  if (!isDate(m.date)) throw new Error("日付は YYYY-MM-DD の形式で入力してください");
  return mapProject(data, projectId, (p) => ({ ...p, milestones: sortedMs([...(p.milestones ?? []), { name: m.name, date: m.date }]) }));
}

export function updateMilestone(data, projectId, index, patch, expect = null) {
  return mapProject(data, projectId, (p) => {
    index = msIndex(p, index, expect);
    const cur = p.milestones[index];
    const next = { name: cur.name, date: cur.date };
    if ("name" in patch) next.name = String(patch.name ?? "").trim() || cur.name;
    if ("date" in patch) {
      if (!isDate(patch.date)) throw new Error("日付は YYYY-MM-DD の形式で入力してください");
      next.date = patch.date;
    }
    return { ...p, milestones: sortedMs(p.milestones.map((m, i) => (i === index ? next : m))) };
  });
}

export function deleteMilestone(data, projectId, index, expect = null) {
  return mapProject(data, projectId, (p) => {
    index = msIndex(p, index, expect);
    return { ...p, milestones: p.milestones.filter((_, i) => i !== index) };
  });
}

export function moveMilestone(data, projectId, index, days, expect = null) {
  const ms = data.projects.find((p) => p.id === projectId)?.milestones ?? [];
  const cur = expect ? ms.find((m) => m.name === expect.name && m.date === expect.date) : ms[index];
  if (!cur) throw new Error(`マイルストーン ${index} がありません`);
  return updateMilestone(data, projectId, index, { date: addDays(cur.date, days) }, expect);
}

// ---- ガントのドラッグ ----
/** mode: "start" | "due" | "both"。前のタスクとの関係は見ない（開始を動かすと、その日が start として保存される） */
export function moveTaskDates(data, taskId, mode, days) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error(`タスク ${taskId} がありません`);
  if (editLockReason(data, t)) return { data, error: editLockReason(data, t) };
  if (!days) return { data };
  const patch = {};
  if (mode === "start" || mode === "both") patch.start = addDays(taskStart(data, taskId), days);
  if (mode === "due" || mode === "both") patch.due = addDays(t.due, days);
  // 開始だけを動かして期限を超えるときは、元の期間を保って期限も動かす（updateTask・編集の窓と同じ followEndDate。期限が空なら動かさない）
  if (mode === "start" && t.due) patch.due = followEndDate(taskStart(data, taskId), t.due, patch.start);
  if (patch.due && (patch.start ?? t.start ?? "") > patch.due) return { data, error: "開始日が期限より後になります" };
  return { data: mapTask(data, taskId, (x) => ({ ...x, ...patch })) };
}

/** 前のタスクを足す。開始日は触らない（指定してあれば、そのまま残る） */
export function addPredecessor(data, taskId, predId, today = nowLocal().date) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error(`タスク ${taskId} がありません`);
  return updateTask(data, taskId, { predecessors: [...(t.predecessors ?? []), predId] }, today);
}

/**
 * 表示順の入れ替え。beforeId のタスクの前へ入れ、そのタスクの大項目・中項目になる。
 * beforeId が null（省略）のときは、指定した大項目・中項目（空は「（なし）」）のセクションの末尾へ入れる。
 * 同じプロジェクトのタスクだけを指せる。動かしたあと、そのプロジェクトのタスクを表示の順（セクション順）に並べ直して、配列の同じ位置へ戻す
 * （他のプロジェクトのタスクの位置は変わらない）。今の表示と同じ位置・同じ大項目・中項目になるときは、同じデータを返す。
 */
export function moveTask(data, id, { beforeId = null, group = "", subgroup = "" } = {}) {
  const t = data.tasks.find((x) => x.id === id);
  if (!t) throw new Error(`タスク ${id} がありません`);
  const b = beforeId ? data.tasks.find((x) => x.id === beforeId) : null;
  if (beforeId && !b) throw new Error(`タスク ${beforeId} がありません`);
  if (b && b.projectId !== t.projectId) throw new Error(`タスク ${id} と ${beforeId} は別のプロジェクトです`);
  if (beforeId === id) return data;

  const mine = data.tasks.filter((x) => x.projectId === t.projectId);
  const shown = groupSections(mine);
  const secs = shown.map((s) => ({ ...s, tasks: s.tasks.filter((x) => x.id !== id) }));
  const g = b ? (b.group ?? "") : String(group ?? "").trim();
  const sg = b ? (b.subgroup ?? "") : String(subgroup ?? "").trim();
  let sec = b ? secs.find((s) => s.tasks.some((x) => x.id === beforeId)) : secs.find((s) => s.group === g && s.subgroup === sg);
  if (!sec) secs.push((sec = { group: g, subgroup: sg, tasks: [] }));
  sec.tasks.splice(b ? sec.tasks.findIndex((x) => x.id === beforeId) : sec.tasks.length, 0, { ...t, group: g || null, subgroup: sg || null });
  const order = groupSections(secs.flatMap((s) => s.tasks)).flatMap((s) => s.tasks);

  const before = shown.flatMap((s) => s.tasks);
  const same = order.every((x, i) => x.id === before[i].id) && (t.group ?? "") === g && (t.subgroup ?? "") === sg;
  if (same) return data;
  refuse(lockReason(data, t)); // 閉じたプロジェクトだけ断る（Done・Cancelled の並べ替え・見出しの付け替えはできる）
  return putBack(data, t.projectId, order);
}

/** そのプロジェクトのタスクを order の順にして、配列の中でそのプロジェクトが占めていた位置へ戻す（他のプロジェクトの位置は変わらない） */
function putBack(data, projectId, order) {
  let k = 0;
  return { ...data, tasks: data.tasks.map((x) => (x.projectId === projectId ? order[k++] : x)) };
}

/**
 * 大項目・中項目の並び替え。unit: { kind: "group" | "subgroup", group, subgroup }（group なら、その大項目の全部の組が動く）。
 * target: { beforeGroup, beforeSubgroup }。group は beforeGroup の大項目の前、subgroup は同じ大項目の中の beforeSubgroup の前
 * （beforeSubgroup が null ならその大項目の末尾）。beforeGroup が null なら、大項目の並びの末尾（「大項目なし」の前）。
 * beforeSubgroup の "" は実在する中項目の名前で、末尾を指すのは null だけ。
 * 「大項目なし」・別の大項目へ入れる中項目・知らないプロジェクト・今と同じ並びのときは、同じデータを返す。
 */
export function moveSection(data, projectId, unit, { beforeGroup = null, beforeSubgroup = null } = {}) {
  const mine = data.tasks.filter((x) => x.projectId === projectId);
  const secs = groupSections(mine);
  const isSub = unit.kind === "subgroup";
  if (!unit.group) return data;
  const moving = secs.filter((s) => s.group === unit.group && (!isSub || s.subgroup === unit.subgroup));
  if (!moving.length) return data;
  const rest = secs.filter((s) => !moving.includes(s));
  let at;
  if (isSub) {
    if (beforeGroup !== null && beforeGroup !== unit.group) return data;
    if (beforeSubgroup === null) at = rest.findLastIndex((s) => s.group === unit.group) + 1;
    else if ((at = rest.findIndex((s) => s.group === unit.group && s.subgroup === beforeSubgroup)) < 0) return data;
  } else if (beforeGroup === null || beforeGroup === "") {
    at = rest.findIndex((s) => s.group === "");
    if (at < 0) at = rest.length;
  } else if ((at = rest.findIndex((s) => s.group === beforeGroup)) < 0) return data;
  rest.splice(at, 0, ...moving);
  const order = rest.flatMap((s) => s.tasks);
  const before = secs.flatMap((s) => s.tasks);
  if (order.every((x, i) => x.id === before[i].id)) return data;
  refuse(lockReason(data, { projectId }));
  return putBack(data, projectId, order);
}

/** プロジェクトの並び（data.projects の順）で、1 つ上（delta -1）・1 つ下（+1）へ動かす。両端では変えない。完了のプロジェクトも動かす（項目もタスクも変えないため） */
export function moveProjectOrder(data, projectId, delta) {
  const ps = data.projects, i = ps.findIndex((p) => p.id === projectId);
  if (i < 0) throw new Error(`プロジェクト ${projectId} がありません`);
  const j = i + delta;
  if (j < 0 || j >= ps.length) return data;
  return moveProjectTo(data, projectId, { beforeId: delta < 0 ? ps[j].id : (ps[j + 1]?.id ?? null) });
}

/** プロジェクトを beforeId のプロジェクトの前へ動かす（null は末尾）。位置が変わらないときは同じデータ。完了のプロジェクトも動かす（moveProjectOrder と同じ理由） */
export function moveProjectTo(data, projectId, { beforeId = null } = {}) {
  const i = data.projects.findIndex((p) => p.id === projectId);
  if (i < 0) throw new Error(`プロジェクト ${projectId} がありません`);
  if (beforeId === projectId) return data;
  const rest = data.projects.filter((p) => p.id !== projectId);
  const at = beforeId === null ? rest.length : rest.findIndex((p) => p.id === beforeId);
  if (at < 0) throw new Error(`プロジェクト ${beforeId} がありません`);
  if (at === i) return data;
  rest.splice(at, 0, data.projects[i]);
  return { ...data, projects: rest };
}

/**
 * タスクを別のプロジェクト（null はプロジェクトなし）へ付け替える。ID は変えない。大項目・中項目は外し、タスクの配列の末尾へ移す。
 * 前のタスク・次のタスクがあると、日程のつながりが切れるので付け替えない。
 */
export function moveToProject(data, taskId, projectId) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (!t) throw new Error(`タスク ${taskId} がありません`);
  if (projectId !== null && !data.projects.some((p) => p.id === projectId)) throw new Error(`プロジェクト ${projectId} がありません`);
  refuse(editLockReason(data, t) ?? lockReason(data, { projectId }));
  if ((t.predecessors ?? []).length || data.tasks.some((x) => (x.predecessors ?? []).includes(taskId))) throw new Error("前のタスク・次のタスクがあるため付け替えられません。先に外してください");
  return { ...data, tasks: [...data.tasks.filter((x) => x.id !== taskId), { ...t, projectId, group: null, subgroup: null }] };
}

export function moveProjectDates(data, projectId, edge, days) {
  const p = data.projects.find((x) => x.id === projectId);
  if (!p) throw new Error(`プロジェクト ${projectId} がありません`);
  if (lockReasonOfProject(p)) return { data, error: lockReasonOfProject(p) };
  const v = addDays(p[edge], days);
  if ((edge === "start" ? v > p.due : v < p.start)) return { data, error: "開始日が期限より後になります" };
  return { data: mapProject(data, projectId, (x) => ({ ...x, [edge]: v })) };
}

// ---- 追加・削除 ----
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 「<接頭辞>-<4 桁>」の番号（「AA-0003」→ 3）。この接頭辞の ID でなければ 0 */
const idNumber = (id, prefix) => {
  const m = new RegExp(`^${escapeRegExp(prefix)}-(\\d{4})$`).exec(String(id));
  return m ? Number(m[1]) : 0;
};

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** 使われていない最初のプロジェクト ID（AA〜ZY）。ZZ はプロジェクトなしのタスクの接頭辞なので、プロジェクトには付けない */
export function nextProjectId(data) {
  const used = new Set(data.projects.map((p) => p.id));
  for (const a of LETTERS) for (const b of LETTERS) {
    const id = a + b;
    if (id !== "ZZ" && !used.has(id)) return id;
  }
  throw new Error("プロジェクトは 675 個までです");
}

/** いまのタスクと変更履歴（消したタスクの ID も残る）の最大番号 + 1。消したタスクの ID を使い回すと、変更履歴が別のタスクのものとして出る */
export function nextTaskId(data, projectId) {
  const prefix = projectId ?? "ZZ";
  const ids = [...data.tasks.map((t) => t.id), ...(data.changeLog ?? []).flatMap((c) => c.taskIds ?? [])];
  const n = ids.reduce((m, id) => Math.max(m, idNumber(id, prefix)), 0) + 1;
  if (n > 9999) throw new Error("タスクの番号が 9999 を超えます");
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

const newTask = (data, projectId, title, due, extra = {}) => ({
  id: nextTaskId(data, projectId), projectId, title, due, start: null, status: "To Do", memo: "",
  predecessors: [], waitingOn: null, doneAt: null, sessions: [], ...extra,
});

/** 元のタスクの直後（同じ大項目・中項目の並びの中）にタスクを入れる */
const insertAfter = (data, afterId, task) => {
  const i = data.tasks.findIndex((x) => x.id === afterId);
  return { ...data, tasks: [...data.tasks.slice(0, i + 1), task, ...data.tasks.slice(i + 1)] };
};

/** 引き継ぐ項目（件名のほかに、大項目・中項目・メモ・チェックリスト。チェックリストは全項目を未チェックに戻す） */
const carriedFields = (t) => {
  const extra = { memo: t.memo ?? "" };
  for (const k of ["group", "subgroup"]) if (t[k] != null) extra[k] = t[k];
  if (t.checklist?.length) extra.checklist = newChecklist(t.checklist.map((c) => c.text));
  return extra;
};

/**
 * Done にした定例タスク（repeat あり）の次回を 1 件作る。作ったら元の repeat.spawned に次回の ID を記録し、
 * Done を戻して再度 Done にしても二重に作らない。Done でない・定例でない・作成済みのときは、何もしない。
 */
export function spawnNextRepeat(data, taskId, today = nowLocal().date) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (!t || t.status !== "Done" || !t.repeat || isTaskLocked(data, t)) return data;
  if (t.repeat.spawned && data.tasks.some((x) => x.id === t.repeat.spawned)) return data;
  const { spawned, ...repeat } = t.repeat;
  const next = newTask(data, t.projectId, t.title, nextRepeatDue(repeat, t.due, today), { ...carriedFields(t), repeat });
  const marked = mapTask(data, taskId, (x) => ({ ...x, repeat: { ...repeat, spawned: next.id } }), { allowDone: true }); // 次回の印は内部の記録（Done のタスクにも書く）
  return insertAfter(marked, taskId, next);
}

/** place: { group, subgroup }。見出し行の「＋」から、そのグループへ入れる。含まれるキーだけ入れ、空白は null にする */
export function addTaskQuick(data, projectId, title, today = nowLocal().date, place = {}) {
  if (!data.projects.some((p) => p.id === projectId)) throw new Error(`プロジェクト ${projectId} がありません`);
  refuse(lockReason(data, { projectId }));
  const extra = {};
  for (const k of ["group", "subgroup"]) if (k in place) extra[k] = String(place[k] ?? "").trim() || null;
  // 開始は今日、期限は 7 日後（開始がないと、ガントでバーにならず点で出るため）
  return { ...data, tasks: [...data.tasks, newTask(data, projectId, title, addDays(today, 7), { start: today, ...extra })] };
}

/** 「タスク追加」。To Do のタスクを 1 件作る（作業枠は作らない。今日の作業にするときは「今日へ」）。projectId は null でもよい。失敗は Error（データは変わらない） */
export function addTaskFull(data, { title, projectId, start, due }) {
  if (projectId != null && !data.projects.some((p) => p.id === projectId)) throw new Error(`プロジェクト ${projectId} がありません`);
  refuse(lockReason(data, { projectId }));
  const name = String(title ?? "").trim();
  if (!name) throw new Error("件名を入力してください");
  if (!due) throw new Error("期限が空です");
  if (start && due < start) throw new Error("期限が開始日より前です");
  const t = newTask(data, projectId, name, due, { start: start || null });
  return { data: { ...data, tasks: [...data.tasks, t] }, id: t.id };
}

/** allowLocked で、完了したプロジェクトのタスクに実績を書くとき（状態は変えない。updateTask が断るため） */
const lockedByProject = (data, taskId, opts) => opts?.allowLocked === true && isTaskLocked(data, data.tasks.find((x) => x.id === taskId));

/**
 * 実績の枠を保存する（addActual。ほかの実績の枠と重なる・開始が今より後・タスクが無いは Error）。
 * タスクが To Do・Waiting なら In Progress にする（updateTask の規則で、Waiting の待ち先は外れる。Done は変えない）。statusChanged・from（元の状態）を返す。
 */
export function recordActual(data, taskId, slot, now, opts) {
  const r = addActual(data, taskId, slot, now, opts);
  if (r.error) throw new Error(r.error);
  const from = data.tasks.find((x) => x.id === taskId).status;
  const statusChanged = (from === "To Do" || from === "Waiting") && !lockedByProject(data, taskId, opts);
  return { data: statusChanged ? updateTask(r.data, taskId, { status: "In Progress" }, now.date) : r.data, taskId, statusChanged, from, ...(r.warning && { warning: r.warning }) };
}

/** 予定の枠の実績（actual）を書く（setActual。あれば上書き。失敗は Error）。状態の規則は recordActual と同じ。taskId は枠の持ち主のタスク */
export function recordSlotActual(data, sessionId, slot, now, opts) {
  const r = setActual(data, sessionId, slot, now, opts);
  if (r.error) throw new Error(r.error);
  const taskId = allSessions(data).find((s) => s.id === sessionId).taskId, from = data.tasks.find((x) => x.id === taskId).status;
  const statusChanged = (from === "To Do" || from === "Waiting") && !lockedByProject(data, taskId, opts);
  return { data: statusChanged ? updateTask(r.data, taskId, { status: "In Progress" }, now.date) : r.data, taskId, statusChanged, from, ...(r.warning && { warning: r.warning }) };
}

/**
 * 稼働タブの実績の保存（直す）。予定の枠（planned）の実績は recordSlotActual、実績だけの枠（actual）は retimeSession（スケジュールの実績修正と同じ分け方）。
 * Done・完了したプロジェクトのタスクでも通す（allowLocked）。状態・完了日・予定の枠は変えない。失敗は Error。{ data, warning? }
 */
export function saveWlActual(data, sessionId, slot, now) {
  const s = allSessions(data).find((x) => x.id === sessionId);
  if (!s) throw new Error(`枠 ${sessionId} がありません`);
  const r = s.kind === "planned" ? recordSlotActual(data, sessionId, slot, now, { allowLocked: true }) : retimeSession(data, sessionId, slot, now, { allowLocked: true });
  return { data: r.data, ...(r.warning && { warning: r.warning }) };
}

/** 稼働タブで、タスクに実績だけの枠を足す（recordActual。Done・完了したプロジェクトのタスクも通す）。{ data, warning? } */
export function addWlActual(data, taskId, slot, now) {
  const r = recordActual(data, taskId, slot, now, { allowLocked: true });
  return { data: r.data, ...(r.warning && { warning: r.warning }) };
}

/**
 * 稼働タブの「外す」。予定の枠の実績は actual だけを外し（clearActual。予定の枠は残る）、実績だけの枠は枠ごと消す（removeSession）。
 * now は、Done のタスクの未来の予定の枠を外せなくする判定に使う（アプリの今の日時を渡す）。外せないときは Error
 */
export function removeWlActual(data, sessionId, now) {
  const s = allSessions(data).find((x) => x.id === sessionId);
  if (!s) throw new Error(`枠 ${sessionId} がありません`);
  if (s.kind !== "planned") return removeSession(data, sessionId, { allowLocked: true });
  const r = clearActual(data, sessionId, { allowLocked: true, now });
  if (r.error) throw new Error(r.error);
  return r.data;
}

/**
 * 未確認の予定の枠を、予定の日付・時刻のまま、まとめて実績にする（ids の各枠に recordSlotActual）。
 * 渡されたデータの中で、枠があり、今日の枠で、完了していないタスクの枠で、sessionKind が unconfirmed（実績が未入力）のものだけ書く。
 * それ以外は飛ばす（例外にしない）。この判定は編集関数の中で行うので、競合の当て直しで最新のファイルに再適用されても、毎回やり直される。
 * 1 件でも書けなければ Error（文言に件名を入れる。純関数なので、入力のデータは変わらない）。count は書いた枠の数
 */
export function confirmSlotsAsPlanned(data, ids, now) {
  const actuals = actualSlots(data), sessions = allSessions(data);
  let d = data, count = 0;
  for (const id of ids) {
    const s = sessions.find((x) => x.id === id);
    if (!s || s.date !== now.date || isClosed(data.tasks.find((t) => t.id === s.taskId)) || isTaskLocked(data, s) || sessionKind(s, now, actuals) !== "unconfirmed") continue;
    try { d = recordSlotActual(d, id, { date: s.date, start: s.start, end: s.end }, now).data; } catch (e) { throw new Error(`「${s.title}」の実績を入れられません: ${e.message}`); }
    count++;
  }
  return { data: d, count };
}

/**
 * その日の実績を書く。slotId の予定の枠が残っていて、日付が slot.date と同じで、実績が無ければ、その枠の実績にする。
 * そうでなければ、その日の、実績のない予定の枠があれば、最初の枠の実績にする。なければ、実績の枠を足す
 */
export function recordDayActual(d, task, slot, now, slotId, opts) {
  const own = slotId && (task.sessions ?? []).find((s) => s.id === slotId && s.kind === "planned" && s.date === slot.date && !s.actual);
  const planned = own || (task.sessions ?? []).filter((s) => s.kind === "planned" && s.date === slot.date && !s.actual).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))[0];
  return (planned ? recordSlotActual(d, planned.id, slot, now, opts) : recordActual(d, task.id, slot, now, opts)).data;
}

/**
 * 状態の変更の共通の処理（状態の欄の setStatus と、一括操作の bulkUpdate が使う）。状態を変え、checkAll ならチェックをすべて済みにし、
 * future（未来の予定の枠の ID）を解除し、Done なら定例の次回を作る。確認（未完了のチェック・待ち先）は、呼び出し側で済ませてから呼ぶ
 */
export function applyStatus(data, id, status, { future = [], checkAll = false } = {}, today = nowLocal().date) {
  // 状態を変える前（まだ Done でない間）に、チェックと枠の解除を済ませる。Done のあとでは、編集の関数が断る
  let next = data;
  if (checkAll) next = checkAllChecklist(next, id);
  for (const sid of future) next = removeSession(next, sid);
  next = updateTask(next, id, { status }, today);
  return status === "Done" ? spawnNextRepeat(next, id, today) : next;
}

/** 一括操作の 1 件分。対象外なら理由の文字列、変えられるなら変えた data を返す */
function bulkOne(d, t, op, now) {
  if (op.kind === "status") {
    if (op.status === "Done" && (t.checklist ?? []).some((c) => !c.done)) return "未完了のチェックがあります";
    if (op.status === "Waiting" && !t.waitingOn?.party) return "待ち先がありません（1 件ずつ、待ち先を入れてください）";
    const future = op.status === "Done" || op.status === "Cancelled" ? futurePlanned(d, t.id, now) : [];
    return applyStatus(d, t.id, op.status, { future }, now.date);
  }
  if (op.kind === "dueShift") return t.due ? updateTask(d, t.id, { due: addDays(t.due, op.days) }, now.date) : "期限が空です";
  if (op.kind === "dueTo") return updateTask(d, t.id, { due: op.date }, now.date);
  if ((t.predecessors ?? []).length || d.tasks.some((x) => (x.predecessors ?? []).includes(t.id))) return "前のタスク・次のタスクがあります"; // moveToProject の長い文言でなく、通知に収まる短さで
  return moveToProject(d, t.id, op.projectId);
}

/**
 * リストの一括操作。ids の各タスクに op を行い、変えられないタスクは skipped（{ id, reason }）に入れて、ほかを続ける。保存は呼び出し側が 1 回。
 * op: { kind: "status", status } / { kind: "dueShift", days } / { kind: "dueTo", date } / { kind: "project", projectId }。
 * 期限の変更は選んだタスクだけを動かす（前のタスクとの連鎖は動かさない）。全部が除外なら、同じ data を返す。op の値が不正なときは Error
 */
export function bulkUpdate(data, ids, op, now) {
  if (op.kind === "dueShift" && !Number.isInteger(op.days)) throw new Error("日数は整数で入れてください");
  if (op.kind === "dueTo" && !isDate(op.date)) throw new Error("日付は YYYY-MM-DD の形式で入力してください");
  if (!["status", "dueShift", "dueTo", "project"].includes(op.kind)) throw new Error(`操作 ${op.kind} はありません`);
  let d = data;
  const skipped = [];
  for (const id of ids) {
    const t = d.tasks.find((x) => x.id === id);
    if (!t) { skipped.push({ id, reason: "タスクがありません" }); continue; }
    try {
      const r = bulkOne(d, t, op, now);
      if (typeof r === "string") skipped.push({ id, reason: r }); else d = r;
    } catch (e) { skipped.push({ id, reason: e.message }); }
  }
  return { data: d, skipped };
}

export function addTask(data, task) {
  if (!data.projects.some((p) => p.id === task.projectId)) throw new Error(`プロジェクト ${task.projectId} がありません`);
  refuse(lockReason(data, task));
  const title = String(task.title ?? "").trim();
  if (!title) throw new Error("件名を入力してください");
  if (!isDate(task.due)) throw new Error("期限は YYYY-MM-DD の形式で入力してください");
  if (isDate(task.start) && task.start > task.due) throw new Error("開始日が期限より後です");
  const { id, ...rest } = task;
  void id;
  return { ...data, tasks: [...data.tasks, newTask(data, task.projectId, title, task.due, { ...rest, title })] };
}

/** タスクを削除し、他のタスクの前のタスクからも外す */
export function deleteTask(data, taskId) {
  const t = data.tasks.find((x) => x.id === taskId);
  if (t) refuse(lockReason(data, t));
  return { ...data, tasks: data.tasks.filter((t) => t.id !== taskId).map((t) => ((t.predecessors ?? []).includes(taskId) ? { ...t, predecessors: t.predecessors.filter((p) => p !== taskId) } : t)) };
}

/**
 * 設定（待ち長期化の日数・土日祝を営業日に数えるか・見出しの呼び名・予定表の除外設定）の変更。patch に含まれる項目だけ変える。
 * 呼び名は空にするとそのキーを消す（既定の呼び名に戻る）。予定表の除外設定（CALENDAR_FILTER_KEYS の 4 項目）は、カンマ（, ，、）区切りの文字列で渡し、前後の空白と空の項目を捨てて配列にする（全部空ならキーを消す）。不正な値は例外
 */
export function updateSettings(data, patch) {
  const s = { ...(data.settings ?? {}) };
  if ("waitingLongDays" in patch) {
    if (!Number.isInteger(patch.waitingLongDays) || patch.waitingLongDays < 1) throw new Error("待ち長期化の日数は 1 以上の整数にしてください");
    s.waitingLongDays = patch.waitingLongDays;
  }
  if ("countWeekendsAndHolidays" in patch) {
    if (patch.countWeekendsAndHolidays) s.countWeekendsAndHolidays = true; else delete s.countWeekendsAndHolidays;
  }
  if ("labels" in patch) {
    const labels = s.labels && typeof s.labels === "object" && !Array.isArray(s.labels) ? { ...s.labels } : {};
    for (const k of ["group", "subgroup"]) {
      if (!(k in patch.labels)) continue;
      const v = String(patch.labels[k] ?? "").trim();
      if (v) labels[k] = v; else delete labels[k];
    }
    if (Object.keys(labels).length) s.labels = labels; else delete s.labels;
  }
  for (const k of CALENDAR_FILTER_KEYS) {
    if (!(k in patch)) continue;
    const list = String(patch[k] ?? "").split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
    if (list.length) s[k] = list; else delete s[k];
  }
  return { ...data, settings: s };
}

// ---- 休み（settings.holidays）と営業日の指定（settings.workdays）。どちらも { date, ... } の配列で、日付の昇順。同じ日は置き換える ----
const isEntry = (x) => x && typeof x === "object" && isDate(x.date);

/** list に entry を足す（同じ日は置き換え、日付の昇順）。形の違う既存の要素は消さず、末尾に残す（validate が注意を出す） */
function upsertByDate(list, entry) {
  const cur = Array.isArray(list) ? list : [];
  return [...cur.filter((x) => isEntry(x) && x.date !== entry.date), entry].sort((p, q) => p.date.localeCompare(q.date)).concat(cur.filter((x) => !isEntry(x)));
}

function removeByDate(list, date) {
  const rest = (Array.isArray(list) ? list : []).filter((x) => !(isEntry(x) && x.date === date));
  return rest.length ? rest : undefined;
}

const withSetting = (data, key, value) => {
  const s = { ...data.settings };
  if (value === undefined) delete s[key]; else s[key] = value;
  return { ...data, settings: s };
};

const entryOf = ({ date, note }, extra = {}) => {
  if (!isDate(date)) throw new Error(`実在する日付（YYYY-MM-DD）にしてください: ${date}`);
  const n = String(note ?? "").trim();
  return { date, ...extra, ...(n ? { note: n } : {}) };
};

/** 休みを 1 日足す。区分は 祝日・有給・その他 */
export function addHoliday(data, { date, kind, note }) {
  if (!HOLIDAY_KINDS.includes(kind)) throw new Error(`区分は ${HOLIDAY_KINDS.join("・")} のどれかにしてください`);
  return withSetting(data, "holidays", upsertByDate(data.settings?.holidays, entryOf({ date, note }, { kind })));
}

/** from〜to（両端を含む）の各日から、土日と日本の祝日（取得済みのとき）を除いた日と、除いた日数。土日祝を営業日に数える設定のときは、何も除かない。to < from と 366 日を超える期間は例外 */
export function holidayRangeDays(data, from, to) {
  if (!isDate(from) || !isDate(to)) throw new Error(`実在する日付（YYYY-MM-DD）にしてください: ${isDate(from) ? to : from}`);
  if (to < from) throw new Error("終了日は開始日以降にしてください");
  if (diffDays(to, from) >= 366) throw new Error("期間は 366 日以内にしてください");
  const keepAll = data.settings?.countWeekendsAndHolidays === true;
  const national = new Set(calendarOf({ nationalHolidays: data.settings?.nationalHolidays }).off);
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (keepAll || (!isWeekend(d) && !national.has(d))) days.push(d);
  return { days, skipped: diffDays(to, from) + 1 - days.length };
}

/** 期間の休みを 1 日ずつ足す（土日と日本の祝日は除く）。除いた結果が 0 日なら例外 */
export function addHolidayRange(data, { from, to, kind, note }) {
  const { days } = holidayRangeDays(data, from, to);
  if (!days.length) throw new Error("期間内に休みにできる日がありません（土日と日本の祝日は除きます）");
  return days.reduce((d, date) => addHoliday(d, { date, kind, note }), data);
}

/** 休みを外す。無い日は何もしない。空になったらキーを消す */
export const removeHoliday = (data, date) => withSetting(data, "holidays", removeByDate(data.settings?.holidays, date));

/** 営業日として扱う日（土日・祝日・休みでも営業日として数える）を足す */
export const addWorkday = (data, { date, note }) => withSetting(data, "workdays", upsertByDate(data.settings?.workdays, entryOf({ date, note })));

export const removeWorkday = (data, date) => withSetting(data, "workdays", removeByDate(data.settings?.workdays, date));

export function addProject(data, { name }, today = nowLocal().date) {
  const p = { id: nextProjectId(data), name, status: "進行中", start: today, due: addDays(today, 30), milestones: [] };
  return { ...data, projects: [...data.projects, p] };
}

/** 窓のプロジェクト追加。名前（前後の空白を除く）・開始・終了を入れて、進行中で足す。空・同名（完了したプロジェクトも対象）・日付の形・開始が終了より後は、欄名（field）つきの Error（addProject は同名でも足せる） */
export function addProjectFull(data, { name, start, due }) {
  const fail = (field, msg) => { throw Object.assign(new Error(msg), { field }); }; // field: 窓で赤くする欄（"name" | "start" | "due"）
  const n = String(name ?? "").trim();
  if (!n) fail("name", "プロジェクト名を入力してください");
  if (data.projects.some((p) => p.name === n)) fail("name", "同じ名前のプロジェクトがあります");
  if (!isDate(start)) fail("start", "日付は YYYY-MM-DD の形式で入力してください");
  if (!isDate(due)) fail("due", "日付は YYYY-MM-DD の形式で入力してください");
  if (start > due) fail("due", "開始日は期限以前にしてください");
  const p = { id: nextProjectId(data), name: n, status: "進行中", start, due, milestones: [] };
  return { ...data, projects: [...data.projects, p] };
}

export function deleteProject(data, projectId) {
  refuse(lockReasonOfProject(data.projects.find((p) => p.id === projectId)));
  // そのプロジェクトを指す会議のひも付け・規則・WBS の対応・依頼の絞り込みも消す(ID が再利用されても、別のプロジェクトへ付け替わらないように)
  const events = data.events.map((e) => {
    if (e.projectId !== projectId) return e;
    const { projectBy, ...rest } = e;
    void projectBy;
    return { ...rest, projectId: null };
  });
  let settings = data.settings;
  if (settings) {
    settings = { ...settings };
    if (settings.projectRules) settings.projectRules = settings.projectRules.filter((r) => r.projectId !== projectId);
    if (settings.wbsMappings) settings.wbsMappings = Object.fromEntries(Object.entries(settings.wbsMappings).filter(([k]) => k !== projectId));
    if (settings.wbsImports) settings.wbsImports = Object.fromEntries(Object.entries(settings.wbsImports).filter(([k]) => k !== projectId));
  }
  // 依頼(受信箱)の絞り込みも外す(残すと、検証が不明な projectId で保存を止める)
  const inbox = data.inbox?.requests ? { ...data.inbox, requests: data.inbox.requests.map((r) => (r.projectId === projectId ? { ...r, projectId: null } : r)) } : data.inbox;
  return { ...data, settings, events, ...(inbox ? { inbox } : {}), projects: data.projects.filter((p) => p.id !== projectId), tasks: data.tasks.filter((t) => t.projectId !== projectId) };
}
