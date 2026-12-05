状態: 作業中

# 完了・中止したプロジェクトの読み取り専用化 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/closed-projects-readonly.md`）の流れ 1〜8 を、動くアプリにする。
**進め方:** 規則（`src/core/schema.js`）→ 編集の関数の拒否（`src/ui/edit.js`・`src/core/sessions.js`）→ inbox・CLI・取り込み → 一覧からの除外（`src/core/`）→ 表示の既定（隠す・ボタン・通知）→ 画面の読み取り専用 → docs、の順に、純関数をテストから作ってから画面に結ぶ。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。
**SPEC:** `docs/spec/closed-projects-readonly.md`（「SPEC 流れ N」は、その章の番号）。行番号は着手時点の目安で、ずれたら関数名で探す。
**ブランチ:** `feat/gantt-project-improvements`（作成済み。SPEC のコミットがある。このブランチの続きに積む）。

## 全体の制約（SPEC から、そのまま）

- 「閉じた」は、プロジェクトの状態が「完了」か「中止」のものだけ。プロジェクトなし（`projectId` が null）と、存在しない `projectId` を指すタスクは、閉じていない扱い。
- 拒否は、変更を加えずに、理由を出す。`edit.js` の関数は `Error` を投げる。`src/core/sessions.js` の関数は、既存の作りのまま `{ data, error: 理由 }` を返す（`data` は変えない）。画面はトースト、一括操作は既存の `skipped`（「除いたもの」）、inbox・CLI は既存の失敗の出し方、保存の競合の再適用は既存の「他の更新と重なったため、直前の操作は反映されませんでした」。
- 拒否の理由の文言（完了のとき）: `完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます`。中止のときは「完了」を「中止」にする。
- `validate`（`core/schema.js`）は、閉じたプロジェクトのタスクを新しく拒否しない。読み込み・保存・定例の自動生成で、閉じたプロジェクトのタスクに触れても、例外にしない。
- `plugins/project-lens/src/` を変えたら、`npm run build` を実行し、`assets/project-lens.html` をコミットする。古いと `npm test` が失敗する。
- データ形式の正本は `plugins/project-lens/data/sample.json` と `src/core/schema.js`。`docs/development/` には書かない。データ形式は変えない（保存するファイルの形は同じ）。
- 色は `src/ui/theme.css` の変数。足すときは、ライト（`:root`）・ダーク（`@media (prefers-color-scheme: dark)` の `:root:not([data-theme="light"])` と `:root[data-theme="dark"]`）の 3 か所すべてに足す。
- 設定（表示の好み）は、ブラウザの `localStorage`（`project-lens.prefs`、`src/ui/prefs.js`）。`hideDone` の保存名は変えない（表示名だけ変える）。新しい設定は `showClosed`（既定 `false` = 隠す）。
- ブランチ上のコミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。push はしない。PR の本文に、直した `docs/development/` のファイル名と節の名前を書く（PR を作るとき）。
- 編集した `docs` と `git commit` は、別のシェルコマンドで実行する（フックの都合）。

## レビューで見る点（SPEC が暗に求めるが、どのタスクのテストにも書きにくい入力）

1. 閉じたプロジェクトに属さないタスク（`projectId` が null・存在しない `projectId`）は、どの編集も通る（タスク 1・2）。
2. 同じ編集が、保存の競合の再適用で再実行されても、閉じたプロジェクトのタスクは変わらない（タスク 2。編集の関数が data だけから判定する）。
3. 状態を戻した（完了 → 進行中）直後の同じプロジェクトのタスクは、また編集できる。戻す操作自体（`updateProject` の `status` だけのパッチ）は、閉じていても通る（タスク 2）。
4. 定例タスクを持つ閉じたプロジェクトで、編集の関数が次回を作らない・例外にしない（タスク 2）。
5. すべてのプロジェクトが閉じているとき、リストもガントも例外にならず、案内が出る（タスク 5）。
6. 選択中のプロジェクトが閉じたとき（選択中にそのプロジェクトを完了にした）、選択は保たれ、読み取り専用で表示される（タスク 5・6）。

