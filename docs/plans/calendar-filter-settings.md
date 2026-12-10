状態: 進行中

# 予定表の取り込みの除外設定 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 予定表の取り込みの除外設定 4 項目（`selfEmails`・`selfNames`・`roomKeywords`・`excludeTitles`）を、設定タブで見て・直せるようにする。

**Architecture:** 4 項目の保存先を `project-lens-mcp.json` から `personal.json` の `settings` へ移す。画面は設定タブに節「予定表の取り込み」を足し、取り込みの CLI は読み込んだデータの設定から 4 項目を読む。`server`・`listTool` は `project-lens-mcp.json` のまま。

**Tech Stack:** Node.js 24（`node --test`）、依存なしの ES モジュール、単一 HTML（`npm run build`）。

**Spec:** `docs/spec/calendar-filter-settings.md`

## Global Constraints

- Windows 専用。Node.js 24 以上。テストは `npm test`（`node --test`）。
- `plugins/project-lens/src/` を変えたら `npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` をコミットする（古いと `npm test` が失敗する）。
- 4 項目は、共有ファイル（`data.json`）に入れない。個人の設定（`core/split.js` の `PERSONAL_SETTINGS`）に置く。
- 4 項目の値は、空でない文字列の配列。入力は、カンマ区切りの文字列で、前後の空白を除き、空の項目を捨て、全部空ならキーを消す。名前・件名の言葉にカンマは入れられない。
- 古い `project-lens-mcp.json` の 4 項目は読まない（自動の移行はしない）。残っていれば、取り込みの結果の `warnings` に「設定タブへ移してください」を出す。
- 動作確認をしていないことは、docs に「未確認」と書く。docs に版番号・PR 番号・日付・経緯は書かない。
- コミットは Conventional Commits（type は英語、説明は日本語）。末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。

## Review Focus

- 設定の `selfEmails` などが配列でなく文字列（手で壊した `personal.json`）: CLI は理由を出して止まり、何も書かない（Task 2）。画面は警告を出し、入力欄は空で描く（Task 4）。
- 4 項目をすべて空にして保存: キーが消え、取り込みは「自分を特定できない」警告を出して何も除かない（Task 1・2）。
- 4 項目が共有ファイルへ漏れない: `splitData` の結果で、`data.json` 側の `settings` に 4 項目がない（Task 1）。
- 古い `project-lens-mcp.json` に 4 項目が残っている: 読まれず、警告が出る（Task 2）。
- 入力の癖（`a,,b`・前後の空白・全角空白だけの項目）: 空の項目を捨てて `["a","b"]` になる（Task 1）。

---

### Task 1: 保存先と編集（コア）

**Files:**
- Modify: `plugins/project-lens/src/core/split.js:5`（`PERSONAL_SETTINGS`）
- Modify: `plugins/project-lens/src/ui/edit.js`（`updateSettings`、約 630〜657 行）
- Modify: `plugins/project-lens/src/core/schema.js`（`validate` の `settings.*` の注意、約 235〜256 行）
- Test: `tests/split.test.js`、`tests/edit.test.js`、`tests/schema.test.js`

**Interfaces:**
- Produces: `CALENDAR_FILTER_KEYS = ["selfEmails", "selfNames", "roomKeywords", "excludeTitles"]`（`core/schema.js` から export。Task 2・4 が使う）。`updateSettings(data, patch)` は、`patch` にこの 4 つのキー（値はカンマ区切りの文字列）を受ける。

