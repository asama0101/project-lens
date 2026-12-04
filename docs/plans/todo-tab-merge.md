状態: 進行中

# ToDo タブの統合・タスク追加・プロジェクト候補の自動提案 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/todo-tab-merge.md`）の 12 節を、動くアプリにする。
**進め方:** 純関数（`src/core/`・`src/ui/edit.js`・`src/ui/inboxops.js`）をテストから作り、そのあと画面（`src/ui/views/`・`app.js`）に結ぶ。タスク 1〜3 は部品、4〜5 は集約、6〜8 は追加機能、9〜10 は新しい画面、11 は仕上げ。各タスクは単独でテストが通り、コミットできる。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。
**SPEC:** `docs/spec/todo-tab-merge.md`（節の番号は、この計画の「SPEC 節」と同じ）。動く案は `docs/mock/todo-tab-merge.html`（合意済み。画面の見た目はこれに合わせる）。

## 全体の制約（SPEC から、そのまま）

- 合意済みの HTML の案に、見た目を合わせる。色と部品は `src/ui/theme.css` の変数を使う。
- 状態の「To Do」は変えない。「ToDo」（タブ名・「今日の ToDo」・「ToDo タブ」）は「タスク」にする。「突発タスク」は「タスク追加」にする。コードの内部名（`urgentForm`・`addUrgentTask`・`data-urgent-open`・`todo.js`）は改名しない。
- 「チェックリスト」の名前は変えない。
- `PROPOSE_OPS` に足すのは「プロジェクトを付ける」の 1 つだけ。`OP_KINDS`（保存済みの提案の検証用）は壊さない。
- 一括の削除・undo・1 行入力は作らない。「Claude Code に依頼する」の帯はそのまま。
- `plugins/project-lens/src/` を変えたら、`npm run build` を実行し、`assets/project-lens.html` をコミットする。
- データ形式の正本は `plugins/project-lens/data/sample.json` と `src/core/schema.js`。`docs/development/` には書かない。
- ブランチは `docs/todo-tab-merge-spec` から、`feat/todo-tab-merge` を切って進める。PR の本文に、直した `docs/development/` のファイル名と節の名前を書く。

## レビューで見る点（SPEC が暗に求めるが、どのタスクのテストにもない入力）

1. 開始日・開始時刻を空にしたとき、終了を動かさない（タスク 1 のテストで確かめる）。
2. 23:59 を超える終了は、断って入力を残す（タスク 2）。
3. 一括操作で、選んだ全部が除外対象のとき、保存せず、理由だけ報告する（タスク 8）。
4. プロジェクトを付ける依頼が、承認の前にタスクの削除・完了・手動付与で `stale` になる（タスク 6）。
5. 古い提案（保存済みの `proposal.ops`）が、新しい検証で壊れない（タスク 6）。

---

### Task 1: 開始に合わせて動く終了（純関数）　SPEC 節 2

**ファイル:** 変更 `src/core/dates.js`、テスト `tests/dates.test.js`

**インターフェース:**
- 提供: `followEndDate(oldStart, oldEnd, newStart): string|null` と `followEndTime(oldStart, oldEnd, newStart): string`。後続のタスク 2・3 が使う。

- [ ] **手順 1: テストを書く**（`dates.test.js`）。`followEndDate("2026-10-20","2026-10-23","2026-10-25")` が `"2026-10-28"`、新しい開始が元の終了以前なら `oldEnd` のまま、`oldEnd` が `null`・空文字なら `oldEnd` のまま、開始が空なら `oldEnd` のまま。`followEndTime("14:00","16:00","17:00")` が `"19:00"`、`("14:00","16:00","15:00")` が `"16:00"`、結果が 23:59 を超えるなら `"23:59"`。
- [ ] **手順 2:** `node --test tests/dates.test.js` で失敗することを確かめる。
- [ ] **手順 3:** 上の 2 関数を `src/core/dates.js` に足す。「新しい開始が、元の終了より後」のときだけ、元の期間（開始から終了まで）を保って動かす。
- [ ] **手順 4:** テストが通ることを確かめ、コミットする（`feat: 開始に合わせて終了を動かす関数を足す`）。

