  <main class="frame catalog" id="catalog">
    <h2>スキルDB</h2>
    <div class="catalog-tools">
      <label>キーワード<input type="search" id="catalog-query" placeholder="スキル名・説明文"></label>
      <label>職業系統・使用者分類<select id="catalog-group"><option value="">すべて</option></select></label>
      <label>職業・使用者名<input type="search" id="catalog-job" list="catalog-job-options" placeholder="例　ソーサラー、セラ" autocomplete="off"></label>
      <datalist id="catalog-job-options"></datalist>
      <label>系列<select id="catalog-kind"><option value="">すべて</option><option value="ACTIVE">アクティブ</option><option value="PASSIVE">パッシブ</option></select></label>
      <label>変更時期<select id="catalog-changes"><option value="">すべて</option><option value="30">過去30日間</option><option value="90">過去90日間</option><option value="all">履歴あり</option></select></label>
    </div>
    <details hidden id="detail-filters">
      <summary>詳細検索<span id="detail-selected"></span></summary>
      <div class="catalog-tools" id="detail-fields"></div>
      <div class="filter-help"><span>装備・スキル・Lvで攻撃属性が変わる場合は「属性変動」でも検索できます。複数の条件を選ぶと、すべてに一致するスキルを表示します。</span>
        <button type="button" id="detail-clear" disabled>詳細条件をクリア</button>
      </div>
    </details>
    <p id="catalog-notice" role="status" hidden>説明文の検索を利用できません。名称・使用者で絞り込んでいます。 <button type="button" id="retry-search">再試行</button></p>
    <p class="catalog-results" role="status" aria-atomic="true">検索結果 <span id="catalog-count">読み込み中…</span></p>
    <div id="catalog-list"></div>
    <button type="button" id="catalog-more" hidden>さらに表示</button>
    <p id="catalog-empty" hidden>該当するスキルがありません。</p>
  </main>
