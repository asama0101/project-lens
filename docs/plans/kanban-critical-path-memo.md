状態: 進行中

# かんばん・クリティカルパス・開始日の候補・プロジェクトのメモ 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 開始日を「実施したい日」として「この週のタスク候補」に載せ、タブ「かんばん」・クリティカルパスの窓・プロジェクトのメモ・「使い方」の窓を足す。

**Architecture:** 計算は `plugins/project-lens/src/core/` の純関数（`week.js` の拡張、新規 `kanban.js`・`critical.js`）に置き、`node:test` で検査する。画面は `src/ui/views/` の HTML 文字列を返す関数と、`app.js` のイベント処理で作る。新しい窓は、`#addpop` と同じ作りの `<dialog>` を足す。

**Tech Stack:** Node.js 24・ES モジュール（`npm run build` で 1 つの HTML にまとめる）・`node:test`・Playwright（`scripts/smoke.mjs` のみ）。

**Spec:** `docs/spec/kanban-critical-path-memo.md`（Task 9 で `docs/grill-spec/specs/2026-12-12-task-done-criteria-kanban-design.md` から移す。移すまでは元のパスを読む）。

**Branch:** `feat/kanban-critical-path-memo`（作成済み。実装は `superpowers:using-git-worktrees` で作業用の木を作ってもよい）。

## Global Constraints

- Windows 専用。Node.js 24 以上。
- `src/` を変えたら `npm run build` を実行し、`assets/project-lens.html` をコミットする（古いと `npm test` が失敗する）。
- 新しい `src/` のファイルは、`plugins/project-lens/tools/build.js` の `MODULES` に、依存の順で登録する。使えない記法: 副作用だけの `import`・`export { ... }`・`export default`・`import * as`・`import { a as b }`。
- データの形が変わるのは、プロジェクトの任意の `memo`（文字列）だけ。それ以外のデータの形は変えない。
- 優先順位の点数（`core/schedule.js` の `rankTasks`）と、稼働（`core/workload.js`・`views/workload.js`）の集計は変えない。
- 画面の文言は日本語。コミットメッセージは `feat: ...` / `fix: ...` / `docs: ...`（日本語）で、末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。
- `docs/development/` と `docs/guide.md` は、変えた機能と同じ作業の中で直す。節の事実（名前・数）を変えたら `grep -rn "<旧名>" docs/` が 0 件になるまで終えない。動作確認をしていないことは「未確認」と書く。
- `docs/grill-spec/`・`docs/superpowers/` に文書を残さない（コミットで拒否される）。

## Review Focus

- 開始日が `null` のタスクは、どの週にも「今週に開始」に出ない。→ Task 1
- `memo` を持たない既存のプロジェクトで、メモの窓が空で開き、ボタンに印が出ない。→ Task 3
- 完了日（`doneAt`）が `null` の Done は、かんばんの Done に出ない。→ Task 4
- 前のタスクでつながるタスクがないプロジェクトで、クリティカルパスの窓が壊れず、案内の文が出る。→ Task 6・7
- Done・Waiting の確認の窓を閉じずに別のタブへ移ったとき、確認の状態が残らない。→ Task 5

---

### Task 1: 「今週に開始」の組（週の候補）

**Files:**
- Modify: `plugins/project-lens/src/core/week.js`（`ORDER`:17・`weekTasks`:25・`rangeTasks`:28-57・`GROUP_LABEL`:137・`candidateGroups`:143）
- Modify: `plugins/project-lens/src/ui/views/todo.js:316`（`whyOf`）
- Test: `tests/week.test.js`・`tests/day-layout.test.js`・`tests/views.test.js`

**Interfaces:**
- Produces: `rangeTasks(data, range, today, { withStart = false } = {})`。`withStart` が真のときだけ、行に `group: "start"` を返しうる。行に `start: "in" | "past" | null` を足す（`"in"`＝開始日が期間の中、`"past"`＝開始日が今日より前で To Do）。`weekTasks` は `withStart: true` で呼ぶ。`candidateGroups` の組の並びは `["overdue", "due", "start", "scheduled"]`、`start` の見出しは「今週に開始」。