### Task 2: 枠の日付・開始・終了を入力で直す　SPEC 節 2、受入条件 5 項目目

**ファイル:** 変更 `src/core/sessions.js`、`src/ui/views/schedule.js`（編集欄）、`src/ui/app.js`（確定の処理）、テスト `tests/calendar.test.js`

**インターフェース:**
- 消費: `followEndTime`（タスク 1）、`moveSession(data, sessionId, slot, now)`・`resizeSession(data, sessionId, end, now)`（既存。重なり・休み・上限の検査はここに入っている）。
- 提供: `retimeSession(data, sessionId, { date, start, end }, now): data`（`src/core/sessions.js`）。実績（`actual`）を持つ枠は例外「先に実績を消してください」。検査は `moveSession` と同じ。開始だけが変わったときは、終了を `followEndTime` で動かす。

- [ ] **手順 1: テストを書く。** 開始を元の終了より後にすると終了が期間を保って動く。そうでなければ終了は変わらない。重なる・休みの日・23:59 超えは例外（メッセージに「開始」「終了」など欄の名前が入る）。実績つきの枠は例外。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `retimeSession` を実装する（`moveSession` を呼ぶ形で、検査を二重に書かない）。
- [ ] **手順 4:** カレンダーの枠の編集欄に、日付・開始・終了の入力欄と「時刻を保存」を足す。エラーは通知に欄の名前を入れ、入力を欄に残す。実績つきの枠には、「先に『実績を消す』を押してください」と出し、入力欄を無効にする。
- [ ] **手順 5:** `npm test` が通ることを確かめ、コミットする。

### Task 3: タスクの開始日・期限と実績の追加に、同じ規則　SPEC 節 2

**ファイル:** 変更 `src/ui/edit.js`（`updateTask`）、`src/ui/app.js`（編集の窓・リスト・ガントのバー・「＋ 実績を追加」）、テスト `tests/edit.test.js`

**インターフェース:** 消費 `followEndDate`・`followEndTime`（タスク 1）。

- [ ] **手順 1: テストを書く。** `updateTask(data, id, { start: <期限より後の日> })` で、期限が期間を保って動く。開始が期限以前なら期限は変わらない。期限が空なら動かさない（既存の「開始>期限は例外」は、この規則のあとの値で判定する）。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `updateTask` に規則を入れる。編集の窓の開始日の欄と、「＋ 実績を追加」の開始時刻の欄の変更時に、終了の欄も動かす。
- [ ] **手順 4:** `npm test` が通ることを確かめ、コミットする。

### Task 4: 右の列を、スケジュール画面で完全版にする　SPEC 節 1（画面）、9

**ファイル:** 変更 `src/ui/views/prio.js`（`renderSide`）、`src/ui/views/todo.js`（行・完了の入力欄・催促・「今日へ」の部品を、export して使い回す）、`src/ui/views/schedule.js`、`src/ui/views/workload.js`（今日の合計）、テスト `tests/app-source.test.js` ほか画面の HTML を見るテスト

**インターフェース:**
- 提供: `renderSide(data, today, opts)`。`opts.full: true`（スケジュール画面）のとき、「今日のタスク」（今日の枠のあるタスクの 1 つの組。行に枠の札・時刻・「時刻を直す」・完了・編集・「実績を外す」）、「催促」、「この週のタスク候補」（週の移動・「今日のタスクに登録済み」の組・完了の組）を出す。`full` でないときは、「今日のタスク」と期限超過だけ。「この週のタスク候補」は、初めは畳む（`opts.candidatesOpen` で開く）。
- 提供: `todayTotals(data, date): { projectId, hours }[]`（`src/core/workload.js`。稼働タブと同じ関数を共有する）。

