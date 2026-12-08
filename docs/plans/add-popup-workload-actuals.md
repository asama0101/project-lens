状態: 進行中

# 「＋ 追加」の窓と、稼働タブの実績の編集 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 「＋ 追加」のタスク追加・プロジェクト追加を、タブを移さない窓（`<dialog>`）にし、稼働タブで、期間内の実績を（Done・完了したプロジェクトのタスクも）見る・足す・直す・外せるようにし、「進捗」の言葉を「チェック」「進捗率」「消化率」に分ける。

**Architecture:** 判定・並び・整合の取り直しは、純関数として `core/`（`sessions.js`・`metrics.js`・`workload.js`）と `ui/edit.js` に置き、画面の HTML は `ui/views/` の純関数（`addpop.js`・`workload.js`）が作る。状態は `app.js` の `S`（`S.wlEdit` を新設）が持つ。ロックの例外は、`core/sessions.js` の関数に明示する引数 `allowLocked`（既定は断る）で渡し、稼働タブの経路だけが渡す。窓は `#view` の外（`<dialog id="addpop">`）にあるので、`#view` に付いている入力の処理（日付の正規化・📅・change・開始日→期限の連動・Enter）を、同じ関数で `#addpop` にも付ける。

**Tech Stack:** JavaScript（ブラウザ。ビルドは `npm run build`）、テストは `node --test`（`npm test`）。実ブラウザの確認は Playwright（Chromium）。

**Spec:** `docs/spec/add-popup-workload-actuals.md`（受入条件 1〜27。以下「受入 N」と書く）

## Global Constraints

- Windows 専用、Node.js 24 以上。`plugins/project-lens/src/` を変えたら `npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` を同じコミットに入れる（古いと `npm test` が失敗する）。
- データ形式を変えない。`plugins/project-lens/data/sample.json` と `plugins/project-lens/src/core/schema.js` は編集しない（受入 25）。
- 窓は `<dialog id="addpop">` を `showModal()` で開く。`<body>` の直接の子として 1 つだけ（`ui/index.html` の `<div id="toast"` の直前。`</main>` の次は、ラッパー div の中なので不可）。幅は `min(480px, calc(100vw - 24px))`。背景を押しても閉じない（閉じるのは Esc と「キャンセル」だけ）。見出し・読み上げの名前は「タスク追加」「プロジェクトを追加」。
- 窓が開いている間、`#toast` は窓の下に隠れる。窓の中の失敗・成功の知らせは、窓の中の `<p role="alert">`（失敗）・`<p role="status">`（成功）に出す（`toast`・`badField` は使わない）。
- 窓の「追加」の保存は、(1) `edit(S.data)` を `try` で先に試して、検査のエラーは窓の中に出して窓を残す（データは増えない）、(2) 通ったら `apply(edit, null, { quiet: true })`、(3) `apply` が true なら、窓を閉じる・トーストを出す、の順にする。保存そのものの失敗・競合（`sync.persist` が非同期で行う）は、`apply` の既存の規則（バナー）に従う。→ SPEC 受入 4 の「保存に失敗したときも窓を残す」は、この実装に合わせて Task 9 で直す。
- トーストの「見る」は 8 秒（`toast(msg, 8000, action)`）。`action` が無い呼び出しでは、前のボタンを残さない。
- 日本語入力の変換中の判定は、`app.js` の既存の `imeActive(e)`（`isComposing` か `keyCode === 229`）を使う。
- 言葉は、「チェック」（済み / 全項目）・「進捗率」（タスクごとの％）・「消化率」（Done の数 ÷ タスクの数）。稼働の列名は、日「12/9の消化率」・週「12/7〜12/13の消化率」（年をまたぐ週は「12/28〜1/3の消化率」）・月「12月の消化率」。ガント・リストは「全体の消化率」。「期間の消化率」という言葉は使わない。
- ロックの例外は、稼働タブの実績の操作（足す・直す・外す・実績だけの枠を消す）だけ。取り込み・依頼（inbox）・スケジュールの経路は、いまのまま断る。`allowLocked` は `allowDone` を含む（両方渡されたら `allowLocked` が勝つ）。
- 稼働タブの実績の保存では、チェックリストの確認を出さない（スケジュールの実績修正の保存と同じ。実績を書く前のチェックの条件は、`docs/spec/forms-inline.md` が廃止している）。
- ガント・リストの「＋ プロジェクトを追加」（`data-addproject`、`addProjectNow`）は変えない。
- 既存のコードの書式・コメントの調子（日本語、1 行の説明）に合わせる。隣のコードは直さない。無関係なデッドコードは指摘だけして、消さない。
- docs は `CLAUDE.md`（プロジェクト）の「docs の更新方法」に従う。PR 本文に、直した `docs/development/` のファイル名と節を書く。
- コミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。

## Review Focus

