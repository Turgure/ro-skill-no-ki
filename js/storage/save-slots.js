import { capacity, ensureJobNames, jobNames, listSlots, loadLink, writeSlot } from "./shared-slots.js?view=modules";

export function setupSaveSlots({ family, readPlan, restorePlan } = {}) {
  const dialog = document.querySelector("#saves-dialog");
  const slot = dialog.querySelector("#save-slot");
  const memo = dialog.querySelector("#save-memo");
  const save = dialog.querySelector("#write-slot");
  const load = dialog.querySelector("#load-slot");
  const remove = dialog.querySelector("#delete-slot");
  const confirmation = dialog.querySelector("#save-confirm");
  const confirm = dialog.querySelector("#confirm-action");
  const cancel = dialog.querySelector("#cancel-action");
  const status = dialog.querySelector("#save-status");
  const retry = dialog.querySelector("#retry-slots");
  let displayed = null;
  let pending = null;
  save.hidden = !family;
  memo.readOnly = !family;
  dialog.querySelector("#saves-family").textContent = family
    ? family.name + "のスキル構成を、全職業共通の" + capacity + "枠に保存できます。"
    : "保存枠を選んでスキル構成をロードできます。セーブは各職業のスキルツリーで行えます。";
  if (!family) dialog.addEventListener("close", () => window.dispatchEvent(new Event("saveschange")));

  function endConfirmation() {
    pending = null;
    confirmation.hidden = true;
  }

  function refresh(preferred) {
    endConfirmation();
    try {
      const records = listSlots();
      const options = records.map(({ n, record, raw }) => {
        const label = record ? jobNames.get(record.job) + "　" + (record.memo.trim().replace(/\s+/g, " ").slice(0, 48) || "メモなし")
          : raw === null ? "空き" : "読み込み不可";
        return new Option(n + "　" + label, String(n));
      });
      slot.replaceChildren(...options);
      slot.value = preferred || String(records.find(item => family ? item.raw === null : item.record)?.n ?? 1);
      displayed = records[slot.selectedIndex];
      const { record, raw } = displayed;
      memo.value = record?.memo ?? "";
      slot.disabled = false;
      memo.disabled = save.disabled = false;
      load.disabled = !record;
      remove.disabled = raw === null;
      save.textContent = raw === null ? "セーブ" : "上書きセーブ";
      return true;
    } catch {
      slot.disabled = memo.disabled = save.disabled = load.disabled = remove.disabled = true;
      status.textContent = "このブラウザの保存領域を開けませんでした。";
      return false;
    }
  }

  function selectedIsCurrent() {
    const latest = listSlots()[slot.selectedIndex];
    if (latest.raw === displayed.raw) return true;
    if (refresh(slot.value)) status.textContent = "この枠は別のタブで更新されました。内容を確認してください。";
    return false;
  }

  function perform(action) {
    const n = slot.value;
    try {
      if (!selectedIsCurrent()) return;
      if (action === "load") {
        if (displayed.record.job !== family?.slug) location.assign(loadLink(displayed));
        else if (restorePlan(displayed.record.build)) dialog.close();
        else status.textContent = "この枠のスキル構成を読み込めませんでした。";
        return;
      }
      writeSlot(Number(n), action === "delete" ? null : { job: family.slug, build: readPlan(), memo: memo.value });
      if (refresh(n)) status.textContent = n + "番の枠" + (action === "delete" ? "を削除しました。" : "に保存しました。");
      slot.focus();
    } catch {
      endConfirmation();
      status.textContent = "保存領域にアクセスできませんでした。ブラウザの設定や空き容量を確認してください。";
    }
  }

  function ask(action) {
    pending = action;
    const deleting = action === "delete";
    dialog.querySelector("#confirm-text").textContent = slot.value + "番の枠を" + (deleting ? "削除しますか？" : "現在のスキル構成とメモで上書きしますか？");
    confirm.textContent = deleting ? "削除する" : "上書きする";
    confirmation.hidden = false;
    status.textContent = "";
    cancel.focus();
  }

  const open = document.querySelector("#open-saves");
  open.disabled = false;
  async function prepare() {
    endConfirmation();
    retry.hidden = true;
    slot.disabled = memo.disabled = save.disabled = load.disabled = remove.disabled = true;
    status.textContent = "保存枠を読み込んでいます…";
    try {
      await ensureJobNames();
    } catch {
      status.textContent = "保存枠の職業一覧を取得できませんでした。";
      retry.hidden = false;
      return;
    }
    status.textContent = "";
    if (refresh(slot.value)) slot.focus();
    else retry.hidden = false;
  }
  retry.addEventListener("click", prepare);
  open.addEventListener("click", () => {
    dialog.showModal();
    return prepare();
  });
  slot.addEventListener("change", () => {
    status.textContent = "";
    refresh(slot.value);
  });
  save.addEventListener("click", () => displayed.raw === null ? perform("save") : ask("save"));
  remove.addEventListener("click", () => ask("delete"));
  load.addEventListener("click", () => perform("load"));
  confirm.addEventListener("click", () => perform(pending));
  cancel.addEventListener("click", () => {
    const source = pending === "delete" ? remove : save;
    endConfirmation();
    source.focus();
  });
}
