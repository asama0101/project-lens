状態: 完了

# スケジュール日表示の画面構成の作り替え 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC（`docs/spec/day-timeline.md` の「作業中の帯」「時間で変わる表示と、『開始の時間です』の帯」「枠のボタンの見せ方」「右の列（候補の組）」「狭い幅・色・大きさ」の節と、受入条件 9〜11・19〜30）を、動くアプリにする。作業中を右の列から時間軸の上の固定の帯へ移し、予定の時間になった予定を「開始の時間です」の帯に出し、枠のボタンを乗せたときだけ出し、候補を理由の組に分け、時間軸の下端に「これより後に N 件」を出し、赤い線などを 15 分ごとに自動で更新する。

**進め方:** 足す側から積み、各コミットでアプリが使える状態を保つ。純関数（タスク 1）→ 右の列（タスク 2）→ 作業中の帯（タスク 3）→「開始の時間です」の帯（タスク 4）→ 枠のボタン（タスク 5）→「これより後に N 件」（タスク 6）→ 15 分ごとの更新（タスク 7）→ 見た目の仕上げと実測（タスク 8）→ docs の仕上げ（タスク 9）。

**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium。`file:///D:/Obsidian/local-repo/project-lens/plugins/project-lens/assets/project-lens.html?today=2026-12-09&time=13:30`。データは、未追跡の `demo/`・`demo-many/` の `data.json`。ファイルの開き方は `docs/development/ui-files.md`）。

**SPEC:** [../spec/day-timeline.md](../../spec/day-timeline.md)（「受入 N」は、その「受入条件」の番号。節は名前で探す）。守り続ける規則: [done-lock.md](../../spec/done-lock.md)・[forms-inline.md](../../spec/forms-inline.md)・[start-stop.md](../../spec/start-stop.md)。

**ブランチ:** `feat/day-timeline`（SPEC のコミット `3fdb751` の続き）。

## 全体の制約（全タスクに掛かる）

