状態: 実施中

# 「中止」「Cancelled」の廃止 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/remove-cancelled.md`）の流れ 1〜7 を、動くアプリにする。
**進め方:** 旧い値の読み替え（足すだけ）→ タスクの Cancelled を外す（core・編集 → 画面）→ プロジェクトの中止を外す（core・判定 → 画面）→ WBS 取り込みと agents → docs と全体の確認。タスク 1 は何も外さないので、タスク 2 以降を 1 つずつ入れても、毎回 `npm test` が通る。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。
**SPEC:** `docs/spec/remove-cancelled.md`（「SPEC 流れ N」は、その章の番号）。行番号は着手時点の目安で、ずれたら関数名で探す。
**ブランチ:** `feat/gantt-project-improvements`（作成済み。SPEC のコミットがある。このブランチの続きに積む）。

## 全体の制約（SPEC から、そのまま）

- 状態の一覧: `PROJECT_STATUS` = ["進行中", "保留", "完了"]、`TASK_STATUS` = ["To Do", "In Progress", "Waiting", "Done"]。
- 旧い値の表（`src/core/schema.js`）: `LEGACY_PROJECT_STATUS = { 計画中: "進行中", 中止: "完了" }`、`LEGACY_TASK_STATUS = { Cancelled: "Done" }`。`validate` は、プロジェクト・タスクのどちらの旧い値も、エラーにも注意にもしない。読み替えは `mergeData`（`src/core/split.js`）の 1 か所で、共有ファイルの projects と tasks の両方に行う。読み替えを、利用者に知らせない。
- 読み替えでは、`doneAt`・チェックリスト・予定の枠は変えない。画面で Done を明示的に指定する操作（状態の選択・「今日の分を完了」・一括操作）は、今までどおり、`doneAt` が `null` なら今日の日付を入れる。
- `isClosed`（タスク）は Done だけ、`isProjectClosed`（プロジェクト）は「完了」だけ。`isTaskInactive` と、閉じたプロジェクトの規則（`docs/spec/closed-projects-readonly.md`）は、対象が「完了」だけになる以外、変えない。
- 名前と文言: 「完了を表示」（旧「完了・中止を表示」）、「完了したタスクを隠す」（旧「完了・中止したタスクを隠す」）。保存の名前（`showClosed`・`hideDone`）と `data-showclosed`・`data-hidedone` は変えない。
  - すべて隠れたときの案内: 「完了したプロジェクトを隠しています。『完了を表示』を押すと、また出ます。」
  - 読み取り専用の理由: 「完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます」「完了したプロジェクトは編集できません。状態を戻すと編集できます」
  - 完了直後の通知: 「「X」を完了にしました。見るには「完了を表示」を押すか、プロジェクトの選択で X を選んでください」
- 完了の確認（`projectCloseTo`）は、「中止」を返す分岐だけを削る。戻り値（「完了」か null）と、`pendingClose` の行き先の持ち回りは、そのまま残す（Q10）。
- 色: `--pj-stop-*`（ライト・ダークの 3 か所）・`pb-stop`・`data-pst="中止"` の規則・`s-cancel`・`b-cancel` を消す。完了の見た目は変えない。
- 最後に `plugins/project-lens/src/` と `plugins/project-lens/agents/` を `grep -rn "Cancelled\|中止"` して、残ってよいのは、旧い値の表（`schema.js`）・それを説明するコメント・`wbs.js` の理由文・`agents/` の旧い値を弾く手順の説明だけ。テストは対象外。
- `plugins/project-lens/src/` を変えたら、`npm run build` を実行し、`assets/project-lens.html` をコミットする。古いと `npm test` が失敗する。
- データ形式は変えない。正本は `plugins/project-lens/data/sample.json` と `src/core/schema.js`。`docs/development/` には書かない。
- ブランチ上のコミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。push はしない。PR の本文に、直した `docs/development/` のファイル名と節の名前を書く（PR を作るときのみ）。
- 編集した `docs` と `git commit` は、別のシェルコマンドで実行する（フックの都合）。
- 廃止した振る舞いのテスト（Cancelled を除外する・「中止にする」の分岐・状態が 5 つ・文言の検査）は、そのタスクの中で、削除するか Done・完了の前提に書き換える。

## レビューで見る点（SPEC が暗に求めるが、どのタスクのテストにも書きにくい入力）

