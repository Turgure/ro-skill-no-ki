import { loadCatalog, loadSearchText, loadSkillDetails } from "../shared/skill-data.js";
import { buildCatalog, normalize } from "./catalog-model.js?view=modules";
import { element } from "../ui/ui-element.js";

import { addHistory, matchesPeriod, watchSaves } from "./skill-history.js";

import { setupDetailFilters } from "./detail-filters.js";
const catalog = await loadCatalog();
const detailFilter = setupDetailFilters(catalog.filters, filter);
const { entries, owners, treeGroups, outsideGroups, orderedOwners, orderedEntries, byOwnerPosition, ownerName }
  = buildCatalog(catalog);
watchSaves();

const query = document.querySelector("#catalog-query");
const groupSelect = document.querySelector("#catalog-group");
const ownerInput = document.querySelector("#catalog-job");
const suggestions = document.querySelector("#catalog-job-options");
const period = document.querySelector("#catalog-changes");
const kindSelect = document.querySelector("#catalog-kind");
const list = document.querySelector("#catalog-list");
const count = document.querySelector("#catalog-count");
const empty = document.querySelector("#catalog-empty");
const more = document.querySelector("#catalog-more");
const pageSize = 50;
let results = [];
let shown = 0;

function addGroups(label, groups) {
  const section = document.createElement("optgroup");
  section.label = label;
  for (const [key, name] of groups) section.append(new Option(name, key));
  groupSelect.append(section);
}
addGroups("職業系統", treeGroups);
addGroups("スキルツリー外の使用者", outsideGroups);

let eligible = [];
function updateSuggestions() {
  eligible = orderedOwners.filter(name => !groupSelect.value || owners.get(name).groups.has(groupSelect.value));
  suggestions.replaceChildren(...eligible.map(key => new Option(ownerName(key), ownerName(key))));
}

const notice = document.querySelector("#catalog-notice");
document.querySelector("#retry-search").addEventListener("click", filter);
let keywordIndex;
let complete = false;

function shortText({ skill, jobs }) {
  return normalize([skill.name, skill.label, skill.officialId, ...Array.from(jobs, ownerName),
    skill.officialId === "ECL_PEONYMAMY" ? "ピオニーマニー" : ""].join(" "));
}

function prepareKeywords() {
  return keywordIndex ??= loadSearchText().then(index => {
    for (const id of entries.keys()) {
      if (typeof index[id] !== "string") throw new Error("Incomplete search index");
    }
    for (const [id, entry] of entries) entry.details = normalize(index[id]);
    complete = true;
  }).catch(error => {
    keywordIndex = null;
    throw error;
  });
}

function rowFor(entry) {
  if (entry.row) return entry.row;
  const { skill, jobs } = entry;
  const row = document.createElement("details");
  row.className = "catalog-row";
  const summary = document.createElement("summary");
  const icon = document.createElement(skill.guide ? "span" : "img");
  if (!skill.guide) {
    icon.width = icon.height = 24;
    icon.alt = "";
    icon.loading = "lazy";
    icon.src = entry.iconPath;
  }
  const name = element("strong", skill.label ?? skill.name);
  if (matchesPeriod(catalog.changedOn?.[skill.officialId], "30")) {
    name.append(element("small", "過去30日間に変更あり", "recent-change"));
  }
  const passive = skill.typeId === "PASSIVE";
  const kind = element("span", passive ? "P" : "A", "skill-type " + skill.typeId.toLowerCase());
  kind.setAttribute("aria-label", passive ? "パッシブ" : "アクティブ");
  if (skill.typeId === "UNKNOWN") {
    kind.textContent = "−";
    kind.setAttribute("aria-label", "系列の記載なし");
  }
  if (skill.unavailable) {
    kind.textContent = "−";
    kind.setAttribute("aria-label", "未実装");
    name.append(element("small", "（未実装）"));
  }
  summary.append(icon, kind, name, element("span", [...jobs].sort(byOwnerPosition).map(ownerName).join("・"), "catalog-occupation"), element("span", skill.max == null ? "" : "Lv " + skill.max, "catalog-max"));
  row.append(summary);
  row.addEventListener("toggle", async () => {
    if (!row.open || row.children.length > 1) return;
    const status = element("p", "読み込み中…");
    row.append(status);
    try {
      const { officialBody, appendRecipe } = await import("../ui/skill-detail-view.js?view=modules");
      const info = skill.guide ? null : await loadSkillDetails(skill);
      const body = skill.guide ? element("div", undefined, "detail-body") : officialBody(skill, undefined, 6, info);
      if (skill.guide) {
        const link = element("a", "公式マニュアル「結婚をする」", "detail-source");
        link.href = skill.guide;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        body.append(link);
      }
      if (info) {
        appendRecipe(body, info);
        addHistory(body, skill.officialId, info);
      }
      status.replaceWith(body);
    } catch {
      status.textContent = "詳細を読み込めませんでした。ページを再読み込みしてください。";
    }
  });
  entry.row = row;
  return row;
}

function appendPage() {
  const page = results.slice(shown, shown + pageSize);
  list.append(...page.map(rowFor));
  shown += page.length;
  const remaining = results.length - shown;
  more.hidden = remaining === 0;
  more.textContent = "さらに" + Math.min(pageSize, remaining) + "件表示";
  count.textContent = results.length + "件" + (remaining ? "（" + shown + "件表示）" : "");
}

function renderResults(terms) {
  const ownerKey = normalize(ownerInput.value.trim());
  const exact = eligible.filter(key => owners.get(key).key === ownerKey);
  const selected = new Set(exact.length ? exact : eligible.filter(key => owners.get(key).key.includes(ownerKey)));
  const matches = detailFilter();
  results = orderedEntries.filter(entry => {
    if (!matches(entry.skill.officialId)) return false;
    if (!matchesPeriod(catalog.changedOn?.[entry.skill.officialId], period.value)) return false;
    if (kindSelect.value && entry.skill.typeId !== kindSelect.value) return false;
    if (![...entry.jobs].some(name => selected.has(name))) return false;
    if (!terms.length) return true;
    entry.text ??= shortText(entry);
    return terms.every(term => entry.text.includes(term) || entry.details?.includes(term));
  });
  shown = 0;
  list.replaceChildren();
  empty.hidden = results.length !== 0;
  appendPage();
}

let revision = 0;
async function filter() {
  const current = ++revision;
  const terms = normalize(query.value.trim()).split(/\s+/).filter(Boolean);
  notice.hidden = true;
  renderResults(terms);
  if (!terms.length || complete) return;
  count.textContent += "（説明文を検索中…）";
  try {
    await prepareKeywords();
    if (revision === current) renderResults(terms);
  } catch {
    if (revision !== current) return;
    notice.hidden = false;
    renderResults(terms);
  }
}

groupSelect.addEventListener("change", () => {
  ownerInput.value = "";
  updateSuggestions();
  filter();
});
ownerInput.addEventListener("input", filter);
query.addEventListener("input", filter);
kindSelect.addEventListener("change", filter);
period.addEventListener("change", filter);
more.addEventListener("click", appendPage);
updateSuggestions();
filter();