---

### Task 1: 規則（「閉じた」の判定と拒否の理由）　SPEC 流れ 1

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`isClosed` の隣）
- Test: `tests/schema.test.js`

**Interfaces:**
- Produces（後のタスクが使う）:
  - `isProjectClosed(project: {status: string} | null | undefined): boolean` — `status` が `"完了"` か `"中止"`。null・undefined は false。
  - `isTaskLocked(data, task): boolean` — `task.projectId` が null なら false。`data.projects` に見つからなければ false。見つかれば `isProjectClosed`。
  - `lockReason(data, task): string | null` — 閉じていなければ null。閉じていれば、全体の制約の文言（完了・中止で切り替える）。
  - `lockReasonOfProject(project): string | null` — プロジェクト自体の項目の編集用。文言は「完了したプロジェクトは編集できません。状態を戻すと編集できます」（中止のときは「中止したプロジェクト」）。

- [ ] **Step 1: 失敗するテストを書く**（`schema.test.js`）: `isProjectClosed` が 5 つの状態で `完了`・`中止` だけ true、null・undefined で false。`isTaskLocked` が、完了のプロジェクトのタスクで true、進行中で false、`projectId: null` で false、存在しない `projectId` で false。`lockReason` が、完了で「完了したプロジェクトのタスクは編集できません。状態を戻すと編集できます」、中止で「中止したプロジェクトのタスクは編集できません。状態を戻すと編集できます」、開いていて null。`lockReasonOfProject` も同様。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/schema.test.js`
- [ ] **Step 3: 実装**（上の 4 関数を `schema.js` に `export`。`isClosed(t)`（タスクの Done・Cancelled）とは別物と、コメントで書く）
- [ ] **Step 4: テストが通る** `node --test tests/schema.test.js` と `npm test`
- [ ] **Step 5: コミット** `feat: 完了・中止したプロジェクトを判定する規則を足す`

---

### Task 2: 編集の関数の拒否（タスク・枠・プロジェクト自体）　SPEC 流れ 3

**Files:**
- Modify: `plugins/project-lens/src/ui/edit.js`、`plugins/project-lens/src/core/sessions.js`
- Test: `tests/edit.test.js`、`tests/sessions.test.js`

**Interfaces:**
- Consumes: Task 1 の `isTaskLocked`・`lockReason`・`lockReasonOfProject`。
- Produces: 編集の関数が、閉じたプロジェクトのタスク・枠・プロジェクト自体に対して `Error`（メッセージは `lockReason` / `lockReasonOfProject`）を投げ、データを変えない。画面・inbox・CLI・WBS・再適用のすべてが、この関数を通る。

対象の関数（`edit.js`。着手時に `grep -n "^export function" src/ui/edit.js` で、漏れがないか確かめる）:
- タスクを探して直す共通の入口 `mapTask`（`updateTask`・チェックリスト・`markChased`・`moveTaskDates`・`addPredecessor` などが通る）に、判定を足す。
- `mapTask` を通らない関数に、個別に足す: `addTask`・`addTaskQuick`・`addTaskFull`（追加先が閉じていれば拒否）、`moveToProject`（元・先のどちらが閉じていても拒否）、`moveTask`・`moveSection`（対象のタスク・プロジェクトが閉じていれば拒否）、`deleteTask`、`spawnNextRepeat`（閉じていれば、何も作らず `data` を返す。例外にしない）、`recordSlotActual`・`completeToday`・`completeTask`（閉じていれば拒否。`clearActual` は枠側）。
- `bulkUpdate` は、1 件ずつの処理が拒否されると、既存の仕組みで `skipped` に理由つきで載る。`confirmSlotsAsPlanned` は、閉じたプロジェクトのタスクの枠を、既存の `isClosed` の例と同じ形で飛ばす。
- プロジェクト自体: `updateProject` は、パッチのキーが `status` だけなら、閉じていても通す。それ以外のキーが 1 つでも含まれ、プロジェクトが閉じていれば拒否。`addMilestone`・`updateMilestone`・`deleteMilestone`・`moveMilestone`・`moveProjectDates`・`deleteProject` は、閉じていれば拒否。
- 枠（`sessions.js`）: 枠の持ち主のタスクが閉じていれば、`{ data, error: lockReason(...) }` を返す（既存の `error` の作り。`addSession`・`addActual`・`setActual`・`clearActual`・`moveSession`・`resizeSession`・`retimeSession`・`removeSession` のそれぞれの入口で、持ち主を引いて判定する。`withOwner`・`mapSessions` は、`error` を返せないので、判定を各関数の先頭に置く）。画面側（`app.js`）は、既存の `if (r.error) throw new Error(r.error)` で、トーストに出る。

- [ ] **Step 1: 失敗するテストを書く**（`edit.test.js`・`sessions.test.js`）: 完了のプロジェクトと、進行中のプロジェクト、プロジェクトなしの 3 つのタスクを持つデータを用意し、上の対象の関数ごとに、(a) 完了のタスクは `lockReason` と同じメッセージで投げ、元の `data` が変わらない、(b) 進行中・プロジェクトなしは通る、を確かめる。追加に加えて `moveToProject` の「完了 → なし」「なし → 完了」「完了 → 進行中」「進行中 → 完了」の 4 方向。`updateProject` は、`{status: "進行中"}` が完了のプロジェクトでも通り、`{name: "x"}` と `{status: "進行中", name: "x"}` が拒否される。`bulkUpdate` は、完了のタスクが `skipped` に理由つきで載り、残りは続く。`spawnNextRepeat` は、完了のプロジェクトで何も増やさない。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/edit.test.js tests/sessions.test.js`
- [ ] **Step 3: 実装**（上の対象に、判定を足す。メッセージは Task 1 の関数から取る。重複する検査は、`edit.js` の中の小さな共通関数 1 つに寄せる）
- [ ] **Step 4: テストが通る** `node --test` の 2 ファイルと、`npm test`（既存のテストが、閉じたプロジェクトの編集を前提にして落ちたら、そのテストのデータを「進行中」に直す。意味が変わるテストは、直した理由を報告に書く）
- [ ] **Step 5: ビルドとコミット** `npm run build` を実行し、`feat: 完了・中止したプロジェクトのタスクと項目の編集を拒否する`

