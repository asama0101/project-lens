状態: 進行中

# ガント・リストの折りたたみ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ガント・リストの (大項目 ▸ 中項目) の見出し行を開閉でき、畳んだガントの行に期間のまとめバーを出し、配下がすべて Done・Cancelled の見出しは読み込み時に畳む。

**Architecture:** 開閉の状態は `S.folded`（畳んだ見出しのキーの `Set`。メモリのみ）。純関数（キー・既定・まとめ・追加で開くキー）は `core/groups.js`。描画は `renderGantt`・`renderList` が `opts.folded` を受け取り、畳んだ見出しのタスク行を出さずに、見出し行へ件数・バー（ガント）・期間の文字（リスト）を出す。切り替えと初期化は `app.js`。

**Tech Stack:** 素の JavaScript（ES モジュール）、`node --test`。ビルドは `npm run build`（`assets/project-lens.html` を作り直す）。

**Spec:** `docs/spec/gantt-collapse.md`

## Global Constraints

- Windows 専用・Node.js 24 以上。`plugins/project-lens/src/` を変えたら `npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` をコミットする（古いと `npm test` が失敗する）。
- 状態の綴りは `Cancelled`（`isClosed` = `Done` か `Cancelled`）。
- 新しい CSS は `theme.css` の末尾の節にまとめ、すべて `#view` の中に限る。
- 開閉の状態は保存しない（`localStorage`・共有ファイルとも）。
- 触るのは必要な箇所だけ。既存コードの整理・改名はしない。
- `docs/development/` の更新は、同じ作業の中で行う（完了タスク参照）。PR の本文に、直したファイル名と節の名前を書く。

## Review Focus

- 全タスクが Done の見出しだけの画面を開く: 全部畳まれ、バー・件数が出る（0 件の「（なし）」は畳まれない）。
- 開いている見出しの最後の未完了タスクを Done にする: 見出しが畳まれず、行が消えない。
- 畳んだ見出しの「＋」（ガントは入力欄、リストは即追加）・スケジュール画面などからの追加: 足したタスクの見出しが開いて見える。
- 絞り込み中（検索・状態）: 畳んだ見出しの該当行が出て、ボタン・件数・バーは出ない。絞り込みを外すと畳んだ状態に戻る。
- 「プロジェクトなし」のタスク（`projectId` が null）の見出し: 開閉でき、キーが衝突しない。

---

### Task 1: 開閉の純関数（`core/groups.js`）

**Files:**
- Modify: `plugins/project-lens/src/core/groups.js`（末尾に追加。先頭に `import { isClosed } from "./schema.js";`）
- Test: `tests/groups.test.js`

**Interfaces:**
- Produces:
  - `foldKey(projectId: string | null, group: string, subgroup: string): string` — `` `${projectId ?? ""}\u0000${group}\u0000${subgroup}` ``。
  - `initialFolded(tasks: Task[]): Set<string>` — `foldKey(t.projectId, t.group ?? "", t.subgroup ?? "")` ごとに束ね、配下が 1 件以上ですべて `isClosed` のキーだけの `Set`（0 件の見出しは含まない）。
  - `foldSummary(tasks: Task[], spanOf: (t: Task) => { start: string, end: string } | undefined, isLate: (t: Task) => boolean): { count: number, done: number, start: string | null, end: string | null, late: boolean }` — `count` は `tasks.length`、`done` は `status === "Done"` の件数、`start` は `spanOf` の最小の `start`、`end` は最大の `end`（`spanOf` が `undefined` のタスクは数えない。1 件もなければ `null`）、`late` は `isLate` が 1 件でも真。日付は `YYYY-MM-DD` の文字列比較。
  - `addedFoldKeys(before: Task[], after: Task[]): string[]` — `after` にあって `before` に ID がないタスクの `foldKey`（重複なし）。

- [ ] **Step 1: 失敗するテストを書く（`tests/groups.test.js`）** — 名前と主な検証:
  - `foldKey: プロジェクトなし（null と ""）は同じキー、大項目・中項目が違えば別のキー`
  - `initialFolded: 配下がすべて Done・Cancelled の見出しだけ畳む`（`A▸a` = Done+Cancelled → 含む、`A▸b` = Done+To Do → 含まない、`projectId: null` の全 Done → 含む）
  - `initialFolded: 0 件のとき空の Set`
  - `foldSummary: 件数・Done の件数・最も早い開始と最も遅い終了・遅れ`（Done 1・Cancelled 1・To Do 1 の 3 件 → `count: 3, done: 1`。`isLate` が 1 件だけ真 → `late: true`。`spanOf` が `undefined` のタスクは `start`・`end` に影響しない）
  - `addedFoldKeys: 新しい ID のタスクのキーだけ、重複なし`
