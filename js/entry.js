import { linkJob, setupPlanCodes } from "./sharing/plan-sharing.js?view=sqlite-json";
import { feedbackFormId } from "./feedback-form.js?view=deploy-environment";

const formId = feedbackFormId(document.documentElement.dataset.environment);
const feedbackLink = document.querySelector("#feedback-entry");
const feedbackDialog = document.querySelector("#feedback-dialog");
const feedbackFold = document.querySelector("#feedback-fold");
feedbackLink.href = `https://tally.so/r/${formId}`;
feedbackDialog.querySelector("a").href = feedbackLink.href;
feedbackLink.hidden = false;

function setFeedbackFolded(folded) {
  feedbackDialog.toggleAttribute("data-folded", folded);
  feedbackFold.setAttribute("aria-expanded", String(!folded));
  feedbackFold.textContent = folded ? "お問い合わせを再開" : "折りたたむ";
}
feedbackFold.addEventListener("click", () => {
  setFeedbackFolded(!feedbackDialog.hasAttribute("data-folded"));
});
feedbackLink.addEventListener("click", event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !feedbackDialog.show) return;
  event.preventDefault();
  setFeedbackFolded(false);
  if (feedbackDialog.open) {
    feedbackDialog.querySelector("[autofocus]").focus();
    return;
  }
  feedbackDialog.show();
  const frame = feedbackDialog.querySelector("iframe");
  if (!frame.hasAttribute("src")) frame.src = `https://tally.so/embed/${formId}?alignLeft=1`;
});

const familyToggle = document.querySelector("#family-toggle");
const familyNav = document.querySelector("#family-nav");
function showFamilyMenu(open) {
  familyNav.hidden = !open;
  familyToggle.setAttribute("aria-expanded", String(open));
}
familyToggle.addEventListener("click", () => showFamilyMenu(familyNav.hidden));
document.addEventListener("click", event => {
  if (!familyNav.hidden && !event.target.closest(".family-menu")) showFamilyMenu(false);
});
document.addEventListener("focusin", event => {
  if (!familyNav.hidden && !event.target.closest(".family-menu")) showFamilyMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !familyNav.hidden) {
    showFamilyMenu(false);
    familyToggle.focus();
  }
});
window.addEventListener("pageshow", () => showFamilyMenu(false));

const url = new URL(location.href);
const canonical = linkJob(url);
if (canonical && canonical !== url.searchParams.get("job")) {
  url.searchParams.set("job", canonical);
  history.replaceState(history.state, "", url);
}

const requested = url.searchParams.get("job");
const familyLinks = document.querySelector("#family-links");
for (const group of document.querySelectorAll("#chooser .career-groups > section")) {
  const groupName = group.querySelector("h3").textContent;
  const careers = group.querySelectorAll(".career");
  let container = familyLinks;
  if (careers.length > 1) {
    container = document.createElement("details");
    container.className = "menu-family-group";
    container.setAttribute("name", "menu-family");
    const summary = document.createElement("summary");
    summary.textContent = groupName;
    container.append(summary);
    familyLinks.append(container);
  }
  for (const career of careers) {
    const link = document.createElement("a");
    link.className = "family-link";
    link.href = career.href;
    if (careers.length === 1) {
      const label = document.createElement("span");
      label.className = "menu-family-name";
      label.textContent = groupName;
      link.append(label, " › ");
    }
    link.append(career.querySelector("strong").cloneNode(true));
    if (new URL(link.href).searchParams.get("job") === requested) {
      link.setAttribute("aria-current", "page");
      if (careers.length > 1) container.open = true;
    }
    container.append(link);
  }
}
const hasTree = familyLinks.querySelector('[aria-current="page"]') !== null;
if (hasTree) {
  document.querySelector("#chooser").hidden = true;
  for (const selector of [".actions", ".site-layout"]) {
    document.querySelector(selector).hidden = false;
  }
  const loading = document.querySelector("#tree-loading");
  const noticeTimer = window.setTimeout(() => { loading.hidden = false; }, 250);
  import("./tree/app.js?view=search-label")
    .catch(() => {
      document.querySelector("#plan-error").textContent = "スキルツリーを読み込めませんでした。ページを再読み込みしてください。";
    })
    .finally(() => {
      window.clearTimeout(noticeTimer);
      loading.hidden = true;
      document.querySelector(".site-layout").setAttribute("aria-busy", "false");
    });
} else {
  setupPlanCodes();
  if (url.searchParams.get("page") === "skills") {
    document.querySelector("#chooser").hidden = true;
    document.querySelector("#catalog").hidden = false;
    document.querySelector("#menu-skill-db").setAttribute("aria-current", "page");
    document.title = "スキルDB｜すきるの樹";
    import("./catalog/skill-index.js?view=sqlite-json").catch(() => {
      document.querySelector("#catalog-count").textContent = "スキルDBを読み込めませんでした。ページを再読み込みしてください。";
    });
  } else if (url.searchParams.get("page") === "history") {
    document.querySelector("#chooser").hidden = true;
    document.querySelector("#history").hidden = false;
    document.title = "更新履歴｜すきるの樹";
  } else {
    const startActions = document.querySelector("#start-actions");
    for (const [id, label] of [["open-saves", "保存したスキル構成を開く"], ["open-code", "URL・コードから読み込む"]]) {
      const button = document.getElementById(id);
      button.querySelector("span").textContent = label;
      startActions.append(button);
    }
    document.querySelector(".planner-controls").hidden = true;
    import("./storage/shared-slots.js?view=slots100").then(module => module.showHomeSlots());
  }
  import("./storage/save-slots.js?view=slots100").then(module => module.setupSaveSlots());
  // A bookmark can navigate to an old build fragment while the chooser is already open.
  window.addEventListener("hashchange", () => {
    if (!url.searchParams.has("job") && new URLSearchParams(location.hash.slice(1)).has("build")) location.reload();
  });
}

// The selected view is now visible, including the home fallback for unknown routes.
document.documentElement.removeAttribute("data-route-pending");
