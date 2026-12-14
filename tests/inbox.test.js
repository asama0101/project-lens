import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_REQUESTS, MAX_TEXT, WATCH_FRESH_MS,
  submitRequest, pruneRequests, claimRequest, askQuestion, replyToRequest, setProposal, rejectRequest,
  markApplied, markFailed, retryRequest, touchWatching, isWatching, getRequest,
} from "../plugins/project-lens/src/core/inbox.js";

const NOW = "2026-10-21T10:00:00.000Z";
const later = (s) => new Date(Date.parse(NOW) + s * 1000).toISOString();
const base = () => ({ projects: [{ id: "AA" }], tasks: [], events: [], changeLog: [] });
const withReq = (status, extra = {}) => ({ ...base(), inbox: { watching: null, requests: [{ id: "R1", at: NOW, projectId: null, status, thread: [{ role: "user", at: NOW, text: "依頼" }], proposal: null, result: null, ...extra }] } });
const status = (d, id = "R1") => getRequest(d, id).status;

test("定数: 履歴 20 件・1 メッセージ 4000 文字・見ている印 90 秒", () => {
  assert.deepEqual([MAX_REQUESTS, MAX_TEXT, WATCH_FRESH_MS], [20, 4000, 90000]);
});

test("submitRequest: R1・pending・thread 1 件。連番は履歴の最大＋1。元のデータは変えない", () => {
  const d0 = base();
  const d1 = submitRequest(d0, { text: "  AA-0003 が 5 日遅れた  ", projectId: "AA", now: NOW });
  const r = getRequest(d1, "R1");
  assert.deepEqual([r.status, r.projectId, r.at, r.proposal, r.result], ["pending", "AA", NOW, null, null]);
  assert.deepEqual(r.thread, [{ role: "user", at: NOW, text: "AA-0003 が 5 日遅れた" }]);
  assert.equal(getRequest(submitRequest(d1, { text: "2 件目", now: NOW }), "R2").projectId, null);
  assert.equal(d0.inbox, undefined);
  const gap = { ...base(), inbox: { watching: null, requests: [{ ...r, id: "R7", status: "applied" }] } };
  assert.ok(getRequest(submitRequest(gap, { text: "x", now: NOW }), "R8"));
});

test("submitRequest: 空・4000 文字超・不明なプロジェクトは例外", () => {
  assert.throws(() => submitRequest(base(), { text: "   ", now: NOW }), /依頼/);
  assert.throws(() => submitRequest(base(), { text: "あ".repeat(MAX_TEXT + 1), now: NOW }), /4000/);
  assert.throws(() => submitRequest(base(), { text: "x", projectId: "ZZ", now: NOW }), /ZZ/);
  assert.doesNotThrow(() => submitRequest(base(), { text: "あ".repeat(MAX_TEXT), now: NOW }));
});

test("pruneRequests: 20 件を超えたら完了の古いものから消し、処理中は消さない", () => {
  const mk = (i, st) => ({ id: `R${i}`, at: NOW, projectId: null, status: st, thread: [], proposal: null, result: null });
  const done = Array.from({ length: 25 }, (_, i) => mk(i + 1, "applied"));
  assert.deepEqual(pruneRequests(done).map((r) => r.id), done.slice(5).map((r) => r.id));
  const active = [...Array.from({ length: 21 }, (_, i) => mk(i + 1, "working")), mk(22, "applied"), mk(23, "rejected"), mk(24, "failed")];
  const kept = pruneRequests(active);
  assert.equal(kept.filter((r) => r.status === "working").length, 21, "処理中は消えない");
  assert.equal(kept.length, 21, "完了 3 件が消える");
  assert.equal(pruneRequests(done.slice(0, 20)).length, 20);
});

test("submitRequest: 履歴が 21 件になったら、完了の最古が消える", () => {
  let d = base();
  for (let i = 0; i < 20; i++) d = submitRequest(d, { text: `依頼${i}`, now: NOW });
  for (const r of d.inbox.requests) r.status = "applied";
  d = submitRequest(d, { text: "新しい依頼", now: NOW });
  assert.equal(d.inbox.requests.length, 20);
  assert.equal(d.inbox.requests.at(-1).thread[0].text, "新しい依頼");
  assert.equal(getRequest(d, "R1"), undefined);
});

test("状態の遷移: pending → working → proposed → applied（by・summary・at が result に残る）", () => {
  let d = withReq("pending");
  d = claimRequest(d, "R1", later(1));
  assert.equal(status(d), "working");
  d = setProposal(d, "R1", { summary: "2 件を変更します", ops: [], sections: [], warnings: [], base: {} }, later(2));
  assert.equal(status(d), "proposed");
  assert.equal(getRequest(d, "R1").thread.at(-1).role, "claude");
  d = markApplied(d, "R1", { by: "html", summary: "反映しました", now: later(3) });
  assert.deepEqual([status(d), getRequest(d, "R1").result], ["applied", { at: later(3), by: "html", summary: "反映しました" }]);
});

