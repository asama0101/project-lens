状態: 進行中

# スケジュールの入力欄の作り替え 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/input-forms.md`）の流れ 1〜9 と受入条件 1〜24 を、動くアプリにする。
**進め方:** 純関数の時刻の部品（タスク 1）→ 画面の部品とイベント（タスク 2）→ 実績の入力欄・時刻を直す欄・「この日へ」（タスク 3）→ タスクの編集欄（タスク 4）→ 「この日のタスク」の行の「外す」（タスク 5）→ 完了の入力欄（タスク 6）→ docs・画像・旧名の確認（タスク 7）。各タスクで `npm test` が通る状態を保ち、タスクごとにコミットする。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium）。
**SPEC:** `docs/spec/input-forms.md`（「流れ N」「受入 N」は、その番号）。見直し案は SPEC 末尾の画面案と、Artifact（https://claude.ai/artifact/6vdRPaz4JGX9dRWm4sKKRj）。行番号は書かない。関数名・属性名で探す。
**ブランチ:** `fix/schedule-toolbar-align`（SPEC のコミット `bc53efe` がある。この続きに積む）。**push はしない。**

## 全体の制約（全タスクに掛かる）

- `plugins/project-lens/src/` を変えたら、`npm run build` で `plugins/project-lens/assets/project-lens.html` を作り直して、同じコミットに入れる（古いと `npm test` が落ちる）。
- 画面の文言は、日本語。SPEC に書いた文言（「実績を消す」「この枠を削除」「タスクを削除」「外す」「Done にしますか」「今日の分を記録」「Done にして保存」「今日の分は記録済み」など）を、そのまま使う。
- 保存する値は、開始と終了のまま。長さは保存しない（データの形・`schema.js`・`sample.json` は変えない）。
- 閉じたプロジェクト（`isTaskLocked` / `lockReason`）のタスクは、新しい入力欄・ボタンも、押せない・理由を出す（いまの作法: `disabled`・`title`・注記）。
- 時刻の入力欄は、`data-<属性>="start"`・`"end"`（いまの `data-ac`・`data-rt`・`data-tp`・`data-tf`）の属性名を保ち、保存時の読み取り（app.js）を壊さない。
- 保存の検査（重なり・今より後・休みの日・15 分以上）は、いまの `core/sessions.js` の `check` に任せる。画面側に写さない。
- コミットメッセージは日本語で、末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。`git add` はファイルを名指しする（`-A` を使わない）。docs の編集とコミットは、別のシェルコマンドにする。**push しない。main へマージしない。**
- 暗い配色（`prefers-color-scheme`・`data-theme`）を壊さない。色は、既存の CSS 変数を使う。

## 見直しの重点（SPEC が書いていても、テストが取りこぼしやすい入力）

1. 開始を 23:30 にして長さ 60 分 → 終了が 23:59 を超える。赤い文が出て、保存されない（長さは縮めない）。
2. 長さの欄に「1.5h」「1:30」「90」「abc」「0」「3」「10」を入れる。最初の 3 つは 90 分。残りは赤い文で保存されない。
3. 「Done にして保存」で、開始が空・終了あり → 実績なしで Done。開始あり・終了が空 → 赤い文。
4. 実績を持つ枠で、「外す」「この枠を削除」「時刻を直す」の保存は、押せない・出ない。
5. 閉じたプロジェクトのタスクで、新しい操作がすべて押せない。
6. 確認（消す／やめる・外す／やめる・Done にする／やめる）を出している間に、共有ファイルの自動の読み直しで描き直されても、確認が残る。
7. 今日が金曜・月曜・土曜のときの、期限ボタン「金曜」「来週火曜」の日付。

---

### Task 1: 時刻の部品の純関数（`core/timefield.js`）

**ファイル:**
- 作る: `plugins/project-lens/src/core/timefield.js`、`tests/timefield.test.js`
- 直す: `plugins/project-lens/src/core/sessions.js`（`MIN_LEN` を export する。値は 15 のまま）

**インターフェース（このタスクが作り、後のタスクが使う）:**

```js
export const MIN_LEN = 15;              // sessions.js から再 export（値の正本は sessions.js）
export const LEN_CHIPS = [15, 30, 45, 60, 90, 120];
export function parseClock(text): string | null;       // "9:30"・"09:30" → "09:30"。それ以外（"930"・"9.5"・"24:00"・""）は null
export function parseLength(text): number | null;      // "90"→90、"1:30"→90、"1.5h"→90。0 以下・数でない文字は null（15 未満の検査はしない）
export function stepLength(len, dir): number;          // dir = +1 | -1。+1: (floor(len/15)+1)*15。-1: max(15, (ceil(len/15)-1)*15)
export function relink(state, edited): { start, len, end, error };
//   state = { start, len, end }（どれも文字列。len は分の数字の文字列）。edited = "start" | "len" | "end"
//   戻りの値は、画面の欄に書き戻す文字列。error は null か下の固定の文
export function quickDates(todayDate): { today, tomorrow, friday, nextTuesday };   // 期限のボタンの日付（YYYY-MM-DD）
```

