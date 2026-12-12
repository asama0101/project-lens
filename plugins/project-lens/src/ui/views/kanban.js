// タブ「かんばん」: 状態ごとの 4 列（列の計算は core/kanban.js）。カードのドラッグで状態を変える（app.js の dropToColumn）。
// 列: section.kb-col[data-kbcol] / カード: article.kb-card[data-kbcard]（data-dragtask は付けない。予定の枠を置く処理に流れるため）/ 件名: data-gedit（編集の窓）
import { kanbanColumns, DONE_DAYS } from "../../core/kanban.js";
import { isClosed, lockReason } from "../../core/schema.js";
import { lateInfoOf } from "../../core/metrics.js";
import { checklistCount } from "../../core/checklist.js";
import { esc, fmtMD, NO_PROJECT } from "../common.js";
import { statusCellHtml } from "./project.js";
import { renderTaskPop } from "./taskpop.js";

function cardHtml(data, t, today, byId) {
  const p = data.projects.find((o) => o.id === t.projectId);
  const late = !!t.due && t.due < today && t.status !== "Done";
  const ck = checklistCount(t);
  const predWait = (t.predecessors ?? []).some((id) => byId.has(id) && !isClosed(byId.get(id)));
  const meta = [
    t.due ? `<span${late ? ' class="late"' : ""}>期限 ${fmtMD(t.due)}${late ? " 期限超過" : ""}</span>` : "",
    t.start ? `<span>開始 ${fmtMD(t.start)}</span>` : "",
    ck.total ? `<span>チェック ${ck.done}/${ck.total}</span>` : "",
    t.status === "Waiting" && t.waitingOn?.party ? `<span>待ち: ${esc(t.waitingOn.party)}</span>` : "",
  ].filter(Boolean).join("");
  return `<article class="kb-card${late ? " late" : ""}" draggable="true" data-kbcard="${esc(t.id)}"><div class="kb-proj">${esc(p?.name ?? NO_PROJECT.name)}</div><button class="kb-title" data-gedit="${esc(t.id)}">${esc(t.title)}</button><div class="kb-meta">${meta}${predWait ? `<span class="pill wait">前のタスク待ち</span>` : ""}</div></article>`;
}

/** @param opts.proj  "all"・プロジェクト ID・"none"（プロジェクトなし）。一覧に無い ID は "all" */
export function renderKanban(data, today, opts = {}) {
  const proj = opts.proj === "none" || data.projects.some((p) => p.id === opts.proj) ? opts.proj : "all";
  const opt = (v, l) => `<option value="${esc(v)}"${v === proj ? " selected" : ""}>${esc(l)}</option>`;
  const pick = `<label class="pfilter">プロジェクト <select class="in sm" data-kbproj aria-label="プロジェクトで絞り込み">${opt("all", "すべて")}${data.projects.map((p) => opt(p.id, `${p.name}（${p.status}）`)).join("")}${opt("none", NO_PROJECT.name)}</select></label>`;
  const byId = new Map(data.tasks.map((t) => [t.id, t]));
  const cols = kanbanColumns(data, today, proj).map((c) => `<section class="kb-col" data-kbcol="${esc(c.status)}" aria-label="${esc(c.status)}"><h2>${esc(c.status)} <span class="muted">${c.tasks.length}</span></h2>${c.tasks.map((t) => cardHtml(data, t, today, byId)).join("")}</section>`).join("");
  const pt = opts.tpop ? byId.get(opts.tpop.id) : null;
  const pop = pt ? renderTaskPop(data, opts.tpop, statusCellHtml(pt, { pendingWait: opts.pendingWait, pendingDone: opts.pendingDone }, lateInfoOf(data, pt, today).overdue > 0, { lock: lockReason(data, pt) }), { ids: false }) : "";
  return `<div class="toolbar ptool"><div class="ptool-row">${pick}<span class="note">カードを別の列へドラッグすると、状態が変わります。Done の列は、直近 ${DONE_DAYS} 日に完了したものだけです。</span></div></div><div class="kb">${cols}</div>${pop}`;
}