- 窓が開いている間に、15 分ごとの更新・ファイルの読み直しで `#view` が描き直されても、窓と入力が残る。選んだプロジェクトが読み直しで完了になっていたら、「追加」で窓の中に出て、窓は閉じず、タスクも増えない（受入 4。Task 3 の単体テストと、Task 8 の「外から `data.json` を書き換える」手順）。
- 窓の日付欄に `2026/12/15` と打つと、`2026-12-15` に直る。📅 が動く。件名欄の Enter で「追加」になり、変換中の Enter ではならない（`#view` の外に置いたために、既存の処理が効かなくなっていないこと。Task 2 の単体テストと Task 8）。
- Done・完了したプロジェクトのタスクの実績を稼働タブで足す・直す・外しても、状態（Done）・`doneAt`・予定の枠は変わらない。完了したプロジェクトの To Do・Waiting のタスクに実績を足しても、状態を In Progress にしない（かつ、エラーにならない）。同じタスクの予定の枠・状態・期限・チェックリストの編集、取り込み・依頼の経路、スケジュールの Done の行は、これまでどおり断る（受入 20。Task 1・7a）。
- 実績が重なる・開始が今より後・終了が開始以前・23:59 を超えるときは、保存されず、理由が出る。会議と重なるときは、警告を出して保存する（受入 15。Task 1 の単体テスト）。
- 年をまたぐ週（例: 2026-12-28〜2027-01-03）の列名が「12/28〜1/3の消化率」、月が「12月の消化率」になる（受入 23）。
- 実績を外して、そのタスクが「タスク」の表から消えるときは、開いていた一覧と編集の状態も黙って閉じる（受入 16。誤って「未保存の入力を捨てました」を出さない）。読み直しで編集中の対象が消えたときだけ、その知らせを出す（受入 21）。期間・日を変えると、編集の状態と、見るだけの一覧が、すべて閉じる（受入 14）。
- 「追加して続ける」で、窓が残り、件名だけが空になり、窓の中に 1 行の知らせが出て、フォーカスが件名欄へ戻る（受入 8）。
- タスク追加の窓の開始日・期限が `YYYY-MM-DD` でないとき（`2026/12/20` など）、保存されず、窓の中に出る。`addTaskFull`・`urgentInput` は、日付の形を検査しないので、窓の側で `isDate` を検査する（Task 3）。
- Done のタスクの、日付が未来の予定の枠の実績を外すと、`validate` が警告する（未来の予定の枠が Done に残る）。Task 1 で確かめ、警告が出るなら、その枠の実績は外せない（理由を出して断る）。
- 読み直しで稼働タブが描き直されたとき、入力欄の途中の値は、既存の `isEditing()` が守る範囲に従う（守られない場合は消える。PR 本文の「未確認」に書く）。

---

### Task 1: core — ロックの例外・状態を変えない規則・警告・進捗率・期間の取り出し

**Files:**
- Modify: `plugins/project-lens/src/core/sessions.js`（`lockOf`・`addActual`・`setActual`・`clearActual`・`removeSession`・`retimeSession`）
- Modify: `plugins/project-lens/src/ui/edit.js`（`recordActual`・`recordSlotActual`）
- Modify: `plugins/project-lens/src/core/metrics.js`（`taskRate` を足す）
- Modify: `plugins/project-lens/src/core/workload.js`（`countedMeetings` を `periodMeetings` として export し、内部の 2 か所の呼び出しも直す。`periodActuals` を足す）
- Test: `tests/sessions.test.js`、`tests/edit.test.js`、`tests/metrics.test.js`、`tests/workload.test.js`

**Interfaces:**
- Produces:
  - `lockOf(data, x, allowDone = false, allowLocked = false)`: `allowLocked` が true なら、Done と完了したプロジェクトの両方で `null`（通す）。
  - `addActual(data, taskId, slot, now, { allowDone = false, allowLocked = false } = {})`、`setActual(...同じ形)`、`clearActual(data, sessionId, { allowLocked = false } = {})`、`removeSession(data, sessionId, { allowLocked = false } = {})`、`retimeSession(data, sessionId, slot, now, { allowLocked = false } = {})`。戻り方（`{ error }` か throw）は、関数ごとに、いまのまま（`addActual`・`setActual`・`clearActual` は `{ error }`、`removeSession`・`retimeSession` は throw）。
  - `recordActual(data, taskId, slot, now, opts)`・`recordSlotActual(data, sessionId, slot, now, opts)`: 戻り値に、`addActual`・`setActual` の `warning`（あれば）を通す（`{ data, taskId, statusChanged, from, warning? }`）。`opts.allowLocked` が true で、タスクのプロジェクトが完了のときは、To Do・Waiting でも状態を変えない（`statusChanged: false`）。完了していないプロジェクトでは、いまのまま In Progress にする。
  - `taskRate(task): number`（0〜1）。Done は 1、チェックリストがあれば済み ÷ 全項目、それ以外は 0。
  - `periodActuals(data, taskId, range): Array<{ sessionId, date, start, end, kind }>`。範囲内の、そのタスクの実績の区間。日付・開始の昇順。
  - `periodMeetings(data, range)`: 稼働の集計と同じ会議（確認済みで、「参加しない」でない）を、実績の日付・開始（`meetingActualSpan`）の昇順で返す。

