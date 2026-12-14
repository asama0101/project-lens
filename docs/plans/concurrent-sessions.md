状態: 進行中

# 見張りの二重起動の防止と、vault-inbox の watch との同時実行 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 見張り（`/project-lens:watch`）の二重起動を防ぎ、vault-inbox の `watch` と同時に動かせるようにする（別々のセッションでも、1 つのセッションでも）。

**Architecture:** `tools/inbox.js wait` が、起動時に「見ている印」（`inbox.watching.at`）の時刻を見る。新しければ待って読み直し、古くなれば `{"event":"started"}` を出して見張りを始め、新しいままなら `{"event":"already_running"}` を出して終わる。印の形と、排他の仕組み（ロックファイルなど）は足さない。手順書（`skills/watch/SKILL.md`）は、`started` を受けてから報告と予定表の更新を行い、自分の Monitor のタスク ID だけを扱う形に書き換える。

**Tech Stack:** Node.js 24 以上（依存なし）、`node --test`。

**Spec:** `docs/spec/concurrent-sessions.md`（「流れ 1〜5」「受入条件 1〜11」は、この SPEC の番号）

## Global Constraints

- テストは `npm test`。`plugins/project-lens/src/` を変えたら `npm run build` を実行し、`assets/project-lens.html` を同じコミットに入れる（古いと `npm test` が落ちる）。
- 作業ブランチは `feat/concurrent-sessions`（いまの `docs/concurrent-sessions-spec` から切る。SPEC とこの計画のコミットを含める）。コミットは Conventional Commits（type は英語、説明は日本語）。
- 秒数は SPEC の値: 印を新しいとみなす 60 秒、待ちの上限 65 秒、読み直し 5 秒おき、印を書く間隔 30 秒、確認の間隔 2 秒（既存の `--interval` の既定）、未来の印を許す幅 5 分（既存の `WATCH_CLOCK_SKEW_MS`）。HTML の「見ていません」の 90 秒（`WATCH_FRESH_MS`）は変えない。
- イベントの形は SPEC のとおり: `{"event":"started"}`、`{"event":"already_running"}`。`request` と `end` は変えない。印の形は `inbox.watching = {at}` のまま。
- `docs/development/` に書く事実（秒数・フラグ名・イベント名）は、コードと同じ値にする。版番号・日付・経緯は書かない（`CLAUDE.md` の「docs の更新方法」）。
- vault-inbox の側は、vault-inbox のリポジトリの計画（`docs/plans/concurrent-sessions.md`）で扱う。受入条件 8 以降は、両方を入れてから確かめる。

## Review Focus

SPEC が含意するが、流れの文面からはテストに落ちにくい場面。各行のテストは、担当の Task に入れてある。

1. 待っている間に、個人ファイルが一瞬読めない（画面の保存と重なった）→ その回は「まだ新しい」と同じ扱いで待ち続け、落ちない（Task 2）。
2. 待っている間に `--timeout` の秒数を過ぎる → 待ちは `--timeout` で打ち切らない。`--timeout` は、見張りを始めてから数える（Task 2）。
3. 印の `at` が日時として読めない文字列 → 印なしと同じで、すぐ始める（Task 1）。
4. `already_running` で終わるとき、他人の印を書き換えない・`.bak` を作らない（Task 2）。
5. 印の書き込みが失敗し続ける間、標準エラーの同じ理由は 1 回だけ（2 秒おきに試し直しても、行が増えない）（Task 3）。

---

### Task 1: 印が新しいかを、幅を渡して判定できるようにする

**Files:**
- Modify: `plugins/project-lens/src/core/inbox.js`（`isWatching`）
- Modify: `plugins/project-lens/assets/project-lens.html`（`npm run build` の出力）
- Test: `tests/inbox.test.js`

**Interfaces:**
- Produces: `isWatching(data, nowMs, freshMs = WATCH_FRESH_MS): boolean` — 第 3 引数を足すだけ。未来の印の扱い（5 分先まで）と、既存の呼び出し（2 引数）の結果は変えない。

- [ ] **Step 1: 失敗するテストを書く**

