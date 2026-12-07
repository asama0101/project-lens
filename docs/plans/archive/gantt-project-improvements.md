状態: 完了

# ガント・リストの改善 11 項目 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [x]` で追う。

**目的:** SPEC（`docs/spec/gantt-project-improvements.md`）の流れ 1〜10 を、動くアプリにする。
**進め方:** 純関数（`src/core/`・`src/ui/donecheck.js`・`src/ui/edit.js`・`src/ui/dnd.js`）をテストから作り、そのあと画面（`src/ui/views/`・`app.js`・`theme.css`）に結ぶ。タスク 1〜3 は小さい置き換え、4〜5 は確認の窓、6 はマイルストーン、7〜8 は並び替え、9 は折り返し、10 は色、11 は docs。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。
**SPEC:** `docs/spec/gantt-project-improvements.md`（流れの番号は、この計画の「SPEC 流れ」と同じ）。コードの地図は、調べた結果を各タスクの「場所」に写してある（行番号は着手時点。ずれたら関数名で探す）。
**ブランチ:** `feat/gantt-project-improvements`（作成済み。SPEC のコミットがある）。

## 全体の制約（SPEC から、そのまま）

- `plugins/project-lens/src/` を変えたら、`npm run build` を実行し、`assets/project-lens.html` をコミットする。古いと `npm test` が失敗する。
- データ形式の正本は `plugins/project-lens/data/sample.json` と `src/core/schema.js`。`docs/development/` には書かない。
- 色は `src/ui/theme.css` の変数。ライト（`:root`）・ダーク（`@media (prefers-color-scheme: dark)` の `:root:not([data-theme="light"])` と `:root[data-theme="dark"]`）の **3 か所すべて** に足す。
- 既存の `type` を持つファイルを壊さない。読み込みで無視し、保存で消さない。新しいプロジェクトには `type` を書かない。
- 会議の参加者の `type`（`person`/`resource`）、ファイル入力・MIME の `type`、作業枠の `kind` は、プロジェクト種別とは別物。消さない。
- 「待ち」の超過日数の数え方は、タスクの期限超過と同じ（暦日。`lateInfo(task, today).lapsed`）。
- 確認の窓は、既存の部品に足す。新しい窓の形は作らない。
- ブランチ上のコミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。push はしない。PR の本文に、直した `docs/development/` のファイル名と節の名前を書く（PR を作るとき）。

## レビューで見る点（SPEC が暗に求めるが、どのタスクのテストにも書きにくい入力）

1. 「続ける」を選んだあと、**別のタスク**の最後のチェックでは、確認がまた出る（記録はタスクごと。タスク 4）。
2. 定例タスクを Done にして次回が作られたら、未完了が 0 にならず、プロジェクトの確認は出ない（タスク 5）。
3. 一括操作が、未チェックのある Done を飛ばしたため未完了が残るプロジェクトには、確認が出ない（タスク 5）。
4. 同じ大項目のタスクが、データの中で離れていても、並び替えのあとは 1 つにつながる。ほかのプロジェクトのタスクの位置は変わらない（タスク 7）。
5. 日付が不正・名前が空のマイルストーンは追加されない。選択中の中止のプロジェクトは、タブに出る（タスク 6・3）。

---

### Task 1: プロジェクト種別の廃止　SPEC 流れ 7

**場所:**
- 変更: `src/core/schema.js:7`（`PROJECT_TYPE` を削除）、`src/ui/views/project.js:4,107`（import と種別の `<select data-pf="type">` を削除）、`src/ui/views/gantt.js:120`（見出しの `<span>${esc(p.type)}</span>` を削除）、`src/ui/edit.js:177,186,627-628`（`updateProject` は `["status"]` だけ。`addProject(data, { name }, today)` は `type` を書かない）、`src/ui/app.js:539`（`type: "その他"` を外す）、`plugins/project-lens/data/sample.json` の 3 件の `"type"`。
- テストを直す: `tests/edit.test.js:229,549,555`、`tests/calendar.test.js:13`、`tests/inboxops.test.js:313,325`、`tests/wbs.test.js:6,274`、`tests/workload-view.test.js:13`（`type` を外す）、`tests/views.test.js:1599,1613`（`["type","start","due"]` から `"type"` を外し、題名 1589・1603 の「種別・」も直す）。
- docs: `docs/guide.md:222`、`docs/development/ui-gantt-list.md:15`（「種別」を消す）。SPEC・決定の木・台帳の説明は残す。

