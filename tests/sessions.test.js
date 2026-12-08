import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sessionKind, actualSlots, actualSpans, addSession, addActual, setActual, clearActual, moveSession, resizeSession, retimeSession, removeSession, futurePlanned, runningPlanned } from "../plugins/project-lens/src/core/sessions.js";
import * as sessionsMod from "../plugins/project-lens/src/core/sessions.js";

test("予定の枠を実績に書き換える confirmSession は持たない（実績は addActual で、予定とは別の枠として入れる）", () => {
  assert.equal("confirmSession" in sessionsMod, false);
});

const load = () => JSON.parse(readFileSync(new URL("../plugins/project-lens/data/sample.json", import.meta.url), "utf8"));
const NOW = { date: "2026-10-20", time: "12:00" }; // 火曜
const task = (d, id) => d.tasks.find((t) => t.id === id);
const sess = (d, id) => d.tasks.flatMap((t) => t.sessions).find((s) => s.id === id);

test("sessionKind: 実績は常に actual、過ぎた予定は unconfirmed、途中は planned", () => {
  assert.equal(sessionKind({ kind: "actual", date: "2026-10-30", start: "10:00", end: "11:00" }, NOW), "actual");
  const p = { kind: "planned", date: "2026-10-20", start: "10:00", end: "11:00" };
  assert.equal(sessionKind(p, { date: "2026-10-20", time: "11:00" }), "unconfirmed");
  assert.equal(sessionKind(p, { date: "2026-10-20", time: "10:30" }), "planned");
  assert.equal(sessionKind(p, { date: "2026-10-21", time: "08:00" }), "unconfirmed");
});

