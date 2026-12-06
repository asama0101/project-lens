状態: 進行中

# 「この日の予定」の行・欄の作り替え（案 C・案 X） 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC の流れと受入条件 1〜17 を、動くアプリにする（「完了」の廃止・作業中の行の下の欄・実績修正と予定変更のその場入力・カレンダーの枠のボタンの位置）。
**進め方:** 「終了」を Done のタスクにも許す（タスク 1。影響をテストで確かめ、問題があれば止める）→ 作業中の欄（タスク 2）→ 欄の中の状態の選択（タスク 3）→ 「完了」の廃止（タスク 4）→ その場入力（タスク 5）→ カレンダーのボタンの位置（タスク 6）→ docs と完了条件（タスク 7）。`app.js` を触るタスク 1〜6 は、並べずに順に進める。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium、`file://…/plugins/project-lens/assets/project-lens.html?today=2026-10-20&time=10:15`、サンプルは `plugins/project-lens/data/sample.json`）。
**SPEC:** [../spec/forms-inline.md](../spec/forms-inline.md)（「受入 N」は、その「受入条件」の番号。節は名前で探す）。画面案は SPEC の入力の Artifact（Forms 画面の案 C・案 X）。
**ブランチ:** `feat/schedule-forms-redesign`（SPEC のコミット `ff6f338` の続きに積む）。

## 全体の制約（全タスクに掛かる）

- `npm test` がすべて通ってから、各タスクをコミットする。
- `plugins/project-lens/src/` を変えたら、`npm run build` で `plugins/project-lens/assets/project-lens.html` を作り直し、同じコミットに入れる（古いと `npm test` が落ちる）。
- 振る舞い・規則を変えたタスクは、同じタスクの中で `docs/development/` の対応する節を直す（タスク 7 は、残りと照合の仕上げ）。動作確認をしていないことは「未確認」と書く。版番号・PR 番号・日付・「以前は〜」は書かない。
- 旧名（ファイル名・関数名・属性・文言）を消したら、`grep -rn "<旧名>" docs/` が 0 件（「廃止した」と説明する箇所を除く）になるまで、そのタスクを完了にしない。
- データ形式は変えない。`plugins/project-lens/src/core/schema.js`・`plugins/project-lens/data/sample.json` に差分を出さない（受入 16）。
- push はしない。
- `demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）は、コミットに含めない。`git add` はファイルを名指しする（`-A`・`.` を使わない）。
- コミットメッセージは日本語で、件名は `feat: …`・`fix: …`・`docs: …` の形。末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。
- docs の編集とコミットは、別のシェルコマンドにする（コミット前のフックが、台帳に載っているかを確かめる）。
- 画面の文言は SPEC のとおり（「終了」「取り消す」「予定変更」「実績修正」「実績を外す」「実績を消す」「この日から外す」「この枠を削除」「保存」「キャンセル」「⋯」「先に、実績修正で実績を外してください」「残りをすべてチェックして Done にする」「解除して Done にする」）。
- 暗い配色（`prefers-color-scheme`・`data-theme`）を壊さない。色は既存の CSS 変数だけを使う。
- 閉じたプロジェクト（`lockReason`・`isTaskLocked`）の読み取り専用の作法（`disabled`・`title`・理由の注記）は、新しい部品にも当てる。

## 見直しの重点（SPEC から読めるが、受入条件のテストが取りこぼしやすい入力）

1. Done にしたタスクの作業中を「終了」する: 実績は書けるが、状態は Done のまま、`doneAt` は元の日、未来の予定の枠は増えも減りもしない、定例の次回は作られない（タスク 1 でテスト）。
2. 欄の中で Done・Waiting の確認を出したまま「終了」「取り消す」を押す: 作業中が終わって欄が閉じたら、その確認（`S.pendingDone`・`S.pendingWait`）も捨てる。行の下に、行き場のない確認が残らない（タスク 3 でテスト）。
3. 作業中のタスクを、欄の中で Done から To Do へ戻す: 作業中は続き、`doneAt` は `null`、解除した未来の枠は戻らない（リスト・ガントと同じ）（タスク 3 でテスト）。
4. カレンダーで 3 つ以上の枠が同じ時刻に重なる: どの枠の ▶ ■ ✕ も、ほかの枠のボタンに隠れず、ずらしは 2 つ目・3 つ目と増える（タスク 6 でテスト）。
5. 幅 900px 以下・右の列 520px でのその場入力: 2 行目の「保存」「キャンセル」「⋯」は折り返さず、1 行目だけが部品の間で折り返す（タスク 5 で CSS のテストと Playwright）。

---

### Task 1: 「終了」を Done のタスクにも許す（影響の確認と実装）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/running.js:46-67`（`runningInfo`。61 行目の `isClosed(t)` による「完了したタスクです」）
- テスト: `tests/running.test.js`（70〜79 行目の Done の行・199〜202 行目の Done の行を書き換える）、`tests/edit.test.js`（`recordDayActual` の 1 件）

**インターフェース:**
- Consumes: `recordDayActual(d, task, slot, now, slotId?)`（`ui/edit.js:511-515`）、`finishRunning(data, floored, { expect })`、`rankTasks(data, today)`（`core/schedule.js`）、`workload(data, range, now)`（`core/workload.js`）、`futurePlanned(data, taskId, now)`（`core/sessions.js`）。
- Produces: `runningInfo(data, now)` は、タスクが Done でも `canFinish: true`（ほかの条件が無ければ）。閉じたプロジェクトのタスクは、いまのまま `canFinish: false`・`reason: lockReason(data, t)`。`canStart` は変えない（Done に新しい「開始」はできない）。

注: SPEC は `recordDayActual` に `isClosed` による throw があるとしているが、いまのコードには無い（末尾「SPEC との食い違い」1）。`recordDayActual` は変えず、Done のタスクに書けることをテストで固定する。

