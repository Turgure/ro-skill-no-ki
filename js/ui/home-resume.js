import { loadFamily } from "../shared/skill-data.js";
import { treeURL } from "../shared/paths.js";
import { ensureJobNames, jobNames, isSlotKey, listSlots } from "../storage/shared-slots.js?view=modules";
import { lastJobKey, openDraft } from "../tree/draft.js";
import { createPlanner } from "../tree/plan.js?view=modules";

function hasUnsavedEdits(job) {
  const { decodePlan, encodePlan, emptyPlan } = createPlanner(job);
  const plan = decodePlan(openDraft(job.id, job.slug).initial);
  if (!plan) return false;
  const build = encodePlan(plan.levels, plan.jobLimits);
  if (build === encodePlan(emptyPlan())) return false;
  // Also covers existing slots and undo, without reading all slots on each tree edit.
  return !listSlots().some(({ record }) => record?.job === job.slug && record.build === build);
}

export function setupResume() {
  const link = document.querySelector("#resume");
  const name = document.querySelector("#resume-name");
  let revision = 0;
  let family;
  async function refresh() {
    const current = ++revision;
    try {
      const slug = localStorage.getItem(lastJobKey);
      if (!slug) { link.hidden = true; return; }
      await ensureJobNames();
      if (current !== revision) return;
      if (!jobNames.has(slug)) { link.hidden = true; return; }
      const job = family?.slug === slug ? family : await loadFamily(slug);
      if (current !== revision) return;
      family = job;
      link.hidden = !hasUnsavedEdits(job);
      if (!link.hidden) {
        name.textContent = jobNames.get(slug);
        link.href = treeURL(slug).href;
      }
    } catch {
      if (current === revision) link.hidden = true;
    }
  }
  window.addEventListener("pageshow", event => {
    if (event.persisted) return refresh();
  });
  window.addEventListener("saveschange", refresh);
  window.addEventListener("storage", event => {
    const key = event.key;
    if (!key || key === lastJobKey || key.endsWith("-planner.v1") || isSlotKey(key)) return refresh();
  });
  document.querySelector("#saved-retry").addEventListener("click", refresh);
  return refresh();
}
