状態: 進行中

# Cancelled の復活・削除の 2 度押し・未確認の見た目 実装計画

> **実装する人へ:** superpowers:subagent-driven-development か superpowers:executing-plans で、タスクの順に実装する。手順は `- [ ]` で追う。

**目標:** SPEC `docs/spec/cancelled-delete-unconfirmed.md` を実装する。

**構成:** (1) `isClosed`（終わった）を「Done か Cancelled」に戻し、Done 固有の規則（完了日・未チェックの確認・定例の次回・完了の提案・分母）だけを `status === "Done"` に残す。(2) 削除の確認は、状態を持たない DOM の 2 度押し（`data-del2`）に一本化し、`S.askDel`・`S.askDelProject`・`S.tpop.askDel` を消す。(3) 未確認の枠は CSS だけで斜線の地にする。

**技術:** プレーンな JS（ビルドは `npm run build` で `assets/project-lens.html` を作る）。テストは `node --test`（`tests/`）。

**SPEC:** `docs/spec/cancelled-delete-unconfirmed.md`（過去の `docs/spec/remove-cancelled.md` の、タスクの Cancelled に関する部分を上書きする）

## 前提と進め方

- 作業前に `docs/development/` の対応するファイル（`calculation.md`・`ui-gantt-list.md`・`ui-today-todo.md`・`design-decisions.md`・`intake.md`）を読む。
- ブランチは `main` から `feat/cancelled-delete-unconfirmed`。コミットは Conventional Commits（type は英語、説明は日本語）。`src/` を変えたら `npm run build` して `assets/project-lens.html` もコミットする。
- 作業ツリーは CRLF。Python などで編集するときは改行を保つ。
- Cancelled の「見え方」の判断（SPEC に無いので、実装前にこの計画で決める）: Cancelled のタスクに過去の実績があるとき、稼働タブの表には、Done の行と同じ組（完了）で出す。予定の枠は数えない。スケジュールの今日・週の候補・期限の行・優先順位には出さない。

## Global Constraints

- タスクの状態は `["To Do", "In Progress", "Waiting", "Done", "Cancelled"]`。プロジェクトの状態は変えない（「中止」は復活しない）。
- `LEGACY_TASK_STATUS`・`mergeData` の Cancelled → Done の読み替えは、削除する。`LEGACY_PROJECT_STATUS`（計画中・中止）は、そのまま残す。
- 削除の確認の戻る時間は 5 秒。専用の「やめる」ボタンは置かない。
- 未確認の作業枠は琥珀（`--accent` 系）の斜線、会議の未確認は会議色（`--meeting-edge` 系）の斜線。

## Review Focus

- 旧い版で保存されたファイルの `Cancelled` が、読み込み・保存の往復で `Cancelled` のまま残る（Done に化けない）。
- 全タスクが Cancelled のプロジェクトで、進捗の分母が 0 でも、割り算で `NaN` や `Infinity` が画面に出ない。
- Cancelled にしたタスクの未来の予定の枠が解除され、進行中（作業中）の枠・過去の実績は残る。
- 2 度押しの 5 秒の戻りの途中で、画面が描き直されても（15 分ごとの更新・読み直し）、押していない状態に戻るだけで、誤って削除されない。
- 完了したプロジェクトのタスクの削除ボタン（disabled）は、2 度押しに入らない。

---

### Task 1: Cancelled の復活（核: 状態・判定・読み書き）

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`TASK_STATUS`・`LEGACY_TASK_STATUS`・`isClosed`・`validate` の状態の判定・`DONE_LOCK_REASON`・`editLockReason`）
- Modify: `plugins/project-lens/src/core/split.js`（`mergeData` の Cancelled → Done の読み替えを削除）
- Modify: `plugins/project-lens/src/core/metrics.js`（`projectProgress`・`taskRate`・`taskFlags`）
- Test: `tests/schema.test.js`・`tests/split.test.js`・`tests/metrics.test.js`

