import { ensureJobNames, listSlots } from "../storage/shared-slots.js?view=modules";
import { treeURL } from "../shared/paths.js";
import { linkBuild } from "../sharing/plan-sharing.js?view=url";

const productionTrees = "https://turgure.github.io/ro-skill-no-ki/pages/tree/";
const localTrees = new URL(".", treeURL("")).href;
const invalidURL = "すきるの樹の共有用URLを確認してください。";

// Only inspect the link. Never navigate, fetch, restore a plan or write storage.
export function readComparisonURL(text, job, decodePlan) {
  const value = text.trim();
  if (!value) return { error: "共有用URLを入力してください。" };
  if (value.length > 4096 || !/^https?:\/\/\S+$/i.test(value)) return { error: invalidURL };
  let url;
  try { url = new URL(value); } catch { return { error: invalidURL }; }
  const directory = new URL(".", url).href;
  if (directory !== localTrees && directory !== productionTrees) return { error: invalidURL };
  const match = url.pathname.match(/\/([a-z0-9_-]+)(?:\.html)?$/);
  const build = linkBuild(url.hash);
  if (!match || !build) return { error: invalidURL };
  if (match[1] !== job) return { error: "同じ職業の共有用URLを選んでください。" };
  const plan = decodePlan(build);
  return plan ? { plan } : { error: "URLのスキル構成を読み取れませんでした。" };
}

export async function snapshotSlots(job) {
  const slots = new Map();
  try {
    await ensureJobNames();
    for (const { n, record } of listSlots()) {
      if (record?.job === job) slots.set(String(n), record);
    }
    return { slots };
  } catch {
    return { slots, warning: "保存枠を取得できませんでした。ほかの比較対象を選べます。" };
  }
}

function choices(slots, urlOption) {
  const options = [new Option("現在の構成", "current"), new Option("編集開始時", "start"),
    urlOption];
  if (slots.size) {
    const group = document.createElement("optgroup");
    group.label = "保存データ";
    for (const [number, record] of slots) {
      const memo = record.memo.trim().replace(/\s+/g, " ").slice(0, 48);
      group.append(new Option(number + "番　" + (memo || "メモなし"), number));
    }
    options.push(group);
  }
  return options;
}

export function comparisonSource(side, { job, decodePlan, readContext, readCurrent, pointUsage }, changed) {
  const select = document.querySelector("#source-" + side);
  const field = document.querySelector("#link-" + side);
  const input = document.querySelector("#url-" + side);
  const paste = document.querySelector("#paste-" + side);
  const urlOption = new Option("共有用URL", "url");
  let revision = 0;
  let message = "";

  function sync() {
    revision++;
    message = "";
    field.hidden = select.value !== "url";
    paste.disabled = false;
  }

  function set({ value, text }) {
    select.value = value;
    input.value = text;
    sync();
  }

  function resolve(slots) {
    const value = select.value;
    urlOption.textContent = "共有用URL";
    if (value === "current") return { label: "現在", plan: readCurrent() };
    if (value === "start") return { label: "編集開始時", plan: decodePlan(readContext().start) };
    if (value === "url") {
      const result = message ? { error: message } : readComparisonURL(input.value, job, decodePlan);
      const plan = result.plan;
      input.dataset.valid = String(Boolean(plan));
      if (plan) {
        plan.usage = pointUsage(plan.levels, plan.jobLimits);
        const used = plan.usage.used.reduce((sum, points) => sum + points, 0);
        urlOption.textContent = "共有用URL（" + used + " pt）";
      }
      return { label: "URL", ...result };
    }
    if (!slots.has(value)) return { error: value + "番は利用できません。比較対象を選び直してください。" };
    const plan = decodePlan(slots.get(value).build);
    return { label: value + "番", plan, error: plan ? "" : "この保存枠の構成を読み取れませんでした。" };
  }

  paste.addEventListener("click", async () => {
    const request = ++revision;
    paste.disabled = true;
    try {
      const text = await navigator.clipboard.readText();
      if (request !== revision) return;
      const result = readComparisonURL(text, job, decodePlan);
      message = result.error || "";
      input.value = message ? "" : text.trim();
    } catch {
      if (request !== revision) return;
      message = "読み取れませんでした。入力欄に直接貼り付けてください。";
      input.focus();
    }
    paste.disabled = false;
    changed();
  });

  select.addEventListener("change", () => { sync(); changed(); });
  input.addEventListener("input", () => { sync(); changed(); });
  return {
    set, resolve,
    get: () => ({ value: select.value, text: input.value }),
    populate(slots, value) {
      select.replaceChildren(...choices(slots, urlOption));
      set({ value, text: "" });
    },
    updateChoices(slots, missing) {
      const value = select.value;
      select.replaceChildren(...choices(slots, urlOption));
      // Keep a deleted selection visible even across A/B swaps. Never pick another plan silently.
      for (const number of missing) {
        const option = new Option(number + "番（利用不可）", number);
        option.disabled = option.hidden = true;
        select.add(option);
      }
      select.value = value;
    },
    clear() {
      sync();
      select.replaceChildren();
      input.value = "";
    },
  };
}