- `npm test` がすべて通ってから、各タスクをコミットする。
- `plugins/project-lens/src/` を変えたら、`npm run build` で `plugins/project-lens/assets/project-lens.html` を作り直し、同じコミットに入れる（古いと `npm test` が落ちる）。
- 振る舞い・規則を変えたタスクは、同じタスクの中で `docs/development/` の対応する節を直す（タスク 9 は、残りと照合の仕上げ）。動作確認をしていないことは「未確認」と書く。版番号・PR 番号・日付・「以前は〜」の経緯は書かない。
- 旧名（関数名・属性・class・文言）を消したら、`grep -rn "<旧名>" docs/ plugins/project-lens/src/` が 0 件（「廃止した」と説明する箇所を除く）になるまで、そのタスクを完了にしない。
- データ形式は変えない。`plugins/project-lens/src/core/schema.js`・`plugins/project-lens/data/sample.json` に差分を出さない（受入 16）。
- 週表示は変えない。週表示だけを見るテストは、1 字も変えない。週と日の両方を回すテストは、週の assert を 1 字も変えずに残し、日の assert だけを新しい動きに直す。週表示の右の列（`renderWeekSide`・`plain: true` の経路）の出力は、1 字も変えない（候補のカードの「期限超過 N 日」の札も、週表示では残す）。
- 新しい CSS は、`#view .sday ` で始める（週表示に漏らさない）。新しい class は、帯は `rb-`、組は `cg-`、「これより後」は `tl-more` で始める。色は既存の CSS 変数だけを使い、新しい変数を足さない（`theme.css` の `--` 変数の名前の一覧が、変更前と同じ。ライト・ダーク（OS）・ダーク（指定）の 3 か所）。新しい部品の文字は、ライト・ダークの両方で背景との対比 4.5:1 以上（実ブラウザで測る。Done の枠を除く）。
- 画面の文言は SPEC のとおり（「開始の時間です」「ほか N 件」「▼ これより後に N 件」「期限超過（N 件）」「今週の期限（N 件）」「今週に予定あり（N 件）」「この日に登録済み N 件」「完了 N 件」「作業中」「終了」「取り消す」）。
- push はしない。`demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）は、コミットに含めない。`git add` はファイルを名指しする（`-A`・`.` を使わない）。
- コミットメッセージは日本語で、件名は `feat: …`・`fix: …`・`refactor: …`・`docs: …` の形。末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- docs の編集とコミットは、別のシェルコマンドにする（コミット前のフックが、台帳に載っているかを確かめる）。
- リポジトリは `core.autocrlf=true`。CSS・ソースの文字列を行で切るテストは `\r?\n` で切る。
- 閉じたプロジェクト（`lockReason`）と Done のタスク（`editLockReason`）の読み取り専用の作法（`disabled`・`title` に理由）は、新しい部品にも当てる。
- 描き直しをまたいで持つ画面の状態は、`app.js` の `S` に足す（保存しない）。入力途中の値（`isEditing()`）・開いているカード・ドラッグ中は、描き直しで失わせない。

## 見直しの重点（SPEC から読めるが、受入条件のテストが取りこぼしやすい入力）

1. 作業中の帯が出ている日に、別の予定の「開始の時間です」の帯も出る（作業中 2 段＋帯 3 本）。幅 1000px・高さ 600px で、時間軸が見える高さが 0 にならず、帯が時間軸の上に重ならない。
2. 帯の状態の選択で Waiting を選んだ（待ち先の入力が開いている）あとに、別の枠の「開始」を押して切り替えの確認が出る: 待ち先のカードが閉じ、入力途中の待ち先の値が捨てられる（同時に開くのは 1 つ）。
3. 閉じたプロジェクトのタスクが作業中: 帯が出て、「終了」は `disabled`・`title` に理由、「取り消す」は押せる、チェックと状態の選択は `disabled`。右の列に「作業中」の欄はない。
4. 設定「参加しない会議を表示」が切のとき、参加しない会議の枠は時間軸に出ず、「これより後に N 件」の数にも入らない。「参加しない」を押した直後の枠（取り消し線）も、数に入らない。
5. 15 分の枠の「開始」ボタンは、乗せるまで見えないが、Tab で届く。`opacity:0` のボタンの上に別の枠が重なって、押せないことがない（`elementFromPoint` で、乗せた状態の各ボタンの中心が、そのボタン自身を指す）。
6. 15 分の更新が来たとき、予定変更・実績修正のカードに入力途中の値（「0900」と打って長さの欄へ移った直後）がある: 描き直しが延ばされ、値が消えない。カードを閉じたあと、15 秒以内に残りが更新される。
7. 候補の組が 3 つとも 0 件の日（今週の候補がない）と、期限超過だけが 36 件の日（`demo-many/`）: 空の組の見出しが出ない。36 件の組が開いていても、右の列の中でスクロールして、下の組の見出しへ届く。
8. 日を送る・週を送る・日／週を切り替えたあとも、組の開閉が保たれる。ファイルを読み直す（`location.reload` 相当）と、最初に出る組だけが開いた状態に戻る。

## 受入条件とタスクの対応

| 受入 | 内容（要約） | タスク |
|---|---|---|
| 1 | 右の列の並び（作業中の欄がない）・幅・900px 以下 | 2、3、8 |
| 9 | 作業中の帯（2 段・会議 1 段・固定・Waiting と Done のカード・閉じたプロジェクト・切り替えの確認） | 3、8 |
| 10 | 作業中の枠の「終了」「取り消す」が常に出る・開始直後のスクロール | 3、5 |
| 11 | Done のタスクのチェックと状態の選択は、帯の中だけ | 3 |
| 19 | Tab で届く・乗せていない枠のボタンもフォーカスで全部見える・`aria-label` | 5 |
| 20 | `docs/development/` の旧名が 0 件 | 各タスクの docs の手順、9 |
| 21 | 赤い線が 15 分ごとに動く・入力途中の値が消えない | 1、7 |
| 22 | 「開始の時間です」の帯（出る条件・積み方・「ほか N 件」・開始・切り替え・消える） | 1、4 |
| 23 | 枠のボタンは乗せたときだけ・高さ | 5、8 |
| 24 | 「これより後に N 件」（数え方・押す・どの日でも） | 1、6 |
| 25 | 候補の組（順・0 件は出さない・最初の組だけ開く・点数順・全件） | 1、2 |
| 26 | 組の開閉を覚える・読み直しで戻る・`personal.json` に書かない | 2 |
| 27 | 候補のカードの赤い札（期限超過）が消え、左の赤い線と回答予定の札が残る | 2 |
| 28 | 催促・登録済み・完了の段・上の操作の行と凡例・稼働なし | 2 |
| 29 | 900px 以下・低い窓で、はみ出し・重なり・文字切れがない | 8 |
| 30 | 対比 4.5:1・色の変数が増えない・`npm test`・ビルド・PR 本文 | 8、9 |

---

### Task 1: 純関数（組分け・「開始の時間です」の対象・経過時間・数え方・更新の間隔）と、計画を台帳に載せる

**ファイル:**
- 直す: `docs/README.md`（27 行目「進行中の計画はない。…」を、実装計画の表に置き換える。表の書き方は `~/.claude/reference/docs-rules.md` の台帳の例）
- 直す: `plugins/project-lens/src/core/week.js`（`candidateGroups` を足す）
- 直す: `plugins/project-lens/src/ui/running.js`（`dueNowItems`・`elapsedText`・`msToNextQuarter` を足す）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`belowCount` を足す）
- テスト: `tests/day-layout.test.js`（新規）

**インターフェース:**
- Consumes: `weekTasks`・`todayTasks`（`week.js`）、`rankTasks`（`core/schedule.js`）、`canStart`（`running.js`）、`meetingKind`（`core/schedule.js`）。
- Produces（以降のタスクはこの名前を使う）:
  - `candidateGroups(rows, rankIndex): { key: "overdue" | "due" | "scheduled", label: string, rows: row[] }[]` — `rows` は `weekTasks` の行から、完了（`group === "done"`）と「この日に登録済み」を除いたもの。`rankIndex` は `Map<taskId, number>`（`rankTasks` の順位。無いタスクは `Infinity`）。組の順は `overdue → due → scheduled`、ラベルは「期限超過」「今週の期限」「今週に予定あり」。組の中は順位の昇順（同じなら、渡された順）。件数が 0 の組は、戻り値に入れない。
  - `dueNowItems(data, now): ({ kind: "task", task, slot, key } | { kind: "meeting", meeting, key })[]` — 今日（`now.date`）の、開始時刻 ≦ `now.time` < 終了時刻で、まだ開始していない予定。タスクは `todayTasks(data, now.date)` の枠のうち `kind === "planned" && !slot.actual` で、`canStart(data, { kind: "task", taskId }, now).ok` かつ `task.status !== "Done"`。会議は `data.events` の `date === now.date && !skip && !confirmed && !actual` で `canStart(data, { kind: "meeting", eventId }, now).ok`。`key` は `task:<枠の ID>`・`meeting:<会議の ID>`。並びは、開始時刻の昇順、同じなら `key` の昇順。作業中のタスク・会議は入らない（`canStart` が拒む）。
  - `elapsedText(run, now): string` — 作業中の開始（`run.date`・`run.start`）から `now`（`{ date, time }`）までの経過を `"HH:MM"`（ゼロ詰め。日をまたぐときは日数 × 24 時間を足す。負にはならない）で返す。
  - `msToNextQuarter(date = new Date()): number` — 次の :00・:15・:30・:45 までのミリ秒（ちょうどの刻みでは 15 分後。秒・ミリ秒も数える）に 500 を足す（刻みを少し過ぎてから描くため）。
  - `belowCount(items, limit): { n: number, first: string | null }` — `items` は `[{ key, top }]`（画面上の枠の上端の y）。`top >= limit` の数 `n` と、その中で `top` が最小の `key`（同じなら配列の先頭）。無ければ `{ n: 0, first: null }`。

- [ ] **Step 1: 失敗するテストを書く（`tests/day-layout.test.js`）**

テスト名と assert（値は SPEC のとおり）:
  - `candidateGroups: 期限超過 → 今週の期限 → 今週に予定あり の順・0 件の組は出ない` — overdue 2・due 1・scheduled 0 の行で、キーが `["overdue", "due"]`。ラベルが「期限超過」「今週の期限」。
  - `candidateGroups: 組の中は rankIndex の昇順。順位に無い行は末尾（渡された順）` — rankIndex で逆順に渡した 3 行が、順位どおりに並び、順位の無い行が最後。
  - `dueNowItems: 開始時刻から終了時刻の前まで。開始・実績のあるもの・Done・参加しない会議・作業中は入らない` — `now.time` が `10:00`（開始ちょうど）と `10:59`（終了の 1 分前）で入り、`11:00`（終了ちょうど）で入らない。`slot.actual` のある枠・`status: "Done"` のタスク・`skip: true` の会議・`data.running` が指すタスクは入らない。
  - `dueNowItems: 今日以外の日の枠は入らない・並びは開始時刻→key` 。
  - `elapsedText: 同じ日・日またぎ` — `{date:"2026-12-09",start:"13:30"}` と `{date:"2026-12-09",time:"13:42"}` が `"00:12"`。開始 `23:00` の翌日 `01:15` が `"02:15"`。
  - `msToNextQuarter: 刻みの手前・ちょうど・直後` — `10:07:30.000` が `7.5 分 + 500`、`10:15:00.000` が `15 分 + 500`、`10:15:00.001` が `15 分 - 1ms + 500`。
  - `belowCount: limit 以上の top を数え、最小の top の key を返す・無ければ n 0` 。

- [ ] **Step 2: 実行して失敗を確かめる** — `node --test tests/day-layout.test.js` が、export が無いことで落ちる。

- [ ] **Step 3: 実装する** — 上の署名で `week.js`・`running.js`・`schedule.js` に足す。`candidateGroups` と `dueNowItems` は純関数（DOM・`Date.now()` に触れない）。`msToNextQuarter` だけ引数の `Date` を読む。

- [ ] **Step 4: 台帳に計画を載せる** — `docs/README.md` に、`plans/day-layout-v2.md | 日表示の画面構成の作り替えの実装` の行を持つ表を足す（27 行目の文を置き換える）。

- [ ] **Step 5: 実行して通ることを確かめる** — `node --test tests/day-layout.test.js`、続けて `npm test`（全部）。`npm run build`（`src/` を変えたので）。

- [ ] **Step 6: コミット（`docs/` と `src/` を別のコマンドで）** — `feat: 日表示の組分け・開始の時間です・経過時間・数え方の純関数を足す`。

---

### Task 2: 右の列の作り替え（作業中の欄の撤去・候補の組・登録済み・完了の段・赤い札の撤去）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`runSideHtml`・`renderSideFull` の作業中の欄の呼び出しを消す。`todoParts` の候補の一覧を、組に分ける。日表示（`plain` でない）の候補のカードから、赤い「期限超過 N 日」の札を消す）
- 直す: `plugins/project-lens/src/ui/views/prio.js`（`lateBadgesHtml(info, { overdue = true } = {})` — 第 2 引数 `overdue: false` で、「期限超過 N 日」の札を出さない。「回答予定 N 日超過」は常に出す）
- 直す: `plugins/project-lens/src/ui/app.js`（`S.cgOpen`（`Map<string, boolean>`）を足し、`[data-cgtoggle]` の押下で開閉する。読み直しで消えるよう、`S` にだけ持つ）
- 直す: `plugins/project-lens/src/ui/theme.css`（組の見出し・開閉・期限超過の見出しの赤。`#view .sday .cg-*`）
- テスト: `tests/views.test.js`（日表示の右の列の assert を直す）・`tests/day-layout.test.js`・`tests/app-source.test.js`

