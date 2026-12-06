# docs 台帳

## SPEC（今、何がどう動くべきか）
| 文書 | 内容 |
|---|---|
| spec/external-command-timeout.md | 外部コマンド（Python・pip）のタイムアウト |
| spec/actual-checklist-done.md | 実績の入力とチェックリスト・Done の連動 |
| spec/todo-tab-merge.md | スケジュール画面への集約・タスク追加・プロジェクト候補の自動提案・一括操作 |
| spec/gantt-project-improvements.md | ガント・リストの改善 11 項目（完了・Done の確認、待ちの超過日数、見出しの並び替え、プロジェクト種別の廃止、状態の色など） |
| spec/closed-projects-readonly.md | 完了・中止したプロジェクトの読み取り専用化（「すべて」から外す・タスクの編集禁止・今日と週の候補から外す） |
| spec/done-lock.md | Done のタスクの読み取り専用化（メモ・状態・削除は使える。作業中の欄のチェックだけ例外） |
| spec/remove-cancelled.md | プロジェクトの「中止」とタスクの「Cancelled」の廃止（旧い値は読み込み時に「完了」「Done」として扱う） |
| spec/daily-tab.md | スケジュールタブの日表示の作り替え（1 日の列＋右の領域）・会議を手で足す入口の廃止・日表示を既定にする |
| spec/input-forms.md | スケジュールの入力欄の作り替え（開始・長さ・終了が連動する時刻の部品・削除の置き場と確認・行の「外す」・「今日の分を完了」の廃止と完了の 1 本化） |
| spec/start-stop.md | 「この日の予定」（旧「この日のタスク」）とタイムスケジュールの開始・終了・取り消す（作業中は 1 つ）・予定変更と実績修正・会議の行（開始・終了・実績修正・参加しない・会議の設定）・週表示の「選んだ日の予定」 |
| spec/forms-inline.md | 「この日の予定」の行・欄の作り替え（「完了」の廃止・実績修正と予定変更のその場入力・作業中の行の下の欄＝チェックリスト・状態の選択・取り消す・会議の枠の ▶） |

| spec/day-timeline.md | スケジュール日表示の統合（「この日の予定」の列をなくし、時間軸を幅いっぱいに広げて、枠の中にボタン・遅れの札を置く・重なる枠は横の列・予定変更と実績修正は浮かぶカード・作業中の欄は右の列の上） |

## ADR（なぜそう決めたか）
| 文書 | 決定 |
|---|---|
| adr/0001-setproject-in-requests.md | 依頼の操作に `setProject` を足す |
| adr/0002-merge-todo-into-schedule.md | ToDo タブをなくし、スケジュール画面の右の列へ集約する |
| adr/0003-remove-project-type.md | プロジェクト種別を廃止し、既存データの `type` は触らない |

## 実装計画（どの順で作るか）
| 文書 | 内容 |
|---|---|
| plans/day-timeline.md | スケジュール日表示の統合（案 B）の実装 |

完了した計画は `plans/archive/` にある（台帳には載せない）。

開発者向けの仕様と設計判断は、[development.md](development.md) と `development/` にある。
