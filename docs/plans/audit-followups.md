状態: 進行中

# 監査の指摘への対応 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 見張りの読み取り失敗を知らせ、控えの一時名をプロセスごとに分け、画面の保存の流れを CI の実ブラウザで確かめる。

**Architecture:** 3つは独立している。1 は `tools/inbox.js` の `wait` に、読み取り失敗の知らせを足す（既存の `lastBeatError` と同じ作り）。2 は `tools/cli.js` の一時名を 1 か所変える。3 は `scripts/smoke.mjs` の偽のハンドルに書き込みの記録を足し、保存のシナリオと CI の手順を足す。

**Tech Stack:** Node.js 24（`node --test`）、Playwright（CI の中だけ。`package.json` には入れない）、GitHub Actions（`windows-latest`）。

**Spec:** `docs/spec/audit-followups.md`

## Global Constraints

- 実行時の依存は 0 のまま。`package.json` は変えない（Playwright は `--no-save`）。
- `plugins/project-lens/src/` は変えない。`npm run build` は要らない（`assets/project-lens.html` は変わらない）。
- 文言は日本語。標準エラーの文言は `見張りがデータを読めません: <理由>`（見張りの印の `見張りの印を書けませんでした: <理由>` と並べる）。
- 控えの規則（`.bak` は 1 世代・上書き・初回は作らない）は変えない。
- Python は使わない（開発機の `python` は Store の別名で、止まる）。スクリプトの編集は Edit ツールか node で行う。
- 作業ファイルは CRLF。複数行の置換は、改行を LF にそろえて照合するか、Edit ツールを使う。
- 動作確認していないことは「未確認」と書く（CI で Chromium が動くことは、PR を出すまで未確認）。
- Excel の展開後サイズの上限（300MB）は変えない（SPEC の「見送ること」）。

## Review Focus

- `wait` が読めない理由が毎回変わる（例: 壊れた JSON の位置が変わる）と、同じ理由の抑止が効かず、2 秒ごとに行が出る。理由の文言は、同じ原因なら同じになる（パスと原因の短い文）ことを、テストで確かめる。
- 読めなくなった状態で `--timeout` に達したとき、`end` を出して終わる（読めないことで終了が止まらない）。Task 1 のテストで確かめる。
- 控えの一時名を変えたあと、保存が失敗したとき（置き換えの失敗・`.bak` が書けない）にも、自分の `.<pid>.bak.tmp` が残らない。既存のテスト（`tests/cli.test.js` の 3 件）が、残らないことを確かめている。
- `smoke.mjs` の保存の確認が、書き込みを呼ばなくなっても通ってしまう（偽のハンドルが書き込みを記録しなければ、空振りになる）。Task 3 で、書き込みを壊すと FAIL になることを、手で確かめる。
- CI で、Playwright の取得が失敗したときに、テストが通ったように見えない。`smoke.mjs` は Playwright が無いと終了コード 2 で、CI は失敗になる。

---

### Task 1: 見張りの読み取り失敗を知らせる

**Files:**
- Modify: `plugins/project-lens/tools/inbox.js`（`wait` の `tick`、約 93-102 行）
- Test: `tests/inbox-cli.test.js`（`wait` のテストの並びに足す。ヘルパ `work`・`run`・`writeTwo`・`CLI` は既存）

**Interfaces:**
- Consumes: `readData(path, mine)`（`tools/cli.js`。読めないとき例外）、既存の `lastBeatError` の作り
- Produces: なし（標準エラーの文言 `見張りがデータを読めません: <理由>` だけ）

- [ ] **Step 1: 失敗するテストを書く**

  `wait: 起動後にデータが壊れたら、理由を標準エラーに 1 回だけ出し、直ったあとに壊れたら もう一度出す。依頼の検出と終了は止めない`。`--interval 150 --timeout 4` で `wait` を起動し（`spawn`。既存の「見ている印を書けない」テストと同じ形）、標準エラーと標準出力を集める。次の順に操作し、間に `sleep`（既存のヘルパ）で数回の確認の間隔を空ける。
  1. 起動して 500ms 待つ。標準エラーは空。
  2. `w.data` に `{` を書いて壊し、600ms 待つ。標準エラーは、`/^見張りがデータを読めません: /` に合う行が **ちょうど 1 行**。
  3. 元のデータに戻し（`w.write`）、`run("submit", w.data, "AA", "壊れたあとの依頼")`。標準出力に `request` が出る（検出は止まっていない）。
  4. もう一度壊して 600ms 待つ。標準エラーは、その行が **ちょうど 2 行**。
  5. 終了まで待つ。標準出力の最後が `end`。

- [ ] **Step 2: 失敗を確かめる**

  Run: `node --test --test-name-pattern="データが壊れたら" tests/inbox-cli.test.js`
  Expected: FAIL（標準エラーが空で、行数が 1 にならない）。

