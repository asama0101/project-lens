// 使い方: node tools/inbox.js <コマンド> <data.json> [--mine <個人ファイル>] ...   （コマンドの一覧は引数なしで実行すると出る）
// HTML の「Claude Code に依頼する」の受信箱（data.json の inbox）を、Claude Code から扱う。結果は JSON で標準出力へ。
// 個人ファイルは、同じフォルダの personal.json（別の場所なら --mine）。依頼（inbox）は個人ファイル、タスクは data.json に入る。
// get は書かない。それ以外は、書く直前にファイルを読み直して、検証に通ったときだけ書く。
import { CAUSES } from "../src/core/schema.js";
import { today } from "../src/core/dates.js";
import { readJson, readData, saveData, takeMineOrExit, out } from "./cli.js";
import {
  submitRequest, submitRuleSuggestion, claimRequest, askQuestion, setProposal, rejectRequest, markApplied, markFailed, touchWatching, getRequest, isWatching,
} from "../src/core/inbox.js";
import { planOps, applyProposal, summarizeSections, pickCandidate } from "../src/ui/inboxops.js";
import { fetchHolidays, holidayStatus, needsHolidayUpdate } from "./holidays.js";

const USAGE = `使い方: node tools/inbox.js <コマンド> <data.json> ...   （個人ファイルは同じフォルダの personal.json。別の場所なら --mine <ファイル> を付ける）
  submit  <data.json> <projectId|-> <text> [--working]   依頼を足す（--working は処理中として作る）
  suggest-rules <data.json>                       プロジェクト未設定の会議があれば、規則の追加案の依頼を積む（見張りが、予定表の更新のあとに呼ぶ。積まなければ理由を出す）
  get     <data.json> <id>                        依頼 1 件（やりとり・提案つき）
  wait    <data.json> [--timeout <秒>]            依頼を待つ。1 行 1 イベントの JSON を出し続ける（始めると started。別の見張りが動いていれば already_running を出して終わる）
  claim   <data.json> <id>                        受け取る（pending → working）
  ask     <data.json> <id> <text>                 聞き返す（→ question）
  propose <data.json> <id> <ops.json> [--summary <文>] [--reason <文>] [--cause <原因>]   提案を書く（→ proposed）
  approve <data.json> <id> [--choice <番号>]      承認して適用する（proposed のときだけ。プロジェクトの候補が複数なら、番号（1 から）で 1 つ選ぶ）
  reject  <data.json> <id>                        却下する
  fail    <data.json> <id> <message>              できない・失敗として返す`;

const now = () => new Date().toISOString();
const save = (path, data, o, extra) => saveData(path, data, undefined, { mine: o.mine, ...extra });
const usage = () => { console.error(USAGE); process.exit(2); };

