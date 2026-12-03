状態: 進行中

# 実績の入力とチェックリスト・Done の連動 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 実績を入れるとき、チェックリストのあるタスクは新たに 1 つチェックしないと保存できず、保存後に未チェックが無ければ「Done にする／続ける」を確認する。

**Architecture:** 判定は純関数にして `core/checklist.js` に置く。入力欄の「開いた時点のチェック」は `S.ckBase` に持ち、`render()` の先頭で、開いている入力欄のタスクから更新する。保存後の確認は `S.actAsk` と、画面の先頭に出す 1 つの `.ask`（`views/prio.js` の `actAskHtml`）で出す。Done にする処理は既存の `setStatus` を使う。

**Tech Stack:** JavaScript（ブラウザ、ビルドは `npm run build`）、テストは `node --test`。

**Spec:** `docs/spec/actual-checklist-done.md`

## Global Constraints

- Windows 専用、Node.js 24 以上。`plugins/project-lens/src/` を変えたら `npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` をコミットする（古いと `npm test` が失敗する）。
- 既存のコードの書式・コメントの調子（日本語、1 行の説明）に合わせる。隣のコードは直さない。
- 会議の実績（`setMeetingActual`）、「タスクを完了」（`completeTask`）、一括の実績（`confirmSlotsAsPlanned`）は変えない。
- docs の更新は `CLAUDE.md`（プロジェクト）の「docs の更新方法」に従う。

## Review Focus

- 最初から全部チェック済みのタスクに実績を入れる → 条件なしで保存でき、確認が出る。
- チェックを付けてから外した（正味で新規チェックが無い）→ 保存できない。
- 項目が 0 件のタスク → 条件なしで保存でき、確認が出る。
- 確認が出ている間に項目を足す・チェックを外す → 確認が消える（未チェックが残るため）。
- 既に実績のある予定の枠の「実績を更新」→ 条件も確認も出さない（作り手の判断。仕様書に追記する）。

---

### Task 1: 判定の純関数

**Files:**
- Modify: `plugins/project-lens/src/core/checklist.js`
- Test: `tests/checklist.test.js`

**Interfaces:**
- Produces（後の Task が使う）:
  - `checkBase(t): { done: string[], open: number }` — 入力欄を開いた時点の、チェック済み項目の ID と、未チェックの件数。
  - `actualGate(t, base): string | null` — 保存できなければ理由の文言、できれば `null`。
  - `allChecked(t): boolean` — 未チェックが 0 件（項目が無いタスクも true）。

- [ ] **Step 1: 失敗するテストを書く**（`tests/checklist.test.js` に足す。import に 3 つを足す）
  - `actualGate: 開いた時点で未チェックがあり、新しくチェックしていなければ文言を返す`: `t = { checklist: [{id:"c1",done:false},{id:"c2",done:false}] }`、`base = checkBase(t)` → `actualGate(t, base)` が `"チェックリストの項目を、1 つ以上チェックしてから保存してください"`。
  - `actualGate: 新しく 1 つチェックすれば null`: c1 を `done: true` にして `null`。
  - `actualGate: チェックして外した（正味で新規なし）は文言`: c1 を true にして false に戻して、文言。
  - `actualGate: 開いた時点で未チェックが 0 件なら、何もしなくても null`: 全部 done、項目なし（`{}`）の両方。
  - `actualGate: 開いたあとに足した未チェックの項目は、開いた時点の状態を変えない`: 全部 done で開き、c2（未チェック）を足しても `null`。
  - `allChecked: 未チェックが 0 件なら true。項目なしも true。1 件でも未チェックなら false`。

- [ ] **Step 2: 失敗を確かめる** — Run: `node --test tests/checklist.test.js` / Expected: FAIL（`checkBase` などが未定義）。

- [ ] **Step 3: 実装** — `checklist.js` に上の 3 つを足す。`checkBase` は `checklistCount(t).open` と `checklistOf(t)` のうち `done` の ID から作る。`actualGate` は、`base.open === 0` なら `null`、そうでなければ今チェック済みの項目に `base.done` に無い ID が 1 つでもあれば `null`、なければ上の文言。

- [ ] **Step 4: 通ることを確かめる** — Run: `node --test tests/checklist.test.js` / Expected: PASS。

