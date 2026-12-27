import { element } from "../ui/ui-element.js";
import { loadFamily } from "../shared/skill-data.js";
import { createPlanner } from "../tree/plan.js?view=modules";
import { ensureJobNames, listSlots, isSlotKey, jobNames, loadLink } from "../storage/shared-slots.js?view=modules";

const fields = { description: "内容", effects: "効果詳細", requirements: "習得条件", type: "系列", max: "MaxLv", name: "名称" };

export function matchesPeriod(day, period, now = Date.now()) {
  if (!period) return true;
  if (!day) return false;
  if (period === "all") return true;
  // Calendar days in Japan, including today.
  const age = Math.floor((now - Date.parse(day + "T00:00:00+09:00")) / 86400000);
  return age >= 0 && age < Number(period);
}

export async function savedWithSkill(code) {
  await ensureJobNames();
  const slots = listSlots();
  const jobs = new Set(slots.flatMap(({ record }) => record ? [record.job] : []));
  const models = new Map();
  await Promise.all([...jobs].map(async job => {
    try {
      const family = await loadFamily(job);
      const skill = family.skills.find(s => s.officialId === code);
      models.set(job, skill ? { skill, planner: createPlanner(family) } : null);
    } catch { /* Report unreadable slots separately from valid non-matches. */ }
  }));
  let unreadable = 0;
  const matches = [];
  for (const { n, record } of slots) {
    const model = models.get(record?.job);
    if (model === undefined) { unreadable++; continue; }
    if (!model) continue;
    const plan = model.planner.decodePlan(record.build);
    if (!plan || model.planner.encodePlan(plan.levels, plan.jobLimits) !== record.build) {
      unreadable++;
      continue;
    }
    const lv = plan.levels[model.skill.id];
    if (lv) matches.push({ n, lv, job: jobNames.get(record.job), href: loadLink({ n, record }) });
  }
  return { matches, unreadable };
}

function showMatches(root, { matches, unreadable }) {
  root.replaceChildren(element("p", "習得済みの保存枠 " + matches.length + "件" +
    (unreadable ? "（確認できなかった枠 " + unreadable + "件）" : "")));
  if (!matches.length) return;
  const links = element("div", undefined, "change-slots");
  const more = element("button", "さらに表示");
  more.type = "button";
  let shown = 0;
  function append() {
    for (const { n, job, lv, href } of matches.slice(shown, shown + 20)) {
      const link = element("a", n + "番　" + job + "　Lv " + lv);
      link.href = href;
      links.append(link);
      shown++;
    }
    more.hidden = shown >= matches.length;
  }
  more.addEventListener("click", append);
  append();
  root.append(links, more);
}

// One listener per page, irrespective of the number of expanded catalog rows.
const inspected = new Set();
function invalidate() {
  for (const reset of inspected) reset();
  inspected.clear();
}

export function watchSaves() {
  window.addEventListener("saveschange", invalidate);
  window.addEventListener("pageshow", event => { if (event.persisted) invalidate(); });
  window.addEventListener("storage", event => { if (!event.key || isSlotKey(event.key)) invalidate(); });
}

function slotCheck(code) {
  const box = element("div", undefined, "change-check");
  const button = element("button", "このスキルを習得した保存枠を確認");
  button.type = "button";
  const output = element("div");
  output.setAttribute("role", "status");
  let request = 0;
  function reset() {
    request++;
    button.disabled = false;
    output.textContent = "保存枠が更新されました。もう一度確認してください。";
  }
  button.addEventListener("click", async () => {
    inspected.add(reset);
    const current = ++request;
    button.disabled = true;
    output.textContent = "保存枠を確認中…";
    try {
      const result = await savedWithSkill(code);
      if (current === request) showMatches(output, result);
    } catch {
      if (current === request) output.textContent = "保存枠を取得できませんでした。もう一度お試しください。";
    } finally {
      if (current === request) button.disabled = false;
    }
  });
  box.append(button, output);
  return box;
}

function comparison(label, value, other) {
  const part = element("div");
  part.append(element("strong", label));
  const text = element("p");
  // Keep the entire original intact. Emphasize only differing lines.
  const unchanged = new Set(other.split("\n"));
  (value || "記載なし").split("\n").forEach((line, i) => {
    if (i) text.append("\n");
    text.append(unchanged.has(line) ? line : element("mark", line));
  });
  part.append(text);
  return part;
}

function revision({ date, notice, changes }) {
  const item = element("section");
  const title = element("h4", date + " 変更");
  const link = element("a", "公式告知 ↗");
  link.href = notice;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  title.append(link);
  item.append(title);
  for (const { field, before, after } of changes) {
    const grid = element("div", undefined, "change-values");
    grid.append(comparison("変更前", before, after), comparison("変更後", after, before));
    item.append(element("h5", fields[field]), grid);
  }
  return item;
}

export function addHistory(body, code, info) {
  const label = info.checkedOn ? "公式確認日　" + info.checkedOn
    : info.baselineOn ? "すきるの樹 公開日　" + info.baselineOn : "公式確認日　未確認";
  body.append(element("div", label, "skill-dates"));
  if (!info.revisions?.length) return;
  const panel = element("details", undefined, "skill-changes");
  const heading = element("summary", "変更履歴");
  heading.append(element("span", "最終変更　" + info.revisions[0].date));
  panel.append(heading, slotCheck(code), ...info.revisions.map(revision));
  body.append(panel);
}
