import { setupFeedback } from "./ui/feedback-form.js";
import { setupFamilyMenu } from "./ui/family-menu.js";
import { setupHistoryBadge } from "./ui/history-badge.js";

// Going back during an import cancels the request in WebKit. If the page
// stays open after a network error, keep the history and navigation usable.
function storageUnavailable() {
  const notice = document.querySelector("#storage-unavailable");
  notice.hidden = false;
  notice.textContent = "保存関連の機能を一部読み込めませんでした。ページを再読み込みしてください。";
}

setupHistoryBadge();
setupFeedback();
setupFamilyMenu();
import("./storage/backup-dialog.js").then(({ setupBackup }) => {
  setupBackup(() => window.dispatchEvent(new Event("saveschange")));
}, storageUnavailable);

const page = document.documentElement.dataset.page;
if (page === "home" || page === "tree") {
  import("./ui/official-import.js").then(module => module.setupOfficialImport());
}
if (page === "tree") {
  const loading = document.querySelector("#tree-loading");
  const noticeTimer = setTimeout(() => { loading.hidden = false; }, 250);
  import("./tree/app.js?view=url")
    .catch(() => {
      document.querySelector("#plan-error").textContent = "スキルツリーを読み込めませんでした。ページを再読み込みしてください。";
    })
    .finally(() => {
      clearTimeout(noticeTimer);
      loading.hidden = true;
      document.querySelector(".site-layout").setAttribute("aria-busy", "false");
    });
} else {
  import("./storage/save-slots.js?view=modules").then(module => module.setupSaveSlots(), storageUnavailable);
  if (page === "home") {
    import("./ui/home-resume.js").then(module => module.setupResume(), storageUnavailable);
    import("./storage/shared-slots.js?view=modules").then(module => module.showHomeSlots(), storageUnavailable);
  }
  if (page === "skills") {
    import("./catalog/skill-index.js?view=modules").catch(() => {
      document.querySelector("#catalog-count").textContent = "スキルDBを読み込めませんでした。ページを再読み込みしてください。";
    });
  }
}