- [ ] **Step 1: 失敗するテストを書く**
  - `sessions.test.js`: 「Done のタスクの実績を `allowLocked` で足せる。`status`・`doneAt`・予定の枠は変わらない」「完了したプロジェクトのタスクで、`addActual`・`setActual`・`clearActual`（`{ error }`）、`removeSession`・`retimeSession`（実績だけの枠。throw）が `allowLocked` で通り、既定では断る」「`allowLocked` を渡しても、`addSession`・`moveSession`・`resizeSession` は断る」「`allowDone: false` と `allowLocked: true` を両方渡すと通る（`allowLocked` が勝つ）」。
  - `edit.test.js`: 「完了したプロジェクトの To Do のタスクに `recordActual(..., { allowLocked: true })` で実績を足しても、throw せず、`statusChanged` が false で、状態が To Do のまま」「完了していないプロジェクトの To Do のタスクでは、`allowLocked: true` でも In Progress になる」「会議と重なる実績で、戻り値の `warning` に文字列が入る」「実績どうしが重なる・開始が今より後・終了が開始以前・23:59 を超える、のそれぞれで throw し、データは変わらない」。
  - `workload.test.js`: 「`workload()` の合計が、Done のタスクに足した実績の時間だけ増える」「`periodActuals` が、期間外の実績を含めず、日付・開始の昇順で返す」「`periodMeetings` が、未確認・参加しない会議を含めない」。
  - `metrics.test.js`: 「`taskRate`: Done は 1（チェックが残っていても）、2 / 4 は 0.5、チェックリストなしで Done でなければ 0」。
- [ ] **Step 2: 失敗を確かめる** — `node --test tests/sessions.test.js tests/edit.test.js tests/workload.test.js tests/metrics.test.js` → 追加したテストだけが FAIL。
- [ ] **Step 3: 実装する** — 上の署名のとおり。`lockOf` は、`allowLocked` なら先頭で `null` を返す。ほかの関数は、`lockOf` に引数を渡すだけ。完了したプロジェクトの判定は、`core/schema.js` の既存の関数（`isProjectClosed`）を使う。
- [ ] **Step 4: 確かめる** — 同じ 4 ファイルが PASS、`npm test` が全件 PASS。`allowDone` の既存の呼び出し（`ui/running.js`・`ui/edit.js` のチェックリストの更新）の動きが変わっていないこと（既存のテストが通ること）。続けて、SPEC のリスクの節の 4 点を、`allowLocked` の経路で確かめ、テストにする: 優先順位の点数・`doneAt`・未来の予定の枠の解除（`futurePlanned`）・稼働の集計。とくに、Done のタスクの日付が未来の予定の枠の実績を `clearActual` で外すと、`validate`（`core/schema.js`）が警告するかを確かめる。警告が出るなら、`clearActual` は、`allowLocked` でも、Done のタスクの未来の枠の実績を「未来の予定の枠は外せません」で断る（テストに足す）。
- [ ] **Step 5: ビルドしてコミットする** — `npm run build` → `git add plugins/project-lens/src tests plugins/project-lens/assets/project-lens.html` → `git commit -m "feat: 稼働タブの実績の操作のために、ロックの例外（allowLocked）・警告・タスクの進捗率・期間の取り出しを足す"`。

---

### Task 2: 窓の土台（`<dialog>`）・入力の処理の共有・トーストの「見る」

**Files:**
- Create: `plugins/project-lens/src/ui/views/addpop.js`
- Modify: `plugins/project-lens/src/ui/index.html`（`<div id="toast"` の直前に `<dialog id="addpop" aria-labelledby="addpop-title"></dialog>`）、`plugins/project-lens/src/ui/theme.css`（`#addpop` の幅・色・`::backdrop`）、`plugins/project-lens/src/ui/app.js`（`toast`・`openAddPop`・`closeAddPop`・`#addpop` のイベント）
- Test: `tests/views.test.js`、`tests/app-source.test.js`

**Interfaces:**
- Produces:
  - `toast(msg, ms = 3200, action = null)`（`app.js`）。`action = { label, run }` があるとき、トーストに `<button class="toast-act">` を足す。押すと `run()` を呼び、トーストを隠す。`action` が無い呼び出しでは、前のボタンを消す。`sync` に渡している `toast` も同じ関数。
  - `openAddPop(kind: "task" | "project")` / `closeAddPop()`（`app.js`）。開く前に、`openUrgent` と同じ後始末（`clearSel()`・`S.tpop = null`・開いている小さな窓を閉じる）をする。`#addpop` の中身を `taskDialogHtml` / `projectDialogHtml` で入れ替え、`showModal()`。閉じたら、「＋ 追加」ボタン（`[data-addmenu]`）へフォーカスを戻す。`cancel` イベント（Esc）で `closeAddPop()`。`document` の `keydown`（Esc）は、窓が開いている間は早期 return する。背景を押しても何もしない。
  - `#addpop` のイベント: `view` に付いている、日付の正規化（`normalizeDateField`）・📅（`.dpick-in`）・change・開始日→期限の連動（`followEndDate`）・Enter（`data-enter` の `ENTER` の表。変換中は `imeActive(e)` で止める）を、同じ関数で `#addpop` にも付ける（関数は取り出して共有し、`view` 側の動きは変えない）。窓の中のクリックが、`document` のキャプチャ段階のクリックの処理（`S.tpop`・`S.projSort` を閉じる）に当たらないことを、読んで確かめる。
  - `taskDialogHtml(data, draft, today): string` / `projectDialogHtml(draft, today): string`（`addpop.js`）。中身だけ（`<dialog>` 自身は含めない）。見出しは `<h2 id="addpop-title">`。失敗の知らせの `<p role="alert" data-ap-alert hidden>`・成功の知らせの `<p role="status" data-ap-status hidden>` を持つ。

