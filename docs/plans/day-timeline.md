状態: 進行中

# スケジュール日表示の統合（案 B: 広い時間軸） 実装計画

> **実行する人へ:** `superpowers:subagent-driven-development`（推奨）か `superpowers:executing-plans` で、タスク順に進める。手順は `- [ ]` で追う。

**目的:** SPEC の流れと受入条件 1〜20 を、動くアプリにする（日表示の「この日の予定」の列をなくし、時間軸を幅いっぱいに広げ、枠の中に札とボタン、重なる枠は横の列、予定変更・実績修正・会議の設定は浮かぶカード、作業中の欄は右の列の上）。週表示は変えない。
**進め方:** 足す側から順に積み、各コミットでアプリが使える状態を保つ。純関数（タスク 1）→ ボタンの条件の共通化（タスク 2）→ 枠の中身とボタン（タスク 3）→ 列分けと横スクロール（タスク 4）→ 浮かぶカード（タスク 5）→ 右の列の作り替えと「この日の予定」の列の撤去（タスク 6）→ 参加しない会議（タスク 7）→ 見た目の仕上げと実ブラウザの測定（タスク 8）→ 仕上げ（タスク 9）。タスク 3〜7 は同じファイルを触るので、並べずに順に進める。タスク 3〜5 の間は、右の列に「この日の予定」の列が残る（枠のボタンと二重に出るが、どちらも動く）。
**技術:** Node.js 24・`node --test`・単一 HTML（`npm run build`）。実ブラウザの確認は Playwright（Chromium。`file:///D:/Obsidian/local-repo/project-lens/plugins/project-lens/assets/project-lens.html?today=2026-12-09&time=13:30`。データは `demo/`（会議の多い日は `demo-many/`）を `addInitScript` で差し替えた `showOpenFilePicker` から開く。やり方の見本は scratchpad の `dayshot.mjs`。消えていたら、この手順の説明どおりに作り直す。スクリプトと写しのデータは scratchpad に置き、コミットしない）。
**SPEC:** [../spec/day-timeline.md](../spec/day-timeline.md)（「受入 N」は、その「受入条件」の番号。節は名前で探す）。守り続ける規則: [done-lock.md](../spec/done-lock.md)・[forms-inline.md](../spec/forms-inline.md)・[start-stop.md](../spec/start-stop.md)・[input-forms.md](../spec/input-forms.md)。
**ブランチ:** `feat/day-timeline`（SPEC のコミット `9ba81a4` の続き。feat/done-lock の作業の上に積む）。

## 全体の制約（全タスクに掛かる）

- `npm test` がすべて通ってから、各タスクをコミットする。
- `plugins/project-lens/src/` を変えたら、`npm run build` で `plugins/project-lens/assets/project-lens.html` を作り直し、同じコミットに入れる（古いと `npm test` が落ちる）。
- 振る舞い・規則を変えたタスクは、同じタスクの中で `docs/development/` の対応する節を直す（タスク 9 は、残りと照合の仕上げ）。動作確認をしていないことは「未確認」と書く。版番号・PR 番号・日付・「以前は〜」は書かない。
- 旧名（関数名・属性・class・文言）を消したら、`grep -rn "<旧名>" docs/ plugins/project-lens/src/` が 0 件（「廃止した」と説明する箇所を除く）になるまで、そのタスクを完了にしない。
- データ形式は変えない。`plugins/project-lens/src/core/schema.js`・`plugins/project-lens/data/sample.json` に差分を出さない（受入 18）。
- 週表示は変えない（受入 16）。週表示だけを見るテストは、1 字も変えない。週と日の両方を回すテスト（下の各タスクに名前を挙げる）は、週の assert を 1 字も変えずに残し、日の assert だけを新しいテストへ移す。日表示の分岐は、新しいフラグ `ctx.dayView`（タスク 3 で定義）だけで分ける。
- 日表示の新しい CSS は、`.sday ` か `#view .sday ` で始め、新しい class は `tl-` で始める（週表示に漏らさない）。色は既存の CSS 変数だけを使い、新しい変数を足さない（ライト・ダーク（OS）・ダーク（指定）の 3 か所の変数の名前の集合を変えない）。
- push はしない。
- 枠の最低の高さは 20px（14px から上げた）。描く高さが 20px 以下の枠（15 分以下）には、サイズ変更のつまみ `.rz` を付けない。開いたときのスクロール（08:00 から）は変えない。閉じたプロジェクトのタスクが作業中のときも、右の列の作業中の欄を出し、「終了」は押せず、「取り消す」は押せる。
- `demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）は、コミットに含めない。`git add` はファイルを名指しする（`-A`・`.` を使わない）。
- コミットメッセージは日本語で、件名は `feat: …`・`fix: …`・`docs: …` の形（振る舞いを変えない組み替えだけのタスク 2 は、`git log` にある `refactor: …`）。末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` を付ける。
- docs の編集とコミットは、別のシェルコマンドにする（コミット前のフックが、台帳に載っているかを確かめる）。
- リポジトリは `core.autocrlf=true`。CSS・ソースの文字列を行で切るテストは `\r?\n` で切り、`\r` を許す。
- 閉じたプロジェクト（`lockReason`）と Done のタスク（`editLockReason`）の読み取り専用の作法（`disabled`・`title` に理由）は、新しい部品にも当てる。
- 画面の文言は SPEC のとおり（「開始」「終了」「取り消す」「予定変更」「実績修正」「参加しない」「参加に戻す」「会議の設定」「この日に登録済み」「この日に予定はありません。候補から「今日へ」を押すか、時間軸へドラッグします。」）。

## 見直しの重点（SPEC から読めるが、受入条件のテストが取りこぼしやすい入力）

1. 同じ時刻に 5 つの枠（会議 2・タスクの予定 2・作業中のブロック 1）が重なる日、幅 1000px: 列は 5、`.dz` の最小幅は 1100px で、時間軸だけが横にスクロールし、各ボタンが `elementFromPoint` で当たる。横へスクロールしてから「開始」「終了」・枠のドラッグをしても、描き直しのあと横の位置が戻らない（タスク 1・4 のテスト、タスク 8 の実測）。
2. カードを開き、開始の欄に「0900」と打って長さの欄へ移った（`change` が済み、`isEditing` が偽）あとに、ファイルの読み直し（`sync.pollInbox` → `render()`）が走る: カードは同じ枠の下に開いたまま、打った「0900」が残り、フォーカスは同じ欄。変換中（値が既定値と違う間）は、描き直しを待つ（タスク 5 のテスト）。
3. 実績のある Done のタスクの枠: 枠は薄く（`locked`）、`draggable`・`data-drag`・`.rz` が無い。「実績修正」は押せて、カードの入力欄・保存・「実績を外す」が `disabled`、`title` に `editLockReason` の文。「予定変更」は出ない（タスク 3・5 のテスト）。
4. 設定「参加しない会議を表示」が切のときに、会議の「参加しない」を押す: 取り消し線の薄い枠が残り、「参加に戻す」だけを持ち、列の数に入る。日付を送ると消える。「参加に戻す」でふつうの会議の枠に戻る（タスク 7 のテスト）。
5. 15 分の予定の枠で「開始」したタスク: その枠に「終了」「取り消す」が件名と同じ行（右寄せ）に出て、隣の列の枠にも、下端のつまみにも覆われない（`elementFromPoint` が各ボタン自身）。作業中のブロック（点線）も別の列に入り、ボタンを隠さない（タスク 3・4 のテスト、タスク 8 の実測）。

## 受入条件とタスクの対応

| 受入 | 内容（要約） | タスク |
|---|---|---|
| 1 | 「この日の予定」の列が無い・時間軸が幅いっぱい・右の列の並び・幅と 900px の規則 | 6、8（実測） |
| 2 | 枠の中の札・title・ボタンの条件（行と同じ）・未来の実績修正・`bbtn` が無い | 2、3 |
| 3 | 30 分・15 分・60px 以上の枠のボタンの高さと並び・縮め方・`.rz` と重ならない | 1（大きさの判定）、3（印と CSS）、8（実測） |
| 4 | 重なる枠が横の列に並び、どのボタンも当たる・作業中・参加しない会議も列に入る | 1、4、7、8 |
| 5 | 列数 × 220px を超える日だけ横スクロール・レールの固定・位置を保つ | 1、4、8 |
| 6 | 浮かぶカード・ほかの枠が動かない・閉じ方・フォーカス・1 つだけ・描き直しで保つ・会議の設定 | 5、8 |
| 7 | カードの置き場（下端・右端） | 1、5、8 |
| 8 | 検証と通知の文が変わらない・実績のある枠の予定変更は出ず、関数でも拒否 | 5（既存のテストと回帰） |
| 9 | 作業中の欄の中身・出る条件・切り替えの確認は `.stop`・「終了」の条件 | 6 |
| 10 | 枠の「終了」「取り消す」・開始の直後のスクロール | 3、6 |
| 11 | Done にしても作業中は続く・Done のチェックと状態は欄だけ・Done の枠とカード | 3、5、6 |
| 12 | 今日へ・候補のドラッグ・候補の列の文言・`data-tddrop` が無い | 6 |
| 13 | 空の日の案内・いまの線・開いたときに線が見える | 6、8 |
| 14 | 参加しない会議の枠と「参加に戻す」 | 7 |
| 15 | 件名で編集の窓・枠のほかは何もしない・週表示は日を選ぶ | 3 |
| 16 | 週表示が変わらない・日表示の CSS は接頭辞に閉じる | 2、3、4（週の出力の照合）、8（CSS の照合） |
| 17 | 900px 以下で積む | 6、8 |
| 18 | データ形式・色の変数・ダーク（指定）で読める | 全体の制約、8、9 |
| 19 | Tab の順・Enter と Space・`aria-label`・ボタンの上でドラッグしない | 3、4、8 |
| 20 | docs の旧名の grep が 0 件・改訂行・`npm test`・ビルド出力 | 各タスクの docs の手順、9 |

