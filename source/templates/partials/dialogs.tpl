  <dialog id="saves-dialog" aria-labelledby="saves-title" closedby="any">
    <form class="saves-heading" method="dialog">
      <h2 id="saves-title">保存した構成</h2>
      <span id="plan-state" role="status" hidden></span>
      <button type="submit" aria-label="閉じる" title="閉じる" class="save-close">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </form>
    <div id="save-body">
      <div id="save-modes" role="group" aria-label="操作の切り替え">
        <button type="button" id="mode-save" aria-pressed="true">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>セーブ
        </button>
        <button type="button" id="mode-load" aria-pressed="false">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>ロード
        </button>
        <button type="button" id="mode-manage" aria-pressed="false">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2.5"/><circle cx="16" cy="17" r="2.5"/></svg>管理
        </button>
      </div>
      <div id="save-fields">
        <div class="slot-filters">
          <div>
            <label for="save-filter">職業で絞り込む</label>
            <select id="save-filter"></select>
          </div>
          <div id="sort-field" hidden>
            <label for="slot-sort">並び順</label>
            <select id="slot-sort">
              <option value="number">番号順</option>
              <option value="newest">新しい順</option>
              <option value="oldest">古い順</option>
            </select>
          </div>
        </div>
        <input id="slot-search" type="search" autocomplete="off" aria-label="メモで検索" placeholder="メモで検索" hidden>
        <div class="slot-destination">
          <div>
            <div class="slot-caption">
              <label for="save-slot" id="slot-label">保存枠</label>
              <small id="save-date"></small>
            </div>
            <select id="save-slot"></select>
          </div>
          <div id="save-number-field" hidden>
            <label for="save-number">保存番号</label>
            <input id="save-number" type="text" inputmode="numeric" maxlength="4" placeholder="1〜9999" autocomplete="off" aria-describedby="save-status">
          </div>
        </div>
        <div id="slot-pager" role="group" aria-label="保存枠のページ切り替え" hidden>
          <button type="button" id="slot-prev" aria-controls="save-slot">前へ</button>
          <span id="slot-range" role="status"></span>
          <button type="button" id="slot-next" aria-controls="save-slot">次へ</button>
        </div>
        <label id="memo-label" for="save-memo">メモ <span class="optional">任意</span></label>
        <textarea id="save-memo" rows="2" placeholder="例　ボス戦用、支援スキル優先"></textarea>
        <p id="memo-preview" hidden></p>
        <div class="save-actions" id="tree-save-actions" hidden>
          <button type="button" id="write-slot" class="save-primary">セーブ</button>
        </div>
        <div class="save-actions" id="load-actions" hidden>
          <button type="button" id="load-slot" class="save-primary">ロード</button>
        </div>
        <div class="save-actions" id="memo-actions" hidden>
          <button type="button" id="discard-memo">変更を戻す</button>
          <button type="button" id="edit-slot" class="save-primary">メモを保存</button>
        </div>
        <div id="copy-options" hidden>
          <label for="copy-target">複製先の番号</label>
          <input id="copy-target" type="text" inputmode="numeric" maxlength="4" placeholder="1〜9999" autocomplete="off" aria-describedby="save-status">
        </div>
        <div class="save-actions" id="copy-actions" hidden>
          <button type="button" id="cancel-copy">キャンセル</button>
          <button type="button" id="confirm-copy" class="save-primary">複製する</button>
        </div>
        <div class="save-actions" id="slot-management" hidden>
          <button type="button" id="copy-slot">複製</button>
          <button type="button" id="delete-slot">削除</button>
        </div>
      </div>
    </div>
    <div id="save-confirm" hidden>
      <p id="confirm-text"></p>
      <p id="confirm-note"></p>
      <div class="save-actions">
        <button type="button" id="cancel-action">キャンセル</button>
        <button type="button" id="save-first" hidden>セーブする</button>
        <button type="button" id="confirm-action"></button>
      </div>
    </div>
    <p id="save-status" role="status"></p>
    <button type="button" hidden id="retry-slots">保存枠を再読み込み</button>
  </dialog>
  <dialog id="backup-dialog" aria-labelledby="backup-title">
    <form class="saves-heading" method="dialog">
      <h2 id="backup-title">バックアップ・復元</h2>
      <button type="submit">閉じる</button>
    </form>
    <p>セーブした構成とメモをまとめて端末に保存します。空き枠と自動保存中の構成は含まれません。</p>
    <button type="button" id="export-backup">JSONファイルを保存</button>
    <h3>ファイルから復元</h3>
    <p>ファイルにある構成を同じ番号の枠に戻します。上書きする枠は復元前に確認できます。ほかの枠と自動保存中の構成は変わりません。</p>
    <label for="backup-file">バックアップファイル（JSON）</label>
    <input id="backup-file" type="file" accept=".json,application/json">
    <p id="backup-status" role="status"></p>
    <ol id="backup-preview" aria-label="復元する保存枠" hidden></ol>
    <button type="button" id="apply-backup" hidden>復元する</button>
    <button type="button" id="cancel-backup" hidden>キャンセル</button>
  </dialog>
