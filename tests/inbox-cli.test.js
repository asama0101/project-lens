import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, rmSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { validate } from "../plugins/project-lens/src/core/schema.js";
import { markApplied } from "../plugins/project-lens/src/core/inbox.js";
import { addDays, dueAfter, today } from "../plugins/project-lens/src/core/dates.js";

import { writeTwo, readTwo, rawTwo } from "./twofiles.js";
import { splitData } from "../plugins/project-lens/src/core/split.js";

const REPO = fileURLToPath(new URL("../plugins/project-lens/", import.meta.url));
const base = mkdtempSync(join(tmpdir(), "project-lens-inbox-"));
after(() => rmSync(base, { recursive: true, force: true }));

let n = 0;
function work() {
  const dir = join(base, String(++n));
  mkdirSync(dir, { recursive: true });
  const data = join(dir, "data.json");
  writeTwo(data, JSON.parse(readFileSync(join(REPO, "data/sample.json"), "utf8")));
  const put = (name, obj) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(obj)); return p; };
  return { data, put, dir, read: () => rawTwo(data), json: () => readTwo(data), write: (d) => writeTwo(data, d) };
}
const CLI = join(REPO, "tools/inbox.js");
const NO_NET = "http://127.0.0.1:1/syukujitsu.csv"; // 祝日の取得先。閉じたポートにして、テストが内閣府のサイトへ出ないようにする
const run = (...args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, PROJECT_LENS_HOLIDAYS_URL: NO_NET } });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* 出力が JSON でないこともある */ }
  return { status: r.status, out, err: r.stderr, raw: r.stdout };
};
const OPS = [
  { op: "moveDue", taskId: "AA-0003", deltaDays: 45 },
  { op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10", predecessors: ["AA-0004"] },
];
/** 依頼 R1 を proposed まで進める */
function proposed(w) {
  assert.equal(run("submit", w.data, "AA", "AA-0003 が 45 日遅れた。疎通確認テストを登録して").status, 0);
  assert.equal(run("claim", w.data, "R1").status, 0);
  const r = run("propose", w.data, "R1", w.put("ops.json", OPS), "--summary", "2 種類の変更案", "--reason", "ベンダーX の納期回答が遅れた", "--cause", "ベンダー");
  assert.equal(r.status, 0, r.err);
  return r;
}

test("submit → get → claim → propose: 提案が書かれ、承認するまで tasks と changeLog は変わらない", () => {
  const w = work();
  const tasksBefore = JSON.stringify(w.json().tasks), logBefore = w.json().changeLog.length;
  const s = run("submit", w.data, "AA", "AA-0003 が 45 日遅れた");
  assert.deepEqual([s.status, s.out.id, s.out.status], [0, "R1", "pending"]);
  const g = run("get", w.data, "R1").out;
  assert.deepEqual([g.id, g.status, g.projectId, g.thread[0].text], ["R1", "pending", "AA", "AA-0003 が 45 日遅れた"]);
  const c = run("claim", w.data, "R1");
  assert.equal(c.out.status, "working");
  const p = proposed(work());
  assert.equal(p.out.status, "proposed");
  assert.deepEqual(p.out.sections.map((x) => x.kind).sort(), ["add", "due"]);
  const w2 = work(); proposed(w2);
  const got = run("get", w2.data, "R1").out;
  assert.deepEqual([got.status, got.proposal.reason, got.proposal.cause, got.proposal.summary], ["proposed", "ベンダーX の納期回答が遅れた", "ベンダー", "2 種類の変更案"]);
  assert.equal(JSON.stringify(w2.json().tasks), tasksBefore);
  assert.equal(w2.json().changeLog.length, logBefore);
});

test("approve: 変更が書かれ、applied（by: claude）。2 回目は終了コード 1 でデータ不変", () => {
  const w = work(); proposed(w);
  const a = run("approve", w.data, "R1");
  assert.equal(a.status, 0, a.err);
  const d = w.json();
  assert.equal(d.tasks.find((t) => t.id === "AA-0003").due, "2026-11-30");
  assert.ok(d.tasks.some((t) => t.title === "疎通確認テスト"));
  assert.deepEqual([d.inbox.requests[0].status, d.inbox.requests[0].result.by], ["applied", "claude"]);
  assert.equal(d.changeLog.at(-1).source, "inbox");
  const before = w.read();
  const again = run("approve", w.data, "R1");
  assert.equal(again.status, 1);
  assert.match(again.err, /applied/);
  assert.equal(w.read(), before);
});

test("approve: HTML で先に applied になっていたら、何も変えず終了コード 1", () => {
  const w = work(); proposed(w);
  w.write(markApplied(w.json(), "R1", { by: "html", summary: "反映しました", now: "2026-10-21T10:00:00.000Z" }));
  const before = w.read();
  const r = run("approve", w.data, "R1");
  assert.equal(r.status, 1);
  assert.equal(w.read(), before);
});

test("propose: 存在しない前のタスクの ops は終了コード 1 で、データは変わらない", () => {
  const w = work();
  run("submit", w.data, "AA", "x"); run("claim", w.data, "R1");
  const before = w.read();
  const r = run("propose", w.data, "R1", w.put("bad.json", [{ op: "addTask", ref: "t1", projectId: "AA", title: "x", due: "2026-12-10", predecessors: ["ZZ-0009"] }]));
  assert.equal(r.status, 1);
  assert.match(r.err, /ZZ-0009/);
  assert.equal(w.read(), before);
});

test("approve: 提案のあとに対象のタスクが変わっていたら、failed にして終了コード 1。再提案で pending に戻せる", () => {
  const w = work(); proposed(w);
  const d = w.json(); d.tasks.find((t) => t.id === "AA-0003").due = "2026-10-20"; w.write(d);
  const r = run("approve", w.data, "R1");
  assert.equal(r.status, 1);
  assert.match(r.err, /データが変わりました/);
  assert.equal(w.json().inbox.requests[0].status, "failed");
  assert.ok(!w.json().tasks.some((t) => t.title === "疎通確認テスト"), "適用されていない");
});

test("approve: 保存済みの提案に、依頼で受けなくなった操作（setStatus）があれば、failed にして終了コード 1。data.json のほかは変わらない", () => {
  const w = work(); proposed(w);
  const d = w.json();
  d.inbox.requests[0].proposal.ops = [{ op: "setStatus", taskId: "AA-0003", status: "Done" }];
  w.write(d);
  const r = run("approve", w.data, "R1");
  assert.equal(r.status, 1);
  assert.match(r.err, /画面で行ってください/);
  const after = w.json();
  assert.equal(after.inbox.requests[0].status, "failed");
  assert.equal(after.tasks.find((t) => t.id === "AA-0003").status, d.tasks.find((t) => t.id === "AA-0003").status);
  assert.deepEqual({ ...after, inbox: null }, { ...d, inbox: null });
});

test("ask・reject・fail の遷移と、状態違い・不明な ID の終了コード", () => {
  const w = work();
  run("submit", w.data, "-", "どれか分からない依頼"); run("claim", w.data, "R1");
  assert.equal(run("ask", w.data, "R1", "どのプロジェクトですか").out.status, "question");
  assert.equal(run("reject", w.data, "R1").out.status, "rejected");
  run("submit", w.data, "AA", "削除して"); run("claim", w.data, "R2");
  assert.equal(run("fail", w.data, "R2", "削除は依頼できません").out.status, "failed");
  assert.equal(run("claim", w.data, "R1").status, 1, "rejected は claim できない");
  assert.equal(run("get", w.data, "R9").status, 1);
  assert.equal(run("nope", w.data).status, 2);
  assert.equal(run().status, 2);
});

/** wait を起動して、終了まで標準出力の JSON 行を集める */
function startWait(w, extra = []) {
  const child = spawn(process.execPath, [CLI, "wait", w.data, "--interval", "150", ...extra], { encoding: "utf8" });
  let buf = "";
  child.stdout.on("data", (c) => { buf += c; });
  const guard = setTimeout(() => child.kill(), 20000); // 止まらないときは、ハングさせずにテストを失敗させる
  const done = new Promise((res) => child.on("exit", () => { clearTimeout(guard); res(buf.split("\n").filter(Boolean).map((l) => JSON.parse(l))); }));
  return { child, done };
}

test("wait: 起動時に pending の依頼を request イベントで出し、見ている印（watching.at）を書き、timeout で終わる", async () => {
  const w = work();
  run("submit", w.data, "AA", "先に届いていた依頼");
  const ev = await startWait(w, ["--timeout", "2"]).done;
  assert.ok(ev.some((e) => e.event === "request" && e.id === "R1" && e.status === "pending"), JSON.stringify(ev));
  assert.equal(ev.at(-1).event, "end");
  assert.ok(Date.now() - Date.parse(w.json().inbox.watching.at) < 30000);
});

test("wait: 見ている印を書けない（検証に通らない）ときは、標準エラーに理由を 1 回だけ出し、依頼の検出は止めない", async () => {
  const w = work();
  run("submit", w.data, "AA", "先に届いていた依頼");
  const d = w.json(); d.tasks[0].projectId = "ZZ"; writeTwo(w.data, d); // 検証に通らない
  const child = spawn(process.execPath, [CLI, "wait", w.data, "--interval", "150", "--timeout", "2"], { encoding: "utf8" });
  let out = "", err = "";
  child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { err += c; });
  await new Promise((res) => child.on("exit", res));
  const lines = err.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 1, err);
  assert.match(lines[0], /^見張りの印を書けませんでした: .*ZZ/);
  assert.ok(out.includes('"event":"request"') && out.includes('"event":"end"'), out);
});