- [ ] **Step 1: 失敗するテストを書く** — `views.test.js`: 「`taskDialogHtml` の見出しが『タスク追加』、ボタンが『追加』『追加して続ける』『キャンセル』」「`projectDialogHtml` の見出しが『プロジェクトを追加』、ボタンが『追加』『キャンセル』で、『追加して続ける』がない」「どちらにも `role="alert"` と `role="status"` の段落がある」。`app-source.test.js`: 「`index.html` に `<dialog id="addpop"` が 1 つだけあり、`<div id="toast"` より前で、`<main` の中にない」「`app.js` に `showModal(` がある」「`#addpop` に、`keydown`・`click`・`change` のリスナーが付いている」「Enter の判定に `imeActive` を使っている」「`toast` が `action` を取り、`action` が無いときに前のボタンを消す」。
- [ ] **Step 2: 失敗を確かめる** — `node --test tests/views.test.js tests/app-source.test.js`。
- [ ] **Step 3: 実装する** — 項目の中身は Task 3・4 で埋める（この Task では、見出し・ボタン・知らせの段落だけ）。メニューの項目は、この Task では変えない（Task 3・4 で付け替える）。色は、既存の色の変数だけを使う。
- [ ] **Step 4: 確かめる** — 同じ 2 ファイルが PASS、`npm test` が全件 PASS（メニューは変えていないので、既存の動きは壊れない）。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 「＋ 追加」を開く窓（dialog）の土台と、トーストの「見る」ボタンを足す"`。

---

### Task 3: タスク追加の窓と、上部の入力欄の撤去

**Files:**
- Modify: `plugins/project-lens/src/ui/views/addpop.js`、`plugins/project-lens/src/ui/app.js`（`submitTaskAdd` を足し、`filebar` の「タスク追加」の項目を `data-addpop="task"` に付け替え、`openUrgent`・`submitUrgent`・`S.urgentDraft`・`data-urgent-open`・`data-urgsave`・`data-urgcancel`・`data-ug`・`ENTER` の `urgent:`・`scheduleOpts` の `urgentDraft:`・Esc の分岐を消す）、`plugins/project-lens/src/ui/views/todo.js`（`urgentForm` を消す）、`plugins/project-lens/src/ui/views/schedule.js`（`urgentForm` の import と、`mtgslot` の中の呼び出しと、JSDoc の `opts.urgentDraft` を消す。`urgentInput` は、`submitTaskAdd` が使うので残す）
- Test: `tests/views.test.js`、`tests/app-source.test.js`。突発タスクの入力欄（urgent）を前提にした既存の検査（`app-source.test.js` に約 25 件、`views.test.js` の 15・22・1842〜1878・2820 行付近。`grep -n "urgent\|urgform\|data-ug" tests` で洗い出す）を、窓の対応する検査に書き換える。対応する窓の振る舞いが無いものは、消す。メニューの HTML を文字列で照合している検査は、新しい属性名（`data-addpop`）に直す。

**Interfaces:**
- Consumes: Task 2 の `openAddPop`・`closeAddPop`・`toast(msg, ms, action)`・`taskDialogHtml`。既存の `urgentInput(form)`・`addTaskFull`・`submitProjectSuggestion`・`isDate`。
- Produces: `submitTaskAdd({ keepOpen: boolean })`（`app.js`）。窓の欄（`data-ap="title|projectId|start|due"`）を読み、`edit`（最新のデータへの差分）を作る。先に `edit(S.data)` を `try` で試し、検査のエラーは `#addpop [data-ap-alert]` の `textContent` に出し、該当の欄を `aria-invalid` にしてフォーカスし、窓は閉じない。通ったら `apply(edit, null, { quiet: true })`。`apply` が true のとき: `keepOpen` なら、窓を開いたまま（中身は差し替えず、件名の欄の値だけ空にする）、`[data-ap-status]` に「『件名』を追加しました」を入れ、件名の欄へフォーカスを戻す。そうでなければ、窓を閉じ、`toast("「件名」を追加しました", 8000, { label: "見る", run })` を出す。`run` は、`S.tpop = null; clearSel()` のあと、`S.filter = t.projectId ?? "none"; S.screen = "list"; S.hlId = t.id; S.focusSel = "#f-" + t.id + "-t"; S.resetScroll = true` に、検索・状態の絞り込みの解除を足して `render()`（`[data-goto]` の処理と同じ）。

- [ ] **Step 1: 失敗するテストを書く** — `views.test.js`: 「窓の項目が、件名・プロジェクト・開始日・期限で、状態の欄がない」「開始日・期限が空でない `YYYY-MM-DD` でないとき、検査のエラーになる（検査は、`submitTaskAdd` から呼ぶ純関数 `taskAddError(data, form)` に出し、`2026/12/20`・空の件名・期限が開始より前・使えないプロジェクトで、それぞれ文言を返すことをテストする）」「プロジェクトの選択肢が、『プロジェクトなし』と、完了していないプロジェクトだけ」「開始日の初期値が、渡した今日の日付」。`app-source.test.js`: 「`plugins/project-lens/src/ui/` の全ファイルに `urgentForm`・`urgentDraft`・`openUrgent`・`data-urgent-open`・`data-urgsave`・`data-urgcancel` が残らない」「`filebar` に `data-addpop="task"` がある」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 入力の規則は、いまの入力欄のとおり。ただし、開始日・期限の形（`isDate`）は、窓の側で検査する（件名が空・期限が開始より前は窓の中に出して窓を閉じない。開始日を変えると期限が追従する。プロジェクトなしで、ファイルへ保存できる状態なら、候補の依頼を同じ保存で積む）。選んだプロジェクトが読み直しで使えなくなっていたら、窓の中に「このプロジェクトは使えません。選び直してください」と出す。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。`grep -rn "urgentForm\|urgentDraft\|openUrgent\|data-urgent-open\|data-urgsave\|data-urgcancel\|data-ug\b" plugins/project-lens/src tests` が 0 件。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: タスク追加を窓にして、スケジュール上部の入力欄をなくす"`。