- [ ] **手順 1: テストを書く。** `full` のとき、5 つの機能の要素（`data-` 属性）がすべて出る。`full` でないとき、完了・「今日へ」は出ず、候補は畳まれている。同じタスクが二重に出ない。`todayTotals` が、稼働タブの同じ日の数字と一致する。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `renderTodo` の部品を使い、`renderSide` に `full` を足す。スケジュールの日表示の下に、`todayTotals` の欄を出す。
- [ ] **手順 4:** 幅 900px 以下で、列が下に回ることを確かめる（実ブラウザ。確かめた結果は `docs/development/ui-today-todo.md` に、「未確認」か確認済みとして書く）。
- [ ] **手順 5:** `npm test` が通ることを確かめ、コミットする。

### Task 5: ToDo タブを外し、結線を右の列へ移す　SPEC 節 1・5

**ファイル:** 変更 `src/ui/app.js`（`S.tdOpen`・`S.tdPlan`・`S.tdChase`・`S.urgentDraft`・`S.todoWeek` の処理、タブの一覧、ドラッグ）、`src/ui/prefs.js`（`SCREENS` から `"todo"` を外す。保存済みの `"todo"` は既定に戻る）、`src/ui/index.html`、`src/ui/theme.css`、テスト `tests/prefs.test.js`・`tests/app-source.test.js`

**インターフェース:** 消費 `renderSide`（タスク 4）。

- [ ] **手順 1: テストを書く。** `loadScreen` が、保存された `"todo"` を `"gantt"` に直す。`SCREENS` に `"todo"` がない。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** ToDo 画面の呼び出しと、タブの項目を消し、`renderTodo` の呼び出しを `renderSide` へ置き換える。完了・「今日へ」・催促・タスク追加の「同時に開かない」規則を、スケジュール画面の右の列に合わせて直す。候補の行を今日の枠へ落とすドラッグ（`data-tdrag`・`data-tddrop`）を、右の列の中で動かす。
- [ ] **手順 4:** 受入条件 2・3 項目目の 5 つの機能を、画面で 1 つずつ確かめる（Playwright で、`docs/spec` の条件の順に）。
- [ ] **手順 5:** `npm run build` と `npm test` が通ることを確かめ、コミットする。

### Task 6: プロジェクトを付ける操作と、自動の依頼　SPEC 節 4

**ファイル:** 変更 `src/core/schema.js`（`PROPOSE_OPS`）、`src/ui/inboxops.js`、`src/core/inbox.js`、`tools/inbox.js`、`agents/inbox.md`、`src/ui/app.js`（追加の確定時）、`src/ui/views/`（待ち表示）、テスト `tests/inboxops.test.js`・`tests/inbox.test.js`・`tests/inbox-cli.test.js`・`tests/agents.test.js`

**インターフェース:**
- 提供: 操作 `{ op: "setProject", taskId, projectId }`（`PROPOSE_OPS` に追加。`OP_KINDS` にも追加して、保存済みの提案を検証できるようにする）。
- 提供: `submitProjectSuggestion(data, taskId, now): data`（`src/core/inbox.js`）。件名とプロジェクト一覧を依頼の文章に入れて `submitRequest` を呼ぶ。プロジェクトありのタスクには例外。
- 動作: 承認時に、そのタスクが削除・完了・すでにプロジェクトありなら、`stale` の規則で失敗にする。計画の段階（`planOps`）で、前のタスクを持つタスクの付け替えは、いまの規則（`moveToProject`）で断る。

- [ ] **手順 1: テストを書く。** `setProject` を承認すると、そのタスクの `projectId` が変わる。承認前は変わらない。削除済み・完了済み・すでにプロジェクトありなら、承認が失敗し、データが変わらない。`PROPOSE_OPS` 以外の op は、いままでどおり断る。古い `proposal.ops`（`addTask`・`moveDue` のみ）の検証が通る。`submitProjectSuggestion` が、依頼を 1 件だけ積む。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `setProject` の計画・適用を `inboxops.js` に実装する。CLI の `propose` が受ける操作に足し、`agents/inbox.md` に、「プロジェクトなしのタスクの依頼は、候補（理由つき）を `setProject` の操作にする。候補は 1〜3 件。出せないときは `fail` に『候補を出せませんでした』と書く」を足す。
- [ ] **手順 4:** タスク追加の確定の処理で、プロジェクトなしのときだけ `submitProjectSuggestion` を呼ぶ。タスクの行と通知に「候補の提案を待っています」を出す。承認・却下・候補なし（「候補を出せませんでした」）・手動付与・削除で消す。提案カードで候補を選べるようにする（既存の提案カードの部品を使う）。
- [ ] **手順 5:** `npm test` が通ることを確かめ、コミットする。見張りの Claude の動きは、手で確かめる（SPEC の受入条件どおり）。

