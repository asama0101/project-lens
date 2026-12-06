状態: 進行中

# 開始・終了ボタンと予定変更 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/start-stop.md`）の流れと受入条件 1〜29 を、動くアプリにする。
**進め方:** データ形式 `running`（タスク 1）→ 純関数（開始・取り消す・終了・切り替え。タスク 2・3）→ 右の列の表示（タスク 4）→ 欄・確認・会議の廃止の配線（タスク 5）→ 開始・終了・切り替えと固定の段の配線（タスク 6）→ カレンダーのブロック（タスク 7）→ 週表示の「選んだ日の予定」と枠の縮め（タスク 8）→ docs と完了条件（タスク 9）。app.js を触るタスク 5〜8 は、並べずに順に進める。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium、`file://`、`?today=2026-10-20&time=10:15`）。
**SPEC:** `docs/spec/start-stop.md`（「受入 N」は、その節の番号。節の名前で探す。行番号は書かない）。画面案は SPEC の図（`docs/images/start-stop-design.svg`）。
**ブランチ:** `feat/day-row-start-end`（SPEC のコミット `52acf47` がある。この続きに積む）。**push はしない。**

## 全体の制約（全タスクに掛かる）

- `plugins/project-lens/src/` を変えたら、`npm run build` で `plugins/project-lens/assets/project-lens.html` を作り直し、同じコミットに入れる（古いと `npm test` が落ちる）。
- 画面の文言は日本語。SPEC に書いた文言は、そのまま使う（「開始」「終了」「取り消す」「予定変更」「実績修正」「実績を外す」「この枠を削除」「参加しない」「参加に戻す」「会議の設定」「終了して開始する」「やめる」「作業中 09:00〜」「12/6 23:00 から作業中」「N 分は、15 分未満のため、実績にしませんでした」「「○○」が作業中です。先に取り消してください」「作業中です。先に終了するか、取り消してください」「先に、実績修正で実績を外してください」「この日の予定（12/9）」「選んだ日の予定（12/10）」）。
- 時刻は、押した時点に 1 回だけ切り下げ（15 分。`floorQuarter`）、値で編集関数に渡す。編集関数は、最新のファイルへ当て直されても、その値のまま書く。
- 作業中は 1 つだけ（タスクか会議）。`running` は個人ファイルにだけ書く（`splitData` が共有ファイルへ漏らさない）。
- 閉じたプロジェクト（`isTaskLocked`・`lockReason`）・保留（`isTaskInactive`）のタスクの扱いは、いまのまま。新しいボタンも、押せない・理由を出す作法（`disabled`・`title`）に合わせる。
- 欄と確認は、同時に 1 つだけ開く（1 つ開くと、ほかは閉じる）。Esc で閉じる。状態は画面だけ（保存しない）。
- 暗い配色（`prefers-color-scheme`・`data-theme`）を壊さない。色は既存の CSS 変数を使う。
- コミットメッセージは日本語で、末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。`git add` はファイルを名指しする（`-A` を使わない）。`demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）は、コミットしない。docs の編集とコミットは、別のシェルコマンドにする（フックが、台帳に載っていない文書でコミットを止めるため）。

## 見直しの重点（SPEC が書いていても、テストが取りこぼしやすい入力）

1. 15 分の境目: 09:14 に押すと 09:00。開始 09:05・終了 09:14 は 08:45〜09:00。00:03 開始・00:08 終了（どちらも 00:00）は、「0 分は、15 分未満のため、実績にしませんでした」で、作業中が消える。
2. 日またぎ: 12/7 23:10 開始 → 12/8 00:20 終了は 12/7 23:00〜23:59 と 12/8 00:00〜00:15。23:50 開始 → 00:20 終了は、前日の分（14 分）を実績にしない。23:50 開始 → 00:00 終了は、0 件で、状態は To Do のまま。
3. 重なり: 早めた区間が前の実績と重なる「終了」は、1 件も書かず、重なる実績の時刻を通知し、作業中は残る（切り替えでは、切り替えごと止まる）。
4. 別の端末が先に「終了」「取り消す」を済ませたあと・ほかの端末で既に作業中があるときの「開始」: 何も書かず、競合の扱いに従う。
5. 作業中のタスクが完了・削除された、プロジェクトが閉じた、会議が参加しないにされた・削除された、開始の日が 2 日以上前: 「終了」は押せず、「取り消す」だけ。

---

### Task 1: データ形式 `running`（schema・split・sample）

**ファイル:**
- 直す: `plugins/project-lens/src/core/schema.js`（`validate` に `running` の検査）、`plugins/project-lens/src/core/split.js`（`splitData`・`mergeData`）
- テスト: `tests/schema.test.js`、`tests/split.test.js`（CLI の往復は `tests/intake-cli.test.js` か `tests/inbox-cli.test.js` の既存の形に 1 件足す）

**インターフェース（このタスクが作り、後のタスクが使う）:**
- `data.running`: あるときだけ。`{ kind: "task", taskId, date, start, slotId? }` か `{ kind: "meeting", eventId, date, start }`。
- `validate` のエラー（`inbox` の検査と同じ書きぶり）: `kind` は `task`・`meeting`、`taskId`（会議は `eventId`）は空でない文字列（存在は検査しない）、`date` は日付、`start` は `HH:MM`、`slotId` は、あるとき文字列（`task` のみ）。不正は `running: …` で始まるエラー。

- [ ] **Step 1: 失敗するテストを書く。** `schema.test.js`: 正しい 2 形はエラーなし。`start: "9:5"`・`kind: "x"`・`taskId` なし・`date` 不正・`slotId` が数・`running` が配列、の各々が `running` を含むエラー。`split.test.js`: `splitData` で `running` が `personal` にだけあり `shared` に無い。`mergeData(splitData(d))` で `running` が残る。`running` が無いデータは、項目ごと出ない。`data/sample.json` に `running` が無い。
- [ ] **Step 2:** `node --test tests/schema.test.js tests/split.test.js` が落ちることを確かめる。
- [ ] **Step 3: `validate` に検査を足す。** `inbox` の検査（`ib != null` のブロック）の下に置く。
- [ ] **Step 4: `splitData` は `running` を分割代入で取り出して `personal` にだけ入れ（取り出さないと `rest` から共有へ漏れる）、`mergeData` は `personal.running` があれば `running` を足す。** `emptyPersonal` は変えない。
- [ ] **Step 5:** `node --test tests/schema.test.js tests/split.test.js tests/intake-cli.test.js tests/inbox-cli.test.js` が通る。CLI の往復の 1 件: 個人ファイルに `running` を置いて `intake` か `inbox` の書き込みを通したあとも、`running` が残る。
- [ ] **Step 6: コミット**（`git add` で上の 5 ファイルを名指し）。件名: `feat: 個人ファイルに作業中（running）を持てるようにする`。

---

### Task 2: 作業中の純関数（開始・取り消す・終了）

**ファイル:**
- 作る: `plugins/project-lens/src/ui/running.js`（`edit.js` と同じ階層。`edit.js` の関数を使うため）、`tests/running.test.js`
- 直す: `plugins/project-lens/src/ui/edit.js`（`recordDayActual` を `export` し、枠 ID を優先する引数を足す。値は `core/dates.js` の `toMin`・`toHHMM` を使う）

**インターフェース（このタスクが作り、後のタスクが使う）:**

```js
export const floorQuarter = (time) => string;                 // "09:12" → "09:00"、"23:59" → "23:45"
export function runningInfo(data, now): null | { kind, id, title, date, start, canFinish: boolean, reason: string };
//   id は taskId か eventId。title は削除済みなら "（削除されたタスク）"／"（削除された会議）"。
//   canFinish: false の条件（SPEC「共通の規則」）: タスクが Done・プロジェクトが完了・タスクが無い／会議が skip・無い／
//   タスクの開始の日が now.date の 2 日以上前か now.date より後／会議の開始の日が now.date と違う。
//   reason は、canFinish が false の理由の文（UI が表示。「完了したタスクです」など。文言は SPEC の既存語に合わせる）
export function canStart(data, target, now): { ok: boolean, reason?: string };
//   target = { kind: "task", taskId } | { kind: "meeting", eventId }。見ている日が今日で、行の「開始」を出す条件（SPEC「タスクの行のボタン」「会議の「開始」「終了」」）
export function startRunning(data, target, floored: { date, time }, { slotId, expect } = {}): data;
//   expect = 押した時点の画面の data.running（null か同一性のキー）。最新のデータの running が expect と違えば Error。
//   別の作業中があれば Error（切り替えは Task 3）。running を { kind, …, date: floored.date, start: floored.time, slotId? } に
export function cancelRunning(data, { expect }): data;          // running を消す。expect と違えば Error。実績は触らない
export function finishRunning(data, floored: { date, time }, { expect }): { data, notes: string[], wrote: number };
//   task: SPEC「「終了」」の 1〜6 と「日をまたいだ作業中」。会議は Task 3。notes は通知文（15 分未満・重なり以外の注意）。
//   重なりなど書けないときは Error（message に重なる実績の時刻）。入力のデータは変えない。
//   書けた分があるか、実績にしなかった分があるときだけ running を消す。wrote = 書いた実績の数（0 のとき状態は変えない）
export function spansOf(run, floored): { spans: [{date,start,end}], dropped: [{date, minutes}] };   // 切り下げ・15 分の規則・日またぎの分割だけ（データを読まない純計算）
```

`recordDayActual(d, task, slot, now, slotId?)`: `slotId` を持ち、その枠が残っていて、枠の日付が `slot.date` と同じで、実績が無ければ、その枠へ（`recordSlotActual`）。そうでなければ、いまの規則（その日の最初の実績のない予定の枠、なければ実績だけの枠）。

- [ ] **Step 1: 失敗するテストを書く。** `spansOf` の値（見直しの重点 1・2、受入 6・7 の値そのまま）: 09:12 に開始し 10:05 に終了 → `09:00〜10:00`。開始 `09:00`・`floored` 終了 `09:00`（時計が戻る・0 分）→ `08:45〜09:00`。開始 `00:00`・終了 `00:00` → 空、`dropped` に 0 分。開始 `23:45`・終了 `23:45` → `23:30〜23:45`。12/7 `23:00` → 12/8 `00:15` → 2 件（`23:00〜23:59`、`00:00〜00:15`）。12/7 `23:45` → 12/8 `00:15` → 前日の分（14 分）を `dropped`、`00:00〜00:15` のみ。12/7 `23:00` → 12/8 `00:00` → `23:00〜23:59` のみ、当日分 0 分を `dropped`。12/7 `23:45` → 12/8 `00:00` → 0 件、`dropped` 2 件。`runningInfo` の `canFinish` の各条件。`finishRunning`: 予定の枠が無い → 実績だけの枠、あれば最初の実績のない枠の `actual`、`slotId` の枠が残っていれば、その枠（2 つ目の枠で開始した場合）、`slotId` の枠が消えた・実績が入った場合は最初の実績のない枠。To Do・Waiting は In Progress（Waiting の待ち先は外れる）。重なる実績があれば Error で入力のデータが同じ。`expect` が違えば Error。チェックリストに未完了があっても書ける。`startRunning` で、状態は変わらない。
- [ ] **Step 2:** `node --test tests/running.test.js` が落ちることを確かめる。
- [ ] **Step 3: `running.js` に、シグネチャのとおりに実装する。** `spansOf` は純計算（長さ 15 分に満たなければ開始を終了の 15 分前へ。同じ日で 00:00 より前へ早められなければ空と `dropped`。日またぎは、全体に 15 分の規則を当てたあと日ごとに分け、日ごとの切れ端の 15 分未満は `dropped`）。`finishRunning` は、日ごとに `recordDayActual` を呼び、1 日でも失敗したら全体を捨てる（`edit.js` の関数は Error を投げる。純関数で、入力は変わらない）。重なりの通知文は、`addActual` の「他の実績（HH:MM〜HH:MM）と重なっています」をそのまま使う。
- [ ] **Step 4:** `node --test tests/running.test.js tests/edit.test.js` が通る（`recordDayActual` の変更で、既存のテストが変わらない）。
- [ ] **Step 5: コミット。** 件名: `feat: 作業中の開始・取り消す・終了の純関数を足す`。

---

### Task 3: 会議の開始・終了と切り替え（純関数）

**ファイル:** 直す: `plugins/project-lens/src/ui/running.js`、`tests/running.test.js`

**インターフェース:**

```js
// Task 2 の startRunning / finishRunning は、target / run の kind で会議も扱う（会議の終了は下）
export function switchRunning(data, target, floored, { expect, slotId }): { data, notes: string[] };
//   前の作業の finishRunning と、次の startRunning を、E = floored で続けて行う。どちらかが Error なら、全体が Error（データは変わらない）。
//   Done の確認用の情報は返さない（SPEC Q23）。
export function switchPreview(data, target, floored): { text: string, canSwitch: boolean };
//   確認の本文（「「A」を 10:00 で終了して実績にし、「B」を開始します」＋添え書き「開始を 09:45 に早めて 15 分にします」
//   ／「15 分未満のため、実績になりません」）。前の作業が「取り消す」だけのとき canSwitch: false、text は「「○○」が作業中です。先に取り消してください」
```

会議の `finishRunning`（SPEC「会議の「開始」「終了」」）: 切り下げて、15 分に満たなければ開始を終了の 15 分前へ（会議の予定の開始より前になってよい。同じ日で 00:00 より前へ早められないときは、実績にせず通知して作業中を消す）。`setMeetingActual` で書く（確認済みになる）。会議に実績が既にあれば、何も書かず Error（作業中は残る）。会議の実績に、ほかの実績との重なりの検査は足さない。

- [ ] **Step 1: 失敗するテストを書く。** 受入 14（10:00 開始・10:50 終了 → `10:00〜10:45`、確認済み。10:00 開始・10:05 終了 → `09:45〜10:00`）。会議に実績が既にある → Error・running 残る。受入 17: A（タスク）が 09:00〜、10:05 に B の開始 → 確認の本文が 「「A」を 10:00 で終了して実績にし、「B」を開始します」、実行すると A の `09:00〜10:00` が実績・B が `10:00` 開始・running が B のみ・Done の確認なし。A が 10:00 開始・10:05 切り替え → 添え書き、`09:45〜10:00`。A の時間が実績と重なる → Error でデータ同じ。前の作業が `canFinish: false` → `canSwitch: false`。会議 → タスク・タスク → 会議の切り替え。
- [ ] **Step 2:** `node --test tests/running.test.js` が落ちることを確かめる。
- [ ] **Step 3: 実装する。** `switchRunning` は、`finishRunning` と `startRunning` を続けて呼ぶだけの合成にする（失敗は伝わる）。
- [ ] **Step 4:** `node --test tests/running.test.js` が通る。
- [ ] **Step 5: コミット。** 件名: `feat: 会議の開始・終了と作業中の切り替えの純関数を足す`。

---

### Task 4: 右の列「この日の予定」の表示（タスクと会議の行）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`row`・`retimeForm`・`renderSideFull`・`todoParts`）、`plugins/project-lens/src/ui/views/prio.js`（必要なら札）
- 作る（同じファイルの中でよい）: `dayPlanHtml(data, today, day, opts)`（行の一覧だけを返す部品。`renderWeekSide` とは別。タスク 8 が使う）、`meetingRowHtml`、`actualFixForm`
- テスト: `tests/views.test.js`、`tests/week.test.js`（並びが `core/week.js` の `todayTasks` に入る場合）

**インターフェース:**

```js
dayPlanHtml(data, today, day, ctx): string
//   ctx: { now, running, actuals, retime, actFix, askDel, askActClear, askMtgClear, mtgSet, mtgSkipped (Set: 参加しないを押した直後の会議 ID), side(= 完了・今日へ・催促の既存の状態), highlight }
//   見出し「この日の予定（M/D）」は renderSideFull / 選んだ日の予定が付ける。ここは <ul> と案内の文だけ。
export const retimeForm: (s, { askDel, lock })  // 「予定変更」の欄。見出しの行の右端に「この枠を削除」。実績のある枠は入力・保存・削除を無効にして「先に、実績修正で実績を外してください」
export const actualFixForm: (s, { askClear, lock }) // 「実績修正」の欄。見出し「実績修正: 件名」・右端「実績を外す」（確認つき）・日付・開始・終了・長さ・「実績を保存」「キャンセル」
```

行の規則（SPEC「タスクの行のボタンと、上の固定の段」「「この日の予定」と、会議の行」）:
- 並び: 未完了のタスクと会議を時刻順（同じ時刻は会議が先）。完了したタスクと参加しない会議は、最下部の組（組の中も時刻順）。タスクの時刻は、その日の最初の枠の開始（実績だけは実績の開始）。
- タスクの行: 「開始」（今日の行・未完了・作業中のタスクでない）。作業中のタスクは「終了」「取り消す」と「作業中 09:00〜」（開始の日が今日でないときは「12/6 23:00 から作業中」）。見ている日が今日でないときは、「開始」「終了」を出さない。作業中のタスクは「完了」と完了の入力欄を出さない（理由は「作業中です。先に終了するか、取り消してください」）。枠のボタンは、実績の無い予定の枠は「予定変更」、実績のある枠は「実績修正」（実績のある予定の枠は両方）、実績だけの枠は「実績修正」のみ。「外す」「実績を外す」のボタンと、`unplanBtn`・`askUnplan` は、無くす。
- 会議の行（`data-mtgrow`）: 件名・時刻・プロジェクト名・実績（「実績 10:30–11:15」）・作業中の印。ボタン: 「開始」（今日の・始まった・参加しない会議でない・実績が無い・作業中でない）、「終了」「取り消す」（作業中の会議）、「実績修正」（始まった・参加しない会議でない。実績が無くても出す）、「参加しない」（常に。参加しない会議は「参加に戻す」だけ）、「会議の設定」（開くと、行の下にプロジェクトの選択だけ）。「参加しない」直後は、`mtgSkipped` の会議を、設定が切でも行に残し、取り消し線で「参加に戻す」を出す。会議の「実績修正」の欄は、日付が会議の日で固定（文字）。実績があれば、見出しの行の右端に「実績を消す」（確認「この会議の実績を消します」。ボタンは「消す」「やめる」）。
- 案内（タスクの行が無い日）: 日表示は「この日に予定のあるタスクはありません。候補から「今日へ」を押すか、カレンダーへドラッグします」（ドロップ先 `data-tddrop` を残す）。週表示の「選んだ日の予定」は「…候補をカレンダーへドラッグします」（ドロップ先なし）。
- 行を引く属性: タスクの行は `data-tdrow`（いまのまま）、会議の行は `data-mtgrow`（新設）。強調は `ctx.highlight`（`task:<ID>`／`meeting:<ID>`）に合う行へ、クラス `focus` を付ける。

- [ ] **Step 1: 失敗するテストを書く（`views.test.js`）。** 受入 1・3・10・23・24・25 の行の中身（ボタンの有無・文言・見出し・並び）。完了の入力欄が作業中のタスクの行に出ない。実績のある予定の枠の「予定変更」の欄が、入力・保存・「この枠を削除」を無効にして案内を出す。「実績修正」の欄の「実績を外す」の確認文（予定の枠の実績は「この実績を外します。予定の枠は残ります」、実績だけの枠は「この実績の枠を消します」）。会議の行のボタンの組み合わせ（実績あり・始まっていない・参加しない・作業中）。会議だけの日の案内の文。
- [ ] **Step 2:** `node --test tests/views.test.js` が落ちることを確かめる。
- [ ] **Step 3: 実装する。** `row` からタスクの枠のボタンの組み立てを、枠の種別（実績の有無）で分ける小さな関数へ分ける（`rtBtn`・`unplanBtn` の置き換え）。`todoParts` の `tlist` を、タスクの行と会議の行の併合（上の並び）にして、`dayPlanHtml` へ取り出す。`renderSideFull` の見出しを「この日の予定（M/D）」にする。会議の行・欄は `schedule.js` の `meetingActualBox`・`meetingForm`（タスク 5 で消す）の中身を、行の下の欄として移す。
- [ ] **Step 4:** `node --test tests/views.test.js tests/week.test.js` が通る（このタスクでは、app.js の配線はまだ無いので、`npm test` 全体は、`app-source.test.js` が落ちてよい。落ちる検査は、タスク 5〜8 で直す。落ちたものの一覧を、このタスクの報告に書く）。
- [ ] **Step 5: コミット。** 件名: `feat: 右の列を「この日の予定」にし、タスクと会議の行・予定変更・実績修正の欄を作る`。ビルド出力は、このタスクではコミットしない（app.js がまだ古い表示を使うため、タスク 5 の最後に作り直す）。

---

### Task 5: 欄・確認・会議の廃止の配線

**ファイル:**
- 直す: `plugins/project-lens/src/ui/app.js`（状態 `S`、`clearSel`、クリックの結線、`Escape`・`Delete` の処理、`focusSelector`、`partial` の描き直し）、`plugins/project-lens/src/ui/views/schedule.js`（`meetingActualBox`・`meetingForm`・`actualBox` の削除、`selMtg` の引数、凡例の「選択中」）、`plugins/project-lens/src/ui/theme.css`（`.sel` の CSS）
- テスト: `tests/app-source.test.js`、`tests/views.test.js`

**インターフェース（タスク 6〜8 が使う）:**
- 状態 `S.actFix`（実績修正の欄を開いている枠 ID か `m:<会議 ID>`）、`S.askActClear`（実績を外す確認の枠 ID）、`S.askMtgClear`（会議の実績を消す確認）、`S.mtgSet`（会議の設定の欄）、`S.mtgSkipped`（Set。画面だけ）、`S.highlight`（`{ key, until }`）。`clearSel` が、これらをまとめて消す。
- 欄・確認の排他: 1 つ開く関数 `openOnly(kind, id)` を作り、予定変更（`S.rtOpen`）・実績修正・完了（`S.tdOpen`）・今日へ（`S.tdPlan`）・催促・会議の設定・各確認（`askDelSess`・`askActClear`・`askMtgClear`・切り替え確認）が、これを通して開く。Esc は、開いている 1 つを閉じる。

- [ ] **Step 1: 失敗するテストを書く。** `app-source.test.js`: `selMtg`・`data-mtgact`・`data-mtgactclear`・`data-mtgclose`・`data-mtg"`・`data-mact`・`meetingForm`・`meetingActualBox`・`data-tdunplan`・`data-tdactclear`・Delete キーの会議の削除が、ソースに無い。`data-rtopen`・`data-delsessask`・`data-delsessok`・`data-actfix`・`data-actclearask`・`data-actclearok`・`data-mtgset`・`data-mtgskip` の結線がある。`views.test.js`: 会議のブロックを押しても枠が開かない。
- [ ] **Step 2: 実装する。** 「実績修正」の保存は、予定の枠の実績なら `recordSlotActual`（`setActual`）、実績だけの枠なら `retimeSession`。「実績を外す」は確認のあと、実際の枠の種別（`allSessions` で引く）で `clearActual` か `removeSession`。会議の「実績修正」の保存は `setMeetingActual`、「実績を消す」は確認のあと `clearMeetingActual`。会議の「参加しない」は `updateMeeting(d, id, { skip })` を、右の列を含む全体の描き直し（`partial` でなく `render()`）で行い、直後の行を `S.mtgSkipped` に入れる。「会議の設定」の選択は、いまの `data-mt="projectId"` の保存を、行の下の欄から行う。`retimeSession` の Error 文「先に「実績を消す」を押してください」を「先に、実績修正で実績を外してください」に直す（`sessions.js`、`tests/sessions.test.js` の対応する検査）。選択に頼っていた `focusSelector` の経路・凡例の「選択中」・`.sel` の CSS・`selMtg` の掃除を消す。
- [ ] **Step 3:** `npm run build` のあと `npm test` が通る（タスク 6〜8 の機能に関わる検査は、まだ無いので、落ちない）。受入 10・23・25・26 を、Playwright で目視する（Chromium、`file://…/plugins/project-lens/assets/project-lens.html?today=2026-10-20&time=10:15`、サンプルは `plugins/project-lens/data/sample.json`）。
- [ ] **Step 4: コミット。** 件名: `feat: 予定変更・実績修正・会議の行の欄を配線し、会議の選択と実績・編集の欄を廃止する`。ビルド出力を含める。