- [ ] **Step 1: 失敗するテストを書く**
  - `split.test.js`: 既存の「個人の設定」のテスト（84〜86 行）を、`settings` に `roomKeywords: ["会議室"]`・`excludeTitles: ["朝会"]` を足して、`Object.keys(personal.settings).sort()` が `["excludeTitles","holidays","roomKeywords","selfNames"]`、共有側の `settings` に 4 項目がないことを検査する形に直す。
  - `edit.test.js`: `updateSettings(d, { selfNames: " a, ,b ,, " }).settings.selfNames` が `["a","b"]`。`{ excludeTitles: "" }` でキーが消える。`{ selfEmails: "x@y" }` を足しても `waitingLongDays` など他の項目は残る。
  - `schema.test.js`: `settings.selfEmails: "x"`（文字列）と `settings.excludeTitles: ["", "a"]` に、それぞれ `settings.selfEmails:`・`settings.excludeTitles:` で始まる warning が出る。正しい配列では出ない。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/split.test.js tests/edit.test.js tests/schema.test.js` → 追加したテストが FAIL。
- [ ] **Step 3: 実装** 
  - `core/schema.js` に `export const CALENDAR_FILTER_KEYS` を足し、`validate` に、4 項目それぞれ「定義があり、空でない文字列の配列でない」とき `warn("settings.<キー>: 空でない文字列の配列にしてください（…取り込みでこの項目は使われません）")`。
  - `core/split.js` の `PERSONAL_SETTINGS` に `roomKeywords`・`excludeTitles` を足す（`CALENDAR_FILTER_KEYS` を使ってよいが、`selfEmails`・`selfNames` 以外の既存の 2 つは変えない）。
  - `edit.js` の `updateSettings` に、`patch` の 4 キーを、`String(v).split(",")` → `trim` → 空を除く → 1 件以上ならその配列、なければ `delete`、で反映する分岐を足す。関数の説明コメントも直す。
- [ ] **Step 4: 通ることを確かめる** 同じコマンド → PASS。
- [ ] **Step 5: コミット** `git add tests/split.test.js tests/edit.test.js tests/schema.test.js plugins/project-lens/src/core/split.js plugins/project-lens/src/core/schema.js plugins/project-lens/src/ui/edit.js` → `feat: 予定表の除外設定の 4 項目を、個人ファイルの設定として保存・編集できるようにする`

### Task 2: 取り込みの CLI が、データの設定から読む

**Files:**
- Modify: `plugins/project-lens/src/import/calendar.js`（`calendarFilters` を足す。`excludeSolo` の警告の文言）
- Modify: `plugins/project-lens/tools/intake.js:99-110`（`calendar-*` の設定の組み立て）と、使い方の文（19・20 行）
- Test: `tests/calendar.test.js`、`tests/intake-cli.test.js`

**Interfaces:**
- Consumes: Task 1 の `CALENDAR_FILTER_KEYS`。
- Produces: `calendarFilters(data, mcpCalendar) -> { cfg, errors, legacy }`（`import/calendar.js` から export）。`cfg` は、`data.settings` にある 4 項目だけを持つオブジェクト（`planCalendarSync`・`planAutoSync` の `cfg` 引数にそのまま渡せる）。`errors` は、4 項目のうち空でない文字列の配列でないものの文言（`settings.<キー>: …`）。`legacy` は、`mcpCalendar`（`project-lens-mcp.json` の `calendar`。無ければ `undefined`）に残っている 4 項目のキー名の配列。

- [ ] **Step 1: 失敗するテストを書く**
  - `calendar.test.js`: `calendarFilters({settings:{selfEmails:["a@x"],excludeTitles:["朝会"]}}, {server:"s",listTool:"l"}).cfg` が `{selfEmails:["a@x"],excludeTitles:["朝会"]}`、`errors` と `legacy` が空。`settings.selfEmails: "a"` で `errors.length === 1`。`mcpCalendar` に `selfNames: ["me"]` があるとき `legacy` が `["selfNames"]` で、`cfg` には入らない。`excludeSolo` の未設定の警告が `設定タブ` を含む。
  - `intake-cli.test.js`: 既存の `homeWith({ selfEmails: [...] })` で 4 項目を渡しているテスト（225〜292 行）を、4 項目を個人ファイルの設定に入れる形に直す（テストの `work()` が作る個人ファイルに `settings` を足す。ヘルパーを読んで合わせる）。新しいテスト: (a) 個人ファイルの `settings.selfEmails` で、自分だけの予定が `excluded` に出る（`calendar-plan`）。(b) `project-lens-mcp.json` だけに `selfEmails` があるとき、除かれず、`warnings` に「設定タブ」が出る。(c) `settings.selfEmails` が文字列のとき、終了コード 1・メッセージに `selfEmails`・データは変わらない（`calendar-plan`・`calendar-apply` の両方）。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/calendar.test.js tests/intake-cli.test.js` → FAIL。