- [ ] **Step 1: 失敗するテストを書く（`tests/week.test.js`。既存の `task`・`mk`・`WS="2026-11-23"`・`TODAY="2026-11-25"`・`groupOf`・`rowOf` を使う）**
  - `開始日が週の中にある未完了は start の組（start は "in"）`: `task("A",{start:"2026-11-27",due:"2026-12-20"})` → `groupOf(d,"A") === "start"`、`rowOf(d,"A").start === "in"`。
  - `開始日が今日より前の To Do は start の組（"past"）。In Progress と Waiting は出ない`: `task("B",{start:"2026-11-10",due:"2026-12-20"})` は `"start"`・`"past"`。同じ条件の `status:"In Progress"`・`"Waiting"` は `rowOf` が `undefined`。
  - `(b) は今日を含む週と先の週だけ。過去の週には出ない`: `task("C",{start:"2026-11-02",due:"2026-12-20"})` が、`weekTasks(d,"2026-12-07",TODAY)` では `"start"`、`weekTasks(d,"2026-11-09",TODAY)` では出ない。
  - `ほかの組が優先`: 開始日が今週のタスクが、期限超過なら `"overdue"`、週に予定の枠があれば `"scheduled"`、期限が週の中なら `"due"`。Done は `"start"` にならない。
  - `開始日が null・進行中でないプロジェクト・Cancelled は出ない`: 3 つとも `rowOf` が `undefined`（保留のプロジェクトは `mk(tasks,{projects:[{id:"P1",status:"保留"}]})`）。
  - `rangeTasks は withStart なしでは start の組を返さない`: `rangeTasks(d,{start:WS,end:"2026-11-29"},TODAY)` に、`task("A",…)` の行がない。
- [ ] **Step 2: `tests/day-layout.test.js` に `candidateGroups` のテストを足す**: 行 `{task:{id},group}` を `overdue`・`due`・`start`・`scheduled` で渡すと、`g.map(x=>x.label)` が `["期限超過","今週の期限","今週に開始","今週に予定あり"]`。
- [ ] **Step 3: `tests/views.test.js` に足す**: サンプルの `AA-0004` を `status:"To Do"`・`start:"2026-10-22"` にして `renderSideFull(d, TODAY, { week:"2026-10-19", day:"2026-10-20" })` を呼ぶと、HTML に「今週に開始」と「開始 10/22」が含まれる。`start:"2026-10-01"`（過去）なら「開始日を過ぎています」が含まれる。
- [ ] **Step 4: `npm test -- tests/week.test.js tests/day-layout.test.js tests/views.test.js` で、足したテストが失敗することを確かめる。**
- [ ] **Step 5: `week.js` を実装する。** `ORDER = ["overdue","scheduled","due","start","done"]`。`rangeTasks` の組の判定は、`due` の次に、`withStart && task.start && task.start <= range.end` かつ「`inRange(task.start)`（`start:"in"`）、または `task.start < today && task.status === "To Do" && range.end >= today`（`start:"past"`）」のとき `group = "start"`。行には `start` を `"in"`/`"past"`/`null` で持たせる。`weekTasks` は `rangeTasks(…, today, { withStart: true })`。`GROUP_LABEL.start = "今週に開始"`、`candidateGroups` の配列を `["overdue","due","start","scheduled"]` にする。
- [ ] **Step 6: `todo.js` の `whyOf`（316 行）に、`r.group === "start"` のとき先頭へ足す理由を実装する**: `r.start === "in"` なら `` `開始 ${fmtMD(r.task.start)}` ``（`fmtMD` は `ui/common.js` の既存）、`"past"` なら `"開始日を過ぎています"`。
- [ ] **Step 7: Step 4 のコマンドで、すべて通ることを確かめる。**
- [ ] **Step 8: 文書を直す**: `docs/development/ui-today-todo.md` の「この週のタスク候補（`weekTasks`）」の節（組の一覧・日表示の並び・理由）と `docs/development/calculation.md:24`（開始日は優先順位の点数に使わないままで、候補の組には使う）。
- [ ] **Step 9: コミット**: `git add` で上のファイルを足し、`git commit -m "feat: 開始日を「実施したい日」として、この週のタスク候補に「今週に開始」の組を足す"`。

### Task 2: プロジェクトの `memo`（データと編集関数）

**Files:**
- Modify: `plugins/project-lens/src/core/schema.js`（`validate` のプロジェクトの検査:140-149）
- Modify: `plugins/project-lens/src/ui/edit.js`（`updateProject`:194-214）
- Modify: `plugins/project-lens/data/sample.json`（プロジェクト `AB` に `"memo"` を足す）
- Test: `tests/schema.test.js`・`tests/edit.test.js`・`tests/split.test.js`

**Interfaces:**
- Produces: プロジェクトの任意の `memo: string`。`updateProject(data, projectId, patch)` の `patch` が `memo` を受ける。キーが `status` と `memo` だけのパッチは、完了したプロジェクトにも通す。

