// プロジェクト画面: 絞り込み × ガント／リスト、右に「今日のタスク」「この週のタスク候補」
import { projectProgress, projectFlags, lateInfoOf, ganttRows } from "../../core/metrics.js";
import { projectHours } from "../../core/workload.js";
import { TASK_STATUS, PROJECT_STATUS, isProjectClosed, lockReason, editLockReason, lockReasonOfProject } from "../../core/schema.js";
import { esc, fmtMD, overText, flagPills, delNote, NO_PROJECT, dateInputHtml, suggestWaitHtml, secHandleHtml, lockAttr, lockNoteHtml, openProjects, projectChoices, foldAllHtml } from "../common.js";
import { groupLabels, groupSections, filterTasks, sectionKinds, foldKey, foldSummary, projectFoldKeys } from "../../core/groups.js";
import { renderGantt, CLOSED_HIDDEN } from "./gantt.js";
import { doneAskHtml } from "./prio.js";
import { renderTaskPop, predEditHtml, startInputHtml, taskFieldHtml } from "./taskpop.js";
import { checklistEditorHtml } from "./checklist.js";
import { checklistCount } from "../../core/checklist.js";

/** 状態の欄（選択。待ち先の入力・Done の確認が出ているときは、その表示）。リストとガントの編集の窓で共用。
 *  inline: false（リスト）では、確認を欄に入れず、select だけを返す（確認は行の直下の全幅の行に、askHtml で出す）。
 *  lock: 完了したプロジェクトのタスクの理由（lockReason）。あれば select を disabled にする */
export function statusCellHtml(t, opts, late, { inline = true, lock = null } = {}) {
  const ask = inline ? askHtml(t, opts) : "";
  if (ask) return ask;
  const id = esc(t.id);
  return `<select class="in" data-f="status" data-id="${id}" aria-label="${id} の状態"${lockAttr(lock)}>${TASK_STATUS.map((o) => `<option ${o === t.status ? "selected" : ""}>${o}</option>`).join("")}</select>${late ? ` <span class="pill late">期限超過</span>` : ""}`;
}

/** 待ち先の入力・Done の確認（出ていなければ ""） */
function askHtml(t, opts) {
  const id = esc(t.id);
  if (opts.pendingWait === t.id) {
    return `<div class="ask" style="max-width:none">待ち先を入力<input class="in" data-waitparty="${id}" data-enter="wait" placeholder="ベンダー・部署名" aria-label="${id} の待ち先"><div style="margin-top:4px">回答予定日（任意） ${dateInputHtml({ attrs: `data-waitexp="${id}" data-enter="wait" aria-label="${id} の回答予定日"`, label: "回答予定日" })}</div><div style="display:flex;gap:6px;margin-top:4px"><button class="btn" data-waitok="${id}">Waiting にする</button><button class="btn" data-waitno>やめる</button></div></div>`;
  }
  if (opts.pendingDone?.id === t.id) return doneAskHtml(opts.pendingDone);
  return "";
}

/** リストの「チェック」列。押すと、その行の下に編集欄が開く（開いているタスクは opts.checkOpen の Set）。
 *  lock（完了したプロジェクト）のときも、項目があれば開いて読める。項目が無ければ（「＋ 追加」）disabled */
function checkCell(t, opts, lock) {
  const { total, done } = checklistCount(t);
  const open = !!opts.checkOpen?.has(t.id);
  const label = total ? `${open ? "▾" : "▸"} ${done}/${total}` : "＋ 追加";
  return `<button class="ck-toggle${total ? "" : " ck-empty"}" data-cktoggle="${esc(t.id)}" aria-expanded="${open}" aria-label="${esc(t.id)} のチェックリスト"${total ? "" : lockAttr(lock)}>${label}</button>`;
}

