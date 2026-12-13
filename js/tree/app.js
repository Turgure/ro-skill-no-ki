import { linkBuild, setupPlanCodes } from "../sharing/plan-sharing.js?view=modules";
import { element } from "../ui/ui-element.js";
import { loadFamily } from "../shared/skill-data.js";
import { setupConnections } from "./connections.js";
import { createSkillCard, updateSkillCard } from "./skill-card.js";
import { createSkillPreview } from "./skill-preview.js";
import { loadDraft, writeDraft } from "./draft.js";
import { createEditHistory } from "./edit-history.js";
import { createPlanner } from "./plan.js?view=modules";
import { setupSaveSlots } from "../storage/save-slots.js?view=modules";
import { listSlots } from "../storage/shared-slots.js?view=modules";

const family = await loadFamily(document.documentElement.dataset.job);
const { skills, jobs } = family;
const treeSkills = skills.filter(skill => !skill.free);
const layout = jobs.map(() => []);
for (const skill of treeSkills) layout[skill.job].push(skill);
for (const row of layout) row.sort((a, b) => a.slot - b.slot);
const columns = 7;
const { emptyPlan, pointUsage, changeLevel, unmetRequirements, encodePlan, decodePlan } = createPlanner(family);

const tree = document.querySelector("#tree");
const search = document.querySelector("#skill-search");
const planError = document.querySelector("#plan-error");
const undoButton = document.querySelector("#undo");
const redoButton = document.querySelector("#redo");
const resetButton = document.querySelector("#reset");
const cardById = [];
const jobViews = [];
const edits = createEditHistory();
const incoming = linkBuild(location.hash);
const sharedPlan = decodePlan(incoming);
let { levels, jobLimits } = sharedPlan ?? loadDraft(family.id, decodePlan) ?? { levels: emptyPlan(), jobLimits: jobs.map(job => job.limit) };
let selected = null;
let hovered = null;
const readLevel = id => levels[id];
const readPlan = () => encodePlan(levels, jobLimits);
const preview = createSkillPreview({
  skills, jobs, cardById, readLevel, onChange: updateRelations, onJump: goToRequirement,
});
const cardOptions = { columns, selectSkill, hoverSkill, applyLevel, readLevel, preview };

function hoverSkill(id, inside) {
  if (!inside && hovered !== id) return;
  hovered = inside ? id : null;
  updateRelations();
}

