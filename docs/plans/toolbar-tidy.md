状態: 進行中

# ガント・リストの上の帯とプロジェクトの見出しの整理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 上の帯を 1 行にし（プロジェクトのチップをなくす）、ガントの表示の設定を表の上の薄い 1 行にまとめ、プロジェクトの見出しの稼働・「すべて畳む」・「編集する」を「⋯」のメニューへ入れる。機能は減らさない。

**Architecture:** 描画は `views/project.js`（`renderProjects` の上の帯、`renderList` の見出し）と `views/gantt.js`（`tools`・`legend`・`gtop`、見出し `pg-head`）。「⋯」のメニューの部品は `common.js` の `projMenuHtml` 1 つ。開閉の状態は `S.pmenu`（プロジェクト ID か `null`。メモリのみ）で、既存のヘッダーの「＋ 追加」のメニュー（`.menu`・`.pop`）と同じ作りにする。保存するデータの形は変えない。

**Tech Stack:** 素の JavaScript（ES モジュール）、`node --test`。ビルドは `npm run build`（`assets/project-lens.html` を作り直す）。

**Spec:** `docs/spec/toolbar-tidy.md`

## Global Constraints

- Windows 専用・Node.js 24 以上。`plugins/project-lens/src/` を変えたら `npm run build` を実行し、`plugins/project-lens/assets/project-lens.html` をコミットする（古いと `npm test` が失敗する）。
- 新しい CSS は `theme.css` の末尾の節にまとめ、`#view` の中に限る。既存の規則は、使わなくなったものだけ消す。
- 機能は減らさない。保存するデータの形・絞り込み・並べ替え・畳み・タスクの追加の動きは変えない。
- 見出しのプロジェクト名の `data-filter`（絞り込みの入口）と、そのクリックの処理（`app.js` の `q("[data-filter]")`）は残す。消すのは、上の帯のチップだけ。
- 使わなくなったもの（`.chips-row`・`chipsLeft`・`chipProjects`・ホイールでのチップの横スクロール）は、同じ作業の中で消し、`grep -rn` で `plugins/`・`tests/`・`docs/development/` から 0 件にする。
- 触るのは必要な箇所だけ。既存コードの整理・改名はしない。`docs/development/` の更新は同じ作業の中で行い、PR の本文に、直したファイル名と節の名前を書く。

## Review Focus

- 狭い幅（900px）で、上の帯とガントの 1 行が崩れない（折り返しは許す。部品が切れない）。
- 「⋯」のメニューが、見出しの固定表示（`.pgstick`・`.pstick`）や、横スクロールの枠に切られない（実ブラウザ）。
- 完了・保留のプロジェクト（見出しの背景が変わる。状態・日付の入力は無効）でも、「⋯」の「すべて畳む」が使える。
- 画面の切り替え・読み直し・絞り込みのあと、開いたままの「⋯」が残らない。
- キーボード: 「⋯」を Enter で開き、Esc で閉じて、フォーカスが「⋯」に戻る。

---

### Task 1: 上の帯（`views/project.js`・`app.js`・`theme.css`）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/project.js`（`renderProjects`、`chipProjects`）
- Modify: `plugins/project-lens/src/ui/app.js`（`render` の `chipsLeft`・`chips`、ホイールの `closest(".chips-row")`）
- Modify: `plugins/project-lens/src/ui/theme.css`（`.chips-row` の規則、`.ptool-end`）
- Test: `tests/views.test.js`、`tests/app-source.test.js`

**Interfaces:**
- Consumes: なし
- Produces: `renderProjects` の上の帯が、`<div class="toolbar ptool"><div class="ptool-row">…</div></div>` の 1 行。中は、プロジェクトのドロップダウン（`data-projectpick`。今のまま）、検索（`data-tq`）、状態（`data-tstatus`）、`<label class="pfilter"><input type="checkbox" data-showclosed [checked]> 完了を表示</label>`、並べ替え（`data-projsort`）、「＋ プロジェクトを追加」（`data-addproject`）の順。チップ（`.chips-row`・上の帯の `data-filter` ボタン）は出さない。`chipProjects` は export しない。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）**
  - 「上の帯は 1 行: `class="chips-row"` がなく、`data-showclosed` はチェックボックス（`<input type="checkbox" data-showclosed`、`showClosed: true` のとき `checked`）、`data-projectpick`・`data-tq`・`data-tstatus`・`data-projsort`・`data-addproject` が `.ptool` の中に、この順で出る」（ガント・リストの両方）。
  - 「ドロップダウンは、今までと同じ項目（すべて・各プロジェクト・プロジェクトなし）を持ち、完了したプロジェクトも選べる」。
  - 「`data-filter` は、上の帯には出ないが、見出しのプロジェクト名には残る」（ガントの `proj-name`、プロジェクトなしの見出し）。
