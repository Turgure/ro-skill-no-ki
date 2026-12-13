import { packBuild, unpackBuild } from "../sharing/build-codec.js?view=job-limits";

// The planner adapter orders skills by their permanent save index.
const legacyLengths = { knight: 57, imperialguard: 71, druid: 77 };

export function createPlanner({ id, skills, jobs }) {
  if (skills.some((skill, index) => skill.id !== index)) {
    throw new Error("スキルIDの並び順を確認してください。");
  }
  const defaultLimits = jobs.map(job => job.limit);

  function emptyPlan() {
    return skills.map(() => 0);
  }

  function pointUsage(levels, jobLimits = defaultLimits) {
    const used = jobs.map(() => 0);
    const remaining = jobLimits.map(limit => limit - 1);
    const spentOnLower = jobs.map(() => 0);
    for (const skill of skills) {
      if (!skill.free) used[skill.job] += levels[skill.id];
    }
    // Check from the highest job so lower tiers cannot cover a higher tier's shortage.
    let available = 0;
    for (let job = jobs.length - 1; job >= 0; job--) {
      available += remaining[job] - used[job];
      if (available < 0) return { valid: false, job, shortage: -available };
    }
    // Each job covers the previous job's overflow before paying for its own skills.
    let overflow = 0;
    for (let job = 0; job < jobs.length; job++) {
      spentOnLower[job] = overflow;
      const balance = remaining[job] - overflow - used[job];
      remaining[job] = Math.max(0, balance);
      overflow = Math.max(0, -balance);
    }
    return { valid: true, used, remaining, spentOnLower };
  }

  function unmetRequirements(levels, skill) {
    return skill.prerequisites.filter(([id, required]) => levels[id] < required);
  }

  const dependants = skills.map(() => []);
  for (const skill of skills) {
    for (const [id] of skill.prerequisites) dependants[id].push(skill);
  }

  function changeLevel(levels, id, nextLevel, jobLimits = defaultLimits) {
    const proposed = [...levels];
    const previousLevel = levels[id];
    if (skills[id].unavailable || nextLevel === previousLevel) return { levels, added: [], removed: [] };

    function raise(skillId, level) {
      if (proposed[skillId] >= level) return;
      proposed[skillId] = level;
      for (const [requiredId, requiredLevel] of skills[skillId].prerequisites) {
        raise(requiredId, requiredLevel);
      }
    }

    function removeInvalidDependants(skillId) {
      for (const child of dependants[skillId]) {
        if (proposed[child.id] && unmetRequirements(proposed, child).length) {
          proposed[child.id] = 0;
          removeInvalidDependants(child.id);
        }
      }
    }

    if (nextLevel > previousLevel) raise(id, nextLevel);
    else {
      proposed[id] = nextLevel;
      removeInvalidDependants(id);
    }
    const usage = pointUsage(proposed, jobLimits);
    if (!usage.valid) return { error: usage };
    return {
      levels: proposed,
      added: skills.filter(skill => skill.id !== id && proposed[skill.id] > levels[skill.id]),
      removed: skills.filter(skill => skill.id !== id && proposed[skill.id] < levels[skill.id]),
    };
  }

  function encodePlan(levels, jobLimits = defaultLimits) {
    return packBuild(levels, jobLimits, defaultLimits, skills);
  }

  function decodeLegacy(value) {
    const match = /^(?:1-|2-(\d{2})-)([0-9a]+)$/.exec(value);
    if (!match || match[2].length !== legacyLengths[id]) return null;
    const levels = emptyPlan();
    for (const [code, digit] of Array.from(match[2]).entries()) {
      if (digit === "0") continue;
      const skill = skills[code];
      if (!skill) return null;
      levels[skill.id] = parseInt(digit, 36);
    }
    const jobLimits = [...defaultLimits];
    if (match[1]) jobLimits[0] = Number(match[1]);
    return { levels, jobLimits };
  }

  function decodePlan(value) {
    if (typeof value !== "string") return null;
    const plan = value.startsWith("3-")
      ? unpackBuild(value.slice(2), emptyPlan(), skills, defaultLimits)
      : decodeLegacy(value);
    if (!plan) return null;
    const { levels, jobLimits } = plan;
    // Older Taekwon builds could set the second job cap to 40–49.
    if ((id === "star" || id === "linker") && jobLimits[1] >= 40 && jobLimits[1] < 50) {
      jobLimits[1] = 50;
    }
    if (jobs.some((job, i) => jobLimits[i] < (job.minLimit ?? job.limit) || jobLimits[i] > job.limit)) return null;
    if (skills.some(skill => levels[skill.id] > (skill.unavailable ? 0 : skill.max) ||
        (levels[skill.id] > 0 && unmetRequirements(levels, skill).length > 0))) return null;
    return pointUsage(levels, jobLimits).valid ? plan : null;
  }

  return { emptyPlan, pointUsage, changeLevel, unmetRequirements, encodePlan, decodePlan };
}