- [ ] **Step 5: Commit** — `git add tests/checklist.test.js plugins/project-lens/src/core/checklist.js && git commit -m "feat: 実績の保存の条件と確認の判定を足す"`

---

### Task 2: 実績の入力欄（スケジュール）にチェックリストを出す

**Files:**
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（`actualForm`、その直前に新しい関数）
- Test: `tests/views.test.js`

**Interfaces:**
- Consumes: `checklistEditorHtml(t)`（`views/checklist.js`）。
- Produces:
  - `actualFormTask(data, ctx): Task | null`（`schedule.js` から export）— `actualForm` と同じ `ctx`（`{ selSess, add, draft, today, now }`）を受け、いま入力欄が書く先のタスクを返す。予定の枠から入れる欄（`fromPlan`）は、その枠のタスク。「＋ 実績を追加」は、`ctx.draft?.key === "add"` の `ctx.draft.task` のタスク、なければ Done・Cancelled 以外の先頭のタスク（`<select>` の初期の選択と同じ）。欄が出ないときは `null`。

- [ ] **Step 1: 失敗するテストを書く**（`tests/views.test.js`。既存の `actualForm:` のテストと同じ読み込み・`sched` を使う）
  - `actualForm: チェックリストのあるタスクの枠から入れる欄に、チェックの編集欄（data-ckbox）を出す。無いタスクでは出さない`。
  - `actualForm: 「実績を追加」は、選んだタスク（下書きの task）のチェックの編集欄を出す。下書きが無ければ、先頭のタスクの`。
  - `actualFormTask: 欄が出ないとき（選択なし）は null。出るときは、欄が書く先のタスク`。
  - `actualForm: 実績（actual）を持つ予定の枠の「実績を更新」の欄には、チェックの編集欄を出さない`（仕様: 更新は対象外）。

- [ ] **Step 2: 失敗を確かめる** — Run: `node --test tests/views.test.js` / Expected: FAIL。

- [ ] **Step 3: 実装** — `actualFormTask` を作り、`actualForm` の先頭の判定（`fromPlan`・`ctx.add`）を、これを使う形に直す。`<div class="actform">` の中の、ボタン行の前に、`checklistEditorHtml(task)` を足す（タスクにチェックリストがあるときだけ。`fromPlan` で `s.actual` があるときは足さない）。タスクの選び方は 1 か所（`actualFormTask`）にする。

- [ ] **Step 4: 通ることを確かめる** — Run: `node --test tests/views.test.js` / Expected: PASS（既存の `actualForm:` のテストも通る）。

- [ ] **Step 5: Commit** — `git add tests/views.test.js plugins/project-lens/src/ui/views/schedule.js && git commit -m "feat: スケジュールの実績の入力欄にチェックリストを出す"`

---

### Task 3: 保存後の確認の部品

**Files:**
- Modify: `plugins/project-lens/src/ui/views/prio.js`（`doneAskHtml` の隣）
- Test: `tests/views.test.js`

**Interfaces:**
- Consumes: `allChecked`（Task 1）、`checklistEditorHtml`、`futurePlanned(data, taskId, now)`（既存。`prio.js` が既に使っていなければ import する）。
- Produces: `actAskHtml(data, ask, now): string` — `ask` は `{ id }` か `null`。次の場合は空文字: `ask` が `null`、タスクが無い、Done・Cancelled、`allChecked` が false（確認を出している間に項目が増えた・チェックが外れた）。出すとき: `<div class="ask" role="alert" style="max-width:none">`（`doneAskHtml` と同じ作り）で、次を並べる。
  - 文言: `「{件名}」の実績を保存しました。` ＋ チェックリストがあれば `チェックリストはすべて済みです。` なければ `チェックリストはありません。` ＋ `Done にしますか？`。
  - 未来の予定の枠が N 件あれば `Done にすると、未来の予定の枠 N 件を解除します。`。
  - チェックリストがあるときは `checklistEditorHtml(t)` と、「続けるなら、項目を足せます（足すと、この確認は閉じます）」の注記。
  - ボタン: `<button class="btn primary" data-actdone="{id}">Done にする</button>`、`<button class="btn" data-actkeep>続ける</button>`。