- [ ] **Step 1: 失敗するテストを書く（`tests/running.test.js`）。**
  - `runningInfo: Done のタスクの作業中は終了できる（閉じたプロジェクトは、いまのまま終了できない）`: `base({ running: run(D7, "09:00"), t1: { status: "Done", doneAt: "2026-12-07" } })` を `at(D7, "10:00")` で → `canFinish: true`、`reason: ""`。`projectStatus: "完了"` かつ Done → `canFinish: false`、`reason` が `lockReason` の文。
  - 70 行目のテストから `no(base({ running: r, t1: { status: "Done" } }))` を外し、題名の「Done・」を消す。
  - `finishRunning: Done のタスクでも実績を書き、状態・完了日・未来の枠を変えない（受入 5）`: T1 = `{ status: "Done", doneAt: "2026-12-07" }`、枠 `[{ id: "s1", date: D7, start: "09:00", end: "10:00", kind: "planned" }, { id: "s2", date: "2026-12-09", start: "09:00", end: "10:00", kind: "planned" }]`、`running: run(D7, "09:00", { slotId: "s1" })`。`fin(…, at(D7, "10:05"))` → `s1.actual` が `{ date: D7, start: "09:00", end: "10:00" }`、`status === "Done"`、`doneAt === "2026-12-07"`、`s2` が残る（`futurePlanned(r.data, "T1", at(D7, "10:05"))` が `["s2"]`）、`tasks.length` が同じ（定例の次回なし。T1 に `repeat: { every: "week" }` を付けた版でも同じ）、`running` が無い。
  - 199 行目のテストを `finishRunning: 終了できない作業中（2 日以上前・閉じたプロジェクト）は Error` に直す（Done の行を外し、`projectStatus: "完了"` の行を足す）。
  - `finishRunning: Done のタスクの実績は、稼働に数え、優先順位に出ない`: 上と同じデータで、`workload(r.data, periodRange("day", D7), at(D7, "10:05"))` の `P` の行の `task` が、終了の前より 60 分ぶん増える（単位は `tests/workload.test.js` の既存のテストに合わせる）。`rankTasks(r.data, D7)` に `T1` が無い（終了の前と同じ）。
- [ ] **Step 2: `tests/edit.test.js` に 1 件足す。** `recordDayActual: Done のタスクにも書き、状態と doneAt を変えない`（予定の枠あり・なしの 2 通り）。
- [ ] **Step 3:** `node --test tests/running.test.js tests/edit.test.js` で、Step 1 の Done の終了のテストが落ちる（`canFinish` が偽）ことを確かめる。Step 2 は、いまのコードで通ってよい（食い違い 1 の確認）。
- [ ] **Step 4: `runningInfo` の 61 行目の `else if (isClosed(t)) reason = "完了したタスクです";` を消す。** `lockReason` の行は、そのまま先に評価される位置にする。`isClosed` の import が使われなくなれば消す（`canStart` が使うので残る見込み）。
- [ ] **Step 5:** `node --test tests/running.test.js tests/edit.test.js tests/workload.test.js` が通る。
- [ ] **Step 6: 影響の判定。** 次のどれかが Step 1・2 のテストで起きたら、**実装を止めて、コミットせず、起きたことを報告する**（SPEC のリスクの「問題が見つかったら、実装を止めて、この SPEC を見直す」）: Done の状態が変わる・`doneAt` が変わる・未来の枠が消える／増える・定例の次回が作られる・優先順位に Done のタスクが出る・稼働に数えられない。報告には、落ちたテストの名前と、原因の関数（ファイル・行）を書く。
- [ ] **Step 7:** `npm run build` のあと `npm test` が通る（`views.test.js` の「2 日以上前なら「終了」は押せない」などは、理由の文が変わらないので通る）。
- [ ] **Step 8: `docs/development/ui-today-todo.md` の「開始・終了と作業中」の、終了できない条件から「完了したタスク」を外し、「Done のタスクの作業中も終了できる（状態・完了日・未来の枠は変えない）」を足す。**
- [ ] **Step 9: コミット**（`running.js`・2 つのテスト・ビルド出力、別のコマンドで docs）。件名: `feat: 作業中のタスクを Done にしても「終了」で実績を書けるようにする`。

---

### Task 2: 作業中の行の下の欄（案 X）と、行のボタンの組み替え

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`runBtnsHtml` 88〜92 行目、`row` 177〜212 行目（194 行目の `runBtns`、201〜205 行目の札と理由）、`meetingRow` 240〜261 行目（249 行目））、`plugins/project-lens/src/ui/app.js`（1366〜1380 行目の `data-ckdone` の最後のチェックの確認）、`plugins/project-lens/src/ui/theme.css`（510〜513 行目の作業中の行の近くに欄の規則）
- テスト: `tests/views.test.js`（4135・4153・4246・4258・4279・4388 行目の作業中の行のテストを、新しい組に書き換える）、`tests/app-source.test.js`

**インターフェース:**
- Consumes: Task 1 の `runningInfo`。`checklistEditorHtml(t, { lock })`（`views/checklist.js`）。
- Produces:
  - `runPaneHtml(data, item, ctx): string`（`todo.js`、export しない）。`item` は `{ kind: "task", task }` か `{ kind: "meeting", meeting }`。外側は `<div class="runpane" role="group" aria-label="作業中">`。タスクは、チェックリスト（`checklistOf(t).length > 0` のときだけ。`checklistEditorHtml(t, { lock: lockReason(data, t) })`）・状態の選択の置き場（Task 3 が埋める。このタスクでは空の `<div class="rp-status"></div>`）・「取り消す」（`data-runcancel`）。会議は「取り消す」だけ。
  - 作業中の行の 1 行目のボタンは「終了」（`data-runfinish`。`canFinish` が偽なら `disabled` と `title` に理由）だけ。「取り消す」は欄にだけある。
  - 欄を出す条件: `ctx.day === ctx.today` かつ、その行が `data.running` の対象（タスクは `running.kind === "task" && running.taskId === t.id`、会議は `running.kind === "meeting" && running.eventId === m.id`）。画面の状態（`S`）は持たない。

