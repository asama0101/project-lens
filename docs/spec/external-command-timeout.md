# 外部コマンド（Python・pip）のタイムアウト

## 結論

`tools/xlsx.js` の `realRun` が起動する外部コマンドに、時間の上限を付ける。上限を超えたら、そのコマンドを止めて失敗として扱い、診断・取り込みを先へ進める。

## 背景と課題

- `realRun`（`spawnSync`）は、`py -3`・`python`・`python3`・`pip`・`venv` を起動する。`tools/xlsx.js`・`tools/doctor.js`・`init` が使う。
- いまは上限がない。起動した Python が応答しないと、呼び出し元は戻らない。
- 確認した事実: 開発機（Windows 11）の PATH にある `WindowsApps` の `py.exe`・`python.exe`・`python3.exe` は、実体のない別名（スタブ）で、実行できない（bash では `Permission denied`、Node では `spawn UNKNOWN`）。失敗が返るまで 1 回約 94 秒かかり、`spawnSync` の `timeout` を付けても、その間は止まらない（起動の呼び出しの中で止まるため）。このため `tests/doctor.test.js`（`doctor.js` を実際に起動する）が、何分も戻らなかった。
- Store 版の本物の Python も、同じ `WindowsApps` の別名で起動する。そのため、`WindowsApps` の配下を一律に除く方法は、本物を巻き込むので採らない。
- 規則として分かっていた限界: `docs/development/design-decisions.md` に「外部コマンドにタイムアウトを付けていない」「`pip`・`venv` の実行のタイムアウト（無い。接続が止まると見張りが固まりうる）」と書いてある。見送りの理由は、`realRun` を共有しているためだった。

## 動作

| 呼び出し | 上限 | 時間切れのとき |
|---|---|---|
| 判定用（`--version`、`-c` による版・import の確認、pip の有無） | 30 秒 | 失敗（`status` が 0 でない）。その Python は「使えない」と判定する |
| 環境づくり（`-m venv`、`pip install`） | 10 分 | 失敗。既存の失敗の文言（「venv を作れませんでした」など）に、時間切れと分かる一言を足す |
| Excel の読み取り（`xlsx_dump.py`） | 5 分 | `r.error`（`ETIMEDOUT`）として、既存の「読み取りに失敗しました: …」を出し、終了コード 1 |

- 上限は、`realRun` の第 3 引数（`timeout`、ミリ秒）で受ける。省いたときは 30 秒。
- 起動は、別の Node プロセス（`RUNNER`）に任せる。`RUNNER` が、標準入出力を引き継いだまま、自分の上限（`timeout`）で子を止める。親は、それより 2 秒長い上限で `RUNNER` ごと止める（スタブのように、`RUNNER` の中の起動の呼び出しが止まる場合の備え）。`RUNNER` の終了コードは、子の終了コードをそのまま返す。起動できないときは 127、`RUNNER` 自身の上限に達したときは 124（`realRun` が `error.code = "ETIMEDOUT"` に直す）。
- 見送った案: `where` で `WindowsApps` の別名を候補から外す（上の理由で、Store 版の本物を巻き込むため）。`spawnSync` の `timeout` だけに頼る案（スタブでは効かないため）。
- 時間切れで止める対象は、起動した子プロセスだけ。データファイル（`data.json`・`personal.json`）には触れない。
- 設定項目・環境変数は足さない。値はコードの定数にする。

## 見送ること

- 上限を利用者が変える設定: 必要になっていないため。
- `doctor` が Python を複数回起動する重複の整理: この変更の範囲外。

## 受け入れ条件

1. `realRun` が、上限を超えたコマンドを止めて、`status` が 0 以外か `error` つきの結果を返す（子プロセスに応答しない小さなスクリプトで確かめるテストを足す）。
2. `isPython3` が、時間切れの結果を「Python 3 ではない」と判定する。
3. `xlsx.js` の `main` が、`xlsx_dump.py` の時間切れで終了コード 1 になり、理由を標準エラーに出す。
4. 実行できないスタブ（`py`）を、上限 3 秒で起動すると、約 5 秒で `ETIMEDOUT` になる（確認済み）。通常のコマンドは数十ミリ秒で動き、5 MB の出力も切れずに受け取れる（確認済み）。
5. 開発機で `tests/xlsx.test.js` と `tests/doctor.test.js` が最後まで終わる（確認済み。ただしスタブが候補に 3 つあるため、約 19 分かかった。上限 30 秒 × 3 候補が、判定のたびにかかる）。
6. 既存のテストが通る。

## 文書の更新

実装と同じ作業の中で、次を直す。

- `docs/development/design-decisions.md`: 「タイムアウトを付けていない」の 2 か所（`pip`・`venv` の実行のタイムアウト、外部コマンドにタイムアウトを付けていない）を、上の上限の規則に直す。見送った案として「上限を利用者が変える設定」の理由を書く。
- `docs/development/cli.md`: 上限の値と、時間切れの扱いを、`xlsx.js` の節に足す。
- 直したら、`grep -rn "タイムアウトを付けていない" docs/development/` が 0 件になること。
