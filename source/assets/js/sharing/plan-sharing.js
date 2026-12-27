import { productionTrees, treeURL } from "../shared/paths.js";

export function linkBuild(hash) {
  return /^#[A-Za-z0-9_-]+$/.test(hash) ? "3-" + hash.slice(1) : null;
}

function withPlan(url, build) {
  url.hash = build.replace(/^3-/, "");
  return url.href;
}

export function shareURL(job, build) {
  return withPlan(treeURL(job), build);
}

// Social links must open outside owner-only Sites. Keep ordinary copies local.
function publicPost(job, jobName, build) {
  const url = new URL(job + ".html", productionTrees);
  const text = `すきるの樹でスキル構成を作成しました。\n\n#RO #すきるの樹 #${jobName}`;
  return { text, url: withPlan(url, build) };
}

function shareError(copying) {
  if (!copying) return "共有画面を開けませんでした。「URLをコピー」をお試しください。";
  return navigator.clipboard
    ? "コピーできませんでした。ブラウザのクリップボードの権限を確認してください。"
    : "このブラウザではコピーできません。別のブラウザでお試しください。";
}

export function setupPlanSharing({ job, jobName, readPlan, previewImage }) {
  const copy = document.querySelector("#url-copy");
  const native = document.querySelector("#share-native");
  const status = document.querySelector("#share-status");
  const actions = [copy, native];
  let dismiss;
  native.hidden = typeof navigator.share !== "function";

  async function run(action) {
    if (copy.disabled) return;
    clearTimeout(dismiss);
    status.textContent = "";
    for (const button of actions) button.disabled = true;
    try {
      if (action === copy) {
        await navigator.clipboard.writeText(shareURL(job, readPlan()));
        status.textContent = "共有用URLをコピーしました。";
        status.dataset.state = "success";
      } else {
        const data = publicPost(job, jobName, readPlan());
        if (previewImage?.(data)) return;
        if (navigator.canShare?.(data) === false) throw new Error("Unsupported share");
        await navigator.share(data);
      }
    } catch (error) {
      if (action === native && error?.name === "AbortError") return;
      status.dataset.state = "error";
      status.textContent = shareError(action === copy);
    } finally {
      for (const button of actions) button.disabled = false;
    }
    if (status.textContent) {
      dismiss = setTimeout(() => { status.textContent = ""; }, status.dataset.state === "error" ? 7000 : 2500);
    }
  }

  for (const action of actions) {
    action.disabled = false;
    action.addEventListener("click", () => run(action));
  }
}
