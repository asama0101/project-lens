import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../plugins/project-lens/skills/${name}/SKILL.md`, import.meta.url), "utf8");
const front = (text) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
const NAMES = ["doctor", "init", "intake", "mcp", "watch"];

for (const name of NAMES) {
  test(`コマンド ${name}: frontmatter と、リポジトリ直下を前提にしたパスがないこと`, () => {
    const text = read(name);
    const fm = front(text);
    assert.match(fm, new RegExp(`^name: ${name}$`, "m"));
    assert.match(fm, /^description: .{10,}/m);
    assert.doesNotMatch(text, /node "?tools\//);
    assert.doesNotMatch(text, /(^|[^.\w])data\/data\.json/m);
  });
}

for (const name of ["watch"]) {
  test(`${name}: 自動起動しない。inbox.js と inbox エージェントを使い、承認を端末で待たない`, () => {
    const text = read(name);
    assert.match(front(text), /^disable-model-invocation: true$/m);
    assert.ok(text.includes('node "${CLAUDE_PLUGIN_ROOT}/tools/inbox.js"'));
    assert.ok(text.includes("project-lens:inbox"));
    assert.ok(text.includes(".project-lens/data.json"));
  });
}

test("watch: Monitor で wait を動かし、request のイベントと、30 分ごとの再起動を説明する", () => {
  const text = read("watch");
  for (const w of ["Monitor", "wait", "request", "1800000", "止まらない", "R3"]) assert.ok(text.includes(w), w);
  assert.ok(!text.includes("decision") && !text.includes('"warn"'), "warn・decision は出さない");
  for (const w of ["タスク ID", "TaskStop", "見張りをやめて", "このセッションでは見張りが動いていません"]) assert.ok(text.includes(w), w);
  assert.ok(!text.includes("TaskList"), "TaskList には Monitor が出ないので、使わない");
  assert.ok(!text.includes("そのすべて"), "「この会話で起動したすべての ID」の書き方をやめる");
  for (const w of ["`started` が届くまで", "`already_running`", "そのセッションで止めてから、もう一度実行してください", "このセッションの見張りを終わります", "このセッションで、すでに見張りが動いています", "SESSION_END", "同じ作業フォルダ"]) assert.ok(text.includes(w), w);
  const step4 = text.slice(text.indexOf("### 手順4"), text.indexOf("### 手順5"));
  assert.ok(step4.indexOf("`started`") >= 0 && step4.indexOf("`started`") < step4.indexOf("見張りを張り直しました") && step4.indexOf("見張りを張り直しました") < step4.indexOf("手順 1.5〜1.7"), "張り直しは started を待ってから伝え、そのあとで手順 1.5〜1.7 を行う");
  assert.ok(step4.includes("手順 1.5〜1.7") && !step4.includes("続けて予定表の更新"), "張り直しでも、started の前に予定表を更新しない");
  const stopSec = text.slice(text.indexOf("## 見張りを止めるとき"), text.indexOf("## 既知の制限"));
  assert.ok(stopSec.includes("自分の ID と、起動中の ID"), "止める対象に、起動中の ID も含む");
  assert.ok(stopSec.includes("あとで `started` が届いても無視"), "止めたあとに届いた started は無視する");
  assert.ok(text.slice(text.indexOf("### 手順4"), text.indexOf("### 手順5")).includes("自分の ID"), "期限切れの通知が自分の ID のときだけ張り直す");
  assert.ok(text.slice(text.indexOf("### 手順2"), text.indexOf("### 手順3")).includes("SESSION_END"), "自分の ID でないイベントは無視する");
  assert.ok(text.slice(text.indexOf("## 既知の制限")).includes("同じ作業フォルダ"), "既知の制限の節がある");
  assert.ok(!text.includes("手順 4 の代わり"));
  assert.ok(!text.includes("/project-lens:inbox"), "手動の入口（inbox コマンド）はない");
});

test("watch: 予定表の指定を見る show のコマンドを本文に書き、allowed-tools と同じ文字列にする（frontmatter は Claude に渡らない）", () => {
  const text = read("watch");
  const cmd = 'node "${CLAUDE_PLUGIN_ROOT}/tools/mcpconf.js" --data "${CLAUDE_PLUGIN_DATA}" show';
  const body = text.slice(text.indexOf("\n---", 3) + 4);
  assert.ok(body.includes(cmd), "本文にコマンドがある");
  assert.ok(front(text).includes(`Bash(${cmd})`), "allowed-tools に同じコマンドがある");
});

test("init: 副作用があるので自動起動しない。init.js を呼び、引数を渡す", () => {
  const text = read("init");
  assert.match(front(text), /^disable-model-invocation: true$/m);
  assert.ok(text.includes('node "${CLAUDE_PLUGIN_ROOT}/tools/init.js"'));
  assert.ok(text.includes('node "${CLAUDE_PLUGIN_ROOT}/tools/init.js" --sample'));
  assert.ok(text.includes(".project-lens/data.json") && text.includes("project-lens.html"));
});

test("B3: init は $ARGUMENTS を Bash に埋め込まず、allowed-tools は引数なし・--sample の完全一致だけ", () => {
  const text = read("init");
  assert.ok(!text.includes("$ARGUMENTS"));
  const line = /^allowed-tools: (.+)$/m.exec(front(text))?.[1] ?? "";
  assert.ok(!line.replaceAll("--mine *)", "").includes("*"), line); // * は --mine の値だけ
});

test("init: allowed-tools が --mine の形（単独・--sample つき）を事前承認し、argument-hint に --mine がある", () => {
  const fm = front(read("init"));
  const line = /^allowed-tools: (.+)$/m.exec(fm)?.[1] ?? "";
  const init = 'node "${CLAUDE_PLUGIN_ROOT}/tools/init.js"';
  for (const form of [`${init} --mine *`, `${init} --sample --mine *`]) assert.ok(line.includes(`Bash(${form})`), form);
  assert.match(/^argument-hint: (.+)$/m.exec(fm)?.[1] ?? "", /--sample.*--mine/);
});

test("watch: --mine を後ろに足しても、allowed-tools の * が覆う（data.json 以降が * のコマンドだけ）", () => {
  const line = /^allowed-tools: (.+)$/m.exec(front(read("watch")))?.[1] ?? "";
  for (const c of ["inbox.js\" wait", "inbox.js\" get", "inbox.js\" reject", "holidays.js\" ensure"]) assert.ok(line.includes(`${c} *)`), c);
});

test("doctor: 自動起動しない。doctor.js だけを、引数つきの完全一致で事前承認し、使わない場面を description に書く", () => {
  const text = read("doctor");
  assert.match(front(text), /^disable-model-invocation: true$/m);
  const line = /^allowed-tools: (.+)$/m.exec(front(text))?.[1] ?? "";
  assert.ok(line.includes('tools/doctor.js" --data "${CLAUDE_PLUGIN_DATA}")'), line);
  assert.ok(!line.includes("*"), line);
  assert.ok(text.includes('node "${CLAUDE_PLUGIN_ROOT}/tools/doctor.js" --data "${CLAUDE_PLUGIN_DATA}"'));
  assert.match(/^description: (.+)$/m.exec(front(text))?.[1] ?? "", /使わない/);
});

test("B3: mcp・watch の allowed-tools は、サブコマンドまで絞り、スクリプト全体を許可しない", () => {
  for (const [name, script] of [["mcp", "mcpconf.js"], ["watch", "inbox.js"]]) {
    const line = /^allowed-tools: (.+)$/m.exec(front(read(name)))?.[1] ?? "";
    assert.doesNotMatch(line, new RegExp(`${script.replace(".", "\\.")}" \\*\\)`), `${name}: ${script} 全体を許可している`);
  }
});