---

### Task 3: inbox・CLI・WBS の取り込み　SPEC 流れ 6

**Files:**
- Modify: `plugins/project-lens/src/ui/inboxops.js`（`simulate`・`simulateProject`）、`plugins/project-lens/src/import/wbs.js`（`planWbsImport`）、`plugins/project-lens/agents/inbox.md`、`plugins/project-lens/agents/intake.md`
- Test: `tests/inboxops.test.js`、`tests/wbs.test.js`（実際のファイル名は `ls plugins/project-lens/tests` で確かめる）

**Interfaces:**
- Consumes: Task 1 の `isTaskLocked`・`isProjectClosed`、Task 2 の拒否（編集の関数が通る経路は、すでに拒否される）。
- Produces: inbox の依頼（`addTask`・`moveDue`・`setProject`）が、閉じたプロジェクトを指すと、既存の「完了しているので〜」と同じ書き方の理由（「プロジェクト X は完了しているので〜できません」）で `Error`。WBS は、取り込み先が閉じていれば、`planWbsImport` が計画を作る前に、理由つきで `Error`（再開すれば通る旨を添える）。

- [ ] **Step 1: 失敗するテストを書く**: `simulate` が、閉じたプロジェクトへの `addTask`・閉じたプロジェクトのタスクの `moveDue`・閉じたプロジェクトへの `setProject`・閉じたプロジェクトから出す `setProject` で、それぞれ理由つきで投げる。進行中は通る。`planWbsImport` が、閉じたプロジェクトへの取り込みで、全体を止めて投げる。承認時（`applyProposal`）に閉じていた場合も、既存の失敗の扱いになる。CLI の直接のコマンドは、編集の関数を通るため、`tools/` の終了コード 1・標準エラーを、テストか手順で確かめる（`grep -n "saveData\|process.exit" plugins/project-lens/tools/*.js`）。
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装**（`inboxops.js` の既存の「完了しているので」の分岐の隣に、1 行ずつ足す。手順書（`agents/inbox.md`・`agents/intake.md`）に、この拒否と「状態を戻すと編集できる」の案内を、1〜2 行足す）
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: ビルドとコミット** `feat: inbox・CLI・取り込みで、完了・中止したプロジェクトの変更を断る`