**インターフェース:** 提供: `addProject(data, { name }, today)`（`type` なし）。後続タスクは、見出し（`gantt.js:120`）の種別の `<span>` がなくなった状態を前提にする。

- [x] **手順 1: テストを書く**
  - `edit.test.js`: `addProject` の結果に `Object.hasOwn(p, "type") === false`。`type: "legacy-x"` を持つプロジェクトに `updateProject(d, id, { status: "保留" })` をしても `p.type === "legacy-x"`（値は種別に使っていた語以外にする）。
  - `schema` のテスト: `type: "legacy-x"` を持つデータを `validate` に通して、エラーも注意も増えない。
  - `splitData`→`mergeData`（`core/split.js` のテストがあるファイル）で、`type: "legacy-x"` が往復で消えない。落ちたら、`ui/store.js`・`ui/sync.js` が `projects` を丸ごと書き戻すかを読んで直す。
- [x] **手順 2: 実装する**（上の場所）。`updateProject` は `mapProject` が `{...p}` で複製するので、既存の `type` は残る。
- [x] **手順 3: 検証**
  - `grep -rn 'PROJECT_TYPE\|data-pf="type"\|p\.type' plugins/project-lens/src tests` が 0 件。`grep -n '"type"' plugins/project-lens/data/sample.json` がプロジェクトに 0 件。
  - `agents/`・`skills/` に、プロジェクト種別を使う指示は、調べた時点では 0 件（SPEC の言及は、この確認の結果「対象なし」。最終タスクで SPEC の文言を直す）。
  - `npm test` が通る。
- [x] **手順 4: コミット** `refactor: プロジェクト種別を廃止する（既存の type は残して使わない）`（`npm run build` した `assets/project-lens.html` を含める）。

---

### Task 2: 待ちの超過日数「▲ N 日超過」　SPEC 流れ 3

**場所:**
- 追加: `src/ui/common.js` に `overText(n): string`（`"▲ ${n} 日超過"`）。
- 変更: `src/ui/views/gantt.js:153`（待ちラベルの `" 超過"` を `lateInfo(t, today).lapsed` の `overText` に。`over` の真偽は `.late` の class に残す。回答予定日がなければ出さない）、`src/ui/views/project.js:78`（`latenote` の「回答予定を N 日超過」を `overText(li.lapsed)` に）、`src/ui/views/todo.js:85`（`chaseRow`: `回答予定 ${fmtMD(r.expected)} ` に続けて、赤の `<span class="…">${overText(r.lapsedDays)}</span>`。`when` は `esc` を通さない文字列なので、日付の値だけをエスケープする）、`src/ui/views/prio.js:12`（`lateBadgesHtml`: 待ちの札を `回答予定 ${overText(info.lapsed)}`。`期限超過 N日` の札は変えない）。
- テストを直す: `tests/views.test.js:3155-3157`（`10\/19 超過` → `10/19 ▲ N 日超過`。今日の日付の検査は「`▲` がない」）、`:2514`（札）、`:2521`（`latenote`）、`:3208`（催促欄）。`schedule.test.js` の理由文（`core/schedule.js:54`）は変えない。

**インターフェース:** 提供: `overText(n)`。

- [x] **手順 1: テストを書く** ガント: 回答予定日が昨日の待ちに `待ち: ベンダーX ・ 10/19 ▲ 1 日超過`、回答予定日が今日・未来・なしの待ちに `▲` がない。リスト・催促欄・札: 同じ N の `▲ N 日超過`。期限超過の札 `期限超過 N日` は変わらない。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。ガントとスケジュールを実ブラウザ（サンプルは `?today=2026-10-20&time=10:15`）で開き、4 か所の文言と赤を目で確かめる（未確認の項目は、最終報告に書く）。
- [x] **手順 4: コミット** `feat: 待ちの回答予定日の超過日数を「▲ N 日超過」で出す`。

---

### Task 3: 期間の文字と、フィルタの状態バッジ・中止の扱い　SPEC 流れ 8・9