- [ ] **Step 1: 失敗するテストを書く**
  - `schema.test.js`（`load`・`v` を使う）: `proj.memo = 5` のとき `hit(v(d).errors, "メモ")`。`memo` がない・空文字・文字列なら errors に含まれない。
  - `edit.test.js`（`load`・`proj`・`updateProject`・`ok`）: `updateProject(d,"AB",{memo:"連絡先: 〇〇"})` で `proj(p,"AB").memo === "連絡先: 〇〇"`。`{memo:null}` は `""`。完了したプロジェクト（`AB` の `status` を `"完了"` にしたもの）でも `{memo:"x"}` と `{memo:"x", status:"進行中"}` は通り、`{memo:"x", name:"y"}` は `assert.throws`。
  - `split.test.js`: `splitData` → `mergeData` の往復で、`memo` を持つプロジェクトの `memo` が残り、共有ファイル（`data.json` 側）にあって個人ファイルにない。
- [ ] **Step 2: `npm test -- tests/schema.test.js tests/edit.test.js tests/split.test.js` で失敗を確かめる。**
- [ ] **Step 3: `validate` に、`p.memo != null && typeof p.memo !== "string"` のとき ``err(`プロジェクト ${p.id}: メモ (memo) は文字列にしてください`)`` を足す。**
- [ ] **Step 4: `updateProject` に、`"memo" in patch` のとき `n.memo = String(patch.memo ?? "")` を足す。`mapProject` の `guard`（213 行）は、`Object.keys(patch)` が空でなく、すべて `"status"` か `"memo"` のとき `false`（`statusOnly` を置き換える）。`split.js` が `memo` を落とすなら通す（落とさなければ変更なし）。**
- [ ] **Step 5: `sample.json` の `AB` に `"memo": "回線は通信事業者の工事日程に合わせる"` を足す。`npm test` 全体で、既存のテストが壊れていないことを確かめる（壊れたら、サンプルの形を比べているテストだけ直す）。**
- [ ] **Step 6: 文書を直す**: `docs/development/ui-gantt-list.md` の `updateProject` の記述（142 行付近）に、完了したプロジェクトでも `memo` だけは直せることを足す。
- [ ] **Step 7: コミット**: `feat: プロジェクトにメモ（memo）を足す（完了したプロジェクトでも編集できる）`。

### Task 3: プロジェクトのメモの窓

**Files:**
- Create: `plugins/project-lens/src/ui/views/memopop.js`
- Modify: `plugins/project-lens/src/ui/index.html:27`（`<dialog id="memopop" aria-labelledby="memopop-title"></dialog>` を `addpop` の次へ）
- Modify: `plugins/project-lens/tools/build.js`（`MODULES` に `"src/ui/views/memopop.js"` を `"src/ui/views/gantt.js"` の前へ）
- Modify: `src/ui/views/gantt.js:160-162`（`.proj-meta` の `foldBtn` の前）・`src/ui/views/project.js:114-116`（`.prow` の `foldBtn` の前）
- Modify: `src/ui/app.js`（`addpop` の処理:584-605 を手本に）
- Test: `tests/views.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Produces: `memoBtnHtml(p) -> string`（`<button class="btn memo-btn" data-memoopen="<id>" ...>メモ</button>`。`p.memo` が空でなければ、文字列の終わりに `●` を足し、`aria-label` に「メモあり」を含める）。`memoDialogHtml(p) -> string`（見出しにプロジェクト名、`<textarea data-memotext rows="10">`、`data-memosave` と `data-memocancel` のボタン。値は `esc`）。`app.js` の `openMemoPop(pid)`・`closeMemoPop()`。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js`: `renderGantt(d, ["AA"], TODAY, {window:"m6"})` と `renderProjects(...)`（リスト）の HTML に `data-memoopen="AA"` が含まれる。`AB`（Task 2 で `memo` あり）のボタンには `●` が含まれ、`AA`（`memo` なし）には含まれない。「プロジェクトなし」の見出しには `data-memoopen` がない。`memoDialogHtml({id:"AA",name:"本社",memo:"a<b"})` に `a&lt;b` が含まれ、`a<b` は含まれない。
  - `app-source.test.js`: `index.html` に `<dialog id="memopop"` がちょうど 1 つある。`app.js` に `memopop.addEventListener("click"` と `{ memo` が含まれる。