---

### Task 6: 開始・終了・取り消す・切り替えと上の固定の段の配線

**ファイル:**
- 直す: `plugins/project-lens/src/ui/app.js`（クリックの結線、`apply`）、`plugins/project-lens/src/ui/views/schedule.js`（`.stop` の中の作業中の行・切り替えの確認）、`plugins/project-lens/src/ui/theme.css`（`.stop` の中の行）
- テスト: `tests/app-source.test.js`、`tests/views.test.js`

**インターフェース:**
- 上の固定の段（`.stop`）の中の、操作の行（`nav`）の下に、`runningBarHtml(data, now, ctx)`: 作業中の 1 行（件名・開始・「終了」「取り消す」。`canFinish: false` のときは「取り消す」のみと理由）。切り替えの確認は、この行の中（`S.askSwitch = { target, slotId, floored }`）。
- クリック: 開始 `data-runstart`・終了 `data-runfinish`・取り消す `data-runcancel`・切り替え `data-runswitchok` / `data-runswitchno`。押した時点で `clock()` を取り、`floorQuarter` し、条件を確かめ直す（満たさなければ何も変えず通知）。`apply(edit, msg, { quiet })` に、`startRunning`・`cancelRunning`・`finishRunning`・`switchRunning` を、`expect`（押した時点の `S.data.running`）つきで渡す。

