# スキルデータ

`ro-skills.sqlite3` が編集用の原本です。ブラウザは職業別JSONを取得し、スキルDB画面では一覧用JSONを取得します。キーワード検索や詳細の展開時に、説明文とレベル別数値を読み込みます。

## 更新手順

1. SQLiteで `PRAGMA foreign_keys=ON` を設定し、関連する変更をひとつのトランザクションで確定します。
2. リポジトリのルートで `python3 scripts/export-skills.py` を実行します。標準ライブラリだけを使います。
3. `python3 scripts/export-skills.py --check` で配信ファイルとの一致を確認し、SQLiteと生成されたJSONを同じ変更としてコミットします。

| テーブル | 内容 |
| --- | --- |
| `skills`・`skill_levels` | 公式ID、名称、説明、最大Lv、レベルごとの詠唱時間・SP・APなど |
| `learnable_jobs`・`prerequisites` | 公式情報の習得職業、習得条件 |
| `source_pages`・`skill_icons` | 取り込み元の公式ページの表とアイコン |
| `skill_annotations` | スキル詳細の注記、AP回復・消費の表示 |
| `tree_jobs`・`tree_slots`・`tree_prerequisites` | 系統別のJobLv、ツリー上の配置、親スキルと必要Lv |
| `planner_families`・`tree_skill_extras` | プランナーの職業設定、個別の補足データ |
| `catalog_skills`・`catalog_users` | ツリー外スキルの表示順、表示名、使用者分類 |

既存のスキルを移動するときは、ツリーの位置とは独立した `tree_slots.planner_id` を維持してください。共有コードの採番はアプリ側の `data/skill-codes.js` で管理します。

## 移行時の照合

旧JSとSQLiteには同じ1,418件があり、ツリー内の公式IDが1,242件、ツリー外が176件でした。追加57件のIDは元の未登録スキル一覧とも照合しました。名称・最大Lv・系列・説明・効果詳細・習得条件・レベル別数値は全件一致しました。

既存の共通ツリーテーブルに未収録だったドラゴンナイト系の4段階・109マス（スキル57件）と前提関係67件を補いました。注記、使用者分類、表示順なども取り込み、生成結果を旧JSの職業別スキル、配置、前提関係、検索一覧、詳細データと照合しました。
