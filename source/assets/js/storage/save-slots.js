import { ensureJobNames, jobNames, listSlots, readSlot, maxSlot, slotNumber, firstAvailable, loadLink, writeSlot, filterJobs, updated, withSlotLock } from "./shared-slots.js?view=modules";

const normalizeMemo = value => value.normalize("NFKC").toLowerCase().trim();

const pageSize = 20;
const maxDigits = String(maxSlot).length;
const rangeError = "保存番号は1〜" + maxSlot + "番で指定してください。";
const fullMessage = "保存枠に空きがありません。不要な構成を管理から削除してください。";
const nonDigit = /[^0-9０-９]/;
const numberText = value => nonDigit.test(value) ? "" : value.normalize("NFKC");

function bindNumberInput(input, button, validate, status) {
  function guard(event, text) {
    if (!text) return;
    if (nonDigit.test(text)) return event.preventDefault();
    // Reject a long paste as a whole before maxlength can turn it into a different number.
    const selected = (input.selectionEnd ?? 0) - (input.selectionStart ?? 0);
    if (input.value.length - selected + text.length > maxDigits) {
      event.preventDefault();
      status.textContent = rangeError;
    }
  }
  function commitInput() {
    // Some IMEs and autofill can skip cancelable beforeinput. Never turn "1.5" into "15".
    if (nonDigit.test(input.value)) input.value = "";
    validate(input, button);
  }
  input.addEventListener("beforeinput", event => {
    if (!event.isComposing) guard(event, event.data);
  });
  input.addEventListener("paste", event => {
    guard(event, event.clipboardData?.getData("text/plain"));
  });
  input.addEventListener("input", event => {
    if (event.isComposing) button.disabled = true;
    else commitInput();
  });
  input.addEventListener("compositionend", commitInput);
  input.addEventListener("focus", () => input.select());
}

function visibleSlots(items, search, order) {
  const query = normalizeMemo(search);
  const matches = items.filter(({ record, raw }) => raw !== null &&
    (!query || (record && normalizeMemo(record.memo).includes(query))));
  if (order === "newest" || order === "oldest") {
    matches.sort((a, b) => {
      const left = a.record?.updatedAt, right = b.record?.updatedAt;
      if (left === right) return a.n - b.n;
      if (!left || !right) return left ? -1 : 1;
      return (left < right ? -1 : 1) * (order === "newest" ? -1 : 1);
    });
  }
  return matches;
}