---

### Task 4: プロジェクト追加の窓

**Files:**
- Modify: `plugins/project-lens/src/ui/edit.js`（`addProjectFull` を足す）、`plugins/project-lens/src/ui/views/addpop.js`、`plugins/project-lens/src/ui/app.js`（`submitProjectAdd`。`filebar` の「プロジェクトを追加」の項目を `data-addpop="project"` に付け替え、`data-addproject-open` の処理を消す。`addProjectNow` は `data-addproject` のために残す）
- Test: `tests/edit.test.js`、`tests/views.test.js`、`tests/app-source.test.js`

**Interfaces:**
- Consumes: Task 2 の `openAddPop`・`toast`・`projectDialogHtml`。`nextProjectId`・`isDate`。
- Produces: `addProjectFull(data, { name, start, due }): data`（`edit.js`）。`name` は前後の空白を除く。次のとき `throw new Error(...)`: 空 →「プロジェクト名を入力してください」、完全一致の同名（完了したプロジェクトも対象）→「同じ名前のプロジェクトがあります」、`start`・`due` が `YYYY-MM-DD` でない →「日付は YYYY-MM-DD の形式で入力してください」、`start > due` →「開始日は期限以前にしてください」。状態は「進行中」、`milestones: []`。既存の `addProject` は変えない（`data-addproject` が、同じ名前の「新しいプロジェクト」を続けて作れるため）。

- [ ] **Step 1: 失敗するテストを書く** — `edit.test.js`: 「`addProjectFull` が、進行中のプロジェクトを 1 件足す」「同名（前後の空白だけ違う）・完了したプロジェクトと同名・空・日付の形が違う・開始が終了より後、のそれぞれで throw し、データは変わらない」「既存の `addProject` は、同名でも足せる」。`views.test.js`: 「`projectDialogHtml` の開始が今日、終了が 30 日後」。`app-source.test.js`: 「`filebar` に `data-addpop="project"` がある」「`data-addproject-open` が残らない」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — `submitProjectAdd` は、Task 3 の `submitTaskAdd` と同じ順（先に `edit(S.data)` を試す → 窓の中に出す → `apply`）。成功したら、窓を閉じ、`toast("「名前」を追加しました", 8000, { label: "見る", run })`。`run` は、`S.tpop = null; clearSel()` のあと、そのプロジェクトへ絞り込み（`S.filter = id`）、検索・状態の絞り込みを解除し、`S.screen = "list"`、`S.focusSel = '[data-pf="name"][data-pid="id"]'`（`addProjectNow` と同じ）、`render()`。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。`grep -rn "data-addproject-open" plugins/project-lens/src tests` が 0 件。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: プロジェクトの追加を窓にして、名前・開始・終了を先に入れる"`。

---

### Task 5: 言葉の直し（ガント・リスト・稼働の列）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/project.js`（見出しの `進捗 N/M (％)`）、`plugins/project-lens/src/ui/views/gantt.js`（見出しの ％ に「全体の消化率」の `title`・`aria-label` を付ける。いまは「進捗」の語は出ない）、`plugins/project-lens/src/ui/views/workload.js`（プロジェクト別の表・「タスク」の表の列。期間の呼び名 `periodLabel(period, range)` をここに足す。日 `fmtMD(date)`、週 `fmtMD(start)〜fmtMD(end)`、月 `${+月}月`。`fmtMD` は `ui/common.js`）
- Test: `tests/workload-view.test.js`、`tests/views.test.js`、`tests/wording.test.js`

**Interfaces:**
- Consumes: Task 1 の `taskRate`。
- Produces: `periodLabel(period, range): string`（`views/workload.js`、export）。

- [ ] **Step 1: 失敗するテストを書く** — `views.test.js`: 「リストの見出しが『全体の消化率 1/3 (33%)』で、『進捗』を含まない」「ガントの見出しの ％ に『全体の消化率』がある（変更前は無いので、失敗する）」。`workload-view.test.js`: 「日: 列名が『12/9の消化率』、週: 『12/7〜12/13の消化率』、年をまたぐ週（2026-12-28〜2027-01-03）: 『12/28〜1/3の消化率』、月: 『12月の消化率』」「列見出しの `title` が『下の「タスク」の表のタスクだけで数えます』」「『完了 N / M 件』が変更前と同じ数」「消化率の列に、棒と％の数字（2 / 4 は 50%）が出る」「『合計』『プロジェクト未設定』の行も、同じ数え方」「『タスク』の表に、『チェック』（2 / 4。なければ『—』）と『進捗率』（Done は 100%、2 / 4 は 50%、なければ 0%）の列があり、『進捗』という列名がない」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 数え方は変えない（`projectProgress`・`progressByProject`・`rangeTasks`）。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS（`wording.test.js` が、旧い言葉を前提にしていたら、新しい言葉に直す）。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 進捗の言葉を、チェック・進捗率・消化率に分ける"`。

