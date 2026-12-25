// Use the same proposed allocation as a click, without committing an edit.
export function previewChange(planner, skills, { levels, jobLimits }, id, next) {
  const skill = skills[id];
  if (!skill || skill.free || skill.unavailable || !Number.isInteger(next) || next < 0 || next > skill.max) return null;
  const result = planner.changeLevel(levels, id, next, jobLimits);
  const proposed = result.levels ?? result.rejected;
  const changes = [];
  let points = 0;
  for (const item of skills) {
    const delta = proposed[item.id] - levels[item.id];
    if (!delta || item.free) continue;
    points += delta;
    const row = { skill: item, delta, before: levels[item.id], after: proposed[item.id] };
    if (item.id === id) changes.unshift(row);
    else changes.push(row);
  }
  const balances = [];
  if (!result.error) {
    const before = planner.pointUsage(levels, jobLimits).remaining;
    const after = planner.pointUsage(proposed, jobLimits).remaining;
    after.forEach((remaining, job) => {
      if (remaining !== before[job]) balances.push({ job, before: before[job], after: remaining });
    });
  }
  return { skill, before: levels[id], next, points, changes, balances, error: result.error };
}

// Probe only after a rejected increase. Each candidate must pay for its entire
// prerequisite chain, respecting the direction of cross-job point transfers.
export function shortageMessage(planner, jobs, { levels, jobLimits }, id, requested, error) {
  let limit = requested - 1;
  while (limit > levels[id] && planner.changeLevel(levels, id, limit, jobLimits).error) limit--;
  const hint = limit > levels[id] ? "現在の構成ではLv " + limit + "まで習得できます。"
    : levels[id] ? "現在のLvから上げられません。" : "現在の構成ではLv 1を習得できません。";
  return jobs[error.job].name + "で使えるポイントが " + error.shortage + " pt 足りません。" + hint;
}
