# すきるの樹のブラウザテスト

開発環境の「管理 → Playwright」では設定とテストの原文を閲覧できます。実行は開発用の作業ディレクトリで行います。テストごとに新しいブラウザ環境を使い、利用者の保存枠には触れません。

## GitHub Actionsでの実行

作業PR・公開PRとmainへのpushで、Verify release の「Run Playwright on the tested Pages artifact」が本番用の _site をローカル配信して検査します。管理画面は本番に含まれません。3環境の成功件数と合計はログで確認できます。失敗・スキップ・実行漏れやテスト中の配信ファイル変更があると、Pagesへのアップロードを停止します。

## 設定の見方

- playwright.config.mjs で対象ブラウザ、画面サイズ、タイムアウト、失敗時の記録方法を設定します。
- package.json で実行コマンドと Playwright のバージョン、package-lock.json で依存関係の固定内容を確認できます。
- 無印は PC の Chromium、@mobile は Pixel 7 相当の Chromium と iPhone 13 相当の WebKit、@all は全3環境で実行します。実機固有の長押しメニューなどは別途確認してください。
- 2件ずつ並行で実行します。1件の制限時間は30秒で、自動再試行はありません。

## ファイル別の確認範囲

- basic.spec.mjs　職業選択、前提スキル、ポイント、履歴、検索、開発用の管理リンク
- comparison.spec.mjs　初期状態、A/Bの切り替え、上書き・削除後の差分、JobLv
- save-load.spec.mjs　保存番号、上書き、複製、読み込みと再開
- multi-tab.spec.mjs　別タブとの同期、競合、読み取り障害からの復帰
- backup.spec.mjs　バックアップの出力、復元、キャンセル、不正データの拒否
- sharing.spec.mjs　共有用URL、貼り付けの失敗や遅延
- preview.spec.mjs　前提・返却ポイントの予告、移動、長押し
- overview.spec.mjs　全体表示の差分、接続線と編集状態
- visual.spec.mjs　表示範囲、メニュー、モーダル位置、編集の取り消し前後の画像一致
- helpers.mjs　共通操作、テスト用の構成、ローカルファイル読み込み

## 実行手順

Node.js 24、npm、Python 3 を用意します。設定・テスト・依存関係は tests/e2e/ にまとめています。初回はリポジトリ直下で次の手順を実行します。

    cd tests/e2e
    npm ci
    npx playwright install --with-deps chromium webkit
    cd ../..

開発元で実行する場合

    node scripts/prepare-dev.mjs
    npm --prefix tests/e2e run e2e

GitHub用の原本で実行する場合は、source/README.md の手順で _site を生成してから実行します。管理画面のテストは開発版限定です。

    PW_SITE_DIR=_site npm --prefix tests/e2e run e2e

対象を絞る場合は tests/e2e/ に移動して実行できます。

    cd tests/e2e
    npm run e2e -- --list
    npm run e2e -- --project=android
    npm run e2e -- comparison.spec.mjs
    npm run e2e -- -g 上書き

通常はリポジトリ直下の out を一時配信します。ローカル配信が使えない場合は PW_OFFLINE=1 npm run e2e で生成ファイルを直接ブラウザに渡します。配信サーバーの挙動は確認対象外です。PW_CHROMIUM と PW_WEBKIT で実行ファイルの場所を指定できます。

## 結果の見方

tests/e2e/ で npm run e2e:report を実行すると、直近のローカルHTMLレポートが開きます。失敗した操作はスクリーンショットとトレースで確認できます。画像一致のテストは同じ実行内で編集前と取り消し後を比較します。過去のリリースとの比較は行いません。
管理画面の coverage.txt は開発ビルド時の Node.js テストによる行・分岐・関数の実行率です。npm run coverage で再計測できます。ブラウザのテスト結果や実行率は含みません。
