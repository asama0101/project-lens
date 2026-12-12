import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { candidateGroups } from "../plugins/project-lens/src/core/week.js";
import { dueNowItems, elapsedText, msToNextQuarter, tickAction, runThenRearm, confirmOpen, CONFIRM_PROMPT_SEL } from "../plugins/project-lens/src/ui/running.js";
import { belowCount, belowLimit, renderSchedule } from "../plugins/project-lens/src/ui/views/schedule.js";
import { renderSideFull, runBandHtml, dueBandsHtml } from "../plugins/project-lens/src/ui/views/todo.js";

const D = "2026-12-09";
const row = (id, group) => ({ task: { id }, group });
const ids = (rows) => rows.map((r) => r.task.id);

test("candidateGroups: 期限超過 → 今週の期限 → 今週に予定あり の順・0 件の組は出ない", () => {
  const rows = [row("A", "due"), row("B", "overdue"), row("C", "overdue")];
  const g = candidateGroups(rows, new Map());
  assert.deepEqual(g.map((x) => x.key), ["overdue", "due"]);
  assert.deepEqual(g.map((x) => x.label), ["期限超過", "今週の期限"]);
  const all = candidateGroups([row("S", "scheduled"), ...rows], new Map());
  assert.deepEqual(all.map((x) => x.label), ["期限超過", "今週の期限", "今週に予定あり"]);
  assert.deepEqual(candidateGroups([row("D", "done")], new Map()), []);
});

test("candidateGroups: 組の中は rankIndex の昇順。順位に無い行は末尾（渡された順）", () => {
  const rows = [row("X", "overdue"), row("C", "overdue"), row("B", "overdue"), row("A", "overdue"), row("Y", "overdue")];
  const g = candidateGroups(rows, new Map([["A", 0], ["B", 1], ["C", 2]]));
  assert.deepEqual(ids(g[0].rows), ["A", "B", "C", "X", "Y"]);
});

const proj = [{ id: "P", name: "P", status: "進行中" }];
const slot = (id, start, end, extra = {}) => ({ id, kind: "planned", date: D, start, end, ...extra });
const tk = (id, sessions, extra = {}) => ({ id, projectId: "P", title: id, status: "To Do", due: "2026-12-31", sessions, ...extra });
const mt = (id, start, end, extra = {}) => ({ id, title: id, date: D, start, end, ...extra });
const mk = (tasks, events = [], running, projects = proj) => ({ settings: {}, projects, tasks, events, ...(running && { running }) });
const keys = (data, time, date = D) => dueNowItems(data, { date, time }).map((i) => i.key);

test("dueNowItems: 開始時刻から終了時刻の前まで。開始・実績のあるもの・Done・参加しない会議・作業中は入らない", () => {
  const data = mk([tk("T1", [slot("S1", "10:00", "11:00")])], [mt("M1", "10:00", "11:00")]);
  assert.deepEqual(keys(data, "09:59"), []);
  assert.deepEqual(keys(data, "10:00"), ["meeting:M1", "task:S1"]);
  assert.deepEqual(keys(data, "10:59"), ["meeting:M1", "task:S1"]);
  assert.deepEqual(keys(data, "11:00"), []);
  const it = dueNowItems(data, { date: D, time: "10:00" });
  assert.equal(it.find((i) => i.kind === "task").task.id, "T1");
  assert.equal(it.find((i) => i.kind === "task").slot.id, "S1");
  assert.equal(it.find((i) => i.kind === "meeting").meeting.id, "M1");
  const act = mk([tk("T1", [slot("S1", "10:00", "11:00", { actual: { date: D, start: "10:00", end: "10:30" } })])]);
  assert.deepEqual(keys(act, "10:10"), []);
  assert.deepEqual(keys(mk([tk("T1", [slot("S1", "10:00", "11:00")], { status: "Done" })]), "10:10"), []);
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00", { skip: true })]), "10:10"), []);
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00", { confirmed: true })]), "10:10"), []);
  const running = { kind: "task", taskId: "T1", date: D, start: "10:00", slotId: "S1" };
  assert.deepEqual(keys(mk([tk("T1", [slot("S1", "10:00", "11:00")])], [], running), "10:10"), []);
  const mrun = { kind: "meeting", eventId: "M1", date: D, start: "10:00" };
  assert.deepEqual(keys(mk([], [mt("M1", "10:00", "11:00")], mrun), "10:10"), []);
});

