# すきるの樹のデータ構成と開発手順

以下のパスとコマンドは、GitHubで公開しているリポジトリのルートを基準にしています。スキル情報の原本は `source/ro-skills.sqlite3` です。生成したJSON・PNG・HTMLは再生成時に上書きされます。

## 変更するファイルを選ぶ

| 変更したい内容 | 編集する場所 | 反映先 |
| --- | --- | --- |
| 職業、スキル、習得条件、配置、アイコン | `source/ro-skills.sqlite3` | `data/`、`assets/images/skills/` |
| 共通レイアウト・ページ本文・共通部品 | `source/templates/` | `index.html`、`pages/` |
| 職業画像の割り当て | `source/config/job-portraits.json` | 職業選択画面 |
| 表示や操作、スキル計算 | `source/assets/css/`、`source/assets/js/` | `assets/css/`、`assets/js/` |
| 職業画像とサイト画像 | `source/assets/images/` | `assets/images/` |
| ブラウザテスト | `tests/e2e/` | 設定・パッケージを含めて配信対象外 |
| 自動テスト | `tests/` | `scripts/test-site.mjs` で実行 |

## 動作を確認する

Node.js 24 と Python 3.12 を使います。次の生成と基本テストには追加パッケージが不要です。リポジトリ直下で実行してください。前回の `_site/` が残っている場合は退避してください。

```sh
set -e
export APP_ENV=production
python3 -B tests/test_skill_db.py
node scripts/stage-site.mjs
node scripts/test-site.mjs _site production
```

自動テストでは、スキルの前提条件とポイント計算、共有用URLの読み戻し、保存の競合、通信障害時の表示などを確認します。サンプルデータとメモリ上の保存領域を使い、外部サービスへの送信は行いません。失敗・スキップ・必須ファイルの欠落があれば終了コードは非ゼロになります。

ブラウザテストは `tests/e2e/README.md` の手順を参照してください。npm の作業ディレクトリは `tests/e2e/` です。

`stage-site.mjs` は `_site/` の作成、素材の配置、JSON・画像・HTMLの生成と照合を順に実行します。生成後の再照合はリポジトリ直下で `python3 -B scripts/export-skills.py --site --check` と `APP_ENV=production node scripts/render-pages.mjs --site --check` を実行します。テストもリポジトリ直下から実行してください。

本番配信は `api/`、`assets/`、`data/`、`pages/`、`index.html`、`sitemap.xml` に限定します。SQLite、テンプレート、テスト、生成スクリプト、READMEはGitHubの原本にだけ含めます。

## データや画面を更新する

SQLiteを編集するときは、接続時に `PRAGMA foreign_keys=ON` を設定し、関連する変更をひとつのトランザクションで確定します。編集後は上のコマンドを再実行します。

GitではSQLite、テンプレート、職業画像の対応表、スクリプト、スタイル、画像、テストを管理します。生成した `api/`、`sitemap.xml`、`index.html`、`pages/`、`data/` はコミットしません。画像が変わった場合は画像の差分も確認してください。

## GitHub Pagesへの反映

`release/**` と `main` 向けのPRでは、GitHub Actionsがマージ予定の原本から空の `_site/` に本番用のJSONとHTMLを生成し、整合性チェックと全件テストを行います。PRからは公開しません。`main` への反映時にもう一度生成・検証し、成功した同じ成果物をGitHub Pagesで公開します。Pagesの公開元は GitHub Actions を使用します。

**保存データと共有用URLの互換性**　スキルを移動しても、職業系統ごとの `tree_slots.planner_id` は維持してください。新しいスキルには末尾の番号を割り当てます。画面上の位置と保存用の番号は別々に管理します。

## SQLiteの変更レビュー

GitHub Actions の実行結果で Summary → SQLite 変更レポート を開きます。PRは取り込み先とマージ予定のDB、mainへのpushは第1親と反映後のDBを比較します。既存の生成ステップで最初の書き出し前に実行し、同じ内容をログにも出します。各テーブルの主キーで追加・更新・削除を集計し、更新した列の変更前後を表示します。主キーの変更は削除と追加に分かれます。

