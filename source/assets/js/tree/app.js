import { shortageMessage } from "./analysis.js";
import { createPreviewHover } from "./preview-hover.js";
import { setupImpact } from "./impact.js";
import { setupImageShare } from "../sharing/plan-image.js";
import { linkBuild, setupPlanSharing } from "../sharing/plan-sharing.js?view=url";
import { element } from "../ui/ui-element.js";
import { loadFamily } from "../shared/skill-data.js";
import { setupComparison } from "./comparison.js";
import { setupOverview } from "./overview.js";
import { setupConnections } from "./connections.js";
import { createSkillCard, updateSkillCard } from "./skill-card.js";
import { createSkillPreview } from "./skill-preview.js";
import { createSaveState } from "./save-state.js";
import { openDraft } from "./draft.js";
import { createEditHistory } from "./edit-history.js";
import { createPlanner } from "./plan.js?view=modules";
import { setupSaveSlots } from "../storage/save-slots.js?view=modules";
import { ensureJobNames, readSlot, slotNumber } from "../storage/shared-slots.js?view=modules";

const family = await loadFamily(document.documentElement.dataset.job);
const { skills, jobs } = family;
const treeSkills = skills.filter(skill => !skill.free);
const layout = jobs.map(() => []);
for (const skill of treeSkills) layout[skill.job].push(skill);
for (const row of layout) row.sort((a, b) => a.slot - b.slot);
const columns = 7;
const planner = createPlanner(family);
const { emptyPlan, pointUsage, changeLevel, unmetRequirements, encodePlan, decodePlan } = planner;

const tree = document.querySelector("#tree");
const search = document.querySelector("#skill-search");
const planError = document.querySelector("#plan-error");
const undoButton = document.querySelector("#undo");
const redoButton = document.querySelector("#redo");
const resetButton = document.querySelector("#reset");
const cardById = [];
const jobViews = [];
const edits = createEditHistory();
const drafts = openDraft(family.id, family.slug);
const conflict = document.querySelector("#draft-conflict");
const incoming = linkBuild(location.hash);
const sharedPlan = decodePlan(incoming);
const initialPlan = sharedPlan ?? decodePlan(drafts.initial);
let { levels, jobLimits } = initialPlan ?? { levels: emptyPlan(), jobLimits: jobs.map(job => job.limit) };
let selected = null;
let hovered = null;
const readLevel = id => levels[id];
const readPlan = () => encodePlan(levels, jobLimits);
// A reset keeps the chosen JobLv. Restoring that exact state is not a new edit.
let uneditedBuild = sharedPlan ? readPlan() : null;
// Edits within one loaded plan share the current save destination. Loading or
// resetting starts a separate context so Undo can restore the previous one.
let saveContext = { start: readPlan(), origin: initialPlan ? undefined : null };
if (sharedPlan) saveContext.sharedBuild = saveContext.start;
const hoverControl = createPreviewHover();
const preview = createSkillPreview({
  hoverControl, skills, jobs, cardById, readLevel, onChange: updateRelations, onJump: goToRequirement,
});
const readCurrent = () => ({ levels, jobLimits });
const impact = setupImpact({
  hoverControl, planner, skills, jobs, cardById, readCurrent, preview,
  canShow: () => !overview.open && !preview.dialogOpen && !document.querySelector("dialog[open]")?.open,
  redraw: () => drawConnections(),
  onJump(id) {
    comparison.collapse();
    goToRequirement(id);
  },
});
const cardOptions = { columns, impact, selectSkill, hoverSkill, applyLevel, readLevel, preview };

function hoverSkill(id, inside) {
  if (!inside && hovered !== id) return;
  hovered = inside ? id : null;
  updateRelations();
}

let navigation = 0;
function clearLink() {
  ++navigation;
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
}

function saveDraft(overwrite = false) {
  clearLink();
  planError.textContent = "";
  const build = readPlan();
  const request = navigation;
  function failed() {
    if (request !== navigation) return;
    saveState.autosave(build, "failed");
    planError.textContent = "スキル構成を自動保存できませんでした。右上の「⋯」メニューで「URLをコピー」を選んでください。";
  }
  function finish(state) {
    if (request !== navigation || state === "superseded") return;
    saveState.autosave(build, state);
    conflict.hidden = state !== "conflict";
  }
  try {
    saveState.autosave(build, "pending");
    const result = drafts.save(build, overwrite, { editing: build !== uneditedBuild });
    if (typeof result === "string") finish(result);
    else result.then(finish, failed);
  } catch { failed(); }
}

document.querySelector("#draft-use-current").addEventListener("click", () => saveDraft(true));
document.querySelector("#draft-use-other").addEventListener("click", () => {
  let plan;
  try { plan = drafts.acceptOther(decodePlan); } catch { /* Keep local edits. */ }
  if (!plan) {
    planError.textContent = "別のタブで保存されたスキル構成を読み込めませんでした。";
    return;
  }
  clearLink();
  comparison.end();
  if (planDiffers(plan)) recordEdit();
  ({ levels, jobLimits } = plan);
  saveContext = { start: readPlan() };
  saveState.autosave(readPlan(), "saved");
  conflict.hidden = true;
  planError.textContent = "";
  update();
});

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
      if (overview.open) return;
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

// Keep official slot positions, skipping only empty leading columns on overflow.
for (const [index, { viewport, grid }] of jobViews.entries()) {
  if (viewport.scrollWidth > viewport.clientWidth && layout[index].length) {
    const first = Math.min(...layout[index].map(({ id }) => cardById[id].card.offsetLeft));
    viewport.scrollLeft = Math.max(0, first - parseFloat(getComputedStyle(grid).paddingLeft));
  }
}