/** 一括操作の帯（リストで 1 件以上選んでいるとき）。入力の値は bk（下書き）から。確定は app.js の bulkRun */
function bulkBarHtml(data, n, bk) {
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(l)}</option>`;
  return `<div class="bulk" role="group" aria-label="選んだタスクの一括操作"><b>${n} 件を選択中</b>
    <select class="in sm" data-bkv="status" aria-label="変更後の状態">${TASK_STATUS.map((o) => opt(o, o, bk.status)).join("")}</select><button class="btn sm" data-bk="status">状態を変える</button>
    期限 +<input class="in sm" type="text" inputmode="numeric" data-bkv="days" value="${esc(bk.days)}" data-enter="bkdays" aria-label="期限をずらす日数" style="width:3.5em">日<button class="btn sm" data-bk="shift">期限をずらす</button>
    ${dateInputHtml({ value: bk.date, cls: "in sm", attrs: 'data-bkv="date" data-enter="bkdate" aria-label="期限にする日付"', label: "期限にする日付" })}<button class="btn sm" data-bk="date">この日にする</button>
    <select class="in sm" data-bkv="project" aria-label="移し先のプロジェクト">${opt("", "プロジェクトを選ぶ", bk.project)}${opt("none", NO_PROJECT.name, bk.project)}${openProjects(data).map((o) => opt(o.id, o.name, bk.project)).join("")}</select><button class="btn sm" data-bk="project">プロジェクトを変える</button>
    <button class="btn sm" data-bk="clear">選択を解除</button></div>`;
}

function renderList(data, p, today, opts) {
  const none = p.id === null;
  const prog = none ? null : projectProgress(data, p.id);
  const allTasks = data.tasks.filter((t) => t.projectId === p.id);
  const tasks = opts.filtering ? filterTasks(allTasks, { q: opts.q, status: opts.status }) : allTasks; // 進捗・削除の件数は、絞り込みによらず全タスク
  const labels = groupLabels(data.settings);
  const heads = ["", "ID", labels.group, labels.subgroup, "件名", "プロジェクト", "状態", "開始", "期限", "チェック", "前のタスク", "待ち先", "繰り返し", "メモ", ""];
  const cols = heads.length; // 全幅の行（グループ・チェックリスト・確認）の colspan
  const rowOf = (t) => {
    const tlock = lockReason(data, t), toff = lockAttr(tlock); // 完了したプロジェクトのタスクは、行の入力欄・ボタンをすべて disabled、⠿ を出さない。状態・メモ・削除・選択は、こちらだけを見る（Done のタスクでも使える）
    const lock = editLockReason(data, t), off = lockAttr(lock); // Done のタスクは、状態・メモ・削除・選択以外の入力欄を disabled、⠿ を出さない
    const needParty = t.status === "Waiting" && !t.waitingOn?.party ? `<span class="pill wait">待ち先を入力</span>` : "";
    const dependents = data.tasks.filter((o) => (o.predecessors ?? []).includes(t.id)).map((o) => o.id);
    const delCell = `<button class="btn" data-del="${esc(t.id)}" data-del2note="${esc(delNote(dependents))}" aria-label="${esc(t.id)} を削除"${toff}>削除</button>`; // 2 度押し（app.js の armDel）。注記はボタンの下に重ねて出す
    const li = lateInfoOf(data, t, today), late = li.overdue > 0;
    const rowCls = li.overdue || li.lapsed ? "late" : "";
    return `<tr${rowCls ? ` class="${rowCls}"` : ""} data-row="${esc(t.id)}" data-mvrow="${esc(t.id)}"><td class="bksel" data-l="選択"><input type="checkbox" data-bksel="${esc(t.id)}" ${opts.sel?.has(t.id) ? "checked" : ""} aria-label="${esc(t.id)} を選ぶ"${toff}></td><td class="id" data-l="ID">${opts.filtering || lock ? "" : `<span class="mv" draggable="true" data-mvh="${esc(t.id)}" title="ドラッグで並べ替え" aria-label="${esc(t.id)} を並べ替え">⠿</span>`}${esc(t.id)}</td>
      <td data-l="${esc(labels.group)}"><input class="in gi" data-f="group" data-id="${esc(t.id)}" value="${esc(t.group ?? "")}" aria-label="${esc(t.id)} の${esc(labels.group)}"${off}></td>
      <td data-l="${esc(labels.subgroup)}"><input class="in gi" data-f="subgroup" data-id="${esc(t.id)}" value="${esc(t.subgroup ?? "")}" aria-label="${esc(t.id)} の${esc(labels.subgroup)}"${off}></td>
      <td data-l="件名"><input class="in" id="f-${esc(t.id)}-t" data-f="title" data-id="${esc(t.id)}" value="${esc(t.title)}" aria-label="${esc(t.id)} の件名"${off}></td>
      <td data-l="プロジェクト"><select class="in sm" data-f="projectId" data-id="${esc(t.id)}" aria-label="${esc(t.id)} のプロジェクト"${off}>${projectChoices(data, t.projectId).map(([v, l]) => `<option value="${esc(v)}"${v === (t.projectId ?? "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${suggestWaitHtml(data, t)}</td>
      <td data-l="状態">${statusCellHtml(t, opts, late, { inline: false, lock: tlock })}</td>
      <td data-l="開始">${startInputHtml(data, t)}</td>
      <td data-l="期限">${dateInputHtml({ value: t.due, attrs: `data-f="due" data-id="${esc(t.id)}" aria-label="${esc(t.id)} の期限"${off}`, label: "期限" })}${li.overdue ? `<span class="latenote">▲ ${li.overdue} 日超過</span>` : ""}</td>
      <td data-l="チェック">${checkCell(t, opts, lock)}</td>
      <td data-l="前のタスク">${predEditHtml(data, t)}</td>
      <td data-l="待ち先"><input class="in" data-f="party" data-id="${esc(t.id)}" value="${esc(t.waitingOn?.party ?? "")}" placeholder="${t.status === "Waiting" ? "ベンダー・部署名" : "—"}" ${lock || t.status === "Waiting" ? "" : "disabled"} aria-label="${esc(t.id)} の待ち先"${off}>${needParty}${dateInputHtml({ value: t.waitingOn?.expected ?? "", cls: "in sm", attrs: `data-f="expected" data-id="${esc(t.id)}"${lock ? off : ` title="回答予定日" ${t.status === "Waiting" && t.waitingOn?.party ? "" : "disabled"}`} aria-label="${esc(t.id)} の回答予定日"`, label: "回答予定日" })}${li.lapsed ? `<span class="latenote">${overText(li.lapsed)}</span>` : ""}</td>
      <td data-l="繰り返し">${taskFieldHtml(data, t, "repeat")}</td>
      <td data-l="メモ"><input class="in" data-f="memo" data-id="${esc(t.id)}" value="${esc(t.memo ?? "")}" placeholder="メモ" aria-label="${esc(t.id)} のメモ"${toff}></td>
      <td data-l="">${delCell}</td></tr>${(() => { const ask = askHtml(t, opts); return ask ? `<tr class="askrow"><td colspan="${cols}"><div class="askwrap">${ask}</div></td></tr>` : ""; })()}${opts.checkOpen?.has(t.id) ? `<tr class="ck-tr" data-ckpanel="${esc(t.id)}"><td colspan="${cols}">${checklistEditorHtml(t, { lock })}</td></tr>` : ""}`;
  };
  // (大項目, 中項目) ごとに見出し行を入れて並べる。「＋」はそのグループへ追加する入口なので、0 件でも「（なし）」を出す
  const secs = groupSections(tasks, { ensureNone: !none && !opts.filtering }); // 絞り込み中は、0 件のグループ見出しを出さない
  const kinds = sectionKinds(secs); // 見出しの ⠿（大項目なし・プロジェクトなし・絞り込み中は出さない）
  const plock = none ? null : lockReasonOfProject(p), poff = lockAttr(plock); // 完了したプロジェクト: 見出しの ⠿・＋、マイルストーンの追加を出さず、プロジェクトの項目は disabled（状態の選択だけ有効）
  const fixed = none || opts.filtering || !!plock; // 見出しの ⠿・＋ を出さない
  const folded = opts.folded ?? new Set();
  const isFolded = (sec) => !opts.filtering && folded.has(foldKey(p.id, sec.group, sec.subgroup)); // 絞り込み中は、畳みを無視する
  const noHandle = fixed || secs.some(isFolded); // 畳んだ見出しがあるときも、隠れた行をまたいで動かさないよう ⠿ を出さない（＋ は出す）
  const spans = new Map();
  const spanOf = (t) => { if (!spans.size) for (const r of ganttRows(data, p.id).rows) spans.set(r.taskId, r); return spans.get(t.id); }; // 畳んだ見出しがあるときだけ測る
  const foldBtn = opts.filtering ? "" : foldAllHtml(p.id, projectFoldKeys(allTasks, p.id), folded); // 絞り込み中は、畳みを無視するので出さない
  const rows = secs.map((sec, i) => {
    const name = `${sec.group || "（なし）"}${sec.subgroup ? ` ▸ ${sec.subgroup}` : ""}`;
    const fold = isFolded(sec);
    const sum = fold ? foldSummary(sec.tasks, spanOf, () => false) : null;
    const at = `data-ag="${esc(sec.group)}" data-asg="${esc(sec.subgroup)}"`;
    const toggle = opts.filtering ? "" : `<button class="secfold" data-secfold="${esc(p.id)}" ${at} aria-expanded="${!fold}" aria-label="${esc(name)} を${fold ? "開く" : "畳む"}">${fold ? "▸" : "▾"}</button>`;
    const note = sum ? ` <span class="muted">${sum.count} 件（Done ${sum.done}）${sum.start ? `　${fmtMD(sum.start)}〜${fmtMD(sum.end)}` : ""}</span>` : "";
    return `<tr class="grp-tr"${opts.filtering || fold ? "" : ` data-mvgrp="${esc(p.id)}" data-mvg="${esc(sec.group)}" data-mvsg="${esc(sec.subgroup)}"`}><td colspan="${cols}">${toggle}${noHandle || !kinds[i] ? "" : secHandleHtml(p.id, kinds[i], sec)}<b>${esc(sec.group || "（なし）")}</b>${sec.subgroup ? ` <span class="muted">▸ ${esc(sec.subgroup)}</span>` : ""}${note}${fixed ? "" : ` <button class="plus" data-addat="${esc(p.id)}" ${at} aria-label="${esc(name)} にタスクを追加">＋</button>`}</td></tr>${fold ? "" : sec.tasks.map(rowOf).join("")}`;
  }).join("");

  const projTaskIds = new Set(allTasks.map((t) => t.id));
  const log = data.changeLog.filter((l) => l.source == null || Number(l.deltaDays) !== 0).filter((l) => (l.taskIds ?? []).some((id) => projTaskIds.has(id)))
    .map((l) => `<li><span class="d">${fmtMD(l.at)}</span><span><span class="pill">${esc(l.cause ?? "—")}</span> ${esc(l.reason)} <span class="mono muted">(${esc((l.taskIds ?? []).join(", "))}・${Number(l.deltaDays) > 0 ? "+" : ""}${Number(l.deltaDays)}日)</span></span></li>`).join("")
    || `<li class="muted">変更履歴はありません。</li>`;

  const ms = (p.milestones ?? []).map((m, i) => `<div class="msrow"><input class="in" data-mf="name" data-pid="${esc(p.id)}" data-i="${i}" value="${esc(m.name)}" aria-label="マイルストーン名"${poff}>${dateInputHtml({ value: m.date, cls: "in sm", attrs: `data-mf="date" data-pid="${esc(p.id)}" data-i="${i}" aria-label="マイルストーンの日付"${poff}`, label: "マイルストーンの日付" })}<button class="btn" data-msdel="${esc(p.id)}|${i}" aria-label="${esc(m.name)} を削除"${poff}>削除</button></div>`).join("")
    || '<p class="muted" style="margin:0">マイルストーンはありません。</p>';

  const delProj = `<button class="btn" data-pdel="${esc(p.id)}" data-del2note="プロジェクトと配下のタスク ${allTasks.length} 件を削除します"${poff}>プロジェクトを削除</button>`;

  const table = `<div class="twrap"><div class="thstrip" aria-hidden="true"></div><div class="tscroll tlist"><table class="tbl edit"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${cols}" class="muted">該当なし</td></tr>`}</tbody></table></div></div>`;
  if (none) return `<section class="panel" aria-label="${esc(p.name)}"><div class="pstick"><div class="prow"><h2>${esc(p.name)}</h2>${foldBtn}</div></div>${table}</section>`;

  return `<section class="panel" aria-label="${esc(p.name)}" data-pst="${esc(p.status)}"><div class="pstick"><div class="prow"><h2><input class="in" data-pf="name" data-pid="${esc(p.id)}" value="${esc(p.name)}" style="font-size:17px;font-weight:700" aria-label="プロジェクト名"${poff}></h2><label>状態 <select class="in sm" data-pf="status" data-pid="${esc(p.id)}" aria-label="${esc(p.name)} の状態">${PROJECT_STATUS.map((o) => `<option ${o === p.status ? "selected" : ""}>${o}</option>`).join("")}</select></label>${lockNoteHtml(plock)}${foldBtn}</div><div class="phead"><div><div class="kv" style="align-items:center">
      <label>開始 ${dateInputHtml({ value: p.start, cls: "in sm", attrs: `data-pf="start" data-pid="${esc(p.id)}" aria-label="${esc(p.name)} の開始日"${poff}`, label: "開始日" })}</label>
      <label>期限 ${dateInputHtml({ value: p.due, cls: "in sm", attrs: `data-pf="due" data-pid="${esc(p.id)}" aria-label="${esc(p.name)} の期限"${poff}`, label: "期限" })}</label>
      <span>全体の消化率 <b class="mono">${prog.done}/${prog.total}</b> (${Math.round(prog.rate * 100)}%)</span><span class="mono hrs">${(() => { const hh = projectHours(data, p.id); return `稼働 ${(hh.task + hh.meeting).toFixed(1)}h（タスク ${hh.task.toFixed(1)}h・会議 ${hh.meeting.toFixed(1)}h）`; })()}</span></div></div><div>${flagPills(data, p.id, today, projectFlags(data, p.id, today))}</div></div>
    </div>${table}
    <div style="display:flex;gap:12px;align-items:center;margin-top:12px;flex-wrap:wrap"><span class="note">変更はその場でファイルに保存されます。次のタスクの日程をまとめて見直すときは、画面の下端の「Claude Code に依頼する」に頼みます。</span></div>
    <h2 style="margin:18px 0 8px;font-size:13px">マイルストーン</h2>
    <div class="mslist">${ms}${plock ? "" : `<div><button class="btn" data-msadd="${esc(p.id)}">＋ マイルストーンを追加</button> <span class="note">ガントに◆で表示されます。</span></div>`}</div>
    <h2 style="margin:18px 0 2px;font-size:13px">日程変更の履歴</h2><p class="note" style="margin:0 0 8px">日程が動いたとき、いつ・何が・なぜ動いたか(原因: ベンダー／社内／自分)の記録です。「Claude Code に依頼する」で期限の変更を反映したときと、取り込みで日程が動いたときに記録されます。画面で期限を直接変えたときは記録されません。</p><ul class="log">${log}</ul>
    <div style="margin-top:18px">${delProj}</div></section>`;
}

/** タブに出すプロジェクト（状態が「完了」でないもの。選択中のものは出す） */
export const chipProjects = (data, filter) => data.projects.filter((p) => p.status !== "完了" || p.id === filter);

/**
 * @param opts.filter  "all"・"none"（プロジェクトなし）・projectId
 * @param opts.view    "gantt" | "list"
 * @param opts.window  ガントの表示期間
 * @param opts.tpop    ガントの編集の窓({ id, x, y })。なければ出さない
 * @param opts.showClosed  「すべて」に完了のプロジェクトを出す（1 つを選んでいるときは、閉じていても出す）
 */
export function renderProjects(data, today, opts = {}) {
  const { view = "gantt", hideDone = false } = opts;
  const addBtn = `<button class="btn" data-addproject>＋ プロジェクトを追加</button>`;
  const hasNone = data.tasks.some((t) => t.projectId == null);
  if (!data.projects.length && !hasNone) {
    return `<div class="toolbar"><div></div>${addBtn}</div><section class="panel"><p class="muted" style="margin:0">プロジェクトがありません。「＋ プロジェクトを追加」から追加してください。</p></section>`;
  }
  const filter = opts.filter && (data.projects.some((p) => p.id === opts.filter) || (opts.filter === "none" && hasNone)) ? opts.filter : "all";
  const ids = filter === "all" ? [...data.projects.filter((p) => opts.showClosed || !isProjectClosed(p)).map((p) => p.id), ...(hasNone ? [null] : [])] : [filter === "none" ? null : filter];
  // チップは、状態が「完了」のプロジェクトを出さない(選択中のあいだだけ出す)。完了のものも、プルダウンから選べる。名前だけ（状態はプルダウンに出す）
  const chips = [["all", "すべて"], ...chipProjects(data, filter).map((p) => [p.id, p.name]), ...(hasNone ? [["none", NO_PROJECT.name]] : [])]
    .map(([k, l]) => `<button class="chip-btn" data-filter="${esc(k)}" aria-pressed="${filter === k}">${esc(l)}</button>`).join("");
  const pick = `<label class="pfilter">プロジェクト <select class="in sm" data-projectpick aria-label="プロジェクト名で絞り込み"><option value="all"${filter === "all" ? " selected" : ""}>すべて</option>${data.projects.map((p) => `<option value="${esc(p.id)}"${p.id === filter ? " selected" : ""}>${esc(p.name)}（${esc(p.status)}）</option>`).join("")}${hasNone ? `<option value="none"${filter === "none" ? " selected" : ""}>${NO_PROJECT.name}</option>` : ""}</select></label>`;
  const q = opts.q ?? "", status = opts.status ?? "", filtering = !!(String(q).trim() || status); // 文字・状態の絞り込み中か（メモリのみの状態。⠿ の並べ替えは、隠れた行をまたいで別の位置へ入らないよう、絞り込み中は出さない）
  const find = `<input class="in sm" data-tq value="${esc(q)}" placeholder="件名・待ち先を検索" aria-label="件名・待ち先で検索"><select class="in sm" data-tstatus aria-label="状態で絞り込み"><option value=""${status ? "" : " selected"}>状態すべて</option>${TASK_STATUS.map((o) => `<option value="${o}"${o === status ? " selected" : ""}>${o}</option>`).join("")}</select>${filtering ? `<button class="gx" data-tclear title="絞り込みを解除します（絞り込み中は並べ替えできません）" aria-label="絞り込みを解除" style="opacity:1">×</button>` : ""}`;
  const body = view === "gantt"
    ? `<section class="panel"><h2 class="sr">ガントチャート</h2>${renderGantt(data, ids, today, { window: opts.window, hideDone, addAt: opts.addAt, msAdd: opts.msAdd, filtering, q: opts.q, status: opts.status, folded: opts.folded })}</section>`
    : !ids.length ? `<section class="panel"><p class="muted" style="margin:0">${CLOSED_HIDDEN}</p></section>`
    : `<div style="display:flex;flex-direction:column;gap:16px">${opts.sel?.size ? bulkBarHtml(data, opts.sel.size, opts.bk) : ""}${ids.map((id) => renderList(data, id === null ? NO_PROJECT : data.projects.find((p) => p.id === id), today, { ...opts, filtering })).join("")}</div>`;
  const pt = view === "gantt" && opts.tpop ? data.tasks.find((t) => t.id === opts.tpop.id) : null;
  const pop = pt ? renderTaskPop(data, opts.tpop, statusCellHtml(pt, opts, lateInfoOf(data, pt, today).overdue > 0, { lock: lockReason(data, pt) })) : "";
  // チップはプロジェクトの数だけ並ぶので、1 行に収めて横にスクロールする(折り返すと、固定の行が高くなり、表が見えなくなる)。プロジェクト名のプルダウンと追加ボタンは、スクロールの外
  const sortBtn = `<button class="chip-btn" data-projsort aria-pressed="${!!opts.projSort}" title="プロジェクトの並び順を変えます">並べ替え</button>`;
  return `<div class="toolbar ptool"><div class="chips-row" role="group" aria-label="プロジェクトで絞り込み">${chips}</div>
    <div class="ptool-end"><button class="chip-btn" data-showclosed aria-pressed="${!!opts.showClosed}">完了を表示</button>${find}${pick}${sortBtn}${addBtn}</div></div>
    ${body}${pop}${opts.projSort ? renderProjSort(data) : ""}`;
}

/** プロジェクトの並べ替えの窓。全プロジェクト（完了も）を data.projects の順に出し、行ごとにドラッグの ⠿（data-projmvh。CSS で左端に見せる）・↑（data-projmv="id:-1"）・↓（"id:1"）。両端は押せない */
export function renderProjSort(data) {
  const n = data.projects.length;
  const rows = data.projects.map((p, i) => `<li class="psort-r" data-projrow="${esc(p.id)}"><span>${esc(p.name)}（${esc(p.status)}）</span><span class="mv" draggable="true" data-projmvh="${esc(p.id)}" title="ドラッグで並べ替え" aria-label="${esc(p.name)} を並べ替え">⠿</span><button class="btn" data-projmv="${esc(p.id)}:-1" aria-label="${esc(p.name)} を上へ"${i === 0 ? " disabled" : ""}>↑</button><button class="btn" data-projmv="${esc(p.id)}:1" aria-label="${esc(p.name)} を下へ"${i === n - 1 ? " disabled" : ""}>↓</button></li>`).join("");
  return `<div class="tpop psort" role="dialog" aria-label="プロジェクトの並べ替え" data-projsortpop>
    <div class="tp-h"><b>プロジェクトの並べ替え</b><span class="muted">押すたびに保存します</span></div>
    <ol class="psort-l">${rows}</ol></div>`;
}