- [ ] **Step 1: 失敗するテストを書く（`views.test.js`）。**
  - `受入 2: 今日の作業中のタスクの行は、1 行目に「終了」だけ（「取り消す」は無い）、行の下に .runpane（チェックリスト・「取り消す」）`: `dayPlanHtml` の出力で、作業中の `li.running` の `.td-main` に `data-runfinish` が 1 つ・`data-runcancel` が 0、`.runpane` の中に `data-ckdone` と `data-runcancel` が 1 つ。
  - `受入 2: チェックリストの無いタスクの欄は、チェックリストを出さず「取り消す」だけ（状態の置き場は Task 3）`。
  - `受入 2・15: 作業中でない行・今日でない日（日表示・週表示の dayPlanHtml(weekView: true)）の行に .runpane は出ない`。
  - `受入 2: 欄は data.running から描く（画面の状態を渡さなくても、読み直したデータで出る）`: `renderSideFull` に `retime`・`actFix` などの状態を何も渡さず、`data.running` だけで `.runpane` が出る。
  - `受入 3: 閉じたプロジェクトのタスクの作業中は、欄のチェックが disabled、「終了」が disabled、「取り消す」は押せる`。
  - `受入 7: 作業中の会議の行の下の欄は「取り消す」だけ（チェックリスト・状態の選択は無い）。1 行目に「取り消す」は無い`。
  - `app-source.test.js`: `受入 3: 作業中の欄（.runpane）の中のチェックでは、最後の 1 つでも「Done にしますか？」（stage: "last"）を立てない` — `data-ckdone` の処理の中で `.runpane` を見分ける文字列があること。
- [ ] **Step 2:** `node --test tests/views.test.js tests/app-source.test.js` で、上が落ちることを確かめる。
- [ ] **Step 3: 実装する。** `runBtnsHtml` を「終了」だけを返す形にし、行（`row`・`meetingRow`）の末尾（`.td-slots` のあと、予定変更・実績修正の欄の前）に `runPaneHtml` を足す。`row` の 202 行目の注記（`runWhy`）と `RUN_REASON` は、このタスクでは残す（「完了」はタスク 4 で消す）。`app.js` の 1373 行目の `inForm` に `.runpane` を足す（`.tdform` はタスク 4 で消す）。CSS は `.runpane`（行の下の帯。既存の変数 `--accent-soft`・`--line` だけ。折りたたみの部品は作らない）。
- [ ] **Step 4:** `npm run build` のあと `npm test` が通る。
- [ ] **Step 5: Playwright で確かめる。** `?today=2026-10-20&time=10:15` で、今日の行の「開始」→ 欄が開く・チェックを押す → 通知と保存（画面を読み直しても付いたまま・欄も開いたまま）・「取り消す」→ 欄が閉じる。会議の「開始」→ 欄に「取り消す」だけ。
- [ ] **Step 6: `docs/development/ui-today-todo.md` の「開始・終了と作業中」と行のボタンの表（`data-runcancel` の置き場）を直す。**
- [ ] **Step 7: コミット。** 件名: `feat: 作業中の行の下にチェックリストと「取り消す」の欄を開く`。

---

### Task 3: 欄の中の状態の選択

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`runPaneHtml` の `.rp-status`、`row` 207 行目の `doneAskHtml` の出し分け）、`plugins/project-lens/src/ui/app.js`（`finishRun` 1059〜1070 行目・`cancelRun` 1073〜1078 行目で確認を捨てる）
- テスト: `tests/views.test.js`、`tests/app-source.test.js`

**インターフェース:**
- Consumes: `statusCellHtml(t, opts, late, { inline: true, lock })`（`views/project.js:16-21`。`data-f="status"`・`data-id` の select、`opts.pendingWait` で待ち先の入力、`opts.pendingDone` で `doneAskHtml`）。`changeStatus(id, status)`・`setStatus`・`submitWait`・`data-ckall`・`data-doneok`・`data-doneno`・`data-waitok`・`data-waitno`（`app.js` の既存の結線。変えない）。`planDone`（`ui/donecheck.js`）。
- Produces: `.rp-status` の中身 = `statusCellHtml(t, { pendingWait: ctx.statusOpts.pendingWait, pendingDone: ctx.statusOpts.pendingDone, todayIds: new Set() }, false, { inline: true, lock: lockReason(data, t) })`。作業中の行では、207 行目の `doneAskHtml`（行の下の確認）を出さない（欄の中だけ）。

注: 作業中でない行の状態の札（`statusPill`、`views/prio.js:9`）は、いまも `<span>` で押せない。このタスクはテストで固定するだけ（受入 6）。

- [ ] **Step 1: 失敗するテストを書く（`views.test.js`）。**
  - `受入 2: 欄に状態の選択（To Do / In Progress / Waiting / Done の 4 つ）。select は data-f="status" と data-id`。
  - `受入 4: pendingWait が作業中のタスクなら、欄の中に待ち先の入力（data-waitparty・data-waitok）`。
  - `受入 4: pendingDone（stage: "check"）なら、欄の中に「残りをすべてチェックして Done にする」、（stage: "future"）なら「解除して Done にする」。行の下（欄の外）には出ない`（`.runpane` の外の `data-ckall`・`data-doneok` が 0）。
  - `受入 3: 閉じたプロジェクトのタスクの作業中は、状態の select が disabled`。
  - `受入 6: 作業中でない行の状態の札は <span>（button・data-f・data-* の操作の属性を持たない）`。
  - `app-source.test.js`: `受入 5・見直し 2: finishRun・cancelRun は、作業中のタスクの S.pendingDone・S.pendingWait を捨てる`。
