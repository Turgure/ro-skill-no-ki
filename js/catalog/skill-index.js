import { supplementalSkills } from "../../data/catalog/supplemental-skills.js?view=skills-1418";
import { otherSkills } from "../../data/catalog/other-skills.js";
import { families } from "../../data/families.js?view=maintenance-20261201";
import { element } from "../ui/ui-element.js";

const query = document.querySelector("#catalog-query");
const groupSelect = document.querySelector("#catalog-group");
const ownerInput = document.querySelector("#catalog-job");
const suggestions = document.querySelector("#catalog-job-options");
const kindSelect = document.querySelector("#catalog-kind");
const list = document.querySelector("#catalog-list");
const count = document.querySelector("#catalog-count");
const empty = document.querySelector("#catalog-empty");
const more = document.querySelector("#catalog-more");
const entries = new Map();
const owners = new Map();
const allTree = "スキルツリーにある職業すべて";
const allOther = "スキルツリー外のスキルすべて";
const pageSize = 50;
let results = [];
let shown = 0;

function normalize(value) {
  return value.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 96));
}

function registerOwner(name, category, group, stage = 0) {
  if (!owners.has(name)) owners.set(name, { key: normalize(name), groups: new Set(), stage });
  const { groups } = owners.get(name);
  groups.add(category);
  groups.add(group);
}

function addGroups(label, groups) {
  const section = document.createElement("optgroup");
  section.label = label;
  for (const group of groups) section.append(new Option(group, group));
  groupSelect.append(section);
}

const treeGroups = new Set();
for (const family of families) {
  const group = family.jobs[0].name + "系";
  treeGroups.add(group);
  family.jobs.forEach((job, stage) => registerOwner(job.name, allTree, group, stage));
  for (const skill of family.skills) {
    if (!entries.has(skill.officialId)) {
      entries.set(skill.officialId, { skill, groups: new Set(), jobs: new Set(), iconPath: "./images/skills/" + family.id + "/" + skill.id + ".png" });
    }
    const entry = entries.get(skill.officialId);
    entry.groups.add(group);
    entry.jobs.add(family.jobs[skill.job].name);
  }
}
addGroups("職業系統", [allTree, ...treeGroups]);

// The official lists have their own order. Supplemental records use the official ID
// so a provisional entry cannot jump ahead of later imports in the same group.
const supplementsById = [...supplementalSkills].sort((a, b) => {
  const left = a.officialId.toUpperCase();
  const right = b.officialId.toUpperCase();
  if (left === right) return 0;
  return left < right ? -1 : 1;
});
const otherGroups = new Set();
for (const skill of [...otherSkills, ...supplementsById]) {
  const groups = new Set();
  for (const user of skill.users) {
    const group = user.endsWith("（派生スキル）")
      ? "派生スキル"
      : user.split("「")[0].replace(/^.+の(上位精霊|精霊)$/, "$1");
    groups.add(group);
    otherGroups.add(group);
    registerOwner(user, allOther, group);
  }
  entries.set(skill.officialId, { skill, groups, jobs: new Set(skill.users), info: skill.info, iconPath: "./images/skills/other/" + skill.officialId + ".png" });
}
// Keep new or unfamiliar groups visible, with その他 always last.
const preferredGroups = [
  "ノービス", "精霊", "上位精霊", "ホムンクルス", "ホムンクルスS", "ABR", "植物モンスター", "傭兵",
  "派生スキル", "結婚", "装備スキル", "ギルド", "イベント",
];
const outsideOrder = [...new Set([...preferredGroups, ...otherGroups])]
  .filter(group => group !== "その他" && otherGroups.has(group));
if (otherGroups.has("その他")) outsideOrder.push("その他");
addGroups("スキルツリー外の使用者", [allOther, ...outsideOrder]);

const groupOrder = [...treeGroups, ...outsideOrder.filter(group => group !== "その他")];
// The same order is used for suggestions and the names printed on each skill.
const ownerGroups = [...treeGroups, ...outsideOrder];
const ownerGroupRank = name => ownerGroups.findIndex(group => owners.get(name).groups.has(group));
function compareJobOrder(a, b) {
  return ownerGroupRank(a) - ownerGroupRank(b) || owners.get(a).stage - owners.get(b).stage;
}
const jobOrder = [...owners.keys()].filter(name => owners.get(name).groups.has(allTree)).sort(compareJobOrder);
const treeJobPositions = new Map(jobOrder.map((name, index) => [name, index]));
function derivedJobPosition(name) {
  return treeJobPositions.get(name.replace(/（派生スキル）$/, "")) ?? jobOrder.length;
}
const orderedOwners = [...owners.keys()].sort((a, b) => {
  const difference = compareJobOrder(a, b);
  if (difference || !owners.get(a).groups.has("派生スキル")) return difference;
  return derivedJobPosition(a) - derivedJobPosition(b) || a.localeCompare(b, "ja");
});
const ownerPositions = new Map(orderedOwners.map((name, i) => [name, i]));
function byOwnerPosition(a, b) {
  return ownerPositions.get(a) - ownerPositions.get(b);
}