- [ ] **Step 2: 実行して、失敗を確かめる**
  Run: `node --test tests/views.test.js`
  Expected: 追加したテストが FAIL（`chips-row` がまだある）。
- [ ] **Step 3: `renderProjects` を直す**: `chips`・`chipProjects`・`.chips-row` を消し、上の帯を Interfaces の形にする。`showClosed` の分岐（`ids`）は変えない。チェックボックスは、`chip-btn` ではなく `pfilter` のラベル（既存の `.pfilter` の見た目に合わせる）。
- [ ] **Step 4: `app.js` と `theme.css` から、チップのコードを消す**: `render` の `chipsLeft`・`chips` と、`closest(".chips-row")` のホイールの処理。CSS は `#view .ptool .chips-row…`（3 規則）。`.ptool-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}` を足し、`.ptool-end` は使わなくなれば消す。検索欄の幅の規則（`[data-tq]{width:11em}`）は、`.ptool` の下に移す。
- [ ] **Step 5: 古いテストを直す**: `chips-row`・`chipProjects`・上の帯の `data-filter` を探しているテストを、新しい形に直すか、役目がなくなったものは消す。対象は、`views.test.js` の 46・724・731-732・1633-1652・1914・3337-3363・3695 行付近と、`app-source.test.js` の 247-248（`data-showclosed` の処理。チェックボックスでも同じ式で通る）・451-485 行付近。消すテストは、消す理由を 1 行コメントで残さず、コミットメッセージに書く。
- [ ] **Step 6: 全体を実行する**
  Run: `npm run build && node --test`
  Expected: すべて PASS（ビルドの一致テストも）。
- [ ] **Step 7: Commit** `feat: 上の帯のプロジェクトのチップをなくし、1 行にする`

### Task 2: ガントの表示の設定を 1 行に（`views/gantt.js`・`theme.css`）

**Files:**
- Modify: `plugins/project-lens/src/ui/views/gantt.js`（`tools`、`legend`、`gtop` の組み立て）
- Modify: `plugins/project-lens/src/ui/theme.css`（`.gtop`・`.gtools`・`.legend`）
- Test: `tests/views.test.js`（678-680 行付近）

**Interfaces:**
- Consumes: なし
- Produces: `.gtop` が 1 行の flex（表示期間 → 「完了したタスクを隠す」→「今日へ移動」→ 右端に凡例）。`data-gwin`・`data-hidedone`・`data-gotoday` は、今のまま。リストには出ない。

- [ ] **Step 1: 失敗するテストを書く**: 「`.gtop` の中に、`.gtools` と `.legend` が同じ行（`.gtop` の直下に、`.gtools` と `.legend` の 2 つの子）として出て、`.legend` が `.gtools` の後ろ・`.gscroll` の前」「`.legend` は 1 つだけ」「リストには `class="gtop"` がない」。`views.test.js` の 678-680 行の既存のテストを、この形に直す。
- [ ] **Step 2: 実行して、失敗を確かめる**
  Run: `node --test tests/views.test.js`
  Expected: 新しい構造のテストが FAIL。
- [ ] **Step 3: `gtop` の組み立てを直す**: `<div class="gtop">${tools(win, hideDone)}${legend()}</div>` はそのままの並びで、CSS だけで 1 行にする。`.gtop{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap}`、`.gtop .gtools{margin-bottom:0}`、`.gtop .legend{margin:0 0 0 auto;font-size:11px;justify-content:flex-end}`。薄い背景にし、固定表示（`position:sticky`・`top`）の規則は変えない。
- [ ] **Step 4: 全体を実行する**
  Run: `npm run build && node --test`
  Expected: すべて PASS。