`relink` の規則（SPEC 流れ 1）:
- `start` を直した: 開始が不正 → `error`（開始の文）。長さが正しければ、終了 = 開始 + 長さ。終了が 23:59 を超えるときは、終了を変えず、`error`（23:59 の文）。
- `len` を直した: 長さが不正 → `error`（長さの文）。15 未満 → `error`（15 分の文）。開始が正しければ、終了 = 開始 + 長さ（超えたら、終了を変えず `error`）。
- `end` を直した: 終了が不正 → `error`。開始が正しく、終了 ≤ 開始 → `error`（後の文）。正しければ、長さ = 終了 − 開始（15 未満なら `error`、長さは書き戻す）。
- 固定の文: `開始は「9:30」のように入れてください`／`終了は「9:30」のように入れてください`／`長さは「90」「1:30」「1.5h」のように入れてください`／`終了は、開始より後にしてください`／`終了は 23:59 までにしてください`／`長さは 15 分以上にしてください`。
- `quickDates`: `friday` は、今日より後の最初の金曜（今日が金曜なら 7 日後）。`nextTuesday` は、次の月曜（今日より後の最初の月曜。今日が月曜なら 7 日後）の翌日。`core/dates.js` の `addDays`・`weekday`（日曜 0）を使う。

- [ ] **Step 1: 失敗するテストを書く（`tests/timefield.test.js`）。** 次を、そのまま assert する:
  - `parseClock("9:30")` が `"09:30"`、`parseClock("930")`・`parseClock("24:00")`・`parseClock("")` が `null`。
  - `parseLength("90")`・`("1:30")`・`("1.5h")` が 90。`parseLength("abc")`・`("0")` が `null`。
  - `stepLength(50, 1)` が 60、`stepLength(50, -1)` が 45、`stepLength(15, -1)` が 15、`stepLength(60, 1)` が 75。
  - `relink({start:"09:00",len:"90",end:""}, "start")` が `end: "10:30"`、`error: null`。`relink({start:"09:00",len:"90",end:"10:30"}, "end")` を `end: "11:00"` に直した入力で `len: "120"`。開始を `09:30` に直すと `end: "11:30"`（長さ 120 のまま）。
  - `relink({start:"23:30",len:"60",end:"23:00"}, "start")` が `error: "終了は 23:59 までにしてください"` で、`end` は元のまま。
  - `relink({start:"09:00",len:"10",end:""}, "len")` が `error: "長さは 15 分以上にしてください"`。
  - `quickDates("2026-10-20")`（火曜）が `{ today: "2026-10-20", tomorrow: "2026-10-21", friday: "2026-10-23", nextTuesday: "2026-10-27" }`。`quickDates("2026-10-23")`（金曜）の `friday` が `"2026-10-30"`。`quickDates("2026-10-19")`（月曜）の `nextTuesday` が `"2026-10-27"`。`quickDates("2026-10-24")`（土曜）の `friday` が `"2026-10-30"`。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/timefield.test.js`。期待: FAIL（`core/timefield.js` がない）。
- [ ] **Step 3: 上の署名で `core/timefield.js` を書き、`sessions.js` の `MIN_LEN` を export する。** `relink` の本体は、署名と上の規則で決まる（コードは書かない）。
- [ ] **Step 4: 通ることを確かめる:** `node --test tests/timefield.test.js` と `npm test`。期待: PASS。
- [ ] **Step 5: コミット:** `git add plugins/project-lens/src/core/timefield.js plugins/project-lens/src/core/sessions.js tests/timefield.test.js` → 「feat: 時刻の部品の純関数（開始・長さ・終了の連動と期限ボタンの日付）を足す」。

---

### Task 2: 時刻の部品の画面（`ui/timefield.js`）とイベント

**ファイル:**
- 作る: `plugins/project-lens/src/ui/timefield.js`、`tests/timefield-view.test.js`
- 直す: `plugins/project-lens/src/ui/app.js`（起動時に `installTimeFields(document)` を 1 回呼ぶ）、`plugins/project-lens/src/ui/theme.css`（部品の見た目）、`assets/project-lens.html`（build）

**インターフェース:**

```js
export function timeFieldHtml({ attr, start, end, len, allowEmptyStart = false, disabled = false, note = "" }): string;
//  attr: 保存時の読み取りの属性名（"ac"・"rt"・"tp"・"tf"）。start・end は "HH:MM" か ""。len は分（数）か未指定
//  end も len も未指定のときの長さは 60。出力は、ラッパー <div class="tfield" data-tfattr="<attr>"> の中に、
//  開始の <input data-<attr>="start">、長さの <input data-<attr>="len"> と「−」「＋」（data-tf-step="-1"|"1"）、
//  終了の <input data-<attr>="end">、長さのボタン（data-tf-chip="15"…"120"）、エラーの <span class="tf-err" data-tf-err role="alert">
export function installTimeFields(root): void;   // 委譲の input・change・click を 1 回だけ付ける。欄は描き直さず、兄弟の欄の value と tf-err の文字だけ書き換える（フォーカスを保つ）
export function readTimeField(boxEl, attr): { start, len, end, error };  // 保存時に読む。値は正規化する（"9:30" → "09:30"）。allowEmptyStart と開始が空なら error は null
```

動き（`core/timefield.js` を使う）:
- `input` イベントで、編集した欄を `edited` として `relink` を呼び、戻りの値を他の欄へ書く。`error` があれば `tf-err` に出し、その欄に `aria-invalid="true"`。
- `change`（フォーカスが外れたとき）で、開始・終了を `parseClock` の正規化値に書き換える（不正なら、そのまま）。
- 「−」「＋」は `stepLength` を使い、その結果を長さの欄に入れて `relink(…, "len")` を呼ぶ。長さが空・不正のときは何もしない。「＋」で 23:59 を超えるときは、長さを変えず、赤い文を出す。
- 長さのボタンは、その分を長さに入れて `relink(…, "len")`。
- `allowEmptyStart` が真で、開始が空のときは、エラーを出さない（長さ・終了は無視）。
- `disabled` なら、すべての入力・ボタンを `disabled` にする。

- [ ] **Step 1: 失敗するテストを書く（`tests/timefield-view.test.js`）。** `timeFieldHtml({attr:"ac", start:"09:00", end:"10:30"})` の戻りが、`data-ac="start"`（値 `09:00`）・`data-ac="len"`（値 `90`）・`data-ac="end"`（値 `10:30`）・`data-tf-chip="120"`・`data-tf-step="1"`・`data-tf-err` を含む。`disabled: true` で、入力に `disabled`。`end` を渡さず `len: 45`、`start: "09:00"` なら、終了の値が `09:45`。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/timefield-view.test.js`。期待: FAIL。
- [ ] **Step 3: `ui/timefield.js` を、上の署名で書く。** `theme.css` に `.tfield`（折り返す。狭い列でも、欄とボタンが折り返して収まる）・`.tf-err`（赤い文）・`.tfield input[aria-invalid="true"]` の見た目を足す（既存の変数・既存のボタンの見た目に合わせる）。`app.js` の起動処理で `installTimeFields(document)` を呼ぶ。
- [ ] **Step 4: DOM の動きを確かめる。** `tests/timefield-view.test.js` に、DOM を使わずに済む範囲（`relink` の呼び出しを通した値の変換）を足す。DOM のイベントの確認は、Playwright で、実装後のタスク 3 の確認とまとめて行う（このタスクの完了条件は、HTML の形と純関数の通過）。`npm test`（PASS）と `npm run build`。
- [ ] **Step 5: コミット:** ファイルを名指しして add（`assets/project-lens.html` を含む）→ 「feat: 時刻の部品の画面（開始・長さ・終了の連動・長さのボタン・エラー表示）を足す」。