test("wait: 印の書き込みが失敗したら、次の回に試し直す（30 秒を待たない）。同じ理由は 1 回だけ知らせる", async () => {
  const w = work();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const good = w.json();
  const bad = structuredClone(good); bad.tasks[0].projectId = "ZZ"; writeTwo(w.data, bad); // 検証に通らない
  const child = spawn(process.execPath, [CLI, "wait", w.data, "--interval", "150", "--timeout", "4"], { encoding: "utf8" });
  let out = "", err = "";
  child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { err += c; });
  const exited = new Promise((res) => child.on("exit", res));
  const failed = () => err.split(/\r?\n/).filter((l) => /^見張りの印を書けませんでした: /.test(l));
  await sleep(600);
  assert.equal(w.json().inbox?.watching?.at, undefined, "直す前は印がない");
  assert.equal(failed().length, 1, err); // 何回も試しても、同じ理由は 1 行だけ
  writeTwo(w.data, good); // 直す
  const t0 = Date.now();
  let at;
  while (Date.now() - t0 < 1500 && !(at = w.json().inbox?.watching?.at)) await sleep(100);
  assert.ok(at, "直したあと 1.5 秒以内に印が書かれる（30 秒を待たない）");
  await exited;
  assert.equal(failed().length, 1, err);
  assert.ok(out.includes('"event":"end"'), out);
});