```js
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
```

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test tests/inbox.test.js`
Expected: 新しいテストの「60 秒の幅では古い」が FAIL

- [ ] **Step 3: `isWatching` に第 3 引数を足し、`npm run build` を実行する**

- [ ] **Step 4: 通ることを確かめる**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add plugins/project-lens/src/core/inbox.js plugins/project-lens/assets/project-lens.html tests/inbox.test.js
git commit -m "feat: 見ている印が新しいかを、幅を渡して判定できる"
```

---

### Task 2: wait が印を見て、started か already_running を出す

**Files:**
- Modify: `plugins/project-lens/tools/inbox.js`（`wait`、`FLAGS`、`wait` の引数の検査、`USAGE` の `wait` の行）
- Test: `tests/inbox-cli.test.js`

**Interfaces:**
- Consumes: `isWatching(data, nowMs, freshMs)`（Task 1）
- Produces:
  - 内部用のフラグ（`--interval` と同じ扱い。SKILL.md と `USAGE` には書かない）。値は秒で、0 より大きい数。違えば、標準エラーに `--<名前> は 0 より大きい数にしてください` を出して終了コード 2。

    | フラグ | 既定 | 意味 |
    |---|---|---|
    | `--fresh` | 60 | 印を「別の見張りが動いている」とみなす秒数 |
    | `--startwait` | 65 | 印が古くなるのを待つ上限 |
    | `--recheck` | 5 | 待っている間に読み直す間隔 |

  - `wait` の出力の順（標準出力、1 行 1 イベント）:
    - 印がない・古い・未来・読めない → すぐに自分の印を書き、`{"event":"started"}`、そのあと `pending` の `request`…、`--timeout` があれば `{"event":"end"}`。
    - 印が新しい → `--recheck` おきに読み直す。古くなったら上と同じ。`--startwait` を過ぎても新しければ `{"event":"already_running"}` を出して、終了コード 0 で終わる。
  - 待っている間は、印を書かず、`request` も出さない。読めなかった回は「まだ新しい」と同じ扱いにする（Review Focus 1）。
  - `--timeout` は、`started` を出した時点から数える（Review Focus 2）。
  - 最初の印の書き込みが失敗しても、`started` は出す（いまと同じく、標準エラーに理由を出し、次の回に書く）。

- [ ] **Step 1: 失敗するテストを書く**

`tests/inbox-cli.test.js` の `startWait` の近くに足す。印は `w.json()` で読み、`inbox.watching = { at }` を入れて `w.write()` で書く。秒数は、`--fresh 1 --startwait 2 --recheck 0.2`（受入条件の 60・65・5 秒の縮小版）。

```js
test("wait: 新しい印が書かれ続けている間は、started も request も出さず、待ちの上限で already_running を出して終わる。印は書き換えない", async () => {
  // 依頼を 1 件 submit。テストが 200ms おきに印を書き続ける（最後に書いた at を覚える）
  // startWait(w, ["--fresh", "1", "--startwait", "2", "--recheck", "0.2"])
  // → イベントは [{ event: "already_running" }] だけ。かかった時間は 2 秒以上 5 秒以内（受入条件 1）
  // → 終了後の watching.at は、テストが最後に書いた値。personal.json.bak は、起動前と同じ（Review Focus 4）
});

test("wait: 新しい印を 1 回だけ書いて止めると、古くなったあとに started を出し、そのあとに request を出す", async () => {
  // 依頼を 1 件 submit。印を 1 回書く。startWait(w, ["--fresh", "1", "--startwait", "4", "--recheck", "0.2", "--timeout", "1"])
  // → ev[0] は started、そのあとに request（R1）、最後は end。already_running はない（受入条件 2）
  // → started までに 1 秒以上かかっている
});

for (const [name, mark] of [["ない", null], ["60 秒より古い", -61000], ["5 分より先の未来", 6 * 60 * 1000], ["日時として読めない", "きのう"]]) {
  test(`wait: 印が${name}ときは、待たずに started を出す`, async () => {
    // 既定の --fresh（60 秒）のまま。startWait(w, ["--timeout", "1"]) → ev[0] は started。起動から started まで 5 秒以内（受入条件 3）
    // 終了後の watching は { at } だけ（キーは at の 1 つ。受入条件 5）
  });
}

test("wait: 待っている間に個人ファイルが読めなくなっても落ちず、直って印が古くなれば started を出す", async () => {
  // 印を書いて起動（--fresh 1 --startwait 4 --recheck 0.2 --timeout 1）。300ms 後に personal.json を "{" にし、600ms 後に元へ戻す（印は古いまま）
  // → 終了コード 0、started が出る（Review Focus 1）
});

test("wait: --timeout は started から数える（待ちの間に過ぎても、待ちは打ち切らない）", async () => {
  // 印を 1 回書く。--fresh 2 --startwait 4 --recheck 0.2 --timeout 1 → started が出て、そのあとに end。already_running も、started の前の end もない（Review Focus 2）
});

test("wait: --fresh・--startwait・--recheck は 0 より大きい数。違えば終了コード 2", () => {
  // 442 行目付近の --interval 0 のテストと同じ形で、3 つとも "0" と "x" を確かめる
});
```