---

### Task 1: 純関数（列分け・枠の大きさ・カードの置き場）と、計画を台帳に載せる

**ファイル:**
- 直す: `docs/README.md`（28 行目「進行中の計画はない。…」を表に置き換える）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（15〜17 行目の定数の近くに、新しい export を足す。描画はまだ変えない）
- テスト: `tests/day-timeline.test.js`（新規）

**インターフェース:**
- Consumes: なし（DOM に触れない純関数）。
- Produces（すべて `schedule.js` から export。以降のタスクはこの名前を使う）:
  - `LANE_MIN_W = 220`（1 列の最小幅 px）、`BLK_MIN_PX = 20`（枠の最低の高さ px。14 から上げた。描く高さが `BLK_MIN_PX` 以下の枠には `.rz` を付けない）、`HOUR_PX = 88`（1 時間の高さ px。`theme.css` の `--calh:2112px` と同じ）。
  - `drawnSpan(a, b): [number, number]` — 枠の描いた区間（分）。`[a, Math.max(b, a + BLK_MIN_PX * 60 / HOUR_PX)]`。
  - `laneLayout(items): { lanes: Map<string, { lane: number, of: number }>, max: number }` — `items` は `[{ key, a, b }]`（`a`・`b` は描いた区間の分。`drawnSpan` を通したもの）。
  - `laneStyle(lane, of): string` — `;left:calc(${lane} * 100% / ${of} + 2px);width:calc(100% / ${of} - 4px)`。
  - `blkSize(lenMin): "s15" | "s30" | "big"` — `lenMin < 30` は `"s15"`、描いた高さ `lenMin * HOUR_PX / 60 < 60` は `"s30"`、それ以外は `"big"`。
  - `cardPlace(blk, card, box): { left: number, top: number }` — `blk`・`box` は `{ left, top, right, bottom }`（同じ原点の px）、`card` は `{ width, height }`。

`laneLayout` の手順（シグネチャとテストだけでは決まらないので書く）: `items` を `a` の昇順（同じなら `key` の文字列の昇順）に並べる。順に見て、`a` が今の塊の最大の `b` 以上なら塊を閉じる（塊の全員の `of` に、塊で使った列の数を入れる）。塊の中では、終わりの時刻 `laneEnd[i] <= a` を満たす最小の列 `i` に置き（無ければ列を足す）、`laneEnd[i] = b`。最後の塊も閉じる。`max` は全塊の `of` の最大（枠が無ければ 1）。

`cardPlace` の規則: `left = Math.max(box.left, Math.min(blk.left, box.right - card.width))`。`top = blk.bottom + card.height <= box.bottom ? blk.bottom : blk.top - card.height`。

- [x] **Step 1: 台帳に載せて、計画をコミットする。**（実行者は、やらない。コントローラが、計画の SPEC・台帳とともにコミット済み） `docs/README.md` の「## 実装計画（どの順で作るか）」の下の 1 行を、次に置き換える（コミット前のフックが、`plans/` にある計画が台帳に無いと断るため）:
  ```
  | 文書 | 内容 |
  |---|---|
  | plans/day-timeline.md | スケジュール日表示の統合（案 B）の実装 |

  完了した計画は `plans/archive/` にある（台帳には載せない）。
  ```
  別のコマンドでコミット: `git add docs/README.md docs/plans/day-timeline.md`、件名 `docs: スケジュール日表示の統合の実装計画を足す`。
- [ ] **Step 2: 失敗するテストを書く（`tests/day-timeline.test.js`）。**
  ```js
  import { laneLayout, laneStyle, drawnSpan, blkSize, cardPlace, LANE_MIN_W } from "../plugins/project-lens/src/ui/views/schedule.js";
  const L = (items) => Object.fromEntries([...laneLayout(items).lanes].map(([k, v]) => [k, [v.lane, v.of]]));
  test("laneLayout: 重ならない枠は 1 列（受入 4）", () => {
    assert.deepEqual(L([{ key: "a", a: 600, b: 660 }, { key: "b", a: 660, b: 720 }]), { a: [0, 1], b: [0, 1] });
    assert.equal(laneLayout([]).max, 1);
  });
  test("laneLayout: 同じ時刻の会議とタスクは 2 列、key の順に左から（受入 4・19）", () => {
    assert.deepEqual(L([{ key: "S1", a: 600, b: 660 }, { key: "m:m1", a: 600, b: 660 }]), { S1: [0, 2], "m:m1": [1, 2] });
  });
  test("laneLayout: 鎖のように重なる 3 枠は 1 つの塊で、列数は最大同時数の 2（空いた列を使い直す）", () => {
    assert.deepEqual(L([{ key: "A", a: 600, b: 700 }, { key: "B", a: 650, b: 720 }, { key: "C", a: 710, b: 760 }]), { A: [0, 2], B: [1, 2], C: [0, 2] });
  });
  test("laneLayout: 塊ごとに列数を持つ。5 枠の同時は of 5・max 5（見直し 1）", () => {
    const five = ["a", "b", "c", "d", "e"].map((key) => ({ key, a: 600, b: 660 }));
    const r = laneLayout([...five, { key: "z", a: 900, b: 960 }]);
    assert.equal(r.max, 5); assert.deepEqual(r.lanes.get("e"), { lane: 4, of: 5 }); assert.deepEqual(r.lanes.get("z"), { lane: 0, of: 1 });
  });
  test("drawnSpan: 最低の高さ 20px を含めて重なりを見る（5 分の枠 2 つが 2 分離れていても 2 列）", () => {
    const [a1, b1] = drawnSpan(600, 605), [a2, b2] = drawnSpan(607, 612);
    assert.ok(Math.abs(b1 - (600 + 14 * 60 / 88)) < 1e-9);
    assert.equal(laneLayout([{ key: "x", a: a1, b: b1 }, { key: "y", a: a2, b: b2 }]).max, 2);
  });
  test("laneStyle: 列の左端と幅（左右 2px のすきま）", () => {
    assert.equal(laneStyle(1, 3), ";left:calc(1 * 100% / 3 + 2px);width:calc(100% / 3 - 4px)");
    assert.equal(LANE_MIN_W, 220);
  });
  test("blkSize: 30 分未満は s15、60px 未満は s30、60px 以上は big（受入 3）", () => {
    assert.deepEqual([15, 29, 30, 40, 41, 60].map(blkSize), ["s15", "s15", "s30", "s30", "big", "big"]);
  });
  test("cardPlace: 枠の直下・下端を超えれば直上・右端を超えれば右端にそろえる（受入 7）", () => {
    const box = { left: 0, top: 0, right: 1000, bottom: 2112 }, card = { width: 520, height: 120 };
    assert.deepEqual(cardPlace({ left: 100, top: 200, right: 300, bottom: 242 }, card, box), { left: 100, top: 242 });
    assert.deepEqual(cardPlace({ left: 100, top: 2050, right: 300, bottom: 2092 }, card, box), { left: 100, top: 1930 });
    assert.deepEqual(cardPlace({ left: 700, top: 200, right: 900, bottom: 242 }, card, box), { left: 480, top: 242 });
    assert.deepEqual(cardPlace({ left: 100, top: 200, right: 300, bottom: 242 }, card, { ...box, right: 400 }), { left: 0, top: 242 });
  });
  ```
- [ ] **Step 3:** `node --test tests/day-timeline.test.js` で、import が無くて落ちることを確かめる。
- [ ] **Step 4: 実装する。** 上の「Produces」のとおりに `schedule.js` へ足す（どれも 1〜15 行）。
- [ ] **Step 5:** `node --test tests/day-timeline.test.js` が通る。`npm run build` のあと `npm test` が通る。
- [ ] **Step 6: コミット。** 件名: `feat: 日表示の列分け・枠の大きさ・カードの置き場の純関数を足す`。docs は、描画に使うタスク 4・5 で書く（このタスクは振る舞いを変えない）。

---

### Task 2: ボタンの出る条件を 1 つの関数にまとめる（週表示の出力は変えない）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`row` 156〜195 行目の 168・172〜175 行目、`meetingRow` 223〜244 行目の 227・230〜235 行目）
- テスト: `tests/views.test.js`（末尾に足す）

**インターフェース:**
- Consumes: `canStart(data, target, now)`・`runningInfo(data, now)`（`ui/running.js`）、`FUTURE_REASON`（`todo.js:87`）。
- Produces: `dayActions(data, item, ctx)`（`todo.js`、export）。
  - `item` は `{ kind: "task", task, slot }`（`slot` は `todayTasks` の枠の形 `{ id, kind, actual }`。行の単位で聞くときは `null`）か `{ kind: "meeting", meeting }`。`ctx` は `{ day, today, now }`。
  - 戻り: `{ start: boolean, finish: null | { reason: string }, cancel: boolean, retime: boolean, actFix: null | { reason: string }, skip: boolean, unskip: boolean, set: boolean }`。`reason` が空でなければ、押せなくして `title` に出す。
  - タスク: `isToday = ctx.day === ctx.today`、`run = data.running?.kind === "task" && data.running.taskId === task.id`。`start = isToday && !run && task.status !== "Done" && canStart(...).ok`、`finish = isToday && run ? { reason: info.canFinish ? "" : info.reason } : null`、`cancel = isToday && run`、`retime = !!slot && slot.kind === "planned" && !slot.actual`、`actFix = slot && (slot.kind === "actual" || slot.actual) ? { reason: ctx.day > ctx.today ? FUTURE_REASON : "" } : null`、会議の 3 つは偽。
  - 会議: `m.skip` なら `unskip` だけ真。ほかは `start = ctx.day === ctx.today && !run && canStart(...).ok`、`finish`・`cancel` は作業中の会議で今日のとき（タスクと同じ形）、`actFix = started ? { reason: "" } : null`（`started` は `meetingRow` 227 行目の式）、`skip = set = true`。