---

### Task 6: 稼働タブ — ▸ で開く実績の一覧（見るだけ）と `S.wlEdit`

**Files:**
- Modify: `plugins/project-lens/src/ui/views/workload.js`（`opts.wl` を受け取り、▸・「編集」ボタン・一覧を描く）、`plugins/project-lens/src/ui/app.js`（`S.wlEdit`・▸ の処理・リセット）、`plugins/project-lens/src/ui/theme.css`
- Test: `tests/workload-view.test.js`

**Interfaces:**
- Consumes: Task 1 の `periodActuals`。
- Produces: `S.wlEdit = { open: string[], edit: null | { kind: "task", taskId } | { kind: "meeting", id } | { kind: "other" }, fix: null | sessionId, add: null | { taskId, date }, other: null | { projectId, taskId, date }, mtg: null | { id } }`（`app.js`。初期値は `open: [], edit: null, fix: null, add: null, other: null, mtg: null`）。`renderWorkload(data, today, opts)` の `opts.wl` に、この値を渡す。▸ のボタンは `data-wlopen="<taskId>"`（`aria-expanded`）、「編集」のボタンは `data-wledit="<taskId>"`（`aria-pressed`。この Task は描くだけで、押したときの処理は Task 7a）。

- [ ] **Step 1: 失敗するテストを書く** — 「各行に ▸ と『編集』ボタンがある」「`opts.wl.open` に入ったタスクの行の下に、実績が日付・開始の昇順で、『日付・開始〜終了・時間』で出て、［直す］などのボタンがない」「実績 0 件のとき『この期間の実績はありません』が出る」「`aria-expanded` が開閉に合う」「Done・作業中・完了したプロジェクトのタスクでも、▸ が押せる（`disabled` でない）」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — ▸ を押すと、`S.wlEdit.open` に出し入れして `render()`。`[data-wnav]`・`[data-wtoday]`・`[data-wperiod]` の処理で、`S.wlEdit` を初期値に戻す。タブ（画面）の切り替えは、経路が多い（`S.screen` を変える処理が 5 か所ほどある）ので、個別には直さず、`render()` の整合の処理（`S.actFix` を整える所）に「`S.screen` が稼働でなければ、`S.wlEdit` を初期値に戻す」を足す。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 稼働タブのタスクの行に、期間の実績を見るだけで開く ▸ を足す"`。

---

### Task 7a: 稼働タブ — タスクの行の編集（直す・外す・足す）と整合の取り直し

**Files:**
- Modify: `plugins/project-lens/src/ui/edit.js`（稼働の経路の編集関数）、`plugins/project-lens/src/ui/views/todo.js`（`inlHtml` を export する。署名は読んで確かめる）、`plugins/project-lens/src/ui/views/workload.js`（編集の状態の行・入力欄）、`plugins/project-lens/src/ui/app.js`（処理）、`plugins/project-lens/src/ui/theme.css`
- Test: `tests/edit.test.js`、`tests/done-lock.test.js`、`tests/workload-view.test.js`

**Interfaces:**
- Consumes: Task 1 の `allowLocked`・`recordActual`・`recordSlotActual`（戻り値の `warning`）。Task 6 の `S.wlEdit`。既存の `timeFieldHtml`・`dateInputHtml`・`readTimeField`・`showTfError`（欄の接頭辞は `wf`。スケジュールの `af` とは別にして、`[data-actfixsave]` などの処理と衝突させない）。
- Produces（`ui/edit.js`、すべて純関数。`allowLocked: true` を内部で渡す）:
  - `saveWlActual(data, sessionId, slot, now): { data, warning? }`: 予定の枠の実績（`kind: "planned"`）なら `recordSlotActual`、実績だけの枠（`kind: "actual"`）なら `retimeSession` を呼ぶ（スケジュールの `data-actfixsave` と同じ分け方）。
  - `addWlActual(data, taskId, slot, now): { data, warning? }`: `recordActual`。
  - `removeWlActual(data, sessionId): data`: 予定の枠の実績なら `clearActual`、実績だけの枠なら `removeSession`（`data-actremove` と同じ分け方）。
  - `reconcileWl(data, wl, range, { own = false } = {}): { wl, dropped: boolean }`（`ui/views/workload.js`）: 読み直し・保存・外したあとの整合の取り直し。`open` のうち、期間の「タスク」の表に無いタスクの ID を外す。`edit`・`fix`・`add` の対象（実績・タスク）が無ければ `null` にし、そのとき（かつ自分で外した直後でないとき）だけ `dropped: true`。
- 属性名（稼働専用）: 「編集」`data-wledit="<taskId>"`、［直す］`data-wlfix="<sessionId>"`、［外す］`data-wlremove="<sessionId>"`、保存 `data-wlfixsave="<sessionId>"`、キャンセル `data-wlfixcancel`、［＋実績を足す］`data-wladd="<taskId>"`、足す保存 `data-wladdsave="<taskId>"`、足すキャンセル `data-wladdcancel`。

