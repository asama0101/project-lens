// 受信箱の依頼の「変更の操作（ops）」の計画と適用。HTML と CLI（tools/inbox.js）が共有する。受ける操作は addTask・mergeTasks・splitTask・moveDue・setProject・addRule（PROPOSE_OPS）。
// setProject は、プロジェクトなしのタスク 1 つに付けるプロジェクトの候補（1〜3 件）で、ほかの操作と同じ依頼にしない。承認するときは、候補を 1 つ選ぶ（pickCandidate）。
// 計画（planOps）は、操作を作業用のコピーに当てて、変更案の表・警告を作る。データは変えない。
// 適用（applyProposal）は、いまのデータで同じ手順をもう一度計算して、提案の表と同じときだけ、変更履歴を足して返す。
// 当てる順: addTask（前のタスクは足し終えてから結ぶ）→ mergeTasks → splitTask → moveDue（それぞれ書かれた順）。次のタスクの動きは computeImpact の規則に合わせる。
import { diffDays, dueAfter } from "../core/dates.js";
import { calendarOf, offDayChecker } from "../core/holidays.js";
import { setProjectRule } from "../core/rules.js";
import { computeImpact } from "../core/impact.js";
import { CAUSES, PROPOSE_OPS, isClosed, isProjectClosed, validate } from "../core/schema.js";
import { getRequest, markApplied, markFailed } from "../core/inbox.js";
import { addTask, deleteTask, moveToProject, newChecklist, updateTask } from "./edit.js";

const max = (a, b) => (a > b ? a : b);

/** 依頼で受ける操作（PROPOSE_OPS）だけを通す。保存済みの提案に残る古い操作も、ここで止める */
function checkOps(ops) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("操作がありません");
  for (const o of ops) if (!PROPOSE_OPS.includes(o?.op)) throw new Error(`この操作は依頼では受けられません: ${o?.op}（画面で行ってください）`);
}

/** 完了したプロジェクトへの変更は断る（編集の関数でも断るが、依頼には何ができないかを具体的に返す） */
function refuseClosed(data, projectId, doing) {
  const p = (data.projects ?? []).find((x) => x.id === projectId);
  if (isProjectClosed(p)) throw new Error(`プロジェクト ${p.id} は${p.status}しているので、${doing}`);
}

/** setProject の候補の計画。候補が 1 つのときだけ、データに当てる（複数のときは、それぞれ当てられるかを確かめるだけ） */
function simulateProject(data, ops) {
  if (ops.some((o) => o.op !== "setProject")) throw new Error("setProject は、ほかの操作と同じ依頼にできません");
  const id = ops[0].taskId;
  if (ops.some((o) => o.taskId !== id)) throw new Error("setProject の候補は、1 つのタスクについて出してください");
  if (ops.length > 3) throw new Error("setProject の候補は 3 件までにしてください");
  if (new Set(ops.map((o) => o.projectId)).size !== ops.length) throw new Error("setProject の候補のプロジェクトが重複しています");
  const t = data.tasks.find((x) => x.id === id);
  if (!t) throw new Error(`タスク ${id} がありません`);
  if (isClosed(t)) throw new Error(`タスク ${id} は完了しているので、プロジェクトを付けられません`);
  if (t.projectId != null) refuseClosed(data, t.projectId, `タスク ${id} を付け替えられません`);
  if (t.projectId != null) throw new Error(`タスク ${id} には、すでにプロジェクトがあります`);
  const results = ops.map((o) => {
    if (o.projectId == null) throw new Error(`setProject（${id}）には projectId が必要です`);
    refuseClosed(data, o.projectId, `タスク ${id} を付けられません`);
    return moveToProject(data, id, o.projectId); // 不明なプロジェクト・前のタスクや次のタスクがあるタスクは、画面の付け替えと同じく断る
  });
  const w = results.length === 1 ? results[0] : data;
  const { errors } = validate(w);
  if (errors.length) throw new Error(errors.join(" / "));
  const rows = ops.map((o) => ({ taskId: id, title: t.title, projectId: o.projectId, reason: String(o.reason ?? "") }));
  return { data: w, ops, sections: [{ kind: "project", rows }], warnings: [], moves: [], inboxIds: [], addCount: 0 };
}