**インターフェース:**
- Consumes: `candidateGroups`（タスク 1）、`weekTasks`・`rankTasks`。
- Produces: `renderSideFull(data, today, opts)` の出力が、次の並びになる（`opts` に `cgOpen`（`Map`）を足す）。`<div class="side full dayright">` の中に、(1) 催促（`.tdchase`。いまのまま）、(2) `<section class="panel prio tdweek">` の「この週のタスク候補」の中に、組ごとの `<section class="cg" data-cg="overdue|due|scheduled">`（見出し `<h3><button class="cg-h" data-cgtoggle="<key>" aria-expanded="…">期限超過（N 件） ▾</button></h3>` と、開いているときだけ `<ul class="tdlist">`）、(3) 「この日に登録済み N 件 ▸」（`data-cgtoggle="regd"`）・「完了 N 件 ▸」（`data-cgtoggle="done"`）の 2 行（閉じて始まる。開くと、いまの行（登録済みは `regdRow`、完了は `row`）を出す）。`.runside`（作業中の欄）はない。

- [ ] **Step 1: 失敗するテストを書く**
  - `renderSideFull: 作業中の欄（.runside）が無い（作業中でも）` — `data.running` を立てた日の出力に `runside` がない。
  - `renderSideFull: 組の見出しは 期限超過・今週の期限・今週に予定あり の順。0 件の組は出ない` — デモ相当のデータで、見出しの出る順と文言（「期限超過（N 件）」）。
  - `renderSideFull: 最初に出る組だけ開いている（aria-expanded）。cgOpen で上書きできる` — `cgOpen` が空なら先頭の組だけ `aria-expanded="true"`、`cgOpen = new Map([["due", true]])` なら先頭の組と due が開く（覚えた状態が無い組だけ、先頭の既定に従う）。
  - `renderSideFull: 登録済み・完了は、閉じた 1 行。cgOpen で開くと、行が出る` 。
  - `renderSideFull: 候補のカードに「期限超過 N 日」の札が出ない。「回答予定 N 日超過」は出る。左の赤い線の class（late）は残る`。
  - `renderWeekSide: 週表示の右の列は、変更前と同じ（候補のカードに「期限超過 N 日」の札が残る）` — 変更前の出力との一致（現在の出力を、変更前に一度保存して比べる。保存した文字列はテストに貼らず、`lateBadgesHtml` の既定が「期限超過」を含むことと、`renderWeekSide` が組の見出しを含まないことを assert する）。
  - `app.js: [data-cgtoggle] の押下で S.cgOpen を反転して描き直す。S.cgOpen は personal.json に書かない` — `app-source.test.js` で、ソースに `cgtoggle`・`cgOpen` があり、`store`・`personal` へ渡す箇所に `cgOpen` が無いこと。