- [ ] **Step 1: `ui/sync.js` を読み、`apply` の編集関数が最新のファイルへ当て直されて Error を投げたとき、競合のバナーになる経路かを確かめる。** バナーにならなければ、`expect` の不一致を、いまの競合の通知（`sync` の `failed` か、競合の例外型）に合わせる。見つけた形を、このタスクの報告に書く。
- [ ] **Step 2: 失敗するテストを書く。** `app-source.test.js`: 結線の属性がある。`views.test.js`: 受入 2・3・8・11・17・20・22・29 の表示（作業中の行・日付つき・取り消すのみ・確認の本文・差し替え・時刻が変わったときの出し直し）。作業中のタスクの行に「完了」が出ない。
- [ ] **Step 3: 実装する。** 「開始」は、ほかの作業中があれば `S.askSwitch` に確認を出す（続けて別の「開始」を押すと差し替え）。「終了して開始する」を押した時点で、切り下げた時刻が確認の E と違えば、実行せず、新しい時刻で確認を出し直す。手動の「終了」のあと、完了していないタスクで、チェックが全部済みなら、既存の Done の確認（`askDone`）を出す（切り替えでは出さない）。通知は `notes` と `toast`。`Escape` で確認を閉じる。作業中のあいだに、「完了」ボタンと完了の入力欄を、行から外す（タスク 4 の表示と一致）。
- [ ] **Step 4:** `npm run build` のあと `npm test` が通る。Playwright で、受入 2・4・6・7・8・12・17・18・20・22 を操作して確かめる（`?time=` を変えて、15 分の境目・日またぎは、`running` を個人ファイルに直接書いた状態で開く）。
- [ ] **Step 5: コミット。** 件名: `feat: 右の列に開始・終了・取り消す・切り替えを足し、上の固定の段に作業中の行を出す`。ビルド出力を含める。