- [ ] **Step 2: `npm test -- tests/views.test.js tests/app-source.test.js` で失敗を確かめる。**
- [ ] **Step 3: `memopop.js` に `memoBtnHtml`・`memoDialogHtml` を実装する（`esc` は `ui/common.js`）。`gantt.js`・`project.js` の見出しに `memoBtnHtml(p)` を差し込む（絞り込み中でも出す）。**
- [ ] **Step 4: `app.js` に実装する**: `openMemoPop(pid)`（`memopop.innerHTML = memoDialogHtml(p)`・`showModal()`・textarea にフォーカス）、`closeMemoPop()`、`[data-memoopen]` のクリック（`view` 側の委譲）、`memopop` の `click`（`[data-memosave]` は ``apply((d) => updateProject(d, pid, { memo: ta.value }), "メモを保存しました")`` のあと閉じる。`[data-memocancel]` は閉じる）、`cancel`（Esc。`imeActive(e)` のときは閉じない）。`addpop` と同じく、背景のクリックでは閉じない。
- [ ] **Step 5: テストが通ることと、`npm run build` が通ることを確かめる。**
- [ ] **Step 6: 文書を直す**: `docs/development/ui-gantt-list.md:15`（プロジェクトの見出しの節。「すべて畳む／開く」のボタンだけ、という記述を、「メモ」のボタンを足した形に）。
- [ ] **Step 7: コミット**: `feat: ガント・リストのプロジェクトの見出しに「メモ」のボタンと窓を足す`。

### Task 4: かんばんの列の計算

**Files:**
- Create: `plugins/project-lens/src/core/kanban.js`
- Modify: `plugins/project-lens/tools/build.js`（`MODULES` に `"src/core/kanban.js"` を `"src/core/week.js"` の次へ）
- Test: `tests/kanban.test.js`

**Interfaces:**
- Produces: `KANBAN_STATUSES = ["To Do","In Progress","Waiting","Done"]`、`DONE_DAYS = 14`、`kanbanColumns(data, today, projectId = "all") -> Array<{ status: string, tasks: Task[] }>`（`KANBAN_STATUSES` の順、常に 4 列）。`projectId` は `"all"`・プロジェクト ID・`"none"`（`projectId` が `null` のタスク）。

- [ ] **Step 1: 失敗するテストを書く（`tests/kanban.test.js`。`task`・`mk` は `week.test.js` と同じ形）**
  - Cancelled は出ない。保留・完了のプロジェクトのタスクは出ない（`isTaskInactive`）。
  - Done は `doneAt` が今日から 14 日以内（`addDays(TODAY,-14)` は出る、`-15` は出ない、`doneAt:null` は出ない）。
  - `projectId` で絞る（`"P1"`・`"none"`）。
  - 列の中は期限の昇順（期限なしは最後）、同じなら ID の順。
- [ ] **Step 2: `npm test -- tests/kanban.test.js` で失敗を確かめる。**
- [ ] **Step 3: `kanbanColumns` を実装する**（`isTaskInactive` は `core/schema.js`、`diffDays` は `core/dates.js`）。
- [ ] **Step 4: テストが通ることを確かめる。**
- [ ] **Step 5: コミット**: `feat: かんばんの列の計算（kanbanColumns）を足す`。

### Task 5: タブ「かんばん」と、ドラッグでの状態変更

**Files:**
- Create: `plugins/project-lens/src/ui/views/kanban.js`
- Modify: `src/ui/index.html:14-19`（`tab-list` の次に `<button role="tab" id="tab-kanban" aria-selected="false">かんばん</button>`）
- Modify: `src/ui/prefs.js:31`（`SCREENS` を `["schedule","gantt","list","kanban","workload","settings"]`）・`tests/prefs.test.js:32`
- Modify: `tools/build.js`（`MODULES` に `"src/ui/views/kanban.js"` を `"src/ui/views/project.js"` の次へ）
- Modify: `src/ui/app.js`（`S`:8-20・`renderBody`:71-85・タブのクリック:571-583・`dragstart`/`dragover`/`drop`/`dragend`:1646-1796・`changeStatus`:1325）
- Test: `tests/views.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Consumes: `kanbanColumns`（Task 4）、`statusCellHtml(t, opts, late, { inline, lock })`（`views/project.js`）、`renderTaskPop(data, pop, statusHtml, { ids })`（`views/taskpop.js`）、`checklistCount`（`core/checklist.js`）。
- Produces: `renderKanban(data, today, { proj, tpop, pendingWait, pendingDone }) -> string`。マーク付けの約束: プロジェクトの選択 `select[data-kbproj]`（`all`・各プロジェクト ID・`none`）、列 `section.kb-col[data-kbcol="<status>"]`、カード `article.kb-card[draggable="true"][data-kbcard="<id>"]`、件名のボタン `data-gedit="<id>"`（既存の編集の窓を開く）。カードの中身: プロジェクト名（なければ「プロジェクトなし」）・件名・期限（期限が今日より前で Done でないとき `.late` と「期限超過」の文字）・「開始 M/D」・「チェック M/N」（項目があるときだけ）・「待ち: <待ち先>」（Waiting のとき）・「前のタスク待ち」の札（完了していない前のタスクがあるとき）。`app.js` に `dropToColumn(id, status)`、`S.kbProj`（既定 `"all"`）。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js`: サンプルで `renderKanban(d, TODAY, {proj:"all"})` に `data-kbcol="To Do"`・`"In Progress"`・`"Waiting"`・`"Done"` がちょうど 1 つずつあり、`Cancelled` の列がない。`AA-0005` のカードに「チェック 2/4」、`AA-0003`（Waiting）のカードに「待ち: ベンダーX」、`AA-0004` のカードに「前のタスク待ち」。期限が今日より前の未完了のカードに `late`。`proj:"AB"` では `AA-0001` のカードがない。`tpop:{id:"AA-0003",x:10,y:10}` を渡すと `data-tpop` が含まれる。
  - `prefs.test.js:32`: `SCREENS` の期待値を、上の配列に直す。
  - `app-source.test.js`: `index.html` に `id="tab-kanban"`。`app.js` に `screen === "kanban"`・`data-kbcard`・`data-kbcol`・`function dropToColumn(` がある。タブのクリックの処理（`document.querySelector("nav").addEventListener("click"` から次の `});` まで）に `S.pendingWait = null` がある。`dropToColumn` の本体に `changeStatus(` がある。