export function setupSaveSlots({ family, readPlan, restorePlan, getSaveContext, saveState } = {}) {
  const dialog = document.querySelector("#saves-dialog");
  const slot = dialog.querySelector("#save-slot");
  const pager = dialog.querySelector("#slot-pager");
  const previousPage = dialog.querySelector("#slot-prev");
  const nextPage = dialog.querySelector("#slot-next");
  const range = dialog.querySelector("#slot-range");
  let results = [];
  let offset = 0;
  const numberField = dialog.querySelector("#save-number-field");
  const saveNumber = dialog.querySelector("#save-number");
  const filter = dialog.querySelector("#save-filter");
  const search = dialog.querySelector("#slot-search");
  const sort = dialog.querySelector("#slot-sort");
  const sortField = dialog.querySelector("#sort-field");
  const saveFirst = dialog.querySelector("#save-first");
  const date = dialog.querySelector("#save-date");
  const copy = dialog.querySelector("#copy-slot");
  const copyOptions = dialog.querySelector("#copy-options");
  const copyTarget = dialog.querySelector("#copy-target");
  const copyActions = dialog.querySelector("#copy-actions");
  const confirmCopy = dialog.querySelector("#confirm-copy");
  const edit = dialog.querySelector("#edit-slot");
  const memo = dialog.querySelector("#save-memo");
  const save = dialog.querySelector("#write-slot");
  const load = dialog.querySelector("#load-slot");
  const remove = dialog.querySelector("#delete-slot");
  const confirmation = dialog.querySelector("#save-confirm");
  const confirm = dialog.querySelector("#confirm-action");
  const cancel = dialog.querySelector("#cancel-action");
  const status = dialog.querySelector("#save-status");
  const retry = dialog.querySelector("#retry-slots");
  const body = dialog.querySelector("#save-body");
  const fieldsPanel = dialog.querySelector("#save-fields");
  const title = dialog.querySelector("#saves-title");
  const manageMode = dialog.querySelector("#mode-manage");
  const preview = dialog.querySelector("#memo-preview");
  const memoLabel = dialog.querySelector("#memo-label");
  const memoActions = dialog.querySelector("#memo-actions");
  const saveMode = dialog.querySelector("#mode-save");
  const loadMode = dialog.querySelector("#mode-load");
  const saveActions = dialog.querySelector("#tree-save-actions");
  const loadActions = dialog.querySelector("#load-actions");
  const management = dialog.querySelector("#slot-management");
  const discard = dialog.querySelector("#discard-memo");
  let displayed, pending, saveDraft;
  let occupied = new Set();
  let suggestion;
  let noticeTimer;
  const initialMode = family ? "save" : "load";
  let mode = initialMode;
  saveMode.hidden = !family;
  dialog.addEventListener("close", () => {
    if (!dialog.open) results = [];
    if (!family) window.dispatchEvent(new Event("saveschange"));
  });

  function endConfirmation() {
    const wasCopying = pending === "copy";
    pending = null;
    if (wasCopying) renderActions();
    confirmation.hidden = true;
    saveFirst.hidden = true;
    body.hidden = false;
    title.textContent = mode === "save" ? family.name + "の構成" : "保存した構成";
  }

  function renderActions() {
    const saving = mode === "save";
    const managing = mode === "manage";
    const copying = pending === "copy";
    const editingMemo = Boolean(managing && displayed?.record && memo.value !== displayed.record.memo);
    saveMode.setAttribute("aria-pressed", String(saving));
    loadMode.setAttribute("aria-pressed", String(mode === "load"));
    manageMode.setAttribute("aria-pressed", String(managing));
    saveActions.hidden = !saving;
    numberField.hidden = !saving || displayed?.raw !== null;
    loadActions.hidden = load.hidden = mode !== "load";
    copyOptions.hidden = copyActions.hidden = !copying;
    memoLabel.hidden = memo.hidden = copying || mode === "load" || (managing && !displayed?.record);
    preview.hidden = mode !== "load" || !preview.textContent;
    memoActions.hidden = edit.hidden = discard.hidden = !editingMemo;
    management.hidden = !managing || copying || editingMemo || !displayed?.raw;
    dialog.querySelector("#slot-label").textContent = saving ? "保存先" : copying ? "複製元" : "保存枠";
    search.hidden = sortField.hidden = saving || copying;
    const locked = copying || editingMemo;
    search.disabled = sort.disabled = locked;
    pager.hidden = saving || copying || results.length <= pageSize;
    previousPage.disabled = locked || offset === 0;
    nextPage.disabled = locked || offset + pageSize >= results.length;
    if (displayed) {
      slot.disabled = locked;
      filter.disabled = locked || filter.children.length <= 1;
      saveMode.disabled = loadMode.disabled = locked;
    }
  }

  function switchMode(next) {
    if (mode === next || pending || !memoActions.hidden || (next === "save" && !family)) return;
    if (mode === "save") {
      saveDraft = { number: saveNumber.value, slot: displayed, filter: filter.value, memo: memo.value };
      filter.value = "";
    }
    mode = next;
    fieldsPanel.scrollTop = 0;
    status.textContent = "";
    if (mode !== "save") return refresh(displayed?.n);
    filter.value = saveDraft.filter;
    const previous = saveDraft.slot;
    if (!previous) return refresh(null, true);
    if (!refresh(previous.raw === null ? "new" : previous.n)) return;
    if (displayed?.n === previous.n && displayed.raw === previous.raw) {
      memo.value = saveDraft.memo;
      if (previous.raw === null) {
        saveNumber.value = saveDraft.number;
        checkTarget(saveNumber, save);
      }
    } else if (refresh(null, true)) {
      status.textContent = "保存枠が変更されました。保存先とメモを確認してください。";
    }
  }

  function applySlot(item) {
    if (!item?.record || item.record.job !== family?.slug) return false;
    return restorePlan(item.record.build, { n: item.n, raw: item.raw });
  }

  // Direct links (including the home page) arrive after this job's autosave has loaded.
  function restoreSlot(item) {
    if (!item?.record || item.record.job !== family?.slug || dialog.open) return false;
    const records = listSlots();
    if (records.find(slot => slot.n === item.n)?.raw !== item.raw) return false;
    if (!saveState.render(records)) return applySlot(item);
    resetDialog();
    mode = "load";
    saveDraft = { filter: "", slot: null, memo: "" };
    if (!refresh(item.n) || displayed?.raw !== item.raw || displayed.n !== item.n) return false;
    dialog.showModal();
    ask("load");
    return true;
  }

  function initialNumber(records) {
    const context = getSaveContext();
    const { origin } = context;
    if (origin) {
      if (records.find(slot => slot.n === origin.n)?.raw === origin.raw) return origin.n;
      // Another tab, deletion or a backup restore may have replaced the source.
      context.origin = null;
      status.textContent = "元の保存枠が変更されたため、保存先を選び直しました。番号を確認してください。";
    }
    const build = readPlan();
    if (build === context.resetBuild) return;
    return records.find(({ record }) => record?.job === family.slug && record.build === build)?.n;
  }

  function setUnavailable() {
    for (const control of [filter, search, sort, previousPage, nextPage, slot, saveNumber, memo, save, copy, edit, load, remove, saveMode, loadMode, manageMode]) {
      control.disabled = true;
    }
  }

  function showSlot(item) {
    displayed = item;
    const record = item?.record;
    const empty = item?.raw === null;
    slot.value = empty ? "new" : item ? String(item.n) : "";
    saveNumber.disabled = !empty || suggestion === null;
    if (empty) saveNumber.value = String(suggestion ?? "");
    saveNumber.setAttribute("aria-invalid", "false");
    date.textContent = record ? "更新 " + updated(record) : "";
    memo.value = record?.memo ?? "";
    preview.textContent = record?.memo.trim() ?? "";
    memo.disabled = !item || mode === "load" || (mode === "manage" && !record);
    memo.placeholder = memo.disabled ? "" : "例　ボス戦用、支援スキル優先";
    copy.disabled = !record || suggestion === null;
    edit.disabled = load.disabled = !record;
    load.textContent = record ? item.n + "番をロード" : "ロード";
    remove.disabled = !item || empty;
    save.disabled = !item || (empty && suggestion === null);
    if (suggestion === null && (empty || mode === "manage")) status.textContent = fullMessage;
    save.dataset.empty = String(empty);
    save.textContent = !item ? "セーブ" : empty ? "新規セーブ" : "上書きセーブ";
    saveMode.disabled = loadMode.disabled = manageMode.disabled = false;
    renderActions();
  }

  function renderOptions(records, preferred) {
    const savingMode = mode === "save";
    const options = records.map(({ n, record }) => {
      const label = record ? jobNames.get(record.job) + "　" + (record.memo.trim().replace(/\s+/g, " ").slice(0, 48) || "メモなし")
        : "読み込み不可";
      return new Option(n + "　" + label, String(n));
    });
    // A dedicated value distinguishes a new slot from an existing number even after a concurrent save.
    if (savingMode) options.unshift(new Option("新規作成", "new"));
    if (!options.length) {
      const message = normalizeMemo(search.value) ? "該当する構成はありません" : "保存した構成はありません";
      slot.replaceChildren(new Option(message, ""));
      slot.disabled = true;
      showSlot(null);
      return;
    }
    slot.replaceChildren(...options);
    const chosen = records.find(item => item.n === Number(preferred));
    const useNew = savingMode && (preferred === "new" || !filter.value || !records.length);
    showSlot(chosen ?? (useNew ? { n: null, raw: null, record: null }
      : records.find(item => item.record) ?? records[0]));
  }

  function showPage(start, preferred) {
    const last = Math.max(0, Math.ceil(results.length / pageSize) - 1);
    offset = Math.min(start, last * pageSize);
    const page = results.slice(offset, offset + pageSize);
    const end = page.length > 1 ? "〜" + (offset + page.length) : "";
    range.textContent = results.length > pageSize ? (offset + 1) + end + " / " + results.length + "件" : "";
    renderOptions(page, preferred);
  }

  function movePage(button, step) {
    if (pager.hidden || button.disabled || pending) return;
    status.textContent = "";
    showPage(offset + step * pageSize);
    if (button.disabled) slot.focus();
  }

  function refresh(preferred, opening = false) {
    endConfirmation();
    try {
      const savingMode = mode === "save";
      const all = listSlots();
      saveState?.render(all);
      if (opening && savingMode) {
        filter.value = "";
        preferred = initialNumber(all);
      }
      occupied = new Set(all.map(item => item.n));
      suggestion = firstAvailable(all);
      const filtered = filterJobs(filter, all);
      if (savingMode) {
        results = [];
        renderOptions(filtered, preferred);
      } else {
        results = visibleSlots(filtered, search.value, sort.value);
        const selected = Number(preferred);
        const index = selected ? results.findIndex(item => item.n === selected) : -1;
        // Follow a selected slot after edits or mode changes. Clamp the page after deletion.
        const start = index >= 0 ? Math.floor(index / pageSize) * pageSize : selected ? offset : 0;
        showPage(start, preferred);
      }
      return true;
    } catch {
      setUnavailable();
      saveState?.unavailable();
      retry.hidden = false;
      status.textContent = "このブラウザの保存領域を開けませんでした。";
      return false;
    }
  }

  function chooseCopyTarget() {
    if (pending || management.hidden || copy.disabled || !displayed?.record) return;
    const source = displayed;
    // Re-read all jobs when opening the picker, even with an active job filter.
    status.textContent = "";
    if (!refresh(source.n)) return;
    if (displayed?.n !== source.n || displayed.raw !== source.raw) {
      status.textContent = "複製元が別のタブで更新されました。内容を確認してください。";
      return;
    }
    if (suggestion === null) return;
    copyTarget.value = String(suggestion);
    checkTarget(copyTarget, confirmCopy);
    pending = "copy";
    renderActions();
    copyTarget.focus();
  }

  function checkTarget(input, button) {
    const n = slotNumber(numberText(input.value));
    const error = suggestion === null ? fullMessage
      : !n ? rangeError
      : occupied.has(n) ? n + "番は使用中です。別の番号を入力してください。" : "";
    input.setAttribute("aria-invalid", String(Boolean(error)));
    button.disabled = Boolean(error);
    status.textContent = error;
    return error ? null : n;
  }

  async function perform(action) {
    const source = displayed;
    if (!source || !action || (pending && action !== pending)) return;
    const copying = action === "copy";
    const needsConfirmation = copying || action === "delete" || (action === "save" && source.raw !== null);
    const requested = pending;
    if (needsConfirmation && pending !== action) return;
    const saving = action === "save";
    if (saving && mode !== "save") return;
    if (action === "load" && (mode !== "load" || !source.record)) return;
    if (action === "edit" && edit.hidden) return;
    if (action === "delete" && management.hidden) return;
    const n = source.n;
    const target = copying ? copyTarget : saving && source.raw === null ? saveNumber : null;
    const to = target ? checkTarget(target, copying ? confirmCopy : save) : n;
    if (!to || (copying && !source.record)) return;
    const fields = { memo: memo.value };
    try {
      await withSlotLock(() => {
        if (!dialog.open || displayed !== source || pending !== requested) return;
        if (target && slotNumber(numberText(target.value)) !== to) return;
        const taken = target && readSlot(to).raw !== null;
        if (taken || (n !== null && readSlot(n).raw !== source.raw)) {
          if (refresh(slot.value)) {
            if (saving) memo.value = fields.memo;
            status.textContent = taken
              ? to + "番は別のタブで使用されました。" + (copying ? "複製先を選び直してください。" : "保存番号を確認してください。")
              : "保存枠が別のタブで更新されました。内容を確認してください。";
          }
          return;
        }
        if (action === "load") {
          const changedMemo = saveDraft?.slot && saveDraft.memo !== (saveDraft.slot.record?.memo ?? "");
          if (family && pending !== "load" && (saveState.render(listSlots()) || changedMemo)) {
            ask("load");
            return;
          }
          if (source.record.job !== family?.slug) location.assign(loadLink(source));
          else if (applySlot(source)) dialog.close();
          else status.textContent = "この枠のスキル構成を読み込めませんでした。";
          return;
        }
        const record = saving ? { job: family.slug, build: readPlan(), ...fields }
          : action === "edit" ? { ...source.record, ...fields } : source.record;
        const raw = writeSlot(to, action === "delete" ? null : { ...record, updatedAt: new Date().toISOString() });
        const origin = family && getSaveContext().origin;
        if (saving || (action === "edit" && origin?.n === n && origin.raw === source.raw)) {
          getSaveContext().origin = { n: to, raw };
        }
        if (action === "edit" && saveDraft?.slot?.n === n && saveDraft.slot.raw === source.raw) {
          if (saveDraft.memo === source.record.memo) saveDraft.memo = fields.memo;
          saveDraft.slot.raw = raw;
        }
        if (action === "delete" && origin?.n === n) getSaveContext().origin = null;
        if (action === "delete" || saving) filter.value = "";
        if (action === "edit" && !normalizeMemo(fields.memo).includes(normalizeMemo(search.value))) search.value = "";
        if (!refresh(to)) {
          const done = action === "delete" ? "削除" : copying ? "複製" : "保存";
          status.textContent = to + "番の" + done + "は完了しました。保存枠の一覧を再取得してください。";
          return;
        }
        status.textContent = copying ? n + "番の保存内容を" + to + "番に複製しました。"
          : to + "番の枠" + (action === "delete" ? "を削除しました。" : "に保存しました。");
        // Require a new selection or edit before acting on the just-written slot.
        if (saving) {
          save.disabled = true;
          clearTimeout(noticeTimer);
          const message = status.textContent;
          noticeTimer = setTimeout(() => {
            if (status.textContent === message) status.textContent = "";
          }, 3000);
          noticeTimer.unref?.();
        }
        slot.focus();
      });
    } catch {
      endConfirmation();
      status.textContent = "保存領域にアクセスできませんでした。ブラウザの設定や空き容量を確認してください。";
    }
  }

  function ask(action) {
    if (!displayed || pending) return;
    pending = action;
    const deleting = action === "delete";
    const job = displayed.record ? "（" + jobNames.get(displayed.record.job) + "）" : "";
    if (action === "load") {
      title.textContent = "編集中の構成があります";
      dialog.querySelector("#confirm-text").textContent = displayed.n + "番" + job + "をロードしますか？";
      dialog.querySelector("#confirm-note").textContent = displayed.record.job === family.slug
        ? "編集中の構成が置き換わります。変更を残すには、先にセーブしてください。"
        : "別の職業に移動します。今の変更を保存枠に残すには、先にセーブしてください。";
      saveFirst.hidden = false;
      confirm.textContent = "ロードする";
    } else {
      title.textContent = deleting ? "削除の確認" : "上書きの確認";
      dialog.querySelector("#confirm-text").textContent =
        displayed.n + "番" + job + "を" + (deleting ? "削除しますか？" : "上書きしますか？");
      dialog.querySelector("#confirm-note").textContent = deleting
        ? "この枠の構成とメモが消えます。この操作は取り消せません。"
        : "保存済みの構成とメモを、編集中の" + family.name + "の構成と入力したメモに置き換えます。";
      confirm.textContent = deleting ? "削除する" : "上書きする";
    }
    confirmation.dataset.action = action;
    body.hidden = true;
    confirmation.hidden = false;
    status.textContent = "";
    cancel.focus();
  }

  function cancelConfirmation() {
    const source = pending === "load" ? load : pending === "copy" ? copy : pending === "delete" ? remove : save;
    endConfirmation();
    source.focus();
  }

  const open = document.querySelector("#open-saves");
  open.disabled = false;
  async function prepare() {
    endConfirmation();
    retry.hidden = true;
    setUnavailable();
    status.textContent = "保存枠を読み込んでいます…";
    try {
      await ensureJobNames();
    } catch {
      status.textContent = "保存枠の職業一覧を取得できませんでした。";
      retry.hidden = false;
      return;
    }
    status.textContent = "";
    if (refresh(undefined, true)) slot.focus();
    else retry.hidden = false;
  }
  retry.addEventListener("click", prepare);
  function resetDialog() {
    clearTimeout(noticeTimer);
    mode = initialMode;
    offset = 0;
    search.value = filter.value = "";
    sort.value = "number";
    fieldsPanel.scrollTop = 0;
    saveDraft = null;
    endConfirmation();
    renderActions();
  }
  open.addEventListener("click", () => {
    resetDialog();
    dialog.showModal();
    return prepare();
  });
  slot.addEventListener("change", () => {
    status.textContent = "";
    const draft = memo.value;
    if (refresh(slot.value) && mode === "save" && displayed?.raw === null) memo.value = draft;
  });
  function changeResults() {
    if (mode === "save" || pending || !memoActions.hidden) return;
    status.textContent = "";
    refresh();
  }
  previousPage.addEventListener("click", () => movePage(previousPage, -1));
  nextPage.addEventListener("click", () => movePage(nextPage, 1));
  search.addEventListener("input", changeResults);
  sort.addEventListener("change", changeResults);
  filter.addEventListener("change", () => {
    status.textContent = "";
    refresh();
  });
  saveMode.addEventListener("click", () => switchMode("save"));
  loadMode.addEventListener("click", () => switchMode("load"));
  manageMode.addEventListener("click", () => switchMode("manage"));
  bindNumberInput(saveNumber, save, checkTarget, status);
  bindNumberInput(copyTarget, confirmCopy, checkTarget, status);
  memo.addEventListener("input", () => {
    status.textContent = "";
    if (mode === "save") {
      if (displayed?.raw === null) checkTarget(saveNumber, save);
      else save.disabled = !displayed;
    }
    renderActions();
  });
  discard.addEventListener("click", () => {
    memo.value = displayed.record.memo;
    renderActions();
    memo.focus();
  });
  copy.addEventListener("click", chooseCopyTarget);
  confirmCopy.addEventListener("click", () => perform("copy"));
  dialog.querySelector("#cancel-copy").addEventListener("click", cancelConfirmation);
  edit.addEventListener("click", () => perform("edit"));
  save.addEventListener("click", () => {
    if (mode !== "save" || !displayed || save.disabled) return;
    return displayed.raw === null ? perform("save") : ask("save");
  });
  remove.addEventListener("click", () => !management.hidden && ask("delete"));
  load.addEventListener("click", () => perform("load"));
  saveFirst.addEventListener("click", () => {
    if (pending !== "load") return;
    endConfirmation();
    switchMode("save");
    slot.focus();
  });
  confirm.addEventListener("click", () => !confirmation.hidden && perform(pending));
  cancel.addEventListener("click", cancelConfirmation);
  dialog.addEventListener("cancel", event => {
    if (!pending) return;
    event.preventDefault();
    cancelConfirmation();
  });
  return { restoreSlot };
}
