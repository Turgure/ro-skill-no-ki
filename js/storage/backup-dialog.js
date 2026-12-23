import { backupFilename, exportBackup, maxBytes, previewBackup } from "./backup.js";
import { jobNames, replaceSlots, withSlotLock } from "./shared-slots.js?view=modules";

function label(record) {
  return record ? [jobNames.get(record.job), record.memo.trim().replace(/\s+/g, " ").slice(0, 36)].filter(Boolean).join("・") : "読み込み不可";
}

export function setupBackup(onChange) {
  const dialog = document.querySelector("#backup-dialog");
  const download = dialog.querySelector("#export-backup");
  const file = dialog.querySelector("#backup-file");
  const status = dialog.querySelector("#backup-status");
  const preview = dialog.querySelector("#backup-preview");
  const apply = dialog.querySelector("#apply-backup");
  const cancel = dialog.querySelector("#cancel-backup");
  let revision = 0;
  let pending;
  function reset(message = "") {
    ++revision;
    pending = null;
    preview.replaceChildren();
    apply.hidden = cancel.hidden = preview.hidden = true;
    file.value = "";
    file.disabled = apply.disabled = download.disabled = false;
    status.textContent = message;
  }
  const open = document.querySelector("#menu-backup");
  open.disabled = false;
  open.addEventListener("click", () => {
    reset();
    dialog.showModal();
  });
  dialog.addEventListener("close", () => reset());
  cancel.addEventListener("click", () => { reset(); file.focus(); });
  download.addEventListener("click", async () => {
    const id = revision;
    download.disabled = file.disabled = true;
    status.textContent = "保存枠を確認しています…";
    try {
      const blob = new Blob([await exportBackup()], { type: "application/json" });
      if (id !== revision) return;
      if (blob.size > maxBytes) throw new Error("ファイルが大きすぎます。メモを短くしてください。");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = backupFilename();
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      status.textContent = "ダウンロードを開始しました。";
    } catch (error) {
      if (id === revision) status.textContent = error.message;
    } finally {
      if (id === revision) download.disabled = file.disabled = false;
    }
  });
  file.addEventListener("change", async () => {
    const selected = file.files[0];
    reset();
    if (!selected) return;
    const id = revision;
    download.disabled = true;
    status.textContent = "保存枠を確認しています…";
    try {
      if (selected.size > maxBytes) throw new Error("16MB以下のファイルを選んでください。");
      const changes = await previewBackup(await selected.text());
      if (id !== revision) return;
      if (!changes.length) return reset("復元が必要な構成はありません。");
      const overwritten = changes.filter(c => c.raw !== null).length;
      for (const { n, raw, record, next } of changes) {
        const row = document.createElement("li");
        row.textContent = n + "番　" + (raw === null ? "追加　" : "上書き　" + label(record) + " → ") + label(next);
        preview.append(row);
      }
      status.textContent = selected.name + "　追加 " + (changes.length - overwritten) + "件、上書き " + overwritten + "件。復元先を確認してください。";
      pending = changes;
      apply.textContent = overwritten ? "上書きを含む" + changes.length + "件を復元" : changes.length + "件を復元";
      apply.hidden = cancel.hidden = preview.hidden = false;
    } catch (error) {
      if (id === revision) reset(error.message);
    }
  });
  apply.addEventListener("click", async () => {
    if (!pending || apply.disabled) return;
    const id = revision;
    file.disabled = apply.disabled = true;
    try {
      await withSlotLock(() => {
        if (revision !== id || !dialog.open) return;
        replaceSlots(pending);
        reset(pending.length + "件を復元しました。");
        onChange();
      });
    } catch (error) {
      if (id === revision) {
        reset(error.message);
        onChange();
      }
    }
  });
}