test("wait: 起動後にデータが壊れたら、理由を標準エラーに 1 回だけ出し、直ったあとに壊れたら もう一度出す。依頼の検出と終了は止めない", async () => {
  const w = work();
  const orig = w.json();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const child = spawn(process.execPath, [CLI, "wait", w.data, "--interval", "150", "--timeout", "8"], { encoding: "utf8" }); // 操作の合計（約 3〜4 秒。submit の起動が遅い CI も含む）に、余裕を持たせる
  let out = "", err = "";
  child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { err += c; });
  const exited = new Promise((res) => child.on("exit", res));
  const unreadable = () => err.split(/\r?\n/).filter((l) => /^見張りがデータを読めません: /.test(l));
  await sleep(500);
  assert.equal(unreadable().length, 0, err);
  writeFileSync(w.data, "{"); // 壊す
  await sleep(600); // 確認の間隔（150ms）を何回も越える
  const first = unreadable().length; // 書く途中を読んだ一瞬の別の理由が、1 行増えることはある（Windows の書き込みは、空にしてから書く）
  assert.ok(first >= 1 && first <= 2, err);
  await sleep(600); // 壊れたままなら、確認が何回あっても、行は増えない（同じ理由は 1 回だけ）
  assert.equal(unreadable().length, first, err);
  w.write(orig); // 直す
  assert.equal(run("submit", w.data, "AA", "壊れたあとの依頼").status, 0);
  await sleep(400);
  assert.ok(out.includes('"event":"request"'), out); // 検出は止まっていない
  const before = unreadable().length;
  writeFileSync(w.data, "{"); // もう一度壊す
  await sleep(600);
  assert.ok(unreadable().length > before, err); // 読めた回でリセットされているので、もう一度出る
  await exited;
  assert.ok(out.trim().split("\n").at(-1).includes('"event":"end"'), out); // 読めなくても、timeout で終わる
});

test("wait: 待っている間に届いた依頼を出す。提案の承認（decision）は出さない", async () => {
  const w = work();
  const { done } = startWait(w, ["--timeout", "5"]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(700);
  assert.equal(run("submit", w.data, "AA", "AA-0003 が 45 日遅れた").status, 0);
  await sleep(600); // pending のまま、wait の確認の間隔（150ms）を越える
  assert.equal(run("claim", w.data, "R1").status, 0);
  assert.equal(run("propose", w.data, "R1", w.put("ops.json", OPS), "--cause", "ベンダー").status, 0);
  await sleep(600); // proposed のまま、確認の間隔を越える
  assert.equal(run("approve", w.data, "R1").status, 0);
  const ev = await done;
  assert.ok(ev.some((e) => e.event === "request" && e.id === "R1"), JSON.stringify(ev));
  assert.ok(!ev.some((e) => e.event === "decision"), JSON.stringify(ev));
});

test("submit --working: working の依頼ができ、businessDays 入りの propose → approve で登録される。wait は request として知らせない", async () => {
  const w = work();
  const s = run("submit", w.data, "AA", "文章の要約", "--working");
  assert.equal(s.status, 0, s.err);
  assert.equal(s.out.status, "working");
  const ops = [{ op: "addTask", ref: "t1", projectId: "AA", title: "文章から登録", businessDays: 10, predecessors: ["AA-0004"] }];
  const p = run("propose", w.data, "R1", w.put("ops.json", ops), "--summary", "仮日程の案");
  assert.equal(p.status, 0, p.err);
  const proposed = w.json().inbox.requests[0].proposal;
  assert.ok(proposed.ops[0].due && !("businessDays" in proposed.ops[0]));
  assert.equal(run("approve", w.data, "R1").status, 0);
  const t = w.json().tasks.find((x) => x.title === "文章から登録");
  assert.equal(t.due, proposed.ops[0].due);
  assert.equal(t.due, "2026-12-11");
  const w2 = work();
  run("submit", w2.data, "AA", "横取りされない依頼", "--working");
  const ev = await startWait(w2, ["--timeout", "1"]).done;
  assert.ok(!ev.some((e) => e.event === "request"), JSON.stringify(ev));
});

test("propose: addTask・moveDue 以外の操作（setStatus など）は終了コード 1 で、画面で行うよう伝え、データは変わらない", () => {
  const w = work();
  run("submit", w.data, "-", "AA-0003 を完了にして", "--working");
  const before = w.read();
  for (const op of [{ op: "setStatus", taskId: "AA-0003", status: "Done" }, { op: "addProject", ref: "p1", name: "x" }, { op: "removeTask", taskId: "AA-0007" }]) {
    const r = run("propose", w.data, "R1", w.put("ops.json", [op]));
    assert.equal(r.status, 1, op.op);
    assert.match(r.err, new RegExp(`この操作は依頼では受けられません: ${op.op}（画面で行ってください）`));
  }
  assert.equal(w.read(), before);
});

test("propose は、提案済みの依頼にもう一度できる（直した ops で差し替わり、approve は直した方を反映する）", () => {
  const w = work();
  run("submit", w.data, "AA", "文章の要約", "--working");
  const ops = (businessDays) => [{ op: "addTask", ref: "t1", projectId: "AA", title: "再提案のタスク", businessDays, predecessors: ["AA-0004"] }];
  assert.equal(run("propose", w.data, "R1", w.put("o1.json", ops(10))).status, 0);
  const again = run("propose", w.data, "R1", w.put("o2.json", ops(3)));
  assert.equal(again.status, 0, again.err);
  assert.equal(run("approve", w.data, "R1").status, 0);
  assert.equal(w.json().tasks.find((x) => x.title === "再提案のタスク").due, "2026-12-02");
});

test("propose: moveDue と businessDays 指定の addTask の併用は、終了コード 1 で、データは変わらない", () => {
  const w = work();
  run("submit", w.data, "AA", "x"); run("claim", w.data, "R1");
  const before = w.read();
  const ops = [{ op: "moveDue", taskId: "AA-0004", deltaDays: 10 }, { op: "addTask", ref: "t1", projectId: "AA", title: "併用", businessDays: 3, predecessors: ["AA-0004"] }];
  const r = run("propose", w.data, "R1", w.put("both.json", ops));
  assert.equal(r.status, 1);
  assert.match(r.err, /moveDue.*businessDays/);
  assert.equal(w.read(), before);
});

// --- propose: 営業日で期限を置くとき、日本の祝日が未取得・古い・範囲外なら取得する（取れなくても提案は止めない）
/** 内閣府の一覧の形で祝日を返すサーバー（名前は ASCII。Shift_JIS の部分集合なので復号できる）。呼ばれた回数を数える */
async function holidayServer(status, dates = []) {
  const s = { hits: 0 };
  const body = `date,name\r\n${dates.map((d) => `${d.replaceAll("-", "/")},test\r\n`).join("")}`;
  const server = createServer((req, res) => { s.hits++; res.writeHead(status, { "content-type": "text/csv" }); res.end(status === 200 ? body : "error"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  s.url = `http://127.0.0.1:${server.address().port}/syukujitsu.csv`;
  s.close = () => new Promise((r) => server.close(r));
  return s;
}
const runWith = (url, ...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, PROJECT_LENS_HOLIDAYS_URL: url } });
  let out = "", err = "";
  p.stdout.on("data", (c) => (out += c));
  p.stderr.on("data", (c) => (err += c));
  p.on("close", (status) => { let json = null; try { json = JSON.parse(out); } catch { /* JSON でない */ } resolve({ status, out: json, err }); });
});
const NEXT_BD = dueAfter(today(), 1); // 今日の次の平日（この日を祝日にする）
const FAR = addDays(today(), 400); // 一覧の末尾（範囲が足りている状態にする）
const BD_OPS = [{ op: "addTask", ref: "t1", projectId: "AA", title: "営業日の登録", businessDays: 1 }]; // 前のタスクなし → 今日から 1 営業日
const addDue = (r) => r.out.sections.find((s) => s.kind === "add").rows[0].due;
const ready = (w) => { run("submit", w.data, "AA", "x", "--working"); return w; };

