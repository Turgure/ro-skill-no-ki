import { readOfficialPlan } from "../sharing/official-plan.js";
import { shareURL } from "../sharing/plan-sharing.js?view=url";

function describe(plan) {
  return plan.name + "（" + plan.count + "スキル）\nJobLv上限　" + plan.jobLimits.join(" / ");
}

export function setupOfficialImport() {
  const dialog = document.querySelector("#official-import");
  const trigger = document.querySelector("#menu-official");
  const form = dialog.querySelector("form");
  const input = form.querySelector("input");
  const button = form.querySelector("button");
  const status = form.querySelector("#official-status");
  let revision = 0;
  let ready;
  let timer;

  async function preview(value, request) {
    const plan = await readOfficialPlan(value);
    if (request !== revision || input.value !== value) return;
    status.dataset.state = plan.error ? "error" : "ready";
    status.textContent = plan.error || describe(plan);
    input.setAttribute("aria-invalid", String(Boolean(plan.error && !plan.retry)));
    button.textContent = plan.retry ? "再試行" : "ツリーを開く";
    button.disabled = Boolean(plan.error && !plan.retry);
    if (!plan.error) ready = { value, href: shareURL(plan.slug, plan.build) };
  }

  function refresh() {
    clearTimeout(timer);
    const request = ++revision;
    const value = input.value;
    ready = null;
    button.disabled = true;
    button.textContent = "ツリーを開く";
    input.removeAttribute("aria-invalid");
    status.dataset.state = "";
    status.textContent = value ? "構成を確認中…" : "";
    if (value) timer = setTimeout(() => preview(value, request), 150);
  }

  trigger.disabled = false;
  trigger.addEventListener("click", () => {
    form.reset();
    refresh();
    dialog.showModal();
  });
  dialog.querySelector("#official-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    revision++;
    ready = null;
  });
  input.addEventListener("input", refresh);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!ready || ready.value !== input.value) return refresh();
    const href = ready.href;
    dialog.close();
    location.assign(href);
  });
}