function simulate(data, ops, today) {
  checkOps(ops);
  if (ops.some((o) => o.op === "setProject")) return simulateProject(data, ops);

  const before = new Map(data.tasks.map((t) => [t.id, t]));
  let w = data;
  const T = (id) => w.tasks.find((t) => t.id === id);
  const need = (id) => { const t = T(id); if (!t) throw new Error(`タスク ${id} がありません`); return t; };

  const refs = new Map();       // ref → 追加したタスクの ID
  const touched = new Set();    // 操作が触る既存のタスク
  const changed = new Set();    // 期限が動いたタスク（動いた順）
  const reasons = new Map();    // タスク ID → 期限が動いた理由
  const warnings = [];
  const moves = [];
  const offDay = offDayChecker(data.settings);
  const inboxIds = new Set();   // source: inbox の記録に載せるタスク
  let addCount = 0;
  let structCount = 0;          // 統合・分割の件数（変更履歴の「受信箱」の記録に載せる）
  const mergeRows = [];
  const splitRows = [];
  const ruleRows = [];

  const setDue = (id, due, reason) => {
    const start = w.tasks.find((x) => x.id === id)?.start;
    const patch = { due };
    // 画面で指定した開始日より前へ期限が動くなら、開始日を外す（外すと、前のタスクから決まる開始日に戻る）。そのままだと保存の検査で失敗する
    if (start && start > due) { patch.start = null; warnings.push(`${id} は期限が開始日 ${start} より前になるので、開始日を外します（前のタスクがあれば、前のタスクから決まります）`); }
    w = updateTask(w, id, patch, today);
    changed.add(id);
    reasons.set(id, reason);
  };
  /** id の期限を minDue 以上にする。動いたら、次のタスクも前のタスクの新しい期限を超えないように連鎖させる */
  const raise = (id, minDue, reason, group) => {
    const t = need(id);
    if (isClosed(t) || t.due >= minDue) return;
    setDue(id, minDue, reason);
    group.add(id);
    for (const s of w.tasks.filter((x) => (x.predecessors ?? []).includes(id))) raise(s.id, minDue, `前のタスク ${id} の遅れ`, group);
  };
  const resolve = (token) => refs.get(token) ?? token;

  // ① addTask（まず全部足し、前のタスクは、足し終えてから結ぶ。ref で別の addTask を指せるように）
  // businessDays 指定の期限は、前のタスク（既存のタスク、または別の addTask の ref）が決まってから計算する。ops の書く順には依存しない
  const adds = ops.filter((o) => o.op === "addTask");
  const dueOf = new Map(); // ref → 計算した期限（businessDays 指定のもの）
  const pending = adds.filter((o) => o.businessDays !== undefined);
  for (const o of adds) {
    const ref = String(o.ref ?? "").trim();
    if (!ref) throw new Error("addTask には ref が必要です");
    if (o.days !== undefined) throw new Error(`addTask（${ref}）には days は使えません。営業日は businessDays で指定してください`);
    const hasDue = o.due !== undefined, hasDays = o.businessDays !== undefined;
    refuseClosed(data, o.projectId, "タスクを追加できません");
    if (hasDue === hasDays) throw new Error(`addTask（${ref}）には due か businessDays のどちらか一方が必要です`);
  }
  // 期限を動かす操作と同じ依頼に営業日指定の登録があると、前のタスクの期限が動いて営業日が吸収される。2 回に分けてもらう（addTask 自体の誤りを先に知らせる）
  if (ops.some((o) => o.op === "moveDue") && pending.length) {
    throw new Error("期限の移動（moveDue）と営業日指定の登録（businessDays）は、同じ依頼にできません。先に期限の移動を承認してから、登録を依頼してください");
  }
  const refDue = new Map(adds.filter((o) => o.due !== undefined).map((o) => [String(o.ref).trim(), o.due]));
  while (pending.length) {
    const ready = pending.filter((o) => (o.predecessors ?? []).every((p) => !adds.some((x) => String(x.ref).trim() === p) || refDue.has(p)));
    if (!ready.length) throw new Error("addTask の前のタスクが循環しています");
    for (const o of ready) {
      const open = (o.predecessors ?? []).map((p) => (refDue.has(p) ? { due: refDue.get(p), status: "To Do" } : need(p))).filter((t) => !isClosed(t));
      const base = open.map((t) => t.due).reduce(max, "") || today;
      const ref = String(o.ref).trim();
      dueOf.set(ref, dueAfter(base, o.businessDays, calendarOf(w.settings)));
      refDue.set(ref, dueOf.get(ref));
      pending.splice(pending.indexOf(o), 1);
    }
  }
  const planned = new Map(); // ref → businessDays を due に固定した op
  for (const o of adds) {
    const ref = String(o.ref ?? "").trim();
    if (refs.has(ref)) throw new Error(`ref "${ref}" が重複しています`);
    const due = o.due ?? dueOf.get(ref);
    planned.set(o, o.businessDays === undefined ? o : (({ businessDays, ...rest }) => ({ ...rest, due }))(o));
    // 開始日: 書かれていればそのとおり。前のタスクがあるタスクは入れない（前のタスクから決まる開始日にする）。なければ今日（期限が過去なら入れない）
    const start = o.start ?? ((o.predecessors ?? []).length || due < today ? null : today);
    if (o.checklist !== undefined && (!Array.isArray(o.checklist) || o.checklist.some((x) => typeof x !== "string"))) throw new Error(`addTask（${ref}）の checklist は文字列の配列にしてください`);
    const items = o.checklist?.length ? newChecklist(o.checklist) : [];
    w = addTask(w, { projectId: o.projectId, title: o.title, due, start, group: o.group ?? null, subgroup: o.subgroup ?? null, ...(items.length ? { checklist: items } : {}) });
    const id = w.tasks.at(-1).id;
    refs.set(ref, id);
    inboxIds.add(id);
    addCount++;
  }
  for (const o of adds) {
    const id = refs.get(String(o.ref).trim());
    const preds = (o.predecessors ?? []).map(resolve);
    if (!preds.length) continue;
    for (const p of preds) {
      const pt = need(p);
      if (pt.projectId !== T(id).projectId) throw new Error(`前のタスク ${p} は別のプロジェクトのタスクです`);
      if (before.has(p)) touched.add(p);
    }
    w = updateTask(w, id, { predecessors: preds }, today);
    const lower = preds.map((p) => T(p)).filter((p) => !isClosed(p)).map((p) => p.due).reduce(max, "");
    if (lower > T(id).due) {
      warnings.push(`登録するタスク ${id}（${T(id).title}）の期限は、前のタスクより前なので ${lower} に合わせました`);
      raise(id, lower, "前のタスクの期限に合わせた", inboxIds);
    }
  }

  // ①-b mergeTasks（keepId に mergeIds を吸収し、吸収元は削除）
  const checkEditable = (t, doing) => {
    if (isClosed(t)) throw new Error(`タスク ${t.id} は完了しているので、${doing}`);
    if (t.projectId == null) throw new Error(`タスク ${t.id} はプロジェクトがないので、${doing}`);
    refuseClosed(w, t.projectId, `${t.id} を${doing}`);
    if (w.running?.kind === "task" && w.running.taskId === t.id) throw new Error(`タスク ${t.id} は作業中なので、${doing}`);
  };
  for (const o of ops.filter((x) => x.op === "mergeTasks")) {
    const ids = o.mergeIds;
    if (!Array.isArray(ids) || !ids.length) throw new Error("mergeTasks には mergeIds（吸収するタスクの ID の配列）が必要です");
    if (new Set([o.keepId, ...ids]).size !== ids.length + 1) throw new Error("mergeTasks の ID が重複しています");
    const keep = need(o.keepId);
    const gone = ids.map(need);
    const all = [keep, ...gone];
    for (const t of all) {
      checkEditable(t, "統合できません");
      if (t.projectId !== keep.projectId) throw new Error(`タスク ${t.id} は別のプロジェクトのタスクです`);
    }
    const title = o.title === undefined ? keep.title : String(o.title).trim();
    if (!title) throw new Error("mergeTasks の title が空です");
    const goneSet = new Set(ids);
    const mergedDue = all.map((t) => t.due).reduce(max, "");
    const starts = all.map((t) => t.start).filter(Boolean).sort();
    const preds = [...new Set(all.flatMap((t) => t.predecessors ?? []))].filter((p) => p !== keep.id && !goneSet.has(p));
    if (all.some((t) => t.status !== keep.status)) warnings.push(`統合: ${ids.join("・")} の状態は ${keep.id}（${keep.status}）に合わせます`);
    // 吸収元の次のタスクは、残す側の次のタスクにする（先に付け替えるので、前のタスクの付け替えで循環すれば updateTask が断る）
    w = { ...w, tasks: w.tasks.map((t) => (goneSet.has(t.id) || t.id === keep.id || !(t.predecessors ?? []).some((p) => goneSet.has(p)) ? t : { ...t, predecessors: [...new Set(t.predecessors.map((p) => (goneSet.has(p) ? keep.id : p)))] })) };
    const memo = [keep.memo, ...gone.filter((t) => t.memo).map((t) => `【${t.id} ${t.title}】\n${t.memo}`)].filter(Boolean).join("\n\n");
    w = updateTask(w, keep.id, { title, memo, predecessors: preds, ...(starts[0] ? { start: starts[0] } : {}) }, today);
    // チェックリストの項目と作業枠は、残す側へ移す（項目は番号を振り直す。作業枠の ID は全タスクで一意）
    const items = [...(T(keep.id).checklist ?? [])];
    let n = items.reduce((m, c) => Math.max(m, Number(/^c(\d+)$/.exec(c.id)?.[1] ?? 0)), 0);
    for (const t of gone) for (const c of t.checklist ?? []) items.push({ ...c, id: `c${++n}` });
    w = { ...w, tasks: w.tasks.map((t) => (t.id === keep.id ? { ...t, ...(items.length ? { checklist: items } : {}), sessions: [...(t.sessions ?? []), ...gone.flatMap((g) => g.sessions ?? [])] } : t)) };
    for (const t of gone) w = deleteTask(w, t.id);
    if (mergedDue > T(keep.id).due) raise(keep.id, mergedDue, "統合したタスクの期限に合わせた", inboxIds);
    inboxIds.add(keep.id);
    structCount++;
    mergeRows.push({ keepId: keep.id, title, oldTitle: keep.title, mergedIds: ids, mergedTitles: gone.map((t) => t.title), due: T(keep.id).due, checklist: items.length });
  }

  // ①-c splitTask（元のタスクを 1 つ目にし、2 つ目以降を足して、前のタスクで順に結ぶ。元の次のタスクは、最後の分割の次にする）
  for (const o of ops.filter((x) => x.op === "splitTask")) {
    const t = need(o.taskId);
    checkEditable(t, "分割できません");
    const parts = o.parts;
    if (!Array.isArray(parts) || parts.length < 2 || parts.length > 10) throw new Error("splitTask の parts は 2〜10 件にしてください");
    const used = new Set();
    const given = parts.map((p, i) => {
      if (!String(p?.title ?? "").trim()) throw new Error(`splitTask の ${i + 1} 件目に title が必要です`);
      const hasDue = p.due !== undefined, hasDays = p.businessDays !== undefined;
      if (i > 0 && hasDue === hasDays) throw new Error(`splitTask の ${i + 1} 件目には due か businessDays のどちらか一方が必要です`);
      if (i === 0 && hasDays) throw new Error("splitTask の 1 件目（元のタスク）には businessDays は使えません。due で指定してください");
      for (const c of p.items ?? []) {
        if (!(t.checklist ?? []).some((x) => x.id === c)) throw new Error(`splitTask: チェックリストの項目 ${c} が ${t.id} にありません`);
        if (used.has(c)) throw new Error(`splitTask: チェックリストの項目 ${c} が重複しています`);
        used.add(c);
      }
      return p;
    });
    // 期限を決める（businessDays は、1 つ前の分割の期限から数える。前の分割より前になる期限は、前の分割に合わせる）
    const dues = [];
    given.forEach((p, i) => {
      let d = i === 0 ? (p.due ?? t.due) : (p.due ?? dueAfter(dues[i - 1], p.businessDays, calendarOf(w.settings)));
      if (i > 0 && d < dues[i - 1]) { warnings.push(`分割 ${i + 1} 件目「${p.title}」の期限は、前の分割より前なので ${dues[i - 1]} に合わせました`); d = dues[i - 1]; }
      dues.push(d);
    });
    const lowerPred = (t.predecessors ?? []).map((x) => T(x)).filter((x) => x && !isClosed(x)).map((x) => x.due).reduce(max, "");
    if (lowerPred > dues[0]) warnings.push(`分割 1 件目「${given[0].title}」の期限 ${dues[0]} は、前のタスクの期限 ${lowerPred} より前です`);
    const lastDue = dues.at(-1);
    const oldSucc = w.tasks.filter((x) => (x.predecessors ?? []).includes(t.id));
    const moved = new Set(given.slice(1).flatMap((p) => p.items ?? []));
    const checklist = (t.checklist ?? []).filter((c) => !moved.has(c.id));
    // 1 つ目 = 元のタスク（件名と期限、チェックリストの項目の移った分だけ変わる）
    if (dues[0] !== t.due) setDue(t.id, dues[0], "分割で期限を見直した");
    w = updateTask(w, t.id, { title: String(given[0].title).trim() }, today);
    w = { ...w, tasks: w.tasks.map((x) => { if (x.id !== t.id) return x; const { checklist: _, ...rest } = x; return checklist.length ? { ...rest, checklist } : rest; }) };
    let prev = t.id;
    const ids = [t.id];
    const planParts = [{ ...given[0], due: dues[0] }];
    for (let i = 1; i < given.length; i++) {
      const p = given[i];
      const mine = (t.checklist ?? []).filter((c) => (p.items ?? []).includes(c.id)).map((c, k) => ({ ...c, id: `c${k + 1}` }));
      w = addTask(w, { projectId: t.projectId, title: String(p.title).trim(), due: dues[i], start: null, group: t.group ?? null, subgroup: t.subgroup ?? null, ...(mine.length ? { checklist: mine } : {}) });
      const id = w.tasks.at(-1).id;
      w = updateTask(w, id, { predecessors: [prev] }, today);
      const rest = w.tasks.filter((x) => x.id !== id);
      rest.splice(rest.findIndex((x) => x.id === prev) + 1, 0, w.tasks.find((x) => x.id === id)); // 直前の分割の直後に並べる
      w = { ...w, tasks: rest };
      ids.push(id);
      prev = id;
      const { businessDays: _b, ...fixed } = p;
      planParts.push({ ...fixed, due: dues[i] });
    }
    // 元の次のタスクは、最後の分割の次にする。最後の分割の期限より前なら、引き上げる
    w = { ...w, tasks: w.tasks.map((x) => (oldSucc.some((s2) => s2.id === x.id) ? { ...x, predecessors: [...new Set(x.predecessors.map((p) => (p === t.id ? prev : p)))] } : x)) };
    for (const s2 of oldSucc) raise(s2.id, lastDue, `前のタスク ${prev} の遅れ`, inboxIds);
    for (const id of ids) inboxIds.add(id);
    structCount++;
    planned.set(o, { ...o, parts: planParts });
    splitRows.push({ taskId: t.id, oldTitle: t.title, parts: given.map((p, i) => ({ id: ids[i], title: String(p.title).trim(), due: dues[i], businessDays: p.businessDays ?? null, items: i === 0 ? checklist.length : (p.items ?? []).length })) });
  }

  // ①-d addRule（会議のプロジェクト規則の追加。当たる会議にも付く。手動で付けた会議は変えない）
  for (const o of ops.filter((x) => x.op === "addRule")) {
    const keyword = String(o.keyword ?? "").trim();
    if (!keyword) throw new Error("addRule には keyword が必要です");
    if (!w.projects.some((p) => p.id === o.projectId)) throw new Error(`プロジェクト ${o.projectId} がありません`);
    refuseClosed(w, o.projectId, "規則を追加できません");
    if ((w.settings?.projectRules ?? []).some((r) => String(r.keyword).trim().toLowerCase() === keyword.toLowerCase())) throw new Error(`キーワード「${keyword}」の規則はすでにあります`);
    const prev = w.events;
    w = setProjectRule(w, keyword, o.projectId);
    const hit = [...new Set(w.events.filter((e, i) => e.projectBy === "rule" && e.projectId === o.projectId && !(prev[i].projectBy === "rule" && prev[i].projectId === o.projectId)).map((e) => e.title))];
    const count = w.events.filter((e, i) => e.projectBy === "rule" && e.projectId === o.projectId && !(prev[i].projectBy === "rule" && prev[i].projectId === o.projectId)).length;
    if (keyword.length < 3) warnings.push(`規則のキーワード「${keyword}」は短いので、ほかの会議にも当たることがあります`);
    if (!count) warnings.push(`規則「${keyword}」に当たる会議は、いまありません`);
    ruleRows.push({ keyword, projectId: o.projectId, reason: String(o.reason ?? ""), meetings: hit.slice(0, 5), meetingCount: count });
  }

  // ② moveDue（日数は、その時点の期限から数える）
  for (const o of ops.filter((x) => x.op === "moveDue")) {
    const id = resolve(o.taskId);
    const t = need(id);
    if (isClosed(t)) throw new Error(`タスク ${id} は完了しているので、期限を動かせません`);
    if (t.projectId != null) refuseClosed(w, t.projectId, `${id} の期限を動かせません`);
    let delta;
    if (Number.isInteger(o.deltaDays)) delta = o.deltaDays;
    else if (typeof o.newDue === "string") delta = diffDays(o.newDue, t.due);
    else throw new Error(`moveDue（${id}）には deltaDays か newDue が必要です`);
    if (!delta) throw new Error(`moveDue（${id}）の動かす日数が 0 日です`);
    const impact = computeImpact(w, id, delta, { compress: !!o.compress });
    const ids = [];
    for (const c of impact.changes) { setDue(c.taskId, c.newDue, c.reason); ids.push(c.taskId); }
    // この計画が触った（動かした・前のタスクに足した）前のタスクの期限より前には、手動の前倒しでもしない（遅い方を採る）
    const lower = (T(id).predecessors ?? []).filter((p) => changed.has(p) || touched.has(p)).map((p) => T(p)).filter((p) => !isClosed(p)).map((p) => ({ id: p.id, due: p.due }));
    const need2 = lower.reduce((a, b) => (b.due > a.due ? b : a), { id: null, due: "" });
    if (need2.id && need2.due > T(id).due) {
      warnings.push(`${id} は、前のタスク ${need2.id} の新しい期限より前にできないので、${need2.due} にしました`);
      const raised = new Set(ids);
      raise(id, need2.due, `前のタスク ${need2.id} の期限より前にできない`, raised);
      ids.splice(0, ids.length, ...raised); // 引き上げで動いた次のタスクも、変更履歴に載せる
    }
    // 動かした先の期限の注意（提案は止めない）。引き上げ済みの前のタスクは、上で合わせてあるので出ない
    const newDue = T(id).due;
    if (offDay(newDue)) warnings.push(`${id} の新しい期限 ${newDue} は休みの日です`);
    if (newDue < today) warnings.push(`${id} の新しい期限 ${newDue} は、今日（${today}）より前です`);
    for (const p of (T(id).predecessors ?? []).map((x) => T(x)).filter((x) => x && !isClosed(x) && x.due > newDue)) {
      warnings.push(`${id} の新しい期限 ${newDue} は、前のタスク ${p.id} の期限 ${p.due} より前です`);
    }
    moves.push({ deltaDays: delta, taskIds: ids });
    for (const x of ids) if (before.has(x)) touched.add(x);
  }

  const { errors } = validate(w);
  if (errors.length) throw new Error(errors.join(" / "));

  const dueRows = [...changed].filter((id) => before.has(id) && T(id) && before.get(id).due !== T(id).due)
    .map((id) => ({ taskId: id, title: T(id).title, oldDue: before.get(id).due, newDue: T(id).due, reason: reasons.get(id) }));
  // プロジェクト期限の超過（動いたタスクがあるプロジェクトだけ）
  for (const p of w.projects ?? []) {
    const movedHere = dueRows.some((r) => T(r.taskId).projectId === p.id && r.newDue > p.due && r.newDue > r.oldDue);
    if (!movedHere) continue;
    const latest = w.tasks.filter((t) => t.projectId === p.id).map((t) => t.due).reduce(max, "");
    warnings.push(`${p.name}の期限（${p.due}）を超えます（最後のタスクは ${latest}）`);
  }

  // 前のタスクが、そのまた前のタスクに合わせて引き上げられると、businessDays の期限も引き上げられ、営業日が吸収される。表の営業日と食い違うので知らせる
  for (const o of adds.filter((x) => x.businessDays !== undefined)) {
    const ref = String(o.ref).trim();
    if (T(refs.get(ref)).due !== dueOf.get(ref)) warnings.push(`登録するタスク ${ref}（${o.title}）の営業日 ${o.businessDays} は、前のタスクの期限が引き上げられたため反映されていません（期限は ${T(refs.get(ref)).due}）`);
  }
  const addRows = adds.map((o) => { const t = T(refs.get(String(o.ref).trim())); return { ref: String(o.ref).trim(), title: t.title, projectId: t.projectId, group: t.group ?? null, subgroup: t.subgroup ?? null, due: t.due, businessDays: o.businessDays ?? null, start: t.start ?? null, predecessors: o.predecessors ?? [], checklist: (t.checklist ?? []).map((c) => c.text) }; });
  const sections = [];
  if (mergeRows.length) sections.push({ kind: "merge", rows: mergeRows });
  if (splitRows.length) sections.push({ kind: "split", rows: splitRows });
  if (ruleRows.length) sections.push({ kind: "rule", rows: ruleRows });
  if (addRows.length) sections.push({ kind: "add", rows: addRows });
  if (dueRows.length) sections.push({ kind: "due", rows: dueRows });
  return { data: w, ops: ops.map((o) => planned.get(o) ?? o), sections, warnings, moves, inboxIds: [...inboxIds], addCount, structCount };
}