test("propose(businessDays): 祝日が未取得・取得から 30 日超・範囲外（今日の取得でない）なら取得して保存し、期限が祝日を飛ばす", async () => {
  const stale = { fetchedAt: addDays(today(), -31), source: "u", dates: [{ date: FAR, name: "x" }] };
  const short = { fetchedAt: addDays(today(), -5), source: "u", dates: [{ date: addDays(today(), -1), name: "x" }] }; // 一覧が昨日で終わっている
  for (const nh of [undefined, stale, short]) {
    const w = ready(work());
    if (nh) w.write({ ...w.json(), settings: { ...w.json().settings, nationalHolidays: nh } });
    const s = await holidayServer(200, [NEXT_BD, FAR]);
    const r = await runWith(s.url, "propose", w.data, "R1", w.put("bd.json", BD_OPS));
    await s.close();
    assert.equal(r.status, 0, r.err);
    assert.equal(s.hits, 1);
    assert.deepEqual(w.json().settings.nationalHolidays.dates, [{ date: NEXT_BD, name: "test" }, { date: FAR, name: "test" }]);
    assert.equal(addDue(r), dueAfter(NEXT_BD, 1), "祝日にした日を飛ばす");
    assert.deepEqual(r.out.warnings, []);
    assert.equal(w.json().inbox.requests[0].proposal.sections.find((x) => x.kind === "add").rows[0].due, dueAfter(NEXT_BD, 1), "保存した提案も同じ");
  }
});

test("propose(splitTask の businessDays): addTask と同じく、祝日を取得してから営業日を数える（失敗したときは warnings）", async () => {
  const w = ready(work());
  const ops = [{ op: "splitTask", taskId: "AA-0005", parts: [{ title: "前半" }, { title: "後半", businessDays: 3 }] }];
  const s = await holidayServer(500);
  const r = await runWith(s.url, "propose", w.data, "R1", w.put("split.json", ops));
  await s.close();
  assert.equal(r.status, 0, r.err);
  assert.ok(r.out.warnings.some((x) => x.includes("祝日を取得できませんでした")), JSON.stringify(r.out.warnings));
});

test("propose(businessDays): 取得に失敗しても提案は作られ、warnings に書かれ、祝日は保存されない", async () => {
  const w = ready(work());
  const s = await holidayServer(500);
  const r = await runWith(s.url, "propose", w.data, "R1", w.put("bd.json", BD_OPS));
  await s.close();
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out.status, "proposed");
  assert.ok(r.out.warnings.some((x) => x.includes("祝日を取得できませんでした")), JSON.stringify(r.out.warnings));
  assert.equal(w.json().settings.nationalHolidays, undefined);
  assert.equal(addDue(r), NEXT_BD);
});

test("propose: businessDays の無い提案は祝日を取得しない。今日取得済みで範囲外のときも取得せず、範囲の注意だけ出す", async () => {
  const s = await holidayServer(200, [NEXT_BD, FAR]);
  const w1 = ready(work());
  const r1 = await runWith(s.url, "propose", w1.data, "R1", w1.put("ops.json", OPS));
  assert.equal(r1.status, 0, r1.err);
  const w2 = ready(work());
  const yesterday = addDays(today(), -1);
  w2.write({ ...w2.json(), settings: { ...w2.json().settings, nationalHolidays: { fetchedAt: today(), source: "u", dates: [{ date: yesterday, name: "x" }] } } });
  const r2 = await runWith(s.url, "propose", w2.data, "R1", w2.put("bd.json", BD_OPS));
  await s.close();
  assert.equal(r2.status, 0, r2.err);
  assert.equal(s.hits, 0);
  assert.deepEqual(r2.out.warnings, [`祝日の一覧は ${yesterday} までです。それ以降は手動登録の休みだけで計算しています`]);
  assert.equal(addDue(r2), NEXT_BD);
});