- [ ] **Step 3: 実装** `calendarFilters` を `import/calendar.js` に足す。`tools/intake.js` は、`calendar-*` のとき、`readData` した結果に `calendarFilters(d, readMcpConfig(home).calendar)` を掛け、`errors` があれば例外（メッセージに `project-lens-mcp.json` ではなく設定タブの値であることが分かる文言）、なければ `opts.calendar = cfg`。`legacy` があれば、`calendar-plan`・`calendar-auto`（`warnings` を出すコマンド）の `warnings` の末尾に「project-lens-mcp.json の <キー> は読みません。設定タブの「予定表の取り込み」へ移してください」を足す。`server`・`listTool` の検査（`validateMcpConfig`）は、これまでどおり残すが、`mcpCalendar` が無くても取り込みの除外は動く。`excludeSolo` の警告の「`/project-lens:mcp` で設定してください」を「設定タブの「予定表の取り込み」で設定してください」に替える。
- [ ] **Step 4: 通ることを確かめる** 同じコマンド → PASS。
- [ ] **Step 5: コミット** `feat: 予定表の取り込みの除外設定を、データの設定から読む`

### Task 3: `mcpconf` から 4 項目の保存をやめる

**Files:**
- Modify: `plugins/project-lens/src/import/mcpconf.js`（`OPTIONAL`・`validateMcpConfig`・`setMcpRole`）
- Modify: `plugins/project-lens/tools/mcpconf.js:12`（使い方の文）
- Test: `tests/mcpconf.test.js`、`tests/doctor.test.js`

**Interfaces:**
- Consumes: Task 2（先に、4 項目の読み先が替わっている）。
- Produces: `setMcpRole` は `server`・`listTool` だけを受け、4 項目は「不明な項目です」の例外。`validateMcpConfig` は `server`・`listTool` だけを検査する。

- [ ] **Step 1: テストを直す・足す** `mcpconf.test.js` の 4 項目（カンマ区切り・空で消す・合成・配列でないとエラー）のテストを消し、`setMcpRole(dir, "calendar", { server: "s", listTool: "l", selfEmails: "a" })` が「不明な項目です」で例外、`server`・`listTool` だけの保存と、他の役割・`savedAt` を保つ既存のテストは残す。`doctor.test.js` が 4 項目に触れていれば直す。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/mcpconf.test.js tests/doctor.test.js` → 新しいテストが FAIL。
- [ ] **Step 3: 実装** `OPTIONAL` と、それを使う分岐を消す。`tools/mcpconf.js` の使い方を、`server`・`listTool` だけの説明にする。既存のファイルに残る 4 項目は、読み書きで保つだけ（消さない・検査しない）。
- [ ] **Step 4: 通ることを確かめる** 同じコマンド → PASS。`npm test` 全体も実行し、Task 4・5 に起因しない失敗がないことを確かめる。
- [ ] **Step 5: コミット** `refactor: mcpconf で予定表の除外設定の保存をやめる`

### Task 4: 設定タブの節「予定表の取り込み」

**Files:**
- Modify: `plugins/project-lens/src/ui/prefs.js:61`（`SETTINGS_FOLDS`）
- Modify: `plugins/project-lens/src/ui/views/settings.js`（節の追加。`rules` と `wbs` の間）
- Modify: `plugins/project-lens/src/ui/app.js`（`changeSetting`、約 1452 行）
- Test: `tests/prefs.test.js:81`、`tests/views.test.js`（設定タブの描画のテストの置き場。無ければ近いファイル）

**Interfaces:**
- Consumes: Task 1 の `CALENDAR_FILTER_KEYS`・`updateSettings`。
- Produces: 折りたたみの節 ID `"cal"`（`SETTINGS_FOLDS` は `["basic","days","nat","hol","wrk","rules","cal","wbs"]`）。入力は `data-set="<キー>"`（4 つ。値はカンマ区切り、`aria-label` あり）。

- [ ] **Step 1: 失敗するテストを書く**
  - `prefs.test.js`: `SETTINGS_FOLDS` が上の配列。
  - `views.test.js`: `renderSettings` が、`settings.selfEmails: ["a@x","b@y"]` のとき `data-set="selfEmails"` の入力の値が `a@x, b@y`。4 つの `data-set` がある。`settings.selfEmails: "x"` のとき入力は空で、`settings.selfEmails:` の注意が出る。`closed: ["cal"]` で `details[data-fold="cal"]` が `open` でなく、注意があれば見出しに「注意 1 件」が出る。説明の文に、短い言葉が本物の会議を除外すること・カンマで区切ること・MCP の指定は `/project-lens:mcp` で行うことがある。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/prefs.test.js tests/views.test.js` → FAIL。