- [ ] **Step 1: 失敗するテストを書く** — `edit.test.js` / `done-lock.test.js`: 「`saveWlActual` が、予定の枠の実績と実績だけの枠の両方で、Done・完了したプロジェクトのタスクに対して通り、`status`・`doneAt`・予定の枠が変わらない」「`addWlActual` が、会議と重なるとき `warning` を返す」「`removeWlActual` が、予定の枠の実績は実績だけを消して枠を残し、実績だけの枠は枠ごと消す」「同じタスクの予定の枠の変更（`moveSession` など）は、`allowLocked` を渡さないので断る」。`workload-view.test.js`: 「編集の状態の行に、［直す］［外す］と［＋実績を足す］が出る。もう一度『編集』を押す（`edit: null`）と、一覧は見るだけで残る」「作業中のタスクの『編集』と［＋実績を足す］が `disabled` で、`title` が『作業中です。終了してから直してください』」「［＋実績を足す］の日付が、日なら選んだ日、週・月で今日が期間内なら今日、期間が過去なら期間の最終日、期間が未来なら空で、開始・終了が空（未来には実績を置けないため）」「`reconcileWl`: 外してタスクが表から消えたとき `open`・`edit` から外れて `dropped: false`、保存で日付を期間外へ直して、対象が表から消えたときも `dropped: false`（自分の保存・外すの直後を `opts.own: true` で渡す）、読み直しで編集中の実績が消えたとき `dropped: true`」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 編集の状態は 1 か所だけ（`S.wlEdit.edit`。別の「編集」・会議の「編集」・「ほかのタスク」を押すと、いまのものを捨てて切り替える）。保存・外すのあと、`open` と `edit` はそのまま残し、`fix` と `add` だけを `null` にして描き直し、フォーカスを、直していた行の［直す］（外した行は、その行の「編集」）へ戻す。`warning` があれば `toast(warning)`。保存の失敗は、既存の実績修正と同じ通知（`toast(e.message)`・`showTfError`）で、入力欄を描き直さない。`S.actFix` は触らない。`render()` のたびと読み直しのあとに `reconcileWl` を通し、`dropped` のときだけ `toast("編集中の内容が見つからないため、未保存の入力を捨てました")`。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。`grep -rn "data-wlfix\|data-wlremove\|data-wladd" plugins/project-lens/src` で、スケジュールの属性（`data-actfixsave` など）と同じ名前を使っていないこと。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 稼働タブで、タスクの実績を足す・直す・外す"`。

---

### Task 7b: 稼働タブ — ［＋ ほかのタスクの実績を足す］

**Files:**
- Modify: `plugins/project-lens/src/ui/views/workload.js`、`plugins/project-lens/src/ui/app.js`
- Test: `tests/workload-view.test.js`

**Interfaces:**
- Consumes: Task 7a の `addWlActual`・`S.wlEdit.other`・入力欄の部品。
- Produces: `data-wlother`（ボタン）、`data-wlotherproj`（プロジェクトの選択）、`data-wlothertask`（タスクの選択）、`data-wlothersave`・`data-wlothercancel`。

- [ ] **Step 1: 失敗するテストを書く** — 「プロジェクトの選択肢に、完了したプロジェクトが出る」「タスクの選択肢に、Done が出て、作業中が出ない」「プロジェクトを変えると、タスクの選択肢が、そのプロジェクトのタスクだけになる」「日付の初期値が、［＋実績を足す］と同じ規則」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 保存は `addWlActual`。保存したあと、そのタスクが期間の表に出るなら、`open` に足して一覧を見せる。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 稼働タブで、ほかのタスクの実績も足せるようにする"`。

---

### Task 7c: 稼働タブ — 会議の実績の表

**Files:**
- Modify: `plugins/project-lens/src/ui/views/workload.js`、`plugins/project-lens/src/ui/app.js`
- Test: `tests/workload-view.test.js`

**Interfaces:**
- Consumes: Task 1 の `periodMeetings`。既存の `setMeetingActual`・`clearMeetingActual`・`meetingActualSpan`（`core/schedule.js`）。
- Produces: 会議の「編集」`data-wlmtg="<id>"`、保存 `data-wlmtgsave`、実績を消す `data-wlmtgclear`、キャンセル `data-wlmtgcancel`（`data-mtgfixsave`・`data-mtgclear` とは別の名前）。

- [ ] **Step 1: 失敗するテストを書く** — 「『会議』の表が、確認済みで参加する会議だけを、日付・開始の昇順で出し、0 件のとき表が出ない」「会議の『編集』を押すと、開始・終了の欄と、保存・実績を消す・キャンセルが出る」「保存・消すのあと、集計の合計と『会議』の表が、同じ画面で更新される」。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 会議の行の編集は、タスクの行の編集と同じ `S.wlEdit.edit`（`kind: "meeting"`）で 1 か所にする。保存の失敗は、タスクの行と同じ通知。
- [ ] **Step 4: 確かめる** — `npm test` が全件 PASS。
- [ ] **Step 5: ビルドしてコミットする** — `git commit -m "feat: 稼働タブで、会議の実績も直せるようにする"`。

---

### Task 8: 実ブラウザの確認

**Files:**
- なし（確認だけ。直す点が出たら、該当の Task のテストを先に足して直す）。