function saveDraft() {
  if (!writeDraft(family.id, readPlan())) {
    planError.textContent = "ブラウザへの保存に失敗しました。";
    return;
  }
  planError.textContent = "";
  if (linkBuild(location.hash) !== null) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

for (const [id, job] of jobs.entries()) {
  const group = document.createElement("section");
  group.id = "job-" + id;
  group.dataset.tier = String(id);
  group.className = "job";
  group.innerHTML =
    '<div class="job-heading"><h2 id="job-heading-' + id + '">' + job.name + '</h2>' +
    '<p class="job-points"></p><p class="borrowed" hidden></p><p class="balance"></p></div>' +
    '<div class="tree-viewport" role="region" aria-labelledby="job-heading-' + id + '">' +
    '<div class="cards"><canvas class="connections" aria-hidden="true"></canvas></div></div>';
  let limitSelect;
  if (job.minLimit !== undefined) {
    const label = element("label", "JobLv上限 ", "job-limit");
    limitSelect = element("select");
    limitSelect.setAttribute("aria-label", job.name + "のJobLv上限");
    for (let limit = job.minLimit; limit <= job.limit; limit++) {
      limitSelect.add(new Option(String(limit), String(limit)));
    }
    limitSelect.addEventListener("change", () => {
      const next = Number(limitSelect.value);
      if (next === jobLimits[id]) return;
      const nextLimits = [...jobLimits];
      nextLimits[id] = next;
      const usage = pointUsage(levels, nextLimits);
      if (!usage.valid) {
        limitSelect.value = String(jobLimits[id]);
        planError.textContent = "上限を " + next + " にするには、使用ポイントを " + usage.shortage + " pt 減らしてください。";
        return;
      }
      recordEdit();
      jobLimits = nextLimits;
      saveDraft();
      update();
    });
    label.append(limitSelect);
    group.querySelector("h2").after(label);
  }
  tree.append(group);
  const viewport = group.querySelector(".tree-viewport");
  const grid = group.querySelector(".cards");
  const jobSkills = layout[id];
  const lastSlot = jobSkills.at(-1)?.slot ?? -1;
  grid.style.setProperty("--tree-rows", Math.ceil((lastSlot + 1) / columns));
  for (const skill of jobSkills) {
    const view = createSkillCard(skill, cardOptions);
    cardById[skill.id] = view;
    grid.append(view.card);
  }
  jobViews.push({
    group, viewport, grid, limitSelect, canvas: grid.querySelector("canvas"), note: group.querySelector(".job-points"),
    borrowed: group.querySelector(".borrowed"), balance: group.querySelector(".balance"),
  });
}

const drawConnections = setupConnections({ tree, skills, layout, jobViews, cardById, activeSkill, readLevel });

function filterSkills() {
  preview.close();
  hovered = null;
  const query = search.value.trim().normalize("NFKC").toLowerCase();
  let total = 0;
  for (const skill of treeSkills) {
    const text = (skill.name + " " + jobs[skill.job].name).normalize("NFKC").toLowerCase();
    const hit = text.includes(query);
    cardById[skill.id].card.hidden = !hit;
    if (hit) total++;
  }
  for (const { group, grid, viewport } of jobViews) {
    const match = grid.querySelector(".skill:not([hidden])");
    group.hidden = !match;
    if (query && match) {
      const left = match.offsetLeft;
      if (left < viewport.scrollLeft || left + match.offsetWidth > viewport.scrollLeft + viewport.clientWidth) {
        viewport.scrollLeft = left;
      }
    }
  }
  document.querySelector("#no-results").hidden = total !== 0;
  updateRelations();
}

function update() {
  const usage = pointUsage(levels, jobLimits);
  for (const skill of treeSkills) {
    const locked = unmetRequirements(levels, skill).length > 0;
    updateSkillCard(cardById[skill.id], levels[skill.id], locked);
  }
  for (const [id, view] of jobViews.entries()) {
    const limit = jobLimits[id];
    if (view.limitSelect) view.limitSelect.value = String(limit);
    view.note.textContent = "JobLv " + (limit - usage.remaining[id]) + "/" + limit +
      "　使用ポイント " + usage.used[id] + " pt";
    const spent = usage.spentOnLower[id];
    if (spent) view.note.append(element("span", "（下位職に " + spent + " pt 使用）", "borrowed"));
    view.balance.textContent = "残り " + usage.remaining[id] + " pt";
    const borrowed = usage.spentOnLower[id + 1] ?? 0;
    view.borrowed.hidden = borrowed === 0;
    view.borrowed.textContent = borrowed ? "上位職から " + borrowed + " pt 使用" : "";
  }
  undoButton.disabled = !edits.canUndo;
  redoButton.disabled = !edits.canRedo;
  resetButton.disabled = treeSkills.every(skill => levels[skill.id] === 0);
  preview.refresh(selected);
  updateRelations();
}

function activeSkill() {
  return hovered ?? preview.current ?? selected;
}

function updateRelations() {
  const id = activeSkill();
  const required = new Set(skills[id]?.prerequisites.map(([parentId]) => parentId));
  for (const skill of treeSkills) {
    const card = cardById[skill.id].card;
    card.classList.toggle("is-selected", skill.id === id);
    card.classList.toggle("is-required", required.has(skill.id));
    card.classList.toggle("is-dependent", skill.prerequisites.some(([parentId]) => parentId === id));
  }
  drawConnections();
}

function selectSkill(id, showDetails) {
  selected = id;
  hovered = null;
  preview.close();
  updateRelations();
  if (showDetails) preview.showDetails(id);
}

function applyLevel(id, next) {
  const result = changeLevel(levels, id, next, jobLimits);
  selected = id;
  if (result.error) {
    planError.textContent = jobs[result.error.job].name + "で使えるポイントが " + result.error.shortage + " pt 足りません。";
  } else if (result.levels !== levels) {
    recordEdit();
    levels = result.levels;
    saveDraft();
  } else {
    planError.textContent = "";
  }
  update();
}

function goToRequirement(id) {
  search.value = "";
  filterSkills();
  selectSkill(id, false);
  cardById[id].card.scrollIntoView({ block: "center" });
  cardById[id].nameButton.focus({ preventScroll: true });
}

search.addEventListener("input", filterSkills);

function recordEdit() {
  edits.record({ levels, jobLimits });
}

function moveThroughHistory(move) {
  const plan = move({ levels, jobLimits });
  if (!plan) return;
  ({ levels, jobLimits } = plan);
  saveDraft();
  update();
}

undoButton.addEventListener("click", () => moveThroughHistory(edits.undo));
redoButton.addEventListener("click", () => moveThroughHistory(edits.redo));
resetButton.addEventListener("click", () => {
  recordEdit();
  levels = emptyPlan();
  saveDraft();
  update();
});

function planDiffers(plan) {
  return levels.some((level, id) => level !== plan.levels[id]) ||
    jobLimits.some((limit, id) => limit !== plan.jobLimits[id]);
}

function restoreSavedPlan(build) {
  const plan = decodePlan(build);
  if (!plan) return false;
  if (planDiffers(plan)) recordEdit();
  ({ levels, jobLimits } = plan);
  saveDraft();
  update();
  return true;
}

setupSaveSlots({
  family,
  readPlan,
  restorePlan: restoreSavedPlan,
});

setupPlanCodes({
  job: family.slug,
  readPlan,
  restorePlan: restoreSavedPlan,
});

function showBuildError(valid) {
  planError.textContent = valid ? "" : "この共有用URLは読み込めませんでした。";
}

window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#slot=")) return loadSlot();
  const incomingBuild = linkBuild(location.hash);
  if (incomingBuild === null) return;
  const plan = decodePlan(incomingBuild);
  if (plan && planDiffers(plan)) {
    recordEdit();
    ({ levels, jobLimits } = plan);
    update();
  }
  showBuildError(plan !== null);
});

update();
if (incoming !== null) showBuildError(sharedPlan !== null);

if (location.hash.startsWith("#slot=")) loadSlot();

function loadSlot() {
  const number = Number(location.hash.slice("#slot=".length));
  history.replaceState(history.state, "", location.pathname);
  try {
    const record = listSlots().find(item => item.n === number)?.record;
    if (record?.job !== family.slug || !restoreSavedPlan(record.build)) {
      planError.textContent = "この保存枠のスキル構成を読み込めませんでした。";
    }
  } catch {
    planError.textContent = "ブラウザの保存領域を開けませんでした。";
  }
}