---

### Task 4: 一覧・集計から外す（今日・週の候補・催促・優先順位・期限超過・稼働）　SPEC 流れ 5

**Files:**
- Modify: `plugins/project-lens/src/core/week.js`（`todayTasks`・`weekTasks`・`rangeTasks`・`chaseTasks`）、`plugins/project-lens/src/core/schedule.js`（`rankTasks`）、`plugins/project-lens/src/core/metrics.js`（期限超過の判定）、`plugins/project-lens/src/ui/views/schedule.js`（週表示の「期限の行」）、`plugins/project-lens/src/ui/views/todo.js`・`workload.js`（必要なら）
- Test: `tests/week.test.js`、`schedule.test.js`、`metrics.test.js`、`views.test.js`

**Interfaces:**
- Consumes: Task 1 の `isTaskLocked(data, task)`。
- Produces:
  - `todayTasks(data, today)`・`weekTasks(data, range, today)`（`rangeTasks` の薄いラッパー）・`chaseTasks(data, today)`・`rankTasks(data, today)` が、閉じたプロジェクトのタスクを返さない。
  - `rangeTasks(data, range, today)` は、稼働の画面も使うので、行は残し、閉じたプロジェクトのタスクの `planned`（期間内の予定の枠の分）を `0` にする。`actual` と進捗は、今のまま。`weekTasks` は、閉じたプロジェクトの行を返さない（`rangeTasks` の結果から、行を除く）。
  - ガント・リストの行の期限超過の印と、プロジェクトの「期限超過 N 件」の札（`taskFlags`・`projectFlags` など、`grep -n "期限超過" src/ui/views/*.js src/core/metrics.js` で入口を確かめる）は、閉じたプロジェクトで出さない。
  - スケジュールの週表示の「期限の行」（`dueByDay` など）は、閉じたプロジェクトのタスクを出さない。

- [ ] **Step 1: 失敗するテストを書く**: 完了のプロジェクトのタスクが、(a) 今日の枠を持っても `todayTasks` に出ない、(b) `weekTasks` に出ない、(c) 回答予定日を過ぎた Waiting でも `chaseTasks` に出ない、(d) `rankTasks` に出ない、(e) `rangeTasks` では行が残り `planned` が 0、`actual` は元のまま、(f) 期限超過の印・札のデータが出ない、(g) 週の「期限の行」に出ない。中止も同じ。進行中・プロジェクトなしは今までどおり。
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装**（`isTaskLocked` を、各関数の入口の絞り込みで使う。判定を各所に散らさず、候補になるタスクを返す箇所に寄せる）
- [ ] **Step 4: テストが通る** `npm test`（稼働の既存のテストが、閉じたプロジェクトの `planned` を前提にして落ちたら、進行中に直す）
- [ ] **Step 5: ビルドとコミット** `feat: 完了・中止したプロジェクトを、今日・週の候補・催促・優先順位・期限超過・稼働の予定から外す`

---

### Task 5: 既定で隠す・ボタン・完了直後の通知　SPEC 流れ 2

**Files:**
- Modify: `plugins/project-lens/src/ui/prefs.js`、`plugins/project-lens/src/ui/app.js`（`hideDone` の読み書き・`data-pf=status` と `pcok` の処理・描き直し）、`plugins/project-lens/src/ui/views/project.js`（`renderProjects` の `ids`・案内）、`plugins/project-lens/src/ui/views/gantt.js`（`tools`・`isClosedProject` の使い方）
- Test: `tests/prefs.test.js`、`app-source.test.js`、`views.test.js`