test("markApplied: proposed のときだけ。2 回目（二重適用）は例外", () => {
  const d = markApplied(withReq("proposed"), "R1", { by: "claude", summary: "s", now: NOW });
  assert.throws(() => markApplied(d, "R1", { by: "html", summary: "s", now: NOW }), /applied/);
  for (const st of ["pending", "working", "question", "rejected", "failed"]) {
    assert.throws(() => markApplied(withReq(st), "R1", { by: "html", summary: "s", now: NOW }), new RegExp(st), st);
  }
});

test("askQuestion → replyToRequest: 質問が thread に入り、返信で pending に戻り、提案は消える", () => {
  let d = askQuestion(withReq("working"), "R1", "どのプロジェクトですか", later(1));
  assert.equal(status(d), "question");
  assert.equal(getRequest(d, "R1").thread.at(-1).text, "どのプロジェクトですか");
  d = replyToRequest(d, "R1", "AA です", later(2));
  assert.deepEqual([status(d), getRequest(d, "R1").thread.at(-1)], ["pending", { role: "user", at: later(2), text: "AA です" }]);
  const p = replyToRequest(withReq("proposed", { proposal: { summary: "s", ops: [] } }), "R1", "AA-0005 は 5 日に", NOW);
  assert.equal(getRequest(p, "R1").proposal, null);
  assert.throws(() => replyToRequest(withReq("applied"), "R1", "x", NOW), /applied/);
});

test("rejectRequest・markFailed・retryRequest", () => {
  assert.equal(status(rejectRequest(withReq("proposed"), "R1", NOW)), "rejected");
  assert.throws(() => rejectRequest(withReq("applied"), "R1", NOW), /applied/);
  const f = markFailed(withReq("proposed"), "R1", "提案のあとにデータが変わりました", NOW);
  assert.deepEqual([status(f), getRequest(f, "R1").thread.at(-1).text], ["failed", "提案のあとにデータが変わりました"]);
  assert.throws(() => markFailed(withReq("applied"), "R1", "x", NOW), /applied/);
  const r = retryRequest(f, "R1", later(5));
  assert.equal(status(r), "pending");
  assert.equal(getRequest(r, "R1").proposal, null);
  assert.throws(() => retryRequest(withReq("proposed"), "R1", NOW), /proposed/);
});

test("遷移: 不明な ID は例外", () => {
  assert.throws(() => claimRequest(withReq("pending"), "R9", NOW), /R9/);
  assert.throws(() => claimRequest(withReq("working"), "R1", NOW), /working/);
});

test("isWatching: 89 秒前は true、91 秒前・null・印なしは false。touchWatching が印を書く", () => {
  const d = touchWatching(base(), NOW);
  assert.equal(d.inbox.watching.at, NOW);
  const ms = Date.parse(NOW);
  assert.equal(isWatching(d, ms + 89000), true);
  assert.equal(isWatching(d, ms + 91000), false);
  assert.equal(isWatching(base(), ms), false);
  assert.equal(isWatching({ ...base(), inbox: { watching: null, requests: [] } }, ms), false);
});

test("submitRequest: working を指定すると、working・claimedAt つきで作る。そのまま提案まで進める", () => {
  const d = submitRequest(base(), { text: "文章の要約", projectId: "AA", now: NOW, working: true });
  const r = getRequest(d, "R1");
  assert.equal(r.status, "working");
  assert.equal(r.claimedAt, NOW);
  assert.equal(status(setProposal(d, "R1", { summary: "案", sections: [], ops: [] }, later(1))), "proposed");
  assert.equal(getRequest(submitRequest(base(), { text: "x", now: NOW }), "R1").status, "pending");
});

test("setProposal: 提案済み（proposed）の依頼にも、直した提案を差し替えられる（行番号で直してもう一度 propose）", () => {
  const first = setProposal(withReq("working"), "R1", { summary: "1 回目", sections: [], ops: [] }, later(1));
  const second = setProposal(first, "R1", { summary: "直した案", sections: [], ops: [] }, later(2));
  assert.equal(status(second), "proposed");
  assert.equal(getRequest(second, "R1").proposal.summary, "直した案");
  assert.throws(() => setProposal(withReq("applied"), "R1", { summary: "x", sections: [], ops: [] }, later(3)), /applied/);
});

