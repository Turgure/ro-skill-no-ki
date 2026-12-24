  <main class="frame chooser" id="chooser">
    <a id="resume" hidden>
      <svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4a1 1 0 0 1 1.5-.86l13 8a1 1 0 0 1 0 1.72l-13 8A1 1 0 0 1 6 20Z"/></svg>
      <span>編集中の構成を再開</span>
      <strong id="resume-name"></strong>
    </a>
    <div class="job-toolbar">
      <h2 id="job-selection">職業選択</h2>
{{saveButton}}
    </div>
    <div class="career-groups">
{{careers}}
    </div>
    <section class="home-saves" aria-labelledby="saved-title">
      <div class="saved-heading">
        <h2 id="saved-title">保存したスキル構成 <small id="saved-count"></small></h2>
        <select id="saved-filter" aria-label="保存した構成を職業で絞り込む" hidden></select>
      </div>
      <p id="saved-note" role="status"></p>
      <button id="saved-retry" type="button" hidden>保存枠を再読み込み</button>
      <ul id="saved-list"></ul>
    </section>
  </main>