---

### Task 7: カレンダーの作業中のブロック・▶ ■ ✕ ・ブロックを押したときの強調

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`sessionBlocks`・`meetingBlocks`・`renderCalendar`）、`plugins/project-lens/src/ui/app.js`（ブロックのクリック・描き直しのあとの強調・許可リスト）、`plugins/project-lens/src/ui/theme.css`
- テスト: `tests/views.test.js`、`tests/app-source.test.js`、`tests/dnd.test.js`（ボタンでドラッグが始まらないこと）

**インターフェース:**
- ブロックに `data-focus="task:<タスク ID>"`・`data-focus="meeting:<会議 ID>"`。ロックされたブロック・タスクの予定の影（`data-ghost`）・保留・完了のプロジェクトのタスクの枠には付けない（会議の影 `data-mghost` は付ける）。
- 日表示・今日の列にだけ、ブロックの右上に `<button data-runstart-block …>▶</button>`（`data-slot` で枠 ID を渡す）・`■`（`data-runfinish`）・`✕`（`data-runcancel`）。ボタンの押下は、ドラッグ・つまみ（`data-rz`）・ブロックの強調を始めない。
- 作業中のブロック（点線）: タスクは枠の日付に関わらず `running.date`〜今、会議も。日をまたいだ作業中は、開始の日は開始〜その日の終わり、今日は 00:00〜今の時刻の線。日表示・週表示の両方。サマリー（実績の時間）には含めない。