**Interfaces:**
- Produces: `TASK_STATUS`（5 つ）、`isClosed(t): boolean`（Done か Cancelled）、`isCancelled(t): boolean`（新規。`t.status === "Cancelled"`）、`CANCELLED_LOCK_REASON: string`（新規。「Cancelled のタスクは編集できません。状態を戻すと編集できます（メモと削除はできます）」）、`editLockReason(data, t)`（Cancelled のとき `CANCELLED_LOCK_REASON`）。
- `projectProgress(data, projectId)` は `{ done, total, rate }` を返す。`total` は Cancelled を除いた件数、`rate` は `total === 0` のとき 0。

- [ ] **Step 1: 失敗するテストを書く。** `tests/schema.test.js`: `validate` が `status: "Cancelled"` のタスクを、エラーにも注意にもしない。`tests/split.test.js`: `mergeData` が `Cancelled` のタスクを `Cancelled` のまま返す（これまでの「Done に読み替える」テストを、この期待に書き換える）。`tests/metrics.test.js`: Done 1・Cancelled 1・To Do 1 のプロジェクトの `projectProgress` が `{ done: 1, total: 2, rate: 0.5 }`。全部 Cancelled なら `{ done: 0, total: 0, rate: 0 }`。`taskFlags`（期限超過）が Cancelled に付かない。
- [ ] **Step 2: 実行して失敗を確かめる。** `node --test tests/schema.test.js tests/split.test.js tests/metrics.test.js`。
- [ ] **Step 3: 実装する。** `TASK_STATUS` に `"Cancelled"` を足す。`LEGACY_TASK_STATUS` と、`validate`・`split.js`・`import/wbs.js` からの参照を消す（wbs は Task 4）。`isClosed` を `t.status === "Done" || t.status === "Cancelled"` にし、`isCancelled` と `CANCELLED_LOCK_REASON` を足す。`editLockReason` は、閉じたプロジェクト → Done → Cancelled の順で理由を返す。`projectProgress` は Cancelled を数えない。`taskRate` は Cancelled に 0 を返す。
- [ ] **Step 4: 通ることを確かめる。** 同じコマンド。Expected: PASS。
- [ ] **Step 5: コミット。** `feat: タスクの Cancelled を復活させる（状態・判定・読み書き・進捗の分母）`

### Task 2: Cancelled の操作と集計（状態の変更・週・稼働・完了の提案）

**Files:**
- Modify: `plugins/project-lens/src/ui/edit.js`（`updateTask` の `doneAt`〔98 行付近〕・`planDone`/`applyStatus`〔570〜590 行付近〕・`bulkOne`・定例の次回〔454 行付近〕）
- Modify: `plugins/project-lens/src/ui/donecheck.js`（`planDone`・`projectCloseTo`）
- Modify: `plugins/project-lens/src/core/week.js`（`weekRows` の組分け・`progressByProject`）
- Modify: `plugins/project-lens/src/ui/views/workload.js`（`sumProg`）・`ui/views/filechips.js`・`ui/views/inboxpanel.js`（Cancelled の数え方）・`ui/common.js`（期限超過の数）
- Test: `tests/edit.test.js`・`tests/donecheck.test.js`・`tests/week.test.js`・`tests/views.test.js`

**Interfaces:**
- Consumes: Task 1 の `isClosed`・`isCancelled`。
- Produces: `planDone(data, id, status, now)` は、`status === "Cancelled"` のとき `{ open: [], future: futurePlanned(...) }`（未チェックの項目の確認は出さず、未来の枠だけ）。`Done` のときは今までどおり。`projectCloseTo(data, pid)` は、タスクが 1 件以上で、すべて Done か Cancelled で、Done が 1 件以上のとき `"完了"`、それ以外 `null`。