- [ ] **Step 2: 失敗を確かめる** — `node --test tests/views.test.js tests/day-layout.test.js tests/app-source.test.js`。
- [ ] **Step 3: 実装する**
  - `todoParts`: 日表示（`!plain`）は、`fresh`（この日に枠の無い候補）を `candidateGroups(fresh, rank)` で組に分け、上のインターフェースの HTML にする。開閉の実効値は、`opts.cgOpen?.has(key) ? opts.cgOpen.get(key) : key === 先頭の組のキー`（登録済み・完了は、覚えがなければ閉じる）。`plain`（週表示）の出力は、1 字も変えない。
  - `row()`: 候補のカード（`ctx.col === "week" && !ctx.plain`）は、`lateBadgesHtml(late, { overdue: false })` を使う。
  - `renderSideFull`: `runSideHtml` の呼び出しと、関数そのものを消す（呼ぶ側が無くなる）。`runBtnsHtml` は `row()`・`meetingRow()` が使うので残す。
  - `app.js`: クリックの処理に `[data-cgtoggle]`（キーは `dataset.cgtoggle`。現在の開閉は `aria-expanded` から読んで反転し、`S.cgOpen.set(key, !now)`、`render()`）。`scheduleOpts()` が `cgOpen: S.cgOpen` を `side` に渡す。
  - CSS: 組の見出し（`.cg-h`）は 1 行のボタン（幅いっぱい・左寄せ・文字 13px・太字）。期限超過の組の見出しの文字は `var(--bad-ink)`。
- [ ] **Step 4: 通ることを確かめる** — `npm test`、`npm run build`。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md`（右の列の並び・組・登録済み・完了の節）。旧名（「右の列の作業中の欄」の記述・「候補は 1 つの並び」）は、タスク 3 でそろえる（このタスクでは、候補と右の列の節だけ）。
- [ ] **Step 6: コミット** — `feat: 日表示の右の列を、候補の理由の組・登録済み・完了の段に作り替える`。

---

### Task 3: 作業中の帯（時間軸の上の固定の段）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`renderSchedule` の日表示に、`#mtgslot` の下の `<div id="runband">` を足す。中身は `runBandHtml(data, opts, now)`。関数は `todo.js` に置き、`renderSchedule` が呼ぶ）
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`runBandHtml` を足す。`runPaneHtml` の部品（`checklistEditorHtml`・`statusCellHtml`）を使う。週表示の `runPaneHtml` は、変えない）
- 直す: `plugins/project-lens/src/ui/sticky.js`（`--band-h` を測って入れる。`#runband` の高さ）
- 直す: `plugins/project-lens/src/ui/app.js`（Waiting・Done のカードの閉じ方: Esc・カードと帯の外のクリック・フォーカスを状態の選択へ戻す。別の「開始」で切り替えの確認が出たら、カードを閉じる）
- 直す: `plugins/project-lens/src/ui/theme.css`（`#runband` の固定・帯の見た目・カード・右の列と scroll-margin に `--band-h` を足す）
- テスト: `tests/views.test.js`・`tests/app-source.test.js`・`tests/day-layout.test.js`