test("dueNowItems: 進行中でないプロジェクトのタスクと、別の日に実績のある枠は入らない", () => {
  const off = mk([tk("T1", [slot("S1", "10:00", "11:00")])], [], undefined, [{ id: "P", name: "P", status: "保留" }]);
  assert.deepEqual(keys(off, "10:10"), []);
  const other = mk([tk("T1", [slot("S1", "10:00", "11:00", { actual: { date: "2026-12-08", start: "10:00", end: "10:30" } })])]);
  assert.deepEqual(keys(other, "10:10"), []);
});

test("dueNowItems: 今日以外の日の枠は入らない・並びは開始時刻→key", () => {
  const data = mk(
    [tk("T1", [slot("S2", "10:30", "11:30"), slot("S9", "10:00", "11:00", { date: "2026-12-10" })]), tk("T2", [slot("S1", "10:30", "11:30")])],
    [mt("M1", "10:15", "11:00"), mt("M2", "10:00", "11:00", { date: "2026-12-10" })],
  );
  assert.deepEqual(keys(data, "10:40"), ["meeting:M1", "task:S1", "task:S2"]);
});

test("elapsedText: 同じ日・日またぎ", () => {
  assert.equal(elapsedText({ date: "2026-12-09", start: "13:30" }, { date: "2026-12-09", time: "13:42" }), "00:12");
  assert.equal(elapsedText({ date: "2026-12-09", start: "23:00" }, { date: "2026-12-10", time: "01:15" }), "02:15");
  assert.equal(elapsedText({ date: "2026-12-09", start: "13:30" }, { date: "2026-12-09", time: "13:00" }), "00:00");
});

test("msToNextQuarter: 刻みの手前・ちょうど・直後", () => {
  const MIN = 60000;
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 7, 30, 0)), 7.5 * MIN + 500);
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 15, 0, 0)), 15 * MIN + 500);
  assert.equal(msToNextQuarter(new Date(2026, 11, 9, 10, 15, 0, 1)), 15 * MIN - 1 + 500);
});

test("belowCount: limit 以上の top を数え、最小の top の key を返す・無ければ n 0", () => {
  const items = [{ key: "a", top: 100 }, { key: "b", top: 500 }, { key: "c", top: 300 }, { key: "d", top: 300 }];
  assert.deepEqual(belowCount(items, 300), { n: 3, first: "c" });
  assert.deepEqual(belowCount(items, 501), { n: 0, first: null });
  assert.deepEqual(belowCount([], 0), { n: 0, first: null });
});

// 右の列（候補の組）。見直し 7: 候補が 0 件の日と、期限超過だけが多い日
const sideOf = (tasks, opts = {}) => renderSideFull({ projects: proj, events: [], settings: {}, tasks }, D, { week: "2026-12-07", now: { date: D, time: "13:30" }, day: D, ...opts });

test("右の列: 候補が 0 件の日は、組の見出しが出ない（案内の文だけ）", () => {
  const h = sideOf([]);
  assert.ok(!h.includes("cg-h") && !h.includes("data-cgtoggle") && h.includes("この週のタスクはありません。"), h);
});