- [ ] **Step 2: 実行して失敗を確認** — Run: `node --test tests/groups.test.js` — Expected: 新しいテストが「is not a function」などで FAIL。
- [ ] **Step 3: 上の 4 関数を `core/groups.js` に実装する**（`schema.js` の循環 import がないことを、次のステップのテストで確かめる）。
- [ ] **Step 4: 実行して成功を確認** — Run: `node --test tests/groups.test.js` — Expected: 全部 PASS。
- [ ] **Step 5: Commit** — `git add tests/groups.test.js plugins/project-lens/src/core/groups.js && git commit -m "feat: 見出しの開閉の純関数（キー・既定・まとめ・追加で開くキー）を足す"`

---

### Task 2: ガントの畳んだ見出し（`ui/views/gantt.js` ・ `theme.css`）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/gantt.js`（`renderGantt` の `opts` に `folded`。`heading`・`rows`・`secLocked` の部分）
- Modify: `plugins/project-lens/src/ui/views/project.js`（`renderProjects` の `renderGantt` 呼び出しに `folded: opts.folded` を足す。145 行目付近）
- Modify: `plugins/project-lens/src/ui/theme.css`（末尾の節に追記）
- Test: `tests/views.test.js`

**Interfaces:**
- Consumes: Task 1 の `foldKey`・`foldSummary`。
- Produces: `renderGantt(data, ids, today, opts)` が `opts.folded?: Set<string>`（畳んだ見出しの `foldKey`）を読む。描画の約束（Task 4 と画面の確認が依存する）:
  - 絞り込み中（`opts.filtering`）でなく、完了したプロジェクト・プロジェクトなしを含め、すべての見出し行の `.g-label` の先頭に、開閉ボタン `<button class="secfold" data-secfold="<プロジェクト ID>" data-ag="<大項目>" data-asg="<中項目>" aria-expanded="true|false" aria-label="<見出し名> を畳む|開く">▾|▸</button>` を出す（押す先の ID は `esc(p.id)`。プロジェクトなしは空文字）。
  - 畳んだ見出し（`folded.has(foldKey(p.id, sec.group, sec.subgroup))` かつ絞り込み中でない）: 配下のタスク行を出さない。見出しの `.g-label` に `<span class="g-fold-n muted">N 件（Done M）</span>`、`.g-lane` に `<i class="gbar gsum gfold[ is-late]" style="left:x(start);width:…%;min-width:4px" title="M/D〜M/D"><u style="width:<Done の割合>%"></u></i>` を出す（`data-gp`・つまみは付けない）。幅は `((diffDays(end, start) + 1) / total) * 100`（`gsum` と同じ）。Done の割合は `Math.round(done / count * 100)`（`count` は配下の全タスク）。`late` なら `is-late`。バーの範囲は `foldSummary(sec.tasks, (t) => t.row, (t) => lateInfoOf(data, t, today).overdue > 0)`（`sec.tasks` の要素は `{...task, row}`）。
  - 畳んだ見出しの `.g-label` には `data-mvgrp`・`data-mvg`・`data-mvsg` を付けない（タスクのドラッグの落とし先にしない）。
  - 畳んだ見出しが 1 つでもあるプロジェクトでは、見出しの「⠿」（`secHandleHtml`）を出さない（`secLocked` に足す。`secs` の宣言を `secLocked` の前へ移す）。
  - 絞り込み中は、ボタン・件数・バーを出さず、畳みを無視してタスク行をすべて出す（既存の絞り込みの出し方のまま）。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`。既存の `gantt(d, ids, extra)` 補助関数を使う）** — 名前と主な検証:
  - `renderGantt: 畳んだ見出しは、タスク行を出さず、N 件（Done M）と、gsum 形のバーを出す` — 全 Done のグループを `folded` に渡す。`data-gt` にそのタスクの ID がない／`N 件（Done M）` がある／`gbar gsum gfold` があり、`left`・`width` が、同じ範囲のタスク 1 件のプロジェクト全体バー（`gsum`）と同じ計算（`x()` と `diffDays`）になる／`data-gp` がない。
  - `renderGantt: 期限超過のタスクを含む畳んだ見出しのバーに is-late が付く`。
  - `renderGantt: 畳んでいない見出しにも、aria-expanded="true" の開閉ボタンが出る`／`畳んだ見出しは aria-expanded="false"`。
  - `renderGantt: 畳んだ見出しに data-mvgrp を付けない。畳んだ見出しのあるプロジェクトでは data-mvsec（⠿）が 1 つもない`。
  - `renderGantt: 絞り込み中は、畳みを無視して該当行を出し、data-secfold・g-fold-n・gfold を出さない`（`filtering: true, q: "…"`）。
  - `renderGantt: プロジェクトなしの見出しも畳める`（`ids` に `null`。`data-secfold=""`）。
  - `renderGantt: 配下 0 件の「（なし）」の見出しは、folded に入っていなければ、開いている` ※ 既存の挙動を変えないことの確認。
- [ ] **Step 2: 実行して失敗を確認** — Run: `node --test tests/views.test.js` — Expected: 新しいテストが FAIL（既存のテストは PASS のまま）。
- [ ] **Step 3: `renderGantt` を直す。** `heading(sec, kind)` が、畳んだかどうか（`isFolded(sec)` = `!opts.filtering && folded.has(foldKey(p.id, sec.group, sec.subgroup))`）で、ボタン・件数・バー・`data-mv*` の有無を決める。`rows` の組み立て（`${heading(sec, kinds[i])}${body}`）は、畳んだ見出しで `body` を空にする。`secLocked` に `secs.some(isFolded)` を足す。ボタンは、`none`（プロジェクトなし）・完了したプロジェクトでも出す（読み取り専用でも見える）。
- [ ] **Step 4: `renderProjects` から `folded` を渡す**（`project.js` の `renderGantt(…, { …, folded: opts.folded })`）。
- [ ] **Step 5: CSS を足す**（`theme.css` の末尾の節。すべて `#view` の中）: `#view .secfold`（`.plus` に近い小さなボタン。枠なし・幅 1.4em・`cursor:pointer`）、`#view .g-fold-n`（12px。見出し名の右）、`#view .gbar.gsum.gfold`（`pointer-events:none` ではなく、`cursor:default`。進み具合の `u` は `.gsum u` の既存の色を使う）。見出し行の高さ（`.g-row.g-grp` の `min-height:26px`）に、バー（高さ 12px）が収まること。
- [ ] **Step 6: 実行して成功を確認** — Run: `node --test tests/views.test.js tests/groups.test.js` — Expected: 全部 PASS。
- [ ] **Step 7: Commit** — `git add tests/views.test.js plugins/project-lens/src/ui && git commit -m "feat: ガントの見出しを畳めるようにし、畳んだ行に期間のまとめバーを出す"`