**インターフェース:**
- Consumes: `runningInfo`・`elapsedText`（タスク 1）、`statusCellHtml`・`checklistEditorHtml`・`lockReason`・`editLockReason`・`runText`。
- Produces: `runBandHtml(data, ctx): string` — `ctx` は `{ now, today, day, statusOpts: { pendingWait, pendingDone } }`。見ている日が今日で、作業中のときだけ HTML を返し、ほかは `""`。出力は `<div class="rb" role="group" aria-label="作業中">`。1 段目 `.rb-r1`: 作業中の印（`pill runpill` の `runText`）・件名（`.rb-ttl`）・経過時間（`.rb-el`、`elapsedText`）・`<button class="btn primary" data-runfinish>終了</button>`（`!info.canFinish` なら `disabled` と `title`）・`<button class="btn" data-runcancel>取り消す</button>`。タスクのときだけ 2 段目 `.rb-r2`: チェックリスト（項目があるとき。`checklistEditorHtml(t, { lock: editLockReason(data, t), ticks: !lockReason(data, t) })`）と、状態の選択（`statusCellHtml(t, {}, false, { inline: false, lock: lockReason(data, t) })`。確認を欄に入れない）。待ち先・Done の確認（`ctx.statusOpts.pendingWait === t.id` か `pendingDone?.id === t.id`）があるときは、帯の下に `<div class="rb-card" role="dialog" aria-label="状態の確認">` を出し、中身は `statusCellHtml(t, ctx.statusOpts, false, { inline: true })` の戻り（確認の HTML）。`#runband` は、帯とカードを包む（カードは `position:absolute; top:100%`）。

- [ ] **Step 1: 失敗するテストを書く**
  - `runBandHtml: 今日の日表示で作業中のときだけ出る（別の日・作業中なしは ""）` 。
  - `runBandHtml: タスクは 2 段（1 段目に 終了・取り消す・経過時間、2 段目に チェックリストと状態の選択）。会議は 1 段目だけ` — 会議の出力に `rb-r2` がない。
  - `runBandHtml: 閉じたプロジェクトのタスク — 終了は disabled と title（理由）、取り消すは押せる、状態の選択は disabled、チェックは ticks なし` （見直し 3）。
  - `runBandHtml: Waiting の確認（pendingWait）と Done の確認（pendingDone）は、rb-card の中に出る。確認が無ければ rb-card が出ない` 。
  - `renderSchedule(day): #runband が #mtgslot の後・時間軸の前にある。週表示には出ない`。
  - `sticky.js: --band-h を測って root に入れる（#runband の offsetHeight）` と、`theme.css: .sday .dayright の top・max-height と、ブロックの scroll-margin-top が var(--band-h) を含む`（`app-source.test.js`）。
  - `app.js: 切り替えの確認が出る（S.askSwitch が立つ）とき、S.pendingWait・S.pendingDone を null にする` — ソースのテスト（見直し 2）。
  - `app.js: Esc は、状態の確認（pendingWait・pendingDone）を閉じて状態の選択へフォーカスを戻す。帯とカードの外のクリックも同じ` — ソースのテスト。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する**
  - `renderSchedule`（日表示）: `head` の後ろ（`#mtgslot` の下）に `<div id="runband">${runBandHtml(...)}</div>` を足す。`sideOpts.pendingWait/pendingDone` は、帯に渡す。窓（`opts.tpop`）を開いているタスクの確認は、いまの規則どおり窓の中に出し、帯のカードには出さない（二重にしない）。
  - `sticky.js`: `root.setProperty("--band-h", \`${view.querySelector("#runband")?.offsetHeight ?? 0}px\`)`。
  - CSS: `#view #runband{position:sticky;top:calc(var(--hh,0px) + var(--stop-h,0px) + var(--slot-h,0px));z-index:8;background:var(--surface)}`、幅は `.stop` と同じ（時間軸と同じ幅。900px 以下は `auto`）。`.rb` は `--accent-soft` の背景・`2px solid var(--accent)` の枠。`.rb-card` は浮かぶカード（`.tlcard` と同じ背景・枠・影。幅 520px・`max-width:100%`）。`.sday .dayright` の `top` と `max-height`、ブロックと候補の `scroll-margin-top` に `+ var(--band-h,0px)` を足す。
  - `app.js`: Esc（既存の `S.askSwitch` の Esc の隣）で、`S.pendingWait || S.pendingDone` を捨てて `S.focusSel = '.rb [data-f="status"]'`。クリックの処理（`.tlcard` の外クリックの隣）で、`.rb-card` と `.rb` の外のクリックなら同じく閉じる。`startRun` の切り替えの確認を立てる前（`openOnly("askSwitch", …)` のところ）で、`S.pendingWait = S.pendingDone = null`。
  - 右の列の作業中の欄は、タスク 2 で消えている。`runText`・`runBtnsHtml`・`runPaneHtml`（週表示が使う）は残す。
- [ ] **Step 4: 通ることを確かめる** — `npm test`、`npm run build`。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md`（作業中の欄の節を、作業中の帯の節に直す）・`docs/development/ui-gantt-list.md` ほか、`grep -rn "作業中の欄" docs/development docs/guide.md` に出る日表示の記述（週表示の「作業中の行の下の欄」は残す）。
- [ ] **Step 6: コミット** — `feat: 作業中を、時間軸の上の固定の帯に移す`。

---

### Task 4: 「開始の時間です」の帯

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`dueBandsHtml(data, now, more)` を足す）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`#runband` の中、作業中の帯の下に出す）
- 直す: `plugins/project-lens/src/ui/app.js`（`S.dueMore`（真偽）。`[data-duemore]` の押下で反転して描き直す）
- 直す: `plugins/project-lens/src/ui/theme.css`（`#view .sday .rb-due`）
- テスト: `tests/views.test.js`・`tests/day-layout.test.js`・`tests/app-source.test.js`

