# 補助コマンド

`tools/cli.js` などの補助コマンド。[開発者向けの情報](../development.md)の一部。

プラグインとして使うときは、エージェントとコマンドが呼ぶので意識する必要はない。このリポジトリを直接開いて手で実行する場合の例（`plugins/project-lens/` で実行する）。試すデータは、別の作業フォルダで `node <このリポジトリ>/plugins/project-lens/tools/init.js --sample` を実行して作る（`.project-lens/data.json`・`personal.json`）。`data/sample.json` は分割前の結合した形なので、そのまま `validate.js` などに渡すと、旧形式の data.json として読まない。

```
node tools/validate.js <作業フォルダ>/.project-lens/data.json [--mine <ファイル>]  # 検証（共有と個人を合わせて検証。errors があれば終了コード 1。個人ファイルが無い既定の場所は、空として扱う）
node tools/init.js [--sample] [--mine <ファイル>]       # 作業フォルダに project-lens.html と、.project-lens/data.json（共有）・personal.json（個人）の 2 つを作る（--mine で個人ファイルの場所を変える。既存のファイルは変えない。ほかの引数を付けると、使い方を出して終了コード 2 で止め、何も作らない）
node tools/intake.js                                   # 取り込み・会議の規則・WBS の列の対応のコマンド一覧
node tools/inbox.js                                    # 受信箱（HTML からの依頼）のコマンド一覧（wait・claim・propose・approve など）
node tools/inbox.js suggest-rules <data.json>              # プロジェクト未設定の会議があれば、規則の追加案の依頼（本文の先頭が「会議の規則の提案」）を積む（見張りが呼ぶ。積まないときは reason を出す）
node tools/chase.js <list|set> <data.json> [<taskId>] [--mine <ファイル>]  # 催促の文面の下書き: list は下書きが無い催促の対象（最大 5 件）、set は標準入力の文面を保存（催促の対象でない・空・2000 文字超は終了コード 1）
node tools/inbox.js approve <data.json> <依頼の ID> [--choice <番号>]  # 提案を承認して反映する。プロジェクトの候補（`setProject`）が 2 件以上の提案は、`--choice`（1 から）で 1 つ選ぶ。選ばないと「候補を 1 つ選んでください」で失敗し、何も書かない
node tools/holidays.js <update|status> <data.json> [--mine <ファイル>]  # 日本の祝日（内閣府の一覧）を取得して settings.nationalHolidays に保存／取得状況を表示
node tools/mcpconf.js --data <保存先> show             # 予定表の MCP の指定（server・listTool。除外設定は設定タブ。保存先は PROJECT_LENS_HOME でも指定できる）
node tools/doctor.js --data <保存先>                   # 動作環境の診断のみ（Node・保存先・祝日の接続・Excel・予定表の MCP。必須が足りなければ終了コード 3）
node tools/xlsx.js doctor --data <保存先>              # Excel 用の環境の診断のみ（Python のパスと置き場を表示。使えなければ終了コード 3）
node tools/xlsx.js setup [--system] [--yes] --data <保存先>   # 環境を作る（既定は専用の venv、--system はシステムのユーザー領域。--yes なしは入れ先と内容を表示して終了コード 3）
node tools/xlsx.js --data <保存先> plan.xlsx           # Excel を JSON で読む（Python と openpyxl を使う。環境が使えないときは終了コード 3）
# xlsx.js が起動する Python・pip には上限がある（判定用 30 秒、venv・pip install 10 分、Excel の読み取り 5 分）。時間切れは失敗として扱い、Excel の読み取りは終了コード 1
# 完了したプロジェクトのタスクを変える指定（inbox.js の propose、intake.js の wbs-plan・wbs-apply）は、何も書かずに終了コード 1 と標準エラーの理由で断る（inbox.md・intake.md）。Done のタスクの期限を動かす・プロジェクトを付ける依頼（propose）も同じ。wbs-plan は、Done のタスクを変える行を行ごとに rejected へ入れる
# 個人ファイルの場所: `--mine <ファイル>`（値が無いときは終了コード 2）（`tools/cli.js` の `takeMine`）。省くと、data.json と同じフォルダの personal.json。inbox.js・intake.js・holidays.js・validate.js・init.js が受ける（相対パスは実行したフォルダから数える）。doctor.js は保存先のフォルダだけを見るので受けない。
```