- [ ] **Step 2: `npm test -- tests/views.test.js tests/prefs.test.js tests/app-source.test.js` で失敗を確かめる。**
- [ ] **Step 3: `kanban.js` に `renderKanban` を実装する。** 絞り込みの選択は、`data.projects` と「プロジェクトなし」（`none`）。完了したプロジェクトも選択肢に出す。`tpop` があれば、末尾に `renderTaskPop(data, tpop, statusCellHtml(pt, { pendingWait, pendingDone }, late, { lock: lockReason(data, pt) }), { ids: false })` を足す。
- [ ] **Step 4: `app.js` に配線する。**
  - `S.kbProj = "all"`。`renderBody` に `if (S.screen === "kanban") return renderKanban(S.data, today, { proj: S.kbProj, tpop: S.tpop, pendingWait: S.pendingWait, pendingDone: S.pendingDone });`。`[data-kbproj]` の `change` で `S.kbProj` を更新して `render()`。保存済みの画面の検証は `prefs.js` の `SCREENS` が通す。
  - ドラッグ: 既存の `dragstart` に `const kb = e.target.closest("[data-kbcard]")` を足し、`drag = { kind: "kb", id }`。`dragover` は `[data-kbcol]` の上で `preventDefault`。`drop` は `drag?.kind === "kb"` のとき `dropToColumn(drag.id, col.dataset.kbcol)`（既存の `.dz` の処理には入れない）。カードに `data-dragtask` は付けない（予定の枠を置く処理に流れるため）。
  - `dropToColumn(id, status)`: 同じ状態なら何もしない。`S.tpop = { id, x: e.clientX, y: e.clientY }` を先に置いて `changeStatus(id, status)` を呼び、そのあと `S.pendingWait` も `S.pendingDone` も無ければ `S.tpop = null` にして `render()`（確認が要らないときは、窓を開かず、すぐ状態が変わる）。
  - 確認の窓の後始末: `[data-tpopclose]`・窓の外のクリック・Esc・タブの切り替えで `S.tpop = null` にするとき、`S.pendingWait = null`・`S.pendingDone = null` も同時に行う（タブの切り替えの処理には、すでに `pendingDone` がある。`pendingWait` を足す）。
- [ ] **Step 5: テストが通ることと、`npm run build` が通ることを確かめる。ブラウザで `?today=2026-10-20&time=10:15` とサンプルを読み、AA-0004 を Done の列へドラッグして、未来の枠の確認の窓が出ることと、窓を閉じて元の列に戻ることを目で確かめる（確かめられなければ「未確認」と文書に書く）。**
- [ ] **Step 6: 文書を直す**: 新規 `docs/development/ui-kanban.md`（列・カード・絞り込み・ドラッグと確認の窓・Done の 14 日・未確認）。`docs/development.md` の表と、プロジェクトの `CLAUDE.md` の「変えるもの」の表に、`ui-kanban.md` の行を足す。`docs/development/ui-gantt-list.md:5` と `docs/development/ui-today-todo.md` の「5 つ」のタブの記述を 6 つに直す。
- [ ] **Step 7: コミット**: `feat: タブ「かんばん」を足す（4 列・ドラッグで状態変更・プロジェクトの絞り込み）`。

