<!doctype html>
<html lang="ja" data-environment="{{environment}}" data-page="{{page}}"{{jobAttribute}}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content">
  <meta name="theme-color" content="#101c22">
  <meta name="description" content="{{description}}">
  <link rel="icon" href="{{root}}assets/images/site/favicon.ico?v=skill-nodes" sizes="16x16 32x32 48x48">
  <link rel="apple-touch-icon" href="{{root}}assets/images/site/site-icon.png?v=skill-nodes">
  <title>{{title}}</title>
  <script src="{{root}}assets/js/ui/theme.js?view=toolbar"></script>
{{styles}}
  <link rel="preload" href="{{root}}data/families.json" as="fetch" crossorigin>
  <script src="{{root}}assets/js/entry.js?view=url" type="module"></script>
{{preload}}</head>
<body>
  <header class="masthead">
    <div class="frame headline">
      <div class="title-row">
        <div class="family-menu">
          <button type="button" class="menu-toggle" id="family-toggle" aria-label="メニュー" title="メニュー" aria-controls="family-nav" aria-expanded="false">
            <span class="menu-icon" aria-hidden="true"></span>
          </button>
          <nav class="families" id="family-nav" aria-label="サイトメニュー" hidden>
            <a class="menu-db-link" id="menu-skill-db" href="{{root}}pages/skills.html"{{skillsCurrent}}>スキルDB</a>
            <section class="menu-section" aria-labelledby="menu-trees">
              <h2 id="menu-trees">職業別スキルツリー</h2>
              <div class="family-links" id="family-links">
{{menu}}
              </div>
            </section>
            <a class="menu-db-link official-menu-link" id="official-tree" href="{{official}}" target="_blank" rel="noopener noreferrer">公式スキルツリー<svg class="tool-icon " aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 4h7v7m0-7L10 14M10 6H4v14h14v-6"/></svg></a>
          </nav>
        </div>
        <h1><a href="{{root}}" title="職業選択へ戻る"><img class="brand-icon" src="{{root}}assets/images/site/site-icon.png?v=skill-nodes" width="32" height="32" alt=""><span class="site-name">すきるの樹</span></a>{{familyTitle}}</h1>
      </div>
{{controls}}      <div class="more-actions">
        <button type="button" class="menu-toggle" id="more-toggle" aria-label="その他の操作" title="その他の操作" aria-controls="more-panel" aria-expanded="false">
          <svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="20" cy="12" r="2"/></svg>
        </button>
        <div id="more-panel" role="group" aria-label="その他の操作" hidden>
{{menuShare}}          <button type="button" id="menu-backup" aria-haspopup="dialog" aria-controls="backup-dialog" disabled><svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 4h18v5H3zM5 9v11h14V9M9 13h6"/></svg>バックアップ・復元</button>
{{menuReset}}        </div>
      </div>
      <button type="button" id="theme-toggle" title="ライトに切り替える" aria-label="ライトに切り替える"><svg class="tool-icon sun" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg><svg class="tool-icon moon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14A8.8 8.8 0 0 1 10 3.5a9 9 0 1 0 10.5 10.5Z"/></svg></button>
    </div>
  </header>

{{content}}
  <footer class="site-footer">
    <div class="frame">
      <nav class="footer-links" aria-label="サイト情報">
        <a href="{{root}}pages/history.html">更新履歴<span id="history-badge" data-release="{{release}}" hidden>未読</span></a>
        <a id="feedback-entry" hidden aria-haspopup="dialog" aria-controls="feedback-dialog" target="_blank" rel="noopener noreferrer">ご意見・お問い合わせ</a>
{{extraFooter}}      </nav>
      <p id="storage-unavailable" role="status" hidden></p>
      <p>本サイトは『ラグナロクオンライン』の非公式ファンサイトです。</p>
      <p lang="en">© Gravity Co., Ltd. &amp; Lee MyoungJin(studio DTDS). All Rights Reserved.<br>Published by GungHo Online Entertainment, Inc.</p>
      <p>当コンテンツの再利用（再転載・配布など）は、禁止しています。</p>
    </div>
  </footer>
  <dialog id="feedback-dialog" aria-label="ご意見・お問い合わせ" closedby="none">
    <form method="dialog" class="dialog-bar">
      <button id="feedback-fold" type="button" aria-expanded="true" aria-controls="feedback-form">折りたたむ</button>
      <a target="_blank" rel="noopener noreferrer">別タブで開く</a>
      <button autofocus>閉じる</button>
    </form>
    <iframe id="feedback-form" title="お問い合わせフォーム" referrerpolicy="no-referrer"></iframe>
  </dialog>
{{dialogs}}</body>
</html>