test("B1: init・mcp・両エージェントの description に、使わない場面と代わりを書いている", () => {
  const desc = (t) => /^description: (.+)$/m.exec(front(t))?.[1] ?? "";
  for (const t of [read("init"), read("mcp")]) assert.match(desc(t), /使わない/);
  for (const n of ["inbox", "intake"]) {
    const t = readFileSync(new URL(`../plugins/project-lens/agents/${n}.md`, import.meta.url), "utf8");
    assert.match(desc(t), /使わない/, n);
    assert.ok(desc(t).length < 1536);
  }
});

for (const name of ["intake"]) {
  test(`${name}: 同名のエージェントに依頼を渡す`, () => {
    const text = read(name);
    assert.ok(text.includes(`project-lens:${name}`));
    assert.ok(text.includes("$ARGUMENTS"));
  });
}

for (const [name, script] of [["init", "init.js"], ["watch", "inbox.js"], ["watch", "holidays.js"]]) {
  test(`${name}: ${script} だけを、確認なしで実行できるよう事前承認する`, () => {
    const fm = front(read(name));
    const line = /^allowed-tools: (.+)$/m.exec(fm)?.[1] ?? "";
    assert.ok(line.includes(`Bash(node "\${CLAUDE_PLUGIN_ROOT}/tools/${script}"`), line);
    assert.doesNotMatch(line, /Bash\(node \*\)/, "node を何でも許可しない");
  });
}