test("右の列: 期限超過だけが 36 件の日は、先頭の組が開き、36 件がすべて出る（あと N 件の省略が無い）。ほかの組の見出しは出ない", () => {
  const tasks = Array.from({ length: 36 }, (_, i) => tk(`T${String(i).padStart(2, "0")}`, [], { due: "2026-11-30" }));
  const h = sideOf(tasks);
  assert.equal(h.match(/data-tdrow="T\d\d"/g)?.length, 36);
  assert.equal(h.match(/data-cgtoggle="(overdue|due|scheduled)"/g)?.length, 1);
  assert.ok(h.includes('data-cgtoggle="overdue" aria-expanded="true">期限超過（36 件） ▾'), h.slice(0, 600));
  assert.ok(!/あと \d+ 件|ほか \d+ 件/.test(h));
  assert.ok(!h.includes("latebadge"), "候補のカードに期限超過の札が無い");
});

test("renderSideFull: 作業中の欄（.runside）が無い（作業中でも）", () => {
  const data = mk([tk("T1", [slot("S1", "10:00", "11:00")])], [], { kind: "task", taskId: "T1", date: D, start: "09:00" });
  const h = renderSideFull(data, D, { week: "2026-12-07", now: { date: D, time: "10:30" }, day: D });
  assert.ok(!h.includes("runside") && !h.includes("data-runfinish") && !h.includes("data-runcancel") && !h.includes("runpane"), h);
});

// 作業中の帯（runBandHtml。時間軸の上の固定の段 #runband の中身）
const NOW = { date: D, time: "10:30" };
const bandCtx = (o = {}) => ({ now: NOW, today: D, day: D, statusOpts: { pendingWait: null, pendingDone: null }, ...o });
const CK = [{ id: "c1", text: "一", done: true }, { id: "c2", text: "二", done: false }];
const runTask = (extra = {}, projects = proj) => mk([tk("T1", [slot("S1", "10:00", "11:00")], { title: "帯のタスク", status: "In Progress", checklist: CK, ...extra })], [mt("M1", "10:00", "11:00", { title: "定例" })], { kind: "task", taskId: "T1", date: D, start: "09:00" }, projects);
const btnIn = (h, attr) => h.match(new RegExp(`<button[^>]*${attr}[^>]*>[^<]*</button>`))?.[0] ?? "";
const r1Of = (h) => h.match(/<div class="rb-r1">[^]*?<\/div>/)?.[0] ?? "";
const rbOf = (h) => (h.includes('<div class="rb-card"') ? h.slice(0, h.indexOf('<div class="rb-card"')) : h);

test("runBandHtml: 今日の日表示で作業中のときだけ出る（別の日・作業中なしは \"\"）", () => {
  assert.ok(runBandHtml(runTask(), bandCtx()).startsWith('<div class="rb" role="group" aria-label="作業中">'));
  assert.equal(runBandHtml(runTask(), bandCtx({ day: "2026-12-10" })), "", "別の日");
  assert.equal(runBandHtml(mk([tk("T1", [slot("S1", "10:00", "11:00")])]), bandCtx()), "", "作業中なし");
});

