// 「稼働」画面: 期間（日・週・月）ごとに、プロジェクト別のタスク（実績の作業枠）と会議（確認済み・参加するもの）の時間を見せる。プロジェクト別に、期間のタスクの完了と消化率（rangeTasks・progressByProject）も出し、末尾に期間のタスクの表を置く。
import { addDays, toMin } from "../../core/dates.js";
import { workload, periodRange, periodActuals, periodMeetings } from "../../core/workload.js";
import { meetingActualSpan } from "../../core/schedule.js";
import { taskRate } from "../../core/metrics.js";
import { rangeTasks, progressByProject } from "../../core/week.js";
import { esc, fmtMD, wdJa, dateInputHtml } from "../common.js";
import { timeFieldHtml } from "../timefield.js";
import { inlHtml } from "./todo.js";

const h = (v) => `${v.toFixed(1)}h`;
const BUSY = "作業中です。終了してから直してください";
const dateIn = (value) => dateInputHtml({ value, attrs: 'data-wf="date"', label: "日付" });
const fixForm = (a) => {
  const id = esc(a.sessionId);
  return inlHtml("wf", "実績修正", dateIn(a.date), timeFieldHtml({ attr: "wf", start: a.start, end: a.end }),
    `<button class="btn sm primary" data-wlfixsave="${id}">保存</button><button class="btn sm" data-wlfixcancel>キャンセル</button><button type="button" class="btn sm danger" data-wlremove="${id}">実績を外す</button>`);
};
const addForm = (add) => inlHtml("wf", "実績を足す", dateIn(add.date), timeFieldHtml({ attr: "wf", start: "", end: "" }),
  `<button class="btn sm primary" data-wladdsave="${esc(add.taskId)}">保存</button><button class="btn sm" data-wladdcancel>キャンセル</button>`);

const mtgForm = (m) => {
  const a = meetingActualSpan(m), id = esc(m.id);
  return inlHtml("wf", "会議の実績修正", `<span class="mono">${fmtMD(m.date)}</span>`, timeFieldHtml({ attr: "wf", start: a.start, end: a.end }),
    `<button class="btn sm primary" data-wlmtgsave="${id}">保存</button><button class="btn sm" data-wlmtgcancel>キャンセル</button><button type="button" class="btn sm danger" data-wlmtgclear="${id}">実績を消す</button>`);
};

/** 会議の「編集」を押したときの状態: edit・fix・add・other を捨てて mtg だけにする（open は残す）。同じ会議をもう一度押すと閉じる */
export function openWlMtg(wl, id) {
  return { ...wl, edit: null, fix: null, add: null, other: null, mtg: wl.mtg?.id === id ? null : { id } };
}

/** ［＋ ほかのタスクの実績を足す］で選べるタスク: そのプロジェクトのタスク（Done も。projectId が空は「プロジェクトなし」のタスク）。作業中のタスクは、終了するまで足せないので出さない */
export const otherTasks = (data, projectId) => data.tasks.filter((t) => (t.projectId ?? "") === projectId && !(data.running?.kind === "task" && data.running.taskId === t.id));

/** ［＋ ほかのタスクの実績を足す］を開くときの状態: 最初のプロジェクトとそのタスク、日付は［＋実績を足す］と同じ規則。プロジェクトが無ければ「プロジェクトなし」（空文字） */
export function otherInit(data, period, range, today) {
  const projectId = data.projects[0]?.id ?? "";
  return { projectId, taskId: otherTasks(data, projectId)[0]?.id ?? "", date: addDefaultDate(period, range, today) };
}

/** ［＋実績を足す］を開くときの日付: 日は選んだ日。週・月は、今日が期間内なら今日、期間が過去なら期間の最終日、期間が未来なら空（未来には実績を置けない） */
export function addDefaultDate(period, range, today) {
  if (period === "day") return range.start;
  if (today >= range.start && today <= range.end) return today;
  return range.end < today ? range.end : "";
}

/**
 * 読み直し・保存・外したあとの、稼働の編集の状態（S.wlEdit）の取り直し。
 * open は、期間の「タスク」の表に無いタスクを外す（黙って）。edit・fix・add・other・mtg は、対象（表のタスク・期間内の実績）が無ければ null にし、そのとき（own でないとき）だけ dropped: true。
 * own は、自分の保存・外すの直後（対象が表から消えるのは自分の操作なので知らせない）。today は、期限超過のタスクを表に数えるために要る
 */