**場所:**
- 追加: `src/ui/common.js` に `PROJECT_STATUS_CLASS`（`計画中→plan`、`進行中→prog`、`保留→hold`、`完了→done`、`中止→stop`）と `projectBadgeHtml(status): string`（`<span class="pbadge pb-hold">保留</span>`。未知の状態は空文字）。
- 追加（純関数）: `src/ui/views/project.js` に `chipProjects(data, filter): Project[]`（`status` が `完了`・`中止` でなく、または `id === filter`）。`src/ui/views/gantt.js` に `isClosedProject(data, p): boolean`（`p.status` が `完了`・`中止`、または、タスクが 1 件以上あって全部 Done）。
- 変更: `project.js:135-136`（タブを `chipProjects` で作り、各タブの名前の右に `projectBadgeHtml`。「すべて」「プロジェクトなし」には出さない）、`gantt.js:65-67`（`closed` を `isClosedProject` に）、`gantt.js:70`（隠したときの文言を「完了・中止したプロジェクトを隠しています」に。`views.test.js:754` も直す）、`gantt.js:120`（期間の `<span class="mono proj-term">`）、`theme.css`（`.proj-term{font-size:14px}`、`.pbadge` の形だけ。色はタスク 10）。

**インターフェース:** 提供: `projectBadgeHtml`・`PROJECT_STATUS_CLASS`（タスク 5・10 が使う）、`chipProjects`、`isClosedProject`。

- [x] **手順 1: テストを書く**
  - `chipProjects`: 完了・中止は出ない／選択中なら出る／計画中・進行中・保留は出る。
  - `isClosedProject`: 状態が中止で出る／状態が進行中で全部 Cancelled は隠さない（今の「全部 Done」の規則のまま）／全部 Done は隠す。
  - ガント: `hideDone` かつ複数のプロジェクトで、中止のプロジェクトが隠れる。1 つだけ選んでいるときは隠れない。
  - タブ: 各プロジェクトのタブに `pbadge`。「すべて」「プロジェクトなし」にはない。リストの「すべて」は、完了・中止のプロジェクトも含む（変えない）。
  - 期間の `<span>` に `proj-term`。`theme.css` に `.proj-term{font-size:14px}`（`app-source.test.js` の `css.includes` の形）。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。タブが横にあふれないか（`.chips-row`）を実ブラウザで見る。
- [x] **手順 4: コミット** `feat: フィルタのタブに状態のバッジを出し、中止を完了と同じく外す。ガントの期間を 14px にする`。

---

### Task 4: 最後のチェックで Done の確認　SPEC 流れ 1

**場所:**
- 追加（純関数）: `src/ui/donecheck.js` に `lastCheckAsk(before: Task, after: Task, kept: Set<string>): boolean`。真になる条件: `after` の状態が Done・Cancelled でない、`checklistOf(after)` が 1 件以上、`before` の未チェックが 1 件以上で `after` が 0 件、`kept` に `after.id` がない。
- 変更: `src/ui/views/prio.js:34` `doneAskHtml(pd)`（`pd.stage === "last"` の描画を足す。文言「すべてチェックしました。Done にしますか？」、ボタン `data-lastok`「Done にする」と `data-lastkeep`「続ける」。`check`・`future`・`stage` なしの描画は変えない）。`src/ui/app.js`: `S` に `ckKept: new Set()`（`loaded()` で空に戻す）、`onChange` の `ckdone` 分岐（`:1194`）— `done` が真のとき、変更前のタスクを控え、`apply` のあと `lastCheckAsk` が真で、かつ**実績フォームを開いていない**（`S.screen === "schedule" && actualFormTask(...)?.id === tid` が偽）で、かつ右の列の「今日の分を完了」モード（`S.tdMode === "today"`）でないとき、`S.pendingDone = { id, status: "Done", stage: "last", n, future, open: [], checkAll: false }` を立てて描き直す（`n`・`future` は `planDone(S.data, id, "Done", clock())`）。`done` が偽のとき `S.ckKept.delete(tid)`。click: `data-lastok`（`future.length` があれば `stage: "future"` に進め、なければ `S.pendingDone = null; setStatus(id, "Done", [])`）、`data-lastkeep`（`S.ckKept.add(id); S.pendingDone = null; render()`）。`dropStaleAsk`（`:937`）に、`stage === "last"` で未チェックが 0 件でなくなった・Done になった・消えた確認を捨てる処理。
- 注意: `S.ckBase` は右の列の完了欄でも非 null なので、実績フォームの判定に使わない。`data-ckall`・`data-tdckall` は `ckdone` の change を通らないので、「残りをすべてチェック」では自動で出ない。属性名に `ckkeep` の語を使わない（`app-source.test.js:1083` が禁止）。`changeStatus` の先頭行（`S.pendingDone = null; S.pendingWait = null;`）は変えない（`app-source.test.js:52`）。