const COMMANDS = {
  submit: [3, (d, [path, pid, text], o) => {
    const next = submitRequest(d, { text, projectId: pid === "-" ? null : pid, now: now(), working: o.working === true });
    save(path, next, o);
    const r = next.inbox.requests.at(-1);
    out({ ok: true, id: r.id, status: r.status });
  }],
  get: [2, (d, [, id]) => {
    const r = getRequest(d, id);
    if (!r) throw new Error(`依頼 ${id} がありません`);
    out(r);
  }],
  "suggest-rules": [1, (d, [path], o) => {
    const r = submitRuleSuggestion(d, today(), now());
    if (r.id) save(path, r.data, o);
    out({ ok: true, id: r.id, reason: r.reason });
  }],
  claim: [2, (d, [path, id], o) => { save(path, claimRequest(d, id, now()), o); out(getRequest(readData(path, o.mine), id)); }],
  ask: [3, (d, [path, id, text], o) => { save(path, askQuestion(d, id, text, now()), o); out({ ok: true, id, status: "question" }); }],
  propose: [3, async (d, [path, id, opsFile], o) => {
    const cause = o.cause ?? "その他";
    if (!CAUSES.includes(cause)) throw new Error(`原因は ${CAUSES.join("・")} のいずれかにしてください`);
    const ops = readJson(opsFile);
    let plan = planOps(d, ops, { today: today() });
    // 営業日で期限を置く提案は、日本の祝日が未取得・古い・範囲外なら、提案の前に取得する（取れなくても提案は止めず、注意に書く）
    // addTask の businessDays と、splitTask の parts の businessDays（どちらも営業日で期限を置く）
    const usesBusinessDays = (x) => (x.op === "addTask" && x.businessDays !== undefined) || (x.op === "splitTask" && (x.parts ?? []).some((p) => p.businessDays !== undefined));
    if (ops.some(usesBusinessDays)) {
      const lastDue = (s) => s.sections.flatMap((x) => x.rows.flatMap((r) => (r.parts ?? [r]))).filter((r) => r.businessDays != null).map((r) => r.due).sort().at(-1);
      if (needsHolidayUpdate(d.settings, lastDue(plan)).need) {
        let nationalHolidays = null;
        try { nationalHolidays = await fetchHolidays(); } catch { /* 下で注意に書く */ }
        d = readData(path, o.mine); // 取得の間（最長 15 秒）に他が更新していても消さないよう、書く直前に読み直す
        if (nationalHolidays) d = { ...d, settings: { ...d.settings, nationalHolidays } };
        plan = planOps(d, ops, { today: today() });
        if (!nationalHolidays) plan.warnings.push("祝日を取得できませんでした（手動登録の休みだけで計算）");
      }
      const to = holidayStatus(d.settings).to;
      if (to && d.settings?.countWeekendsAndHolidays !== true && lastDue(plan) > to) plan.warnings.push(`祝日の一覧は ${to} までです。それ以降は手動登録の休みだけで計算しています`);
    }
    const summary = o.summary ?? `提案: ${summarizeSections(plan.sections)}`;
    const proposal = { ...plan, summary, reason: o.reason ?? summary, cause };
    save(path, setProposal(d, id, proposal, now()), o);
    out({ ok: true, id, status: "proposed", sections: plan.sections, warnings: plan.warnings });
  }],
  approve: [2, (d, [path, id], o) => {
    const r = getRequest(d, id);
    if (!r) throw new Error(`依頼 ${id} がありません`);
    if (r.status !== "proposed") throw new Error(`依頼 ${id} は ${r.status} なので、承認できません`);
    const proposal = pickCandidate(r.proposal, o.choice === undefined ? undefined : Number(o.choice) - 1);
    let applied;
    try {
      applied = applyProposal(d, proposal, { reason: proposal.reason, cause: proposal.cause, today: today() });
    } catch (e) {
      if (e.code === "stale") save(path, markFailed(d, id, e.message, now()), o);
      throw e;
    }
    save(path, markApplied(applied, id, { by: "claude", summary: `${summarizeSections(proposal.sections)}を反映しました`, now: now() }), o);
    out({ ok: true, id, status: "applied" });
  }],
  reject: [2, (d, [path, id], o) => { save(path, rejectRequest(d, id, now()), o); out({ ok: true, id, status: "rejected" }); }],
  fail: [3, (d, [path, id, message], o) => { save(path, markFailed(d, id, message, now()), o); out({ ok: true, id, status: "failed" }); }],
};

/** 依頼を待つ。まず「見ている印」を見る: 別の見張りが新しく書き続けていれば、古くなるのを待ち、待ちの上限（既定 65 秒）を過ぎたら already_running を出して終わる。見張りを始めると started を出し、起動時に届いている pending、待っている間に届いた pending・返信・再提案を出す。30 秒ごとに「見ている印」を書く */
function wait(path, o) {
  const sec = (v, d) => Number(v ?? d) * 1000;
  const interval = Number(o.interval ?? 2000), timeoutMs = Number(o.timeout ?? 0) * 1000;
  const freshMs = sec(o.fresh, 60), startWaitMs = sec(o.startwait, 65), recheckMs = sec(o.recheck, 5);
  const emit = (e) => console.log(JSON.stringify(e));
  const stillFresh = () => { try { return isWatching(readData(path, o.mine), Date.now(), freshMs); } catch { return true; } }; // 読めない回は「まだ新しい」（書き込みの途中の一瞬もある）
  if (!stillFresh()) return watch(path, o, interval, timeoutMs, emit);
  const t0 = Date.now();
  const gate = setInterval(() => {
    if (!stillFresh()) { clearInterval(gate); watch(path, o, interval, timeoutMs, emit); }
    else if (Date.now() - t0 >= startWaitMs) { clearInterval(gate); emit({ event: "already_running" }); }
  }, recheckMs);
}

