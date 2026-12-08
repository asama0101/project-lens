import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderWorkload, periodLabel, reconcileWl, wlFocusAfter, addDefaultDate, otherTasks, otherInit, openWlMtg } from "../plugins/project-lens/src/ui/views/workload.js";
import { renderProjects } from "../plugins/project-lens/src/ui/views/project.js";
import { renderGantt } from "../plugins/project-lens/src/ui/views/gantt.js";
import { periodRange } from "../plugins/project-lens/src/core/workload.js";
import { projectHours } from "../plugins/project-lens/src/core/workload.js";
import { setMeetingActual, clearMeetingActual } from "../plugins/project-lens/src/core/schedule.js";

const D = "2026-10-20";
const sess = (id, date, start, end, kind = "actual") => ({ id, date, start, end, kind });
const task = (id, projectId, sessions = []) => ({ id, projectId, title: id, due: "2026-12-31", status: "To Do", sessions });
const mtg = (id, date, start, end, extra = {}) => ({ id, date, start, end, title: id, source: "manual", skip: false, externalId: null, ...extra });
const proj = (id, name) => ({ id, name, status: "進行中", start: "2026-09-01", due: "2026-12-31", milestones: [] });
const mk = () => ({
  version: 1, settings: {}, projects: [proj("AA", "拠点A"), proj("AB", "拠点B")],
  tasks: [task("AA-0001", "AA", [sess("S1", D, "09:00", "10:30"), sess("S9", D, "16:00", "17:00", "planned")]), task("AB-0001", "AB", [sess("S2", D, "13:00", "14:00")])],
  events: [mtg("m1", D, "10:30", "11:30", { projectId: "AA", confirmed: true }), mtg("m2", D, "14:00", "14:30", { confirmed: true }), mtg("m3", D, "15:00", "16:00", { projectId: "AB" })],
  changeLog: [],
});
const NOW = { date: D, time: "17:30" };
const wl = (d, o = {}) => renderWorkload(d, D, { period: "week", date: D, now: NOW, ...o });

test("renderWorkload: プロジェクトごとのタスク・会議・合計の時間が出る（手計算した値と一致）", () => {
  const html = wl(mk());
  assert.match(html, /拠点A[\s\S]*?1\.5h[\s\S]*?1\.0h[\s\S]*?2\.5h/);
  assert.match(html, /拠点B[\s\S]*?1\.0h[\s\S]*?0\.0h[\s\S]*?1\.0h/);
  assert.match(html, /<tfoot>[\s\S]*?2\.5h[\s\S]*?1\.5h[\s\S]*?4\.0h/, "合計（タスク 1.5+1.0、会議 1.0+0.5）");
  assert.ok(html.includes("10/19〜10/25 の週"));
});

test("renderWorkload: 未設定の会議の行、未確認の注記は該当するときだけ出る", () => {
  const html = wl(mk());
  assert.ok(html.includes("プロジェクト未設定") && /プロジェクト未設定[\s\S]*?0\.5h/.test(html));
  assert.ok(html.includes("未確認 2件（作業枠 1・会議 1）") && html.includes("まだ含まれていません"));
  const d = mk();
  d.events = d.events.filter((e) => e.id !== "m2" && e.id !== "m3");
  d.tasks[0].sessions = d.tasks[0].sessions.filter((s) => s.kind === "actual");
  const clean = wl(d);
  assert.ok(!clean.includes("プロジェクト未設定") && !clean.includes("まだ含まれていません"));
});

test("renderWorkload: プロジェクトなしのタスクの実績は「プロジェクト未設定」の行のタスク列に出る", () => {
  const d = mk();
  d.events = [];
  d.tasks.push(task("ZZ-0001", null, [sess("S7", D, "16:30", "17:00")]));
  const html = wl(d);
  assert.match(html, /<td>プロジェクト未設定<\/td><td class="num mono">0\.5h<\/td>/);
  assert.ok(!html.includes("プロジェクト未設定の会議"));
});

test("renderWorkload: 週と月で期間の見出しと対象が変わる。空データで例外にならない", () => {
  const d = mk();
  d.tasks[0].sessions.push(sess("S3", "2026-10-05", "09:00", "10:00"));
  const month = wl(d, { period: "month" });
  assert.ok(month.includes("2026年10月") && month.includes("今月") && wl(d).includes("今週"));
  assert.match(month, /拠点A[\s\S]*?2\.5h[\s\S]*?1\.0h[\s\S]*?3\.5h/, "月全体なら 10/5 の1時間も入る");
  assert.match(wl(d), /拠点A[\s\S]*?1\.5h/, "週には入らない");
  const empty = { version: 1, settings: {}, projects: [], tasks: [], events: [], changeLog: [] };
  const html = wl(empty);
  assert.ok(html.includes("0.0h") && html.includes("プロジェクトがありません"));
});