- [ ] **Step 3: `wait` の `tick` を直す**

  `let d = null; try { d = readData(...) } catch { }` の `catch` で、`e.message` を `lastReadError` と比べ、違うときだけ `console.error(\`見張りがデータを読めません: ${e.message}\`)` を出して、`lastReadError = e.message` にする。読めたら `lastReadError = null`。`lastReadError` は、`lastBeatError` と並べて宣言する。コメント（「読めないときは、この回の確認を飛ばす」）は、知らせるようになったことに合わせて直す。終了の判定は、読めなくても行う（変えない）。

- [ ] **Step 4: 通ることを確かめる**

  Run: `node --test tests/inbox-cli.test.js`
  Expected: PASS（既存の `wait` のテスト 4 件を含む）。

- [ ] **Step 5: ドキュメントを直す**

  `docs/development/inbox.md` の「見張りと競合」の、`wait` が始めたあとに読めないときの記述（59 行目付近）を、「標準エラーに `見張りがデータを読めません: <理由>` を 1 行出す（同じ理由は続けて出さない。読めた回でリセット）。依頼の検出と終了は止めない」に直す。

- [ ] **Step 6: Commit**

  ```bash
  git add tests/inbox-cli.test.js plugins/project-lens/tools/inbox.js docs/development/inbox.md
  git commit -m "fix: 見張りがデータを読めないとき、理由を標準エラーに 1 回知らせる"
  ```

---

### Task 2: 控えの一時名をプロセスごとに分ける

**Files:**
- Modify: `plugins/project-lens/tools/cli.js:42,46`（`writeText` の説明コメントと `bakTmp`）
- Test: `tests/cli.test.js`（`saveData` のテストの並びに足す）
- Modify: `docs/development/ui-files.md:92`

**Interfaces:**
- Consumes: `saveData(path, data, undefined, opts)`（`tools/cli.js`）
- Produces: なし（一時名 `<path>.<pid>.bak.tmp`）

- [ ] **Step 1: 失敗するテストを書く**

  `saveData: ほかのプロセスの控えの一時ファイル（.bak.tmp）を使わず、消さない`。`data.json` を作り、同じフォルダに `data.json.bak.tmp`（中身 `OTHER`。ほかのプロセスが保存の途中、という想定）を置いてから `saveData` を呼ぶ。保存後に、`data.json.bak.tmp` が残り、中身が `OTHER` のまま。`data.json.bak` には、保存前の内容が入る。フォルダの一覧は、`data.json`・`data.json.bak`・`data.json.bak.tmp` だけ（自分の一時ファイルは残らない）。

- [ ] **Step 2: 失敗を確かめる**

  Run: `node --test --test-name-pattern="ほかのプロセスの控え" tests/cli.test.js`
  Expected: FAIL（`data.json.bak.tmp` が消えるか、中身が変わる）。

- [ ] **Step 3: `bakTmp` を直す**

  `bakTmp = \`${path}.${process.pid}.bak.tmp\``。説明コメント（42 行目）の `<path>.bak.tmp` も合わせる。

- [ ] **Step 4: 通ることを確かめる**

  Run: `node --test tests/cli.test.js`
  Expected: PASS（既存の `saveData` のテスト 6 件を含む。一時ファイルが残らないことを確かめるものは、一覧が `.bak.tmp` を含まないまま通る）。

- [ ] **Step 5: ドキュメントを直す**

  `docs/development/ui-files.md:92` の `<ファイル>.bak.tmp` を `<ファイル>.<pid>.bak.tmp` にする。`grep -rn "bak\.tmp" docs plugins --include=*.md --include=*.js` で、直し忘れがないことを確かめる（SPEC `docs/spec/audit-followups.md` は、旧名を説明している箇所だけが残る）。

- [ ] **Step 6: Commit**

  ```bash
  git add tests/cli.test.js plugins/project-lens/tools/cli.js docs/development/ui-files.md
  git commit -m "fix: 控えの一時ファイル名にプロセス番号を入れ、同時の保存で互いに消さないようにする"
  ```

---

### Task 3: 画面の保存の流れを、実ブラウザで CI から確かめる

**Files:**
- Modify: `scripts/smoke.mjs`（偽のハンドルが書き込みを記録する。保存のシナリオを足す）
- Modify: `.github/workflows/test.yml`（smoke の手順を足す）
- Modify: `docs/development.md`（27・28 行目付近の、CI と smoke の説明）

**Interfaces:**
- Consumes: 画面の部品の印。`[data-addmenu]`（＋ 追加 ▾）→ `[data-addpop="task"]`（タスク追加）→ 窓の `[data-ap="title"]`・`[data-ap="projectId"]`・`[data-ap="due"]` → `[data-ap-submit="close"]`（追加）。入力の検査は `src/ui/views/addpop.js`（必須の欄は、そこを読んで決める）。
- Produces: なし（終了コード 0: PASS／1: FAIL／2: Playwright なし。既存どおり）

- [ ] **Step 1: 今の smoke が通ることを確かめる**

  Run: `node scripts/smoke.mjs`
  Expected: `PASS: ... タブを開き、エラーなし`。Playwright か Chromium が無いときは、`npm i --no-save playwright` と `npx playwright install chromium` を先に実行する（`package.json` が変わらないことを `git status` で確かめる）。