明細は先頭100件です。長文は先頭部分とハッシュ、画像はサイズとハッシュで表示します。省略された明細は元のDBを直接比較してください。ローカルでは、次のように取得済みの比較元DBを指定します。

```sh
python3 -B scripts/review_db.py --base /path/to/base.sqlite3
```

`--base` を省略すると現行DBだけを検査します。SQLiteの破損、外部キー、前提条件の循環と必要Lv、JobLv、消費量、ツリー分類、保存用番号を検査します。レベル行は、習得上限と異なる場合があるため、保存済みの公式表の見出しと照合します。比較元がある場合は既存スキルの保存用番号の変更・削除も検出します。検査に失敗すると生成・公開を中止します。テストはメモリ上のコピーを使います。

## SQLiteのテーブル

| テーブル | 内容 |
| --- | --- |
| `skills`・`skill_levels` | 公式ID、名称、説明、最大Lv、レベルごとの詠唱時間・SP・APなど |
| `jobs`・`family_routes` | 職業名・公式の参照先と、系統ごとの転職経路（最終職を含む） |
| `learnable_jobs`・`prerequisites` | 習得職業と職業別の習得条件。job_id は jobs への外部キー |
| `skill_users`・`skill_categories` | ツリー外の使用者、分類と表示順。派生スキルは元の職業も参照 |
| `unresolved_job_links` | 職業名が空欄だった元のリンク。誤った関連付けを防ぐため、元のURLと順序を保存し、職業IDの出力から除外 |
| `skill_release_baselines` | v1.0 公開時点を基準とするスキルと基準日 |
| `skill_checks`・`skill_changes` | 公式資料の確認日、変更日ごとの原文差分と告知URL |
| `source_pages`・`skill_icons` | 取り込み元の公式ページの表とアイコン |
| `skill_annotations` | スキル詳細の注記、AP回復・消費の表示 |
| `tree_jobs`・`tree_slots`・`tree_prerequisites` | 系統別のJobLv、ツリー上の配置、親スキルと必要Lv |
| `planner_families`・`tree_skill_extras` | プランナーの職業設定、個別の補足データ |
| `catalog_skills`・`catalog_users` | ツリー外スキルの表示順、表示名、使用者分類 |

## ゲームデータと参照方法

| ファイル | 内容 |
| --- | --- |
| `data/jobs.json` | 職業IDごとの名前と公式URL |
| `data/families.json` | 系統の slug、最終職の jobId、最終職までの routeIds、公式URL |
| `data/skill-users.json` | 使用者IDごとの categoryId、必要に応じて個別の名前、jobId、公式URL |
| `data/skill-categories.json` | 分類IDごとの名前と表示順（order） |
| `data/jobs/<slug>.json` | 職業別のJobLv上限・下限と、公式スキルIDごとの習得職・前提条件・ポイント消費の有無 |
| `data/skills/<slug>.json` | その系統だけに登場するスキルの定義 |
| `data/skills/shared/*.json` | 複数系統で共有するスキルの定義。全系統共通は common、その他は表示順で最初に登場する系統の一次職ごとに格納 |
| `data/skills/outside.json` | ツリー外のスキル定義。userIds から使用者と分類を参照 |

職業IDは原則として公式の職業別スキル一覧URLのフラグメントを採用しています。バード・ダンサーなど同じURLを共有する職業には個別のIDを割り当てています。表示名を変更する際はマスタの name を更新し、IDを維持します。公式説明文は原文のまま保持します。

`data/skills/` の jobIds は公式情報に記載の習得職業です。ツリーでの習得段階は `data/jobs/<slug>.json` の jobId を参照します。転職経路の routeIds には通常の2次職も含み、ツリーの段階数とは異なる場合があります。例えばメテオストームはアークメイジのツリーでは WIZARD_H に対応します。

ツリー外では userIds → 使用者 → categoryId の順で参照します。個別名のない使用者は分類名、職業に対応する使用者は職業名を表示します。DERIVED は参照先の職業名に分類名を添えて表示し、親職業の順に並べます。装備やギルドは職業として登録しません。