**Interfaces:**
- Consumes: Task 1 の `isProjectClosed`。
- Produces:
  - `DEFAULT_PREFS` に `showClosed: false` を足す（`loadPrefs` は、DEFAULT_PREFS のキーの真偽値だけを採用する既存の仕組みのまま。旧い保存値は影響しない）。
  - `renderProjects`（`project.js`）は、`filter === "all"` のとき、`showClosed` が false なら、閉じたプロジェクトを `ids` に入れない。`filter` が 1 つのプロジェクトのとき（閉じていても）は、そのプロジェクトを出す。全部が隠れたとき、ガント・リストの両方で、案内「完了・中止したプロジェクトを隠しています。『完了・中止を表示』を押すと、また出ます。」を出す。
  - ガント・リストの両方に、「完了・中止を表示」のボタン（`data-showclosed`、`aria-pressed`）を置く。押すと `S.prefs.showClosed` を反転して保存する（既存の `data-hidedone` の処理を参考にする）。
  - ガントの旧「完了を隠す」ボタンは、表示を「完了・中止したタスクを隠す」に変え、隠す対象を `Done` に加えて `Cancelled` にする（`gantt.js` の `shown`）。旧い「複数表示のときプロジェクトも隠す」働き（`hideDone && all.length > 1` の `isClosedProject` の分岐）は、`showClosed` の規則に置き換えて消す。`isClosedProject` が使われなくなれば消す。隠れた行があるプロジェクトの見出し ⠿ を出さない規則は、Cancelled の行にも広げる。
  - プロジェクトを完了・中止にしたとき（`pcok` の「完了にする」「中止にする」と、見出しの状態の選択 `data-pf=status`）、「すべて」から消える。そのとき、通知（トースト）を 1 回出す: `「X」を完了にしました。見るには「完了・中止を表示」を押すか、プロジェクトの選択で X を選んでください`（中止は「中止にしました」）。選択中のプロジェクトを閉じたときは、通知は出すが、表示は消えない。

- [ ] **Step 1: 失敗するテストを書く**: `prefs.test.js` で `showClosed` の既定が false。`views.test.js` で、(a) `showClosed:false` の「すべて」に、閉じたプロジェクトが出ない、(b) `showClosed:true` で出る、(c) 閉じたプロジェクトを `filter` で選ぶと、`showClosed:false` でも出る、(d) 全部が閉じていると案内が出る（ガント・リスト両方）、(e) ガントの「完了・中止したタスクを隠す」が、Done と Cancelled の行を隠し、隠れた行があるプロジェクトの ⠿ を出さない、(f) 全タスクが Done でも、状態が進行中のプロジェクトは、隠れない。`app-source.test.js` で、`data-showclosed` の処理と、通知の文言（完了・中止）が、ソースに入っている。`donecheck.test.js` で、プロジェクトの状態を「完了」から進行中へ戻す変更（タスクは変わらない）では、`projectCloseAsks` が空（確認が出ない）。
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装**（上のとおり。`hideDone` の保存名は変えない。表示名だけ変える）
- [ ] **Step 4: テストが通る** `npm test`、`grep -rn "完了を隠す" plugins/project-lens/src` が 0 件
- [ ] **Step 5: ビルドとコミット** `feat: 完了・中止したプロジェクトを「すべて」から外し、表示のボタンと通知を足す`

---

### Task 6: 画面を読み取り専用にする（リスト・ガント・窓・編集欄）　SPEC 流れ 4

**Files:**
- Modify: `plugins/project-lens/src/ui/views/project.js`、`gantt.js`、`taskpop.js`、`checklist.js`、`plugins/project-lens/src/ui/app.js`（バーのドラッグ・つまみの開始）、`plugins/project-lens/src/ui/theme.css`
- Test: `tests/views.test.js`、`app-source.test.js`

