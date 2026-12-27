  <main class="frame chooser" id="chooser">
    <a id="release-notice" href="pages/history.html" hidden>
      <span class="release-tag">新着</span>
      <strong>{{release}}</strong>
      <span class="release-headline">{{headline}}</span>
      <span class="release-link">更新履歴を見る<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 3 5 5-5 5"/></svg></span>
    </a>
    <a id="resume" hidden>
      <svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4a1 1 0 0 1 1.5-.86l13 8a1 1 0 0 1 0 1.72l-13 8A1 1 0 0 1 6 20Z"/></svg>
      <span>編集中の構成を再開</span>
      <strong id="resume-name"></strong>
    </a>
    <div class="job-toolbar">
      <h2 id="job-selection">職業選択</h2>
{{saveButton}}
{{menuImport}}
    </div>
    <div class="career-groups">
{{careers}}
    </div>
  </main>