- [ ] **Step 2: 偽のハンドルを、書き込みを記録するものにする**

  ファイルごとに `text` と `lastModified` を持たせる。`getFile` は、いまの値を返す。`createWritable` は、`write` で受けた文字を集め、`close` で `text` を置き換え、`lastModified` を進め（保存後の読み直しで、他の更新と誤認されないように）、`window.__writes[name]`（配列）に、書き込まれた全文を足す。`abort` は、何も記録しない。

- [ ] **Step 3: 保存のシナリオを書く（失敗する形で）**

  全タブの確認のあとに足す。メニューから「タスク追加」を開き、件名 `smoke 追加タスク` と、検査に通る期限などを入れて「追加」を押す。`window.__writes["data.json"]` に書き込みが現れるまで待つ（上限 5 秒）。最後の書き込みを `JSON.parse` し、(a) `tasks` に件名が `smoke 追加タスク` のものがある、(b) `window.__writes["personal.json"]` の最後の書き込み（あれば）には、そのタスクがない、のどちらかが崩れたら `errors` に足す。成功したら、PASS の行に「タスクを追加して保存した」を足す。

- [ ] **Step 4: 通ることを確かめる**

  Run: `node scripts/smoke.mjs`
  Expected: `PASS: ... 保存` を含む。

- [ ] **Step 5: 保存の結線を壊すと FAIL になることを確かめる（手作業。コミットしない）**

  `plugins/project-lens/src/ui/store.js` の `await w.write(JSON.stringify(data, null, 2) + "\n");`（140-141 行付近）を、一時的にコメントアウトし、`npm run build` を実行してから `node scripts/smoke.mjs` を動かす。
  Expected: FAIL（`data.json` への書き込みが現れない）。確かめたら、`git checkout plugins/project-lens/src/ui/store.js plugins/project-lens/assets/project-lens.html` で戻し、`git status` に、この 2 ファイルが出ないことを確かめる。

- [ ] **Step 6: CI に手順を足す**

  `.github/workflows/test.yml` の `npm test` のあとに、次の 3 手順を足す: `npm i --no-save playwright`、`npx playwright install chromium`、`node scripts/smoke.mjs`。それぞれ `name:` を付ける（`Playwright を入れる`・`Chromium を入れる`・`実ブラウザの確認（smoke）`）。

- [ ] **Step 7: ドキュメントを直す**

  `docs/development.md` の、(1) CI の説明（`npm test` を実行する、の記述）に、「そのあとに、Playwright を入れて `node scripts/smoke.mjs` を実行する。失敗したら CI も失敗」を足す。(2) smoke の説明に、「タスクを追加して保存し、書き込まれた `data.json` に入ることを確かめる（`personal.json` には入らない）」を足す。「`npm test` には含めない（Playwright が要る）」は、smoke.mjs の冒頭のコメントにもあるので、CI では別の手順で動かすことに合わせて直す。

- [ ] **Step 8: Commit**

  ```bash
  git add scripts/smoke.mjs .github/workflows/test.yml docs/development.md
  git commit -m "test: smoke に、タスクを追加して保存するシナリオを足し、CI で動かす"
  ```

---

### Task 4: 仕上げ（SPEC・台帳・計画の完了）

**Files:**
- Modify: `docs/spec/audit-followups.md`、`docs/README.md`
- Move: `docs/plans/audit-followups.md` → `docs/plans/archive/audit-followups.md`

- [ ] **Step 1: SPEC を、実装した動作に合わせる**

  SPEC の「動作」「受け入れ条件」が、実装と食い違っていないか読み直す。食い違いは SPEC を直す。受け入れ条件 4（CI で Chromium が動く）は、PR の CI の結果が出るまで「未確認」のまま。

- [ ] **Step 2: ADR は足さない**

  この変更に、「なぜそうしたか」を新しく決めた重要な判断はない（見送った案は SPEC の「見送ること」に書いてある）。

- [ ] **Step 3: 全体の確認**

  Run: `npm test`
  Expected: 全件 PASS。`git diff main --stat` に、`plugins/project-lens/src/` と `assets/` の変更がない。
  Run: `grep -rn "bak\.tmp" docs plugins --include=*.md --include=*.js | grep -v "\.pid\.\|<pid>"`
  Expected: SPEC の旧名の説明の行だけ。

- [ ] **Step 4: 台帳と計画を整える**

  計画の先頭を `状態: 完了` にして、`docs/plans/archive/` へ移す（`git mv`）。`docs/README.md` の「実装計画」の表から、この計画の行を外し（進行中の計画なし、に戻す）、SPEC の行は残す。

- [ ] **Step 5: Commit**

  ```bash
  git add -A docs
  git commit -m "docs: 監査の指摘への対応の計画を完了にする"
  ```

- [ ] **Step 6: PR の本文に書くこと**

  `docs/development/` の直したファイルと節: `inbox.md`（見張りと競合）・`ui-files.md`（控え `.bak`）。`docs/development.md`（CI・smoke の説明）。未確認: CI で Chromium が動くこと。