test("runBandHtml: タスクは 2 段（1 段目に 終了・取り消す・経過時間、2 段目に チェックリストと状態の選択）。会議は 1 段目だけ", () => {
  const h = runBandHtml(runTask(), bandCtx()), r1 = r1Of(h);
  assert.ok(r1.includes('<span class="pill runpill">作業中 09:00〜</span>') && r1.includes('<span class="rb-ttl">帯のタスク</span>'), r1);
  assert.ok(/<span class="rb-el[^"]*"[^>]*>01:30<\/span>/.test(r1), "経過時間（elapsedText）: " + r1);
  assert.ok(btnIn(r1, "data-runfinish").includes(">終了<") && !btnIn(r1, "data-runfinish").includes("disabled"), r1);
  assert.ok(btnIn(r1, "data-runcancel").includes(">取り消す<"), r1);
  const r2 = h.slice(h.indexOf('<div class="rb-r2">'));
  assert.ok(h.indexOf('<div class="rb-r1">') < h.indexOf('<div class="rb-r2">'), "1 段目の下に 2 段目");
  assert.equal(r2.match(/data-ckdone=/g)?.length, 2, "チェックリスト");
  const sel = r2.match(/<select[^]*?<\/select>/)?.[0] ?? "";
  assert.ok(sel.includes('data-f="status" data-id="T1"') && !sel.includes("disabled"), sel);
  assert.deepEqual([...sel.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]), ["To Do", "In Progress", "Waiting", "Done", "Cancelled"]);
  const noCk = runBandHtml(runTask({ checklist: [] }), bandCtx());
  assert.ok(noCk.includes('<div class="rb-r2">') && !noCk.includes("ckedit") && noCk.includes('data-f="status"'), "項目が無ければチェックリストを出さない: " + noCk);
  const m = mk([], [mt("M1", "10:00", "11:00", { title: "定例" })], { kind: "meeting", eventId: "M1", date: D, start: "10:00" });
  const mh = runBandHtml(m, bandCtx());
  assert.ok(mh.includes('<span class="rb-ttl">定例</span>') && btnIn(mh, "data-runfinish") && btnIn(mh, "data-runcancel"), mh);
  assert.ok(!mh.includes("rb-r2") && !mh.includes("ckedit") && !mh.includes('data-f="status"'), mh);
});

test("runBandHtml: 閉じたプロジェクトのタスク — 終了は disabled と title（理由）、取り消すは押せる、状態の選択は disabled、チェックは ticks なし", () => {
  const h = runBandHtml(runTask({}, [{ id: "P", name: "P", status: "完了" }]), bandCtx());
  assert.ok(h, "閉じたプロジェクトでも帯を出す");
  assert.match(btnIn(h, "data-runfinish"), / disabled title="完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます"/);
  assert.ok(btnIn(h, "data-runcancel") && !btnIn(h, "data-runcancel").includes("disabled"), "取り消すは押せる");
  assert.ok(/<select[^>]*data-f="status"[^>]*disabled/.test(h), "状態の選択は押せない");
  assert.equal(h.match(/<input type="checkbox"[^>]*disabled/g)?.length, 2, "チェックは押せない");
  const old = runBandHtml({ ...runTask(), running: { kind: "task", taskId: "T1", date: "2026-12-07", start: "09:00" } }, bandCtx());
  assert.ok(btnIn(old, "data-runfinish").includes(' disabled title="2 日以上前に開始した作業中です。取り消してください"'), old);
  const done = runBandHtml(runTask({ status: "Done" }), bandCtx());
  assert.ok(!btnIn(done, "data-runfinish").includes("disabled") && !/<select[^>]*disabled/.test(done) && !/<input type="checkbox"[^>]*disabled/.test(done), "Done のタスクは、帯の中ではチェックと状態の選択を使える: " + done);
});

test("runBandHtml: Waiting の確認（pendingWait）と Done の確認（pendingDone）は、rb-card の中に出る。確認が無ければ rb-card が出ない", () => {
  const w = runBandHtml(runTask(), bandCtx({ statusOpts: { pendingWait: "T1", pendingDone: null } }));
  const card = w.slice(w.indexOf('<div class="rb-card" role="dialog" aria-label="状態の確認">'));
  assert.ok(w.includes('<div class="rb-card" role="dialog" aria-label="状態の確認">') && card.includes('data-waitparty="T1"') && card.includes('data-waitok="T1"'), w);
  assert.ok(!rbOf(w).includes("data-waitparty") && rbOf(w).includes('data-f="status"'), "帯の中は状態の選択のまま");
  const pd = { id: "T1", status: "Done", n: 1, future: ["S1"], open: [], stage: "future", checkAll: false };
  const d = runBandHtml(runTask(), bandCtx({ statusOpts: { pendingWait: null, pendingDone: pd } }));
  assert.ok(d.slice(d.indexOf('<div class="rb-card"')).includes('data-doneok="T1"') && !rbOf(d).includes("data-doneok"), d);
  assert.ok(!runBandHtml(runTask(), bandCtx()).includes("rb-card"), "確認が無い");
  assert.ok(!runBandHtml(runTask(), bandCtx({ statusOpts: { pendingWait: "T9", pendingDone: null } })).includes("rb-card"), "ほかのタスクの確認");
});