**インターフェース:** 提供: `lastCheckAsk`、`S.pendingDone.stage === "last"`。タスク 5 は、この確認のあとに出す。

- [x] **手順 1: テストを書く**
  - `lastCheckAsk`: 最後のチェックで真／未チェックが残れば偽／Done・Cancelled は偽／項目 0 件は偽／チェックを外す変更は偽／`kept` にあれば偽／別のタスクは `kept` に影響されない（レビュー点 1）。
  - `doneAskHtml({ stage: "last", ... })`: 文言とボタン 2 つ。`check`・`future` の描画が変わらない（`views.test.js:1828-1843` が通る）。
  - `app-source.test.js`: `onChange` の `ckdone` 分岐に `lastCheckAsk` と `actualFormTask` の判定がある、`data-ckall`・`data-tdckall` の処理には確認を立てる記述がない。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。実ブラウザで、リストの展開行・ガントの編集の窓・右の列の完了欄の 3 か所で、最後のチェックの確認が出る／実績フォームでは出ない／「続ける」でチェックを外すまで出ない／未来の予定の枠があれば「解除して Done にする」の段が挟まる、を確かめる。
- [x] **手順 4: コミット** `feat: 最後のチェックを入れたとき、Done にするかを確認する`。

---

### Task 5: プロジェクトの完了・中止の確認と、ガント見出しの状態バッジ　SPEC 流れ 2

**場所:**
- 追加（純関数）: `src/ui/donecheck.js` に `projectCloseAsks(before: Data, after: Data): Array<{ projectId: string, to: "完了" | "中止" }>`。`before` と `after` の両方にあり、`after` の状態が 計画中・進行中・保留 のプロジェクトで、そのプロジェクトのタスクの未完了（`!isClosed(t)`、`schema.js:18`）が `before` で 1 件以上・`after` で 0 件のとき。行き先は、`after` に Done が 1 件でもあれば `完了`、なければ `中止`。結果は `data.projects` の並び。`src/ui/views/prio.js` に `projectCloseAskHtml(ask, projectName)`（文言「プロジェクト X を『完了』にしますか？」「…『中止』にしますか？」、ボタン `data-pcok`・`data-pcno`「続ける」）。
- 変更: `app.js` — `S.pendingClose: []`（`loaded()` とタブ切替で空にする）。`setStatus`（`:952`）・`data-tdsave` の `completeTask` 経路（`:714-719`）・`bulkRun`（`:967`。`op.kind === "status"` のときだけ）で、変更前の `S.data` を控え、`apply` が成功したら `S.pendingClose.push(...projectCloseAsks(before, S.data))`。`render`（`:133`）で、`actAsk` の隣に、先頭を `afterbegin` で出す。click: `data-pcok` → `apply((d) => updateProject(d, pid, { status: to }), …)` して先頭を外す／`data-pcno` → 先頭を外す。先頭のプロジェクトがもう対象でない（状態が変わった・未完了が戻った・消えた）ときは捨てる。`gantt.js:120`: 状態を `projectBadgeHtml` の形の選択にする（`<select data-pf="status" data-pid>`。`onChange` の `data-pf` 分岐（`:1184-1188`）をそのまま使う。右に ▾）。「プロジェクトなし」には付けない。
- テストを直す: `app-source.test.js:170`（`setStatus` を 1200 文字で切っている）・`:789`（1500 文字）を、`fnSource("setStatus")`（`:7`）で切る形に。`bulkRun` の検査（`:1394`）は、`Math.min(20000, 3200 + skip.length * 120)` と `{ ms })` の文字列を残す。

**インターフェース:** 消費: `projectBadgeHtml`（タスク 3）、`stage: "last"` の確認（タスク 4。「Done にする」は `setStatus` に着地するので、フックは `setStatus` に置けば順序が守られる）。提供: `projectCloseAsks`。