1. 旧い値のファイルを、画面・CLI・`validate` で開いても、エラー・注意が増えない（タスク 1）。
2. 旧い Cancelled のタスク（`doneAt` が `null`）が、今日・週の行に、予定の枠か実績があるときだけ出る。ないときは出ない（タスク 2）。
3. 「中止」のプロジェクトに未完了のタスクが残っていても、読み替えたあと、画面が例外にならず、読み取り専用で表示される（タスク 4）。
4. Excel の「中止」の行が既存のタスクに当たるとき、そのタスクは変わらず、「WBS に無い」にも出ない。前のタスクにしている行は、既存のタスクなら前のタスクが残る（タスク 6）。
5. すべてのタスクが Done のとき「完了にしますか？」だけが出る。旧い Cancelled だけのプロジェクトは、読み替えで Done になるので、同じ確認になる（タスク 2）。

---

### Task 1: 旧い値の読み替え（足すだけ）　SPEC 流れ 1

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`LEGACY_PROJECT_STATUS` の隣、`validate` の 131 行目付近と 169 行目付近）、`plugins/project-lens/src/core/split.js`（`mergeData`）
- Test: `tests/schema.test.js`、`tests/split.test.js`、`tests/cli.test.js`

**Interfaces:**
- Produces（後のタスクが使う）:
  - `LEGACY_PROJECT_STATUS`（既存。`中止: "完了"` を足す）、`LEGACY_TASK_STATUS = { Cancelled: "Done" }`（新しく `export`）。
  - `mergeData(shared, personal)` が、projects の旧い状態と tasks の旧い状態を、新しい状態に読み替える（入力を変えない。ほかの行はそのまま）。

- [ ] **Step 1: 失敗するテストを書く**: `schema.test.js` で、両方の表の値（`deepEqual`）と、`validate` が旧い値（`status: "Cancelled"` のタスク・`status: "中止"` のプロジェクト）で、エラー・注意を増やさないこと。`split.test.js` で、`mergeData` が「中止」→「完了」、「Cancelled」→「Done」に読み替え、入力のオブジェクトを書き換えず、`doneAt`・`checklist`・枠・ほかの行が変わらないこと。`cli.test.js` で、旧い値のファイルを `readData` が読み替えること（「計画中」の既存のテストと同じ形）。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/schema.test.js tests/split.test.js tests/cli.test.js`
- [ ] **Step 3: 実装**: `schema.js` に表を足し、`validate` のタスクの状態の検査（今は `TASK_STATUS.includes` だけ）を、プロジェクトの 131 行目と同じ `Object.hasOwn(LEGACY_TASK_STATUS, t.status)` の許し方にする。`mergeData` の `tasks` の `map` に、`projects` と同じ読み替えを入れる。`split.js` 冒頭のコメント（「廃止したプロジェクトの状態（計画中）」）を、タスクも含めた言い方に直す。この段階では `PROJECT_STATUS`・`TASK_STATUS`・`isClosed`・`isProjectClosed` は変えない。
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: コミット** `feat: 旧い「中止」「Cancelled」を、読み込み時に「完了」「Done」として扱う`

---

### Task 2: タスクの Cancelled を外す（core・編集・完了の確認）　SPEC 流れ 2・4・5

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`TASK_STATUS`・`isClosed`・`validate` の 192 行目の注意の文言）、`core/week.js`（34・87 行目の `Cancelled` の除外）、`core/metrics.js`（25・101・108 行目）、`core/schedule.js`（コメントと 36 行目まわり）、`core/impact.js`、`ui/edit.js`（`COMPLETE_STATUSES`・エラー文・`completeTask`・`bulkOne`・`applyStatus`）、`ui/donecheck.js`（`planDone`・`projectCloseTo`）
- Test: `tests/schema.test.js`・`week.test.js`・`metrics.test.js`・`schedule.test.js`・`edit.test.js`・`donecheck.test.js`・`repeat.test.js`・`waiting-expected.test.js`・`inboxops.test.js`

**Interfaces:**
- Consumes: タスク 1 の `LEGACY_TASK_STATUS`（`validate` が旧い値を受けるので、`TASK_STATUS` から外しても、旧い値のファイルが拒否されない）。
- Produces: `TASK_STATUS` が 4 値。`isClosed(t)` が `t.status === "Done"` だけ。`projectCloseTo(data, pid): "完了" | null`（戻り値の型は変えない。`"中止"` を返す分岐だけ削る）。

- [ ] **Step 1: 失敗するテストを書く**: `TASK_STATUS` が 4 値であること。`isClosed` が Done だけ true であること。`week.test.js` で、Done のタスクが、予定の枠か実績があるときだけ、今日・週の行に出ること（旧 Cancelled のタスクを読み替えた形で）。`metrics.test.js` で、`projectProgress` の分母がそのプロジェクトのタスクの全部であること。`edit.test.js` で、`completeTask`・`bulkOne`・`applyStatus` が Done のとき未来の予定の枠を解除すること、エラー文が「To Do・In Progress・Done から選んでください」の形であること。`donecheck.test.js` で、全タスクが Done のとき `projectCloseTo` が `"完了"`、Done でないタスクが 1 件でもあれば null であること。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/schema.test.js tests/week.test.js tests/metrics.test.js tests/edit.test.js tests/donecheck.test.js`
- [ ] **Step 3: 実装**: `grep -rn "Cancelled" plugins/project-lens/src/core plugins/project-lens/src/ui/edit.js plugins/project-lens/src/ui/donecheck.js` で出た箇所を、すべて Done だけの分岐にする（`status === "Cancelled"` の直書きの除外は削除、`Done || Cancelled` は Done だけ）。コメント・JSDoc の「Done・Cancelled」も直す。`validate` の 192 行目の文言は、`t.status` を埋め込むままでよい。既存の `Cancelled` を使うテストは、Done の前提に書き換えるか削除する。
- [ ] **Step 4: テストが通る** `npm test`（`Cancelled` を数えるテストが残っていれば直す）
- [ ] **Step 5: コミット** `feat: タスクの Cancelled を、判定・編集・完了の確認から外す`

