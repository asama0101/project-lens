# docs 台帳

## SPEC（今、何がどう動くべきか）
| 文書 | 内容 |
|---|---|
| spec/external-command-timeout.md | 外部コマンド（Python・pip）のタイムアウト |
| spec/actual-checklist-done.md | 実績の入力とチェックリスト・Done の連動 |
| spec/todo-tab-merge.md | スケジュール画面への集約・タスク追加・プロジェクト候補の自動提案・ボードと一括操作 |

## ADR（なぜそう決めたか）
| 文書 | 決定 |
|---|---|
| adr/0001-setproject-in-requests.md | 依頼の操作に `setProject` を足す |
| adr/0002-merge-todo-into-schedule.md | ToDo タブをなくし、スケジュール画面の右の列へ集約する |

## 実装計画（どの順で作るか）
| 文書 | 内容 |
|---|---|
| plans/todo-tab-merge.md | スケジュール画面への集約・タスク追加・プロジェクト候補の自動提案の実装 |

開発者向けの仕様と設計判断は、[development.md](development.md) と `development/` にある。
