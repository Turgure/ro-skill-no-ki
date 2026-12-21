  <main class="frame site-layout" aria-busy="true">
    <div class="family-content">
      <section class="tree-area" aria-label="スキルツリー">
        <div class="tree-tools">
          <label for="skill-search">スキルを検索</label>
          <input id="skill-search" type="search" autocomplete="off">
          <div class="connection-key" aria-label="接続線の凡例"><span class="key-base">職内</span><span class="key-cross">上位職への派生</span><span class="key-prerequisite">前提</span><span class="key-dependent">派生</span></div>
          <details class="guide"><summary>操作方法</summary><p>カードにカーソルを合わせると、前提と派生の線が強調されます。スキル名で詳細を開き、丸でLvを指定します。アイコンでLv0に戻せます。</p></details>
        </div>
        <p id="tree-loading" role="status" hidden>スキルツリーを読み込んでいます…</p>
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
  <aside id="inspector" class="inspector" aria-label="スキルの説明" hidden></aside>
  <dialog id="skill-details" closedby="any" aria-label="スキルの詳細">
    <form method="dialog" class="dialog-bar"><button type="submit">閉じる</button></form>
    <div id="dialog-inspector"></div>
  </dialog>