// 「開始の時間です」の帯（dueBandsHtml。#runband の中、作業中の帯の下）
const dueOf = (data, more = false, time = "10:30", date = D) => dueBandsHtml(data, { date, time }, more);
const manyDue = (n) => mk(Array.from({ length: n }, (_, i) => tk(`T${i + 1}`, [slot(`S${i + 1}`, "10:00", "11:00")])));

test("dueBandsHtml: 出る条件（開始時刻〜終了時刻の前・まだ開始していない）。0 件は \"\"", () => {
  const data = mk([tk("T1", [slot("S1", "10:00", "11:00")])]);
  assert.equal(dueOf(data, false, "09:59"), "");
  assert.ok(dueOf(data, false, "10:00").includes('class="rb-due"'));
  assert.ok(dueOf(data, false, "10:59").includes('class="rb-due"'));
  assert.equal(dueOf(data, false, "11:00"), "", "終了時刻で消える");
  assert.equal(dueBandsHtml(mk([]), { date: D, time: "10:30" }, false), "");
  assert.equal(dueOf(mk([tk("T1", [slot("S1", "10:00", "11:00", { actual: { date: D, start: "10:00", end: "10:30" } })])])), "", "開始済み");
});

test("dueBandsHtml: 1 件 1 本。札・件名・時刻・開始。閉じる手段が無い", () => {
  const h = dueOf(mk([tk("T1", [slot("S1", "10:00", "11:00")], { title: "資料" })]));
  assert.equal(h.match(/class="rb-due"/g)?.length, 1);
  assert.ok(h.includes("開始の時間です") && h.includes('<span class="rb-ttl">資料</span>') && h.includes("10:00–11:00"), h);
  assert.ok(!/data-runcancel|data-runfinish|閉じる|×/.test(h), h);
  assert.equal(dueOf(manyDue(2)).match(/class="rb-due"/g)?.length, 2);
});

test("dueBandsHtml: 4 件以上は 3 本と「ほか N 件」。more で全件（ボタンは閉じる側）", () => {
  const h = dueOf(manyDue(5));
  assert.equal(h.match(/class="rb-due"/g)?.length, 3);
  assert.ok(h.includes('<button class="btn rb-more" data-duemore aria-expanded="false">ほか 2 件</button>'), h);
  assert.equal(dueOf(manyDue(3)).match(/data-duemore/g)?.length ?? 0, 0, "3 件は全部");
  const all = dueOf(manyDue(5), true);
  assert.equal(all.match(/class="rb-due"/g)?.length, 5);
  assert.ok(/data-duemore aria-expanded="true">/.test(all), all);
  assert.equal(dueOf(manyDue(3), true).match(/data-duemore/g)?.length ?? 0, 0);
});

test("dueBandsHtml: 会議は meeting:ID、タスクの枠は data-slot を持つ。aria-label は「件名 の 開始」", () => {
  const h = dueOf(mk([tk("T1", [slot("S1", "10:00", "11:00")], { title: "資料" })], [mt("M1", "10:00", "11:00", { title: "定例" })]));
  const m = h.match(/<button[^>]*data-runstart-block="meeting:M1"[^>]*>[^<]*<\/button>/)?.[0] ?? "";
  const t = h.match(/<button[^>]*data-runstart-block="task:T1"[^>]*>[^<]*<\/button>/)?.[0] ?? "";
  assert.ok(m.includes('aria-label="定例 の 開始"') && m.includes(">開始<") && !m.includes("data-slot"), m);
  assert.ok(t.includes('aria-label="資料 の 開始"') && t.includes('data-slot="S1"') && t.includes("btn primary"), t);
});