### Task 6: クリティカルパスの計算

**Files:**
- Create: `plugins/project-lens/src/core/critical.js`
- Modify: `plugins/project-lens/tools/build.js`（`MODULES` に `"src/core/critical.js"` を `"src/core/metrics.js"` の次へ）
- Test: `tests/critical.test.js`

**Interfaces:**
- Consumes: `taskStart(data, taskId)`（`core/metrics.js`）、`diffDays`（`core/dates.js`）。
- Produces: `taskDays(data, task) -> number`（`taskStart` から期限までの日数、期限の日を含む。開始が期限以後なら 1）。`criticalPath(data, projectId) -> { nodes: Array<{ id, title, status, days, level, critical }>, edges: Array<{ from, to, critical }>, total }`。`nodes` は、プロジェクトのタスクのうち、前のタスクの辺を 1 本以上持つもの（Cancelled を含む）。`edges` は、同じプロジェクトの前のタスク → 次のタスクのすべて。`level` は、辺でたどる最長の段（前のタスクがなければ 0、あれば `max(前のタスクの level) + 1`）。`total` は、赤い経路の日数の合計（辺のあるタスクがなければ 0）。

- [ ] **Step 1: 失敗するテストを書く（`sample.json` を `load`）**
  - `taskDays`: AA-0001 が 61、AA-0002 が 21、AA-0003 が 58、AA-0004 が 43、AA-0005 が 75、AA-0006 が 43、AA-0007 が 16。開始が期限以後のタスクは 1。
  - `criticalPath(d,"AA")`: `total === 242`。`critical` が真のノードの ID が `["AA-0001","AA-0002","AA-0003","AA-0004","AA-0006","AA-0007"]`、`AA-0005` は偽。`AA-0004→AA-0006` の辺は `critical: true`、`AA-0005→AA-0006` は `false`。`level` は AA-0001 が 0、AA-0005 が 0、AA-0006 が 4、AA-0007 が 5。
  - 前のタスクのないタスクだけのプロジェクト（`AB` の `AB-0005`）は `nodes` に出ない。つながるタスクがないプロジェクトは `{ nodes: [], edges: [], total: 0 }`。
  - Cancelled: A（`start:"2026-10-01"`, `due:"2026-10-10"`）→ C（Cancelled）→ B（`start:"2026-10-20"`, `due:"2026-10-25"`）で、`total === 10`、`critical` が真のノードは `["A"]` だけ。C と、C に触れる 2 本の辺は `critical: false`。
  - 同じ長さの経路が 2 本あれば、どちらも `critical: true`。
- [ ] **Step 2: `npm test -- tests/critical.test.js` で失敗を確かめる。**
- [ ] **Step 3: `critical.js` を実装する。** Cancelled を除いた全タスク（Done を含む）で、`F(t) = days(t) + max(F(前のタスク))`（前のタスクは、同じプロジェクトにあり Cancelled でないもの）、`G(t) = days(t) + max(G(次のタスク))` を、メモ化した再帰で求める（循環は `validate` が弾くので扱わない）。`total = max F`。ノードは `F(t) + G(t) - days(t) === total` のとき `critical`。辺は、両端が `critical` で `F(from) + G(to) === total` のとき `critical`。Cancelled のノードと、Cancelled に触れる辺は、常に `critical: false`。
- [ ] **Step 4: テストが通ることを確かめる。**
- [ ] **Step 5: コミット**: `feat: クリティカルパスの計算（criticalPath）を足す`。

### Task 7: クリティカルパスの窓