test("renderWorkload: 内訳の横棒は合計に比例し、操作用の属性がある。名前はエスケープされる", () => {
  const d = mk(); d.projects[0].name = "<img src=x onerror=1>";
  const html = wl(d);
  assert.ok(!html.includes("<img src=x") && html.includes("&lt;img src=x"));
  assert.ok(html.includes('data-wnav="-1"') && html.includes('data-wnav="1"') && html.includes("data-wtoday"));
  assert.ok(html.includes('data-wperiod="week" aria-pressed="true"') && html.includes('data-wperiod="month" aria-pressed="false"') && html.includes('data-wperiod="day" aria-pressed="false"'));
  assert.ok(html.indexOf('data-wperiod="day"') < html.indexOf('data-wperiod="week"') && html.indexOf('data-wperiod="week"') < html.indexOf('data-wperiod="month"'), "日・週・月の順");
  assert.match(html, /class="wl-bar" style="width:100(\.0+)?%/, "最大の行は 100%");
});

test("プロジェクトの見出しが『稼働 …（タスク …・会議 …）』になる（リストとガント）", () => {
  const d = JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
  d.events.find((e) => e.id === "m2").confirmed = true; // A に付いた会議 1h を確認済みにする
  const h = projectHours(d, "AA");
  const want = `稼働 ${(h.task + h.meeting).toFixed(1)}h（タスク ${h.task.toFixed(1)}h・会議 ${h.meeting.toFixed(1)}h）`;
  assert.ok(h.meeting >= 1, "前提: 会議の時間が入っている");
  assert.ok(renderProjects(d, D, { filter: "AA", view: "list" }).includes(want), "リスト");
  assert.ok(renderGantt(d, ["AA"], D, {}).includes(want), "ガント");
});

import { shiftWorkloadDate } from "../plugins/project-lens/src/ui/views/workload.js";

test("renderWorkload(day): その日だけを集計し、見出しは 2026/10/20(火)、今日へのボタンは「今日」", () => {
  const d = mk();
  d.tasks[0].sessions.push(sess("S3", "2026-10-21", "09:00", "11:00"));
  const html = wl(d, { period: "day" });
  assert.ok(html.includes("2026/10/20(火)") && html.includes(">今日</button>") && html.includes('data-wperiod="day" aria-pressed="true"'));
  assert.match(html, /拠点A[\s\S]*?1\.5h[\s\S]*?1\.0h[\s\S]*?2\.5h/, "10/21 の 2 時間は入らない");
  assert.match(wl(d, { period: "day", date: "2026-10-21" }), /拠点A[\s\S]*?2\.0h[\s\S]*?0\.0h[\s\S]*?2\.0h/);
});

test("shiftWorkloadDate: 日は1日、週は7日、月は1か月（年またぎ・月末の日付でもずれない）", () => {
  assert.equal(shiftWorkloadDate("day", "2026-12-31", 1), "2027-01-01");
  assert.equal(shiftWorkloadDate("day", "2026-10-20", -1), "2026-10-19");
  assert.equal(shiftWorkloadDate("week", "2026-10-20", 1), "2026-10-27");
  assert.equal(shiftWorkloadDate("week", "2026-10-20", -1), "2026-10-13");
  assert.equal(shiftWorkloadDate("month", "2026-12-31", 1), "2027-01-01");
  assert.equal(shiftWorkloadDate("month", "2026-01-31", -1), "2025-12-01");
  assert.equal(shiftWorkloadDate("month", "2026-03-31", 1), "2026-04-01");
});

test("renderWorkload: 末尾はタスクの表。期間を渡さないとき（日・今日）も出る。見返し・気づきは出ない", () => {
  const html = wl(mk());
  assert.ok(html.endsWith("</section>") && html.indexOf("<h2>タスク</h2>") > html.indexOf("<tfoot>"));
  for (const s of ["週の見返し", "data-tdnote", "気づき"]) assert.ok(!html.includes(s), s);
  assert.ok(renderWorkload(mk(), D, { now: NOW }).includes("<h2>タスク</h2>"), "期間・日を省略（日・今日）");
  const empty = { version: 1, settings: {}, projects: [], tasks: [], events: [], changeLog: [] };
  assert.ok(wl(empty).includes("この期間のタスクはありません。"), "空データ");
});

test("renderWorkload: 時間の数字（タスク・会議・合計）は、完了・進捗の列を足しても変わらない", () => {
  const html = wl(mk());
  assert.match(html, /<th>プロジェクト<\/th><th class="num">タスク<\/th><th class="num">会議<\/th><th class="num">合計<\/th><th>内訳<\/th><th class="num">完了<\/th><th title="下の「タスク」の表のタスクだけで数えます">10\/19〜10\/25の消化率<\/th>/);
  assert.match(html, /拠点A<\/td><td class="num mono">1\.5h<\/td><td class="num mono">1\.0h<\/td><td class="num mono"><b>2\.5h<\/b>/);
});

test("renderWorkload: 期間を渡さないときは日（今日）。app.js の初期値も日", () => {
  const html = renderWorkload(mk(), D, { now: NOW });
  assert.ok(html.includes('data-wperiod="day" aria-pressed="true"') && html.includes("2026/10/20(火)"));
  const app = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  assert.match(app, /wperiod: "day", wdate: clock\(\)\.date/);
});

test("periodLabel: 日は 12/9、週は 12/7〜12/13（年をまたぐ週は 12/28〜1/3）、月は 12月。列名は「〜の消化率」", () => {
  const lab = (period, date) => periodLabel(period, periodRange(period, date));
  assert.equal(lab("day", "2026-12-09"), "12/9");
  assert.equal(lab("week", "2026-12-09"), "12/7〜12/13");
  assert.equal(lab("week", "2026-12-29"), "12/28〜1/3");
  assert.equal(lab("month", "2026-12-09"), "12月");
  for (const [period, date, s] of [["day", "2026-12-09", "12/9"], ["week", "2026-12-09", "12/7〜12/13"], ["week", "2026-12-29", "12/28〜1/3"], ["month", "2026-12-09", "12月"]]) {
    const html = wl(mk(), { period, date });
    assert.ok(html.includes(`<th title="下の「タスク」の表のタスクだけで数えます">${s}の消化率</th>`), s);
  }
  assert.ok(!wl(mk()).includes("期間の消化率"));
});

test("renderWorkload: 消化率の列に棒と％の数字。「タスク」の表にチェックと進捗率（進捗の列名はない）。合計・未設定の行も同じ数え方", () => {
  const d = mk();
  const t = (id, status, checklist, pid = "AA") => ({ ...task(id, pid, [sess("S" + id, D, "09:00", "09:30")]), status, ...(checklist ? { checklist } : {}) });
  const ck = (...v) => v.map((done, i) => ({ id: "c" + i, text: "x" + i, done }));
  d.tasks = [t("AA-0001", "To Do", ck(true, true, false, false)), t("AA-0002", "Done"), t("AA-0003", "To Do"), t("AA-0004", "To Do", null, null)];
  const html = wl(d);
  const tr = (s) => html.split("<tr").find((x) => x.includes(s)) ?? "";
  assert.ok(tr("拠点A").includes("1 / 3 件") && tr("拠点A").includes("33%") && tr("拠点A").includes('class="wl-prog"'), tr("拠点A"));
  assert.ok(tr("プロジェクト未設定").includes("0 / 1 件") && tr("プロジェクト未設定").includes("0%"));
  const foot = html.slice(html.indexOf("<tfoot>"));
  assert.ok(foot.includes("1 / 4 件") && foot.includes("25%"), foot);
  const tbl = html.slice(html.indexOf("<h2>タスク</h2>"));
  assert.ok(tbl.includes('<th class="num">チェック</th><th class="num">進捗率</th>') && !tbl.includes("<th class=\"num\">進捗</th>"));
  const r1 = tbl.split("<tr").find((x) => x.includes("AA-0001")), r2 = tbl.split("<tr").find((x) => x.includes("AA-0002")), r3 = tbl.split("<tr").find((x) => x.includes("AA-0003"));
  assert.ok(r1.includes("2 / 4") && r1.includes("50%"), r1);
  assert.ok(r2.includes("—") && r2.includes("100%"), r2);
  assert.ok(r3.includes("—") && r3.includes("0%"), r3);
});

test("renderWorkload: 「タスク」の表の各行に ▸ と「編集」のボタンがあり、開いたタスクの下に期間の実績が昇順で出る（見るだけ）", () => {
  const d = mk();
  d.tasks[0].sessions.push(sess("S3", D, "08:00", "08:30"), { id: "S4", date: D, start: "12:00", end: "13:00", kind: "planned", actual: { date: D, start: "11:00", end: "11:20" } });
  const closed = wl(d);
  assert.match(closed, /<button[^>]*data-wlopen="AA-0001"[^>]*aria-expanded="false"/);
  assert.match(closed, /<button[^>]*data-wledit="AA-0001"[^>]*aria-pressed="false"/);
  assert.ok(!closed.includes("wl-acts"), "閉じているときは一覧がない");
  const html = wl(d, { wl: { open: ["AA-0001"], edit: null } });
  assert.match(html, /data-wlopen="AA-0001"[^>]*aria-expanded="true"/);
  const list = html.match(/<tr class="wl-acts">[\s\S]*?<\/tr>/)[0];
  const at = ["10/20 08:00〜08:30 30 分", "10/20 09:00〜10:30 90 分", "10/20 11:00〜11:20 20 分"].map((s) => list.indexOf(s));
  assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], list);
  assert.ok(!list.includes("<button"), "［直す］などのボタンはない");
});

