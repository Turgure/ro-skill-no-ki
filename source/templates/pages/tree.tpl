  <main class="frame site-layout" aria-busy="true">
    <div class="family-content">
      <section class="tree-area" aria-label="スキルツリー">
        <div class="tree-tools">
          <label class="search-label" for="skill-search">スキルを検索</label>
          <span class="compact-job" aria-hidden="true">{{jobName}}</span>
          <input id="skill-search" type="search" aria-label="スキルを検索" placeholder="スキルを検索" autocomplete="off">
          <div class="connection-key" aria-label="接続線の凡例"><span class="key-base">職内</span><span class="key-cross">上位職への派生</span><span class="key-prerequisite">前提</span><span class="key-dependent">派生</span></div>
          <details class="guide"><summary>操作方法</summary><p>上部の四つのマスで全体表示を開き、スキルを選ぶと編集位置に移動します。「セーブ・ロード」で構成の保存や呼び出し、「⋯」で共有用URLのコピー、対応端末での画像付き共有、構成比較、バックアップ・復元、リセットができます。受け取った共有用URLはそのまま開いてください。<br>スキル名で詳細を開き、丸でLvを指定します。スキルアイコンでLv0に戻せます。丸やアイコンにカーソルを合わせるか、スマホで長押しすると、変更前にポイントと影響を確認できます。長押し後は指を離してもLvは変わりません。Ctrl+Zで元に戻し、Ctrl+Yでやり直せます。</p></details>
        </div>
        <p id="tree-loading" role="status" hidden>スキルツリーを読み込んでいます…</p>
        <p id="share-status" role="status" aria-atomic="true"></p>
        <p id="plan-error" role="alert"></p>
        <div id="draft-conflict" hidden>
          <div role="alert">
            <strong>別のタブでスキル構成が保存されたため、このタブの自動保存を一時停止しました。</strong>
            <div>両方残すには、先に「セーブ・ロード」でこのタブの構成を空き枠に保存してから、別のタブの構成を読み込んでください。</div>
          </div>
          <button id="draft-use-other" type="button">別のタブの構成を読み込む</button>
          <button id="draft-use-current" type="button">このタブの構成で上書きする</button>
        </div>
        <p id="no-results" class="no-results" hidden>該当するスキルがありません。</p>
        <div id="tree"><canvas id="cross-connections" class="connections" aria-hidden="true"></canvas></div>
      </section>
    </div>
  </main>
  <aside id="impact" aria-label="変更プレビュー" hidden>
    <div id="impact-summary" role="status" aria-atomic="true"></div>
    <button type="button" id="impact-close" aria-label="プレビューを閉じる">×</button>
    <div id="impact-list"></div>
  </aside>
  <section id="comparison" aria-label="構成比較" hidden>
    <div class="comparison-bar">
      <button type="button" id="comparison-toggle" aria-controls="comparison-body" aria-expanded="true" aria-describedby="comparison-help">差分一覧</button>
      <button type="button" id="comparison-end" aria-label="構成比較を閉じる" title="構成比較を閉じる">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <div id="comparison-body">
      <div class="comparison-sources">
        <div class="comparison-source">
          <label for="source-a">A</label>
          <select id="source-a" aria-label="構成A"></select>
          <div class="comparison-url" id="link-a" hidden>
            <input id="url-a" aria-label="構成Aの共有用URL" type="url" placeholder="共有用URL" autocomplete="off" spellcheck="false" maxlength="4096">
            <button type="button" id="paste-a" aria-label="構成AのURLを貼り付け">貼り付け</button>
          </div>
        </div>
        <div class="comparison-source">
          <label for="source-b">B</label>
          <select id="source-b" aria-label="構成B"></select>
          <div class="comparison-url" id="link-b" hidden>
            <input id="url-b" aria-label="構成Bの共有用URL" type="url" placeholder="共有用URL" autocomplete="off" spellcheck="false" maxlength="4096">
            <button type="button" id="paste-b" aria-label="構成BのURLを貼り付け">貼り付け</button>
          </div>
        </div>
        <button type="button" id="comparison-swap" aria-label="AとBを入れ替え" title="AとBを入れ替え">
          <svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h13l-4-4m9 12H8l4 4"/></svg>
          入替
        </button>
      </div>
      <p id="comparison-notice" role="status" hidden></p>
      <p id="comparison-help" hidden></p>
      <div id="comparison-list"></div>
    </div>
  </section>
  <dialog id="tree-overview" aria-labelledby="overview-title" aria-describedby="overview-guide" closedby="any">
    <div class="overview-head">
      <form method="dialog" class="dialog-bar">
        <h2 id="overview-title">全体表示</h2>
        <button type="submit" autofocus>閉じる</button>
      </form>
      <p id="overview-guide">スキルを選ぶと編集位置に移動します。</p>
    </div>
    <div id="overview-map"><canvas class="connections" aria-hidden="true"></canvas></div>
    <aside id="overview-preview" class="inspector" role="tooltip" hidden></aside>
  </dialog>
  <dialog id="image-dialog" aria-labelledby="image-title">
    <form method="dialog" class="saves-heading"><h2 id="image-title">構成を共有</h2><button>閉じる</button></form>
    <label id="image-option"><input type="checkbox" id="attach-overview" autocomplete="off" checked>全体表示の画像を添付</label>
    <p id="image-notice" role="status"></p>
    <div class="image-scroll" hidden tabindex="0" aria-label="画像プレビュー"><img id="image-preview" alt=""></div>
    <button id="image-send" type="button" disabled>画像付きで共有</button>
  </dialog>
  <aside id="inspector" class="inspector" aria-label="スキルの説明" hidden></aside>
  <dialog id="skill-details" closedby="any" aria-label="スキルの詳細">
    <form method="dialog" class="dialog-bar"><button type="submit">閉じる</button></form>
    <div id="dialog-inspector"></div>
  </dialog>