- [ ] **Step 1: 失敗するテストを書く**
  - `actAskHtml: チェックリストなしのタスクは、文言「チェックリストはありません」と data-actdone・data-actkeep を出し、チェックの編集欄は出さない`。
  - `actAskHtml: 全部チェック済みのタスクは、文言「すべて済みです」と data-ckbox（追加欄）を出す`。
  - `actAskHtml: 未チェックが残る・Done のタスク・ask が null は空文字`。
  - `actAskHtml: 未来の予定の枠があれば、解除する件数を出す`。

- [ ] **Step 2: 失敗を確かめる** — Run: `node --test tests/views.test.js` / Expected: FAIL。

- [ ] **Step 3: 実装** — `actAskHtml` を `prio.js` から export する。

- [ ] **Step 4: 通ることを確かめる** — Run: `node --test tests/views.test.js` / Expected: PASS。

- [ ] **Step 5: Commit** — `git add tests/views.test.js plugins/project-lens/src/ui/views/prio.js && git commit -m "feat: 実績の保存後の Done の確認の部品を足す"`

---

### Task 4: app.js の配線（条件・確認・Done）

**Files:**
- Modify: `plugins/project-lens/src/ui/app.js`
- Test: `tests/app-source.test.js`（既存の、ソースの文字列を検査する書き方に合わせる）

**Interfaces:**
- Consumes: Task 1〜3 の関数（`checkBase`・`actualGate`・`allChecked`・`actualFormTask`・`actAskHtml`）。
- Produces: 状態 `S.ckBase = { id, done, open } | null`、`S.actAsk = { id } | null`（どちらもメモリのみ。`S` の初期値に足し、コメントで意味を書く）。

- [ ] **Step 1: 失敗するテストを書く**（`app-source.test.js`。`fnSource`・`src` を使う）
  - `app.js: render() の先頭で、入力欄のタスクが変わったときだけ S.ckBase を checkBase で作り直し、欄が無ければ null にする`（`render` の全文に `actualFormTask`・`S.ckBase`・`checkBase` を含む）。
  - `app.js: 入力欄のタスクは、スケジュールでは actualFormTask、ToDo では S.tdOpen（モードによらず）で決める`。
  - `app.js: 予定の枠の実績の保存（初回のみ）と「＋ 実績を追加」の保存は、apply の前に actualGate を呼び、文言があれば toast して return（下書きは残す）`。更新（`had`）は呼ばない。
  - `app.js: 「今日の分を完了」の保存は、apply の前に actualGate を呼ぶ。「タスクを完了」では呼ばない`。
  - `app.js: 3 つの保存の成功で、完了していないタスクが allChecked なら S.actAsk = { id } を、render の前に立てる`（更新は立てない）。
  - `app.js: data-actdone は、S.actAsk を外し、未来の予定の枠を futurePlanned で数え直して setStatus(id, "Done", 枠の ID の配列) を呼ぶ。data-actkeep は S.actAsk を外して render`。
  - `app.js: renderBody は、画面の本体の前に actAskHtml を付ける`。
  - `app.js: 実績の入力欄のタスクの <select>（data-ac="task"）を変えたら、下書きへ写したあと render する`（チェックの編集欄を出し直すため）。
  - `app.js: 画面（タブ）を切り替えるときは S.actAsk を外す`。

- [ ] **Step 2: 失敗を確かめる** — Run: `node --test tests/app-source.test.js` / Expected: FAIL。

- [ ] **Step 3: 実装**（`app.js`）
  - `S` に `ckBase`・`actAsk` を足す。
  - `render()` の先頭（`sync.rendered()` の後）で、入力欄のタスクを決め（スケジュール画面: `actualFormTask(S.data, { selSess: S.selSess, add: S.actAdd, draft: S.actDraft, today, now: clock() })`、ToDo 画面: `S.tdOpen` のタスク）、その ID が `S.ckBase?.id` と違うときだけ `S.ckBase = { id, ...checkBase(task) }`（欄が無ければ `null`）。
  - `renderBody` を、本体を返す関数と、`actAskHtml(S.data, S.actAsk, clock())` を前に付けて返す関数に分ける（`!S.data` のときは付けない）。
  - 保存 3 か所（`data-actsave` の枠の経路・「追加」の経路、`data-tdsave` の `today` の経路）: apply の前に、`const t = タスク; const why = actualGate(t, S.ckBase); if (why) { toast(why); return; }`。成功したら、タスクを今のデータで引き直し、`!isClosed(t) && allChecked(t)` のとき `S.actAsk = { id: t.id }`。枠の経路は `had` のとき、条件も確認も飛ばす。成功後の `clearSel()` で消されないよう、`S.actAsk` は `clearSel()` の後に立てる。
  - `[data-actdone]` と `[data-actkeep]` のクリック処理（`[data-doneno]` の近く）。
  - `change` の処理（`el.dataset.ac !== undefined` の中）: `el.dataset.ac === "task"` のとき、下書きを写したあとに `render()`。
  - 画面（タブ）を切り替える箇所（`S.screen =` を `grep` で探す）で、`S.pendingDone = null` と同じように `S.actAsk = null`。