test("isWatching: 未来の印は、時計のずれ（5 分）までしか許さない。遠い未来の印で、いつまでも「見ています」にならない", async () => {
  const { isWatching, WATCH_FRESH_MS } = await import("../plugins/project-lens/src/core/inbox.js");
  const NOW = Date.parse("2026-10-20T10:00:00Z");
  const at = (ms) => ({ inbox: { watching: { at: new Date(NOW + ms).toISOString() }, requests: [] } });
  assert.equal(isWatching(at(0), NOW), true);
  assert.equal(isWatching(at(-WATCH_FRESH_MS), NOW), true, "ちょうど期限");
  assert.equal(isWatching(at(-WATCH_FRESH_MS - 1000), NOW), false, "古い");
  assert.equal(isWatching(at(60 * 1000), NOW), true, "1 分先は、時計のずれとして許す");
  assert.equal(isWatching(at(6 * 60 * 1000), NOW), false, "6 分先は、許さない");
  assert.equal(isWatching({ inbox: { watching: { at: "2099-01-01T00:00:00Z" }, requests: [] } }, NOW), false);
});

test("isWatching: 新しいとみなす幅を渡せる（見張りの二重起動の判定は 60 秒）。未来・読めない印の扱いは同じ", async () => {
  const { isWatching } = await import("../plugins/project-lens/src/core/inbox.js");
  const NOW = Date.parse("2026-10-20T10:00:00Z");
  const at = (ms) => ({ inbox: { watching: { at: new Date(NOW + ms).toISOString() }, requests: [] } });
  assert.equal(isWatching(at(-60000), NOW, 60000), true, "ちょうど 60 秒");
  assert.equal(isWatching(at(-61000), NOW, 60000), false, "90 秒の幅なら新しいが、60 秒の幅では古い");
  assert.equal(isWatching(at(6 * 60 * 1000), NOW, 60000), false, "5 分より先の未来は、古い印として扱う");
  assert.equal(isWatching({ inbox: { watching: { at: "きのう" }, requests: [] } }, NOW, 60000), false);
  assert.equal(isWatching({ inbox: { watching: null, requests: [] } }, NOW, 60000), false);
  assert.equal(isWatching({}, NOW, 60000), false);
});

// ---- プロジェクト候補の依頼 ----
import { submitProjectSuggestion, suggestionWaitingIds } from "../plugins/project-lens/src/core/inbox.js";

const withTask = (projectId = null) => ({
  projects: [{ id: "AA", name: "本社コアSW更改" }, { id: "AB", name: "拠点B 回線増設" }],
  tasks: [{ id: "ZZ-0001", projectId, title: "問い合わせ対応", status: "To Do" }], events: [], changeLog: [],
});

test("submitProjectSuggestion: 依頼を 1 件だけ積む（pending・taskId つき・対象はすべて）。文章に件名とプロジェクトの一覧が入る", () => {
  const d0 = withTask();
  const d = submitProjectSuggestion(d0, "ZZ-0001", NOW);
  assert.equal(d.inbox.requests.length, 1);
  const r = getRequest(d, "R1");
  assert.deepEqual([r.status, r.taskId, r.projectId], ["pending", "ZZ-0001", null]);
  for (const w of ["ZZ-0001", "問い合わせ対応", "AA", "本社コアSW更改", "AB", "拠点B 回線増設"]) assert.ok(r.thread[0].text.includes(w), w);
  assert.equal(d0.inbox, undefined, "元のデータは変えない");
});

test("submitProjectSuggestion: プロジェクトのあるタスク・無いタスクは例外", () => {
  assert.throws(() => submitProjectSuggestion(withTask("AA"), "ZZ-0001", NOW), /すでにプロジェクト/);
  assert.throws(() => submitProjectSuggestion(withTask(), "ZZ-0009", NOW), /ZZ-0009 がありません/);
});

test("submitProjectSuggestion: プロジェクトが多くても、文章を上限の文字数に収める", () => {
  const d = withTask();
  d.projects = Array.from({ length: 400 }, (_, i) => ({ id: `P${i}`, name: "とても長いプロジェクトの名前".repeat(3) }));
  assert.ok(getRequest(submitProjectSuggestion(d, "ZZ-0001", NOW), "R1").thread[0].text.length <= MAX_TEXT);
});

test("suggestionWaitingIds: 候補の依頼が終わっていない（pending・working・question・proposed）プロジェクトなしのタスクだけ。承認・却下・失敗・手動付与・削除で消える", () => {
  const d = submitProjectSuggestion(withTask(), "ZZ-0001", NOW);
  const st = (status) => ({ ...d, inbox: { ...d.inbox, requests: d.inbox.requests.map((r) => ({ ...r, status })) } });
  for (const s of ["pending", "working", "question", "proposed"]) assert.deepEqual([...suggestionWaitingIds(st(s))], ["ZZ-0001"], s);
  for (const s of ["applied", "rejected", "failed"]) assert.equal(suggestionWaitingIds(st(s)).size, 0, s);
  assert.equal(suggestionWaitingIds({ ...d, tasks: [{ ...d.tasks[0], projectId: "AA" }] }).size, 0, "手動付与");
  assert.equal(suggestionWaitingIds({ ...d, tasks: [] }).size, 0, "削除");
  assert.equal(suggestionWaitingIds(withTask()).size, 0, "依頼が無い");
});