- [ ] **Step 2:** 落ちることを確かめる。
- [ ] **Step 3: 実装する。** 欄の状態の select の `change` は、既存の `data-f="status"` の処理（`changeStatus`）にそのまま届く（新しい結線は作らない）。`finishRun`・`cancelRun` は、成功したら `S.pendingDone?.id`・`S.pendingWait` が作業中のタスクの ID なら `null` にする。
- [ ] **Step 4: app.js の動きのテストを足す（`tests/edit.test.js`、純関数）。** `見直し 3: applyStatus で Done → To Do に戻すと doneAt は null、running は残る`（`applyStatus(d, "T1", "To Do", {}, D7)` の結果の `running` が入力と同じ）。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。Playwright: 作業中に欄で Waiting → 待ち先 → 「Waiting にする」、Done → チェックの確認 → 「残りをすべてチェックして Done にする」→ 作業中のまま「終了」で実績が入り、Done の確認が出ない。
- [ ] **Step 6: `docs/development/ui-today-todo.md` に、欄の状態の選択（`statusCellHtml` の共用・確認は欄の中）を書く。**
- [ ] **Step 7: コミット。** 件名: `feat: 作業中の欄で状態を選べるようにする（待ち先・Done の確認は欄の中）`。

---

### Task 4: 「完了」の廃止

**ファイル:**
- 直す:
  - `plugins/project-lens/src/ui/views/todo.js`: `completeOutcome`（133〜142 行目）・`completeForm`（144〜167 行目）・`completeInput`（289〜290 行目）を消す。`row` から「完了」のボタン（204 行目の `data-tdopen`）・`open`・`doneOff`・`RUN_REASON`・`runWhy`（185・190・202 行目）・210 行目の `completeForm` を消す。`baseCtx`（263〜267 行目）から `open`・`col` の完了用の扱い・`draft`・`askDoneForm` を消す。`renderSideFull` の JSDoc（328〜331 行目）。使われなくなった import（`parseClock`・`allChecked`・`checklistCount`・`futurePlanned` など。消す前に `grep` で確かめる）。
  - `plugins/project-lens/src/ui/app.js`: `S` の初期値（17 行目）の `tdOpen`・`tdCol`・`tdDraft`・`askDoneForm`・`ckBase`・`actAsk`、`scheduleOpts`（56 行目）の `open`・`col`・`draft`・`askDoneForm`、`syncCkBase`（96〜100 行目と 122 行目の呼び出し）、`render` の 112〜113・115〜116 行目、145 行目の `actAskHtml`、`apply` の 325〜326 行目、`closePanes`・`anyPane`（480・487 行目）、タブの切り替えの 522 行目、696〜698 行目（`data-actkeep`・`data-actdone`）、735〜772 行目（`data-tdopen`〜`data-tdcancel`）、`moveTodoWeek` の 932 行目、`tdFormDraft`・`readTdForm`・`updateTdOutcome`（963〜982 行目）、`finishRun` の 1066 行目（`askDone`）、`askDone`（1100〜1103 行目）、`dropStaleAsk` の 1107 行目、`dropLockedStates` の 1120・1126 行目、`onChange` の 1324〜1327 行目、1373 行目の `.tdform`、1895 行目の `input` の処理、217 行目の `focusSelector` の `"tf"`・`"tdckadd"`（`tdckadd` が他で使われていないか `grep` で確かめてから）。
  - `plugins/project-lens/src/ui/edit.js`: `COMPLETE_STATUSES`（505 行目）・`completeToday`（517〜528 行目）・`completeTask`（530〜557 行目）。
  - `plugins/project-lens/src/core/checklist.js`: `checkBase`（17〜18 行目）・`actualGate`（20〜24 行目）。
  - `plugins/project-lens/src/ui/views/prio.js`: `actAskTask`・`actAskHtml`（46〜61 行目）と、使われなくなった import。
  - `plugins/project-lens/src/ui/running.js:63`: 理由の文を `2 日以上前に開始した作業中です。取り消してください` にする。
  - `plugins/project-lens/src/ui/views/schedule.js:255`: `opts.side` の JSDoc。
  - `plugins/project-lens/src/ui/theme.css`: 520〜527 行目（`.tf-cks`・`.tdform` の規則）。
- テスト: `tests/views.test.js`・`tests/app-source.test.js`・`tests/edit.test.js`・`tests/checklist.test.js`・`tests/running.test.js`

**インターフェース:**
- Consumes: Task 2・3 の欄（Done にする入口は欄の状態の選択だけになる）。
- Produces: 右の列の欄は、今日へ（`S.tdPlan`）・催促（`S.tdChase`）・予定変更（`S.rtOpen`）・実績修正（`S.actFix`）・会議の設定（`S.mtgSet`）・切り替えの確認（`S.askSwitch`）だけ。`openOnly(kind, value)`・`closePanes()`・`anyPane()` はこの集合で動く。

- [ ] **Step 1: 失敗するテストを書く。**
  - `app-source.test.js` に `受入 1: 完了の欄と、その状態・関数・属性が src に無い`: `plugins/project-lens/src/` の全ファイルを読み、`completeForm`・`askDoneForm`・`tdOpen`・`tdCol`・`tdDraft`・`completeOutcome`・`completeInput`・`completeToday`・`completeTask`・`actualGate`・`checkBase`・`ckBase`・`actAsk`・`askDone(`・`data-tdopen`・`data-tdsave`・`data-tdckall`・`data-tddoneok`・`data-tddoneno`・`data-tdcancel`・`data-tdout`・`今日の分を記録`・`の分を記録`・`Done にして保存`・`完了の入力欄` が 0 件。
  - `views.test.js` に `受入 1: 「この日の予定」のどの行（作業中・作業中でない・Done・会議・過去の日・未来の日）にも「完了」ボタンが無い`。
  - `受入 5・10（Q10）: finishRun は Done の確認を立てない`（`app-source.test.js`。`finishRun` の本文に `askDone`・`actAsk` が無い）。
  - `受入 8: 2 日以上前の作業中の理由の文に「完了の入力欄」が無く、「取り消してください」がある`（`running.test.js`）と、その行で「終了」が disabled・欄の「取り消す」が押せる（`views.test.js`）。
  - `受入 10: 今日へ・催促・予定変更・実績修正は openOnly で 1 つだけ開き、作業中の欄（.runpane）はこの数に入らない`（`app-source.test.js`。`closePanes` の本文に `tdOpen` が無く、`running` を触らない）。
