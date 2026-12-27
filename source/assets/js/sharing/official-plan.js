import { loadFamilies, loadFamily } from "../shared/skill-data.js";
import { createPlanner } from "../tree/plan.js?view=modules";

class InvalidPlan extends Error {}

function parseLink(value) {
  const text = typeof value === "string" ? value.trim() : "";
  // Accept only the official simulator's canonical links. Never fetch user input.
  if (text.length > 16384 || !/^https:\/\/rotool\.gungho\.jp\/character_skill_tree\/[A-Z_]+\/?(?:\?[^#\s]*)?$/.test(text)) {
    throw new InvalidPlan("RO公式スキルシミュレーターのURLを貼り付けてください。");
  }
  const url = new URL(text);
  const entries = new Map();
  for (const [key, raw] of url.searchParams) {
    if (entries.has(key)) throw new InvalidPlan("同じ項目が複数指定されています。");
    entries.set(key, raw);
  }
  const reincarnation = entries.get("reincarnation");
  entries.delete("reincarnation");
  if (reincarnation !== undefined && !["true", "false"].includes(reincarnation)) {
    throw new InvalidPlan("転生の指定が正しくありません。");
  }
  return { official: url.origin + url.pathname.replace(/\/$/, ""), entries, reincarnation };
}

// Official share links omit default_active skills. The tree stores only the
// free prerequisites needed by a selected skill. Never add a paid level.
function includeFreeParents(skills, levels, entries, child) {
  for (const [id, required] of child.prerequisites) {
    const parent = skills[id];
    if (!parent.free || levels[id] >= required || parent.unavailable) continue;
    if (entries.has(parent.officialId) && Number(entries.get(parent.officialId)) < required) continue;
    levels[id] = required;
    includeFreeParents(skills, levels, entries, parent);
  }
}

function convert(family, entries) {
  const planner = createPlanner(family);
  const byCode = new Map(family.skills.map(skill => [skill.officialId, skill]));
  const levels = planner.emptyPlan();
  for (const [key, raw] of entries) {
    const skill = byCode.get(key);
    if (!skill) throw new InvalidPlan("この職業で使えないスキルか、未対応の項目が含まれています。");
    if (!/^(0|[1-9]\d*)$/.test(raw) || Number(raw) > skill.max) {
      throw new InvalidPlan(skill.name + "のスキルLvが正しくありません。");
    }
    if (raw !== "0" && skill.unavailable) {
      throw new InvalidPlan(skill.name + "はこのツリーで編集できません。");
    }
    if (!skill.free) levels[skill.id] = Number(raw);
  }
  const learned = family.skills.filter(skill => levels[skill.id]);
  if (!learned.length) throw new InvalidPlan("習得スキルがありません。スキルを振った後のURLを貼り付けてください。");
  for (const skill of learned) includeFreeParents(family.skills, levels, entries, skill);
  for (const skill of family.skills) {
    if (!levels[skill.id]) continue;
    const [missing] = planner.unmetRequirements(levels, skill);
    if (missing) throw new InvalidPlan(skill.name + "には" + family.skills[missing[0]].name + " Lv" + missing[1] + "が必要です。");
  }
  const usage = planner.pointUsage(levels);
  if (!usage.valid) throw new InvalidPlan("スキルポイントが" + usage.shortage + "ポイント不足しています。");
  const build = planner.encodePlan(levels);
  const decoded = planner.decodePlan(build);
  if (!decoded || levels.some((lv, id) => decoded.levels[id] !== lv)) {
    throw new InvalidPlan("この構成は現在のツリーで再現できません。");
  }
  return { build, count: learned.length, jobLimits: decoded.jobLimits };
}

export async function readOfficialPlan(value) {
  try {
    const { official, entries, reincarnation } = parseLink(value);
    const route = (await loadFamilies()).find(item => item.official === official);
    if (!route) throw new InvalidPlan("この職業のURLには対応していません。");
    const family = await loadFamily(route.slug);
    return { ...convert(family, entries), slug: route.slug, name: family.name, reincarnation };
  } catch (error) {
    if (error instanceof InvalidPlan) return { error: error.message };
    return { retry: true, error: "スキル情報を取得できませんでした。通信環境を確認してください。" };
  }
}
