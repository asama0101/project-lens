状態: 未着手

# スケジュールタブの日表示の作り替え・会議の手動追加の廃止 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/daily-tab.md`）の流れ 1〜8 と受入条件 1〜16 を、動くアプリにする。
**進め方:** 会議の入口の廃止（タスク 1・2）→ 週表示の右の列（タスク 3）→ 日表示の配置と既定（タスク 4）→ 右の領域を見ている日へ追従（タスク 5）→ 過去・未来の操作（タスク 6）→ 文書・図・実ブラウザ（タスク 7）。同じファイル（`app.js`・`views/schedule.js`・`views/todo.js`・`theme.css`）を順に触るので、この順で 1 つずつ進める。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium）。
**SPEC:** `docs/spec/daily-tab.md`（「流れ N」「受入 N」は、その番号）。見た目は `docs/mock/daily-tab.html`。行番号は 2026-12-05 時点の目安で、ずれたら関数名・属性名で探す。
**ブランチ:** `docs/daily-tab-spec`（SPEC のコミットがある。この続きに積む）。

## 全体の制約

- `npm test` が全部通ってから、各タスクをコミットする。
- `plugins/project-lens/src/` を変えたら、`npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` も同じコミットに入れる。古いと `npm test` が失敗する。
- データ形式（`source` の値を含む）・`src/core/schema.js`・`data/sample.json`・取り込みが手入力の会議を変えない規則は、変えない。`core/schedule.js` の `addMeeting`・`updateMeeting`・`deleteMeeting` は変えない（止めるのは画面だけ。流れ 6）。
- `showPrio` のキー（`prefs.js` の `DEFAULT_PREFS`）は残し、保存済みの値を壊さない（流れ 5）。
- 週・日の選択（`S.sview`）は保存しない。起動時に最初に開くタブの設定（`loadStartup`）は変えない（受入 16）。
- 足さない: 新しいタブ・時間帯の絞り込み・合計／次の予定などの情報・日表示の候補の週の移動・週表示の催促の件数・会議を手で足す入口（非目標）。
- 文言は SPEC のとおり: 「この日のタスク」「この週のタスク候補」「この日の分を完了」「この日へ」「まだ始まっていない日です」「手で追加した会議です。件名と時間は変更できません。」「候補の行を、カレンダーへドラッグすると、その時刻に予定の枠を置けます。」。
- 内部名（`todo.js`・`renderSideFull`・`S.todoWeek`・`data-td*`・`tdMode` の値 `"today"`）は変えない（`ui-today-todo.md` の既存の方針）。
- docs: 振る舞いを変えたタスクは、同じタスクの中で `docs/development/` の対応する節を直す。名前・数を変えたら `grep -rn "<旧名>" docs/development docs/guide.md` が 0 件になるまで完了にしない。`docs/development/` に日付・版番号・PR 番号・「以前は〜」を書かない。動作確認していないことは「未確認」と書く。新しく決めた「なぜ」は `design-decisions.md` に 1 項目、見送った案は理由つきで書く。
- 編集した docs と `git commit` は、別のシェルコマンドで実行する（フックの都合）。コミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。push はしない。PR を作るときは、本文に「`docs/development/` の直したファイル名と節の名前」を書く。
- 廃止した振る舞いのテスト（会議を足す・手で足した会議の件名や時刻を直す・削除する・ドラッグで動かす・週表示の「今日のタスク」「催促」・取っ手・`showPrio`）は、そのタスクの中で消すか、新しい仕様の期待に書き換える。`core` の `addMeeting` のテスト（`tests/schedule.test.js`）は残す。

## レビューで見る点（SPEC が暗に求めるが、受入条件のテストに直接は出ない入力）

1. 見ている日が月・年の境目の週（2026-11-01（日）→ 週 10/26〜11/1、2027-01-01（金）→ 週 2026-12-28〜2027-01-03）で、候補の週が、今日の週や `S.todoWeek` のままずれない（タスク 5 のテスト）。
2. 見ている日に枠のあるタスクが 0 件のとき、「この日のタスク」に案内が出て、ドロップ先（`data-tddrop`）は残る（タスク 5 のテスト）。
3. 保留・完了のプロジェクトのタスクに、見ている日の枠があっても、「この日のタスク」に出ない（`todayTasks` の `isTaskInactive`。カレンダーには表示だけ残る）（タスク 5 のテスト）。
4. 手で足した会議（`source: "manual"`。プロジェクト・参加しない・実績を持つ）が、予定表の取り込み（`syncMcpEvents`）の前後で 1 つも変わらない（タスク 2 のテスト）。
5. 保存済みの設定が古い（`showPrio: false`）ままでも、週表示の右の列と日表示の右の領域が出る（タスク 3・4 のテスト）。

---

### Task 1: 会議を手で足す入口と下書きをなくす　流れ 6（入口・整理するもの）・受入 13（前半）・14（コード）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（`renderSchedule` の操作の行の `<button class="btn" data-mtgadd>＋ 会議を追加</button>`、`meetingForm` の `draft`・`isNew` の分岐と `data-mtgsave`・`data-mtgcancel`、`meetingActualBox` の `ctx.mtgDraft`、`mtgCtx` の `mtgDraft`、JSDoc の `opts.mtgDraft`）
- Modify: `plugins/project-lens/src/ui/app.js`（`S` の初期値 `mtgDraft`（13 行目）、`scheduleOpts` の `mtgDraft`（56 行目）、`clearSel`（473 行目）、`openMeetingDraft`（547〜556 行目）、`render` の `#filebar` のメニュー（123 行目。`data-mtgadd-open` の項目と、ボタンの `title` の「会議・」）、`filebar` のクリック（572 行目）、外側のクリック（606・629 行目の `S.mtgDraft` と `[data-mtgadd]`）、枠・会議を押したとき（876・878 行目の `S.mtgDraft = null`）、`data-mtgadd`・`data-mtgsave`・`data-mtgcancel` の処理（879〜886 行目）、入力の `data-mt` の `S.mtgDraft` の分岐（1228〜1244 行目）、Escape（1632 行目））
- Modify: `plugins/project-lens/src/ui/theme.css`（387 行目のコメント「タスク追加・会議を追加・プロジェクトを追加」→「タスク追加・プロジェクトを追加」）
- Test: `tests/views.test.js`、`tests/app-source.test.js`
- Docs: `docs/development/ui-today-todo.md`（「今日のタスクとスケジュール」の「タスク追加」の項目、同じ節の「確認したこと（「＋ 追加」のメニューとタスク追加…）」、「時間の軸」の固定の段の並び、「実績の欄」の「追加中の会議には出さない」）、`docs/development/design-decisions.md`

**Interfaces:**
- Produces: `meetingForm(data, ctx)`・`meetingActualBox(data, ctx)` の `ctx` は `{ selMtg, actDraft, now }`（`mtgDraft` なし）。ヘッダーのメニューは `data-urgent-open`・`data-addproject-open` の 2 項目。`S.mtgDraft`・`openMeetingDraft`・`data-mtgadd`・`data-mtgadd-open`・`data-mtgsave`・`data-mtgcancel` は、`src/` に無い。`renderCal()` は残す（会議の入力欄の部分の描き直しで使う）。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js` に `test("renderSchedule: 操作の行に「＋ 会議を追加」が無い（週・日）")`: `for (const view of ["week", "day"])` で `renderSchedule(load(), TODAY, { view, date: TODAY, now: NOW })` が `data-mtgadd` も `会議を追加` も含まない。
  - `views.test.js` に `test("meetingForm: 会議を選んだときの欄に「追加」「キャンセル」（data-mtgsave・data-mtgcancel）が無い")`: `mtgslotOf(renderSchedule(load(), TODAY, { view: "day", date: TODAY, now: NOW15, selMtg: "m2" }))` が `data-mtgsave`・`data-mtgcancel` を含まず、`data-mtgclose` を含む。
  - `app-source.test.js` に `test("app.js: 会議を手で足す入口と下書きが無い。メニューはタスク追加・プロジェクトを追加の 2 項目")`: `assert.doesNotMatch(src, /mtgDraft|openMeetingDraft|data-mtgadd|data-mtgsave|data-mtgcancel/)`。`assert.match(src, /<div class="pop" role="menu"><button role="menuitem" data-urgent-open>タスク追加<\/button><button role="menuitem" data-addproject-open>プロジェクトを追加<\/button><\/div>/)`。`schedule.js` と `theme.css` の本文も `/会議を追加|mtgadd|mtgDraft/` に当たらない。
  - 同じファイルに `test("app.js: 下書きが無くても、会議の選択は Escape・外側のクリックで外れる")`: Escape の行が `/e\.key === "Escape" && S\.screen === "schedule" && \(S\.selSess \|\| S\.selMtg \|\| S\.urgentDraft \|\| S\.taskEdit\)\) \{ clearSel\(\); render\(\); \}/` に当たる。外側のクリック（キャプチャ）の条件が `!(S.selSess || S.selMtg || S.urgentDraft || S.taskEdit)` を含む。
  - 既存のテストを直す: `views.test.js` の 600・935・3085 行目付近の `mtgDraft` を渡す assert を消す。2302 行目付近の操作の行の鍵の列から `"data-mtgadd"` を外す。`app-source.test.js` の 1360・1367〜1374 行目付近（メニューの 3 項目・`openMeetingDraft` の結線）を、新しいテストに置き換えて消す。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js` → 新しいテストが FAIL。