- [ ] **Step 1: いまの週表示の出力を控える。** scratchpad に `snap.mjs` を作り、`sample.json` で `renderSchedule(d, "2026-10-20", { view: "week", date: "2026-10-20", now: { date: "2026-10-20", time: t } })` と `dayPlanHtml(d, "2026-10-20", day, { now, weekView: true })`（`t` は 08:00・10:15・13:30・18:00、`day` は 10/19・10/20・10/21、作業中なし・タスクの作業中・会議の作業中）を JSON に書き出す。
- [ ] **Step 2: 失敗するテストを書く（`views.test.js`）。**
  - `dayActions: タスクの行・枠の条件は「この日の予定」の行と同じ（受入 2）`: `load()` で、今日・開始できる AB-0002 の予定の枠 S20 → `start: true, retime: true, actFix: null, finish: null`。同じタスクで `d.running = { kind: "task", taskId: "AB-0002", date: TODAY, start: "09:00" }` → `start: false, cancel: true, finish: { reason: "" }`。Done のタスク → `start: false`。実績のある枠（`slot.actual` あり）→ `retime: false, actFix: { reason: "" }`。`ctx.day = "2026-10-21"`（未来）→ `actFix.reason === "まだ始まっていない日です"`、`start: false`。
  - `dayActions: 会議（受入 2）`: 始まる前の会議 → `start: true, actFix: null, skip: true, set: true`。始まった会議 → `actFix: { reason: "" }`。`skip: true` の会議 → `unskip` だけ真。
- [ ] **Step 3:** `node --test tests/views.test.js` で Step 2 が落ちる（export が無い）。
- [ ] **Step 4: 実装する。** `dayActions` を足し、`row` の `runBtns`（172 行目）・`slotBtns`（173〜175 行目）・`future`/`off`（168 行目）と、`meetingRow` の `btns`（230〜235 行目）を、`dayActions` の戻りから組み立てる形に直す。出す HTML の文字列は 1 字も変えない。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。Step 1 の `snap.mjs` をもう一度走らせ、出力が完全に同じことを確かめる（受入 16）。
- [ ] **Step 6: `docs/development/ui-today-todo.md` の「見ている日と操作」（143 行目付近）に、ボタンの条件は `dayActions` 1 つで決め、行と日表示の枠の両方が呼ぶ、を 1 行足す。**
- [ ] **Step 7: コミット。** 件名: `refactor: 行のボタンの出る条件を dayActions にまとめる`。

---

### Task 3: 日表示の枠の中身とボタン（角の ▶ ■ ✕ の撤去）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`mtgFocus` 59 行目、`bbtn`〜`bbtnShift` 61〜88 行目を消す、`meetingActualBlock` 97〜102、`meetingBlock` 105〜119、`sessionBlocks` 137〜164、`runningBlock` 171〜179、`dayBlocks` 185〜192、`renderCalendar` 234〜236 行目の `ctx`）
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`meetingSetForm` 209 行目に `export`。タスク 5 で使う）
- 直す: `plugins/project-lens/src/ui/dnd.js`（`BLOCK_BTN` 16 行目、`blockPressKind` 22〜26 行目）
- 直す: `plugins/project-lens/src/ui/theme.css`（639〜654 行目の `.blk.run .bbtns`・`.blk .bbtns`・`.bbtns:has`・`.bbtn` の規則と、その説明のコメントの ▶ ■ ✕。日表示の枠の中身の規則を足す）
- テスト: `tests/views.test.js`（4397・4429・4439・4463・4475・4489・4499・4531・4540 行目のテストを書き換え・削除。4354・4374・4512 は週の assert を残す）、`tests/dnd.test.js`（186〜201 行目）、`tests/app-source.test.js`（1835・1851 行目）

**インターフェース:**
- Consumes: タスク 1 の `blkSize`、タスク 2 の `dayActions`。`todayTasks(data, day)`（`core/week.js`。枠ごとの `waiting`・`checked`・`planned`・`actual`）、`lateInfoOf`（`core/metrics.js`）、`lateBadgesHtml`・`statusPill`（`views/prio.js`）、`runText`（`todo.js`）、`editLockReason`・`isTaskInactive`。
- Produces:
  - `ctx.dayView`（`renderCalendar` の `ctx`。`view !== "week"`）。`ctx.btns` は「日表示・今日」のまま残す。
  - 日表示の枠の属性: `data-blk="<枠 ID>"`（会議は `m:<会議 ID>`、作業中のブロックは `run`）。ドラッグできる枠（いまの `data-dragsess` を持つ枠）は `data-focus` の代わりに `data-drag="<枠 ID>"`。会議・実績のブロックには、日表示では `data-focus` を付けない。週表示の属性は、いまのまま。
  - 大きさの class: `tl-s15`・`tl-s30`・`tl-big`（`blkSize(描いた長さの分)`）。
  - 中身（日表示だけ。`<div>` を入れ子にしない。`<span>` で組む）: `s15` は `<span class="tl-row">件名<span class="tl-btns">ボタン</span></span>`。ほかは `<span class="tl-row">札（`<span class="kindtag task|mtg">`）・プロジェクト名（`.pj`）・件名・時刻（`.tm`）・状態の札・遅れの札・「前のタスク待ち」・チェックの進み（`<span class="tl-ck mono">2/4</span>`）</span><span class="tl-btns">ボタン</span>`。件名は、タスクは `<button class="tl-ttl" data-gedit="<タスク ID>">`、会議は `<span class="tl-ttl">`。状態の札は `statusPill(t)`、作業中のタスク・会議は `<span class="pill runpill">${runText(...)}</span>`。
  - 枠の `title`: 件名・種別のあとに、期限（`期限 M/D`）・`予定 N 分`・`実績 N 分`（`todayTasks` の行）、会議は `予定 HH:MM-HH:MM`。いまの `title` の文字は、その前にそのまま残す。
  - ボタン: `tlBtn(attrs, label, title, reason)`（新規、`schedule.js` の中だけ）→ `<button type="button" class="btn tlb" ${attrs} aria-label="${title} の ${label}"${reason ? ` disabled title="${reason}"` : ""}>${label}</button>`。属性は、いまの結線をそのまま使う: 開始 `data-runstart-block="task:<ID>"`＋`data-slot`（会議は `meeting:<ID>`）、終了 `data-runfinish`、取り消す `data-runcancel`、予定変更 `data-rtopen="<枠 ID>"`、実績修正 `data-actfix="<枠 ID>"`（会議は `data-mtgfix="<会議 ID>"`）、参加しない `data-mtgskip`、参加に戻す `data-mtgunskip`、会議の設定 `data-mtgset`。
  - どの枠にどのボタンを出すか: `dayActions` の戻りどおり。ただし「開始」「終了」「取り消す」は、いまの `slot` の条件（155 行目。実績の無い予定の枠）と、作業中のブロック（`runningBlock` の `carried` の規則のまま）だけに出す。行の無いタスク（`isTaskInactive`）の枠には、ボタンも件名のボタンも出さない。終了・取り消すを持つ枠に `data-runblk` を付ける（タスク 6 のスクロールの的）。
  - `BLOCK_BTN = ".tlb"`。`blockPressKind` は `"button"`（`.tlb`）・`"rz"`・`"block"`（`.blk[data-focus]`。週表示）・`"drag"`（`.blk[data-drag]`。日表示。app.js の click は何もしない）・`null`。

- [ ] **Step 1: いまの週表示の枠の出力を控える。** タスク 2 の `snap.mjs` に `renderCalendar(d, TODAY, { view: "week", … })`（同じ時刻・作業中の組み合わせ）を足して書き出す。
- [ ] **Step 2: 失敗するテストを書く（`views.test.js`。新しいテストの題名の頭に「日表示の枠:」）。**
  - `日表示の枠: 予定の枠に札・プロジェクト名・件名のボタン・時刻・状態の札、ボタン「開始」「予定変更」（受入 2・15）`: `c7Cal(load(), C7.at("13:30"))` の `data-blk="S20"` の枠に `<span class="kindtag task">`・`class="pj"`・`<button class="tl-ttl" data-gedit="AB-0002"`・`class="tm"`・`statusPill` の文字・`data-runstart-block="task:AB-0002" data-slot="S20"`・`data-rtopen="S20"`。`aria-label="<件名> の 開始"`・`aria-label="<件名> の 予定変更"`。`data-focus` が無く、`data-drag="S20"` がある。
  - `日表示の枠: 遅れの札・前のタスク待ち・チェックの進みは札で、期限・予定分・実績分は title（受入 2）`: 期限を過ぎたタスク・前のタスクが未完了のタスク・チェックリスト 2/4 のタスクで、それぞれ `latebadge`・`前のタスク待ち`・`<span class="tl-ck mono">2/4</span>`。`title` に `期限 `・`予定 `・`実績 `。会議の `title` に `予定 HH:MM-HH:MM`。
  - `日表示の枠: 実績のある枠に「予定変更」は無く「実績修正」がある。未来の日の「実績修正」は disabled で title に理由（受入 2・8）`。
  - `日表示の枠: 会議は「開始」「実績修正」「参加しない」「会議の設定」を dayActions どおり（受入 2）`。
  - `日表示の枠: 作業中のタスクの今日の予定の枠に「終了」「取り消す」と data-runblk。予定の枠が無ければ作業中のブロックに出る。今日でない日・週表示には出ない（受入 10）`（4463・4475・4489・4499 の置き換え）。
  - `日表示の枠: 15 分の枠は tl-s15 で、件名とボタンだけ（札・プロジェクト名・時刻・状態の札が無い）。30 分は tl-s30、45 分は tl-big（受入 3・見直し 5）`: 15 分の作業中の枠で `data-runfinish`・`data-runcancel` が `.tl-row` の中。
  - `日表示の枠: Done のタスクの枠は locked で、draggable・data-drag・.rz が無く、「実績修正」は押せる（受入 11・見直し 3）`。
  - `日表示の枠: 角のボタン（bbtn・bbtns）が無い（受入 2）`: 日表示・週表示の出力に `bbtn` が 0 件。`scheduleMod.bbtnShift` が `undefined`。
  - 4439 の日の assert（`data-focus` が日表示に付く）を、上の `data-drag` のテストへ移し、週の assert だけを残す。4354・4374・4512 は、週の assert と、日表示の `data-runstart-block` の有無の assert を残す（日表示の `bbtn` に触れる assert だけを書き換える）。4429・4531・4540 は消す（題名を報告に並べる）。
  - `dnd.test.js`: `blockPressKind: .tlb は button、つまみは rz、data-focus のブロックは block、data-drag のブロックは drag、それ以外は null（受入 19）`。`BLOCK_BTN === ".tlb"`。
  - `app-source.test.js`: 1835・1851 を `theme.css: 日表示の枠のボタン（.tlb）は高さ 20px、tl-big は 24px。.tl-btns は枠の上辺側（.tl-row の下、または同じ行の右寄せ）。.bbtns・.bbtn の規則は無い` に書き換える: `#view .sday .tlb{` に `height:20px`、`#view .sday .blk.tl-big .tlb{` に `height:24px`、`#view .sday .blk.tl-s15 .tl-btns{` に `margin-left:auto`、`.bbtn` が 0 件。`.blk.run` の規則に `pointer-events:none` が残り、`#view .sday .blk.run .tl-btns{pointer-events:auto}` がある。