test("propose(businessDays): 土日祝を営業日に数える設定がオンなら、祝日を取得せず（取得先が壊れていても注意なし）、土日を飛ばさず、手動の休みは飛ばす", async () => {
  // 前のタスク AA-0004 の期限は 2026-11-27（金）。実行する日に左右されないよう、この日から数える
  const FRI_OPS = [{ op: "addTask", ref: "t1", projectId: "AA", title: "営業日の登録", businessDays: 1, predecessors: ["AA-0004"] }];
  const s = await holidayServer(500);
  const w = ready(work());
  assert.equal(w.json().tasks.find((t) => t.id === "AA-0004").due, "2026-11-27");
  w.write({ ...w.json(), settings: { ...w.json().settings, countWeekendsAndHolidays: true } });
  const r = await runWith(s.url, "propose", w.data, "R1", w.put("bd.json", FRI_OPS));
  assert.equal(r.status, 0, r.err);
  assert.equal(s.hits, 0, "取得しない");
  assert.deepEqual(r.out.warnings, []);
  assert.equal(w.json().settings.nationalHolidays, undefined);
  assert.equal(addDue(r), "2026-11-28", "金曜の次の 1 営業日は土曜（オフなら 2026-11-30）");
  const w2 = ready(work());
  w2.write({ ...w2.json(), settings: { ...w2.json().settings, countWeekendsAndHolidays: true, holidays: [{ date: "2026-11-28", kind: "有給" }] } });
  const r2 = await runWith(s.url, "propose", w2.data, "R1", w2.put("bd.json", FRI_OPS));
  await s.close();
  assert.equal(r2.status, 0, r2.err);
  assert.equal(addDue(r2), "2026-11-29", "手動の休みは飛ばす");
});

test("addTask の checklist: propose → approve で、項目つきでタスクが登録される", () => {
  const ops = [{ op: "addTask", ref: "t1", projectId: "AA", title: "疎通確認テスト", due: "2026-12-10", checklist: ["ping", "tracert"] }];
  const w = work();
  assert.equal(run("submit", w.data, "AA", "疎通確認テストを登録して").status, 0);
  assert.equal(run("claim", w.data, "R1").status, 0);
  const p = run("propose", w.data, "R1", w.put("ops.json", ops), "--summary", "登録", "--reason", "依頼", "--cause", "社内");
  assert.equal(p.status, 0, p.err);
  assert.deepEqual(p.out.sections.map((x) => x.kind), ["add"]);
  const a = run("approve", w.data, "R1");
  assert.equal(a.status, 0, a.err);
  const d = w.json();
  assert.deepEqual(d.tasks.find((t) => t.title === "疎通確認テスト").checklist.map((c) => c.text), ["ping", "tracert"]);
  assert.deepEqual(validate(d).errors, []);
});

test("値を取るフラグ（--summary など）に値が無いときは、使い方の誤りとして終了コード 2 で止まる。何も書かない", () => {
  const w = work();
  const before = rawTwo(w.data);
  const r = run("propose", w.data, "R1", w.put("ops.json", OPS), "--summary");
  assert.equal(r.status, 2);
  assert.match(r.err, /--summary の値がありません/);
  assert.equal(rawTwo(w.data), before);
});

test("wait: 見ている印を書けない（data.json が検証に通らない）ときも、warn イベントは出さない", async () => {
  const w = work();
  const bad = w.json();
  bad.tasks[0].status = "壊れた状態";
  w.write(bad);
  const ev = await startWait(w, ["--timeout", "1"]).done;
  assert.ok(!ev.some((e) => e.event === "warn"), JSON.stringify(ev));
  assert.equal(ev.at(-1).event, "end");
});

// ---- 見ている印を見て、二重起動を防ぐ ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 個人ファイルの印を書く（置き換えで書くので、wait の読み取りと重なっても途中の中身を読ませない。重なって置き換えに失敗した回は、次の回に任せる） */
function setMark(w, at) {
  const p = join(w.dir, "personal.json"), tmp = p + ".test.tmp";
  const d = JSON.parse(readFileSync(p, "utf8"));
  d.inbox = { requests: [], ...d.inbox, watching: { at } };
  writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n");
  try { renameSync(tmp, p); } catch { /* 読まれている最中 */ }
}
const SHORT = ["--fresh", "1", "--recheck", "0.2"];

test("wait: 新しい印が書かれ続けている間は、started も request も出さず、待ちの上限で already_running を出して終わる。印は書き換えない", async () => {
  const w = work();
  run("submit", w.data, "AA", "先に届いていた依頼");
  let last = new Date().toISOString();
  setMark(w, last);
  const bakBefore = existsSync(join(w.dir, "personal.json.bak")) ? readFileSync(join(w.dir, "personal.json.bak"), "utf8") : null;
  const beat = setInterval(() => { const at = new Date().toISOString(); setMark(w, at); last = at; }, 200);
  const t0 = Date.now();
  let ev;
  try { ev = await startWait(w, [...SHORT, "--startwait", "2", "--timeout", "1"]).done; } finally { clearInterval(beat); }
  const took = Date.now() - t0;
  assert.deepEqual(ev, [{ event: "already_running" }]);
  assert.ok(took >= 2000 && took <= 5000, `${took}ms`);
  assert.ok(Date.parse(w.json().inbox.watching.at) >= Date.parse(last) - 1, "wait が印を書き換えていない");
  const bakAfter = existsSync(join(w.dir, "personal.json.bak")) ? readFileSync(join(w.dir, "personal.json.bak"), "utf8") : null;
  assert.equal(bakAfter, bakBefore);
});

