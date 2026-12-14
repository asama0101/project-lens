# docs 台帳

## SPEC（今、何がどう動くべきか）
| 文書 | 内容 |
|---|---|
| spec/external-command-timeout.md | 外部コマンド（Python・pip）のタイムアウト |
| spec/actual-checklist-done.md | 実績の入力とチェックリスト・Done の連動 |
| spec/todo-tab-merge.md | スケジュール画面への集約・タスク追加（入力欄は窓に変わった。`add-popup-workload-actuals.md`）・プロジェクト候補の自動提案・一括操作 |
| spec/gantt-project-improvements.md | ガント・リストの改善 11 項目（完了・Done の確認、待ちの超過日数、見出しの並び替え、プロジェクト種別の廃止、状態の色など） |
| spec/closed-projects-readonly.md | 完了・中止したプロジェクトの読み取り専用化（「すべて」から外す・タスクの編集禁止・今日と週の候補から外す。稼働タブとスケジュールの「実績修正」の実績の操作だけ例外） |
| spec/done-lock.md | Done のタスクの読み取り専用化（メモ・状態・削除は使える。作業中の欄・帯のチェックと、稼働タブ・スケジュールの「実績修正」の実績の操作だけ例外） |
| spec/remove-cancelled.md | プロジェクトの「中止」とタスクの「Cancelled」の廃止（プロジェクトの「中止」は読み込み時に「完了」として扱う。タスクの Cancelled は `cancelled-delete-unconfirmed.md` が復活させた） |
| spec/daily-tab.md | スケジュールタブの日表示の作り替え（1 日の列＋右の領域）・会議を手で足す入口の廃止・日表示を既定にする |
| spec/input-forms.md | スケジュールの入力欄の作り替え（開始・長さ・終了が連動する時刻の部品・削除の置き場と確認・行の「外す」・「今日の分を完了」の廃止と完了の 1 本化） |
| spec/start-stop.md | 「この日の予定」（旧「この日のタスク」）とタイムスケジュールの開始・終了・取り消す（作業中は 1 つ）・予定変更と実績修正・会議の行（開始・終了・実績修正・参加しない・会議の設定）・週表示の「選んだ日の予定」 |
| spec/forms-inline.md | 「この日の予定」の行・欄の作り替え（「完了」の廃止・実績修正と予定変更のその場入力・作業中の行の下の欄＝チェックリスト・状態の選択・取り消す・会議の枠の ▶） |
| spec/day-timeline.md | スケジュール日表示の統合（「この日の予定」の列をなくし、時間軸を幅いっぱいに広げて、枠の中にボタン・遅れの札を置く・重なる枠は横の列・予定変更と実績修正は浮かぶカード・作業中は時間軸の上の帯・枠のボタンは乗せたときだけ・候補は理由の組・予定の時間は「開始の時間です」の帯・赤い線は 15 分ごとに更新） |
| spec/add-popup-workload-actuals.md | 「＋ 追加」（タスク追加・プロジェクトを追加）を窓にしてタブを移さない・稼働タブの実績の追加・変更・削除（Done と完了したプロジェクトの実績も）・進捗の言葉（チェック・進捗率・消化率） |
| spec/cancelled-delete-unconfirmed.md | タスクの Cancelled の復活（分母・候補から外す・Done と同じロック）・削除の 2 度押し（押した場所で「削除する」に変わる）・未確認の枠の斜線の地 |
| spec/audit-followups.md | 監査の指摘への対応（見張りの読み取り失敗の知らせ・控えの一時名・画面の保存の自動確認） |
| spec/calendar-filter-settings.md | 予定表の取り込みの除外設定（自分のメールアドレス・名前・会議室の言葉・除外する件名の言葉）を、設定タブで管理する（個人ファイルの設定へ移す。`server`・`listTool` は `/project-lens:mcp` のまま） |
| spec/gantt-collapse.md | ガント・リストの見出し（大項目 ▸ 中項目）の折りたたみ（畳んだガントの行に期間のまとめバー・配下がすべて Done・Cancelled の見出しは読み込み時に畳む・状態は画面だけ） |
| spec/toolbar-tidy.md | ガント・リストの上の帯（チップをなくし 1 行に）・ガントの表示の設定（表の上の 1 行）・プロジェクトの見出し（稼働・すべて畳む・編集するを「⋯」へ）の整理 |
| spec/kanban-critical-path-memo.md | 開始日を「実施したい日」として週の候補に載せる（今週に開始）・タブ「かんばん」・クリティカルパスの図・プロジェクトのメモ・「使い方」の窓（完了条件の欄は足さない） |
| spec/concurrent-sessions.md | 見張りの二重起動の防止（「見ている印」の時刻で判定・待って取り直す・`started` のイベント）と、vault-inbox の watch との同時実行（自分の Monitor だけを扱う） |

## ADR（なぜそう決めたか）
| 文書 | 決定 |
|---|---|
| adr/0001-setproject-in-requests.md | 依頼の操作に `setProject` を足す |
| adr/0002-merge-todo-into-schedule.md | ToDo タブをなくし、スケジュール画面の右の列へ集約する |
| adr/0003-remove-project-type.md | プロジェクト種別を廃止し、既存データの `type` は触らない |
| adr/0004-restore-task-cancelled.md | タスクの Cancelled を状態として復活させる（プロジェクトの「中止」は復活しない） |
| adr/0005-start-date-as-planned-day.md | 開始日を「実施したい日」として使い、完了条件の欄は足さない |
| adr/0006-watch-mark-prevents-double-watch.md | 見張りの二重起動を、「見ている印」の時刻で防ぐ |

## 実装計画（どの順で作るか）
| 文書 | 内容 |
|---|---|
| plans/concurrent-sessions.md | spec/concurrent-sessions.md の実装（印の判定 → `wait` の `started`・`already_running` → 印の書き込みの試し直し → 手順書 → 文書 → 手での確認） |

完了した計画は `plans/archive/` にある（台帳には載せない）。

開発者向けの仕様と設計判断は、[development.md](development.md) と `development/` にある。