---

### Task 3: 実績の入力欄・時刻を直す欄・「この日へ」の欄

**ファイル（直す）:** `plugins/project-lens/src/ui/views/schedule.js`（`actualBox`・`actualForm`）、`plugins/project-lens/src/ui/views/todo.js`（`retimeForm`・`planForm`）、`plugins/project-lens/src/ui/app.js`（`data-actsave`・`data-actclear`・`data-retimesave`・`data-tdplansave` の読み取り）、`plugins/project-lens/src/ui/theme.css`、`tests/views.test.js`・`tests/app-source.test.js`・`tests/edit.test.js`（壊れるものを、新しい仕様に書き換える）

**やること（SPEC 流れ 2・4・5・8）:**
- `actualBox`（予定の枠・会議で共通）の時刻の欄を、`timeFieldHtml` に替える。予定の枠は `attr: "ac"`。**会議の実績の欄（`meetingActualBox`、`attr: "ma"`）は、対象外。いまの `type="time"` の欄のまま変えない**（`actualBox` の呼び出しで、`attr` が `ma` のときは、いまの欄を使う）。
- 実績の入力欄（`actualForm`）: 上の説明の 1 行、日付、時刻の部品、「予定どおり」ボタン（`data-acplan`。予定の開始と長さを、時刻の部品へ入れる。日付は変えない）、結果のバー（軸 8:00〜20:00 固定。予定を破線、実績を実線。軸の外は端に「◀ 7:00」「21:00 ▶」の印）、「開始 → 終了（長さ）」と「予定より N 分長い／短い」または「長さは同じ」、保存ボタン（「実績を保存」「実績を更新」）、「キャンセル」。バーと差の文は、入力の値が正しいときだけ描く（入力のたびに、`timefield.js` のイベントから更新する小さな関数 `updateActualBar(box)` を、同じファイルに置く）。
- 「実績を消す」: 実績のある枠のときだけ、入力欄の左下に、赤の枠とゴミ箱の印つきで出す（`.danger-zone`）。押すと、その場で「実績 HH:MM–HH:MM を消します（予定の枠は残ります）」と「消す」「やめる」を出す。確認の状態は `S.askClearAct = <枠の ID>`（`S.askDelSess` と同じ作法で、枠を選び直したら消す）。「消す」で、いまの `data-actclear` の処理を行う。**確認は、自動の読み直しで描き直されても残る（`S` に持つ）。**
- `retimeForm(s)`: 日付（いまの `data-rt="date"` の入力）と、時刻の部品（`attr: "rt"`）、「時刻を保存」「キャンセル」。実績を持つ枠は、`disabled: true` と「先に実績を消してください」。左下に「この枠を削除」（実績を持つ枠では `disabled`）。押すと、その場で「この枠だけ削除します。タスクは、候補へ戻ります」と「削除する」「やめる」（既存の `S.askDelSess`・`data-delsessok`・`data-delsessno` を使い回す）。**スケジュール上部の「…の枠を削除」ボタン（`data-delsel`）は、そのまま残す**（SPEC は、入力欄の左下に置くことを求めるだけで、ほかの入口を消すことは求めていない）。
- `planForm`: 開始と長さを、時刻の部品（`attr: "tp"`、`start` と `len`＝`plan.minutes`）に替える。初期値は、いまの `planDefault`。「この日に入れる」「キャンセル」。保存時の読み取り（`data-tdplansave`）は、`readTimeField(box, "tp")` から開始と長さを読む。
- 保存時の読み取り（app.js の `data-actsave`・`data-retimesave`・`data-tdplansave`）は、`readTimeField` の `error` があれば、保存せず、その赤い文を出す。なければ、いまの保存の処理へ渡す。
- 閉じたプロジェクトのタスクの枠は、いまの作法のまま（`selectSession` が選べない・行のボタンが `disabled`）。

