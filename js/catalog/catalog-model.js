import { skillIconURL } from "../shared/paths.js";

export function normalize(value) {
  return value.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 96));
}

export function buildCatalog({ families, outside, jobs, users, categories }) {
  const entries = new Map();
  const owners = new Map();
  const treeGroups = new Map([["all:tree", "スキルツリーにある職業すべて"]]);
  const outsideGroups = new Map([["all:outside", "スキルツリー外のスキルすべて"]]);
  const jobKey = id => "job:" + id;
  const userKey = id => "user:" + id;
  const categoryKey = id => "category:" + id;
  const derived = categoryKey("DERIVED");
  const other = categoryKey("OTHER");

  function register(key, name, type, group, stage = 0) {
    if (!owners.has(key)) owners.set(key, { name, key: normalize(name), groups: new Set([type]), stage });
    owners.get(key).groups.add(group);
  }

  for (const family of families) {
    const base = family.jobIds[0];
    const group = "tree:" + base;
    treeGroups.set(group, jobs[base].name + "系");
    family.jobIds.forEach((id, stage) => register(jobKey(id), jobs[id].name, "all:tree", group, stage));
    for (const skill of family.skills) {
      if (!entries.has(skill.officialId)) {
        entries.set(skill.officialId, { skill, groups: new Set(), jobs: new Set(), iconPath: skillIconURL(skill.officialId) });
      }
      const entry = entries.get(skill.officialId);
      entry.groups.add(group);
      entry.jobs.add(jobKey(skill.jobId));
    }
  }

  const used = new Set();
  for (const skill of outside) {
    const groups = new Set();
    for (const id of skill.userIds) {
      const { categoryId, jobId, name } = users[id];
      const category = categories[categoryId].name;
      const group = categoryKey(categoryId);
      const display = name ?? (jobId ? jobs[jobId].name + (group === derived ? "（" + category + "）" : "") : category);
      used.add(categoryId);
      groups.add(group);
      register(userKey(id), display, "all:outside", group);
    }
    entries.set(skill.officialId, { skill, groups, jobs: new Set(skill.userIds.map(userKey)), iconPath: skillIconURL(skill.officialId) });
  }
  for (const id of [...used].sort((a, b) => categories[a].order - categories[b].order)) {
    outsideGroups.set(categoryKey(id), categories[id].name);
  }

  const treeOrder = [...treeGroups.keys()].slice(1);
  const order = [...treeOrder, ...[...outsideGroups.keys()].slice(1)];
  const rank = key => order.findIndex(group => owners.get(key).groups.has(group));
  const compare = (a, b) => rank(a) - rank(b) || owners.get(a).stage - owners.get(b).stage;
  const treeOwners = [...owners.keys()].filter(key => owners.get(key).groups.has("all:tree")).sort(compare);
  // Derived users follow their parent job even when a display name changes.
  for (const [id, user] of Object.entries(users)) {
    const owner = owners.get(userKey(id));
    if (!owner?.groups.has(derived)) continue;
    const position = treeOwners.indexOf(jobKey(user.jobId));
    owner.stage = position < 0 ? treeOwners.length : position;
  }
  const orderedOwners = [...owners.keys()].sort(compare);
  const positions = new Map(orderedOwners.map((key, i) => [key, i]));
  const byOwnerPosition = (a, b) => positions.get(a) - positions.get(b);
  const ownerName = key => owners.get(key).name;
  function catalogRank(entry) {
    if (treeOrder.every(group => entry.groups.has(group))) return order.length;
    const index = order.findIndex(group => group !== other && entry.groups.has(group));
    return index === -1 ? order.length + 1 : index;
  }
  const orderedEntries = [...entries.values()].sort((a, b) => {
    const difference = catalogRank(a) - catalogRank(b);
    if (difference || !a.groups.has(derived) || !b.groups.has(derived)) return difference;
    return byOwnerPosition([...a.jobs][0], [...b.jobs][0]);
  });
  return { entries, owners, treeGroups, outsideGroups, orderedOwners, orderedEntries, byOwnerPosition, ownerName };
}
