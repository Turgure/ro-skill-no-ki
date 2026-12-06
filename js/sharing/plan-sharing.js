const jobAliases = new Map([
  ["knigt", "knight"], ["dragonknight", "knight"],
  ["imperialguard", "crusader"], ["alitea", "druid"],
]);

export function linkJob(url) {
  const job = url.searchParams.get("job");
  if (job === null && new URLSearchParams(url.hash.slice(1)).has("build")) return "knight";
  return jobAliases.get(job) ?? job;
}

export function linkBuild(hash) {
  const fragment = hash.slice(1);
  if (/^[A-Za-z0-9_-]+$/.test(fragment)) return "3-" + fragment;
  return new URLSearchParams(fragment).get("build");
}

export function readShareText(text) {
  const value = text.trim();
  const code = /^([a-z_]+):(3-[A-Za-z0-9_-]+)$/.exec(value);
  if (code) return { job: code[1], build: code[2] };
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  const job = linkJob(url);
  const build = linkBuild(url.hash);
  return job && build ? { job, build } : null;
}

export function setupPlanCodes(current) {
  const dialog = document.querySelector("#code-dialog");
  const open = document.querySelector("#open-code");
  const output = document.querySelector("#code-output");
  const urlOutput = document.querySelector("#url-output");
  const input = document.querySelector("#code-input");
  const status = document.querySelector("#code-status");
  document.querySelector("#code-export").hidden = !current;
  if (current) {
    open.querySelector("span").textContent = "共有・読み込み";
    document.querySelector("#code-title").textContent = "スキル構成の共有・読み込み";
  }
  open.disabled = false;
  open.addEventListener("click", () => {
    if (current) {
      const build = current.readPlan();
      output.value = current.job + ":" + build;
      const url = new URL(location.href);
      url.hash = build.replace(/^3-/, "");
      urlOutput.value = url.href;
    }
    input.value = "";
    status.textContent = "";
    dialog.showModal();
    (current ? document.querySelector("#url-copy") : input).focus();
  });
  function enableCopy(button, field, label) {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(field.value);
        status.textContent = label + "をコピーしました。";
      } catch {
        field.focus();
        field.select();
        status.textContent = "選択した" + label + "をコピーしてください。";
      }
    });
  }
  enableCopy(document.querySelector("#url-copy"), urlOutput, "URL");
  enableCopy(document.querySelector("#code-copy"), output, "コード");
  document.querySelector("#code-import").addEventListener("submit", async event => {
    event.preventDefault();
    const submittedText = input.value.trim();
    const parsed = readShareText(submittedText);
    if (parsed && current && parsed.job === current.job && current.restorePlan(parsed.build)) {
      dialog.close();
      return;
    }
    if (parsed && parsed.job !== current?.job) {
      try {
        const [{ families }, { createPlanner }] = await Promise.all([
          import("../../data/families.js?view=maintenance-20261201"), import("../tree/plan.js?view=novice-summoner"),
        ]);
        if (!dialog.open || input.value.trim() !== submittedText) return;
        const target = families.find(family => family.slug === parsed.job);
        if (target && createPlanner(target).decodePlan(parsed.build)) {
          const url = new URL("./", location.href);
          url.searchParams.set("job", target.slug);
          url.hash = parsed.build.startsWith("3-") ? parsed.build.slice(2) : "build=" + parsed.build;
          location.assign(url.href);
          return;
        }
      } catch {
        status.textContent = "職業データを読み込めませんでした。もう一度お試しください。";
        return;
      }
    }
    status.textContent = "読み込めませんでした。貼り付けたURLまたはコードを確認してください。";
    input.focus();
  });
}