- [ ] **Step 5: Commit** `feat: ガントの表示の設定と凡例を、表の上の 1 行にまとめる`

### Task 3: プロジェクトの見出しの「⋯」（`common.js`・`views/gantt.js`・`views/project.js`・`app.js`・`theme.css`）

**Files:**
- Modify: `plugins/project-lens/src/ui/common.js`（`projMenuHtml` を足す）
- Modify: `plugins/project-lens/src/ui/views/gantt.js`（`pg-head`）、`views/project.js`（`renderList` の `prow`・`phead`、`renderProjects` の opts の受け渡し）
- Modify: `plugins/project-lens/src/ui/app.js`（`S.pmenu`、クリック・Esc・`focusSelector`、`renderProjects` への `pmenu`）
- Modify: `plugins/project-lens/src/ui/theme.css`
- Test: `tests/views.test.js`、`tests/app-source.test.js`

**Interfaces:**
- Consumes: `foldAllHtml(pid, keys, folded)`（既存。`<button class="btn foldall" data-foldall>`）、`.menu`・`.pop` の CSS（既存）。
- Produces: `projMenuHtml(pid: string, itemsHtml: string, open: boolean): string` — `<div class="menu pmenu[ open]"><button class="btn" data-pmenu="<pid>" aria-haspopup="menu" aria-expanded="<open>" aria-label="その他の操作" title="その他の操作">⋯</button><div class="pop" role="menu">…</div></div>`。`renderProjects` の opts に `pmenu`（開いているプロジェクトの ID か `null`）。`S.pmenu: string|null`。