---

### Task 3: リストの畳んだ見出し（`ui/views/project.js`）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/project.js`（`renderList` の `rows`。89〜92 行目付近）
- Test: `tests/views.test.js`

**Interfaces:**
- Consumes: Task 1 の `foldKey`・`foldSummary`。`renderList(data, p, today, opts)` の `opts.folded?: Set<string>`（`renderProjects` が `{ ...opts, filtering }` で渡すので、Task 4 の `S.folded` がそのまま届く）。
- Produces: リストの見出し行（`tr.grp-tr`）の約束:
  - 絞り込み中でなければ、`<td>` の先頭に Task 2 と同じ形の開閉ボタン（`data-secfold`・`data-ag`・`data-asg`・`aria-expanded`）を出す。
  - 畳んだ見出し: `sec.tasks.map(rowOf)` を出さず、見出しに `<span class="muted">N 件（Done M）　M/D〜M/D</span>`（期間は `foldSummary` の `start`〜`end`。取れなければ省く）を足す。`start`・`end` は `ganttRows(data, p.id).rows` の `taskId` で引いた行の値（`spanOf`）。`data-mvgrp`・`data-mvg`・`data-mvsg` を付けない。
  - 畳んだ見出しが 1 つでもあるプロジェクトは、見出しの「⠿」を出さない（`fixed` に足す）。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）** — `renderList` は直接 export されていないので、`renderProjects(d, TODAY, { filter: "<id>", view: "list", folded })` で描く。名前と主な検証:
  - `renderList: 畳んだ見出しは、タスクの行（data-row）を出さず、N 件（Done M）と期間の文字を出す`
  - `renderList: 開閉ボタンの aria-expanded と、畳んだ見出しの data-mvgrp なし`
  - `renderList: 畳んだ見出しのあるプロジェクトでは data-mvsec が出ない`
  - `renderList: 絞り込み中は、畳みを無視して行を出し、data-secfold を出さない`
  - `renderList: 畳んでいない見出しの描画は、変える前と同じ行（data-row）を出す`