既存の `wait` のテストは、`ev.some(...)`・`ev.at(-1)` で見ているので、先頭に `started` が増えても通る。通らないものがあれば、`started` を含める形に直す。

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test tests/inbox-cli.test.js`
Expected: 新しいテストが FAIL

- [ ] **Step 3: 実装する**

`wait(path, o)` の先頭に、印を見る段を足す。`isWatching(readData(path, o.mine), Date.now(), freshMs)` が false になるまで `--recheck` おきに読み直し、`--startwait` を過ぎたら `already_running` を出して戻る。false になったら、いまの `tick` の見張りを始める（`started` の時刻をここで取り、最初の `tick` の中で、印を書いたあと・`request` の前に `started` を出す）。関数の冒頭コメントと `USAGE` の `wait` の行（「依頼を待つ。…」）に、`started`・`already_running` を足す。

- [ ] **Step 4: 通ることを確かめる**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add plugins/project-lens/tools/inbox.js tests/inbox-cli.test.js
git commit -m "feat: wait が見ている印を見て、二重起動なら already_running で終わる"
```

---

### Task 3: 印の書き込みが失敗したら、次の回に試し直す

**Files:**
- Modify: `plugins/project-lens/tools/inbox.js`（`wait` の印を書く箇所）
- Test: `tests/inbox-cli.test.js`

**Interfaces:**
- Produces: 印の書き込みが失敗した回のあとは、30 秒を待たずに、次の回（`--interval`。既定 2 秒）にもう一度書く。成功したら、30 秒ごとに戻る。標準エラーの「同じ理由は 1 回だけ」は変えない。

- [ ] **Step 1: 失敗するテストを書く**