別のアプリで利用する場合は `data/skills/` 配下の JSON を再帰的に読み、公式IDをキーに結合します。各IDの定義は全ファイルを通して1件です。ファイルの所属は習得可否を表しません。職業別に抽出するには `data/jobs/<slug>.json` の `skills` のキーを使います。

例としてメテオストームの公式IDは `WZ_METEOR` です。`data/jobs/wizard.json` の `skills.WZ_METEOR.prerequisites` には、前提スキルの公式IDと必要Lvが入ります。`free` が true のスキルはポイント計算の対象外です。

`levels` の各行は `level`、`fixedCastMs`（固定詠唱）、`variableCastMs`（変動詠唱）、`skillDelayMs`（スキルディレイ）、`cooldownMs`（再使用待機時間）、`spCost`、`apCost` を持ちます。時間はミリ秒です。未記載の値は null、数値の0は0のまま保持します。

## 系列・習得条件・AP

`scripts/skill_rules.py` で、SQLiteの値から次のマスタと構造化データを生成します。SQLiteは読み取り専用で開きます。画面と全文検索では `officialText.type` と `officialText.requirements` の原文を使用します。説明と効果の原文は `description` と `effects` にあります。

| マスタ | スキル側の項目 | 内容 |
| --- | --- | --- |
| `data/skill-types.json` | `typeId` | ACTIVE、PASSIVE、UNKNOWN（系列未記載など） |
| `data/skill-attributes.json` | `attributeIds` | 演奏、合奏、ヒールなどの属性。複数の属性を持てます |
| `data/requirement-types.json` | `requirements[].typeId` | スキル、レベル、クエスト、状態などの条件種別 |
| `data/ap-types.json` | `apTypeId` | GAIN はAP回復、COST はAP消費。AP表示の指定がない場合は省略 |

`requirements` は公式の習得条件を記載順に保持します。前提スキルは `skillId` と `minLevel`、職業別の記述は `appliesToJobId` で表します。同一職業に適用される条件を合わせて参照し、別職業の条件を同時に要求しません。記載のない職業の習得可否はこの配列から推定できません。実際のスキルツリーでポイントを計算するときは、引き続き職業別の `prerequisites` を使います。

複合条件は関連する情報を1件にまとめます。例として `QUEST_CLEAR` の `minJobLevel` はクエストに付記されたJobLvです。`includeFamily` は「○○系」、`grantedByPartyMember` はパーティーメンバーによる付与を示します。解釈できない条件は `TEXT` として原文を保持します。

`levels[].apCost` は公式の消費値で、`levels[].apGain` はAP回復の印と明示的な固定値または全Lvの回復値がそろう場合に出力します。条件付き回復や他者への回復は自己回復量に含めません。未記載の値は0と区別してください。

## 公式確認日とスキルの変更履歴

スキルDBでは説明の末尾に公式確認日を表示します。公式確認日がなく初回公開時から掲載しているスキルには「すきるの樹 公開日」を表示します。公式IDは検索と保存枠の照合に利用します。調整されたスキルは「変更履歴」から原文の変更前後と公式告知を参照できます。保存枠の照合はその端末の手動セーブだけを読み、メモ・編集中の構成・保存データを変更しません。

- `skill_checks` は公式IDごとに、照合した公式個別ページの資料日 `checked_on` と `source_pages.mhtml_sha256` に一致する `source_sha256` を記録します。資料日と原文の裏付けがない場合は行を作りません。
- `skill_release_baselines` は初期の1,303件に限り、v1.0公開日（2026-11-29）を基準日として記録します。後から公式確認日を登録した場合はそちらを優先し、基準日を非表示にします。新規のスキルに基準日は自動設定しません。
- `skill_changes` は公式ID・ゲーム内変更日 `changed_on`・項目 `field` ごとに `previous_value` と `next_value` を原文どおりに保存します。対象は `name`、`max`、`type`、`description`、`effects`、`requirements` です。同じ変更の各項目に共通の公式告知URLを `notice_url` に記録します。告知の内容だけで過去の本文を復元しません。
- 更新時は編集前のDBを保持し、新旧の個別ページから変更された項目だけを追加します。原文・保存資料・確認日・変更履歴は同じトランザクションで更新します。検査処理は最新の変更後の値が現行の原文と、その前の変更後の値が次の変更前の値と一致するかを確認します。
- 初回の登録対象は、日付と内容を照合できた2026年12月1日・6日・15日の公式資料115件です。12月1日と15日の更新前後で原文を照合できた58スキルに履歴があります。12月6日の新規収録は変更と区別します。

