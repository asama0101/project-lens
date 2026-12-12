# 画面の動き: かんばん

タブ「かんばん」（`S.screen === "kanban"`。リストの次）。[開発者向けの情報](../development.md)の一部。

## 列とカード

- 描画は `views/kanban.js` の `renderKanban(data, today, { proj, tpop, pendingWait, pendingDone })`。列の計算は `core/kanban.js` の `kanbanColumns`（保存しない純関数）。
- 列は `KANBAN_STATUSES` の To Do・In Progress・Waiting・Done の 4 つ（`section.kb-col[data-kbcol="<状態>"]`）。Cancelled の列はない。
- 出さないもの: Cancelled、進行中でないプロジェクト（保留・完了）のタスク（`isTaskInactive`。週の候補と同じ規則）、Done のうち `doneAt` がないもの・`doneAt` が今日より `DONE_DAYS`（14）日より前のもの・`doneAt` が今日より後のもの。「今日」は画面の今日（`?today=` の差し替えに従う）。14 日は定数で、画面からは変えない。
- 列の中は期限の昇順（期限なしは最後）、同じなら ID の順。列の中の並べ替えは持たない。
- カード（`article.kb-card[draggable="true"][data-kbcard="<ID>"]`）の中身: プロジェクト名（なければ「プロジェクトなし」）、件名（`data-gedit` のボタン。押すとガント・スケジュールと同じ編集の窓）、期限（期限が今日より前で Done でないとき、カードに `.late` と「期限超過」）、「開始 M/D」（`start` があるとき）、「チェック M/N」（項目があるときだけ）、「待ち: <待ち先>」（Waiting のとき）、「前のタスク待ち」の札（前のタスクに、完了していない（Done・Cancelled でない）ものがあるとき。スケジュールの候補と同じ判定）。
- カードに `data-dragtask` は付けない。付けると、`dragover`・`drop` がスケジュールの予定の枠を置く処理（`.dz`）に流れるため。

## 絞り込み

- 上の帯の「プロジェクト」の選択（`select[data-kbproj]`）。選択肢は「すべて」（`all`）・各プロジェクト（完了・保留も出す。名前の後ろに状態）・「プロジェクトなし」（`none`）。値は `S.kbProj`（既定 `"all"`。メモリのみで保存しない）。一覧に無い ID（削除したプロジェクト）は「すべて」として描く。
- 完了・保留のプロジェクトを選んでも、そのタスクは出ない（列の規則のとおり、列は空になる）。

## ドラッグと確認の窓

- `app.js` の `dragstart` が `[data-kbcard]` を読み、`drag = { kind: "kb", id }`。`dragover` は `[data-kbcol]` の上でだけ `preventDefault`（落とせる）。`drop` は `dropToColumn(id, <列の状態>, x, y)` を呼び、ほかのドラッグ（`.dz`・並べ替え）の処理には入らない。
- `dropToColumn`: 同じ状態の列へ落としたときは何もしない。違えば、落とした位置に編集の窓（`S.tpop`）を置いてから、リストの状態の欄と同じ `changeStatus` を呼ぶ。`changeStatus` が確認（`S.pendingWait`・`S.pendingDone`）を立てなければ、窓を閉じて描き直す（To Do・In Progress へは、すぐ状態が変わる。Done・Waiting でも確認が要らなければ、すぐ変わる）。
- 確認が要るとき（Waiting で待ち先が空・Done で未チェックの項目・未来の予定の枠）は、編集の窓の状態の欄（`statusCellHtml` を `renderTaskPop` に渡す。ガント・スケジュールと同じ作り、`{ ids: false }`）に、待ち先の入力・Done の確認を出す。確定するまで状態は変わらず、カードは元の列のまま。確定したあとも窓は開いたまま（ガントの窓と同じ）。
- 窓を閉じると、そのタスクの確認も捨てる（`closeTaskPop`）。閉じる経路: ×（`data-tpopclose`）・窓の外のクリック（画面の中・外）・Esc・「リストで開く」・削除・読み直しでタスクが消えたとき。タブの切り替えと「＋ 追加」の窓を開くときは、`S.pendingWait`・`S.pendingDone` をどちらも捨てる。
- Cancelled の列はないので、Cancelled へは落とせない（Cancelled にするのは、編集の窓・リストの状態の欄）。ロックされたタスク・Done から戻すときの扱いは、`changeStatus` に従う。
- キーボードでの列の移動は持たない（編集の窓の状態の欄を使う）。

## 確認したこと

- 実ブラウザ（Chromium・Playwright、1400×900、`?today=2026-10-20&time=10:15`、サンプルの 2 ファイルを `showOpenFilePicker` の差し替えで読み込み、`dragAndDrop` でドラッグ）: AA-0005（未チェック 2 件・未来の予定の枠 1 件）を Done の列へ落とすと、窓が開いてチェックの警告が出て、カードは In Progress のまま。×・Esc・窓の外のクリックで閉じると、窓が消えてカードは元の列のまま、リストへ移っても確認の行が残らないこと。「残りをすべてチェックして Done にする」→ 予定の枠の確認 →「解除して Done にする」で Done の列へ移ること。AB-0002 を To Do へ落とすと、窓を開かずに移り、同じ列へ落としても何も起きないこと。AA-0004 を Waiting へ落とすと待ち先の入力が窓に出て、入れて確定すると Waiting の列へ移ること。AA-0004（確認の要らない Done）は、窓を開かずに Done へ移ること。プロジェクト AB の絞り込み、件名のボタンで窓が開くこと。コンソールのエラーなし。
- 未確認: タッチ操作でのドラッグ、暗い配色、狭い幅（列は 4 列のまま縮む）、キーボードだけの操作、スクリーンリーダーの読み上げ、実際のファイルへの直接保存の経路。