---

### Task 3: タスクの Cancelled を外す（画面）　SPEC 流れ 3（タスク側）・5

**Files:**
- Modify: `plugins/project-lens/src/ui/common.js`（`STATUS_UI.Cancelled`・`flagPills`）、`ui/theme.css`（`.s-cancel`・`.b-cancel`・select 幅のコメント）、`ui/views/gantt.js`（`gck` の塗り・`hideDone` まわり）、`ui/views/board.js`（注記「Cancelled のタスクは出しません。」）、`ui/views/todo.js`（`FORM_STATUSES`・「Done・Cancelled にすると…」の注記）、`ui/views/schedule.js`（`STATUS_JA`・週の「期限の行」）、`ui/views/prio.js`（`PILL`・確認文「タスクが全部 Done・Cancelled になりました」）、`ui/app.js`（980・1011・1017 行目の直書き）
- Test: `tests/views.test.js`・`board.test.js`・`app-source.test.js`・`schedule.test.js`

**Interfaces:**
- Consumes: タスク 2 の `TASK_STATUS`（4 値）と `isClosed`（Done だけ）。リスト・一括操作・絞り込みの状態の選択は `TASK_STATUS` から作られるので、外れる。

- [ ] **Step 1: 失敗するテストを書く**: 状態の選択（リスト・一括・絞り込み・「今日の分を完了」の欄）に、`Cancelled` が出ないこと。ボードの注記に「Cancelled」が出ないこと。「今日の分を完了」の注記が「Done にすると、未来の予定の枠 N 件を解除します」の形であること。完了の確認の本文が「タスクが全部 Done になりました」の形であること。ガントの `gck` の塗りと `hideDone` が Done だけを対象にすること。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/board.test.js tests/app-source.test.js`
- [ ] **Step 3: 実装**: `grep -rn "Cancelled\|s-cancel\|b-cancel" plugins/project-lens/src/ui` で出た箇所を直す（`STATUS_UI.Cancelled`・CSS・直書き・文言・コメント）。`theme.css` の `.s-cancel`・`.b-cancel` を消す。
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: ビルドしてコミット** `npm run build` → `feat: タスクの Cancelled を、状態の選択・色・文言から外す`

---

### Task 4: プロジェクトの「中止」を外す（core・判定）　SPEC 流れ 2・4

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`PROJECT_STATUS`・`isProjectClosed`・`lockReason`・`lockReasonOfProject`）、`core/metrics.js`（121 行目 `projectFlags` の `["完了","中止"]`）、`ui/views/project.js`（`chipProjects`）、`ui/common.js`（`PROJECT_STATUS_CLASS`）、`ui/donecheck.js`（コメント）、`ui/inboxops.js`・`ui/dnd.js`・`ui/prefs.js`・`ui/checklist.js`・`ui/views/taskpop.js` のコメント
- Test: `tests/schema.test.js`・`metrics.test.js`・`views.test.js`・`donecheck.test.js`・`edit.test.js`・`inboxops.test.js`

**Interfaces:**
- Consumes: タスク 1 の `LEGACY_PROJECT_STATUS`（`中止: "完了"`）。
- Produces: `PROJECT_STATUS` が 3 値。`isProjectClosed(p)` が `p?.status === "完了"` だけ。`lockReason`・`lockReasonOfProject` は、「完了」の文言だけを返す（二択の分岐を消す）。

- [ ] **Step 1: 失敗するテストを書く**: `PROJECT_STATUS` が 3 値であること。`isProjectClosed` が「完了」だけ true であること。`lockReason`・`lockReasonOfProject` が、全体の制約の文言どおりであること。旧い「中止」のプロジェクトを `mergeData` で読み替えると、読み取り専用の理由が「完了したプロジェクト…」になること。`projectFlags` が、「完了」のプロジェクトで `past-due` を出さないこと。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/schema.test.js tests/metrics.test.js tests/views.test.js tests/edit.test.js`
- [ ] **Step 3: 実装**: `grep -rn "中止" plugins/project-lens/src/core plugins/project-lens/src/ui/*.js` で出た、判定・条件の箇所を「完了」だけにし、コメント・JSDoc の「完了・中止したプロジェクト」を「完了したプロジェクト」に直す。`wbs.js` と画面（`app.js`・`views/`・`theme.css`）はタスク 5・6 に任せる。
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: コミット** `feat: プロジェクトの「中止」を、状態の一覧と判定から外す`