- [ ] **Step 3: 実装**: 上の Files の箇所を消す。`meetingForm` は、選んだ会議（`data.events` の `ctx.selMtg`）だけを描き、無ければ `""`。`aria-label` は「会議の編集」。`lock` の判定（`m.source === "mcp"`）は、このタスクでは変えない（タスク 2）。`data-mt` の入力の処理は、`S.mtgDraft` の分岐だけを消し、選んだ会議の `updateMeeting` は残す。
- [ ] **Step 4: テストが通る** `node --test tests/views.test.js tests/app-source.test.js` → `# fail 0`
- [ ] **Step 5: docs を直す**: `ui-today-todo.md` の「タスク追加」を、メニュー 2 項目・「プロジェクトの追加は `addProjectNow`」に直し、`openMeetingDraft` を消す。「確認したこと（「＋ 追加」のメニュー…）」の「メニューに 3 項目」「会議の入力欄が開き」を、今の 2 項目に直し、2 項目のメニューの実ブラウザでの確認は「未確認」と書く（タスク 7 で確かめて直す）。固定の段の並び（「参加しない会議・会議を追加・週/日」）から「会議を追加」を消す。`design-decisions.md` に 1 項目: 「会議を手で足す入口（操作の行とヘッダーのメニュー）を、両方なくした」。理由: 会議は予定表の取り込みだけで入れる（利用者の判断）。見送った案: ヘッダーのメニューだけを残す（利用者が、両方の廃止を選んだ）。分かっている性質: 取り込みが使えない環境では、会議を足せない（SPEC のリスク）。
- [ ] **Step 6: ビルドと全体のテスト** `npm run build` のあと `npm test` → `# fail 0`
- [ ] **Step 7: コミット** `git add` で `plugins/project-lens/src/ui/views/schedule.js plugins/project-lens/src/ui/app.js plugins/project-lens/src/ui/theme.css plugins/project-lens/assets/project-lens.html tests/views.test.js tests/app-source.test.js docs/development/ui-today-todo.md docs/development/design-decisions.md` を足し、`feat: 会議を手で足す入口（操作の行・ヘッダーのメニュー）をなくす`

---

### Task 2: 手で足した会議を、取り込んだ会議と同じ扱いにする　流れ 6（扱い・source の分岐）・受入 13（後半）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（`meetingForm` の `lock`・「会議を削除」（`data-delsel`）・注記、`meetingBlock` の `manual`（`draggable`・`data-dragmtg`・`data-rzm` のつまみ）、`renderSchedule` の `delLabel`・`delOk`）
- Modify: `plugins/project-lens/src/ui/dnd.js`（`planDropAt` の `drag.kind === "mtg"` の分岐と `updateMeeting` の import、冒頭の JSDoc の `"mtg"`）
- Modify: `plugins/project-lens/src/ui/app.js`（`deleteSelected` の会議の分（478〜482 行目）、dragstart の `data-dragmtg`（1361・1363 行目）、下端のドラッグの `[data-rzm]` と `isMtg` の分岐（1494〜1517 行目）、会議を押したときの `!q("[data-rzm]")`（878 行目）、入力の `data-mt` の `start` の分岐と日付・時刻の空の検査（1231〜1245 行目））
- Test: `tests/views.test.js`、`tests/app-source.test.js`、`tests/dnd.test.js`、`tests/schedule.test.js`
- Docs: `docs/development/ui-today-todo.md`（「会議と稼働」、「今日のタスクとスケジュール」の「削除の確認」・ドラッグの `showTip`・「確認したこと（ドラッグだけの配置…）」）

