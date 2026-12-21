import { loadFamily } from "../shared/skill-data.js";
import { treeURL } from "../shared/paths.js";

export function linkBuild(hash) {
  return /^#[A-Za-z0-9_-]+$/.test(hash) ? "3-" + hash.slice(1) : null;
}

export function readShareText(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  const job = /\/pages\/tree\/([a-z_]+)(?:\.html)?\/?$/.exec(url.pathname)?.[1];
  const build = linkBuild(url.hash);
  return job && build ? { job, build } : null;
}

export function setupPlanSharing(current) {
  const dialog = document.querySelector("#share-dialog");
  const open = document.querySelector("#open-share");
  const output = document.querySelector("#url-output");
  const copy = document.querySelector("#url-copy");
  const input = document.querySelector("#share-input");
  const status = document.querySelector("#share-status");
  document.querySelector("#share-export").hidden = !current;
  if (current) {
    document.querySelector("#share-title").textContent = "スキル構成の共有・読み込み";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(output.value);
        status.textContent = "共有用URLをコピーしました。";
      } catch {
        output.focus();
        output.select();
        status.textContent = "選択した共有用URLをコピーしてください。";
      }
    });
  }
  open.disabled = false;
  open.addEventListener("click", () => {
    if (current) {
      const url = treeURL(current.job);
      url.hash = current.readPlan().replace(/^3-/, "");
      output.value = url.href;
    }
    input.value = "";
    status.textContent = "";
    dialog.showModal();
    (current ? copy : input).focus();
  });
  input.addEventListener("input", () => { status.textContent = ""; });
  document.querySelector("#share-import").addEventListener("submit", async event => {
    event.preventDefault();
    const submittedText = input.value.trim();
    const parsed = readShareText(submittedText);
    if (parsed && current && parsed.job === current.job && current.restorePlan(parsed.build)) {
      dialog.close();
      return;
    }
    if (parsed && parsed.job !== current?.job) {
      try {
        const [target, { createPlanner }] = await Promise.all([
          loadFamily(parsed.job), import("../tree/plan.js?view=modules"),
        ]);
        if (!dialog.open || input.value.trim() !== submittedText) return;
        if (target && createPlanner(target).decodePlan(parsed.build)) {
          const url = treeURL(target.slug);
          url.hash = parsed.build.slice(2);
          location.assign(url.href);
          return;
        }
      } catch {
        status.textContent = "職業データを読み込めませんでした。もう一度お試しください。";
        return;
      }
    }
    status.textContent = "読み込めませんでした。貼り付けた共有用URLを確認してください。";
    input.focus();
  });
}