**Interfaces:**
- Consumes: Task 1 の `isTaskLocked`・`isProjectClosed`・`lockReason`・`lockReasonOfProject`。
- Produces: 閉じたプロジェクトのタスクの行・窓・展開行・スケジュールの編集欄で、入力欄・選択・チェック・ボタンが `disabled`（`title` に理由）。バーは、ドラッグ・つまみを始めない（`gdrag` クラスと `data-gt` の開始を付けない）。並べ替えの取っ手（⠿）・削除の ×・「＋」・「＋ マイルストーン」は出さない。窓（バー・タスク名のクリック）は開けるが、読み取り専用。プロジェクト見出し（ガント・リスト）に、常時の説明（`lockReasonOfProject`）を、見出しの状態の選択の近くに出す。プロジェクト自体の項目（名前・開始・期限・マイルストーン・◆・全体バー・削除）も、`disabled`・ドラッグなし・取っ手なし。見出しの状態の選択だけ、有効のまま。共通の部品（`taskFieldHtml`・`startInputHtml`・`predEditHtml`・`statusCellHtml`・`checklistEditorHtml`・`checkCell`・リストの `rowOf`・ガントの `rowHtml`・見出し・`msRow`）に、`locked` の判定を渡し、各部品の入口 1 か所で `disabled` を付ける。

- [ ] **Step 1: 失敗するテストを書く**: 閉じたプロジェクトの行の HTML で、入力欄・選択・チェック・ボタンのすべてが `disabled` を持つ（`data-f` の要素を全部数える）、ガントのバーに `gdrag`・つまみが付かない、⠿・×・「＋」が出ない、見出しに説明の文が出る、状態の選択だけ `disabled` がない。進行中のプロジェクトでは、今まで通り（`disabled` なし）。窓（`renderTaskPop`）が、閉じたタスクで入力欄を `disabled` にする。
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装**（共通の部品に `locked` を渡す形にする。個別の画面で `disabled` を足さず、共通の入口に寄せる）
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: ビルドとコミット** `feat: 完了・中止したプロジェクトを、リスト・ガント・窓で読み取り専用にする`

---

### Task 7: スケジュール・ボード・追加の入口・開いている入力欄　SPEC 流れ 3・4・5・7

**Files:**
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（枠のブロック）、`todo.js`、`board.js`、`plugins/project-lens/src/ui/app.js`（`urgentInput` の選択肢・`render` の冒頭・枠のドラッグ・リサイズの開始）、`plugins/project-lens/src/ui/views/taskpop.js`（追加・付け替えの選択肢）、`plugins/project-lens/src/ui/theme.css`
- Test: `tests/views.test.js`、`app-source.test.js`

**Interfaces:**
- Consumes: Task 1・Task 6 の判定。
- Produces:
  - カレンダーの枠: 閉じたプロジェクトのタスクの枠は、Done・Cancelled のタスクの枠と同じ薄さで出し、ドラッグ（`data-dragsess`）・リサイズ（`data-rz`）・選択して開く編集欄を、開始しない。
  - ボード（`board.js`）: 閉じたプロジェクトのタスクを出さない。
  - ヘッダー「＋ 追加」（`urgentInput`）と、タスクの付け替え（リストの行・窓・編集欄・一括操作の「プロジェクト」）の選択肢に、閉じたプロジェクトを出さない。選択中のプロジェクトが閉じているとき、ヘッダー「＋ 追加」のプロジェクトの既定は「プロジェクトなし」にする。現在のプロジェクトが閉じているタスクの付け替え欄は、選択肢が現在の値だけになる（`disabled` のまま）。
  - 開いている入力欄の掃除: `render()` の冒頭（既存の「タスクが消えたら閉じる」の並び、`app.js` の 99〜113 行付近）に、閉じたプロジェクトのタスクに紐づく一時状態（`S.tdOpen`・`S.tdPlan`・`S.tdChase`・`S.taskEdit`・`S.selSess`・`S.actDraft`・`S.rtOpen`・`S.tpop`・`S.pendingDone`・`S.actAsk` など。`grep -n "S\.\(tdOpen\|tdPlan\|tdChase\|taskEdit\|selSess\|actDraft\|rtOpen\|tpop\|pendingDone\|actAsk\)" src/ui/app.js` で入口を確かめる）を、まとめて閉じる処理を足す。`dropStaleAsk` と同じ並びに置く。