test("dueBandsHtml: 件名は escape する", () => {
  assert.ok(dueOf(mk([tk("T1", [slot("S1", "10:00", "11:00")], { title: "<b>x</b>" })])).includes("&lt;b&gt;x"));
});

const schedOf = (data, o = {}) => renderSchedule(data, D, { view: "day", date: D, now: NOW, ...o });
const bandOf = (h) => h.slice(h.indexOf('<div id="runband">'), h.indexOf('<div class="dgrid">'));

test("renderSchedule(day): 開始の時間です の帯は #runband の中。作業中のときも出る（作業中の帯の下）", () => {
  const d = mk([tk("T1", [slot("S1", "10:00", "11:00")]), tk("T2", [slot("S2", "10:00", "11:00")])], [], { kind: "task", taskId: "T1", date: D, start: "09:00" });
  const b = bandOf(schedOf(d));
  assert.ok(b.includes('class="rb-due"') && b.includes('aria-label="作業中"'), b);
  assert.ok(b.indexOf('class="rb"') < b.indexOf('class="rb-due"'), "作業中の帯の下");
  assert.ok(!b.includes('data-runstart-block="task:T1"'), "作業中のタスクは対象外");
  assert.ok(b.includes('data-runstart-block="task:T2"'), b);
});

test("renderSchedule(day): more（dueMore）が全件を出す。別の日・週表示では出ない", () => {
  const d = manyDue(5);
  assert.equal(bandOf(schedOf(d)).match(/class="rb-due"/g)?.length, 3);
  assert.equal(bandOf(schedOf(d, { dueMore: true })).match(/class="rb-due"/g)?.length, 5);
  const other = renderSchedule(d, D, { view: "day", date: "2026-12-10", now: NOW });
  assert.ok(!bandOf(other).includes("rb-due"), "別の日");
  assert.ok(!renderSchedule(d, D, { view: "week", date: D, now: NOW }).includes("rb-due"), "週表示");
});

test("renderSchedule(day): .tl-more が .cal.tl の末尾に hidden で付く。週表示には出ない", () => {
  const d = mk([tk("T1", [slot("S1", "10:00", "11:00")])]);
  const h = schedOf(d), calTl = h.slice(h.indexOf('<div class="cal tl">'), h.indexOf('<div class="side full dayright">'));
  assert.ok(calTl.endsWith('<div class="tl-more" hidden><button class="btn" data-belowmore>▼ これより後に <b>0</b> 件</button></div></div></div>'), calTl.slice(-200));
  assert.equal(h.match(/class="tl-more"/g)?.length, 1);
  assert.ok(renderSchedule(d, D, { view: "day", date: "2026-12-10", now: NOW }).includes('class="tl-more" hidden'), "今日以外の日にも出る");
  assert.ok(!renderSchedule(d, D, { view: "week", date: D, now: NOW }).includes("tl-more"), "週表示");
});

test("belowLimit: 本体が窓の下へ続くなら 窓の下端 - 依頼の帯 - 帯の高さ。本体の下端が見えているなら本体の下端（帯の出入りで N が揺れない）", () => {
  assert.equal(belowLimit({ innerHeight: 900, ib: 52, bodyBottom: 2000, barH: 36 }), 812);
  assert.equal(belowLimit({ innerHeight: 900, ib: 52, bodyBottom: 700, barH: 36 }), 700);
  assert.equal(belowLimit({ innerHeight: 900, ib: 52, bodyBottom: 848, barH: 36 }), 848, "ちょうど境");
  // 23:50 の枠（本体の下端から 15px 上）は、下端が見えているとき数えない
  const bodyBottom = 700, limit = belowLimit({ innerHeight: 900, ib: 52, bodyBottom, barH: 36 });
  assert.deepEqual(belowCount([{ key: "late", top: bodyBottom - 15 }], limit), { n: 0, first: null });
});