```js
test("wait: 印の書き込みが失敗したら、次の回に試し直す（30 秒を待たない）。同じ理由は 1 回だけ知らせる", async () => {
  // 検証に通らないデータ（tasks[0].projectId = "ZZ"）で起動（--interval 150 --timeout 3）
  // 600ms 待つ → watching.at はまだない。標準エラーの「見張りの印を書けませんでした」は 1 行だけ（Review Focus 5）
  // データを直す → 1 秒以内に watching.at が書かれる（受入条件 4）
});
```

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test tests/inbox-cli.test.js`
Expected: FAIL（直したあとも、30 秒たつまで印が書かれない）

- [ ] **Step 3: 実装する**

`catch` の中で `lastBeat = 0` に戻す。コメントの「次の回にもう一度試す」は、そのまま正しくなる。

- [ ] **Step 4: 通ることを確かめる**

Run: `npm test`
Expected: PASS（既存の「標準エラーに理由を 1 回だけ出し」のテストも）

- [ ] **Step 5: コミット**

```bash
git add plugins/project-lens/tools/inbox.js tests/inbox-cli.test.js
git commit -m "fix: 見ている印の書き込みが失敗したら、次の回に試し直す"
```

---

### Task 4: watch の SKILL.md を、started とタスク ID に合わせる

**Files:**
- Modify: `plugins/project-lens/skills/watch/SKILL.md`
- Test: `tests/skills.test.js`

**Interfaces:**
- Consumes: Task 2 のイベント（`started`・`already_running`）。
- Produces: 書き換えたあとの SKILL.md の決まり（下の表）。テストは、各行の「確かめる語」が本文にあることを見る。

| 節 | 決まり（SPEC の流れ） | 確かめる語 |
|---|---|---|
| 用語 | `started`（見張りが始まった）と `already_running`（別の見張りが動いている）を足す。「タスク ID」は、`inbox.js wait` を Monitor で起動したときに返る ID に限る | `started`、`already_running` |
| 全体の流れ・手順1 | Monitor を起動したら、返った ID を「起動中の ID」として持つ。`started` が届くまで、「見張りを始めました」と伝えず、手順 1.5〜1.7 も行わない（流れ 3） | `started` が届くまで |
| 手順1 | `started` が届いたら、その ID を自分の ID として覚え（前の ID は置き換える）、最初の起動なら「見張りを始めました（タスク ID: …）」、張り直しなら「見張りを張り直しました（タスク ID: …）」と伝えて、手順 1.5〜1.7 を行う（流れ 3・4） | `見張りを張り直しました` |
| 手順1 | `already_running` が届いたら、手順 1.5〜1.7 を行わず、依頼も処理せず、張り直さない。その起動の ID は捨て、覚えている ID は変えない。案内は、SPEC の流れ 3 の 2 つの文面（最初の起動のとき・自分の期限切れで張り直したとき）を、そのまま書く | `そのセッションで止めてから、もう一度実行してください`、`このセッションの見張りを終わります` |
| 手順1 | 自分の ID の Monitor が動いているのに、もう一度実行して `already_running` が届いたら、「このセッションで、すでに見張りが動いています（タスク ID: …）」と伝え、動いている見張りは続ける（流れ 4） | `このセッションで、すでに見張りが動いています` |
| 手順2・3 | 処理するのは、自分の ID の Monitor の `request` だけ。自分の ID でない通知とイベント（`STARTED`・`CHANGED`・`SESSION_END`・`{"error": …}` など）は無視する（流れ 4） | `SESSION_END` |
| 手順4 | 期限切れの通知が自分の ID のときだけ、張り直す（流れ 4） | `自分の ID` |
| 見張りを止めるとき | TaskStop に渡すのは、自分の ID だけ。「この会話で Monitor を起動したとき（…そのすべて）」の書き方をやめる。ID が分からず「止めたと記録」したとき、張り直さないのは project-lens の見張りだけ（流れ 4） | `TaskStop` |
| 既知の制限（新しい節） | 同じセッションの vault-inbox の監視が、確認やコマンドの承認を待っている間は、依頼は処理されない。1 つのセッションで並べるには、Vault のルートと `.project-lens/` のあるフォルダが、同じ作業フォルダでなければならない（流れ 4） | `同じ作業フォルダ` |

- [ ] **Step 1: 失敗するテストを書く**

`tests/skills.test.js` の「watch: Monitor で wait を動かし…」のテストを直す。上の表の「確かめる語」を足し、`"そのすべて）に返ったタスク ID を、TaskStop に渡して止めます"` の確認は「`そのすべて` がない」に変える。ほかの確認（`1800000`・`TaskList` がない、など）は残す。

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test tests/skills.test.js`
Expected: FAIL

- [ ] **Step 3: SKILL.md を書き換える**

frontmatter（`allowed-tools`・`description`）は変えない。手順 1.5〜1.7 の中身も変えない（始める条件だけ、「`started` が届いたら」に変える）。

- [ ] **Step 4: 通ることを確かめる**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: コミット**

```bash
git add plugins/project-lens/skills/watch/SKILL.md tests/skills.test.js
git commit -m "feat: 見張りの手順が started を待ち、自分の Monitor のタスク ID だけを扱う"
```

---

### Task 5: 文書を直す

**Files:**
- Modify: `docs/development/inbox.md`、`docs/development/design-decisions.md`、`docs/guide.md`
- Modify: `docs/spec/concurrent-sessions.md`、`docs/README.md`