test("renderWorkload: 実績が 0 件のタスクを開くと「この期間の実績はありません」。開いていないタスクの ID が残っても壊れない", () => {
  const d = mk();
  d.tasks[0].sessions = [sess("S7", "2026-10-21", "09:00", "10:00", "planned")];
  const html = wl(d, { wl: { open: ["AA-0001", "ZZ-9999"] } });
  assert.match(html, /<tr class="wl-acts">[\s\S]*?この期間の実績はありません/);
});

test("renderWorkload: Done・作業中・完了したプロジェクトのタスクでも ▸ は押せる", () => {
  const d = mk();
  d.tasks[0].status = "Done"; d.tasks[1].status = "In Progress"; d.projects[1].status = "完了";
  const html = wl(d);
  for (const id of ["AA-0001", "AB-0001"]) assert.match(html, new RegExp(`<button(?![^>]*disabled)[^>]*data-wlopen="${id}"`));
});

test("renderWorkload: 「編集」の aria-pressed は opts.wl.edit が、そのタスクのときだけ true", () => {
  const html = wl(mk(), { wl: { open: [], edit: { kind: "task", taskId: "AA-0001" } } });
  assert.match(html, /data-wledit="AA-0001"[^>]*aria-pressed="true"/);
  assert.match(html, /data-wledit="AB-0001"[^>]*aria-pressed="false"/);
});