- [ ] **Step 2: 消す側のテストを処理する。** `grep -n "tdOpen\|tdCol\|tdDraft\|askDoneForm\|ckBase\|checkBase\|actAsk\|askDone\|tdform\|data-tf\b\|tdsave\|tdckall\|tddone\|tdcancel\|tdout\|completeOutcome\|completeInput\|completeToday\|completeTask\|actualGate\|今日の分を記録\|Done にして保存\|完了の入力欄" tests/` の各テストを、(a) 完了の欄だけを調べるものは消す、(b) ほかの欄（今日へ・催促・予定変更）の排他や `clearSel` を調べるものは、完了の名前を外して残す、のどちらかにする。消したテストの題名を、このタスクの報告に並べる。
- [ ] **Step 3:** `node --test` で Step 1 のテストが落ちることを確かめる。
- [ ] **Step 4: 上の「ファイル」のとおりに消す。** 順は、`todo.js` → `app.js` → `edit.js`・`checklist.js`・`prio.js` → `theme.css`。消すたびに `grep -rn "<名前>" plugins/project-lens/src/` が 0 件。`queueClose` の呼び出しは `setStatus`・一括の状態の 2 つになる（`data-tddoneok` の経路が消える）。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。Playwright: 「今日へ」「催促」がそれぞれ開き、片方を開くともう片方が閉じる（受入 10）。2 日以上前の作業中（個人ファイルの `running` に `date` を 2 日前で書いて開く）で「終了」が押せず、欄の「取り消す」で消える。
- [ ] **Step 6: docs を直す。** `docs/development/ui-today-todo.md`（「完了の入力欄」の節を消し、「完了」の行を見ている日と操作の表から消す。最後のチェックの確認の段落・`queueClose` の経路の数）、`docs/development/ui-gantt-list.md`（`grep` の 5 件）、`docs/development/design-decisions.md`（`grep` の 10 件。廃止した理由を 1 項目足す: 「完了」の欄を廃止し、実績は開始・終了だけ、Done は欄の状態の選択とリスト・ガントの窓。見送った案（手で実績を入れる入口を残す）と、その理由（SPEC の決定ログ Q1・Q12））。Step 4 の名前で `grep -rn … docs/development.md docs/development/` が 0 件（「廃止した」と説明する箇所を除く）。
- [ ] **Step 7: コミット。** 件名: `feat: 「この日の予定」の「完了」と完了の欄を廃止する`。

---

### Task 5: 実績修正・予定変更のその場入力（案 C）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`retimeForm` 48〜59 行目・`actualFixForm` 61〜75 行目の中身を、行の時刻の行に置く形へ。`row` の 184〜186・195〜199・206〜207 行目、`meetingRow` の 250・254・258〜259 行目）、`plugins/project-lens/src/ui/app.js`（616 行目の除外のセレクタ、820〜873 行目の保存・削除の結線、`data-delsess` 834〜835 行目）、`plugins/project-lens/src/ui/theme.css`（337〜342・515・595〜596・762 行目の `.retime` の規則を、新しい `.inl` に置き換える）
- テスト: `tests/views.test.js`（4039・4051・4068・4222 行目と `retimeForm`・`actualFixForm` の各テスト）、`tests/app-source.test.js`（1266・1291・1320・1727・1738・1749・1787・1792 行目付近の `.retime`・`.actfix` を見るテスト）、`tests/timefield-view.test.js`（`data-rt`・`data-af` を使うなら）

**インターフェース:**
- Consumes: `timeFieldHtml({ attr, start, end, disabled })`・`readTimeField(box, attr)`（`ui/timefield.js`）。`retimeSession`・`recordSlotActual`・`clearActual`・`removeSession`・`setMeetingActual`・`clearMeetingActual`（変えない）。状態 `S.rtOpen`（枠 ID）・`S.actFix`（枠 ID か `m:<会議 ID>`）は名前も値もいまのまま使う（新しい状態は作らない）。
- Produces:
  - `retimeForm(s, { lock }): string` と `actualFixForm(s, { lock }): string` は、名前と引数を保ち、出力を `<div class="inl" data-inl="rt|af" role="group" aria-label="予定変更|実績修正">` に変える。中は 1 行目 `.inl-r1`（日付の欄 `data-rt|af="date"`（会議は固定の文字）・`timeFieldHtml`）と 2 行目 `.inl-r2`（「保存」`data-retimesave|data-actfixsave|data-mtgfixsave`・「キャンセル」`data-retimecancel|data-actfixcancel`・「⋯」）。
  - 「⋯」= `<details class="inlmore"><summary aria-label="その他の操作">⋯</summary><div class="inlmenu">…</div></details>`（開閉の状態は持たない）。中身: 実績修正（タスク）は「実績を外す」`data-actremove`、会議は実績があるときだけ「実績を消す」`data-mtgclear`、予定変更は「この日から外す」`data-unday="<枠 ID>"`（新設）と「この枠を削除」`data-delsess`。
  - `row` は、開いている枠（`ctx.retime`・`ctx.actFix`）の `.td-slots` の中で、その枠の `slotHtml(…) + slotBtns(…)` を、その場入力に置き換える（行の下に別の欄を出さない）。会議の行は、`.td-meta` の時刻の行を置き換える。
  - 実績のある予定の枠の予定変更: 入力・「保存」・「この日から外す」・「この枠を削除」を `disabled`、`.inl` の中に「先に、実績修正で実績を外してください」（いまのまま）。
  - Done の行の「実績修正」は、いまのまま押せる（SPEC 改訂。変えない）。

「この日から外す」の動き（SPEC は中身を書いていない。末尾「SPEC との食い違い」3）: 計画の解釈は「その枠の日（`s.date`）の、そのタスクの、実績の無い予定の枠をすべて `removeSession` する（1 回の `apply`）。実績のある枠は残す」。「この枠を削除」は、その 1 枠だけ（いまの `data-delsess`）。利用者に確かめてから実装する。