const treeGroupNames = [...treeGroups];
function catalogRank(entry) {
  // Shared tree skills follow the named groups and precede その他.
  if (treeGroupNames.every(group => entry.groups.has(group))) {
    return groupOrder.length;
  }
  const index = groupOrder.findIndex(group => entry.groups.has(group));
  return index === -1 ? groupOrder.length + 1 : index;
}

// Keep each job's derived skills together, retaining their original order within the job.
const orderedEntries = [...entries.values()].sort((a, b) => {
  const rank = catalogRank(a) - catalogRank(b);
  if (rank) return rank;
  if (a.groups.has("派生スキル") && b.groups.has("派生スキル")) {
    return byOwnerPosition([...a.jobs][0], [...b.jobs][0]);
  }
  return 0;
});

let eligible = [];
function updateSuggestions() {
  eligible = orderedOwners.filter(name => !groupSelect.value || owners.get(name).groups.has(groupSelect.value));
  suggestions.replaceChildren(...eligible.map(name => new Option(name, name)));
}

let keywordIndex;
function prepareKeywords() {
  if (!keywordIndex) {
    keywordIndex = import("../../data/catalog/official-details.js?view=maintenance-20261201").then(({ officialDetails }) => {
      for (const entry of entries.values()) {
        const { skill, jobs } = entry;
        const info = entry.info ?? officialDetails[skill.officialId];
        entry.text = normalize([skill.name, skill.label, skill.officialId, ...jobs,
          info?.description, info?.effects, info?.requirements, info?.type,
          skill.officialId === "ECL_PEONYMAMY" ? "ピオニーマニー" : ""].join(" "));
      }
    }).catch(error => {
      keywordIndex = null;
      throw error;
    });
  }
  return keywordIndex;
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
  const passive = skill.kind === "passive";
  const kind = element("span", passive ? "P" : "A", "skill-type " + skill.kind);
  kind.setAttribute("aria-label", passive ? "パッシブ" : "アクティブ");
  if (skill.kind === "unknown") {
    kind.textContent = "−";
    kind.setAttribute("aria-label", "系列の記載なし");
  }
  if (skill.unavailable) {
    kind.textContent = "−";
    kind.setAttribute("aria-label", "未実装");
    name.append(element("small", "（未実装）"));
  }
  summary.append(icon, kind, name, element("span", [...jobs].sort(byOwnerPosition).join("・"), "catalog-occupation"), element("span", skill.max == null ? "" : "Lv " + skill.max, "catalog-max"));
  row.append(summary);
  row.addEventListener("toggle", async () => {
    if (!row.open || row.children.length > 1) return;
    const status = element("p", "読み込み中…");
    row.append(status);
    try {
      const { officialBody, appendRecipe } = await import("../ui/skill-detail-view.js?view=maintenance-20261201");
      const body = skill.guide ? element("div", undefined, "detail-body") : officialBody(skill, undefined, 6, entry.info);
      if (skill.guide) {
        const link = element("a", "公式マニュアル「結婚をする」", "detail-source");
        link.href = skill.guide;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        body.append(link);
      }
      appendRecipe(body, skill);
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

let revision = 0;
async function filter() {
  const current = ++revision;
  const terms = normalize(query.value.trim()).split(/\s+/).filter(Boolean);
  if (terms.length) {
    count.textContent = "検索中…";
    more.hidden = true;
    try { await prepareKeywords(); }
    catch {
      if (revision === current) count.textContent = "説明文の検索データを読み込めませんでした。再入力してください。";
      return;
    }
    if (revision !== current) return;
  }
  const ownerKey = normalize(ownerInput.value.trim());
  const exact = eligible.find(name => owners.get(name).key === ownerKey);
  const selected = new Set(exact ? [exact] : eligible.filter(name => owners.get(name).key.includes(ownerKey)));
  results = orderedEntries.filter(({ skill, jobs, text }) =>
    (!kindSelect.value || skill.kind === kindSelect.value) &&
    [...jobs].some(name => selected.has(name)) && terms.every(term => text.includes(term)));
  shown = 0;
  list.replaceChildren();
  empty.hidden = results.length !== 0;
  appendPage();
}

groupSelect.addEventListener("change", () => {
  ownerInput.value = "";
  updateSuggestions();
  filter();
});
ownerInput.addEventListener("input", filter);
query.addEventListener("input", filter);
kindSelect.addEventListener("change", filter);
more.addEventListener("click", appendPage);
updateSuggestions();
filter();
