状態: 採用

# 0004 タスクの Cancelled を、状態として復活させる（プロジェクトの「中止」は復活しない）

## 背景

タスクの Cancelled とプロジェクトの「中止」は、`docs/spec/remove-cancelled.md` で、「やめたものは削除する。代わりの状態は作らない」として廃止した。旧い値は、読み込みで Done・「完了」に読み替えた。

利用者が、Done（やり終えた）と、やめたタスクを区別したいと依頼した（「タスクの Cancel を用意」）。

## 決定

タスクの状態に Cancelled を戻す（To Do・In Progress・Waiting・Done・Cancelled の 5 つ）。Cancelled → Done の読み替えはやめる。プロジェクトの「中止」は復活しない（読み替えは「完了」のまま）。

- `isClosed` は Done・Cancelled、`isCancelled` は Cancelled だけ。Done 固有の規則（完了日・未チェックの確認・定例の次回・完了の提案）は Done だけに残す。
- Cancelled は、消化率の分母・今日と週の候補・優先順位に入れない。稼働には、過去の実績の区間だけを数える。
- ロックは Done と同じ範囲（メモ・状態・削除・選択は使える）。後から戻せる。
- Excel の WBS の中止・キャンセルの行は、Cancelled で取り込む。

## 見送った案

- 状態は増やさず、「やめる」操作で Done にして、印のフラグで区別する: データ形式に項目が増え、Done の判定にフラグの見落としの余地が残る。
- Cancelled を Done と同じに数える: やめたタスクで進捗が上がり、区別する目的が薄れる。
- プロジェクトの「中止」も復活させる: 依頼にない。完了したプロジェクトの規則を広げる必要がある。

## 結果

- 廃止の間に、読み替えて保存した Done は、Cancelled に戻らない（手で直す）。
- 詳細な規則と動作確認は、`docs/spec/cancelled-delete-unconfirmed.md` と `docs/development/design-decisions.md`。