- [ ] **Step 2: 実行して失敗を確認** — Run: `node --test tests/views.test.js` — Expected: 新しいテストが FAIL。
- [ ] **Step 3: `renderList` の `rows` を直す**（上の約束どおり。`ganttRows` を `core/metrics.js` から import 済みか確かめ、なければ足す）。
- [ ] **Step 4: 実行して成功を確認** — Run: `node --test tests/views.test.js` — Expected: 全部 PASS。
- [ ] **Step 5: Commit** — `git add tests/views.test.js plugins/project-lens/src/ui/views/project.js && git commit -m "feat: リストの見出しを畳めるようにし、畳んだ行に件数と期間を出す"`

---

### Task 4: 画面の結線（`ui/app.js`）

**Files:**
- Modify: `plugins/project-lens/src/ui/app.js`（`S` の初期値 15 行目付近・`loaded` 366 行目・`reloadFile` 561 行目・`apply` 353 行目・クリック処理 775 行目付近・`renderProjects` の呼び出し 79 行目）
- Test: `tests/app-source.test.js`

**Interfaces:**
- Consumes: Task 1 の `foldKey`・`initialFolded`・`addedFoldKeys`。Task 2・3 の `opts.folded` と `data-secfold` / `data-ag` / `data-asg`。
- Produces: `S.folded: Set<string>`（畳んだ見出しのキー。初期値 `new Set()`）。

- [ ] **Step 1: 失敗するテストを書く（`tests/app-source.test.js`。このファイルの既存の書き方 = `app.js` の文字列を正規表現・`includes` で照合する）** — 名前と検証:
  - `app.js: S.folded を持ち、renderProjects へ folded: S.folded を渡す`
  - `app.js: loaded と reloadFile の成功時に S.folded = initialFolded(S.data.tasks) で作り直す` — `reloadFile` では、読み直しに失敗したとき（`err`）は作り直さない。
  - `app.js: [data-secfold] の押下で、キーを S.folded に足す・外し、render() する` — キーは `foldKey(el.dataset.secfold, el.dataset.ag, el.dataset.asg)`。
  - `app.js: [data-gopen] の押下で、その見出しを S.folded から外す`
  - `app.js: apply が、追加されたタスクの見出し（addedFoldKeys）を S.folded から外す`
- [ ] **Step 2: 実行して失敗を確認** — Run: `node --test tests/app-source.test.js` — Expected: 新しいテストが FAIL。
- [ ] **Step 3: `app.js` を直す。**
  - `import` に `foldKey, initialFolded, addedFoldKeys` を足し、`S` に `folded: new Set()` を足す。
  - `loaded(data)` の末尾近くと、`reloadFile` の成功側（`err` が無いとき）で `S.folded = initialFolded(S.data.tasks)`。
  - `apply`: `S.data = next` の直前に `const before = S.data`、直後に `for (const k of addedFoldKeys(before.tasks, next.tasks)) S.folded.delete(k)`（`before.tasks.length === next.tasks.length` のときは呼ばない）。
  - クリック処理: `const sf = q("[data-secfold]")` で、押したキーが `S.folded` にあれば外し、なければ足して `render(); return;`。`data-gopen` の処理に `S.folded.delete(foldKey(go.dataset.gopen, go.dataset.ag ?? "", go.dataset.asg ?? ""))` を足す。
  - `renderProjects(…)` の引数に `folded: S.folded` を足す。