**インターフェース:**
- Consumes: `dueNowItems`（タスク 1。`ui/running.js`）、`data-runstart-block`・`data-slot`（既存の結線。`app.js` の `startRun`）。
- Produces: `dueBandsHtml(data, now, more): string` — 今日の日表示でだけ。`dueNowItems(data, now)` が空なら `""`。1 件 1 本の `<div class="rb-due" data-due="<key>">`（札「開始の時間です」・件名（`.rb-ttl`）・予定時刻 `HH:MM–HH:MM`・`<button class="btn primary" data-runstart-block="task:<ID>" data-slot="<枠の ID>">開始</button>`、会議は `data-runstart-block="meeting:<ID>"`、`aria-label="件名 の 開始"`）。`more` が偽で 4 件以上のときは、先頭の 3 本と、`<button class="btn rb-more" data-duemore aria-expanded="false">ほか N 件</button>` の 1 本。`more` が真なら全件（押すと閉じる）。

- [ ] **Step 1: 失敗するテストを書く**
  - `dueBandsHtml: 出る条件（開始時刻〜終了時刻の前・まだ開始していない・今日の日表示）。0 件は ""` 。
  - `dueBandsHtml: 1 件 1 本。4 件以上は 3 本と「ほか N 件」。more で全件` 。
  - `dueBandsHtml: 会議は「開始」が data-runstart-block="meeting:…"、タスクの枠は data-slot を持つ。aria-label は「件名 の 開始」`。
  - `renderSchedule(day): 作業中のときも出る。別の日・週表示では出ない` 。
  - `app.js: [data-duemore] の押下で S.dueMore を反転して描き直す`（ソースのテスト）。
  - 実ブラウザは、タスク 8。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 帯は閉じる手段を持たない（SPEC）。色は `--accent-soft` の背景・`1px solid var(--line)`（作業中の帯より薄い）。「開始」を押したあとの動き（作業中になる・切り替えの確認）は、既存の `startRun` のまま。
- [ ] **Step 4: 通ることを確かめる**。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md` に「開始の時間です」の帯の節（出る条件・積み方・閉じられない）。
- [ ] **Step 6: コミット** — `feat: 予定の時間になった予定を、開始の時間ですの帯に出す`。

---

### Task 5: 枠のボタンを、乗せたときだけ出す

**ファイル:**
- 直す: `plugins/project-lens/src/ui/theme.css`（`#view .sday .blk:not([data-runblk]) .tl-btns{opacity:0}`・乗せたとき・`:focus-within` で `opacity:1`）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（変更が要るのは、作業中の枠の「終了」「取り消す」が `data-runblk` を持つことの確認だけ。持たない場合は足す）
- テスト: `tests/app-source.test.js`（CSS の文字列）・`tests/views.test.js`

**インターフェース:**
- Consumes: 既存の `.tl-btns`・`data-runblk`。
- Produces: 乗せていない枠（作業中の枠を除く）のボタンは、`opacity:0` で見えなくし（`display`・`visibility` では隠さない）、Tab で届く。枠の `:hover` と `:focus-within` で、その枠のボタンが全部見える。

- [ ] **Step 1: 失敗するテストを書く**
  - `theme.css: 乗せていない枠のボタンは opacity:0 だけ（display:none・visibility:hidden が無い）。:hover と :focus-within で opacity:1` — CSS の文字列を `\r?\n` で切って assert。
  - `theme.css: 作業中の枠（data-runblk）のボタンは、いつも opacity:1`。
  - `schedule.js: 作業中の枠（予定の枠・会議・作業中のブロック）の「終了」「取り消す」の枠が data-runblk を持つ` — 既存の出力のテスト（`renderSchedule(day)` の出力）。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 上のとおり。参加しない会議の「参加に戻す」も `.tl-btns` の中なので、同じ規則に入る。
- [ ] **Step 4: 通ることを確かめる**。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md`（日表示の枠のボタンの節）。「縮め方: ボタンは常に全部見せる」の記述を、「ボタンが出ているとき、全部見せる」に直す。
- [ ] **Step 6: コミット** — `feat: 枠のボタンを、乗せた枠・Tab で入った枠にだけ出す`。

---

### Task 6: 「これより後に N 件」

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（日表示の `.cal.tl` の末尾に `<div class="tl-more" hidden><button class="btn" data-belowmore>▼ これより後に <b>0</b> 件</button></div>`）
- 直す: `plugins/project-lens/src/ui/app.js`（`updateBelow()`: 描き直しのあと・ページのスクロール・リサイズで呼ぶ。`[data-belowmore]` の押下）
- 直す: `plugins/project-lens/src/ui/theme.css`（`#view .sday .tl-more{position:sticky;bottom:0;…}`）
- テスト: `tests/app-source.test.js`・`tests/views.test.js`・`tests/day-layout.test.js`

