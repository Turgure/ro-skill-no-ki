  <dialog id="saves-dialog" aria-labelledby="saves-title" closedby="any">
    <form class="saves-heading" method="dialog">
      <h2 id="saves-title">セーブ・ロード</h2>
      <button type="submit">閉じる</button>
    </form>
    <p id="saves-family"></p>
    <label for="save-slot">保存枠</label>
    <select id="save-slot"></select>
    <label for="save-memo">メモ（任意）</label>
    <textarea id="save-memo" rows="3" placeholder="例　ボス戦用、支援スキル優先"></textarea>
    <div class="save-actions">
      <button type="button" id="write-slot">セーブ</button>
      <button type="button" id="load-slot">ロード</button>
      <button type="button" id="delete-slot">削除</button>
    </div>
    <div id="save-confirm" hidden>
      <p id="confirm-text"></p>
      <button type="button" id="confirm-action"></button>
      <button type="button" id="cancel-action">キャンセル</button>
    </div>
    <p id="save-status" role="status"></p>
    <button type="button" hidden id="retry-slots">保存枠を再読み込み</button>
  </dialog>
  <dialog id="share-dialog" aria-labelledby="share-title">
    <div class="saves-heading">
      <h2 id="share-title">共有用URLから読み込む</h2>
      <form method="dialog"><button>閉じる</button></form>
    </div>
    <div id="share-export" hidden>
      <span class="field-caption" id="url-output-caption">共有用URL</span>
      <div class="share-row">
        <input type="text" id="url-output" aria-labelledby="url-output-caption" readonly spellcheck="false">
        <button type="button" id="url-copy">URLをコピー</button>
      </div>
    </div>
    <form id="share-import">
      <span class="field-caption" id="share-input-caption">共有用URLを貼り付け</span>
      <div class="share-row">
        <input type="text" id="share-input" inputmode="url" aria-labelledby="share-input-caption" required autocomplete="off" autocapitalize="none" spellcheck="false">
        <button type="submit">読み込む</button>
      </div>
    </form>
    <p id="share-status" role="status"></p>
  </dialog>