test("tickAction: スケジュール以外・固定の時計は何もしない。作業中（busy）は線だけ、そうでなければ描き直す", () => {
  assert.equal(tickAction({ screen: "gantt", busy: false, fixed: false }), "none");
  assert.equal(tickAction({ screen: "schedule", busy: false, fixed: true }), "none");
  assert.equal(tickAction({ screen: "schedule", busy: true, fixed: false }), "line");
  assert.equal(tickAction({ screen: "schedule", busy: false, fixed: false }), "redraw");
});

test("runThenRearm: fn が例外を投げても arm を呼び、例外はそのまま伝える", () => {
  let armed = 0;
  assert.throws(() => runThenRearm(() => { throw new Error("x"); }, () => armed++), /x/);
  assert.equal(armed, 1);
  runThenRearm(() => {}, () => armed++);
  assert.equal(armed, 2);
});

test("confirmOpen: 状態が残っていても、確認が画面に無ければ開いていない（15 分ごとの更新を止めない）", () => {
  assert.equal(confirmOpen({ pendingWait: "T1", pendingDone: null, onScreen: false }), false);
  assert.equal(confirmOpen({ pendingWait: null, pendingDone: { id: "T1" }, onScreen: false }), false);
  assert.equal(confirmOpen({ pendingWait: "T1", pendingDone: null, onScreen: true }), true);
  assert.equal(confirmOpen({ pendingWait: null, pendingDone: { id: "T1" }, onScreen: true }), true);
  assert.equal(confirmOpen({ pendingWait: null, pendingDone: null, onScreen: true }), false);
});

test("CONFIRM_PROMPT_SEL: 待ち先と Done の確認が実際に出す部品を、すべて含む", async () => {
  const { doneAskHtml } = await import("../plugins/project-lens/src/ui/views/prio.js");
  const pd = { id: "T1", status: "Done", n: 1, future: [], open: ["a"], checkAll: false };
  for (const stage of ["last", "check", "future"]) {
    const html = doneAskHtml({ ...pd, stage });
    assert.ok(CONFIRM_PROMPT_SEL.split(",").some((sel) => html.includes(sel.slice(1, -1))), stage);
  }
  assert.ok(CONFIRM_PROMPT_SEL.includes("[data-waitparty]"));
});

test("app.js: busy は確認を、画面に出ているときだけ数える。帯の追加欄の打ちかけも数える", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  const m = src.match(/function busy\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(m, /confirmOpen\(\{ pendingWait: S\.pendingWait, pendingDone: S\.pendingDone, onScreen: !!view\.querySelector\(CONFIRM_PROMPT_SEL\) \}\)/);
  assert.ok(!/!!S\.pendingWait/.test(m) && !/!!S\.pendingDone/.test(m), "状態の有無だけで見ない");
  assert.match(m, /hasDraftCheck\(\)/);
  assert.match(src, /\.rb \[data-ckadd\]/);
});

test("schedule.js: 週表示は作業中の帯・開始の時間ですの帯を作らない（日表示の分岐の中で作る）", () => {
  const sc = readFileSync(new URL("../plugins/project-lens/src/ui/views/schedule.js", import.meta.url), "utf8");
  const i = sc.indexOf('if (view === "day") {');
  assert.ok(i > 0);
  assert.ok(sc.indexOf("runBandHtml(") > i, "runBandHtml は日表示の分岐の中");
});

test("dueBandsHtml: 時刻はエスケープして出す", () => {
  const todo = readFileSync(new URL("../plugins/project-lens/src/ui/views/todo.js", import.meta.url), "utf8");
  assert.match(todo, /esc\(span\.start\)\}–\$\{esc\(span\.end\)/);
});

test("theme.css: 浮かぶカードを出している間は、開始の時間ですの帯・ほか N 件を隠す", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  assert.ok(css.includes("#view #runband:has(>.rb-card) .rb-due,#view #runband:has(>.rb-card) .rb-more{visibility:hidden}"));
});