**インターフェース:**
- Consumes: `belowCount`（タスク 1）。
- Produces: `app.js` の `updateBelow()` — 数える対象は `.blk[data-blk]` のうち、`.skip`・`[data-runblk]`・`[data-blk="run"]` を除くもの。`limit` は `min(window.innerHeight, .cal-body の bottom) - 36`（帯の高さ 36px。CSS で固定）。`belowCount(items, limit)` の `n` が 0 なら帯を `hidden`、そうでなければ `n` を入れて出す。押すと、`first` の枠を `scrollIntoView({ block: "nearest" })`（枠の `scroll-margin-top` は固定の層の高さを引く。`scroll-margin-bottom` は 64px 以上）。

- [ ] **Step 1: 失敗するテストを書く**
  - `renderSchedule(day): .tl-more が .cal.tl の末尾にあり、hidden で始まる（週表示には出ない）` 。
  - `app.js: updateBelow が render の後・window の scroll・resize で呼ばれる。数える対象に .skip・[data-runblk] を含めない` — ソースのテスト（見直し 4）。
  - `theme.css: .tl-more が position:sticky と bottom:0 を持ち、高さが 36px`。
  - 実ブラウザは、タスク 8（N の正しさ・押したあとのスクロール・今日以外の日）。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 上のとおり。スクロールのたびの呼び出しは `requestAnimationFrame` で 1 フレームに 1 回にまとめる。