- [x] **手順 1: テストを書く**（`donecheck.test.js`）: 1→0 で出る／2→1 で出ない／完了・中止のプロジェクトは出ない／全部 Cancelled は `中止`、Done が 1 件でもあれば `完了`／定例タスクの Done（`after` に次回のタスクが入る）は出ない（レビュー点 2）／一括で 2 つのプロジェクトが同時に 0 になると 2 件、`data.projects` の順／未チェックで飛ばされた Done のため未完了が残るプロジェクトは出ない（レビュー点 3）／`before` で既に 0 件・タスク 0 件のプロジェクトは出ない。`projectCloseAskHtml` の文言とボタン。ガント見出しに `data-pf="status"` の選択と `pbadge`、プロジェクトなしにはない。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。実ブラウザで、ボード・ガントの編集の窓・右の列・リストの一括操作（複数のプロジェクト）で、確認が順に出る／完了にしたプロジェクトをプルダウンで選び直して状態を戻せる／inbox の承認で全部終わっても出ない、を確かめる。
- [x] **手順 4: コミット** `feat: 全タスクが終わったプロジェクトの完了・中止を確認する。ガントの見出しで状態を選べる`。

---

### Task 6: ガントからのマイルストーン追加　SPEC 流れ 6

**場所:**
- 変更: `src/ui/views/gantt.js:115-117`（`msRow` を、`p.id !== null`（プロジェクトなしでない）なら、マイルストーンが 0 件でも出す。`.g-label` 側に「＋ マイルストーン」`data-msgopen="pid"`。開いている（`opts.msAdd?.pid === p.id`）ときは、名前の `<input data-msadd-name data-enter="msadd">`、`dateInputHtml`（初期値 `p.due`）、「追加」`data-msgok`・「やめる」`data-msgno`）、`src/ui/views/project.js:141`（`renderGantt` の opts に `msAdd` を渡す）、`src/ui/app.js` — `S.msAdd: null`（`{ pid }`）、click の 3 つ、`submitMsAdd`（名前が空なら `badField` で追加しない、日付が不正なら `firstBad` で赤にして追加しない、通ったら `apply((d) => addMilestone(d, pid, { name, date }), "マイルストーンを追加しました")` して `S.msAdd = null`）、`ENTER.msadd`（`imeActive(e)` の間は除く）、`Escape` で閉じる。入力欄を **`.g-label` 側** に置く（`.g-lane` の高さは `layoutMilestones` が上書きするため）。`S.addAt`（タスク追加）と同時には開かない（片方を開いたら、もう片方を閉じる）。
- 変更しない: リストの追加（`data-msadd`。仮の名前で即追加）。

- [x] **手順 1: テストを書く** 0 件のプロジェクトにも `g-msrow` と「＋ マイルストーン」がある／プロジェクトなしにはない（`views.test.js:1950` が通る）／`msAdd` が開いているとき入力欄と初期日付（`p.due`）／`app-source.test.js`: `submitMsAdd` に `badField`・`firstBad`・`isDate` 相当の検査と `addMilestone` がある（名前が空・日付が不正で追加しない。レビュー点 5）／`ENTER.msadd` が `imeActive` を見る。`views.test.js:1494-1496` の高さの検査が通る。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。実ブラウザで、追加の入力欄が開いて行が高くなっても `.g-lane` が崩れない、Enter・日本語変換中の Enter、日付の赤、を確かめる。
- [x] **手順 4: コミット** `feat: ガントのマイルストーン行から、マイルストーンを追加できる`。

---

### Task 7: 見出しの並び替え（純関数）　SPEC 流れ 5

**場所:**
- 追加: `src/ui/edit.js` に `moveSection(data, projectId, unit, target): Data`。`unit` は `{ kind: "group" | "subgroup", group: string, subgroup: string }`、`target` は `{ beforeGroup: string | null, beforeSubgroup: string | null }`（`null` ＝ 末尾）。`core/groups.js` の `groupSections` でそのプロジェクトの組（大項目, 中項目）を作り、`unit` の組（大項目ごとなら、`group` が同じ全部の組）を `target` の前へ移し、組の順にタスクを並べ、`moveTask`（`edit.js:264`）と同じ方法でそのプロジェクトのタスクの位置へ戻す（ほかのプロジェクトのタスクの位置は動かさない）。中項目は同じ大項目の中だけ。今と同じ並びなら同じ `data`（`===`）を返す。「大項目なし」の組・別のプロジェクトへは動かさない（同じ `data` を返す）。
- 追加: `src/ui/dnd.js` に `planSectionOrderAt(data, unit, rows, i, upper): { beforeGroup, beforeSubgroup } | null`（`planOrderAt`（`:39`）と同じ形。動かせない落とし先は `null`）。`src/core/groups.js` に `sectionKinds(secs): Array<"group" | "subgroup" | null>`（`groupSections` の出力から、各組の「取っ手の種類」を返す。大項目の最初の組は `"group"`、ほかは `"subgroup"`、大項目が空の組は `null`）。