- [ ] **Step 1: 失敗するテストを書く（`views.test.js`）。**
  - `受入 9: 「予定変更」を開いた行は、その枠の時刻の行が .inl に変わり、行の下に別の欄が無い`（`ctx.retime` の枠の `<span class="ts">` が無く、`.td-slots` の中に `.inl` がある。`.retime` が無い）。
  - `受入 9: .inl の 1 行目に日付・開始・長さ・終了、2 行目に「保存」「キャンセル」「⋯」`（`.inl-r1` の中に `data-rt="date"`・`data-rt="start"`・`data-rt="len"`・`data-rt="end"`、`.inl-r2` の中に `data-retimesave`・`data-retimecancel`・`<details class="inlmore">`）。実績修正（`data-af`）と会議の実績修正（日付は固定の文字）も同じ形。
  - `受入 12: 「⋯」の中身`（予定変更: `data-unday` と `data-delsess`、実績修正: `data-actremove`、会議で実績あり: `data-mtgclear`、会議で実績なし: 「⋯」の中に消すものが無い）。どれも確認の文・「やめる」を持たない。
  - `受入 11: 実績のある予定の枠の予定変更は、日付・時刻・保存・「この日から外す」・「この枠を削除」が disabled で、「先に、実績修正で実績を外してください」`。
  - `受入 13: 実績の無い予定の枠に「実績修正」が無い（「まとめて予定どおりに」を除き、手で実績を入れる入口が無い）`。
  - `受入 5: Done の行の「実績修正」は、押せる（いまのまま）`（回帰のテスト）。
  - `受入 15: 週表示の「選んだ日の予定」（dayPlanHtml(weekView: true)）でも、その場入力が同じ形`。
  - `app-source.test.js`: `受入 9: 保存・キャンセル・削除・外すの結線は .inl から欄の値を読む（.retime・.actfix を読まない）`、`受入 12: data-unday は、その日のそのタスクの実績の無い予定の枠を、1 回の apply で消す`、欄外のクリックの除外に `.inl` がある。
  - `theme.css`: `見直し 5: .inl-r2 は折り返さない（flex-wrap:nowrap）、.inl-r1 は折り返す（flex-wrap:wrap）。.retime の規則は残らない`。
- [ ] **Step 2: 検証の結果が変わらないことを固定するテストを確かめる。** 受入 11（「0900」「930」・全角、日またぎの拒否、重なりの拒否、長さと終了の連動）は、`tests/timefield.test.js`・`tests/timefield-view.test.js`・`tests/sessions.test.js` の既存のテストがそのまま通ることで確かめる。足りない組み合わせ（`.inl` の中で `readTimeField` が読めること）だけ `timefield-view.test.js` に 1 件足す。
- [ ] **Step 3:** 落ちることを確かめる。
- [ ] **Step 4: 実装する。** `retimeForm`・`actualFixForm` の出力を置き換え、`row`・`meetingRow` の置き場を変える。`app.js` の 822・839・861 行目の `closest(".retime")`・`closest(".actfix")` を `closest(".inl")` にする。検査・通知の文（`badField`・`showTfError`・`toast` の文）は変えない。`data-unday` の結線を `data-delsess` の隣に足す（通知は「{件名} を {M/D} から外しました」）。CSS: `.inl`（行の中。琥珀の箱にしない。背景は `--surface`、線は `--line`）、`.inl-r1{display:flex;flex-wrap:wrap;gap:…}`、`.inl-r2{display:flex;flex-wrap:nowrap;gap:…}`、`.inlmore` のメニュー。`.retime` の規則（337〜342・515・595〜596・762 行目）は消す。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。
- [ ] **Step 6: Playwright で確かめる。** 幅 1440px（右の列を 520px 前後にする）と 900px・390px で、予定変更・実績修正・会議の実績修正を開き、1 行目が部品の間でだけ折り返し、2 行目が 1 行で、どの部品も押せる（受入 9）。「0900」を入れて保存・重なる時刻で保存して通知・「⋯」→「この枠を削除」（受入 11・12）。予定変更を開いたまま「今日へ」を押すと閉じる（受入 10）。画面を読み直すと、その場入力は閉じている（受入 10）。
- [ ] **Step 7: `docs/development/ui-today-todo.md` の「予定変更」「実績修正」の節・欄と確認の開閉・時刻の部品の段落（`retimeForm`・`actualFixForm` の置き場、`.retime` → `.inl`、「⋯」の中身、「この日から外す」）を直す。** `grep -rn "\.retime\|rthead\|acfoot\|見出しの行の右端" docs/development/` が 0 件。
- [ ] **Step 8: コミット。** 件名: `feat: 予定変更・実績修正を、行の時刻の行のその場入力にする`。

---

### Task 6: カレンダーの枠のボタンの位置（会議の ▶・重なりのずらし・掴みを覆わない）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`startBtn`・`runBtns` 67〜71 行目、`meetingBlock` 99〜101 行目、`sessionBlocks` 140〜146 行目、`dayBlocks` 167〜170 行目）、`plugins/project-lens/src/ui/theme.css`（279〜280 行目の `.rz`、664〜669 行目の `.bbtns`・`.bbtn`）
- テスト: `tests/views.test.js`（4447〜4551 行目の受入 19・22 のテストの近く）、`tests/dnd.test.js`、`tests/app-source.test.js`

**インターフェース:**
- Consumes: `blockPressKind(closestOf)`・`BLOCK_BTN`（`ui/dnd.js:16-26`。変えない）。`canStart`（会議の ▶ の条件。いまの `meetingBlock` が使っている）。
- Produces: `bbtnShift(items): Map<blockKey, number>`（`schedule.js`、export して テストする）。`items` は、その日のボタンを持つブロックの `[{ key, start, end }]`（`start`・`end` は分）。開始の早い順（同じなら key の順）に見て、自分より前のボタンつきブロックのうち、時間が重なるものの数を `k` とする。`.bbtns` に `style="right:${2 + k * 42}px"` を付ける（42px は ■ ✕ の 2 つ分の幅 + 間）。`k` が 0 なら style を付けない。

会議の ▶ は、いまの `meetingBlock` の 100 行目にすでにある（末尾「SPEC との食い違い」4）。このタスクでは、条件が行の会議の「開始」と同じことをテストで固定する。