- [ ] **Step 4: 全テストを実行** — Run: `npm test` — Expected: 全部 PASS（`assets/project-lens.html` が古い、という失敗が出たら、Task 5 の build まで、そのテストだけ後回しにする）。
- [ ] **Step 5: ブラウザで動作を確認する**（Chromium・Playwright。`scripts/smoke.mjs` の読み込み方、または `demo` / `demo-many` のデータを、`?today=2026-10-20&time=10:15` で開く。`npm run build` のあと）:
  1. 全タスクが Done のグループが畳まれて開き、バーの位置が、開いたときの各バーの最小の左端〜最大の右端に一致する。
  2. 開いているグループの最後の未完了タスクを Done にしても、グループが畳まれない。
  3. 畳んだグループの「＋」（ガント）で開いて入力欄が出る。リストの「＋」で追加した行が見える。
  4. 検索で絞り込むと、畳んだグループの該当行が出て、ボタンが消え、絞り込みを外すと畳んだ状態に戻る。
  5. ガントで畳むとリストも畳まれ、タブを移っても保たれ、「更新」で既定に戻る。
  6. 前のタスクの線が、畳んだグループをまたぐものだけ消え、開くと戻る。畳んだ行の描画でコンソールにエラーが出ない。
  確認できなかった項目は、Task 5 の docs に「未確認」と書く。
- [ ] **Step 6: Commit** — `git add tests/app-source.test.js plugins/project-lens/src/ui/app.js && git commit -m "feat: 見出しの開閉を画面に結線する（読み込み時の既定・追加で開く）"`

---

### Task 5: 文書・ビルド・完了（`docs-rules.md` の完了条件）

**Files:**
- Modify: `docs/development/ui-gantt-list.md`（「ガントチャートとリスト」の節に、折りたたみの規則を 1 項目として足す。`ui-files.md` の設定の節の「折りたたみ」と区別する）
- Modify: `docs/development/design-decisions.md`（「なぜそうしたか」を 1 項目: 開閉の単位は今の見出し行／状態は画面だけ／既定の判定は読み込み・読み直しだけ／見送った案: 大項目の一括畳み・保存・配下の各タスクのバー・描画のたびの判定）
- Modify: `docs/spec/gantt-collapse.md`（実装した動作に合わせる）
- Modify: `docs/README.md`（SPEC の表に `spec/gantt-collapse.md`、実装計画の表に `plans/gantt-collapse.md` を足す。完了後は計画の行を元の「（進行中の計画はありません）」に戻す）
- Modify: `plugins/project-lens/assets/project-lens.html`（`npm run build` の生成物）
- Move: `docs/plans/gantt-collapse.md` → `docs/plans/archive/gantt-collapse.md`（状態を `完了` にして）

- [ ] **Step 1: 台帳に SPEC と計画を足す（実装の前の commit のため。Task 1 の前に済ませてよい）** — `docs/README.md` を直す。
- [ ] **Step 2: `ui-gantt-list.md`・`design-decisions.md` を直す。** 書くこと: 開閉の単位とボタン／畳んだ行の中身（件数・バー・リストの期間の文字・Done の割合の分母）／既定の判定の時点と範囲（`loaded`・`reloadFile` の成功時）／状態のキー（プロジェクト・大項目・中項目）と、名前を変えると既定に戻ること／絞り込み中の扱い／「＋」と `apply` の追加で開くこと／「⠿」を出さない・落とし先にしない。動作確認していないことは「未確認」と書く（Task 4 の確認の結果）。時点で変わる情報（版・PR 番号・日付）は書かない。
- [ ] **Step 3: SPEC を実装の動作に合わせる**（`spec/gantt-collapse.md` の受入条件と食い違うところがあれば直す）。
- [ ] **Step 4: ビルドして全テストを実行** — Run: `npm run build && npm test` — Expected: 全部 PASS。
- [ ] **Step 5: 参照の照合** — Run: `grep -rn "grill-spec" docs/ | head` — Expected: SPEC の旧パス（`docs/grill-spec/`）への参照が 0 件。`docs/development.md` と `docs/development/` に書いたバッククォートの名前（`foldKey`・`initialFolded`・`foldSummary`・`addedFoldKeys`・`secfold`・`data-secfold`・`S.folded`）が、コードに実在する（`grep -rn` で確認）。
- [ ] **Step 6: 計画を完了にして移す** — `docs/plans/gantt-collapse.md` の 1 行目を `状態: 完了` にして `docs/plans/archive/gantt-collapse.md` へ移し、`docs/README.md` の実装計画の表を「（進行中の計画はありません）」に戻す。
- [ ] **Step 7: Commit** — `git add docs plugins/project-lens/assets/project-lens.html && git commit -m "docs: 見出しの折りたたみの規則と決定を書き、ビルドを更新する"`。PR の本文に「`docs/development/` の直したファイル名と節の名前」を書く（`ui-gantt-list.md` の「ガントチャートとリスト」、`design-decisions.md` の追加した項目）。