**インターフェース:** 提供: `moveSection`・`planSectionOrderAt`・`sectionKinds`（タスク 8 が使う）。

- [x] **手順 1: テストを書く**（`edit.test.js`・`dnd.test.js`。`edit.test.js:405-475`・`dnd.test.js:53-69` の fixture に倣う）
  - `moveSection`: 大項目ごと動かすと配下の全中項目が動く／中項目は同じ大項目の中だけ動く（別の大項目へは動かず、同じ `data`）／ほかのプロジェクトのタスクの位置が変わらない／同じ大項目のタスクがデータの中で離れていても、動かしたあとはつながる（レビュー点 4）／同じ位置に落とすと同じ `data`（`===`）／「大項目なし」の組は動かせない／タスクがすべて別のプロジェクトの間に挟まっていても、そのプロジェクトのタスクの位置へ戻る。
  - `sectionKinds`: 大項目が 2 つ、各 2 つの中項目で `["group","subgroup","group","subgroup"]`。大項目が空の組は `null`。中項目が 1 つだけの大項目は `"group"`。
  - `planSectionOrderAt`: 上半分・下半分で `beforeGroup`・`beforeSubgroup` が変わる／別の大項目への中項目は `null`。
- [x] **手順 2: 実装する**（上のシグネチャ。`moveTask` の末尾の `data.tasks.map((x) => x.projectId === pid ? order[k++] : x)` を共通にしてよい）。
- [x] **手順 3: 検証** `npm test`。
- [x] **手順 4: コミット** `feat: 大項目・中項目ごとに並び替える純関数を足す`。

---

### Task 8: 見出しの並び替え（取っ手とドラッグ）　SPEC 流れ 5

**場所:**
- 変更: `src/ui/views/gantt.js:170-177` `heading(sec)` と `src/ui/views/project.js:86-89`（見出し行）に、取っ手 `<span class="mv" draggable="true" data-mvsec="…">⠿</span>` を 1 つ（`data-mvh` は使わない。`views.test.js:1582` が数を検査している）。値は `pid`・`kind`（`sectionKinds`）・`group`・`subgroup` を JSON にして、エスケープして入れる。出さない条件: `opts.filtering`、ガントで `hideDone` により、そのプロジェクトに隠れた行がある、`sec.group === ""`（大項目なし）、`p.id === null`（プロジェクトなし）。`src/ui/app.js`: `dragstart`（`:1246`）で `data-mvsec` を拾い、`drag = { kind: "secorder", … }`。`planOrder`（`:1267`）は同じ行の読み取り（`info(r)`）を使い回し、`kind` で `planOrderAt` か `planSectionOrderAt` を呼び分ける。`dragover`（`:1311`）・`drop`（`:1347`）に `secorder` の分岐を足し、`drop` は `apply((d) => moveSection(d, pid, unit, target), "並べ替えました")`。見出し行の「タスクのドラッグの落とし先」（`data-mvgrp`）は変えない。ハイライトは `.drop-before`・`.drop-after`。
- 変えない文字列: `app-source.test.js:491-500` が見る `s.dataset.mvrow`、`:1046` の `data-tdrag` の判定。

- [x] **手順 1: テストを書く** ガント・リストの見出し行に `data-mvsec` が出る／絞り込み中は出ない（`views.test.js:2880-2890` の隣）／`hideDone` で隠れた行があるプロジェクトでは出ない（`:199-203` の隣）／「大項目なし」・プロジェクトなしの見出しには出ない／`data-mvh=` の数がタスク数のまま（`:1582`）／`app-source.test.js`: `dragstart` が `data-mvsec` を読み、`drop` が `moveSection` を呼ぶ。
- [x] **手順 2: 実装する**（上の場所）。
- [x] **手順 3: 検証** `npm test`。実ブラウザで、ガントとリストの両方で、大項目の最初の行の取っ手で大項目ごと、ほかの行の取っ手で中項目ごと動く、並び替えのあと保存したデータの順に反映される、を確かめる（実ブラウザ・実ファイルは、できなければ「未確認」と報告する）。
- [x] **手順 4: コミット** `feat: ガント・リストで、大項目・中項目を「⠿」で並び替えられる`。