**Files:**
- Create: `plugins/project-lens/src/ui/views/critical.js`
- Modify: `src/ui/index.html`（`<dialog id="critpop" aria-labelledby="critpop-title"></dialog>` を `memopop` の次へ）
- Modify: `src/ui/views/gantt.js:105`（`tools()` に `<button class="chip-btn" data-critopen>クリティカルパス</button>` を「今日へ移動」の次へ）
- Modify: `tools/build.js`（`MODULES` に `"src/ui/views/critical.js"` を `"src/ui/views/taskpop.js"` の次へ）
- Modify: `src/ui/app.js`
- Test: `tests/views.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Consumes: `criticalPath`（Task 6）。
- Produces: `criticalDialogHtml(data, { pid, hide }) -> string`。プロジェクトの選択 `select[data-critproj]`、チェック `input[data-crithide]`（ラベル「完了・中止を隠す」）、閉じるボタン `data-critclose`、`<svg>` の中のノード `g[data-cpnode="<id>"]`（赤い経路のノードは class に `cp-crit`、Done・Cancelled は `cp-done`）、辺 `path[data-cpedge="<from>><to>"]`（赤い辺は `cp-crit`）、見出しに「クリティカルパス: N 日」。つながるタスクがないときは「前のタスクでつながるタスクがありません。」。`hide` が真なら、Done・Cancelled のノードとそれに触れる辺を描かない（`critical` の判定は変えない。列は、描くノードの `level` を詰めて決める）。`app.js` の `S.crit = { pid, hide }`。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js`: `criticalDialogHtml(d, {pid:"AA", hide:false})` に `data-cpnode="AA-0001"` と「242 日」があり、`AA-0005` のノードには `cp-crit` がなく、`AA-0006` のノードには `cp-crit` がある。`AA-0001` のノードは `cp-done`（Done）。`hide:true` では `data-cpnode="AA-0001"` がなく、`AA-0003` に `cp-crit` が残り「242 日」のまま。つながるタスクがないプロジェクトでは案内の文が出て、`<svg` がない。`renderGantt` の HTML に `data-critopen` がある。
  - `app-source.test.js`: `index.html` に `<dialog id="critpop"` がちょうど 1 つ。`app.js` に `critpop.addEventListener("click"`・`"change"` がある。
- [ ] **Step 2: `npm test -- tests/views.test.js tests/app-source.test.js` で失敗を確かめる。**
- [ ] **Step 3: `critical.js`（views）を実装する。** ノードは幅 150・高さ 48、段の間隔 70、同じ段の行の間隔 24（行は ID の昇順）。矢印は右端から左端への折れ線（`ui/deps.js` の `depPath` の考え方）。赤は枠と矢印の両方（太い線）。Done・Cancelled は破線・淡色・件名に取り消し線。文字は 12px 以上。`viewBox` を付ける。
- [ ] **Step 4: `app.js` に配線する**: `[data-critopen]` で `S.crit = { pid: S.filter が現在のプロジェクト ID ならそれ、なければ data.projects[0].id, hide: false }` として `critpop.innerHTML = criticalDialogHtml(...)`・`showModal()`。`[data-critproj]`・`[data-crithide]` の `change` で `S.crit` を更新して `critpop.innerHTML` を作り直す。`[data-critclose]` と Esc（`cancel`。`imeActive` のときを除く）で閉じる。背景のクリックでは閉じない。
- [ ] **Step 5: テストが通ることと、`npm run build` が通ることを確かめる。ブラウザで、ガントの「クリティカルパス」から AA の図が開き、赤い経路が AA-0001 → … → AA-0007 であることを目で確かめる（確かめられなければ「未確認」）。**
- [ ] **Step 6: 文書を直す**: `docs/development/ui-kanban.md` に、クリティカルパスの節（定義・図・隠すスイッチ・未確認）を足す。`docs/development/calculation.md` に、所要日数の数え方（バーの長さの合計・前のタスクの期限の日を重ねて数える）を足す。
- [ ] **Step 7: コミット**: `feat: ガントの上の帯から、クリティカルパスのネットワーク図を窓で開く`。

### Task 8: 「使い方」の窓

**Files:**
- Create: `plugins/project-lens/src/ui/views/help.js`
- Modify: `src/ui/index.html`（ヘッダーに `<button class="btn" data-helpopen>使い方</button>`、`<dialog id="helppop" aria-labelledby="helppop-title"></dialog>`）
- Modify: `tools/build.js`（`MODULES` に `"src/ui/views/help.js"` を `"src/ui/views/addpop.js"` の次へ）
- Modify: `src/ui/app.js`
- Test: `tests/views.test.js`・`tests/app-source.test.js`

**Interfaces:**
- Produces: `helpDialogHtml() -> string`（見出し 3 つ: 「タスクの分け方の目安」「開始日（実施したい日）と週の候補」「かんばんとクリティカルパスの見方」。閉じるボタン `data-helpclose`）。