- [ ] **Step 1: 失敗するテストを書く。**
  - `views.test.js`: `受入 14: 会議の枠の ▶ は、行の会議の「開始」と同じ条件で出る`（同じデータで、`dayPlanHtml` の `data-runstart="meeting:<ID>"` の有無と、`renderCalendar`（日表示・今日）の `data-runstart-block="meeting:<ID>"` の有無が一致する。始まる前・参加しない・実績あり・作業中・今日でない日・週表示の各場合）。
  - `bbtnShift: 重ならなければ 0、2 枠が重なれば 0 と 1、3 枠が同時なら 0・1・2（見直し 4）、前の枠と重ならない 3 つ目は 0`。
  - `受入 14: 時間の重なる 2 枠（会議とタスクの予定の枠）の .bbtns は、片方に right の style があり、right の値が違う`（`renderCalendar` の出力）。
  - `theme.css`: `受入 14: .bbtns は右上隅（top・right）で、.rz（下端の掴み）より上の層にならない高さで置く`: `.blk .bbtns` が `top` と `right` を持ち `bottom` を持たない。`.blk.short .bbtns` は、ブロックの高さを超えて下へはみ出しても、`.rz` が `.bbtns` より上の `z-index` を持つ（`.blk .rz{…z-index:8}` のように、`.bbtns` の 5・7 より大きい）。
  - `dnd.test.js`: `受入 14: 会議のブロックの ▶ の押下は "button"（ドラッグ・強調を始めない）`（`blockPressKind` に `data-runstart-block="meeting:…"` の要素を渡す）。
- [ ] **Step 2:** 落ちることを確かめる。
- [ ] **Step 3: 実装する。** `dayBlocks` で、日表示・今日（`ctx.btns`）のときだけ、会議・枠のうちボタンを出すブロックの区間を集めて `bbtnShift` を呼び、`startBtn`・`runBtns` に `k` を渡して style を付ける。`.rz` の `z-index` を `.bbtns` より上にする（掴みを覆わない）。
- [ ] **Step 4:** `npm run build` のあと `npm test` が通る。
- [ ] **Step 5: Playwright で確かめる。** 日表示・今日で、会議と予定の枠を同じ時刻に重ね（サンプルに無ければ、ドラッグで枠を会議の時刻へ動かす）、両方の ▶ を押せる。14px の短い枠で、下端の掴みをドラッグすると長さが変わり、▶ を押すとドラッグが始まらない。暗い配色・幅 900px 以下は、見えた範囲を報告に書き、見ていないものは「未確認」。
- [ ] **Step 6: `docs/development/ui-today-todo.md` のブロックのボタンの段落（右上隅・重なりのずらし・掴みの層）を直す。** SPEC のリスクの「実ブラウザで確かめていない」は、Step 5 で確かめた範囲だけ「確認した」に直す。
- [ ] **Step 7: コミット。** 件名: `feat: カレンダーの枠の ▶ ■ ✕ を、重なる枠では横にずらし、下端の掴みを覆わないようにする`。

---

### Task 7: docs と完了条件

**ファイル:**
- 直す: `docs/development/ui-today-todo.md`・`docs/development/design-decisions.md`・`docs/development/ui-gantt-list.md`・`docs/development.md`（目次の行「右の列（この日の予定・開始と終了・完了・催促・今日へ）」）・`docs/guide.md`（189〜191 行目の「完了」で実績を入れる段落、402 行目の「Done にしますか？」の段落の、作業中の欄では出ないこと）・`docs/spec/forms-inline.md`（実装した動作に合わせる）・`docs/README.md`（台帳）
- 移す: `docs/plans/forms-inline.md` → `docs/plans/archive/forms-inline.md`

- [ ] **Step 1: 旧名の掃除。** 次の語で `grep -rn "<語>" docs/development.md docs/development/ docs/guide.md README.md` が 0 件（「廃止した」と説明する箇所を除く。`docs/spec/` のほかの SPEC と `docs/plans/archive/` は書き換えない）:
  `completeForm`・`completeOutcome`・`completeInput`・`completeToday`・`completeTask`・`askDoneForm`・`tdOpen`・`tdCol`・`tdDraft`・`actualGate`・`checkBase`・`ckBase`・`actAsk`・`actAskHtml`・`askDone`・`syncCkBase`・`tdFormDraft`・`readTdForm`・`updateTdOutcome`・`data-tdopen`・`data-tdcol`・`data-tdsave`・`data-tdckall`・`data-tddoneok`・`data-tddoneno`・`data-tdcancel`・`data-tdout`・`data-tf`・`tdform`・`.retime`・`rthead`・`acfoot`・`今日の分を記録`・`この日の分を記録`・`Done にして保存`・`完了の入力欄`・`実績を保存しました`・`完了したタスクです`（`runningInfo` の理由として）・`「完了」`（「この日の予定」の行のボタンとして）。