/** 変更案の表の同一性（提案と、いまのデータでの計算結果の比較用）。登録する開始日の既定（日付で変わる）と、理由の文は含めない */
const sectionsKey = (sections) => JSON.stringify(sections.map((s) => [s.kind, s.rows.map((r) =>
  s.kind === "due" ? [r.taskId, r.oldDue, r.newDue] : s.kind === "project" ? [r.taskId, r.projectId] : s.kind === "merge" ? [r.keepId, r.title, r.mergedIds] : s.kind === "split" ? [r.taskId, r.parts.map((p) => [p.title, p.due, p.items])] : s.kind === "rule" ? [r.keyword, r.projectId, r.meetingCount] : [r.ref, r.title, r.projectId, r.group, r.subgroup, r.due, r.predecessors, r.checklist])]));

const count = (sections, kind) => sections.find((s) => s.kind === kind)?.rows.length ?? 0;

/** 変更案（sections）の要約。例: 「登録 2 件・期限の変更 3 件」。プロジェクトの候補は「プロジェクトの候補 2 件」（選んだあとの 1 件は「プロジェクトの付与 1 件」） */
export function summarizeSections(sections) {
  const n = count(sections, "project");
  if (n) return n === 1 ? "プロジェクトの付与 1 件" : `プロジェクトの候補 ${n} 件`;
  const rules = count(sections, "rule");
  if (rules && !["add", "due", "merge", "split"].some((k) => count(sections, k))) return `規則の追加 ${rules} 件`;
  const extra = ["merge", "split", "rule"].filter((k) => count(sections, k)).map((k) => `${{ merge: "統合", split: "分割", rule: "規則の追加" }[k]} ${count(sections, k)} 件`);
  return [`登録 ${count(sections, "add")} 件`, ...extra, `期限の変更 ${count(sections, "due")} 件`].join("・");
}