- [ ] **Step 1: 失敗するテストを書く**: `helpDialogHtml()` に、3 つの見出しと、「別のタスク」「チェックリスト」「企画会議」「準備」「当日」「承認」「Waiting」「待ち先」「今週に開始」「開始日を過ぎています」「クリティカル」が含まれる。`index.html` に `data-helpopen` と `<dialog id="helppop"` がある。
- [ ] **Step 2: `npm test -- tests/views.test.js tests/app-source.test.js` で失敗を確かめる。**
- [ ] **Step 3: `help.js` の文面を書く。** 分け方の目安は、SPEC の「使い方」の節の文（別の日にやる・誰かを待つ・成果物が別なら別のタスク。同じ日に続けてやる小作業はチェックリスト。まとまりは中項目。例は企画会議の準備・当日・承認。承認待ちは Waiting にして待ち先と回答予定日を入れる。チェックリストの項目に期限は持たせない）を、そのまま使う。開始日の節は、SPEC の「実施したい日（開始日）と、この週のタスク候補」の規則を短く書く。
- [ ] **Step 4: `app.js` に、`addpop` と同じ作りで、開く・閉じる（`data-helpclose`・Esc）を足す。**
- [ ] **Step 5: テストが通ることと、`npm run build` が通ることを確かめる。**
- [ ] **Step 6: `docs/guide.md` の機能の表へ、「使い方」「かんばん」「クリティカルパス」「プロジェクトのメモ」「実施したい日」の行を足す。`docs/development/ui-gantt-list.md` に、ヘッダーの「使い方」ボタンを 1 行足す。**
- [ ] **Step 7: コミット**: `feat: ヘッダーに「使い方」のボタンと窓を足す`。

### Task 9: 仕上げ（確認・文書・計画の完了）

**Files:**
- Modify: `scripts/smoke.mjs`
- Modify: `docs/development/design-decisions.md`・`docs/README.md`
- Create: `docs/spec/kanban-critical-path-memo.md`・`docs/spec/kanban-critical-path-memo.svg`（`docs/grill-spec/specs/` から移す）・`docs/adr/0005-start-date-as-planned-day.md`
- Move: この計画を `docs/plans/archive/kanban-critical-path-memo.md` へ

- [ ] **Step 1: `scripts/smoke.mjs` に足す**: タブのループの後で、`#tab-kanban` を押して `.kb-col` が 4 つ、ガントで `[data-critopen]` を押して `#critpop[open]`、`[data-helpopen]` を押して `#helppop[open]`、リストの見出しの `[data-memoopen]` を押して `#memopop[open]` になること。コンソールのエラーが 0 件のまま。
- [ ] **Step 2: `npm run build`、続けて `npm test` を実行し、すべて通ることを確かめる。`node scripts/smoke.mjs` を実行し、`PASS` が出ることを確かめる（Playwright がなければ終了コード 2。その場合は「未確認」と PR に書く）。**
- [ ] **Step 3: `docs/development/design-decisions.md` に項目を足す**: 完了条件の欄を足さず、分け方の目安を「使い方」に書いた理由（見送った案: 欄・チェックリストの改名・項目のリスト・定型セット）／開始日を「実施したい日」として使った理由（見送った案: 新しい欄）／クリティカルパスの定義（バーの長さの合計。見送った案: 開始日なしを 1 日・余裕日数・見積もりの欄）／プロジェクトのメモを共有の `data.json` に置いた理由（見送った案: 個人ファイル）。
- [ ] **Step 4: 完了条件（固定の 4 つ）**
  1. SPEC を実装に合わせる: `docs/grill-spec/specs/2026-12-12-task-done-criteria-kanban-design.md` と `.svg` を `docs/spec/kanban-critical-path-memo.md` と `.svg` へ移し、実装と食い違う文を直す（SPEC の末尾の `図と画面案:` の行のファイル名も）。`docs/grill-spec/` の空のフォルダは残さない。
  2. ADR: `docs/adr/0005-start-date-as-planned-day.md`（状態: 採用。開始日を「実施したい日」として使い、完了条件の欄を足さない）を、`docs/adr/template.md` の形で書く。
  3. 台帳: `docs/README.md` に `spec/kanban-critical-path-memo.md` と `adr/0005-start-date-as-planned-day.md` を足す。
  4. この計画の 1 行目を `状態: 完了` にして、`docs/plans/archive/` へ移す。
- [ ] **Step 5: 参照の照合**: `grep -rn "5 つ\|5 タブ" docs/ plugins/project-lens/src/ui/index.html` で、タブの数の古い記述が残っていないことを確かめる。`docs/development.md` と `docs/development/` のバッククォートで囲んだ名前（`renderKanban`・`kanbanColumns`・`criticalPath`・`memoBtnHtml` など）が、コードにあることを確かめる。
- [ ] **Step 6: コミットして PR を作る**: `docs: かんばん・クリティカルパス・メモの SPEC・ADR・台帳を整える`。PR の本文に、「`docs/development/` の直したファイル名と節の名前」（`ui-kanban.md` 新規・`ui-gantt-list.md`・`ui-today-todo.md`・`calculation.md`・`design-decisions.md`）を書き、末尾に `🤖 Generated with [Claude Code](https://claude.com/claude-code)` を付ける。PR は、ブランチを push して `gh pr create` で作る（マージはしない）。