詳細JSONには記録がある場合だけ `checkedOn` または `baselineOn` を出力し、両方ない場合は「未確認」と表示します。変更履歴 `revisions` は実際の変更があった場合だけ出力します。検索対象は現在の説明文のままです。変更日による絞り込みには一覧の `changedOn` を使い、日本時間で当日を含めた30日間を「過去30日間」とします。

## サイト用の索引

`data/view/trees/<slug>.json` はツリー配置（slot）と保存・共有用の番号（saveIndex）、`data/view/catalog.json` はスキルDB用の一覧と表示順を持ちます。どちらにも初期表示に必要な名前や最大Lv、詳細データの参照先（group）を含めます。

ツリーの初期表示では職業別の習得条件と配置を読み込みます。詳細表示時には `data/skills/<group>.json` を読み込み、同一ページ内で再利用します。スキルDBのキーワード検索では初回に説明文などの検索用索引 `data/view/search.json` を読み込みます。取得できない間も名前・ID・使用者で検索でき、画面から再試行できます。

## 画面の構成

共通レイアウトは `source/templates/layout.tpl`、各画面の本文は `source/templates/pages/`、共通部品は `source/templates/partials/` にあります。職業画像の対応表は `source/config/job-portraits.json` です。

配信時は `source/assets/` の中身が`assets/` に配置されます。以下は配信時のパスです。

`assets/css/` は機能別に分け、`scripts/render-pages.mjs` でページごとに必要なスタイルを指定します。`assets/js/entry.js` は各画面の起動、`assets/js/shared/` はデータ取得とパス解決、`assets/js/ui/` は共通の画面操作を担当します。ツリーの編集履歴・自動保存・描画は `assets/js/tree/`、保存枠は `assets/js/storage/`、共有用URLは `assets/js/sharing/`、スキルDBの検索は `assets/js/catalog/` で管理します。

## 参考　SQLiteへの移行時に確認した内容

旧JSとSQLiteには同じ1,418件があり、ツリー内の公式IDが1,242件、ツリー外が176件でした。追加57件のIDは元の未登録スキル一覧とも照合しました。名称・最大Lv・系列・説明・効果詳細・習得条件・レベル別数値は全件一致しました。

既存の共通ツリーテーブルに未収録だったドラゴンナイト系の4段階・109マス（スキル57件）と前提関係67件を補いました。注記、使用者分類、表示順なども取り込み、生成結果を旧JSの職業別スキル、配置、前提関係、検索一覧、詳細データと照合しました。

## スキル情報API

仕様原本は source/api/openapi.yaml の1ファイルです。YAML 1.2 のうち JSON と共通の構文で記述し、追加のパーサーなしでビルドします。SQLite からサイトと同時に以下を生成します。

- api/v1/jobs.json で職業IDを確認
- api/v1/jobs/{jobId}/skills.json でその職業のスキルIDを確認
- api/v1/skills/{skillId}.json で1件の詳細を取得
- api/v1/openapi.json は実データから応答例を挿入した定義です。pages/api.html から同じ環境の GET を試せます。

IDは大文字・小文字を区別します。存在しないパスの404本文は配信先に依存します。dataVersion はサイトの更新履歴上のリリース番号です。APIの互換性を区別するパスの v1 とは独立しています。

source/api/vendor は swagger-api/swagger-ui v5.36.0（d157bfe091710f3a21d4c3be55985293d84b6e57）の dist から取得した JS、CSS、付属ライセンスとルートの LICENSE・NOTICE です。JS付属ライセンスの行末空白のみ除去しました。更新時は同じ版の5ファイルをそろえてテストしてください。