- [ ] **Step 1: 失敗するテストを書く（`tests/views.test.js`）**
  - ガントの見出し（`pg-head`）: 常に出るのは `proj-name`・状態の選択（`data-pf="status"`）・期間・進捗（「Done (」）・遅れなどの印。`稼働`・`data-foldall`・`data-open` は、`.pop` の中にだけある（`.pop` の外に出ない）。`data-pmenu="AA"` のボタンが 1 つ。`pmenu: "AA"` のとき `menu pmenu open` と `aria-expanded="true"`。
  - リストの見出し: 名前・状態・開始・期限・消化率・印は `.pop` の外。`稼働` と `data-foldall` は `.pop` の中。`data-open`（編集する）は、リストにもともとない。
  - プロジェクトなしの見出し: `data-pmenu` を出さず、`data-foldall` のボタンが、今のまま見出しに出る。
  - 完了したプロジェクト（`status: "完了"`）の見出しにも、`data-pmenu` と、`.pop` の中の `data-foldall` が出る。
  - 絞り込み中（`filtering`）: 今は `foldAllHtml` を出さない。そのとき `.pop` には 稼働（と、ガントは編集する）だけが入り、`data-foldall` は出ない。
- [ ] **Step 2: 失敗するテストを書く（`tests/app-source.test.js`）**: `S` に `pmenu: null`。クリックで `[data-pmenu]` を押すと `S.pmenu` を、同じ ID なら `null`、違えば ID にして `render()`。メニューの外のクリックで `S.pmenu = null`。`data-foldall`・`data-open` の処理で `S.pmenu = null`。Esc で閉じて、フォーカスを `[data-pmenu]` に戻す。`render` の中で、画面がガント・リストでなければ `S.pmenu = null`（`projSort` と同じ扱い）。`renderProjects(…, { …, pmenu: S.pmenu })`。`focusSelector` に `data-pmenu` の枝。
- [ ] **Step 3: 実行して、失敗を確かめる**
  Run: `node --test tests/views.test.js tests/app-source.test.js`
  Expected: 追加したテストが FAIL。
- [ ] **Step 4: `projMenuHtml` を `common.js` に足す**（Interfaces の形。`esc` を使う）。
- [ ] **Step 5: ガントの見出し（`pg-head`）を直す**: プロジェクトなし以外は、`proj-meta` の中の `稼働…` の `<span>`・`foldBtn`、見出しの右の `<button class="btn" data-open>編集する</button>` を、`projMenuHtml(p.id, items, opts.pmenu === p.id)` の `items`（稼働の行 `<div class="pm-info mono hrs">…</div>`、`foldBtn`（あれば）、`<button role="menuitem" data-open="…">編集する</button>`）にまとめる。`lockNoteHtml`・`flagPills`・状態・期間・進捗は、見出しに残す。プロジェクトなしの見出しは、今のまま。
- [ ] **Step 6: リストの見出しを直す**: `prow` の `${foldBtn}` と、`phead` の稼働の `<span class="mono hrs">` を、`projMenuHtml` の `items`（稼働の行、`foldBtn`）にして、`prow` の右端に置く。プロジェクトなし（`none`）の見出しは、今のまま。
- [ ] **Step 7: `app.js` を直す**: `S.pmenu`、クリック（`[data-pmenu]` の切り替え、外のクリックで閉じる、`foldall`・`data-open` で閉じる）、Esc（ヘッダーの `addmenu` の Esc の処理と同じ並びに足す）、`render` の画面の判定、`renderProjects` への `pmenu`、`focusSelector`。`renderProjects` → `renderGantt`・`renderList` への `pmenu` の受け渡しも足す（`folded` と同じ経路）。
- [ ] **Step 8: CSS を足す（`theme.css` の末尾の節）**: `#view .pmenu{margin-left:auto;flex:none}`、`#view .pmenu .pop{left:auto;right:0}`（右端からはみ出さない）、`#view .pm-info{padding:7px 14px;font-size:12px;color:var(--muted);white-space:nowrap}`、`#view .pmenu .pop .btn{border:0}`。メニューが、固定の帯に切られない `z-index`（`.pg-head`・`.pstick` より上）。
- [ ] **Step 9: 全体を実行する**
  Run: `npm run build && node --test`
  Expected: すべて PASS。
- [ ] **Step 10: Commit** `feat: プロジェクトの見出しの稼働・すべて畳む・編集するを「⋯」のメニューへ入れる`

### Task 4: 文書・実ブラウザの確認・完了

**Files:**
- Modify: `docs/development/ui-gantt-list.md`、`docs/development/design-decisions.md`
- Modify: `docs/spec/toolbar-tidy.md`（受入条件に、確認した結果を足す）、`docs/README.md`
- Move: `docs/plans/toolbar-tidy.md` → `docs/plans/archive/toolbar-tidy.md`（先頭を `状態: 完了`）

- [ ] **Step 1: 実ブラウザ（Chromium・Playwright）で確認する**: デモデータ（`demo/data.json`）を、幅 1400px と 900px で、ガント・リストそれぞれ。上の帯が 1 行（1400px）・折り返しても崩れない（900px）、ガントの 1 行（表示期間・完了を隠す・今日へ・凡例）、「⋯」の開閉（クリック・Enter・Esc・外を押す）とフォーカス、メニューが切られない、「すべて畳む」「編集する」の動き、「完了を表示」で完了したプロジェクトが「すべて」に出入りする、ドロップダウンでの切り替え、完了したプロジェクトの見出しの「⋯」。確認していないものは、「未確認」と書く。
- [ ] **Step 2: `docs/development/` を直す**: `ui-gantt-list.md` に、上の帯（チップなし・1 行・「完了を表示」のチェックボックス）、ガントの 1 行、見出しの「⋯」（`S.pmenu`・`projMenuHtml`・閉じ方）の節。チップ・`chipProjects`・`.chips-row`・ホイールの横スクロールの記述は、消す。`design-decisions.md` に、判断（チップをなくした理由、見送った案 A・B、稼働を「⋯」へ入れた理由とデメリット）。
- [ ] **Step 3: 古い名前が残っていないことを確かめる**
  Run: `grep -rn "chips-row\|chipProjects\|chipsLeft" plugins tests docs/development docs/spec/toolbar-tidy.md`
  Expected: ヒット 0 件（SPEC の「使わなくなったもの」の記述だけは残ってよい）。
- [ ] **Step 4: 全体の最終確認**
  Run: `npm run build && node --test`
  Expected: すべて PASS。
- [ ] **Step 5: 計画を `archive/` へ移し、台帳（`docs/README.md`）を直す。Commit** `docs: 上の帯・見出しの整理の文書を直し、計画を完了にする`