- [ ] **Step 3:** 落ちることを確かめる。
- [ ] **Step 4: 実装する。** `meetingBlock`・`meetingActualBlock`・`sessionBlocks`・`runningBlock` に、`ctx.dayView` のときだけの中身と属性を足す（週表示の分岐は、いまの文字列のまま）。`bbtn`・`bbtnsOpen`・`startBtn`・`runBtns`・`BTN_ROW_MIN`・`BBTN_STEP`・`bbtnShift` と、`dayBlocks` の `BSPAN` の置き換え（188〜191 行目）を消す。`runningBlock` の `carried` は `(m.html + s.html).includes("data-runcancel")` のまま。`STATUS_JA`（124 行目）が使われなくなれば消す（週表示の `full` は偽なので、日表示の `stt` だけが使っていた）。CSS（日表示だけ）: `.tl-row{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap}`、縮める順は `flex-shrink` で件名 1000・`.pj` 100・`.tm` 10・札 1（どれも `min-width:0;overflow:hidden;text-overflow:ellipsis`）、`.tl-btns{display:flex;gap:3px;flex:none}`、`.tlb{height:20px;padding:0 5px;font-size:11px;line-height:18px}`、`.blk.tl-big .tlb{height:24px;line-height:22px}`、`.blk.tl-s15{padding-block:0;border-block-width:0}`（20px の枠に 20px のボタンを入れる）、`.blk.tl-s15 .tl-btns{margin-left:auto}`、`.blk.tl-s30{padding-top:0}`・`.blk.tl-s30 .tl-row{line-height:12px}`・`.blk.tl-s30 .tl-btns{margin-top:1px}`（30 分の枠は描いた高さ 42px。上の線 1 + 件名 12 + 1 + ボタン 20 = 34px が、`.rz` の上端 35px より上）。`.tl-ttl` は枠の文字と同じ見た目のボタン（`background:none;border:0;padding:0;color:inherit;font:inherit;font-weight:700;cursor:pointer;text-align:left`）。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。Step 1 の週表示の出力が完全に同じ（受入 16）。
- [ ] **Step 6: Playwright で軽く確かめる。** 今日の日表示で、枠の「開始」→ 作業中になり、その枠に「終了」「取り消す」。件名を押すと編集の窓、枠の空いた所を押しても何も起きない、週表示で枠を押すと日が選ばれる（受入 15）。ボタンの上から枠をドラッグしても動かない（受入 19）。
- [ ] **Step 7: docs を直す。** `docs/development/ui-today-todo.md` の「開始・終了と作業中」の 227〜238 行目（ブロックのボタン ▶ ■ ✕・`.bbtns`・`bbtnShift`・制約）を、日表示の枠の中身とボタン（`dayActions`・`tlBtn` の属性・大きさの class・`BLOCK_BTN`・`data-drag`・`data-blk`・`data-runblk`）に書き換える。`docs/development/design-decisions.md` の 191 行目（`bbtnShift` の項目）を、「角の ▶ ■ ✕ を廃止し、枠の中に文字のボタンを置いた（SPEC day-timeline の決定 Q3・Q12）。見送った案: 角のボタンのずらし（重なると押し間違える）・「⋯」のメニュー（1 手増える）」に置き換える。`grep -rn "bbtn\|bbtnShift\|BTN_ROW_MIN\|BBTN_STEP\|▶ ■ ✕" docs/development.md docs/development/ plugins/project-lens/src/` が 0 件（廃止の説明を除く）。
- [ ] **Step 8: コミット。** 件名: `feat: 日表示の枠の中に札と文字のボタンを置き、角の ▶ ■ ✕ をなくす`。

---

### Task 4: 重なる枠の横の列と、時間軸の横スクロール

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`meetingBlocks` 49〜56、`meetingActualBlock`、`meetingBlock`、`sessionBlocks` の 146 行目の `side`、`runningBlock`、`dayBlocks`、`renderCalendar` 254〜259 行目の日表示の組み立て）
- 直す: `plugins/project-lens/src/ui/app.js`（`render` 124〜126 行目の保存と、159〜165 行目の復元）
- 直す: `plugins/project-lens/src/ui/theme.css`（117 行目 `.cal-body` は週表示に無いので日表示の上書きで足す。新しい `tl-` の規則）
- テスト: `tests/views.test.js`（2083・2172 の日の assert を移す）、`tests/app-source.test.js`、`tests/day-timeline.test.js`

**インターフェース:**
- Consumes: タスク 1 の `drawnSpan`・`laneLayout`・`laneStyle`・`LANE_MIN_W`、タスク 3 の `data-blk` の値。
- Produces:
  - `meetingBlocks`・`sessionBlocks` は、文字列の代わりに `Array<{ key, a, b, html: (laneCss: string) => string }>` を返す（`key` は `data-blk` の値、`a`・`b` は描いた区間の分）。`runningBlock` も同じ形の 1 件か空の配列（`carried` は、会議と枠の items のどれかの `html("")` が `data-runcancel` を含むか）。週表示の `dayBlocks` は `html("")` をいまの順に連結する（週の出力は変えない。左右 50% の `side` も週表示だけに残す）。
  - 日表示の `dayBlocks`: `laneLayout(items.map(({ key, a, b }) => { const [x, y] = drawnSpan(a, b); return { key, a: x, b: y }; }))` で列を決め、`a` の昇順・同じなら `lane` の昇順に並べて `html(laneStyle(lane, of))` を連結する（Tab の順＝時刻順・左の列から。受入 19）。戻りは `{ html, max }`。
  - 日表示の組み立て: `<div class="cal tl"><div class="cal-grid tl-grid"><div class="tl-rail">${hoursHtml(g)}</div><div class="tl-scroll"><div class="cal-body dz" id="calbody" data-date="${date}" style="--lanes:${max}">${html}${nowLine}</div></div></div><div class="tl-cards"></div></div>`（`.tl-cards` の中身はタスク 5）。
  - CSS: `.sday .tl-grid{display:grid;grid-template-columns:44px minmax(0,1fr);height:auto}`、`.sday .tl-rail{position:relative;height:var(--calh)}`、`.sday .tl-scroll{overflow-x:auto;overflow-y:hidden;isolation:isolate}`、`.sday .tl-scroll .cal-body{position:relative;left:auto;right:auto;height:var(--calh);min-width:calc(var(--lanes,1) * 220px);background:repeating-linear-gradient(to bottom,var(--line-soft) 0 1px,transparent 1px 88px)}`（1 時間ごとの線）。参加しない会議の幅 46%（339 行目）は、日表示では列の `style` が上書きする（週表示はいまのまま）。
  - app.js: `render` の前に `const tlLeft = view.querySelector(".tl-scroll")?.scrollLeft;`、後に `const tls = view.querySelector(".tl-scroll"); if (tls && tlLeft) tls.scrollLeft = tlLeft;`。落とし先の時刻の計算（`minAtEl`・`planDrop`）は変えない（縦の位置だけを読む）。

- [ ] **Step 1: 失敗するテストを書く。**
  - `views.test.js`: `日表示の枠: 同じ時刻の会議とタスクの予定の枠は 2 列（left・width）で、時刻の順・左の列から並ぶ（受入 4・19）`: 今日 13:00–14:00 の会議 m2 と、同じ時刻の予定の枠を足した日表示で、2 つの枠の `style` に `laneStyle(0, 2)` と `laneStyle(1, 2)`。HTML の中の `data-blk` の順が、開始の時刻・列の順。
  - `日表示の枠: 作業中のブロックも列に入る（受入 4・見直し 5）`: 作業中のタスクの 15 分の予定の枠と作業中のブロックが重なる日で、2 つが別の列。
  - `日表示の枠: 列の最大が .dz の --lanes（受入 5・見直し 1）`: 同じ時刻の枠 5 つの日で `style="--lanes:5"`、重なりの無い日で `--lanes:1`。
  - 2083・2172 を、`for (const view of ["week"])` にして週の assert を残し、日の分は上の列のテストで確かめる（題名の「（週・日）」は「（週）」に直す。週の assert の文字は変えない）。
  - `app-source.test.js`: `受入 5: 描き直しで .tl-scroll の横の位置を保つ`（`render` の本文に `.tl-scroll")?.scrollLeft` の保存と `tls.scrollLeft = tlLeft` の復元）。`theme.css: 時間軸だけが横にスクロールし、縦の内側スクロールを作らない`（`.sday .tl-scroll{` に `overflow-x:auto` と `overflow-y:hidden`、`.cal-body{` の日表示の規則に `min-width:calc(var(--lanes,1) * 220px)`）。