- [ ] **Step 4: 通ることを確かめる** — Run: `npm run build && npm test` / Expected: 全て PASS（ビルド済みの HTML が古いと失敗するので、先にビルドする）。

- [ ] **Step 5: 実機で確かめる**（Playwright。`docs/development/ui-today-todo.md` の「確認したこと」と同じ手順: `?today=2026-11-25&time=10:15`、デモデータを `showOpenFilePicker` の差し替えで読み込む）
  - チェックのあるタスクの始まった予定の枠で、チェックなしの「実績を保存」→ 理由が出て保存されない。1 つチェックして保存 → 保存され、未チェックが残れば確認は出ない。
  - 最後の 1 つをチェックして保存 → 確認が出る。「Done にする」で Done。「続ける」で閉じる。確認の中で項目を足すと確認が消える。
  - チェックの無いタスクの「＋ 実績を追加」→ 保存後に確認が出る。
  - 「今日の分を完了」で同じ。
  - 確認した結果を、Task 5 の docs に書く（確認していないものは「未確認」）。

- [ ] **Step 6: Commit** — `git add tests/app-source.test.js plugins/project-lens/src plugins/project-lens/assets/project-lens.html && git commit -m "feat: 実績の保存にチェックの条件と Done の確認を足す"`

---

### Task 5: 文書と仕上げ

**Files:**
- Modify: `docs/spec/actual-checklist-done.md`、`docs/development/ui-today-todo.md`、`docs/development/design-decisions.md`、`docs/README.md`（変更なしなら触らない）
- Move: `docs/plans/actual-checklist-done.md` → `docs/plans/archive/actual-checklist-done.md`（先頭の `状態:` を `完了` にする）

- [ ] **Step 1: 仕様書に追記** — 「動作」に「既に実績のある予定の枠の更新は、条件も確認も対象外」を足し、「対象にしないもの」にも書く（作り手の判断として）。
- [ ] **Step 2: 開発者向け文書** — `ui-today-todo.md`（実績の入力欄と「今日の分を完了」の節）に、チェックの編集欄・保存の条件・保存後の確認（`S.ckBase`・`S.actAsk`・`actAskHtml`・`data-actdone`・`data-actkeep`）を書く。`design-decisions.md` に 1 項目: 「なぜ黙って Done にせず確認を挟むか（棚卸しの機会）」「チェックの無いタスクも毎回聞く（利用者の判断）」と、見送った案（黙って自動 Done、「タスクを完了」の欄に一本化）。Task 4 で確認したことと、未確認のことを書く。
- [ ] **Step 3: 参照の確認** — `grep -rn "actAsk\|ckBase\|actualGate" docs/` で、書いた名前がコードにあることを照合する。
- [ ] **Step 4: SPEC・台帳・計画** — SPEC がコードの動作と合っていることを確認する。この計画の `状態:` を `完了` にして `docs/plans/archive/` へ移す。`docs/README.md` の台帳を確認する（`plans/archive/` は載せなくてよい）。
- [ ] **Step 5: 全体の確認** — Run: `npm run build && npm test` / Expected: 全て PASS、`git status` に `assets/project-lens.html` の差分が残らない。
- [ ] **Step 6: Commit** — `git add docs && git commit -m "docs: 実績とチェックリスト・Done の連動を書く"`

PR の本文には、`docs/development/` の直したファイル名と節の名前を書く（プロジェクトの `CLAUDE.md` の規則）。