// ---- タスクの行の編集（直す・外す・足す）と整合の取り直し ----
const EDIT = { kind: "task", taskId: "AA-0001" };
const wlst = (o = {}) => ({ open: [], edit: null, fix: null, add: null, other: null, mtg: null, ...o });
const tasksTbl = (html) => html.slice(html.indexOf("<h2>タスク</h2>"));

test("renderWorkload: 編集の状態の行に［直す］［外す］と［＋実績を足す］が出る。「編集」をもう一度押す（edit: null）と、一覧は見るだけで残る", () => {
  const html = tasksTbl(wl(mk(), { wl: wlst({ open: ["AA-0001"], edit: EDIT }) }));
  assert.match(html, /<button[^>]*data-wlfix="S1"/);
  assert.match(html, /<button[^>]*data-wlremove="S1"/);
  assert.match(html, /<button[^>]*data-wladd="AA-0001"/);
  assert.match(html, /data-wledit="AA-0001"[^>]*aria-pressed="true"/);
  const off = tasksTbl(wl(mk(), { wl: wlst({ open: ["AA-0001"], edit: null }) }));
  assert.ok(off.includes("wl-acts") && off.includes("09:00〜10:30") && !/data-wlfix|data-wlremove|data-wladd/.test(off));
});

test("renderWorkload: 実績が 0 件のタスクの編集の状態は、「この期間の実績はありません」と［＋実績を足す］だけ", () => {
  const d = mk();
  d.tasks[0].sessions = [sess("S7", "2026-10-21", "09:00", "10:00", "planned")];
  const html = wl(d, { wl: wlst({ open: ["AA-0001"], edit: EDIT }) });
  assert.match(html, /この期間の実績はありません/);
  assert.match(html, /data-wladd="AA-0001"/);
  assert.ok(!/data-wlfix=|data-wlremove=/.test(html));
});

test("renderWorkload: ［直す］を押した行は入力欄（wf の欄・data-wlfixsave・data-wlfixcancel）に変わる。スケジュールの属性は使わない", () => {
  const html = tasksTbl(wl(mk(), { wl: wlst({ open: ["AA-0001"], edit: EDIT, fix: "S1" }) }));
  assert.match(html, /<button[^>]*data-wlfixsave="S1"/);
  assert.match(html, /<button[^>]*data-wlfixcancel/);
  assert.match(html, /<button[^>]*data-wlremove="S1"/, "入力欄にも「実績を外す」");
  assert.match(html, /data-wf="date"[^>]*value="2026-10-20"/);
  assert.match(html, /data-wf="start"[^>]*value="09:00"/);
  assert.match(html, /data-wf="end"[^>]*value="10:30"/);
  assert.ok(!/data-af=|data-actfix|data-actremove|data-mtgfix|data-mtgclear/.test(html));
});

test("renderWorkload: ［＋実績を足す］を押すと、日付が入って開始・終了は空の入力欄（data-wladdsave・data-wladdcancel）が出る", () => {
  const html = tasksTbl(wl(mk(), { wl: wlst({ open: ["AA-0001"], edit: EDIT, add: { taskId: "AA-0001", date: "2026-10-20" } }) }));
  assert.match(html, /<button[^>]*data-wladdsave="AA-0001"/);
  assert.match(html, /<button[^>]*data-wladdcancel/);
  assert.match(html, /data-wf="date"[^>]*value="2026-10-20"/);
  assert.match(html, /data-wf="start"[^>]*value=""/);
  assert.match(html, /data-wf="end"[^>]*value=""/);
  assert.ok(!/data-wladd="AA-0001"/.test(html), "足す入力欄が開いている間は、［＋実績を足す］のボタンは出さない");
});

test("renderWorkload: 作業中のタスクの「編集」と［＋実績を足す］は disabled で、title が理由。▸ は押せる", () => {
  const d = mk();
  d.running = { kind: "task", taskId: "AA-0001", date: D, start: "17:00" };
  const html = tasksTbl(wl(d, { wl: wlst({ open: ["AA-0001"], edit: EDIT }) }));
  const why = 'title="作業中です。終了してから直してください"';
  assert.match(html, new RegExp(`<button[^>]*data-wledit="AA-0001"[^>]*disabled[^>]*${why}|<button[^>]*data-wledit="AA-0001"[^>]*${why}[^>]*disabled`));
  assert.match(html, new RegExp(`<button[^>]*data-wladd="AA-0001"[^>]*disabled[^>]*${why}|<button[^>]*data-wladd="AA-0001"[^>]*${why}[^>]*disabled`));
  assert.match(html, /<button(?![^>]*disabled)[^>]*data-wlopen="AA-0001"/);
  assert.match(html, /<button(?![^>]*disabled)[^>]*data-wledit="AB-0001"/, "作業中でないタスクは押せる");
});