test("エージェントとコマンドの本文に、リポジトリ直下の src/ を指す記述がない", async () => {
  const { readdirSync } = await import("node:fs");
  const files = [...NAMES.map((n) => `skills/${n}/SKILL.md`), ...readdirSync(new URL("../plugins/project-lens/agents/", import.meta.url)).map((f) => `agents/${f}`)];
  for (const f of files) {
    const text = readFileSync(new URL(`../plugins/project-lens/${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /(^|[`\s(])src\//m, `${f} に src/ の直接参照があります（\${CLAUDE_PLUGIN_ROOT} から組み立てる）`);
  }
});

test("intake: 取り込みの種類を引数のヒントに出す", () => {
  const hint = /^argument-hint: (.+)$/m.exec(front(read("intake")))?.[1] ?? "";
  for (const w of ["wbs", "calendar", "rules"]) assert.ok(hint.includes(w), w);
});

test("mcp: 副作用があるので自動起動しない。mcpconf.js だけを事前承認し、保存先は ${CLAUDE_PLUGIN_DATA} を引数で渡す", () => {
  const text = read("mcp");
  const fm = front(text);
  assert.match(fm, /^disable-model-invocation: true$/m);
  const line = /^allowed-tools: (.+)$/m.exec(fm)?.[1] ?? "";
  assert.ok(line.includes('Bash(node "${CLAUDE_PLUGIN_ROOT}/tools/mcpconf.js"'), line);
  assert.doesNotMatch(line, /Bash\(node \*\)/);
  assert.ok(text.includes('"${CLAUDE_PLUGIN_DATA}"'));
  for (const w of ["show", "set", "試し", "サーバー名", "ツール名"]) assert.ok(text.includes(w), w);
});

test("mcp: 引数なしで終わる手順と矛盾する『指定のない役割』の文が無い", () => {
  assert.ok(!read("mcp").includes("指定のない役割"));
});

test("mcp: 引数なしでも指定の手順へ進み、表示だけで終わるのは show のときだけ。ヒントは show だけ", () => {
  const text = read("mcp");
  assert.ok(!text.includes("引数が空または `show`"));
  assert.ok(text.includes("引数が `show` のときは、ここまでで終わる"));
  assert.ok(text.includes("予定表の指定がすでにあるときは、変えるかを聞き"));
  assert.match(front(text), /^argument-hint: "\[show\]"$/m);
});


test("watch: 始めるとき holidays.js ensure を実行し、失敗しても見張りを続ける。端末での承認・却下の手順（get・approve・reject）がある", () => {
  const text = read("watch");
  assert.ok(text.includes('tools/holidays.js" ensure'));
  assert.match(text, /失敗.*続け|続け.*失敗/);
  for (const w of ["get", "approve", "reject", "R3 を承認", "R3 を却下"]) assert.ok(text.includes(w), w);
});

test("コマンドは doctor・init・intake・mcp・watch の 5 つだけ（inbox・replan・holidays は無い）", async () => {
  const { readdirSync } = await import("node:fs");
  assert.deepEqual(readdirSync(new URL("../plugins/project-lens/skills/", import.meta.url)).sort(), ["doctor", "init", "intake", "mcp", "watch"]);
  assert.deepEqual(readdirSync(new URL("../plugins/project-lens/agents/", import.meta.url)).sort(), ["inbox.md", "intake-calendar.md", "intake.md"]);
});

test("watch: approve は事前に許可しない（承認は、実行の許可の確認を経る）。reject・get・wait・holidays ensure は許可する", () => {
  const line = /^allowed-tools: (.+)$/m.exec(front(read("watch")))?.[1] ?? "";
  assert.doesNotMatch(line, /inbox\.js" approve/);
  for (const w of ['inbox.js" wait', 'inbox.js" get', 'inbox.js" reject', 'holidays.js" ensure']) assert.ok(line.includes(w), w);
});

test("mcp: 除外設定の 4 項目は、設定タブで直すと案内し、コマンドで保存しない。doctor: [情報] の伝え方がある", () => {
  const mcp = read("mcp");
  assert.doesNotMatch(mcp, /selfNames="<名前,名前>"/, "4 項目の保存コマンドは書かない");
  assert.doesNotMatch(mcp, /set calendar selfEmails/);
  for (const k of ["selfEmails", "selfNames", "roomKeywords", "excludeTitles"]) assert.ok(mcp.includes(k), k);
  assert.match(mcp, /設定タブ/);
  assert.match(read("doctor"), /`\[情報\]`/);
});