- [ ] **Step 1: 失敗するテストを書く。** 受入 9・19・22・27 の表示（点線ブロック・▶ の出る・出ない条件・■ ✕・属性・サマリーが変わらない）。`dnd.test.js`: ▶ の押下でドラッグが始まらない。
- [ ] **Step 2: 実装する。** ブロックを押したとき: 日表示は右の列の行へ `scrollIntoView`、週表示は押したブロックの日を `S.wkDay` に入れる（タスク 8 の状態。このタスクでは、定義だけ足し、描画はタスク 8）。強調は、描き直しのあとに行い（`S.highlight`）、約 1.5 秒で消す。タスク追加の欄の下書き（`urgentDraft`）は、ブロックの押下で消さない（`clearSel` の許可リストに足す）。
- [ ] **Step 3:** `npm run build` のあと `npm test` が通る。Playwright で、受入 9・19・22・27 を目視する（低い窓・900px 以下は、未確認と報告に書く）。
- [ ] **Step 4: コミット。** 件名: `feat: カレンダーに作業中のブロックと開始・終了・取り消すのボタンを出し、ブロックを押すと行を強調する`。ビルド出力を含める。

---

### Task 8: 週表示の「選んだ日の予定」とカレンダーの枠の縮め

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（週表示の組み立て、注記の文）、`plugins/project-lens/src/ui/app.js`（`S.wkDay`、`stackBottom`、`scrollToMorning`、`renderCal`）、`plugins/project-lens/src/ui/theme.css`（`.cal.wk` の高さ・見出しの `top`・`#mtgslot` の `max-height`）
- テスト: `tests/app-source.test.js`（sticky の文字列・`stackBottom`・`scrollToMorning`・描き直しの順序の検査を、新しい仕様に書き換える）、`tests/views.test.js`