test("addDefaultDate: 日は選んだ日。週・月は、今日が期間内なら今日、期間が過去なら期間の最終日、期間が未来なら空", () => {
  const T = "2026-10-20";
  assert.equal(addDefaultDate("day", periodRange("day", "2026-10-05"), T), "2026-10-05");
  assert.equal(addDefaultDate("day", periodRange("day", "2026-12-05"), T), "2026-12-05");
  assert.equal(addDefaultDate("week", periodRange("week", T), T), T);
  assert.equal(addDefaultDate("month", periodRange("month", "2026-10-03"), T), T);
  assert.equal(addDefaultDate("week", periodRange("week", "2026-10-07"), T), "2026-10-11");
  assert.equal(addDefaultDate("month", periodRange("month", "2026-09-10"), T), "2026-09-30");
  assert.equal(addDefaultDate("week", periodRange("week", "2026-11-03"), T), "");
  assert.equal(addDefaultDate("month", periodRange("month", "2026-11-03"), T), "");
});

test("reconcileWl: 外して（保存で期間外へ直して）タスクが表から消えたとき、open・edit から黙って外れる（own: true なら dropped: false）。読み直しなら dropped: true", () => {
  const range = periodRange("week", D), AB = { kind: "task", taskId: "AB-0001" };
  const d = mk();
  d.tasks[1].sessions = []; // AB-0001（期限は期間の外）は、実績を外すと表から消える
  const own = reconcileWl(d, wlst({ open: ["AB-0001", "AA-0001"], edit: AB, fix: "S2" }), range, { own: true, today: D });
  assert.deepEqual([own.wl.open, own.wl.edit, own.wl.fix, own.dropped], [["AA-0001"], null, null, false]);
  const d2 = mk();
  d2.tasks[1].sessions = [sess("S2", "2026-11-30", "13:00", "14:00")]; // 保存で日付を期間外へ直した
  const saved = reconcileWl(d2, wlst({ open: ["AB-0001"], edit: AB, fix: "S2" }), range, { own: true, today: D });
  assert.deepEqual([saved.wl.open, saved.wl.edit, saved.wl.fix, saved.dropped], [[], null, null, false]);
  const reread = reconcileWl(d, wlst({ open: ["AB-0001"], edit: AB }), range, { today: D });
  assert.deepEqual([reread.wl.open, reread.wl.edit, reread.dropped], [[], null, true]);
});

test("reconcileWl: 読み直しで、直している実績・足す対象が見つからなくなったら null にして dropped: true。見つかるうちはそのまま", () => {
  const range = periodRange("week", D), d = mk();
  const keep = reconcileWl(d, wlst({ open: ["AA-0001"], edit: EDIT, fix: "S1" }), range, { today: D });
  assert.deepEqual([keep.wl.edit, keep.wl.fix, keep.dropped], [EDIT, "S1", false]);
  const gone = reconcileWl(d, wlst({ open: ["AA-0001"], edit: EDIT, fix: "S404" }), range, { today: D });
  assert.deepEqual([gone.wl.edit, gone.wl.fix, gone.wl.open, gone.dropped], [EDIT, null, ["AA-0001"], true], "編集の状態は残し、直す欄だけ閉じる");
  const add = reconcileWl(d, wlst({ open: ["AA-0001"], edit: EDIT, add: { taskId: "AA-0001", date: D } }), range, { today: D });
  assert.deepEqual([add.wl.add, add.dropped], [{ taskId: "AA-0001", date: D }, false]);
  const noTask = reconcileWl(d, wlst({ open: [], edit: EDIT, add: { taskId: "ZZ-9", date: D } }), range, { today: D });
  assert.deepEqual([noTask.wl.add, noTask.dropped], [null, true]);
});

test("reconcileWl: 開いているだけ（見るだけ）の一覧が表から消えても、知らせない。会議・ほかのタスクの状態は触らない", () => {
  const range = periodRange("week", D);
  const r = reconcileWl(mk(), wlst({ open: ["ZZ-9999"], other: { projectId: "AA", taskId: "AA-0001", date: D }, mtg: { id: "m1" } }), range, { today: D });
  assert.deepEqual([r.wl.open, r.dropped, r.wl.other.taskId, r.wl.mtg.id], [[], false, "AA-0001", "m1"]);
});

const optsOf = (html, attr) => [...(html.match(new RegExp(`<select[^>]*${attr}[^>]*>([^]*?)</select>`))?.[1] ?? "").matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);

test("renderWorkload: 表の下に［＋ ほかのタスクの実績を足す］。プロジェクトが 0 件でも出て、選べるのは「プロジェクトなし」のタスクだけ", () => {
  assert.match(wl(mk()), /<button[^>]*data-wlother>＋ ほかのタスクの実績を足す/);
  const d = mk(); d.projects = []; d.tasks = [task("ZZ-0001", null)];
  assert.match(wl(d), /<button[^>]*data-wlother>＋ ほかのタスクの実績を足す/);
  const o = otherInit(d, "week", periodRange("week", D), D);
  assert.deepEqual([o.projectId, o.taskId], ["", "ZZ-0001"]);
  const html = wl(d, { wl: wlst({ other: o }) });
  assert.deepEqual(optsOf(html, "data-wlotherproj"), [""]);
  assert.deepEqual(optsOf(html, "data-wlothertask"), ["ZZ-0001"]);
});