- [ ] **Step 3: 実装** 
  - `settings.js`: `fold("cal", "panel fold", "h2", "予定表の取り込み", …, warnN(…4 つ))`。4 行の表（項目・値・説明。「基本の設定」と同じ作り）。説明の文は、`docs/spec/calendar-filter-settings.md` と `skills/mcp/SKILL.md` の用語の表の言い方に合わせる（自分のメールアドレス・名前、会議室の言葉、取り込まない件名の言葉）。保存先が個人ファイルであることを一文で書く。
  - `app.js` の `changeSetting`: `CALENDAR_FILTER_KEYS.includes(k)` のとき、`apply((d) => updateSettings(d, { [k]: el.value }), "設定を保存しました", { quiet: true })`（描き直さない）。保存後、入力の値を保存された値（配列を `", "` でつないだもの）に整える。
  - `prefs.js` の `SETTINGS_FOLDS` に `"cal"`。
- [ ] **Step 4: 通ることを確かめる** 同じコマンド → PASS。
- [ ] **Step 5: 実ブラウザで確かめる** `npm run build` のあと、`docs/development/ui-files.md` の「ファイルを開く」の動作確認の手順（Playwright、Chromium、ファイルのハンドルを偽物に差し替え）に倣って、(a) 設定タブに節が出る、(b) 「自分の名前」に `a, b` を入れて外すと `personal.json` だけが書かれ、`settings.selfNames` が `["a","b"]`、(c) 再読み込みで値が戻る、(d) `data.json` に 4 項目が入らない、を確かめる。できなければ、Task 5 の docs に「未確認」と書く。
- [ ] **Step 6: コミット** `feat: 設定タブに予定表の取り込みの除外設定の節を足す`（`assets/project-lens.html` を含める）

### Task 5: スキル・文書・仕上げ（完了条件）

**Files:**
- Modify: `plugins/project-lens/skills/mcp/SKILL.md`（description・導入・用語の表・全体の流れ・手順1・4・5）
- Modify: `docs/guide.md`（107・132〜136・163〜164・352〜378 行の周辺）、`README.md`（71・80 行。`/project-lens:mcp` の説明が「4 項目も聞く」意味になっていないか）
- Modify: `docs/development/design-decisions.md`（MCP を同梱しない 36・37 行、96・115・116 行の周辺。新しい 1 項目）、`docs/development/intake.md`（21〜32 行の「設定は `project-lens-mcp.json` の `calendar` の任意の項目…」）、`docs/development/cli.md:14`、`docs/development/ui-files.md`（設定タブの節の数と構成・分割の表 58 行・新しい節の説明）
- Test: `tests/skills.test.js:180`、`tests/agents.test.js:215`