- [ ] **Step 4: 通ることを確かめる**。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md`（時間軸の節に「これより後に N 件」）。
- [ ] **Step 6: コミット** — `feat: 時間軸の下端に、これより後に N 件を出す`。

---

### Task 7: 15 分ごとの自動更新

**ファイル:**
- 直す: `plugins/project-lens/src/ui/app.js`（`tick()`・`scheduleTick()`・`moveNowLine()`・`busy()`）
- テスト: `tests/app-source.test.js`・`tests/day-layout.test.js`

**インターフェース:**
- Consumes: `msToNextQuarter`・`calendarGeometry`・`isEditing`・`anyPane`。
- Produces: `app.js` の `tick()` — スケジュール画面（`S.screen === "schedule"`）のとき、(1) `moveNowLine()` で、`.nowline` の `top` を `calendarGeometry().tp(toMin(clock().time))` に直す。(2) `busy()`（`isEditing()`・`anyPane()`・`S.tpop`・`S.pendingWait`・`S.pendingDone`・ドラッグ中（`drag`）・`pressing`）が偽なら `render()`。真なら `S.tickPending = true`。`scheduleTick()` は `setTimeout(tick, msToNextQuarter())` で次を予約する。加えて 15 秒ごとの `setInterval` が、`S.tickPending` かつ `!busy()` のとき `render()` して `S.tickPending = false`。固定の時計（`params.get("today")`）のときは、`tick` を予約しない。

- [ ] **Step 1: 失敗するテストを書く**
  - `app.js: tick は msToNextQuarter で次を予約し、固定の時計（?today=）では予約しない`（ソースのテスト）。
  - `app.js: busy は isEditing・anyPane・tpop・pendingWait・pendingDone・drag・pressing を見る。busy のとき render せず tickPending を立てる`（ソースのテスト。見直し 6）。
  - `app.js: moveNowLine は .nowline の top を calendarGeometry().tp(...) に直す`（ソースのテスト）。
- [ ] **Step 2: 失敗を確かめる**。
- [ ] **Step 3: 実装する** — 上のとおり。`render()` は、既にスクロール位置・入力の値を守る作りなので、入力途中は `busy()` で避けるだけでよい。
- [ ] **Step 4: 通ることを確かめる**。
- [ ] **Step 5: docs を直す** — `docs/development/ui-today-todo.md`（時間で変わる表示の節。15 分刻み・延ばす条件・15 秒の再試行）。
- [ ] **Step 6: コミット** — `feat: 赤い線などを、15 分ごとに自動で更新する`。

---

### Task 8: 見た目の仕上げと、実ブラウザの測定

**ファイル:** `plugins/project-lens/src/ui/theme.css`（測定で見つかった崩れの直しだけ）。測定の結果は、PR の本文と `docs/development/` の「未確認」の欄に書く。

- [ ] **Step 1: 測る（Playwright。`demo/`・`demo-many/` を使う）** — 次を、幅 900px・1000px・1400px、高さ 600px と 900px で、ライトとダーク（指定）の両方で確かめ、結果を表にする。
  1. 作業中の帯（2 段）＋「開始の時間です」の帯 3 本＋「ほか N 件」が同時に出る日: 時間軸が見える高さ（px）。0 にならない（受入 29）。帯が時間軸に重ならない。
  2. 帯の Waiting のカード・Done のカード: 位置・閉じ方（Esc・外クリック・フォーカスの戻り）・切り替えの確認が出たときに閉じる。
  3. 乗せたときだけ出るボタン: 15 分・30 分・60 分以上の枠、同じ時刻に 3 列の重なり、各ボタンの `elementFromPoint`（見直し 5）。
  4. 「これより後に N 件」: 08:00 から開いたときの N が、枠の上端が `limit` 以下のものを除いた数と一致する。押したあと、最初の枠が固定の層・下端の帯に隠れずに見える。今日以外の日でも出る。
  5. 組: `demo-many/` の期限超過 36 件が列の中でスクロールし、下の組の見出しへ届く。開閉が日・週・日／週の切り替えをまたいで保たれる。
  6. 15 分の更新: `?today=…&time=…` のまま `Date` を進める代わりに、`tick()` を直接呼んで、赤い線の `top` が `g.tp(時刻)` と一致する。入力途中のカードで、描き直しが延ばされる。
  7. 対比 4.5:1: 新しい部品（帯・組の見出し・`rb-card`・「これより後に N 件」）の文字色と背景色を、計算スタイルから測る（ライト・ダーク（OS）・ダーク（指定））。届かない部品は、既存の変数を選び直す（新しい変数は足さない）。それでも届かなければ、止めて、SPEC のリスクの項（「色の変数を足すかどうかを、そのときに決める」）に従って、報告する。
  8. 900px 以下: 右の列が時間軸の下へ回り、帯・組・ボタンに、はみ出し・重なり・文字切れがない。
- [ ] **Step 2: 見つかった崩れを直す** — 直したら、`npm test`・`npm run build`・再測定。
- [ ] **Step 3: docs を直す** — 測れたことと、測れていないこと（実機の IME・タッチ・Firefox）を、`docs/development/ui-today-todo.md` の「未確認」に書く。
- [ ] **Step 4: コミット** — `fix: 日表示の帯・組・ボタンの見た目を、実ブラウザの測定に合わせて直す`（直すものが無ければ、docs だけの `docs:`）。

---

### Task 9: 仕上げ（docs の照合・利用ガイド・画像・SPEC・計画を閉じる）

**ファイル:**
- 直す: `docs/development/design-decisions.md`（候補の項目を書き換える）・`docs/development/ui-today-todo.md`・`docs/development/ui-gantt-list.md`（日表示に触れる節）・`docs/guide.md`・`docs/images/screens.svg` と日表示の図・PNG（`morning-*.png`。日表示の見た目が変わったもの）
- 直す: `docs/spec/day-timeline.md`（実装した動作に合わせる）・`docs/spec/start-stop.md`・`docs/spec/done-lock.md`・`docs/spec/forms-inline.md`（冒頭の改訂行）
- 直す: `docs/README.md`（台帳）・`docs/plans/day-layout-v2.md`（状態を `完了` にして `docs/plans/archive/` へ移す）

- [ ] **Step 1: `design-decisions.md` を書き換える** — 「右の列の候補は優先の順の 1 つの並びにし、Waiting の催促は点数に足さず、別の組にした」の項目を、候補を理由の組に分け、組の中を点数順にした、に書き換える。書くこと: 以前の理由（組に分けると、どれから手を付けるかが分からない）・期限超過を先頭に置いて点数順の崩れを小さくしたこと・枠が無くて期限が近いものを先に出すために「今週の期限」を「今週に予定あり」より前に置いたこと・点数の高いタスクが後ろの組に回ることを受け入れたこと。
- [ ] **Step 2: 旧名の照合** — `grep -rn "右の列の作業中の欄\|候補は 1 つの並び\|runSideHtml\|\.runside" docs/ plugins/project-lens/src/` が、「廃止した」と説明する箇所を除いて 0 件。
- [ ] **Step 3: docs の存在照合** — `docs/development.md` と `docs/development/` のバッククォートで囲んだファイル名・識別子が、コードに実在することを照合する（`CLAUDE.md` の区切りの作業）。
- [ ] **Step 4: 利用ガイド・画像** — `docs/guide.md` の日表示（作業中の帯・「開始の時間です」の帯・乗せたときだけ出るボタン・候補の組・「これより後に N 件」・15 分ごとの更新）。`screens.svg` と PNG を、実ブラウザで撮り直す。
- [ ] **Step 5: SPEC を実装に合わせる** — `docs/spec/day-timeline.md` の、実装で変えた点（あれば）を直す。重要な決定があれば ADR を追加し、置き換えた決定は旧 ADR を「置換済み」にする（`docs/adr/` が無ければ、作らず、不要と記録する）。
- [ ] **Step 6: 計画を閉じる** — `docs/plans/day-layout-v2.md` の 1 行目を `状態: 完了` にして、`docs/plans/archive/` へ移し、台帳（`docs/README.md`）を直す（plans の表を「進行中の計画はない」の文に戻す）。
- [ ] **Step 7: 通ることを確かめる** — `npm test`・`npm run build`（差分が無いこと）。
- [ ] **Step 8: コミット（別々のコマンドで）** — `docs: 日表示の画面構成の作り替えの文書・利用ガイド・画像を実装に合わせる`、続けて計画を閉じるコミット。PR の本文に、直した `docs/development/` のファイル名と節の名前を書く（PR は作らない。本文の案を最終報告に載せる）。

---

## 自己レビュー（計画を書いたあとに確かめたこと）

1. **SPEC の網羅:** 受入 1・9〜11・19〜30 を、上の表のタスクに割り当てた。受入 2〜8・12〜18 は、変更前と同じ規則で、各タスクのテストと `npm test` が守る。
2. **ステップの粒度:** 各タスクは、失敗するテスト → 失敗の確認 → 実装 → 通ることの確認 → docs → コミットの順。署名と値は SPEC から写した。
3. **名前の一貫:** `candidateGroups`・`dueNowItems`・`elapsedText`・`msToNextQuarter`・`belowCount`（タスク 1）、`runBandHtml`・`#runband`・`--band-h`・`.rb-card`（タスク 3）、`dueBandsHtml`・`S.dueMore`（タスク 4）、`updateBelow`・`.tl-more`（タスク 6）、`tick`・`busy`・`S.tickPending`（タスク 7）、`S.cgOpen`・`data-cgtoggle`（タスク 2）。
4. **見直しの重点:** 上の 8 つは、それぞれ、タスク 1〜3・5〜8 のテストか測定に入れた。
5. **規模:** この計画は、SPEC より短い。コードの本体は、署名とテストの名前だけを書き、実装者が書く。
