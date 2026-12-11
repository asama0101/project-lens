// ガントチャート。位置と幅はすべて範囲全体に対する % で表し、画面幅に追従させる。
import { addDays, diffDays } from "../../core/dates.js";
import { ganttRows, ganttLayout, timeTicks, projectProgress, projectFlags, lateInfoOf } from "../../core/metrics.js";
import { projectHours } from "../../core/workload.js";
import { restDayChecker } from "../../core/holidays.js";
import { groupSections, filterTasks, sectionKinds, foldKey, foldSummary, projectFoldKeys } from "../../core/groups.js";
import { checklistCount } from "../../core/checklist.js";
import { isClosed, isTaskLocked, editLockReason, lockReasonOfProject, PROJECT_STATUS } from "../../core/schema.js";
import { esc, fmtMD, overText, wdJa, delNote, STATUS_UI, flagPills, checkMeterHtml, NO_PROJECT, PROJECT_STATUS_CLASS, dateInputHtml, secHandleHtml, lockNoteHtml, foldAllHtml, projMenuHtml } from "../common.js";

/** 見出しの状態: バッジの形の選択（右に ▾）。選ぶと、リストの状態の欄と同じく onChange の data-pf で保存する */
const statusPick = (p) =>
  `<span class="pbsel"><select class="pbadge pb-${PROJECT_STATUS_CLASS[p.status] ?? ""}" data-pf="status" data-pid="${esc(p.id)}" aria-label="${esc(p.name)} の状態" title="プロジェクトの状態を選びます">${PROJECT_STATUS.map((o) => `<option${o === p.status ? " selected" : ""}>${o}</option>`).join("")}</select></span>`;

/** 「すべて」で、完了したプロジェクトが全部隠れたときの案内（ガント・リストで共用） */
export const CLOSED_HIDDEN = "完了したプロジェクトを隠しています。『完了を表示』を押すと、また出ます。";

const GANTT_WINDOWS = [["m1", "1か月"], ["m3", "3か月"], ["m6", "6か月"], ["y1", "1年"], ["all", "全期間"]];

const legend = () => `<div class="legend"><span><i class="gbar b-todo" style="position:static;display:inline-block;width:22px;height:10px"></i>To Do</span><span><i class="gbar b-prog" style="position:static;display:inline-block;width:22px;height:10px"></i>In Progress</span><span><i class="gbar b-wait" style="position:static;display:inline-block;width:22px;height:10px"></i>Waiting</span><span><i class="gbar b-done" style="position:static;display:inline-block;width:22px;height:10px"></i>Done</span><span><i class="gbar gsum" style="position:static;display:inline-block;width:22px;height:8px"></i>プロジェクト全体</span><span><i class="ms" style="position:static;display:inline-block;transform:rotate(45deg);width:9px;height:9px"></i>マイルストーン</span><span>開始日は、未入力なら前のタスクの期限から</span></div>`;

function tools(win, hideDone) {
  const seg = GANTT_WINDOWS.map(([k, l]) => `<button data-gwin="${k}" aria-pressed="${win === k}">${l}</button>`).join("");
  return `<div class="gtools"><span class="note">表示期間</span><div class="seg" role="group" aria-label="表示期間">${seg}</div><button class="chip-btn" data-hidedone aria-pressed="${hideDone}">完了したタスクを隠す</button><button class="chip-btn" data-gotoday>今日へ移動</button></div>`;
}

/**
 * マイルストーンのラベルを、重ならない最初の段へ置く。items は日付順の { x: ラベルの左端, w: 幅 }。戻り値は、各ラベルの段（0 から）。
 */
export function assignLevels(items) {
  const ends = [];
  return items.map(({ x, w }) => {
    let level = ends.findIndex((e) => e <= x);
    if (level < 0) level = ends.length;
    ends[level] = x + w;
    return level;
  });
}

const msLaneHeight = (levels) => Math.max(44, (Math.max(-1, ...levels) + 1) * 18 + 8);

/**
 * 描いたあとに、マイルストーンのラベルの実際の幅を測って、段と行の高さを決め直す（画面幅・表示期間で、重なりが変わるため）。
 */