export function reconcileWl(data, wl, range, { own = false, today } = {}) {
  const ids = new Set(rangeTasks(data, range, today).map((r) => r.task.id));
  const busy = (id) => data.running?.kind === "task" && data.running.taskId === id; // 外から作業中になったタスクは、終了するまで直せないので編集を閉じる
  const edit = wl.edit?.kind === "task" && (!ids.has(wl.edit.taskId) || busy(wl.edit.taskId)) ? null : wl.edit;
  const task = edit?.kind === "task" ? edit.taskId : null;
  const fix = wl.fix != null && !(task && periodActuals(data, task, range).some((a) => a.sessionId === wl.fix)) ? null : wl.fix;
  const add = wl.add && wl.add.taskId !== task ? null : wl.add;
  const o = wl.other, oGone = o && (!(o.projectId === "" || data.projects.some((p) => p.id === o.projectId)) || (o.taskId !== "" && !otherTasks(data, o.projectId).some((t) => t.id === o.taskId)));
  const other = oGone ? null : o; // 選んだタスクが無くなった（削除・作業中）・プロジェクトが無くなったとき
  const mtg = wl.mtg && !periodMeetings(data, range).some((m) => m.id === wl.mtg.id) ? null : wl.mtg; // 会議が消えた・期間から外れた・確認済みでなくなった・参加しなくなったとき
  const lost = (wl.edit && !edit) || (wl.fix != null && fix == null) || (wl.add && !add) || (wl.other && !other) || (wl.mtg && !mtg);
  return { wl: { ...wl, open: (wl.open ?? []).filter((id) => ids.has(id)), edit, fix, add, other, mtg }, dropped: !!lost && !own };
}

/**
 * 実績を外した・会議の実績を消したあと、対象が表から消えたときのフォーカスの戻り先（セレクタ）。data は変更後。
 * taskId を渡す（外した）: そのタスクが期間の表に残れば「編集」、残らなければ［＋ ほかのタスクの実績を足す］。
 * 渡さない（会議の実績を消した）: 会議が残れば最初の会議の「編集」、残らなければ［＋ ほかのタスクの実績を足す］
 */
export function wlFocusAfter(data, range, { taskId, today } = {}) {
  if (taskId != null) return rangeTasks(data, range, today).some((r) => r.task.id === taskId) ? `[data-wledit="${taskId}"]` : "[data-wlother]";
  return periodMeetings(data, range).length ? "[data-wlmtg]" : "[data-wlother]";
}

/** 期間の呼び名。日は 12/9、週は 12/7〜12/13、月は 12月 */
export function periodLabel(period, range) {
  if (period === "day") return fmtMD(range.start);
  if (period === "week") return `${fmtMD(range.start)}〜${fmtMD(range.end)}`;
  return `${+range.start.split("-")[1]}月`;
}

/**
 * @param opts.period "day" | "week" | "month"
 * @param opts.date   表示する日（その日・その日を含む週・月）
 * @param opts.now    {date, time} 未確認の件数を数えるための現在時刻
 * @param opts.wl     {open, edit, fix, add, other, mtg} 「タスク」の表の ▸ で開いているタスクの ID と、「編集」を押しているもの・直している実績・足す入力・会議の入力（app.js の S.wlEdit）。edit が無い一覧は見るだけ
 */