- [ ] **Step 2:** 落ちることを確かめる。
- [ ] **Step 3: 実装する。** 上の「Produces」のとおり。`overlaps`（127 行目）は週表示の `side` だけが使い続ける。
- [ ] **Step 4:** `npm run build` のあと `npm test` が通る。タスク 2 の `snap.mjs` の週表示の出力が同じ（受入 16）。
- [ ] **Step 5: Playwright で軽く確かめる。** 幅 1000px で、同じ時刻に 3 枠ある日（scratchpad の `demo/` の写しに枠を足す）が横にスクロールし、時刻のレールが残る。横へずらしてから「開始」を押しても、位置が戻らない。候補を、右の列の上へドラッグして落とすと、落とした時刻に 60 分の枠が置かれる（受入 12）。
- [ ] **Step 6: docs を直す。** `docs/development/ui-today-todo.md` の「スケジュールとこの日の予定」の、枠の左右 50% の段落を、日表示の列分け（`drawnSpan`・`laneLayout`・`laneStyle`・`--lanes`・`.tl-scroll`・横の位置の保存）に書き換え、週表示は左右 50% のまま、と書く。`design-decisions.md` に 1 項目: 「日表示の重なる枠は、描いた区間の塊ごとに等分の列にし、1 列 220px を下回るときは時間軸だけを横にスクロールする。見送った案: 列数の上限と『+N』の畳み込み（隠れた枠のボタンが押せない）・左右 50% の継続（3 つ以上の重なりで隠れる）」。
- [ ] **Step 7: コミット。** 件名: `feat: 日表示の重なる枠を横の列に並べ、時間軸だけを横にスクロールする`。

---

### Task 5: 予定変更・実績修正・会議の設定の浮かぶカード

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`retimeForm` 61〜67・`actualFixForm` 75〜81 行目に `draft`）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`renderCalendar` の日表示の `.tl-cards`、`renderSchedule` 305〜308 行目）
- 直す: `plugins/project-lens/src/ui/app.js`（`S` 17 行目、`scheduleOpts` 56、`render` 130 行目の前と 167 行目の近く、`closePanes` 468、クリック 600 行目の近くと 711〜716、保存の 776・793・811 行目、Escape 1656 行目）
- 直す: `plugins/project-lens/src/ui/theme.css`（`.tl-cards`・`.tlcard`）
- テスト: `tests/views.test.js`、`tests/app-source.test.js`

**インターフェース:**
- Consumes: `retimeForm`・`actualFixForm`・`meetingSetForm`（`todo.js`）、タスク 1 の `cardPlace`、タスク 3 の `data-blk`、`editLockReason`・`lockReason`、`meetingActualSpan`。状態 `S.rtOpen`・`S.actFix`・`S.mtgSet` は、名前も値もいまのまま。
- Produces:
  - `retimeForm(s, { lock = null, draft = null } = {})`・`actualFixForm(s, { lock = null, draft = null } = {})`: `draft`（`{ date, start, len, end }`）があれば、欄の値をそれにする（`timeFieldHtml` に `start`・`len`・`end` を渡す）。週表示の呼び出しは `draft` を渡さない（出力は変わらない）。
  - `tlCardHtml(data, side, now)`（新規、`schedule.js`、export しない）: 開いているもの 1 つを `<div class="tlcard" data-card="rt|af|mtgset" data-cardfor="<data-blk の値>" role="dialog" aria-label="予定変更|実績修正|会議の設定">…</div>` で返す（無ければ ""）。中身は、予定変更 `retimeForm(s, { lock: editLockReason(data, t), draft })`、実績修正 `actualFixForm(…)`（会議は `meetingRow` 237 行目と同じ入力）、会議の設定 `meetingSetForm(data, m)`。`draft` は `side.cardDraft?.key === <data-cardfor>` のときだけ使う。
  - `S.cardDraft`（新規）: `{ key, date, start, len, end }` か `null`。`S.cardFrom`（新規）: カードを開いたボタンのセレクタ（例 `[data-rtopen="S20"]`）か `null`。`scheduleOpts().side` に `cardDraft` を足す。
  - `cardKey()`（新規、app.js）: `S.rtOpen ?? S.actFix ?? (S.mtgSet ? \`m:${S.mtgSet}\` : null)`。
  - `closeCard()`（新規、app.js）: `S.rtOpen = S.actFix = S.mtgSet = null; S.cardDraft = null; if (S.cardFrom) S.focusSel = S.cardFrom; S.cardFrom = null;`。`closePanes` はこの 3 つを `closeCard()` で閉じる。保存の成功（776・793・811 行目の `S.rtOpen = null`・`S.actFix = null`）も `closeCard()` にする。
  - `readCardDraft(card)`（新規、app.js）: カードの `[data-rt|af="date|start|len|end"]` の値と `card.dataset.cardfor` から `S.cardDraft` の形を返す。`render` は `view.innerHTML` を作り直す前に、`.tlcard` があり `dataset.cardfor === cardKey()` なら `S.cardDraft = readCardDraft(card)` とする。
  - `placeTlCard()`（新規、app.js）: `.tlcard` と `.blk[data-blk="<cardfor>"]`・`.tl-scroll`・`.cal-body` の矩形を読み、`cardPlace(blk, { width, height }, { left: scroll.left, right: scroll.right, top: body.top, bottom: body.bottom })` の結果を `.tl-cards` からの相対の `left`・`top` にして当てる。`render` の最後（`placeTaskPop()` の隣）、`.tl-scroll` のスクロール（`view.addEventListener("scroll", …, true)` で `e.target.classList?.contains("tl-scroll")` のとき）、`resize` で呼ぶ。カードは `.cal` の中の層なので、ページの縦スクロールでは計算し直さなくても枠に付いて動く。
  - 開く: 711〜716 行目の処理で、`S.sview === "day"` のとき `S.cardFrom` に押したボタンのセレクタを入れる（週表示は `null` のまま）。
  - 外のクリック: 600 行目の隣に `if (S.screen === "schedule" && S.sview === "day" && cardKey() && !q(".tlcard") && !q(\`.blk[data-blk="${CSS.escape(cardKey())}"]\`)) { closeCard(); render(); }`（閉じたあと、押したものの操作もそのまま行う。いまの窓と同じ作法）。
  - Escape: 1656 行目の前に、日本語入力の変換中（`imeActive(e)`）なら何もしない行を足す。カードは `anyPane()` に入っているので、Esc で `closePanes()`（＝`closeCard()`）。
  - 日表示では、右の列へ `retime`・`actFix`・`mtgSet` を渡さない（`renderSchedule` の `sideOpts` で `null` にする。タスク 6 で列ごと消える）。週表示は、いまのまま行の中に開く。
  - CSS: `.sday .tl-cards{position:absolute;inset:0;pointer-events:none;z-index:2}`、`.sday .tlcard{position:absolute;width:520px;max-width:100%;pointer-events:auto;background:var(--surface);border:1px solid var(--accent);border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:8px}`（`.tpop` と同じ色の作法）。`.cal.tl` は `position:relative`（113 行目の `.cal` のまま）。

- [ ] **Step 1: 失敗するテストを書く。**
  - `views.test.js`: `浮かぶカード: 予定変更を開くと .tl-cards の中に .tlcard（data-card="rt"・data-cardfor="S20"）と .inl。右の列に .inl は無い（受入 6）`。
  - `浮かぶカード: 開いても .cal-body の中身（枠の位置と高さ）は開く前と同じ（受入 6）`: `side.retime` の有無で `.cal-body` の部分の文字列が同じ。
  - `浮かぶカード: 実績修正（タスク・会議）と会議の設定（select data-mt="projectId"・保存とキャンセルが無い）（受入 6）`。
  - `浮かぶカード: Done のタスクの実績修正は、入力・保存・実績を外すが disabled で、title に editLockReason（受入 11・見直し 3）`。
  - `浮かぶカード: cardDraft の key が合うときだけ、欄の値が draft（"0900" が残る）（見直し 2）`。
  - `浮かぶカード: 週表示は、いままでどおり行の中にその場入力（.tlcard が無い）（受入 16）`。
  - `app-source.test.js`: `受入 6: closeCard は 3 つの状態と下書きを捨て、押したボタンへフォーカスを戻す。closePanes は closeCard を呼ぶ`、`受入 6: 保存の成功は closeCard（S.rtOpen = null だけにしない）`、`受入 6: カードと持ち主の枠の外のクリックで閉じ、押したものの操作を続ける`、`見直し 2: render は作り直す前に、開いているカードの欄を S.cardDraft に写す`、`見直し 2: 変換中の Esc では閉じない（imeActive）`、`受入 7: placeTlCard は cardPlace を使い、描き直し・.tl-scroll のスクロール・resize で呼ぶ`。