- [ ] **Step 1: 失敗するテストを書く**: 閉じたプロジェクトのタスクの枠が、ドラッグ・リサイズの属性を持たず、薄いクラスを持つ。ボードの列に、閉じたプロジェクトのカードがない。`urgentInput` の選択肢に、閉じたプロジェクトがない（現在選択中が閉じているとき、既定が「プロジェクトなし」）。付け替えの選択肢に、閉じたプロジェクトがない。`app-source.test.js` で、`render()` が、閉じたプロジェクトのタスクに紐づく一時状態を閉じる処理を持つ。
- [ ] **Step 2: 失敗を確かめる**
- [ ] **Step 3: 実装**
- [ ] **Step 4: テストが通る** `npm test`
- [ ] **Step 5: ビルドとコミット** `feat: 完了・中止したプロジェクトの枠・ボード・追加の入口を、読み取り専用にする`

---

### Task 8: docs と完了条件

**Files:**
- Modify: `docs/development/ui-gantt-list.md`・`ui-today-todo.md`・`inbox.md`・`intake.md`・`calculation.md`・`design-decisions.md`、`docs/guide.md`、`docs/README.md`、`docs/plans/closed-projects-readonly.md`（状態を完了に）
- Move: 完了したら、計画を `docs/plans/archive/closed-projects-readonly.md` へ（`docs/README.md` の実装計画の表の行を、足してから消す）

- [ ] **Step 1: docs を実装に合わせて直す**: `docs/development/ui-gantt-list.md`（完了を隠す → 完了・中止したタスクを隠す・「完了・中止を表示」・閉じたプロジェクトの規則・プロジェクト見出しの説明と状態の選択・読み取り専用の見え方・⠿ の規則）、`ui-today-todo.md`（今日のタスク・今週の候補・催促・右の列・週の期限の行・ボード・枠の薄い表示）、`inbox.md`・`intake.md`（拒否）、`calculation.md`（プロジェクトの状態・稼働の「予定」列・期限超過の印）、`design-decisions.md`（設計判断 1 項目: 閉じたプロジェクトを編集の関数の中で拒否する理由と、見送った案: 画面の描画側だけで防ぐ案・「完了を隠す」を 1 つに統合する案・稼働を変えない案など）。`docs/guide.md` の利用者向けの文言（隠す・表示のボタン・編集できない理由・戻し方）。`docs/spec/gantt-project-improvements.md` の「完了を隠す」の記述は、経緯の記録として残す。
- [ ] **Step 2: grep で確かめる** `grep -rn "完了を隠す" docs/development docs/guide.md` と `grep -rn "全タスクが Done のプロジェクトも隠す" docs/development docs/guide.md` が 0 件。`docs/development.md` と `docs/development/` のバッククォートで囲んだ識別子（`isProjectClosed`・`isTaskLocked`・`lockReason`・`showClosed`・`data-showclosed` など）が、コードに実在する。
- [ ] **Step 3: 全体を確かめる** `npm run build` のあと `npm test` がすべて通る。サンプルデータ（`D:\Obsidian\local-repo\project-lens-sample\` のコピー）に、完了・中止のプロジェクトを足し、ブラウザで、隠れる・読み取り専用・通知・枠の薄い表示・稼働の「予定」が 0 を、確かめる（確かめられなかった項目は、「未確認」と報告に書く）。
- [ ] **Step 4: 計画を完了にして移す**（`状態: 完了` に直し、`git mv`。`docs/README.md` の表から、行を消す）
- [ ] **Step 5: コミット** `docs: 完了・中止したプロジェクトの読み取り専用化の実装に合わせて docs を直す`（PR の本文に書く「`docs/development/` の直したファイル名と節の名前」を、報告に書く）

---

## 計画の注記（SPEC との対応の判断）

- SPEC の受入条件 8 の「一括操作で複数のプロジェクトが同時に閉じたときは、通知は 1 回にまとめる」は、完了・中止の確認が 1 つずつ順に出る既存の作りでは、同時には閉じない。そのため、閉じるたびに通知を 1 回出す（タスク 5）。
- SPEC の流れ 7 の一時状態の掃除は、保存時の拒否で止まるため、取りこぼしても、データは守られる。