---

### Task 5: プロジェクトの「中止」を外す（画面・名前・色）　SPEC 流れ 3・4

**Files:**
- Modify: `plugins/project-lens/src/ui/app.js`（`data-pcok` の分岐・`closedMsg`・`pendingClose` まわり・文言 14 箇所）、`ui/views/project.js`（ボタン「完了・中止を表示」→「完了を表示」・案内）、`ui/views/gantt.js`（`CLOSED_HIDDEN` の案内・見出しの状態の選択・コメント）、`ui/views/prio.js`（`projectCloseAskHtml` の `to` の型と確認文）、`ui/views/todo.js`・`ui/views/schedule.js`（文言）、`ui/theme.css`（`--pj-stop-c/-bg/-bar` のライト・ダーク 3 か所、`.pbadge.pb-stop`、`.pbsel:has(.pb-stop)`、`[data-pst="中止"]` の規則とコメント）
- Test: `tests/views.test.js`・`app-source.test.js`・`gantt.test.js`・`donecheck.test.js`

**Interfaces:**
- Consumes: タスク 4 の `PROJECT_STATUS`（3 値）と `isProjectClosed`。完了の確認は、行き先が「完了」だけになる（`pendingClose` の持ち回りは残す）。

- [ ] **Step 1: 失敗するテストを書く**: ボタンが「完了を表示」であること（`data-showclosed` は変わらない）。ガントの隠すボタンが「完了したタスクを隠す」で、Done の行だけを隠すこと。すべて隠れたときの案内・読み取り専用の理由・完了直後の通知が、全体の制約の文言どおりで、「中止」を含まないこと。確認の窓に「中止にする」のボタンが出ないこと。見出しの状態の選択が 3 つであること。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js`
- [ ] **Step 3: 実装**: `grep -rn "中止" plugins/project-lens/src/ui` で出た箇所を直す（`todo.js`・`schedule.js` の「キャンセル」はフォームの取り消しで、別物なので触らない）。`theme.css` から、`--pj-stop-*`・`pb-stop`・`data-pst="中止"` の規則を消す。
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: ビルドしてコミット** `npm run build` → `feat: プロジェクトの「中止」を、画面の名前・文言・色から外す`

---

### Task 6: WBS の取り込みと agents　SPEC 流れ 6

**Files:**
- Modify: `plugins/project-lens/src/import/wbs.js`（`rowProblem`）、`plugins/project-lens/agents/intake.md`（29・31・60 行目）、`plugins/project-lens/agents/inbox.md`（65 行目）
- Test: `tests/wbs.test.js`

**Interfaces:**
- Consumes: タスク 1 の `LEGACY_TASK_STATUS`。
- Produces: `planWbsImport(data, projectId, rows)` が、状態が旧い値（`Cancelled`）の行を、`plan.rejected` に、理由「中止・キャンセルの行は取り込みません（状態を廃止したため）」で入れる（「不明な状態です」にしない）。`inWbs` には、今までどおり入る。

- [ ] **Step 1: 失敗するテストを書く**: `Cancelled` の行が `plan.rejected` に、専用の理由（「不明な状態です」ではない）で入ること。その行に当たる既存のタスクが、`plan.update` にも `plan.missing` にも入らず、変わらないこと。その行を前のタスクにしている別の行が、弾いた行が既存のタスクなら、前のタスクを保つこと（新しい行なら、既存の警告のとおり外れること）。`To Do`・`In Progress`・`Done` の行は、今までどおり通ること。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/wbs.test.js`
- [ ] **Step 3: 実装**: `rowProblem` の状態の分岐で、`schema.js` から import した `LEGACY_TASK_STATUS` に含まれるかを、`TASK_STATUS` の判定より先に調べ、専用の理由を返す。`agents/intake.md` の状態の一覧（29・60 行目）から Cancelled を外し、「Excel の状態が中止・キャンセルの行は、省かず、状態を `Cancelled` のまま渡す（取り込みの検査が、理由つきで除き、取り込み前の確認の一覧に出す。既存のタスクは変わらない）。この規則は、『対応が曖昧なら状態は入れない』より優先する」を書く。`agents/intake.md` の 31 行目と `agents/inbox.md` の 65 行目の「完了（中止）しているので」は、「完了しているので」に直す。
- [ ] **Step 4: テストが通る** `npm test`。エージェントの実行（実際の Excel の取り込み）は、未確認。
- [ ] **Step 5: コミット** `feat: WBS の「中止」の行を、理由つきで取り込まない`