test("addSession: 過去に置いても planned（未確認として出て、確認で実績になる）／未来も planned／同じタスクに複数／ID は重複しない", () => {
  const d = load();
  const a = addSession(d, "AA-0004", { date: "2026-10-19", start: "13:00", end: "14:00" });
  assert.equal(a.error, undefined);
  assert.equal(task(a.data, "AA-0004").sessions[0].kind, "planned");
  assert.equal(sessionKind(task(a.data, "AA-0004").sessions[0], NOW), "unconfirmed");
  const b = addSession(a.data, "AA-0004", { date: "2026-10-22", start: "13:00", end: "14:00" });
  assert.equal(task(b.data, "AA-0004").sessions[1].kind, "planned");
  const ids = b.data.tasks.flatMap((t) => t.sessions.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(task(d, "AA-0004").sessions.length, 0, "元のデータは変えない");
});

test("addSession: 土日・重なり・終了≦開始・23:59 を超える終了は error、会議との重なりは warning。勤務時間の制限はない", () => {
  const d = load();
  const add = (slot) => addSession(d, "AA-0004", slot);
  assert.equal(add({ date: "2026-10-22", start: "06:00", end: "07:30" }).error, undefined, "早朝にも置ける");
  assert.equal(add({ date: "2026-10-22", start: "22:00", end: "23:59" }).error, undefined, "夜にも置ける（終了は 23:59 まで）");
  assert.match(add({ date: "2026-10-22", start: "23:00", end: "24:00" }).error, /23:59/);
  assert.ok(add({ date: "2026-10-24", start: "10:00", end: "11:00" }).error); // 土曜
  assert.ok(add({ date: "2026-10-22", start: "11:00", end: "11:00" }).error);
  assert.ok(add({ date: "2026-10-22", start: "11:00", end: "10:00" }).error);
  assert.ok(add({ date: "2026-10-22", start: "11:00", end: "12:30" }).error, "S5(10-12)と重なる");
  const w = add({ date: "2026-10-21", start: "10:30", end: "11:30" });
  assert.equal(w.error, undefined);
  assert.ok(w.warning);
});

test("スキップした会議とは重ならない扱い", () => {
  const d = load(); d.events.find((e) => e.id === "m3").skip = true;
  const r = addSession(d, "AA-0004", { date: "2026-10-21", start: "10:00", end: "11:00" });
  assert.equal(r.warning, undefined);
});

test("moveSession: 別の日へ移動、長さを保つ、自分の旧枠とは重ならない", () => {
  const d = load();
  const m = moveSession(d, "S5", { date: "2026-10-23", start: "14:00" }, NOW);
  assert.equal(m.error, undefined);
  assert.deepEqual([sess(m.data, "S5").date, sess(m.data, "S5").start, sess(m.data, "S5").end], ["2026-10-23", "14:00", "16:00"]);
  const self = moveSession(d, "S5", { date: "2026-10-22", start: "10:30" }, NOW);
  assert.equal(self.error, undefined);
  assert.ok(moveSession(d, "S5", { date: "2026-10-21", start: "14:30" }, NOW).error, "S3(14-16)と重なる");
  assert.equal(moveSession(d, "S5", { date: "2026-10-22", start: "17:00" }, NOW).error, undefined, "勤務時間の制限はない（18:00 を超えてよい）");
  assert.equal(moveSession(d, "S5", { date: "2026-10-22", start: "21:59" }, NOW).error, undefined, "終了 23:59 まで");
  assert.match(moveSession(d, "S5", { date: "2026-10-22", start: "22:15" }, NOW).error, /23:59/, "23:59 を超える");
});

test("resizeSession: 15分未満・23:59 超過・重なりは error", () => {
  const d = load();
  assert.equal(sess(resizeSession(d, "S5", "13:00").data, "S5").end, "13:00");
  assert.ok(resizeSession(d, "S5", "10:10").error);
  assert.equal(resizeSession(d, "S3", "18:15").error, undefined, "勤務時間の制限はない");
  assert.match(resizeSession(d, "S3", "24:00").error, /23:59/);
  const d2 = load(); task(d2, "AA-0004").sessions.push({ id: "S9", date: "2026-10-22", start: "12:30", end: "13:30", kind: "planned" });
  assert.ok(resizeSession(d2, "S5", "13:00").error);
});

test("removeSession と、枠の操作でタスクの状態は変わらない", () => {
  const d = load();
  const r = removeSession(d, "S1");
  assert.equal(sess(r, "S1"), undefined);
  assert.ok(sess(r, "S2"));
  const before = JSON.stringify(d.tasks.map((t) => [t.id, t.status, t.doneAt]));
  let x = addSession(d, "AA-0004", { date: "2026-10-19", start: "13:00", end: "14:00" }).data;
  x = moveSession(x, "S5", { date: "2026-10-23", start: "14:00" }, NOW).data;
  x = resizeSession(x, "S5", "17:00").data;
  x = removeSession(x, "S2");
  assert.equal(JSON.stringify(x.tasks.map((t) => [t.id, t.status, t.doneAt])), before);
});

test("removeSession: タスクの最後の枠を外しても、タスクは残り、状態・実績・ほかのタスクは変わらない", () => {
  const d = load();
  const t = d.tasks.find((x) => x.sessions.some((s) => s.kind === "planned" && !s.actual));
  let x = d;
  for (const s of t.sessions.map((y) => y.id)) x = removeSession(x, s);
  const u = x.tasks.find((y) => y.id === t.id);
  assert.deepEqual(u.sessions, []);
  assert.equal(u.status, t.status);
  assert.equal(u.doneAt, t.doneAt);
  assert.equal(x.tasks.length, d.tasks.length);
});

test("futurePlanned", () => {
  const d = load();
  const t = task(d, "AA-0005");
  assert.deepEqual(futurePlanned(d, "AA-0005", NOW), ["S3"]);
  assert.deepEqual(futurePlanned(d, "AA-0001", NOW), []);
  assert.equal(t.sessions.length, 3);
});

test("実績の枠を未来へ動かすと error（予定へは戻らない）。過去へ動かす・延ばすのは実績のまま", () => {
  const d = load();
  const m = moveSession(d, "S1", { date: "2026-10-28", start: "13:00" }, NOW);
  assert.match(m.error, /今より後/);
  assert.equal(m.data, d, "データは変わらない");
  assert.equal(sess(moveSession(d, "S1", { date: "2026-10-16", start: "13:00" }, NOW).data, "S1").kind, "actual", "過去へなら実績のまま");
  const d2 = load(); d2.tasks.find((t) => t.id === "AA-0004").sessions.push({ id: "S9", date: "2026-10-20", start: "09:00", end: "10:00", kind: "actual" });
  d2.events = [];
  assert.equal(sess(resizeSession(d2, "S9", "14:00", NOW).data, "S9").kind, "actual", "開始が過去なら、終了が未来でも実績のまま");
  assert.equal(sess(resizeSession(d2, "S9", "11:00", NOW).data, "S9").kind, "actual");
});

test("addSession・moveSession: 土日・手動の休み・日本の祝日には置けない。営業日として扱う日に指定した日には置ける", () => {
  const d = load();
  d.settings = {
    ...d.settings,
    holidays: [{ date: "2026-10-27", kind: "有給" }],
    nationalHolidays: { fetchedAt: "2026-10-25", source: "u", dates: [{ date: "2026-11-03", name: "文化の日" }] },
  };
  const slot = (date) => ({ date, start: "10:00", end: "11:00" });
  const add = (date, data = d) => addSession(data, "AA-0004", slot(date));
  assert.match(add("2026-10-24").error, /土日には置けません/);
  assert.match(add("2026-10-27").error, /休みの日には置けません/);
  assert.match(add("2026-11-03").error, /休みの日には置けません/);
  assert.match(add("2026-10-27").error, /営業日として扱う日/, "置く方法を添える");
  assert.equal(add("2026-10-29").error, undefined, "平日は置ける");
  const w = { ...d, settings: { ...d.settings, workdays: [{ date: "2026-10-24" }, { date: "2026-10-27" }, { date: "2026-11-03" }] } };
  for (const date of ["2026-10-24", "2026-10-27", "2026-11-03"]) assert.equal(add(date, w).error, undefined, date);
  const moved = moveSession(w, "S5", { date: "2026-10-24", start: "10:00" }, NOW);
  assert.equal(moved.error, undefined, "動かす先にも効く");
  assert.match(moveSession(d, "S5", { date: "2026-10-27", start: "10:00" }, NOW).error, /休みの日には置けません/);
});

test("休みの日にすでにある枠は、同じ日の中なら伸縮も移動もできる（日付を変えて休みの日へ動かすことはできない）", () => {
  const d = load();
  d.settings = { ...d.settings, holidays: [{ date: "2026-10-22", kind: "有給" }] }; // S5 は 10-22 10:00-12:00
  assert.equal(resizeSession(d, "S5", "12:30", NOW).error, undefined, "伸縮");
  assert.equal(moveSession(d, "S5", { date: "2026-10-22", start: "13:00" }, NOW).error, undefined, "同じ日の中の移動");
  assert.match(moveSession(d, "S3", { date: "2026-10-22", start: "13:00" }, NOW).error, /休みの日には置けません/, "別の日の枠を休みの日へ動かすのは不可");
  assert.equal(moveSession(d, "S5", { date: "2026-10-23", start: "13:00" }, NOW).error, undefined, "休みの日から平日へは動かせる");
});

test("置けない日のエラーは、どこで指定するかを添える（設定タブ）", () => {
  const e = addSession(load(), "AA-0004", { date: "2026-10-24", start: "10:00", end: "11:00" }).error;
  assert.match(e, /設定タブ.*営業日として扱う日/);
});

test("futurePlanned: まだ開始していない予定の枠だけ。進行中（開始済みで未終了）の枠・終了した枠・実績は含めない", () => {
  const d = load();
  const A5 = task(d, "AA-0005");
  A5.sessions.push(
    { id: "S20", date: "2026-10-20", start: "11:00", end: "13:00", kind: "planned" }, // NOW 12:00: 進行中
    { id: "S21", date: "2026-10-20", start: "12:00", end: "13:00", kind: "planned" }, // ちょうど開始した枠も進行中
    { id: "S22", date: "2026-10-20", start: "12:30", end: "13:30", kind: "planned" }, // 開始前
    { id: "S23", date: "2026-10-20", start: "09:00", end: "10:00", kind: "planned" }, // 終了済み（未確認）
  );
  assert.deepEqual(futurePlanned(d, "AA-0005", NOW), ["S3", "S22"]);
});

test("runningPlanned: 進行中（開始済みで未終了）の予定枠の ID。開始前・終了済み・実績は含めない", () => {
  const d = load();
  task(d, "AA-0005").sessions.push(
    { id: "S20", date: "2026-10-20", start: "11:00", end: "13:00", kind: "planned" }, // NOW 12:00: 進行中
    { id: "S21", date: "2026-10-20", start: "12:00", end: "13:00", kind: "planned" }, // ちょうど開始: 進行中
    { id: "S22", date: "2026-10-20", start: "12:30", end: "13:30", kind: "planned" }, // 開始前
    { id: "S23", date: "2026-10-20", start: "09:00", end: "12:00", kind: "planned" }, // ちょうど終了: 終了済み
  );
  assert.deepEqual(runningPlanned(d, "AA-0005", NOW), ["S20", "S21"]);
  assert.deepEqual(runningPlanned(d, "AA-0001", NOW), []);
});

test("addSession: 土日祝を営業日に数える設定がオンなら、土日・祝日にも置ける。手動の休みには置けず、文は「休みの日」。オフに戻すと再び置けない", () => {
  const d = load();
  d.settings = {
    ...d.settings,
    countWeekendsAndHolidays: true,
    holidays: [{ date: "2026-10-31", kind: "有給" }],
    nationalHolidays: { fetchedAt: "2026-10-25", source: "u", dates: [{ date: "2026-11-03", name: "文化の日" }] },
  };
  const add = (date, data = d) => addSession(data, "AA-0004", { date, start: "10:00", end: "11:00" });
  assert.equal(add("2026-10-24").error, undefined, "土");
  assert.equal(add("2026-10-25").error, undefined, "日");
  assert.equal(add("2026-11-03").error, undefined, "祝日");
  const e = add("2026-10-31").error; // 土曜の手動の休み
  assert.match(e, /休みの日には置けません/);
  assert.doesNotMatch(e, /土日/);
  const off = { ...d, settings: { ...d.settings, countWeekendsAndHolidays: false } };
  assert.match(add("2026-10-24", off).error, /土日には置けません/);
  assert.match(add("2026-11-03", off).error, /休みの日には置けません/);
});

test("resizeSession: 会議と重なると warning を返す（moveSession と同じ。画面が注意を出せるように）。重ならなければ warning なし", () => {
  const d = load();
  const t = d.tasks.find((x) => (x.sessions ?? []).length === 0 && x.projectId && x.status !== "Done");
  t.sessions = [{ id: "SX", date: "2026-10-21", start: "09:00", end: "09:30", kind: "planned" }];
  d.events = [{ id: "mX", date: "2026-10-21", start: "10:00", end: "11:00", title: "会議X", source: "manual", skip: false, externalId: null, confirmed: false, projectId: null }];
  const NOW0 = { date: "2026-10-20", time: "10:00" };
  const over = resizeSession(d, "SX", "10:30", NOW0);
  assert.equal(over.error, undefined);
  assert.match(over.warning, /会議「会議X」/);
  assert.equal(resizeSession(d, "SX", "09:45", NOW0).warning, undefined);
});

test("moveSession・resizeSession: 実績は今より後へ動かせない。予定と実績は重なって動かせ、同じ種別どうしは error", () => {
  const d = load();
  task(d, "AA-0004").sessions.push({ id: "S9", date: "2026-10-20", start: "09:00", end: "10:00", kind: "actual" });
  d.events = [];
  assert.equal(sess(resizeSession(d, "S9", "14:00", NOW).data, "S9").kind, "actual", "終了が未来でも実績");
  assert.equal(sess(moveSession(d, "S9", { date: "2026-10-20", start: "11:30" }, NOW).data, "S9").kind, "actual", "開始が今より前なら実績");
  assert.match(moveSession(d, "S9", { date: "2026-10-20", start: "12:30" }, NOW).error, /今より後/);
  task(d, "AA-0004").sessions.push({ id: "S10", date: "2026-10-20", start: "15:00", end: "16:00", kind: "planned" });
  assert.equal(moveSession(d, "S9", { date: "2026-10-20", start: "10:30" }, NOW).error, undefined);
  assert.equal(moveSession(d, "S10", { date: "2026-10-20", start: "09:30" }, NOW).error, undefined, "予定は実績と重なって動かせる");
  assert.equal(resizeSession(d, "S10", "16:30", NOW).error, undefined);
  task(d, "AA-0004").sessions.push({ id: "S11", date: "2026-10-20", start: "10:00", end: "11:00", kind: "actual" });
  assert.match(moveSession(d, "S9", { date: "2026-10-20", start: "10:30" }, NOW).error, /他の実績の枠（/);
  assert.match(resizeSession(d, "S9", "10:30", NOW).error, /他の実績の枠（/);
});

test("sessionKind: 重なる実績があれば planned、無ければ unconfirmed（接するだけは重ならない）", () => {
  const p = { kind: "planned", date: "2026-10-20", start: "09:00", end: "10:00" };
  assert.equal(sessionKind(p, NOW, [{ date: "2026-10-20", start: "09:30", end: "10:00" }]), "planned");
  assert.equal(sessionKind(p, NOW, []), "unconfirmed");
  assert.equal(sessionKind(p, NOW, [{ date: "2026-10-20", start: "10:00", end: "11:00" }]), "unconfirmed");
});

test("actualSlots: 全タスクの実績の枠だけ", () => {
  const d = load();
  task(d, "AA-0004").sessions.push({ id: "S9", date: "2026-10-20", start: "09:00", end: "10:00", kind: "actual" }, { id: "S10", date: "2026-10-20", start: "15:00", end: "16:00", kind: "planned" });
  const a = actualSlots(d);
  assert.ok(a.some((x) => x.date === "2026-10-20" && x.start === "09:00" && x.end === "10:00"));
  assert.ok(!a.some((x) => x.start === "15:00" && x.date === "2026-10-20"));
});

test("addActual: 予定と重なって置ける。実績どうしの重なりは error で data は変わらない", () => {
  const d = load(); d.events = [];
  const slot = { date: "2026-10-20", start: "10:00", end: "11:00" };
  const p = addSession(d, "AA-0004", slot).data;
  const a = addActual(p, "AA-0004", slot, NOW);
  assert.equal(a.error, undefined);
  assert.deepEqual(task(a.data, "AA-0004").sessions.map((s) => s.kind), ["planned", "actual"]);
  const b = addActual(a.data, "AA-0005", slot, NOW);
  assert.match(b.error, /他の実績の枠（/);
  assert.equal(b.data, a.data);
});

test("addActual: 開始が今より後は error、終了が今より後でも開始が前なら通る", () => {
  const d = load(); d.events = [];
  const now = { date: "2026-10-20", time: "10:15" };
  assert.match(addActual(d, "AA-0004", { date: "2026-10-20", start: "10:30", end: "11:00" }, now).error, /まだ始まっていない/);
  assert.equal(addActual(d, "AA-0004", { date: "2026-10-20", start: "10:00", end: "11:00" }, now).error, undefined);
});

test("addActual: 休みの日にも置ける（予定は置けない）。15 分未満・存在しないタスクは error", () => {
  const d = load(); d.events = [];
  const sat = { date: "2026-10-17", start: "10:00", end: "11:00" };
  assert.equal(addActual(d, "AA-0004", sat, NOW).error, undefined);
  assert.ok(addSession(d, "AA-0004", sat).error);
  assert.ok(addActual(d, "AA-0004", { date: "2026-10-20", start: "10:00", end: "10:10" }, NOW).error);
  assert.match(addActual(d, "XX", sat, NOW).error, /タスク XX がありません/);
});

// ---- 枠の持ち主はタスクだけ ----
test("ownerOf・allSessions: タスクだけを見る（data に todos が残っていても、その ToDo と枠は無視する）", async () => {
  const { allSessions, ownerOf } = await import("../plugins/project-lens/src/core/sessions.js");
  const d = { ...load(), todos: [{ id: "T-0001", title: "古い ToDo", sessions: [{ id: "S99", date: "2026-10-20", start: "08:00", end: "09:00", kind: "actual" }] }] };
  assert.equal(ownerOf(d, "T-0001"), null);
  assert.deepEqual(ownerOf(d, "AA-0004"), { list: "tasks", item: d.tasks.find((t) => t.id === "AA-0004") });
  const all = allSessions(d);
  assert.ok(!all.some((s) => s.id === "S99"));
  assert.deepEqual(all.map((s) => s.id), d.tasks.flatMap((t) => (t.sessions ?? []).map((s) => s.id)));
  const s6 = all.find((s) => s.id === "S6");
  assert.deepEqual([s6.taskId, s6.title, s6.projectId], ["ZZ-0001", "問い合わせ対応", null]);
  assert.equal(all.find((s) => s.taskId === "AA-0005").projectId, "AA");
  assert.match(addSession(d, "T-0001", { date: "2026-10-21", start: "13:00", end: "14:00" }).error, /タスク T-0001 がありません/);
  assert.equal(removeSession(d, "S99").todos, d.todos, "todos には触らない");
});

// ---- 予定の枠の実績（actual） ----
const P = (o = {}) => ({ id: "S30", date: "2026-10-20", start: "08:00", end: "09:00", kind: "planned", ...o });
const allSess = (d) => d.tasks.flatMap((t) => t.sessions ?? []);
const sx = (d, id) => allSess(d).find((s) => s.id === id);

test("actualSpans: 実績だけの枠と、予定の枠の actual の両方が、持ち主の projectId つきで返る", () => {
  const d = load();
  task(d, "AA-0004").sessions = [P({ actual: { date: "2026-10-19", start: "08:10", end: "09:10" } }), P({ id: "S31", date: "2026-10-21", start: "08:00", end: "09:00" })];
  const spans = actualSpans(d);
  assert.deepEqual(spans.find((a) => a.sessionId === "S30"), { sessionId: "S30", taskId: "AA-0004", title: "検証環境の構築", projectId: "AA", date: "2026-10-19", start: "08:10", end: "09:10" });
  assert.ok(!spans.some((a) => a.sessionId === "S31"), "actual が無い予定の枠は含めない");
  assert.deepEqual(spans.find((a) => a.sessionId === "S1"), { sessionId: "S1", taskId: "AA-0005", title: "切替手順書の作成", projectId: "AA", date: "2026-10-14", start: "13:00", end: "15:00" });
  assert.equal(spans.find((a) => a.sessionId === "S6").projectId, null, "プロジェクトなしのタスクの実績だけの枠");
  assert.ok(actualSlots(d).some((a) => a.date === "2026-10-19" && a.start === "08:10" && a.end === "09:10"), "actualSlots も予定の枠の actual を含む");
});

test("setActual: 予定の枠に actual を書き、予定の枠はそのまま", () => {
  const d = load(); d.events = [];
  task(d, "AA-0004").sessions = [P()];
  const r = setActual(d, "S30", { date: "2026-10-20", start: "08:15", end: "09:15" }, NOW);
  assert.equal(r.error, undefined);
  assert.deepEqual(sx(r.data, "S30"), { ...P(), actual: { date: "2026-10-20", start: "08:15", end: "09:15" } });
  assert.equal(sx(d, "S30").actual, undefined, "元のデータは変えない");
});

test("setActual: もう一度書くと上書きになり、自分自身とは重ならない", () => {
  const d = load(); d.events = [];
  task(d, "AA-0004").sessions = [P()];
  const a = setActual(d, "S30", { date: "2026-10-20", start: "08:00", end: "09:00" }, NOW).data;
  const b = setActual(a, "S30", { date: "2026-10-20", start: "08:30", end: "09:30" }, NOW);
  assert.equal(b.error, undefined);
  assert.deepEqual(sx(b.data, "S30").actual, { date: "2026-10-20", start: "08:30", end: "09:30" });
});

test("setActual: 実績だけの枠・存在しない枠・開始が今より後・15 分未満・ほかの実績の区間との重なりは error で、データ不変", () => {
  const d = load(); d.events = [];
  task(d, "AA-0004").sessions = [P(), P({ id: "S31", date: "2026-10-19", start: "09:00", end: "10:00", actual: { date: "2026-10-19", start: "09:00", end: "10:00" } })];
  const bad = (id, slot, re) => { const r = setActual(d, id, slot, NOW); assert.match(r.error, re); assert.equal(r.data, d); };
  bad("S1", { date: "2026-10-14", start: "13:00", end: "14:00" }, /この枠は実績だけの枠です/);
  bad("SX", { date: "2026-10-20", start: "08:00", end: "09:00" }, /枠 SX がありません/);
  bad("S30", { date: "2026-10-20", start: "12:30", end: "13:00" }, /まだ始まっていない時間には実績を入れられません/);
  bad("S30", { date: "2026-10-20", start: "08:00", end: "08:10" }, /15分以上/);
  bad("S30", { date: "2026-10-20", start: "09:00", end: "08:00" }, /終了は開始より後/);
  bad("S30", { date: "2026-10-19", start: "10:30", end: "11:00" }, /他の実績（10:00〜11:30）と重なっています/); // S2（実績だけの枠）
  bad("S30", { date: "2026-10-19", start: "09:30", end: "09:45" }, /他の実績（09:00〜10:00）と重なっています/); // S31 の actual
  const late = setActual(d, "S30", { date: "2026-10-19", start: "16:40", end: "17:00" }, { date: "2026-10-20", time: "15:00" });
  assert.match(late.error, /他の実績（16:30〜17:30）/, "S6（プロジェクトなしのタスクの実績）");
  assert.equal(late.data, d);
});

test("setActual: 休みの日にも書ける", () => {
  const d = load(); d.events = [];
  task(d, "AA-0004").sessions = [P()];
  const r = setActual(d, "S30", { date: "2026-10-17", start: "10:00", end: "11:00" }, NOW); // 土曜
  assert.equal(r.error, undefined);
  assert.equal(sx(r.data, "S30").actual.date, "2026-10-17");
});

test("clearActual: actual だけが外れ、予定の枠は残る。actual が無い枠は error", () => {
  const d = load();
  task(d, "AA-0004").sessions = [P({ actual: { date: "2026-10-20", start: "08:00", end: "09:00" } }), P({ id: "S31", date: "2026-10-21" })];
  const r = clearActual(d, "S30");
  assert.equal(r.error, undefined);
  assert.deepEqual(sx(r.data, "S30"), P());
  assert.ok(clearActual(d, "S31").error);
  assert.equal(clearActual(d, "S31").data, d);
  assert.match(clearActual(d, "SX").error, /枠 SX がありません/);
  assert.match(clearActual(d, "S1").error, /この枠は実績だけの枠です/);
});

test("sessionKind: actual を持つ予定の枠は actual（過ぎていても未確認にならない）。actual が無く、重なる実績の枠も無い過ぎた予定は unconfirmed。今の形（別の実績の枠が重なる）は planned のまま", () => {
  const p = P();
  assert.equal(sessionKind(P({ actual: { date: "2026-10-20", start: "08:00", end: "09:00" } }), NOW, []), "actual");
  assert.equal(sessionKind(P({ date: "2026-10-22", actual: { date: "2026-10-20", start: "08:00", end: "09:00" } }), NOW, []), "actual", "未来へ動かしても actual");
  assert.equal(sessionKind(p, NOW, []), "unconfirmed");
  assert.equal(sessionKind(p, NOW, [{ date: "2026-10-20", start: "08:30", end: "09:30" }]), "planned");
});

test("addActual・moveSession・resizeSession: 予定の枠の actual と重なる実績だけの枠は置けない（error）", () => {
  const d = load(); d.events = [];
  task(d, "AA-0004").sessions = [P({ actual: { date: "2026-10-20", start: "08:00", end: "09:00" } }), { id: "S31", date: "2026-10-20", start: "09:00", end: "10:00", kind: "actual" }];
  assert.match(addActual(d, "AA-0006", { date: "2026-10-20", start: "08:30", end: "09:00" }, NOW).error, /他の実績の枠（08:00〜09:00）/);
  assert.match(moveSession(d, "S31", { date: "2026-10-20", start: "08:30" }, NOW).error, /他の実績の枠（08:00〜09:00）/);
  const d2 = load(); d2.events = [];
  task(d2, "AA-0004").sessions = [P({ actual: { date: "2026-10-20", start: "10:00", end: "11:00" } }), { id: "S31", date: "2026-10-20", start: "09:00", end: "10:00", kind: "actual" }];
  assert.match(resizeSession(d2, "S31", "10:30", NOW).error, /他の実績の枠（10:00〜11:00）/);
  task(d, "AA-0004").sessions.push({ id: "S32", date: "2026-10-20", start: "12:00", end: "13:00", kind: "planned" });
  assert.equal(moveSession(d, "S32", { date: "2026-10-20", start: "09:30" }, NOW).error, undefined, "実績の無い予定の枠は、実績と重なって動かせる");
});

test("futurePlanned: actual を持つ未来の予定の枠は含まない（actual の無い未来の枠は含む）", () => {
  const d = load();
  const t = d.tasks.find((x) => x.sessions?.some((s) => s.id === "S8"));
  const s8 = t.sessions.find((s) => s.id === "S8");
  s8.date = "2026-10-27"; // 実績を持つ枠を未来の予定へ動かす（actual は残る）
  assert.ok(s8.actual);
  assert.ok(!futurePlanned(d, t.id, NOW).includes("S8"));
  delete s8.actual;
  assert.ok(futurePlanned(d, t.id, NOW).includes("S8"));
});

test("retimeSession: 日付・開始・終了を直す。開始が元の終了より後になるときだけ、終了が期間を保って動く", () => {
  const d = load(); // S5: 10/22 10:00-12:00（予定）
  const a = sess(retimeSession(d, "S5", { date: "2026-10-22", start: "13:00", end: "12:00" }, NOW).data, "S5");
  assert.deepEqual([a.date, a.start, a.end], ["2026-10-22", "13:00", "15:00"], "開始 13:00 が元の終了 12:00 より後: 期間 2 時間を保つ");
  const b = sess(retimeSession(d, "S5", { date: "2026-10-22", start: "11:00", end: "12:00" }, NOW).data, "S5");
  assert.deepEqual([b.start, b.end], ["11:00", "12:00"], "元の終了より前: 終了は変えない");
  const c = sess(retimeSession(d, "S5", { date: "2026-10-23", start: "09:00", end: "10:00" }, NOW).data, "S5");
  assert.deepEqual([c.date, c.start, c.end], ["2026-10-23", "09:00", "10:00"], "終了も打ったときは、打った値");
  assert.equal(sess(d, "S5").start, "10:00", "元のデータは変えない");
  const e = sess(retimeSession(d, "S5", { date: "2026-10-22", start: "23:00", end: "12:00" }, NOW).data, "S5");
  assert.equal(e.end, "23:59", "23:59 で止まる");
});

test("retimeSession: 会議と重なると warning を返す（moveSession と同じ。画面が注意を出せるように）。重ならなければ warning なし", () => {
  const d = load();
  const t = d.tasks.find((x) => (x.sessions ?? []).length === 0 && x.projectId && x.status !== "Done");
  t.sessions = [{ id: "SX", date: "2026-10-21", start: "09:00", end: "09:30", kind: "planned" }];
  d.events = [{ id: "mX", date: "2026-10-21", start: "10:00", end: "11:00", title: "会議X", source: "manual", skip: false, externalId: null, confirmed: false, projectId: null }];
  const NOW0 = { date: "2026-10-20", time: "10:00" };
  const over = retimeSession(d, "SX", { date: "2026-10-21", start: "10:00", end: "10:30" }, NOW0);
  assert.match(over.warning, /会議「会議X」/);
  assert.deepEqual([sess(over.data, "SX").start, sess(over.data, "SX").end], ["10:00", "10:30"], "警告でも保存はする");
  assert.equal(retimeSession(d, "SX", { date: "2026-10-21", start: "09:00", end: "09:45" }, NOW0).warning, undefined);
});

test("retimeSession: 重なり・休みの日・23:59 超え・終了≦開始は例外で、欄の名前が入る。実績つきの枠は「実績修正で実績を外す」を促す例外", () => {
  const d = load();
  assert.throws(() => retimeSession(d, "S20", { date: "2026-10-22", start: "11:00", end: "12:30" }, NOW), /開始・終了: .*重なっています/, "S5（10:00-12:00）と重なる");
  assert.throws(() => retimeSession(d, "S5", { date: "2026-10-24", start: "10:00", end: "12:00" }, NOW), /日付: .*置けません/, "土曜");
  assert.throws(() => retimeSession(d, "S5", { date: "2026-10-22", start: "10:00", end: "10:00" }, NOW), /終了は開始より後/);
  assert.throws(() => retimeSession(d, "S5", { date: "2026-10-22", start: "10:00", end: "24:00" }, NOW), /終了は 23:59 までにしてください/);
  assert.throws(() => retimeSession(d, "S8", { date: "2026-10-15", start: "09:00", end: "10:00" }, NOW), /実績のある枠の予定は変えられません。実績を外すと変えられます/);
  assert.throws(() => retimeSession(d, "S99", { date: "2026-10-22", start: "09:00", end: "10:00" }, NOW), /S99/);
});

// ---- 完了・中止したプロジェクトの読み取り専用（枠の拒否） ----
const LOCK = "完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます";
/** AB を完了にしたデータ。AB-0002 の S20 に実績を付け、プロジェクトが不明な XX-0001 を足す */
const closedData = () => {
  const d = load();
  sess(d, "S20").actual = { date: "2026-10-20", start: "18:00", end: "19:00" };
  d.tasks.push({ ...task(d, "ZZ-0001"), id: "XX-0001", projectId: "XX", sessions: [] });
  d.projects.find((p) => p.id === "AB").status = "完了";
  return d;
};

test("閉じたプロジェクト: 枠の関数は、持ち主のタスクが閉じていれば { data（同じ）, error: lockReason } を返す", () => {
  const d = closedData();
  const before = JSON.stringify(d);
  const rs = [
    addSession(d, "AB-0002", { date: "2026-10-23", start: "09:00", end: "10:00" }),
    addActual(d, "AB-0002", { date: "2026-10-20", start: "09:00", end: "10:00" }, NOW),
    setActual(d, "S5", { date: "2026-10-20", start: "09:00", end: "10:00" }, NOW),
    clearActual(d, "S20"),
    moveSession(d, "S5", { date: "2026-10-23", start: "09:00" }, NOW),
    resizeSession(d, "S5", "12:30", NOW),
  ];
  for (const r of rs) {
    assert.equal(r.data, d);
    assert.equal(r.error, LOCK);
  }
  assert.equal(JSON.stringify(d), before);
});

test("閉じたプロジェクト: retimeSession・removeSession は、既存の形のとおり、lockReason で投げる", () => {
  const d = closedData();
  const before = JSON.stringify(d);
  assert.throws(() => retimeSession(d, "S5", { date: "2026-10-22", start: "10:00", end: "12:30" }, NOW), (e) => e.message === LOCK);
  assert.throws(() => removeSession(d, "S4"), (e) => e.message === LOCK);
  assert.equal(JSON.stringify(d), before);
});

test("閉じたプロジェクト: 進行中・プロジェクトなし・不明なプロジェクトのタスクの枠は、今のまま直せる", () => {
  const d = closedData();
  for (const id of ["ZZ-0001", "XX-0001", "AC-0001"]) assert.equal(addSession(d, id, { date: "2026-10-23", start: "09:00", end: "10:00" }).error, undefined, id);
  assert.equal(moveSession(d, "S3", { date: "2026-10-23", start: "13:00" }, NOW).error, undefined);
  assert.equal(clearActual(d, "S8").error, undefined);
  assert.notEqual(removeSession(d, "S6"), d);
});

test("実績のある予定の枠は、予定の時刻を変えられない（moveSession・resizeSession・retimeSession）。実績を外すと変えられる。実績だけの枠・実績の無い枠は今までどおり", () => {
  const d = load();
  const WHY = "実績のある枠の予定は変えられません。実績を外すと変えられます";
  assert.equal(sess(d, "S8").kind, "planned");
  assert.ok(sess(d, "S8").actual, "S8 は実績つきの予定の枠");
  const m = moveSession(d, "S8", { date: "2026-10-16", start: "09:00" }, NOW);
  assert.equal(m.error, WHY);
  assert.equal(m.data, d);
  const r = resizeSession(d, "S8", "18:00", NOW);
  assert.equal(r.error, WHY);
  assert.equal(r.data, d);
  assert.throws(() => retimeSession(d, "S8", { date: "2026-10-16", start: "09:00", end: "10:00" }, NOW), (e) => e.message === WHY);
  const cleared = clearActual(d, "S8").data;
  assert.equal(moveSession(cleared, "S8", { date: "2026-10-16", start: "09:00" }, NOW).error, undefined, "実績を外すと動かせる");
  assert.equal(resizeSession(d, "S5", "13:00", NOW).error, undefined, "実績の無い枠は今までどおり");
});

test("addSession: 新しい枠の ID は、行き場のない枠（orphanSessions）の ID とも重ならない", () => {
  const d = load();
  d.orphanSessions = [{ id: "S900", date: "2026-10-20", start: "09:00", end: "10:00", kind: "planned", from: "ZZ-0001" }];
  const r = addSession(d, "AA-0005", { date: "2026-10-21", start: "09:00", end: "10:00" });
  assert.ok(!r.error, r.error);
  const out = r.data;
  const ids = [...out.tasks.flatMap((t) => t.sessions), ...out.orphanSessions].map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, ids.join());
  assert.ok(out.tasks.flatMap((t) => t.sessions).some((x) => x.id === "S901"), "最大 + 1");
});