- [ ] **Step 2: 検証の結果が変わらないことを確かめる（受入 8）。** `tests/timefield.test.js`・`tests/timefield-view.test.js`・`tests/sessions.test.js`（`retimeSession` の実績のある枠の拒否・「0900」・日またぎ・重なり・長さと終了の連動）が、そのまま通る。足すのは `timefield-view.test.js` に 1 件だけ: `.tlcard` の中でも `readTimeField(box, "rt")` が読める。
- [ ] **Step 3:** 落ちることを確かめる。
- [ ] **Step 4: 実装する。** 上の「Produces」のとおり。保存・キャンセル・削除・外すの結線（`closest(".inl")` で欄を読む）と通知の文は変えない。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。
- [ ] **Step 6: Playwright で確かめる。** 予定変更を開く → カードが枠の直下・ほかの枠は動かない → Esc で閉じてフォーカスが「予定変更」へ戻る。24:00 に近い枠（23:00〜23:45）でカードが枠の直上、右の列の端の列の枠でカードの右端が時間軸の右端（受入 7。どちらも、カードの矩形が `.tl-scroll` と `.cal-body` の矩形に収まる）。横スクロールしてもカードが枠に付いて動く。「0900」と打って Tab で長さへ移り、`page.evaluate` で `render()` に当たる操作（ファイルの更新日時を変えた読み直し）をしても値が残る（見直し 2）。日付の「→」でカードが閉じる。
- [ ] **Step 7: docs を直す。** `docs/development/ui-today-todo.md` の「予定変更」「実績修正」の段落（158 行目付近）に、日表示は浮かぶカード（`tlCardHtml`・`S.cardDraft`・`S.cardFrom`・`closeCard`・`placeTlCard`・`cardPlace` の置き場の規則・閉じ方）、週表示は行の中のその場入力のまま、を書く。`design-decisions.md` に 1 項目: 「日表示の入力欄は、枠の直下に重ねる浮かぶカードにした（時間軸の比例を崩さない）。見送った案: 枠の下に押し広げる（下の枠がずれる）・右の列のパネル（枠から目が離れる）」。
- [ ] **Step 8: コミット。** 件名: `feat: 日表示の予定変更・実績修正・会議の設定を、枠の直下の浮かぶカードにする`。

---

### Task 6: 右の列の作り替え（「この日の予定」の列の撤去・作業中の欄・候補の文言・空の日の案内）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/todo.js`（`row` 166 行目の `data-tdrag`、`regdRow` 197〜206 行目、`todoParts` 293 行目の `tlist` と 299 行目、`renderSideFull` 302〜324 行目、1〜9 行目の冒頭の説明。「この日の予定」を指す説明は、週表示の「選んだ日の予定」の行の説明に直す）
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`renderCalendar` の日表示に空の日の案内、`renderSchedule` 305〜311 行目と JSDoc 277 行目、`switchAskHtml` の説明 264 行目）
- 直す: `plugins/project-lens/src/ui/app.js`（`showRunningRow` 977〜981、`dragstart` 1352〜1353、`clearTdDrop` 1423、`dragover` 1425〜1429、`drop` 1466、`dragend` 1509）
- 直す: `plugins/project-lens/src/ui/theme.css`（486 行目 `.tdtoday.drop`、565〜570 行目の `.sday` の規則、660 行目の `scroll-margin` に日表示の枠を足す）
- テスト: `tests/views.test.js`・`tests/app-source.test.js`（下の Step 2 の規則で書き換える）

**インターフェース:**
- Consumes: `runPaneHtml(data, item, ctx)`・`runBtnsHtml(data, now)`・`runText`（`todo.js`）、`runningInfo`、タスク 3 の `data-runblk`。
- Produces:
  - `renderSideFull` の出力: `<div class="side full dayright">${催促の帯}${runSideHtml(data, ctx)}<section class="panel prio tdweek" aria-labelledby="h-rk"><h2 id="h-rk">この週のタスク候補</h2>${候補}<p class="note" style="margin:10px 0 0">${注記}</p></section></div>`。`.dcols`・`.tdtoday`・`id="h-td"`・`data-tddrop` は無い。
  - `runSideHtml(data, ctx)`（新規、`todo.js`、export しない）: `ctx.day === ctx.today` で `runningInfo(data, ctx.now)` があるときだけ、`<section class="panel runside" aria-label="作業中"><h2>作業中</h2><div class="td-main"><span class="kindtag task|mtg">…</span><span class="td-title">件名</span><span class="pill runpill">${runText(...)}</span>${runBtnsHtml(data, ctx.now)}</div>${runPaneHtml(data, item, ctx)}</section>`。`item` は `data.running` から引いたタスクか会議。閉じたプロジェクトのタスクの作業中も出す（「終了」は `canFinish` が偽で押せず、チェックは `runPaneHtml` が押せなくする）。
  - 注記の文: `候補の行を時間軸へドラッグすると、落とした時刻に予定の枠を置けます(15分刻み・長さ1時間)。もう 1 枠は、登録済みの組の「もう 1 枠入れる」か、候補のドラッグで置けます。配置済みの枠もドラッグで移動できます。`。登録済みの組の見出しは `この日に登録済み（N 件）`、`regdRow` の ✓ の `title`・`aria-label` は `この日に登録済み`。
  - 候補の行と登録済みの行の `data-tdrag` を消す（`data-dragtask` は残す）。app.js の `dragstart` の `[data-tdrag]` の分岐（1352〜1353 行目）、`drag.today`、`clearTdDrop` と、`dragover`・`drop`・`dragend` のその呼び出しを消す。候補は `data-dragtask` の分岐で `{ kind: "task" }` になり、時間軸のどこ（重なる列の上も）へ落としても、いまの `planDrop` で 60 分の枠になる。
  - 空の日の案内: 日表示で枠（会議・タスク）が 1 つも無いとき、`.cal` の前に `<p class="note tl-empty">この日に予定はありません。候補から「${date === ctx.now.date ? "今日" : "この日"}へ」を押すか、時間軸へドラッグします。</p>`。
  - `showRunningRow`: 日表示（`S.sview === "day"`）は `view.querySelector(".cal-body [data-runblk]")?.scrollIntoView({ block: "nearest", inline: "nearest" })`。週表示は、いまの行の処理のまま。
  - CSS: `.sday .dgrid{display:grid;grid-template-columns:minmax(0,1fr) clamp(260px,22vw,340px);gap:16px;align-items:start}`。`.sday .dcols`（566 行目）と 900px の中の `.sday .dcols{…}`、`.sday .stop>.runask{width:…}`（568 行目）と 900px の中の `.sday .stop>.runask{width:auto}` を消す（切り替えの確認は `.stop` の幅＝時間軸の幅）。`.sday .stop{width:calc(100% - clamp(260px,22vw,340px) - 16px)}` は、そのまま時間軸の幅になる。900px 以下の `.sday .dgrid{grid-template-columns:minmax(0,1fr)}` と `.sday .dayright{position:static;…}` は残す。`#view .sday .cal-body .blk` に 660 行目と同じ `scroll-margin-top`・`scroll-margin-bottom` を足す。`.runside` は既存の変数だけ（`.runpane` と同じ `--accent-soft`・`--line`）。

- [ ] **Step 1: 失敗するテストを書く。**
  - `views.test.js`: `受入 1: 日表示の右の列は、催促 → 作業中（今日・作業中のときだけ）→ 候補。「この日の予定」の見出し・.dcols・.tdtoday・data-tddrop が無い`。
  - `受入 9: 作業中の欄（タスク）は、チェックリスト・状態の select（4 つ）・「取り消す」・「終了」。会議は「取り消す」「終了」だけ。今日でない日・作業中でないときは無い`。`受入 9: 2 日以上前に始めた作業中・閉じたプロジェクトのタスクは「終了」が disabled で title に理由`。`受入 9・11: pendingWait・pendingDone の確認は欄の中に出る。Done のタスクの作業中も「終了」を押せる`。
  - `受入 12: 候補の列に「この日の予定」の語が無く、注記と「この日に登録済み（N 件）」が新しい文。data-tdrag が無く、data-dragtask は残る`。
  - `受入 13: 枠も会議も無い日は .tl-empty の案内（今日は「今日へ」、ほかの日は「この日へ」）。枠がある日は無い`。
  - `受入 16: 週表示の右の列（renderWeekSide）と「選んだ日の予定」は変わらない`（タスク 2 の `snap.mjs` の照合で確かめ、テストは足さない）。
  - `app-source.test.js`: `受入 12: data-tddrop・clearTdDrop・data-tdrag・drag.today が app.js に無い`、`受入 10: 開始の直後、日表示は作業中の枠（data-runblk）へ scrollIntoView（block・inline とも nearest）、週表示は行へ`（1813 行目のテストの書き換え）、`受入 1・17: .sday .dgrid の 2 列（minmax(0,1fr) と clamp(260px,22vw,340px)）、900px 以下で 1 列。.sday .dcols と .sday .stop>.runask の幅の規則が無い`（1566・1581 行目のテストの書き換え）。
