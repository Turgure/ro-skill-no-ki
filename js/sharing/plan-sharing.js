import { treeURL } from "../shared/paths.js";

export function linkBuild(hash) {
  return /^#[A-Za-z0-9_-]+$/.test(hash) ? "3-" + hash.slice(1) : null;
}

export function shareURL(job, build) {
  const url = treeURL(job);
  url.hash = build.replace(/^3-/, "");
  return url.href;
}

export function setupPlanSharing({ job, readPlan }) {
  const copy = document.querySelector("#url-copy");
  const status = document.querySelector("#share-status");
  let dismiss;

  copy.disabled = false;
  copy.addEventListener("click", async () => {
    clearTimeout(dismiss);
    status.textContent = "";
    copy.disabled = true;
    try {
      await navigator.clipboard.writeText(shareURL(job, readPlan()));
      status.textContent = "共有用URLをコピーしました。";
      status.dataset.state = "success";
    } catch {
      status.textContent = navigator.clipboard
        ? "コピーできませんでした。ブラウザのクリップボードの権限を確認してください。"
        : "このブラウザではコピーできません。別のブラウザでお試しください。";
      status.dataset.state = "error";
    } finally {
      copy.disabled = false;
    }
    dismiss = setTimeout(() => { status.textContent = ""; }, status.dataset.state === "error" ? 7000 : 2500);
  });
}
