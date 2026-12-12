# 開発者向けの情報

project-lens の開発者向けの情報です。利用者向けの説明は、リポジトリ直下の [README.md](../README.md) にあります。

| 変えるもの | 読むファイル |
|---|---|
| 設計判断・実装の前提 | [development/design-decisions.md](development/design-decisions.md) |
| 優先順位・日程変更・状態と進捗・クリティカルパスの計算 | [development/calculation.md](development/calculation.md) |
| 全体の画面構造、ガントチャート、リスト | [development/ui-gantt-list.md](development/ui-gantt-list.md) |
| かんばん（列・カード・絞り込み・ドラッグでの状態の変更）、クリティカルパスの窓 | [development/ui-kanban.md](development/ui-kanban.md) |
| スケジュール（日表示の時間軸と枠）、開始と終了、作業中の帯、右の列（催促・今日へ・この週のタスク候補）、週表示の選んだ日の予定、タスク追加、会議と稼働 | [development/ui-today-todo.md](development/ui-today-todo.md) |
| ファイルを開く、設定、祝日、共有・個人ファイル、保存と競合 | [development/ui-files.md](development/ui-files.md) |
| Excel の WBS・会議の取り込み（intake） | [development/intake.md](development/intake.md) |
| HTML からの依頼（inbox） | [development/inbox.md](development/inbox.md) |
| 補助コマンド | [development/cli.md](development/cli.md) |

「開発の手順」（リリースの手順を含む）は、このファイルに書く。

## 開発の手順

```
npm test        # node --test
npm run build   # plugins/project-lens/assets/project-lens.html（プラグインに同梱する完成版）を作る
```

- `plugins/project-lens/src/` を変えたら `npm run build` を実行し、`assets/project-lens.html` をコミットする。古いと `npm test` が失敗する。
- ヘッダーの題名の横の版の表記（`.ver`。11px・`--muted` の色）は、ビルドのとき、`tools/build.js` が `.claude-plugin/plugin.json` の `version` を読み、`src/ui/index.html` の印 `<!--__VERSION__-->` に「v」付きで入れる（ソースに版の数字は書かない。版はリリースのときだけ上げるので、表記もそのときだけ変わる。版を上げたら `npm run build` も要る）。確認したこと（Chromium・Playwright、`?today` なし、デモの 2 ファイル）: 幅 1400・900・700px の 5 つの画面で、表記を消したときとヘッダーの高さ（`--hh`）・日付の位置が同じ。未確認: 暗い配色。
- GitHub Actions（`.github/workflows/test.yml`）が、`main` への push と pull request で、Windows・Node 24 の `npm test` を実行し、そのあとに Playwright と Chromium を入れて `node scripts/smoke.mjs` を実行する（失敗したら CI も失敗。Playwright は CI の中でだけ `--no-save` で入れ、`package.json` には入れない）。`engines`（`plugins/project-lens/package.json`）は `>=24`（README の表「Node.js | 24 以上」と同じ。それより古い版は未確認）。`engines` は npm の警告にしかならず、`node` の実行は止めない。ワークフローの実行は、GitHub 上で確認した（`npm test`・Playwright と Chromium の導入・`smoke.mjs` が、すべて成功した）。
- `node scripts/smoke.mjs` は、実ブラウザ（Chromium）で `assets/project-lens.html` を開き、サンプルデータ（メモリ上の偽のファイル。実データには触れない）を読み込んで、全タブが空でなく描かれることと、コンソールのエラーが無いことを確かめる。そのあと、タスクを 1 件追加して保存し、書き込まれた `data.json` の `tasks` に入ること（`personal.json` の `tasks` には入らないこと）を確かめる（偽のハンドルが書き込みを記録する。個人ファイルの依頼には、プロジェクト候補の提案の文として件名が入るのが正しい）。さらに、手で直した時刻の誤り（`"9:00"`）がある個人ファイルで、稼働タブが切り替わって「画面を描けません」を出すことと、リストで 1 件を直したとき、ほかの行が同じ DOM の要素のままで、直したあとの画面が、描き直した画面と同じになること（状態・件名・Done）を確かめる。さらに、保存に失敗している間の「更新」・ファイルの選び直しが 1 度目は警告だけで止まること（復旧してまた失敗したあとも）と、ファイルを選び直したあとに、前のファイルの Done の確認カードが残らないことを確かめる（偽のハンドルが、保存の失敗を再現する）。`npm test` には含めず、CI が別の手順で動かす。Playwright が要り（`npm i --no-save playwright`・`npx playwright install chromium`）、無いときは終了コード 2、失敗は 1。
- `node scripts/make-demo.mjs [基準日 YYYY-MM-DD] [--many]` は、画面の確認用のデモデータ（`demo/data.json`・`demo/personal.json`。`--many` は、候補が多い場合の `demo-many/`）を作る。日付は基準日（既定は、今日の週の水曜）からの相対で、実データには触れない。出力は `.gitignore` で無視する。実ブラウザで開くときは、スクリプトが出す URL の付け足し（`?today=…&time=…`）を付ける。
- このリポジトリを直接開いてプラグインを試すときは、`claude --plugin-dir ./plugins/project-lens` で起動する。
- 環境変数 `PROJECT_LENS_HOME` は、プラグイン専用のフォルダ（`${CLAUDE_PLUGIN_DATA}`）の場所を固定する。テストと開発用。`--plugin-dir` で読み込むと置き場が本番と別（`project-lens-inline`）になるので、開発時はこれで固定する。

### リリースの手順

push のたびには `version` を上げない。リリースするときだけ、次の順で行う（グローバルの git-flow.md の段階 9 に、project-lens 固有の手順を足したもの）。

1. **version を上げる**: リリースする版（例: `v1.1.0`）が決まったら、その版の `v` を除いた数字に、次の 3 か所を合わせる。上げる PR は、リリースする変更の PR か、そのすぐ後の PR にする。
   - `plugins/project-lens/.claude-plugin/plugin.json` の `version`（変えないと、利用者に更新が届かない）
   - `plugins/project-lens/package.json` の `version`（`plugin.json` と同じ値。`tests/plugin.test.js` が一致を確かめる）
   - `tests/plugin.test.js` の `assert.equal(plugin.version, "…")`（固定値）
2. **マージしてからタグを打つ**: タグ（`vMAJOR.MINOR.PATCH`）は、version を上げた PR のマージ後の `origin/main` に付ける。version を上げる前のコミットに付けない。付けたあとで食い違いに気づいたら、タグと GitHub Release を付け直す前に、ユーザーに確認する。
3. 版の決め方・タグ・GitHub Release（`gh release create <版> --generate-notes`）は、git-flow.md の「リリースするとき」に従う。`docs`・`chore` だけのときは、版を上げず、リリースしない。