export function layoutMilestones(gbodies) {
  // 測ると書くを混ぜると、そのたびにレイアウトが走る。先に全部を測り、そのあとで全部を書く（deps.js と同じ）
  const plans = [];
  for (const gb of gbodies) {
    const lane = gb.querySelector(".g-msrow .g-lane");
    if (!lane || !lane.offsetWidth) continue; // 隠れている（幅 0）ときは、測れないので触らない
    const marks = [...lane.querySelectorAll(".ms")];
    const labels = [...lane.querySelectorAll(".ms-l")];
    const levels = assignLevels(labels.map((l) => ({ x: l.offsetLeft, w: l.offsetWidth + 10 + 8 }))); // 10px はラベルの右ずらし、8px はラベルの間の隙間
    plans.push({ lane, marks, labels, levels });
  }
  for (const { lane, marks, labels, levels } of plans) {
    levels.forEach((lv, i) => { marks[i].style.top = `${6 + lv * 18}px`; labels[i].style.top = `${2 + lv * 18}px`; });
    lane.style.height = `${msLaneHeight(levels)}px`;
  }
}

/** 待ちラベルの矩形 { x, y, w, h } が、同じレーンの要素（バー・期限の日付の文字・ほかのラベル）の矩形のどれかと重なるか。辺が接するだけなら重ならない */
export function needsWrap(label, obstacles) {
  return obstacles.some((o) => label.x < o.x + o.w && o.x < label.x + label.w && label.y < o.y + o.h && o.y < label.y + label.h);
}

/**
 * 描いたあとに、待ちラベル（全文・1 行）を測り、同じレーンの要素と重なるか、レーンの端を越えるときだけ、折り返す（wrap2）。
 * 幅は全文の半分 + 12px（2 行）。端までの空きがそれより狭ければ空きに合わせる。レーンの高さは、折り返したラベルの実際の高さに合わせる（下の余白は 1 行のときと同じ）。
 * ウィンドウの幅を変えるたびに呼ばれるので、先に前回の折り返しを外してから測る（幅が広がれば 1 行に戻る）。
 */
export function layoutWaitLabels(gbodies) {
  const labs = [];
  for (const gb of gbodies) for (const lab of gb.querySelectorAll("[data-gwait-lab]")) if (lab.parentElement.offsetWidth) labs.push(lab); // 隠れている（幅 0）レーンは触らない
  for (const lab of labs) { lab.classList.remove("wrap2"); lab.style.width = ""; lab.parentElement.style.height = ""; }
  // 外したあとは、測ると書くを混ぜない（layoutMilestones と同じ）
  const rect = (e) => ({ x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight });
  const plans = [];
  for (const lab of labs) {
    const lane = lab.parentElement, r = rect(lab), laneW = lane.offsetWidth;
    const others = [...lane.querySelectorAll(".gbar, .dot.mk, .g-due, .gwait-lab")].filter((e) => e !== lab).map(rect);
    if (r.x >= 0 && r.x + r.w <= laneW && !needsWrap(r, others)) continue;
    const room = lab.classList.contains("left") ? r.x + r.w : laneW - r.x; // 左に置いたラベルは右端が、右に置いたラベルは左端が動かない
    const width = Math.max(48, Math.min(Math.ceil(r.w / 2) + 12, room));
    plans.push({ lab, lane, width, pad: lane.offsetHeight - (r.y + r.h) }); // pad: 1 行のときのラベルの下の余白
  }
  for (const { lab, width } of plans) { lab.classList.add("wrap2"); lab.style.width = `${width}px`; }
  // 折り返した行数は、語の区切りで変わり見積もれないので、書いたあとに実際の高さを測る（測るのはここで 1 回）
  const heights = plans.map(({ lab, pad }) => lab.offsetTop + lab.offsetHeight + pad);
  plans.forEach(({ lane }, i) => { lane.style.height = `${heights[i]}px`; });
}