**インターフェース:** タスク 2 の `timeFieldHtml`・`readTimeField`・`installTimeFields`。このタスクが足す: `S.askClearAct`（app.js の `S` の初期値と `clearSel` で `null`）、`updateActualBar(box)`（`ui/timefield.js` から export）。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）。** `actualForm` の戻りが、`data-ac="len"`・`data-acplan`・結果のバー（`.acbar`）を含み、実績のある枠で `data-askclear` の確認前のボタン（「実績を消す」）が `.danger-zone` の中にあること。実績のない枠に「実績を消す」がないこと。`retimeForm` が、実績を持つ枠で入力が `disabled`・「この枠を削除」が `disabled`、実績のない枠で「この枠を削除」が押せること。`planForm`（`renderSideFull` の「この日へ」を開いた状態の出力）に `data-tp="len"` があること。SPEC 受入 1・4・5・10・11 のうち、HTML で確かめられる部分。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/views.test.js`。期待: 新しいテストが FAIL。
- [ ] **Step 3: 上の「やること」を実装する。** 既存のテストで、時刻の欄が `type="time"` であることや、属性の並びを固定しているものは、新しい仕様に書き換える。
- [ ] **Step 4: 通ることを確かめる:** `npm test`、`npm run build`。
- [ ] **Step 5: 実ブラウザで確かめる（Playwright、Chromium、`?today=2026-10-20&time=10:15`、`docs` の手順どおりサンプルを読み込む）。** 実績の入力欄で、開始 09:00・長さ 90 → 終了 10:30、終了 11:00 → 長さ 120、「1.5h」→ 90、終了が 23:59 超 → 赤い文、「予定どおり」、「実績を消す」の確認（消す／やめる）。結果は、確かめた内容を、コミットメッセージの本文に書く。確かめられなかった項目は「未確認」と書く。
- [ ] **Step 6: コミット:** ファイルを名指しして add → 「feat: 実績の入力欄・時刻を直す欄・「この日へ」を、開始・長さ・終了の部品に作り替える」。

---

### Task 4: タスクの編集欄（案 B）

**ファイル（直す）:** `plugins/project-lens/src/ui/views/taskpop.js`（`renderTaskEditPanel`・`taskRowFieldsHtml`）、`plugins/project-lens/src/ui/views/schedule.js`（`selectionKey` から `full` を外す）、`plugins/project-lens/src/ui/app.js`（`data-tedit-full` の処理を消す。`S.taskEdit` から `full` を外す）、`plugins/project-lens/src/ui/theme.css`、`tests/views.test.js`・`tests/app-source.test.js`

**やること（SPEC 流れ 3）:**
- `renderTaskEditPanel(data, edit, statusHtml)`: 左に本文（件名・メモ・チェックリスト＝`checklistEditorHtml`・前のタスク＝`predEditHtml`）、右に属性（状態＝4 つのボタンを 2×2 で。`statusHtml` を使う。待ち先と回答予定日は Waiting のときだけ。回答予定日の下に、「1・2・3・5・7 日後」のボタン。期限の下に、「今日」「明日」「金曜」「来週火曜」のボタン。開始。「開始 → 期限：N 日間」。プロジェクト。繰り返し。重要）。
- 期限のボタンは、`data-qdue="today|tomorrow|friday|nextTuesday"`。押すと、`quickDates(clock().date)` の値を期限の欄へ入れて、いまの保存の処理（その場で保存）を呼ぶ。回答予定日の「N 日後」は、`data-qexp="<N>"`、基準は `clock().date`、同じく保存する。
- 「開始 → 期限：N 日間」は、開始と期限がどちらも正しい日付のときだけ出す。期限が開始より前のときは、いまの編集欄の表示に合わせる（表示がなければ、出さない）。
- 下: 左端に「タスクを削除」（赤の枠・ゴミ箱の印。閉じたプロジェクトでは `disabled`）。押すと、その場で「このタスクと、予定の枠・実績を削除します」と「削除する」「やめる」（いまの `edit.askDel`・`data-delyes`・`data-tedit-delno` を使う）。右に「リストで開く」「閉じる」と、小さく「入力は、その場で保存されます」。
- 「詳細を開く／閉じる」（`data-tedit-full`）と、`edit.full` を、すべて消す。繰り返し・チェックリスト・前のタスクは、いつも出す。
- 900px 以下では 1 列。順は、件名、属性、メモ、チェックリスト、前のタスク（CSS の `grid` の並びで切り替える。HTML の順は、件名・属性・メモ・チェックリスト・前のタスク）。

**インターフェース:** タスク 1 の `quickDates`。`S.taskEdit` は `{ id, askDel }`（`full` を持たない）。`sessionSelection` が返す `taskEdit` も `{ id, askDel: false }`。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）。** `renderTaskEditPanel` の戻りに、「詳細を開く」「詳細を閉じる」「data-tedit-full」が**ない**こと。`data-qdue="friday"` と `data-qexp="3"` がある（Waiting のタスクで）こと。Waiting でないタスクに、待ち先の欄がないこと。「タスクを削除」が `.danger-zone` の中にあること。`edit.askDel` が真のとき「このタスクと、予定の枠・実績を削除します」が出ること。閉じたプロジェクトのタスクで、削除が `disabled`。SPEC 受入 6・8・9。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/views.test.js`。期待: 新しいテストが FAIL。
- [ ] **Step 3: 実装する。** 既存のテストで、`full`・詳細の開閉・`selectionKey` の `full` を固定しているものは、新しい仕様に書き換える。
- [ ] **Step 4: 通ることを確かめる:** `npm test`、`npm run build`。
- [ ] **Step 5: 実ブラウザで確かめる（Playwright）。** 枠を選んでタスクの編集欄を開き、2 列で出ること、期限ボタンの日付（`?today=2026-10-20`）、削除の確認、900px 幅で 1 列になること。確かめた内容と「未確認」を、コミットメッセージの本文に書く。
- [ ] **Step 6: コミット:** 「feat: タスクの編集欄を、左に本文・右に属性の 2 列に作り替え、「詳細」を廃止する」。