### Task 7: 「＋ 追加」メニューと「タスク追加」　SPEC 節 3・10

**ファイル:** 変更 `src/ui/app.js`（`filebar`・`openUrgent`・メニューの開閉）、`src/ui/views/schedule.js`（`urgentForm`）、`src/ui/views/project.js`（ガントの「＋」と同じ窓の呼び出し）、`src/ui/theme.css`、テスト `tests/app-source.test.js`

- [ ] **手順 1: テストを書く。** ヘッダーの HTML に、「＋ 追加」のメニュー（タスク追加・会議を追加・プロジェクトを追加）と、単独の「＋ 実績を追加」がある。「突発」の文字が画面の HTML にない。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** メニューを実装する。「タスク追加」は、ガントの「＋」と同じ窓（編集の窓）を、プロジェクト未選択（「プロジェクトなし」も選べる）・期限は空・状態は To Do で開く。作業枠は作らない（今日にするときは「今日へ」）。会議・プロジェクトの追加は、いまの窓を開く。
- [ ] **手順 4:** 入力エラーの通知に欄の名前を入れ、欄を赤く（日付欄の `bad`）して、フォーカスを移す（SPEC 節 7）。Enter で確定する欄を `data-enter` に一本化し、変換中（`isComposing`・`keyCode` 229）は確定しない（SPEC 節 8）。日本語入力は実機で確かめる。
- [ ] **手順 5:** `npm test` が通ることを確かめ、コミットする。

### Task 8: リストの一括操作　SPEC 節 11

**ファイル:** 変更 `src/ui/edit.js`、`src/ui/views/project.js`（行頭のチェックと帯）、`src/ui/app.js`、テスト `tests/edit.test.js`

**インターフェース:**
- 提供: `bulkUpdate(data, ids, op, now): { data, skipped: { id, reason }[] }`。`op` は `{ kind: "status", status }`・`{ kind: "dueShift", days }`・`{ kind: "dueTo", date }`・`{ kind: "project", projectId }`。選んだ全部の結果を 1 回で返す（保存は呼び出し側が 1 回）。状態の変更は、状態の欄と同じ処理を通す（`app.js` の `setStatus` が行う Done の副作用を、`edit.js` の関数に切り出して共有する）。

- [ ] **手順 1: テストを書く。** 未完了のチェックがあるタスクは Done にならず、`skipped` に理由が入る。期限が空のタスクは +N 日の対象外で、`skipped` に入る。前のタスクを持つタスクは付け替えられず、`skipped` に入る。全部が除外なら、`data` は変わらない。Done にすると、未来の予定の枠が解除され、定例の次回が作られる。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `bulkUpdate` を実装し、リストの行頭のチェックと帯（状態・期限・プロジェクト・選択を解除）をつなぐ。報告は通知に、除いたタスクの件名と理由で出す。一括の削除は作らない。
- [ ] **手順 4:** `npm test` が通ることを確かめ、コミットする。

### Task 9: ボード（カンバン）　SPEC 節 12

**ファイル:** 新規 `src/ui/views/board.js`、変更 `src/ui/app.js`・`src/ui/prefs.js`（`SCREENS` に `"board"`）・`src/ui/theme.css`、テスト `tests/board.test.js`

**インターフェース:** 提供 `renderBoard(data, opts): string`（列: To Do・In Progress・Waiting・Done。Cancelled は出さない）。消費 タスク 8 で切り出した状態変更の関数。