// ---- allowLocked（稼働タブの実績の操作だけが、Done・完了したプロジェクトのロックを越える） ----
import { rankTasks } from "../plugins/project-lens/src/core/schedule.js";
import { validate } from "../plugins/project-lens/src/core/schema.js";
import { workload } from "../plugins/project-lens/src/core/workload.js";

const ALLOW_LOCKED = { allowLocked: true };
const doneTask = () => { const d = load(); const t = task(d, "AA-0004"); t.status = "Done"; t.doneAt = "2026-10-19"; return d; };
const closedProject = (d = load()) => { d.projects.find((p) => p.id === "AA").status = "完了"; return d; };
const SLOT = { date: "2026-10-20", start: "09:00", end: "10:00" };

test("allowLocked: Done のタスクの実績を足せる。status・doneAt・予定の枠は変わらない", () => {
  const d = doneTask();
  task(d, "AA-0004").sessions = [{ id: "S90", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned" }];
  assert.ok(addActual(d, "AA-0004", SLOT, NOW).error);
  const r = addActual(d, "AA-0004", SLOT, NOW, ALLOW_LOCKED);
  assert.equal(r.error, undefined);
  const t = task(r.data, "AA-0004");
  assert.deepEqual([t.status, t.doneAt], ["Done", "2026-10-19"]);
  assert.deepEqual(t.sessions.filter((s) => s.kind === "planned"), [{ id: "S90", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned" }]);
  assert.equal(t.sessions.filter((s) => s.kind === "actual").length, 1);
});

test("allowLocked: 完了したプロジェクトのタスクで、addActual・setActual・clearActual・removeSession・retimeSession が通り、既定では断る", () => {
  const d = closedProject();
  task(d, "AA-0004").sessions = [
    { id: "S91", date: "2026-10-17", start: "10:00", end: "11:00", kind: "planned", actual: { date: "2026-10-17", start: "10:00", end: "11:00" } },
    { id: "S92", date: "2026-10-17", start: "13:00", end: "14:00", kind: "planned" },
    { id: "S93", date: "2026-10-17", start: "15:00", end: "16:00", kind: "actual" },
  ];
  assert.ok(addActual(d, "AA-0004", SLOT, NOW).error);
  assert.equal(addActual(d, "AA-0004", SLOT, NOW, ALLOW_LOCKED).error, undefined);
  assert.ok(setActual(d, "S92", { date: "2026-10-17", start: "13:00", end: "14:00" }, NOW).error);
  assert.equal(setActual(d, "S92", { date: "2026-10-17", start: "13:00", end: "14:00" }, NOW, ALLOW_LOCKED).error, undefined);
  assert.ok(clearActual(d, "S91").error);
  assert.equal(clearActual(d, "S91", ALLOW_LOCKED).error, undefined);
  assert.throws(() => removeSession(d, "S93"));
  assert.equal(sess(removeSession(d, "S93", ALLOW_LOCKED), "S93"), undefined);
  assert.throws(() => retimeSession(d, "S93", { date: "2026-10-17", start: "15:00", end: "16:30" }, NOW));
  assert.equal(sess(retimeSession(d, "S93", { date: "2026-10-17", start: "15:00", end: "16:30" }, NOW, ALLOW_LOCKED).data, "S93").end, "16:30");
});

test("allowLocked: addSession・moveSession・resizeSession は、渡しても断る（引数にない）", () => {
  const d = closedProject();
  task(d, "AA-0004").sessions = [{ id: "S94", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned" }];
  assert.ok(addSession(d, "AA-0004", { date: "2026-10-23", start: "10:00", end: "11:00" }, ALLOW_LOCKED).error);
  assert.ok(moveSession(d, "S94", { date: "2026-10-23", start: "10:00" }, NOW, ALLOW_LOCKED).error);
  assert.ok(resizeSession(d, "S94", "12:00", NOW, ALLOW_LOCKED).error);
});

test("allowLocked: allowDone: false と allowLocked: true を両方渡すと通る（allowLocked が勝つ）", () => {
  const r = addActual(doneTask(), "AA-0004", SLOT, NOW, { allowDone: false, allowLocked: true });
  assert.equal(r.error, undefined);
  const c = addActual(closedProject(), "AA-0004", SLOT, NOW, { allowDone: true });
  assert.ok(c.error, "allowDone は、完了したプロジェクトのロックを越えない");
});

test("allowLocked: Done のタスクの実績で、優先順位の点数・doneAt が変わらず、稼働の集計は実績の分だけ増える", () => {
  const d = doneTask();
  const range = { start: "2026-10-20", end: "2026-10-20" };
  const before = workload(d, range, NOW), scoreBefore = rankTasks(d, NOW.date);
  const a = addActual(d, "AA-0004", SLOT, NOW, ALLOW_LOCKED).data;
  assert.deepEqual(rankTasks(a, NOW.date), scoreBefore, "Done のタスクは優先順位に出ない");
  assert.equal(task(a, "AA-0004").doneAt, "2026-10-19");
  assert.equal(workload(a, range, NOW).total, before.total + 1);
  assert.equal(validate(a, { date: NOW.date, time: NOW.time }).errors.length, 0);
});

test("allowLocked: Done のタスクの未来の予定の枠の実績を外すと validate が警告するので、clearActual は断る。過ぎた枠・Done でないタスクは外せる", () => {
  const d = doneTask();
  const actual = { date: "2026-10-19", start: "10:00", end: "11:00" };
  task(d, "AA-0004").sessions = [
    { id: "S95", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned", actual },
    { id: "S96", date: "2026-10-19", start: "13:00", end: "14:00", kind: "planned", actual: { date: "2026-10-19", start: "13:00", end: "14:00" } },
  ];
  // 外すと警告が出ることの確認（clearActual の規則の根拠）
  const raw = JSON.parse(JSON.stringify(d)); delete task(raw, "AA-0004").sessions[0].actual;
  assert.ok(validate(raw, { date: NOW.date, time: NOW.time }).warnings.some((w) => w.includes("未来の予定枠")));
  const r = clearActual(d, "S95", { ...ALLOW_LOCKED, now: NOW });
  assert.equal(r.error, "未来の予定の枠は外せません");
  assert.equal(clearActual(d, "S96", { ...ALLOW_LOCKED, now: NOW }).error, undefined);
  const open = load(); task(open, "AA-0004").sessions = [{ id: "S95", date: "2026-10-22", start: "10:00", end: "11:00", kind: "planned", actual }];
  assert.equal(clearActual(open, "S95", { ...ALLOW_LOCKED, now: NOW }).error, undefined);
});