---

### Task 5: 「この日のタスク」の行の「外す」

**ファイル（直す）:** `plugins/project-lens/src/ui/views/todo.js`（`row`・`slotHtml` の呼び出し）、`plugins/project-lens/src/ui/app.js`（`data-tdunplan`・`data-tdunplanok`・`data-tdunplanno` の処理。`S.askUnplan`）、`plugins/project-lens/src/ui/theme.css`、`tests/views.test.js`・`tests/app-source.test.js`

**やること（SPEC 流れ 6）:**
- 行（今日のタスク。`r.slots` があるとき）の各枠のうち、**実績を持たない予定の枠**（`s.kind === "planned" && !s.actual`）に「外す」（`data-tdunplan="<枠の ID>"`）を付ける。実績を持つ枠には、いまの「実績を外す」（`data-tdactclear`）を残し、「外す」は付けず、小さく「先に実績を消してください」。
- 押すと（`S.askUnplan = <枠の ID>`）、行の中に「HH:MM–HH:MM の枠を外します。タスクは、候補へ戻ります」と「外す」（`data-tdunplanok`）「やめる」（`data-tdunplanno`）。「外す」は `removeSession(data, id)` を使い、状態・実績・ほかの枠は変えない（最後の枠でも状態は変えない）。通知は「<件名> の HH:MM–HH:MM の枠を外しました」。
- 過ぎた予定で実績のない枠（未確認の枠）も、外せる。
- 閉じたプロジェクトのタスクの行は、「外す」「時刻を直す」「実績を外す」を、いまの作法（`disabled`・理由）にする。
- 行の「今日の分は完了」の印（`pill.tdone`・`li.part`。実績から導く）の言葉を、「今日の分は記録済み」に変える。CSS のクラス名は変えない。
- 「⋯」のメニューは、置かない。行にタスクを削除する操作は、足さない。