**インターフェース:**
- `S.wkDay`: 選んだ日（`clearSel` に入れない）。ふつうの描き直し・読み直しでは、見ている週の中にあるかぎり保つ。見ている週が変わったときだけ、今日（週に今日が無ければ月曜）に戻す。ブロックを押して日が変わったら、開いている欄・確認を閉じる。
- カレンダーの下（合計の上）に、`<section class="panel wkplan"><h2>選んだ日の予定（M/D）</h2>${dayPlanHtml(…)}</section>`。`dayPlanHtml` は、日表示と同じ状態（`opts.side`）を渡す。
- カレンダーの枠（`.cal.wk`）: `max-height`（画面の高さから `--hh`・`--stop-h`・`--slot-h` を引いた値の約半分。下限 240px）。縦は `overflow-y:auto`。日付の見出し・左上のセル・期限の行の `top` を、枠の中の基準（`0` と `--dh-h`）に直す。`#mtgslot` の `max-height` の式から `--dh-h`・`--due-h` を外す。`stackBottom` は、週表示では `--dh-h`・`--due-h` を足さない。`scrollToMorning` は、週表示では枠の `scrollTop` を動かす。`renderCal` は、枠の `scrollTop` を保存して戻す。

- [ ] **Step 1: 失敗するテストを書く。** 受入 27（週表示でのブロックの押下で日表示へ切り替わらず、選んだ日が変わる）・28 の表示。`app-source.test.js`: 上の 4 点（`top`・`#mtgslot`・`stackBottom`・`scrollToMorning`・`scrollTop` の保存）が、新しい形。
- [ ] **Step 2: 実装する。** `.cal.wk{overflow-x:clip}` は、縦を `auto` にすると効かなくなるので、横を `auto`（640px 以下の既存の横スクロール）と組み合わせ、見出しの `position: sticky` が、枠の中で効くことを、Playwright で確かめる。週表示の注記の文を、SPEC の文へ直す。
- [ ] **Step 3:** `npm run build` のあと `npm test` が通る。Playwright で、受入 28 を確かめる（枠の中のスクロール・初期の 08:00 付近・ブロックを動かしても位置が戻らない・見出しが枠の中で固定される。低い窓・640px 以下は、数値を見直し、見え方を報告に書く）。
- [ ] **Step 4: コミット。** 件名: `feat: 週表示のカレンダーの下に選んだ日の予定を出し、枠を縮める`。ビルド出力を含める。