/** 操作の計画（データは変えない）。例外: 不明なタスク・プロジェクト、循環、別のプロジェクトの前のタスク、完了済みの moveDue、依頼で受けない op、など */
export function planOps(data, ops, { today }) {
  const s = simulate(data, ops, today);
  return { ops: s.ops, sections: s.sections, warnings: s.warnings };
}

/** プロジェクトの候補から 1 つ（choice は 0 始まり）を選んだ提案。候補が 1 つなら choice は要らない。setProject でない提案は、そのまま返す */
export function pickCandidate(proposal, choice) {
  const rows = proposal.sections?.find((s) => s.kind === "project")?.rows;
  if (!rows || (rows.length === 1 && choice == null)) return proposal;
  if (!Number.isInteger(choice) || choice < 0 || choice >= rows.length) throw new Error(`候補を 1 つ選んでください（1〜${rows.length}）`);
  return { ...proposal, ops: [proposal.ops[choice]], sections: [{ kind: "project", rows: [rows[choice]] }] };
}

/** 提案を適用する。いまのデータで操作をもう一度計算して、提案の表と違う（または計算できない）ときは、code: "stale" の例外（データは変えない） */
export function applyProposal(data, proposal, { reason, cause, today }) {
  const why = String(reason ?? "").trim();
  if (!why) throw new Error("理由を入力してください");
  if (!CAUSES.includes(cause)) throw new Error(`原因は ${CAUSES.join("・")} のいずれかにしてください`);
  // 保存済みの提案に、依頼で受けなくなった操作が残っていたら、提案後にデータが変わったときと同じく、失敗にする（code: "stale"）
  try { checkOps(proposal.ops); } catch (e) { throw Object.assign(e, { code: "stale" }); }
  if (proposal.ops.filter((o) => o.op === "setProject").length > 1) throw new Error("プロジェクトの候補を 1 つ選んでください");
  const stale = (message = "提案のあとにデータが変わりました。もう一度提案してもらってください") => Object.assign(new Error(message), { code: "stale" });

  let s;
  try { s = simulate(data, proposal.ops, today); } catch { throw stale(); }
  if (sectionsKey(s.sections) !== sectionsKey(proposal.sections ?? [])) throw stale();
  const log = [...(s.data.changeLog ?? [])];
  for (const m of s.moves) log.push({ at: today, taskIds: m.taskIds, reason: why, cause, deltaDays: m.deltaDays });
  if (s.addCount || s.structCount) {
    log.push({ at: today, taskIds: [...s.inboxIds], reason: `受信箱: ${summarizeSections(s.sections)}`, cause: null, deltaDays: 0, source: "inbox" });
  }
  const out = { ...s.data, changeLog: log };
  const { errors } = validate(out);
  if (errors.length) throw new Error(errors.join(" / "));
  return out;
}

/** 画面の承認（HTML 自身が適用して保存する）の編集。依頼が proposed でなければ例外。提案のあとにデータが変わっていた（stale）ときは、failed にする。choice はプロジェクトの候補の番号（0 始まり） */
export function approveEdit(data, id, { reason, cause, today, now, choice }) {
  const cur = getRequest(data, id);
  if (cur?.status !== "proposed") throw new Error("この依頼は、すでに処理されています");
  const proposal = pickCandidate(cur.proposal, choice);
  let next;
  try { next = applyProposal(data, proposal, { reason, cause, today }); }
  catch (e) { if (e.code === "stale") return markFailed(data, id, e.message, now); throw e; }
  return markApplied(next, id, { by: "html", summary: `${summarizeSections(proposal.sections)}を反映しました`, now });
}
