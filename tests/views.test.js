import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, diffDays } from "../plugins/project-lens/src/core/dates.js";
import { renderProjects, statusCellHtml, renderProjSort } from "../plugins/project-lens/src/ui/views/project.js";
import { renderGantt, CLOSED_HIDDEN, assignLevels, layoutMilestones, needsWrap, layoutWaitLabels } from "../plugins/project-lens/src/ui/views/gantt.js";
import { slotHtml, doneAskHtml, projectCloseAskHtml } from "../plugins/project-lens/src/ui/views/prio.js";
import * as prioModule from "../plugins/project-lens/src/ui/views/prio.js";
import { renderSettings, refreshFoldBadge } from "../plugins/project-lens/src/ui/views/settings.js";
import { fmtMD, checkMeterHtml, dateInputHtml, PROJECT_STATUS_CLASS } from "../plugins/project-lens/src/ui/common.js";
import { foldKey } from "../plugins/project-lens/src/core/groups.js";
import { checklistEditorHtml } from "../plugins/project-lens/src/ui/views/checklist.js";
import { renderTaskPop, predEditHtml, predOptionsHtml, predPick } from "../plugins/project-lens/src/ui/views/taskpop.js";
import { renderInboxBar, ibExamples } from "../plugins/project-lens/src/ui/views/inboxpanel.js";
import { ruleMeetingCounts } from "../plugins/project-lens/src/core/rules.js";
import { renderSchedule, bulkActTargets, renderCalendar, snapStart, calendarGeometry, urgentInput } from "../plugins/project-lens/src/ui/views/schedule.js";
import * as scheduleMod from "../plugins/project-lens/src/ui/views/schedule.js";
import { rankTasks } from "../plugins/project-lens/src/core/schedule.js";
import { bannerHtml } from "../plugins/project-lens/src/ui/common.js";
import { todayTasks } from "../plugins/project-lens/src/core/week.js";
import { helpDialogHtml } from "../plugins/project-lens/src/ui/views/help.js";
import { memoBtnHtml, memoDialogHtml } from "../plugins/project-lens/src/ui/views/memopop.js";
import { renderKanban } from "../plugins/project-lens/src/ui/views/kanban.js";
import { criticalDialogHtml } from "../plugins/project-lens/src/ui/views/critical.js";
import { validate, isClosed } from "../plugins/project-lens/src/core/schema.js";
import { renderWorkload } from "../plugins/project-lens/src/ui/views/workload.js";
import { retimeForm, actualFixForm, dayActions, dayPlanHtml, planDefault, renderSideFull, renderWeekSide, urgentDefaultStart } from "../plugins/project-lens/src/ui/views/todo.js";
import { checkAllChecklist } from "../plugins/project-lens/src/ui/edit.js";


const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const TODAY = "2026-10-20";
const count = (html, re) => (html.match(re) ?? []).length;
const gantt = (d, ids, extra = {}) => renderGantt(d, ids, TODAY, { window: "m6", ...extra });

// 18 か月規模（2026-04〜2027-09）に延ばしたデータ
function longData() {
  const d = load();
  d.projects[0].start = "2026-04-01"; d.projects[0].due = "2027-09-30";
  d.tasks.find((t) => t.id === "AA-0007").due = "2027-09-30";
  d.tasks.find((t) => t.id === "AA-0006").due = "2027-08-01";
  return d;
}

test("renderProjects: 画面内の「ガント／リスト」切り替え（data-pview）を出さない。view が gantt でも list でも、同じ絞り込みの状態が同じに出る", () => {
  const d = load();
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "AA", view, window: "m6", hideDone: true });
    assert.doesNotMatch(html, /data-pview/);
    assert.match(html, /<option value="AA" selected>/, view);
  }
});

test("renderProjects(gantt/all): 全プロジェクト名・進捗率・遅延バッジ・マイルストーン、目盛りが共通", () => {
  const d = load();
  const html = renderProjects(d, TODAY, { filter: "all", view: "gantt", window: "m6", hideDone: false });
  for (const p of d.projects) assert.ok(html.includes(p.name), p.name);
  assert.ok(html.includes("(29%)") || html.includes("%"), "進捗率");
  assert.ok(html.includes("期限超過"));
  assert.ok(html.includes("待ち長期化"));
  assert.ok(html.includes("機器発注") && html.includes("原因特定"));
  const ticks = (html.match(/data-tick="[^"]+"/g) ?? []);
  const perSection = ticks.length / 3;
  assert.equal(perSection, Math.floor(perSection), "各ガントの目盛りは同数");
});

test("renderProjects: 進捗率の値（Done の割合）", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "gantt", window: "m6" });
  assert.ok(html.includes("2/7 Done (29%)"));
});

test("renderProjects: リストの見出しは「全体の消化率 N/M (％)」、ガントの％に「全体の消化率」の title・aria-label が付く", () => {
  const list = renderProjects(load(), TODAY, { filter: "AA", view: "list", window: "m6" });
  assert.ok(list.includes("全体の消化率 <b class=\"mono\">2/7</b> (29%)"), "リスト");
  assert.ok(!list.includes("進捗"), "「進捗」の語を使わない");
  const g = gantt(load(), ["AA"]);
  assert.match(g, /title="全体の消化率"[^>]*aria-label="全体の消化率[^"]*"[^>]*>2\/7 Done \(29%\)/);
});

test("レーン幅の式に ganttLayout の ratio が使われる", () => {
  const html = gantt(load(), ["AA", "AB", "AC"]);
  const m = /--lanew:calc\(\(100cqw - var\(--lw\) - 12px\) \* ([\d.]+)\)/.exec(html);
  assert.ok(m, "幅の式");
  assert.ok(+m[1] > 1, "6 か月より長い範囲なので 1 より大きい");
  const all = /--lanew:calc\(\(100cqw - var\(--lw\) - 12px\) \* ([\d.]+)\)/.exec(gantt(load(), ["AA"], { window: "all" }));
  assert.equal(+all[1], 1);
});

test("空データでも例外を出さず、空状態を表示する", () => {
  const d = { version: 1, settings: load().settings, projects: [], tasks: [], events: [], changeLog: [] };
  assert.ok(renderProjects(d, TODAY, { filter: "all", view: "gantt", window: "m6" }).includes("プロジェクトがありません"));
  assert.ok(renderProjects(d, TODAY, { filter: "all", view: "list" }).includes("プロジェクトがありません"));
});

test("renderProjects(list): 状態（英語表記）・待ち先・日程変更の履歴。実績の列は無い", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "list" });
  for (const s of ["To Do", "In Progress", "Waiting", "Done", "Cancelled"]) assert.ok(html.includes(`>${s}</option>`), s);
  assert.ok(html.includes('value="ベンダーX"'));
  assert.ok(html.includes("ベンダーX の納期回答が遅れたため"));
  const thead = html.match(/<table class="tbl edit"><thead>[\s\S]*?<\/thead>/)[0];
  assert.ok(!thead.includes("<th>実績</th>"), "見出しに実績が無い");
  assert.ok(!html.includes('data-l="実績"') && !html.includes("3.5h・初回 10/14・3回"), "行にも実績のセルが無い");
  assert.ok(html.includes("前のタスクから"), "前のタスクがあり、開始日の指定がないときは、決まる日と『前のタスクから』を添える");
  assert.ok(html.includes('data-date="1" data-f="start" data-id="AA-0005"'), "前のタスクなしは開始日を入力できる");
  assert.ok(html.includes('data-f="start" data-id="AA-0006"'), "前のタスクありでも開始日を入力できる");
});

// リストの Done の確認・待ち先の入力は、狭い状態の欄ではなく、行の直下の全幅の行（askrow）に出す
const listAA = (d, opts) => renderProjects(d, TODAY, { filter: "AA", view: "list", showPrio: false, ...opts });
const headCols = (html) => count(html.match(/<table class="tbl edit"><thead>[\s\S]*?<\/thead>/)[0], /<th>/g);
const rowAndNext = (html, id) => html.match(new RegExp(`<tr[^>]*data-row="${id}"[\\s\\S]*?</tr>(<tr[\\s\\S]*?</tr>)?`));
const statusTd = (row) => row.match(/<td data-l="状態">[\s\S]*?<\/td>/)[0];

test("renderProjects(list): pendingDone のとき、その行の直下に全幅の askrow を出す。状態のセルには select だけ", () => {
  for (const pd of [{ id: "AA-0001", status: "Done", n: 1, future: ["S3"], open: [], stage: "future" }, { id: "AA-0001", status: "Done", n: 0, future: [], open: ["x"], stage: "check" }]) {
    const html = listAA(load(), { pendingDone: pd });
    const [, next] = rowAndNext(html, "AA-0001");
    assert.ok(next?.startsWith(`<tr class="askrow"><td colspan="${headCols(html)}"><div class="askwrap"><div class="ask`), next);
    assert.ok(next.includes(pd.stage === "check" ? 'data-ckall="AA-0001"' : 'data-doneok="AA-0001"'), next);
    assert.ok(next.includes('style="max-width:none"'), ".ask の幅の上限（190px）を外して、全幅に広げる");
    const st = statusTd(rowAndNext(html, "AA-0001")[0]);
    assert.ok(!st.includes('class="ask') && st.includes('data-f="status"'), st);
    assert.equal(count(html, /class="askrow"/g), 1);
  }
});

test("renderProjects(list): pendingWait のとき、待ち先の入力（data-waitparty）は行の直下の askrow の中", () => {
  const html = listAA(load(), { pendingWait: "AA-0001" });
  const [row, next] = rowAndNext(html, "AA-0001");
  assert.ok(next?.startsWith(`<tr class="askrow"><td colspan="${headCols(html)}"><div class="askwrap"><div class="ask`), next);
  assert.ok(next.includes('data-waitparty="AA-0001"') && next.includes('data-waitok="AA-0001"') && next.includes("data-waitno"), next);
  assert.ok(!statusTd(row).includes("data-waitparty") && statusTd(row).includes('data-f="status"'));
  assert.equal(count(html, /data-waitparty=/g), 1);
});

test("renderProjects(list): pendingDone・pendingWait が無いとき、askrow は出ない。今日のタスクの行の pendingDone も、リストの行に出す（右の列が無いので）", () => {
  assert.ok(!listAA(load(), {}).includes("askrow"));
  const { d } = withToday();
  const html = renderProjects(d, TODAY, { filter: "all", view: "list", pendingDone: { id: "AA-0005", status: "Done", n: 1, future: ["S3"] } });
  assert.equal(count(html, /data-doneok="AA-0005"/g), 1, "右の列が無いので、リストの行に出す");
});

test("renderProjects(list): 見出しの列数と、グループの行・チェックリストの展開行の colspan がそろう", () => {
  const html = listAA(load(), { checkOpen: new Set(["AA-0001"]) });
  const n = headCols(html);
  const spans = [...html.matchAll(/<tr class="(?:grp-tr|ck-tr)"[^>]*><td colspan="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(spans.length >= 2 && spans.every((x) => x === n), `${n}: ${spans}`);
});

test("ガントの編集の窓では、待ち先の入力・Done の確認は、今までどおり窓の中（状態の欄）に出る", () => {
  const pop = (o) => renderProjects(load(), TODAY, { filter: "AA", view: "gantt", showPrio: false, tpop: { id: "AA-0001", x: 0, y: 0 }, ...o });
  const w = pop({ pendingWait: "AA-0001" });
  assert.ok(w.includes('data-waitparty="AA-0001"') && !w.includes("askrow"));
  assert.ok(w.slice(w.indexOf('class="tpop"')).includes('data-waitparty="AA-0001"'));
  const dn = pop({ pendingDone: { id: "AA-0001", status: "Done", n: 1, future: ["S3"], open: [], stage: "future" } });
  assert.ok(dn.slice(dn.indexOf('class="tpop"')).includes('data-doneok="AA-0001"') && !dn.includes("askrow"));
});

test("renderGantt: 行数＝タスク数、今日の線、マイルストーン。実績の線は無い", () => {
  const d = load();
  const html = gantt(d, ["AA"]);
  const tasks = d.tasks.filter((t) => t.projectId === "AA");
  assert.equal(count(html, /data-gt="/g), tasks.length);
  assert.equal(count(html, /class="todayline"/g), 1);
  assert.ok(html.includes("機器発注") && html.includes("8/31"));
  assert.ok(!html.includes("gact"), "ガント実績は廃止した");
});

test("renderGantt: 日表示で、手動の休みと祝日の列にも土日と同じ着色（class=\"gwk\"）が付く。土日祝を営業日に数える設定がオンでも付く", () => {
  const d = load();
  const n = (settings) => count(gantt({ ...d, settings: { ...d.settings, ...settings } }, ["AC"], { window: "m1" }), /class="gwk"/g);
  const none = n({ holidays: [], nationalHolidays: { dates: [] }, workdays: [] });
  const withRest = { holidays: [{ date: "2026-10-22", kind: "有給" }], nationalHolidays: { dates: [{ date: "2026-11-03", name: "文化の日" }] }, workdays: [] };
  assert.equal(n(withRest), none + 2);
  assert.equal(n({ ...withRest, countWeekendsAndHolidays: true }), none + 2);
});

test("renderGantt: 1か月は日目盛り（範囲の日数）と土日の着色、3か月は週目盛り", () => {
  const d = load();
  const m1 = gantt(d, ["AC"], { window: "m1" });
  const days = count(m1, /data-tick=/g);
  assert.ok(days > 30 && days < 60);
  const first = /data-tick="([^"]+)"/.exec(m1)[1];
  const last = [...m1.matchAll(/data-tick="([^"]+)"/g)].pop()[1];
  assert.equal(days, diffDays(last, first) + 1);
  assert.ok(count(m1, /class="gwk"/g) >= 8, "土日の着色");
  assert.ok(m1.includes("<small>火</small>"), "曜日");
  const m3 = gantt(d, ["AA"], { window: "m3" });
  assert.equal(count(m3, /class="gwk"/g), 0);
  assert.ok([...m3.matchAll(/data-tick="([^"]+)"/g)].every((m) => new Date(m[1] + "T00:00:00Z").getUTCDay() === 1));
});

test("renderGantt: タスク 0 件。「（なし）」見出しと「＋」", () => {
  const d = load(); d.tasks = d.tasks.filter((t) => t.projectId !== "AC");
  const html = gantt(d, ["AC"]);
  assert.ok(html.includes("（なし）") && html.includes('data-gopen="AC"'));
});

// プロジェクト AC の 3 件に大項目・中項目を付ける（保存順 AC-0001, AC-0002, AC-0003）
const setC = (d, spec) => { for (const [id, group, subgroup, status] of spec) Object.assign(d.tasks.find((t) => t.id === id), { group, subgroup, ...(status ? { status } : {}) }); return d; };
const gotoOrder = (html) => [...html.matchAll(/data-gedit="([^"]+)"/g)].map((m) => m[1]);

test("ガント: 大項目ごとの見出し行に「＋」があり、最下部の入力行はない", () => {
  const html = gantt(load(), ["AA"]);
  assert.ok(html.includes('data-gopen="AA"'));
  assert.ok(!html.includes("g-add") && !html.includes("data-gadd="));
});

test("ガント: 保存順が X/a, Y/b, X/c でも、X の2件が続けて並ぶ", () => {
  const d = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b"], ["AC-0003", "X", "c"]]);
  assert.deepEqual(gotoOrder(gantt(d, ["AC"])), ["AC-0001", "AC-0003", "AC-0002"]);
});

test("ガント: 完了したタスクを隠す中でも、グループの見出しが残る", () => {
  const d = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b", "Done"], ["AC-0003", "X", "c"]]);
  const html = gantt(d, ["AC"], { hideDone: true });
  assert.ok(html.includes('data-ag="Y"') && !html.includes('data-gedit="AC-0002"'));
});

// 見出しの「⠿」（data-mvsec）の値を読む。値は { pid, kind, group, subgroup } の JSON を属性用にエスケープしたもの
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const secHandles = (html) => [...html.matchAll(/data-mvsec="([^"]+)"/g)].map((m) => JSON.parse(unesc(m[1])));

test("見出しの並び替え: ガント・リストの見出し行に「⠿」（data-mvsec）が 1 つずつ出る。大項目の最初の行は group、ほかは subgroup。「大項目なし」には出ない。タスクの ⠿（data-mvh）の数は変わらない", () => {
  const d = load();
  const proj = d.tasks.filter((t) => t.projectId === "AA");
  const want = [
    { pid: "AA", kind: "group", group: "設計", subgroup: "要件整理" },
    { pid: "AA", kind: "group", group: "調達", subgroup: "機器選定" },
    { pid: "AA", kind: "group", group: "構築", subgroup: "検証環境" },
    { pid: "AA", kind: "subgroup", group: "構築", subgroup: "切替準備" },
  ];
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "AA", view, window: "m6" });
    assert.deepEqual(secHandles(html), want, view);
    assert.equal(count(html, /data-mvh="/g), proj.length, `${view}: タスクの ⠿ は、Done・Cancelled も含む全タスクに出る`);
    assert.match(html, /<span class="mv" draggable="true" data-mvsec="[^"]+"[^>]*>⠿<\/span>/, view);
  }
});

test("見出しの並び替え: 名前の特殊文字はエスケープして入れ、読み戻すと同じ名前になる", () => {
  const g = 'A"<b>\'&|';
  const d = setC(load(), [["AC-0001", g, "a"]]);
  const html = gantt(d, ["AC"]);
  assert.ok(!html.includes(g));
  assert.deepEqual(secHandles(html)[0], { pid: "AC", kind: "group", group: g, subgroup: "a" });
});

test("見出しの並び替え: プロジェクトなしの見出しには「⠿」を出さない", () => {
  const d = load();
  assert.equal(count(gantt(d, [null]), /data-mvsec=/g), 0, "ガント");
  assert.equal(count(renderProjects(d, TODAY, { filter: "none", view: "list" }), /data-mvsec=/g), 0, "リスト");
});

test("見出しの並び替え: ガントの完了したタスクを隠す中、隠れた行があるプロジェクトには「⠿」を出さない（隠れた行がなければ出す）", () => {
  const d = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b", "Done"], ["AC-0003", "X", "c"]]);
  assert.equal(count(gantt(d, ["AC"], { hideDone: true }), /data-mvsec=/g), 0, "隠れた行あり");
  assert.equal(count(gantt(d, ["AC"]), /data-mvsec=/g), 3, "隠していなければ出る");
  const e = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b"], ["AC-0003", "X", "c"]]);
  assert.ok(!e.tasks.some((t) => t.projectId === "AC" && t.status === "Done"));
  assert.equal(count(gantt(e, ["AC"], { hideDone: true }), /data-mvsec=/g), 3, "隠れた行がなければ出る");
  // Done の行が隠れるので、⠿ は出ない
  const c = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b", "Done"], ["AC-0003", "X", "c"]]);
  const ch = gantt(c, ["AC"], { hideDone: true });
  assert.ok(!ch.includes('data-gedit="AC-0002"'), "Done の行は隠れる");
  assert.equal(count(ch, /data-mvsec=/g), 0, "Done の隠れた行でも出ない");
  // ほかのプロジェクトの隠れた行は関係しない（AA は Done があるので出ない、AC は出る）
  const both = gantt(e, ["AA", "AC"], { hideDone: true });
  assert.deepEqual([...new Set(secHandles(both).map((h) => h.pid))], ["AC"]);
});

test("ガント: addAt のある見出しに名前入力が出る。大項目名の特殊文字は escape される", () => {
  const g = 'A"<b>|';
  const d = setC(load(), [["AC-0001", g, "a"]]);
  const html = gantt(d, ["AC"], { addAt: { pid: "AC", group: g, subgroup: "a" } });
  assert.ok(html.includes('data-gadd="AC"') && html.includes('data-ag="A&quot;&lt;b&gt;|"'));
  assert.ok(!html.includes(g));
  assert.ok(html.includes("data-gaddok=") && html.includes("data-gaddno"));
});

test("ガント: 大項目が空で中項目だけあるタスクは「（なし）」のブロックに出る", () => {
  const d = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "", "メモ"], ["AC-0003", null, null]]);
  assert.deepEqual(gotoOrder(gantt(d, ["AC"])), ["AC-0001", "AC-0002", "AC-0003"]);
});

test("renderGantt: 完了したタスクを隠すと Done の行だけが減る（進捗は変わらない）。ボタンの表示名", () => {
  const d = longData();
  d.tasks.find((t) => t.id === "AA-0007").status = "Done";
  const all = gantt(d, ["AA"]);
  const hid = gantt(d, ["AA"], { hideDone: true });
  assert.ok(!hid.includes('data-gt="AA-0007"'), "Done の行が隠れる");
  assert.match(hid, /<button class="chip-btn" data-hidedone aria-pressed="true">完了したタスクを隠す<\/button>/);
  const done = d.tasks.filter((t) => t.projectId === "AA" && t.status === "Done").length;
  assert.equal(count(all, /data-gt="/g) - count(hid, /data-gt="/g), done);
  assert.ok(hid.includes("3/7 Done"), "進捗は隠す前と同じ");
});

test("renderProjects: filter に指定したプロジェクトだけが出る", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "gantt", window: "m6" });
  assert.ok(html.includes('data-gt="AA-0003"'));
  assert.ok(!html.includes('data-gt="AB-0002"') && !html.includes('data-gt="AC-0001"'));
  assert.ok(!html.includes('data-gp="AB"'));
});

test("利用者入力はエスケープされる", () => {
  const d = load();
  d.tasks[0].title = "<script>alert(1)</script>";
  d.projects[0].name = "<img src=x onerror=1>";
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    assert.ok(!html.includes("<script>alert"), view);
    assert.ok(!html.includes("<img src=x"), view);
    assert.ok(html.includes("&lt;script&gt;"), view);
  }
});

test("前のタスクがあるバーにも、左端のつまみがある（前のタスクとの関係は見ない）", () => {
  const html = gantt(load(), ["AA"]);
  const bar = (id) => new RegExp(`<i class="gbar[^"]*"[^>]*data-gt="${id}"[^>]*>(.*?)</i>`).exec(html)?.[1] ?? "";
  assert.ok(bar("AA-0004").includes('data-gh="l"'));
  assert.ok(bar("AA-0004").includes('data-gh="r"'));
  assert.ok(bar("AA-0005").includes('data-gh="l"'));
  assert.ok(html.includes("data-gp=") && html.includes("data-gms=") && html.includes("data-gedit=") && html.includes("data-gopen="));
});

test("addDays は表示範囲の計算に使える", () => {
  assert.equal(addDays(TODAY, -10), "2026-10-10");
});

// ---- スケジュール画面 ----
const NOW = { date: "2026-10-20", time: "10:15" };
const sched = (d, o = {}) => renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW, ...o });

test("snapStart: 15分刻み・その日（00:00〜23:59）の中に収める", () => {
  assert.equal(snapStart(10 * 60 + 7, 60), 10 * 60);
  assert.equal(snapStart(7 * 60 + 50, 60), 7 * 60 + 45, "勤務時間の制限はない（朝 7 時台にも置ける）");
  assert.equal(snapStart(-20, 60), 0);
  assert.equal(snapStart(23 * 60 + 50, 60), 22 * 60 + 45, "終了が 23:59 を超えない 15 分刻みの最後");
  assert.equal(snapStart(23 * 60 + 50, 15), 23 * 60 + 30);
});

test("calendarGeometry: 時間の軸は 00:00〜24:00 の固定（設定に依らない）", () => {
  const g = calendarGeometry();
  assert.deepEqual([g.h0, g.span], [0, 24 * 60]);
  assert.equal(g.tp(12 * 60), "50.000%");
  const html = renderSchedule(load(), TODAY, { view: "day", date: TODAY, now: NOW });
  assert.equal(count(html, /class="hour"/g), 25, "0:00〜24:00 の 25 本");
  assert.ok(html.includes("<span>0:00</span>") && html.includes("<span>24:00</span>"));
});

test("renderSchedule(day): 優先タスクと理由・枠の種別クラス・実績時間", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S9", date: "2026-10-20", start: "09:00", end: "09:30", kind: "planned" }); // 過ぎた予定 = 未確認
  const html = sched(d);
  assert.ok(html.includes('id="h-rk"') && html.includes("催促") && html.includes("期限超過（") && html.includes("td-row late"));
  assert.ok(html.includes('class="blk task unconf'), "未確認");
  const w = renderSchedule(load(), TODAY, { view: "week", date: "2026-10-19", now: NOW });
  assert.ok(w.includes("class=\"blk task act"), "実績");
  assert.ok(w.includes("class=\"blk task plan"), "予定");
  assert.ok(w.includes(`${(3.5).toFixed(1)}時間`), "週の実績(10/19 の 1.5h + 1h + ZZ-0001 の 1h)");
});

test("renderSchedule(week): 7 日分の列と会議の時間枠・件名（画面では常に件名を出す）", () => {
  const d = load();
  const html = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  assert.equal(count(html, /class="col dz/g), 7);
  for (const day of ["2026-10-19", "2026-10-25"]) assert.ok(html.includes(`data-date="${day}"`));
  assert.ok(html.includes("NW運用定例"));
  assert.ok(html.includes("class=\"blk mtg"));
});

test("renderSchedule(week): 不明な状態のタスクが期限欄にあっても例外にしない（validate が注意を出す。画面は白くしない）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AB-0002").status = "Doing"; // 期限 2026-10-23 は表示中の週
  const html = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  assert.ok(html.includes("ルータ設定の作成"));
});

test("renderCalendar(week): 期限の行は、日付の見出し（.dh）のすぐ下・時間の軸の上にあり、左端に開閉のボタン（既定は開く）。閉じると、各日のセルを出さず、件数の帯だけ", () => {
  const d = load();
  const open = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW });
  const lastDh = open.lastIndexOf('class="dh'), hd = open.indexOf('class="duehd"'), cell = open.indexOf('class="duecell"'), hrs = open.indexOf('class="hrs"');
  assert.ok(lastDh < hd && hd < cell && cell < hrs, "日付の見出し → 期限の行 → 時間の軸");
  assert.equal(count(open, /class="duecell"/g), 7);
  assert.ok(open.includes('<button class="duetg" data-sdue aria-expanded="true"') && open.includes("期限 ▾"), "開いているときのボタン");
  assert.ok(open.includes("ルータ設定の作成"), "期限の件名を出す");
  assert.equal(count(open, /class="week"/g), 1, "期限の行は、カレンダーと同じ 1 つの格子の中（下の別の格子は持たない）");
  assert.ok(!/AB-0002|AA-\d{4}/.test(open.replace(/ data-gedit="[^"]*"/g, "")), "ID は出さない（編集の窓を開く属性 data-gedit を除く）");
  const closed = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW, showDue: false });
  assert.ok(closed.includes('aria-expanded="false"') && closed.includes("期限 ▸"));
  assert.ok(!closed.includes('class="duecell"') && !closed.includes('class="impt"') && !closed.includes("dot "), "閉じると各日のセル（件名・状態の点）は出さない");
  assert.match(closed, /class="dueoff"[^>]*>この週の期限 \d+ 件</);
  assert.ok(closed.indexOf('class="dueoff"') < closed.indexOf('class="hrs"'));
  const day = renderCalendar(d, TODAY, { view: "day", date: TODAY, now: NOW });
  assert.ok(!day.includes("data-sdue") && !day.includes("duecell"), "日表示には期限の行が無い（変えない）");
});

test("renderCalendar(week): 古いデータの important: true でも、期限の行の件名に印（impt）は付かない（重要は廃止）", () => {
  const d = load();
  const t = d.tasks.find((x) => x.id === "AB-0002");
  t.important = true;
  const html = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW });
  assert.ok(html.includes(`<span>${t.title}</span>`) && !html.includes("impt"));
});

test("まとめて予定どおりにする: 完了したプロジェクトの過ぎた未確認の枠は、対象にも未確認の札にも入れない。開いているプロジェクトの枠は入れる", () => {
  const d = load();
  const slot = { id: "S9", date: TODAY, start: "08:00", end: "09:00", kind: "planned" };
  d.tasks.find((t) => t.id === "AA-0005").sessions.push(slot);
  assert.deepEqual(bulkActTargets(d, NOW).targets.map((x) => x.id), ["S9"], "開いているプロジェクトの枠は対象");
  assert.ok(sched(d).includes("未確認 1件"));
  d.projects.find((p) => p.id === "AA").status = "完了";
  const r = bulkActTargets(d, NOW);
  assert.deepEqual(r.targets, [], "閉じたプロジェクトの枠は対象外");
  assert.ok(!sched(d).includes("data-bulkact"), "ボタンも出さない");
  assert.ok(!sched(d).includes("未確認 1件"), "札にも数えない");
});

test("renderSchedule: 『実績にする』のボタン（data-confirm・data-confirmmtg・data-confirmall）は、未確認があっても出さない／操作の行に『枠を削除』は無い", () => {
  const d = load();
  const un = load();
  un.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S9", date: TODAY, start: "08:00", end: "09:00", kind: "planned" }); // 過ぎた予定 = 未確認
  Object.assign(un.events.find((e) => e.id === "m1"), { confirmed: false, end: "10:00" }); // 過ぎた会議 = 未確認
  assert.ok(sched(un).includes("未確認 2件（作業枠 1・会議 1）"), "未確認の札は残す");
  for (const v of ["day", "week"]) {
    const h = sched(un, { view: v });
    for (const a of ["data-confirm=", "data-confirmmtg=", "data-confirmall"]) assert.ok(!h.includes(a), `${v}: ${a}`);
  }
  const html = sched(d);
  assert.ok(!html.includes("data-delsel") && !html.includes("枠を選んで削除"), "操作の行に削除のボタンは無い");
  const sel = sched(d, { selSess: "S2", date: "2026-10-19" });
  assert.ok(!sel.includes("data-delsel") && !sel.includes("」の枠を削除"), "selSess を渡しても、操作の行に削除のボタンは出ない");
  assert.ok(sel.includes("blk task act") && !sel.includes("blk task act sel"), "selSess は無視され、選択中の印は付かない");
});

test("renderSchedule: 過ぎた予定の枠は、時間が重なる実績が無ければ unconf。重なる実績を足すと unconf でなくなる（予定の枠は残る）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S9", date: TODAY, start: "08:00", end: "09:00", kind: "planned" });
  assert.ok(/class="blk task unconf[^"]*"[^>]*data-dragsess="S9"/.test(sched(d)), "実績が無ければ未確認");
  d.tasks.find((t) => t.id === "AA-0004").sessions = [{ id: "S20", date: TODAY, start: "08:30", end: "09:30", kind: "actual" }];
  const html = sched(d);
  assert.ok(/class="blk task plan[^"]*"[^>]*data-dragsess="S9"/.test(html), "重なる実績があれば予定のまま");
  assert.ok(!html.includes("blk task unconf"));
});

test("作業枠: ブロック（data-dragsess・data-actbar）に class sel は付かず、会議を選んでいなければ class=\"actform\" は出ない。selSess を渡しても何も変わらない", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S9", date: TODAY, start: "08:00", end: "09:00", kind: "planned" });
  const blkOfAttr = (h, a) => new RegExp(`<div class="blk task[^>]*${a}[^>]*>`).exec(h)?.[0] ?? "";
  for (const view of ["day", "week"]) for (const [date, attrs] of [[TODAY, ["data-dragsess=\"S9\""]], ["2026-10-19", ["data-dragsess=\"S2\""]], [S8_DAY, ["data-actbar=\"S8\""]]]) {
    const plain = renderSchedule(d, TODAY, { view, date, now: NOW });
    const withSel = renderSchedule(d, TODAY, { view, date, now: NOW, selSess: "S9" });
    assert.equal(withSel, plain, `${view} ${date}: selSess は無視される`);
    for (const a of attrs) {
      const b = blkOfAttr(plain, a);
      assert.ok(b, `${view} ${a}: ブロックがある`);
      assert.ok(!/class="[^"]*\bsel\b/.test(b), `${view} ${a}: sel なし ${b}`);
    }
    assert.ok(!plain.includes('class="actform"'), `${view} ${date}: 実績の入力欄は出ない`);
  }
});

test("作業枠: 実績（actual）を持つ枠で、開始が今以前でも、data-actsave・data-askclear・data-actclear は出ない（selSess・askClearAct を渡しても）", () => {
  const html = sched(withPlan({ id: "S9", date: TODAY, start: "08:00", end: "09:00", actual: { date: TODAY, start: "08:15", end: "09:30" } }), { selSess: "S9", askClearAct: "S9" });
  for (const a of ["data-actsave", "data-askclear", "data-actclear"]) assert.ok(!html.includes(a), a);
});

test("schedule.js は、枠の実績の入力欄・枠の選択の部品（actualForm・actualFormTask・sessionSelection・selectionKey・revealSelection）を export しない", () => {
  for (const k of ["actualForm", "actualFormTask", "sessionSelection", "selectionKey", "revealSelection"]) assert.equal(scheduleMod[k], undefined, k);
});

// ---- 予定の枠の実績（actual）: 枠を選ぶ経路は無い ----
const withPlan = (s) => { const d = load(); d.tasks.find((t) => t.id === "AA-0005").sessions.push({ kind: "planned", ...s }); return d; };


test("meetingBlocks: actual を持つ会議は、実績の時刻に data-mact の 1 つだけ（文字は「実績 開始-終了 ✓」、title に予定の時刻）。ドラッグ・伸縮の属性なし。予定とずれていても、予定の時刻の影は描かない", () => {
  const d = noSessions();
  Object.assign(d.events.find((e) => e.id === "m1"), { confirmed: true, actual: { start: "09:35", end: "10:20" } });
  Object.assign(d.events.find((e) => e.id === "m2"), { confirmed: true, actual: { start: "13:00", end: "14:00" } }); // 手動の会議・予定と同じ時刻
  const g = calendarGeometry();
  const tag = (h, a) => new RegExp(`<div class="blk mtg[^>]*${a}[^>]*>`).exec(h)?.[0] ?? "";
  for (const view of ["week"]) {
    const h = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW15 });
    for (const id of ["m1", "m2"]) {
      assert.equal((h.match(new RegExp(`data-mact="${id}"`, "g")) ?? []).length, 1, `${view} ${id}: 実績のブロックは 1 つ`);
      assert.ok(!h.includes(`data-mtg="${id}"`), `${view} ${id}: 予定のブロックは無い`);
      const b = tag(h, `data-mact="${id}"`);
      assert.ok(/class="blk mtg act[ "]/.test(b), `${view} ${id}: 実績後の見た目 ${b}`);
      assert.ok(!b.includes("draggable") && !b.includes("data-dragmtg"), `${view} ${id}: ドラッグなし ${b}`);
      assert.ok(!new RegExp(`data-rzm="${id}"`).test(h), `${view} ${id}: 伸縮の取っ手なし`);
    }
    assert.ok(tag(h, 'data-mact="m1"').includes(`style="top:${g.tp(9 * 60 + 35)};height:${g.ht(9 * 60 + 35, 10 * 60 + 20)}${scheduleMod.laneStyle(0, 1)}"`), `${view}: 実績の時刻の位置（重ならないので 1 列）`);
    assert.match(tag(h, 'data-mact="m1"'), /title="NW運用定例\(予定 09:30-10:30\)/);
    assert.ok(/data-mact="m1"[^>]*><span class="tm">実績 09:35-10:20 ✓<\/span>/.test(h), `${view}: 文字`);
    assert.ok(!h.includes("data-mghost") && !h.includes("pghost"), `${view}: 実績とずれた予定の影は描かない`);
  }
});

test("日表示の枠: actual を持つ会議は、実績の時刻に data-mact の 1 つだけ。時刻の札は「実績 開始-終了 ✓」で、title に予定の時刻。ドラッグ・伸縮の属性なし", () => {
  const d = noSessions();
  Object.assign(d.events.find((e) => e.id === "m1"), { confirmed: true, actual: { start: "09:35", end: "10:20" } });
  Object.assign(d.events.find((e) => e.id === "m2"), { confirmed: true, actual: { start: "13:00", end: "14:00" } });
  const g = calendarGeometry();
  const tag = (h, a) => new RegExp(`<div class="blk mtg[^>]*${a}[^>]*>`).exec(h)?.[0] ?? "";
  const whole = (h, a) => new RegExp(`<div class="blk mtg[^>]*${a}[^]*?</div>`).exec(h)?.[0] ?? "";
  const h = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 });
  for (const id of ["m1", "m2"]) {
    assert.equal((h.match(new RegExp(`data-mact="${id}"`, "g")) ?? []).length, 1, id);
    assert.ok(!h.includes(`data-mtg="${id}"`), id);
    const b = tag(h, `data-mact="${id}"`);
    assert.ok(/class="blk mtg act[ "]/.test(b) && !b.includes("draggable") && !new RegExp(`data-rzm="${id}"`).test(h), b);
  }
  const b1 = tag(h, 'data-mact="m1"');
  assert.ok(b1.includes(`style="top:${g.tp(9 * 60 + 35)};height:${g.ht(9 * 60 + 35, 10 * 60 + 20)}${scheduleMod.laneStyle(0, 1)}"`), b1);
  assert.match(b1, /title="NW運用定例\(予定 09:30-10:30\)/);
  assert.ok(whole(h, 'data-mact="m1"').includes('<span class="tm">実績 09:35-10:20 ✓</span>'), whole(h, 'data-mact="m1"'));
  assert.ok(!h.includes("data-mghost") && !h.includes("pghost"));
});

test("meetingBlocks: confirmed: true で actual の無い会議は、予定の時刻に act の class で出る（data-mact ではない）。手動の会議もドラッグ・伸縮できない", () => {
  const d = noSessions();
  d.events.find((e) => e.id === "m2").confirmed = true;
  for (const view of ["week", "day"]) {
    const h = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW15 });
    const b = /<div class="blk mtg[^>]*data-mtg="m2"[^>]*>/.exec(h)?.[0] ?? "";
    assert.ok(/class="blk mtg\s+act[ "]/.test(b) && !b.includes("draggable") && !b.includes("data-dragmtg"), `${view}: ${b}`);
    assert.ok(!h.includes('data-rzm="m2"') && !h.includes('data-mact="m2"'), view);
    assert.ok(h.includes("13:00-14:00 ✓"), view);
  }
});

test("meetingBlocks: actual があっても confirmed: true でない会議（手で書き換えたデータ）は、data-mact を描かず、予定の時刻のふつうの会議のブロックで出る（手動もドラッグ・伸縮できない）", () => {
  const d = noSessions();
  Object.assign(d.events.find((e) => e.id === "m1"), { confirmed: false, actual: { start: "09:35", end: "10:20" } });
  Object.assign(d.events.find((e) => e.id === "m2"), { confirmed: false, actual: { start: "13:15", end: "14:00" } });
  const g = calendarGeometry();
  for (const view of ["week"]) {
    const h = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW15 });
    for (const id of ["m1", "m2"]) {
      assert.ok(!h.includes(`data-mact="${id}"`), `${view} ${id}: 実績のブロックなし`);
      assert.equal((h.match(new RegExp(`data-mtg="${id}"`, "g")) ?? []).length, 1, `${view} ${id}: ふつうのブロックが 1 つ`);
    }
    const b1 = /<div class="blk mtg[^>]*data-mtg="m1"[^>]*>/.exec(h)?.[0] ?? "";
    assert.ok(b1.includes(`style="top:${g.tp(9 * 60 + 30)};height:${g.ht(9 * 60 + 30, 10 * 60 + 30)}${scheduleMod.laneStyle(0, 1)}"`), `${view}: 予定の時刻 ${b1}`);
    assert.ok(!/class="blk mtg\s+act[ "]/.test(b1), `${view}: 実績後の見た目ではない ${b1}`);
    const b2 = /<div class="blk mtg[^>]*data-mtg="m2"[^>]*>/.exec(h)?.[0] ?? "";
    assert.ok(!b2.includes("draggable") && !b2.includes("data-dragmtg") && !h.includes('data-rzm="m2"'), `${view}: 手動もドラッグ・伸縮できない ${b2}`);
  }
});

test("日表示の枠: actual があっても confirmed: true でない会議は、data-mact を描かず、予定の時刻のふつうの会議の枠で出る（列の style つき）", () => {
  const d = noSessions();
  Object.assign(d.events.find((e) => e.id === "m1"), { confirmed: false, actual: { start: "09:35", end: "10:20" } });
  Object.assign(d.events.find((e) => e.id === "m2"), { confirmed: false, actual: { start: "13:15", end: "14:00" } });
  const g = calendarGeometry();
  const h = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 });
  for (const id of ["m1", "m2"]) {
    assert.ok(!h.includes(`data-mact="${id}"`), `${id}: 実績のブロックなし`);
    assert.equal((h.match(new RegExp(`data-mtg="${id}"`, "g")) ?? []).length, 1, `${id}: ふつうのブロックが 1 つ`);
  }
  const b1 = /<div class="blk mtg[^>]*data-mtg="m1"[^>]*>/.exec(h)?.[0] ?? "";
  assert.ok(b1.includes(`style="top:${g.tp(9 * 60 + 30)};height:${g.ht(9 * 60 + 30, 10 * 60 + 30)}${scheduleMod.laneStyle(0, 1)}"`), `予定の時刻 ${b1}`);
  assert.ok(!/class="blk mtg\s+act[ "]/.test(b1), `実績後の見た目ではない ${b1}`);
  const b2 = /<div class="blk mtg[^>]*data-mtg="m2"[^>]*>/.exec(h)?.[0] ?? "";
  assert.ok(!b2.includes("draggable") && !b2.includes("data-dragmtg") && !h.includes('data-rzm="m2"'), `手動もドラッグ・伸縮できない ${b2}`);
});

test("renderSchedule: 凡例（会議・予定・実績・未確認・現在時刻（週・日とも））。空き時間の凡例は出さない", () => {
  const day = sched(load());
  for (const w of ["会議", "予定", "実績", "未確認", "現在時刻"]) assert.ok(day.includes(w), w);
  assert.ok(!day.includes("sw free") && !day.includes("空き時間"));
  const wk = renderSchedule(load(), TODAY, { view: "week", date: TODAY, now: NOW });
  assert.ok(wk.includes("現在時刻") && wk.includes("未確認"));
  assert.ok(day.includes('class="nowline"'));
});

test("renderSchedule: 凡例は、予定・未確認・実績の 3 つの状態を、枠・会議ともに示す。「実績とずれた予定」は出さない", () => {
  for (const view of ["week", "day"]) {
    const lg = /<div class="slegend"[^]*?<\/div>/.exec(renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW }))[0];
    for (const w of ['<i class="sw plan"></i>予定', '<i class="sw unconf t"></i>未確認の予定(過ぎた予定)', '<i class="sw unconf m"></i>未確認の会議(過ぎた会議)', '<i class="sw act"></i>実績','<i class="sw mtgact"></i>会議の実績']) assert.ok(lg.includes(w), `${view}: ${w}`);
    assert.ok(!lg.includes("pghost") && !lg.includes("実績とずれた"), `${view}: 影の見本は無い`);
  }
});

test("renderSchedule: 凡例は上の操作の行（週・日の見出しの横）に置き、カレンダーの下（renderCalendar）には出さない", () => {
  for (const view of ["day", "week"]) {
    const html = renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW });
    const nav = html.slice(0, html.indexOf('<div id="mtgslot">'));
    assert.ok(nav.includes('class="slegend"') && nav.indexOf("<strong") < nav.indexOf('class="slegend"'), `${view}: 見出しの後ろ`);
    assert.equal((html.match(/class="slegend"/g) ?? []).length, 1, view);
    assert.ok(!renderCalendar(load(), TODAY, { view, date: TODAY, now: NOW }).includes("slegend"), view);
  }
});

test("renderSchedule: どの会議もドラッグ・伸縮できない、参加しない会議は skip 表示", () => {
  const d = load();
  d.events.find((e) => e.id === "m1").skip = true;
  const html = sched(d, { showSkipped: true });
  assert.ok(!/data-mtg="m2"[^>]*draggable/.test(html));
  assert.ok(!/data-mtg="m1"[^>]*draggable/.test(html));
  assert.ok(!html.includes("data-rzm"));
  assert.ok(html.includes("blk mtg skip"));
});

test("renderSchedule: 優先リストはドラッグ可で、置いた回数と実績時間を出す。早朝の会議も表示する（勤務時間の切り詰めはない）", () => {
  const d = load();
  d.events.push({ id: "m9", date: "2026-10-20", start: "07:00", end: "08:30", title: "早朝作業", source: "manual", skip: false, externalId: null });
  const html = sched(d, { side: { cgOpen: cgAll } });
  assert.ok(/draggable="true" data-dragtask="AB-0002"/.test(html));
  assert.ok(!html.includes("data-pick") && !html.includes("picked"), "押して選ぶ方法は持たない（ドラッグだけで配置する）");
  assert.ok(!/<li[^>]*data-dragtask[^>]*tabindex/.test(html), "行はフォーカスを受けない");
  assert.ok(html.includes("候補の行を時間軸へドラッグすると、落とした時刻に予定の枠を置けます(15分刻み・長さ1時間)。もう 1 枠は、登録済みの組の「もう 1 枠入れる」か、候補のドラッグで置けます。配置済みの枠もドラッグで移動できます。</p>") && !html.includes("キーボード"), "注記に選んで配置する文がない");
  assert.ok(!html.includes("回・実績"), "この週のタスク候補に、実績の札は出さない");
  assert.ok(html.includes("早朝作業"));
});

test("リスト: メモを編集できる。古いデータの important: true でも、重要の列・入力・行の印（imp）は無い（重要は廃止）", () => {
  const d = load();
  d.tasks.find((x) => x.id === "AA-0003").important = true;
  const html = renderProjects(d, TODAY, { filter: "AA", view: "list" });
  assert.ok(!/<tr class="[^"]*\bimp\b/.test(html), "行の印は無い");
  assert.ok(!html.includes('data-f="important"') && !html.includes("<th>重要</th>") && !html.includes('data-l="重要"'));
  assert.ok(!html.includes("重要度") && !html.includes('data-f="importance"'));
  assert.ok(html.includes('data-f="memo" data-id="AA-0003" value="納期回答待ち"'));
});

// ---- 表示スイッチ（Task 12） ----
// ---- 大項目・中項目（Task 13） ----
const noGroups = () => { const d = load(); for (const t of d.tasks) { delete t.group; delete t.subgroup; } return d; };

test("リスト: 大項目・中項目の入力欄と、設定したラベル名の見出し", () => {
  const d = load();
  const html = renderProjects(d, TODAY, { filter: "AA", view: "list" });
  assert.ok(html.includes("<th>大項目</th><th>中項目</th>"));
  assert.ok(html.includes('data-f="group" data-id="AA-0001"') && html.includes('value="設計"'));
  assert.ok(html.includes('data-f="subgroup" data-id="AA-0003"') && html.includes('value="機器選定"'));
  d.settings.labels = { group: "フェーズ", subgroup: "作業群" };
  const h2 = renderProjects(d, TODAY, { filter: "AA", view: "list" });
  assert.ok(h2.includes("<th>フェーズ</th><th>作業群</th>"));
});

test("renderGantt: g-grp の区切り行が group ごとに出る。「（なし）」も常に出す", () => {
  const d = load();
  const html = gantt(d, ["AA"]);
  assert.equal(count(html, /class="g-row g-grp"/g), 5, "4 グループ＋追加の入口の「（なし）」");
  assert.ok(html.includes("調達") && html.includes("▸ 機器選定"));
  assert.ok(html.indexOf("設計") < html.indexOf('data-gt="AA-0001"') && html.indexOf('data-gt="AA-0001"') < html.indexOf("調達"));
  const head = /class="g-row g-grp"/g;
  assert.equal(count(gantt(noGroups(), ["AA"]), head), 1, "編集画面は「（なし）」だけ出る");
});

const rowOrder = (html) => [...html.matchAll(/<tr(?: class="[^"]*")? data-row="([^"]+)"/g)].map((m) => m[1]);
const listOf = (d, pid, extra = {}) => renderProjects(d, TODAY, { filter: pid, view: "list", ...extra });

test("リスト: 大項目・中項目ごとの見出し行があり、同じグループのタスクが続けて並ぶ", () => {
  const d = setC(load(), [["AC-0001", "X", "a"], ["AC-0002", "Y", "b"], ["AC-0003", "X", "c"]]);
  const html = listOf(d, "AC");
  assert.deepEqual(rowOrder(html), ["AC-0001", "AC-0003", "AC-0002"]);
  assert.equal(count(html, /class="grp-tr"/g), 4, "X/a, X/c, Y/b と、追加の入口の（なし）");
  assert.ok(html.includes('data-addat="AC" data-ag="X" data-asg="a"'));
});

test("リスト: 最下部の「＋ タスクを追加」ボタンはない", () => {
  assert.ok(!listOf(load(), "AA").includes("data-addtask"));
});

test("リスト: 0件のプロジェクトにも「（なし）」見出しと「＋」が出る", () => {
  const d = load(); d.tasks = d.tasks.filter((t) => t.projectId !== "AC");
  const html = listOf(d, "AC");
  assert.ok(html.includes("（なし）") && html.includes('data-addat="AC"'));
});

test("リスト: 大項目名の特殊文字は escape され、「＋」の属性に入る", () => {
  const g = 'A"<b>|';
  const html = listOf(setC(load(), [["AC-0001", g, "a"]]), "AC");
  assert.ok(html.includes('data-ag="A&quot;&lt;b&gt;|"'));
  assert.ok(!html.includes(g));
});

test("ガント: 編集画面の凡例は上端（固定の帯）にある", () => {
  const top = gantt(load(), ["AA"]);
  assert.ok(top.indexOf('class="gtop"') >= 0 && top.indexOf('class="gtop"') < top.indexOf('class="legend"'));
  assert.ok(top.indexOf('class="legend"') < top.indexOf('class="gscroll"'), "凡例が表より前");
  assert.equal(count(top, /class="legend"/g), 1);
});

test("ガント: 固定の帯（.gtop）は、道具（.gtools）と凡例（.legend）の 2 つの子を、この順に持つ（1 行にまとめるのは CSS）。リストには出ない", () => {
  const top = gantt(load(), ["AA"]);
  const band = top.slice(top.indexOf('<div class="gtop">'), top.indexOf('class="gscroll"'));
  assert.ok(band.startsWith('<div class="gtop"><div class="gtools">') && band.indexOf('<div class="legend">') > band.indexOf('data-gotoday'), band.slice(0, 200));
  assert.ok(!renderProjects(load(), TODAY, { filter: "AA", view: "list" }).includes('class="gtop"'));
});

test("この週のタスク候補のパネルは、固定表示のための prio クラスを持つ（スケジュール画面）", () => {
  assert.match(sched(load()), /<section class="panel prio[ "]/, "スケジュールの右の列（完全版）の候補も prio");
});

test("プロジェクト画面のフィルタ行は、固定表示のための ptool クラスを持つ", () => {
  for (const view of ["gantt", "list"]) assert.ok(renderProjects(load(), TODAY, { filter: "all", view, window: "m6" }).includes('<div class="toolbar ptool">'), view);
});

const sections = (html) => [...html.matchAll(/<section class="pg" aria-label="([^"]*)"/g)].map((m) => m[1]);
const NAMES = { AA: "本社コアSW更改", AB: "拠点B 回線増設", AC: "VPN 断続切断の対処" };

const listNames = (html) => [...html.matchAll(/<section class="panel" aria-label="([^"]*)"/g)].map((m) => m[1]);
const shownNames = (html, view) => (view === "gantt" ? sections(html) : listNames(html)).filter((n) => n !== "プロジェクトなし");

test("renderProjects: すべてでは、showClosed が false なら完了のプロジェクトを出さない。true なら出す（ガント・リスト）", () => {
  const d = load();
  d.projects.find((p) => p.id === "AB").status = "完了";
  d.projects.find((p) => p.id === "AC").status = "完了";
  for (const view of ["gantt", "list"]) {
    assert.deepEqual(shownNames(renderProjects(d, TODAY, { filter: "all", view, window: "m6" }), view), [NAMES.AA], `${view}: 既定は隠す`);
    assert.deepEqual(shownNames(renderProjects(d, TODAY, { filter: "all", view, window: "m6", showClosed: true }), view), [NAMES.AA, NAMES.AB, NAMES.AC], `${view}: 表示`);
  }
});

test("renderProjects: 閉じたプロジェクトを選ぶと、showClosed が false でも出る", () => {
  const d = load(); d.projects.find((p) => p.id === "AB").status = "完了";
  for (const view of ["gantt", "list"]) assert.deepEqual(shownNames(renderProjects(d, TODAY, { filter: "AB", view, window: "m6" }), view), [NAMES.AB], view);
});

test("renderProjects: 全タスクが Done でも、状態が進行中のプロジェクトは隠れない（完了したタスクを隠すでも）", () => {
  const d = load();
  for (const t of d.tasks.filter((x) => x.projectId === "AC")) t.status = "Done";
  for (const view of ["gantt", "list"]) assert.ok(shownNames(renderProjects(d, TODAY, { filter: "all", view, window: "m6", hideDone: true }), view).includes(NAMES.AC), view);
});

test("renderProjects: 全プロジェクトが閉じて隠れたとき、ガント・リストの両方に案内と「完了を表示」のボタンを出す", () => {
  const d = load(); for (const p of d.projects) p.status = "完了";
  d.tasks = d.tasks.filter((t) => t.projectId != null); // プロジェクトなしの群があると、全部は隠れない
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    assert.ok(html.includes("完了したプロジェクトを隠しています。『完了を表示』を押すと、また出ます。"), view);
    assert.match(html, /<input type="checkbox" data-showclosed> 完了を表示/, view);
    assert.deepEqual(shownNames(html, view), [], view);
  }
});

test("renderProjects: 「完了を表示」のチェックボックスは、ガント・リストの両方に出て、checked は showClosed", () => {
  for (const view of ["gantt", "list"]) {
    assert.match(renderProjects(load(), TODAY, { filter: "all", view, window: "m6" }), /<input type="checkbox" data-showclosed> 完了を表示</, view);
    assert.match(renderProjects(load(), TODAY, { filter: "all", view, window: "m6", showClosed: true }), /<input type="checkbox" data-showclosed checked> 完了を表示</, view);
  }
});

test("この週のタスク候補: どのプロジェクトのタスクかを、項目の先頭の見出しで示す（スケジュール画面の renderSideFull の行）", () => {
  const d = load();
  const html = renderSideFull(d, TODAY, { week: TD_WEEK, now: TD_NOW });
  assert.ok(count(html, /<span class="pj">/g) >= 1);
  assert.ok([...html.matchAll(/<span class="pj">([^<]*)<\/span>/g)].every((m) => [...Object.values(NAMES), "プロジェクトなし", "プロジェクト未設定"].includes(m[1])));
});

test("利用者入力（group 名）はエスケープされる", () => {
  const d = load(); d.tasks.find((t) => t.id === "AA-0001").group = "<img src=x onerror=1>";
  const html = renderProjects(d, TODAY, { filter: "AA", view: "gantt", window: "m6" }) + renderProjects(d, TODAY, { filter: "AA", view: "list" });
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x"));
});

// ---- 会議のプロジェクトと確認（Task 14） ----
const NOW15 = { date: "2026-10-20", time: "15:10" };
const noSessions = () => { const d = load(); for (const t of d.tasks) t.sessions = []; return d; };

test("会議ブロック: 過ぎて未確認なら unconf と「未確認」（ボタンは無い）。確認済みは ✓。skip は従来の表示", () => {
  const d = noSessions();
  d.events.find((e) => e.id === "m3").date = "2026-10-20";
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 });
  assert.ok(/class="blk mtg\s+act[^"]*"[^>]*data-mtg="m1"/.test(html) && html.includes("09:30-10:30 ✓"), "確認済み");
  assert.ok(/class="blk mtg\s+unconf[^"]*"[^>]*data-mtg="m2"/.test(html) && html.includes("13:00-14:00 未確認"), "未確認");
  assert.ok(!html.includes("data-confirmmtg"), "実績にするボタンは無い");
  d.events.find((e) => e.id === "m2").skip = true;
  const sk = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15, showSkipped: true });
  assert.ok(sk.includes("blk mtg skip") && sk.includes("13:00-14:00 不参加"));
});

test("renderSchedule: 参加しない会議は、showSkipped が true のときだけ描く。凡例・ボタンの状態もそれに合わせる", () => {
  const d = load();
  d.events.find((e) => e.id === "m2").skip = true;
  for (const view of ["day", "week"]) {
    const hide = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW });
    const show = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW, showSkipped: true });
    assert.ok(!hide.includes("blk mtg skip") && !hide.includes('data-mtg="m2"'), `${view}: 既定は描かない`);
    assert.ok(hide.includes('data-mtg="m1"'), `${view}: 参加する会議は描く`);
    assert.ok(/data-sskip aria-pressed="false"/.test(hide), `${view}: ボタンは押していない`);
    assert.ok(show.includes("blk mtg skip") && /data-sskip aria-pressed="true"/.test(show), `${view}: 出すとき`);
    // 凡例の幅が切り替えで変わらない（ツールバーが折り返さない）よう、「参加しない会議」の見本は、どちらでも凡例の最後に置き、出さないときは見えなくするだけ
    const leg = (h) => h.match(/<div class="slegend"[^>]*>[^]*?<\/div>/)[0], chips = (l) => l.match(/<span[^>]*>[^]*?<\/span>/g);
    const lh = chips(leg(hide)), ls = chips(leg(show));
    assert.equal(lh.length, ls.length, `${view}: 見本の数が同じ`);
    assert.ok(lh.at(-1).includes("skipsw") && lh.at(-1).includes('aria-hidden="true"') && lh.at(-1).includes("visibility:hidden"), `${view}: 出さないときは、最後に、見えなくして置く: ${lh.at(-1)}`);
    assert.ok(ls.at(-1).includes("skipsw") && !ls.at(-1).includes("hidden"), `${view}: 出すときは、最後に見える`);
    assert.deepEqual(lh.slice(0, -1), ls.slice(0, -1), `${view}: ほかの見本は同じ`);
  }
  assert.ok(!renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW, selMtg: "m2" }).includes('data-mtg="m2"'), "会議の選択は廃止した（selMtg を渡しても、隠した会議は出ない）");
});

test("日表示の枠: 会議の枠にプロジェクト名（.pj）を出す。未設定は『プロジェクト未設定』", () => {
  const d = noSessions();
  const pj = (h, id) => /<span class="pj">([^<]*)<\/span>/.exec(new RegExp(`<div class="blk mtg[^>]*data-mtg="${id}"[^]*?</div>`).exec(h)?.[0] ?? "")?.[1];
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 });
  assert.equal(pj(html, "m2"), "本社コアSW更改");
  assert.equal(pj(html, "m1"), "プロジェクト未設定");
  d.events.find((e) => e.id === "m2").projectId = "AB"; d.events.find((e) => e.id === "m2").projectBy = "manual";
  assert.equal(pj(renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 }), "m2"), "拠点B 回線増設");
});


test("サマリー: 未確認の会議も件数に入り（内訳つき）、一括で実績にするボタン（data-confirmall）は出さない。凡例の未確認は、予定と会議で 1 つずつ", () => {
  const d = noSessions();
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 });
  assert.ok(html.includes("未確認 1件（作業枠 0・会議 1）") && !html.includes("data-confirmall"));
  assert.ok(html.includes("未確認の予定(過ぎた予定)") && html.includes("未確認の会議(過ぎた会議)"));
  d.events.find((e) => e.id === "m2").confirmed = true;
  assert.ok(!renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW15 }).includes("未確認 1件"));
});

// ---- 見送った Minor の修正: 日程変更の履歴に、取り込みの記録を出さない ----
test("日程変更の履歴: 取り込み（source があり、日数が 0）の記録は出さず、取り込みによる期限の変更（日数あり）は出す", () => {
  const d = load();
  d.changeLog.push(
    { at: "2026-10-20", taskIds: ["AA-0004"], reason: "WBS 取り込み: 追加 3 件", cause: null, deltaDays: 0, source: "wbs" },
    { at: "2026-10-20", taskIds: ["AA-0004"], reason: "受信箱: 着手", cause: null, deltaDays: 0, source: "inbox" },
    { at: "2026-10-20", taskIds: ["AA-0004"], reason: "受信箱: 納期延期", cause: "ベンダー", deltaDays: 5, source: "inbox" },
  );
  for (const html of [renderProjects(d, TODAY, { filter: "AA", view: "list" })]) {
    assert.ok(html.includes("ベンダーX の納期回答が遅れたため"));
    assert.ok(html.includes("受信箱: 納期延期"));
    assert.ok(!html.includes("WBS 取り込み: 追加 3 件") && !html.includes("受信箱: 着手"));
  }
});

// ---- 設定タブ ----
const setv = (d, o = {}) => renderSettings(d, TODAY, o);

test("設定: キーワード規則の一覧（キーワード・プロジェクトの選択・件数・削除）と追加の行、会議名の旨", () => {
  const d = load();
  const html = setv(d);
  assert.ok(html.includes("キーワード規則（会議名）"));
  assert.ok(html.includes('data-rkw="ベンダーX"') && html.includes('value="ベンダーX"'));
  assert.ok(html.includes('data-rpj="ベンダーX"') && /<option value="AA" selected>/.test(html));
  assert.ok(html.includes('data-rdel="ベンダーX"'));
  assert.ok(html.includes(`>${ruleMeetingCounts(d)[0]} 件</td>`), "いま付いている会議の件数");
  assert.ok(html.includes("data-rnew") && html.includes("data-rnewpj") && html.includes("data-radd"));
  assert.ok(html.includes("手動で付けた会議"));
});

test("設定: 規則が 0 件でも追加の行が出る。ruleError を出す", () => {
  const d = load(); d.settings.projectRules = [];
  const html = setv(d, { ruleError: "キーワードを入力してください" });
  assert.ok(html.includes("規則はありません") && html.includes("data-radd") && html.includes("キーワードを入力してください"));
});

test("設定: キーワードの特殊文字は escape される。プロジェクトが消えた規則は「不明」と出て落ちない", () => {
  const d = load(); d.settings.projectRules = [{ keyword: 'a"<b>&', projectId: "AA" }, { keyword: "古い", projectId: "ZZ" }];
  const html = setv(d);
  assert.ok(html.includes('data-rkw="a&quot;&lt;b&gt;&amp;"') && !html.includes('a"<b>&'));
  assert.ok(html.includes("不明") && html.includes('data-rdel="古い"'));
});

test("設定: WBS の取り込み記録（ファイル名・日付・件数）。ファイル名なしは「（不明）」、記録なしは「記録なし」", () => {
  const d = load();
  d.settings.wbsImports = { AA: { file: "plan.xlsx", at: "2026-10-20", added: 3, updated: 1 }, AB: { file: null, at: "2026-10-18", added: 0, updated: 2 } };
  const html = setv(d);
  assert.ok(html.includes("plan.xlsx") && html.includes("2026-10-20") && html.includes("（不明）") && html.includes("記録なし"));
  assert.equal(count(html, /記録なし/g), 1, "記録のあるプロジェクトには出ない（C だけ）");
  const none = setv(load());
  assert.equal(count(none, /記録なし/g), 3);
  const empty = { ...load(), projects: [], tasks: [], events: [] };
  assert.ok(setv(empty).includes("プロジェクトがありません"));
});

// ---- 受信箱の帯と引き出し ----
const NOW_MS = Date.parse("2026-10-21T10:01:00.000Z");
const T0 = "2026-10-21T10:00:00.000Z";
const reqOf = (id, status, extra = {}) => ({ id, at: T0, projectId: "AA", status, thread: [{ role: "user", at: T0, text: `依頼 ${id}` }], proposal: null, result: null, ...extra });
const PROPOSAL = {
  summary: "3 種類の変更案", reason: "ベンダーX の納期回答が遅れた", cause: "ベンダー",
  ops: [{ op: "moveDue", taskId: "AA-0003", deltaDays: 45 }],
  warnings: ["本社コアSW更改の期限（2027-03-31）を超えます（最後のタスクは 2027-04-10）"],
  sections: [
    { kind: "add", rows: [{ ref: "t1", title: "疎通確認テスト", projectId: "AA", group: "構築", subgroup: "検証環境", due: "2026-12-10", start: "2026-10-21", predecessors: ["AA-0004"] }] },
    { kind: "due", rows: [{ taskId: "AA-0003", title: "機器の発注（ベンダーX）", oldDue: "2026-10-16", newDue: "2026-11-30", reason: "指定（+45日）" }] },
  ],
};
const withInbox = (requests, watching = null) => { const d = load(); d.inbox = { watching, requests }; return d; };
const UI = (o = {}) => ({ open: false, canWrite: true, nowMs: NOW_MS, text: "", projectId: "", replies: {}, reasons: {}, causes: {}, ...o });
const ib = (d, o) => renderInboxBar(d, UI(o));

test("受信箱の帯（閉じている）: 見出し・開閉・状態（見ています／見ていません）・提案の印。入力欄は出さない", () => {
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: PROPOSAL })], { at: "2026-10-21T10:00:30.000Z" }));
  assert.ok(html.includes("data-ib-toggle") && html.includes("Claude Code に依頼する"));
  assert.ok(html.includes("見ています") && !html.includes("見ていません"));
  assert.ok(html.includes("提案が 1 件届いています"));
  assert.ok(!html.includes("data-ib-send") && !html.includes("data-ib-text"));
  const off = ib(withInbox([], { at: "2026-10-21T09:58:00.000Z" }));
  assert.ok(off.includes("見ていません") && !off.includes("提案が"));
  assert.ok(ib(withInbox([])).includes("見ていません"), "印なし");
});

test("受信箱の引き出し（開いている）: 対象の選択・書き方の例・入力（下書きを保つ）・送信。見ていないときは /project-lens:watch を案内", () => {
  const html = ib(withInbox([]), { open: true, text: "AA-0003 が 5 日遅れた", projectId: "AB" });
  assert.ok(html.includes("data-ib-send") && html.includes("data-ib-text") && html.includes(">AA-0003 が 5 日遅れた</textarea>"));
  assert.ok(/<select[^>]*data-ib-project/.test(html) && html.includes('<option value="">すべて</option>') && /<option value="AB" selected>/.test(html));
  for (const k of ["due", "add"]) assert.ok(html.includes(`data-ib-example="${k}"`), k);
  assert.ok(html.includes("/project-lens:watch"));
  assert.ok(!ib(withInbox([], { at: "2026-10-21T10:00:50.000Z" }), { open: true }).includes("/project-lens:watch"), "見ているときは案内しない");
  assert.ok(html.includes("まだ依頼はありません"));
});

test("受信箱の引き出し: 対象の選択に、完了したプロジェクトを出さない", () => {
  const d = withInbox([]);
  d.projects.find((p) => p.id === "AA").status = "完了";
  d.projects.find((p) => p.id === "AB").status = "完了";
  const html = ib(d, { open: true });
  const sel = html.match(/<select[^>]*data-ib-project[\s\S]*?<\/select>/)[0];
  assert.ok(!sel.includes('value="AA"') && !sel.includes('value="AB"'));
  assert.ok(sel.includes('<option value="">すべて</option>') && sel.includes('value="AC"'));
});

test("受信箱の履歴: 新しい順に、状態（送信済み・処理中・聞き返し・提案・反映済み・却下・失敗）を出す", () => {
  const reqs = [reqOf("R1", "applied", { result: { at: T0, by: "html", summary: "期限 1 件を反映しました" } }), reqOf("R2", "rejected"), reqOf("R3", "pending"), reqOf("R4", "working"), reqOf("R5", "question", { thread: [{ role: "user", at: T0, text: "依頼 R5" }, { role: "claude", at: T0, text: "どのプロジェクトですか" }] }), reqOf("R6", "proposed", { proposal: PROPOSAL }), reqOf("R7", "failed", { thread: [{ role: "user", at: T0, text: "依頼 R7" }, { role: "claude", at: T0, text: "提案のあとにデータが変わりました" }] })];
  const html = ib(withInbox(reqs), { open: true });
  const order = [...html.matchAll(/data-ib-req="(R\d)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["R7", "R6", "R5", "R4", "R3", "R2", "R1"]);
  for (const w of ["反映済み", "却下", "送信済み", "処理中", "聞き返しがあります", "提案があります", "失敗", "期限 1 件を反映しました"]) assert.ok(html.includes(w), w);
});

test("提案のカード: 期限・登録の表、警告、理由・原因の入力、承認・修正の依頼・却下", () => {
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: PROPOSAL })]), { open: true, reasons: { R1: "手で直した理由" }, causes: { R1: "社内" } });
  assert.ok(html.includes("疎通確認テスト") && html.includes("構築") && html.includes("検証環境") && html.includes("2026-12-10") || html.includes("12/10"));
  assert.ok(html.includes("AA-0003") && html.includes("機器の発注（ベンダーX）") && html.includes("10/16") && html.includes("11/30") && html.includes("指定（+45日）"));
  assert.ok(html.includes("2027-04-10"), "警告");
  assert.ok(html.includes('data-ib-reason="R1"') && html.includes('value="手で直した理由"'));
  assert.ok(/<option selected>社内<\/option>/.test(html) || /<option[^>]*selected[^>]*>社内</.test(html));
  for (const a of ['data-ib-approve="R1"', 'data-ib-reply="R1"', 'data-ib-replysend="R1"', 'data-ib-reject="R1"']) assert.ok(html.includes(a), a);
  const dflt = ib(withInbox([reqOf("R1", "proposed", { proposal: PROPOSAL })]), { open: true });
  assert.ok(dflt.includes('value="ベンダーX の納期回答が遅れた"'), "理由の既定は提案の理由");
});

test("聞き返し・失敗: 質問と返信欄、再提案のボタン", () => {
  const q = reqOf("R1", "question", { thread: [{ role: "user", at: T0, text: "依頼" }, { role: "claude", at: T0, text: "どのプロジェクトですか" }] });
  const f = reqOf("R2", "failed", { thread: [{ role: "user", at: T0, text: "依頼" }, { role: "claude", at: T0, text: "提案のあとにデータが変わりました" }] });
  const html = ib(withInbox([q, f]), { open: true, replies: { R1: "AA です" } });
  assert.ok(html.includes("どのプロジェクトですか") && html.includes('data-ib-reply="R1"') && html.includes('value="AA です"') && html.includes('data-ib-replysend="R1"'));
  assert.ok(html.includes("提案のあとにデータが変わりました") && html.includes('data-ib-retry="R2"') && html.includes("もう一度提案してもらう"));
  assert.ok(!html.includes('data-ib-approve'));
});

test("受信箱: 直接保存に対応しない環境では、理由を出して、開閉・入力・送信を出さない", () => {
  const html = ib(withInbox([]), { open: true, canWrite: false });
  assert.ok(html.includes("ファイルへの直接保存が必要です"));
  assert.ok(!html.includes("data-ib-toggle") && !html.includes("data-ib-send") && !html.includes("data-ib-text"));
});

test("受信箱: 依頼・質問・提案の文字は escape される。inbox が無いデータでも落ちない", () => {
  const evil = '<img src=x onerror=1>"&';
  const p = { ...PROPOSAL, summary: evil, warnings: [evil], sections: [{ kind: "add", rows: [{ ref: "t", title: evil, projectId: "AA", group: evil, subgroup: null, due: "2026-12-10", start: null, predecessors: [] }] }] };
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: p, thread: [{ role: "user", at: T0, text: evil }, { role: "claude", at: T0, text: evil }] })]), { open: true, text: evil });
  assert.ok(!html.includes("<img src=x") && html.includes("&lt;img src=x"));
  assert.doesNotThrow(() => ib(load(), { open: true }));
  assert.doesNotThrow(() => ib(load()));
});

test("受信箱の提案カード: 登録の行に 1 始まりの行番号（data-row）が出る", () => {
  const rows = [
    { ref: "t1", title: "機器の発注", projectId: "AA", group: null, subgroup: null, due: "2026-11-03", businessDays: 14, start: "2026-10-21", predecessors: [] },
    { ref: "t2", title: "納品確認", projectId: "AA", group: null, subgroup: null, due: "2026-11-08", businessDays: 5, start: null, predecessors: ["t1"] },
  ];
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: { ...PROPOSAL, sections: [{ kind: "add", rows }] } })]), { open: true });
  assert.ok(html.includes('data-row="1"') && html.includes('data-row="2"') && !html.includes('data-row="3"'));
});

const cardOf = (sections) => ib(withInbox([reqOf("R1", "proposed", { proposal: { ...PROPOSAL, sections } })]), { open: true });

test("受信箱の履歴: 処理待ち・処理中でも、2 件目以降のやりとり（修正の依頼）を出す。依頼文は 1 回だけ", () => {
  for (const status of ["pending", "working"]) {
    const thread = [{ role: "user", at: T0, text: "最初の依頼文" }, { role: "claude", at: T0, text: "提案の要約です" }, { role: "user", at: T0, text: "3 行目を 10 日にして" }];
    const html = ib(withInbox([reqOf("R1", status, { thread })]), { open: true });
    assert.ok(html.includes("3 行目を 10 日にして") && html.includes("提案の要約です"), status);
    assert.equal(count(html, /最初の依頼文/g), 1, status);
  }
});

// ---- 今日のタスク（状態・「実績にする」） ----
const withToday = () => {
  const d = load();
  const T = (id) => d.tasks.find((t) => t.id === id);
  T("AA-0007").sessions.push({ id: "S10", date: TODAY, start: "14:00", end: "15:00", kind: "planned" }); // To Do
  T("AA-0005").sessions.push({ id: "S9", date: TODAY, start: "11:00", end: "12:00", kind: "planned" }); // In Progress（遅い開始の AA-0007 より前）
  const done = d.tasks.find((t) => t.status === "Done");
  done.sessions = [...(done.sessions ?? []), { id: "S11", date: TODAY, start: "09:30", end: "10:00", kind: "actual" }];
  return { d, done };
};
/** 週表示の「選んだ日の予定」（dayPlanHtml。日表示の右の列には、もう無い）の今日の一覧。o は renderSchedule の opts と同じ確認（pendingDone など） */
const dayPlan = (d, o = {}) => dayPlanHtml(d, TODAY, TODAY, { now: NOW, ...o, weekView: true });
/** 選んだ日の予定の、タスクの行を [{ id, html }] で返す */
const items = (html) => [...html.matchAll(/<li[^>]*data-tdrow="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => ({ id: m[1], html: m[2] }));

test("todayTasks・選んだ日の予定の今日のタスク: 今日に枠があるタスクだけを、最初の枠の開始順に出す。Done は薄く、ボタン無しで末尾。枠が無ければ空", () => {
  const { d, done } = withToday();
  assert.deepEqual(todayTasks(d, TODAY).map((r) => r.task.id).sort(), ["AA-0005", "AA-0007", "AB-0002", done.id].sort()); // AB-0002 は、サンプルが持つ今日の枠（登録済みのデモ）
  const html = dayPlan(d);
  assert.deepEqual(items(html).map((x) => x.id), ["AA-0005", "AA-0007", "AB-0002", done.id], "Done は末尾（開始は一番早くても）");
  const [a5, a7, , dn] = items(html);
  assert.ok(a5.html.includes("In Progress") && a5.html.includes("11:00–12:00"), "状態と今日の枠の時間");
  assert.ok(a7.html.includes("14:00–15:00"), "To Do も");
  assert.ok(dn.html.includes("09:30–10:00") && /class="td-row[^"]*closed/.test(html), "Done は薄い");
  const bare = load(); // サンプルの今日の枠（AB-0002 の登録済みのデモ）を外す
  bare.tasks.find((t) => t.id === "AB-0002").sessions = bare.tasks.find((t) => t.id === "AB-0002").sessions.filter((x) => x.date !== TODAY);
  assert.deepEqual(items(dayPlan(bare)), [], "今日の枠が無ければ行は出ない");
  assert.deepEqual(todayTasks(bare, TODAY), []);
});

test("選んだ日の予定では、終わっていない今日の行がドラッグできる（同じタスクをもう 1 つ置ける）。Done には付けない。ガント・リストには付けない", () => {
  const { d, done } = withToday();
  const li = (html, id) => html.match(new RegExp(`<li[^>]*data-(?:today|tdrow)="${id}"[^>]*>`))[0]; // 選んだ日の予定の今日の行は data-tdrow
  const s = dayPlan(d);
  for (const id of ["AA-0005", "AA-0007"]) assert.ok(li(s, id).includes('draggable="true"') && li(s, id).includes(`data-dragtask="${id}"`), id);
  assert.ok(!li(s, done.id).includes("draggable") && !li(s, done.id).includes("data-dragtask"), "Done は付けない");
  const g = renderProjects(d, TODAY, { filter: "all", view: "list", now: NOW });
  assert.ok(!g.includes("data-dragtask"), "リスト・ガントには付けない");
});

test("「実績にする」のボタン（data-session-actual）は付けない（実績はスケジュールで入れる）。選んだ日の予定・リストとも", () => {
  const { d } = withToday();
  d.tasks.find((t) => t.id === "AA-0007").sessions.push({ id: "S13", date: TODAY, start: "08:00", end: "09:00", kind: "planned" }, { id: "S14", date: TODAY, start: "16:00", end: "17:00", kind: "actual" });
  const side = dayPlan(d);
  assert.ok(side.includes("08:00–09:00") && !side.includes("data-session-actual") && !side.includes("実績にする"), side);
  const list = renderProjects(d, TODAY, { filter: "all", view: "list", now: NOW });
  assert.ok(!list.includes("data-session-actual") && !list.includes("実績にする"));
});

test("選んだ日の予定の今日の行: 過ぎた予定の枠は、重なる実績があれば「予定」の札（未確認にしない）", () => {
  const { d } = withToday();
  d.tasks.find((t) => t.id === "AA-0007").sessions.push({ id: "S13", date: TODAY, start: "08:00", end: "09:00", kind: "planned" });
  d.tasks.find((t) => t.id === "AA-0004").sessions = [{ id: "S15", date: TODAY, start: "08:00", end: "09:00", kind: "actual" }];
  const row = items(dayPlan(d)).find((x) => x.id === "AA-0007").html;
  assert.ok(row.includes('<span class="ktag plan">予定</span>08:00–09:00'), row);
});

test("選んだ日の予定の今日の行: 枠の時間の前に、予定・実績・未確認（過ぎた予定）の札を付ける（文字で出す。色はカレンダーの凡例と同じ class）", () => {
  const { d, done } = withToday();
  d.tasks.find((t) => t.id === "AA-0007").sessions.push({ id: "S13", date: TODAY, start: "08:00", end: "09:00", kind: "planned" }, { id: "S14", date: TODAY, start: "15:30", end: "16:00", kind: "actual" });
  const html = dayPlan(d);
  const row = items(html).find((x) => x.id === "AA-0007").html;
  assert.ok(row.includes('<span class="ktag unconf">未確認</span>08:00–09:00'), row);
  assert.ok(row.includes('<span class="ktag plan">予定</span>14:00–15:00'), row);
  assert.ok(row.includes('<span class="ktag act">実績</span>15:30–16:00'), row);
  assert.ok(items(html).find((x) => x.id === done.id).html.includes('<span class="ktag act">実績</span>09:30–10:00'));
});

test("選んだ日の予定の今日の行: 複数の枠は時間を並べる。pendingDone の行にだけ確認（data-doneok / data-doneno）を出す", () => {
  const { d } = withToday();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S12", date: TODAY, start: "16:00", end: "17:00", kind: "planned" });
  const html = dayPlan(d, { pendingDone: { id: "AA-0005", status: "Done", n: 1, future: ["S3"] } });
  assert.ok(items(html)[0].html.includes("11:00–12:00") && items(html)[0].html.includes("16:00–17:00"));
  assert.ok(items(html)[0].html.includes('data-doneok="AA-0005"') && items(html)[0].html.includes("未来の予定の枠 1 件"));
  assert.equal(count(html, /data-doneok=/g), 1);
});

test("renderSchedule: 来週を表示すると、右の列に週の見出しの行が出る。今週では出ない。リストには出ない", () => {
  const d = load();
  const next = sched(d, { view: "week", date: addDays(TODAY, 7) });
  assert.ok(next.includes("10/26〜11/1 の週") && next.includes(">この週のタスク候補</h2>"), next);
  assert.ok(!sched(d, { view: "week", date: TODAY }).includes("の週</p>"), "今週");
  assert.ok(!sched(d, { view: "day", date: TODAY }).includes("の週</p>"), "日表示でも、その日を含む週が今週なら出ない");
  assert.ok(!sched(d, { view: "day", date: addDays(TODAY, 7) }).includes("data-tdweek"), "日表示の右の領域に、候補の週の移動は無い");
  assert.ok(!renderProjects(d, TODAY, { filter: "all", view: "list" }).includes("の週</p>"));
});

test("今日のタスクは、選んだ日の予定に出る。pendingDone の確認は行に 1 つ。リストには右パネルが無く、確認は行に出る", () => {
  const { d } = withToday();
  const pd = { id: "AA-0005", status: "Done", n: 1, future: ["S3"] };
  const html = dayPlan(d, { pendingDone: pd });
  assert.ok(/data-tdrow="AA-0005"/.test(html));
  assert.equal(count(html, /data-doneok=/g), 1);
  // リストには右パネルが無い。今日のタスクのタスクでも、確認は行に 1 つ出る
  assert.equal(count(renderProjects(d, TODAY, { filter: "all", view: "list", pendingDone: pd }), /data-doneok="AA-0005"/g), 1);
  // 今日のタスクに居ないタスク（リストの select から押した）の確認も、リストの行に出る
  const other = renderProjects(d, TODAY, { filter: "all", view: "list", pendingDone: { id: "AA-0001", status: "Done", n: 1, future: ["S3"] } });
  assert.equal(count(other, /data-doneok="AA-0001"/g), 1);
});

test("renderSchedule: 作業枠のブロックに着手・完了ボタンは無く、日表示では状態の札（押せない）が出る。カレンダー上部の確認（doneAsk）は無い", () => {
  const { d } = withToday();
  const day = sched(d);
  const blocks = [...day.matchAll(/<div class="blk task[\s\S]*?<\/div>/g)].map((m) => m[0]);
  assert.ok(blocks.length >= 2 && blocks.every((b) => !b.includes("data-setstatus")));
  assert.ok(blocks.some((b) => b.includes('<span class="pill ok">In Progress</span>')) && blocks.some((b) => b.includes('<span class="pill off">To Do</span>')) && blocks.some((b) => b.includes('<span class="pill done">✓ Done</span>')), "各ブロックに状態の札");
  assert.ok(!renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW }).includes("data-setstatus"));
});

// ---- 設定タブ: 基本の設定と規則の並べ替え ----
const setTag = (html, name) => (html.match(new RegExp(`<input[^>]*data-set="${name}"[^>]*>`)) ?? [""])[0];

test("設定タブ: 基本の設定の入力。settings が無ければ既定値、あればその値。会議の件名の既定は、画面では変えない", () => {
  const none = load();
  delete none.settings;
  const html = setv(none);
  assert.ok(!html.includes("workday-") && !html.includes("勤務時間"), "勤務時間の行は無い");
  assert.ok(setTag(html, "waitingLongDays").includes('value="7"'));
  assert.ok(setTag(html, "label-group").includes('value="大項目"') && setTag(html, "label-subgroup").includes('value="中項目"'));
  const set = load();
  set.settings = { waitingLongDays: 3, labels: { group: "フェーズ" } };
  const h2 = setv(set);
  assert.ok(setTag(h2, "waitingLongDays").includes('value="3"') && setTag(h2, "label-group").includes('value="フェーズ"') && setTag(h2, "label-subgroup").includes('value="中項目"'));
});

test("設定タブ: 古いファイルに残った workday は無視する（行も注意も出さない）。不正な待ち長期化は既定値と注意", () => {
  const d = load();
  d.settings = { ...d.settings, workday: { start: "9:00", end: "18:00" }, waitingLongDays: "7" };
  const html = setv(d);
  assert.ok(!html.includes("workday"));
  assert.ok(setTag(html, "waitingLongDays").includes('value="7"'));
  assert.ok(html.includes("settings.waitingLongDays:"));
});

test("設定タブ: 規則の↑↓。先頭の↑と末尾の↓は無効", () => {
  const d = load();
  d.settings = { ...d.settings, projectRules: [{ keyword: "r1", projectId: "AA" }, { keyword: "r2", projectId: "AB" }, { keyword: "r3", projectId: "AA" }] };
  const html = setv(d);
  const btn = (kw, delta) => html.match(new RegExp(`<button[^>]*data-rmove="${kw}\\|${delta}"[^>]*>`))?.[0] ?? "";
  assert.ok(btn("r1", -1).includes("disabled") && btn("r3", 1).includes("disabled"));
  for (const [kw, delta] of [["r1", 1], ["r2", -1], ["r2", 1], ["r3", -1]]) assert.ok(btn(kw, delta) && !btn(kw, delta).includes("disabled"), `${kw}|${delta}`);
});

const NHOL = { fetchedAt: "2026-10-25", source: "u", dates: [{ date: "2026-01-01", name: "元日" }, { date: "2026-11-03", name: "文化の日" }, { date: "2026-11-23", name: "勤労感謝の日" }] };
const withSet = (o) => { const d = load(); d.settings = { ...d.settings, ...o }; return d; };

test("設定: 「日本の祝日」の節。未取得は案内、取得済みは取得日・件数・範囲と、今日以降の祝日だけ（読み取り専用）", () => {
  const none = setv(load());
  assert.ok(none.includes("日本の祝日") && none.includes("まだ取得していません") && none.includes("自動で更新") && !none.includes("/project-lens:holidays"));
  const html = setv(withSet({ nationalHolidays: NHOL }));
  assert.ok(html.includes("2026-10-25") && html.includes("3 件") && html.includes("2026-01-01") && html.includes("2026-11-23"), "取得日・件数・範囲");
  assert.ok(html.includes("文化の日") && html.includes("勤労感謝の日"));
  assert.ok(!html.includes("元日"), "今日（10/20）より前は一覧に出さない");
});

test("設定: 「休み（手動）」の節。開始日・終了日・区分・メモの入力、登録済みを昇順で区分とメモつきに出し、区分の変更と削除ができる", () => {
  const html = setv(withSet({ holidays: [{ date: "2026-11-23", kind: "祝日" }, { date: "2026-10-26", kind: "有給", note: "通院" }] }));
  assert.ok(html.includes("休み（手動）"));
  for (const a of ["data-hnew", "data-hto", "data-hkind", "data-hnote", "data-hadd"]) assert.ok(html.includes(a), a);
  assert.deepEqual([...html.matchAll(/<option[^>]*>(祝日|有給|その他)<[/]option>/g)].slice(0, 3).map((m) => m[1]), ["祝日", "有給", "その他"], "追加の区分の選択肢");
  const i = html.indexOf('data-hdel="2026-10-26"'), j = html.indexOf('data-hdel="2026-11-23"');
  assert.ok(i > 0 && j > i, "昇順");
  assert.match(html, /<select[^>]*data-hrowkind="2026-10-26"[^>]*>[^]*?<option selected>有給<[/]option>/);
  assert.ok(html.includes("通院"));
  assert.ok(setv(load()).includes("休みは登録されていません"));
});

test("設定: 「営業日として扱う日」の節。入力と一覧（昇順・削除）と説明", () => {
  const html = setv(withSet({ workdays: [{ date: "2026-11-28", note: "休日出勤" }, { date: "2026-10-31" }] }));
  assert.ok(html.includes("営業日として扱う日") && html.includes("営業日として数えます"));
  for (const a of ["data-wnew", "data-wnote", "data-wadd"]) assert.ok(html.includes(a), a);
  assert.ok(html.indexOf('data-wdel="2026-10-31"') > 0 && html.indexOf('data-wdel="2026-10-31"') < html.indexOf('data-wdel="2026-11-28"'));
  assert.ok(html.includes("休日出勤"));
});

test("設定: 休み・営業日・日本の祝日の値が壊れていても描画でき、注意が出る（前版の文字列の配列を含む）", () => {
  for (const o of [{ holidays: "x" }, { holidays: ["2026-10-26"] }, { holidays: [null, { date: 5 }] }, { workdays: [null] }, { workdays: "x" }, { nationalHolidays: 5 }, { nationalHolidays: { dates: "x" } }, { nationalHolidays: { fetchedAt: "2026-10-25", dates: [null] } }]) {
    const d = withSet(o);
    let html;
    assert.doesNotThrow(() => { html = setv(d); }, JSON.stringify(o));
    assert.ok(html.includes(`settings.${Object.keys(o)[0]}:`), JSON.stringify(o));
  }
});

test("renderSchedule(week): 枠・会議のブロックの時刻は開始–終了（10:00-11:00 形式）", () => {
  const { d } = withToday();
  const html = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  assert.ok(html.includes('<span class="tm">11:00-12:00</span>') || html.includes('<span class="tm">11:00-12:00 '), "枠");
  assert.ok(/<span class="tm">\d\d:\d\d-\d\d:\d\d/.test(html.slice(html.indexOf("data-mtg="))), "会議");
});

test("受信箱の提案カード: 登録の表に「営業日」の列（無い行は —）。「修正を依頼する」は暖色のクラス（承認の primary とは別）", () => {
  const rows = [
    { ref: "t1", title: "機器の発注", projectId: "AA", group: null, subgroup: null, due: "2026-11-03", businessDays: 14, start: null, predecessors: [] },
    { ref: "t2", title: "納品確認", projectId: "AA", group: null, subgroup: null, due: "2026-11-08", businessDays: null, start: null, predecessors: ["t1"] },
  ];
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: { ...PROPOSAL, sections: [{ kind: "add", rows }] } })]), { open: true });
  assert.ok(html.includes("<th>営業日</th>"));
  const tr = (n) => html.match(new RegExp(`<tr data-row="${n}">[\\s\\S]*?</tr>`))[0];
  assert.ok(tr(1).includes('<td class="mono">14</td>') && tr(2).includes('<td class="mono">—</td>'));
  assert.match(html, /<button class="btn warm" data-ib-replysend=/);
  assert.match(html, /<button class="btn primary" data-ib-approve=/);
});

test("受信箱の提案カード: 登録の表に「開始」の列（開始日がある行は日付、無い行は —）", () => {
  const rows = [
    { ref: "t1", title: "機器の発注", projectId: "AA", group: null, subgroup: null, due: "2026-11-03", businessDays: null, start: "2026-10-21", predecessors: [] },
    { ref: "t2", title: "納品確認", projectId: "AA", group: null, subgroup: null, due: "2026-11-08", businessDays: null, start: null, predecessors: ["t1"] },
  ];
  const html = cardOf([{ kind: "add", rows }]);
  assert.ok(html.includes("<th>開始</th>"));
  const tr = (n) => html.match(new RegExp(`<tr data-row="${n}">[\\s\\S]*?</tr>`))[0];
  assert.ok(tr(1).includes(`<td class="mono">${fmtMD("2026-10-21")}</td>`));
  assert.ok(!tr(2).includes("<td class=\"mono\">10/21"));
});

test("受信箱の提案カード: 会議の規則だけの提案には、原因・理由の欄を出さない。登録と一緒なら出す", () => {
  const rule = { kind: "rule", rows: [{ keyword: "拠点B 回線", projectId: "AA", reason: "共通", meetings: ["拠点B 回線 進捗会"], meetingCount: 1 }] };
  const only = cardOf([rule]);
  assert.ok(only.includes("会議の規則の追加（1 件）") && only.includes("拠点B 回線 進捗会"));
  assert.ok(!only.includes("data-ib-cause") && !only.includes("data-ib-reason") && only.includes("data-ib-approve"));
  const row = { ref: "t1", title: "x", projectId: "AA", group: null, subgroup: null, due: "2026-11-03", businessDays: null, start: null, predecessors: [] };
  assert.ok(cardOf([rule, { kind: "add", rows: [row] }]).includes("data-ib-cause"));
});

test("slotHtml: 枠の時刻はエスケープする", () => {
  assert.ok(!slotHtml({ start: "<b>x</b>", end: "10:00", kind: "planned" }, NOW, []).includes("<b>x</b>"));
});

test("今日のタスクのパネルは、ヘッダーの日付ラベル用のクラス today を使わない（文字色・大きさが変わるため）", () => {
  const { d } = withToday();
  assert.doesNotMatch(sched(d, { now: NOW }), /class="panel today"/);
});

test("renderSchedule: 休みの日（土日・手動の休み・日本の祝日）は weekend 扱いで、日付の見出しに「—」。営業日の指定の日は休みでない。空き時間の表示はない", () => {
  const d = load();
  d.settings = { ...d.settings, holidays: [{ date: "2026-10-22", kind: "有給" }], workdays: [{ date: "2026-10-24" }] };
  const week = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  const col = (date) => week.match(new RegExp(`<div class="col dz[^"]*" data-date="${date}"`))[0];
  const head = (date) => week.match(new RegExp(`data-day="${date}"[^>]*>[^<]*<small class="mono">([^<]*)</small>`))[1];
  assert.match(col("2026-10-22"), /weekend/); // 手動の休み（木）
  assert.match(col("2026-10-25"), /weekend/); // 日曜
  assert.doesNotMatch(col("2026-10-24"), /weekend/, "営業日の指定の土曜");
  assert.equal(head("2026-10-22"), "—");
  assert.equal(head("2026-10-25"), "—");
  assert.ok(!/data-day="2026-10-24"[^>]*>[^<]*<small/.test(week) && !/data-day="2026-10-21"[^>]*>[^<]*<small/.test(week), "休みでない日は、日付だけ");
  assert.ok(!week.includes("空き"));
  const day = (date) => renderSchedule(d, TODAY, { view: "day", date, now: NOW });
  assert.ok(day("2026-10-22").includes("この日は休みです"), "休みの日の日表示は、休みの案内を出す");
  assert.ok(!day("2026-10-24").includes("この日は休みです"), "営業日の指定の土曜は休みでない");
});

test("renderSchedule: 週表示・日表示とも、空き時間のボタン（data-free・data-freedate）を出さない（突発タスクはヘッダーのボタンから登録する）", () => {
  const d = load();
  for (const view of ["week", "day"]) {
    const html = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW });
    assert.ok(!html.includes("data-free") && !html.includes('class="free"'), view);
    assert.ok(!html.includes("空き時間を押す"), `${view}: 空き時間を押す案内も出さない`);
  }
});

test("受信箱の提案カード: 営業日の列の値もエスケープする（手で書き換えた data.json でも HTML を差し込めない）", () => {
  const rows = [{ ref: "t1", title: "x", projectId: "AA", group: null, subgroup: null, due: "2026-11-03", businessDays: "<img src=x onerror=alert(1)>", start: null, predecessors: [] }];
  const html = ib(withInbox([reqOf("R1", "proposed", { proposal: { ...PROPOSAL, sections: [{ kind: "add", rows }] } })]), { open: true });
  assert.ok(!html.includes("<img src=x"));
});

test("settingsInputValues: 基本の設定の入力に出す値（形が違う・無い項目は既定値）", async () => {
  const { settingsInputValues } = await import("../plugins/project-lens/src/ui/views/settings.js");
  assert.deepEqual(settingsInputValues({}), { waitingLongDays: 7, labelGroup: "大項目", labelSubgroup: "中項目" });
  const s = { settings: { workday: { start: "08:30", end: "17:30" }, waitingLongDays: 3, labels: { group: " フェーズ ", subgroup: "" } } };
  assert.deepEqual(settingsInputValues(s), { waitingLongDays: 3, labelGroup: "フェーズ", labelSubgroup: "中項目" }, "残った workday は使わない");
  for (const bad of [{ waitingLongDays: 0 }, { waitingLongDays: "3" }]) assert.equal(settingsInputValues({ settings: bad }).waitingLongDays, 7, JSON.stringify(bad));
});

test("renderSchedule(day): 休みの日（土日・手動の休み・日本の祝日）の日表示には、置けない旨と指定の方法の注意を出す。営業日の指定の日・平日には出さない", () => {
  const d = load();
  d.settings = { ...d.settings, holidays: [{ date: "2026-10-22", kind: "有給" }], workdays: [{ date: "2026-10-24" }] };
  const day = (date) => renderSchedule(d, TODAY, { view: "day", date, now: NOW });
  for (const off of ["2026-10-22", "2026-10-25"]) {
    const h = day(off);
    assert.ok(h.includes("この日は休みです") && h.includes("営業日として扱う日"), off);
  }
  for (const ok of ["2026-10-21", "2026-10-24"]) assert.ok(!day(ok).includes("この日は休みです"), ok);
});

test("renderSchedule(day): 日本の祝日の日表示にも注意が出る。週表示には出ない", () => {
  const d = load();
  d.settings = { ...d.settings, nationalHolidays: { fetchedAt: "2026-10-20", source: "u", dates: [{ date: "2026-11-03", name: "文化の日" }] } };
  assert.ok(renderSchedule(d, TODAY, { view: "day", date: "2026-11-03", now: NOW }).includes("この日は休みです"));
  assert.ok(!renderSchedule(d, TODAY, { view: "week", date: "2026-11-03", now: NOW }).includes("この日は休みです"));
});

// ---- 営業日の数え方（settings.countWeekendsAndHolidays） ----
test("設定: 「営業日の数え方」は基本の設定の表の先頭の行にあり、土日祝を営業日に数えるスイッチはオフが既定", () => {
  const html = setv(load());
  assert.ok(!html.includes('id="h-count"'), "独立した節は無い");
  assert.ok(html.includes("営業日の数え方"));
  assert.match(html, /<input type="checkbox" data-set="countWeekendsAndHolidays"[^>]*>/);
  assert.doesNotMatch(html.match(/<input type="checkbox" data-set="countWeekendsAndHolidays"[^>]*>/)[0], /checked/);
  assert.ok(html.includes("土日祝を営業日に数える"));
  const basic = html.slice(html.indexOf('id="h-basic"'), html.indexOf('id="h-days"'));
  assert.ok(basic.includes("営業日の数え方") && basic.indexOf("営業日の数え方") < basic.indexOf("待ち長期化の日数"), "基本の設定の中で、先頭の行");
  assert.ok(!html.includes("この一覧は日数計算に使いません"));
  assert.ok(!html.includes("期間内の土日と日本の祝日も除きません"));
});

test("設定: スイッチがオンのとき checked になり、「日本の祝日」と「休み（手動）」の節に説明が出る", () => {
  const d = load();
  d.settings = { ...d.settings, countWeekendsAndHolidays: true };
  const html = setv(d);
  assert.match(html.match(/<input type="checkbox" data-set="countWeekendsAndHolidays"[^>]*>/)[0], /checked/);
  const nat = html.slice(html.indexOf('id="h-nat"'), html.indexOf('id="h-hol"'));
  assert.ok(nat.includes("いまは土日祝を営業日に数える設定なので、この一覧は日数計算に使いません"));
  const hol = html.slice(html.indexOf('id="h-hol"'), html.indexOf('id="h-wrk"'));
  assert.ok(hol.includes("土日祝を営業日に数えるときは、期間内の土日と日本の祝日も除きません"));
});

test("設定: スイッチの値が真偽値でない（\"true\"）ときはオフとして描き、注意を節に出す", () => {
  const d = load();
  d.settings = { ...d.settings, countWeekendsAndHolidays: "true" };
  const html = setv(d);
  assert.doesNotMatch(html.match(/<input type="checkbox" data-set="countWeekendsAndHolidays"[^>]*>/)[0], /checked/);
  const sec = html.slice(html.indexOf('id="h-basic"'), html.indexOf('id="h-days"'));
  assert.ok(sec.includes("settings.countWeekendsAndHolidays"), "注意が基本の設定の営業日の数え方の行に出る");
  assert.ok(!html.includes("この一覧は日数計算に使いません"));
});

test("renderSchedule: 土日祝を営業日に数える設定がオンなら、土日・祝日は休みの日にならない。手動の休みは休みの日のまま", () => {
  const d = load();
  d.settings = { ...d.settings, countWeekendsAndHolidays: true, holidays: [{ date: "2026-10-22", kind: "有給" }] };
  const week = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  const col = (date) => week.match(new RegExp(`<div class="col dz[^"]*" data-date="${date}"`))[0];
  assert.match(col("2026-10-22"), /weekend/, "手動の休み");
  assert.doesNotMatch(col("2026-10-24"), /weekend/, "土曜");
  assert.doesNotMatch(col("2026-10-25"), /weekend/, "日曜");
  const day = (date) => renderSchedule(d, TODAY, { view: "day", date, now: NOW });
  assert.ok(!day("2026-10-25").includes("この日は休みです"), "日曜は休みでない");
  assert.ok(day("2026-10-22").includes("この日は休みです"), "手動の休みの日は休み");
});

test("設定: 「営業日の数え方」の説明は、営業日後の期限とスケジュールの作業枠について書き、日程の移動（暦日で計算）には触れない", () => {
  const html = setv(load());
  const sec = html.slice(html.indexOf("営業日の数え方"), html.indexOf("待ち長期化の日数"));
  assert.ok(sec.includes("営業日後の期限") && sec.includes("スケジュールの作業枠"));
  assert.ok(!sec.includes("日程の移動"));
});

test("renderSchedule(day): 土日祝を営業日に数える設定がオンなら、休みの日の注意は「休み」だけを挙げる（土日・日本の祝日は休みにならない）。オフは今までの文", () => {
  const d = load();
  d.settings = { ...d.settings, holidays: [{ date: "2026-10-22", kind: "有給" }] };
  const day = (data, date) => renderSchedule(data, TODAY, { view: "day", date, now: NOW });
  assert.ok(day(d, "2026-10-22").includes("この日は休みです（土日・日本の祝日・休み）"), "オフ");
  const on = { ...d, settings: { ...d.settings, countWeekendsAndHolidays: true } };
  const h = day(on, "2026-10-22");
  assert.ok(h.includes("この日は休みです（休み）") && h.includes("営業日として扱う日"));
  assert.ok(!h.includes("土日・日本の祝日"));
  assert.ok(!day(on, "2026-10-25").includes("この日は休みです"), "日曜は休みでない");
});

// ---- ガントのバーは、開始日のマスから期限日のマスの右端まで（期限の日を含む） ----
test("renderGantt: タスクのバー・プロジェクト全体のバーの右端は、期限（終了）日のマスの右端。期限の表示はその右に付く", () => {
  const d = load();
  const html = gantt(d, ["AA"]);
  const s0 = /data-s0="([^"]+)"/.exec(html)[1], span = +/data-span="(\d+)"/.exec(html)[1];
  const edge = (date) => ((diffDays(date, s0) + 1) / span) * 100; // その日のマスの右端（%）
  const right = (m) => +m[1] + +m[2];
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} と ${b}`);
  const A5 = d.tasks.find((t) => t.id === "AA-0005"), P = d.projects.find((p) => p.id === "AA");
  const bar = /<i class="gbar[^"]*"[^>]*data-gt="AA-0005"[^>]*style="left:([\d.]+)%;width:([\d.]+)%/.exec(html);
  near(right(bar), edge(A5.due), "タスクのバー");
  const sum = /<i class="gbar gsum"[^>]*style="left:([\d.]+)%;width:([\d.]+)%/.exec(html);
  near(right(sum), edge(P.due), "プロジェクト全体のバー");
  const row = html.split('<div class="g-row">').find((r) => r.includes('data-gt="AA-0005"'));
  near(+/class="g-due mono" style="left:([\d.]+)%/.exec(row)[1], edge(A5.due), "タスクの期限の表示");
  const sumRow = html.split('<div class="g-row g-sumrow">')[1];
  near(+/class="g-due mono" style="left:([\d.]+)%/.exec(sumRow)[1], edge(P.due), "プロジェクト全体の期限の表示");
});

test("renderGantt: 古いデータの important: true でも、ラベルに重要の印（imp-high）は付かず、凡例にも重要は無い（重要は廃止）", () => {
  const d = load();
  d.tasks.find((x) => x.id === "AA-0005").important = true;
  const html = gantt(d, ["AA"]);
  assert.ok(!html.includes("imp-high") && !html.includes("imp-key") && !html.includes("重要"));
});

test("遅れの行: 期限超過・回答予定日の超過の未完了のタスクに、ガントのラベルは late-lab、リストの行は late が付く。遅れの無い行・完了した行には付かない", () => {
  const d = load();
  const set = (id, o) => Object.assign(d.tasks.find((x) => x.id === id), o);
  set("AA-0001", { status: "Done", due: "2026-10-01" }); // 完了は付かない
  set("AA-0002", { status: "To Do", due: "2026-10-10" }); // 期限超過
  set("AA-0003", { status: "Waiting", due: "2026-12-31", waitingOn: { party: "X", since: "2026-10-01", expected: "2026-10-15" } }); // 回答予定日の超過だけ
  set("AA-0004", { status: "To Do", due: "2026-12-31" }); // 遅れなし
  set("AA-0005", { status: "In Progress", due: "2026-10-12" }); // 期限超過
  const g = gantt(d, ["AA"]);
  const label = (id) => /<div class="g-label([^"]*)"/.exec(g.split('<div class="g-row">').find((r) => r.includes(`data-gt="${id}"`)))[1];
  assert.deepEqual(["AA-0001", "AA-0002", "AA-0003", "AA-0004", "AA-0005"].map((id) => label(id).includes("late-lab")), [false, true, true, false, true]);
  const l = renderProjects(d, TODAY, { filter: "AA", view: "list" });
  const cls = (id) => new RegExp(`<tr(?: class="([^"]*)")? data-row="${id}"`).exec(l)?.[1] ?? "";
  assert.deepEqual(["AA-0001", "AA-0002", "AA-0003", "AA-0004", "AA-0005"].map((id) => cls(id).split(" ").includes("late")), [false, true, true, false, true]);
  assert.equal(cls("AA-0005"), "late");
});

test("renderGantt: 開始も前のタスクもない（期限だけの）タスクは点で、期限の日のマスの中央に置く。期限の表示は翌日の左端", () => {
  const d = load();
  const a1 = d.tasks.find((t) => t.id === "AA-0001");
  a1.start = null; a1.predecessors = []; // 期限だけ → 点
  const html = gantt(d, ["AA"]);
  const s0 = /data-s0="([^"]+)"/.exec(html)[1], span = +/data-span="(\d+)"/.exec(html)[1];
  const row = html.split('<div class="g-row">').find((r) => r.includes('data-gt="AA-0001"'));
  const m = /<i class="dot mk[^"]*"[^>]*data-gt="AA-0001"[^>]*style="left:calc\(([\d.]+)% \+ ([\d.]+)%\)/.exec(row);
  assert.ok(m, "点で描かれ、左は『期限の日の左端 + 半マス』");
  assert.ok(Math.abs(+m[1] + +m[2] - ((diffDays(a1.due, s0) + 0.5) / span) * 100) < 0.01, `マスの中央: ${m[1]} + ${m[2]}`);
  const left = +/class="g-due mono" style="left:([\d.]+)%/.exec(row)[1];
  assert.ok(Math.abs(left - ((diffDays(a1.due, s0) + 1) / span) * 100) < 0.01, `期限の表示は翌日の左端: ${left}`);
});

test("renderGantt: 開始が期限と同じ日のタスクと、前のタスクの期限が期限と同じ日のタスクは、1 日分の棒（両端のつまみつき）で、点にしない", () => {
  const d = load();
  const a1 = d.tasks.find((t) => t.id === "AA-0001");
  a1.start = a1.due; a1.predecessors = [];
  const a2 = d.tasks.find((t) => t.id === "AA-0002");
  for (const t of [a1, a2]) Object.assign(t, { status: "In Progress", doneAt: null }); // Done のバーには、つまみを付けない
  a2.start = null; a2.predecessors = ["AA-0001"]; a2.due = a1.due;
  const html = gantt(d, ["AA"]);
  const span = +/data-span="(\d+)"/.exec(html)[1];
  for (const id of ["AA-0001", "AA-0002"]) {
    const row = html.split('<div class="g-row">').find((r) => r.includes(`data-gt="${id}"`));
    assert.doesNotMatch(row, /class="dot mk/, `${id}: 点にしない`);
    const m = /<i class="gbar[^"]*"[^>]*data-gt="[^"]*"[^>]*style="left:[\d.]+%;width:([\d.]+)%/.exec(row);
    assert.ok(m && Math.abs(+m[1] - (1 / span) * 100) < 0.01, `${id}: 幅は 1 日分`);
    assert.match(row, /data-gh="l"[\s\S]*data-gh="r"/, `${id}: 両端のつまみ`);
  }
});

test("renderGantt: 先行タスクのあるバーに data-pre（空白区切り）が付く。先行のないバーには付かない", () => {
  const d = load();
  const html = gantt(d, ["AA"]);
  assert.match(html, /data-gt="AA-0006"[^>]*data-pre="AA-0004 AA-0005"/);
  assert.match(html, /data-gt="AA-0002"[^>]*data-pre="AA-0001"/);
  assert.doesNotMatch(html, /data-gt="AA-0001"[^>]*data-pre=/);
});

test("ibExamples: 依頼の例は、対象のプロジェクトの終わっていないタスクの ID で埋める。別のプロジェクトの ID を混ぜない", () => {
  const data = { tasks: [
    { id: "AA-0001", projectId: "AA", status: "Done" }, { id: "AA-0002", projectId: "AA", status: "To Do" }, { id: "AA-0003", projectId: "AA", status: "Doing" },
    { id: "AB-0001", projectId: "AB", status: "To Do" },
  ] };
  const ex = ibExamples(data, "AA", "2026-11-01");
  assert.equal(ex.due, "AA-0002 が 5 日遅れた（原因: ベンダー）。");
  assert.match(ex.add, /結合テスト 2026-11-15 .*前のタスク AA-0002$/, "期限の例は今日の 14 日後");
  assert.match(ibExamples(data, "", "2026-11-01").due, /^AA-0002 /, "対象が空なら、先頭のタスクのプロジェクト");
  assert.match(ibExamples(data, "AB", "2026-11-01").due, /^AB-0001 /);
  assert.ok(!Object.values(ex).some((s) => /[<>]/.test(s)), "<…> の穴埋めを残さない");
  assert.match(ibExamples({ tasks: [] }, "", "2026-11-01").due, /^AA-0001 /);
});

test("ibExamples: 対象が「すべて」のとき、完了したプロジェクトのタスクの ID を使わない（依頼が「完了しているので…」で失敗するため）", () => {
  const data = {
    projects: [{ id: "AA", name: "A", status: "完了" }, { id: "AB", name: "B" }],
    tasks: [
      { id: "AA-0001", projectId: "AA", status: "To Do" },
      { id: "AB-0001", projectId: "AB", status: "Done" }, { id: "AB-0002", projectId: "AB", status: "To Do" },
    ],
  };
  assert.match(ibExamples(data, "", "2026-11-01").due, /^AB-0002 /, "完了した AA を飛ばし、開いている AB の終わっていないタスク");
  assert.match(ibExamples(data, "", "2026-11-01").add, /前のタスク AB-0002$/);
  assert.match(ibExamples({ projects: data.projects, tasks: [data.tasks[0]] }, "", "2026-11-01").due, /^AA-0001 /, "開いているプロジェクトが無いときは、先頭のタスク（今までどおり）");
});

test("renderTaskPop: 件名・メモ・ID はエスケープされ、窓には編集の入力と「リストで開く」「削除」が出る", () => {
  const d = load();
  const t = d.tasks.find((x) => x.id === "AA-0004"); t.title = '"><img src=x onerror=1>'; t.memo = "<script>x</script>";
  const html = renderTaskPop(d, { id: "AA-0004", x: 10.4, y: 20.6 }, "<select>状態</select>");
  assert.ok(!html.includes("<img src=x") && !html.includes("<script>x"));
  for (const k of ["title", "start", "due", "memo"]) assert.ok(html.includes(`data-f="${k}" data-id="AA-0004"`), k);
  d.tasks.find((x) => x.id === "AA-0004").important = true;
  const old = renderTaskPop(d, { id: "AA-0004", x: 0, y: 0 }, "");
  assert.ok(!old.includes('data-f="important"') && !old.includes("重要"), "重要の欄は無い（古いデータの important: true でも）");
  assert.ok(old.includes('data-f="repeat" data-id="AA-0004"'), "繰り返しの欄は残る");
  assert.ok(html.includes('data-goto="AA-0004"') && html.includes('data-del="AA-0004"') && html.includes("data-addpre=\"AA-0004\"") || html.includes('data-rmpre="AA-0004|AA-0003"'));
  assert.ok(html.includes("left:10px;top:21px") && html.includes("<select>状態</select>"));
  assert.equal(renderTaskPop(d, { id: "ZZ", x: 0, y: 0 }, ""), "");
});

test("assignLevels: 前のラベルと重なるなら、重ならない最初の段へ置く。段は必要な数だけ増える", () => {
  // x = ラベルの左端、w = 幅
  const lv = assignLevels([{ x: 0, w: 100 }, { x: 10, w: 100 }, { x: 20, w: 100 }, { x: 105, w: 50 }, { x: 300, w: 50 }]);
  assert.deepEqual(lv, [0, 1, 2, 0, 0]); // 4 つ目は、1 つ目の端(100)を過ぎているので 0 段目へ戻る
  assert.deepEqual(assignLevels([]), []);
  assert.deepEqual(assignLevels([{ x: 0, w: 50 }, { x: 50, w: 50 }]), [0, 0], "端が接するだけなら重ならない");
});

test("renderGantt: 近い日付のマイルストーン 3 件は、1 段ごとに 18px ずらして置き、行の高さを段数に合わせて広げる。離れていれば 1 段で 44px", () => {
  const d = load();
  d.projects[0].milestones = [{ name: "あ", date: "2026-08-31" }, { name: "い", date: "2026-09-01" }, { name: "う", date: "2026-09-02" }];
  const html = gantt(d, ["AA"]);
  assert.deepEqual([...html.matchAll(/class="ms"[^>]*top:(\d+)px/g)].map((m) => +m[1]), [6, 24, 42]);
  assert.deepEqual([...html.matchAll(/class="ms-l"[^>]*top:(\d+)px/g)].map((m) => +m[1]), [2, 20, 38]);
  assert.match(html, /g-msrow[^]*?width:var\(--lanew\);height:62px/); // 3 段 × 18 + 8
  d.projects[0].milestones = [{ name: "あ", date: "2026-08-31" }, { name: "い", date: "2027-02-20" }];
  assert.match(gantt(d, ["AA"]), /g-msrow[^]*?height:44px/);
});

test("layoutMilestones: 実測のラベル幅で段を決め直し、各要素の top と行の高さを書く。幅 0（隠れている）の行・マイルストーンの無い本体は触らない", () => {
  const el = (offsetLeft, offsetWidth) => ({ offsetLeft, offsetWidth, style: {} });
  const lane = (marks, labels, offsetWidth = 500) => ({ offsetWidth, style: {}, querySelectorAll: (s) => (s === ".ms" ? marks : labels) });
  const body = (l) => ({ querySelector: () => l });
  const marks = [el(0, 9), el(0, 9), el(0, 9)];
  const labels = [el(0, 100), el(50, 100), el(300, 100)];
  const shown = lane(marks, labels);
  const hidden = lane([el(0, 9), el(0, 9)], [el(0, 0), el(0, 0)], 0);
  layoutMilestones([body(shown), body(hidden), body(null)]);
  assert.deepEqual(marks.map((m) => m.style.top), ["6px", "24px", "6px"]);
  assert.deepEqual(labels.map((l) => l.style.top), ["2px", "20px", "2px"]);
  assert.equal(shown.style.height, "44px"); // 2 段 × 18 + 8 = 44
  assert.equal(hidden.style.height, undefined);
});

test("ガント: マイルストーンが 0 件のプロジェクトにも、マイルストーンの行と「＋ マイルストーン」を出す。プロジェクトなしには出さない", () => {
  const d = load();
  d.projects[0].milestones = [];
  const html = gantt(d, ["AA"]);
  assert.match(html, /g-msrow[^]*?data-msgopen="AA"[^>]*>＋ マイルストーン</);
  assert.match(html, /g-msrow[^]*?width:var\(--lanew\);height:44px/);
  assert.ok(!html.includes("data-msadd-name") && !html.includes("data-msgok"), "閉じているときは入力欄を出さない");
  assert.ok(!gantt(d, [null]).includes("g-msrow"));
});

test("ガント: msAdd を開いているプロジェクトだけ、行の見出し側（.g-label）に名前の欄・日付の欄（初期値はプロジェクトの期限）・追加・やめるを出す", () => {
  const d = load();
  const due = d.projects[0].due;
  const html = gantt(d, ["AA"], { msAdd: { pid: "AA" } });
  const row = html.slice(html.indexOf("g-msrow"));
  const label = row.slice(0, row.indexOf('<div class="g-lane"'));
  assert.match(label, /<input[^>]*data-msadd-name="AA"[^>]*data-enter="msadd"/);
  assert.match(label, new RegExp(`data-msadd-date="AA"[^>]*data-enter="msadd"[^>]*value="${due}"`));
  assert.ok(label.includes('data-msgok="AA"') && label.includes("data-msgno") && !label.includes("data-msgopen"));
  assert.ok(!row.slice(label.length).split("g-sumrow")[0].includes("data-msadd-name"), "入力欄は .g-lane の中に置かない");
  assert.ok(!gantt(d, ["AA"], { msAdd: { pid: "XX" } }).includes("data-msadd-name"));
});

// ---- 設定タブ: 節の折りたたみ ----
const FOLD_IDS = ["basic", "days", "nat", "hol", "wrk", "rules", "cal", "wbs"];
const foldTag = (html, id) => (html.match(new RegExp(`<details[^>]*data-fold="${id}"[^>]*>`)) ?? [""])[0];

test("設定: 8 つの節（基本の設定・休みと営業日・日本の祝日・休み（手動）・営業日として扱う日・キーワード規則・予定表の取り込み・WBS の取り込み記録）が details で、既定はすべて開く", () => {
  const html = setv(load());
  for (const id of FOLD_IDS) assert.match(foldTag(html, id), /<details[^>]* open[ >]/, id);
  assert.equal([...html.matchAll(/<details /g)].length, 8);
  assert.equal([...html.matchAll(/<summary/g)].length, 8);
});

test("設定: 「予定表の取り込み」の節。4 項目の入力は、配列をカンマ区切りで出し、無い・形が違う項目は空で出して、形が違う項目には注意を出す。説明に、短い言葉の注意・カンマ区切り・MCP の指定の入口がある", () => {
  const html = setv(withSet({ selfEmails: ["a@x", "b@y"], selfNames: ["山田 太郎"], roomKeywords: "x", excludeTitles: ["", "朝会"] }));
  const sec = html.slice(html.indexOf('data-fold="cal"'), html.indexOf('data-fold="wbs"'));
  assert.ok(html.indexOf('data-fold="rules"') < html.indexOf('data-fold="cal"'), "キーワード規則の次");
  assert.match(setTag(sec, "selfEmails"), /value="a@x, b@y"/);
  assert.match(setTag(sec, "selfNames"), /value="山田 太郎"/);
  assert.match(setTag(sec, "roomKeywords"), /value=""/, "文字列は配列でないので空で出す");
  assert.match(setTag(sec, "excludeTitles"), /value=""/);
  for (const k of ["roomKeywords", "excludeTitles"]) assert.ok(sec.includes(`settings.${k}:`), k);
  assert.ok(!sec.includes("settings.selfEmails:"));
  for (const k of ["selfEmails", "selfNames", "roomKeywords", "excludeTitles"]) assert.match(setTag(sec, k), /aria-label="[^"]+"/, k);
  for (const w of ["カンマ", "短い言葉", "/project-lens:mcp", "個人ファイル"]) assert.ok(sec.includes(w), w);
  const none = setv(load());
  assert.match(setTag(none, "selfEmails"), /value=""/);
});

test("設定: 日本の祝日・休み（手動）・営業日として扱う日は、「休みと営業日」の節の中にある。ほかの節の中には入れ子にならない", () => {
  const html = setv(load());
  const days = html.slice(html.indexOf('data-fold="days"'), html.indexOf('data-fold="rules"'));
  for (const id of ["nat", "hol", "wrk"]) assert.ok(days.includes(`data-fold="${id}"`), id);
  assert.ok(html.indexOf('data-fold="basic"') < html.indexOf('data-fold="days"'));
  assert.ok(!html.slice(html.indexOf('data-fold="basic"'), html.indexOf('data-fold="days"')).includes('data-fold="nat"'));
});

test("設定: opts.closed の節だけ open が付かない。親を閉じても、子の開閉は変えない", () => {
  const html = setv(load(), { closed: ["hol", "rules"] });
  for (const id of ["hol", "rules"]) assert.doesNotMatch(foldTag(html, id), / open/, id);
  for (const id of ["basic", "days", "nat", "wrk", "wbs"]) assert.match(foldTag(html, id), / open[ >]/, id);
  assert.match(foldTag(setv(load(), { closed: ["days"] }), "hol"), / open[ >]/);
});

test("設定: 節を閉じても、中の入力と注意は描く（閉じるのは表示だけ）", () => {
  const d = load();
  d.settings = { ...d.settings, waitingLongDays: "7" };
  const html = setv(d, { closed: FOLD_IDS });
  assert.ok(setTag(html, "waitingLongDays") && html.includes("settings.waitingLongDays:"));
  assert.match(html, /<input type="checkbox" data-set="countWeekendsAndHolidays"/);
});

test("設定: 折りたたむ節は、見出しで名前を付ける（aria-labelledby が見出しの id を指す）", () => {
  const html = setv(load());
  for (const id of FOLD_IDS) {
    assert.match(foldTag(html, id), new RegExp(`aria-labelledby="h-${id}"`), id);
    assert.ok(html.includes(`id="h-${id}"`), id);
  }
});

test("設定: 閉じている節の見出しに、中の注意の件数を出す。開いている節・注意のない節には出さない", () => {
  const d = load();
  d.settings = { ...d.settings, waitingLongDays: "7", countWeekendsAndHolidays: "true", holidays: "x" };
  const head = (html, id) => html.match(new RegExp(`data-fold="${id}"[^>]*><summary>([^]*?)</summary>`))?.[1] ?? "";
  d.settings.excludeTitles = "x";
  const closed = setv(d, { closed: FOLD_IDS });
  assert.match(head(closed, "cal"), /注意 1 件/);
  assert.match(head(closed, "basic"), /注意 2 件/, "営業日の数え方と待ち長期化の日数");
  assert.match(head(closed, "hol"), /注意 1 件/);
  assert.match(head(closed, "days"), /注意 1 件/, "閉じた親の見出しには、子の注意を数える");
  for (const id of ["nat", "wrk", "rules", "wbs"]) assert.doesNotMatch(head(closed, id), /注意/, id);
  const open = setv(d);
  for (const id of FOLD_IDS) assert.doesNotMatch(head(open, id), /注意/, id);
  assert.doesNotMatch(head(setv(load(), { closed: FOLD_IDS }), "basic"), /注意/, "注意が無ければ出さない");
});

test("設定: 規則のエラー（ruleError）も、閉じた「キーワード規則」の見出しに 1 件として出す", () => {
  const head = (html) => html.match(/data-fold="rules"[^>]*><summary>([^]*?)<\/summary>/)[1];
  assert.match(head(setv(load(), { closed: ["rules"], ruleError: "同じキーワードがあります" })), /注意 1 件/);
  assert.doesNotMatch(head(setv(load(), { closed: ["rules"] })), /注意/);
});

test("タスクの並べ替え: 編集画面のリストとガントに「⠿」ハンドル（data-mvh）と、見出し・行の落とし先（data-mvgrp・data-mvrow）が出る", () => {
  const d = load();
  const list = renderProjects(d, TODAY, { filter: "AA", view: "list" });
  const edit = gantt(d, ["AA"]);
  const proj = d.tasks.filter((t) => t.projectId === "AA");
  for (const [name, html] of [["リスト", list], ["ガント", edit]]) {
    assert.equal(count(html, /data-mvh="/g), proj.length, `${name}: タスクごとに 1 つのハンドル（Done・Cancelled も並べ替えられる）`);
    assert.equal(count(html, /data-mvrow="/g), proj.length, `${name}: 行の落とし先`);
    assert.ok(count(html, /data-mvgrp="AA"/g) >= 4, `${name}: セクションの見出し（設計・調達・構築×2 と （なし））`);
  }
  assert.match(list, /data-mvgrp="AA" data-mvg="調達" data-mvsg="機器選定"/);
});

test("renderProjects（リスト）: 名前と状態は .pstick にあり、開始・期限・進捗は .phead に残る。入力欄の data-pf は変わらない", () => {
  const cases = { タスクあり: load(), タスク0件: (() => { const d = load(); d.tasks = []; return d; })() };
  for (const [name, d] of Object.entries(cases)) {
    const html = renderProjects(d, TODAY, { filter: "AA", view: "list" });
    const stick = html.slice(html.indexOf('<div class="pstick">'), html.indexOf('<div class="phead">'));
    const head = html.slice(html.indexOf('<div class="phead">'), html.indexOf('<div class="twrap">'));
    assert.ok(html.includes('<div class="pstick">') && html.includes('<div class="tscroll tlist">'), `${name}: 構造がある`);
    assert.equal((stick.match(/data-pf="name"/g) ?? []).length, 1, `${name}: 名前の入力欄は .pstick に 1 つ`);
    assert.equal((stick.match(/data-pf="status"/g) ?? []).length, 1, `${name}: 状態の選択欄は .pstick に 1 つ`);
    assert.ok(!head.includes('data-pf="name"') && !head.includes('data-pf="status"'), `${name}: .phead には名前・状態がない`);
    for (const f of ["start", "due"]) assert.ok(head.includes(`data-pf="${f}"`), `${name}: .phead に ${f}`);
  }
});

test("renderProjects（リスト）: .phead（開始・期限・進捗・注意の印）も .pstick の中にあり、名前・状態の行（.prow）の次に並ぶ。固定する範囲に、プロジェクトの見出し全体が入る", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "list" });
  const start = html.indexOf('<div class="pstick">');
  // .pstick の閉じ（最初の <div の深さが 0 に戻る位置）を探す
  let depth = 0, end = -1;
  for (const m of html.slice(start).matchAll(/<div\b|<\/div>/g)) { depth += m[0] === "</div>" ? -1 : 1; if (depth === 0) { end = start + m.index + m[0].length; break; } }
  const stick = html.slice(start, end);
  assert.ok(end > start, ".pstick の閉じが見つかる");
  assert.ok(stick.startsWith('<div class="pstick"><div class="prow">'), "最初が名前・状態の行（.prow）");
  assert.ok(stick.indexOf('data-pf="name"') < stick.indexOf('<div class="phead">') && stick.indexOf('data-pf="status"') < stick.indexOf('<div class="phead">'), "名前・状態は .phead の前");
  for (const f of ["start", "due"]) assert.ok(stick.includes(`data-pf="${f}"`), `.pstick の中に ${f}`);
  assert.ok(!stick.includes("稼働"), "稼働は出さない");
  assert.ok(html.slice(end).trimStart().startsWith('<div class="twrap"><div class="thstrip" aria-hidden="true"></div><div class="tscroll tlist">'), ".pstick の直後が、列見出しの複製(.thstrip)と表の枠を包む .twrap");
});

test("renderGantt（編集画面）: プロジェクトごとに .pgstick と .gwrap（.gstrip + .gscroll）に分かれ、.pg-head は .pgstick の中にある", () => {
  const html = gantt(load(), ["AA", "AB", "AC"]);
  assert.equal(count(html, /<section class="pg"/g), 3);
  assert.equal(count(html, /<div class="pgstick"><div class="pg-head">/g), 3);
  assert.equal(count(html, /<div class="gwrap"><div class="gstrip" aria-hidden="true"><\/div><div class="gscroll"/g), 3);
  assert.equal(count(html, /class="gscroll"/g), 3);
  const attrs = [...html.matchAll(/class="gscroll" (data-todayfrac="[^"]*" data-s0="[^"]*" data-span="[^"]*")/g)].map((m) => m[1]);
  assert.equal(attrs.length, 3);
  assert.equal(new Set(attrs).size, 1, "全プロジェクトで同じ値（ドラッグが各 .gscroll から読む）");
  for (const sec of html.split('<section class="pg"').slice(1)) {
    assert.equal(count(sec, /class="gbody"/g), 1);
    assert.ok(sec.indexOf('<div class="g-row g-head">') > sec.indexOf('class="gbody"'), "日付軸は .gbody の中");
    assert.ok(sec.indexOf('class="pg-head"') < sec.indexOf('class="gwrap"'), "見出しは枠の外（前）");
  }
});

test("renderProjects: 上の帯は 1 行（チップなし）。プルダウン・検索・状態・完了を表示・並べ替え・追加の順に並ぶ（30 プロジェクトでも同じ形）。見出しの名前の data-filter は残る", () => {
  const d = load();
  for (let i = 0; i < 27; i++) d.projects.push({ ...d.projects[1], id: `Z${i}`, name: `追加 ${i}` });
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    const t0 = html.indexOf('<div class="toolbar ptool">'), tool = html.slice(t0, html.indexOf("</div></div>", t0));
    assert.ok(!html.includes("chips-row"), `${view}: チップの行がない`);
    assert.equal(count(tool, /data-filter="/g), 0, `${view}: 上の帯に、チップの data-filter ボタンがない`);
    const at = ["data-projectpick", "data-tq", "data-tstatus", "data-showclosed", "data-projsort", "data-addproject"].map((k) => tool.indexOf(k));
    assert.ok(at.every((n) => n >= 0) && at.every((n, i) => i === 0 || n > at[i - 1]), `${view}: 順 ${at}`);
    assert.equal(count(tool, /class="ptool-row"/g), 1, view);
    assert.ok(html.includes('class="proj-name" data-filter="AA"') || view === "list", `${view}: 見出しのプロジェクト名の data-filter は残る`);
    assert.ok(!html.includes("data-groupfilter"), `${view}: 大項目の絞り込みはない`);
  }
});

test("プルダウンには、完了も含む全プロジェクトが出る（チップはない）", () => {
  const d = load();
  d.projects[1].status = "完了"; // B
  const opts = (html) => [...html.slice(html.indexOf("data-projectpick"), html.indexOf("</select>", html.indexOf("data-projectpick"))).matchAll(/<option value="([^"]+)"( selected)?>/g)].map((m) => [m[1], !!m[2]]);
  for (const view of ["gantt", "list"]) {
    const all = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    assert.deepEqual(opts(all).map((o) => o[0]), ["all", "AA", "AB", "AC", "none"], `${view}: プルダウンには AB も出る`);
    assert.deepEqual(opts(all).filter((o) => o[1]), [["all", true]], `${view}: すべてが選択中`);
    const b = renderProjects(d, TODAY, { filter: "AB", view, window: "m6" });
    assert.deepEqual(opts(b).filter((o) => o[1]), [["AB", true]], `${view}: プルダウンも AB が選択中`);
  }
});

test("renderList: .twrap は表（.tlist）だけを含み、メモ・マイルストーン・履歴は .twrap の外", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "list" });
  const a = html.indexOf('<div class="twrap">');
  assert.ok(a > 0);
  let depth = 0, end = -1;
  for (const m of html.slice(a).matchAll(/<div\b|<\/div>/g)) { depth += m[0] === "</div>" ? -1 : 1; if (depth === 0) { end = a + m.index + 6; break; } }
  const wrap = html.slice(a, end);
  assert.equal(count(wrap, /<table\b/g), 1);
  assert.ok(!wrap.includes("マイルストーン") && !wrap.includes("日程変更の履歴") && !wrap.includes("変更はその場でファイルに保存"), "表の外のものを含まない");
  assert.ok(html.indexOf("マイルストーン", end) > end, "マイルストーンは .twrap の後");
});

// ---- チェックリストの M/N 表示（この週のタスク候補・今日のタスク） ----
const ckTask = (n, done) => ({ checklist: Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, text: `項目${i + 1}`, done: i < done })) });

test("checkMeterHtml: 項目なしは空。あれば割合の幅と M/N。remain で残り件数。全部済みは all", () => {
  assert.equal(checkMeterHtml({}), "");
  assert.equal(checkMeterHtml({ checklist: [] }), "");
  const a = checkMeterHtml(ckTask(5, 2));
  assert.ok(a.includes("width:40%") && a.includes(">2/5<") && a.includes('class="ck-n mono"'));
  assert.ok(checkMeterHtml(ckTask(5, 2), { remain: true }).includes("2/5（残り 3 件）"));
  assert.ok(checkMeterHtml(ckTask(4, 4)).includes('class="ck-n mono all"'));
});

// ---- ガントのチェックリスト表示 ----
const grow = (html, id) => html.split('<div class="g-row">').find((r) => r.includes(`<span class="id">${id}</span>`)) ?? "";

test("renderGantt: チェックリストのあるタスクは、ラベルに線と M/N、バーに割合の塗り。バーの右の期限には数字を出さない", () => {
  const r = grow(gantt(load(), ["AA"]), "AA-0005"); // In Progress・2/4
  assert.ok(r.includes("ck-meter") && count(r, />2\/4</g) === 1, "ラベルに M/N");
  assert.ok(/class="gbar[^"]*\bck\b/.test(r) && r.includes('<u class="gck" style="width:50%"></u>'), "バーの塗り");
  assert.match(/class="g-due mono"[^>]*>([^<]*)</.exec(r)[1], /^\d+\/\d+$/, "バーの右は期限の日付だけ");
});

test("renderGantt: 項目なしのタスクには、線も数字も塗りも出ない。0 件済みは幅 0%", () => {
  const d = load();
  const html = gantt(d, ["AA"]);
  const r4 = grow(html, "AA-0004");
  assert.ok(!r4.includes("ck-meter") && !r4.includes("gck"));
  d.tasks.find((t) => t.id === "AA-0004").checklist = [{ id: "c1", text: "a", done: false }, { id: "c2", text: "b", done: false }];
  assert.ok(grow(gantt(d, ["AA"]), "AA-0004").includes('class="gck" style="width:0%"'));
});

test("renderGantt: Done のタスクは、ラベルの M/N が all（緑）で、バーに塗りを出さない", () => {
  const r = grow(gantt(load(), ["AA"]), "AA-0001"); // Done・3/3
  assert.ok(r.includes('class="ck-n mono all"') && r.includes(">3/3<"));
  assert.ok(!r.includes("gck"));
});

test("renderGantt: 点（期限だけのタスク）は、ラベルに M/N を出し、塗りは出さない", () => {
  const d = load();
  const t = d.tasks.find((x) => x.id === "AA-0006");
  Object.assign(t, { start: null, predecessors: [], checklist: [{ id: "c1", text: "a", done: true }, { id: "c2", text: "b", done: false }] });
  const r = grow(gantt(d, ["AA"]), "AA-0006");
  assert.ok(r.includes("dot mk") && r.includes(">1/2<") && !r.includes("gck"));
});

// ---- チェックリストの編集欄（リストの展開・ガントの編集の窓） ----
test("checklistEditorHtml: 項目ごとに取っ手・チェック・文言・削除、末尾に追加欄。文言はエスケープ。項目なしでも追加欄は出る", () => {
  const t = { id: "AA-0005", checklist: [{ id: "c1", text: '<b>"x"&', done: true }, { id: "c2", text: "b", done: false }, { id: "c3", text: "c", done: false }] };
  const h = checklistEditorHtml(t);
  assert.equal(count(h, /data-ckid="/g), 3);
  for (const a of ["data-ckmv", "data-ckdone", "data-cktext", "data-ckdel"]) assert.equal(count(h, new RegExp(`${a}="AA-0005\\|c\\d"`, "g")), 3, a);
  assert.equal(count(h, /data-ckadd="AA-0005"/g), 1);
  assert.ok(h.includes('value="&lt;b&gt;&quot;x&quot;&amp;"') && !h.includes("<b>\"x\""));
  assert.equal(count(h, /type="checkbox"[^>]*checked/g), 1);
  const textInput = (id) => new RegExp(`<input[^>]*data-cktext="AA-0005\\|${id}"[^>]*>`).exec(h)[0];
  assert.ok(textInput("c1").includes("done") && !textInput("c2").includes("done"), "済みの文言だけ done");
  const e = checklistEditorHtml({ id: "AA-0004" });
  assert.ok(e.includes('data-ckadd="AA-0004"') && !e.includes("data-ckid"));
});

test("renderProjects(list): 列「チェック」。閉じていれば ▸ M/N（項目なしは ＋ 追加）、開いていればその行の直後に編集欄", () => {
  const d = load();
  const html = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.ok(html.includes("<th>チェック</th>"));
  assert.ok(/data-cktoggle="AA-0005" aria-expanded="false"[^>]*>▸ 2\/4</.test(html) && /data-cktoggle="AA-0004" aria-expanded="false"[^>]*>＋ 追加</.test(html));
  assert.ok(!html.includes("ck-tr"));
  const open = renderProjects(d, TODAY, { view: "list", filter: "AA", checkOpen: new Set(["AA-0005"]) });
  assert.ok(/aria-expanded="true"[^>]*>▾ 2\/4</.test(open));
  const i = open.indexOf('data-row="AA-0005"'), p = open.indexOf('data-ckpanel="AA-0005"'), nxt = open.indexOf('<tr data-row="', i + 1);
  assert.ok(i >= 0 && p > i && p < nxt, "AA-0005 の行の直後");
  assert.equal(count(open, /data-ckpanel=/g), 1);
});

test("renderProjects(list): 期限のあとの列は チェック・前のタスク・待ち先・繰り返し・メモ・削除 の順で、行のセルも同じ順", () => {
  const html = renderProjects(load(), TODAY, { view: "list", filter: "AA" });
  const heads = [...html.slice(html.indexOf("<thead>"), html.indexOf("</thead>")).matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads.slice(heads.indexOf("期限") + 1), ["チェック", "前のタスク", "待ち先", "繰り返し", "メモ", ""]);
  const rows = [...html.matchAll(/<tr[^>]*data-row="[^"]+"[^>]*>[\s\S]*?<\/tr>/g)].map((m) => m[0]);
  assert.ok(rows.length >= 7);
  for (const row of rows) {
    const cells = [...row.matchAll(/<td[^>]*data-l="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(cells.slice(cells.indexOf("期限") + 1), ["チェック", "前のタスク", "待ち先", "繰り返し", "メモ", ""], row.slice(0, 80));
    assert.equal(cells.length, heads.length, "セルの数は見出しと同じ");
  }
});

test("renderProjects(list): 「繰り返し」の列。行ごとに繰り返しの select（aria-label つき）。「詳細」のボタンも行も無い", () => {
  const d = load();
  const html = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.equal(count(html, /data-f="repeat"/g), count(html, /data-row="/g), "行ごとに 1 つ");
  assert.ok(html.includes('data-f="repeat" data-id="AA-0005" aria-label="AA-0005 の繰り返し"'));
  assert.ok(html.includes('<td data-l="繰り返し">'));
  assert.ok(!/data-detailtoggle|data-detailpanel/.test(html) && !html.includes("詳細"), "詳細のボタンも行も無い");
});

test("renderProjects(list): 毎月の定例の「繰り返し」の select には「（N 日）」が出る", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").repeat = { unit: "month", day: 15 };
  const html = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  const p = html.indexOf('data-f="repeat" data-id="AA-0005"');
  assert.ok(html.slice(p, html.indexOf("</select>", p)).includes("毎月（15 日）"));
});

test("renderProjects(list): 定例のタスクの行に ↻ の印は出ない。「繰り返し」の select は出る", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").repeat = { unit: "week" };
  const html = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.ok(!html.includes("↻"));
  assert.ok(html.includes('data-f="repeat" data-id="AA-0005"'));
});

test("renderProjects(list): 削除のボタンは縦に折り返さない（CSS で固定）。削除は 2 度押しで、確認の行（askrow）を挟まない。注記は data-del2note に入る", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.ok(css.includes('.tbl.edit td[data-l=""]{min-width:4.5em;white-space:nowrap}'));
  assert.ok(css.includes('.tbl.edit td[data-l=""] .btn{white-space:nowrap}'));
  const d = load();
  const closed = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.ok(closed.includes('data-del="AA-0005"') && !closed.includes("data-delyes") && !closed.includes("askrow"));
  assert.match(closed, /data-del="AA-0005" data-del2note="[^"]*"/, "削除のボタンに注記");
  const dep = d.tasks.find((t) => (t.predecessors ?? []).length);
  const pre = renderProjects(d, TODAY, { view: "list", filter: dep.projectId });
  assert.match(pre, new RegExp(`data-del="${dep.predecessors[0]}" data-del2note="次のタスク [^"]*${dep.id}[^"]* の前のタスクから外れます"`), "次のタスクがあるときの注記");
});

test("renderTaskPop: チェックリストの欄を、期限の下・前のタスクの上に置く", () => {
  const h = renderTaskPop(load(), { id: "AA-0005", x: 10, y: 10 }, "");
  const due = h.indexOf('data-f="due"'), ck = h.indexOf("ckedit"), pre = h.indexOf("前のタスク");
  assert.ok(due >= 0 && ck > due && pre > ck);
});

// ---- Done にするときの警告 ----
const askData = (patch) => { const d = load(); Object.assign(d.tasks.find((t) => t.id === "AA-0005"), { status: "In Progress", sessions: [], ...patch }); return d; };
const NOW_ASK = { date: "2026-10-20", time: "10:15" };


test("doneAskHtml: stage が check なら、未完了の項目の一覧と 2 つのボタン（残りをチェック・やめる）。文言はエスケープする", () => {
  const h = doneAskHtml({ id: "AA-0005", status: "Done", n: 0, future: [], open: ["a<b>", "b"], stage: "check", checkAll: false });
  assert.ok(h.includes("未完了の項目が 2 件あります") && h.includes('role="alert"'));
  assert.ok(h.includes("<li>a&lt;b&gt;</li>") && !h.includes("<li>a<b>"));
  for (const a of ['data-ckall="AA-0005"', "data-doneno"]) assert.ok(h.includes(a), a);
  assert.equal((h.match(/<button/g) || []).length, 2, "ボタンは 2 つだけ");
  assert.ok(!h.includes("data-ckkeep") && !h.includes("未完了のまま"));
  assert.ok(h.includes("不要な項目は、削除してから"));
  assert.ok(!h.includes("data-doneok"));
});

test("doneAskHtml: stage が future、または stage なし（従来の形）なら、予定枠の確認（data-doneok）のまま", () => {
  for (const pd of [{ id: "AA-0005", status: "Done", n: 1, future: ["S3"], open: [], stage: "future" }, { id: "AA-0005", status: "Done", n: 1, future: ["S3"] }]) {
    const h = doneAskHtml(pd);
    assert.ok(h.includes('data-doneok="AA-0005"') && h.includes("未来の予定の枠 1 件") && !h.includes("data-ckall"));
  }
});

test("doneAskHtml: stage が last なら、「すべてチェックしました。Done にしますか？」と 2 つのボタン（Done にする・続ける）", () => {
  const h = doneAskHtml({ id: "AA<1>", status: "Done", stage: "last", n: 0, future: [], open: [], checkAll: false });
  assert.ok(h.includes("すべてチェックしました。Done にしますか？") && h.includes('role="alert"'));
  assert.ok(h.includes('data-lastok="AA&lt;1&gt;"') && h.includes(">Done にする</button>"));
  assert.ok(h.includes('data-lastkeep="AA&lt;1&gt;"') && h.includes(">続ける</button>"));
  assert.equal((h.match(/<button/g) || []).length, 2, "ボタンは 2 つだけ");
  for (const a of ["data-ckall", "data-doneok", "data-doneno", "ckkeep"]) assert.ok(!h.includes(a), a);
});

test("受信箱の提案カード: 登録の行には項目（チェックリスト）の件数を添える", () => {
  const html = cardOf([
    { kind: "add", rows: [{ ref: "t1", title: "疎通確認", projectId: "AA", group: null, subgroup: null, due: "2026-12-10", businessDays: null, start: null, predecessors: [], checklist: ["a", "b"] }] },
  ]);
  assert.ok(html.includes("項目 2 件"));
});
test("受信箱の履歴: 処理待ち・処理中の依頼にも「却下する」を出す（見張りが止まったときに、画面から取り下げられる）", () => {
  for (const status of ["pending", "working"]) {
    const html = ib(withInbox([reqOf("R1", status)]), { open: true });
    assert.ok(html.includes('data-ib-reject="R1"'), status);
  }
  assert.ok(!ib(withInbox([reqOf("R1", "applied", { result: { at: T0, by: "html", summary: "x" } })]), { open: true }).includes("data-ib-reject"));
});

test("escape: 数字・列挙値のつもりの項目（依頼の status・thread の role・定例の day・取り込みの件数）も、細工した値で HTML にならない", () => {
  const evil = '"><img src=x onerror=1>';
  const d = withInbox([reqOf("R1", evil, { thread: [{ role: "user", at: T0, text: "a" }, { role: evil, at: T0, text: "b" }] })]);
  assert.ok(!ib(d, { open: true }).includes("<img src=x"), "受信箱の status・role");
  const e = load();
  const t = e.tasks.find((x) => x.id === "AA-0001");
  t.repeat = { unit: "month", day: evil };
  assert.ok(!renderProjects(e, TODAY, { filter: "all", view: "list", window: "m6", hideDone: false }).includes("<img src=x"), "リストの定例");
  const pop = renderTaskPop(e, { id: "AA-0001", x: 10, y: 10 }, "");
  assert.ok(pop.includes("繰り返し") && !pop.includes("<img src=x"), "詳細の定例");
  e.settings.wbsImports = { [e.projects[0].id]: { file: "f", at: "2026-10-01", added: evil, updated: evil } };
  assert.ok(!renderSettings(e, TODAY, {}).includes("<img src=x"), "設定の取り込み件数");
});

test("受信箱: 提案の形が壊れていても、例外にせず、帯だけを「表示できません」にする（画面の本体を描けるように）", () => {
  const broken = reqOf("R1", "proposed", { proposal: { summary: "x", ops: [] } }); // sections が無い
  let html;
  assert.doesNotThrow(() => { html = ib(withInbox([broken]), { open: true }); });
  assert.match(html, /依頼の帯を表示できません/);
  assert.match(ib(withInbox([]), { open: true }), /これまでの依頼|依頼を送る/, "正常なデータは、これまでどおり出る");
});

test("renderSchedule: スケジュール画面の上の欄（#mtgslot）に、タスク追加の入力欄は出ない（窓にした）", () => {
  const d = load();
  const html = sched(d);
  assert.ok(!html.includes("data-ug=") && !html.includes("urgform") && !html.includes("data-urgsave"));
});

test("taskDialogHtml: 下書きの件名・プロジェクト・開始日・期限を反映し、件名をエスケープする。プロジェクトは「プロジェクトなし」が既定", () => {
  const d = load();
  const html = taskDialogHtml(d, { start: "2026-10-22", due: "2026-10-30", title: "<b>x</b>", projectId: d.projects[0].id }, TODAY);
  assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt;") && !html.includes("<b>x</b>"));
  assert.ok(html.includes(`<option value="${d.projects[0].id}" selected>`));
  assert.match(html, /data-date="1" data-ap="start" value="2026-10-22"/);
  assert.match(html, /data-date="1" data-ap="due" value="2026-10-30"/);
  assert.match(taskDialogHtml(d, {}, TODAY), /<option value="" selected>プロジェクトなし<\/option>/);
});

test("urgentDefaultStart: 「今日へ」の開始の初期値。現在時刻を 15 分刻みに切り上げ（23:30 まで。それより後は、最短の長さ 15 分が 23:59 に収まらない）", () => {
  const now = (time) => ({ date: "2026-10-21", time });
  assert.equal(urgentDefaultStart(now("10:15")), "10:15", "刻みちょうどはそのまま");
  assert.equal(urgentDefaultStart(now("10:16")), "10:30");
  assert.equal(urgentDefaultStart(now("00:00")), "00:00");
  assert.equal(urgentDefaultStart(now("23:16")), "23:30");
  assert.equal(urgentDefaultStart(now("23:44")), "23:30", "23:45 から 15 分は 23:59 を超える");
  assert.equal(urgentDefaultStart(now("23:50")), "23:30", "23:30 を超えない");
});

test("urgentInput: 件名・開始日・期限のどれかが空なら、欄の名前つきの Error。そろえば addTaskFull への入力", () => {
  const f = { title: " 見積書 ", projectId: "", start: "2026-10-22", due: "2026-10-30" };
  assert.deepEqual(urgentInput(f), { input: { title: "見積書", projectId: null, start: "2026-10-22", due: "2026-10-30" } });
  assert.equal(urgentInput({ ...f, projectId: "AA" }).input.projectId, "AA");
  assert.deepEqual(urgentInput({ ...f, title: "  " }), { field: "title", error: "件名が空です" });
  assert.deepEqual(urgentInput({ ...f, start: " " }), { field: "start", error: "開始日が空です" });
  assert.deepEqual(urgentInput({ ...f, due: "" }), { field: "due", error: "期限が空です" });
  assert.deepEqual(urgentInput({ ...f, due: "2026-10-01" }), { field: "due", error: "期限が開始日より前です" });
});

// ---- プロジェクトなしのタスク（サンプルの ZZ-0001） ----
const noneOpt = (html) => /<option value="none"[^>]*>プロジェクトなし<\/option>/.test(html);

test("リスト: プロジェクトなしのタスクが、末尾の「プロジェクトなし」の区切りに出る。選択欄にも出る", () => {
  const html = renderProjects(load(), TODAY, { view: "list" });
  assert.ok(html.includes('data-row="ZZ-0001"'));
  assert.ok(html.includes('aria-label="プロジェクトなし"'));
  assert.ok(noneOpt(html));
  assert.ok(html.indexOf('data-row="ZZ-0001"') > html.indexOf('data-row="AC-0001"') || html.indexOf('data-row="ZZ-0001"') > html.indexOf('data-row="AA-0001"'));
  const sec = html.slice(html.indexOf('aria-label="プロジェクトなし"'));
  for (const bad of ["data-pdel", "data-msadd", "data-pf=", "稼働", "data-addat"]) assert.ok(!sec.includes(bad), bad);
});

test("リスト: 絞り込みは AA で ZZ-0001 を隠し、none で ZZ-0001 だけにする", () => {
  assert.ok(!renderProjects(load(), TODAY, { view: "list", filter: "AA" }).includes('data-row="ZZ-0001"'));
  const html = renderProjects(load(), TODAY, { view: "list", filter: "none" });
  assert.ok(html.includes('data-row="ZZ-0001"') && !html.includes('data-row="AA-0001"'));
  assert.ok(/<option value="none" selected>/.test(html));
});

test("ガント: プロジェクトなしの行が出る。見出し・全体バー・マイルストーンは出ない", () => {
  const html = renderProjects(load(), TODAY, { view: "gantt" });
  assert.ok(html.includes('data-gt="ZZ-0001"'));
  const sec = html.slice(html.indexOf('<section class="pg" aria-label="プロジェクトなし"'));
  assert.ok(sec.includes('data-gt="ZZ-0001"') && !sec.includes("data-gp=") && !sec.includes("data-open=") && !sec.includes("g-msrow") && !sec.includes("data-gopen"));
  assert.ok(!renderProjects(load(), TODAY, { view: "gantt", filter: "AA" }).includes('data-gt="ZZ-0001"'));
  assert.ok(renderProjects(load(), TODAY, { view: "gantt", filter: "none" }).includes('data-gt="ZZ-0001"'));
});

test("プロジェクトなしのタスクしかない（projects が空）データでも、リスト・ガントが出る", () => {
  const d = load(); d.projects = []; d.tasks = d.tasks.filter((t) => t.projectId == null);
  for (const view of ["list", "gantt"]) {
    const html = renderProjects(d, TODAY, { view });
    assert.ok(html.includes("ZZ-0001") && !html.includes("プロジェクトがありません"), view);
  }
});

test("プロジェクトなしのタスクがなければ、区切りも選択肢も出ない。none の絞り込みは all に戻る", () => {
  const d = load(); d.tasks = d.tasks.filter((t) => t.projectId != null);
  const html = renderProjects(d, TODAY, { view: "list", filter: "none" });
  assert.ok(!noneOpt(html) && html.includes('data-row="AA-0001"'));
});

test("スケジュールの右の列の候補・選んだ日の予定: プロジェクトなしのタスクは、プロジェクト名の欄に「プロジェクトなし」と出る", () => {
  const d = load();
  assert.ok(rankTasks(d, TODAY).some((r) => r.taskId === "ZZ-0001"), "ZZ-0001 が順位にある");
  const side = renderSideFull(d, TODAY, { week: TD_WEEK, now: TD_NOW, cgOpen: cgAll });
  assert.ok(/<span class="pj">プロジェクトなし<\/span>/.test(tdList(side)), "候補");
  const day = "2026-10-19";
  const today = dayPlanHtml(d, day, day, { week: day, now: { date: day, time: "10:00" }, weekView: true });
  assert.ok(today.includes('data-tdrow="ZZ-0001"') && /<span class="pj">プロジェクトなし<\/span>/.test(today));
});

test("renderTaskPop: プロジェクトの選択欄に、プロジェクトなしと全プロジェクトが並び、現在値が選択済み", () => {
  const d = load();
  const h = renderTaskPop(d, { id: "AA-0004", x: 10, y: 10 }, "");
  assert.ok(h.includes('data-f="projectId" data-id="AA-0004"'));
  assert.ok(h.includes('<option value=""'));
  assert.ok(h.includes("プロジェクトなし"));
  for (const p of d.projects) assert.ok(h.includes(`<option value="${p.id}" ${p.id === "AA" ? "selected" : ""}>${p.name}</option>`));
  const x = renderTaskPop(d, { id: "ZZ-0001", x: 10, y: 10 }, "");
  assert.ok(x.includes('<option value="" selected>プロジェクトなし</option>'));
});

test("renderCalendar: 古いデータの important: true でも、枠に imp、期限の行の件名に impt は付かない（重要は廃止）", () => {
  const d = load();
  const A7 = d.tasks.find((t) => t.id === "AA-0007");
  A7.important = true;
  A7.due = TODAY;
  A7.sessions.push({ id: "S10", date: TODAY, start: "14:00", end: "15:00", kind: "planned" });
  const done = d.tasks.find((t) => t.status === "Done");
  done.important = true;
  done.sessions = [...(done.sessions ?? []), { id: "S11", date: TODAY, start: "09:30", end: "10:00", kind: "actual" }];
  for (const view of ["week"]) {
    const html = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW });
    const blk = (id) => html.match(new RegExp(`<div class="blk task [^"]*"[^>]*data-dragsess="${id}"`))[0];
    assert.doesNotMatch(blk("S10"), /\bimp\b/, `${view}: 未完了の枠にも付けない`);
    for (const b of html.matchAll(/<div class="blk task [^"]*\blocked\b[^"]*"/g)) assert.doesNotMatch(b[0], /\bimp\b/, `${view}: Done の枠（読み取り専用）には付けない`);
    assert.match(html, /data-dragsess="S10"[^>]*><span class="tm">[^<]*<\/span><span class="ttl" data-gedit="AA-0007">/, `${view}: 件名は span.ttl に入り、時刻 .tm の外にある`);
  }
  const wk = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW });
  assert.ok(!wk.includes("impt"), "期限の行の件名に impt は付かない");
});

test("日表示の枠: 古いデータの important: true でも、枠に imp は付かない。件名は .tl-ttl に入り、時刻 .tm の外にある", () => {
  const d = load();
  const A7 = d.tasks.find((t) => t.id === "AA-0007");
  A7.important = true;
  A7.sessions.push({ id: "S10", date: TODAY, start: "14:00", end: "15:00", kind: "planned" });
  const done = d.tasks.find((t) => t.status === "Done");
  done.important = true;
  done.sessions = [...(done.sessions ?? []), { id: "S11", date: TODAY, start: "09:30", end: "10:00", kind: "actual" }];
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW });
  for (const b of html.matchAll(/<div class="blk task [^"]*"/g)) assert.doesNotMatch(b[0], /\bimp\b/);
  assert.match(html, /data-dragsess="S10"[^>]*><span class="tl-row">[^]*?<button class="tl-ttl"[^>]*>本番切替<\/button><span class="tm">[^<]*<\/span>/);
});

test("日程変更の履歴: 原因の選択欄（data-logcause）は出さず、取り込み・依頼の原因は表示する", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "list" });
  assert.ok(!html.includes("data-logcause"));
  assert.ok(html.includes("ベンダーX の納期回答が遅れたため"));
});

test("スケジュール: 枠を選ぶ経路は無く、タスクの編集欄も実績の欄も出ない。タスクの変更は、右の列の「編集」で開く窓（ガントと同じ）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0007").sessions.push({ id: "S10", date: TODAY, start: "08:00", end: "09:00", kind: "planned" });
  const sel = sched(d, {});
  assert.ok(!sel.includes("data-tedit") && !sel.includes("te-grid") && !sel.includes("タスクを編集"), "編集欄は無い");
  assert.ok(!sel.includes("」の枠を削除"), "操作の行に、枠の削除のボタンは無い");
  assert.ok(!sel.includes('class="actform"'), "実績の欄は出ない");
  assert.ok(!sched(d, {}).includes("data-tpop"), "窓は、開くまで出ない");
  const pop = sched(d, { tpop: { id: "AA-0007", x: 10, y: 20 } });
  assert.ok(pop.includes('data-tpop') && pop.includes('data-tpopclose'), "tpop を渡すと、ガントと同じ窓");
  for (const f of ["title", "due", "start", "projectId", "memo", "repeat"]) assert.ok(pop.includes(`data-f="${f}" data-id="AA-0007"`), f);
  assert.ok(!pop.includes('data-f="important"'), "重要の欄は無い");
  for (const x of ["data-addpre", "data-ckadd", "前のタスク", "data-goto", 'data-del="AA-0007"']) assert.ok(pop.includes(x), x);
  assert.ok(!sched(d, { tpop: { id: "ZZ", x: 0, y: 0 } }).includes("data-tpop"), "対象のタスクが無いときは出さない");
});

/** 画面に見える文字だけ（タグと属性を除く）。data-id・aria-label などの属性の ID は、表示ではない */
const visibleText = (html) => html.replace(/<[^>]*>/g, " ");
const TASK_ID = /[A-Z]{2}-\d{4}/;

test("スケジュール画面: タスクの ID を表示しない（週・日の枠、タスクの変更の窓（前のタスクも）、期限の行、削除のボタン、右の列の今日のタスク・この週のタスク候補と確認）。属性の ID は残す", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0007").sessions.push({ id: "S10", date: TODAY, start: "14:00", end: "15:00", kind: "planned" });
  d.tasks.find((t) => t.id === "AA-0006").due = TODAY; // 期限の行に出す
  const pages = {
    week: renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW, tpop: { id: "AA-0007", x: 0, y: 0 } }),
    day: sched(d, { tpop: { id: "AA-0007", x: 0, y: 0 } }),
    dayLight: sched(d),
    askDone: sched(d, { pendingDone: { id: "AA-0007", status: "Done", n: 1, future: ["S10"], open: [], stage: "future" } }),

  };
  for (const [k, html] of Object.entries(pages)) assert.ok(!TASK_ID.test(visibleText(html)), `${k}: ${visibleText(html).match(TASK_ID)?.[0]}`);
  assert.ok(pages.day.includes('data-id="AA-0007"') && pages.day.includes('data-dragtask="'), "属性の ID は残す");
  assert.ok(visibleText(pages.day).includes("本番切替") && visibleText(pages.week).includes("切替リハーサル"), "件名は出す");
});

test("ID の表示はガントとリストに残す（スケジュールだけ件名にする）", () => {
  const d = load();
  assert.ok(TASK_ID.test(visibleText(renderProjects(d, TODAY, { filter: "AA", view: "list" }))), "リスト");
  assert.ok(TASK_ID.test(visibleText(renderProjects(d, TODAY, { filter: "AA", view: "gantt" }))), "ガント");
  assert.ok(TASK_ID.test(visibleText(renderProjects(d, TODAY, { filter: "AA", view: "gantt", tpop: { id: "AA-0007", x: 0, y: 0 } }).match(/<div class="tpop"[\s\S]*?<\/div>/)[0])), "ガントの窓の見出し");
});

const waitingData = (party = "X") => { const d = load(); const t = d.tasks.find((x) => x.id === "AA-0007"); t.status = "Waiting"; t.waitingOn = { party, since: TODAY }; return d; };

test("renderTaskPop: 窓は縦の枠（tp-f・tp-r）のまま。編集欄の横並びの変更で変わらない", () => {
  const h = renderTaskPop(load(), { id: "AA-0007", x: 1, y: 2 }, "");
  assert.ok(h.includes('class="tp-f"') && h.includes('class="tp-r"') && h.includes("data-tpopclose") && !h.includes("tp-st") && !h.includes("tp-wide"));
});

test("スケジュールの窓（renderTaskPop の ids: false）: ID は出さず、削除は窓の中で確認する（askDel）。ガントの窓は、これまでどおり ID を出し、削除は行の上で確認する", () => {
  const d = load();
  const sch = (pop) => renderTaskPop(d, { id: "AA-0007", x: 0, y: 0, ...pop }, "", { ids: false });
  const plain = sch({});
  assert.ok(!TASK_ID.test(visibleText(plain)) && !plain.includes('class="mono"'), "見出しにも ID を出さない");
  assert.ok(plain.includes('data-del="AA-0007"') && plain.includes('data-del2note="このタスクと、予定の枠・実績を削除します"') && !plain.includes("data-delyes"), "削除は 2 度押し。確認のボタンは窓に出さない");
  assert.ok(TASK_ID.test(visibleText(renderTaskPop(d, { id: "AA-0007", x: 0, y: 0 }, ""))), "ガントの窓は ID を出す");
});

test("リスト: 各行に「プロジェクト」の選択欄。現在のプロジェクト（なしは空の値）が selected。見出しにも出る", () => {
  const d = load();
  const sel = (html, id) => html.match(new RegExp(`<select class="in sm" data-f="projectId" data-id="${id}"[^>]*>(.*?)</select>`))?.[1];
  const a = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.ok(a.includes("<th>プロジェクト</th>") && a.includes('<td data-l="プロジェクト">'));
  assert.ok(a.indexOf("<th>件名</th><th>プロジェクト</th>") > 0, "件名の列の後ろ");
  assert.ok(a.includes('aria-label="AA-0001 のプロジェクト"'));
  assert.match(sel(a, "AA-0001"), /<option value="">プロジェクトなし<\/option>/);
  assert.match(sel(a, "AA-0001"), /<option value="AA" selected>/);
  for (const p of d.projects) assert.ok(sel(a, "AA-0001").includes(`value="${p.id}"`), p.id);
  const x = renderProjects(d, TODAY, { view: "list", filter: "none" });
  assert.match(sel(x, "ZZ-0001"), /<option value="" selected>プロジェクトなし<\/option>/);
});

test("バナー: 共有に無いタスクの作業枠があれば、注意の文と data-orphan-clear が出る。無ければ出ない", () => {
  const d = load();
  d.orphanSessions = [{ id: "SX1", taskId: "ZZ9", date: TODAY, start: "13:00", end: "14:00", kind: "planned" }];
  const msg = `注意: ${validate(d, NOW).warnings.join(" / ")}`;
  const html = bannerHtml(msg, {}, 1, false);
  assert.ok(html.includes("共有ファイルに無いタスクの作業枠が 1 件あります"));
  assert.ok(html.includes("data-orphan-clear"));
  assert.ok(!html.includes("data-orphan-ok"));
  const ask = bannerHtml(msg, {}, 1, true);
  assert.ok(ask.includes("1 件の作業枠を削除します。タスクが戻っていないか、少し待ってから確認してください"));
  assert.ok(ask.includes("data-orphan-ok") && ask.includes("data-orphan-cancel") && !ask.includes("data-orphan-clear"));
  assert.ok(!bannerHtml("注意: 別の警告", {}, 0, false).includes("data-orphan"));
  assert.ok(bannerHtml("読み直せません: x", { reload: true }, 1, false).includes("data-reload"), "ほかのボタンは従来どおり");
  assert.equal(bannerHtml("", {}, 0, false), "");
});

test("orphanSessions の枠は、カレンダー・優先度・稼働に描かない", () => {
  const base = load();
  const d = load();
  d.orphanSessions = [{ id: "SX1", taskId: "ZZ9", date: TODAY, start: "13:00", end: "14:00", kind: "planned" }];
  assert.equal(renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW }), renderSchedule(base, TODAY, { view: "day", date: TODAY, now: NOW }));
  assert.ok(!renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW }).includes("SX1"));
  assert.equal(renderWorkload(d, TODAY, { now: NOW }), renderWorkload(base, TODAY, { now: NOW }));
});

test("sessionBlocks・meetingBlocks: 30 分未満の枠と会議には short（時刻と件名を 1 行に）。30 分以上には付けない", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0004").sessions = [{ id: "S70", date: TODAY, start: "08:00", end: "08:15", kind: "planned" }, { id: "S71", date: TODAY, start: "11:00", end: "11:30", kind: "planned" }];
  d.events.push({ id: "m9", date: TODAY, start: "16:00", end: "16:15", title: "短い会議", source: "manual", skip: false, externalId: null, confirmed: false, projectId: null });
  for (const view of ["day", "week"]) {
    const html = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW });
    const tag = (attr) => html.match(new RegExp(`<div class="blk[^"]*"[^>]*${attr}`))[0];
    assert.ok(/\bshort\b/.test(tag('data-dragsess="S70"')), view);
    assert.ok(!/\bshort\b/.test(tag('data-dragsess="S71"')), view);
    assert.ok(/\bshort\b/.test(tag('data-mtg="m9"')), view);
  }
});

test("renderSchedule: 操作の行（← → 今日・見出し・凡例・ボタン）とサマリーを 1 つの箱（.stop）にまとめ、入力欄（#mtgslot）の前に置く（固定表示の 1 段）", () => {
  for (const view of ["day", "week"]) {
    const html = renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW });
    const top = html.slice(html.indexOf('<div class="stop">'), html.indexOf('<div id="mtgslot">'));
    assert.ok(html.indexOf('<div class="stop">') > 0, view);
    for (const k of ["data-nav", "data-sgoto", 'class="slegend"', "data-sskip", "data-sview", 'class="summary"']) assert.ok(top.includes(k), `${view}: ${k}`);
    assert.ok(!top.includes("data-delsel"), `${view}: 削除のボタンは無い`);
  }
});

test("dateInputHtml: 文字の欄（type=text・data-date）に値と例（2026/10/20）を入れ、横に「📅」（data-datepick）と、選ぶための隠れた日付の欄（.dpick-in）を置く。disabled はボタンにも付く", () => {
  const h = dateInputHtml({ value: "2026-10-20", attrs: 'data-f="due" data-id="A&1"', label: "期限" });
  assert.ok(h.includes('<input class="in din" type="text" inputmode="numeric" autocomplete="off" data-date="1" data-f="due" data-id="A&1" value="2026-10-20" placeholder="2026/10/20">'), h);
  assert.ok(h.includes('data-datepick') && h.includes('aria-label="期限をカレンダーから選ぶ"') && h.includes(">📅</button>"), h);
  assert.ok(/<input type="date" class="dpick-in" tabindex="-1" aria-hidden="true">/.test(h), h);
  const off = dateInputHtml({ value: "", attrs: "disabled", cls: "in sm" });
  assert.ok(off.includes('class="in sm din"') && /data-datepick[^>]*disabled/.test(off), off);
});

test("日付の欄は、すべて文字の欄（data-date）と「📅」。見えている type=date の欄は持たない（リスト・ガントの窓・スケジュールの編集欄・会議・突発タスク・プロジェクト・マイルストーン・回答予定日・設定の休み・営業日）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0003").waitingOn.expected = "2026-10-30";
  const pages = {
    list: renderProjects(d, TODAY, { filter: "AA", view: "list" }),
    pop: renderProjects(d, TODAY, { filter: "AA", view: "gantt", tpop: { id: "AA-0005", x: 0, y: 0 } }),
    panel: renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW, tpop: { id: "AA-0005", x: 0, y: 0 } }),
    addpop: taskDialogHtml(d, {}, TODAY),
    settings: setv(d),
  };
  const want = { list: ['data-f="due"', 'data-f="start"', 'data-f="expected"', 'data-pf="start"', 'data-pf="due"', 'data-mf="date"'], pop: ['data-f="due"', 'data-f="start"'], panel: ['data-f="due"', 'data-f="start"'], addpop: ['data-ap="start"', 'data-ap="due"'], settings: ["data-hnew", "data-hto", "data-wnew"] };
  for (const [k, html] of Object.entries(pages)) {
    const typeDate = html.match(/<input[^>]*type="date"[^>]*>/g) ?? [];
    assert.ok(typeDate.every((x) => x.includes('class="dpick-in"')), `${k}: ${typeDate.join(" ")}`);
    for (const a of want[k]) assert.ok(new RegExp(`data-date="1" ${a}`).test(html), `${k}: ${a}`);
    assert.equal((html.match(/data-date="1"/g) ?? []).length, (html.match(/data-datepick/g) ?? []).length, k);
  }
});

test("renderSchedule(週): 重なる枠は、日表示と同じ列分け（laneStyle）。左右 50% の割り方は無い。重ならない枠は 1 列（全幅）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S21", date: TODAY, start: "10:00", end: "11:00", kind: "planned" }, { id: "S23", date: TODAY, start: "14:00", end: "15:00", kind: "planned" });
  d.tasks.find((t) => t.id === "AA-0004").sessions = [{ id: "S22", date: TODAY, start: "10:00", end: "10:40", kind: "actual" }, { id: "S24", date: TODAY, start: "16:00", end: "17:00", kind: "actual" }];
  const blk = (html, id) => new RegExp(`<div class="blk task[^"]*"[^>]*data-dragsess="${id}" style="([^"]*)"`).exec(html)?.[1];
  for (const view of ["week"]) {
    const html = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW });
    const m1 = /data-mtg="m1"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? "";
    assert.ok(m1.endsWith(scheduleMod.laneStyle(0, 3)), `${view} 先に始まる会議（m1 09:30–10:30）も列に入り、1 列目 ${m1}`);
    assert.ok(blk(html, "S21").endsWith(scheduleMod.laneStyle(1, 3)), `${view} 同じ時刻の枠は ID の順に 2 列目 ${blk(html, "S21")}`);
    assert.ok(blk(html, "S22").endsWith(scheduleMod.laneStyle(2, 3)), `${view} 実績の枠は 3 列目`);
    assert.ok(blk(html, "S23").endsWith(scheduleMod.laneStyle(0, 1)), `${view} 重ならない予定は全幅`);
    assert.ok(blk(html, "S24").endsWith(scheduleMod.laneStyle(0, 1)), `${view} 重ならない実績は全幅`);
    assert.ok(!/left:0;width:50%|left:50%;width:50%/.test(html), `${view}: 左右 50% の割り方は無い`);
  }
});

// 予定の枠の実績（actual）。sample の S8（AC-0001、2026-10-15 の予定 09:00–10:00、実績 09:10–10:10）
const S8_DAY = "2026-10-15";
const s8 = (d) => d.tasks.find((t) => t.id === "AC-0001").sessions.find((s) => s.id === "S8");
const tagOf = (html, attr) => html.match(new RegExp(`<div class="blk task[^"]*"[^>]*${attr}[^>]*>`))?.[0] ?? "";
const styleOf = (tag) => /style="([^"]*)"/.exec(tag)?.[1] ?? "";
const countOf = (html, attr) => (html.match(new RegExp(attr, "g")) ?? []).length;
/** 週表示の 1 日の列の中身 */
const colOf = (html, day) => html.match(new RegExp(`<div class="col dz[^"]*" data-date="${day}">[^]*?(?=<div class="col dz|$)`))?.[0] ?? "";
/** 属性 attr を持つブロック 1 つ（閉じタグまで） */
const blkOf = (html, attr) => new RegExp(`<div class="blk[^>]*${attr}[^]*?</div>`).exec(html)?.[0] ?? "";

test("renderCalendar: 実績を持つ予定の枠は、実績のブロック（data-actbar）が 1 つだけ出て、予定の枠を示す data-dragsess は出ない。予定と実績が違っても、予定の時刻の影は描かない", () => {
  const d = load(); // S8 はそのまま（予定 09:00–10:00、実績 09:10–10:10 で同じ日）
  const g = calendarGeometry();
  for (const view of ["week"]) {
    const html = renderCalendar(d, TODAY, { view, date: S8_DAY, now: NOW });
    assert.equal(countOf(html, 'data-actbar="S8"'), 1, `${view}: 実績のブロックは 1 つ`);
    assert.ok(!html.includes('data-dragsess="S8"'), `${view}: 予定のブロックは出ない`);
    assert.ok(!html.includes("data-ghost") && !html.includes("pghost"), `${view}: 実績とずれた予定の影は描かない`);
    assert.equal(styleOf(tagOf(html, 'data-actbar="S8"')), `top:${g.tp(9 * 60 + 10)};height:${g.ht(9 * 60 + 10, 10 * 60 + 10)}${scheduleMod.laneStyle(0, 1)}`, `${view}: 実績のブロックは全幅`);
  }
  s8(d).actual = { date: S8_DAY, start: "09:00", end: "10:00" }; // 予定と同じ日・同じ時刻
  for (const view of ["week", "day"]) {
    const html = renderCalendar(d, TODAY, { view, date: S8_DAY, now: NOW });
    assert.ok(html.includes('data-actbar="S8"') && !html.includes('data-dragsess="S8"') && !html.includes('class="pl"'), `${view}: 同じなら、予定の時刻の文字も出ない`);
  }
});

test("日表示の枠: 実績を持つ予定の枠は、実績のブロック（data-actbar）が 1 つだけ出て、data-dragsess・影は出ない。重ならないので 1 列（全幅）", () => {
  const d = load(); // S8 はそのまま（予定 09:00–10:00、実績 09:10–10:10 で同じ日）
  const g = calendarGeometry();
  const html = renderCalendar(d, TODAY, { view: "day", date: S8_DAY, now: NOW });
  assert.equal(countOf(html, 'data-actbar="S8"'), 1, "実績のブロックは 1 つ");
  assert.ok(!html.includes('data-dragsess="S8"'), "予定のブロックは出ない");
  assert.ok(!html.includes("data-ghost") && !html.includes("pghost"), "実績とずれた予定の影は描かない");
  assert.equal(styleOf(tagOf(html, 'data-actbar="S8"')), `top:${g.tp(9 * 60 + 10)};height:${g.ht(9 * 60 + 10, 10 * 60 + 10)}${scheduleMod.laneStyle(0, 1)}`);
});

test("renderCalendar: 実績のブロックは、draggable・data-rz が無い。文字は「実績 HH:MM-HH:MM ✓」で、予定の時刻は title に添える", () => {
  const d = load();
  s8(d).actual = { date: S8_DAY, start: "13:00", end: "14:00" };
  const g = calendarGeometry();
  for (const view of ["week"]) {
    const html = renderCalendar(d, TODAY, { view, date: S8_DAY, now: NOW });
    const bar = tagOf(html, 'data-actbar="S8"');
    assert.ok(/class="blk task act[ "]/.test(bar), bar);
    assert.ok(!bar.includes("draggable") && !bar.includes("data-dragsess"), `${view}: 実績のブロックはドラッグできない ${bar}`);
    assert.ok(!blkOf(html, 'data-actbar="S8"').includes("data-rz"), `${view}: 実績のブロックに取っ手は無い`);
    assert.equal(styleOf(bar), `top:${g.tp(13 * 60)};height:${g.ht(13 * 60, 14 * 60)}${scheduleMod.laneStyle(0, 1)}`, `${view}: 実績の時刻の位置・重ならないので全幅`);
    assert.ok(/data-actbar="S8"[^>]*><span class="tm">実績 13:00-14:00 ✓<\/span>/.test(html), `${view}: 文字は実績の時刻と ✓`);
    assert.match(bar, /title="ログの収集\(実績\) 予定 10\/15 09:00-10:00"/, `${view}: title に予定の時刻`);
    assert.ok(blkOf(html, 'data-actbar="S8"').includes('<span class="pl">予定 10/15 09:00-10:00</span>'), `${view}: 1 時間以上のブロックには、予定の時刻を小さな文字で添える`);
    assert.ok(!/\bunconf\b/.test(bar), `${view}: 過ぎていても未確認にしない`);
  }
  delete s8(d).actual;
  assert.ok(/\bunconf\b/.test(tagOf(renderCalendar(d, TODAY, { view: "day", date: S8_DAY, now: NOW }), 'data-dragsess="S8"')), "actual が無ければ未確認");
});

test("日表示の枠: 実績のブロックは、draggable・data-rz が無い。時刻の札は「実績 HH:MM-HH:MM ✓」で、予定の時刻は title だけに添える", () => {
  const d = load();
  s8(d).actual = { date: S8_DAY, start: "13:00", end: "14:00" };
  const g = calendarGeometry();
  const html = renderCalendar(d, TODAY, { view: "day", date: S8_DAY, now: NOW });
  const bar = tagOf(html, 'data-actbar="S8"'), b = blkOf(html, 'data-actbar="S8"');
  assert.ok(/class="blk task act[ "]/.test(bar) && !bar.includes("draggable") && !bar.includes("data-dragsess") && !bar.includes("data-drag="), bar);
  assert.ok(!b.includes("data-rz") && !/\bunconf\b/.test(bar), b);
  assert.equal(styleOf(bar), `top:${g.tp(13 * 60)};height:${g.ht(13 * 60, 14 * 60)}${scheduleMod.laneStyle(0, 1)}`);
  assert.ok(b.includes('<span class="tm">実績 13:00-14:00 ✓</span>'), b);
  assert.match(bar, /title="ログの収集\(実績\) 予定 10\/15 09:00-10:00/);
  assert.ok(!b.includes('class="pl"'), `予定の時刻は、枠の中に出さない: ${b}`);
});

test("renderCalendar: 実績が予定と別の日: 実績のブロックは actual.date の列だけに出る（予定の日付の列には何も出ない）", () => {
  const d = load();
  s8(d).actual = { date: "2026-10-16", start: "13:00", end: "14:00" };
  const html = renderCalendar(d, TODAY, { view: "week", date: S8_DAY, now: NOW });
  assert.ok(colOf(html, "2026-10-16").includes('data-actbar="S8"') && !colOf(html, S8_DAY).includes('data-actbar="S8"'));
  assert.ok(!colOf(html, S8_DAY).includes('S8"') && !html.includes("data-ghost"), "予定の日付の列に、影は出ない");
  assert.ok(!html.includes('data-dragsess="S8"'));
  assert.ok(!renderCalendar(d, TODAY, { view: "day", date: S8_DAY, now: NOW }).includes('S8"'), "日表示: 予定の日には何も出ない");
  assert.ok(renderCalendar(d, TODAY, { view: "day", date: "2026-10-16", now: NOW }).includes('data-actbar="S8"'), "日表示: 実績の日は実績のブロックだけ");
});

test("renderCalendar: 表示範囲に実績の日だけが入る週・予定の日だけが入る週で、例外にならず、描ける方だけ描く", () => {
  const d = load();
  s8(d).actual = { date: TODAY, start: "08:00", end: "09:00" }; // 予定は 10/15（前の週）
  for (const view of ["week", "day"]) {
    const html = renderCalendar(d, TODAY, { view, date: TODAY, now: NOW });
    assert.ok(html.includes('data-actbar="S8"') && !html.includes('data-dragsess="S8"'), `${view}: 実績の日だけ`);
    const pl = renderCalendar(d, TODAY, { view, date: S8_DAY, now: NOW });
    assert.ok(!pl.includes('S8"'), `${view}: 予定の日だけ（何も描かない）`);
  }
  // 枠は選べない: 実績のブロックを描くだけ（selSess は無視。入力欄・選択中の印は出ない）
  const sel = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW, selSess: "S8" });
  assert.ok(/class="blk task act[^"]*"[^>]*data-actbar="S8"/.test(sel) && !/class="blk task act[^"]*\bsel\b[^"]*"[^>]*data-actbar="S8"/.test(sel), "実績のブロックは選択中にならない");
  assert.ok(!sel.includes('class="actform"') && !sel.includes('data-actsave="S8"') && !sel.includes('data-askclear="S8"'), "実績の入力欄は出ない");
  assert.ok(!sel.includes("」の枠を削除"), "操作の行に、枠の削除のボタンは無い");
});

test("renderCalendar(週): 実績を持たない予定の枠が、実績のブロックと重なると、日表示と同じ列に分ける。実績を持つ枠の予定の区間は、列分けに影響しない", () => {
  const d = load(); // S8: 予定 09:00–10:00、実績 09:10–10:10
  d.tasks.find((t) => t.id === "AA-0005").sessions.push(
    { id: "S31", date: S8_DAY, start: "08:00", end: "09:05", kind: "planned" }, // 実績を持つ枠の予定の区間とだけ重なる
    { id: "S32", date: S8_DAY, start: "10:00", end: "11:00", kind: "planned" }, // 実績のブロックと重なる
  );
  for (const view of ["week"]) {
    const html = renderCalendar(d, TODAY, { view, date: S8_DAY, now: NOW });
    assert.ok(styleOf(tagOf(html, 'data-dragsess="S31"')).endsWith(scheduleMod.laneStyle(0, 1)), `${view}: 実績を持つ枠の予定の区間とだけ重なる予定は全幅`);
    assert.ok(styleOf(tagOf(html, 'data-actbar="S8"')).endsWith(scheduleMod.laneStyle(0, 2)), `${view}: 先に始まる実績は 1 列目`);
    assert.ok(styleOf(tagOf(html, 'data-dragsess="S32"')).endsWith(scheduleMod.laneStyle(1, 2)), `${view}: 重なる予定は 2 列目`);
  }
});

test("renderCalendar(週): 実績を持たない予定の枠・実績だけの枠は、日表示と同じドラッグの属性（draggable・data-drag・data-dragsess・取っ手）と、件名の data-gedit で出る。会議はドラッグなし。どれも data-focus を持たず、列の style（laneStyle）を持つ", () => {
  const d = load();
  const same = {
    S3: ["2026-10-21", '<div class="blk task plan" draggable="true" tabindex="0" data-drag="S3" data-dragsess="S3" style="top:58.333%;height:calc(8.333% - 2px);left:calc(0 * 100% / 1 + 2px);width:calc(100% / 1 - 4px)" title="切替手順書の作成(予定)"><span class="tm">14:00-16:00</span><span class="ttl" data-gedit="AA-0005">切替手順書の作成</span><i class="rz" data-rz="S3" aria-label="終了時刻を変更"></i></div>', 'data-dragsess="S3"'],
    S2: ["2026-10-19", '<div class="blk task act" draggable="true" tabindex="0" data-drag="S2" data-dragsess="S2" style="top:41.667%;height:calc(6.250% - 2px);left:calc(0 * 100% / 2 + 2px);width:calc(100% / 2 - 4px)" title="切替手順書の作成(実績)"><span class="tm">10:00-11:30 ✓</span><span class="ttl" data-gedit="AA-0005">切替手順書の作成</span><i class="rz" data-rz="S2" aria-label="終了時刻を変更"></i></div>', 'data-dragsess="S2"'], // 10/19 の別の枠と重なるので 2 列の 1 列目
    m2: [TODAY, '<div class="blk mtg  " data-mtg="m2" tabindex="0" style="top:54.167%;height:calc(4.167% - 2px);left:calc(0 * 100% / 1 + 2px);width:calc(100% / 1 - 4px)" title="ベンダーX 打合せ"><span class="tm">13:00-14:00</span>ベンダーX 打合せ</div>', 'data-mtg="m2"'],
    m3: ["2026-10-21", '<div class="blk mtg  " data-mtg="m3" tabindex="0" style="top:41.667%;height:calc(4.167% - 2px);left:calc(0 * 100% / 1 + 2px);width:calc(100% / 1 - 4px)" title="部内会議(予定表から取得)"><span class="tm">10:00-11:00</span>部内会議</div>', 'data-mtg="m3"'],
  };
  for (const [id, [date, want, attr]] of Object.entries(same)) assert.equal(blkOf(renderCalendar(d, TODAY, { view: "week", date, now: NOW }), attr), want, id);
});

test("renderSchedule: サマリーの実績の時間が、actual.date の日で数えられる", () => {
  const hours = (d, date) => +/実績 <b class="mono">([\d.]+)時間<\/b>/.exec(renderSchedule(d, TODAY, { view: "week", date, now: NOW }))[1];
  const plans = (d, date) => +/予定 <b class="mono">(\d+)件<\/b>/.exec(renderSchedule(d, TODAY, { view: "week", date, now: NOW }))[1];
  const d = load();
  const without = load(); delete s8(without).actual;
  const base = { prev: hours(without, S8_DAY), cur: hours(without, TODAY) };
  assert.equal(hours(d, S8_DAY), base.prev + 1, "S8 の実績 1.0 時間（予定の 10/15 の週）");
  s8(d).actual = { date: TODAY, start: "08:00", end: "09:30" };
  assert.equal(hours(d, S8_DAY), base.prev, "実績を別の週へ移すと、予定の週からは消える");
  assert.equal(hours(d, TODAY), base.cur + 1.5, "actual.date の週で数える");
  assert.equal(plans(d, TODAY), plans(without, TODAY), "予定の件数は、予定の日付で数える（実績だけが範囲内の枠は数えない）");
  assert.equal(plans(d, S8_DAY), plans(without, S8_DAY), "過ぎた予定は予定の件数に入らない（今のまま）");
});

test("選んだ日の予定の今日の行: actual を持つ枠は「実績」の札と実績の時刻と、予定の時刻", () => {
  const d = load();
  Object.assign(s8(d), { date: TODAY, actual: { date: TODAY, start: "09:10", end: "10:10" } });
  const row = items(dayPlan(d)).find((x) => x.id === "AC-0001").html;
  assert.ok(row.includes('<span class="ktag act">実績</span>09:10–10:10<small class="muted">予定 09:00–10:00</small>'), row);
});

/* ---------- スケジュールの右の列（完全版。ToDo タブから移した部品） ---------- */
const TD_WEEK = "2026-10-19";
const TD_NOW = { date: TODAY, time: "10:20" };
const tdTask = (id, o = {}) => ({ id, title: id, projectId: "PX", status: "To Do", due: "2026-12-31", predecessors: [], sessions: [], ...o });
// AA-0001 期限超過（チェック 1/2）・AA-0002 今週に予定あり（未来の予定の枠 2 件・実績 30 分）・AA-0003 今週の期限（前のタスク待ち）・AA-0004 完了・AA-0005 完了（旧 Cancelled を読み替えた形）
const tdData = (reviews) => ({
  projects: [{ id: "PX", name: "案件X", status: "進行中" }], events: [], settings: {}, ...(reviews && { reviews }),
  tasks: [
    tdTask("AA-0001", { title: "超過のタスク", due: "2026-10-15", checklist: [{ id: "c1", text: "一", done: true }, { id: "c2", text: "二", done: false }] }),
    tdTask("AA-0002", { title: "予定のタスク", status: "In Progress", due: "2026-11-10", sessions: [
      { id: "S1", date: "2026-10-21", start: "13:00", end: "14:00", kind: "planned" },
      { id: "S2", date: TODAY, start: "15:00", end: "16:00", kind: "planned" },
      { id: "S3", date: TD_WEEK, start: "09:00", end: "09:30", kind: "actual" },
    ] }),
    tdTask("AA-0003", { title: "期限のタスク", due: "2026-10-23", predecessors: ["AA-0001"] }),
    tdTask("AA-0004", { title: "済みのタスク", status: "Done", due: TD_WEEK, doneAt: TD_WEEK }),
    tdTask("AA-0005", { title: "中止のタスク", status: "Done", due: "2026-10-21" }),
  ],
});
// 日表示の右の列の組は、既定で全部開く（個々の行の assert は、組の開閉と関係なく読めるように）。開閉そのものを見るテストは cgOpen: undefined を渡す
const cgAll = new Map([["overdue", true], ["due", true], ["scheduled", true], ["regd", true], ["done", true]]);
const tdHtml = (d, o = {}) => renderSideFull(d, TODAY, { week: TD_WEEK, now: TD_NOW, cgOpen: cgAll, ...o });
const rowIn = (html, id) => html.match(new RegExp(`<li[^>]*data-tdrow="${id}"[^]*?</li>`))?.[0] ?? "";
/** 候補（この週のタスク候補） */
const tdList = (html) => html.slice(html.indexOf('class="panel prio tdweek'));
const tdRow = (html, id) => rowIn(tdList(html), id);
/** 週表示の「選んだ日の予定」（dayPlanHtml）。日表示の右の列に、見ている日の予定の行は無い（時間軸の枠に出す）。o は tdHtml と同じ（o.day が見ている日） */
const tdPlan = (d, o = {}) => dayPlanHtml(d, TODAY, o.day ?? TODAY, { week: TD_WEEK, now: TD_NOW, ...o, weekView: true });
const tdTodayRow = (html, id) => rowIn(html, id);
/** 候補の「今日のタスクに登録済み」の組の短い行（regdRow） */
const tdRegdRow = (html, id) => html.match(new RegExp(`<li[^>]*data-regdrow="${id}"[^]*?</li>`))?.[0] ?? "";

test("右の列: 未完了の候補は理由の組に分かれ（組の中は rankTasks の順）、完了は「完了 N 件」の下で末尾。件名・プロジェクト名・状態・期限・進捗・予定と実績の分が出る。旧 Cancelled の件名と ID は出ない", () => {
  const html = tdHtml(tdData()), list = tdList(html);
  assert.equal(list.match(/<h3>/g)?.length, 4, "期限超過・今週の期限・この日に登録済み・完了（今週に予定ありは 0 件で出ない）");
  assert.ok(list.includes("完了 1 件 ▾</button>") && list.includes("この日に登録済み 1 件 ▾</button>") && !list.includes("<h3>完了</h3>"));
  const pos = (id) => Math.max(list.indexOf(`data-tdrow="${id}"`), list.indexOf(`data-regdrow="${id}"`)); // 登録済みの組は短い行（data-regdrow）
  const order = rankTasks(tdData(), TODAY).map((r) => r.taskId).filter((id) => pos(id) >= 0);
  assert.deepEqual(order, ["AA-0001", "AA-0003", "AA-0002"]);
  assert.ok(order.every((id, i) => i === 0 || pos(order[i - 1]) < pos(id)), "未登録は rankTasks の順。登録済み（AA-0002。今日に枠がある）は、そのあと");
  assert.ok(pos("AA-0002") > list.indexOf("<h3>この日に登録済み"), "登録済みの組");
  assert.ok(pos("AA-0004") > list.indexOf("完了 1 件") && list.indexOf("完了 1 件") > pos("AA-0002"), "完了は末尾");
  const r1 = tdRow(html, "AA-0001"), r3 = tdRow(html, "AA-0003");
  for (const s of ["超過のタスク", "案件X", "To Do", "10/15", "1/2"]) assert.ok(r1.includes(s), s);
  for (const s of ["期限のタスク", "To Do", "10/23", "予定 <b class=\"mono\">0</b> 分", "実績 <b class=\"mono\">0</b> 分"]) assert.ok(r3.includes(s), `${s}: ${r3}`);
  for (const s of ["予定のタスク", "In Progress", "11/10", "予定 <b class=\"mono\">60</b> 分"]) assert.ok(tdTodayRow(tdPlan(tdData()), "AA-0002").includes(s), `選んだ日の予定の行 ${s}`); // 登録済みのタスクの詳しい行は、週表示の「選んだ日の予定」の行（日表示は時間軸の枠）
  assert.ok(tdRow(html, "AA-0004").includes("Done"));
  assert.ok(!html.includes("中止のタスク"), "完了（旧 Cancelled）の AA-0005 は出ない");
  assert.ok(!TASK_ID.test(visibleText(html)), visibleText(html).match(TASK_ID)?.[0]);
  assert.ok(!TASK_ID.test(visibleText(tdHtml(tdData(), { plan: { key: "AA-0001", start: "10:30", minutes: 60 } }))), "入力欄にも ID は出ない");
});

test("右の列: 各候補の行に理由（td-why）が「・」でつないで出る。予定ありの組の行は先頭に「今週に予定あり」。完了の行と選んだ日の予定には出ない", () => {
  const html = tdHtml(tdData());
  const why = (id) => tdRow(html, id).match(/<div class="td-why">([^]*?)<\/div>/)?.[1];
  assert.ok(!why("AA-0001").includes("期限超過"), "期限超過は札にして、理由の文章からは除く");
  assert.ok(!tdRow(html, "AA-0001").includes("latebadge") && tdRow(html, "AA-0001").includes("（5 日超過）"), "日表示の候補に期限超過の札は無い。期限の日数は残る");
  assert.ok(why("AA-0003").startsWith("前のタスク待ち・"), why("AA-0003"));
  assert.ok(tdRegdRow(html, "AA-0002") && !tdRegdRow(html, "AA-0002").includes("td-why"), "登録済みの行（AA-0002）には、理由を出さない");
  assert.ok(tdRow(html, "AA-0003").indexOf("td-why") >= 0 && tdRow(html, "AA-0003").indexOf("td-why") < tdRow(html, "AA-0003").indexOf("td-meta"), "td-meta の上");
  assert.ok(!tdRow(html, "AA-0004").includes("td-why"));
  assert.ok(!tdPlan(tdData()).includes("td-why"));
  assert.ok(!TASK_ID.test(visibleText(html)));
});

test("右の列: 別の週を見ても、候補の並びは今日の点数の順", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "来週のタスク", due: "2026-10-27" }));
  const html = tdHtml(d, { week: "2026-10-26" }), list = tdList(html);
  assert.ok(list.includes('data-tdrow="AA-0006"') && !list.includes("<h3>期限超過</h3>"));
  const ids = [...list.matchAll(/data-tdrow="(AA-\d+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 2 && ids.includes("AA-0006") && ids.includes("AA-0001"), ids.join(","));
  const rank = rankTasks(d, TODAY).map((r) => r.taskId);
  assert.deepEqual(ids, rank.filter((id) => ids.includes(id)));
});

test("右の列: 前のタスク待ちの行に「前のタスク待ち」", () => {
  const html = tdHtml(tdData());
  assert.ok(tdRow(html, "AA-0003").includes("前のタスク待ち"));
  assert.ok(!tdRow(html, "AA-0001").includes("前のタスク待ち"));
});


test("選んだ日の予定の行（今日の枠あり）は、今日の実績がある行に ✓ のバッジ（今日の分は記録済み）と薄い背景", () => {
  const l = tdTodayRow(tdPlan(tdData()), "AA-0002");
  assert.ok(!l.includes("今日の分は記録済み") && !l.includes("regchk"), "実績が無ければバッジは無い");
  const d = tdData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S9", kind: "actual", date: TODAY, start: "08:00", end: "09:00" });
  const done = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(done.includes("今日の分は記録済み") && !done.includes("今日の分は" + "完了") && done.includes('class="td-row tkrow part"'), done);
  assert.ok(!tdRow(tdHtml(d), "AA-0002").includes("今日の分は記録済み"), "右の列には出ない");
});

test("選んだ日の予定の行の、実績のある枠に「実績修正」（data-actfix）。実績の無い枠・右の列の行には出ない。「実績を外す」のボタン（data-tdactclear）は行に無い", () => {
  const d = tdData();
  const t = d.tasks.find((x) => x.id === "AA-0002");
  t.sessions.push({ id: "S9", kind: "actual", date: TODAY, start: "08:00", end: "09:00" });
  const html = tdHtml(d), l = tdTodayRow(tdPlan(d), "AA-0002");
  assert.equal(count(l, /data-actfix="/g), 1, "実績のある枠だけ");
  assert.ok(l.includes('data-actfix="S9"') && l.includes(">実績修正<"), l);
  assert.ok(!tdRow(html, "AA-0002").includes("data-actfix"), "右の列には出ない");
  assert.ok(!tdTodayRow(tdPlan(tdData()), "AA-0002").includes("data-actfix"), "実績が無ければ出ない");
  assert.ok(!html.includes("data-tdactclear") && !l.includes("data-tdactclear"), "実績を外すのボタンは無い");
});

test("遅れの札: 期限超過・回答予定日の超過は、スケジュールの右の列・選んだ日の予定の行に札と帯（li.late）、ガントの期限に「▲ N 日超過」、リストの期限・待ち先の欄に注記。遅れが無い行には出ない", () => {
  const d = tdData();
  const t = d.tasks.find((x) => x.id === "AA-0002");
  t.status = "Waiting"; t.waitingOn = { party: "ベンダーX", since: "2026-10-01", expected: "2026-10-15" };
  const html = tdHtml(d);
  assert.ok(tdTodayRow(tdPlan(d), "AA-0002").includes('class="latebadge">回答予定 ▲ 5 日超過'));
  for (const row of [tdTodayRow(tdPlan(d), "AA-0002"), rowIn(renderWeekSide(d, TODAY, { week: TD_WEEK, now: TD_NOW }), "AA-0001")]) { // 遅れの札は、状態の札の左（選んだ日の予定・週表示のこの週のタスク候補。日表示の候補は期限超過の札が無い）
    const b = row.indexOf('class="latebadge"'), s = row.search(/<span class="pill [a-z]+">(✓ )?(To Do|In Progress|Waiting|Done)<\/span>/);
    assert.ok(b > 0 && s > 0 && b < s, row);
  }
  assert.ok(!tdRow(html, "AA-0003").includes("latebadge") && !tdRow(html, "AA-0003").includes('td-row late'), "遅れの無い行");
  const w = withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-15" });
  const a3 = w.tasks.find((x) => x.id === "AA-0003"); a3.start = "2026-10-01"; a3.due = "2026-10-18"; // 期限を 2 日過ぎた Waiting
  const g = gantt(w, ["AA"]);
  assert.match(g, /class="g-due mono lt"[^>]*>[^<]*▲ 2 日超過/, "ガントの期限");
  const l = renderProjects(w, TODAY, { filter: "AA", view: "list" });
  assert.ok(l.includes("class=\"latenote\">▲") && l.includes("class=\"latenote\">▲ 5 日超過"), "リストの期限・待ち先の欄");
});

test("右の列: この日に登録済みの候補（見ている日に枠がある未完了のタスク）は、末尾の組「この日に登録済み（N 件）」に、✓・「もう 1 枠入れる」の短い行で出る。枠の時刻・件名の編集は時間軸の枠（週表示は選んだ日の予定の行）に出る。理由は出さない。未登録の行には出ない", () => {
  const html = tdHtml(tdData()), list = tdList(html);
  const r = tdRegdRow(html, "AA-0002");
  assert.ok(r.includes('class="regchk"') && r.includes("もう 1 枠入れる"), r);
  assert.ok(!r.includes("td-why") && !r.includes(">今日へ<") && !r.includes("data-gedit") && !r.includes("td-slots"), "理由・「今日へ」・編集・枠の時刻は出ない（枠・選んだ日の予定の行と二重にしない）");
  const t = tdTodayRow(tdPlan(tdData()), "AA-0002");
  assert.ok(t.includes('data-gedit="AA-0002"') && t.includes("td-slots"), "枠の時刻・「編集」は選んだ日の予定の行");
  const f = tdRow(html, "AA-0001");
  assert.ok(!f.includes("regchk") && f.includes(">今日へ<") && !f.includes("もう 1 枠入れる") && !f.includes("td-slots"), "未登録の行");
  assert.ok(r.includes('data-tdplan="AA-0002"'), "「もう 1 枠入れる」は、「今日へ」と同じ入力欄を開く");
  const none = tdHtml(tdData({}), { week: "2026-10-26" });
  assert.ok(!list.includes("登録済み（2"), "件数は、登録済みの行の数");
  assert.ok(!none.includes("<h3>この日に登録済み") || none.includes("登録済み（"), "組は、行があるときだけ");
});

test("右の列: 件名（data-gedit。ガントと同じく、押すと窓を開く）。「編集」のボタンは無い。Done の行にも出る。行の下に編集欄は出さない", () => {
  const html = tdHtml(tdData());
  for (const id of ["AA-0001", "AA-0003", "AA-0004"]) assert.ok(tdRow(html, id).includes(`data-gedit="${id}"`), id);
  assert.ok(tdTodayRow(tdPlan(tdData()), "AA-0002").includes('data-gedit="AA-0002"'), "登録済みのタスクは選んだ日の予定の行");
  assert.match(tdRow(html, "AA-0001"), /<button class="td-title g-name" data-gedit="AA-0001"[^>]*>[^<]+<\/button>/, "件名がボタン（ガントの g-name と同じ見た目）");
  assert.ok(!html.includes(">編集</button>"), "「編集」のボタンは無い");
  assert.ok(!html.includes("data-tdedit") && !html.includes("data-tedit"), "行の下の編集欄・旧い属性は無い");
});

test("右の列: 来週を表示しても、期限が今日以降のタスクに「期限超過」は出ない。期限が昨日までのタスクには出る", () => {
  const open = (id) => tdRow(tdHtml(tdData(), { week: "2026-10-26" }), id);
  const ok = open("AA-0003"); // 期限 10/23（今日 10/20 より後）。来週の月曜日（10/26）より前
  assert.ok(!ok.includes("期限超過"), ok);
  assert.ok(open("AA-0001").includes("td-row late") && open("AA-0001").includes("（5 日超過）"), "期限が過去のタスクには出る（日表示の候補は、札でなく左の線と期限の日数）");
  assert.ok(rowIn(renderWeekSide(tdData(), TODAY, { week: "2026-10-26", now: TD_NOW }), "AA-0001").includes('class="latebadge">期限超過'), "週表示は札が残る");
});


/** 稼働タブ（プロジェクト別の完了・進捗と、期間のタスクの表） */
const wlHtml = (d, o = {}) => renderWorkload(d, TODAY, { period: "week", date: TODAY, now: TD_NOW, ...o });
const tasksPart = (html) => html.slice(html.indexOf("<h2>タスク</h2>"));
const trOf = (html, t) => html.split("<tr").find((x) => x.includes(t)) ?? "";

test("右の列: 週の移動（data-tdweek・data-tdweek-today）は残り、週の見返しは出ない（稼働タブへ移した）", () => {
  const html = renderWeekSide(tdData({ [TD_WEEK]: "会議が多い週" }), TODAY, { week: TD_WEEK, now: TD_NOW });
  for (const a of ['data-tdweek="-1"', 'data-tdweek="1"', "data-tdweek-today", "10/19〜10/25"]) assert.ok(a && html.includes(a), a);
  for (const s of ["週の見返し", "tdreview", "data-tdnote", "会議が多い週", "td-sum"]) assert.ok(!html.includes(s), s);
});

test("renderWorkload: 見返しの見出し・完了の文・気づきの欄は出ない（過去の気づきがデータにあっても）", () => {
  const html = wlHtml(tdData({ [TD_WEEK]: "会議が多い週" }));
  for (const s of ["週の見返し", "tdreview", "data-tdnote", "会議が多い週", "td-sum", "td-note", "気づき", "に対して実績"]) assert.ok(!html.includes(s), s);
  assert.ok(!/完了 \d+ \/ \d+ 件/.test(html));
});

test("renderWorkload: プロジェクト別の表に「完了」「消化率」の列。n / m 件、合計の行に合計、0 件は —", () => {
  const html = wlHtml(tdData());
  assert.match(html, /<th class="num">完了<\/th><th title="下の「タスク」の表のタスクだけで数えます">10\/19〜10\/25の消化率<\/th>/);
  assert.ok(!html.includes("<th>進捗</th>"));
  const px = trOf(html, "案件X");
  assert.ok(px.includes("1 / 4 件"), px); // 週: 超過・予定・期限・完了の 4 件のうち 1 件
  assert.ok(px.includes('class="wl-prog"') && px.includes("25.0%") && px.includes("25%"), px);
  const foot = html.slice(html.indexOf("<tfoot>"));
  assert.ok(foot.includes("1 / 4 件"), foot);
  const d = tdData(); d.projects.push({ id: "PY", name: "案件Y", status: "進行中" });
  const py = trOf(wlHtml(d), "案件Y");
  assert.ok(py.includes("—") && !py.includes(" 件"), py);
});

test("renderWorkload: プロジェクト未設定の行にも完了・進捗が出る（projectId なし・存在しない projectId を寄せる）", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "無所属", projectId: null, due: "2026-10-22" }), tdTask("AA-0007", { title: "迷子", projectId: "ZZ", status: "Done", doneAt: TD_WEEK }));
  const html = wlHtml(d);
  const un = trOf(html, "プロジェクト未設定");
  assert.ok(un.includes("1 / 2 件"), un);
  assert.ok(html.slice(html.indexOf("<tfoot>")).includes("2 / 6 件"));
  assert.ok(!html.includes("ZZ"), "ID は出ない");
});

test("renderWorkload: 「タスク」の表（プロジェクト・タスク・チェック・進捗率・予定・実績）。期間（日・週・月）で範囲が変わる", () => {
  const html = tasksPart(wlHtml(tdData()));
  assert.match(html, /<th>プロジェクト<\/th><th>タスク<\/th><th class="num">チェック<\/th><th class="num">進捗率<\/th><th class="num">予定<\/th><th class="num">実績<\/th>/);
  const t1 = trOf(html, "超過のタスク"), t2 = trOf(html, "予定のタスク");
  assert.ok(t1.includes("案件X") && t1.includes("1 / 2") && t1.includes("50%") && t1.includes("0 分"), t1);
  assert.ok(t2.includes("—") && t2.includes("0%") && t2.includes("120 分") && t2.includes("30 分"), t2);
  assert.ok(!html.includes("中止のタスク"));
  const names = (o) => ["超過のタスク", "予定のタスク", "期限のタスク", "済みのタスク"].filter((n) => tasksPart(wlHtml(tdData(), o)).includes(n));
  assert.deepEqual(names({ period: "day" }), ["超過のタスク", "予定のタスク"]);
  assert.deepEqual(names({ period: "week" }), ["超過のタスク", "予定のタスク", "期限のタスク", "済みのタスク"]);
  assert.deepEqual(names({ period: "month" }), ["超過のタスク", "予定のタスク", "期限のタスク", "済みのタスク"]);
  assert.deepEqual(names({ period: "week", date: "2026-10-26" }), ["超過のタスク", "期限のタスク"], "来週: 超過と、期限が範囲の終わり以前のもの（期限の過ぎた今日以降のもの）");
});

test("renderWorkload: タスクの表のプロジェクトは名前。未設定・存在しない projectId は「プロジェクトなし」。0 件は文だけで表は出ない", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "無所属", projectId: null, due: "2026-10-22" }), tdTask("AA-0007", { title: "迷子", projectId: "ZZ", due: "2026-10-22" }));
  const html = tasksPart(wlHtml(d));
  assert.ok(trOf(html, "無所属").includes("プロジェクトなし") && trOf(html, "迷子").includes("プロジェクトなし"));
  assert.ok(!html.includes("ZZ"));
  const empty = tasksPart(wlHtml({ ...tdData(), tasks: [] }));
  assert.ok(empty.includes('<p class="muted">この期間のタスクはありません。</p>') && !empty.includes("<table"), empty);
});

test("右の列: 件名・プロジェクト名・チェックの項目は esc() される", () => {
  const d = tdData();
  d.projects[0].name = "<b>&";
  Object.assign(d.tasks[0], { title: "<b>&" });
  d.tasks[0].checklist[0].text = "<b>&";
  const html = tdHtml(d, { plan: { key: "AA-0001", start: "10:30", minutes: 60 } });
  assert.ok(!html.includes("<b>&"), "生のタグが無い");
  assert.ok(html.includes("&lt;b&gt;&amp;"));
});

test("renderWorkload: タスクの表の件名・プロジェクト名は esc() される", () => {
  const d = tdData();
  Object.assign(d.tasks[0], { title: "<b>&" });
  d.projects[0].name = "<i>&";
  const rv = tasksPart(wlHtml(d));
  assert.ok(!rv.includes("<b>&") && !rv.includes("<i>&"), "生のタグが無い");
  assert.ok(rv.includes("</button> &lt;b&gt;&amp; <button") && rv.includes("<td>&lt;i&gt;&amp;</td>"), rv);
});

test("右の列: 週にタスクが無ければ、一覧は案内だけ。稼働タブのタスクの表は 0 件で、例外にならない", () => {
  const html = tdHtml({ ...tdData(), tasks: [] });
  assert.ok(!html.includes("data-tdrow=") && html.includes("この週のタスクはありません"));
  const rv = wlHtml({ ...tdData(), tasks: [] });
  assert.ok(rv.includes("この期間のタスクはありません。") && rv.includes("0 / 0 件") === false && rv.slice(rv.indexOf("<tfoot>")).includes("—"), rv);
});

test("右の列: 『この週のタスク候補』の見出しが出る。古い見出し「この週のタスク」「今日の ToDo」は無い", () => {
  const html = tdHtml(tdData());
  assert.ok(html.includes('<h2 id="h-rk">この週のタスク候補</h2>'));
  assert.ok(!html.includes("<h2>この週のタスク</h2>") && !html.includes("今日の ToDo"));
  assert.ok(html.startsWith('<div class="side full dayright">') && !html.includes("tdcols"), "右の領域（ToDo タブの tdcols は無い）");
});

test("選んだ日の予定の行に、今日の枠の時刻と札（予定・未確認・実績）と、候補と同じ部品が出る。ID は出ない。未完了は最初の枠の開始順、Done は末尾", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "朝のタスク", sessions: [
    { id: "S6", date: TODAY, start: "08:00", end: "09:00", kind: "planned" },
    { id: "S7", date: TODAY, start: "09:00", end: "09:30", kind: "actual" },
  ] }));
  d.tasks.push(tdTask("AA-0007", { title: "済んだ今日のタスク", status: "Done", sessions: [{ id: "S8", date: TODAY, start: "07:00", end: "07:30", kind: "planned" }] }));
  const html = tdPlan(d), col = html;
  const order = ["AA-0006", "AA-0002", "AA-0007"].map((id) => col.indexOf(`data-tdrow="${id}"`));
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], order.join(","));
  assert.ok(!col.includes('data-tdrow="AA-0001"') && !col.includes("中止のタスク"), "今日の枠が無いタスク・完了（旧 Cancelled）は出ない");
  const a = tdTodayRow(html, "AA-0006"), b = tdTodayRow(html, "AA-0002");
  assert.ok(a.includes('<span class="ktag unconf">未確認</span>08:00–09:00'), a);
  assert.ok(a.includes('<span class="ktag act">実績</span>09:00–09:30'), a);
  assert.ok(b.includes('<span class="ktag plan">予定</span>15:00–16:00'), b);
  for (const s of ["予定のタスク", "案件X", "In Progress", "11/10", "予定 <b class=\"mono\">60</b> 分", "実績 <b class=\"mono\">0</b> 分"]) assert.ok(b.includes(s), `${s}: ${b}`);
  const c = tdTodayRow(html, "AA-0007");
  assert.ok(c.includes("closed"), "Done の行は閉じた見た目");
  assert.ok(!TASK_ID.test(visibleText(col)), visibleText(col).match(TASK_ID)?.[0]);
});

test("選んだ日の予定: 今日の予定の枠で、実績が別の日にあるものは、未確認にせず、実績の日付つきで出す。同じ日の実績は日付なし", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "前倒しのタスク", sessions: [
    { id: "S6", date: TODAY, start: "08:00", end: "09:00", kind: "planned", actual: { date: "2026-10-19", start: "09:00", end: "10:00" } },
    { id: "S7", date: TODAY, start: "09:00", end: "09:30", kind: "planned", actual: { date: TODAY, start: "09:05", end: "09:30" } },
  ] }));
  const a = tdTodayRow(tdPlan(d), "AA-0006");
  assert.ok(!a.includes("未確認"), a);
  assert.ok(a.includes('<span class="ktag act">実績</span>10/19 09:00–10:00<small class="muted">予定 08:00–09:00</small>'), a);
  assert.ok(a.includes('<span class="ktag act">実績</span>09:05–09:30<small class="muted">予定 09:00–09:30</small>'), a);
});

test("右の列: 週の移動（data-tdweek・data-tdweek-today・M/D〜M/D の週）は、週表示の右の列の「この週のタスク候補」の見出しの下にあり、日表示の右の領域には無い", () => {
  const html = renderWeekSide(tdData(), TODAY, { week: TD_WEEK, now: TD_NOW });
  for (const a of ['data-tdweek="-1"', 'data-tdweek="1"', "data-tdweek-today", "10/19〜10/25 の週"]) assert.ok(html.includes(a), a);
  assert.ok(html.indexOf("この週のタスク候補</h2>") >= 0 && html.indexOf("この週のタスク候補</h2>") < html.indexOf("data-tdweek="), "見出しの下");
  assert.ok(!tdHtml(tdData()).includes("data-tdweek"), "日表示の右の領域には週の移動が無い");
});

test("選んだ日の予定: 今日の枠のあるタスクが無いとき、空の文が出る", () => {
  const d = tdData();
  d.tasks = d.tasks.filter((t) => t.id !== "AA-0002");
  const col = tdPlan(d);
  assert.ok(col.includes("この日に予定のあるタスクはありません") && !col.includes("data-tdrow="), col);
});

test("右の列: 表示中の週が今日の週でなくても、候補は表示中の週のまま", () => {
  const html = tdHtml(tdData(), { week: "2026-11-02" });
  assert.ok(!tdList(html).includes("AA-0002"), "候補は表示中の週のまま");
});


test("撤去: prio.js は renderTodayTodos を export しない。右の列（スケジュールの完全版）に「今日の ToDo」「ToDo」が出ない", () => {
  assert.equal(prioModule.renderTodayTodos, undefined);
  const d = load();
  for (const html of [sched(d, { now: NOW }), renderSideFull(tdData(), TODAY, { week: TD_WEEK, now: TD_NOW })]) {
    assert.ok(!html.includes("ToDo") && !html.includes("todaytodos"));
  }
});


test("受入 12: retimeForm の「この枠を削除」は、確認を出さない（押すとすぐ実行するボタン data-delsess だけ。確認の文・「削除する」「やめる」は無い）", () => {
  const plan = { id: "S95", title: "件名", kind: "planned", date: S8_DAY, start: "13:00", end: "14:30" };
  const html = retimeForm(plan);
  assert.match(html, /<button type="button" class="btn sm danger" data-delsess="S95">この枠を削除<\/button>/);
  assert.ok(!html.includes("data-unday") && !html.includes("この日から外す"), "「この日から外す」は無い");
  assert.ok(!html.replace(/<[^>]*>/g, "").includes("S95"), "ID は画面の文字に出ない");
  for (const k of ["この枠だけ削除します", "候補へ戻ります", ">削除する<", ">やめる<", "data-delsessask", "data-delsessok", "data-delsessno"]) assert.ok(!html.includes(k), k);
  const act = retimeForm({ ...plan, actual: { date: S8_DAY, start: "13:00", end: "14:00" } });
  assert.match(act, /data-delsess="S95" disabled title="実績のある枠の予定は変えられません。実績を外すと変えられます"/);
  assert.ok(act.includes('<span class="note">実績のある枠の予定は変えられません。実績を外すと変えられます</span>'), act);
});

test("今日の未確認をまとめて予定どおりにする: ボタン（data-bulkact）は、今日を含む表示で、今日の未確認の作業枠があるときだけ出る。過去の日・完了済みのタスク・未確認でない枠は対象に入らない", () => {
  const d = load();
  const put = (id, sid, date, start, end) => d.tasks.find((t) => t.id === id).sessions.push({ id: sid, date, start, end, kind: "planned" });
  assert.ok(!sched(d, { view: "day", date: TODAY }).includes("data-bulkact"), "今日の未確認が無い");
  put("AA-0005", "S80", "2026-10-19", "08:00", "09:00"); // 過去の日の未確認
  put("AA-0001", "S81", TODAY, "06:00", "07:00"); // 完了済みのタスク
  put("AA-0006", "S82", TODAY, "13:00", "14:00"); // まだ過ぎていない
  assert.ok(!/data-bulkact[ >]/.test(sched(d, { view: "week", date: TODAY })), "対象が 0 件（過去の日・完了済み・未来）ではボタンを出さない");
  put("AA-0004", "S83", TODAY, "07:00", "08:00");
  const html = sched(d, { view: "week", date: TODAY });
  assert.ok(/data-bulkact[ >]/.test(html), html);
  assert.ok(!/data-bulkact[ >]/.test(sched(d, { view: "day", date: "2026-10-19" })), "今日を含まない表示では出さない");
  assert.ok(!html.includes("data-bulkactok"), "確認は、ボタンを押すまで出ない");
});

test("今日の未確認をまとめて予定どおりにする: 確認（bulkAct）は、対象の枠の一覧（時刻・件名）と、状態の変化の 1 行（To Do・Waiting があるときだけ）、「対象外 N 件」（完了済みの枠があるときだけ）を出す", () => {
  const d = load();
  const put = (id, sid, start, end) => d.tasks.find((t) => t.id === id).sessions.push({ id: sid, date: TODAY, start, end, kind: "planned" });
  put("AA-0004", "S83", "07:00", "08:00"); // To Do
  put("AA-0005", "S84", "08:30", "09:00"); // In Progress
  put("AA-0001", "S81", "06:00", "07:00"); // Done
  const html = sched(d, { view: "day", date: TODAY, bulkAct: true });
  const box = html.slice(html.indexOf('id="mtgslot"'), html.indexOf('id="calslot"'));
  assert.ok(box.includes("2 件") && box.includes("07:00–08:00") && box.includes("08:30–09:00") && box.includes(d.tasks.find((t) => t.id === "AA-0004").title), box);
  assert.ok(!box.includes("06:00–07:00"), "完了済みのタスクの枠は一覧に入れない");
  assert.ok(box.includes("To Do・Waiting のタスクは In Progress になります（Waiting は待ち先の記録も外れます）"), "状態の変化の注意");
  assert.ok(box.includes("対象外 1 件"), "完了済みの枠");
  assert.ok(box.includes('data-bulkactok') && box.includes('data-bulkactno') && box.includes("やめる"));
  assert.ok(!html.slice(0, html.indexOf('id="mtgslot"')).includes("data-bulkactok"));
  // To Do・Waiting が無く、完了済みの枠も無いときは、2 つの行を出さない
  const e = load();
  e.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S85", date: TODAY, start: "08:30", end: "09:00", kind: "planned" });
  const eb = sched(e, { view: "day", date: TODAY, bulkAct: true });
  assert.ok(eb.includes("data-bulkactok") && !eb.includes("In Progress になります") && !eb.includes("対象外"), eb);
  assert.ok(!sched(load(), { view: "day", date: TODAY, bulkAct: true }).includes("data-bulkactok"), "対象が無ければ確認は出ない");
});

test("renderProjects: 絞り込み（q・status）中は、リストもガントも、該当しないタスクの行と 0 件のグループ見出しを出さない。⠿ は出ない。進捗は全タスクのまま。条件が空なら変更前と同じ", () => {
  const d = load();
  const rowId = { list: (id) => `data-row="${id}"`, gantt: (id) => `data-gt="${id}"` };
  const grpCount = { list: (h) => count(h, /class="grp-tr"/g), gantt: (h) => count(h, /class="g-row g-grp"/g) };
  for (const view of ["list", "gantt"]) {
    const base = (o = {}) => renderProjects(d, TODAY, { filter: "AA", view, window: "m6", ...o });
    const all = base();
    assert.equal(base({ q: "", status: "" }), all, `${view}: 条件が空なら同じ`);
    assert.ok(all.includes("data-mvh="), `${view}: 絞り込まないときは ⠿ がある`);
    const f = base({ q: " ベンダーx " }); // 待ち先（大文字小文字・前後の空白は無視）と件名の両方に当たる AA-0003 だけ
    assert.ok(f.includes(rowId[view]("AA-0003")), `${view}: 当たる行`);
    for (const id of ["AA-0001", "AA-0004", "AA-0007"]) assert.ok(!f.includes(rowId[view](id)), `${view}: ${id} は出ない`);
    assert.ok(!f.includes("data-mvh=") && !f.includes("data-mvgrp="), `${view}: 絞り込み中は ⠿ と並べ替えの落とし先を出さない`);
    assert.ok(all.includes("data-mvsec=") && !f.includes("data-mvsec="), `${view}: 見出しの ⠿ も、絞り込み中は出さない`);
    assert.ok(grpCount[view](f) < grpCount[view](all), `${view}: 0 件のグループ見出しは隠す`);
    const done = base({ status: "Done" });
    assert.ok(done.includes(rowId[view]("AA-0001")) && done.includes(rowId[view]("AA-0002")) && !done.includes(rowId[view]("AA-0003")), `${view}: 状態`);
    const byId = base({ q: "AA-0003" }); // ID では探せない
    assert.ok(!byId.includes(rowId[view]("AA-0003")) && byId.includes("該当なし"), `${view}: ID は対象外。0 件のプロジェクトは見出しだけ残して「該当なし」`);
    assert.ok(byId.includes('aria-label="' + d.projects[0].name + '"'), `${view}: プロジェクトの見出しは残る`);
  }
  const prog = (h) => /全体の消化率 <b class="mono">([^<]*)<\/b>/.exec(h)?.[1];
  const l = (o) => renderProjects(d, TODAY, { filter: "AA", view: "list", ...o });
  assert.equal(prog(l({ q: "ベンダー" })), prog(l()), "進捗は全タスクで数える");
  assert.ok(l({ q: "ベンダー" }).includes(`data-del2note="プロジェクトと配下のタスク ${d.tasks.filter((t) => t.projectId === "AA").length} 件を削除します"`), "プロジェクトの削除の件数は、絞り込みによらず全タスク");
});

test("renderProjects: 絞り込み中は、グループの「＋」（追加の入口）を出さない（追加した行が絞り込みで隠れて、追加できていないように見えるため）", () => {
  const d = load();
  for (const [view, at] of [["list", "data-addat"], ["gantt", "data-gopen"]]) {
    assert.ok(renderProjects(d, TODAY, { filter: "AA", view, window: "m6" }).includes(at), `${view}: 絞り込まないときはある`);
    assert.ok(!renderProjects(d, TODAY, { filter: "AA", view, window: "m6", q: "ベンダー" }).includes(at), `${view}: 絞り込み中は出さない`);
  }
});

test("renderProjects: 検索欄（data-tq）・状態のプルダウン（data-tstatus）は上の帯の 1 行（.ptool-row）に出る。入力した値と選んだ状態が入り、絞り込み中だけ解除の「×」（data-tclear）が出る。", () => {
  const d = load();
  for (const view of ["list", "gantt"]) {
    const html = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    const tool = html.slice(html.indexOf('<div class="toolbar ptool">'), html.indexOf('<div class="cols'));
    const end = tool.slice(tool.indexOf('<div class="ptool-row">'));
    assert.ok(end.includes("data-tq") && end.includes("data-tstatus") && !end.includes("data-tclear"), view);
    assert.ok(/data-tq[^>]*value=""/.test(end));
    const on = renderProjects(d, TODAY, { filter: "all", view, window: "m6", q: "ベンダー<", status: "Waiting" });
    const end2 = on.slice(on.indexOf('<div class="ptool-row">'), on.indexOf('<div class="cols'));
    assert.ok(end2.includes('value="ベンダー&lt;"') && /<option value="Waiting" selected>/.test(end2) && end2.includes("data-tclear"), end2);
    assert.ok(!end2.includes('ベンダー<"'), "エスケープ");
  }
});

test("今日の未確認をまとめて予定どおりにする: bulkAct に枠の ID の配列を渡すと、確認を開いた時点のその枠だけを一覧に出す（あとから未確認になった枠は出さない）", () => {
  const d = load();
  const put = (id, sid, start, end) => d.tasks.find((t) => t.id === id).sessions.push({ id: sid, date: TODAY, start, end, kind: "planned" });
  put("AA-0004", "S83", "07:00", "08:00"); put("AA-0005", "S84", "08:30", "09:00");
  const box = (o) => { const h = sched(d, { view: "day", date: TODAY, bulkAct: o }); return h.slice(h.indexOf('id="mtgslot"'), h.indexOf('id="calslot"')); };
  const b = box(["S83"]);
  assert.ok(b.includes("1 件") && b.includes("07:00–08:00") && !b.includes("08:30–09:00"), b);
  assert.ok(box(true).includes("2 件"), "true は全部");
});


// ---- 現在時刻の線・いまのブロック・今日の強調 ----
const blkTag = (h, a) => new RegExp(`<div class="blk[^>]*${a}[^>]*>`).exec(h)?.[0] ?? "";
const nowD = (time, date = TODAY) => ({ date, time });
const mtgAt = (d, id, start, end, extra = {}) => Object.assign(d.events.find((e) => e.id === id), { date: TODAY, start, end, ...extra });
const wk = (d, now, o = {}) => renderSchedule(d, TODAY, { view: "week", date: TODAY, now, ...o });
const dayv = (d, now, o = {}) => renderSchedule(d, TODAY, { view: "day", date: TODAY, now, ...o });

test("現在時刻の線: 週表示は、今日が表示中の週にあるとき全部の列に 1 本ずつ（同じ高さ・同じ見た目）。今日が週に無いと出ない。日表示は今までどおり", () => {
  const d = noSessions();
  const h = wk(d, nowD("10:15"));
  const lines = h.match(/<span class="nowline[^"]*"[^>]*>/g) ?? [];
  assert.equal(lines.length, 7);
  assert.equal(new Set(lines.map((l) => /top:([^";]+)/.exec(l)[1])).size, 1, "全部の列で同じ高さ");
  const cols = h.split(/(?=<div class="col dz)/).slice(1);
  assert.equal(cols.length, 7);
  for (const c of cols) assert.equal((c.match(/class="nowline/g) ?? []).length, 1, "列ごとに 1 本");
  assert.ok(lines.every((l) => l.startsWith('<span class="nowline" ')), "どの列も同じ class（off などの違いを付けない）");
  assert.ok(cols.every((c) => c.includes("現在 10:15")));
  assert.ok(!wk(d, nowD("10:15"), { date: "2026-10-27" }).includes('class="nowline'), "今日が週に無い");
  assert.equal((dayv(d, nowD("10:15")).match(/class="nowline/g) ?? []).length, 1);
  assert.ok(dayv(d, nowD("10:15")).includes('class="nowline"'));
  assert.ok(!dayv(d, nowD("10:15"), { date: "2026-10-21" }).includes('class="nowline'), "日表示で今日以外");
});

test("いまのブロック: 今を含む枠・会議に class now と「いま」。開始ちょうどは付き、終了ちょうどは付かない", () => {
  for (const view of [wk]) {
    const d = noSessions();
    mtgAt(d, "m1", "10:00", "11:00"); mtgAt(d, "m2", "09:00", "10:15");
    const h = view(d, nowD("10:15"));
    assert.match(blkTag(h, 'data-mtg="m1"'), /class="blk mtg[^"]*\bnow\b/);
    assert.ok(/data-mtg="m1"[^>]*><span class="tm"><b class="nw">いま<\/b> 10:00-11:00/.test(h), "いま は時刻の前");
    assert.doesNotMatch(blkTag(h, 'data-mtg="m2"'), /\bnow\b/, "終了ちょうど");
    mtgAt(d, "m1", "10:15", "11:00");
    assert.match(blkTag(view(d, nowD("10:15")), 'data-mtg="m1"'), /\bnow\b/, "開始ちょうど");
  }
});

test("日表示の枠: 今を含む枠・会議に class now と、時刻の札の前に「いま」。開始ちょうどは付き、終了ちょうどは付かない", () => {
  const d = noSessions();
  mtgAt(d, "m1", "10:00", "11:00"); mtgAt(d, "m2", "09:00", "10:15");
  const h = dayv(d, nowD("10:15"));
  assert.match(blkTag(h, 'data-mtg="m1"'), /class="blk mtg[^"]*\bnow\b/);
  assert.ok(blkOf(h, 'data-mtg="m1"').includes('<span class="tm"><b class="nw">いま</b> 10:00-11:00'), blkOf(h, 'data-mtg="m1"'));
  assert.doesNotMatch(blkTag(h, 'data-mtg="m2"'), /\bnow\b/, "終了ちょうど");
  mtgAt(d, "m1", "10:15", "11:00");
  assert.match(blkTag(dayv(d, nowD("10:15")), 'data-mtg="m1"'), /\bnow\b/, "開始ちょうど");
});

test("いまのブロック: skip の会議・今日以外の日・今日でない now には付かない", () => {
  const d = noSessions();
  mtgAt(d, "m1", "10:00", "11:00", { skip: true });
  mtgAt(d, "m2", "09:00", "11:00", { confirmed: true, actual: { start: "12:00", end: "13:00" } });
  const h = dayv(d, nowD("10:15"), { showSkipped: true });
  assert.doesNotMatch(blkTag(h, 'data-mtg="m1"'), /\bnow\b/, "skip");
  assert.ok(!/class="blk[^"]*\bnow\b/.test(h) && !h.includes("いま"), "描いたブロック（実績 12:00-13:00）に今は入らない");
  const e = noSessions();
  mtgAt(e, "m1", "10:00", "11:00"); e.events = e.events.filter((x) => x.id === "m1");
  assert.doesNotMatch(wk(e, nowD("10:15", "2026-10-21")), /class="blk[^"]*\bnow\b/,"今日でない now");
  const o = noSessions();
  Object.assign(o.events.find((x) => x.id === "m1"), { date: "2026-10-21", start: "10:00", end: "11:00" });
  assert.doesNotMatch(blkTag(wk(o, nowD("10:15")), 'data-mtg="m1"'), /\bnow\b/, "今日以外の日のブロック");
});

test("いまのブロック: 実績を持つ枠・会議は、実績の時刻で判定する（予定 9-10・実績 10-11 で 10:15 なら付く。予定側の時刻では付かない）", () => {
  const d = withPlan({ id: "S9", date: TODAY, start: "09:00", end: "10:00", actual: { date: TODAY, start: "10:00", end: "11:00" } });
  for (const t of d.tasks) t.sessions = t.sessions.filter((s) => s.id === "S9");
  const h = dayv(d, nowD("10:15"));
  assert.match(blkTag(h, 'data-actbar="S9"'), /class="blk task act[^"]*\bnow\b/);
  assert.ok(blkOf(h, 'data-actbar="S9"').includes('<span class="tm"><b class="nw">いま</b> 実績 10:00-11:00'), blkOf(h, 'data-actbar="S9"'));
  assert.doesNotMatch(blkTag(dayv(d, nowD("09:30")), 'data-actbar="S9"'), /\bnow\b/, "予定の時刻は判定に使わない");
  const m = noSessions();
  mtgAt(m, "m1", "09:00", "10:00", { confirmed: true, actual: { start: "10:00", end: "11:00" } });
  assert.match(blkTag(dayv(m, nowD("10:15")), 'data-mact="m1"'), /\bnow\b/);
  assert.doesNotMatch(blkTag(dayv(m, nowD("09:30")), 'data-mact="m1"'), /\bnow\b/);
});

test("操作の行の題は、日表示・週表示とも .ttlbox で包む（左の組の幅をそろえ、窓の幅の境目で、右のボタンが週表示だけ折り返さないようにする）", () => {
  assert.ok(dayv(noSessions(), nowD("10:15"), { date: "2026-10-21" }).includes('<span class="ttlbox"><strong class="">'));
  assert.ok(wk(noSessions(), nowD("10:15")).includes('<span class="ttlbox"><strong class="">'));
});

test("今日の強調: 週表示は今日の見出しだけ .dh.t・今日の列だけ today。日表示は今日のときだけ見出しに印（dtt）", () => {
  const h = wk(noSessions(), nowD("10:15"));
  assert.equal((h.match(/class="dh t"/g) ?? []).length, 1);
  assert.equal((h.match(/class="col dz today/g) ?? []).length, 1);
  assert.ok(dayv(noSessions(), nowD("10:15")).includes('<span class="ttlbox"><strong class="dtt"'));
  assert.ok(!dayv(noSessions(), nowD("10:15"), { date: "2026-10-21" }).includes("dtt"));
  assert.ok(!wk(noSessions(), nowD("10:15"), { date: "2026-10-27" }).includes('class="dh t"'));
});

test("タスク追加の入口: 右の列にも、スケジュール画面の中にも、入力欄とボタンが無い（ヘッダーの「＋ 追加」の窓だけ）", () => {
  const d = load();
  const side = tdHtml(d);
  assert.ok(!side.includes("data-ug=") && !side.includes("data-addpop") && !side.includes("＋ 突発タスク"), "右の列には出ない");
  assert.ok(!sched(d).includes("data-addpop"), "画面の中にボタンは無い");
});

test("右の列: 未完了の候補の行に「今日へ」（data-tdplan）。Done の行（完了の組）には出ない", () => {
  const html = tdHtml(tdData());
  for (const id of ["AA-0001", "AA-0003"]) assert.ok(tdRow(html, id).includes(`data-tdplan="${id}"`), id);
  assert.ok(tdRegdRow(html, "AA-0002").includes('data-tdplan="AA-0002"'), "登録済みの行（もう 1 枠入れる）");
  assert.ok(!tdRow(html, "AA-0004").includes("data-tdplan"), "Done");
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "中止の今週", status: "Done", sessions: [{ id: "S6", date: "2026-10-21", start: "09:00", end: "10:00", kind: "planned" }] }));
  assert.ok(!tdHtml(d).includes('data-tdplan="AA-0006"'), "Done");
});

test("右の列: plan を渡すと、その行の下に、開始・長さ（15/30/45/60）・『今日に入れる』・『キャンセル』が出て、初期値が plan の値（時刻の部品）。ほかの行には出ない", () => {
  const html = tdHtml(tdData(), { plan: { key: "AA-0001", start: "10:30", minutes: 45 } }), f = tdRow(html, "AA-0001");
  assert.match(f, /data-tp="start"[^>]*value="10:30"/);
  assert.match(f, /data-tp="len"[^>]*value="45"/);
  for (const a of ['data-tdplansave="AA-0001"', "data-tdplancancel", "今日に入れる", "キャンセル"]) assert.ok(f.includes(a), a);
  assert.ok(f.indexOf("data-tdplan=") < f.indexOf('data-tp="start"'), "行の下");
  assert.ok(f.includes('data-tdplan="AA-0001" aria-expanded="true"'), "開いた印");
  assert.ok(!tdRegdRow(html, "AA-0002").includes("data-tp=") && !tdRow(html, "AA-0003").includes("data-tp="), "ほかの行");
  assert.ok(!tdRow(tdHtml(tdData()), "AA-0001").includes("data-tp="), "plan が null");
  assert.ok(!TASK_ID.test(visibleText(html)), visibleText(html).match(TASK_ID)?.[0]);
});

test("右の列: 選んだ日の予定の行には「今日へ」も、その入力欄も出ない（候補の登録済みの行に出る）", () => {
  const html = tdHtml(tdData(), { plan: { key: "AA-0002", start: "10:30", minutes: 60 } });
  const t = tdTodayRow(tdPlan(tdData(), { plan: { key: "AA-0002", start: "10:30", minutes: 60 } }), "AA-0002");
  assert.ok(t && !t.includes("data-tdplan") && !t.includes("data-tp="));
  assert.ok(tdRegdRow(html, "AA-0002").includes('data-tp="start"'), "候補の行には出る");
  assert.equal(html.split('data-tdplansave="AA-0002"').length, 2, "入力欄は 1 つだけ");
});

test("右の列: 未完了の候補の行と登録済みの行に draggable と data-dragtask（時間軸へ）。完了の行、今日への入力欄を開いた行には付かない", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0006", { title: "中止の今週", status: "Done", sessions: [{ id: "S6", date: "2026-10-21", start: "09:00", end: "10:00", kind: "planned" }] }));
  const html = tdHtml(d);
  for (const id of ["AA-0001", "AA-0003"]) assert.ok(tdRow(html, id).startsWith(`<li class="td-row${id === "AA-0001" ? " late" : ""}" draggable="true" data-dragtask="${id}"`), id);
  assert.ok(tdRegdRow(html, "AA-0002").startsWith('<li class="td-row regd" draggable="true" data-dragtask="AA-0002"'), "登録済みの行");
  assert.ok(!tdRow(html, "AA-0004").includes("draggable") && !tdRow(html, "AA-0004").includes("data-dragtask"), "Done");
  assert.ok(!html.includes('data-dragtask="AA-0006"'), "Done");
  const plan = tdHtml(tdData(), { plan: { key: "AA-0001", start: "10:30", minutes: 45 } });
  assert.ok(!tdRow(plan, "AA-0001").includes("draggable") && tdRegdRow(plan, "AA-0002").includes("data-dragtask"), "今日への入力欄を開いた行は動かさない（欄の文字を選べるように）");
});

test("planDefault: 開始は今を 15 分刻みに切り上げ（最大 23:30）、長さ 60 分。終了が 23:59 を超えるときは、23:59 までに縮める", () => {
  const at = (time) => planDefault({ date: TODAY, time });
  assert.deepEqual(at("10:15"), { start: "10:15", minutes: 60 });
  assert.deepEqual(at("10:16"), { start: "10:30", minutes: 60 });
  assert.deepEqual(at("22:45"), { start: "22:45", minutes: 60 }, "23:45 に終わる");
  assert.deepEqual(at("22:46"), { start: "23:00", minutes: 59 }, "23:59 に終わる");
  assert.deepEqual(at("23:10"), { start: "23:15", minutes: 44 });
  assert.deepEqual(at("23:50"), { start: "23:30", minutes: 29 });
});

test("planDefault: 1 日のどの時刻でも、初期値のまま保存できる（終了が 23:59 以内で、長さが最短の 15 分以上）", () => {
  for (let m = 0; m < 24 * 60; m++) {
    const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const p = planDefault({ date: TODAY, time });
    const st = Number(p.start.slice(0, 2)) * 60 + Number(p.start.slice(3));
    assert.ok(st + p.minutes <= 23 * 60 + 59 && p.minutes >= 15, `${time} → ${JSON.stringify(p)}`);
  }
});

test("編集の窓の見出しの期間: 前のタスクの期限が自分の期限より後でも、ガントの棒と同じく「期限〜期限」（開始が期限より後の逆順にしない）", () => {
  const d = load(), t = d.tasks.find((x) => x.id === "AA-0003");
  assert.deepEqual(t.predecessors, ["AA-0002"]); assert.ok(!t.start, "開始日の指定なし");
  t.due = "2026-08-01"; // 前のタスク AA-0002 の期限（2026-08-20）より前
  const tpHead = (h) => h.slice(h.indexOf('<div class="tp-h">'), h.indexOf("</div>", h.indexOf('<div class="tp-h">')));
  const head = tpHead(renderTaskPop(d, { id: "AA-0003", x: 0, y: 0 }, ""));
  assert.ok(head.includes("8/1〜8/1") && !head.includes("8/20〜8/1"), head);
  const ok = tpHead(renderTaskPop(load(), { id: "AA-0003", x: 0, y: 0 }, ""));
  assert.ok(ok.includes("8/20〜10/16"), "通常は、前のタスクの期限〜期限: " + ok);
});

test("taskFieldHtml / ガントとスケジュールの窓: Waiting のときだけ待ち先・回答予定日が出る。待ち先が空なら回答予定日は disabled", () => {
  const mk = (status, waitingOn) => { const d = load(); const t = d.tasks.find((x) => x.id === "AA-0007"); t.status = status; if (waitingOn) t.waitingOn = waitingOn; else delete t.waitingOn; return d; };
  const show = (d) => [renderTaskPop(d, { id: "AA-0007", x: 0, y: 0 }, ""), renderTaskPop(d, { id: "AA-0007", x: 0, y: 0 }, "", { ids: false })];
  for (const s of ["To Do", "In Progress"]) for (const h of show(mk(s))) assert.ok(!h.includes('data-f="party"') && !h.includes('data-f="expected"'), s);
  for (const h of show(mk("Waiting", { party: "ベンダー<A>", expected: "2026-12-01" }))) {
    assert.ok(/data-f="party" data-id="AA-0007"[^>]*value="ベンダー&lt;A&gt;"/.test(h), "待ち先の値");
    assert.ok(/data-f="expected" data-id="AA-0007"[^>]*title="回答予定日"/.test(h) && h.includes("2026"), "回答予定日");
    assert.ok(!/data-f="expected"[^>]*disabled/.test(h), "待ち先があれば有効");
    assert.ok(h.indexOf('data-f="party"') > h.indexOf("状態") && h.indexOf('data-f="party"') < h.indexOf('data-f="memo"'), "状態の次");
  }
  for (const h of show(mk("Waiting"))) assert.ok(/data-f="expected"[^>]*disabled/.test(h), "待ち先が空なら disabled");
  const sch = renderTaskPop(mk("Waiting", { party: "X" }), { id: "AA-0007", x: 0, y: 0 }, "", { ids: false });
  assert.ok(!TASK_ID.test(visibleText(sch)), "スケジュールの窓は、画面に ID を出さない");
});

test("renderTaskPop: 窓の項目の入力は、今までと同じ属性・値", () => {
  const h = renderTaskPop(load(), { id: "AA-0007", x: 0, y: 0 }, "");
  assert.ok(/<input class="in" data-f="title" data-id="AA-0007" value="[^"]*">/.test(h));
  assert.ok(/<select class="in sm" data-f="projectId" data-id="AA-0007">/.test(h));
  assert.ok(/<input class="in" data-f="memo" data-id="AA-0007" value="[^"]*" placeholder="メモ">/.test(h));
  assert.ok(/<select class="in sm" data-f="repeat" data-id="AA-0007" aria-label="AA-0007 の繰り返し"><option value="">なし<\/option>/.test(h));
  assert.ok(/data-f="due" data-id="AA-0007"/.test(h) && /data-f="start" data-id="AA-0007"/.test(h));
});

// ガント: Waiting のバーの待ち先・回答予定日（◆ と文字）
const waitRow = (html, id) => html.split('<div class="g-row">').find((r) => r.includes(`data-gt="${id}"`));
const withWait = (id, wo, status = "Waiting") => { const d = load(); const t = d.tasks.find((x) => x.id === id); t.status = status; t.waitingOn = wo; return d; };

test("renderGantt: Waiting + 待ち先 + 回答予定日で、◆（回答予定日の日の中央）と『待ち: 待ち先 ・ M/D』が出る。ID は文字に出ない", () => {
  const d = withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-28" });
  const html = gantt(d, ["AA"]);
  const s0 = /data-s0="([^"]+)"/.exec(html)[1], span = +/data-span="(\d+)"/.exec(html)[1];
  const row = waitRow(html, "AA-0003");
  const mk = /<i class="gwait-mk"[^>]*data-gwait="AA-0003"[^>]*style="left:calc\(([\d.]+)% \+ ([\d.]+)%\)/.exec(row);
  assert.ok(mk, "◆ が出る");
  assert.ok(Math.abs(+mk[1] + +mk[2] - ((diffDays("2026-10-28", s0) + 0.5) / span) * 100) < 0.01, "日の中央");
  const lab = /<span class="gwait-lab[^"]*" data-gwait-lab[^>]*>([^<]*)<\/span>/.exec(row);
  assert.ok(lab && lab[1] === "待ち: ベンダーX ・ 10/28", lab?.[1]);
  assert.ok(!lab[1].includes("AA-0003"));
});

test("renderGantt: 回答予定日なしの Waiting は、文字だけ（◆ なし）", () => {
  const html = gantt(withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09" }), ["AA"]);
  const row = waitRow(html, "AA-0003");
  assert.ok(!row.includes("gwait-mk"));
  assert.ok(/data-gwait-lab[^>]*>待ち: ベンダーX<\/span>/.test(row));
});

test("renderGantt: 待ち先が空、または Waiting 以外（To Do・Done）には、◆ も文字も出ない", () => {
  assert.ok(!/gwait/.test(waitRow(gantt(withWait("AA-0003", { party: "", since: "2026-10-09", expected: "2026-10-28" }), ["AA"]), "AA-0003")));
  for (const st of ["To Do", "Done"]) assert.ok(!/gwait/.test(waitRow(gantt(withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-28" }, st), ["AA"]), "AA-0003")), st);
});

test("renderGantt: 回答予定日が今日より前なら late と『超過』。今日の日は late でない", () => {
  const row = (exp) => waitRow(gantt(withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: exp }), ["AA"]), "AA-0003");
  const over = row("2026-10-19");
  assert.ok(/class="gwait-mk late"/.test(over) && /class="gwait-lab[^"]* late"[^>]*>待ち: ベンダーX ・ 10\/19 ▲ 1 日超過</.test(over), over);
  const same = row(TODAY);
  assert.ok(!/late"/.test(same.slice(same.indexOf("gwait"))) && !same.slice(same.indexOf("gwait-lab")).includes("▲"));
  for (const exp of ["2026-10-21", ""]) assert.ok(!row(exp).slice(row(exp).indexOf("gwait-lab")).includes("▲"), `回答予定日が「${exp}」なら ▲ は出ない`);
});

test("renderGantt: 回答予定日が表示の範囲の外なら、◆ は出ず、文字は出る", () => {
  const row = waitRow(gantt(withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: "2030-01-01" }), ["AA"]), "AA-0003");
  assert.ok(!row.includes("gwait-mk"));
  assert.ok(row.includes("待ち: ベンダーX ・ 1/1"));
});

test("renderGantt: バーの右端が 70% 以内なら文字は右、超えるなら左（class left）。ポイントの行には出ない", () => {
  const wo = { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-28" };
  assert.ok(!/gwait-lab left/.test(waitRow(gantt(withWait("AA-0003", wo), ["AA"]), "AA-0003")), "右端が左寄り → 右置き");
  const d5 = withWait("AA-0005", wo); d5.tasks.find((x) => x.id === "AA-0005").due = "2027-01-31"; // 範囲の終わり（2 月下旬）に近づける
  const lr = waitRow(gantt(d5, ["AA"]), "AA-0005");
  assert.ok(/gwait-lab left/.test(lr) && /style="right:/.test(lr.slice(lr.indexOf("gwait-lab"))), "右端が 70% 超 → 左置き");
  const d = withWait("AA-0003", wo); const t = d.tasks.find((x) => x.id === "AA-0003"); t.start = null; t.predecessors = [];
  assert.ok(!/gwait/.test(waitRow(gantt(d, ["AA"]), "AA-0003")), "点の行");
});

test("renderGantt: バーの右端が 70% を超えても、バーの左の空きが右の空きより狭ければ、文字は右に置く（left なし）", () => {
  const wo = { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-28" };
  const d = withWait("AA-0005", wo); const t = d.tasks.find((x) => x.id === "AA-0005");
  const html0 = gantt(d, ["AA"]);
  const s0 = /data-s0="([^"]+)"/.exec(html0)[1], span = +/data-span="(\d+)"/.exec(html0)[1];
  t.start = s0; t.due = addDays(s0, Math.round(span * 0.8) - 1); // 範囲の先頭から 80% まで
  const lr = waitRow(gantt(d, ["AA"]), "AA-0005");
  assert.ok(/gwait-lab/.test(lr) && !/gwait-lab left/.test(lr) && /data-gwait-lab style="left:/.test(lr), "左の空きが無い → 右置き");
  t.start = addDays(s0, Math.round(span * 0.5)); // 遅く始まり 80% で終わる
  assert.ok(/gwait-lab left/.test(waitRow(gantt(d, ["AA"]), "AA-0005")), "左の空きが広い → 左置き");
});

test("renderGantt: Waiting の印を足しても、バー（data-gt・つまみ）の HTML は変わらない", () => {
  const bar = (h) => /<i class="gbar[^"]*"[^>]*data-gt="AA-0003".*?<\/i>/.exec(waitRow(h, "AA-0003"))[0];
  const plain = bar(gantt(withWait("AA-0003", undefined), ["AA"]));
  const waited = bar(gantt(withWait("AA-0003", { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-28" }), ["AA"]));
  const noTitle = (h) => h.replace(/ title="[^"]*"/, ""); // title だけは、待ちの全文が足される（次のテスト）
  assert.equal(noTitle(waited), noTitle(plain));
  assert.ok(plain.includes('<b class="gh l"') && plain.includes('<b class="gh r"'));
});

test("renderGantt: 待ちのバーの title に、ラベルと同じ待ちの全文（待ち先・回答予定日・超過）が出る。ラベルは省略しない", () => {
  const party = "とても長い名前の取引先株式会社 システム開発部 第二グループ";
  const row = waitRow(gantt(withWait("AA-0003", { party, since: "2026-10-09", expected: "2026-10-19" }), ["AA"]), "AA-0003");
  const title = /<i class="gbar[^"]*"[^>]*title="([^"]*)"/.exec(row)[1];
  const lab = /data-gwait-lab[^>]*>([^<]*)</.exec(row)[1];
  assert.equal(lab, `待ち: ${party} ・ 10/19 ▲ 1 日超過`);
  assert.ok(title.includes(lab), title);
  assert.ok(!/gbar[^>]*title="[^"]*待ち:/.test(waitRow(gantt(withWait("AA-0003", undefined), ["AA"]), "AA-0003")), "待ちでないバーの title には出ない");
});

test("needsWrap: 待ちラベルの矩形が、バー・期限の日付の文字・隣のラベルのどれかと重なれば真。接するだけ・縦にずれていれば偽", () => {
  const lab = { x: 350, y: 9, w: 150, h: 18 };
  const bar = { x: 100, y: 9, w: 200, h: 18 }, due = { x: 308, y: 10, w: 30, h: 15 };
  assert.equal(needsWrap(lab, [bar, due]), false);
  assert.equal(needsWrap(lab, []), false);
  assert.equal(needsWrap(lab, [{ ...bar, w: 260 }]), true, "バーと重なる");
  assert.equal(needsWrap(lab, [{ ...due, w: 120 }]), true, "期限の日付の文字（▲ N 日超過）と重なる");
  assert.equal(needsWrap(lab, [{ x: 480, y: 9, w: 100, h: 18 }]), true, "隣のラベルと重なる");
  assert.equal(needsWrap(lab, [{ x: 500, y: 9, w: 100, h: 18 }]), false, "端が接するだけ");
  assert.equal(needsWrap(lab, [{ x: 360, y: 40, w: 50, h: 18 }]), false, "縦にずれている");
});

test("layoutWaitLabels: 重なる・レーンの端を越える待ちラベルに wrap2 と幅を付け、レーンを折り返したラベルの実際の高さに合わせる。重ならないラベルとレーンは触らない。2 回呼んでも同じで、重ならなくなれば戻す", () => {
  const cls = (...init) => { const s = new Set(init); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  // 偽の要素の高さ: 1 行は 18px、wrap2 を付けると wrapH（既定は 2 行の 36px）
  const el = (x, w, ...c) => ({ offsetLeft: x, offsetTop: 9, offsetWidth: w, wrapH: 36, get offsetHeight() { return this.classList.contains("wrap2") ? this.wrapH : 18; }, style: {}, classList: cls(...c) });
  const mkLane = (items, offsetWidth = 1000) => { const lane = { offsetWidth, offsetHeight: 36, style: {}, querySelectorAll: () => items }; for (const i of items) i.parentElement = lane; return lane; };
  // 右に置いたラベル: 重ならない／期限の日付（▲ N 日超過）と重なる／レーンの右端を越える
  const okLab = el(350, 150), ok = mkLane([el(100, 200), el(308, 30), okLab]);
  const due = el(308, 120), dueLab = el(350, 150), dueLane = mkLane([el(100, 200), due, dueLab]);
  const rLab = el(900, 150), rLane = mkLane([el(600, 200), el(808, 30), rLab]);
  // 左に置いたラベル: レーンの左端を越える（少し・大きく）
  const lLab = el(-60, 150, "left"), lLane = mkLane([el(100, 800), el(908, 30), lLab]);
  const llLab = el(-100, 150, "left"), llLane = mkLane([el(60, 800), el(868, 30), llLab]);
  llLab.wrapH = 72; // 実際は 4 行（幅 50px なら見積もりは 3 行）。レーンは実際の高さに合わせる: 9 + 72 + 9
  const hidLab = el(0, 0), hid = mkLane([el(0, 0), hidLab], 0); // 隠れている（幅 0）
  const labs = [okLab, dueLab, rLab, lLab, llLab, hidLab];
  const bodies = [{ querySelectorAll: () => labs.slice(0, 3) }, { querySelectorAll: () => labs.slice(3) }];
  const check = () => {
    assert.ok(!okLab.classList.contains("wrap2") && !okLab.style.width && !ok.style.height, "重ならないラベルは今のまま");
    assert.ok(dueLab.classList.contains("wrap2") && dueLab.style.width === "87px" && dueLane.style.height === "54px", "半分の幅 + 12px。レーンは 9 + 36 + 9");
    assert.ok(rLab.classList.contains("wrap2") && rLab.style.width === "87px" && rLane.style.height === "54px", "右端を越える");
    assert.ok(lLab.classList.contains("wrap2") && lLab.style.width === "87px" && lLane.style.height === "54px", "左端を越える（右端までの 90px に半分の幅が収まる）");
    assert.ok(llLab.classList.contains("wrap2") && llLab.style.width === "50px" && llLane.style.height === "90px", "左端までの 50px に収め、レーンは実際の 4 行の高さ（見積もりの 3 行ではない）");
    assert.ok(!hidLab.classList.contains("wrap2") && hid.style.height === undefined, "隠れているレーンは触らない");
  };
  layoutWaitLabels(bodies);
  check();
  layoutWaitLabels(bodies); // ウィンドウの幅を変えるたびに呼ばれる
  check();
  due.offsetWidth = 30; // 重ならなくなった（例: 幅が変わった）
  layoutWaitLabels(bodies);
  assert.ok(!dueLab.classList.contains("wrap2") && !dueLab.style.width && !dueLane.style.height, "折り返しを戻し、レーンの高さも戻す");
});

// 催促の組（Waiting で、回答予定日を過ぎた・長く待っている）
const chData = () => {
  const d = tdData();
  d.tasks.push(
    tdTask("AA-0010", { title: "見積の返事", status: "Waiting", waitingOn: { party: "取引先A", since: "2026-10-10", expected: "2026-10-17" } }),
    tdTask("AA-0011", { title: "仕様の確認", status: "Waiting", waitingOn: { party: "", since: "2026-10-10" } }),
  );
  return d;
};
const chRow = (html, id) => html.match(new RegExp(`<li[^>]*data-chaserow="${id}"[^]*?</li>`))?.[0] ?? "";
const chPanel = (html) => html.match(/<section class="panel tdchase"[^]*?<\/section>/)?.[0] ?? "";

test("右の列: 催促の対象があるとき、『候補』の上に『催促（N 件）』の帯が出る。0 件なら出ない", () => {
  const html = tdHtml(chData()), p = chPanel(html);
  assert.ok(p.includes('aria-label="催促"') && p.includes("<h2>催促（2 件）</h2>"), p);
  assert.ok(html.indexOf('class="panel tdchase"') >= 0 && html.indexOf('class="panel tdchase"') < html.indexOf('class="panel prio tdweek'));
  assert.ok(!tdHtml(tdData()).includes("tdchase"), "0 件");
});

test("右の列: 催促の下書きがあれば、行に折りたたみで文面（エスケープ済み）とコピーのボタンが出る。待ち先が変わって古くなった下書きは出ない", () => {
  const d = chData();
  const w = d.tasks.find((t) => t.id === "AA-0010").waitingOn;
  d.chaseDrafts = { "AA-0010": { party: w.party, since: w.since, expected: w.expected, text: "お世話になっております。<b>ご回答</b>をお願いします。", at: "2026-10-21T01:00:00.000Z" } };
  const a = chRow(tdHtml(d), "AA-0010");
  assert.ok(a.includes("催促の文面の下書き") && a.includes('data-chasecopy="AA-0010"') && a.includes("&lt;b&gt;ご回答&lt;/b&gt;") && !a.includes("<b>ご回答</b>"));
  d.chaseDrafts["AA-0010"].party = "別の会社";
  assert.ok(!chRow(tdHtml(d), "AA-0010").includes("data-chasecopy"), "古い下書き");
  assert.ok(!chRow(tdHtml(chData()), "AA-0011").includes("data-chasecopy"), "下書きなし");
});

test("右の列: 催促の行に、プロジェクト名・件名・待ち先と『N 日超過』／『回答待ち N 日』・2 つのボタン。待ち先が空は『待ち先: 未設定』。ID は出ない", () => {
  const html = tdHtml(chData()), a = chRow(html, "AA-0010"), b = chRow(html, "AA-0011");
  assert.ok(a && b, "行がある");
  for (const s of ["案件X", "見積の返事", "待ち先: 取引先A", "回答予定 10/17", "▲ 3 日超過", 'data-chasedone="AA-0010"', "催促した", 'data-chaseedit="AA-0010"', "待ち先・予定日を直す"]) assert.ok(a.includes(s), s);
  for (const s of ["待ち先: 未設定", "回答待ち 10 日", 'data-chasedone="AA-0011"']) assert.ok(b.includes(s), s);
  assert.ok(!TASK_ID.test(visibleText(html)), visibleText(html).match(TASK_ID)?.[0]);
  assert.ok(!a.includes("data-ch="), "chase が null");
});

test("右の列: chase（done）を渡すと、その行の下に日数の選択（1・2・3・5・7、初期 3）・記録する・キャンセルが出る。ほかの行には出ない", () => {
  const html = tdHtml(chData(), { chase: { key: "AA-0010", mode: "done", days: 3, party: "", expected: "" } }), a = chRow(html, "AA-0010");
  const opts = [...a.matchAll(/<option value="(\d+)"( selected)?/g)].map((m) => m[1] + (m[2] ? "*" : ""));
  assert.deepEqual(opts, ["1", "2", "3*", "5", "7"]);
  for (const s of ['data-ch="days"', 'data-chasesave="AA-0010"', "data-chasecancel", "記録する", "日後"]) assert.ok(a.includes(s), s);
  assert.ok(!a.includes('data-ch="party"'));
  assert.ok(!chRow(html, "AA-0011").includes("data-ch="), "ほかの行");
  const h5 = chRow(tdHtml(chData(), { chase: { key: "AA-0010", mode: "done", days: 5, party: "", expected: "" } }), "AA-0010");
  assert.ok(h5.includes('<option value="5" selected>'), "days が初期値");
  assert.ok(!TASK_ID.test(visibleText(html)));
});

test("右の列: chase（edit）を渡すと、待ち先の入力欄と回答予定日の欄に今の値が入り、保存・キャンセルが出る", () => {
  const html = tdHtml(chData(), { chase: { key: "AA-0010", mode: "edit", days: 3, party: "取引先A", expected: "2026-10-17" } }), a = chRow(html, "AA-0010");
  assert.match(a, /data-ch="party"[^>]*value="取引先A"/);
  assert.ok(/data-ch="expected"/.test(a) && a.includes("2026-10-17"), a);
  for (const s of ['data-chasesave="AA-0010"', "data-chasecancel"]) assert.ok(a.includes(s), s);
  assert.ok(!a.includes('data-ch="days"'));
  assert.ok(!TASK_ID.test(visibleText(html)));
});

test("predEditHtml: 前のタスクは、選ぶ欄が上、選んだ札が下（札が無いときは、札の入れ物を出さない）", () => {
  const data = { projects: [{ id: "AA", name: "案件", status: "進行中" }], tasks: [
    { id: "AA-0001", title: "一", projectId: "AA", status: "To Do", due: "2026-12-01", predecessors: [] },
    { id: "AA-0002", title: "二", projectId: "AA", status: "To Do", due: "2026-12-02", predecessors: ["AA-0001"] },
    { id: "AA-0003", title: "三", projectId: "AA", status: "To Do", due: "2026-12-03", predecessors: [] },
  ] };
  const t = data.tasks[1];
  const h = predEditHtml(data, t);
  const iSel = h.indexOf("data-addpre="), iChip = h.indexOf("data-rmpre=");
  assert.ok(iSel > 0 && iChip > 0, "選ぶ欄と札がある");
  assert.ok(iSel < iChip, "選ぶ欄が上、選んだ札が下");
  assert.ok(h.startsWith('<div class="chips pred">'), "縦に並べる入れ物");
  assert.ok(h.includes('<div class="chips"><span class="chip">AA-0001'), "札は、その下の入れ物の中");
  const none = predEditHtml(data, data.tasks[2]);
  assert.ok(!none.includes('<div class="chips">'), "札が無ければ、札の入れ物は出さない");
});

test("ガント・リスト・プロジェクト画面に右の列はない（今日のタスク・期限超過・候補・取っ手・開け閉めの印）。どの絞り込み・設定でも出ない", () => {
  const { d } = withToday();
  d.tasks.find((t) => t.id === "AB-0002").due = "2026-10-15"; // 期限超過の行を 1 つ作る
  for (const [view, filter] of [["gantt", "all"], ["list", "all"], ["gantt", "AA"]]) {
    for (const extra of [{}, { showPrio: true, candidatesOpen: true }, { showPrio: false }]) {
      const html = renderProjects(d, TODAY, { filter, view, window: "m6", now: NOW, ...extra });
      for (const s of ['class="side', 'class="cols', "data-pref", "data-candopen", "data-overdue", "data-today=", "この週のタスク候補", "side-toggle"]) assert.ok(!html.includes(s), `${s}: ${view}/${filter}/${JSON.stringify(extra)}`);
    }
  }
});

test("リストに「今日へ」（data-prioplan）は出ない。スケジュールの右の列の候補の「今日へ」は残る", () => {
  const { d } = withToday();
  assert.ok(!renderProjects(d, TODAY, { filter: "all", view: "list", now: NOW }).includes("data-prioplan"));
  assert.ok(tdRow(tdHtml(tdData()), "AA-0001").includes("data-tdplan="), "スケジュールの右の列の候補");
});

test("枠の編集欄: 選んだ日の予定の行の retime（枠の ID）で、日付・開始・終了の入力欄と「保存」を出す。実績つきの枠は、案内を出して入力欄と保存を無効にする", () => {
  const d = load();
  const side = (o) => dayPlanHtml(d, TODAY, o.day ?? TODAY, { week: TD_WEEK, now: TD_NOW, ...o, weekView: true });
  const html = side({ day: "2026-10-22", retime: "S5" });
  assert.ok(html.includes('class="inl" data-inl="rt"') && /<button[^>]*data-retimesave="S5">保存<\/button>/.test(html), html);
  assert.match(html, /<input[^>]*data-rt="start"[^>]*value="10:00"/);
  assert.match(html, /<input[^>]*data-rt="len"[^>]*value="120"/);
  assert.match(html, /<input[^>]*data-rt="end"[^>]*value="12:00"/);
  assert.match(html, /<input[^>]*data-rt="date"[^>]*value="2026-10-22"/);
  assert.ok(!html.includes("実績のある枠の予定は変えられません。実績を外すと変えられます"));
  const a = side({ week: "2026-10-12", day: "2026-10-15", retime: "S8" });
  assert.ok(a.includes("実績のある枠の予定は変えられません。実績を外すと変えられます"), a);
  assert.match(a, /<input[^>]*data-rt="start"[^>]*disabled/);
  assert.match(a, /data-retimesave="S8" disabled/, "保存は押せない");
  assert.ok(!side({ day: "2026-10-22" }).includes('class="inl"'), "retime なし");
  assert.ok(!sched(d, { selSess: "S5", date: "2026-10-22" }).includes('class="inl"'), "selSess は無視される");
});

// 右の列: スケジュール画面の完全版（renderSideFull。ToDo タブの部品を使い回す）と、ガント・リスト・プロジェクトの見るだけの版（renderSide）
const sideFull = (d, o = {}) => renderSideFull(d, TODAY, { week: TD_WEEK, now: TD_NOW, cgOpen: cgAll, ...o });
const sec = (html, cls) => html.match(new RegExp(`<section class="panel ${cls}[^]*?</section>`))?.[0] ?? "";
/** AA-0002 の今日の枠に、実績だけの枠（S4）を足す。催促の組（AA-0010・AA-0011）つき */
const fullData = () => {
  const d = chData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S4", date: TODAY, start: "08:00", end: "09:00", kind: "actual" });
  return d;
};

test("renderSideFull: 4 つの機能（催促・今日へ・編集・登録済みの組）の要素が出る。選んだ日の予定の行（週表示）に「予定変更」「実績修正」。「完了」は無い", () => {
  const html = sideFull(fullData()), today = tdPlan(fullData()), week = html.slice(html.indexOf('class="panel prio')); // 候補のパネル（組の section.cg を含むので、sec は使わない）
  assert.ok(html.startsWith('<div class="side full dayright">'), html.slice(0, 40));
  assert.ok(!today.includes("data-tdopen") && !today.includes("data-td" + "mode"), "「完了」は無い");
  for (const s of ['data-chasedone="AA-0010"', 'data-chaseedit="AA-0010"']) assert.ok(sec(html, "tdchase").includes(s), `催促: ${s}`);
  for (const s of ['data-tdplan="AA-0001"', 'data-dragtask="AA-0001"']) assert.ok(week.includes(s), `今日へ: ${s}`);
  assert.ok(today.includes('data-gedit="AA-0002"') && week.includes('data-gedit="AA-0001"'), "編集");
  for (const s of ["この日に登録済み 1 件 ▾", "完了 1 件 ▾"]) assert.ok(week.includes(s), `日: ${s}`);
  assert.ok(!html.includes("data-tdweek"), "候補の週の移動は出さない");
  assert.ok(today.includes('data-rtopen="S2"') && !today.includes('data-rtopen="S4"') && today.includes(">予定変更</button>"), "予定変更（予定の枠ごと）");
  assert.ok(today.includes('data-actfix="S4"') && !today.includes("data-tdactclear"), "実績修正（実績だけの枠）");
  assert.ok(html.indexOf('class="panel tdchase"') < html.indexOf('id="h-rk"'), "催促の帯・候補の順");
});

test("renderSideFull: 同じタスクが二重に出ない。見ている日に枠のあるタスクは、右の列では登録済みの組の、✓ と「もう 1 枠入れる」だけの短い行", () => {
  const html = sideFull(fullData());
  assert.equal(html.split('data-tdrow="AA-0002"').length, 1, "AA-0002 の詳しい行は右の列に無い（時間軸の枠に出す）");
  assert.ok(!html.includes("data-today="), "見るだけの版の今日のタスク（data-today）は出さない");
  const regd = html.match(/<li[^>]*data-regdrow="AA-0002"[^]*?<\/li>/)?.[0] ?? "";
  assert.ok(regd.includes("regchk") && regd.includes('data-tdplan="AA-0002"') && regd.includes("もう 1 枠入れる"), regd);
  for (const s of ["data-gedit", "data-tdopen", "data-rtopen", "15:00"]) assert.ok(!regd.includes(s), s);
});

test("renderSideFull: スケジュールのドラッグ。候補の行・選んだ日の予定の行は data-dragtask（時間軸・カレンダーへ）。完了の行・欄を開いた行には付けない", () => {
  const html = sideFull(fullData()) + tdPlan(fullData());
  const row = (id) => html.match(new RegExp(`<li[^>]*data-tdrow="${id}"[^>]*>`))?.[0] ?? "";
  assert.ok(row("AA-0001").includes('data-dragtask="AA-0001"'), row("AA-0001"));
  assert.ok(row("AA-0002").includes('data-dragtask="AA-0002"'), row("AA-0002"));
  assert.ok(!row("AA-0004").includes("draggable"), "完了の行");
  const open = tdPlan(fullData(), { retime: "S2" });
  assert.ok(!(open.match(/<li[^>]*data-tdrow="AA-0002"[^>]*>/)?.[0] ?? "").includes("draggable"), "予定変更の欄を開いた行");
});

test("dayPlanHtml(weekView): retime の枠の時刻の行が、予定変更のその場入力（日付・開始・終了・保存）に変わる。実績つきの枠は「実績のある枠の予定は変えられません。実績を外すと変えられます」で入力欄と保存を無効にする", () => {
  const d = fullData();
  const html = tdPlan(d, { retime: "S2" }), row = rowIn(html, "AA-0002");
  assert.ok(row.includes('class="inl" data-inl="rt"') && row.includes('data-retimesave="S2"'), row);
  assert.match(row, /<input[^>]*data-rt="start"[^>]*value="15:00"/);
  assert.match(row, /<input[^>]*data-rt="end"[^>]*value="16:00"/);
  assert.match(row, /<input[^>]*data-rt="date"[^>]*value="2026-10-20"/);
  assert.ok(!row.includes('data-rtopen="S2"'), "開いた枠の時刻の行（とボタン）は、その場入力に置き換わる");
  assert.ok(!tdPlan(d).includes('class="inl"'), "retime なし");
  d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S2").actual = { date: TODAY, start: "15:00", end: "15:30" };
  const a = rowIn(tdPlan(d, { retime: "S2" }), "AA-0002");
  assert.ok(a.includes("実績のある枠の予定は変えられません。実績を外すと変えられます") && /data-retimesave="S2" disabled/.test(a), a);
  assert.match(a, /<input[^>]*data-rt="start"[^>]*disabled/);
});

test("renderSideFull: 入力欄（今日へ・催促）は同じ部品（data-tdplansave・data-chasesave）で、渡した行にだけ出る", () => {
  const d = fullData();
  assert.ok(rowIn(sideFull(d, { plan: { key: "AA-0001", start: "10:30", minutes: 60 } }), "AA-0001").includes('data-tdplansave="AA-0001"'));
  assert.ok(chRow(sideFull(d, { chase: { key: "AA-0010", mode: "done", days: 3, party: "", expected: "" } }), "AA-0010").includes('data-chasesave="AA-0010"'));
  assert.ok(rowIn(tdPlan(d), "AA-0002").includes('data-gedit="AA-0002"'), "編集は、ガントと同じ窓を開くボタン");
});

test("renderSchedule: 右の列は完全版（side に S.tdPlan などを渡す）", () => {
  const d = fullData();
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: TD_NOW, side: { week: TD_WEEK, plan: { key: "AA-0001", start: "10:30", minutes: 60 } } });
  assert.ok(html.includes('<div class="side full dayright">') && html.includes('data-tdplansave="AA-0001"') && html.includes('data-chasedone="AA-0010"'));
});

test("renderSchedule: 日表示・週表示とも「今日の合計」を出さない（稼働タブの数字は稼働タブだけ）", () => {
  for (const view of ["day", "week"]) {
    const html = renderSchedule(fullData(), TODAY, { view, date: TODAY, now: TD_NOW });
    assert.ok(!html.includes("todaysum") && !html.includes("今日の合計"), view);
  }
});

// ---- プロジェクト候補の依頼（待ち表示・提案カード） ----
import { submitProjectSuggestion } from "../plugins/project-lens/src/core/inbox.js";

const WAIT = "候補の提案を待っています";
const rowHtml = (html, attr, id) => { const i = html.indexOf(`${attr}="${id}"`); return i < 0 ? "" : html.slice(i, html.indexOf("</li>", i) > 0 ? html.indexOf("</li>", i) : html.indexOf("</tr>", i)); };

test("候補の待ち表示: プロジェクトなしで追加したタスクの依頼が終わっていない間、スケジュールの右の列とリストの行に「候補の提案を待っています」を出す。依頼が無い・終わったら出さない", () => {
  const d0 = load();
  d0.tasks.find((t) => t.id === "ZZ-0001").sessions.push({ id: "S90", date: TODAY, start: "13:00", end: "14:00" });
  const d = submitProjectSuggestion(d0, "ZZ-0001", T0);
  const list = renderProjects(d, TODAY, { filter: "none", view: "list", now: NOW });
  assert.ok(rowHtml(list, "data-row", "ZZ-0001").includes(WAIT), "リスト");
  assert.ok(renderSideFull(d, TODAY, { week: TD_WEEK, now: TD_NOW, cgOpen: cgAll }).includes(WAIT), "スケジュールの右の列");
  for (const x of [d0, { ...d, inbox: { ...d.inbox, requests: d.inbox.requests.map((r) => ({ ...r, status: "failed" })) } }]) {
    assert.ok(!renderProjects(x, TODAY, { filter: "none", view: "list", now: NOW }).includes(WAIT));
    assert.ok(!renderSideFull(x, TODAY, { week: TD_WEEK, now: TD_NOW }).includes(WAIT));
  }
});

const PROJ_PROPOSAL = {
  summary: "候補 2 件", reason: "候補 2 件", cause: "その他",
  ops: [{ op: "setProject", taskId: "ZZ-0001", projectId: "AC", reason: "VPN" }, { op: "setProject", taskId: "ZZ-0001", projectId: "AB", reason: "回線" }],
  warnings: [],
  sections: [{ kind: "project", rows: [{ taskId: "ZZ-0001", title: "問い合わせ対応", projectId: "AC", reason: "VPN" }, { taskId: "ZZ-0001", title: "問い合わせ対応", projectId: "AB", reason: "回線" }] }],
};

test("提案カード（プロジェクトの候補）: 候補を選ぶ欄（data-ib-pick）を、プロジェクト名と理由つきで出す。既定は先頭、選んだものを保つ。原因・理由の欄は出さない", () => {
  const d = withInbox([reqOf("R1", "proposed", { projectId: null, proposal: PROJ_PROPOSAL })]);
  const html = ib(d, { open: true });
  const picks = [...html.matchAll(/<input[^>]*data-ib-pick="R1"[^>]*>/g)].map((m) => m[0]);
  assert.equal(picks.length, 2);
  assert.ok(picks[0].includes('value="0"') && picks[0].includes("checked") && !picks[1].includes("checked"));
  for (const w of ["VPN 断続切断の対処", "拠点B 回線増設", "VPN", "回線", "ZZ-0001", "問い合わせ対応"]) assert.ok(html.includes(w), w);
  assert.ok(html.includes('data-ib-approve="R1"'));
  assert.ok(!html.includes('data-ib-cause="R1"') && !html.includes('data-ib-reason="R1"'));
  const picked = [...ib(d, { open: true, picks: { R1: 1 } }).matchAll(/<input[^>]*data-ib-pick="R1"[^>]*>/g)].map((m) => m[0]);
  assert.ok(!picked[0].includes("checked") && picked[1].includes("checked"));
});

test("Enter で確定する欄は、共通の属性 data-enter を持つ（タスクの追加欄・タスク追加・待ち先・チェックの追加・休み・営業日・規則）", () => {
  const d = load();
  const has = (html, field, action) => assert.match(html, new RegExp(`<input[^>]*${field}[^>]*data-enter="${action}"|<input[^>]*data-enter="${action}"[^>]*${field}`), `${field} → ${action}`);
  has(gantt(d, ["AA"], { addAt: { pid: "AA", group: "", subgroup: "" } }), 'data-gadd=', "gadd");
  has(taskDialogHtml(d, {}, TODAY), 'data-ap="title"', "aptask");
  has(projectDialogHtml({}, TODAY), 'data-ap="name"', "approject");
  has(listAA(d, { pendingWait: "AA-0001" }), "data-waitparty=", "wait");
  has(checklistEditorHtml(d.tasks[0]), "data-ckadd=", "ckadd");
  const st = setv(d);
  has(st, "data-hnew", "holiday"); has(st, "data-hto", "holiday"); has(st, "data-hnote", "holiday");
  has(st, "data-wnew", "extraday"); has(st, "data-wnote", "extraday");
  has(st, "data-rnew ", "rule");
});

test("renderProjects(list): 行頭に選ぶチェックがあり、選んだ間だけ一括操作の帯（状態・期限・プロジェクト・選択を解除）が出る。ガントには出ない", () => {
  const d = load(), bk = { status: "Done", days: "3", date: "", project: "" };
  const none = renderProjects(d, TODAY, { filter: "AA", view: "list", sel: new Set(), bk });
  assert.equal(count(none, /data-bksel="/g), d.tasks.filter((t) => t.projectId === "AA").length);
  assert.ok(!none.includes('class="bulk"'));
  const on = renderProjects(d, TODAY, { filter: "AA", view: "list", sel: new Set(["AA-0004", "AA-0005"]), bk });
  assert.equal(count(on, /data-bksel="[^"]*" checked/g), 2);
  assert.ok(on.includes("2 件を選択中"));
  for (const k of ["status", "shift", "date", "project", "clear"]) assert.ok(on.includes(`data-bk="${k}"`), k);
  assert.ok(!on.includes("data-bk=\"delete\"") && !/一括.{0,4}削除/.test(on), "一括の削除はない");
  const g = renderProjects(d, TODAY, { filter: "AA", view: "gantt", sel: new Set(["AA-0004"]), bk });
  assert.ok(!g.includes('class="bulk"'));
});

test("renderSchedule: 「実績を追加」の入力欄（actAdd・タスクの選択・key が add の下書き）は廃止した。actAdd を渡しても欄は出ない", () => {
  const d = load();
  const html = sched(d, { actAdd: { date: TODAY }, actDraft: { key: "add", task: "AA-0005" } });
  assert.ok(!html.includes('class="actform"') && !html.includes('data-ac="task"') && !html.includes("data-actcancel") && !html.includes('data-actsave=""'), "欄が出ない");
  const sch = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  assert.ok(!sch.includes("actAddSpan") && !sch.includes("実績を追加") && !sch.includes("ctx.add"), "専用の関数・文言が無い");
});

// ---- 状態バッジ・完了の扱い・期間の文字 ----
test("PROJECT_STATUS_CLASS: 状態ごとのクラス", () => {
  assert.deepEqual(PROJECT_STATUS_CLASS, { 進行中: "prog", 保留: "hold", 完了: "done" });
});

test("ガント: 「完了したタスクを隠す」は、プロジェクトを隠さない（プロジェクトの表示は showClosed が決める）", () => {
  const d = load(); d.projects.find((p) => p.id === "AB").status = "完了";
  assert.deepEqual(sections(gantt(d, ["AA", "AB", "AC"], { hideDone: true })), [NAMES.AA, NAMES.AB, NAMES.AC]);
});

test("プルダウン: 各プロジェクトの選択肢に「名前（状態）」。すべて・プロジェクトなしには付かない。selected は現在の絞り込み", () => {
  const d = load();
  const sts = ["進行中", "保留", "完了", "進行中"];
  while (d.projects.length < 4) d.projects.push({ ...d.projects[0], id: `Z${d.projects.length}`, name: `追加${d.projects.length}` });
  d.projects.forEach((p, i) => { p.status = sts[i]; });
  d.projects[0].name = "A<&>";
  const html = renderProjects(d, TODAY, { view: "gantt", filter: d.projects[1].id });
  const sel = html.slice(html.indexOf("data-projectpick"), html.indexOf("</select>", html.indexOf("data-projectpick")));
  const opts = [...sel.matchAll(/<option value="([^"]+)"( selected)?>([^<]*)<\/option>/g)].map((m) => [m[1], !!m[2], m[3]]);
  assert.deepEqual(opts[0], ["all", false, "すべて"]);
  d.projects.forEach((p, i) => {
    const o = opts.find((x) => x[0] === p.id);
    assert.equal(o[2], `${p.name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")}（${sts[i]}）`);
    assert.equal(o[1], i === 1);
  });
  assert.equal(opts.find((x) => x[0] === "none")[2], "プロジェクトなし");
});

test("リスト: すべてには、完了のプロジェクトを、showClosed のときだけ含める", () => {
  const d = load(); d.projects.find((p) => p.id === "AB").status = "完了";
  assert.ok(!renderProjects(d, TODAY, { view: "list" }).includes('data-row="AB-0001"'));
  assert.ok(renderProjects(d, TODAY, { view: "list", showClosed: true }).includes('data-row="AB-0001"'));
});

test("ガントの期間の span に proj-term。theme.css は 14px", () => {
  const html = gantt(load(), ["AA"]);
  assert.ok(/<span class="mono proj-term">\d+\/\d+〜/.test(html));
  assert.ok(readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8").includes(".proj-term{font-size:14px}"));
});

test("projectCloseAskHtml: 「プロジェクト X を『完了』にしますか？」と、data-pcok（その状態にする）・data-pcno（続ける）を出す。「中止にする」は出さない", () => {
  const h = projectCloseAskHtml({ projectId: "AC", to: "完了" }, "拠点C <移設>");
  assert.ok(h.includes("プロジェクト 拠点C &lt;移設&gt; を『完了』にしますか？"), h);
  assert.match(h, /<button class="btn primary" data-pcok="AC">完了にする<\/button>/);
  assert.match(h, /<button class="btn" data-pcno>続ける<\/button>/);
  assert.match(h, /role="alert"/);
  assert.ok(!h.includes("中止"), "「中止にする」は出さない");
});

test("renderGantt: プロジェクトの見出しの状態は、バッジの形の選択（data-pf=\"status\"・pbadge pb-*・3 つの状態）。プロジェクトなしには出さない", () => {
  const html = gantt(load(), ["AA", null]);
  const sel = /<span class="pbsel"><select class="pbadge pb-prog" data-pf="status" data-pid="AA"[^>]*>([\s\S]*?)<\/select><\/span>/.exec(html);
  assert.ok(sel, html.slice(0, 3000));
  assert.deepEqual([...sel[1].matchAll(/<option( selected)?>([^<]*)<\/option>/g)].map((m) => (m[1] ? "*" : "") + m[2]), ["*進行中", "保留", "完了"]);
  assert.ok(html.includes('data-filter="none"'), "プロジェクトなしの見出しは出ている");
  assert.equal(count(html, /data-pf="status"/g), 1, "プロジェクトなしの見出しには付けない");
  const hold = gantt({ ...load(), projects: load().projects.map((p) => (p.id === "AA" ? { ...p, status: "保留" } : p)) }, ["AA"]);
  assert.match(hold, /<select class="pbadge pb-hold" data-pf="status" data-pid="AA"/);
});

test("状態の色: ガントの section.pg・リストの section.panel に data-pst（3 状態）。プロジェクトなしには付けない。class は変えない", () => {
  for (const st of ["進行中", "保留", "完了"]) {
    const d = load(); d.projects.find((p) => p.id === "AA").status = st;
    const g = gantt(d, ["AA", null]);
    assert.ok(g.includes(`<section class="pg" aria-label="${NAMES.AA}" data-pst="${st}">`), st);
    assert.deepEqual(sections(g), [NAMES.AA, "プロジェクトなし"], st);
    assert.equal(count(g, /data-pst=/g), 1, `${st}: プロジェクトなしには付けない`);
    const l = renderProjects(d, TODAY, { view: "list", filter: "all", showClosed: true }); // 完了も出す
    assert.ok(l.includes(`<section class="panel" aria-label="${NAMES.AA}" data-pst="${st}">`), st);
    assert.ok(l.includes('<section class="panel" aria-label="プロジェクトなし">'), `${st}: リストのプロジェクトなし`);
    assert.equal(count(l, /data-pst=/g), 3, `${st}: 3 プロジェクトだけ`);
  }
});

test("完了したプロジェクトでは、ガント・リストの期限超過の印・札と、週の期限の行を出さない（進行中は出す）", () => {
  const open = load();
  const cl = load();
  cl.projects.find((p) => p.id === "AA").status = "完了";
  assert.ok(gantt(open, ["AA"]).includes("is-late") && gantt(open, ["AA"]).includes("日超過"));
  const g = gantt(cl, ["AA"]);
  assert.ok(!g.includes("is-late") && !g.includes("日超過") && !g.includes("期限超過"));
  assert.ok(renderProjects(open, TODAY, { filter: "AA", view: "list" }).includes("期限超過"));
  const l = renderProjects(cl, TODAY, { filter: "AA", view: "list" });
  assert.ok(!l.includes("日超過") && !l.includes("期限超過 ") && !l.includes('class="pill late">期限超過'));
  const ab = load();
  ab.projects.find((p) => p.id === "AB").status = "完了";
  ab.tasks.find((t) => t.id === "AB-0002").sessions = []; // 枠の表示は別の作業。期限の行だけを見る
  open.tasks.find((t) => t.id === "AB-0002").sessions = [];
  assert.ok(renderCalendar(open, TODAY, { view: "week", date: TODAY, now: NOW }).includes("ルータ設定の作成"));
  assert.ok(!renderCalendar(ab, TODAY, { view: "week", date: TODAY, now: NOW }).includes("ルータ設定の作成"));
});

// ---- 完了したプロジェクトの読み取り専用（リスト・ガント・窓・編集欄） ----
const LOCK_T = "完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます";
const LOCK_P = "完了したプロジェクトは編集できません。状態を戻すと編集できます";
/** 属性 attr を持つ input・select・button のタグをすべて返す */
const tagsWith = (html, attr) => [...html.matchAll(new RegExp(`<(?:input|select|button)\\b[^>]*\\b${attr}[^>]*>`, "g"))].map((m) => m[0]);
const isOff = (tag) => /\sdisabled(\s|>|$)/.test(tag);
const closedAA = (status = "完了") => {
  const d = load();
  d.projects.find((p) => p.id === "AA").status = status;
  d.tasks.find((t) => t.id === "AA-0003").waitingOn = { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-15" }; // 待ち先・回答予定日の欄も出す
  return d;
};

test("閉じたプロジェクトのリスト: タスクの入力欄・選択・チェック・ボタンはすべて disabled（title に理由）。⠿・＋・チェックの × は出さない。見出しに説明。状態の選択だけ有効", () => {
  const html = renderProjects(closedAA(), TODAY, { view: "list", filter: "AA", checkOpen: new Set(["AA-0005"]) });
  const fs = tagsWith(html, "data-f=");
  assert.equal(fs.length, 7 * 11, "7 行 × 11 項目（大項目・中項目・件名・プロジェクト・状態・開始・期限・繰り返し・待ち先・回答予定日・メモ）");
  for (const tag of fs) assert.ok(isOff(tag) && tag.includes(`title="${LOCK_T}"`), tag);
  for (const a of ["data-bksel=", "data-del=", "data-ckdone=", "data-cktext=", "data-ckadd=", "data-addpre="]) {
    const tags = tagsWith(html, a);
    assert.ok(tags.length > 0, a);
    for (const tag of tags) assert.ok(isOff(tag), tag);
  }
  for (const a of ["data-mvh=", "data-mvsec=", "data-addat=", "data-ckmv=", "data-ckdel=", "data-rmpre=", "data-msadd="]) assert.ok(!html.includes(a), a);
  // プロジェクト自体の項目
  for (const a of ['data-pf="name"', 'data-pf="start"', 'data-pf="due"', "data-mf=", "data-msdel=", "data-pdel="]) {
    const tags = tagsWith(html, a);
    assert.ok(tags.length > 0, a);
    for (const tag of tags) assert.ok(isOff(tag) && tag.includes(`title="${LOCK_P}"`), tag);
  }
  const st = tagsWith(html, 'data-pf="status"');
  assert.equal(st.length, 1);
  assert.ok(!isOff(st[0]), "状態の選択は有効（再開の入口）");
  assert.ok(html.includes(LOCK_P), "見出しに常時の説明");
  const note = html.indexOf(`lock-note">${LOCK_P}`);
  assert.ok(note > html.indexOf('data-pf="status"') && note < html.indexOf('class="phead"'), "説明は状態の選択の近く（見出しの行）");
  // チェックの開閉は読むためなので有効のまま（項目があるとき）
  assert.ok(!isOff(tagsWith(html, 'data-cktoggle="AA-0005"')[0]));
});

test("進行中のプロジェクトのリストは今まで通り（理由の title・説明なし、⠿・＋ あり、待ち先以外の data-f は disabled なし）", () => {
  const d = load();
  for (const t of d.tasks) if (t.status === "Done") Object.assign(t, { status: "In Progress", doneAt: null }); // Done のタスクは読み取り専用なので、ここでは使わない
  d.tasks.find((t) => t.id === "AA-0003").waitingOn = { party: "ベンダーX", since: "2026-10-09", expected: "2026-10-15" };
  const html = renderProjects(d, TODAY, { view: "list", filter: "AA", checkOpen: new Set(["AA-0005"]) });
  assert.ok(!html.includes("編集できません"));
  for (const a of ["data-mvh=", "data-mvsec=", "data-addat=", "data-ckmv=", "data-ckdel=", "data-rmpre=", "data-msadd="]) assert.ok(html.includes(a), a);
  const offs = tagsWith(html, "data-f=").filter(isOff);
  assert.ok(offs.every((tag) => /data-f="(party|expected)"/.test(tag)), offs.join("\n"));
  for (const a of ['data-pf="name"', "data-mf=", "data-pdel=", "data-del=", "data-bksel="]) assert.ok(!tagsWith(html, a).some(isOff), a);
});

test("閉じたプロジェクトのガント: バーに gdrag・つまみを付けない（data-gt は残り、窓は開ける）。◆・全体バーのドラッグ、⠿・×・＋・＋ マイルストーンを出さない。見出しに説明、状態の選択は有効", () => {
  const html = gantt(closedAA(), ["AA"]);
  const n = load().tasks.filter((t) => t.projectId === "AA").length;
  assert.equal(count(html, /data-gt="/g), n, "バーの data-gt（クリックで窓・前のタスクの強調）は残す");
  assert.equal(count(html, /data-gedit="/g), n, "タスク名のクリックで窓を開ける");
  for (const s of ["gdrag", "data-gh=", "data-gms=", "data-gp=", "data-mvh=", "data-mvsec=", 'data-del="', "data-gopen=", "data-msgopen=", "ドラッグで"]) assert.ok(!html.includes(s), s);
  assert.ok(html.includes('class="ms"'), "◆ は表示する");
  const st = tagsWith(html, 'data-pf="status"');
  assert.equal(st.length, 1);
  assert.ok(!isOff(st[0]));
  const note = html.indexOf(`lock-note">${LOCK_P}`);
  assert.ok(note > html.indexOf('data-pf="status"') && note < html.indexOf('class="gwrap"'), "見出しの状態の選択の近くに説明");
  // 進行中は今まで通り
  const open = gantt(load(), ["AA"]);
  for (const s of ["gdrag", "data-gh=", "data-gms=", "data-gp=", "data-mvh=", "data-mvsec=", 'data-del="', "data-gopen=", "data-msgopen="]) assert.ok(open.includes(s), s);
  assert.ok(!open.includes("編集できません"));
});

test("閉じたプロジェクトの「すべて」（完了を表示）: 閉じたプロジェクトだけ読み取り専用で、ほかは編集できる", () => {
  const html = gantt(closedAA(), ["AA", "AB"]);
  assert.ok(html.includes('data-gp="AB"') && !html.includes('data-gp="AA"'));
  assert.ok(html.includes('data-gopen="AB"') && !html.includes('data-gopen="AA"'));
  assert.ok(html.includes('data-del="AB-0001"') && !html.includes('data-del="AA-0001"'));
  const list = renderProjects(closedAA(), TODAY, { view: "list", filter: "all", showClosed: true });
  assert.ok(!isOff(tagsWith(list, 'data-f="title" data-id="AB-0002"')[0]));
  assert.ok(isOff(tagsWith(list, 'data-f="title" data-id="AA-0001"')[0]));
});

test("閉じたプロジェクトのタスクの窓（renderTaskPop）: 開けるが、入力欄・状態・チェック・削除は disabled、説明を出す", () => {
  const html = renderProjects(closedAA(), TODAY, { view: "gantt", filter: "AA", tpop: { id: "AA-0005", x: 10, y: 10 } });
  const pop = html.slice(html.indexOf("data-tpop "));
  assert.ok(pop.includes("AA-0005"), "窓は開く");
  const fs = tagsWith(pop, "data-f=");
  assert.ok(fs.length >= 7, `${fs.length}`);
  for (const tag of fs) assert.ok(isOff(tag) && tag.includes(`title="${LOCK_T}"`), tag);
  for (const a of ["data-ckdone=", "data-cktext=", "data-ckadd=", "data-del="]) for (const tag of tagsWith(pop, a)) assert.ok(isOff(tag), tag);
  assert.ok(!pop.includes("data-ckmv=") && !pop.includes("data-ckdel=") && !pop.includes("data-rmpre="));
  assert.ok(pop.includes(LOCK_T), "窓にも説明");
  assert.ok(!isOff(tagsWith(pop, "data-tpopclose")[0]) && !isOff(tagsWith(pop, "data-goto=")[0]), "閉じる・リストで開くは使える");
  // 進行中は disabled なし
  const open = renderProjects(load(), TODAY, { view: "gantt", filter: "AA", tpop: { id: "AA-0005", x: 10, y: 10 } });
  const op = open.slice(open.indexOf("data-tpop "));
  assert.ok(!tagsWith(op, "data-f=").some(isOff) && !op.includes("編集できません"));
});

test("checklistEditorHtml・predEditHtml: lock があれば、チェック・文言・追加・前のタスクの選択を disabled にし、⠿・× を出さない", () => {
  const d = closedAA();
  const t = d.tasks.find((x) => x.id === "AA-0005");
  const ck = checklistEditorHtml(t, { lock: LOCK_T });
  for (const a of ["data-ckdone=", "data-cktext=", "data-ckadd="]) for (const tag of tagsWith(ck, a)) assert.ok(isOff(tag) && tag.includes(`title="${LOCK_T}"`), tag);
  assert.ok(!ck.includes("data-ckmv=") && !ck.includes("data-ckdel="));
  assert.ok(checklistEditorHtml(t).includes("data-ckmv=") && !checklistEditorHtml(t).includes("disabled"));
  const pe = predEditHtml(d, d.tasks.find((x) => x.id === "AA-0006"));
  assert.ok(isOff(tagsWith(pe, "data-addpre=")[0]) && !pe.includes("data-rmpre=") && pe.includes("AA-0004"), "札は読めるが外せない");
});

test("閉じたプロジェクト: 待ち超過（▲ N 日超過）の印・赤も出さない（ガントの待ちラベル・リストの行）", () => {
  const d = closedAA();
  const g = gantt(d, ["AA"]);
  assert.ok(g.includes("待ち: ベンダーX") && !g.includes("日超過") && !g.includes("late"), "待ちラベルは出すが、超過の印・赤の帯はない");
  const l = renderProjects(d, TODAY, { view: "list", filter: "AA" });
  assert.ok(!l.includes("日超過") && !/<tr class="[^"]*late/.test(l));
  const open = closedAA("進行中");
  assert.ok(gantt(open, ["AA"]).includes("日超過"), "進行中は出す");
});

/* ---------- 完了したプロジェクト: カレンダーの枠・追加と付け替えの選択肢（SPEC closed-projects-readonly 流れ 3・4） ---------- */
/** select 要素（属性 attr を持つ）の option の値の一覧 */
const optValues = (html, attr) => [...(new RegExp(`<select[^>]*${attr}[^>]*>([^]*?)</select>`).exec(html)?.[1] ?? "").matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
const selectedOf = (html, attr) => /<option value="([^"]*)"\s*selected/.exec(new RegExp(`<select[^>]*${attr}[^>]*>([^]*?)</select>`).exec(html)?.[1] ?? "")?.[1];

test("renderCalendar: 完了したプロジェクトのタスクの枠は、薄く（locked）出し、ドラッグ・下端のつまみ・選ぶ属性（data-dragsess・draggable・data-rz・data-actbar）を持たない", () => {
  for (const st of ["完了"]) {
    const d = load();
    d.projects.find((p) => p.id === "AA").status = st;
    d.projects.find((p) => p.id === "AC").status = st;
    const wk = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW });
    const s3 = blkOf(wk, `title="切替手順書の作成\\(予定\\) ${st}したプロジェクトのタスクは編集できません`);
    assert.ok(s3, "閉じたプロジェクトの枠も出る（title に理由）");
    assert.match(s3, /class="blk task [^"]*\blocked\b/, st);
    assert.ok(!/draggable|data-dragsess|data-rz=/.test(s3), s3);
    const s8 = renderCalendar(d, TODAY, { view: "week", date: S8_DAY, now: NOW });
    assert.ok(!s8.includes('data-actbar="S8"'), "実績のブロックも選べない");
    assert.match(s8, /class="blk task act[^"]*\blocked\b/, "実績のブロックも薄い");
    // 開いているプロジェクトの枠は、今までどおり
    assert.ok(wk.includes('data-dragsess="S5"') && wk.includes('data-rz="S5"'), "AB の枠は動かせる");
    assert.ok(!blkOf(wk, 'data-dragsess="S5"').includes("locked"));
  }
});

test("付け替えの選択肢（リストの行・窓・編集欄・一括操作）: 完了したプロジェクトを出さない。現在のプロジェクトが閉じているタスクは、現在の値だけ（disabled）", () => {
  const d = load();
  d.projects.find((p) => p.id === "AC").status = "完了";
  const list = renderProjects(d, TODAY, { filter: "AA", view: "list", sel: new Set(["AA-0004"]), bk: { status: "Done", days: "3", date: "", project: "" } });
  assert.deepEqual(optValues(list, 'data-f="projectId" data-id="AA-0004"'), ["", "AA", "AB"], "リストの行");
  assert.deepEqual(optValues(list, 'data-bkv="project"'), ["", "none", "AA", "AB"], "一括操作");
  for (const h of [renderTaskPop(d, { id: "AA-0004", x: 0, y: 0 }, ""), renderTaskPop(d, { id: "AA-0004", x: 0, y: 0 }, "", { ids: false })]) assert.deepEqual(optValues(h, 'data-f="projectId" data-id="AA-0004"'), ["", "AA", "AB"], "窓・編集欄");
  const ac = renderProjects(d, TODAY, { filter: "AC", view: "list" });
  assert.deepEqual(optValues(ac, 'data-f="projectId" data-id="AC-0001"'), ["AC"], "閉じたプロジェクトのタスクは、現在の値だけ");
  assert.match(ac, /<select[^>]*data-f="projectId" data-id="AC-0001"[^>]*disabled[^>]*><option value="AC"\s*selected/);
  for (const h of [renderTaskPop(d, { id: "AC-0001", x: 0, y: 0 }, ""), renderTaskPop(d, { id: "AC-0001", x: 0, y: 0 }, "", { ids: false })]) assert.deepEqual(optValues(h, 'data-f="projectId" data-id="AC-0001"'), ["AC"], "窓・編集欄");
  const none = load(); none.tasks.find((t) => t.id === "ZZ-0001").projectId = null;
  assert.deepEqual(optValues(renderTaskPop(none, { id: "ZZ-0001", x: 0, y: 0 }, ""), 'data-f="projectId"'), ["", "AA", "AB", "AC"], "プロジェクトなしのタスクは閉じていない扱い");
});

const dueCells = (html) => (html.match(/<div class="duecell">.*?(?=<div class="duecell">|<div class="hrs">)/gs) ?? []).join(""); // 期限の行の各日のセルだけ（枠の件名と区別する）
test("renderCalendar(week): 期限の行に、保留のプロジェクトのタスクは出さない（進行中は出す）", () => {
  for (const status of ["保留"]) {
    const d = load();
    d.projects.find((p) => p.id === "AB").status = status; // AB-0002（期限 2026-10-23）は表示中の週
    const html = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW });
    assert.ok(!dueCells(html).includes("ルータ設定の作成"), status);
  }
  assert.ok(dueCells(renderCalendar(load(), TODAY, { view: "week", date: TODAY, now: NOW })).includes("ルータ設定の作成"));
});

test("renderProjects: 「完了を表示」の次に「並べ替え」のボタン（data-projsort）を、ガントとリストの両方に出す。窓（opts.projSort）は開いているときだけ出す", () => {
  const d = load();
  for (const view of ["gantt", "list"]) {
    const html = renderProjects(d, TODAY, { filter: "all", view, window: "m6" });
    const end = html.slice(html.indexOf('<div class="ptool-row">'));
    assert.match(end, /data-showclosed[\s\S]*?<\/label><button class="chip-btn" data-projsort/, `${view}: 完了を表示のすぐ後ろ`);
    assert.match(end, /data-projsort[^>]*>プロジェクトの並べ替え<\/button>/, `${view}: 文字は「プロジェクトの並べ替え」（見出しの ⠿ の並べ替えと区別する）`);
    assert.ok(!html.includes("data-projsortpop"), `${view}: 閉じているときは窓を出さない`);
    assert.ok(renderProjects(d, TODAY, { filter: "all", view, window: "m6", projSort: true }).includes("data-projsortpop"), `${view}: 開いているときは窓を出す`);
  }
});

test("renderProjSort: 全プロジェクト（完了も）を data.projects の順に「名前（状態）」で並べ、先頭の ↑ と末尾の ↓ は押せない", () => {
  const d = load();
  d.projects[1].status = "完了";
  d.projects.reverse(); // AC, AB, AA
  const html = renderProjSort(d);
  const rows = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => /<span[^>]*>([^<]*)<\/span>/.exec(r)[1]), d.projects.map((p) => `${p.name}（${p.status}）`));
  assert.match(rows[0], /<button[^>]*data-projmv="AC:-1"[^>]*disabled/, "先頭の ↑ は押せない");
  assert.doesNotMatch(rows[0], /data-projmv="AC:1"[^>]*disabled/);
  assert.match(rows[2], /<button[^>]*data-projmv="AA:1"[^>]*disabled/, "末尾の ↓ は押せない");
  assert.doesNotMatch(rows[1], /disabled/, "中ほどは両方押せる");
  assert.ok(!html.includes("data-projsortclose") && !html.includes("閉じる"), "閉じるボタンはない（外のクリック・Esc・「並べ替え」で閉じる）");
  const one = renderProjSort({ ...d, projects: [d.projects[0]] });
  assert.equal(count(one, /disabled/g), 2, "1 件なら両方押せない");
});

test("renderProjSort: 行ごとにドラッグの「⠿」（data-projmvh）を出し、行は data-projrow を持つ（完了も）", () => {
  const d = load();
  d.projects[1].status = "完了";
  const rows = [...renderProjSort(d).matchAll(/<li[^>]*>[\s\S]*?<\/li>/g)].map((m) => m[0]);
  assert.equal(rows.length, 3);
  rows.forEach((r, i) => {
    const p = d.projects[i];
    assert.match(r, new RegExp(`^<li class="psort-r" data-projrow="${p.id}">`), `${p.id}: 行の ID`);
    assert.match(r, new RegExp(`<span class="mv" draggable="true" data-projmvh="${p.id}" title="ドラッグで並べ替え" aria-label="${p.name} を並べ替え">⠿</span>`), `${p.id}: ⠿`);
  });
});

test("状態の選択（リスト・一括・絞り込み・作業中の欄）に、Cancelled が出る。To Do・In Progress・Waiting・Done・Cancelled の順", () => {
  const html = renderProjects(load(), TODAY, { filter: "AA", view: "list", window: "m6", sel: new Set(["AA-0004"]), bk: { status: "Done", days: "3", date: "", project: "" } });
  const optsOf = (re) => [...re.exec(html)[1].matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  assert.deepEqual(optsOf(/data-f="status" data-id="AA-0001"[^>]*>([\s\S]*?)<\/select>/), ["To Do", "In Progress", "Waiting", "Done", "Cancelled"], "リストの行");
  assert.deepEqual(optsOf(/data-bkv="status"[^>]*>([\s\S]*?)<\/select>/), ["To Do", "In Progress", "Waiting", "Done", "Cancelled"], "一括");
  assert.deepEqual(optsOf(/data-tstatus[^>]*>([\s\S]*?)<\/select>/), ["状態すべて", "To Do", "In Progress", "Waiting", "Done", "Cancelled"], "絞り込み");
});


test("projectCloseAskHtml: 確認の本文は「タスクが全部 Done になりました」", () => {
  for (const to of ["完了"]) {
    const h = projectCloseAskHtml({ projectId: "AC", to }, "X");
    assert.ok(h.includes("タスクが全部 Done になりました"), h);
  }
});

test("renderGantt: バーの塗り（gck）と hideDone は、Done・Cancelled を対象にする。Cancelled の点・棒は灰色の破線", () => {
  const d = load();
  const t = d.tasks.find((x) => x.id === "AA-0005");
  t.checklist = [{ id: "c1", text: "a", done: true }, { id: "c2", text: "b", done: false }];
  assert.ok(grow(gantt(d, ["AA"]), "AA-0005").includes("gck"));
  t.status = "Done";
  assert.ok(!grow(gantt(d, ["AA"]), "AA-0005").includes("gck"), "Done の塗りは出ない");
  assert.ok(!gantt(d, ["AA"], { hideDone: true }).includes('data-gt="AA-0005"'), "Done は隠れる");
  t.status = "Cancelled";
  const g = gantt(d, ["AA"]);
  assert.ok(!grow(g, "AA-0005").includes("gck"), "Cancelled の塗りは出ない");
  assert.ok(/s-cancel|b-cancel/.test(grow(g, "AA-0005")), "灰色の破線の見た目");
  assert.ok(!gantt(d, ["AA"], { hideDone: true }).includes('data-gt="AA-0005"'), "Cancelled も隠れる");
});

test("Cancelled のタスクの札は取り消し線（pill cancel）。Done の札には ✓", () => {
  assert.ok(prioModule.statusPill({ status: "Cancelled" }).includes('class="pill cancel"'));
  assert.ok(prioModule.statusPill({ status: "Done" }).includes("✓ "));
});

test("文言: 完了を表示のチェックボックス・ガントの隠すボタン・案内に「中止」は出ない。隠すボタンは Done の行だけを隠す", () => {
  const d = load();
  for (const view of ["gantt", "list"]) assert.match(renderProjects(d, TODAY, { filter: "all", view, window: "m6" }), /<input type="checkbox" data-showclosed> 完了を表示/, view);
  assert.match(gantt(d, ["AA"]), /<button class="chip-btn" data-hidedone aria-pressed="false">完了したタスクを隠す<\/button>/);
  assert.equal(CLOSED_HIDDEN, "完了したプロジェクトを隠しています。『完了を表示』を押すと、また出ます。");
  assert.ok(!CLOSED_HIDDEN.includes("中止") && !gantt(d, ["AA"]).includes("中止"));
});

test("projectCloseAskHtml: 「完了にする」だけで、「中止にする」は出ない", () => {
  const h = projectCloseAskHtml({ projectId: "AC", to: "完了" }, "X");
  assert.ok(h.includes(">完了にする<") && !h.includes("中止"), h);
});

test("見出しの状態の選択は 3 つ（進行中・保留・完了）", () => {
  const html = gantt(load(), ["AA"]);
  const m = /data-pf="status" data-pid="AA"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  assert.deepEqual([...m[1].matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((x) => x[1]), ["進行中", "保留", "完了"]);
});

test("renderSchedule: 操作の行に「＋ 会議を追加」が無い（週・日）", () => {
  for (const view of ["week", "day"]) {
    const h = renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW });
    assert.ok(!h.includes("data-mtgadd") && !h.includes("会議を追加"), view);
  }
});


test("renderSchedule: 会議を選んでも、操作の行に削除のボタンは出ない", () => {
  for (const selMtg of ["m2", "m1"]) {
    const h = renderSchedule(load(), TODAY, { view: "day", date: TODAY, now: NOW15, selMtg });
    assert.ok(!h.includes("data-delsel"), selMtg);
  }
});

// ---- 週表示の右の列（renderWeekSide）: この週のタスク候補だけ ----
test("renderWeekSide: 「この週のタスク候補」だけ。今日のタスク・催促・今日へ・編集・完了・取っ手が無く、週の移動と注記がある", () => {
  const d = tdData();
  Object.assign(d.tasks.find((t) => t.id === "AA-0003"), { status: "Waiting", waitingOn: { party: "A", since: "2026-10-01", expected: "2026-10-10" } });
  const html = renderWeekSide(d, TODAY, { week: TD_WEEK, now: TD_NOW });
  for (const s of ['id="h-rk"', 'data-tdweek="-1"', "data-tdweek-today", "候補の行を、カレンダーへドラッグすると、その時刻に予定の枠を置けます。"]) assert.ok(html.includes(s), s);
  for (const s of ['id="h-td"', "data-tddrop", 'aria-label="催促"', "data-tdplan", "data-gedit", "data-tdopen", "data-tdrag", "data-pref", "side-toggle", "<h3>この日の予定に登録済み"]) assert.ok(!html.includes(s), s);
  assert.ok(html.startsWith('<div class="side full wkside">'));
});

test("renderWeekSide: 未完了の行は data-dragtask でカレンダーへドラッグできる。完了の組の行はドラッグできない", () => {
  const html = renderWeekSide(tdData(), TODAY, { week: TD_WEEK, now: TD_NOW });
  for (const id of ["AA-0001", "AA-0002", "AA-0003"]) assert.ok(rowIn(html, id).includes(`draggable="true" data-dragtask="${id}"`), id);
  assert.ok(rowIn(html, "AA-0004") && !rowIn(html, "AA-0004").includes("draggable"));
});

test("renderSchedule(week): 保存済みの showPrio が false でも右の列が出る。取っ手が無い", () => {
  const w = renderSchedule(load(), TODAY, { view: "week", date: TODAY, now: NOW, showPrio: false });
  assert.ok(w.includes('class="side full wkside"') && w.includes('id="h-rk"'));
  for (const s of ["data-pref", "side-toggle", 'class="cols one"']) assert.ok(!w.includes(s), s);
});

test("renderSchedule(week): 今日の枠のあるタスクの窓を開いたとき、未来の枠の解除の確認は、窓の中に 1 つだけ出る", () => {
  const { d } = withToday();
  const html = renderSchedule(d, TODAY, { view: "week", date: TODAY, now: NOW, tpop: { id: "AA-0005", x: 0, y: 0 }, pendingDone: { id: "AA-0005", status: "Done", n: 1, future: ["S3"] } });
  assert.equal(count(html, /data-doneok="AA-0005"/g), 1, "窓の中に 1 つ（右の列の行と二重にしない）");
});

test("renderSchedule(day): 見ている日に枠のあるタスクの窓でも、Done の確認（未来の枠の解除）は窓の中に 1 つ出る（日表示にはそのタスクの行が無い）", () => {
  const { d } = withToday();
  assert.ok(todayTasks(d, TODAY).map((r) => r.task.id).includes("AA-0005"), "前提: 今日に枠がある");
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW, tpop: { id: "AA-0005", x: 0, y: 0 }, pendingDone: { id: "AA-0005", status: "Done", n: 1, future: ["S3"] } });
  assert.equal(count(html, /data-doneok="AA-0005"/g), 1);
});

// ---- 日表示の配置（1 日の列と右の領域） ----
test("renderSchedule(day): 操作の行・入力欄が全幅の上、その下に 1 日の列（#calslot）と右の領域（dayright）が並ぶ。取っ手は無い", () => {
  const h = sched(load());
  assert.ok(h.startsWith('<div class="sday"><section class="panel"><div class="stop">'));
  assert.ok(h.includes('<div class="dgrid"><div id="calslot">'));
  assert.ok(h.indexOf('id="calslot"') < h.indexOf('class="side full dayright"'));
  assert.ok(!h.includes('class="cols') && !h.includes("data-pref"));
});

test("renderSideFull: 催促の帯が先頭、その下に「この週のタスク候補」。催促 0 件なら帯は無い。候補の週の移動は無い", () => {
  const h = tdHtml(chData());
  const at = (s) => h.indexOf(s);
  assert.ok(at('aria-label="催促"') >= 0 && at('aria-label="催促"') < at('id="h-rk"'));
  assert.ok(!h.includes("data-tdweek"));
  assert.ok(!tdHtml(tdData()).includes('aria-label="催促"'));
});

test("renderSchedule(day): 保存済みの showPrio が false でも、右の領域（この週のタスク候補）が出る。取っ手が無い", () => {
  const h = sched(load(), { showPrio: false });
  for (const s of ['class="side full dayright"', 'id="h-rk"']) assert.ok(h.includes(s), s);
  assert.ok(!h.includes("data-pref") && !h.includes("side-toggle"));
});

/* ---------- 日表示の右の領域を、見ている日に切り替える ---------- */
const D19 = "2026-10-19", D21 = "2026-10-21", D22 = "2026-10-22";

test("dayPlanHtml(weekView): 見ている日の行に切り替わる", () => {
  const html = tdPlan(tdData(), { day: D21 });
  assert.ok(tdTodayRow(html, "AA-0002").includes("13:00–14:00"), "S1");
  assert.ok(!tdTodayRow(html, "AA-0002").includes("15:00–16:00"), "S2 は今日の枠");
});

test("renderSideFull: 「今日へ」は見ている日が今日でないとき「この日へ」。登録済みの組は見ている日で判定する", () => {
  assert.ok(tdRow(tdHtml(tdData(), { day: TODAY }), "AA-0001").includes(">今日へ<"));
  const html = tdHtml(tdData(), { day: D21 });
  assert.ok(tdRow(html, "AA-0001").includes(">この日へ<") && !tdRow(html, "AA-0001").includes(">今日へ<"));
  assert.ok(html.includes("この日に登録済み 1 件 ▾") && tdRegdRow(html, "AA-0002"));
  assert.ok(tdRegdRow(html, "AA-0002").includes('title="この日に登録済み"') && tdRegdRow(html, "AA-0002").includes('aria-label="この日に登録済み"'));
  const none = tdHtml(tdData(), { day: D22 });
  assert.ok(!none.includes("この日に登録済み") && !tdRegdRow(none, "AA-0002") && tdRow(none, "AA-0002").includes("data-tdrow"), "枠のない日は、登録済みの組が無い");
});

test("renderSideFull: 見ている日が今日以外のとき、plan の欄は「この日に入れる」", () => {
  const plan = { key: "AA-0001", start: "08:00", minutes: 60 };
  const p = tdHtml(tdData(), { day: D21, plan });
  assert.ok(p.includes(">この日に入れる<") && p.includes('aria-label="この日へ入れる"'));
  const q = tdHtml(tdData(), { day: TODAY, plan });
  assert.ok(q.includes(">今日に入れる<") && q.includes('aria-label="今日へ入れる"'));
});


test("planDefault: 見ている日が今日なら今の時刻を 15 分刻みに切り上げ、今日以外は 08:00。長さは 60 分", () => {
  assert.deepEqual(planDefault(TD_NOW, TODAY), { start: "10:30", minutes: 60 });
  assert.deepEqual(planDefault(TD_NOW, D21), { start: "08:00", minutes: 60 });
  assert.deepEqual(planDefault(TD_NOW, D19), { start: "08:00", minutes: 60 });
  assert.deepEqual(planDefault(TD_NOW), { start: "10:30", minutes: 60 });
});

test("renderSchedule(day): 日付を動かすと、操作の行の合計が切り替わり、催促は変わらない。候補に週の移動は無い", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0010", { title: "見積の返事", status: "Waiting", waitingOn: { party: "取引先A", since: "2026-10-10", expected: "2026-10-17" } }));
  const at = (date) => renderSchedule(d, TODAY, { view: "day", date, now: TD_NOW });
  const summary = (h) => h.match(/class="summary">[^]*?<\/div>/)?.[0] ?? h.slice(h.indexOf('class="summary"'), h.indexOf('class="summary"') + 400);
  assert.ok(summary(at(D19)).includes('実績 <b class="mono">0.5時間</b>'));
  assert.ok(summary(at(D21)).includes('実績 <b class="mono">0.0時間</b>') && summary(at(D21)).includes('予定 <b class="mono">1件</b>'));
  const chase = (h) => h.match(/<section[^>]*aria-label="催促"[^]*?<\/section>/)?.[0];
  assert.ok(chase(at(D19)) && chase(at(D19)) === chase(at(D21)), "催促は今日の基準");
  for (const date of [D19, D21]) assert.ok(!at(date).includes("data-tdweek"), "候補に週の移動は無い");
});

test("renderSchedule(day): 候補の週は見ている日の週（月・年の境目）", () => {
  const d = tdData();
  d.tasks.push(tdTask("AA-0009", { title: "年末のタスク", due: "2026-12-30" }), tdTask("AA-0008", { title: "週明けのタスク", due: "2026-10-28" }));
  const cand = (date) => { const h = renderSchedule(d, TODAY, { view: "day", date, now: TD_NOW, side: { week: TD_WEEK, cgOpen: cgAll } }); return h.slice(h.indexOf('id="h-rk"')); };
  assert.ok(cand("2027-01-01").includes("年末のタスク"));
  assert.ok(!cand("2026-11-01").includes("年末のタスク"));
  assert.ok(cand("2026-11-01").includes("週明けのタスク"), "10/26〜11/1 の週");
});

test("dayPlanHtml(weekView): 見ている日に枠のあるタスクが 0 件なら案内を出す", () => {
  const col = tdPlan(tdData(), { day: D22 });
  assert.ok(col.includes("この日に予定のあるタスクはありません。候補をカレンダーへドラッグします。"), col);
});

test("dayPlanHtml(weekView): 保留・完了のプロジェクトのタスクは、見ている日の枠があっても行に出ない", () => {
  const d = tdData();
  d.projects.push({ id: "PH", name: "保留案件", status: "保留" });
  d.tasks.push(tdTask("AA-0010", { projectId: "PH", title: "保留のタスク", sessions: [{ id: "S10", date: D21, start: "09:00", end: "10:00", kind: "planned" }] }));
  assert.ok(!tdPlan(d, { day: D21 }).includes("保留のタスク"));
  const h = renderSchedule(d, TODAY, { view: "day", date: D21, now: TD_NOW });
  assert.ok(h.slice(h.indexOf('id="calslot"'), h.indexOf('class="side full')).includes('data-dragsess="S10"'));
});

/* ---------- 見ている日が過去・今日・未来のときの操作 ---------- */
const FUTURE_WHY = "まだ始まっていない日です";

test("renderSideFull・選んだ日の予定: 未来の日は「実績修正」が押せず、理由が添う。予定変更・編集・この日へ・催促は押せる", () => {
  const d = chData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S9", date: D21, start: "08:00", end: "08:30", kind: "actual" });
  const html = tdHtml(d, { day: D21 }), r = tdTodayRow(tdPlan(d, { day: D21 }), "AA-0002");
  const btn = (attr) => r.match(new RegExp(`<button[^>]*${attr}[^>]*>`))?.[0] ?? "";
  const clr = btn('data-actfix="S9"');
  assert.ok(clr.includes(" disabled") && clr.includes(`title="${FUTURE_WHY}"`), clr);
  assert.equal(r.split(`<span class="note tdwhy">${FUTURE_WHY}</span>`).length, 2, "注記は 1 つ");
  for (const a of ["data-rtopen", "data-gedit"]) assert.ok(btn(a) && !btn(a).includes("disabled"), a);
  assert.ok(tdRow(html, "AA-0001").includes("data-tdplan") && !/<button[^>]*data-tdplan[^>]*disabled/.test(tdRow(html, "AA-0001")), "この日へ");
  for (const a of ["data-chasedone", "data-chaseedit"]) assert.ok(new RegExp(`<button[^>]*${a}[^>]*>`).test(html) && !new RegExp(`<button[^>]*${a}[^>]*disabled`).test(html), a);
});

test("renderSideFull: 過去・今日の日は、実績修正が押せる", () => {
  for (const [day, clr] of [[D19, "S3"], [TODAY, "S3"]]) {
    const d = tdData();
    d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S3").date = day;
    const r = tdTodayRow(tdPlan(d, { day }), "AA-0002");
    for (const a of [`data-actfix="${clr}"`]) assert.ok(r.includes(a) && !new RegExp(`<button[^>]*${a}[^>]*disabled`).test(r), `${day}: ${a}`);
    assert.ok(!r.includes("tdwhy") && !r.includes("disabled"), day);
  }
});

// ---- 選んだ日の予定の行の「予定変更」（「外す」は廃止）----
test("選んだ日の予定の行: 実績のない予定の枠は「予定変更」（data-rtopen）だけで、「外す」（data-tdunplan）は無い。実績を持つ枠は「実績修正」だけ（予定変更は出ない）", () => {
  const html = tdHtml(tdData()), r = tdTodayRow(tdPlan(tdData()), "AA-0002");
  assert.ok(/<button[^>]*data-rtopen="S2"[^>]*>予定変更<\/button>/.test(r) &&!/<button[^>]*data-rtopen="S2"[^>]*disabled/.test(r), r);
  assert.ok(!r.includes("data-tdunplan") && !r.includes(">外す<"), r);
  assert.ok(!tdRow(html, "AA-0002").includes("data-rtopen"), "右の列には出ない");
  const d = tdData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S2").actual = { date: TODAY, start: "15:00", end: "15:30" };
  const x = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(!x.includes("data-rtopen") && x.includes('data-actfix="S2"') && !x.includes("data-tdactclear"), x);
  assert.ok(x.includes("今日の分は記録済み") && !x.includes("今日の分は" + "完了"), x);
});

test("今日の行: 過ぎた予定で実績のない枠（未確認）にも「予定変更」が出る。未来の日でも押せる", () => {
  const d = tdData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S2").start = "08:00", d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S2").end = "09:00";
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r.includes("未確認") && r.includes('data-rtopen="S2"'), r);
  const f = tdData();
  f.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S1").date = "2026-10-21";
  const fr = tdTodayRow(tdPlan(f, { day: "2026-10-21" }), "AA-0002");
  assert.ok(/<button[^>]*data-rtopen="S1"[^>]*>/.test(fr) && !/<button[^>]*data-rtopen="S1"[^>]*disabled/.test(fr), "予定変更も押せる");
});

test("今日の行: opts.askUnplan（廃止）を渡しても、「外す」の確認は出ない", () => {
  const r = tdTodayRow(tdPlan(tdData(), { askUnplan: "S2" }), "AA-0002");
  assert.ok(!r.includes("data-tdunplanok") && !r.includes("の枠を外します"), r);
});

test("今日の行: 閉じたプロジェクトのタスクは、今日のタスクの行そのものが出ない（isTaskInactive）ので、「外す」も確認も出ない", () => {
  const d = tdData();
  d.projects[0].status = "完了";
  const html = tdPlan(d, { askUnplan: "S2" });
  assert.equal(tdTodayRow(html, "AA-0002"), "");
  assert.ok(!html.includes("data-tdunplan"), "どの行にも出ない");
});

// ---- 入力欄の作り替え（時刻の部品。タスク 3）----
test("枠の実績の入力欄（data-ac）・「予定どおり」（data-acplan）は出ない", () => {
  const html = sched(withPlan({ id: "S9", date: TODAY, start: "08:00", end: "09:00" }), { selSess: "S9" });
  assert.ok(!html.includes('class="actform"') && !html.includes("data-ac=") && !html.includes("data-acplan"), "枠を選ぶ経路は無い");
});

// 右の列の行の「時刻を直す」の欄（renderSideFull の opts.retime = 枠の ID）。枠を選ぶ経路は無い
const rtRowOf = (d, o = {}) => rowIn(tdPlan(d, o), "AA-0005");
const rtPlan = (extra = {}) => withPlan({ id: "S9", date: TODAY, start: "08:00", end: "09:00", ...extra });

test("retimeForm: 時刻の部品（data-rt=len）。実績のない枠は「この枠を削除」が押せる（確認は出さない）。実績を持つ枠は入力欄と削除が disabled で「実績のある枠の予定は変えられません。実績を外すと変えられます」", () => {
  const rt = rtRowOf(rtPlan(), { retime: "S9" });
  assert.match(rt, /data-rt="len"[^>]*value="60"/);
  assert.match(rt, /<button[^>]*data-delsess="S9"[^>]*>[^<]*この枠を削除/);
  assert.ok(!/data-delsess="S9"[^>]*disabled/.test(rt));
  assert.ok(!rt.includes("この枠だけ削除します"), "確認の文は無い");
  const rta = rtRowOf(rtPlan({ actual: { date: TODAY, start: "08:00", end: "09:00" } }), { retime: "S9" });
  assert.ok(rta.includes("実績のある枠の予定は変えられません。実績を外すと変えられます"), rta);
  assert.match(rta, /data-rt="start"[^>]*disabled/);
  assert.match(rta, /data-delsess="S9"[^>]*disabled/);
});

test("受入 12: retimeForm の「この枠を削除」は、2 行目の、保存・キャンセルの横の見えるボタン（「⋯」は無い）", () => {
  const r = rtRowOf(rtPlan(), { retime: "S9" }), r2 = r2Of(r);
  assert.ok(btnOf(r2, 'data-delsess="S9"').includes(">この枠を削除<"), r2);
  assert.ok(r2.indexOf("data-retimesave") < r2.indexOf("data-retimecancel") && r2.indexOf("data-retimecancel") < r2.indexOf("data-delsess"), "保存・キャンセル・この枠を削除 の順");
  assert.ok(!r.includes("inlmore") && !r.includes("inlmenu") && !r.includes("data-unday"), "「⋯」も「この日から外す」も無い");
  for (const old of ["rthead", "acfoot", "danger-zone", "🗑"]) assert.ok(!r.includes(old), old);
});

test("planForm（「この日へ」）: 開始と長さが時刻の部品（data-tp=start・len・end）。初期の長さは planDefault の分", () => {
  const p = tdRow(tdHtml(tdData(), { plan: { key: "AA-0001", start: "10:30", minutes: 45 } }), "AA-0001");
  assert.match(p, /data-tp="start"[^>]*value="10:30"/);
  assert.match(p, /data-tp="len"[^>]*value="45"/);
  assert.match(p, /data-tp="end"[^>]*value="11:15"/);
  assert.ok(!p.includes("data-tf-chip") && !p.includes('data-tp="minutes"'));
});

test("retimeForm: 閉じたプロジェクトのタスクの枠（lock の理由あり）は、入力欄・「この枠を削除」・保存を押せなくして、理由を出す", () => {
  const html = retimeForm({ id: "S9", title: "件名", kind: "planned", date: TODAY, start: "08:00", end: "09:00" }, { lock: "完了したプロジェクトのタスクは変更できません" });
  assert.ok(html.includes("完了したプロジェクトのタスクは変更できません"), html);
  assert.match(html, /data-delsess="S9" disabled/);
  assert.match(html, /data-rt="start"[^>]*disabled/);
  assert.match(html, /data-retimesave="S9" disabled/);
  assert.ok(!/data-retimecancel[^>]*disabled/.test(html), "キャンセルは押せる");
});

/* ---------- 選んだ日の予定: タスクの行の開始・終了、予定変更・実績修正、会議の行（SPEC start-stop） ---------- */
// 今日 10:20。M3 朝会 09:00（実績あり）・M1 定例 10:00（始まった・実績なし）・M2 15:00（始まっていない）・M4 08:00（参加しない）。AA-0002 の S2 は 15:00
const plData = () => {
  const d = tdData();
  d.events = [
    { id: "M1", title: "定例", date: TODAY, start: "10:00", end: "11:00", source: "mcp", projectId: "PX", projectBy: "rule" },
    { id: "M2", title: "午後の会議", date: TODAY, start: "15:00", end: "16:00", source: "manual" },
    { id: "M3", title: "朝会", date: TODAY, start: "09:00", end: "09:30", source: "mcp", confirmed: true, actual: { start: "09:00", end: "09:20" } },
    { id: "M4", title: "不参加の会議", date: TODAY, start: "08:00", end: "08:30", source: "mcp", skip: true },
  ];
  d.tasks.push(tdTask("AA-0007", { title: "済んだ今日のタスク", status: "Done", sessions: [{ id: "S8", date: TODAY, start: "07:00", end: "07:30", kind: "planned" }] }));
  return d;
};
const mtgRow = (html, id) => html.match(new RegExp(`<li[^>]*data-mtgrow="${id}"[^]*?</li>`))?.[0] ?? "";
const btnOf = (r, attr) => r.match(new RegExp(`<button[^>]*${attr}[^>]*>[^<]*</button>`))?.[0] ?? "";
const plS2 = (d) => d.tasks.find((t) => t.id === "AA-0002").sessions.find((s) => s.id === "S2");

test("選んだ日の予定: 未完了のタスクと会議を時刻順（同じ時刻は会議が先）、完了したタスクと参加しない会議は最下部の組（組の中も時刻順）", () => {
  const col = tdPlan(plData(), { showSkipped: true });
  const at = (s) => col.indexOf(s);
  const order = ['data-mtgrow="M3"', 'data-mtgrow="M1"', 'data-mtgrow="M2"', 'data-tdrow="AA-0002"', 'data-tdrow="AA-0007"', 'data-mtgrow="M4"'].map(at);
  assert.ok(order.every((i) => i >= 0), order.join(","));
  assert.deepEqual([...order].sort((a, b) => a - b), order, order.join(","));
});

test("選んだ日の予定: 参加しない会議は、設定が切なら出ない。mtgSkipped（参加しないを押した直後）の会議は、設定が切でも取り消し線（skip）で「参加に戻す」だけ", () => {
  assert.equal(mtgRow(tdPlan(plData()), "M4"), "");
  for (const o of [{ showSkipped: true }, { mtgSkipped: new Set(["M4"]) }]) {
    const r = mtgRow(tdPlan(plData(), o), "M4");
    assert.match(r, /<li class="[^"]*\bskip\b[^"]*" data-mtgrow="M4"/, r);
    assert.ok(btnOf(r, 'data-mtgunskip="M4"').includes(">参加に戻す<"), r);
    assert.equal(count(r, /<button/g), 1, "参加に戻すだけ");
  }
});

test("選んだ日の予定: タスクの行が無い日（会議だけの日）は案内を出す", () => {
  const d = plData();
  d.tasks = d.tasks.filter((t) => !["AA-0002", "AA-0007"].includes(t.id));
  const col = tdPlan(d);
  assert.ok(col.includes("この日に予定のあるタスクはありません。候補をカレンダーへドラッグします"), col);
  assert.ok(col.includes('data-mtgrow="M1"'), "会議の行は出る");
  assert.ok(!col.includes("この日の枠のある" + "タスクはありません"), "旧い文は無い");
});

test("dayPlanHtml: 一覧（<ul>）と案内だけを返し、見出しは付けない。案内は「候補をカレンダーへドラッグします」（「今日へ」の案内・ドロップ先なし）", () => {
  const h = dayPlanHtml(plData(), TODAY, TODAY, { now: TD_NOW });
  assert.ok(h.trim().startsWith('<ul class="tdlist">') && !h.includes("<h2") && !h.includes("data-tddrop"), h.slice(0, 80));
  const none = dayPlanHtml(plData(), TODAY, "2026-10-22", { now: TD_NOW });
  assert.ok(none.includes("この日に予定のあるタスクはありません。候補をカレンダーへドラッグします。") && !none.includes("へ」を押す") && !none.includes("data-tddrop"), none);
});

test("受入 1: 今日の未完了のタスクの行に「開始」（data-runstart）。今日でない日の行・完了した行には出ない", () => {
  const r = tdTodayRow(tdPlan(plData()), "AA-0002");
  assert.ok(btnOf(r, 'data-runstart="task:AA-0002"').includes(">開始<"), r);
  assert.ok(!tdTodayRow(tdPlan(plData()), "AA-0007").includes("data-runstart"), "完了した行");
  assert.ok(!tdTodayRow(tdPlan(plData(), { day: D21 }), "AA-0002").includes("data-runstart"), "今日でない日");
});

test("作業中のタスクの行: 「作業中 09:00〜」と「終了」（「取り消す」は行の下の欄）。「開始」は出ない。実績修正は押せる（実績のある枠に予定変更は出ない）", () => {
  const d = plData();
  d.running = { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" };
  plS2(d).actual = { date: TODAY, start: "09:00", end: "09:30" };
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r.includes("作業中 09:00〜"), r);
  assert.ok(btnOf(r, "data-runfinish").includes(">終了<") && !btnOf(r, "data-runfinish").includes("disabled"), r);
  assert.ok(!tdMainOf(r).includes("data-runcancel") && btnOf(paneOf(r), "data-runcancel").includes(">取り消す<"), r);
  assert.ok(!r.includes("data-runstart"), "開始は出ない");
  assert.ok(btnOf(r, 'data-actfix="S2"') && !btnOf(r, 'data-actfix="S2"').includes("disabled") && !r.includes("data-rtopen"), r);
  const other = tdTodayRow(tdPlan(d), "AA-0007");
  assert.ok(!other.includes("作業中"), "ほかの行には出ない");
});

test("作業中のタスクの行: 開始の日が今日でなければ「10/19 23:00 から作業中」。2 日以上前なら「終了」は押せない。見ている日が今日でなければ「開始」「終了」を出さない", () => {
  const d = plData();
  d.running = { kind: "task", taskId: "AA-0002", date: D19, start: "23:00" };
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r.includes("10/19 23:00 から作業中") && !btnOf(r, "data-runfinish").includes("disabled"), r);
  d.running = { kind: "task", taskId: "AA-0002", date: "2026-10-18", start: "09:00" };
  assert.ok(btnOf(tdTodayRow(tdPlan(d), "AA-0002"), "data-runfinish").includes(" disabled"));
  d.running = { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" };
  const f = tdTodayRow(tdPlan(d, { day: D21 }), "AA-0002");
  assert.ok(!f.includes("data-runfinish") && !f.includes("data-runstart") && !f.includes("data-runcancel") && !f.includes("runpane"), f);
});

test("受入 10・23: 枠のボタン。実績の無い予定の枠は「予定変更」だけ、実績のある予定の枠は「実績修正」だけ、実績だけの枠は「実績修正」だけ。「外す」「実績を外す」は無い", () => {
  const d = plData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S9", date: TODAY, start: "08:00", end: "08:30", kind: "actual" });
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(btnOf(r, 'data-rtopen="S2"').includes(">予定変更<") && !r.includes('data-actfix="S2"'), r);
  assert.ok(btnOf(r, 'data-actfix="S9"').includes(">実績修正<") && !r.includes('data-rtopen="S9"'), r);
  plS2(d).actual = { date: TODAY, start: "09:00", end: "09:25" };
  const a = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(!a.includes('data-rtopen="S2"') && a.includes('data-actfix="S2"'), a);
  for (const old of ["data-tdunplan", "data-tdactclear", ">外す<", ">実績を外す<"]) assert.ok(!tdHtml(d).includes(old), old);
});

/* ---------- 実績修正・予定変更のその場入力（SPEC forms-inline 受入 9・11・12・13・5・15） ---------- */
/** 行の中のその場入力（.inl）から行の終わりまで。1 行目（.inl-r1）・2 行目（.inl-r2）に分ける */
const inlOf = (r) => (r.includes('<div class="inl"') ? r.slice(r.indexOf('<div class="inl"')) : "");
const r1Of = (r) => { const s = inlOf(r); return s.slice(s.indexOf('<div class="inl-r1">'), s.indexOf('<div class="inl-r2">')); };
const r2Of = (r) => { const s = inlOf(r); return s.slice(s.indexOf('<div class="inl-r2">')); };
const NO_ASK = ["確認", "やめる", "削除します", "外します", "消します"];

test("受入 9: 「予定変更」を開いた行は、その枠の時刻の行が .inl に変わり、行の下に別の欄が無い", () => {
  const r = tdTodayRow(tdPlan(plData(), { retime: "S2" }), "AA-0002");
  const slots = r.indexOf('<div class="td-slots'), inl = r.indexOf('<div class="inl"'), meta = r.indexOf('<div class="td-meta">');
  assert.ok(slots >= 0 && slots < inl && inl < meta, `td-slots の中: ${slots} ${inl} ${meta}`);
  assert.ok(!r.includes('class="ts"') && !r.includes('data-rtopen="S2"'), "開いた枠の時刻の行とボタンは置き換わる");
  assert.ok(r.includes('<div class="inl" data-inl="rt" role="group" aria-label="予定変更">'), r);
  for (const old of ['class="retime', "rthead", "rtrow", "acfoot"]) assert.ok(!r.includes(old), old);
  assert.ok(!tdTodayRow(tdPlan(plData()), "AA-0002").includes('class="inl"'), "閉じていれば出ない");
});

test("受入 9: .inl の 1 行目に日付・開始・長さ・終了、2 行目に「保存」「キャンセル」「この枠を削除」（予定変更）", () => {
  const r = tdTodayRow(tdPlan(plData(), { retime: "S2" }), "AA-0002"), r1 = r1Of(r), r2 = r2Of(r);
  for (const k of ["date", "start", "len", "end"]) assert.match(r1, new RegExp(`<input[^>]*data-rt="${k}"`), k);
  assert.match(r1, /data-rt="date"[^>]*value="2026-10-20"/);
  assert.ok(!r1.includes("<button class=\"btn sm primary\""), "保存は 1 行目に無い");
  assert.ok(btnOf(r2, 'data-retimesave="S2"').includes(">保存<") && btnOf(r2, "data-retimecancel").includes(">キャンセル<") && btnOf(r2, "data-delsess").includes(">この枠を削除<"), r2);
  assert.ok(r2.indexOf("data-retimesave") < r2.indexOf("data-retimecancel") && r2.indexOf("data-retimecancel") < r2.indexOf("data-delsess"), "保存・キャンセル・この枠を削除 の順");
});

test("受入 9: 実績修正（タスク）も同じ形（data-af。1 行目に日付・開始・長さ・終了、2 行目に保存・キャンセル・実績を外す）", () => {
  const d = plData();
  plS2(d).actual = { date: TODAY, start: "09:00", end: "09:25" };
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S9", date: TODAY, start: "08:00", end: "08:30", kind: "actual" });
  const r = tdTodayRow(tdPlan(d, { actFix: "S2" }), "AA-0002"), r1 = r1Of(r), r2 = r2Of(r);
  assert.ok(r.includes('<div class="inl" data-inl="af" role="group" aria-label="実績修正">'), r);
  assert.ok(!r.includes('data-actfix="S2"') && r.includes('data-actfix="S9"'), "開いた枠だけ置き換わり、ほかの枠の行は残る");
  assert.match(r1, /data-af="date"[^>]*value="2026-10-20"/);
  assert.match(r1, /data-af="start"[^>]*value="09:00"/);
  assert.match(r1, /data-af="len"[^>]*value="25"/);
  assert.match(r1, /data-af="end"[^>]*value="09:25"/);
  assert.ok(btnOf(r2, 'data-actfixsave="S2"').includes(">保存<") && btnOf(r2, "data-actfixcancel").includes(">キャンセル<") && !r2.includes("inlmore"), r2);
  const only = tdTodayRow(tdPlan(d, { actFix: "S9" }), "AA-0002");
  assert.match(r1Of(only), /data-af="start"[^>]*value="08:00"/);
});

test("受入 9: 会議の実績修正は、.td-meta の時刻の行を置き換え、日付は固定の文字（入力欄なし）。2 行目に保存・キャンセル・実績を外す・実績を消す", () => {
  const f = mtgRow(tdPlan(plData(), { actFix: "m:M3" }), "M3"), r1 = r1Of(f), r2 = r2Of(f);
  assert.ok(f.includes('<div class="inl" data-inl="af" role="group" aria-label="実績修正">') && !f.includes('<div class="td-meta">'), f);
  assert.ok(!r1.includes('data-af="date"') && r1.includes("10/20("), r1);
  assert.match(r1, /data-af="start"[^>]*value="09:00"/);
  assert.match(r1, /data-af="end"[^>]*value="09:20"/);
  assert.ok(btnOf(r2, 'data-mtgfixsave="M3"').includes(">保存<") && btnOf(r2, "data-actfixcancel").includes(">キャンセル<") && !r2.includes("inlmore"), r2);
  assert.ok(mtgRow(tdPlan(plData()), "M3").includes('<div class="td-meta">'), "閉じていれば時刻の行");
});

test("受入 12: 保存・キャンセルの横の見えるボタン。予定変更は「この枠を削除」、実績修正は「実績を外す」（会議は実績があるときだけ「実績を消す」）。「⋯」も「この日から外す」も無い。どれも確認を持たない", () => {
  const d = plData();
  plS2(d).actual = { date: TODAY, start: "09:00", end: "09:25" };
  const rtRow = tdTodayRow(tdPlan(plData(), { retime: "S2" }), "AA-0002"), rt = r2Of(rtRow);
  assert.ok(!rtRow.includes("inlmore") && !rtRow.includes("data-unday") && btnOf(rt, 'data-delsess="S2"').includes(">この枠を削除<"), rt);
  assert.equal(count(rt, /<button/g), 3, rt);
  const afRow = tdTodayRow(tdPlan(d, { actFix: "S2" }), "AA-0002"), af = r2Of(afRow);
  assert.ok(!afRow.includes("inlmore") && btnOf(af, 'data-actremove="S2"').includes(">実績を外す<"), af);
  assert.ok(af.indexOf("data-actfixsave") < af.indexOf("data-actfixcancel") && af.indexOf("data-actfixcancel") < af.indexOf("data-actremove"), "保存・キャンセル・実績を外す の順");
  const mrow = mtgRow(tdPlan(plData(), { actFix: "m:M3" }), "M3"), mtg = r2Of(mrow);
  assert.ok(!mrow.includes("inlmore") && btnOf(mtg, 'data-mtgclear="M3"').includes(">実績を消す<"), mtg);
  assert.ok(mtg.indexOf("data-mtgfixsave") < mtg.indexOf("data-actfixcancel") && mtg.indexOf("data-actfixcancel") < mtg.indexOf("data-mtgclear"), "保存・キャンセル・実績を消す の順");
  const none = mtgRow(tdPlan(plData(), { actFix: "m:M1" }), "M1");
  assert.ok(none.includes('data-inl="af"') && !none.includes("data-mtgclear") && !none.includes("inlmore"), "実績の無い会議は、実績を消すボタンも「⋯」も出さない");
  for (const m of [rt, af, mtg]) for (const x of NO_ASK) assert.ok(!m.includes(x), x);
});

test("受入 11: 実績のある予定の枠の予定変更は、日付・時刻・保存・「この枠を削除」が disabled で、「実績のある枠の予定は変えられません。実績を外すと変えられます」", () => {
  const d = plData();
  plS2(d).actual = { date: TODAY, start: "15:00", end: "15:30" };
  const r = tdTodayRow(tdPlan(d, { retime: "S2" }), "AA-0002"), inl = inlOf(r);
  for (const k of ["date", "start", "len", "end"]) assert.match(inl, new RegExp(`data-rt="${k}"[^>]*disabled`), k);
  for (const a of ['data-retimesave="S2"', 'data-delsess="S2"']) assert.match(btnOf(inl, a), / disabled/, a);
  assert.ok(!btnOf(inl, "data-retimecancel").includes("disabled"), "キャンセルは押せる");
  assert.ok(inl.includes("実績のある枠の予定は変えられません。実績を外すと変えられます"), inl);
});

test("受入 13: 実績の無い予定の枠に「実績修正」は無く、actFix にその枠を渡しても、実績修正のその場入力は開かない", () => {
  const r = tdTodayRow(tdPlan(plData()), "AA-0002");
  assert.ok(r.includes('data-rtopen="S2"') && !r.includes("data-actfix"), r);
  const f = tdTodayRow(tdPlan(plData(), { actFix: "S2" }), "AA-0002");
  assert.ok(!f.includes('data-inl="af"') && f.includes('data-rtopen="S2"'), f);
});

test("受入 5: Done の行の「実績修正」は開けて、保存・入力欄も押せる（実績の操作だけ、ロックの例外）", () => {
  const d = plData();
  d.tasks.find((t) => t.id === "AA-0007").sessions[0].actual = { date: TODAY, start: "07:00", end: "07:20" };
  const r = tdTodayRow(tdPlan(d), "AA-0007");
  assert.ok(btnOf(r, 'data-actfix="S8"') && !btnOf(r, 'data-actfix="S8"').includes("disabled"), r);
  const f = tdTodayRow(tdPlan(d, { actFix: "S8" }), "AA-0007");
  assert.ok(!btnOf(f, 'data-actfixsave="S8"').includes("disabled") && !f.includes("Done のタスクは編集できません"), f);
});

test("受入 15: 週表示の「選んだ日の予定」（dayPlanHtml の weekView）でも、その場入力が同じ形", () => {
  const h = dayPlanHtml(plData(), TODAY, TODAY, { now: TD_NOW, weekView: true, retime: "S2" }), r = rowIn(h, "AA-0002");
  assert.ok(r.includes('<div class="inl" data-inl="rt" role="group" aria-label="予定変更">') && !r.includes('class="ts"'), r);
  for (const k of ["date", "start", "len", "end"]) assert.ok(r1Of(r).includes(`data-rt="${k}"`), k);
  assert.ok(r2Of(r).includes("data-retimesave") && r2Of(r).includes("data-retimecancel") && r2Of(r).includes("data-delsess"));
});

test("受入 25: 会議の行。件名・時刻・プロジェクト名・実績。ボタンの組み合わせ（始まった・実績あり・始まっていない。始まっていない今日の会議も「開始」は出る）", () => {
  const html = tdPlan(plData());
  const m1 = mtgRow(html, "M1");
  for (const s of ["定例", "10:00–11:00", "案件X"]) assert.ok(m1.includes(s), s);
  assert.ok(btnOf(m1, 'data-runstart="meeting:M1"').includes(">開始<"), m1);
  assert.ok(btnOf(m1, 'data-mtgfix="M1"').includes(">実績修正<") && btnOf(m1, 'data-mtgskip="M1"').includes(">参加しない<") && btnOf(m1, 'data-mtgset="M1"').includes(">会議の設定<"), m1);
  const m3 = mtgRow(html, "M3");
  assert.ok(m3.includes("実績 09:00–09:20") && !m3.includes("data-runstart") && m3.includes('data-mtgfix="M3"'), m3);
  const m2 = mtgRow(html, "M2");
  assert.ok(btnOf(m2, 'data-runstart="meeting:M2"').includes(">開始<") && !m2.includes("data-mtgfix") && m2.includes('data-mtgskip="M2"') && m2.includes('data-mtgset="M2"'), m2);
  assert.ok(m2.includes("プロジェクト未設定"), m2);
  const past = mtgRow(tdPlan(plData(), { day: TODAY, now: { date: "2026-10-21", time: "09:00" } }), "M2");
  assert.ok(!past.includes("data-runstart") && past.includes('data-mtgfix="M2"'), "今日でない日（過去）の会議は、開始なし・実績修正あり");
});

test("受入 25: 作業中の会議の行は「作業中 10:00〜」と、1 行目に「終了」「実績修正」「参加しない」「会議の設定」（4 つ）、行の下の欄に「取り消す」", () => {
  const d = plData();
  d.running = { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" };
  const r = mtgRow(tdPlan(d), "M1"), main = tdMainOf(r);
  assert.ok(r.includes("作業中 10:00〜") && !r.includes("data-runstart"), r);
  for (const a of ["data-runfinish", 'data-mtgfix="M1"', 'data-mtgskip="M1"', 'data-mtgset="M1"']) assert.ok(btnOf(main, a), a);
  assert.equal(count(main, /<button/g), 4, main);
  assert.ok(btnOf(paneOf(r), "data-runcancel"), r);
});

const tdMainOf = (r) => r.match(/<div class="td-main">[^]*?<\/div>/)?.[0] ?? "";
const tdPillsOf = (r) => r.match(/<div class="td-pills">[^]*?<\/div>/)?.[0] ?? "";
/** 作業中の行の下の欄（.runpane）から行の終わりまで。欄が無ければ空 */
const paneOf = (r) => (r.includes('<div class="runpane"') ? r.slice(r.indexOf('<div class="runpane"')) : "");

test("作業中のタスクの行: 1 行目（td-main）は件名と「終了」、札（作業中の印も）は 2 行目（td-pills）", () => {
  const d = plData();
  d.running = { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" };
  plS2(d).actual = { date: TODAY, start: "09:00", end: "09:30" };
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.match(r, /<li class="td-row[^"]* running"/, r);
  const main = tdMainOf(r), pills = tdPillsOf(r);
  assert.ok(main.includes("td-title") && !main.includes("data-tdopen"), main);
  assert.match(main, /<span class="runbtns"><button[^>]*data-runfinish[^>]*>終了<\/button><\/span>/, main);
  assert.ok(!main.includes('class="pill'), `札は 1 行目に無い: ${main}`);
  assert.ok(pills.includes('<span class="pill runpill">作業中 09:00〜</span>') && !pills.includes("記録済み") && !pills.includes("作業中です"), pills);
  assert.ok(main.startsWith('<div class="td-main"><span class="regchk" title="今日の分は記録済み"'),`記録済みの ✓ は 1 行目の先頭: ${main}`);
  assert.ok(r.indexOf("td-pills") < r.indexOf("td-slots"), "2 行目は枠の行より上");
  assert.equal(count(r, /class="note tdwhy"/g), 0, "「完了」を押せない理由は無い");
});

test("作業中でない行は、札を td-main に置いたまま（td-pills・running なし）", () => {
  const r = tdTodayRow(tdPlan(plData()), "AA-0002");
  assert.ok(tdMainOf(r).includes('class="pill') && !r.includes("td-pills") && !r.includes(" running") && !r.includes("runbtns"), r);
});

test("作業中の会議の行: 1 行目は件名と「終了」とほかのボタン、作業中の印は 2 行目", () => {
  const d = plData();
  d.running = { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" };
  const r = mtgRow(tdPlan(d), "M1");
  assert.match(r, /<li class="td-row mtgrow[^"]* running"/, r);
  const main = tdMainOf(r);
  assert.match(main, /<span class="runbtns"><button[^>]*data-runfinish[^>]*>終了<\/button><\/span>/, main);
  assert.ok(main.includes('data-mtgskip="M1"') && !main.includes("runpill"), main);
  assert.ok(tdPillsOf(r).includes('<span class="pill runpill">作業中 10:00〜</span>'), r);
  assert.ok(!mtgRow(tdPlan(plData()), "M1").includes("td-pills"), "作業中でない会議の行は変えない");
});

test("theme.css: 作業中の行の件名は 1 行で「…」に縮み、「終了」（runbtns）は折り返さない", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  const title = /\.tdlist>li\.running \.td-main \.td-title\{([^}]*)\}/.exec(css)?.[1] ?? "";
  for (const p of ["white-space:nowrap", "overflow:hidden", "text-overflow:ellipsis", "min-width:0", "flex:1 1 0"]) assert.ok(title.includes(p), `${p}: ${title}`);
  assert.match(css, /\.runbtns\{[^}]*display:inline-flex[^}]*white-space:nowrap[^}]*flex:none/);
  assert.match(css, /\.td-pills\{[^}]*display:flex[^}]*flex-wrap:wrap/);
});

test("見直し 5（theme.css）: その場入力の 2 行目（.inl-r2）は折り返さず（flex-wrap:nowrap）、1 行目（.inl-r1）は部品の間で折り返す（flex-wrap:wrap）。琥珀の箱（.retime）の規則は残らない", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.match(css, /\.inl-r1\{[^}]*display:flex[^}]*flex-wrap:wrap/);
  assert.match(css, /\.inl-r2\{[^}]*display:flex[^}]*flex-wrap:nowrap/);
  const inl = /(^|\n)\.inl\{([^}]*)\}/.exec(css)?.[2] ?? "";
  assert.ok(inl.includes("var(--surface)") && inl.includes("var(--line)") && !inl.includes("warn"), inl);
  for (const old of [".retime", ".rthead", ".rtrow", ".acfoot", ".acdt", ".danger-zone"]) assert.ok(!css.includes(old), old);
});

test("会議の行: 実績修正のその場入力（actFix が m:<ID>）は時刻の行に、会議の設定の欄（プロジェクトの選択だけ）は行の下に開く", () => {
  const d = plData();
  const f = mtgRow(tdPlan(d, { actFix: "m:M3" }), "M3");
  assert.ok(f.includes('data-inl="af"') && f.includes('data-mtgclear="M3"') && btnOf(f, 'data-mtgfixsave="M3"').includes(">保存<"), f);
  assert.match(f, /data-af="start"[^>]*value="09:00"/);
  const s = mtgRow(tdPlan(d, { mtgSet: "M1" }), "M1");
  assert.ok(/<select[^>]*data-mt="projectId"[^>]*data-mtid="M1"/.test(s) && s.includes('aria-label="会議の設定"'), s);
  assert.match(s, /data-mtgset="M1" aria-expanded="true"/);
  assert.ok(!/<input/.test(s.slice(s.indexOf('aria-label="会議の設定"'))), "選択だけ");
});

test("選んだ日の予定: 行の強調（class focus）は無い。古い highlight を渡しても付かない", () => {
  for (const h of ["task:AA-0002", "meeting:M1"]) assert.ok(!/<li class="[^"]*\bfocus\b/.test(tdPlan(plData(), { highlight: h })), h);
});

test("カレンダーの会議のブロックは、押しても何も開かない: selMtg・actDraft を渡しても、会議の実績の欄・編集の欄は出ず、ブロックに選択の印（sel）も付かない。凡例に「選択中」は無い", () => {
  const d = load();
  Object.assign(d.events.find((e) => e.id === "m1"), { confirmed: true, actual: { start: "09:35", end: "10:20" } });
  for (const view of ["day", "week"]) {
    for (const id of ["m1", "m2"]) {
      const h = renderSchedule(d, TODAY, { view, date: TODAY, now: NOW15, selMtg: id, actDraft: { key: `m:${id}`, start: "09:45", end: "10:15" } });
      assert.equal(h, renderSchedule(d, TODAY, { view, date: TODAY, now: NOW15 }), `${view} ${id}: 何も変わらない`);
      for (const k of ['aria-label="実績の入力"', 'aria-label="会議の編集"', "data-mtgact", "data-mtgclose", 'data-ma="', 'data-mt="title"', "選択中", "sw sel"]) assert.ok(!h.includes(k), `${view} ${id}: ${k}`);
      assert.ok(!/class="blk mtg[^"]*\bsel\b/.test(h), `${view} ${id}: 選択の印`);
    }
  }
});

/* ---------- 上の固定の段（.stop）: 作業中の行は出さず、切り替えの確認だけを、確認中に出す（SPEC start-stop） ---------- */
const stopOf = (html) => html.match(/<div class="stop">[^]*?<div id="mtgslot">/)?.[0] ?? "";
const runAt = (d, run) => { d.running = run; return d; };

test("作業中があっても、.stop に作業中の行は出ない（日表示・週表示・今日でない日、タスク・会議）。作業中の行は、選んだ日の予定の行（running）と日表示の時間軸の上の作業中の帯", () => {
  assert.equal(scheduleMod.runningBarHtml, undefined, "上の固定の段の作業中の行の部品は無い");
  const runs = [{ kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" }, { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" }, { kind: "task", taskId: "AA-0002", date: D19, start: "23:00" }];
  for (const run of runs) {
    for (const o of [{ view: "day", date: TODAY }, { view: "week", date: TODAY }, { view: "day", date: D21 }]) {
      const st = stopOf(renderSchedule(runAt(plData(), { ...run }), TODAY, { ...o, now: TD_NOW }));
      assert.ok(st.includes('class="toolbar"'), "操作の行はある");
      for (const k of ["runbar", "runask", "data-runfinish", "data-runcancel", "作業中 ", "から作業中", "role=\"alert\""]) assert.ok(!st.includes(k), `${run.kind} ${o.view} ${o.date}: ${k}`);
    }
  }
  const h = tdPlan(runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" }));
  assert.match(rowIn(h, "AA-0002"), /<li class="td-row[^"]* running"/, "選んだ日の予定の行に running");
  const m = tdPlan(runAt(plData(), { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" }));
  assert.match(m, /<li class="td-row mtgrow[^"]* running" data-mtgrow="M1"/, "会議の行に running");
});

test("受入 17・29: 切り替えの確認（switchAskHtml）は、確認中だけ .stop の操作の行の下に、本文と「終了して開始する」「やめる」（role=alert）。時刻は askSwitch.floored（出し直しで新しい時刻）。短い作業は「早めて」を添える", () => {
  const d = runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" });
  const ask = { target: { kind: "task", taskId: "AA-0001" }, slotId: undefined, floored: { date: TODAY, time: "10:00" } };
  assert.equal(scheduleMod.switchAskHtml(d, null), "", "確認が無ければ空");
  const b = scheduleMod.switchAskHtml(d, ask);
  assert.ok(b.startsWith('<div class="runask" role="alert">'), b);
  assert.ok(b.includes("「予定のタスク」を 10:00 で終了して実績にし、「超過のタスク」を開始します"), b);
  assert.ok(btnOf(b, "data-runswitchok").includes(">終了して開始する<") && btnOf(b, "data-runswitchno").includes(">やめる<"), b);
  assert.ok(!b.includes("data-runfinish") && !b.includes("data-runcancel") && !b.includes("作業中 09:00〜"), "作業中の印・終了・取り消すは出さない");
  const again = scheduleMod.switchAskHtml(d, { ...ask, floored: { date: TODAY, time: "10:15" } });
  assert.ok(again.includes("を 10:15 で終了して実績にし"), again);
  const short = scheduleMod.switchAskHtml(runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "10:00" }), ask);
  assert.ok(short.includes("開始を 09:45 に早めて 15 分にします"), short);
  const mtg = scheduleMod.switchAskHtml(d, { ...ask, target: { kind: "meeting", eventId: "M1" } });
  assert.ok(mtg.includes("「定例」を開始します"), "次が会議");
  for (const view of ["day", "week"]) {
    const st = stopOf(renderSchedule(d, TODAY, { view, date: TODAY, now: TD_NOW, askSwitch: ask }));
    assert.ok(st.indexOf('class="toolbar"') < st.indexOf('class="runask"') && st.includes("data-runswitchok"), `${view}: renderSchedule の opts.askSwitch を .stop の操作の行の下に出す`);
  }
});

test("受入 20: 前の作業が「取り消す」だけの状態なら、切り替えの確認は出さない（.stop は空のまま）", () => {
  const d = runAt(plData(), { kind: "task", taskId: "AA-0002", date: "2026-10-18", start: "09:00" });
  const ask = { target: { kind: "task", taskId: "AA-0001" }, floored: { date: TODAY, time: "10:00" } };
  assert.equal(scheduleMod.switchAskHtml(d, ask), "");
  assert.ok(!stopOf(renderSchedule(d, TODAY, { view: "day", date: TODAY, now: TD_NOW, askSwitch: ask })).includes("runask"));
});

test("theme.css: 選んだ日の予定の作業中の行（li.running）は、水色の背景と 2px の枠。記録済みのグレー・遅れの行の面の色より強い（詳細度と順序）。左の帯・線は変えない", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  const rule = "#view .tdlist>li.td-row.running{background:var(--accent-soft);outline:2px solid var(--accent);outline-offset:1px}";
  assert.ok(css.includes(rule), rule);
  assert.ok(!css.includes(".tdlist>li.focus"), "行の強調（.focus）の規則は無い");
  const grey = css.indexOf("#view .tdlist>li:is(.regd,.part,.mtgrow.rec){background:var(--line-soft)}"), late = css.indexOf("#view .tdlist>li.late{");
  assert.ok(grey > 0 && late > 0 && css.indexOf(rule) > grey && css.indexOf(rule) > late, "グレー（1,3,1）・遅れ（1,2,1）より後ろで、詳細度は (1,3,1)");
  assert.ok(!/border/.test(rule), "左端の線は変えない");
});


/* ---------- 作業中の行の下の欄（.runpane。SPEC forms-inline 案 X） ---------- */
const ckData = () => {
  const d = runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" });
  d.tasks.find((t) => t.id === "AA-0002").checklist = [{ id: "c1", text: "一", done: true }, { id: "c2", text: "二", done: false }];
  return d;
};

test("受入 2: 今日の作業中のタスクの行は、1 行目に「終了」だけ（「取り消す」は無い）、行の下に .runpane（チェックリスト・「取り消す」）", () => {
  const r = tdTodayRow(tdPlan(ckData()), "AA-0002"), main = tdMainOf(r), pane = paneOf(r);
  assert.equal(count(main, /data-runfinish/g), 1, main);
  assert.equal(count(main, /data-runcancel/g), 0, main);
  assert.ok(pane.startsWith('<div class="runpane" role="group" aria-label="作業中">'), pane);
  assert.equal(count(pane, /data-ckdone=/g), 2, pane);
  assert.equal(count(pane, /data-runcancel/g), 1, pane);
  assert.ok(btnOf(pane, "data-runcancel").includes(">取り消す<") && pane.includes('<div class="rp-status"><select'), pane);
  assert.ok(r.indexOf("td-slots") < r.indexOf("runpane"), "欄は枠の行の下");
});

test("作業中の欄のある行は、欄の文字を選べるよう、ドラッグしない（draggable・data-dragtask なし）。今日でない日の作業中の行はドラッグできる", () => {
  const d = ckData();
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r.includes('<div class="runpane"') && !/^<li[^>]*draggable/.test(r) && !/^<li[^>]*data-dragtask/.test(r), r.slice(0, 200));
  assert.match(tdTodayRow(tdPlan(d, { day: D21 }), "AA-0002"), /^<li[^>]*draggable="true" data-dragtask="AA-0002"/);
});

test("受入 2: チェックリストの無いタスクの欄は、チェックリストを出さず、状態の選択と「取り消す」だけ", () => {
  const pane = paneOf(tdTodayRow(tdPlan(runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" })), "AA-0002"));
  assert.ok(pane && !pane.includes("ckedit") && !pane.includes("data-ckdone"), pane);
  assert.equal(count(pane, /<button/g), 1, pane);
  assert.ok(btnOf(pane, "data-runcancel") && pane.includes('data-f="status" data-id="AA-0002"'), pane);
});

test("受入 2・15: 作業中でない行・今日でない日（日表示・週表示の dayPlanHtml(weekView: true)）の行に .runpane は出ない", () => {
  const d = ckData();
  const h = tdHtml(d);
  assert.ok(!tdTodayRow(h, "AA-0007").includes("runpane") && !mtgRow(h, "M1").includes("runpane"), "作業中でない行");
  assert.ok(!tdHtml(plData()).includes("runpane"), "作業中が無い");
  const other = tdTodayRow(tdPlan(d, { day: D21 }), "AA-0002");
  assert.ok(other && !other.includes("runpane"), `日表示の今日でない日: ${other}`);
  const wk = dayPlanHtml(d, TODAY, D21, { now: TD_NOW, weekView: true });
  assert.ok(rowIn(wk, "AA-0002") && !wk.includes("runpane"), `週表示の今日でない日: ${wk}`);
  assert.ok(rowIn(dayPlanHtml(d, TODAY, TODAY, { now: TD_NOW, weekView: true }), "AA-0002").includes('<div class="runpane"'), "週表示でも今日なら出る");
});

test("受入 2: 欄は data.running から描く（画面の状態を渡さなくても、読み直したデータで出る）", () => {
  const d = JSON.parse(JSON.stringify(ckData()));
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(paneOf(r).includes("data-ckdone") && paneOf(r).includes("data-runcancel"), r);
});

test("受入 3: 閉じたプロジェクトのタスクは選んだ日の予定に行が出ない（todayTasks が除く）ので、作業中でも行の欄は出ない（日表示は右の列の作業中の欄に出る）。作業中の印は残る", () => {
  const d = ckData();
  d.projects[0].status = "完了";
  const h = tdPlan(d);
  assert.equal(tdTodayRow(h, "AA-0002"), "", "行が無い");
  assert.ok(!h.includes("runpane") && d.running?.taskId === "AA-0002", h);
});

test("受入 7: 作業中の会議の行の下の欄は「取り消す」だけ（チェックリスト・状態の選択は無い）。1 行目に「取り消す」は無い", () => {
  const r = mtgRow(tdPlan(runAt(plData(), { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" })), "M1"), pane = paneOf(r);
  assert.ok(pane.startsWith('<div class="runpane" role="group" aria-label="作業中">'), r);
  assert.equal(count(pane, /<button/g), 1, pane);
  assert.ok(btnOf(pane, "data-runcancel").includes(">取り消す<") && !pane.includes("ckedit") && !pane.includes("rp-status"), pane);
  assert.ok(!tdMainOf(r).includes("data-runcancel"), r);
});

/* ---------- 作業中の欄の状態の選択（.rp-status。SPEC forms-inline 受入 2・3・4・6） ---------- */
/** 作業中の欄（.runpane）だけ（「取り消す」まで）。rowIn は確認の <li> で切れるので、出力全体から切り出す */
const paneOnly = (html) => {
  const i = html.indexOf('<div class="runpane"'), end = "data-runcancel>取り消す</button></div>";
  return i < 0 ? "" : html.slice(i, html.indexOf(end, i) + end.length);
};

test("受入 2: 欄に状態の選択（To Do / In Progress / Waiting / Done / Cancelled の 5 つ）。select は data-f=\"status\" と data-id。いまの状態が選ばれている", () => {
  const d = ckData(), st = d.tasks.find((t) => t.id === "AA-0002").status;
  const sel = paneOnly(tdPlan(d)).match(/<div class="rp-status">(<select[^]*?<\/select>)/)?.[1] ?? "";
  assert.ok(/^<select class="in" data-f="status" data-id="AA-0002"/.test(sel), sel);
  assert.deepEqual([...sel.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]), ["To Do", "In Progress", "Waiting", "Done", "Cancelled"]);
  assert.ok(sel.includes(`<option selected>${st}</option>`), sel);
  assert.ok(!sel.includes(" disabled"), "開いたプロジェクトなら押せる");
});

test("受入 4: pendingWait が作業中のタスクなら、欄の中に待ち先の入力（data-waitparty・data-waitok）", () => {
  const h = tdPlan(ckData(), { pendingWait: "AA-0002" }), pane = paneOnly(h);
  assert.ok(pane.includes('data-waitparty="AA-0002"') && pane.includes('data-waitok="AA-0002"') && pane.includes("data-waitno"), pane);
  assert.ok(!pane.includes('data-f="status"'), "確認の間は select の代わりに出す（リスト・ガントの窓と同じ）");
  assert.equal(count(h, /data-waitok=/g), 1, "欄の外には出ない");
});

test("受入 4: pendingDone（stage: \"check\"）なら、欄の中に「残りをすべてチェックして Done にする」、（stage: \"future\"）なら「解除して Done にする」。行の下（欄の外）には出ない", () => {
  const check = { id: "AA-0002", status: "Done", n: 0, future: [], open: ["二"], stage: "check", checkAll: false };
  const h1 = tdPlan(ckData(), { pendingDone: check }), p1 = paneOnly(h1);
  assert.ok(btnOf(p1, 'data-ckall="AA-0002"').includes(">残りをすべてチェックして Done にする<") && p1.includes("data-doneno"), p1);
  assert.equal(count(h1, /data-ckall=/g), 1, "欄の外の data-ckall は 0");
  const future = { id: "AA-0002", status: "Done", n: 1, future: ["S2"], open: [], stage: "future", checkAll: false };
  const h2 = tdPlan(ckData(), { pendingDone: future }), p2 = paneOnly(h2);
  assert.ok(btnOf(p2, 'data-doneok="AA-0002"').includes(">解除して Done にする<"), p2);
  assert.equal(count(h2, /data-doneok=/g), 1, "欄の外の data-doneok は 0");
});

test("受入 3: 閉じたプロジェクトのタスクの作業中は、状態の select が disabled（行は todayTasks が除くので出ない。欄は lockReason を statusCellHtml に渡す）", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/views/todo.js", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("function runPaneHtml("), src.indexOf("\n}\n", src.indexOf("function runPaneHtml(")));
  assert.ok(/statusCellHtml\(t, \{[^}]*\}, false, \{ inline: true, lock: lockReason\(data, t\) \}\)/.test(fn), fn);
  const t = ckData().tasks.find((x) => x.id === "AA-0002");
  assert.ok(/<select[^>]*data-f="status"[^>]*disabled/.test(statusCellHtml(t, {}, false, { inline: true, lock: "理由" })), "statusCellHtml は lock で select を disabled にする");
});

test("受入 4: 作業中のタスクの編集の窓を開いて Waiting を選んだときは、待ち先の入力は窓の中だけ（帯のカードと二重にしない。submitWait が最初の入力を読むため）", () => {
  const h = renderSchedule(ckData(), TODAY, { view: "day", date: TODAY, now: TD_NOW, tpop: { id: "AA-0002", x: 0, y: 0 }, pendingWait: "AA-0002" });
  assert.equal(count(h, /data-waitparty=/g), 1, h);
  const band = h.slice(h.indexOf('<div id="runband">'), h.indexOf('<div class="dgrid">'));
  assert.ok(band.includes('data-f="status"') && !band.includes("data-waitparty") && !band.includes("rb-card"), band);
});

test("受入 5: 作業中のタスクを Done にして、今日のただ 1 つの枠を解除しても、選んだ日の予定に行と欄が残り、「終了」を押せる", () => {
  const d = runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" });
  const t = d.tasks.find((x) => x.id === "AA-0002");
  t.status = "Done";
  t.sessions = (t.sessions ?? []).filter((s) => s.date !== TODAY && s.actual?.date !== TODAY);
  const h = tdPlan(d), r = tdTodayRow(h, "AA-0002");
  assert.ok(r && paneOnly(h).includes('data-f="status" data-id="AA-0002"'), r);
  const fin = btnOf(tdMainOf(r), "data-runfinish");
  assert.ok(fin && !fin.includes("disabled"), fin);
});

test("受入 6: 作業中でない行の状態の札は <span>（button・data-f・data-* の操作の属性を持たない）", () => {
  const h = tdPlan(ckData()), r = tdTodayRow(h, "AA-0007");
  assert.ok(r.includes("td-slots"), `選んだ日の予定の行（枠の時刻の行がある）: ${r}`);
  const pill = r.match(/<(\w+) class="pill (?:off|ok|wait|done)"[^>]*>/)?.[0] ?? "";
  assert.ok(pill.startsWith("<span ") && !/data-|role=|tabindex/.test(pill), `札: ${pill} / ${r}`);
  assert.ok(!r.includes('data-f="status"'), r);
});

// ---- タスク 7: カレンダーの作業中のブロック・枠の「開始」「終了」「取り消す」・ブロックの data-focus ----
const LAST_END_C7 = 23 * 60 + 59;
const C7 = { at: (time, date = TODAY) => ({ date, time }), g: calendarGeometry() };
const c7Run = (d, run) => { d.running = run; return d; };
/** 作業中のブロック（class run）の開きタグ・中身。col を渡すと、週表示のその日の列の中だけを見る */
const c7RunBlks = (html) => html.match(/<div class="blk run[^"]*"[^>]*>[^]*?<\/div>/g) ?? [];
const c7Style = (blk) => /style="([^"]*)"/.exec(blk)?.[1] ?? "";
const c7Cal = (d, now, view = "day", date = TODAY) => renderCalendar(d, TODAY, { view, date, now });

test("受入 9: 作業中のタスクは、週表示のカレンダーに点線のブロック（class run）で、開始〜今の時刻の線まで出る。日表示には描かない（帯と現在時刻の線で示す）。押せないので data-focus を持たず、ドラッグ・つまみも持たない", () => {
  const d = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00", slotId: "S20" });
  for (const view of ["day", "week"]) {
    const html = c7Cal(d, C7.at("10:15"), view);
    const blks = c7RunBlks(view === "week" ? colOf(html, TODAY) : html);
    if (view === "day") { assert.equal(blks.length, 0, blks.join("\n")); assert.ok(!html.includes('class="blk run') && !html.includes('data-blk="run"'), "日表示に作業中のブロックは無い"); continue; }
    assert.equal(blks.length, 1, `${view}: ${blks.join("\n")}`);
    const b = blks[0];
    assert.ok(!b.includes("data-focus"), b);
    assert.ok(c7Style(b).includes(`top:${C7.g.tp(9 * 60)};height:${C7.g.ht(9 * 60, 10 * 60 + 15)}`), b);
    assert.ok(b.includes("作業中 09:00〜"), b);
    assert.ok(!/draggable|data-dragsess|data-rz/.test(b), b);
    assert.equal(c7RunBlks(html).length, 1, "ほかの日の列には出ない");
  }
  const m = c7Run(load(), { kind: "meeting", eventId: "m2", date: TODAY, start: "13:00" });
  const mb = c7RunBlks(colOf(c7Cal(m, C7.at("13:40"), "week"), TODAY))[0] ?? "";
  assert.ok(/class="blk run rmtg"/.test(mb) && !mb.includes("data-focus"), mb);
  assert.ok(c7Style(mb).includes(`top:${C7.g.tp(13 * 60)};height:${C7.g.ht(13 * 60, 13 * 60 + 40)}`), mb);
  for (const view of ["day", "week"]) assert.equal(c7RunBlks(c7Cal(load(), C7.at("10:15"), view)).length, 0, `${view}: 作業中が無ければ出ない`);
});

test("受入 9: 日をまたいだ作業中は、開始の日は開始〜その日の終わり（23:59）、今日は 00:00〜今の時刻の線。表示する範囲の日だけに描く", () => {
  const d = c7Run(load(), { kind: "task", taskId: "AB-0002", date: "2026-10-19", start: "23:00" });
  const now = C7.at("00:40");
  const wk = c7Cal(d, now, "week");
  const y = c7RunBlks(colOf(wk, "2026-10-19")), t = c7RunBlks(colOf(wk, TODAY));
  assert.equal(y.length, 1); assert.equal(t.length, 1);
  assert.ok(c7Style(y[0]).includes(`top:${C7.g.tp(23 * 60)};height:${C7.g.ht(23 * 60, LAST_END_C7)}`), y[0]);
  assert.ok(c7Style(t[0]).includes(`top:${C7.g.tp(0)};height:${C7.g.ht(0, 40)}`), t[0]);
  assert.ok(t[0].includes("10/19 23:00 から作業中"), t[0]);
  assert.equal(c7RunBlks(wk).length, 2, "ほかの日には出ない");
  assert.equal(c7RunBlks(c7Cal(d, now, "day", "2026-10-19")).length, 0, "日表示の開始の日にも描かない");
  assert.equal(c7RunBlks(c7Cal(d, now, "day", TODAY)).length, 0, "日表示の今日にも描かない");
  assert.equal(c7RunBlks(c7Cal(d, now, "day", "2026-10-21")).length, 0, "日表示のほかの日");
  assert.equal(c7RunBlks(c7Cal(d, now, "week", "2026-10-27")).length, 0, "範囲の外の週");
});

test("作業中のブロック: 予定の枠が無い作業中のタスクでも、日表示には class blk run が無く、週表示にはある", () => {
  const d = c7Run(load(), { kind: "task", taskId: "AA-0005", date: TODAY, start: "09:00" });
  assert.ok(!/class="blk run/.test(c7Cal(d, C7.at("10:15"), "day")), "日表示");
  assert.equal(c7RunBlks(colOf(c7Cal(d, C7.at("10:15"), "week"), TODAY)).length, 1, "週表示");
});

test("受入 9: サマリーの実績の時間は、作業中のブロックを含めない（作業中があっても変わらない）", () => {
  const hours = (d, view) => /実績 <b class="mono">([\d.]+)時間<\/b>/.exec(renderSchedule(d, TODAY, { view, date: TODAY, now: C7.at("12:00") }))[1];
  for (const view of ["day", "week"]) {
    const run = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00" });
    assert.equal(hours(run, view), hours(load(), view), view);
  }
});

test("受入 19・22: 枠の「開始」は日表示・今日のタイムスケジュールの、実績の無い予定の枠（開始できるタスク）と、実績の無い会議（始まる前でも）に出る。「終了」「取り消す」は作業中のタスクの予定の枠に出る。週表示・今日でない日・実績のブロックには出ない", () => {
  const d = load();
  const day = c7Cal(d, C7.at("13:30"));
  const s20 = blkOf(day, 'data-dragsess="S20"');
  assert.ok(s20.includes('data-runstart-block="task:AB-0002" data-slot="S20"'), s20);
  assert.ok(blkOf(day, 'data-mtg="m2"').includes('data-runstart-block="meeting:m2"'), "始まった会議（実績なし）");
  assert.ok(!blkOf(day, 'data-mtg="m1"').includes("data-runstart-block"), "確認済みの会議には出ない");
  assert.ok(blkOf(c7Cal(d, C7.at("10:15")), 'data-mtg="m2"').includes("data-runstart-block"), "始まっていない会議も出る（開始できる）");
  assert.ok(!c7Cal(d, C7.at("13:30"), "week").includes("data-runstart-block"), "週表示には出ない");
  assert.ok(!c7Cal(d, C7.at("13:30"), "day", "2026-10-21").includes("data-runstart-block"), "今日でない日");
  // 実績のブロック・作業中のタスクの枠・完了したタスク・閉じたプロジェクトには出ない
  const act = load(); act.tasks.find((t) => t.id === "AB-0002").sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  assert.ok(!blkOf(c7Cal(act, C7.at("13:30")), 'data-actbar="S20"').includes("data-runstart-block"), "実績のブロック");
  const done = load(); done.tasks.find((t) => t.id === "AB-0002").status = "Done";
  assert.ok(!blkOf(c7Cal(done, C7.at("13:30")), 'data-dragsess="S20"').includes("data-runstart-block"), "完了したタスク");
  const lock = load(); lock.projects.find((p) => p.id === "AB").status = "完了";
  assert.ok(!c7Cal(lock, C7.at("13:30")).includes('data-runstart-block="task:AB-0002"'), "完了したプロジェクト");
  const run = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00" });
  const rd = c7Cal(run, C7.at("13:30"));
  assert.ok(!blkOf(rd, 'data-dragsess="S20"').includes("data-runstart-block"), "作業中のタスクの枠には「開始」を出さない");
  assert.ok(blkOf(rd, 'data-mtg="m2"').includes('data-runstart-block="meeting:m2"'), "ほかの作業中があっても、ほかの開始は出る（切り替え）");
  const rs = blkOf(rd, 'data-dragsess="S20"');
  assert.ok(rs.includes("data-runfinish") && rs.includes("data-runcancel"), rs);
  const wk = c7Cal(run, C7.at("13:30"), "week");
  assert.ok(!wk.includes("data-runfinish") && !wk.includes("data-runcancel"), "週表示には「終了」「取り消す」を出さない");
  const ys = c7Run(load(), { kind: "task", taskId: "AB-0002", date: "2026-10-19", start: "23:00" });
  const yd = c7Cal(ys, C7.at("00:40"), "day", "2026-10-19");
  assert.ok(!yd.includes("data-runcancel") && !yd.includes("data-runfinish"), "今日でない日には出ない（作業中のブロックも無い）");
  const old = c7Run(load(), { kind: "task", taskId: "AB-0002", date: "2026-10-18", start: "09:00" });
  const ob = blkOf(c7Cal(old, C7.at("10:15")), 'data-dragsess="S20"');
  assert.ok(ob.includes("data-runcancel") && /data-runfinish[^>]*disabled title="[^"]+"/.test(ob), `終了できないときは「終了」を押せなくし、理由を title に出す: ${ob}`);
});

test("週表示のブロック: data-focus は無い。タスクの枠・実績のブロックの件名は data-gedit（編集の窓）を持ち、ドラッグできる枠は日表示と同じ data-drag・data-rz。ロック・保留・会議・作業中は、それぞれ日表示と同じに持たない", () => {
  const d = load();
  const h = c7Cal(d, C7.at("10:15"), "week");
  assert.ok(!h.includes("data-focus"), "週表示のどのブロックにも data-focus は無い");
  const s20 = blkOf(h, 'data-dragsess="S20"');
  assert.ok(blkTag(h, 'data-dragsess="S20"').includes('data-drag="S20"') && s20.includes('data-rz="S20"'), s20);
  assert.ok(s20.includes('<span class="ttl" data-gedit="AB-0002">'), s20);
  for (const m of ["m1", "m2"]) assert.ok(!/data-gedit|data-drag|draggable/.test(blkOf(h, `data-mtg="${m}"`)), `会議 ${m}: 編集の窓・ドラッグなし`);
  const s8 = c7Cal(d, C7.at("10:15"), "week", S8_DAY), bar = blkOf(s8, 'data-actbar="S8"');
  assert.ok(bar.includes('data-gedit="AC-0001"') && !/data-drag|draggable|data-rz/.test(bar), `実績のブロック: 窓は開き、ドラッグ・つまみは無い ${bar}`);
  const lock = load(); lock.projects.find((p) => p.id === "AB").status = "完了";
  const lockedOf = (html) => /<div class="blk task [^"]*\blocked\b[^]*?<\/div>/.exec(html)?.[0] ?? "";
  const lb = lockedOf(c7Cal(lock, C7.at("10:15"), "week"));
  assert.ok(lb && !/data-drag|draggable|data-rz|data-gedit/.test(lb), `完了したプロジェクト（行が無い）: ドラッグも窓も無い ${lb}`);
  const done = load(); done.tasks.find((t) => t.id === "AB-0002").status = "Done";
  const db = lockedOf(c7Cal(done, C7.at("10:15"), "week"));
  assert.ok(db.includes('data-gedit="AB-0002"') && !/data-drag|draggable|data-rz/.test(db), `Done のタスク: ドラッグ・つまみは無く、窓は開く（日表示の件名のボタンと同じ） ${db}`);
  const hold = load(); hold.projects.find((p) => p.id === "AB").status = "保留";
  const hb = blkOf(c7Cal(hold, C7.at("10:15"), "week"), 'data-dragsess="S20"');
  assert.ok(hb && !hb.includes("data-gedit"), `保留のプロジェクトのタスクの枠（行が無い）: 窓は開かない ${hb}`);
  // 作業中のブロック（週表示だけ）は押せない（pointer-events:none）
  const ys = c7Run(load(), { kind: "task", taskId: "AB-0002", date: "2026-10-19", start: "23:00" });
  const yb = c7RunBlks(colOf(c7Cal(ys, C7.at("00:40"), "week"), "2026-10-19"))[0] ?? "";
  assert.ok(yb && !/data-focus|data-gedit|data-drag/.test(yb), yb);
});

test("週表示の重なり: 日表示と同じ列分け（laneLayout・laneStyle）を、日の列ごとに行う。別の日の同じ時刻のブロックとは列を分け合わない。作業中のブロックは列に数えない", () => {
  const d = load();
  const t = d.tasks.find((x) => x.id === "AA-0005");
  t.sessions = [
    { id: "W1", date: "2026-10-21", start: "09:00", end: "10:00", kind: "planned" },
    { id: "W2", date: "2026-10-21", start: "09:30", end: "10:30", kind: "planned" },
    { id: "W3", date: "2026-10-21", start: "09:45", end: "11:00", kind: "planned" },
    { id: "W4", date: "2026-10-22", start: "09:00", end: "10:00", kind: "planned" },
  ];
  d.events = [];
  const h = renderCalendar(d, TODAY, { view: "week", date: TODAY, now: NOW });
  const st = (id) => styleOf(tagOf(h, `data-dragsess="${id}"`));
  assert.ok(st("W1").endsWith(scheduleMod.laneStyle(0, 3)) && st("W2").endsWith(scheduleMod.laneStyle(1, 3)) && st("W3").endsWith(scheduleMod.laneStyle(2, 3)), `${st("W1")} | ${st("W2")} | ${st("W3")}`);
  assert.ok(st("W4").endsWith(scheduleMod.laneStyle(0, 1)), `別の日の同じ時刻とは分け合わない ${st("W4")}`);
  const col21 = colOf(h, "2026-10-21");
  assert.ok(col21.includes('data-dragsess="W1"') && !col21.includes('data-dragsess="W4"'), "ブロックは、その日の列の中");
  const ys = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "13:00" });
  const rh = c7Cal(ys, C7.at("14:00"), "week");
  const rb = c7RunBlks(colOf(rh, TODAY))[0] ?? "";
  assert.ok(rb && !/left:|width:/.test(styleOf(rb)), `作業中のブロックは全幅のまま ${rb}`);
  assert.ok(!/data-mtg="m2"[^>]*style="[^"]*\/ 2 /.test(rh), "作業中のブロックと重なっても、会議は 2 列にならない");
});

test("日表示の枠: 作業中のタスクの今日の予定の枠に「終了」「取り消す」と data-runblk。予定の枠が無ければ、時間軸には「終了」「取り消す」を出さない（作業中の帯にある）。今日でない日・週表示には出ない（受入 10）", () => {
  const run = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "13:30", slotId: "S20" });
  run.tasks.find((t) => t.id === "AB-0002").sessions.push({ id: "S21", date: TODAY, start: "20:00", end: "21:00", kind: "planned" });
  const h = c7Cal(run, C7.at("13:30"));
  const b = blkOf(h, 'data-blk="S20"');
  assert.ok(blkTag(h, 'data-blk="S20"').includes(" data-runblk"), b);
  assert.ok(b.includes('<button type="button" class="btn tlb" data-runfinish aria-label="ルータ設定の作成 の 終了">終了</button>'), b);
  assert.ok(b.includes('<button type="button" class="btn tlb" data-runcancel aria-label="ルータ設定の作成 の 取り消す">取り消す</button>'), b);
  assert.ok(!b.includes("data-runstart-block"), b);
  const o = blkOf(h, 'data-blk="S21"');
  assert.ok(!blkTag(h, 'data-blk="S21"').includes(" data-runblk") && !/data-runfinish|data-runcancel/.test(o), "同じタスクのほかの枠（開始した枠でない）には、「終了」「取り消す」を出さない: " + o);
  assert.equal(c7RunBlks(h).length, 0, "日表示に作業中のブロックは無い");
  assert.equal((h.match(/data-runcancel/g) ?? []).length, 1, "「取り消す」は、作業中にした枠の 1 つだけ");
  // 作業中の会議は、その会議の枠に出す
  const mr = c7Run(load(), { kind: "meeting", eventId: "m2", date: TODAY, start: "13:00" });
  const mh = c7Cal(mr, C7.at("13:40")), mb = blkOf(mh, 'data-blk="m:m2"');
  assert.ok(blkTag(mh, 'data-blk="m:m2"').includes(" data-runblk") && mb.includes('aria-label="ベンダーX 打合せ の 終了"') && mb.includes('aria-label="ベンダーX 打合せ の 取り消す"'), mb);
  assert.ok(!mb.includes("data-runstart-block"), mb);
  assert.equal(c7RunBlks(mh).length, 0, mh);
  // 今日の予定の枠が無いタスクは、時間軸に「終了」「取り消す」を出さない（作業中の帯にある）。作業中のブロックも描かない
  const task = c7Run(load(), { kind: "task", taskId: "AA-0005", date: TODAY, start: "09:00" });
  const th = c7Cal(task, C7.at("10:15"));
  assert.ok(!/data-runfinish|data-runcancel|data-runblk|data-blk="run"|class="blk run/.test(th), th);
  const band = bandOf(renderSchedule(task, TODAY, { view: "day", date: TODAY, now: C7.at("10:15") }));
  assert.ok(band.includes("data-runfinish") && band.includes("data-runcancel"), "ボタンは作業中の帯にある");
  // 作業中の会議が今日の日表示に枠を持たないとき（今日でない日の会議）も、時間軸には出さない
  const ym = c7Run(load(), { kind: "meeting", eventId: "m4", date: "2026-10-19", start: "10:00" });
  const yh = c7Cal(ym, C7.at("00:40"));
  assert.ok(!/data-runfinish|data-runcancel|class="blk run/.test(yh), yh);
  // 実績のブロックには出さない（作業中のブロックも無いので、時間軸に出ない）
  const act = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00" });
  act.tasks.find((t) => t.id === "AB-0002").sessions.find((x) => x.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const ah = c7Cal(act, C7.at("13:30"));
  assert.ok(!blkOf(ah, 'data-blk="S20"').includes("data-runcancel") && !ah.includes("data-runcancel"), ah);
  // 今日でない日・週表示には出ない
  const ys = c7Run(load(), { kind: "task", taskId: "AB-0002", date: "2026-10-19", start: "23:00" });
  assert.ok(!c7Cal(ys, C7.at("00:40"), "day", "2026-10-19").includes("data-runcancel"), "今日でない日");
  const wk = c7Cal(run, C7.at("13:30"), "week");
  assert.ok(!/data-runfinish|data-runcancel|data-runblk|tlb/.test(wk), "週表示");
});

test("受入 14: 会議の枠の ▶ は、行の会議の「開始」と同じ条件で出る", () => {
  const same = (name, d, now, day = TODAY) => {
    const row = dayPlanHtml(d, TODAY, day, { now, showSkipped: true }).includes('data-runstart="meeting:m2"');
    const blk = renderCalendar(d, TODAY, { view: "day", date: day, now, showSkipped: true }).includes('data-runstart-block="meeting:m2"');
    assert.equal(blk, row, name);
    return blk;
  };
  assert.equal(same("始まった会議", load(), C7.at("13:30")), true);
  assert.equal(same("始まる前", load(), C7.at("10:15")), true);
  const skip = load(); mtgAt(skip, "m2", "13:00", "14:00", { skip: true });
  assert.equal(same("参加しない", skip, C7.at("13:30")), false);
  const act = load(); mtgAt(act, "m2", "13:00", "14:00", { actual: { start: "13:00", end: "13:40" } });
  assert.equal(same("実績あり", act, C7.at("13:50")), false);
  assert.equal(same("作業中", c7Run(load(), { kind: "meeting", eventId: "m2", date: TODAY, start: "13:00" }), C7.at("13:30")), false);
  const other = load(); Object.assign(other.events.find((e) => e.id === "m2"), { date: "2026-10-21" });
  assert.equal(same("今日でない日", other, C7.at("13:30"), "2026-10-21"), false);
  assert.ok(!c7Cal(load(), C7.at("13:30"), "week").includes('data-runstart-block="meeting:m2"'), "週表示には出さない");
});

test("日表示の枠: 予定の枠に札・プロジェクト名・件名のボタン・時刻・状態の札、ボタン「開始」「予定変更」（受入 2・15）", () => {
  const d = load(), h = c7Cal(d, C7.at("13:30"));
  const b = blkOf(h, 'data-blk="S20"'), tag = blkTag(h, 'data-blk="S20"');
  const pill = prioModule.statusPill(d.tasks.find((t) => t.id === "AB-0002"));
  assert.ok(!b.includes("kindtag"), "日表示の枠に、札「タスク」「会議」は付けない");
  for (const s of ['class="pj"', '<button class="tl-ttl" data-gedit="AB-0002"', 'class="tm"', pill, 'data-runstart-block="task:AB-0002" data-slot="S20"', 'data-rtopen="S20"', 'aria-label="ルータ設定の作成 の 開始"', 'aria-label="ルータ設定の作成 の 予定変更"']) assert.ok(b.includes(s), `${s}: ${b}`);
  assert.ok(!tag.includes("data-focus") && tag.includes('data-drag="S20"'), tag);
  // 会議・会議の実績のブロックにも、日表示では data-focus を付けない
  assert.ok(!blkTag(h, 'data-blk="m:m2"').includes("data-focus") && !blkTag(h, 'data-blk="m:m1"').includes("data-focus"), h);
  const mg = load(); mtgAt(mg, "m1", "09:30", "10:30", { confirmed: true, actual: { start: "10:00", end: "11:00" } });
  const mt = blkTag(c7Cal(mg, C7.at("12:00")), 'data-mact="m1"');
  assert.ok(mt.includes('data-blk="m:m1"') && !mt.includes("data-focus"), mt);
  // 週表示の枠は、件名と時刻だけ（件名のボタン・札・data-blk は無い）。ドラッグの属性（data-drag）は日表示と同じ
  const w = c7Cal(d, C7.at("13:30"), "week");
  assert.ok(blkTag(w, 'data-dragsess="S20"').includes('data-drag="S20"') && !/data-focus|data-blk=|tl-ttl|class="tlb|class="pj"/.test(w), w);
});

test("日表示の枠: 遅れの札・前のタスク待ち・チェックの進みは札で、期限・予定分・実績分は title（受入 2）", () => {
  const d = load();
  const add = (id, sid, start, end) => d.tasks.find((t) => t.id === id).sessions.push({ id: sid, date: TODAY, start, end, kind: "planned" });
  add("AB-0005", "S90", "15:00", "16:00"); add("AB-0004", "S91", "16:00", "17:00"); add("AA-0005", "S92", "19:00", "20:00");
  const h = c7Cal(d, C7.at("13:30"));
  assert.ok(blkOf(h, 'data-blk="S90"').includes('<span class="latebadge">期限超過 4日</span>'), blkOf(h, 'data-blk="S90"'));
  assert.ok(blkOf(h, 'data-blk="S91"').includes('<span class="pill wait">前のタスク待ち</span>'), blkOf(h, 'data-blk="S91"'));
  assert.ok(blkOf(h, 'data-blk="S92"').includes('<span class="tl-ck mono">2/4</span>'), blkOf(h, 'data-blk="S92"'));
  const title = /title="([^"]*)"/.exec(blkTag(h, 'data-blk="S20"'))?.[1] ?? "";
  assert.ok(title.startsWith("ルータ設定の作成(予定)") && title.includes("期限 10/23") && title.includes("予定 60 分") && title.includes("実績 0 分"), title);
  const mtitle = /title="([^"]*)"/.exec(blkTag(h, 'data-blk="m:m2"'))?.[1] ?? "";
  assert.match(mtitle, /予定 13:00-14:00/);
});

test("日表示の枠: 実績のある枠に「予定変更」は無く「実績修正」がある。未来の日の「実績修正」は disabled で title に理由（受入 2・8）", () => {
  const act = load(); act.tasks.find((t) => t.id === "AB-0002").sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const b = blkOf(c7Cal(act, C7.at("13:30")), 'data-blk="S20"');
  assert.ok(!b.includes("data-rtopen") && b.includes('<button type="button" class="btn tlb" data-actfix="S20" aria-label="ルータ設定の作成 の 実績修正">実績修正</button>'), b);
  const only = blkOf(c7Cal(load(), C7.at("13:30"), "day", "2026-10-19"), 'data-blk="S2"');
  assert.ok(only.includes('data-actfix="S2"') && !only.includes("data-rtopen"), `実績だけの枠: ${only}`);
  const fu = load(); Object.assign(fu.tasks.find((t) => t.id === "AB-0002").sessions.find((s) => s.id === "S20"), { date: "2026-10-21", actual: { date: "2026-10-21", start: "09:00", end: "09:30" } });
  const fb = blkOf(c7Cal(fu, C7.at("13:30"), "day", "2026-10-21"), 'data-blk="S20"');
  assert.ok(fb.includes('data-actfix="S20" aria-label="ルータ設定の作成 の 実績修正" disabled title="まだ始まっていない日です"'), fb);
});

test("日表示の枠: 会議は「開始」「実績修正」「参加しない」「会議の設定」を dayActions どおり（受入 2）", () => {
  const check = (d, now, ids) => {
    const h = renderCalendar(d, TODAY, { view: "day", date: TODAY, now, showSkipped: true });
    for (const id of ids) {
      const m = d.events.find((e) => e.id === id), b = blkOf(h, `data-blk="m:${id}"`);
      const a = dayActions(d, { kind: "meeting", meeting: m }, { day: TODAY, today: TODAY, now });
      assert.equal(b.includes(`data-runstart-block="meeting:${id}"`), a.start, `${id} 開始: ${b}`);
      assert.equal(b.includes(`data-mtgfix="${id}"`), !!a.actFix, `${id} 実績修正: ${b}`);
      assert.equal(b.includes(`data-mtgskip="${id}"`), a.skip, `${id} 参加しない: ${b}`);
      assert.equal(b.includes(`data-mtgunskip="${id}"`), a.unskip, `${id} 参加に戻す: ${b}`);
      assert.equal(b.includes(`data-mtgset="${id}"`), a.set, `${id} 会議の設定: ${b}`);
    }
    return h;
  };
  const h = check(load(), C7.at("13:30"), ["m1", "m2"]);
  const b = blkOf(h, 'data-blk="m:m2"');
  assert.ok(!b.includes("kindtag"), "日表示の枠に、札「タスク」「会議」は付けない");
  for (const s of ['class="pj"', '<span class="tl-ttl">ベンダーX 打合せ</span>', 'aria-label="ベンダーX 打合せ の 参加しない"', 'aria-label="ベンダーX 打合せ の 会議の設定"', 'aria-label="ベンダーX 打合せ の 実績修正"']) assert.ok(b.includes(s), `${s}: ${b}`);
  assert.ok(!b.includes("data-gedit"), b);
  check(load(), C7.at("10:15"), ["m1", "m2"]);
  const skip = load(); mtgAt(skip, "m2", "13:00", "14:00", { skip: true });
  assert.ok(blkOf(check(skip, C7.at("13:30"), ["m2"]), 'data-blk="m:m2"').includes('aria-label="ベンダーX 打合せ の 参加に戻す"'));
  const mg = load(); mtgAt(mg, "m1", "09:30", "10:30", { confirmed: true, actual: { start: "10:00", end: "11:00" } });
  check(mg, C7.at("12:00"), ["m1"]);
});

test("日表示の枠: 15 分の枠は tl-s15 で、件名とボタンだけ（札・プロジェクト名・時刻・状態の札が無い）。30 分は tl-s30、45 分は tl-big（受入 3・見直し 5）", () => {
  const at = (end, run) => {
    const d = load(); Object.assign(d.tasks.find((t) => t.id === "AB-0002").sessions.find((s) => s.id === "S20"), { start: "15:00", end });
    if (run) c7Run(d, { kind: "task", taskId: "AB-0002", date: TODAY, start: "13:30", slotId: "S20" });
    const h = c7Cal(d, C7.at("13:30"));
    return { tag: blkTag(h, 'data-blk="S20"'), b: blkOf(h, 'data-blk="S20"') };
  };
  const s15 = at("15:15", true);
  assert.ok(/class="blk task [^"]* tl-s15"/.test(s15.tag), s15.tag);
  assert.ok(!/kindtag|class="pj"|class="tm"|class="pill/.test(s15.b), s15.b);
  const row = /<span class="tl-row"><button class="tl-ttl"[^>]*>ルータ設定の作成<\/button><span class="tl-btns">(.*?)<\/span><\/span>/.exec(s15.b)?.[1] ?? "";
  assert.ok(row.includes("data-runfinish") && row.includes("data-runcancel"), s15.b);
  assert.ok(s15.b.includes('class="rz"'), "15 分の枠にも、つまみを付ける（高さは CSS で 4px）");
  const s30 = at("15:30");
  assert.ok(/ tl-s30"/.test(s30.tag) && s30.b.includes('class="rz"'), s30.tag);
  assert.ok(/<span class="tl-row">[^]*<\/span><span class="tl-btns">/.test(s30.b), s30.b);
  assert.ok(/ tl-big"/.test(at("15:45").tag), at("15:45").tag);
});

test("日表示の枠: Done のタスクの枠は locked で、draggable・data-drag・.rz が無く、「実績修正」は押せる（受入 11・見直し 3）", () => {
  const d = load(), t = d.tasks.find((x) => x.id === "AB-0002");
  t.status = "Done"; t.sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const h = c7Cal(d, C7.at("13:30")), tag = blkTag(h, 'data-blk="S20"'), b = blkOf(h, 'data-blk="S20"');
  assert.ok(tag.includes(" locked") && !/draggable|data-drag/.test(tag), tag);
  assert.ok(!b.includes('class="rz"') && !b.includes("data-rtopen"), b);
  const fix = /<button[^>]*data-actfix="S20"[^>]*>/.exec(b)?.[0] ?? "";
  assert.ok(fix && !fix.includes("disabled"), fix);
  // 実績の無い Done の予定の枠: 「予定変更」は押せる（窓の入力欄が読み取り専用）。「開始」は出ない
  const p = load(); p.tasks.find((x) => x.id === "AB-0002").status = "Done";
  const pb = blkOf(c7Cal(p, C7.at("13:30")), 'data-blk="S20"');
  const rt = /<button[^>]*data-rtopen="S20"[^>]*>/.exec(pb)?.[0] ?? "";
  assert.ok(rt && !rt.includes("disabled") && !pb.includes("data-runstart-block") && !pb.includes('class="rz"'), pb);
  // 行の無いタスク（保留のプロジェクト）の枠には、ボタンも件名のボタンも出さない
  const hold = load(); hold.projects.find((x) => x.id === "AB").status = "保留";
  const hb = blkOf(c7Cal(hold, C7.at("13:30")), 'data-blk="S20"');
  assert.ok(hb && !/<button/.test(hb) && hb.includes('<span class="tl-ttl">ルータ設定の作成</span>'), hb);
});

test("日表示の枠: 角のボタン（bbtn・bbtns）が無い（受入 2）", () => {
  const run = c7Run(load(), { kind: "task", taskId: "AA-0005", date: TODAY, start: "09:00" });
  for (const d of [load(), run]) for (const view of ["day", "week"]) assert.ok(!c7Cal(d, C7.at("13:30"), view).includes("bbtn"), view);
  assert.equal(scheduleMod.bbtnShift, undefined);
});

/* ---------- 週表示の「選んだ日の予定」（SPEC start-stop。受入 27・28） ---------- */
const wkPlan = (html) => html.match(/<details class="panel wkplan fold"[^]*?<\/details>/)?.[0] ?? "";
const wkS = (d, o = {}) => renderSchedule(d, TODAY, { view: "week", date: TODAY, now: TD_NOW, ...o });

test("受入 28: 週表示は、カレンダーの下に「選んだ日の予定（M/D）」を出す。選んだ日（wkDay）が無いときは今日。中は「この日の予定」と同じ行。右の列は候補だけ", () => {
  const html = wkS(plData(), { showSkipped: true }), p = wkPlan(html);
  assert.ok(p.includes('<h2 id="h-wp">選んだ日の予定（10/20）</h2>'), p.slice(0, 200));
  for (const s of ['data-mtgrow="M1"', 'data-mtgrow="M3"', 'data-tdrow="AA-0002"', 'data-tdrow="AA-0007"']) assert.ok(p.includes(s), s);
  assert.equal(p.replace(/<details class="panel wkplan fold"[^>]*><summary><h2[^>]*>[^<]*<\/h2><\/summary>/, "").replace(/<\/details>$/, ""), dayPlanHtml(plData(), TODAY, TODAY, { now: TD_NOW, showSkipped: true, weekView: true }), "日表示と同じ部品（weekView の案内）");
  const cal = html.indexOf('<div id="calslot">'), pi = html.indexOf('<details class="panel wkplan fold"');
  assert.ok(cal >= 0 && pi > cal, `${cal} ${pi}`);
  const side = html.slice(html.indexOf('<div class="side full wkside">'));
  assert.ok(!side.includes("wkplan") && !side.includes('id="h-td"'), "右の列は候補だけ");
  assert.ok(!sched(plData()).includes("wkplan") && !sched(plData()).includes("選んだ日の予定"), "日表示には出さない");
});

test("受入 28: 選んだ日（wkDay）が見ている週の中なら、その日を出す。週の外か無いときは、今日（週に今日が無ければ月曜）", () => {
  const head = (o) => /<h2 id="h-wp">([^<]*)<\/h2>/.exec(wkPlan(wkS(plData(), o)))?.[1];
  assert.equal(head({ wkDay: "2026-10-22" }), "選んだ日の予定（10/22）");
  const p22 = wkPlan(wkS(plData(), { wkDay: "2026-10-22" }));
  assert.ok(!p22.includes('data-mtgrow="M1"') && p22.includes("この日に予定のあるタスクはありません。候補をカレンダーへドラッグします"), p22);
  assert.equal(head({ wkDay: "2026-10-27" }), "選んだ日の予定（10/20）", "週の外は今日");
  assert.equal(head({ date: "2026-10-28" }), "選んだ日の予定（10/26）", "週に今日が無ければ月曜");
  assert.equal(head({ date: "2026-10-28", wkDay: "2026-10-20" }), "選んだ日の予定（10/26）");
  assert.equal(head({ date: "2026-10-28", wkDay: "2026-10-30" }), "選んだ日の予定（10/30）");
});

test("受入 28: 「選んだ日の予定」は、日表示と同じ状態（opts.side）で描く（予定変更の欄）。「開始」は今日の行にだけ", () => {
  const p = wkPlan(wkS(plData(), { side: { retime: "S2" } }));
  assert.ok(p.includes('data-rt="start"'), "予定変更の欄が開く");
  assert.ok(p.includes('data-runstart="task:AA-0002"'), "今日の行に開始");
  const d = plData(); plS2(d).date = "2026-10-21";
  const p21 = wkPlan(wkS(d, { wkDay: "2026-10-21" }));
  assert.ok(p21.includes('data-tdrow="AA-0002"') && !p21.includes("data-runstart"), "今日でない日には開始が無い");
});

test("週表示の注記と日付の見出し: 押すとその日を選び、ダブルクリック・Shift+Enter で日表示。古い文は無い", () => {
  const html = wkS(plData());
  assert.ok(html.includes("日付・枠・列の空いた所を押すと、その日を下の「選んだ日の予定」に出します（日付をダブルクリックすると1日表示）。枠の時刻の変更・実績の修正は、「選んだ日の予定」でできます。"));
  assert.ok(!html.includes("1日表示の右の列") && !html.includes("日付を押すと1日表示に切り替わります"));
  assert.ok(html.includes('data-day="2026-10-21" title="10/21(水)を選ぶ（ダブルクリック・Shift+Enter で日表示）" aria-label="10/21(水)を選ぶ（ダブルクリック・Shift+Enter で日表示）"'), "見出しの title・aria-label に両方を書く");
});

test("statusPill: Done の札は、文字の先頭に ✓ を付ける（完了は灰の札なので、色だけで伝えない）。ほかの状態には付けない", () => {
  assert.equal(prioModule.statusPill({ status: "Done" }), '<span class="pill done">✓ Done</span>');
  assert.equal(prioModule.statusPill({ status: "In Progress" }), '<span class="pill ok">In Progress</span>');
});

test("選んだ日の予定: 実績のある（確認済みの）会議の行は rec（グレー）。実績の無い会議・参加しない会議には付けない", () => {
  const d = plData();
  d.events.find((m) => m.id === "M4").confirmed = true;
  const html = tdPlan(d, { showSkipped: true });
  assert.match(mtgRow(html, "M3"), /<li class="td-row mtgrow rec"/);
  for (const id of ["M1", "M2", "M4"]) assert.doesNotMatch(mtgRow(html, id), /<li class="[^"]*\brec\b/, id);
});

test("選んだ日の予定: 今日の分が記録済みのタスクの行は、札でなく、登録済みの行と同じ ✓ のバッジ（regchk）を td-main の先頭に付ける", () => {
  const d = tdData();
  d.tasks.find((t) => t.id === "AA-0002").sessions.push({ id: "S9", kind: "actual", date: TODAY, start: "08:00", end: "09:00" });
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r.includes('<div class="td-main"><span class="regchk" title="今日の分は記録済み" aria-label="今日の分は記録済み">✓</span><span class="kindtag task">タスク</span><span class="pj">'), r);
  assert.ok(!r.includes("pill tdone"), r);
});

test("選んだ日の予定: 実績のある（参加した）会議の行は、td-main の先頭に ✓ のバッジ（この会議は記録済み）。参加しない会議・実績の無い会議には付けない", () => {
  const d = plData();
  d.events.find((m) => m.id === "M4").confirmed = true;
  const html = tdPlan(d, { showSkipped: true });
  assert.ok(mtgRow(html, "M3").includes('<div class="td-main"><span class="regchk" title="この会議は記録済み" aria-label="この会議は記録済み">✓</span><span class="kindtag mtg">会議</span><span class="pj">'), mtgRow(html, "M3"));
  for (const id of ["M1", "M2", "M4"]) assert.ok(!mtgRow(html, id).includes("regchk"), id);
});

test("選んだ日の予定: タスクの行と会議の行は、td-main の ✓ のバッジの次（無ければ先頭）に「タスク」「会議」の札（kindtag task・kindtag mtg）を付ける。この週のタスク候補・登録済みの行には付けない", () => {
  const html = tdHtml(plData(), { showSkipped: true }), plan = tdPlan(plData(), { showSkipped: true });
  const t = tdTodayRow(plan, "AA-0002");
  assert.ok(t.includes('<div class="td-main"><span class="kindtag task">タスク</span><span class="pj">'), t);
  for (const id of ["M1", "M2", "M4"]) assert.ok(mtgRow(plan, id).includes('<div class="td-main"><span class="kindtag mtg">会議</span><span class="pj">'), id);
  assert.ok(!tdList(html).includes("kindtag"), "この週のタスク候補には札を付けない");
  const regd = sideFull(fullData()).match(/<li[^>]*data-regdrow="AA-0002"[^]*?<\/li>/)?.[0] ?? "";
  assert.ok(regd && !regd.includes("kindtag"), regd);
});

test("renderSchedule: 凡例の未確認は 2 つ（予定は青緑、会議は緑の左の帯。背景と枠は同じ琥珀の点線）。未確認の会議の見本（sw mtgun）は無い", () => {
  for (const view of ["week", "day"]) {
    const lg = /<div class="slegend"[^]*?<\/div>/.exec(renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW }))[0];
    assert.equal(count(lg, /未確認/g), 2, lg);
    assert.ok(lg.includes('<i class="sw unconf t"></i>未確認の予定') && lg.includes('<i class="sw unconf m"></i>未確認の会議'), lg);
    assert.ok(!lg.includes("mtgun"), lg);
  }
});

/* ---------- 「完了」の廃止（SPEC forms-inline） ---------- */
test("受入 1: 選んだ日の予定のどの行（作業中・作業中でない・Done・会議・過去の日・未来の日）にも「完了」ボタンが無い", () => {
  const d = plData();
  d.running = { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" };
  const t2 = d.tasks.find((t) => t.id === "AA-0002");
  t2.sessions.push({ id: "S19", date: D19, start: "10:00", end: "10:30", kind: "planned" }, { id: "S21", date: D21, start: "10:00", end: "10:30", kind: "planned" });
  for (const day of [TODAY, D19, D21]) {
    const col = tdPlan(d, { day });
    assert.ok(col.includes('data-tdrow="AA-0002"'), `${day}: タスクの行がある`);
    assert.ok(!/<button[^>]*>完了<\/button>/.test(col) && !col.includes("data-tdopen"), `${day}: ${col}`);
  }
  const col = tdPlan(d);
  for (const id of ["AA-0002", "AA-0007"]) assert.ok(tdTodayRow(tdPlan(d), id), `行 ${id} がある`);
  assert.ok(mtgRow(col, "M1"), "会議の行がある");
  const dn = plData(); // 作業中でない
  assert.ok(!/>完了</.test(tdPlan(dn)), "作業中でない日");
});

test("受入 8: 2 日以上前の作業中の行は「終了」が disabled で理由は「取り消してください」、欄の「取り消す」は押せる", () => {
  const d = plData();
  d.running = { kind: "task", taskId: "AA-0002", date: "2026-10-18", start: "09:00" };
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  const fin = btnOf(r, "data-runfinish");
  assert.ok(fin.includes(" disabled") && fin.includes('title="2 日以上前に開始した作業中です。取り消してください"'), fin);
  const cancel = btnOf(paneOf(r), "data-runcancel");
  assert.ok(cancel.includes(">取り消す<") && !cancel.includes("disabled"), r);
  assert.ok(!r.includes("完了の入力欄"), r);
});

/* ---------- Done のタスクの読み取り専用（メモ・状態・削除と、作業中の欄のチェックは使える） ---------- */
const LOCK_D = "Done のタスクは編集できません。状態を戻すと編集できます（メモと削除はできます）";

test("Done のタスクの窓（renderTaskPop）: メモ以外の入力欄・チェックリスト・前のタスクは disabled で理由を出し、メモ・状態（statusHtml）・削除は使える", () => {
  const d = load();
  const html = renderProjects(d, TODAY, { view: "gantt", filter: "AA", tpop: { id: "AA-0001", x: 10, y: 10 } });
  const pop = html.slice(html.indexOf("data-tpop "));
  assert.ok(pop.includes(`lock-note">${LOCK_D}`), "窓に説明");
  for (const tag of tagsWith(pop, "data-f=")) {
    if (/data-f="(memo|status)"/.test(tag)) assert.ok(!isOff(tag), tag);
    else assert.ok(isOff(tag) && tag.includes(`title="${LOCK_D}"`), tag);
  }
  assert.ok(tagsWith(pop, 'data-f="memo"').length === 1 && tagsWith(pop, 'data-f="status"').length === 1);
  for (const a of ["data-ckdone=", "data-cktext=", "data-ckadd=", "data-addpre="]) for (const tag of tagsWith(pop, a)) assert.ok(isOff(tag), tag);
  assert.ok(!pop.includes("data-ckmv=") && !pop.includes("data-ckdel="));
  assert.ok(!isOff(tagsWith(pop, 'data-del="AA-0001"')[0]), "削除は押せる");
});

test("Done のタスクのリストの行: メモ・状態・削除・選択は使え、ほかは disabled（理由つき）。⠿ は出す（並べ替えはできる）。進行中の行は変わらない", () => {
  const list = renderProjects(load(), TODAY, { view: "list", filter: "AA" });
  const row = (id) => list.slice(list.indexOf(`data-row="${id}"`), list.indexOf("</tr>", list.indexOf(`data-row="${id}"`)));
  const r = row("AA-0001");
  for (const a of ['data-f="memo"', 'data-f="status"', 'data-del="AA-0001"', 'data-bksel="AA-0001"']) assert.ok(!isOff(tagsWith(r, a)[0]), a);
  for (const a of ['data-f="title"', 'data-f="due"', 'data-f="group"', 'data-f="projectId"', 'data-f="repeat"', 'data-f="start"']) assert.ok(isOff(tagsWith(r, a)[0]) && tagsWith(r, a)[0].includes(LOCK_D), a);
  assert.ok(r.includes("data-mvh="), "Done の行にも ⠿ が出る");
  const o = row("AA-0005");
  assert.ok(o.includes("data-mvh=") && !tagsWith(o, "data-f=").some((t) => isOff(t) && !/data-f="(party|expected)"/.test(t)), o);
});

test("Done のタスクのガント: バーに gdrag・つまみを付けず（⠿ は出す）、削除の × とクリックで窓は残す。進行中のバーは変わらない", () => {
  const html = gantt(load(), ["AA"]);
  const row = (id) => html.split('<div class="g-row">').find((r) => r.includes(`data-gt="${id}"`)).split('<div class="g-row g-grp">')[0];
  const r = row("AA-0001");
  for (const s of ["gdrag", "data-gh=", "ドラッグで移動", "ドラッグで期限"]) assert.ok(!r.includes(s), s); // 「ドラッグで並べ替え」（⠿ の説明）は残る
  assert.ok(r.includes("data-mvh="), "Done の行にも ⠿ が出る");
  assert.ok(r.includes('data-del="AA-0001"') && r.includes('data-gedit="AA-0001"'));
  const o = row("AA-0005");
  for (const s of ["gdrag", "data-gh=", "data-mvh="]) assert.ok(o.includes(s), s);
});

test("checklistEditorHtml: lock があっても ticks なら、チェックだけ押せる（文言・追加は disabled のまま）", () => {
  const t = load().tasks.find((x) => x.id === "AA-0005");
  const h = checklistEditorHtml(t, { lock: LOCK_D, ticks: true });
  assert.ok(tagsWith(h, "data-ckdone=").length > 0 && tagsWith(h, "data-ckdone=").every((x) => !isOff(x)));
  assert.ok(tagsWith(h, "data-cktext=").every(isOff) && tagsWith(h, "data-ckadd=").every(isOff));
  assert.ok(!h.includes("data-ckmv=") && !h.includes("data-ckdel="));
  assert.ok(tagsWith(checklistEditorHtml(t, { lock: LOCK_D }), "data-ckdone=").every(isOff), "ticks なしは、チェックも disabled");
});

test("作業中の Done のタスク: 欄のチェックと状態の select は押せ、文言・追加は disabled。行の「編集」の窓・予定変更・実績修正は読み取り専用", () => {
  const d = ckData();
  Object.assign(d.tasks.find((t) => t.id === "AA-0002"), { status: "Done", doneAt: TODAY });
  const r = tdTodayRow(tdPlan(d), "AA-0002"), pane = paneOf(r);
  assert.ok(pane, r);
  assert.ok(tagsWith(pane, "data-ckdone=").length === 2 && tagsWith(pane, "data-ckdone=").every((x) => !isOff(x)), pane);
  assert.ok(tagsWith(pane, "data-cktext=").every(isOff) && tagsWith(pane, "data-ckadd=").every(isOff));
  assert.ok(!isOff(tagsWith(pane, 'data-f="status"')[0]), "状態は選べる");
  assert.ok(pane.includes("data-runcancel") && r.includes("data-runfinish"), "取り消す・終了");
  const rt = tdTodayRow(tdPlan(d, { retime: "S8" }), "AA-0002");
  assert.ok(!rt.includes('data-retimesave="S8"') || isOff(btnOf(rt, 'data-retimesave="S8"')), rt);
});

test("renderCalendar: Done のタスクの枠は薄く（locked）出し、ドラッグ・つまみを持たない", () => {
  const d = ckData();
  Object.assign(d.tasks.find((t) => t.id === "AA-0002"), { status: "Done", doneAt: TODAY });
  const html = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: NOW });
  assert.ok(!html.includes('data-dragsess="S2"') && !html.includes('data-rz="S2"'), "S2 は AA-0002 の枠");
});

test("app.js: チェックの変更は、作業中の欄（.runpane）と作業中の帯（.rb）のときだけ running を渡す。ドラッグ・枠の安全網は editLockReason で見る", () => {
  const app = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  assert.match(app, /const inForm = !!el\.closest\("\.runpane,\.rb"\);/);
  assert.match(app, /updateChecklistItem\(d, tid, iid, \{ done \}, \{ running: inForm \}\)/);
  assert.match(app, /const sessLocked = .*editLockReason\(S\.data, t\)/);
  assert.match(app, /const te = .*editLockReason/);
});

test("選んだ日の予定: 実績のある予定の枠の行に「予定変更」のボタンは出ない（「実績修正」は出る）。実績の無い枠には出る", () => {
  const d = plData();
  const r0 = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(r0.includes('data-rtopen="S2"') && !r0.includes("data-actfix"), r0);
  plS2(d).actual = { date: TODAY, start: "15:00", end: "15:30" };
  const r = tdTodayRow(tdPlan(d), "AA-0002");
  assert.ok(!r.includes("data-rtopen") && r.includes('data-actfix="S2"'), r);
});

test("dayActions: 枠から作業中にしたタスクの「終了」「取り消す」は、その枠だけに出す（同じタスクのほかの枠・枠を持たない行には、出さない／出す）", () => {
  const ctx = { day: TODAY, today: TODAY, now: { date: TODAY, time: "10:00" } };
  const d = load(), t = d.tasks.find((x) => x.id === "AB-0002");
  const s1 = { id: "S20", kind: "planned", actual: null }, s2 = { id: "S21", kind: "planned", actual: null };
  d.running = { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00", slotId: "S21" };
  const here = dayActions(d, { kind: "task", task: t, slot: s2 }, ctx);
  assert.equal(here.cancel, true); assert.deepEqual(here.finish, { reason: "" });
  const other = dayActions(d, { kind: "task", task: t, slot: s1 }, ctx);
  assert.equal(other.cancel, false, "ほかの枠には「取り消す」を出さない"); assert.equal(other.finish, null, "ほかの枠には「終了」を出さない");
  assert.equal(other.start, false, "作業中のタスクは、どの枠からも「開始」できない（今までどおり）");
  const row = dayActions(d, { kind: "task", task: t, slot: null }, ctx);
  assert.equal(row.cancel, true, "枠を持たない行（週表示の予定の行）には、今までどおり出す");
});

test("dayActions: タスクの行・枠の条件は、選んだ日の予定の行と日表示の枠で同じ（受入 2）", () => {
  const ctx = { day: TODAY, today: TODAY, now: { date: TODAY, time: "10:00" } };
  const d = load(), t = d.tasks.find((x) => x.id === "AB-0002");
  const slot = { id: "S20", kind: "planned", actual: null };
  const a = dayActions(d, { kind: "task", task: t, slot }, ctx);
  assert.equal(a.start, true); assert.equal(a.retime, true); assert.equal(a.actFix, null); assert.equal(a.finish, null);
  d.running = { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00" };
  const r = dayActions(d, { kind: "task", task: t, slot }, ctx);
  assert.equal(r.start, false); assert.equal(r.cancel, true); assert.deepEqual(r.finish, { reason: "" });
  const dn = load(); dn.tasks.find((x) => x.id === "AB-0002").status = "Done";
  assert.equal(dayActions(dn, { kind: "task", task: dn.tasks.find((x) => x.id === "AB-0002"), slot }, ctx).start, false);
  const act = dayActions(load(), { kind: "task", task: t, slot: { id: "S20", kind: "planned", actual: { start: "18:00", end: "19:00" } } }, ctx);
  assert.equal(act.retime, false); assert.deepEqual(act.actFix, { reason: "" });
  const f = dayActions(load(), { kind: "task", task: t, slot }, { ...ctx, day: "2026-10-21" });
  assert.equal(f.start, false);
  const fa = dayActions(load(), { kind: "task", task: t, slot: { id: "S20", kind: "actual", actual: null } }, { ...ctx, day: "2026-10-21" });
  assert.equal(fa.actFix.reason, "まだ始まっていない日です");
});

test("dayActions: 会議（受入 2）", () => {
  const ctx = { day: TODAY, today: TODAY, now: { date: TODAY, time: "10:00" } };
  const d = load(), m2 = d.events.find((e) => e.id === "m2"), m1 = d.events.find((e) => e.id === "m1");
  const a = dayActions(d, { kind: "meeting", meeting: m2 }, ctx);
  assert.equal(a.start, true); assert.equal(a.actFix, null); assert.equal(a.skip, true); assert.equal(a.set, true); assert.equal(a.unskip, false);
  assert.deepEqual(dayActions(d, { kind: "meeting", meeting: m1 }, ctx).actFix, { reason: "" });
  const s = dayActions(d, { kind: "meeting", meeting: { ...m2, skip: true } }, ctx);
  assert.deepEqual(s, { start: false, finish: null, cancel: false, retime: false, actFix: null, skip: false, unskip: true, set: false });
});

const tlStyle = (h, key) => c7Style(blkTag(h, `data-blk="${key}"`));
const tlOrder = (h) => [...h.matchAll(/<div class="blk[^"]*"[^>]*data-blk="([^"]+)"/g)].map((x) => x[1]);
test("日表示の枠: 同じ時刻の会議とタスクの予定の枠は 2 列（left・width）で、時刻の順・左の列から並ぶ（受入 4・19）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S30", date: TODAY, start: "13:00", end: "14:00", kind: "planned" });
  const h = c7Cal(d, C7.at("10:15"));
  assert.ok(tlStyle(h, "S30").endsWith(scheduleMod.laneStyle(0, 2)), tlStyle(h, "S30"));
  assert.ok(tlStyle(h, "m:m2").endsWith(scheduleMod.laneStyle(1, 2)), tlStyle(h, "m:m2"));
  assert.ok(tlStyle(h, "m:m1").endsWith(scheduleMod.laneStyle(0, 1)), "重ならない枠は 1 列（全幅）");
  assert.deepEqual(tlOrder(h), ["m:m1", "S30", "m:m2", "S20"]);
});

const skipCal = (d, o = {}) => renderCalendar(d, TODAY, { view: "day", date: TODAY, now: C7.at("10:15"), ...o });
const skipMtg = () => { const d = load(); mtgAt(d, "m2", "13:00", "14:00", { skip: true }); return d; };

test("受入 14: 設定が切なら、「参加しない」を押した直後の会議（mtgSkipped）も、時間軸の枠は出ない", () => {
  assert.ok(!skipCal(skipMtg(), { side: { mtgSkipped: new Set(["m2"]) } }).includes('data-blk="m:m2"'));
});

test("受入 14: 設定が入なら、参加しない会議の枠は取り消し線で出て、「参加に戻す」だけを持つ（見直し 4）", () => {
  const h = skipCal(skipMtg(), { showSkipped: true }), b = blkOf(h, 'data-blk="m:m2"');
  assert.ok(b.includes("blk mtg skip") && b.includes("data-mtgunskip=\"m2\""), b);
  for (const k of ["data-mtgskip=", "data-mtgset=", "data-mtgfix=", "data-runstart-block", "data-runfinish", "data-runcancel"]) assert.ok(!b.includes(k), `${k}: ${b}`);
});

test("受入 14: 設定が入なら、参加しない会議の枠がいつも出て「参加に戻す」を持つ", () => {
  const b = blkOf(skipCal(skipMtg(), { showSkipped: true }), 'data-blk="m:m2"');
  assert.ok(b.includes("blk mtg skip") && b.includes("data-mtgunskip=\"m2\""), b);
});

test("受入 4・見直し 4: 参加しない会議の枠も列に入る（同じ時刻のタスクの枠と 2 列）", () => {
  const d = skipMtg();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push({ id: "S30", date: TODAY, start: "13:00", end: "14:00", kind: "planned" });
  const h = skipCal(d, { showSkipped: true });
  assert.ok(tlStyle(h, "S30").endsWith(scheduleMod.laneStyle(0, 2)), tlStyle(h, "S30"));
  assert.ok(tlStyle(h, "m:m2").endsWith(scheduleMod.laneStyle(1, 2)), tlStyle(h, "m:m2"));
});

test("受入 14: 設定が切の参加しない会議は、mtgSkipped に関わらず時間軸に出ない", () => {
  for (const o of [{}, { side: { mtgSkipped: new Set() } }, { side: { mtgSkipped: new Set(["m1"]) } }, { side: { mtgSkipped: new Set(["m2"]) } }]) assert.ok(!skipCal(skipMtg(), o).includes('data-blk="m:m2"'), JSON.stringify(o));
});

test("日表示の枠: 作業中のブロックは描かず、列も取らない（受入 4・見直し 5）。週表示には描く", () => {
  const d = c7Run(load(), { kind: "task", taskId: "AB-0002", date: TODAY, start: "10:00" });
  d.tasks.find((t) => t.id === "AB-0002").sessions.push({ id: "S31", date: TODAY, start: "11:00", end: "11:15", kind: "planned" });
  const h = c7Cal(d, C7.at("11:10"));
  assert.ok(!h.includes('class="blk run') && !h.includes('data-blk="run"'), "日表示に作業中のブロックは無い");
  assert.ok(tlStyle(h, "S31").endsWith(scheduleMod.laneStyle(0, 1)), "重なる作業中のブロックが無いので、列は分かれない: " + tlStyle(h, "S31"));
  assert.ok(h.includes('style="--lanes:1"'), "列の最大は 1");
  assert.equal(c7RunBlks(colOf(c7Cal(d, C7.at("11:10"), "week"), TODAY)).length, 1, "週表示には描く");
});

test("日表示の枠: 列の最大が .dz の --lanes（受入 5・見直し 1）", () => {
  const d = load();
  d.tasks.find((t) => t.id === "AA-0005").sessions.push(...[1, 2, 3, 4, 5].map((i) => ({ id: `S4${i}`, date: TODAY, start: "15:00", end: "16:00", kind: "planned" })));
  assert.ok(c7Cal(d, C7.at("10:15")).includes('<div class="cal-body dz" id="calbody" data-date="2026-10-20" style="--lanes:5">'));
  assert.ok(c7Cal(load(), C7.at("10:15")).includes('<div class="cal-body dz" id="calbody" data-date="2026-10-20" style="--lanes:1">'), "重なりの無い日");
});

/* ---------- 浮かぶカード（SPEC day-timeline。受入 6・11・16） ---------- */
const cardS = (d, side = {}, o = {}) => renderSchedule(d, TODAY, { view: "day", date: TODAY, now: C7.at("13:30"), side, ...o });
const cardsPart = (h) => h.slice(h.indexOf('<div class="tl-cards">'), h.indexOf('<div class="side full dayright">'));
const sidePart = (h) => h.slice(h.indexOf('<div class="side full dayright">'));
const bodyPart = (h) => h.slice(h.indexOf('<div class="cal-body'), h.indexOf('<div class="tl-cards">'));

test("浮かぶカード: 予定変更を開くと .tl-cards の中に .tlcard（data-card=\"rt\"・data-cardfor=\"S20\"）と .inl。右の列に .inl は無い（受入 6）", () => {
  const h = cardS(load(), { retime: "S20" }), c = cardsPart(h);
  assert.ok(c.includes('<div class="tlcard" data-card="rt" data-cardfor="S20" role="dialog" aria-label="予定変更">'), c);
  assert.ok(c.includes('class="inl" data-inl="rt"') && c.includes('data-retimesave="S20"') && c.includes('data-delsess="S20"'), c);
  assert.ok(!sidePart(h).includes('class="inl"'), "右の列には開かない");
  assert.ok(cardsPart(cardS(load())).startsWith('<div class="tl-cards"></div><div class="tl-more" hidden>'), "閉じているときは空: " + cardsPart(cardS(load())));
});

test("浮かぶカード: 開いても .cal-body の中身（枠の位置と高さ）は開く前と同じ（受入 6）", () => {
  const d = load();
  assert.equal(bodyPart(cardS(d, { retime: "S20" })), bodyPart(cardS(d)));
  assert.equal(bodyPart(cardS(d, { actFix: "m:m2" })), bodyPart(cardS(d)));
  assert.equal(bodyPart(cardS(d, { mtgSet: "m2" })), bodyPart(cardS(d)));
});

test("浮かぶカード: 実績修正（タスク・会議）と会議の設定（select data-mt=\"projectId\"・保存とキャンセルが無い）（受入 6）", () => {
  const d = load(); d.tasks.find((t) => t.id === "AB-0002").sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const t = cardsPart(cardS(d, { actFix: "S20" }));
  assert.ok(t.includes('<div class="tlcard" data-card="af" data-cardfor="S20" role="dialog" aria-label="実績修正">') && t.includes('data-actfixsave="S20"') && t.includes('data-actremove="S20"'), t);
  assert.ok(/data-af="start"[^>]*value="09:00"/.test(t) && /data-af="date"[^>]*value="2026-10-20"|value="2026-10-20"[^>]*data-af="date"/.test(t), t);
  const m = cardsPart(cardS(load(), { actFix: "m:m2" }));
  assert.ok(m.includes('<div class="tlcard" data-card="af" data-cardfor="m:m2" role="dialog" aria-label="実績修正">') && m.includes('data-mtgfixsave="m2"') && !m.includes('data-af="date"'), m);
  assert.ok(/data-af="start"[^>]*value="13:00"/.test(m), "会議の行と同じ入力（meetingActualSpan）");
  const s = cardsPart(cardS(load(), { mtgSet: "m2" }));
  assert.ok(s.includes('<div class="tlcard" data-card="mtgset" data-cardfor="m:m2" role="dialog" aria-label="会議の設定">') && s.includes('data-mt="projectId" data-mtid="m2"'), s);
  assert.ok(!/保存|キャンセル/.test(s), s);
});

test("浮かぶカード: Done のタスクの実績修正は、入力・保存・実績を外すが押せる（ロックの例外）。予定変更は、disabled で title に editLockReason（受入 11・見直し 3）", () => {
  const d = load(), t = d.tasks.find((x) => x.id === "AB-0002");
  t.status = "Done"; t.sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const c = cardsPart(cardS(d, { actFix: "S20" }));
  for (const k of ["date", "start", "len", "end"]) assert.ok(!new RegExp(`<input[^>]*data-af="${k}"[^>]*disabled`).test(c), k);
  for (const a of ['data-actfixsave="S20"', 'data-actremove="S20"']) assert.ok(!new RegExp(`<button[^>]*${a} disabled`).test(c) && !c.includes(LOCK_D), `${a}: ${c}`);
  const p = load(); p.tasks.find((x) => x.id === "AB-0002").status = "Done";
  const r = cardsPart(cardS(p, { retime: "S20" }));
  assert.ok(/<input[^>]*data-rt="start"[^>]*disabled/.test(r) && r.includes(`data-retimesave="S20" disabled title="${LOCK_D}"`), r);
});

test("日表示: 完了したプロジェクトのタスクの、実績のある枠には「実績修正」だけを出す（開始・終了・予定変更は出さない）。実績のない枠にはボタンを出さない。カードは入力・保存・実績を外すが押せる", () => {
  const d = load();
  d.projects.find((p) => p.id === "AB").status = "完了";
  d.tasks.find((x) => x.id === "AB-0002").sessions.find((s) => s.id === "S20").actual = { date: TODAY, start: "09:00", end: "09:30" };
  const h = cardS(d), blk = (id) => { const i = h.indexOf(`data-actfix="${id}"`); return i; };
  assert.ok(blk("S20") > 0, "実績のある枠に「実績修正」が出る");
  assert.ok(!h.includes('data-rtopen="S20"') && !h.includes('data-runstart="task:AB-0002"'), "予定変更・開始は出さない");
  const o = cardsPart(cardS(d, { actFix: "S20" }));
  for (const k of ["date", "start", "len", "end"]) assert.ok(!new RegExp(`<input[^>]*data-af="${k}"[^>]*disabled`).test(o), k);
  for (const a of ['data-actfixsave="S20"', 'data-actremove="S20"']) assert.ok(!new RegExp(`<button[^>]*${a} disabled`).test(o), `${a}: ${o}`);
  const n = load(); n.projects.find((p) => p.id === "AB").status = "完了";
  assert.ok(!cardS(n).includes('data-actfix="S20"'), "実績のない枠には出さない");
});

test("浮かぶカード: cardDraft の key が合うときだけ、欄の値が draft（\"0900\" が残る）（見直し 2）", () => {
  const draft = { date: TODAY, start: "0900", len: "45", end: "09:45" };
  const c = cardsPart(cardS(load(), { retime: "S20", cardDraft: { key: "S20", ...draft } }));
  assert.ok(/data-rt="start"[^>]*value="0900"/.test(c) && /data-rt="len"[^>]*value="45"/.test(c) && /data-rt="end"[^>]*value="09:45"/.test(c), c);
  const o = cardsPart(cardS(load(), { retime: "S20", cardDraft: { key: "S99", ...draft } }));
  assert.ok(/data-rt="start"[^>]*value="18:00"/.test(o) && !o.includes("0900"), o);
});

test("浮かぶカード: 週表示は、いままでどおり行の中にその場入力（.tlcard が無い）（受入 16）", () => {
  const h = wkS(load(), { side: { retime: "S20" } });
  assert.ok(!h.includes("tlcard") && !h.includes("tl-cards") && wkPlan(h).includes('data-inl="rt"'), wkPlan(h));
});

/* ---------- 日表示の右の列（催促・この週のタスク候補）と、時間軸の上の作業中の帯（#runband）と、空の日の案内（SPEC day-timeline） ---------- */
/** 日表示の作業中の帯（#runband の中身）。renderSchedule の日表示から切り出す */
const bandOf = (html) => html.match(/<div id="runband">([^]*?)<\/div><div class="dgrid">/)?.[1] ?? "";
const bandS = (d, o = {}) => bandOf(renderSchedule(d, TODAY, { view: "day", date: TODAY, now: TD_NOW, ...o }));
const NOTE_T6 = "候補の行を時間軸へドラッグすると、落とした時刻に予定の枠を置けます(15分刻み・長さ1時間)。もう 1 枠は、登録済みの組の「もう 1 枠入れる」か、候補のドラッグで置けます。配置済みの枠もドラッグで移動できます。";

test("受入 1: 日表示の右の列は、催促 → 候補。作業中の欄（.runside）・「この日の予定」の見出し・.dcols・.tdtoday・data-tddrop が無い", () => {
  const d = runAt(plData(), { kind: "task", taskId: "AA-0002", date: TODAY, start: "09:00" });
  d.tasks.find((t) => t.id === "AA-0003").status = "Waiting";
  d.tasks.find((t) => t.id === "AA-0003").waitingOn = { party: "先方", since: "2026-10-10", expected: "2026-10-15" };
  const html = tdHtml(d);
  assert.ok(html.startsWith('<div class="side full dayright">'), html.slice(0, 60));
  const at = (s) => html.indexOf(s);
  assert.ok(at('class="panel tdchase"') >= 0 && at('class="panel tdchase"') < at('id="h-rk"'), "催促 → 候補");
  for (const k of ["runside", "data-runfinish", "data-runcancel", "この日の予定", "dcols", "tdtoday", "data-tddrop", 'id="h-td"', "todaytasks"]) assert.ok(!html.includes(k), k);
  const page = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: TD_NOW });
  for (const k of ["runside", "この日の予定", "dcols", "tdtoday", "data-tddrop", 'id="h-td"']) assert.ok(!page.includes(k), `renderSchedule: ${k}`);
  assert.ok(page.indexOf('<div class="dgrid"><div id="calslot">') >= 0 && page.indexOf('id="calslot"') < page.indexOf('class="side full dayright"'), "時間軸 → 右の列");
});

test("renderSchedule(day): #runband が #mtgslot の後・時間軸の前にある。週表示には出ない", () => {
  const d = ckData();
  const page = renderSchedule(d, TODAY, { view: "day", date: TODAY, now: TD_NOW });
  const slot = page.indexOf('<div id="mtgslot">'), band = page.indexOf('<div id="runband">'), cal = page.indexOf('<div class="dgrid"><div id="calslot">');
  assert.ok(slot >= 0 && slot < band && band < cal, `${slot} ${band} ${cal}`);
  assert.ok(bandOf(page).startsWith('<div class="rb" role="group" aria-label="作業中">'), bandOf(page));
  assert.ok(!bandS(plData()).includes('class="rb"'), "作業中でなければ、作業中の帯は無い（「開始の時間です」の帯は別）");
  assert.ok(renderSchedule(plData(), TODAY, { view: "day", date: TODAY, now: { date: TODAY, time: "06:00" } }).includes('<div id="runband"></div><div class="dgrid">'), "空でも置き場は残す（開始の時間でない時刻）");
  assert.equal(bandS(d, { date: D21 }), "", "今日でない日");
  for (const date of [TODAY, D21]) assert.ok(!renderSchedule(d, TODAY, { view: "week", date, now: TD_NOW }).includes("runband"), `週表示 ${date}`);
});

test("受入 9: 作業中の帯（タスク）は、チェックリスト・状態の select（5 つ）・「取り消す」・「終了」。会議は「取り消す」「終了」だけ", () => {
  const band = bandS(ckData());
  assert.ok(band.includes('<span class="pill runpill">作業中 09:00〜</span><span class="rb-ttl">予定のタスク</span>'), band);
  assert.equal(count(band, /data-ckdone=/g), 2, "チェックリスト");
  const sel = band.match(/<div class="rb-r2">[^]*?(<select[^]*?<\/select>)/)?.[1] ?? "";
  assert.deepEqual([...sel.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]), ["To Do", "In Progress", "Waiting", "Done", "Cancelled"]);
  assert.ok(btnOf(band, "data-runcancel").includes(">取り消す<") && btnOf(band, "data-runfinish").includes(">終了<") && !btnOf(band, "data-runfinish").includes("disabled"), band);
  const m = bandS(runAt(plData(), { kind: "meeting", eventId: "M1", date: TODAY, start: "10:00" }));
  assert.ok(m.includes('<span class="rb-ttl">定例</span>'), m);
  assert.equal(count(m, /<button/g), 2, m);
  assert.ok(btnOf(m, "data-runcancel") && btnOf(m, "data-runfinish") && !m.includes("rb-r2") && !m.includes("ckedit"), m);
});

test("受入 9: 2 日以上前に始めた作業中・閉じたプロジェクトのタスクは「終了」が disabled で title に理由", () => {
  const old = bandS(runAt(plData(), { kind: "task", taskId: "AA-0002", date: "2026-10-18", start: "09:00" }));
  assert.ok(btnOf(old, "data-runfinish").includes(' disabled title="2 日以上前に開始した作業中です。取り消してください"'), old);
  assert.ok(btnOf(old, "data-runcancel") && !btnOf(old, "data-runcancel").includes("disabled"), "取り消すは押せる");
  const d = ckData();
  d.projects[0].status = "完了";
  const closed = bandS(d);
  assert.ok(closed, "閉じたプロジェクトのタスクでも帯を出す");
  assert.match(btnOf(closed, "data-runfinish"), / disabled title="[^"]+"/, closed);
  assert.ok(btnOf(closed, "data-runcancel") && !btnOf(closed, "data-runcancel").includes("disabled"), "取り消すは押せる");
  assert.ok(/<select[^>]*data-f="status"[^>]*disabled/.test(closed), "状態の select は押せない");
});

test("受入 9・11: pendingWait・pendingDone の確認は帯の下のカード（.rb-card）に出る。Done のタスクの作業中も「終了」を押せる", () => {
  const w = bandS(ckData(), { pendingWait: "AA-0002" });
  const card = w.slice(w.indexOf('<div class="rb-card"'));
  assert.ok(card.includes('data-waitparty="AA-0002"') && card.includes('data-waitok="AA-0002"'), w);
  const pd = { id: "AA-0002", status: "Done", n: 1, future: ["S2"], open: [], stage: "future", checkAll: false };
  const h = renderSchedule(ckData(), TODAY, { view: "day", date: TODAY, now: TD_NOW, pendingDone: pd });
  assert.ok(btnOf(bandOf(h).slice(bandOf(h).indexOf('<div class="rb-card"')), 'data-doneok="AA-0002"'), bandOf(h));
  assert.equal(count(h, /data-doneok=/g), 1, "カードの外には出ない");
  const done = ckData();
  done.tasks.find((t) => t.id === "AA-0002").status = "Done";
  const s = bandS(done);
  assert.ok(btnOf(s, "data-runfinish") && !btnOf(s, "data-runfinish").includes("disabled"), s);
  assert.ok(s.includes('data-f="status" data-id="AA-0002"') && s.includes("data-ckdone="), "Done のチェックと状態は帯の中で使える");
});

test("受入 12: 候補の列に「この日の予定」の語が無く、注記と「この日に登録済み（N 件）」が新しい文。data-tdrag が無く、data-dragtask は残る", () => {
  const html = tdHtml(tdData());
  assert.ok(!html.includes("この日の予定"), "「この日の予定」の語が無い");
  assert.ok(html.includes(`<p class="note" style="margin:10px 0 0">${NOTE_T6}</p>`), "注記");
  assert.ok(html.includes("この日に登録済み 1 件 ▾"), "登録済みの組の見出し");
  const r = tdRegdRow(html, "AA-0002");
  assert.ok(r.includes('title="この日に登録済み"') && r.includes('aria-label="この日に登録済み"'), r);
  assert.ok(!html.includes("data-tdrag"), "data-tdrag が無い");
  assert.ok(tdRow(html, "AA-0001").includes('draggable="true" data-dragtask="AA-0001"') && r.includes('draggable="true" data-dragtask="AA-0002"'), "data-dragtask は残る");
});

test("受入 13: 枠も会議も無い日は .tl-empty の案内（今日は「今日へ」、ほかの日は「この日へ」）。枠がある日は無い", () => {
  const empty = tdData();
  empty.tasks.forEach((t) => { t.sessions = []; });
  const cal = (d, date) => renderCalendar(d, TODAY, { view: "day", date, now: TD_NOW });
  const today = cal(empty, TODAY);
  assert.ok(today.includes('<p class="note tl-empty">この日に予定はありません。候補から「今日へ」を押すか、時間軸へドラッグします。</p>'), today.slice(0, 300));
  assert.ok(today.indexOf("tl-empty") < today.indexOf('<div class="cal tl">'), ".cal の前");
  assert.ok(cal(empty, D22).includes('<p class="note tl-empty">この日に予定はありません。候補から「この日へ」を押すか、時間軸へドラッグします。</p>'), "ほかの日");
  assert.ok(!cal(tdData(), TODAY).includes("tl-empty"), "枠がある日");
  const mtg = tdData(); mtg.tasks.forEach((t) => { t.sessions = []; });
  mtg.events = [{ id: "M1", title: "定例", date: TODAY, start: "10:00", end: "11:00", source: "manual" }];
  assert.ok(!cal(mtg, TODAY).includes("tl-empty"), "会議がある日");
  assert.ok(!renderCalendar(empty, TODAY, { view: "week", date: TODAY, now: TD_NOW }).includes("tl-empty"), "週表示には出ない");
});

test("受入 13: 休みの日（土日・休み）は、枠も会議も無くても .tl-empty の案内を出さず、休みの案内（作業枠は置けません）だけ", () => {
  const empty = tdData();
  empty.tasks.forEach((t) => { t.sessions = []; });
  empty.settings = { ...empty.settings, holidays: [{ date: "2026-10-21", kind: "有給" }] };
  for (const date of ["2026-10-24", "2026-10-21"]) { // 土曜・手動の休み（水曜）
    const html = renderCalendar(empty, TODAY, { view: "day", date, now: TD_NOW });
    assert.ok(html.includes("作業枠は置けません"), date);
    assert.ok(!html.includes("tl-empty"), date);
  }
});

/* ---------- 日表示の右の列: 候補の理由の組・登録済み・完了の段（day-layout-v2 タスク 2） ---------- */
const tdCg = (d, o = {}) => tdHtml(d, { cgOpen: undefined, ...o }); // 開閉の既定（覚えが無い）で描く
const cgHeads = (html) => [...html.matchAll(/<button class="cg-h" data-cgtoggle="(\w+)" aria-expanded="(true|false)">([^<]*)<\/button>/g)].map((m) => ({ key: m[1], open: m[2] === "true", text: m[3] }));

test("renderSideFull: 組の見出しは 期限超過・今週の期限・今週に予定あり の順。0 件の組は出ない", () => {
  const h3 = cgHeads(tdCg(tdData(), { day: D22 })); // この日に枠が無いので AA-0002 も候補（今週に予定あり）
  assert.deepEqual(h3.slice(0, 3).map((x) => x.key), ["overdue", "due", "scheduled"]);
  assert.deepEqual(h3.slice(0, 3).map((x) => x.text), ["期限超過（1 件） ▾", "今週の期限（1 件） ▸", "今週に予定あり（1 件） ▸"]);
  const two = cgHeads(tdCg(tdData())).map((x) => x.key); // AA-0002 は今日に登録済み
  assert.deepEqual(two, ["overdue", "due", "regd", "done"]);
  const none = tdData();
  for (const t of none.tasks) t.status = "Done";
  assert.ok(!tdCg(none).includes('data-cg="overdue"') && !tdCg(none).includes('data-cg="due"'), "候補が無い日は組の見出しが出ない");
});

test("renderSideFull: 最初に出る組だけ開いている（aria-expanded）。cgOpen で上書きできる", () => {
  assert.deepEqual(cgHeads(tdCg(tdData(), { day: D22 })).map((x) => x.open), [true, false, false, false]);
  const one = cgHeads(tdCg(tdData(), { day: D22, cgOpen: new Map([["due", true]]) }));
  assert.deepEqual(one.map((x) => [x.key, x.open]), [["overdue", true], ["due", true], ["scheduled", false], ["done", false]]);
  const shut = cgHeads(tdCg(tdData(), { cgOpen: new Map([["overdue", false]]) }));
  assert.equal(shut.find((x) => x.key === "overdue").open, false, "覚えた状態が先頭の既定に勝つ");
  const html = tdCg(tdData());
  assert.ok(tdRow(html, "AA-0001") && !tdRow(html, "AA-0003"), "閉じた組の行は出さない");
});

test("renderSideFull: 登録済み・完了は、閉じた 1 行。cgOpen で開くと、行が出る", () => {
  const html = tdCg(tdData());
  const heads = cgHeads(html);
  assert.deepEqual(heads.filter((x) => x.key === "regd" || x.key === "done").map((x) => x.text), ["この日に登録済み 1 件 ▸", "完了 1 件 ▸"]);
  assert.ok(!tdRegdRow(html, "AA-0002") && !tdRow(html, "AA-0004"), "閉じていれば行は出ない");
  const open = tdCg(tdData(), { cgOpen: cgAll });
  assert.ok(tdRegdRow(open, "AA-0002") && tdRow(open, "AA-0004"), "開けば、登録済みの短い行と完了の行が出る");
  assert.ok(cgHeads(open).filter((x) => x.key === "regd" || x.key === "done").every((x) => x.open && x.text.endsWith("▾")));
});

test("renderSideFull: 組の入れ物（section.cg）は「この週のタスク候補」のパネルの中", () => {
  const html = tdCg(tdData(), { day: D22 });
  assert.ok(html.indexOf('class="panel prio tdweek') < html.indexOf('data-cg="overdue"'), "組は候補のパネルの中");
  assert.ok(html.includes('<section class="cg" data-cg="overdue"><h3><button class="cg-h"'), html.slice(0, 400));
});

test("renderSideFull: 候補のカードに「期限超過 N 日」の札が出ない。「回答予定 N 日超過」は出る。左の赤い線の class（late）は残る", () => {
  const d = tdData();
  const w = d.tasks.find((x) => x.id === "AA-0003"); // 期限 10/23（超過ではない）を、回答予定日の超過にする
  w.status = "Waiting"; w.waitingOn = { party: "ベンダーX", since: "2026-10-01", expected: "2026-10-15" };
  const html = tdCg(d, { cgOpen: cgAll });
  const over = tdRow(html, "AA-0001"), lapsed = tdRow(html, "AA-0003");
  assert.ok(!over.includes("latebadge") && !over.includes("期限超過 "), over);
  assert.ok(over.includes('td-row late'), "左の赤い線");
  assert.ok(lapsed.includes('class="latebadge">回答予定 ▲ 5 日超過') && lapsed.includes("td-row late"), lapsed);
});

test("renderWeekSide: 週表示の右の列は、変更前と同じ（候補のカードに「期限超過 N 日」の札が残る）。組の見出しは無い", () => {
  const html = renderWeekSide(tdData(), TODAY, { week: TD_WEEK, now: TD_NOW });
  assert.ok(rowIn(html, "AA-0001").includes('class="latebadge">期限超過 5日</span>'), "札が残る");
  for (const s of ["cg-h", "data-cgtoggle", "data-cg=", "aria-expanded=\"true\">期限超過"]) assert.ok(!html.includes(s), s);
  assert.ok(prioModule.lateBadgesHtml({ overdue: 3, lapsed: 0 }).includes("期限超過 3日"), "既定は期限超過を含む");
  assert.ok(!prioModule.lateBadgesHtml({ overdue: 3, lapsed: 2 }, { overdue: false }).includes("期限超過") && prioModule.lateBadgesHtml({ overdue: 3, lapsed: 2 }, { overdue: false }).includes("回答予定"), "overdue:false は期限超過だけ消す");
});

// 「＋ 追加」の窓（dialog）の中身。項目は、このあと足す（ここは、見出し・ボタン・知らせの段落）
import { taskDialogHtml, projectDialogHtml, taskAddError } from "../plugins/project-lens/src/ui/views/addpop.js";
test("taskDialogHtml: 見出し『タスク追加』、ボタン『追加』『追加して続ける』『キャンセル』、失敗と成功の知らせの段落", () => {
  const h = taskDialogHtml({ projects: [], tasks: [] }, {}, "2026-10-20");
  assert.match(h, /<h2 id="addpop-title">タスク追加<\/h2>/);
  for (const b of ["追加", "追加して続ける", "キャンセル"]) assert.match(h, new RegExp(`<button[^>]*>${b}</button>`), b);
  assert.match(h, /<p role="alert" data-ap-alert hidden>/);
  assert.match(h, /<p role="status" data-ap-status hidden>/);
});
test("projectDialogHtml: 見出し『プロジェクトを追加』、ボタン『追加』『キャンセル』（『追加して続ける』は無い）、知らせの段落", () => {
  const h = projectDialogHtml({}, "2026-10-20");
  assert.match(h, /<h2 id="addpop-title">プロジェクトを追加<\/h2>/);
  for (const b of ["追加", "キャンセル"]) assert.match(h, new RegExp(`<button[^>]*>${b}</button>`), b);
  assert.doesNotMatch(h, /追加して続ける/);
  assert.match(h, /role="alert"/);
  assert.match(h, /role="status"/);
});

test("projectDialogHtml: 項目は名前・開始・終了。開始は今日、終了は 30 日後。名前で Enter。下書きがあればそれを使う", () => {
  const h = projectDialogHtml({}, TODAY);
  for (const k of ["name", "start", "due"]) assert.ok(h.includes(`data-ap="${k}"`), k);
  assert.match(h, /data-ap="name" data-enter="approject"/);
  assert.match(h, new RegExp(`data-date="1" data-ap="start" value="${TODAY}"`));
  assert.match(h, new RegExp(`data-date="1" data-ap="due" value="${addDays(TODAY, 30)}"`));
  const d = projectDialogHtml({ name: "<b>x</b>", start: "2026-11-01", due: "2026-12-01" }, TODAY);
  assert.ok(d.includes("&lt;b&gt;x&lt;/b&gt;") && d.includes('value="2026-11-01"') && d.includes('value="2026-12-01"'));
});
test("taskDialogHtml: 項目は件名・プロジェクト・開始日・期限で、状態の欄がない。開始日の初期値は渡した今日", () => {
  const h = taskDialogHtml(load(), {}, TODAY);
  for (const k of ["title", "projectId", "start", "due"]) assert.ok(h.includes(`data-ap="${k}"`), k);
  assert.ok(!h.includes('data-ap="status"') && !h.includes("To Do"), "状態の欄は無い");
  assert.match(h, /data-date="1" data-ap="start" value="2026-10-20"/);
  assert.match(h, /data-date="1" data-ap="due" value=""/);
  assert.match(h, /data-ap="title" data-enter="aptask"/, "件名で Enter");
});
test("taskDialogHtml: プロジェクトの選択肢は、『プロジェクトなし』と、完了していないプロジェクトだけ", () => {
  const d = load();
  d.projects.find((p) => p.id === "AB").status = "完了";
  d.projects.find((p) => p.id === "AC").status = "完了";
  assert.deepEqual(optValues(taskDialogHtml(d, {}, TODAY), 'data-ap="projectId"'), ["", "AA"]);
  assert.equal(selectedOf(taskDialogHtml(d, { projectId: "AB" }, TODAY), 'data-ap="projectId"'), "", "閉じたプロジェクトの代わりに、プロジェクトなし");
});
test("taskAddError: 空の件名・日付の形・期限が開始より前・使えないプロジェクトを、欄の名前つきの文言で返す。問題なければ null", () => {
  const d = load();
  d.projects.find((p) => p.id === "AB").status = "完了";
  const f = { title: "見積書", projectId: "AA", start: "2026-10-22", due: "2026-10-30" };
  assert.equal(taskAddError(d, f), null);
  assert.equal(taskAddError(d, { ...f, projectId: "" }), null);
  assert.deepEqual(taskAddError(d, { ...f, title: "  " }), { field: "title", error: "件名が空です" });
  assert.deepEqual(taskAddError(d, { ...f, start: "" }), { field: "start", error: "開始日が空です" });
  assert.deepEqual(taskAddError(d, { ...f, due: "" }), { field: "due", error: "期限が空です" });
  assert.equal(taskAddError(d, { ...f, due: "2026/12/20" }).field, "due");
  assert.match(taskAddError(d, { ...f, due: "2026/12/20" }).error, /期限の形が正しくありません/);
  assert.equal(taskAddError(d, { ...f, start: "2026/12/20" }).field, "start");
  assert.deepEqual(taskAddError(d, { ...f, due: "2026-10-01" }), { field: "due", error: "期限が開始日より前です" });
  assert.deepEqual(taskAddError(d, { ...f, projectId: "AB" }), { field: "projectId", error: "このプロジェクトは使えません。選び直してください" });
  assert.deepEqual(taskAddError(d, { ...f, projectId: "ZZ" }), { field: "projectId", error: "このプロジェクトは使えません。選び直してください" });
});

test("週表示の「選んだ日の予定」: 見出し（summary）を押して開閉する。既定は開く。畳んだ状態（wkPlanOff）では open を付けず、見出しだけが残る", () => {
  const open = wkPlan(wkS(plData())), shut = wkPlan(wkS(plData(), { wkPlanOff: true }));
  assert.ok(open.startsWith('<details class="panel wkplan fold" data-wkfold aria-labelledby="h-wp" open><summary><h2 id="h-wp">選んだ日の予定（10/20）</h2></summary>'), open.slice(0, 220));
  assert.ok(shut.startsWith('<details class="panel wkplan fold" data-wkfold aria-labelledby="h-wp"><summary>') && !/ open>/.test(shut.slice(0, 120)), "畳んだら open が無い");
  assert.ok(shut.includes("<h2 id=\"h-wp\">選んだ日の予定（10/20）</h2>"), "見出しは残る");
  assert.ok(!sched(plData()).includes("data-wkfold"), "日表示には出さない");
});

test("predEditHtml: 「＋前のタスク」の候補は欄に入れない（行ごとに全タスクを描くと、数百件でリストが重くなる）。欄を開いたとき predOptionsHtml で入れる", () => {
  const tasks = Array.from({ length: 300 }, (_, i) => ({ id: `AA-${String(i + 1).padStart(4, "0")}`, title: `タスク${i + 1}`, projectId: "AA", status: "To Do", due: "2026-12-03", predecessors: [] }));
  const data = { projects: [{ id: "AA", name: "A" }], tasks };
  const h = predEditHtml(data, tasks[5]);
  assert.ok(!h.includes("<option") && !h.includes("<select"), "候補（option）を欄に持たない");
  assert.ok(h.includes('data-addpre="AA-0006"') && h.includes('list="predlist"') && h.includes("＋前のタスク"), "入力欄が、共有の datalist を指す");
  assert.ok(h.length < 600, `1 行ぶんの HTML が小さい（${h.length}）`);
  assert.ok(predEditHtml(data, tasks[5], { ids: false }).includes('data-predids="0"'), "ID を出さない欄は、そのしるしを持つ");
  assert.ok(!predEditHtml(data, tasks[5]).includes("data-predids"), "ID を出す欄には、しるしを付けない");
});

test("predOptionsHtml・predPick: 候補は「ID 件名」（ids=false なら件名だけ）。自分・次のタスク・足した前のタスクは出さない。ID そのものでも選べる。同じ件名が複数なら、ひとつに決めない", () => {
  const data = { projects: [{ id: "AA", name: "A" }], tasks: [
    { id: "AA-0001", title: "一", projectId: "AA", status: "To Do", due: "2026-12-01", predecessors: [] },
    { id: "AA-0002", title: "二", projectId: "AA", status: "To Do", due: "2026-12-02", predecessors: ["AA-0001"] },
    { id: "AA-0003", title: "三", projectId: "AA", status: "To Do", due: "2026-12-03", predecessors: ["AA-0002"] },
    { id: "AA-0004", title: "四", projectId: "AA", status: "To Do", due: "2026-12-04", predecessors: [] },
    { id: "AA-0005", title: "四", projectId: "AA", status: "To Do", due: "2026-12-05", predecessors: [] },
  ] };
  const opts = predOptionsHtml(data, "AA-0002");
  assert.equal(opts, '<option value="AA-0004 四"><option value="AA-0005 四">', "AA-0001（足し済み）・AA-0003（次）・自分を出さない");
  assert.equal(predOptionsHtml(data, "AA-0002", false), '<option value="四"><option value="四">');
  assert.deepEqual(predPick(data, "AA-0002", "AA-0004 四"), ["AA-0004"]);
  assert.deepEqual(predPick(data, "AA-0002", " AA-0005 "), ["AA-0005"], "ID だけでも選べる（前後の空白は無視）");
  assert.deepEqual(predPick(data, "AA-0002", "四", false), ["AA-0004", "AA-0005"], "件名だけの欄で同じ件名が複数なら、複数返す");
  assert.deepEqual(predPick(data, "AA-0002", "AA-0003 三"), [], "次のタスクは選べない");
  assert.deepEqual(predPick(data, "AA-0002", ""), []);
});


test("全部 Cancelled のプロジェクト: 進捗は 0/0 で、NaN・Infinity は出ない（ガント・リスト）", () => {
  const d = load();
  for (const t of d.tasks) if (t.projectId === "AA") t.status = "Cancelled";
  for (const view of ["gantt", "list"]) {
    const h = renderProjects(d, TODAY, { filter: "AA", view, window: "m6" });
    assert.ok(!/NaN|Infinity/.test(h), view);
  }
  assert.match(renderProjects(d, TODAY, { filter: "AA", view: "list", window: "m6" }), /全体の消化率 <b class="mono">0\/0/);
});

test("refreshFoldBadge: 節の中の注意が減ったら、閉じた節の見出しの「注意 N 件」を数え直す。0 件になったら消す（見出しの中の注意は数えない）", () => {
  const note = (inSummary) => ({ closest: (sel) => (inSummary && sel === "summary" ? {} : null) });
  const badge = { textContent: "注意 2 件", removed: false, remove() { this.removed = true; } };
  const fold = (notes) => ({ querySelector: (s) => (s === "summary .note.err" ? badge : null), querySelectorAll: () => notes });
  refreshFoldBadge(fold([note(true), note(false)]));
  assert.equal(badge.textContent, "注意 1 件");
  assert.equal(badge.removed, false);
  refreshFoldBadge(fold([note(true)]));
  assert.equal(badge.removed, true);
  assert.doesNotThrow(() => refreshFoldBadge({ querySelector: () => null, querySelectorAll: () => [] }), "見出しに件数が出ていない（開いていた節）ときは、何もしない");
  assert.doesNotThrow(() => refreshFoldBadge(null));
});

// 見出しの折りたたみ（ガント）。AC: X/a は Done・Cancelled の 2 件、Y/b は To Do の 1 件
const foldData = () => setC(load(), [["AC-0001", "X", "a", "Done"], ["AC-0002", "X", "a", "Cancelled"], ["AC-0003", "Y", "b"]]);
const FX = new Set([foldKey("AC", "X", "a")]);
const secfolds = (html) => [...html.matchAll(/<button class="secfold"[^>]*>/g)].map((m) => m[0]);

test("折りたたみ（ガント）: 畳んだ見出しは、タスク行を出さず、N 件（Done M）と gsum 形のバーを出す", () => {
  const html = gantt(foldData(), ["AC"], { folded: FX });
  assert.ok(!html.includes('data-gt="AC-0001"') && !html.includes('data-gt="AC-0002"'), "畳んだ見出しのタスクは出ない");
  assert.ok(html.includes('data-gt="AC-0003"'), "畳んでいない見出しのタスクは出る");
  assert.ok(html.includes("2 件（Done 1）"));
  const s0 = html.match(/data-s0="([^"]+)"/)[1], span = Number(html.match(/data-span="(\d+)"/)[1]);
  const bar = html.match(/<i class="gbar gsum gfold[^"]*"[^>]*>/)[0];
  assert.ok(bar.includes(`left:${((diffDays("2026-10-19", s0) / span) * 100).toFixed(3)}%`), bar);
  assert.ok(bar.includes(`width:${(((diffDays("2026-10-28", "2026-10-19") + 1) / span) * 100).toFixed(3)}%`), bar);
  assert.ok(!bar.includes("data-gp"), "ドラッグできない");
  assert.match(html, /<u style="width:50%">/, "Done 1 ÷ 全 2 件（Cancelled も分母）");
});

test("折りたたみ（ガント）: 期限超過のタスクを含む畳んだ見出しのバーに is-late が付く", () => {
  const d = foldData();
  Object.assign(d.tasks.find((t) => t.id === "AC-0001"), { status: "In Progress", start: "2026-10-10", due: "2026-10-15" });
  assert.match(gantt(d, ["AC"], { folded: FX }), /<i class="gbar gsum gfold is-late"/);
  assert.doesNotMatch(gantt(foldData(), ["AC"], { folded: FX }), /gsum gfold is-late/);
});

test("折りたたみ（ガント）: すべての見出しに開閉ボタンが出る（畳んでいれば aria-expanded=false）", () => {
  const html = gantt(foldData(), ["AC"], { folded: FX });
  const grp = count(html, /class="g-row g-grp"/g);
  const bs = secfolds(html);
  assert.equal(bs.length, grp);
  assert.equal(bs.filter((b) => b.includes('aria-expanded="false"')).length, 1);
  assert.ok(bs.some((b) => b.includes('data-secfold="AC"') && b.includes('data-ag="X"') && b.includes('data-asg="a"') && b.includes('aria-expanded="false"')));
  assert.ok(secfolds(gantt(foldData(), ["AC"], { folded: new Set() })).every((b) => b.includes('aria-expanded="true"')), "畳まなければ全部開いている（0 件の（なし）も開いている）");
});

test("折りたたみ（ガント）: 畳んでも、見出しの並べ替え（⠿ と落とし先 data-mvgrp）は、畳まないときと同じに残る", () => {
  const folded = gantt(foldData(), ["AC"], { folded: FX });
  const open = gantt(foldData(), ["AC"], { folded: new Set() });
  assert.ok(folded.includes('data-mvg="X"') && folded.includes('data-mvg="Y"'), "畳んだ見出しも落とし先になる");
  assert.ok(count(open, /data-mvsec=/g) > 0);
  assert.equal(count(folded, /data-mvsec=/g), count(open, /data-mvsec=/g));
});

test("折りたたみ（ガント）: 絞り込み中は、畳みを無視して該当行を出し、ボタン・件数・バーを出さない", () => {
  const html = gantt(foldData(), ["AC"], { folded: FX, filtering: true, status: "Done" });
  assert.ok(html.includes('data-gt="AC-0001"'));
  assert.equal(secfolds(html).length, 0);
  assert.doesNotMatch(html, /g-fold-n|gsum gfold/);
});

test("折りたたみ（ガント）: プロジェクトなしの見出しも畳める", () => {
  const d = load();
  Object.assign(d.tasks.find((t) => t.id === "AC-0003"), { projectId: null, group: "X", subgroup: "a", status: "Done" });
  const html = gantt(d, [null], { folded: new Set([foldKey(null, "X", "a")]) });
  assert.ok(!html.includes('data-gt="AC-0003"'));
  assert.ok(secfolds(html).some((b) => b.includes('data-secfold=""') && b.includes('aria-expanded="false"')));
});

const foldList = (d, extra = {}) => renderProjects(d, TODAY, { filter: "AC", view: "list", window: "m6", ...extra });

test("折りたたみ（リスト）: 畳んだ見出しは、タスクの行を出さず、N 件（Done M）と期間の文字を出す", () => {
  const html = foldList(foldData(), { folded: FX });
  assert.ok(!html.includes('data-row="AC-0001"') && !html.includes('data-row="AC-0002"'));
  assert.ok(html.includes('data-row="AC-0003"'));
  assert.match(html, /2 件（Done 1）　10\/19〜10\/28/);
});

test("折りたたみ（リスト）: すべての見出しに開閉ボタンが出る。畳んでも、見出しの ⠿ と落とし先（data-mvgrp）は残る", () => {
  const html = foldList(foldData(), { folded: FX });
  const bs = secfolds(html);
  assert.equal(bs.length, count(html, /class="grp-tr"/g));
  assert.equal(bs.filter((b) => b.includes('aria-expanded="false"')).length, 1);
  assert.ok(bs.some((b) => b.includes('data-secfold="AC"') && b.includes('data-ag="X"') && b.includes('data-asg="a"')));
  assert.ok(html.includes('data-mvg="X"'), "畳んだ見出しも落とし先になる");
  assert.equal(count(html, /data-mvsec=/g), count(foldList(foldData(), { folded: new Set() }), /data-mvsec=/g));
  assert.ok(count(html, /data-mvsec=/g) > 0);
});

test("折りたたみ（リスト）: 畳まなければ、全タスクの行が出る。絞り込み中は、畳みを無視して行を出し、ボタンを出さない", () => {
  const open = foldList(foldData(), { folded: new Set() });
  for (const id of ["AC-0001", "AC-0002", "AC-0003"]) assert.ok(open.includes(`data-row="${id}"`), id);
  assert.ok(secfolds(open).length > 0 && secfolds(open).every((b) => b.includes('aria-expanded="true"')));
  const f = foldList(foldData(), { folded: FX, status: "Done" });
  assert.ok(f.includes('data-row="AC-0001"'));
  assert.equal(secfolds(f).length, 0);
  assert.doesNotMatch(f, /（Done \d+）/);
});

test("全部畳む・開く（ガント）: プロジェクトの見出しに 1 つのボタン。畳み具合で文字が変わり、絞り込み中・タスクのないプロジェクトには出さない", () => {
  const d = foldData();
  const btn = (html) => [...html.matchAll(/<button class="btn foldall"[^>]*>[^<]*<\/button>/g)].map((m) => m[0]);
  const none = btn(gantt(d, ["AC"], { folded: new Set() }));
  assert.equal(none.length, 1);
  assert.ok(none[0].includes('data-foldall="AC"') && none[0].includes("すべて畳む"), none[0]);
  assert.ok(btn(gantt(d, ["AC"], { folded: FX }))[0].includes("すべて畳む"), "一部だけ畳んでいる → まだ「すべて畳む」");
  const all = new Set([foldKey("AC", "X", "a"), foldKey("AC", "Y", "b")]);
  assert.ok(btn(gantt(d, ["AC"], { folded: all }))[0].includes("すべて開く"), "全部畳んでいる");
  assert.equal(btn(gantt(d, ["AC"], { folded: FX, filtering: true, status: "Done" })).length, 0, "絞り込み中は出さない");
  const empty = load(); empty.tasks = empty.tasks.filter((t) => t.projectId !== "AC");
  assert.equal(btn(gantt(empty, ["AC"], { folded: new Set() })).length, 0, "タスクのないプロジェクトには出さない");
});

test("全部畳む・開く（リスト）: プロジェクトの見出しに同じボタンが出る", () => {
  const d = foldData();
  const html = foldList(d, { folded: new Set() });
  assert.match(html, /<button class="btn foldall" data-foldall="AC"[^>]*>すべて畳む<\/button>/);
  const all = new Set([foldKey("AC", "X", "a"), foldKey("AC", "Y", "b")]);
  assert.match(foldList(d, { folded: all }), /data-foldall="AC"[^>]*>すべて開く</);
  assert.doesNotMatch(foldList(d, { folded: FX, status: "Done" }), /data-foldall/);
});

// ---- プロジェクトの見出し: 稼働・編集するは出さず、すべて畳む／開くのボタンを、見出しに直接置く ----
const ganttHead = (html) => html.slice(html.indexOf('<div class="pgstick">'), html.indexOf('<div class="gwrap">'));
const listHead = (html) => html.slice(html.indexOf('<div class="pstick">'), html.indexOf('<div class="twrap">'));

test("見出し（ガント）: すべて畳む／開くのボタンが、見出しにそのまま出る。稼働・編集する・「⋯」のメニューはない", () => {
  const h = ganttHead(gantt(load(), ["AA"]));
  assert.ok(h.includes('class="btn foldall" data-foldall="AA"'), "すべて畳む／開く");
  for (const k of ["稼働", "data-open", "data-pmenu", "pmenu", "編集する", "⋯"]) assert.ok(!h.includes(k), `${k} は出さない`);
  for (const k of ['class="proj-name" data-filter="AA"', "proj-term", "Done (", 'data-pf="status"']) assert.ok(h.includes(k), k);
});

test("見出し（リスト）: すべて畳む／開くのボタンが、名前・状態の行（.prow）にそのまま出る。稼働・「⋯」のメニューはない", () => {
  const h = listHead(listOf(load(), "AA"));
  assert.ok(h.includes('class="btn foldall" data-foldall="AA"'));
  for (const k of ["稼働", "data-open", "data-pmenu", "pmenu", "⋯"]) assert.ok(!h.includes(k), `${k} は出さない`);
  for (const k of ['data-pf="name"', 'data-pf="status"', 'data-pf="start"', 'data-pf="due"', "全体の消化率"]) assert.ok(h.includes(k), k);
});

test("見出し: プロジェクトなしにも、完了したプロジェクトにも、すべて畳む／開くのボタンが出る。絞り込み中は出さない", () => {
  const g = gantt(load(), [null]), l = renderProjects(load(), TODAY, { filter: "none", view: "list" });
  for (const html of [g, l]) assert.ok(html.includes('class="btn foldall"'));
  const d = load(); d.projects.find((p) => p.id === "AA").status = "完了";
  for (const h of [ganttHead(gantt(d, ["AA"])), listHead(listOf(d, "AA"))]) assert.ok(h.includes('data-foldall="AA"'), h.slice(0, 200));
  assert.ok(!ganttHead(gantt(load(), ["AA"], { filtering: true })).includes("data-foldall"));
});

test("右の列: 開始日が週の中のタスクは「今週に開始」の組に「開始 10/22」。過去なら「開始日を過ぎています」", () => {
  const d = load(); const t = d.tasks.find((x) => x.id === "AA-0004"); t.status = "To Do"; t.start = "2026-10-22";
  const o = { week: "2026-10-19", day: "2026-10-20", now: TD_NOW, cgOpen: new Map([...cgAll, ["start", true]]) };
  const h = renderSideFull(d, TODAY, o);
  assert.ok(h.includes("今週に開始") && h.includes("開始 10/22"));
  t.start = "2026-10-01";
  assert.ok(renderSideFull(d, TODAY, o).includes("開始日を過ぎています"));
});

test("メモのボタン: ガント・リストのプロジェクトの見出しに出す（メモがあれば●。プロジェクトなしには出さない）。窓の中身は esc する", () => {
  const d = load();
  for (const html of [gantt(d, ["AA", "AB"]), renderProjects(d, TODAY, { filter: "all", view: "list", window: "m6" })]) {
    assert.ok(html.includes('data-memoopen="AA"') && html.includes('data-memoopen="AB"'));
    const btn = (id) => html.match(new RegExp(`<button[^>]*data-memoopen="${id}"[^>]*>[^<]*</button>`))[0];
    assert.ok(btn("AB").includes("●") && btn("AB").includes("メモあり"));
    assert.ok(!btn("AA").includes("●"));
  }
  assert.ok(!gantt(d, [null]).includes("data-memoopen"), "プロジェクトなしの見出しには出さない");
  const dlg = memoDialogHtml({ id: "AA", name: "本社", memo: "a<b" });
  assert.ok(dlg.includes("a&lt;b") && !dlg.includes("a<b") && dlg.includes("本社") && dlg.includes("data-memosave") && dlg.includes("data-memocancel"));
});

test("かんばん: 4 列（Cancelled なし）、カードの札（チェック・待ち先・前のタスク待ち・期限超過）、プロジェクトの絞り込み、編集の窓", () => {
  const d = load();
  const html = renderKanban(d, TODAY, { proj: "all" });
  for (const s of ["To Do", "In Progress", "Waiting", "Done"]) assert.equal(count(html, new RegExp(`data-kbcol="${s}"`, "g")), 1, s);
  assert.ok(!html.includes('data-kbcol="Cancelled"'));
  const card = (h, id) => { const i = h.indexOf(`data-kbcard="${id}"`); return i < 0 ? "" : h.slice(i, h.indexOf("</article>", i)); };
  assert.ok(card(html, "AA-0005").includes("チェック 2/4"));
  assert.ok(card(html, "AA-0003").includes("待ち: ベンダーX"));
  assert.ok(card(html, "AA-0004").includes("前のタスク待ち"));
  assert.ok(card(html, "AA-0003").includes("late") && card(html, "AA-0003").includes("期限超過"), "期限が今日より前の未完了");
  assert.ok(!card(html, "AA-0004").includes("期限超過"));
  assert.ok(html.includes('draggable="true" data-kbcard="AA-0004"') && html.includes('data-gedit="AA-0004"') && !html.includes("data-dragtask"));
  assert.ok(html.includes("select") && html.includes("data-kbproj") && html.includes('value="none"'));
  const ab = renderKanban(d, TODAY, { proj: "AB" });
  assert.ok(!ab.includes('data-kbcard="AA-0001"') && !ab.includes('data-kbcard="AA-0004"') && ab.includes('data-kbcard="AB-0002"'));
  assert.ok(!html.includes("data-tpop"));
  assert.ok(renderKanban(d, TODAY, { proj: "all", tpop: { id: "AA-0003", x: 10, y: 10 } }).includes("data-tpop"));
  const dn = renderKanban(d, TODAY, { proj: "all", tpop: { id: "AA-0004", x: 0, y: 0 }, pendingDone: { id: "AA-0004", status: "Done", n: 1, future: ["s1"], open: [], stage: "future", checkAll: false } });
  assert.ok(dn.slice(dn.indexOf('class="tpop"')).includes('data-doneok="AA-0004"'), "確認は編集の窓の中に出す");
});

test("クリティカルパスの窓: サンプル AA の赤い経路・Done の破線・「完了・中止を隠す」・つながるタスクがないプロジェクト・ガントのボタン", () => {
  const d = load();
  const node = (h, id) => (h.match(new RegExp(`<g class="[^"]*" data-cpnode="${id}"`)) ?? [""])[0];
  const html = criticalDialogHtml(d, { pid: "AA", hide: false });
  assert.ok(html.includes('data-cpnode="AA-0001"') && html.includes("242 日") && html.includes("viewBox"));
  assert.ok(!node(html, "AA-0005").includes("cp-crit"));
  assert.ok(node(html, "AA-0006").includes("cp-crit"));
  assert.ok(node(html, "AA-0001").includes("cp-done"));
  assert.ok(/<path class="[^"]*cp-crit[^"]*" data-cpedge="AA-0004&gt;AA-0006"/.test(html));
  assert.ok(!/<path class="[^"]*cp-crit[^"]*" data-cpedge="AA-0005&gt;AA-0006"/.test(html));
  assert.ok(html.includes("data-critproj") && html.includes("data-crithide") && html.includes("完了・中止を隠す") && html.includes("data-critclose"));
  const hid = criticalDialogHtml(d, { pid: "AA", hide: true });
  assert.ok(!hid.includes('data-cpnode="AA-0001"') && !hid.includes("AA-0001&gt;"));
  assert.ok(node(hid, "AA-0003").includes("cp-crit") && hid.includes("242 日"));
  d.tasks = d.tasks.map((t) => (t.projectId === "AC" ? { ...t, predecessors: [] } : t));
  const none = criticalDialogHtml(d, { pid: "AC", hide: false });
  assert.ok(none.includes("前のタスクでつながるタスクがありません。") && !none.includes("<svg"));
  assert.ok(gantt(load(), ["AA"]).includes("data-critopen"));
});

test("helpDialogHtml: 3 つの見出し・分け方の目安・開始日の規則・クリティカルパスの見方・閉じるボタンが入る", () => {
  const h = helpDialogHtml();
  for (const w of ["タスクの分け方の目安", "開始日（実施したい日）と週の候補", "かんばんとクリティカルパスの見方", "別のタスク", "チェックリスト", "提案書", "作成", "提出", "返事後", "Waiting", "待ち先", "今週に開始", "開始日を過ぎています", "クリティカル", "data-helpclose", 'id="helppop-title"']) assert.ok(h.includes(w), w);
});

test("helpDialogHtml: 4 つの図（分け方・開始日・かんばん・クリティカルパス）が、説明文つきで入り、各節の見出しの後ろにある", () => {
  const h = helpDialogHtml();
  assert.equal(count(h, /<svg class="hf" role="img" aria-label="[^"]{10,}"/g), 4);
  assert.equal(count(h, /<\/svg>/g), 4);
  const at = (s) => h.indexOf(s);
  assert.ok(at("<h3>タスクの分け方の目安</h3><svg") > 0 && at("<h3>開始日（実施したい日）と週の候補</h3><svg") > 0 && at("<h3>かんばんとクリティカルパスの見方</h3><svg") > 0);
  for (const w of ["返事後の修正", "今週に開始", "開始日を過ぎています", "Waiting と Done", "A→B→D = 38 日"]) assert.ok(h.includes(w), w);
  assert.ok(h.includes('marker-end="url(#hf-ah-red)"'));
});

test("helpDialogHtml: 分け方の基準は、返事を待つ・成果物や完了の時点が別・期限が別。「別の日にやる」は基準に入れない", () => {
  const h = helpDialogHtml();
  assert.ok(h.includes("返事を待つ") && h.includes("期限が別"));
  assert.ok(!h.includes("別の日にやる・誰かを待つ"), "旧い基準を残さない");
});

test("かんばん: フィルタ行は固定表示（ptool）で、列の状態名は同じ高さの列の中で固定する", () => {
  assert.ok(renderKanban(load(), TODAY, {}).includes('<div class="toolbar ptool"><div class="ptool-row">'));
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.match(css, /\.kb\{[^}]*align-items:stretch/, "短い列の見出しも、スクロール中に残る");
  assert.match(css, /\.kb-col h2\{[^}]*position:sticky[^}]*var\(--th/);
});

test("メモのボタン: 空白だけのメモには、印（メモあり）を付けない", () => {
  assert.ok(!memoBtnHtml({ id: "P", name: "P", memo: "   " }).includes("メモあり"));
  assert.ok(memoBtnHtml({ id: "P", name: "P", memo: "x" }).includes("メモあり"));
});