- [ ] **Step 1: 失敗するテストを書く。** (a) `updateTask` で `status: "Cancelled"` にしても `doneAt` が入らず、`Cancelled` → `To Do` に戻せる。(b) Cancelled にすると、未来の予定の枠が解除され、過去の実績と進行中の枠は残る。定例のタスクを Cancelled にしても次回は作られない。(c) 未チェックの項目があっても、`planDone(..., "Cancelled")` の `open` は空。(d) `projectCloseTo`: Done 1・Cancelled 1 → `"完了"`、全部 Cancelled → `null`、Done 1・To Do 1 → `null`。(e) `weekRows`: Cancelled のタスクは、予定の枠・期限があっても出ず、実績の区間があるときだけ組 `done` で出て、`planned` は 0。(f) 稼働の `progressByProject`・`sumProg` が Cancelled を数えない。
- [ ] **Step 2: 失敗を確かめる。** `node --test tests/edit.test.js tests/donecheck.test.js tests/week.test.js tests/views.test.js`。
- [ ] **Step 3: 実装する。** `doneAt` は Done のときだけ入れる。未来の予定の枠を解除する条件を、Done か Cancelled にする。未チェックの確認・定例の次回は Done だけ。`projectCloseTo` は上の規則。`weekRows`・`progressByProject`・`sumProg`・ファイルの件数の表示は、Cancelled を分母から外す。`common.js` の期限超過の数は `isClosed` を使う。
- [ ] **Step 4: 通ることを確かめる。** 同じコマンド。Expected: PASS。
- [ ] **Step 5: コミット。** `feat: Cancelled の操作・週と稼働の集計・完了の提案を、Done と分ける`

### Task 3: Cancelled の画面（状態の選択・見た目・ロック）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/project.js`（状態の選択・一括・絞り込みは `TASK_STATUS` から出るので、確認）・`ui/views/prio.js`（`PILL`・`statusPill`）・`ui/views/todo.js`・`ui/views/schedule.js`・`ui/views/gantt.js`（Done の直書きを `isClosed` か `isCancelled` に）・`ui/app.js`（状態の変更の確認の分岐・一括の `bk`）・`ui/theme.css`（`s-cancel`・`b-cancel`・`.pill.off` の取り消し線）
- Test: `tests/views.test.js`・`tests/done-lock.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Consumes: Task 1・2。
- Produces: CSS の `s-cancel`（灰色の点）・`b-cancel`（灰色の棒）。`STATUS_JA` 等に Cancelled の表示名「中止」は足さず、`Cancelled` の文字のまま出す。

- [ ] **Step 1: 失敗するテストを書く。** (a) リストの状態の選択・一括操作・絞り込みに `Cancelled` が出る。(b) Cancelled のタスクの行は、Done と同じく、メモ・状態・削除・選択以外が disabled で、理由が `CANCELLED_LOCK_REASON`。(c) スケジュールの「実績修正」が、Cancelled のタスクの枠で使える（Done と同じ例外）。(d) ガントの「完了したタスクを隠す」が Cancelled も隠す。(e) Cancelled の札が `pill off`（灰色）で、取り消し線がある。
- [ ] **Step 2: 失敗を確かめる。** `node --test tests/views.test.js tests/done-lock.test.js tests/app-source.test.js`。
- [ ] **Step 3: 実装する。** `status === "Done"` の直書きのうち、「終わった」の意味のもの（`todo.js`・`schedule.js` の期限の行・`gantt.js`・`inboxpanel.js`）は `isClosed` にし、「完了日・✓」の意味のもの（`prio.js` の ✓）は Done のまま。`app.js` の状態の変更の分岐は、Task 2 の `planDone` の結果に従う。
- [ ] **Step 4: 通ることを確かめる。** 同じコマンド。Expected: PASS。
- [ ] **Step 5: コミット。** `feat: Cancelled の状態の選択・見た目・ロックを画面に出す`

### Task 4: WBS の取り込みと文書（Cancelled）

**Files:**
- Modify: `plugins/project-lens/src/import/wbs.js`（`rowProblem` の専用の理由を削除）
- Modify: `plugins/project-lens/agents/intake.md`（状態の一覧に Cancelled を戻し、中止・キャンセルの行を `Cancelled` で渡す手順にする）
- Test: `tests/wbs.test.js`・`tests/agents.test.js`

- [ ] **Step 1: 失敗するテストを書く。** `tests/wbs.test.js`: 状態が `Cancelled` の行が、弾かれず取り込まれる。`tests/agents.test.js`: 手順書に、`Cancelled` の取り込みの記述がある（既存の「弾く」記述の検査を書き換える）。
- [ ] **Step 2: 失敗を確かめる。** `node --test tests/wbs.test.js tests/agents.test.js`。
- [ ] **Step 3: 実装する。** `wbs.js` の `LEGACY_TASK_STATUS` の参照と専用の理由を消す。`intake.md` を直す。
- [ ] **Step 4: 通ることを確かめる。** 同じコマンド。Expected: PASS。
- [ ] **Step 5: コミット。** `feat: WBS の中止・キャンセルの行を、Cancelled として取り込む`

### Task 5: 削除の 2 度押し

**Files:**
- Modify: `plugins/project-lens/src/ui/app.js`（クリックの委譲に 2 度押しを足し、`S.askDel`・`S.askDelProject`・`S.tpop.askDel` と `data-delyes`・`data-delno`・`data-pdelyes`・`data-pdelno`・`data-tpopdelno` の処理を消す）
- Modify: `plugins/project-lens/src/ui/views/project.js`・`ui/views/gantt.js`・`ui/views/taskpop.js`・`ui/views/todo.js`（削除ボタンを `data-del2` の形にし、確認の markup を消す）
- Modify: `plugins/project-lens/src/ui/theme.css`（`.del2-armed`・`.del2-note`）
- Test: `tests/views.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Produces: 削除ボタンの属性 `data-del2="<種類>|<ID>"`（種類は `task`・`project`・`milestone`・`session`）と、任意の `data-del2note="<注記>"`。クリックの委譲関数 `armOrRun(btn): boolean`（`app.js`。初回のクリックで `btn` を「削除する」（クラス `del2-armed`）にして、5 秒のタイマーを張り、`true` を返す。すでに armed なら削除を実行する）。`disarmAll()`（Esc・別の場所のクリック・フォーカスが外れたとき）。
- 注記は、armed のとき、ボタンの下に絶対配置の `<span class="del2-note" role="status">` を足す（並びを動かさない）。ガントの × は固定幅（`min-width` を、「削除」が入る幅に）。