test("renderWorkload: ほかのタスクの入力欄 — プロジェクトに完了したものが出る。タスクは、Done が出て、作業中が出ない。プロジェクトを変えるとそのプロジェクトのタスクだけ", () => {
  const d = mk();
  d.projects[1].status = "完了";
  d.tasks.push({ ...task("AA-0002", "AA"), status: "Done" }, task("AA-0003", "AA"));
  d.running = { kind: "task", taskId: "AA-0003", date: D, start: "17:00" };
  const o = { projectId: "AA", taskId: "AA-0001", date: D };
  const html = wl(d, { wl: wlst({ other: o }) });
  assert.deepEqual(optsOf(html, "data-wlotherproj"), ["", "AA", "AB"], "プロジェクトなしが先頭。完了した AB も出る");
  assert.deepEqual(optsOf(html, "data-wlothertask"), ["AA-0001", "AA-0002"], "Done は出る。作業中の AA-0003 は出ない");
  assert.match(html, /<option value="AA-0002">AA-0002（Done）/);
  assert.deepEqual(optsOf(wl(d, { wl: wlst({ other: { ...o, projectId: "AB", taskId: "AB-0001" } }) }), "data-wlothertask"), ["AB-0001"]);
  assert.match(html, /<button[^>]*data-wlothersave/);
  assert.match(html, /<button[^>]*data-wlothercancel/);
  assert.ok(!html.includes("data-wlother>"), "開いている間は［＋ ほかのタスクの実績を足す］を出さない");
  assert.ok(!/data-act|data-mtg|data-af/.test(html.slice(html.indexOf('aria-label="ほかのタスクの実績を足す"'))), "スケジュールの属性は使わない");
});

test("renderWorkload: ほかのタスクの入力欄の日付と時刻は、状態の値が入る（選び直しで残る）", () => {
  const html = wl(mk(), { wl: wlst({ other: { projectId: "AA", taskId: "AA-0001", date: "2026-10-21", start: "09:00", end: "09:30" } }) });
  assert.match(html, /data-wf="date"[^>]*value="2026-10-21"/);
  assert.match(html, /data-wf="start"[^>]*value="09:00"/);
  assert.match(html, /data-wf="end"[^>]*value="09:30"/);
});

test("otherInit: 最初のプロジェクトとそのタスク、日付は addDefaultDate と同じ規則。プロジェクトが無ければ「プロジェクトなし」（空文字）から始める", () => {
  const d = mk(), T = D;
  assert.deepEqual(otherInit(d, "week", periodRange("week", T), T), { projectId: "AA", taskId: "AA-0001", date: T });
  assert.equal(otherInit(d, "day", periodRange("day", "2026-10-05"), T).date, "2026-10-05");
  assert.equal(otherInit(d, "week", periodRange("week", "2026-11-03"), T).date, "");
  d.projects = []; assert.equal(otherInit(d, "week", periodRange("week", T), T).projectId, "");
  assert.deepEqual(otherTasks(mk(), "ZZ"), []);
});

test("reconcileWl: ほかのタスクの入力欄は、プロジェクト・タスクが読み直しで使えなくなったら null にして dropped: true（own なら知らせない）。使えるうちはそのまま", () => {
  const range = periodRange("week", D), o = { projectId: "AB", taskId: "AB-0001", date: D };
  const keep = reconcileWl(mk(), wlst({ other: o }), range, { today: D });
  assert.deepEqual([keep.wl.other, keep.dropped], [o, false]);
  const noTask = mk(); noTask.tasks = noTask.tasks.filter((t) => t.id !== "AB-0001");
  const a = reconcileWl(noTask, wlst({ other: o }), range, { today: D });
  assert.deepEqual([a.wl.other, a.dropped], [null, true]);
  const noProj = mk(); noProj.projects = noProj.projects.filter((p) => p.id !== "AB");
  assert.deepEqual([reconcileWl(noProj, wlst({ other: { ...o, taskId: "" } }), range, { today: D }).wl.other, reconcileWl(noProj, wlst({ other: o }), range, { own: true, today: D }).dropped], [null, false]);
  const running = mk(); running.running = { kind: "task", taskId: "AB-0001", date: D, start: "17:00" };
  assert.equal(reconcileWl(running, wlst({ other: o }), range, { today: D }).wl.other, null, "選んだタスクが作業中になった");
  const empty = reconcileWl(mk(), wlst({ other: { projectId: "AB", taskId: "", date: D } }), range, { today: D });
  assert.deepEqual([empty.wl.other.taskId, empty.dropped], ["", false], "足せるタスクが無い（taskId 空）状態は、プロジェクトがあるうち保つ");
});

const mtgTbl = (html) => html.slice(html.indexOf("<h2>会議</h2>"));
const mtgData = () => {
  const d = mk();
  d.events.push(mtg("m4", D, "08:00", "09:00", { confirmed: true, actual: { start: "08:15", end: "08:45" } }), mtg("m5", "2026-10-19", "09:00", "09:30", { confirmed: true }), mtg("m6", D, "12:00", "13:00", { confirmed: true, skip: true }));
  return d;
};