- [ ] **Step 1: 文書を、変えた動作に合わせる**

| 文書 | 直すこと |
|---|---|
| `docs/development/inbox.md` の「見張りと競合」 | イベントは `started`・`request`・`end`・`already_running` の 4 つ。起動時の判定（60 秒・65 秒・5 秒おき）と内部用のフラグ（`--fresh`・`--startwait`・`--recheck`）。印の書き込みの失敗は次の回に試し直す。止めるのは自分の ID だけ（「すべて」の記述を直す）。「止めたと記録」のあとは、最大 30 分 `already_running` で終わる。Task 4 の 2 つの制限。未確認の点（1 つのセッションで並べる動作は、Task 6 で確かめるまで「未確認」と書く） |
| `docs/development/design-decisions.md` | 「見張りの二重起動を『見ている印』の時刻で防ぐ」を 1 項目足す。見送った案と理由: 排他的に作るロックファイル（印と二重に持つことになる）、印に合言葉を足す（印の時刻だけで足りる）、`wait` を外から止める合図（「止めたと記録」のあと最大 30 分始め直せない点は、リスクとして残した）。「並行実行のロック」の記述は変えない |
| `docs/guide.md` の見張りの説明（267〜299 行目付近） | 別のセッションで見張りが動いているときは、約 65 秒後に案内を出して始めないこと。張り直しのたびに、最大約 65 秒、依頼の処理が遅れること |

`grep -rn "そのすべて\|request` と `end` だけ" docs/` を実行し、古い記述が残っていないことを確かめる。

- [ ] **Step 2: 全体を確かめる（受入条件 6）**

Run: `npm test`
Expected: PASS

- [ ] **Step 3: 完了条件（`docs-rules.md`）**

1. `docs/spec/concurrent-sessions.md` を、実装した動作に合わせる（実装で SPEC と違えた点があれば、SPEC を直す）。
2. ADR を足す: `docs/adr/0006-watch-mark-prevents-double-watch.md`（状態: 採用。見張りの二重起動を「見ている印」の時刻で防ぐ。見送った案は、上の 3 つ）。`design-decisions.md` の項目は 1〜2 文にして、ADR を指す（同じ内容を 2 か所に書かない）。
3. `docs/README.md` の台帳で、SPEC の行の「未実装」を消し、ADR の行を足し、実装計画の行を消す。
4. この計画の先頭を `状態: 完了` にして、`docs/plans/archive/` へ移す（Task 6 の手での確認が終わってから）。

- [ ] **Step 4: コミット**

```bash
git add docs
git commit -m "docs: 見張りの二重起動の防止に合わせて文書を直す"
```

版は、ここでは上げない。リリースするときに、`docs/development.md` の「リリースの手順」に従って上げる（`feat` があるので、MINOR を上げる対象）。

---

### Task 6: 手で確かめる（受入条件 7〜11）

`claude --plugin-dir ./plugins/project-lens` で、直した版を使う。8 以降は、vault-inbox の直した版も入れてから行う。利用者と一緒に確かめる。「見張りが動いている」は、`started` が届き、`already_running` が出ておらず、印の `at` が 60 秒以内であることで判定する。

- [ ] **Step 1: 受入条件 7 を確かめる**（project-lens だけで確かめられる。別のセッションで見張りを動かしてから実行する）
- [ ] **Step 2: 受入条件 8・9・11 を確かめる**（1 つのセッションで両方。30 分の期限切れを 2 回待つ。`inbox.js wait` のプロセスの数は、PowerShell の `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -match 'inbox.js" wait'` で数える）
- [ ] **Step 3: 受入条件 10 を確かめる**（別々のセッションで、両方の順）
- [ ] **Step 4: 結果を `docs/development/inbox.md` の「見張りと競合」に書く**（確かめたことは「確認済み」、確かめられなかったことは「未確認」）。Task 5 の完了条件 4 を行い、コミットする

```bash
git add docs
git commit -m "docs: 見張りと vault-inbox の監視の同時実行の確認を記録する"
```