- [ ] **Step 2: 消す側のテストを処理する。** `grep -n "tdTodayCol\|tdTodayRow\|id=\\\\\"h-td\|h-td\|data-tddrop\|tdtoday\|dcols\|data-tdrag\|clearTdDrop\|この日の予定の行からも\|この日の予定に登録済み" tests/` の各テストを、(a) 「この日の予定」の列だけを調べるもの（見出し・ドロップ先・列の並び）は、上の新しいテストへ置き換えて消す、(b) 行の振る舞い（札・予定変更・実績修正・未来の日・作業中の行）を `renderSideFull` 経由で調べるものは、呼び出しを `dayPlanHtml(d, TODAY, day, { …, weekView: true })` に変えて assert を残す（週表示の「選んだ日の予定」が同じ行を使い続けるため）、(c) 候補の列の assert は、文言だけを新しい文に直して残す、のどれかにする。`tdTodayCol`・`tdTodayRow` が使われなくなれば消す。週表示だけのテストには触れない。消したテストと (b) にしたテストの題名を、報告に並べる。
- [ ] **Step 3:** `node --test` で Step 1 が落ちることを確かめる。
- [ ] **Step 4: 実装する。** 上の「Produces」のとおり。`todoParts` の `tlist` を消し、`dayPlanHtml` は週表示のためにそのまま残す。`regdRow` の説明（197 行目）を直す。消すたびに `grep -rn "data-tddrop\|clearTdDrop\|data-tdrag\|tdtoday\|dcols\|h-td" plugins/project-lens/src/` が 0 件。`grep -rn "この日の予定" plugins/project-lens/src/` が 0 件（週表示の行の説明は「選んだ日の予定」に直す）。
- [ ] **Step 5:** `npm run build` のあと `npm test` が通る。タスク 2 の `snap.mjs` の週表示の出力が同じ。
- [ ] **Step 6: Playwright で確かめる。** 幅 1500px で、時間軸が右の列を除いた幅いっぱい（`.tl-scroll` の右端 + 16px ≒ `.dayright` の左端）。候補の「今日へ」→ 行の下に欄 → 保存で枠が増える。「開始」→ 右の列の上に作業中の欄が出て、時間軸が作業中の枠までスクロールする。欄で Waiting → 待ち先の確認、Done → チェックの確認（欄の中）。別の日へ送ると欄が消える。幅 880px で右の列が下へ積まれる。
- [ ] **Step 7: docs を直す。** `docs/development/ui-today-todo.md`: 見出し 1・5・84 行目の「この日の予定」を外し（例「スケジュールの日表示」「スケジュール画面の右の列（催促・作業中・この週のタスク候補）」）、88・91〜96 行目（右の領域の並び・行の説明）を新しい並びと `runSideHtml` に、133〜139 行目（登録済み・`dayLabel`）を「この日に登録済み」に、170〜180 行目（今日へ・ドラッグ＆ドロップ。`data-tdrag`・`data-tddrop`）を新しい落とし方に、219〜222 行目（作業中の置き場・切り替えの確認の幅）を直す。日表示での `data-focus`・`mtgFocus`・`S.highlight`・`focusBlock` の説明を消し、週表示の説明は残す。`docs/development.md` 10 行目の目次、`docs/development/calculation.md` 28 行目、`docs/development/ui-files.md` 60 行目、`docs/development/design-decisions.md` の 71・73・141・184・189・194 行目（いまの規則として「この日の予定」を説明している所）を直す。`design-decisions.md` に 1 項目: 「日表示は『この日の予定』の列をなくし、時間軸と 1 つにした。作業中の欄は右の列の上。見送った案: 列を残して時間軸だけ広げる（同じ操作が 2 か所）・作業中の欄を枠の下に出す（枠の高さが変わる）」。`grep -rn "この日の予定\|data-tddrop\|clearTdDrop\|data-tdrag\|tdtoday\|dcols" docs/development.md docs/development/` が 0 件（廃止の説明を除く）。
- [ ] **Step 8: コミット。** 件名: `feat: 日表示の「この日の予定」の列をなくし、右の列を催促・作業中・候補にする`。

---

### Task 7: 参加しない会議の枠（日表示）

**ファイル:**
- 直す: `plugins/project-lens/src/ui/views/schedule.js`（`meetingBlocks` 51 行目の絞り込み、`meetingBlock` の参加しない会議の中身、`renderCalendar` 234 行目の `ctx`）
- テスト: `tests/views.test.js`、`tests/app-source.test.js`

**インターフェース:**
- Consumes: `opts.side.mtgSkipped`（`app.js` の `S.mtgSkipped`。`data-mtgskip` の処理 820〜823 行目で足し、`moveSdate` 872 行目・`reloadFile` 496 行目で空にする。変えない）、タスク 2 の `dayActions`（`unskip`）、タスク 4 の列分け。
- Produces: 日表示の `ctx.mtgSkipped = opts.side?.mtgSkipped ?? null`。`meetingBlocks` の絞り込みを、日表示では `ctx.showSkipped || !m.skip || ctx.mtgSkipped?.has(m.id)` にする（週表示はいまのまま）。参加しない会議の枠は `blk mtg skip`（取り消し線・薄い色。いまの CSS）で、中身は件名・時刻と「参加に戻す」（`data-mtgunskip`）だけ。列の数に入る（`laneLayout` の items に入る）。日表示では幅 46% の規則を列の `style` が上書きする。

- [ ] **Step 1: 失敗するテストを書く。**
  - `views.test.js`: `受入 14: 設定が切でも、mtgSkipped の会議は取り消し線の枠で残り、「参加に戻す」だけを持つ（見直し 4）`、`受入 14: 設定が入なら、参加しない会議の枠がいつも出て「参加に戻す」を持つ`、`受入 4・見直し 4: 参加しない会議の枠も列に入る（同じ時刻のタスクの枠と 2 列）`、`受入 14: mtgSkipped が空なら、設定が切の参加しない会議は出ない`。
  - `app-source.test.js`: `見直し 4: 日付を送る（moveSdate）・読み直す（reloadFile）と S.mtgSkipped を空にする`（いまのコードを固定するテスト）。
- [ ] **Step 2:** 落ちることを確かめる。
- [ ] **Step 3: 実装する。**
- [ ] **Step 4:** `npm run build` のあと `npm test` が通る。週表示の出力が同じ（`snap.mjs`）。
- [ ] **Step 5: Playwright:** 設定が切で「参加しない」→ 枠が薄く残る → 「参加に戻す」→ ふつうの枠。もう一度「参加しない」→ 日付を「→」「←」で戻ると消える。
- [ ] **Step 6: `docs/development/ui-today-todo.md` の「会議と稼働」（256 行目付近）に、日表示の参加しない会議の枠（押した直後は残る・「参加に戻す」・列に入る）を書く。**
- [ ] **Step 7: コミット。** 件名: `feat: 日表示で、参加しないにした会議を薄い枠で残し、参加に戻せるようにする`。

---

### Task 8: 見た目の仕上げと、実ブラウザの測定

**ファイル:**
- 直す: `plugins/project-lens/src/ui/theme.css`（測定で崩れた所だけ。日表示の接頭辞の中）
- テスト: `tests/app-source.test.js`
- 測定のスクリプト: scratchpad の `daytl-measure.mjs`（コミットしない）

**インターフェース:**
- Consumes: タスク 3〜7 の画面。
- Produces: 測定の結果（`docs/development/ui-today-todo.md` の「確認したこと」に書く）と、CSS の手直し。

- [ ] **Step 1: CSS の照合のテストを書く（`app-source.test.js`）。**
  - `受入 16: tl- の class を含む規則は、すべて .sday か #view .sday で始まる`（`theme.css` を `\r?\n` で行に切り、`tl-` を含む規則のセレクタを調べる）。
  - `受入 18: ライト・ダーク（OS）・ダーク（指定）の 3 つの変数の塊で、変数の名前の集合が同じ`（4〜13・14〜21・22〜 行目の塊。既存のテストがあれば、それが通ることを確かめるだけ）。
  - `受入 16: main からの theme.css の差分に、.week・.cal.wk・.wkplan を含む行が無い`（`git diff main -- plugins/project-lens/src/ui/theme.css` を `execSync` で読む。CRLF を許す）。
- [ ] **Step 2: 測定のスクリプトを作る。** 技術の行の方法で開き、scratchpad の `demo/` の写しの 2026-12-09 に、次の枠を足す: 10:00–11:00 に別のタスクの予定の枠 4 つ（会議 1 つと合わせて 5 列）、15:00–15:15 と 15:30–16:00 の予定の枠（15 分・30 分）、23:00–23:45 の予定の枠（下端のカード）。`?today=2026-12-09&time=13:30` で、日表示を、幅 1500×900・1000×900・880×900 で開く。
- [ ] **Step 3: 測る（結果を数で残す）。**
  - 受入 3: 30 分の枠（描いた高さ 42px）で、`.tl-row` の下端 ≤ `.tl-btns` の上端、各 `.tlb` の高さ 20、下端 < `.rz` の上端。15 分の枠で `.tlb` の高さ 20、件名と同じ行（`top` の差 ≤ 1）、ボタンが枠の矩形の中。60px 以上の枠で 24。どの枠でもボタンの数が `dayActions` の数と同じで、`scrollWidth <= clientWidth`（はみ出していない）。
  - 受入 4・5: 1000px で 5 列の日の `.tl-scroll` が `scrollWidth > clientWidth`、`document.documentElement.scrollWidth <= innerWidth`（ページは横に動かない）、`.tl-scroll` の `scrollHeight <= clientHeight + 1`（縦の内側スクロールなし）、`.tl-rail` の `left` が横スクロールの前後で同じ。1 列の幅（`getBoundingClientRect().width`）≥ 216。全ボタンの中心の `elementFromPoint` が、そのボタン自身（画面の外の列は、先に `.tl-scroll` を横に動かしてから）。重なりの無い日は `scrollWidth <= clientWidth`。
  - 受入 5: 横へ 200px スクロール → 「開始」→「終了」→ 枠のドラッグのあとも `scrollLeft` が 200。
  - 受入 6・7: カードを開いた前後で、ほかの枠の矩形が同じ。23:00 の枠のカードが枠の直上で、カードの矩形が `.cal-body` と `.tl-scroll` の矩形の中。右端の列の枠のカードの右端 = `.tl-scroll` の右端。
  - 受入 13: 開いたとき、いまの線（`.nowline`）が画面の中（固定の段の下端より下・画面の下端より上）。線の幅 = `.cal-body` の幅。
  - 受入 17: 880px で `.dayright` の上端 > `.tl-scroll` の下端、`.tl-scroll` の幅 ≒ パネルの内側の幅。
  - 受入 18: `document.documentElement.dataset.theme = "dark"` で、枠・カード・ボタンの文字の色と背景の色のコントラスト比（WCAG の式）を、予定・未確認・実績・会議・Done の枠と、カードで出す。4.5 未満があれば、既存の変数の組み合わせで直す。
  - 受入 19: 時間軸の最初のボタンから Tab を押し、フォーカスの順が時刻順・同じ時刻は左の列から。Enter と Space で「予定変更」が開く。ボタンの上から `mouse.down`→`move`→`up` で枠が動かない。
  - `demo-many/` で、日表示の描き直し（「開始」→「取り消す」）の時間を `performance.now()` で測り、数を報告に書く（判定はしない。SPEC のリスク）。