function watch(path, o, interval, timeoutMs, emit) {
  const announced = new Set();
  const started = Date.now();
  let startedEmitted = false;
  let lastBeat = 0, lastBeatError = null, lastReadError = null;
  const tick = () => {
    let d = null;
    try { d = readData(path, o.mine); lastReadError = null; } catch (e) { // 読めないときは、この回の確認を飛ばす（終了の判定は、読めなくても行う）。同じ理由は 1 回だけ知らせる（書き込みの途中の一瞬も出うる）
      if (e.message !== lastReadError) console.error(`見張りがデータを読めません: ${e.message}`);
      lastReadError = e.message;
    }
    if (d && Date.now() - lastBeat >= 30000) {
      lastBeat = Date.now();
      try { save(path, touchWatching(readData(path, o.mine), now()), o, { backup: false }); lastBeatError = null; } catch (e) { // 次の回にもう一度試す。同じ理由は 1 回だけ知らせる（見張りと依頼の検出は止めない）
        if (e.message !== lastBeatError) console.error(`見張りの印を書けませんでした: ${e.message}`);
        lastBeatError = e.message; lastBeat = 0;
      }
    }
    if (!startedEmitted) { startedEmitted = true; emit({ event: "started" }); } // 印の書き込みを試したあと・request の前
    for (const r of d?.inbox?.requests ?? []) {
      const key = `${r.id}:${r.thread.length}`;
      if (r.status === "pending" && !announced.has(key)) { announced.add(key); emit({ event: "request", id: r.id, status: "pending" }); }
    }
    if (timeoutMs && Date.now() - started >= timeoutMs) { clearInterval(timer); emit({ event: "end" }); }
  };
  const timer = setInterval(tick, interval);
  tick();
}

// --flag 値 を取り除いて、残りを位置引数にする
const { mine, rest: argv } = takeMineOrExit(process.argv.slice(2));
const FLAGS = ["summary", "reason", "cause", "timeout", "interval", "choice", "fresh", "startwait", "recheck"];
const opts = { mine };
const rest = [];
for (let i = 0; i < argv.length; i++) {
  const f = /^--(\w+)$/.exec(argv[i])?.[1];
  if (f === "working") { opts.working = true; } else if (f && FLAGS.includes(f)) {
    if (i + 1 >= argv.length) { console.error(`--${f} の値がありません`); process.exit(2); }
    opts[f] = argv[++i];
  } else rest.push(argv[i]);
}
const [cmd, ...args] = rest;
if (cmd === "wait") {
  if (!args[0]) usage();
  for (const [f, ok, label] of [["timeout", (n) => n >= 0, "0 以上の"], ["interval", (n) => n > 0, "0 より大きい"], ["fresh", (n) => n > 0, "0 より大きい"], ["startwait", (n) => n > 0, "0 より大きい"], ["recheck", (n) => n > 0, "0 より大きい"]]) {
    if (opts[f] !== undefined && !ok(Number(opts[f]))) { console.error(`--${f} は ${label}数にしてください`); process.exit(2); }
  }
  try { readData(args[0], opts.mine); } catch (e) { console.error(e.message); process.exit(1); } // パスの打ち間違いや壊れたファイルは、黙って待ち続けず、最初に知らせる
  wait(args[0], opts);
} else {
  const spec = COMMANDS[cmd];
  if (!spec || args.length < spec[0]) usage();
  try {
    await spec[1](readData(args[0], opts.mine), args, opts);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