---

### Task 9: 待ちラベルの全文表示と折り返し　SPEC 流れ 4

**場所:**
- 変更: `src/ui/theme.css:143`（`.g-lane .gwait-lab` の `max-width:14em`・`overflow:hidden`・`text-overflow:ellipsis` を外す。折り返す class `.gwait-lab.wrap2`: `white-space:normal`、幅の指定、2 行）。`:665` の `.gwait-lab.afterdue{margin-left:130px}` は、実測と役目が重なるので、必要なら整理する。
- 追加（純関数）: `src/ui/views/gantt.js` に `needsWrap(label: Rect, obstacles: Rect[]): boolean`（矩形の重なり。`export`。`assignLevels`（`:23`）と同じく、`views.test.js` から呼べる）。`layoutWaitLabels(gbodies)`（`layoutMilestones`（`:38`）と同じ形。先に全部を測り、そのあと全部を書く。ラベルが同じ `.g-lane` の `.gbar`・`.dot.mk`・`.g-due`・ほかの `.gwait-lab` と重なるとき `wrap2` を付け、そのレーンの高さを増やす。折り返さないときは今の高さのまま）。
- 変更: `src/ui/app.js:85` `drawAllDeps`（`layoutMilestones(bodies); layoutWaitLabels(bodies); drawDeps(bodies);` の順。線を引く前に高さを確定する）。ホバーの全文: バーの `title`（`gantt.js:142` の `label` に、待ちの全文「待ち: 待ち先 ・ 回答予定日 ▲ N 日超過」を足す。ラベルは `pointer-events:none` のまま、イベントの変更を避ける）。

- [x] **手順 1: テストを書く** `needsWrap`: 重ならなければ偽／バーと重なれば真／期限の日付の文字と重なれば真／隣のラベルと重なれば真。バーの `title` に待ちの全文がある。`theme.css` に `14em` と `text-overflow:ellipsis` が `.gwait-lab` の規則にない（`css.includes` の形）。`layoutWaitLabels` は、偽の DOM 要素で、重なるラベルに `wrap2` が付き、レーンの高さが増え、重ならないラベルは付かない（`views.test.js:1499-1510` の `layoutMilestones` のテストに倣う）。
- [x] **手順 2: 実装する**（上の場所）。左へ回したラベルがレーンの左端を越える場合は、折り返して収める。
- [x] **手順 3: 検証** `npm test`。実ブラウザ（ライト・ダーク・幅 900px 以下）で、長い待ち先名のラベルが全文読める、右端で左へ回る、他のバーと重ならない、を確かめる。
- [x] **手順 4: コミット** `feat: ガントの待ちラベルを省略せず全文で出し、重なるときは 2 行に折り返す`。

---

### Task 10: プロジェクト状態の色　SPEC 流れ 10

**場所:**
- 変更: `src/ui/theme.css`
  - 変数（3 か所すべて）。名前は `--pj-<状態>-c`（文字・枠）・`--pj-<状態>-bg`（背景）・`--pj-<状態>-bar`（バー）。値（Artifact の色案 1 と同じ）:

    | 状態 | ライト c / bg / bar | ダーク c / bg / bar |
    |---|---|---|
    | 計画中（plan） | `#5A6678` / `#EEF1F5` / `#AEB8C7` | `#B4BFCF` / `#222E42` / `#5B6A82` |
    | 進行中（prog） | `#0B6E8A` / `#DCEEF4` / `#5FA9BF` | `#55B8D4` / `#17323D` / `#3C8CA6` |
    | 保留（hold） | `#2A62A8` / `#E1ECFA` / `#A9C8EE` | `#8DBBF0` / `#1C2D44` / `#4A74A8` |
    | 完了（done） | `#2E7D5B` / `#E1F3EA` / `#8CCBAB` | `#5CC08F` / `#14301F` / `#3F8F67` |
    | 中止（stop） | `#6B7280` / `#ECEDEF` / `#C2C6CE` | `#A3AEBE` / `#262E3B` / `#566174` |

  - `.pbadge.pb-<plan|prog|hold|done|stop>`（文字・枠・背景・太字）。ガントの見出し `section.pg[data-pst="保留"]` などの `.pgstick`・`.pg-head` の背景（保留・完了・中止のみ。薄い色。sticky が透けないよう不透明な色）、完了・中止の名前と期間 `opacity:.65`、中止の名前に取り消し線、合計バー `.gsum`（保留: 青い斜線の破線の枠＝`repeating-linear-gradient` と `border: 1px dashed`、完了: 緑の塗り、中止: 灰色の枠線だけ・塗りなし）。リスト `section.panel[data-pst]` の `.pstick` の背景。配下のタスクの行（ガント: `.g-row:not(.g-grp):not(.g-head):not(.g-msrow):not(.g-sumrow)`、リスト: そのプロジェクトの `tr`）は、保留・完了・中止のとき行全体に `opacity:.45`（初期値）。見出し行・マイルストーン行・全体バー行・日付軸は薄くしない。