- [ ] **Step 1:** `npm run build` のあと、`scripts/make-demo.mjs` で作ったデモデータ（`demo/`・`demo-many/`。`docs/development.md` の手順）を、Playwright（Chromium）で開く。
- [ ] **Step 2: 受入 1〜10。** ガント・リスト・スケジュール・稼働・設定の各タブで、窓を開く・Tab の巡回・Esc・背景を押しても閉じない・追加して今いるタブにとどまる・「見る」の移動・トーストが 8 秒で消える。窓の日付欄に `2026/12/15` と打って `2026-12-15` に直ること、件名欄の Enter で追加されること、`new KeyboardEvent("keydown", { key: "Enter", isComposing: true })` を送っても追加されないこと。
- [ ] **Step 3: 受入 4（読み直し）。** 窓を開いたまま、外から `data.json` を書き換えて（選んだプロジェクトを「完了」にする）、15 分の更新を起こす（`sync` の更新を直接呼ぶか、ヘッダーの更新ではなくファイルの更新で）。窓と入力が残ること、「追加」で窓の中に「このプロジェクトは使えません」が出て、窓が残り、タスクが増えないこと。
- [ ] **Step 4: 受入 11〜21。** 日・週・月で、Done・完了したプロジェクトのタスクの足す・直す・外す。作業中の「編集」が押せないこと。期間・日を変えると閉じること。開始日 2026-12-28 の週で、列名が「12/28〜1/3の消化率」になること。
- [ ] **Step 5: 受入 27。** 暗い配色と幅 900px 以下で、窓・稼働の表がはみ出さず、文字が読めることを、スクリーンショットで確かめる。
- [ ] **Step 6:** 確かめられなかった項目（実機の日本語入力の変換中の Enter・変換中の Esc・タッチ・スクリーンリーダーの読み上げ・トーストへの Tab・Firefox）を、PR 本文に「未確認」と書く。

---

### Task 9: docs・画像・SPEC・台帳・完了

**Files:**
- Modify: `docs/development/` の `ui-today-todo.md`・`ui-gantt-list.md`・`ui-files.md`・`calculation.md`・`design-decisions.md`、`docs/spec/` の `todo-tab-merge.md`・`daily-tab.md`・`done-lock.md`・`closed-projects-readonly.md`・`start-stop.md`・`forms-inline.md`・`input-forms.md`・`add-popup-workload-actuals.md`（実装に合わせる）、`docs/guide.md`、`README.md`、`docs/images/` の `screens.svg`・`features.svg`・`urgent-flow.svg`、`docs/README.md`、`docs/plans/add-popup-workload-actuals.md`
- Test: `tests/app-source.test.js`、`tests/views.test.js`（言葉の検査が残っていれば）

- [ ] **Step 1: 洗い出す** — `grep -rn "urgentForm\|urgentDraft\|openUrgent\|data-urgent-open\|data-addproject-open\|期間の消化率" docs README.md plugins tests` と、`grep -rln "進捗" docs README.md` で、直す箇所を一覧にする。`docs/development/` は、`CLAUDE.md` の表のとおり、対応するファイルを読んでから直す。
- [ ] **Step 2: docs を直す** — 振る舞い・規則・設計判断を、対応する節に反映し、「なぜそうしたか」を `design-decisions.md` に足す（窓を `body` 直下に置く理由・ロックの例外を引数で渡す理由・完了したプロジェクトの実績では状態を変えない理由・窓の保存失敗の扱い・取り下げた案「0 分のタスクを表から外す」「進捗率の平均」とその理由）。`add-popup-workload-actuals.md` を、実装に合わせる（受入 4 の「保存に失敗したときも窓を残す」→「検査のエラーのとき窓を残す。保存の失敗・競合は既存のバナー」。受入 20 に「完了したプロジェクトのタスクは、実績を足しても状態を変えない」）。古い SPEC は書き換えず、冒頭に「改訂: `add-popup-workload-actuals.md` で、…が変わった」の 1 行を足す。`docs/guide.md`・`README.md` の言葉（「進捗」・「＋ 追加」の動き・稼働の実績の編集）を直す。画像 3 枚は、SVG を直し、PNG に変換して、文字のはみ出しを目で確かめる。
- [ ] **Step 3: 台帳と計画** — `docs/README.md` の SPEC の表と、実装計画の節を直す。この計画の先頭を `状態: 完了` にして、`docs/plans/archive/` へ移す。
- [ ] **Step 4: 確かめる** — `npm run build` → `npm test` が全件 PASS。`grep -rn "urgentForm\|urgentDraft\|openUrgent\|data-urgent-open" docs/development docs/guide.md README.md plugins tests` が 0 件（古い SPEC・`docs/plans/archive/` は、当時の記述として残るので範囲に入れない）。`git diff --stat main -- plugins/project-lens/data/sample.json plugins/project-lens/src/core/schema.js` が空（受入 25）。`docs/development.md` と `docs/development/` のバッククォートで囲んだ名前が、コードに実在することを照合する（`CLAUDE.md` の区切りの作業）。
- [ ] **Step 5: コミットして、PR を作る前に確認する** — `git commit -m "docs: 「＋ 追加」の窓と稼働タブの実績の編集に合わせて、docs・画像・台帳を直す"`。push・PR は、ユーザーに確認してから行う（PR 本文に、直した `docs/development/` のファイル名と節、「未確認」の項目を書く）。