/**
 * @param opts.window    "m1" | "m3" | "m6" | "y1" | "all"
 * @param opts.hideDone  Done の行を隠す（全体バーの進捗には影響しない）。隠れた行があるプロジェクトは、見出しの ⠿ を出さない。プロジェクトは隠さない（出すプロジェクトは呼び手が projectIds で決める）
 * @param opts.filtering / opts.q / opts.status  文字・状態の絞り込み（filterTasks）。「完了したタスクを隠す」とは AND。行を隠すだけで、進捗・全体バーは全タスクのまま。絞り込み中は ⠿ を出さない

 * @param opts.folded    畳んだ見出しの foldKey の Set。絞り込み中は無視する（畳んだ見出しの該当行も出す）
 * @param opts.addAt     名前入力を開いている見出し { pid, group, subgroup }（なければ null）
 * @param opts.msAdd     マイルストーンの追加欄を開いているプロジェクト { pid }（なければ null）
 */
export function renderGantt(data, projectIds, today, opts = {}) {
  const { window: win = "m6", hideDone = false, addAt = null, msAdd = null, folded = new Set() } = opts;
  const ps = projectIds.map((id) => (id === null ? NO_PROJECT : data.projects.find((p) => p.id === id))); // null は「プロジェクトなし」
  // 編集画面は、道具と凡例を上端の固定の帯に置く（タスクが多くても、スクロール中に色の意味を見失わない）
  const top = `<div class="gtop">${tools(win, hideDone)}${legend()}</div>`;
  if (!ps.length) return `${top}<p class="muted">${CLOSED_HIDDEN}</p>`;

  const geo = new Map(ps.map((p) => [p.id, ganttRows(data, p.id)]));
  const starts = [...geo.values()].map((g) => g.range.start);
  const ends = [...geo.values()].map((g) => g.range.end);
  const s0 = [addDays(today, -10), ...starts].reduce((a, b) => (a < b ? a : b));
  const e0 = [addDays(today, 14), ...ends].reduce((a, b) => (a > b ? a : b));
  const range = { start: s0, end: e0 };
  const total = diffDays(e0, s0) + 1;
  const { visibleDays, ratio, scale } = ganttLayout(range, win);
  const dayScale = scale === "day";
  const x = (d) => `${((diffDays(d, s0) / total) * 100).toFixed(3)}%`;
  const ticks = timeTicks(range, scale);
  const rest = restDayChecker(data.settings);
  const laneW = `calc((100cqw - var(--lw) - 12px) * ${ratio.toFixed(4)})`;
  const laneStyle = `style="width:var(--lanew)"`;

  const axis = ticks
    .filter((t) => dayScale || Math.abs(diffDays(t.date, today)) > visibleDays * 0.045)
    .map((t) => `<span class="mono ${t.yearStart ? "yr" : ""} ${dayScale && t.date === today ? "tdy" : ""}" data-tick="${t.date}" style="left:${x(t.date)}">${esc(t.label)}${dayScale ? `<small>${wdJa(t.date)}</small>` : ""}</span>`)
    .join("");
  const grid = (dayScale ? ticks.filter((t) => rest(t.date)).map((t) => `<i class="gwk" style="left:${x(t.date)};width:${(100 / total).toFixed(3)}%"></i>`).join("") : "")
    + ticks.map((t) => `<i class="gl ${t.yearStart ? "yr" : ""}" style="left:${x(t.date)}"></i>`).join("");
  const todayLine = `<span class="todayline" style="left:${x(today)}"></span>`;

  const scrollAttrs = ` data-todayfrac="${(diffDays(today, s0) / total).toFixed(5)}" data-s0="${s0}" data-span="${total}"`; // 全プロジェクト共通(ドラッグ・今日へ移動が .gscroll から読む)
  const sections = ps.map((p) => {
    const none = p.id === null;
    const plock = none ? null : lockReasonOfProject(p); // 完了したプロジェクト: ドラッグ・取っ手・×・＋・＋ マイルストーンを出さない（状態の選択だけ使える）
    const g = geo.get(p.id);
    const prog = none ? null : projectProgress(data, p.id);
    const hh = none ? null : projectHours(data, p.id);
    const pct = none ? 0 : Math.round(prog.rate * 100);
    const flags = none ? [] : projectFlags(data, p.id, today);
    const ms = g.milestones;
    const msLines = ms.map((m) => `<i class="msl" style="left:${x(m.date)}"></i>`).join("");

    // 段は、画面幅を 1000px と仮定した見積もり。画面では、描いたあとに layoutMilestones が実測で決め直す
    const pxPerDay = 1000 / visibleDays;
    const levels = assignLevels(ms.map((m) => ({ x: diffDays(m.date, s0) * pxPerDay, w: [...m.name].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 6 : 11), 0) + 40 + 18 })));
    const msItems = ms.map((m, i) => {
      const level = levels[i];
      const idx = (p.milestones ?? []).findIndex((o) => o.name === m.name && o.date === m.date);
      const attr = plock ? "" : ` data-gms="${esc(p.id)}|${idx}"`;
      return `<i class="ms"${attr} style="left:${x(m.date)};top:${6 + level * 18}px" title="${esc(m.name)} ${fmtMD(m.date)}${plock ? "" : "(ドラッグで日付を変更)"}"></i><span class="ms-l" style="left:${x(m.date)};top:${2 + level * 18}px">${esc(m.name)} <b class="mono">${fmtMD(m.date)}</b></span>`;
    }).join("");
    // マイルストーンの行は、実在するプロジェクトなら 0 件でも出す（追加の入口）。入力欄は .g-lane でなく .g-label に置く（.g-lane の高さは layoutMilestones が決め直す）
    const pid = esc(p.id);
    const msCtl = none || plock ? "" : msAdd && msAdd.pid === p.id
      ? `<input class="in" data-msadd-name="${pid}" data-enter="msadd" placeholder="名前を入力して Enter" aria-label="追加するマイルストーンの名前">${dateInputHtml({ value: p.due, cls: "in sm", attrs: `data-msadd-date="${pid}" data-enter="msadd" aria-label="追加するマイルストーンの日付"`, label: "マイルストーンの日付" })}<button class="plus" data-msgok="${pid}">追加</button><button class="plus" data-msgno>やめる</button>`
      : `<button class="plus" data-msgopen="${pid}">＋ マイルストーン</button>`;
    const msRow = ms.length || !none
      ? `<div class="g-row g-msrow"><div class="g-label"><span class="id"></span><span class="muted">マイルストーン</span>${msCtl}</div><div class="g-lane" style="width:var(--lanew);height:${msLaneHeight(levels)}px">${msItems}</div></div>`
      : "";

    const foldItem = opts.filtering ? "" : foldAllHtml(p.id, projectFoldKeys(data.tasks, p.id), folded, true); // 「⋯」のメニューの項目
    const foldBtn = opts.filtering ? "" : foldAllHtml(p.id, projectFoldKeys(data.tasks, p.id), folded); // 絞り込み中は、畳みを無視するので出さない
    const months = none ? 0 : Math.max(1, Math.round(diffDays(p.due, p.start) / 30.4));
    const head = none ? `<div class="pg-head"><div><button class="proj-name" data-filter="none">${esc(p.name)}</button>${foldBtn}</div></div>` : `<div class="pg-head"><div><button class="proj-name" data-filter="${esc(p.id)}">${esc(p.name)}</button><div class="proj-meta">${statusPick(p)}${lockNoteHtml(plock)}<span class="mono proj-term">${fmtMD(p.start)}〜${fmtMD(p.due)}(${months}か月)</span><span class="mono" title="全体の消化率" aria-label="全体の消化率 ${prog.done}/${prog.total} Done (${pct}%)">${prog.done}/${prog.total} Done (${pct}%)</span>${flagPills(data, p.id, today, flags)}</div></div>${projMenuHtml(p.id, `<span class="pm-info mono">稼働 ${(hh.task + hh.meeting).toFixed(1)}h（タスク ${hh.task.toFixed(1)}h・会議 ${hh.meeting.toFixed(1)}h）</span>${foldItem}<button class="btn" role="menuitem" data-open="${esc(p.id)}">編集する</button>`, opts.pmenu === p.id)}</div>`;

    // バーは、開始日のマスから期限日のマスの右端まで（期限の日を含む）。期限の表示は、その右に付ける
    const sumW = none ? 0 : Math.max(0, ((diffDays(p.due, p.start) + 1) / total) * 100).toFixed(3);
    const sumAttr = plock ? "" : ` data-gp="${esc(p.id)}"`;
    const sumHandles = plock ? "" : `<b class="gh l" data-gh="l"></b><b class="gh r" data-gh="r"></b>`;
    const sumRow = none ? "" : `<div class="g-row g-sumrow"><div class="g-label"><span class="id"></span><span class="muted">プロジェクト全体</span></div><div class="g-lane" ${laneStyle}><i class="gbar gsum"${sumAttr} style="left:${x(p.start)};width:${sumW}%;min-width:4px" title="${fmtMD(p.start)}〜${fmtMD(p.due)}${plock ? "" : "(両端のドラッグで開始・期限を変更)"}"><u style="width:${pct}%"></u>${sumHandles}</i><span class="g-due mono" style="left:${x(addDays(p.due, 1))}">${fmtMD(p.due)}</span></div></div>`;

    const taskOf = (r) => data.tasks.find((o) => o.id === r.taskId);
    const shown = (r) => !(hideDone && isClosed(taskOf(r))) && (!opts.filtering || filterTasks([taskOf(r)], { q: opts.q, status: opts.status }).length > 0);
    const rowHtml = (r) => {
      const t = data.tasks.find((o) => o.id === r.taskId);
      const late = lateInfoOf(data, t, today).overdue > 0;
      const ui = STATUS_UI[t.status] ?? STATUS_UI["To Do"];
      const hasPre = (t.predecessors ?? []).length > 0;
      const gt = ` data-gt="${esc(t.id)}"${hasPre ? ` data-pre="${esc(t.predecessors.join(" "))}"` : ""}`;
      const locked = !!editLockReason(data, t); // 完了したプロジェクト・Done のタスク: ドラッグ・つまみ・⠿ を出さない（data-gt は残し、クリックで読み取り専用の窓を開く）
      const drag = locked ? "" : " gdrag";
      const handles = locked ? "" : `<b class="gh l" data-gh="l"></b><b class="gh r" data-gh="r"></b>`;
      const label = `${esc(t.id)} ${esc(t.title)} ${fmtMD(r.start)}〜${fmtMD(r.end)}`;
      const ck = checklistCount(t);
      const ckFill = ck.total && !isClosed(t) ? `<u class="gck" style="width:${Math.round((ck.done / ck.total) * 100)}%"></u>` : ""; // 済みの割合だけ濃く塗る（完了したタスクは今までどおり）
      // Waiting で待ち先があれば、回答予定日に ◆、バーの横に「待ち: 待ち先 ・ 回答予定日」。回答予定日が今日より前なら赤（超過）。ポイントの行には出さない
      const wo = t.status === "Waiting" && !r.point && t.waitingOn?.party ? t.waitingOn : null;
      const exp = wo?.expected;
      const over = lateInfoOf(data, t, today).lapsed > 0; // 回答予定日が今日より前（完了したプロジェクトのタスクは出さない）
      const waitText = wo ? `待ち: ${esc(wo.party)}${exp ? ` ・ ${fmtMD(exp)}` : ""}${over ? ` ${overText(lateInfoOf(data, t, today).lapsed)}` : ""}` : ""; // ラベルとバーの title（ホバーの全文）で同じ文
      const bar = r.point
        ? `<i class="dot mk${drag} ${ui.dot}${late ? " is-late" : ""}"${gt} style="left:calc(${x(r.end)} + ${(50 / total).toFixed(3)}%)" title="${label}${locked ? "" : "(ドラッグで期限を変更)"}"></i>`
        : `<i class="gbar${drag} ${ui.bar}${ckFill ? " ck" : ""}${late ? " is-late" : ""}"${gt} style="left:${x(r.start)};width:${(((diffDays(r.end, r.start) + 1) / total) * 100).toFixed(3)}%;min-width:5px" title="${label}${waitText ? ` ${waitText}` : ""}${locked ? "(クリックで表示)" : "(クリックで編集、ドラッグで移動、両端で開始・期限を変更)"}">${ckFill}${handles}</i>`;
      let wait = "";
      if (wo) {
        const ed = exp ? diffDays(exp, s0) : -1;
        const mk = exp && ed >= 0 && ed < total ? `<i class="gwait-mk${over ? " late" : ""}" data-gwait="${esc(t.id)}" style="left:calc(${x(exp)} + ${(50 / total).toFixed(3)}%)"></i>` : "";
        const endFrac = (diffDays(r.end, s0) + 1) / total;
        const onLeft = endFrac > 0.7 && diffDays(r.start, s0) / total > 1 - endFrac; // バーの右端が 70% を超え、かつバーの左の空きが右の空きより広いときだけ、文字はバーの左に置く（左の空きが狭いと、細い縦の列に折り返すため）
        const pos = onLeft ? `right:calc(100% - ${x(r.start)})` : `left:${x(addDays(r.end, 1))}`;
        wait = `${mk}<span class="gwait-lab${onLeft ? " left" : ""}${!onLeft && lateInfoOf(data, t, today).overdue ? " afterdue" : ""}${over ? " late" : ""}" data-gwait-lab style="${pos}">${waitText}</span>`;
      }
      const dependents = data.tasks.filter((o) => (o.predecessors ?? []).includes(t.id)).map((o) => o.id);
      let lab;
      {
        // × は、完了したプロジェクトのタスクだけ出さない（Done のタスクは削除できる）
        const name = `<button class="g-name" data-gedit="${esc(t.id)}" title="クリックで編集">${esc(t.title)}</button>`;
        const del = isTaskLocked(data, t) ? "" : `<button class="gx" data-del="${esc(t.id)}" data-del2note="${esc(delNote(dependents))}" aria-label="${esc(t.id)} を削除">×</button>`;
        const li = lateInfoOf(data, t, today), lateLab = li.overdue || li.lapsed ? " late-lab" : ""; // 遅れ（期限超過・回答予定日の超過）は赤の帯と背景。完了したタスクには付けない
        lab = `<div class="g-label${lateLab}" data-mvrow="${esc(t.id)}">${opts.filtering || locked ? "" : `<span class="mv" draggable="true" data-mvh="${esc(t.id)}" title="ドラッグで並べ替え" aria-label="${esc(t.id)} を並べ替え">⠿</span>`}<span class="id">${esc(t.id)}</span>${name}${del}<span class="g-pre">${hasPre ? "← " + esc(t.predecessors.join(", ")) : ""}</span>${checkMeterHtml(t)}</div>`;
      }
      return `<div class="g-row">${lab}<div class="g-lane" ${laneStyle}>${bar}<span class="g-due mono${lateInfoOf(data, t, today).overdue ? " lt" : ""}" style="left:${x(addDays(r.end, 1))}">${fmtMD(t.due)}${lateInfoOf(data, t, today).overdue ? ` ▲ ${lateInfoOf(data, t, today).overdue} 日超過` : ""}</span>${wait}</div></div>`;
    };
    // (大項目, 中項目) ごとに見出し行を入れて並べる。追加の入口になるので、大項目がなくても「（なし）」の見出しを常に出す。
    // 見出しは完了したタスクを隠していても残す（そのグループへ追加できるように）
    const base = g.rows;
    const secs = groupSections(base.map((r) => ({ ...taskOf(r), row: r })), { ensureNone: !none && !opts.filtering });
    const kinds = sectionKinds(secs);
    const isFolded = (sec) => !opts.filtering && folded.has(foldKey(p.id, sec.group, sec.subgroup)); // 絞り込み中は、畳みを無視する
    // 見出しの ⠿ は、プロジェクトなし・絞り込み中・完了したプロジェクト・完了したタスクを隠して隠れた行があるときは出さない（隠れた行をまたいで動かさない）。畳んだ見出しは、見出しの単位で動かすので、出す
    const secLocked = none || opts.filtering || !!plock || base.some((r) => !shown(r));
    const heading = (sec, kind) => {
      const name = `${sec.group || "（なし）"}${sec.subgroup ? ` ▸ ${sec.subgroup}` : ""}`;
      const at = `data-ag="${esc(sec.group)}" data-asg="${esc(sec.subgroup)}"`;
      const fold = isFolded(sec);
      const sum = fold ? foldSummary(sec.tasks, (t) => t.row, (t) => lateInfoOf(data, t, today).overdue > 0) : null;
      const toggle = opts.filtering ? "" : `<button class="secfold" data-secfold="${esc(p.id)}" ${at} aria-expanded="${!fold}" aria-label="${esc(name)} を${fold ? "開く" : "畳む"}">${fold ? "▸" : "▾"}</button>`;
      const count = sum ? `<span class="g-fold-n muted">${sum.count} 件（Done ${sum.done}）</span>` : "";
      // 畳んだ見出しのまとめバー: 配下の最も早い開始〜最も遅い終了。位置と幅は gsum と同じ。Done の割合（Cancelled も分母）の分を濃くする。ドラッグはできない
      const bar = sum?.start ? `<i class="gbar gsum gfold${sum.late ? " is-late" : ""}" style="left:${x(sum.start)};width:${(((diffDays(sum.end, sum.start) + 1) / total) * 100).toFixed(3)}%;min-width:4px" title="${fmtMD(sum.start)}〜${fmtMD(sum.end)}"><u style="width:${Math.round((sum.done / sum.count) * 100)}%"></u></i>` : "";
      const opening = addAt && addAt.pid === p.id && addAt.group === sec.group && addAt.subgroup === sec.subgroup;
      const ctl = none || opts.filtering || plock ? "" : opening ? `<input class="in" data-gadd="${esc(p.id)}" data-enter="gadd" ${at} placeholder="タスク名を入力して Enter" aria-label="${esc(name)} に追加するタスク名"><button class="plus" data-gaddok="${esc(p.id)}">追加</button><button class="plus" data-gaddno>やめる</button>`
        : `<button class="plus" data-gopen="${esc(p.id)}" ${at} aria-label="${esc(name)} にタスクを追加">＋</button>`;
      return `<div class="g-row g-grp"><div class="g-label"${opts.filtering ? "" : ` data-mvgrp="${esc(p.id)}" data-mvg="${esc(sec.group)}" data-mvsg="${esc(sec.subgroup)}"`}>${toggle}${secLocked || !kind ? "" : secHandleHtml(p.id, kind, sec)}<span class="g-grp-t"><b>${esc(sec.group || "（なし）")}</b>${sec.subgroup ? ` <span class="muted">▸ ${esc(sec.subgroup)}</span>` : ""}</span>${count}${ctl}</div><div class="g-lane" ${laneStyle}>${bar}</div></div>`;
    };
    // 絞り込み中は、該当する行が 0 件のグループの見出しを出さない。プロジェクトに 1 件も無ければ、見出しだけ残して「該当なし」を出す
    const rows = secs
      .map((sec, i) => { const body = isFolded(sec) ? "" : sec.tasks.filter((x) => shown(x.row)).map((x) => rowHtml(x.row)).join(""); return opts.filtering && !body ? "" : `${heading(sec, kinds[i])}${body}`; }).join("")
      || (opts.filtering ? `<div class="g-row"><div class="g-label muted">該当なし</div><div class="g-lane" ${laneStyle}></div></div>` : "");

    const headRow = `<div class="g-row g-head"><div class="g-label"></div><div class="g-lane g-axis ${dayScale ? "day" : ""}" ${laneStyle}>${dayScale ? "" : `<span class="todaytag" style="left:${x(today)}">今日</span>`}${axis}</div></div>`;

    const gbody = `<div class="gbody" style="--lanew:${laneW}"><div class="gov under">${grid}</div><div class="gov over">${msLines}${todayLine}</div>${headRow}${msRow}${sumRow}${rows}</div>`;
    // プロジェクトごとに、固定の見出し(.pgstick。画面の縦スクロールに sticky)と、横スクロールだけの枠(.gscroll)に分ける。
    // 枠は横スクロールの枠なので、その中では sticky が画面の縦スクロールに効かない。見出しは枠の外に置く。日付軸の複製(.gstrip)は app.js が作る
    return `<section class="pg" aria-label="${esc(p.name)}"${none ? "" : ` data-pst="${esc(p.status)}"`}><div class="pgstick">${head}</div><div class="gwrap"><div class="gstrip" aria-hidden="true"></div><div class="gscroll"${scrollAttrs}><div class="gwide">${gbody}</div></div></div></section>`;
  }).join("");

  return `${top}<div class="gprojects">${sections}</div>`;
}