- [ ] **Step 1: 失敗するテストを書く。** `tests/views.test.js`: リスト・ガント・窓の削除ボタンが `data-del2="task|T1"` を持ち、「削除する」の確認の markup（`data-delyes`・`data-delno`）が出ない。前のタスクがあるタスクの `data-del2note` に「前のタスクから外れます」が入る。プロジェクトの削除に件数の注記。マイルストーンの削除と予定変更の「この枠を削除」が `data-del2` を持つ。完了したプロジェクトのタスクの削除ボタンは `disabled`。`tests/app-source.test.js`: `app.js` に `armOrRun`・`disarmAll` があり、`askDel` が残っていない。
- [ ] **Step 2: 失敗を確かめる。** `node --test tests/views.test.js tests/app-source.test.js`。
- [ ] **Step 3: 実装する。** 上の Interfaces どおり。実行は、種類ごとに既存の `deleteTask`・`deleteProject`・`deleteMilestone`・`removeSession` を呼ぶ（メッセージ・トーストは今のまま）。5 秒のタイマーは `setTimeout`。描き直し（`render()`）で DOM が作り直されても、armed は残さない（描き直しは、押していない状態に戻す）。`disabled` のボタンは、`armOrRun` に入らない。
- [ ] **Step 4: 実ブラウザで確かめる。** Chromium・Playwright で、デモデータ（`?today=2026-12-09&time=10:15`）を開き、リスト・ガント・スケジュールの窓・プロジェクトの削除・マイルストーンの削除・「この枠を削除」で、(a) 1 度目で赤い「削除する」に変わり、ボタンの座標が動かない、(b) 5 秒・Esc・ほかの場所のクリックで戻る、(c) 2 度目で削除される、を確かめる。ダーク配色・900px 以下・タッチは、確かめていなければ「未確認」。
- [ ] **Step 5: 通ることを確かめる。** `npm test`。Expected: PASS。
- [ ] **Step 6: コミット。** `feat: 削除の確認を、押した場所で変わる 2 度押しにする`

### Task 6: 未確認の見た目

