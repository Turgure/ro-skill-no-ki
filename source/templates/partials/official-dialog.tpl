  <dialog id="official-import" aria-labelledby="official-title" closedby="any">
    <div class="saves-heading">
      <h2 id="official-title">公式URLから読み込む</h2>
      <button type="button" id="official-close" aria-label="閉じる">
        <svg class="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <form novalidate>
      <label for="official-url">RO公式スキルシミュレーターのURL</label>
      <div class="import-row">
        <input id="official-url" autofocus type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
          aria-describedby="official-note official-status" placeholder="https://rotool.gungho.jp/character_skill_tree/…">
        <button type="submit" disabled>ツリーを開く</button>
      </div>
      <p id="official-status" role="status" aria-live="polite"></p>
      <p id="official-note">JobLv上限は初期値を使用します。転生設定は引き継ぎません。</p>
    </form>
  </dialog>