**Interfaces:**
- Consumes: タスク 1 の `meetingForm(data, ctx)`（`ctx` に `mtgDraft` なし）。
- Produces: `planDropAt(data, drag, { date, at }, now)` の `drag.kind` は `"sess" | "task"` だけ。会議のブロックは、どの `source` でも `draggable`・`data-dragmtg`・`data-rzm` を持たない。`deleteSelected` は会議を消さない。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js` に `test("meetingForm: 手で足した会議を選ぶと、件名・日付・開始・終了が disabled、「会議を削除」が無く、注記は手で追加した会議の文。プロジェクト・参加しないは使える")`: `const f = mtgslotOf(renderSchedule(load(), TODAY, { view: "day", date: TODAY, now: NOW15, selMtg: "m2" }))`。`for (const k of ["title", "date", "start", "end"])` で `data-mt="${k}"` の要素に `disabled` がある（`dateInputHtml` は `data-mt="date" disabled` を attrs に持つ）。`data-mt="projectId"`・`data-mt="skip"` の要素に `disabled` が無い。`!f.includes("data-delsel")`。`f.includes("手で追加した会議です。件名と時間は変更できません。")`。`!f.includes("予定表から取得した会議です")`。`!f.includes("ドラッグして移動")`。始まった会議なので `f.includes('data-mtgact="m2"')`（実績の欄が出る）。`selMtg: "m1"`（mcp）では、注記が「予定表から取得した会議です。」で始まる今の文のまま。
  - `views.test.js` に `test("renderSchedule: 会議を選んでも、操作の行の削除ボタンは押せない（data-delsel が disabled）")`: `selMtg: "m2"` と `"m1"` の両方で、`/<button class="btn danger" data-delsel disabled>/` に当たり、ボタンの文字に `会議「` が無い。
  - 既存のテストを直す: `views.test.js` の 636〜646・648〜665 行目付近の「手動の会議はドラッグ・伸縮できる」を、`m2` も `!b.includes("draggable") && !b.includes("data-dragmtg") && !h.includes('data-rzm="m2"')` に反転し、テスト名も直す。693 行目付近の「手入力の会議だけドラッグ可」を「どの会議もドラッグ・伸縮できない」に直す。2458〜2463 行目付近の `m2` の HTML の期待から ` draggable="true" data-dragmtg="m2"` と `<i class="rz" data-rzm="m2" …></i>` を外す。
  - `dnd.test.js`: 41〜48 行目付近の `planDropAt(mtg)` のテストを消し、`test("dnd.js: 会議の移動（kind mtg・updateMeeting）を持たない")` を足す（`readFileSync` で `dnd.js` を読み、`/updateMeeting|kind === "mtg"|配置済みの枠と重なっています/` に当たらない）。
  - `app-source.test.js` に `test("app.js: 会議のドラッグ・下端のドラッグ・削除の結線が無い")`: `assert.doesNotMatch(src, /data-dragmtg|data-rzm|deleteMeeting\(|kind: "mtg"/)`。下端のドラッグは `e.target.closest("[data-rz]")`。713・735・1621 行目付近の `[data-rz],[data-rzm]` を期待する既存のテストは、`[data-rz]` に直す。
  - `schedule.test.js` に `test("syncMcpEvents: 手で足した会議（プロジェクト・参加しない・実績つき）は、範囲内でも、同じ件名・時刻の取得があっても、取り込みの前後で変わらない")`: `const m = ev("10:00", "11:00", { id: "m9", title: "定例", projectId: "AA", projectBy: "manual", skip: true, confirmed: true, actual: { start: "10:05", end: "10:50" } })`。`syncMcpEvents(base([m]), [{ externalId: "x", title: "定例", date: "2026-10-20", start: "10:00", end: "11:00" }], { start: "2026-10-19", end: "2026-10-25" })` の `events.find((e) => e.id === "m9")` が `m` と `deepEqual`。取得した会議は別の 1 件（`source: "mcp"`）として足される（二重に出る。SPEC のリスクのとおり）。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js tests/dnd.test.js tests/schedule.test.js` → 新しいテストと直したテストが FAIL（`syncMcpEvents` のテストは、コアを変えないので最初から PASS でよい）。
- [ ] **Step 3: 実装**
  - `meetingForm`: `lock` は常に `"disabled"`（件名・日付・開始・終了）。ボタンは「閉じる」（`data-mtgclose`）だけ。注記は `m.source === "mcp"` なら今の文、それ以外は `<p class="note" …>手で追加した会議です。件名と時間は変更できません。</p>`。
  - `meetingBlock`: `draggable`・`data-dragmtg`・`<i class="rz" data-rzm>` を出さない。`title` の「(予定表から取得)」は、今の条件（`source` が `manual` でないとき）のまま。
  - `renderSchedule`: `delLabel` は `selSess ? 「…」の枠を削除 : "枠を選んで削除"`、`delOk = !!selSess`。
  - `app.js`: `deleteSelected` は、`S.selMtg` なら、mcp は今の通知、`manual` は「手で追加した会議は削除できません。出席しない会議は「参加しない」にしてください」を出して戻る（`deleteMeeting` を呼ばない）。dragstart・下端のドラッグ・会議を押したときの `data-rzm` の参照を消す。`data-mt` の入力は、件名・日付・開始・終了が無効になったので、`start` の分岐と空の検査を消し、`projectId`・`skip` の `updateMeeting` だけを残す。
  - `dnd.js`: `mtg` の分岐と、その中だけで使う重なりの判定・`updateMeeting` の import を消す。
- [ ] **Step 4: テストが通る** 同じコマンド → `# fail 0`
- [ ] **Step 5: docs を直す**: `ui-today-todo.md` の「会議と稼働」の先頭を「会議（予定表から取得したもの・手で足した既存のもの）は、「参加しない」とプロジェクトと、始まった会議の実績だけ変更できる。件名・日付・時刻の変更・削除・ドラッグでの移動と長さの変更はできない」に直す。同じ節の「手入力の会議の編集」「手入力の会議はドラッグできる」「手入力の会議はまたドラッグできる」を消す。「削除の確認」の「手動の会議の削除は…」を消す。`showTip` の項目の「会議」を消す。「確認したこと（ドラッグだけの配置…）」の「手入力の会議（別の日へ）をドラッグで動かせること」は、廃止した操作の記録なので、その文を消す。
- [ ] **Step 6: ビルドと全体のテスト** `npm run build` → `npm test` → `# fail 0`
- [ ] **Step 7: コミット** 変えた src・`assets/project-lens.html`・4 つのテスト・`docs/development/ui-today-todo.md` を `git add` し、`feat: 手で足した会議を、取り込んだ会議と同じ扱いにする`

---

### Task 3: 週表示の右の列を「この週のタスク候補」だけにし、取っ手と showPrio の結線をなくす　流れ 4・5・受入 10

**Files:**
- Modify: `plugins/project-lens/src/ui/views/todo.js`（`todoParts`・`row` に週表示用の簡素な行、`renderWeekSide` を足す）
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（`renderSchedule` の戻り値（342 行目）、`renderSideToggle` の import と `opts.showPrio`（310・341・342 行目））
- Modify: `plugins/project-lens/src/ui/views/prio.js`（`renderSideToggle`（77〜79 行目）を消す）
- Modify: `plugins/project-lens/src/ui/app.js`（`scheduleOpts` の `showPrio`、`[data-pref]` のクリック（614 行目）、`focusSelector` の `d.pref`（198 行目）、`togglePref` の JSDoc（494 行目）から「この週のタスク候補を閉じる」の説明を消す。`S.pendingDone = null` は残す）
- Modify: `plugins/project-lens/src/ui/prefs.js`（`DEFAULT_PREFS` の `showPrio` に「スケジュールでは使わない。保存済みの値を壊さないためキーを残す」の注記だけ）
- Modify: `plugins/project-lens/src/ui/theme.css`（63 行目 `@media(max-width:860px){.cols{…}}` を消す、247 行目 `.cols` を `minmax(0,1fr) clamp(260px,22vw,340px)` に、396〜400 行目の `.cols.one`・`.side-toggle` を消して `@media(max-width:900px){.cols{grid-template-columns:minmax(0,1fr)}}` を残す、583 行目を `#view .cols>.side{margin-top:8px}` に）
- Test: `tests/views.test.js`、`tests/app-source.test.js`、`tests/prefs.test.js`（変えない。キーが残ることを、今の期待で確かめ続ける）
- Docs: `docs/development/ui-gantt-list.md`（「全体」の保存する表示設定・右の列の開け閉め・取っ手の矢印）、`docs/development/ui-today-todo.md`（「スケジュール画面の右の列」の先頭と「移動」、「時間の軸」の「右の列の開け閉めは…」）、`docs/development/calculation.md`（候補の週の行）

**Interfaces:**
- Consumes: タスク 1・2 のあとの `renderSchedule`（操作の行に `data-mtgadd` なし）。
- Produces:
  - `renderWeekSide(data: Data, today: string, opts: { week: string, now: {date, time} }): string`（`views/todo.js`。`export`）。出力は `<div class="side full wkside"><section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>` + 週の移動（`todoParts` の `nav`。`data-tdweek`・`data-tdweek-today`）+ 一覧 + `<p class="note" style="margin:10px 0 0">候補の行を、カレンダーへドラッグすると、その時刻に予定の枠を置けます。</p></section></div>`。
  - 週表示の行: 未完了の行は `draggable="true" data-dragtask="<ID>"`（`data-tdrag` は付けない）。「今日へ」（`data-tdplan`）・「編集」（`data-tdedit`）・「完了」（`data-tdopen`）・入力欄を出さない。登録済みの組（`regdRow`）に分けず、未完了の行は 1 つの一覧（`rankTasks` の順）、完了の組は今のまま末尾。
  - `todoParts(data, today, opts)` の `opts.plain: boolean`（内部。`true` が週表示の行）。
  - `renderSchedule(data, today, opts)` は `opts.showPrio` を読まない。週表示は `<div class="cols"><section class="panel">…</section>${renderWeekSide(data, today, { week: opts.side?.week ?? weekStartOf(date), now })}</div>`。日表示は、このタスクでは今の `renderSideFull` を `.cols` の 2 列目に置いたまま（取っ手だけ外す）。編集欄の `todayIds` は、週表示は `new Set()`、日表示は `new Set(todayTaskIds(data, today))`。
  - `prio.js` は `renderSideToggle` を `export` しない。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js` に `test("renderWeekSide: 「この週のタスク候補」だけ。今日のタスク・催促・今日へ・編集・完了・取っ手が無く、週の移動と注記がある")`: 催促の対象を足した `tdData()`（`AA-0003` を `status: "Waiting", waitingOn: { party: "A", since: "2026-10-01", expected: "2026-10-10" }` にする）で `renderWeekSide(d, TODAY, { week: TD_WEEK, now: TD_NOW })` が、`id="h-rk"`・`data-tdweek="-1"`・`data-tdweek-today`・「候補の行を、カレンダーへドラッグすると、その時刻に予定の枠を置けます。」を含み、`id="h-td"`・`data-tddrop`・`aria-label="催促"`・`data-tdplan`・`data-tdedit`・`data-tdopen`・`data-tdrag`・`data-pref`・`side-toggle`・`<h3>今日のタスクに登録済み` を含まない。
  - `views.test.js` に `test("renderWeekSide: 未完了の行は data-dragtask でカレンダーへドラッグできる。完了の組の行はドラッグできない")`: `AA-0001`・`AA-0002`（今日に枠がある）・`AA-0003` の行（`data-tdrow`）に `draggable="true" data-dragtask="<ID>"`、`AA-0004` の行に `draggable` が無い。
  - `views.test.js` に `test("renderSchedule(week): 保存済みの showPrio が false でも右の列が出る。取っ手が無い")`: `renderSchedule(load(), TODAY, { view: "week", date: TODAY, now: NOW, showPrio: false })` が `class="side full wkside"` と `id="h-rk"` を含み、`data-pref`・`side-toggle`・`class="cols one"` を含まない。日表示（`view: "day"`）でも `data-pref`・`side-toggle` が無い。
  - `views.test.js` に `test("renderSchedule(week): 今日の枠のあるタスクの枠を選んだとき、未来の枠の解除の確認は編集欄に出る")`: `withToday()` のデータで、`AA-0005` の今日の枠を `selSess`、`taskEdit: { id: "AA-0005", full: false, askDel: false }`、`pendingDone: { id: "AA-0005", status: "Done", n: 1, future: ["S3"] }` を渡した週表示に、`data-doneok="AA-0005"` が 1 つ（`selSess` の枠の ID は、`withToday()` のデータで実装時に確かめる）。
  - `app-source.test.js` に `test("app.js: 右の列の取っ手と showPrio の結線が無い")`: `assert.doesNotMatch(src, /data-pref|showPrio|d\.pref/)`。`theme.css` が `side-toggle`・`.cols.one`・`@media(max-width:860px){.cols` を含まず、`.cols{grid-template-columns:minmax(0,1fr) clamp(260px,22vw,340px)}` と `@media(max-width:900px){.cols{grid-template-columns:minmax(0,1fr)}}` を含む。
  - 既存のテストを直す: `views.test.js` の 730 行目（`showPrio:false` で候補が出ない）・1532〜1539 行目（取っ手）・3566 行目（閉じれば出さない）を消す。1200〜1222 行目の `showPrio: false` の assert（「パネルを出さないときは…」）を消す。ほかの `renderSchedule` の呼び出しの `showPrio: false` は引数から外し、右の列の文字が混ざって期待が変わる assert は、`mtgslotOf` か `#calslot` の部分だけを見るように直す。`app-source.test.js` の 112〜117・120〜124・287 行目付近（取っ手の結線・`focusSelector` の `d.pref`）を消すか反転する。401 行目付近の CSS の期待を `#view .cols>.side{margin-top:8px}` に直す。週表示の右の列に「今日のタスク」「催促」を期待する assert は、`renderSideFull` を直接呼ぶ形（日表示の部品）に直す。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js` → FAIL
- [ ] **Step 3: 実装**: `todoParts` に `plain` を足し、`plain` のときは `row` の `canPlan`・完了・編集・入力欄を出さず、ドラッグは `data-dragtask` だけ、登録済みの分けをしない。`renderWeekSide` は `todoParts(data, today, { ...opts, plain: true })` の `nav` と `list` で組む。`todoParts` の週の `ctx.day`（今日が週にあれば今日、なければ週の月曜）は、週の列で完了の入力欄が開かなくなったので、`grep -n "ctx.day\|\.day\b" plugins/project-lens/src/ui/views/todo.js` で使われていないことを確かめて消す（使われていれば残し、報告に書く）。
- [ ] **Step 4: テストが通る** 同じコマンド → `# fail 0`、`node --test tests/prefs.test.js` → `# fail 0`（変えない）
- [ ] **Step 5: docs を直す**: `ui-gantt-list.md` の「全体」: 保存する表示設定の `showPrio` は「スケジュールでは使わない（保存済みの値を壊さないため、キーを残す）」、右の列の開け閉め・取っ手（`.side-toggle`）・取っ手の矢印の項目を消す。`ui-today-todo.md` の「スケジュール画面の右の列」の先頭を、週表示は `renderWeekSide`（候補だけ・週の移動・ドラッグだけ・注記の文）、日表示は `renderSideFull`（タスク 4・5 で書く）に分けて直す。「今日へ」の項目に「週表示には出さない」を足す。`showPrio` と「右の列の開け閉めは、スケジュールでは位置を戻さない」の文を消す。`calculation.md` の候補の週の行は、週表示は `S.todoWeek` のまま。`grep -rn "showPrio\|side-toggle\|renderSideToggle\|取っ手" docs/development` の残りが、`showPrio` のキーを残す説明と、チェックリスト・並べ替えの取っ手（⠿）だけ。
- [ ] **Step 6: ビルドと全体のテスト** `npm run build` → `npm test` → `# fail 0`
- [ ] **Step 7: コミット** `feat: 週表示の右の列を「この週のタスク候補」だけにし、開閉の取っ手をなくす`

---

### Task 4: 日表示の配置（1 日の列・右の領域・狭い画面）と、日表示から始める　流れ 1・2（並べ方）・7・受入 2・3・4・11・12

**Files:**
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（`renderSchedule` の日表示の戻り値）
- Modify: `plugins/project-lens/src/ui/views/todo.js`（`renderSideFull` の並び: 催促の帯 → 2 列）
- Modify: `plugins/project-lens/src/ui/app.js`（13 行目 `sview: "week"` → `"day"`）
- Modify: `plugins/project-lens/src/ui/theme.css`（日表示の格子・右の領域の固定・900px 以下）
- Test: `tests/views.test.js`、`tests/app-source.test.js`
- Docs: `docs/development/ui-today-todo.md`（「時間の軸」と「スケジュール画面の右の列」）、`docs/development/ui-gantt-list.md`（「全体」の画面の構造）、`docs/development/design-decisions.md`

**Interfaces:**
- Consumes: タスク 3 の `renderWeekSide`・`.cols` の 2 列（`minmax(0,1fr) clamp(260px,22vw,340px)`、`gap:16px`）。
- Produces:
  - 日表示の `renderSchedule` の出力: `<div class="sday"><section class="panel"><div class="stop">…</div><div id="mtgslot">…</div><div class="dgrid"><div id="calslot">…</div>${renderSideFull(…)}</div>${todayTotalsHtml(data, today)}</section></div>`。`.stop`・`#mtgslot`・`#calslot` の id・class は変えない（`sticky.js`・`renderCal`・`scrollToMorning` がそのまま使う）。
  - `renderSideFull(data, today, opts)` の出力: `<div class="side full dayright">${催促の帯（0 件なら無し）}<div class="dcols"><section class="panel todaytasks tdtoday" data-tddrop …>…</section><section class="panel prio tdweek" …>…</section></div></div>`。候補の週の移動（`nav`）は出さない（流れ 2）。
  - `S.sview` の初期値は `"day"`。
  - CSS: `.sday .dgrid` の 1 列目は、週表示の 1 日の列と同じ式。導き方: 週表示の 1 日の列 = (`#view` の幅 − 16（`.cols` の gap）− S − 34（`.panel` の padding 16×2 と枠 1×2）− 44（時間の軸））÷ 7、S = `clamp(260px,22vw,340px)`。日表示の `.dgrid` の幅は `#view` の幅 − 34 なので、`.sday .dgrid{display:grid;grid-template-columns:calc(44px + (100% - 60px - clamp(260px,22vw,340px)) / 7) minmax(0,1fr);gap:16px;align-items:start}`。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js` に `test("renderSchedule(day): 操作の行・入力欄が全幅の上、その下に 1 日の列（#calslot）と右の領域（dayright）が並ぶ。取っ手は無い")`: `const h = sched(load())`。`h.startsWith('<div class="sday"><section class="panel"><div class="stop">')`。`h.includes('<div class="dgrid"><div id="calslot">')`。`h.indexOf('id="calslot"') < h.indexOf('class="side full dayright"')`。`!h.includes('class="cols')`・`!h.includes("data-pref")`。
  - `views.test.js` に `test("renderSideFull: 催促の帯が先頭、その下に「この日のタスク」と「この週のタスク候補」の 2 列。催促 0 件なら帯は無い。候補の週の移動は無い")`: タスク 3 の催促つきの `tdData` で `tdHtml(d)` が、`aria-label="催促"` の位置 < `class="dcols"` の位置 < `id="h-td"` の位置 < `id="h-rk"` の位置、`data-tdweek` を含まない。`tdHtml(tdData())`（催促なし）は `aria-label="催促"` を含まない。
  - `views.test.js` に `test("renderSchedule(day): 保存済みの showPrio が false でも、右の領域（この日のタスク・この週のタスク候補）が出る")`: `sched(load(), { showPrio: false })` が `class="side full dayright"`・`id="h-td"`・`id="h-rk"` を含む。
  - `app-source.test.js` に `test("app.js: スケジュールは日表示から始まる（保存しない）。タブの移動・週／日の切り替えは、見ている日と週／日を変えない")`: `/sview: "day", sdate: clock\(\)\.date/`。`nav` のクリックの関数本体（`document.querySelector("nav").addEventListener` から次の `});` まで）が `S.sview` と `S.sdate` を含まない。`data-sview` の処理の行が `/const sv = q\("\[data-sview\]"\); if \(sv\) \{ S\.sview = sv\.dataset\.sview; render\(\); return; \}/` のまま（`S.sdate` を変えない）。`savePrefs`・`saveScreen` の呼び出しの近くに `sview` が無い（`assert.doesNotMatch(src, /save\w*\([^)]*sview/)`）。
  - `app-source.test.js` に `test("theme.css: 日表示の 1 日の列は週表示と同じ式。900px 以下で積む。860px の規則はスケジュールに効かない")`: `css.includes(".sday .dgrid{display:grid;grid-template-columns:calc(44px + (100% - 60px - clamp(260px,22vw,340px)) / 7) minmax(0,1fr);gap:16px;align-items:start}")`。900px の `@media` の中に `.sday .dgrid{grid-template-columns:minmax(0,1fr)}`・`.sday .dayright{position:static;max-height:none;overflow:visible}`・`.sday .dcols{grid-template-columns:minmax(0,1fr)}` がある。`/@media\(max-width:860px\)\{[^}]*\.(cols|sday|dgrid|dayright)/` に当たらない。
  - 既存のテストを直す: `views.test.js` の `mtgslotOf`（531 行目）は、日表示で `#mtgslot` の次が `<div class="dgrid"><div id="calslot">` になるので、正規表現を `/<div id="mtgslot">([\s\S]*?)<\/div><div (?:class="dgrid"><div )?id="calslot">/` に直す。`renderSideFull` の催促の位置（3398 行目付近「今日のタスクの下・候補の上」）を、帯が先頭の期待に直す。週の移動を `renderSideFull` に期待する assert（2723・2849・3496 行目付近）は、`renderWeekSide` に移す。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js` → FAIL
- [ ] **Step 3: 実装**
  - `renderSchedule`: `view === "day"` のとき上の構造で返す。週表示はタスク 3 のまま。
  - `renderSideFull`: 上の構造。見出し・中身の文言は、このタスクでは変えない（タスク 5）。
  - `theme.css`（スケジュールの節の末尾、`#view .cols>.side` の近く）: 上の `.sday .dgrid`。`.sday .dcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}`。右の領域は、ページを 08:00 までスクロールして開いても見えるよう、固定の段の下に付ける: `.sday .dayright{position:sticky;top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px) + 8px);align-self:start;max-height:calc(100vh - var(--hh,0px) - var(--stop-h,0px) - var(--slot-h,0px) - 24px);overflow-y:auto;display:flex;flex-direction:column;gap:16px}`。`@media(max-width:900px)` に、Step 1 の 3 つの規則（1 日の列は `.cal-body` が `#calslot` の全幅に広がる）。
  - `app.js`: `sview: "day"`。
- [ ] **Step 4: テストが通る** 同じコマンド → `# fail 0`
- [ ] **Step 5: 実ブラウザで幅を測る（Playwright があるとき）**: `npm run build` のあと、タスク 7 の Step 3 の手順で、1280×900 の日表示の `.cal-body` の幅と、週表示の `.week .col` の最初の列の幅の差が 1px 以内か測る。外れたら、`.sday .dgrid` の `60px` を、測った `.panel` の padding・枠・`.cols` の gap の和に合わせて直し、テストの文字列も直す。Playwright が無ければ、この手順は飛ばし、タスク 7 で測る。
- [ ] **Step 6: docs を直す**: `ui-today-todo.md` の「時間の軸」に、日表示の配置（操作の行と入力欄は全幅、その下に 1 日の列と右の領域。1 日の列の幅の式と、その導き方。右の領域は固定の段の下に sticky。900px 以下で 1 日の列の下に積み、1 日の列は全幅。860px の規則はスケジュールに効かない）と、「スケジュールを開くと日表示（`S.sview` の初期値 `"day"`。保存しない）」を書く。「スケジュール画面の右の列」の構造（日表示は催促の帯＋2 列）。`ui-gantt-list.md` の「全体」の画面の構造の該当行。`design-decisions.md` に 1 項目: 「新しいタブを作らず、スケジュールの日表示を作り替えた」。理由: 週表示は計画、日表示はその日の管理という役割で分け、操作の行・入力欄・データの経路を共有できる（利用者の判断）。1 日の列の幅は、週表示の 1 日の列と同じ式（日・週で枠の見え方をそろえる）。見送った案と理由: デイリー専用の新しいタブ（利用者が日表示の作り替えを選んだ）、時間帯の絞り込み（00:00〜24:00 のままを選んだ）、合計・次の予定などの追加情報（足さないを選んだ）、日表示の候補の週の移動（週は見ている日で決まる）、開閉の取っ手（常に出すを選んだ。カレンダーだけを広く見る手段はなくなる）。
- [ ] **Step 7: ビルドと全体のテスト** `npm run build` → `npm test` → `# fail 0`
- [ ] **Step 8: コミット** `feat: スケジュールの日表示を 1 日の列と右の領域の配置にし、日表示から始める`

---

### Task 5: 日表示の右の領域を、見ている日に切り替える　流れ 2・3（追従・入力欄を閉じる）・受入 5・8・9

**Files:**
- Modify: `plugins/project-lens/src/ui/views/todo.js`（`todoParts`・`row`・`regdRow`・`planForm`・`completeForm`・`renderSideFull`・`planDefault`）
- Modify: `plugins/project-lens/src/ui/views/schedule.js`（日表示で `renderSideFull` に渡す値、編集欄の `todayIds`）
- Modify: `plugins/project-lens/src/ui/app.js`（`openPlan`（904 行目）、`data-tdplansave`（764〜777 行目）、`data-tdsave` の「今日の分」の通知（748 行目）、`data-nav`・`data-sgoto`・`data-day`（805・806・809 行目）、`moveSdate` を足す）
- Test: `tests/views.test.js`、`tests/app-source.test.js`
- Docs: `docs/development/ui-today-todo.md`（「スケジュール画面の右の列」の今日のタスク・候補・登録済み・「今日へ」・ドラッグ＆ドロップ・完了の入力欄）、`docs/development/calculation.md`（候補の週の行）

**Interfaces:**
- Consumes: タスク 4 の `renderSideFull` の構造、タスク 3 の `renderWeekSide`。
- Produces:
  - `renderSideFull(data, today, opts)` の `opts.day: string`（見ている日。省略は `today`）。「この日のタスク」は `todayTasks(data, opts.day)`。見出しは常に `この日のタスク（${fmtMD(day)}）`。登録済みの組は `todayTasks(data, day)` で判定し、見出しは `この日のタスクに登録済み（N 件）`、✓ の `title`・`aria-label` は「この日のタスクに登録済み」。候補（`weekTasks(data, opts.week, today)`）・並び（`rankTasks(data, today)`）・理由・遅れの札・催促（`chaseTasks(data, today)`）は今日の基準のまま。
  - 見ている日の呼び名 `dayLabel = day === today ? "今日" : "この日"` を、次の文言に使う: 候補のボタン `${dayLabel}へ`（`data-tdplan`）、入力欄の保存 `${dayLabel}に入れる`（`data-tdplansave`）と `aria-label` `${dayLabel}へ入れる`、行のボタン `${dayLabel}の分を完了`、印 `${dayLabel}の分は完了`、完了の入力欄の切り替え `${dayLabel}の分を完了` と注記 `${dayLabel}の実績（開始・終了は必須）を保存します…`、空の文 `この日の枠のあるタスクはありません。候補から「${dayLabel}へ」を押すか、カレンダーへドラッグします。`、候補の注記 `候補の行を「この日のタスク」へ落とすと、「${dayLabel}へ」の入力欄が開きます。カレンダーへドラッグしても置けます(15分刻み・長さ1時間)。この日のタスクの行からも、同じタスクをもう 1 つ置けます。配置済みの枠もドラッグで移動できます。`。
  - 完了の入力欄（`completeForm`）の日付の初期値は `day`（流れ 3・受入 7 の前提）。
  - `planDefault(now: {date, time}, day: string = now.date): { start: string, minutes: 60 }` — `day === now.date` なら `start: urgentDefaultStart(now)`、それ以外は `start: "08:00"`。
  - `renderSchedule` の日表示は `renderSideFull(data, today, { ...opts.side, week: weekStartOf(date), day: date, now, edit: selSess ? null : opts.taskEdit, pendingWait: opts.pendingWait, pendingDone: opts.pendingDone })`（候補の週は見ている日の週。`S.todoWeek` を使わない）。編集欄の `todayIds` は日表示で `new Set(todayTaskIds(data, date))`。
  - `app.js`: `moveSdate(date: string): void` — `S.sdate = date` にし、右の領域の入力欄を閉じる（`S.tdOpen`・`S.tdCol`・`S.tdDraft`・`S.tdPlan`・`S.tdChase`・`S.rtOpen` を `null`。`S.tdEditCol` があれば `S.taskEdit`・`S.tdEditCol` も `null`）してから `render()`。`data-nav`・`data-sgoto`・`data-day`（`S.sview = "day"` のあと）が呼ぶ。`openPlan(id)` は `planDefault(clock(), S.sdate)`。「今日に入れる」の保存は `addSession(d, id, { date: S.sdate, start, end })`、通知は `S.sdate === today` なら今の文、それ以外は `「件名」を ${fmtMD(S.sdate)} の ${start}–${end} に入れました`。「今日の分」の通知は `S.sdate === today` なら今の文、それ以外は `「件名」の ${fmtMD(S.sdate)} の分を記録しました`。

- [ ] **Step 1: 失敗するテストを書く**（`D21 = "2026-10-21"`、`D19 = "2026-10-19"` をテストの中で置く）
  - `test("renderSideFull: 見ている日に切り替わる。見出しは今日でも「この日のタスク」")`: `tdHtml(tdData(), { day: TODAY })` が `<h2 id="h-td">この日のタスク（10/20）</h2>`。`tdHtml(tdData(), { day: D21 })` が `<h2 id="h-td">この日のタスク（10/21）</h2>` で、`tdTodayRow(html, "AA-0002")` が `13:00–14:00`（S1）を含み、`15:00–16:00`（S2）を含まない。
  - `test("renderSideFull: 「今日へ」は見ている日が今日でないとき「この日へ」。登録済みの組は見ている日で判定する")`: `day: TODAY` の候補の行に `>今日へ<`、`day: D21` に `>この日へ<` と `<h3>この日のタスクに登録済み（1 件）</h3>`（AA-0002 は 10/21 に枠がある）。`day: "2026-10-22"`（枠なし）では登録済みの組が無く、AA-0002 は未登録の行（`data-tdrow`）に出る。
  - `test("renderSideFull: 見ている日が今日以外のとき「この日の分を完了」。plan の欄は「この日に入れる」")`: `day: D19` の `tdTodayRow(html, "AA-0002")` が `この日の分を完了`。`tdHtml(tdData(), { day: D21, plan: { key: "AA-0001", start: "08:00", minutes: 60 } })` が `>この日に入れる<` と `aria-label="この日へ入れる"`。`day: TODAY` では `今日の分を完了`・`>今日に入れる<`。
  - `test("renderSideFull: 完了の入力欄の日付の初期値は、見ている日")`: `tdHtml(tdData(), { day: D19, open: "AA-0002", col: "today", mode: "done" })` が `data-tf="date" value="2026-10-19"` を含む。
  - `test("planDefault: 見ている日が今日なら今の時刻を 15 分刻みに切り上げ、今日以外は 08:00。長さは 60 分")`: `planDefault(TD_NOW, TODAY)` → `{ start: "10:30", minutes: 60 }`。`planDefault(TD_NOW, D21)` → `{ start: "08:00", minutes: 60 }`。`planDefault(TD_NOW, D19)` → `{ start: "08:00", minutes: 60 }`。`planDefault(TD_NOW)` → `{ start: "10:30", minutes: 60 }`（省略は今日）。
  - `test("renderSchedule(day): 日付を動かすと、この日のタスク・候補の週・操作の行の合計が切り替わり、催促は変わらない。候補に週の移動は無い")`: 催促つきの `tdData` で `const at = (date) => renderSchedule(d, TODAY, { view: "day", date, now: TD_NOW })`。`at(D19)` の `class="summary"` の部分が `実績 <b class="mono">0.5時間</b>`（S3 の 30 分）、`at(D21)` が `実績 <b class="mono">0.0時間</b>` と `予定 <b class="mono">1件</b>`。`aria-label="催促"` の `<section>…</section>` の部分が `at(D19)` と `at(D21)` で同じ文字列。どちらも `data-tdweek` を含まない。
  - `test("renderSchedule(day): 候補の週は見ている日の週（月・年の境目）")`: タスク `tdTask("AA-0009", { title: "年末のタスク", due: "2026-12-30" })` を足したデータで、`renderSchedule(d, TODAY, { view: "day", date: "2027-01-01", now: TD_NOW, side: { week: TD_WEEK } })` の `id="h-rk"` 以降に `年末のタスク` がある。`date: "2026-11-01"` では無い。`date: "2026-11-01"` の候補の見出しの週は 10/26〜11/1（`rangeTasks` の期間。due `"2026-10-28"` のタスクを足して、それが出ることで確かめる）。
  - `test("renderSideFull: 見ている日に枠のあるタスクが 0 件なら案内を出し、ドロップ先は残る")`: `tdHtml(tdData(), { day: "2026-10-22" })` の「この日のタスク」が `この日の枠のあるタスクはありません。候補から「この日へ」を押すか、カレンダーへドラッグします。` と `data-tddrop` を含む。
  - `test("renderSideFull: 保留・完了のプロジェクトのタスクは、見ている日の枠があっても「この日のタスク」に出ない")`: `tdData()` に `projects` `{ id: "PH", name: "保留案件", status: "保留" }` と `tdTask("AA-0010", { projectId: "PH", title: "保留のタスク", sessions: [{ id: "S10", date: D21, start: "09:00", end: "10:00", kind: "planned" }] })` を足し、`tdTodayCol(tdHtml(d, { day: D21 }))` が `保留のタスク` を含まない。`renderSchedule(d, TODAY, { view: "day", date: D21, now: TD_NOW })` の `#calslot` には `data-dragsess="S10"` がある。
  - `app-source.test.js` に `test("app.js: 日付の移動（← → 今日・日付ボタン）は moveSdate を通り、右の領域の入力欄を閉じる")`: `function moveSdate(date)` の本体が `S.sdate = date`・`S.tdOpen = null`・`S.tdCol = null`・`S.tdDraft = null`・`S.tdPlan = null`・`S.tdChase = null`・`S.rtOpen = null`・`S.tdEditCol` のときの `S.taskEdit = null` を含む。`data-nav`・`data-sgoto`・`data-day` の行が `moveSdate(` を呼び、`data-day` の行は `S.sview = "day"` も持つ。
  - `app-source.test.js` に `test("app.js: 「この日へ」と「この日のタスク」へのドロップは、見ている日の枠の入力欄を開き、見ている日に保存する")`: `openPlan` の本体が `planDefault(clock(), S.sdate)`。`data-tdplansave` の処理が `addSession(d, id, { date: S.sdate, start, end })`。drop の処理が今の `if (drag?.today && e.target.closest("[data-tddrop]")) { … openPlan(id); return; }` のまま。既存の 1057 行目付近の `planDefault(clock())` の期待をこれに直す。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/app-source.test.js` → FAIL
- [ ] **Step 3: 実装**: Interfaces のとおり。`todoParts` の「この日」の組の `ctx`（今の `todayCtx`）は `day: opts.day ?? today`。`row` の「今日の分を完了」まわりは、`ctx.day` と `ctx.today` から `dayLabel` を決める。`views.test.js` の既存の期待のうち、「今日のタスク（10/20）」「今日のタスクに登録済み」「今日の枠のあるタスクはありません」は、新しい文言に直す（`day` を省略した呼び出しは今日なので、「今日へ」「今日の分を完了」「今日に入れる」は変わらない）。
- [ ] **Step 4: テストが通る** 同じコマンド → `# fail 0`
- [ ] **Step 5: docs を直す**: `ui-today-todo.md` の「スケジュール画面の右の列」を、日表示の右の領域として直す: 「この日のタスク」（`todayTasks(data, 見ている日)`。見出しは常に「この日のタスク（M/D）」）、催促は今日の基準・どの日でも使える、候補は見ている日の週（`weekStartOf(date)`。並び・理由は今日の基準。週の移動なし）、登録済みの組は見ている日で判定、`dayLabel` の文言の一覧、「この日へ」の入力欄の開始の初期値（今日は今の時刻を 15 分刻みに切り上げ、今日以外は 08:00）と保存先（見ている日）、日付を動かすと右の領域の入力欄（完了・予定・時刻・催促・編集）を閉じる（`moveSdate`。下書きは残さない）。週の移動（`moveTodoWeek`・`S.todoWeek`）は週表示だけ、と書き直す。`calculation.md` の候補の週の行に、日表示は見ている日の週と足す。旧い文言（「今日のタスクに登録済み」「今日の枠のあるタスクはありません」）を `grep -rn` で探し、日表示の説明の中では 0 件にする。
- [ ] **Step 6: ビルドと全体のテスト** `npm run build` → `npm test` → `# fail 0`
- [ ] **Step 7: コミット** `feat: 日表示の右の領域を、見ている日に切り替える`

---

### Task 6: 見ている日が過去・今日・未来のときの操作　流れ 3（表・過去の日の完了）・受入 6・7

**Files:**
- Modify: `plugins/project-lens/src/ui/views/todo.js`（`row` の「この日」の組のボタン）
- Test: `tests/views.test.js`、`tests/edit.test.js`
- Docs: `docs/development/ui-today-todo.md`（「スケジュール画面の右の列」の完了の入力欄・「実績を外す」）

**Interfaces:**
- Consumes: タスク 5 の `renderSideFull` の `opts.day` と `dayLabel`、`completeForm` の日付の初期値。
- Produces: `todo.js` の `const FUTURE_REASON = "まだ始まっていない日です"`。「この日」の組の行で、`ctx.day > ctx.today` のとき、「この日の分を完了」「完了」（どちらも `data-tdopen`）と「実績を外す」（`data-tdactclear`）に ` disabled title="まだ始まっていない日です"` を付け、行に 1 つ `<span class="note tdwhy">まだ始まっていない日です</span>` を添える。「時刻を直す」（`data-rtopen`）・「編集」（`data-tdedit`）・候補の「この日へ」（`data-tdplan`）・催促のボタンは、どの日でも `disabled` を付けない。`edit.js`・`core` は変えない（`completeTask` の未来の枠の解除は、もとから `futurePlanned(data, id, now)` で、今より後の予定の枠だけ）。

- [ ] **Step 1: 失敗するテストを書く**
  - `views.test.js` に `test("renderSideFull: 未来の日は「この日の分を完了」「完了」「実績を外す」が押せず、理由が添わる。時刻を直す・編集・この日へ・催促は押せる")`: 催促つきの `tdData` に、未来の実績だけの枠 `{ id: "S9", date: D21, start: "08:00", end: "08:30", kind: "actual" }` を `AA-0002` に足す。`const r = tdTodayRow(tdHtml(d, { day: D21 }), "AA-0002")`。`/<button[^>]*data-tdopen="AA-0002"[^>]*data-tdmodeopen="today"[^>]*disabled title="まだ始まっていない日です"/`・同じく `data-tdmodeopen="done"`・`/<button[^>]*data-tdactclear="S9"[^>]*disabled title="まだ始まっていない日です"/` に当たる（属性の並びは実装に合わせて正規表現を直してよい。`disabled` と `title` の両方があること）。`r.includes('<span class="note tdwhy">まだ始まっていない日です</span>')`。`data-rtopen` と `data-tdedit` のボタンに `disabled` が無い。候補の行の `data-tdplan` と、催促の `data-chasedone`・`data-chaseedit` に `disabled` が無い。
  - 同じファイルに `test("renderSideFull: 過去・今日の日は、完了・この日の分を完了・実績を外すが押せる")`: `day: D19`（`AA-0002` の S3 実績）と `day: TODAY`（S2）の行で、`data-tdopen`・`data-tdactclear`（D19 の S3）に `disabled` が無く、`tdwhy` が無い。
  - `edit.test.js` に `test("completeTask: 過去の日の完了は、実績が見ている日の日付に入り、解除するのは今より後の予定の枠だけ（過去・今日の始まった枠・今日の後の枠・未来の枠）")`: `now = { date: "2026-10-20", time: "10:20" }`。タスク `T1`（To Do、チェックリストなし）の枠: `P1` 2026-10-19 11:00–12:00 planned（過去）、`P2` 2026-10-20 09:00–10:00 planned（今日の始まった枠）、`P3` 2026-10-20 15:00–16:00 planned（今日の後）、`P4` 2026-10-21 13:00–14:00 planned（未来）。`completeTask(d, "T1", { actual: { date: "2026-10-19", start: "11:00", end: "12:00" }, status: "Done" }, now)` の結果: `released === 2`。残る枠の ID が `["P1", "P2"]`。`P1.actual` が `{ date: "2026-10-19", start: "11:00", end: "12:00" }`（`recordSlotActual` の形。`actual` の持ち方は `core/sessions.js` の `setActual` で実装時に確かめる）。タスクの状態は `Done`。データの形（プロジェクト・`sessions` の置き場所）は、`edit.test.js` の既存の `completeTask` のテストの準備にそろえる。
  - 同じファイルに `test("completeToday: 過去の日の実績は、その日の日付で入る。予定の枠は解除しない")`: 同じデータで `completeToday(d, "T1", { date: "2026-10-19", start: "11:00", end: "12:00" }, now)` の結果で、`P1.actual.date === "2026-10-19"`、枠は `P1`〜`P4` の 4 つのまま、状態は `In Progress`。
- [ ] **Step 2: 失敗を確かめる** `node --test tests/views.test.js tests/edit.test.js` → `views` の未来の日のテストが FAIL（`edit.test.js` の 2 つは、コアを変えないので PASS でよい。PASS でなければ、SPEC のリスク「過去の日の解除の判定」の不具合なので、直す前に報告する）。
- [ ] **Step 3: 実装**: `row` に `const future = !!r.slots && ctx.day > ctx.today`（`"YYYY-MM-DD"` の文字列比較）。`openBtn`・実績を外すボタンの組み立てに `future` のときの属性を足し、`td-main` のあとに `tdwhy` の注記を 1 つ出す。`theme.css` は変えない（`.note` の見た目を使う）。
- [ ] **Step 4: テストが通る** 同じコマンド → `# fail 0`
- [ ] **Step 5: docs を直す**: `ui-today-todo.md` の「スケジュール画面の右の列」に、SPEC の流れ 3 の表（操作 × 過去・今日・未来）を、押せない操作の出し方（`disabled`・`title`・行の注記「まだ始まっていない日です」。閉じたプロジェクトの読み取り専用と同じ作法）とともに書く。完了の入力欄の「実績」の項目の「日付の初期値は今日」を「見ている日」に直し、過去の日の完了で解除するのは今より後の予定の枠だけ（見ている日の枠は解除しない。`futurePlanned`）と書く。
- [ ] **Step 6: ビルドと全体のテスト** `npm run build` → `npm test` → `# fail 0`
- [ ] **Step 7: コミット** `feat: 日表示で、未来の日の完了・実績を外すを押せなくし、過去の日の完了を見ている日の日付で保存する`

---

### Task 7: 文書・図・スクリーンショット・実ブラウザの確認　流れ 8・受入 1・14・15・16

**Files:**
- Modify: `docs/guide.md`（23・225・309・316・383〜390 行目付近）、`README.md`（42・86・88 行目付近の文と画像の `alt`）、`docs/images/screens.svg`、`docs/images/morning-1-priority.png`・`morning-2-schedule.png`・`morning-3-started.png`、`docs/development/ui-today-todo.md`（確認したこと）、`docs/README.md`・`docs/plans/daily-tab.md`（完了したら）
- 変えない: `docs/spec/`・`docs/plans/archive/`・`docs/spec-grill/`・`docs/mock/`・`docs/images/*-tree.svg`・`docs/images/*-design.svg`（記録）。`scripts/smoke.mjs` は変えない（使うだけ）。

**Interfaces:** なし（文書と確認だけ）。

- [ ] **Step 1: 利用ガイドと README を直す**: `docs/guide.md` の会議の入れ方（225 行目の表の「画面の「＋ 会議を追加」」を消し、会議は予定表の取り込み（`project-lens:intake-calendar`）だけで入ると書いて、取り込みの手順の節へ案内する）、手で足した既存の会議は取り込んだ会議と同じく、件名・時刻の変更・削除・移動ができず、プロジェクト・「参加しない」・実績の入力だけできること。スケジュール（387 行目付近）は「開くと日表示（今日）。週表示は「週」で。日表示は 1 日の列と右の領域（催促の帯・この日のタスク・この週のタスク候補）」。右の列（23・390 行目付近）は、週表示は候補だけ（ドラッグで置く）、日表示は見ている日に切り替わる・未来の日は完了できない、と書く。309・316 行目付近の「今日へ」は、日表示の候補のボタン（今日以外は「この日へ」）と書く。`README.md` の右の列の説明（88 行目付近）も同じ向きに直す。
- [ ] **Step 2: 照合する**（受入 14）: 次の 2 つが 0 件。
  - `grep -rn "＋ 会議を追加\|会議を追加\|mtgadd\|openMeetingDraft" plugins/project-lens/src plugins/project-lens/assets scripts docs/development docs/development.md docs/guide.md docs/README.md README.md docs/images/screens.svg`
  - `grep -rn "showPrio\|side-toggle\|renderSideToggle" docs/guide.md README.md`
  `tests/` は、廃止を確かめる否定の assert（`doesNotMatch(/mtgadd/)` など）と、残す `addMeeting` のテストの名前が当たるので、対象にしない。`docs/development.md` と `docs/development/` のバッククォートで囲んだ識別子（`renderWeekSide`・`moveSdate`・`planDefault`・`dayright`・`.sday .dgrid` など）が、コードに実在する（`grep -rn` で 1 件以上）。
- [ ] **Step 3: 実ブラウザで確かめる**（受入 2・3・4・11・15・16。Playwright: `npm i --no-save playwright`・`npx playwright install chromium`）
  - `npm run build` のあと `node scripts/smoke.mjs` → `PASS: スケジュール・ガントチャート・リスト・稼働・設定 の 5 タブを開き、エラーなし`（受入 1・16）。
  - 測るための使い捨てのスクリプトを、スクラッチパッド（リポジトリの外）に書く。ファイルの読み込みは `scripts/smoke.mjs` と同じ偽のハンドル（`showOpenFilePicker` の差し替え）で、`createWritable().write` に渡された文字列を `window.__saved` に残すよう変える。URL は `assets/project-lens.html?today=2026-10-20&time=10:15`。確かめる値:
    1. 1280×900: スケジュールを開いた直後が日表示（`[data-sview="day"][aria-pressed="true"]`）。`.cal-body` の幅と、「週」を押したあとの `.week .col`（1 列目）の幅の差が 1px 以内（受入 2。値を記録する。SPEC の「約 130px」は目安）。`.dayright` の左端 − `#calslot` の右端 が 16±1px、`.dayright` の右端がパネルの内側の右端と 1px 以内。08:00 の目盛りの y が、固定の段の下端 + 10 と 1px 以内（受入 3）。`.dayright` が画面に見えている（sticky）。
    2. 960×900（901px 以上）でも 1 の幅の差が 1px 以内。
    3. 900×900・880×900（860〜900）・700×900: 日表示の `.dayright` の上端が `#calslot` の下端より下、`.cal-body` の幅が `#calslot` の幅 − 44 と 1px 以内（全幅）。週表示の `.cols>.side` の上端が `.cal.wk` の下端より下（受入 11）。
    4. 1280×900 の日表示で、候補の行を 1 日の列の 15:00 へ `dragTo` → `__saved` の個人ファイルに、そのタスクの `{ date: "2026-10-20", start: "15:00", end: "16:00", kind: "planned" }` の枠。その枠を 16:00 へ `dragTo` → `start: "16:00"`。下端のつまみ（`[data-rz]`）を `mouse.down`→`move`→`up` で 17:30 まで → `end: "17:30"`。その枠を押すと、`#mtgslot` に件名と、時刻を直す欄の値（`16:00`・`17:30`）が読める（受入 15）。
    5. 日付の ← → で 10/19・10/21 へ動かすと、見出しが「この日のタスク（10/19）」「（10/21）」、10/21 の「完了」が `disabled`、開いていた完了の欄が閉じる。「週」→ 他のタブ → スケジュールで、週表示のまま（受入 12）。ページを読み込み直すと日表示。
    6. 全部の段階で、コンソールのエラーが 0 件。
  - Playwright が使えないときは、上の各項目を「未確認」と書き、報告に理由を書く。
- [ ] **Step 4: 図とスクリーンショットを撮り直す**: `git show f0eef9f -- README.md docs/guide.md` で、前回の 3 枚の場面（データ・幅・`?today`）と `alt` を確かめ、同じ条件で撮り直す。`morning-1`・`morning-2` は、開いた直後の日表示と、「週」を押した週表示にし、`alt` を画面に合わせる（会議の追加のボタンが無く、ヘッダーのメニューは 2 項目）。`docs/images/screens.svg` の操作の行・右の列・ヘッダーのメニューの図を、会議の追加の入口が無い今の画面に直す（どの要素を描いているかは、実装時に svg の `<text>` を読んで確かめる）。
- [ ] **Step 5: 確認したことを書く**: `ui-today-todo.md` に「確認したこと（日表示の作り替え。Chromium・Playwright、`?today=2026-10-20&time=10:15`、`sample.json` を 2 ファイルに分けて `showOpenFilePicker` の差し替えで読み込んだ）」として、Step 3 の各値（幅・位置の px）を書く。タスク 1 で「未確認」にしたメニューの 2 項目も、確かめたら直す。未確認として残すもの: 暗い配色、日本語入力（IME）、タッチ操作、実際のマウスでの約 130px の列への操作のしやすさ（SPEC のリスク）、`#mtgslot` が高いときの右の領域の高さ。
- [ ] **Step 6: 全体のテスト** `npm run build` → `npm test` → `# fail 0`、`git status` で `assets/project-lens.html` に差分が無い。
- [ ] **Step 7: コミット**（docs の編集と `git commit` は別のコマンド）`docs: 日表示の作り替えと会議の手動追加の廃止を、利用ガイド・図・スクリーンショットに書く`
- [ ] **Step 8: 計画を完了にする**: この計画の先頭を `状態: 完了` にして `git mv docs/plans/daily-tab.md docs/plans/archive/daily-tab.md`、`docs/README.md` の実装計画の表から行を消し、`docs: スケジュールタブの日表示の作り替えの実装計画を完了にして archive へ移す` でコミットする。PR の本文には、直した `docs/development/` のファイルと節（`ui-today-todo.md`: 今日のタスクとスケジュール・スケジュール画面の右の列・会議と稼働、`ui-gantt-list.md`: 全体、`calculation.md`: 優先順位、`design-decisions.md`: 2 項目）を書く。

---

## SPEC の網羅表

| SPEC | 満たす作業・ステップ |
|---|---|
| 受入 1（タブは増えない） | タスク 7 Step 3（`smoke.mjs` の 5 タブ）。`index.html` は変えない |
| 受入 2（列の幅の差 1px 以内・右の領域が残り） | タスク 4 Step 1・3（式）・Step 5、タスク 7 Step 3-1・3-2 |
| 受入 3（00:00〜24:00・08:00 が上端） | タスク 4（`.cal-grid`・`scrollToMorning` を変えない）、タスク 7 Step 3-1 |
| 受入 4（催促の帯・2 列・取っ手なし・showPrio が閉じでも出る） | タスク 4 Step 1、タスク 3 Step 1 |
| 受入 5（日付の移動で切り替わる・催促は変わらない・週の移動なし） | タスク 5 Step 1 |
| 受入 6（過去・今日・未来の操作） | タスク 6 Step 1 |
| 受入 7（過去の日の実績の日付・解除の範囲） | タスク 5 Step 1（初期値）、タスク 6 Step 1（`edit.test.js`） |
| 受入 8（この日へ・ドロップ・08:00／今の時刻） | タスク 5 Step 1 |
| 受入 9（日付を動かすと入力欄が閉じる） | タスク 5 Step 1（`moveSdate`）、タスク 7 Step 3-5 |
| 受入 10（週表示は候補だけ・ドラッグで置ける） | タスク 3 Step 1、タスク 7 Step 3 |
| 受入 11（900px 以下・860〜900 で積む・全幅） | タスク 3・4 Step 1（CSS）、タスク 7 Step 3-3 |
| 受入 12（日表示で始まる・選択を保つ・sdate を保つ） | タスク 4 Step 1、タスク 7 Step 3-5 |
| 受入 13（入口なし・メニュー 2 項目・手で足した会議の扱い・Escape） | タスク 1 Step 1、タスク 2 Step 1 |
| 受入 14（grep 0 件・図に入口なし） | タスク 1 Step 1（コード）、タスク 7 Step 2・4 |
| 受入 15（1280px で置く・移す・伸ばす） | タスク 7 Step 3-4 |
| 受入 16（起動の設定は変えない・全テスト・smoke） | 全体の制約、各タスクの `npm test`、タスク 7 Step 3 |
| 流れ 1（配置・幅・時間軸・既定・保存しない・日付ボタン） | タスク 4、タスク 5（`data-day` → `moveSdate`） |
| 流れ 2（右の領域の並べ方・催促・この日・候補・この日へ・合計） | タスク 4（並べ方）、タスク 5（中身） |
| 流れ 3（追従・操作の表・理由・過去の日の保存・入力欄を閉じる） | タスク 5、タスク 6 |
| 流れ 4（週表示の右の列・注記・完了／編集は開けない） | タスク 3 |
| 流れ 5（showPrio は効かない・キーは残す・結線の整理） | タスク 3 |
| 流れ 6（入口の廃止・同じ扱い・コアは変えない・整理・残す） | タスク 1、タスク 2 |
| 流れ 7（900px 以下・860px を効かせない） | タスク 3・4 |
| 流れ 8（docs・guide・図・設計判断・grep・テスト・build・モック） | 各タスクの docs のステップ、タスク 7。モックは保存済み（`docs/mock/daily-tab.html`） |

## 計画の注記（SPEC とコードの対応の判断）

- 操作の行の「合計」: 今のサマリーは「実績 N時間・予定 N件」（予定は件数）で、日表示では、もとから見ている日（`days = [date]`）で数えている。SPEC の受入 5 の「予定・実績の合計時間」とは、予定の単位が違う。Q15（情報を足さない）に合わせ、この計画ではサマリーを変えず、見ている日で数えることだけをテストする。カレンダーの下の「今日の合計」（`todayTotalsHtml`）も、SPEC に記述が無いので、今日のまま変えない。
- 週表示の候補の「登録済みの組」と「編集」: SPEC は週表示で「今日のタスク」を出さないので、二重に出すのを避ける登録済みの組は、週表示では作らない（未完了は 1 つの一覧）。「編集」は、流れ 4（週表示から完了・編集を開けない）に合わせて出さない。
- 日表示の右の領域は、今の右の列と同じく sticky にする。ページを 08:00 までスクロールして開くので、固定しないと、開いた直後に右の領域が画面の外になるため。
- 900px 以下の日表示では、「この日のタスク」と「この週のタスク候補」も 1 列に積む（モックと同じ）。901px 以上は常に 2 列（モックの 1100px の境界は、SPEC に無いので入れない）。
- 「この日に入れる」「この日の分は完了」、保存の通知の「M/D の」は、SPEC の「今日 → この日」の言い換えを、同じ行の文言にも当てたもの。