export function renderWorkload(data, today, opts = {}) {
  const { period = "day", date = today, now, wl = {} } = opts;
  const wlOpen = new Set(wl.open ?? []);
  const range = periodRange(period, date);
  const w = workload(data, range, now);
  const [y, m] = date.split("-").map(Number);
  const title = period === "day" ? `${date.replace(/-/g, "/")}(${wdJa(date)})` : period === "week" ? `${fmtMD(range.start)}〜${fmtMD(range.end)} の週` : `${y}年${m}月`;
  const todayLabel = { day: "今日", week: "今週" }[period] ?? "今月";
  const unTotal = w.unassigned.task + w.unassigned.meeting;
  const max = Math.max(0, ...w.rows.map((r) => r.total), unTotal);
  const bar = (task, meeting) => {
    const total = task + meeting;
    const width = max ? (total / max) * 100 : 0;
    const tp = total ? (task / total) * 100 : 0;
    return `<div class="wl-bar" style="width:${width.toFixed(1)}%"><i class="t" style="width:${tp.toFixed(1)}%"></i><i class="m" style="width:${(100 - tp).toFixed(1)}%"></i></div>`;
  };
  const ids = new Set(data.projects.map((p) => p.id));
  const taskRows = rangeTasks(data, range, today);
  const prog = progressByProject(taskRows);
  const unProg = { done: 0, total: 0 }; // プロジェクト未設定（null・存在しない）は、workload() の unassigned と同じく 1 行に寄せる
  for (const [id, p] of prog) if (!ids.has(id)) { unProg.done += p.done; unProg.total += p.total; }
  const sumProg = { done: taskRows.filter((r) => r.task.status === "Done").length, total: taskRows.filter((r) => r.task.status !== "Cancelled").length };
  const progCells = ({ done, total }) => total
    ? `<td class="num mono">${done} / ${total} 件</td><td><div class="wl-prog"><i style="width:${((done / total) * 100).toFixed(1)}%"></i></div> <span class="mono">${Math.round((done / total) * 100)}%</span></td>`
    : `<td class="num mono">—</td><td></td>`;
  const projName = (id) => data.projects.find((p) => p.id === id)?.name ?? "プロジェクトなし";
  const tasksTbl = taskRows.length
    ? `<div class="tscroll"><table class="tbl"><thead><tr><th>プロジェクト</th><th>タスク</th><th class="num">チェック</th><th class="num">進捗率</th><th class="num">予定</th><th class="num">実績</th></tr></thead><tbody>${taskRows.map((r) => {
      const id = r.task.id;
      const isOpen = wlOpen.has(id);
      const acts = isOpen ? periodActuals(data, id, range) : [];
      const isEdit = wl.edit?.kind === "task" && wl.edit.taskId === id;
      const dis = data.running?.kind === "task" && data.running.taskId === id ? ` disabled title="${BUSY}"` : ""; // 作業中のタスクは、終了するまで直せない
      const line = (a) => `${fmtMD(a.date)} ${a.start}〜${a.end} ${toMin(a.end) - toMin(a.start)} 分`;
      const item = (a) => wl.fix === a.sessionId ? `<li>${fixForm(a)}</li>`
        : `<li class="mono">${line(a)}${isEdit ? ` <button class="btn sm" data-wlfix="${esc(a.sessionId)}">直す</button><button class="btn sm danger" data-wlremove="${esc(a.sessionId)}">外す</button>` : ""}</li>`;
      const foot = !isEdit ? "" : wl.add?.taskId === id ? addForm(wl.add) : `<div><button class="btn sm" data-wladd="${esc(id)}"${dis}>＋実績を足す</button></div>`;
      const list = isOpen ? `<tr class="wl-acts"><td></td><td colspan="5">${acts.length ? `<ul>${acts.map(item).join("")}</ul>` : `<span class="muted">この期間の実績はありません</span>`}${foot}</td></tr>` : "";
      return `<tr><td>${esc(projName(r.task.projectId))}</td><td><button class="btn wl-open" data-wlopen="${esc(id)}" aria-expanded="${isOpen}" aria-label="${esc(r.task.title)} の実績を${isOpen ? "閉じる" : "開く"}">${isOpen ? "▾" : "▸"}</button> ${esc(r.task.title)} <button class="btn" data-wledit="${esc(id)}" aria-pressed="${isEdit}"${dis}>編集</button></td><td class="num mono">${r.checked ? `${r.checked.done} / ${r.checked.total}` : "—"}</td><td class="num mono">${Math.round(taskRate(r.task) * 100)}%</td><td class="num mono">${r.planned} 分</td><td class="num mono">${r.actual} 分</td></tr>${list}`;
    }).join("")}</tbody></table></div>`
    : `<p class="muted">この期間のタスクはありません。</p>`;
  const otherBox = !wl.other ? `<div class="wl-other"><button class="btn" data-wlother>＋ ほかのタスクの実績を足す</button></div>` : (() => {
    const o = wl.other, tasks = otherTasks(data, o.projectId);
    const sel = `<select class="in" data-wlotherproj aria-label="プロジェクト">${[{ id: "", name: "プロジェクトなし" }, ...data.projects].map((p) => `<option value="${esc(p.id)}"${p.id === o.projectId ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select>`
      + `<select class="in" data-wlothertask aria-label="タスク">${tasks.length ? tasks.map((t) => `<option value="${esc(t.id)}"${t.id === o.taskId ? " selected" : ""}>${esc(t.title)}${t.status === "Done" ? "（Done）" : ""}</option>`).join("") : `<option value="">（足せるタスクがありません）</option>`}</select>`;
    return `<div class="wl-other">${inlHtml("wf", "ほかのタスクの実績を足す", sel + dateIn(o.date), timeFieldHtml({ attr: "wf", start: o.start ?? "", end: o.end ?? "" }),
      `<button class="btn sm primary" data-wlothersave${tasks.length ? "" : " disabled"}>保存</button><button class="btn sm" data-wlothercancel>キャンセル</button>`)}</div>`;
  })();
  const mtgs = periodMeetings(data, range);
  const mtgTbl = mtgs.length
    ? `<h2>会議</h2><div class="tscroll"><table class="tbl"><thead><tr><th>日付</th><th>会議</th><th>プロジェクト</th><th>開始〜終了</th><th class="num">時間</th><th></th></tr></thead><tbody>${mtgs.map((m) => {
      const a = meetingActualSpan(m), isEdit = wl.mtg?.id === m.id;
      return `<tr><td class="mono">${fmtMD(m.date)}</td><td>${esc(m.title)}</td><td>${m.projectId && ids.has(m.projectId) ? esc(projName(m.projectId)) : "プロジェクト未設定"}</td><td class="mono">${a.start}〜${a.end}</td><td class="num mono">${toMin(a.end) - toMin(a.start)} 分</td><td><button class="btn" data-wlmtg="${esc(m.id)}" aria-pressed="${isEdit}" aria-label="${esc(m.title)} の実績を${isEdit ? "閉じる" : "編集"}">編集</button></td></tr>${isEdit ? `<tr class="wl-acts"><td colspan="6">${mtgForm(m)}</td></tr>` : ""}`;
    }).join("")}</tbody></table></div>`
    : "";
  const rows = w.rows.map((r) => `<tr><td>${esc(data.projects.find((p) => p.id === r.projectId)?.name ?? r.projectId)}</td><td class="num mono">${h(r.task)}</td><td class="num mono">${h(r.meeting)}</td><td class="num mono"><b>${h(r.total)}</b></td><td>${bar(r.task, r.meeting)}</td>${progCells(prog.get(r.projectId) ?? { done: 0, total: 0 })}</tr>`).join("");
  const un = unTotal > 0 || unProg.total > 0
    ? `<tr class="muted"><td>プロジェクト未設定</td><td class="num mono">${h(w.unassigned.task)}</td><td class="num mono">${h(w.unassigned.meeting)}</td><td class="num mono"><b>${h(unTotal)}</b></td><td>${bar(w.unassigned.task, w.unassigned.meeting).replace('class="wl-bar"', 'class="wl-bar un"')}</td>${progCells(unProg)}</tr>`
    : "";
  const sumTask = w.rows.reduce((a, r) => a + r.task, 0) + w.unassigned.task;
  const sumMtg = w.rows.reduce((a, r) => a + r.meeting, 0) + w.unassigned.meeting;
  const note = w.unconfirmed > 0
    ? `<div class="banner">未確認 ${w.unconfirmed}件（作業枠 ${w.unconfirmedTasks}・会議 ${w.unconfirmedMeetings}）は、まだ含まれていません。スケジュール画面で実績を入れると加わります。</div>`
    : "";
  const none = data.projects.length ? "" : `<p class="muted">プロジェクトがありません。ガントチャートかリストの「＋ プロジェクトを追加」から追加してください。</p>`;
  return `<section class="panel wl" aria-label="稼働">
    <div class="toolbar"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn" data-wnav="-1" aria-label="前へ">←</button><button class="btn" data-wnav="1" aria-label="次へ">→</button><button class="btn" data-wtoday>${todayLabel}</button><strong style="margin-left:6px">${title}</strong></div>
      <div class="seg" role="group" aria-label="期間"><button data-wperiod="day" aria-pressed="${period === "day"}">日</button><button data-wperiod="week" aria-pressed="${period === "week"}">週</button><button data-wperiod="month" aria-pressed="${period === "month"}">月</button></div></div>
    <div class="legend"><span><i class="sw wl-t"></i>タスク（実績の作業枠）</span><span><i class="sw wl-m"></i>会議（確認済み・参加するもの）</span></div>
    ${none}
    <div class="tscroll"><table class="tbl wl-tbl"><thead><tr><th>プロジェクト</th><th class="num">タスク</th><th class="num">会議</th><th class="num">合計</th><th>内訳</th><th class="num">完了</th><th title="下の「タスク」の表のタスクだけで数えます">${periodLabel(period, range)}の消化率</th></tr></thead><tbody>${rows}${un}</tbody>
      <tfoot><tr><td>合計</td><td class="num mono">${h(sumTask)}</td><td class="num mono">${h(sumMtg)}</td><td class="num mono">${h(w.total)}</td><td></td>${progCells(sumProg)}</tr></tfoot></table></div>
    ${note}
    <h2>タスク</h2>
    ${tasksTbl}
    ${otherBox}
    ${mtgTbl}
  </section>`;
}

/** 期間を 1 つ前後へ動かした日（日は 1 日、週は 7 日、月は 1 か月） */
export function shiftWorkloadDate(period, date, dir) {
  if (period === "day") return addDays(date, dir);
  if (period === "week") return addDays(date, 7 * dir);
  const [y, m] = date.split("-").map(Number);
  const t = y * 12 + (m - 1) + dir;
  return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}-01`;
}