**Files:**
- Modify: `plugins/project-lens/src/ui/theme.css`（`.blk.task.unconf`〔277 行付近〕・`.blk.mtg.unconf`〔323 行付近〕・`.sw.unconf.t`・`.sw.unconf.m`・`#view .ktag.unconf`〔722 行付近〕）
- Test: `tests/day-timeline.test.js`・`tests/views.test.js`

- [ ] **Step 1: 失敗するテストを書く。** `tests/views.test.js` か `tests/day-timeline.test.js` に、CSS の文字列の検査を足す（既存のテストの流儀に合わせる）: `.blk.task.unconf` が `repeating-linear-gradient` を使い、`.blk.mtg.unconf` も使う。凡例の `.sw.unconf.t`・`.sw.unconf.m` が、それぞれの枠と同じ地を使う。
- [ ] **Step 2: 失敗を確かめる。** `node --test tests/day-timeline.test.js tests/views.test.js`。
- [ ] **Step 3: 実装する。** 作業枠は琥珀の斜線の地（`repeating-linear-gradient(45deg, …)`）と太い破線の枠、会議の未確認は会議色の斜線の地と太い破線の枠にする。凡例の見本（`.sw.unconf`）と札（`.ktag.unconf`）を同じ地に合わせる。ダーク配色（`[data-theme="dark"]` の規則）でも読めるコントラストにする。
- [ ] **Step 4: 実ブラウザで確かめる。** Chromium・Playwright で、日表示・週表示のスクリーンショットを撮り、予定の枠・実績の枠・未確認の作業枠・未確認の会議が、ひと目で区別できることを確かめる（ライト・ダークの両方）。
- [ ] **Step 5: 通ることを確かめる。** `npm test`。Expected: PASS。
- [ ] **Step 6: コミット。** `feat: 未確認の枠を、斜線の地で見分けやすくする`

### Task 7: 文書・ビルド・完了条件

**Files:**
- Modify: `docs/development/calculation.md`・`ui-gantt-list.md`・`ui-today-todo.md`・`design-decisions.md`・`intake.md`、`docs/guide.md`、`docs/spec/remove-cancelled.md`（冒頭に、タスクの Cancelled を復活させた旨と、`cancelled-delete-unconfirmed.md` への参照を足す）
- Modify: `docs/README.md`（台帳）、`plugins/project-lens/assets/project-lens.html`（ビルド）
- Modify: この計画の先頭の `状態:` を `完了` にして、`docs/plans/archive/` へ移す

- [ ] **Step 1: 文書を直す。** 規則を変えた節を、同じ作業の中で直す（`CLAUDE.md` の「docs の更新方法」）。設計判断に、(a) Cancelled の復活とその理由（Done と区別したい。過去の廃止の決定を覆す）、(b) 2 度押し（見送った案: 確認なし＋元に戻す・専用の「やめる」ボタン）、(c) 未確認の斜線の地、を足す。動作確認をしていないこと（ダーク配色・900px 以下・タッチ・実機の日本語入力）は「未確認」と書く。`grep -rn "Cancelled\|読み替え" docs/development docs/guide.md` の残りを、新しい規則に直す。
- [ ] **Step 2: ビルドと全テスト。** `npm run build && npm test`。Expected: すべて PASS。`assets/project-lens.html` をコミットに含める。
- [ ] **Step 3: SPEC・ADR・台帳。** `docs/spec/cancelled-delete-unconfirmed.md` を、実装した動作に合わせる。`docs/adr/` に ADR（`0004-restore-task-cancelled.md`。状態: 採用。「やめたタスクは削除する」の決定を、タスクの Cancelled だけ、新しい決定で置き換える）を足し、台帳を直す。
- [ ] **Step 4: 計画を閉じる。** この計画の `状態:` を `完了` にして `docs/plans/archive/` へ移し、台帳の計画の表を「（進行中の計画はありません）」に戻す。
- [ ] **Step 5: コミット。** `docs: Cancelled・削除の 2 度押し・未確認の見た目を、文書に反映する`。PR の本文に、`docs/development/` の直したファイルと節を書く。push・PR は、確認してから。
