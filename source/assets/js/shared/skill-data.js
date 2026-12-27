const root = new URL("../../../", import.meta.url);
const groups = new Map();

async function readJSON(path) {
  const response = await fetch(new URL(path, root));
  if (!response.ok) throw new Error(`Skill data: ${response.status} (${path})`);
  return response.json();
}

let jobMaster;
function loadJobs() {
  return jobMaster ??= readJSON("data/jobs.json").catch(error => {
    jobMaster = undefined;
    throw error;
  });
}

export function loadFamilies() {
  return readJSON("data/families.json");
}

export async function loadJobNames() {
  const [families, jobs] = await Promise.all([loadFamilies(), loadJobs()]);
  return new Map(families.map(({ slug, jobId }) => [slug, jobs[jobId].name]));
}

function loadGroup(group) {
  if (!/^(shared\/)?[a-z_]+$/.test(group)) throw new Error("Invalid skill group");
  if (!groups.has(group)) {
    const request = readJSON(`data/skills/${group}.json?v=rules`).catch(error => {
      groups.delete(group);
      throw error;
    });
    groups.set(group, request);
  }
  return groups.get(group);
}

export async function loadFamily(slug) {
  if (!/^[a-z_]+$/.test(slug)) throw new Error("Invalid job identifier");
  const [rules, layout, names] = await Promise.all([
    readJSON(`data/jobs/${slug}.json`), readJSON(`data/view/trees/${slug}.json?v=rules`), loadJobs(),
  ]);
  const jobs = rules.jobs.map(job => ({ ...job, name: names[job.jobId].name }));
  const tiers = new Map(jobs.map((job, index) => [job.jobId, index]));
  const skills = [];
  // Only the planner needs compact numeric indices. All domain links use official IDs.
  for (const [officialId, rule] of Object.entries(rules.skills)) {
    const { saveIndex, ...card } = layout.placement[officialId];
    if (!tiers.has(rule.jobId)) throw new Error("Unknown skill or job: " + officialId);
    const prerequisites = Object.entries(rule.prerequisites).map(([code, lv]) =>
      [layout.placement[code].saveIndex, lv]);
    skills[saveIndex] = {
      ...card, officialId, id: saveIndex, job: tiers.get(rule.jobId), free: rule.free, prerequisites,
    };
  }
  return { id: layout.id, slug, name: jobs.at(-1).name, jobs, skills };
}

export async function loadCatalog() {
  const [index, jobs, users, categories] = await Promise.all([
    readJSON("data/view/catalog.json?v=filters"), loadJobs(), readJSON("data/skill-users.json"),
    readJSON("data/skill-categories.json"),
  ]);
  return { ...index, jobs, users, categories };
}

export async function loadSkillDetails(skill) {
  const info = (await loadGroup(skill.group))[skill.officialId];
  if (!info) throw new Error("Missing details: " + skill.officialId);
  return info;
}

export function loadSearchText() {
  return readJSON("data/view/search.json");
}

export async function loadCatalogDetails(entries) {
  const names = new Set(Array.from(entries, entry => entry.skill.group));
  return Object.assign({}, ...await Promise.all(Array.from(names, loadGroup)));
}