- [ ] **Step 4: 崩れた所を CSS で直す**（日表示の接頭辞の中だけ）。直したら Step 1 のテストと `npm test` を通し、Step 3 を測り直す。数で収まらないもの（例: 220px の列に会議のボタン 4 つが入らない）は直さずに、末尾の「計画の前提と SPEC への疑問」の該当の番号に結果を書き足して、利用者に聞く。
- [ ] **Step 5: `docs/development/ui-today-todo.md` の「確認したこと」に、測った条件（Chromium・Playwright、幅・`?today=2026-12-09&time=13:30`・`demo/` に足した枠）と数を書く。測っていないもの（タッチ操作・実機の IME・`demo-many/` の体感）は「未確認」。**
- [ ] **Step 6: コミット。** 件名: `fix: 日表示の枠・カード・ボタンの見た目を実測に合わせて直す`（CSS を直さなかったときは、テストと docs だけなので `docs: 日表示の実測の結果とテストを足す`）。

---

### Task 9: 仕上げ（docs の照合・利用ガイド・画像・SPEC・計画を閉じる）

**ファイル:**
- 直す: `docs/development.md`・`docs/development/*.md`（残り）、`docs/guide.md`（23・181〜193・388・391・411・412 行目付近）、`docs/images/screens.svg`（日表示の右の列の「この日の予定」の部分）、`docs/spec/day-timeline.md`（実装に合わせる）、`docs/README.md`（台帳）
- 移す: `docs/plans/day-timeline.md` → `docs/plans/archive/day-timeline.md`

- [ ] **Step 1: 旧名の掃除。** 次の語で `grep -rn "<語>" docs/development.md docs/development/ docs/guide.md README.md plugins/project-lens/src/` が 0 件（「廃止した」と説明する箇所を除く。`docs/spec/` のほかの SPEC と `docs/plans/archive/` は書き換えない）: `この日の予定`・`bbtn`・`bbtns`・`bbtnShift`・`BTN_ROW_MIN`・`BBTN_STEP`・`▶ ■ ✕`・`data-tddrop`・`clearTdDrop`・`data-tdrag`・`tdtoday`・`dcols`・`h-td`・`この日の予定に登録済み`。残すもの（週表示が使う）: `data-focus`・`mtgFocus`・`S.highlight`・`focusBlock`。この 4 つの説明が、日表示での使い方を言っていないことを読んで確かめる（受入 20）。
- [ ] **Step 2: 照合。** `docs/development.md` と `docs/development/` のバッククォートの識別子のうち、このブランチで足したもの（`dayActions`・`laneLayout`・`laneStyle`・`drawnSpan`・`blkSize`・`cardPlace`・`tlCardHtml`・`runSideHtml`・`closeCard`・`placeTlCard`・`readCardDraft`・`cardKey`・`S.cardDraft`・`S.cardFrom`・`data-blk`・`data-drag`・`data-runblk`・`.tlb`・`.tl-scroll`・`.tlcard`・`.runside`・`--lanes`）が、`grep -rn` でコードに実在する。
- [ ] **Step 3: 利用ガイド（`docs/guide.md`）を直す。** 日表示は、時間軸の枠の中に「開始」「終了」「取り消す」「予定変更」「実績修正」（会議は「参加しない」「会議の設定」）があり、予定変更・実績修正は枠の下に開くカードで直す。作業中は右の列の上の「作業中」の欄で、チェックリストと状態を変える。重なる枠は横に並び、多い日は時間軸を横にスクロールする。候補は「今日へ」か、時間軸へドラッグ。画像（`morning-1-priority.png`・`morning-3-started.png` など）の `alt` が「この日の予定」の列を説明していれば、文だけ直す（PNG は撮り直さない。古くなる画像の名前を、報告に並べる: `grep -n "png" docs/guide.md` のうち日表示のもの）。
- [ ] **Step 4: `docs/images/screens.svg` の日表示の右の列を直す。** 「この日の予定（その日のタスクと会議の行…）」の箱を消し、時間軸の箱を広げて「枠の中にボタン」と書き、右の列を「催促・作業中・この週のタスク候補」にする（文字と箱の位置だけ。新しい色を使わない）。
- [ ] **Step 5: SPEC（`docs/spec/day-timeline.md`）を、実装した動作に合わせる。** 末尾の「計画の前提と SPEC への疑問」で利用者が決めたことと、タスク 8 の実測の数（30 分の枠の描いた高さ 42px など）を、本文（流れ・受入条件・リスクの「測っていない」）に反映する。関係する SPEC（`forms-inline.md`・`start-stop.md`・`done-lock.md`・`input-forms.md`）の冒頭の改訂の 1 行は、コミット済みであることを確かめる（足さない）。
- [ ] **Step 6: ADR を足すか決める。** 「この日の予定」の列の撤去は、`design-decisions.md` の項目（タスク 4〜6 で足した）で足りるので、ADR は足さない（置き換える ADR も無い）。違う判断をするなら、理由を報告に 1 行で書く。
- [ ] **Step 7: 実ブラウザの確認のまとめ。** タスク 3〜8 の Playwright の結果を、次の一覧で見直し、やっていないものを「未確認」として `docs/development/ui-today-todo.md` に残す: 重なる枠（5 列・1000px の横スクロール・レールの固定・横の位置の保持）／短い枠（15 分・30 分のボタンとつまみ）／浮かぶカードの位置（下端・右端・横スクロール中）／ボタンの当たり（`elementFromPoint`）／ダーク（指定）の配色／900px 以下の積み方／Tab と Enter・Space／IME（実機）／タッチ操作。
- [ ] **Step 8:** `npm test`・`npm run build`（差分なし）。`git diff --stat main -- plugins/project-lens/src/core/schema.js plugins/project-lens/data/sample.json` が空（受入 18）。`git status` が `demo/`・`demo-many/`・`scripts/make-demo.mjs`（未追跡）だけ。
- [ ] **Step 9: 計画を閉じる。** この計画の先頭の行を `状態: 完了` にし、`git mv docs/plans/day-timeline.md docs/plans/archive/day-timeline.md`。台帳（`docs/README.md`）の「実装計画」の表を消し、`進行中の計画はない。完了した計画は `plans/archive/` にある（台帳には載せない）。` に戻す。
- [ ] **Step 10: コミット**（docs の編集とは別のシェルコマンドで）。件名: `docs: 日表示の統合の開発者向け文書・利用ガイド・図・SPEC・台帳を実装に合わせる`。PR を作るときは、本文に「`docs/development/` の直したファイル名と節の名前」を書く。

---

## 計画の前提と SPEC への疑問

1. 開いたときのスクロール（解決済み）: 利用者が「いまのコードのまま 08:00」と決めた。SPEC の文言は直し済み。計画は `scrollToMorning` を変えない。受入 13 は「08:00 から表示される」で確かめる。
2. 枠の高さ: SPEC は「30 分は 44px、15 分は 22px」とするが、描く高さは 2px 短い（`plugins/project-lens/src/ui/views/schedule.js:31` の `ht` が `calc(…% - 2px)`）。30 分は 42px、15 分は 20px で、タスクの枠は上下に 1px の線がある（`theme.css:120`）。計画は、30 分の枠の件名の行を 12px にし（タスク 3）、15 分の枠は上下の線と余白を 0 にして、20px のボタンを入れる。
3. 15 分の枠の `.rz`（解決済み）: 利用者が「15 分以下の枠は、つまみを出さない」と決めた。描く高さが 20px 以下の枠には `.rz` を付けない（サイズは「予定変更」のカードで直す。移動のドラッグは残す）。受入 3 の「`.rz` と重ならない」は、30 分以上の枠で確かめる。15 分の枠は、`.rz` が無いこと・ボタンが当たること（`elementFromPoint`）を確かめる。
4. 15 分より短い枠（解決済み）: 利用者が「最低の高さを 14px から 20px に上げる」と決めた。枠の最低の高さは 20px（SPEC 流れ「枠」）。列分けの判定も、描いた区間（20px を含む）で行う。10 分の実績の枠も 20px で描かれ、ボタンが入る（つまみは出ない）。
5. 220px の列の会議のボタン: 始まった実績の無い会議は「開始」「実績修正」「参加しない」「会議の設定」の 4 つで、11px の文字では約 230px と見積もり、220px の列（左右の余白を除いて約 204px）に入らないおそれがある（SPEC のリスクの「実測していない」）。タスク 8 で測る。（タスク 8 で測った: 216px の枠に、会議のボタン 4 個（ボタンの行の幅 199px）も、作業中の会議の 5 個も、枠の中に収まる。件名が 0px になる点は、押せる件名（タスク）に最小 3em を足し、SPEC の縮め方に例外として書いた。会議の件名は 0px まで縮む）
6. 「いま」の札: SPEC は「いまの時刻の線（赤い線と『いま』の札）」とするが、いまの線（`schedule.js:229` の `nowLineHtml`）には札が無く、「いま」は今の時刻を含む枠の時刻の前の文字（`schedule.js:41-44` の `nowMark`）。計画は、いまのまま（線は全幅、札は枠の中）にする。
7. 週と日の両方を回すテスト: `tests/views.test.js` の 2083・2172・4354・4374・4439 行目のテストは、週と日を同じ assert で回す。日表示の左右 50% と `data-focus` は SPEC で変わるので、受入 16 の「週表示のテストが、無変更で通る」を、「週の assert を 1 字も変えない」と読み、日の assert だけを移す（タスク 3・4）。
8. 閉じたプロジェクトのタスクの作業中: いまは「この日の予定」に行が無いので、作業中の欄も出ない（`tests/views.test.js:4263`）。受入 9 の「『終了』を押せない条件（閉じたプロジェクト）は、変更前と同じ」に合わせ、計画は右の列の作業中の欄を出して「終了」を押せなくし、「取り消す」を押せるようにする（タスク 6）。欄を出さないほうがよければ、条件に `!isTaskInactive` を足す。（利用者が、計画どおり「欄を出し、『終了』は押せず、『取り消す』だけ押せる」と決めた。SPEC の受入 9 に書き足し済み）
9. 台帳: 依頼は台帳の行を最後のタスクで足すとしたが、コミット前のフックが、`docs/plans/` にあって台帳に無い計画を断るので、タスク 1 の最初に足し、タスク 9 で元の文に戻す。