test("wait: 新しい印を 1 回だけ書いて止めると、古くなったあとに started を出し、そのあとに request を出す", async () => {
  const w = work();
  run("submit", w.data, "AA", "先に届いていた依頼");
  setMark(w, new Date().toISOString());
  const t0 = Date.now();
  const child = startWait(w, [...SHORT, "--startwait", "4", "--timeout", "1"]);
  let startedAt = null;
  child.child.stdout.on("data", () => { startedAt ??= Date.now(); });
  const ev = await child.done;
  assert.equal(ev[0].event, "started", JSON.stringify(ev));
  assert.ok(ev.some((e) => e.event === "request" && e.id === "R1"), JSON.stringify(ev));
  assert.ok(ev.findIndex((e) => e.event === "request") > 0);
  assert.equal(ev.at(-1).event, "end");
  assert.ok(!ev.some((e) => e.event === "already_running"));
  assert.ok(startedAt - t0 >= 800, `${startedAt - t0}ms`);
});

for (const [name, mark] of [["ない", null], ["60 秒より古い", -61000], ["5 分より先の未来", 6 * 60 * 1000], ["日時として読めない", "きのう"]]) {
  test(`wait: 印が${name}ときは、待たずに started を出す`, async () => {
    const w = work();
    run("submit", w.data, "AA", "依頼");
    if (mark !== null) setMark(w, typeof mark === "number" ? new Date(Date.now() + mark).toISOString() : mark);
    const t0 = Date.now();
    const ev = await startWait(w, ["--timeout", "1"]).done;
    assert.equal(ev[0].event, "started", JSON.stringify(ev));
    assert.ok(Date.now() - t0 <= 5000 + 1000, "待たずに始まる（timeout の 1 秒を含めて）");
    assert.deepEqual(Object.keys(w.json().inbox.watching), ["at"]);
    assert.ok(Date.now() - Date.parse(w.json().inbox.watching.at) < 30000, "自分の印に書き換わっている");
  });
}

/** wait を起動して、イベントごとに受け取った時刻（起動からの ms）を集める */
function startWaitTimed(w, extra) {
  const t0 = Date.now(), times = {};
  const child = startWait(w, extra);
  let buf = "";
  child.child.stdout.on("data", (c) => {
    buf += c;
    const lines = buf.split("\n"); buf = lines.pop();
    for (const l of lines.filter(Boolean)) times[JSON.parse(l).event] ??= Date.now() - t0;
  });
  return { ...child, times, code: new Promise((res) => child.child.on("exit", res)) };
}

test("wait: 待っている間に個人ファイルが読めなくなっても落ちず、読めない回は「まだ新しい」とみなす（印が新しいうちは started を出さない）", async () => {
  const w = work();
  const pp = join(w.dir, "personal.json");
  setMark(w, new Date().toISOString());
  const good = readFileSync(pp, "utf8");
  const child = startWaitTimed(w, ["--fresh", "3", "--startwait", "6", "--recheck", "0.2", "--timeout", "1"]); // 印は 3 秒新しい。壊す窓（1.0〜1.6 秒）は、その中で、子の起動より後
  await sleep(1000); writeFileSync(pp, "{");
  await sleep(600); writeFileSync(pp, good);
  const ev = await child.done;
  assert.equal(await child.code, 0);
  assert.equal(ev[0].event, "started", JSON.stringify(ev));
  assert.ok(child.times.started >= 2500, `読めない回を古い扱いにすると、1.0 秒あたりで始まってしまう: ${child.times.started}ms`);
});

test("wait: --timeout は started から数える（待ちの間に過ぎても、待ちは打ち切らない）", async () => {
  const w = work();
  setMark(w, new Date().toISOString());
  const child = startWaitTimed(w, ["--fresh", "2", "--startwait", "4", "--recheck", "0.2", "--timeout", "1"]);
  const ev = await child.done;
  assert.deepEqual(ev.map((e) => e.event), ["started", "end"], JSON.stringify(ev));
  assert.ok(child.times.started >= 1500, `${child.times.started}ms`);
  assert.ok(child.times.end - child.times.started >= 900, `起動から数えると、started の直後に end が出る: ${child.times.end - child.times.started}ms`);
});

test("wait: --fresh・--startwait・--recheck は 0 より大きい数。違えば終了コード 2", () => {
  const w = work();
  for (const f of ["--fresh", "--startwait", "--recheck"]) {
    for (const v of ["0", "x"]) {
      const r = spawnSync(process.execPath, [CLI, "wait", w.data, f, v, "--timeout", "1"], { encoding: "utf8", timeout: 20000 });
      assert.equal(r.status, 2, `${f} ${v}`);
      assert.match(r.stderr, new RegExp(`${f} は 0 より大きい数にしてください`));
    }
  }
});