---

### Task 7: docs・利用ガイド・全体の確認　SPEC 流れ 7

**Files:**
- Modify: `docs/development/`（`calculation.md`・`ui-gantt-list.md`・`ui-today-todo.md`・`design-decisions.md`・`cli.md`・`inbox.md`・`intake.md` の該当節）、`docs/guide.md`
- 変えない: `docs/spec/`・`docs/plans/archive/`・`docs/spec-grill/`・`docs/mock/`・`docs/images/` の過去の記録。
- Test: `npm test`、`grep` の確認

**Interfaces:** なし（文書だけ）。

- [ ] **Step 1: docs を直す**: 状態の一覧（プロジェクト 3・タスク 4）、進捗の分母（そのプロジェクトのタスクの全部）、旧い値を読み替える規則（`calculation.md` の「状態と進捗」の「計画中」の隣）、「完了を表示」「完了したタスクを隠す」の名前、読み取り専用の文言、完了の確認（全タスク Done のとき「完了にしますか？」だけ）、ボードの注記、定例（繰り返し）のタスクを止める手順（繰り返しを「なし」にしてから Done か削除）、WBS の「中止」の行の扱い（`intake.md`）を、実装に合わせる。`design-decisions.md` には、「廃止の理由」「見送った案（旧 Cancelled を削除する・Done とは別の状態を残す・読み替えを知らせる・確認の仕組みごと単純化する）とその理由」の項目を足す。`docs/guide.md` の「Cancelled」「中止」の記述（198・222・243・296・381・387〜410 行目付近）を直す。
- [ ] **Step 2: 照合する**: `grep -rn "Cancelled\|中止" docs/development docs/guide.md plugins/project-lens/agents` を実行し、残るのが、旧い値を読み替える規則の説明と、見送った案の説明だけであること。`grep -rn "Cancelled\|中止" plugins/project-lens/src` で、SPEC 受入条件 8 の例外（旧い値の表・それを説明するコメント・`wbs.js` の理由文）だけが残ること。`docs/development.md` と `docs/development/` のバッククォートで囲んだファイル名と識別子が、コードに実在すること。
- [ ] **Step 3: 全体の確認**: `npm run build`、`npm test`。旧い「中止」「Cancelled」を含むファイルを、画面で開いて読み替えを確かめる（`docs/` の外の一時ファイル。保存はしない）。
- [ ] **Step 4: 計画を完了にする**: `docs/plans/remove-cancelled.md` の先頭を `状態: 完了` にして `docs/plans/archive/` へ移し、`docs/README.md` の台帳の行を直す。
- [ ] **Step 5: コミット**（`docs` の編集と `git commit` は別のコマンド）`docs: 「中止」「Cancelled」の廃止を docs に書く`