---

### Task 9: docs と完了条件

**ファイル:**
- 直す: `docs/development/ui-today-todo.md`（行のボタン・実績の入れ方・「この日の予定」・会議の行・ブロックのボタン・週表示の「選んだ日の予定」）、`docs/development/ui-files.md`（個人ファイルの項目の表に `running`）、`docs/development/design-decisions.md`（1 項目: 「外す」の廃止、作業中の保存先と切り下げ、見送った案の理由）、`docs/guide.md`（利用ガイド。「この日のタスク」「今日のタスク」→「この日の予定」。外す・実績を外す・会議の実績の欄の説明を直す。開始・終了の説明を足す）、`docs/development.md`、`README.md`、`docs/images/screens.svg`（右の列の呼び名）、`docs/spec/start-stop.md`（実装した動作に合わせる）、`docs/README.md`（台帳）

- [ ] **Step 1: 旧名の掃除。** `grep -rn "tdunplan\|askUnplan\|unplanBtn\|meetingActualBox\|meetingForm\|selMtg" docs/development.md docs/development/ docs/guide.md` が 0 件。`grep -rn "この日のタスク\|今日のタスク" docs/guide.md docs/development.md docs/development/ README.md docs/images/screens.svg` の各件を目視（過去の SPEC（`docs/spec/` の他の文書）と過去の計画は、書き換えない）。旧名を指す参照は、指す先を消す前に `grep` で探して直す。
- [ ] **Step 2: `docs/development/` の対応する節と利用ガイドを、実装した動作に合わせる。** 動作確認をしていないこと（低い窓・900px 以下・640px 以下・暗い配色・日本語入力・実ブラウザの複数端末の競合）は、「未確認」と書く。時点で変わる情報（版番号・PR 番号・日付）は書かない。
- [ ] **Step 3: SPEC（`docs/spec/start-stop.md`）を、実装した動作に合わせる。** 食い違ったところだけを直す（受入・リスク・非目標）。
- [ ] **Step 4: 重要な決定を ADR にするか決める。** 「作業中を個人ファイルの `running` に持つ」は、`docs/development/design-decisions.md` に 1 項目で足りる（ADR は足さない）。理由を、このタスクの報告に 1 行で書く。
- [ ] **Step 5: 台帳（`docs/README.md`）の「実装計画」を、完了の計画なしに戻し**（`進行中の計画はない。…`）、計画（状態を `完了` にして）を `docs/plans/archive/start-stop.md` へ移す。`docs/README.md` の SPEC の表に `spec/start-stop.md` があることを確かめる（コミット `52acf47` で足し済み）。
- [ ] **Step 6:** `npm test`・`npm run build`（差分なし）。`git status` が、`demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）だけ。
- [ ] **Step 7: コミット**（docs の編集とは別のシェルコマンドで）。件名: `docs: 開始・終了ボタンと予定変更の仕様・利用ガイド・台帳を実装に合わせる`。PR を作るときは、本文に「`docs/development/` の直したファイル名と節の名前」を書く。