test("renderWorkload: 「会議」の表は、確認済みで参加する会議だけを、日付・実績の開始の昇順で出す。未確認・参加しないは出ない", () => {
  const html = mtgTbl(wl(mtgData()));
  const ids = [...html.matchAll(/data-wlmtg="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["m5", "m4", "m1", "m2"], "10/19 → 10/20 の 08:15（実績）→ 10:30 → 14:00");
  assert.ok(!ids.includes("m3") && !ids.includes("m6"));
  assert.match(html, /<th>日付<\/th><th>会議<\/th><th>プロジェクト<\/th><th>開始〜終了<\/th><th class="num">時間<\/th>/);
  assert.match(html, /<td class="mono">08:15〜08:45<\/td><td class="num mono">30 分<\/td>/, "実績の時間で出す");
  assert.match(html, /拠点A/);
  assert.match(html, /プロジェクト未設定/, "プロジェクトの無い会議");
});

test("renderWorkload: 期間に出す会議が 0 件のとき、「会議」の表（見出しも）が出ない", () => {
  const d = mk(); d.events = d.events.filter((e) => e.id === "m3");
  assert.ok(!wl(d).includes("<h2>会議</h2>") && !wl(d).includes("data-wlmtg"));
  assert.ok(!wl(mk(), { period: "day", date: "2026-12-01" }).includes("data-wlmtg"), "期間外");
});

test("renderWorkload: 会議の「編集」を押すと、その行の下に、開始・長さ・終了（wf）と保存・実績を消す・キャンセルの入力欄が出る。日付は固定", () => {
  const html = mtgTbl(wl(mk(), { wl: wlst({ mtg: { id: "m1" } }) }));
  assert.match(html, /<button[^>]*data-wlmtg="m1"[^>]*aria-pressed="true"/);
  assert.match(html, /<button[^>]*data-wlmtg="m2"[^>]*aria-pressed="false"/);
  assert.match(html, /<button[^>]*data-wlmtgsave="m1"/);
  assert.match(html, /<button[^>]*data-wlmtgclear="m1"/);
  assert.match(html, /<button[^>]*data-wlmtgcancel/);
  assert.match(html, /data-wf="start"[^>]*value="10:30"/);
  assert.match(html, /data-wf="end"[^>]*value="11:30"/);
  assert.ok(!/data-wf="date"/.test(html), "日付の入力欄はない（会議の日で固定）");
  assert.equal((html.match(/data-wlmtgsave=/g) ?? []).length, 1, "入力欄は 1 つだけ");
  assert.ok(!/data-af=|data-mtgfixsave|data-mtgclear|data-actfix/.test(html), "スケジュールの属性は使わない");
  assert.ok(!mtgTbl(wl(mk())).includes("data-wlmtgsave"), "編集の状態でなければ入力欄は出ない");
});

test("renderWorkload: 実績のある会議の入力欄には、実績の時間が入る", () => {
  const html = mtgTbl(wl(mtgData(), { wl: wlst({ mtg: { id: "m4" } }) }));
  assert.match(html, /data-wf="start"[^>]*value="08:15"/);
  assert.match(html, /data-wf="end"[^>]*value="08:45"/);
});

test("会議の実績の保存・消すのあと、集計の合計と「会議」の表が同じ描画で更新される", () => {
  const d = mk();
  const saved = setMeetingActual(d, "m1", { start: "10:30", end: "12:30" }, NOW); // 1.0h → 2.0h
  const html = wl(saved);
  assert.match(html, /<tfoot><tr><td>合計<\/td><td class="num mono">2\.5h<\/td><td class="num mono">2\.5h<\/td><td class="num mono">5\.0h<\/td>/);
  assert.match(mtgTbl(html), /<td class="mono">10:30〜12:30<\/td><td class="num mono">120 分<\/td>/);
  const cleared = clearMeetingActual(saved, "m1"); // 確認済みでなくなり、表と合計から外れる
  const html2 = wl(cleared);
  assert.ok(!mtgTbl(html2).includes('data-wlmtg="m1"'));
  assert.match(html2, /<tfoot><tr><td>合計<\/td><td class="num mono">2\.5h<\/td><td class="num mono">0\.5h<\/td>/);
});

test("openWlMtg: 会議の編集を開くと、edit・fix・add・other を捨てて mtg だけにする（open は残す）。同じ会議をもう一度で閉じる", () => {
  const w = wlst({ open: ["AA-0001"], edit: EDIT, fix: "S1", add: { taskId: "AA-0001", date: D }, other: { projectId: "AA", taskId: "", date: D } });
  const a = openWlMtg(w, "m1");
  assert.deepEqual([a.open, a.edit, a.fix, a.add, a.other, a.mtg], [["AA-0001"], null, null, null, null, { id: "m1" }]);
  assert.equal(openWlMtg(a, "m1").mtg, null);
  assert.deepEqual(openWlMtg(a, "m2").mtg, { id: "m2" }, "別の会議なら切り替える");
});

test("reconcileWl: 会議の入力欄は、会議が消えた・期間から外れた・確認済みでなくなった・参加しなくなったとき null にして dropped: true（own なら知らせない）。表に出るうちはそのまま", () => {
  const range = periodRange("week", D), m = { id: "m1" };
  const keep = reconcileWl(mk(), wlst({ mtg: m }), range, { today: D });
  assert.deepEqual([keep.wl.mtg, keep.dropped], [m, false]);
  const cases = {
    消えた: (d) => { d.events = d.events.filter((e) => e.id !== "m1"); },
    期間外: (d) => { d.events.find((e) => e.id === "m1").date = "2026-12-01"; },
    未確認: (d) => { d.events.find((e) => e.id === "m1").confirmed = false; },
    参加しない: (d) => { d.events.find((e) => e.id === "m1").skip = true; },
  };
  for (const [name, f] of Object.entries(cases)) {
    const d = mk(); f(d);
    const r = reconcileWl(d, wlst({ mtg: m }), range, { today: D }), own = reconcileWl(d, wlst({ mtg: m }), range, { own: true, today: D });
    assert.deepEqual([r.wl.mtg, r.dropped, own.wl.mtg, own.dropped], [null, true, null, false], name);
  }
});

test("otherTasks・otherInit・renderWorkload: プロジェクトなし（value は空）は選択肢の先頭。そのタスクは projectId が空のものだけ", () => {
  const d = mk();
  d.tasks.push({ ...task("ZZ-0001", null), title: "ZZ-0001" }, task("ZZ-0002", undefined));
  assert.deepEqual(otherTasks(d, "").map((t) => t.id), ["ZZ-0001", "ZZ-0002"]);
  assert.ok(!otherTasks(d, "AA").some((t) => t.id.startsWith("ZZ")));
  const html = wl(d, { wl: wlst({ other: { projectId: "", taskId: "ZZ-0001", date: D } }) });
  assert.deepEqual(optsOf(html, "data-wlotherproj"), ["", "AA", "AB"]);
  assert.match(html, /<option value="" selected>プロジェクトなし/);
  assert.deepEqual(optsOf(html, "data-wlothertask"), ["ZZ-0001", "ZZ-0002"]);
});

test("reconcileWl: ほかのタスクの projectId が空（プロジェクトなし）でも、タスクがあるうちは保つ。無ければ null", () => {
  const range = periodRange("week", D), o = { projectId: "", taskId: "ZZ-0001", date: D };
  const d = mk(); d.tasks.push(task("ZZ-0001", null));
  const keep = reconcileWl(d, wlst({ other: o }), range, { today: D });
  assert.deepEqual([keep.wl.other, keep.dropped], [o, false]);
  const empty = reconcileWl(mk(), wlst({ other: { ...o, taskId: "" } }), range, { today: D });
  assert.deepEqual([empty.wl.other.taskId, empty.dropped], ["", false]);
  assert.equal(reconcileWl(mk(), wlst({ other: o }), range, { today: D }).wl.other, null);
});

test("reconcileWl: 編集中のタスクが作業中になったら、edit・fix・add を閉じて dropped: true（own なら知らせない）。open は残す", () => {
  const range = periodRange("week", D), d = mk();
  d.running = { kind: "task", taskId: "AA-0001", date: D, start: "17:00" };
  const w = wlst({ open: ["AA-0001"], edit: EDIT, fix: "S1", add: { taskId: "AA-0001", date: D } });
  const r = reconcileWl(d, w, range, { today: D });
  assert.deepEqual([r.wl.edit, r.wl.fix, r.wl.add, r.wl.open, r.dropped], [null, null, null, ["AA-0001"], true]);
  assert.equal(reconcileWl(d, w, range, { own: true, today: D }).dropped, false);
  assert.equal(reconcileWl(mk(), w, range, { today: D }).wl.edit, EDIT, "作業中でなければそのまま");
});

test("wlFocusAfter: 会議の実績を消したあと、会議が残れば [data-wlmtg]、残らなければ [data-wlother]", () => {
  const range = periodRange("week", D), d = mtgData();
  assert.equal(wlFocusAfter(d, range), "[data-wlmtg]");
  d.events = d.events.filter((e) => e.id === "m6"); // 残るのは参加しない会議だけ
  assert.equal(wlFocusAfter(d, range), "[data-wlother]");
  d.events = [mtg("m7", D, "08:00", "09:00", { confirmed: true })];
  assert.equal(wlFocusAfter(d, range), "[data-wlmtg]");
  d.events = [];
  assert.equal(wlFocusAfter(d, range), "[data-wlother]");
});

test("wlFocusAfter: タスクの実績を外したあと、そのタスクが表に残れば [data-wledit=\"id\"]、残らなければ [data-wlother]", () => {
  const range = periodRange("week", D), d = mk();
  assert.equal(wlFocusAfter(d, range, { taskId: "AA-0001", today: D }), '[data-wledit="AA-0001"]');
  d.tasks[1].sessions = []; // AB-0001 は実績を外すと表から消える
  assert.equal(wlFocusAfter(d, range, { taskId: "AB-0001", today: D }), "[data-wlother]");
});