- [ ] **Step 2: 照合。** `docs/development.md` と `docs/development/` のバッククォートで囲んだファイル名・識別子のうち、このブランチで変えたもの（`retimeForm`・`actualFixForm`・`runPaneHtml`・`bbtnShift`・`data-unday`・`.inl`・`.runpane`・`statusCellHtml`）が、コードに実在する（`grep -rn` で確かめる）。
- [ ] **Step 3: 利用ガイド（`docs/guide.md`）を直す。** 実績は「開始」「終了」で入れ、あとから直すのは行の「実績修正」（その場で時刻の行が入力欄になる）。作業中は行の下にチェックリストと状態の選択が開く。Done にするのは、作業中の欄の状態か、リスト・ガント。開始・終了を押し忘れた日は「まとめて予定どおりにする」の範囲だけ入れられる（SPEC のリスク）。画像（`morning-3-started.png` など）の `alt` が古い呼び名なら直す。
- [ ] **Step 4: SPEC（`docs/spec/forms-inline.md`）を、実装した動作に合わせる。** 末尾の「SPEC との食い違い」で利用者が決めたこと（`recordDayActual`・Done の行の実績修正・「この日から外す」・会議の ▶）を、本文（「いまのコードとの対応」・受入条件）に反映する。古い SPEC の冒頭の改訂の 1 行（`start-stop.md`・`input-forms.md`）はコミット済み。`daily-tab.md` に改訂の 1 行が無いので、関係するかを判断し、関係すれば足す（末尾「SPEC との食い違い」5）。
- [ ] **Step 5: ADR を足すか決める。** 「完了」の廃止は、`design-decisions.md` の 1 項目（タスク 4 で足した）で足りるなら ADR は足さない。足さない理由を報告に 1 行で書く。置き換える ADR は無い。
- [ ] **Step 6:** `npm test`・`npm run build`（差分なし）。`git diff --stat main -- plugins/project-lens/src/core/schema.js plugins/project-lens/data/sample.json` が空（受入 16）。`git status` が `demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）だけ。
- [ ] **Step 7: 計画を閉じる。** この計画の先頭の行を `状態: 完了` にし、`docs/plans/archive/forms-inline.md` へ移す（`git mv`）。台帳（`docs/README.md`）の「実装計画」から `plans/forms-inline.md` の行を消し、`進行中の計画はない。完了した計画は `plans/archive/` にある（台帳には載せない）。` に戻す。
- [ ] **Step 8: コミット**（docs の編集とは別のシェルコマンドで）。件名: `docs: 「この日の予定」の行・欄の作り替えの仕様・利用ガイド・台帳を実装に合わせる`。PR を作るときは、本文に「`docs/development/` の直したファイル名と節の名前」を書く。

---

## 受入条件とタスクの対応

| 受入 | 内容（要約） | タスク |
|---|---|---|
| 1 | 「完了」ボタンと完了の欄の名前・文字列が src と docs に無い | 4（コードとテスト）、7（docs の照合） |
| 2 | 作業中の行のボタンと、行の下の欄（チェックリスト・状態 4 つ・取り消す）。読み直しても開く | 2、3（状態の選択） |
| 3 | 欄のチェックは即保存・最後でも確認なし・「終了」はチェックに関わらず書く・閉じたプロジェクトの無効化 | 2、3（状態の select の無効）、1（終了の経路） |
| 4 | 欄の Waiting の待ち先・Done の確認 | 3 |
| 5 | Done にしても作業中は続き、「終了」で実績、確認なし、状態・完了日・未来の枠は不変。Done に「開始」不可・Done の行の「実績修正」は、いまのまま使える | 1（終了）、4（確認を出さない）、5（回帰のテスト） |
| 6 | 作業中でない行の状態の札は押せない | 3 |
| 7 | 会議の作業中の欄は「取り消す」だけ | 2 |
| 8 | 2 日以上あとの作業中は「取り消す」だけ・案内の文 | 4 |
| 9 | その場入力の形（1 行目・2 行目）と幅 520px・900px 以下 | 5 |
| 10 | 今日へ・催促・その場入力の排他、読み直しで下書きを捨てる、完了の欄なしで今日へ・催促が動く | 4（排他の集合）、5（その場入力を含めた確認） |
| 11 | 検証と通知の文が同じ・実績のある予定の枠の予定変更は無効と案内 | 5 |
| 12 | 「⋯」の中身と、確認なしの実行 | 5 |
| 13 | 実績の無い予定の枠に手で実績を入れる入口が無い | 5（テスト）、4（完了の欄の廃止） |
| 14 | カレンダーの会議の ▶・ドラッグが始まらない・掴みを覆わない・重なる 2 枠が押せる | 6 |
| 15 | 週表示の「選んだ日の予定」でも同じ行とその場入力・今日だけ開始と欄 | 2、5 |
| 16 | データ形式が変わらない | 全体の制約、7（Step 6） |
| 17 | SPEC と改訂の 1 行・docs と利用ガイド・旧名の grep が 0 件・`npm test`・ビルド出力 | 7（各タスクの docs の Step も） |

## SPEC との食い違い

1. SPEC「いまのコードとの対応」は、`ui/edit.js` の `recordDayActual` に「`isClosed` による throw」があるとする。いまの `recordDayActual`（`plugins/project-lens/src/ui/edit.js:511-515`）には、`isClosed` の検査も throw も無い。`isClosed` で断るのは `completeToday`（同 525 行目）で、「終了」の経路（`finishRunning` → `recordDayActual`）が Done を断るのは `runningInfo`（`plugins/project-lens/src/ui/running.js:61`）だけ。 決定済み: SPEC から `recordDayActual` の記述を外した。
2. （決定済み。SPEC を改訂し、Done の行の「実績修正」は、いまのまま使える。変えない。）
3. SPEC は、予定変更の「⋯」に「この日から外す」と「この枠を削除」を入れるとするが、2 つの違いを書いていない。いまのコードには「この日から外す」に当たる操作は無く、予定変更の欄の削除は `data-delsess`（`removeSession`。1 枠）だけ（`plugins/project-lens/src/ui/views/todo.js:58`、`plugins/project-lens/src/ui/app.js:834-835`）。計画は「その日の、そのタスクの、実績の無い予定の枠をすべて外す」と解釈している（タスク 5。利用者の確認が要る）。 決定済み: この解釈で実装する。
4. （決定済み。SPEC を改訂し、会議の ▶ は、すでにあるものとして扱う。重なりで隠れない動きだけを、タスク 6 で確かめる。）
5. SPEC「ドキュメントとテスト」は、古い SPEC の `daily-tab.md` を挙げて冒頭に改訂の 1 行を足すとするが、`docs/spec/daily-tab.md` の冒頭には改訂の行が無い（`start-stop.md`・`input-forms.md` にはある）。「のうち関係するもの」の判断で外したのかは、SPEC からは分からない。
6. 参考: SPEC は「作業中でない行の状態の札は、押せない（表示だけ）」とする。いまの札（`statusPill`、`plugins/project-lens/src/ui/views/prio.js:9`）は `<span>` で、すでに押せない。タスク 3 はテストで固定するだけ。