**インターフェース:** `S.askUnplan`（初期値 `null`。`clearSel`・画面の切り替え・日付の移動・枠の増減で `null` に戻す。確認の対象の枠が無くなったら、描くときに無視して `null` に戻す）。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）。** 今日の行（予定の枠 1 つ・実績なし）に `data-tdunplan` がある。実績を持つ枠には `data-tdunplan` がなく、`data-tdactclear` がある。`S.askUnplan` に相当する描画オプション（`opts.askUnplan`）を渡すと、確認の文と `data-tdunplanok` が出る。閉じたプロジェクトのタスクの行で `data-tdunplan` が `disabled`。印の言葉が「今日の分は記録済み」。「今日の分は完了」が、どこにもない。`removeSession` で枠だけが消え、タスクが残ることは、`tests/sessions.test.js` に、すでにあるか確かめ、なければ足す。SPEC 受入 12・19・21。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/views.test.js`。期待: 新しいテストが FAIL。
- [ ] **Step 3: 実装する。**
- [ ] **Step 4: 通ることを確かめる:** `npm test`、`npm run build`。
- [ ] **Step 5: 実ブラウザで確かめる（Playwright）。** 「外す」→ 確認 → 「外す」で枠だけが消えて、候補へ戻ること。確認を出したまま、共有ファイルを読み直す操作（`S.data` の差し替え。app.js のテスト用フックがなければ、ファイルの更新を待つ）をしても、確認が残ること。確かめた内容と「未確認」を、コミットメッセージの本文に書く。
- [ ] **Step 6: コミット:** 「feat: 「この日のタスク」の行に、予定の枠ごとの「外す」を足し、「今日の分は完了」の印を「今日の分は記録済み」にする」。

---

### Task 6: 完了の入力欄

**ファイル（直す）:** `plugins/project-lens/src/ui/views/todo.js`（`completeForm`・`row`・`completeInput`）、`plugins/project-lens/src/ui/edit.js`（`completeToday`・`completeTask` の呼び出し側。関数は残す）、`plugins/project-lens/src/ui/app.js`（`data-tdmodeopen`・`data-tdmode`・`data-tdsave`・`S.tdMode` の処理。`S.tdMode` を消す）、`plugins/project-lens/src/ui/theme.css`、`tests/views.test.js`・`tests/app-source.test.js`・`tests/edit.test.js`

**やること（SPEC 流れ 7・9）:**
- 行の「完了」は 1 つのボタン（`data-tdopen`。`data-tdmodeopen` を廃止）。見ている日が未来のときは、いまのとおり押せない（理由を出す）。
- `completeForm(data, t, day, todayDate, now, draft)`（`mode` 引数を廃止）: チェックリスト（`checklistEditorHtml`。押すとその場で保存。キャンセルしても残る）、日付（見ている日が初期値）、実績の時刻の部品（`attr: "tf"`、`allowEmptyStart` は、チェックリストが全部済み・なしのときだけ真。初期値は、いまのとおり、見ている日の、始まった予定の枠（実績のないもの）の開始・終了。なければ空）、「残りをすべてチェック」（チェックリストがあり、残りがあるときだけ）、結果の 1 行、保存ボタンとキャンセル。
- 種類は、`allChecked(t)`（`core/checklist.js`。項目なしも真）で決める: 真なら Done（保存ボタン「Done にして保存」）、偽なら今日の分（「今日の分を記録」）。
  - 結果の 1 行（Done）: 「→ このタスクは Done になります。実績 HH:MM–HH:MM（長さ）を保存し、未来の予定の枠があれば解除します」。開始が空のときは、実績の部分を出さない。
  - 結果の 1 行（今日の分）: 「→ 今日の分の実績 HH:MM–HH:MM（長さ）だけ記録します。状態は、実績の規則どおり（To Do・Waiting は In Progress になります）。チェック n/m」。
  - 入力欄の下に小さく「開始を空にすると、実績なしで Done にします」（Done のときだけ）。
- 保存（`data-tdsave`）: 先に、入力欄の値を下書き（`tdFormDraft`）へ写す（いまの作法）。
  - 今日の分: `actualGate`（`S.ckBase`）を掛ける（いまの `S.tdMode === "today"` の分岐と同じ）。通ったら `completeToday` を、確認なしで呼ぶ。
  - Done: 開始が空 → 長さ・終了を無視して、実績なし（`actual` を渡さない）。開始があって終了が空 → `readTimeField` の赤い文で止める。保存の検査（形式・今より後・重なり・閉じたプロジェクト）を、**確認を出す前に**、`completeTask` を `now` で試し実行（純関数）して確かめる。落ちたら、確認を出さず、赤い文を出す。通ったら、その場の確認「Done にしますか（未来の予定の枠 N 件も解除します）」（N が 0 のときは、かっこの文を出さない）と「Done にする」「やめる」を出す（状態は `S.askDoneForm = { id }`。自動の読み直しで残す）。「Done にする」で `completeTask` を本実行（全部成功か全部失敗）。
- 入力欄の中でチェックリストの最後の項目を付けても、確認は出さない（`S.pendingDone` を立てない）。結果の 1 行と保存ボタンが変わるだけ。**ただし、実績の入力欄・タスクの編集欄のチェックリストの、いまの確認（`S.pendingDone`・`S.actAsk`）は、変えない。** 完了の入力欄のチェックを付ける処理だけ、確認を出さない分岐を足す（入力欄の `.tdform` の中の操作かどうかで見分ける）。
- 「今日の分を完了」「タスクを完了」の切り替え（`.seg`）と、`S.tdMode` を、すべて消す。`completeInput`（`dr` から `completeTask` の引数を作る）は残す。

**インターフェース:** `S.askDoneForm`（初期値 `null`。`S.tdOpen` を閉じるときに `null`）。`completeForm` の引数から `mode` を外す。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`・`tests/edit.test.js`）。**
  - `completeForm` の戻りに「今日の分を完了」「タスクを完了」「data-tdmode」がない。チェックリストが全部済みのタスクで「Done にして保存」と「→ このタスクは Done になります」、4 件中 2 件のタスクで「今日の分を記録」と「チェック 2/4」、チェックリストなしのタスクで「Done にして保存」と「実績なしで Done にします」がある。
  - `opts` で確認を開いた状態（`askDoneForm`）で、「Done にしますか（未来の予定の枠 2 件も解除します）」が出る。N が 0 のとき、かっこの文がない。
  - `completeTask`（edit.js）で、開始が空・終了あり → 実績なしで Done（`completeInput` が `actual: undefined` を返すこと）。開始あり・終了が空 → 呼び出し前の検査で止まること（`readTimeField`）。Waiting のタスクの `completeToday` が In Progress にすること（`tests/edit.test.js` に、なければ足す）。
  - 保存の検査が通らない入力（今より後の実績）で、`completeTask` が Error を投げ、`data` が変わらないこと（いまのテストにあれば、そのまま）。SPEC 受入 13〜17・23。