- [ ] **手順 1: テストを書く。** 4 つの列にタスクが並ぶ。Cancelled は出ない。Done の列へは、未完了のチェックがあれば警告になり、状態が変わらない。Waiting へは待ち先の入力欄が出る。Waiting から出すと、待ち先が外れる。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** `renderBoard` と、ドラッグの処理（`dnd.js` の判定を使う）を実装する。タブの並びは、ガント・リスト・スケジュール・ボード・稼働・設定の 6 つ。
- [ ] **手順 4:** `npm run build` と `npm test` が通ることを確かめ、コミットする。ドラッグの実際の操作は、手で確かめる。

### Task 10: 設定の「起動時の画面」　SPEC 節 6

**ファイル:** 変更 `src/ui/prefs.js`、`src/ui/views/settings.js`、`src/ui/app.js`、テスト `tests/prefs.test.js`

**インターフェース:** 提供 `loadStartup(storage): "last"|"schedule"`・`saveStartup(value, storage)`（キーは `project-lens.startup`。一覧にない値は `"last"`）。

- [ ] **手順 1: テストを書く。** 既定は `"last"`。`"schedule"` を保存すると読める。壊れた値・storage が使えないときは `"last"`。
- [ ] **手順 2:** 失敗を確かめる。
- [ ] **手順 3:** 実装し、設定に選択を足し、起動時に `"schedule"` ならスケジュール画面を開く。
- [ ] **手順 4:** `npm test` が通ることを確かめ、コミットする。

### Task 11: 文言の整理・docs・仕上げ　SPEC 節 5・受入条件の「突発」「ToDo」の検査

**ファイル:** 変更 `docs/development/`（`ui-today-todo.md`・`ui-gantt-list.md`・`ui-files.md`・`inbox.md`・`design-decisions.md` の該当する節）、`docs/development.md`、`docs/guide.md`、`README.md`、画面の文言

- [ ] **手順 1:** `grep -rn "突発" docs/ README.md plugins/project-lens/src` と `grep -rn "ToDo" docs/ README.md` を実行する。画面の文言・docs の「突発」は「タスク追加」に、「ToDo」は「タスク」にする（状態の「To Do」と、コードの識別子・ファイル名を指す箇所は残す）。
- [ ] **手順 2:** 各 docs の節を、実装した動作に合わせる。`design-decisions.md` の「依頼の操作を `addTask` と `moveDue` に絞った」を、`setProject` を足したことで直し、「見送った案」の理由も書く。動作確認をしていないこと（900px 以下の見え方・日本語入力・暗い配色・ドラッグ）は「未確認」と書く。
- [ ] **手順 3:** 名前を変えたら、旧名を `grep -rn "<旧名>" docs/` で探し、0 件になるまで直す。`docs/development.md` と `docs/development/` のバッククォートの名前が、コードに実在するか照合する。
- [ ] **手順 4:** `npm run build` と `npm test` が通ることを確かめる。

### Task 12: 完了の手順（固定）

- [ ] SPEC（`docs/spec/todo-tab-merge.md`）を、実装した動作に合わせる。
- [ ] 重要な決定があれば ADR（`docs/adr/NNNN-題.md`）を足す（候補: 依頼の操作に `setProject` を足した判断）。
- [ ] 台帳（`docs/README.md`）を更新する。
- [ ] この計画の先頭の `状態:` を `完了` にして、`docs/plans/archive/` へ移す。
- [ ] PR の本文に、直した `docs/development/` のファイル名と節の名前を書く。

---

## 自己確認

- **SPEC の網羅:** 節 1→タスク 4・5、節 2→1・2・3、節 3→7、節 4→6、節 5→11、節 6→10、節 7・8→7、節 9→4、節 10→7、節 11→8、節 12→9。受入条件の「合意の記録」は完了済み（コミット 575fbcb）。
- **要確認（実装者が最初に読む）:** `renderSide` は `prio.js` にあり、ガント・リスト・プロジェクトに今の右の列がある。タスク 4 は、その列を壊さずに `full` を足す。
- **自動で確かめない点（SPEC どおり手で確かめる）:** 見張りの Claude の動き、ドラッグの実際の操作、日本語入力、900px 以下、暗い配色。