- [ ] **Step 1: スキルの文言のテストを直す** `skills.test.js:180` の `selfNames="<名前,名前>"` と `二重引用符で囲む` の検査を、手順4 が設定タブへの案内になった形に替える（案内の文に「設定タブ」「予定表の取り込み」を含むこと）。`agents.test.js:215` の「保存済みの selfEmails があれば、手順 4 で聞き直さない」は、手順4 が聞かなくなったので、「手順4 は設定タブを案内し、聞かない」に替える。`node --test tests/skills.test.js tests/agents.test.js` → FAIL を確かめる。
- [ ] **Step 2: `skills/mcp/SKILL.md` を直す** 手順4 を「自分のメールアドレス・名前・会議室の言葉・除外する件名の言葉は、HTML の設定タブ「予定表の取り込み」で設定する」と伝える手順にする（コマンドは書かない）。手順1 の「保存済みなら…変えるかを聞き、変えないなら手順4 へ」を、手順5 へ進む形にする。手順5 の `selfNames` の確認は、利用者が設定タブの値と、取得できた参加者の表示名を見比べる言い方にする。用語の表の 4 項目の行は、保存先が設定タブであることを添える。
- [ ] **Step 3: 利用者向けの文書を直す** `docs/guide.md:107` を「自分のメールアドレスと名前は、個人ファイル（`.project-lens/` の `personal.json`）に保存されます。個人ファイルは git で管理しないでください」の趣旨に直す。`docs/guide.md` の 4 項目を `/project-lens:mcp` で設定する説明（352〜378 行の周辺）を、設定タブへの案内に直す。`docs/guide.md:150・164` の「`project-lens-mcp.json`（予定表の MCP の指定）」の説明は、`server`・`listTool` だけになったことが分かるようにする。
- [ ] **Step 4: 開発者向けの文書を直す** `design-decisions.md` に 1 項目「予定表の除外設定は、個人ファイルの設定に置く」（理由: 会話を始めずに画面で直すため。見送った案: `project-lens-mcp.json` を画面から読み書きする（3 つ目のファイル・権限・競合が増え、得られるのは `server`・`listTool` の編集だけ）、画面は表示だけにする（目的に合わない）。受け入れたこと: メールアドレスが個人ファイルに入る。古い `project-lens-mcp.json` の 4 項目は読まず警告だけ）を足し、`MCP を同梱しない` の項の「このファイルには…」と、`/project-lens:mcp` の手順の記述を、`server`・`listTool` だけの形に直す。`intake.md`・`cli.md`・`ui-files.md` も、4 項目の置き場と、設定タブの節数（4 つ → 5 つ、7 つの `<details>` → 8 つ）を直す。
- [ ] **Step 5: 旧名・旧い置き場の残りを探す** `grep -rn "selfEmails\|selfNames\|roomKeywords\|excludeTitles" docs/ README.md plugins/project-lens/skills plugins/project-lens/agents plugins/project-lens/tools` の全ヒットを見て、`project-lens-mcp.json` に保存・`/project-lens:mcp` で設定、と読める記述が 0 件になるまで直す（`docs/plans/archive/`・`docs/spec-grill/`・`docs/spec/` の当時の合意は直さない）。
- [ ] **Step 6: 通ることを確かめる** `npm run build && npm test` → 全部 PASS。出力の件数を報告に書く。
- [ ] **Step 7: 完了条件（`~/.claude/reference/docs-rules.md`）** (1) `docs/spec/calendar-filter-settings.md` を実装に合わせる（「未確認」は、Task 4 Step 5 の結果に合わせる）。(2) 新しい ADR は足さない（このプロジェクトでは、決定を `design-decisions.md` に書く）。(3) `docs/README.md` の台帳から、この計画の行を消し、「（進行中の計画はありません）」に戻す。(4) この計画の先頭を `状態: 完了` にして `docs/plans/archive/` へ移す。
- [ ] **Step 8: コミット** `docs: 予定表の除外設定の置き場の変更に合わせて、スキルと文書を直す`
- [ ] **Step 9: PR の本文** 本文に、「`docs/development/` の直したファイル名と節の名前」（`design-decisions.md`・`intake.md`・`cli.md`・`ui-files.md` の直した節）を書く。

---

## 自己点検

- 設計書の「決めたこと」の 7 項目 → 保存先・4 項目の追加 = Task 1、節と入力 = Task 4、CLI の読み先 = Task 2、`mcpconf`・手順4 = Task 3・5、古い設定の警告 = Task 2、文書 = Task 5。漏れなし。
- 名前の一貫: `CALENDAR_FILTER_KEYS`（Task 1 → 2・4）、`calendarFilters`（Task 2）、節 ID `cal`（Task 4）。