- [ ] **Step 2: 実行して落ちることを確かめる:** `node --test tests/views.test.js tests/edit.test.js`。期待: 新しいテストが FAIL。
- [ ] **Step 3: 実装する。** `S.tdMode`・`data-tdmode`・`data-tdmodeopen` を使うテストは、新しい仕様に書き換える（このタスクで、`grep -rn "tdMode\|data-tdmode" plugins tests` が 0 件になること）。
- [ ] **Step 4: 通ることを確かめる:** `npm test`、`npm run build`。
- [ ] **Step 5: 実ブラウザで確かめる（Playwright）。** 全部済みのタスクで「Done にして保存」→ 確認 → Done、4 件中 2 件のタスクで、チェックを付けずに「今日の分を記録」→ 止まる、1 つ付けて →保存されて In Progress、開始を空にして Done、最後のチェックで確認が出ないこと、キャンセルしてもチェックが残ること。確かめた内容と「未確認」を、コミットメッセージの本文に書く。
- [ ] **Step 6: コミット:** 「feat: 完了の入力欄を 1 つにし、「今日の分を完了」を廃止する（全部済みなら Done、残りがあれば今日の分を記録）」。

---

### Task 7: docs・画像・旧名の確認

**ファイル（直す）:** `docs/development/ui-today-todo.md`（18 か所）、`docs/development/design-decisions.md`（3）、`docs/development/ui-gantt-list.md`（2）、`docs/guide.md`（1）、`docs/spec/daily-tab.md`（「今日の分を完了」「実績を外す」の記述の、この SPEC に合わせた直し）、`docs/images/` の画像（旧い入力欄が写っているもの）、`README.md`（画像）、`docs/plans/input-forms.md`（状態を「完了」にして `docs/plans/archive/` へ移す）、`docs/README.md`（台帳）、`tests/app-source.test.js` と `tests/views.test.js`（旧名を使うものの残り）