const drawConnections = setupConnections({ tree, skills, layout, jobViews, cardById, activeSkill, readLevel,
  previewActive: () => impact.active,
});

const comparison = setupComparison({
  job: family.slug, jobs, layout, cardById, decodePlan, pointUsage,
  readContext: () => saveContext,
  readCurrent, onJump: goToRequirement,
  onSourcesChange() { if (overview.open) overview.refresh(); },
});

const overview = setupOverview({
  hoverControl,
  skills, jobs, layout, columns, readLevel, readComparison: () => comparison.difference,
  onJump(id) { comparison.collapse(); goToRequirement(id); },
  beforeOpen() { impact.close(); preview.close(); },
  readRemaining:() => pointUsage(levels, jobLimits).remaining,
});

const saveState = createSaveState({
  family, readPlan, getContext: () => saveContext, emptyBuild: encodePlan(emptyPlan()), initial: drafts.initial, draftKey: drafts.key,
  onSlots(records) {
    if (comparison.updateSlots(records) && overview.open) overview.refresh();
  },
});

function filterSkills() {
  impact.close();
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
  impact.close();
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
  comparison.refresh();
  if (overview.open) overview.refresh();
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
  impact.close();
  selected = id;
  hovered = null;
  preview.close();
  updateRelations();
  if (showDetails) preview.showDetails(id);
}

function applyLevel(id, next) {
  if (overview.open) return;
  const result = changeLevel(levels, id, next, jobLimits);
  selected = id;
  if (result.error) {
    planError.textContent = shortageMessage(planner, jobs, readCurrent(), id, next, result.error);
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
  cardById[id].card.scrollIntoView({ block: "center", inline: "center" });
  cardById[id].nameButton.focus({ preventScroll: true });
}

search.addEventListener("input", filterSkills);

function recordEdit() {
  edits.record({ levels, jobLimits, saveContext });
}

function moveThroughHistory(move) {
  if (overview.open) return;
  const plan = move({ levels, jobLimits, saveContext });
  if (!plan) return;
  ({ levels, jobLimits, saveContext } = plan);
  saveDraft();
  update();
}

undoButton.addEventListener("click", () => moveThroughHistory(edits.undo));
redoButton.addEventListener("click", () => moveThroughHistory(edits.redo));
window.addEventListener("keydown", event => {
  if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.isComposing ||
      event.defaultPrevented || event.target.isContentEditable ||
      event.target.closest?.('input, textarea, select, [role="textbox"]') || document.querySelector("dialog[open]")?.open) return;
  const key = event.key.toLowerCase();
  if ((key === "z" && !undoButton.disabled) || (key === "y" && !redoButton.disabled)) {
    event.preventDefault();
    moveThroughHistory(key === "z" ? edits.undo : edits.redo);
  }
});
resetButton.addEventListener("click", () => {
  if (overview.open) return;
  recordEdit();
  levels = emptyPlan();
  uneditedBuild = readPlan();
  saveContext = { start: saveContext.start, resetBuild: uneditedBuild, origin: null };
  saveDraft();
  update();
});

function planDiffers(plan) {
  return levels.some((level, id) => level !== plan.levels[id]) ||
    jobLimits.some((limit, id) => limit !== plan.jobLimits[id]);
}

function restoreSavedPlan(build, origin) {
  const plan = decodePlan(build);
  if (!plan) return false;
  comparison.end();
  if (planDiffers(plan)) recordEdit();
  ({ levels, jobLimits } = plan);
  saveContext = { start: readPlan(), origin };
  uneditedBuild = readPlan();
  saveDraft();
  update();
  return true;
}

const { restoreSlot } = setupSaveSlots({
  family,
  getSaveContext: () => saveContext,
  readPlan,
  restorePlan: restoreSavedPlan,
  saveState,
});

setupPlanSharing({
  job: family.slug, jobName: family.name, readPlan,
  previewImage: setupImageShare({ family, layout, columns, readCurrent, pointUsage }),
});

async function readLocation(initial = false) {
  const request = ++navigation;
  const hash = location.hash;
  planError.textContent = "";
  if (!hash) return;
  if (hash.startsWith("#slot=")) {
    const number = slotNumber(hash.slice(6));
    history.replaceState(history.state, "", location.pathname + location.search);
    try {
      await ensureJobNames();
      if (navigation !== request || location.hash) return;
      if (!number || !restoreSlot(readSlot(number))) {
        planError.textContent = "この保存枠のスキル構成を読み込めませんでした。";
      }
    } catch {
      if (navigation === request) planError.textContent = "保存枠を読み込めませんでした。セーブ・ロードから再試行してください。";
    }
    return;
  }
  const plan = initial ? sharedPlan : decodePlan(linkBuild(hash));
  if (!plan) {
    const shown = initial ? (decodePlan(drafts.initial) ? "自動保存されたスキル構成" : "未設定の構成") : "変更前の構成";
    planError.textContent = "この共有用URLを復元できませんでした。" + shown + "を表示しています。";
    return;
  }
  comparison.end();
  if (planDiffers(plan)) {
    recordEdit();
    ({ levels, jobLimits } = plan);
    uneditedBuild = readPlan();
    update();
  }
  saveContext = { start: readPlan(), sharedBuild: readPlan() };
  saveState.render();
}

window.addEventListener("hashchange", () => readLocation());
saveState.render();
update();
readLocation(true);