- 変更: `gantt.js:189` `<section class="pg" …>` と `project.js:106` `<section class="panel" …>` に、`data-pst="<状態>"` を足す（`class` は変えない。`views.test.js:737` の `sections()` の正規表現を壊さない）。プロジェクトなしには付けない。

- [x] **手順 1: テストを書く** `section.pg`・`section.panel` に `data-pst`（5 状態）／プロジェクトなしにはない／`class="pg"` の形が変わらない（`sections()` が通る）／`theme.css` に、各状態の変数が 3 か所に 5 状態分ずつある（`css.includes` の形）／`.pbadge.pb-hold` などの規則がある。
- [x] **手順 2: 実装する**（上の場所）。`opacity` を行に掛けて、日付軸・見出しの sticky の重なり順が崩れるときは、`.g-label` と `.g-lane` の子に分けて掛ける。
- [x] **手順 3: 検証** `npm test`。実ブラウザ（ライト・ダーク）で、5 状態が、見出し・タブのバッジ・配下の行で見分けられる、バッジの文字・斜線・取り消し線でも区別できる、保留の遅れの帯が薄い行の中で読める、を確かめる。45% は、ここで確かめて調整する（調整したら SPEC の値も直す）。
- [x] **手順 4: コミット** `feat: プロジェクトの状態ごとに色を分け、止まっている・終わっているプロジェクトの行を薄くする`。

---

### Task 11: docs と完了条件

**場所:**
- 変更: `docs/spec/gantt-project-improvements.md`（実装した動作に合わせる。流れ 7 の「inbox の agent と skills の文書にある、プロジェクトの種別を使う指示も直す」は、調べた結果 0 件だったので、文言を直す。確認の置き場・取っ手・45% の調整の結果も反映）、`docs/development/` の対応ファイル（`ui-gantt-list.md`: 見出し・タブのバッジ・並び替え・マイルストーン追加・待ちラベル・色、`ui-today-todo.md`: 催促欄・右の列の完了、`design-decisions.md`: 確認の窓の設計判断（「なぜそうしたか」と、見送った案の理由）、`calculation.md`: 状態の扱い）、`docs/guide.md`（利用ガイド）。`CLAUDE.md` の規則に従い、名前・数を変えた箇所は、`grep -rn "<旧名>" docs/` が 0 件になるまで直す。区切りの作業として、`docs/development.md` と `docs/development/` のバッククォートで囲んだ名前が、コードに実在するか照合する。
- ADR: 重要な決定があれば `docs/adr/` に足す（例: 確認の窓を、既存の部品に足す方針）。なければ、「ADR なし」と PR の本文に書く。
- 台帳 `docs/README.md` を更新する。ただし、台帳の編集と `git commit` は、別のコマンドで実行する。
- この計画の先頭を `状態: 完了` にして `docs/plans/archive/gantt-project-improvements.md` へ移し、台帳の行を直す。

- [x] **手順 1: docs を直す**（上の場所）。
- [x] **手順 2: 検証** `npm test`・`npm run build`（`assets/project-lens.html` がコミットされている）・`grep -rn "PROJECT_TYPE\|種別（増設" docs/ plugins/project-lens/src` が 0 件（SPEC・決定の木・この計画の説明を除く）。
- [x] **手順 3: コミット** `docs: ガント・リストの改善の実装に合わせて SPEC・開発文書・利用ガイドを直す`。
- [x] **手順 4: 計画を完了にして移す**（別のコミット） `docs: ガント・リストの改善の実装計画を完了にする`。
- [x] **手順 5: 最終報告** 未確認の項目（実機の日本語入力・ダークテーマ・幅 900px 以下・実ファイルへの保存・`docs/images` のスクリーンショットの撮り直し）を、報告に書く。push と PR は、利用者に確認する。