**やること（SPEC 受入 22・24）:**
- 旧名の一覧: 「今日の分を完了」「この日の分を完了」「詳細を開く」「詳細を閉じる」「今日の分は完了」、識別子の `data-tdmode`・`data-tdmodeopen`・`data-tedit-full`・`S.tdMode`。次の範囲で `grep -rn` が **0 件**になること: `docs/development/`・`docs/development.md`・`docs/guide.md`・`README.md`・`docs/spec/daily-tab.md`・`plugins/project-lens/`・`tests/`。過去の SPEC・計画・モック（`docs/plans/archive/`、ほかの `docs/spec/`、`docs/mock/`）と、`docs/spec/input-forms.md` 自身は、直さない。
- `docs/development/` の各節を、新しい仕様に書き換える: 時刻の部品（流れ 1）・実績の入力欄（流れ 2）・タスクの編集欄（流れ 3）・枠の時刻を直す欄（流れ 4）・「この日へ」（流れ 5）・行の「外す」と印（流れ 6）・完了の入力欄（流れ 7）・削除の作法（流れ 8）・保存の仕方（流れ 9）。`docs/development/design-decisions.md` に、決めた理由を 1 項目ずつ足す（開始・長さ・終了を連動させる理由／削除を左下に置く理由／「今日の分を完了」をなくして 1 つにした理由／「⋯」でなく枠ごとの「外す」にした理由）。見送った案の理由も書く。時点で変わる情報（版・PR・日付・経緯）は書かない。動作確認をしていないことは「未確認」と書く。
- 画像: `docs/images/` と README・`docs/guide.md` が参照する画像のうち、旧い入力欄（実績の入力欄・完了の入力欄・タスクの編集欄）が写っているものを、`scripts/` の撮影の手順（`docs/development.md` の記載）で撮り直す。旧い入力欄が写っていないものは、触らない。
- `npm run build`、`npm test`、旧名の `grep` が 0 件、`docs/development.md` と `docs/development/` のバッククォートで囲んだ識別子がコードに実在するか照合する（実在しないのは、「削除した」と説明する箇所だけ残す）。
- PR 本文の下書きを、`docs/plans/input-forms.md` ではなく、最終の報告に書く（直した `docs/development/` のファイル名と節の名前）。

- [ ] **Step 1: 旧名の洗い出し:** 上の範囲で `grep -rn "今日の分を完了\|この日の分を完了\|詳細を開く\|詳細を閉じる\|今日の分は完了\|data-tdmode\|data-tedit-full\|tdMode" …` を実行し、残りを一覧する。
- [ ] **Step 2: docs を直す**（編集だけ。コミットは別のコマンド）。
- [ ] **Step 3: 画像を撮り直す**（該当するものだけ）。
- [ ] **Step 4: 確かめる:** 旧名の `grep` が 0 件。`npm run build`、`npm test` が PASS。
- [ ] **Step 5: コミット（docs と画像）:** 別々のシェルコマンドで add → commit。「docs: スケジュールの入力欄の作り替えに合わせて、開発者向け文書・SPEC・画像を直す」。
- [ ] **Step 6: 計画を完了にする:** `docs/plans/input-forms.md` の先頭を `状態: 完了` にして `docs/plans/archive/` へ `git mv`。`docs/README.md` の台帳（実装計画の表）を直す。コミット「docs: スケジュールの入力欄の作り替えの実装計画を完了にして archive へ移す」。

---

## 自己点検（計画を書いたあとに確かめたこと）

- **SPEC の網羅:** 流れ 1→タスク 1・2。流れ 2・4・5・8（実績を消す・この枠を削除）→タスク 3。流れ 3・8（タスクを削除）→タスク 4。流れ 6→タスク 5。流れ 7・9→タスク 6。受入 22・24→タスク 7。受入 1〜3・7 の純関数→タスク 1。受入 20（確認が自動の読み直しで残る）→`S.askClearAct`・`S.askUnplan`・`S.askDoneForm` を `S` に持つ（タスク 3・5・6）。
- **型・名前の一貫:** `timeFieldHtml`・`readTimeField`・`installTimeFields`（タスク 2）をタスク 3・6 が使う。`quickDates`（タスク 1）をタスク 4 が使う。`S.taskEdit` から `full` を外すのは、タスク 4 の 1 か所。`S.tdMode` を外すのは、タスク 6 の 1 か所。
- **判断（計画で決めたこと）:** 会議の実績の欄は対象外のまま（タスク 3）。スケジュール上部の「…の枠を削除」ボタンは残す（タスク 3）。確認の状態は `S` に持つ（自動の読み直しで描き直されても残る）。