// Waiting にするときの確認（待ち先＋回答予定日）。確認の部品（askHtml）は、リスト・予定変更の窓・作業中の帯のカードで共有する
test("Waiting の確認: 待ち先の隣に、回答予定日の日付欄（任意）が出る。Enter は待ち先と同じ確定", () => {
  const w = runBandHtml(runTask(), bandCtx({ statusOpts: { pendingWait: "T1", pendingDone: null } }));
  const card = w.slice(w.indexOf('<div class="rb-card"'));
  assert.ok(card.includes('data-waitexp="T1"') && card.includes('data-date="1"') && card.includes('data-enter="wait"'), card);
  assert.ok(card.includes("回答予定日") && card.includes("data-waitparty=\"T1\""), card);
});

test("Waiting の確認: 回答予定日を入れて確定すると、waitingOn.expected に入る（submitWait・ENTER・下書きの救出）", () => {
  const src = readFileSync(new URL("../plugins/project-lens/src/ui/app.js", import.meta.url), "utf8");
  const i = src.indexOf("function submitWait(");
  const body = src.slice(i, src.indexOf("\n}\n", i));
  assert.ok(body.includes('data-waitexp="${id}"') && body.includes("normalizeDateField(") && /waitingOn:\s*\{\s*party,\s*since:[^}]*expected/.test(body), body);
  assert.match(src, /wait: \(el\) => submitWait\(el\.dataset\.waitparty \?\? el\.dataset\.waitexp\)/);
  assert.match(src, /if \(d\.waitexp\) return q\("data-waitexp", d\.waitexp\)/);
  assert.ok(CONFIRM_PROMPT_SEL.includes("[data-waitexp]") || CONFIRM_PROMPT_SEL.includes("[data-waitparty]"));
});

test("theme.css: 作業中・開始の時間ですの帯は --accent のベタ塗り＋ --on-accent の文字（白抜き）。札と主ボタンは反転する（新しい色変数は足さない）", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  const rb = css.split("\n").find((l) => l.startsWith("#view #runband .rb{"));
  const due = css.split("\n").find((l) => l.startsWith("#view #runband .rb-due{"));
  assert.ok(rb.includes("border:3px solid var(--act-edge)") && rb.includes("background:var(--accent)") && rb.includes("color:var(--on-accent)"), rb);
  assert.ok(css.includes("#view #runband .rb-r2 .ckedit{") && /#view #runband \.rb-r2 \.ckedit\{[^}]*color:var\(--ink\)/.test(css), "チェックリストの欄の文字は ink（塗りの帯の白抜きを引き継がない）");
  assert.ok(css.includes("#view #runband .rb .runpill,#view #runband .rb-due .pill{background:var(--on-accent);color:var(--accent)") && css.includes("#view #runband .rb .btn.primary,#view #runband .rb-due .btn.primary{background:var(--on-accent);color:var(--accent)"), "札と主ボタンは反転");
  assert.ok(due.includes("border:2px solid var(--act-edge)") && due.includes("background:var(--accent)") && due.includes("color:var(--on-accent)"), due);
});

test("theme.css: 作業中の帯のチェックリストは、約 5 行（168px）まで見せ、超える分は中でスクロールする", () => {
  const css = readFileSync(new URL("../plugins/project-lens/src/ui/theme.css", import.meta.url), "utf8");
  const l = css.split("\n").find((x) => x.startsWith("#view #runband .rb-r2 .ckedit{"));
  assert.ok(l.includes("max-height:168px") && l.includes("overflow-y:auto"), l);
});

test("candidateGroups: 組の並びに 今週に開始 が入る（期限超過 → 今週の期限 → 今週に開始 → 今週に予定あり）", () => {
  const g = candidateGroups([row("S", "scheduled"), row("T", "start"), row("A", "due"), row("B", "overdue")], new Map());
  assert.deepEqual(g.map((x) => x.label), ["期限超過", "今週の期限", "今週に開始", "今週に予定あり"]);
});