test("wait: 存在しないパス・壊れたファイルは、黙って待ち続けず、終了コード 1 で理由を出す。--timeout が数でなければ終了コード 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-wait-"));
  try {
    const run = (...a) => spawnSync(process.execPath, [join(REPO, "tools/inbox.js"), "wait", ...a], { encoding: "utf8", timeout: 20000 });
    const missing = run(join(dir, "nothing.json"), "--timeout", "2");
    assert.equal(missing.status, 1, `${missing.signal ?? ""}${missing.stderr}`);
    assert.ok(missing.stderr.length > 0);
    const broken = join(dir, "broken.json");
    writeFileSync(broken, "{ これは JSON ではない");
    assert.equal(run(broken, "--timeout", "2").status, 1);
    const ok = join(dir, "ok.json");
    copyFileSync(join(REPO, "data/sample.json"), ok);
    assert.equal(run(ok, "--timeout", "abc").status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** 分割したサンプルの共有ファイルの中身（sample.json はそのままでは、作業枠・予定を含む旧形式の data.json として読まれない） */
const sharedText = () => JSON.stringify(splitData(JSON.parse(readFileSync(join(REPO, "data/sample.json"), "utf8"))).shared);

test("CLI は、BOM 付きの data.json も読める（画面は BOM を除いて開くので、そろえる）", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-bom-"));
  try {
    const p = join(dir, "bom.json");
    writeFileSync(p, "﻿" + sharedText());
    const r = spawnSync(process.execPath, [join(REPO, "tools/inbox.js"), "get", p, "R1"], { encoding: "utf8" });
    assert.equal(r.status, 1, "依頼 R1 が無いので終了コード 1。BOM で JSON が読めなければ、別の文言になる");
    assert.match(r.stderr, /依頼 R1 がありません/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("wait: --interval が 0 以下なら終了コード 2（CPU を使い続ける間隔にしない）。validate.js は BOM 付きの data.json も読める", () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-wait2-"));
  try {
    const ok = join(dir, "ok.json");
    copyFileSync(join(REPO, "data/sample.json"), ok);
    assert.equal(spawnSync(process.execPath, [join(REPO, "tools/inbox.js"), "wait", ok, "--interval", "0", "--timeout", "1"], { encoding: "utf8", timeout: 20000 }).status, 2);
    const bom = join(dir, "bom.json");
    writeFileSync(bom, "﻿" + sharedText());
    const v = spawnSync(process.execPath, [join(REPO, "tools/validate.js"), bom], { encoding: "utf8" });
    assert.equal(v.status, 0, v.stdout + v.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- 共有ファイル（data.json）と個人ファイル（personal.json） ----
const rdJson = (p) => JSON.parse(readFileSync(p, "utf8"));

test("2 ファイル: 依頼（inbox）は personal.json、タスクの変更は data.json に入る", () => {
  const w = work(), pp = join(w.dir, "personal.json");
  proposed(w);
  assert.equal(rdJson(pp).inbox.requests[0].status, "proposed");
  assert.equal("inbox" in rdJson(w.data), false);
  const a = run("approve", w.data, "R1");
  assert.equal(a.status, 0, a.err);
  assert.equal(rdJson(pp).inbox.requests[0].status, "applied");
  assert.equal(rdJson(w.data).tasks.find((t) => t.id === "AA-0003").due, "2026-11-30");
  assert.ok(rdJson(w.data).changeLog.at(-1).source === "inbox");
});

test("--mine: 別の場所の個人ファイルが読み書きされ、既定の personal.json は変わらない", () => {
  const w = work(), pp = join(w.dir, "personal.json"), other = join(w.dir, "elsewhere.json");
  copyFileSync(pp, other); rmSync(pp);
  const s = run("submit", w.data, "AA", "別の場所へ", "--mine", other);
  assert.equal(s.status, 0, s.err);
  assert.equal(rdJson(other).inbox.requests[0].thread[0].text, "別の場所へ");
  assert.equal(run("get", w.data, "R1", "--mine", other).out.id, "R1");
  assert.equal(run("claim", "--mine", other, w.data, "R1").status, 0, "--mine は位置引数の前でもよい");
  assert.equal(existsSync(pp), false, "既定の場所に新しく作らない");
});

test("--mine の指定先が無い: 終了コード 1 で理由を出し、何も作らない（wait も最初に止まる）", () => {
  const w = work(), pp = join(w.dir, "personal.json"), nope = join(w.dir, "nope.json");
  const before = w.read();
  for (const args of [["submit", w.data, "AA", "x"], ["get", w.data, "R1"], ["claim", w.data, "R1"]]) {
    const r = run(...args, "--mine", nope);
    assert.equal(r.status, 1, args[0]);
    assert.match(r.err, /個人ファイル .*nope\.json がありません。--mine の指定を確かめてください/);
  }
  const wr = spawnSync(process.execPath, [CLI, "wait", w.data, "--mine", nope, "--timeout", "1"], { encoding: "utf8", timeout: 20000 });
  assert.equal(wr.status, 1);
  assert.match(wr.stderr, /--mine の指定を確かめてください/);
  assert.equal(existsSync(nope), false);
  assert.equal(w.read(), before);
});

test("wait: 見ている印は personal.json に書かれ、data.json は変わらない", () => {
  const w = work(), shared = readFileSync(w.data, "utf8");
  const r = spawnSync(process.execPath, [CLI, "wait", w.data, "--interval", "150", "--timeout", "1"], { encoding: "utf8", timeout: 20000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(rdJson(join(w.dir, "personal.json")).inbox.watching.at);
  assert.equal(readFileSync(w.data, "utf8"), shared);
});

test("propose setProject → approve --choice: 候補を選んで承認すると、そのタスクのプロジェクトが変わる。複数候補で --choice が無い・範囲外なら終了コード 1 でデータ不変", () => {
  const w = work();
  run("submit", w.data, "-", "ZZ-0001 のプロジェクト候補"); run("claim", w.data, "R1");
  const ops = [{ op: "setProject", taskId: "ZZ-0001", projectId: "AC", reason: "VPN の問い合わせ" }, { op: "setProject", taskId: "ZZ-0001", projectId: "AB", reason: "回線" }];
  const p = run("propose", w.data, "R1", w.put("ops.json", ops), "--summary", "候補 2 件");
  assert.equal(p.status, 0, p.err);
  assert.deepEqual(p.out.sections.map((s) => s.kind), ["project"]);
  assert.equal(w.json().tasks.find((t) => t.id === "ZZ-0001").projectId, null, "承認前は変わらない");
  const before = w.read();
  for (const extra of [[], ["--choice", "3"], ["--choice", "x"]]) {
    const r = run("approve", w.data, "R1", ...extra);
    assert.equal(r.status, 1, extra.join(" "));
    assert.match(r.err, /候補/);
    assert.equal(w.read(), before);
  }
  const a = run("approve", w.data, "R1", "--choice", "2");
  assert.equal(a.status, 0, a.err);
  assert.equal(w.json().tasks.find((t) => t.id === "ZZ-0001").projectId, "AB");
  assert.equal(w.json().inbox.requests[0].status, "applied");
});

test("propose setProject: プロジェクトのあるタスクには終了コード 1 で、データは変わらない", () => {
  const w = work();
  run("submit", w.data, "-", "x"); run("claim", w.data, "R1");
  const before = w.read();
  const r = run("propose", w.data, "R1", w.put("ops.json", [{ op: "setProject", taskId: "AA-0003", projectId: "AB" }]));
  assert.equal(r.status, 1);
  assert.match(r.err, /すでにプロジェクト/);
  assert.equal(w.read(), before);
});

test("propose: 完了したプロジェクトへの依頼は、終了コード 1 で、標準エラーに理由（データは変わらない）", () => {
  const w = work();
  const d = w.json(); d.projects.find((p) => p.id === "AA").status = "完了"; w.write(d);
  assert.equal(run("submit", w.data, "AA", "AA-0003 が遅れた").status, 0);
  assert.equal(run("claim", w.data, "R1").status, 0);
  const before = w.read();
  const r = run("propose", w.data, "R1", w.put("ops.json", [{ op: "moveDue", taskId: "AA-0003", deltaDays: 5 }]), "--summary", "s", "--reason", "r", "--cause", "ベンダー");
  assert.equal(r.status, 1);
  assert.match(r.err, /プロジェクト AA は完了しているので/);
  assert.equal(w.read(), before);
});

test("2 ファイル: 個人ファイルの running は、承認の書き込みのあとも残る", () => {
  const w = work(), pp = join(w.dir, "personal.json");
  const running = { kind: "task", taskId: "AA-0003", date: "2026-10-20", start: "09:00" };
  writeFileSync(pp, JSON.stringify({ ...rdJson(pp), running }));
  proposed(w);
  const a = run("approve", w.data, "R1");
  assert.equal(a.status, 0, a.err);
  assert.deepEqual(rdJson(pp).running, running);
  assert.equal("running" in rdJson(w.data), false);
});

test("suggest-rules: プロジェクト未設定のこれからの会議があれば規則の提案の依頼を積み、同じ集合・終わっていない同種の依頼があるときは積まない", () => {
  const w = work();
  const d = w.json();
  d.events = d.events.map((e) => (e.projectId ? e : { ...e, date: "2099-01-01" }));
  w.write(d);
  const a = run("suggest-rules", w.data);
  assert.equal(a.status, 0, a.err);
  assert.equal(a.out.id, "R1");
  const req = w.json().inbox.requests[0];
  assert.equal(req.status, "pending");
  assert.match(req.thread[0].text, /^会議の規則の提案\[#\w+\]（自動）/);
  assert.match(req.thread[0].text, /部内会議/);
  assert.equal(run("suggest-rules", w.data).out.id, null, "終わっていない同種の依頼がある");
  assert.equal(run("reject", w.data, "R1").status, 0);
  const again = run("suggest-rules", w.data);
  assert.equal(again.out.id, null);
  assert.match(again.out.reason, /すでに依頼/);
});

test("suggest-rules: 未設定の会議がなければ、何も積まない", () => {
  const w = work();
  const d = w.json();
  d.events = d.events.map((e) => ({ ...e, projectId: "AA" }));
  w.write(d);
  const r = run("suggest-rules", w.data);
  assert.equal(r.out.id, null);
  assert.equal(w.json().inbox?.requests?.length ?? 0, 0);
});

const CHASE = join(REPO, "tools/chase.js");
const chase = (input, ...args) => {
  const r = spawnSync(process.execPath, [CHASE, ...args], { encoding: "utf8", input });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* JSON でない出力 */ }
  return { status: r.status, out, err: r.stderr };
};

test("chase list / set: 催促の対象を出し、標準入力の文面を下書きとして個人ファイルに保存する。保存後は list から外れる。対象でないタスク・空は失敗", () => {
  const w = work();
  const d = w.json();
  d.tasks = d.tasks.map((t) => (t.id === "AA-0003" ? { ...t, waitingOn: { party: "ベンダーX", since: addDays(today(), -10) } } : t));
  w.write(d);
  const l = chase("", "list", w.data);
  assert.equal(l.status, 0, l.err);
  assert.ok(l.out.length <= 5 && l.out.some((x) => x.taskId === "AA-0003"), "サンプルのほかの Waiting も、実際の今日では対象になりうる");
  assert.equal(l.out.find((x) => x.taskId === "AA-0003").party, "ベンダーX");
  assert.equal(chase("", "set", w.data, "AA-0003").status, 1, "空の文面");
  assert.equal(chase("文面", "set", w.data, "AA-0004").status, 1, "催促の対象でない");
  const s = chase("お世話になっております。納期のご回答をお願いします。", "set", w.data, "AA-0003");
  assert.equal(s.status, 0, s.err);
  assert.equal(w.json().chaseDrafts["AA-0003"].text, "お世話になっております。納期のご回答をお願いします。");
  assert.equal(JSON.parse(readFileSync(join(w.dir, "personal.json"), "utf8")).chaseDrafts["AA-0003"].text.slice(0, 5), "お世話にな", "個人ファイルに入る");
  assert.equal(JSON.parse(readFileSync(w.data, "utf8")).chaseDrafts, undefined, "共有ファイルには入らない");
  assert.ok(!chase("", "list", w.data).out.some((x) => x.taskId === "AA-0003"));
});
