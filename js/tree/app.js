import { linkBuild, setupPlanCodes } from "../sharing/plan-sharing.js?view=skill-wording";
import { cardEdge, clearSegment } from "./connection-geometry.js";
import { element, officialBody, appendRecipe, popupStatCount } from "../ui/skill-detail-view.js?view=maintenance-20261201";
import { officialDetails } from "../../data/catalog/official-details.js?view=maintenance-20261201";
import { families } from "../../data/families.js?view=maintenance-20261201";
import { createPlanner } from "./plan.js?view=novice-summoner";
import { skillTreeLayouts } from "../../data/skill-layouts.js?view=novice-summoner";

import { setupSaveSlots } from "../storage/save-slots.js?view=slots100";
import { listSlots } from "../storage/shared-slots.js?view=slots100";

const requestedFamily = new URLSearchParams(location.search).get("job");
const family = families.find(item => item.slug === requestedFamily);
const { skills, jobs, official, draftKey } = family;
const treeSkills = skills.filter(skill => !skill.free);
// Keep the official row and column of every remaining skill. Drop unused trailing rows.
const layout = skillTreeLayouts[family.id].map(slots => {
  const visible = slots.map(id => id !== null && skills[id].free ? null : id);
  return visible.slice(0, visible.findLastIndex(id => id !== null) + 1);
});
const columns = 7;
const { emptyPlan, pointUsage, changeLevel, unmetRequirements, encodePlan, decodePlan } = createPlanner(family);

const tree = document.querySelector("#tree");
const crossCanvas = document.querySelector("#cross-connections");
const inspector = document.querySelector("#inspector");
const dialog = document.querySelector("#skill-details");
const dialogInspector = document.querySelector("#dialog-inspector");
const search = document.querySelector("#skill-search");
search.placeholder = "例　" + family.searchExample;
const planError = document.querySelector("#plan-error");
const undoButton = document.querySelector("#undo");
const resetButton = document.querySelector("#reset");
const cardById = [];
const jobViews = [];
const crossRequirements = treeSkills.flatMap(child => child.prerequisites
  .filter(([parentId]) => !skills[parentId].free && skills[parentId].job !== child.job)
  .map(([parentId, required]) => ({ parentId, childId: child.id, required })));
let crossFrame = 0;
const historyStack = [];
const incoming = linkBuild(location.hash);
const sharedPlan = decodePlan(incoming);
let { levels, jobLimits } = sharedPlan ?? loadDraft() ?? { levels: emptyPlan(), jobLimits: jobs.map(job => job.limit) };
let selected = null;
let hovered = null;
let previewed = null;
let previewTimeout;

document.title = family.name + "｜すきるの樹";
document.querySelector("#family-title").textContent = family.name + "系";
document.querySelector("#official-tree").href = official;

function loadDraft() {
  try {
    return decodePlan(localStorage.getItem(draftKey));
  } catch {
    return null;
  }
}

function saveDraft() {
  try {
    localStorage.setItem(draftKey, encodePlan(levels, jobLimits));
  } catch {
    planError.textContent = "ブラウザへの保存に失敗しました。";
    return;
  }
  planError.textContent = "";
  if (linkBuild(location.hash) !== null) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function drawSkill(skill, grid, slot) {
  const card = document.createElement("article");
  card.className = "skill";
  card.id = "skill-" + skill.id;
  card.style.gridRowStart = Math.floor(slot / columns) + 1;
  card.style.gridColumnStart = (slot % columns) + 1;
  card.innerHTML =
    '<button type="button" class="skill-info" aria-haspopup="dialog">' +
    '<span class="skill-name">' + skill.name + '</span></button>' +
    '<button type="button" class="skill-zero" aria-label="' + skill.name + 'をLv0に戻す">' +
    '<img class="skill-icon" src="./images/skills/' + family.id + '/' + skill.id + '.png" alt="" width="24" height="24" loading="lazy"></button>' +
    '<div class="pips" role="group" aria-label="' + skill.name + 'のレベル"></div>';
  const nameButton = card.querySelector(".skill-info");
  if (skill.kind !== "unknown") {
    const typeMark = element("span", skill.kind === "active" ? "A" : "P", "skill-type " + skill.kind);
    typeMark.title = skill.kind === "active" ? "アクティブスキル" : "パッシブスキル";
    typeMark.setAttribute("aria-hidden", "true");
    nameButton.querySelector(".skill-name").prepend(typeMark);
    nameButton.setAttribute("aria-description", typeMark.title);
  }

  const apMark = officialDetails[skill.officialId].apMark;
  if (apMark) {
    const gain = apMark === "AP+";
    const mark = element("span", apMark, "ap-mark " + (gain ? "gain" : "cost"));
    mark.title = gain ? "AP回復" : "AP消費";
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", mark.title);
    card.append(mark);
  }
  nameButton.addEventListener("click", () => selectSkill(skill.id, true));
  card.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse" || dialog.open) return;
    hovered = skill.id;
    updateRelations();
  });
  card.addEventListener("pointerleave", () => {
    if (hovered !== skill.id) return;
    hovered = null;
    updateRelations();
  });
  const resetLevel = card.querySelector(".skill-zero");
  resetLevel.disabled = Boolean(skill.unavailable);
  resetLevel.addEventListener("click", () => applyLevel(skill.id, 0));
  for (const button of [nameButton, resetLevel]) {
    button.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse") queuePreview(skill.id);
    });
    button.addEventListener("pointerleave", schedulePreviewClose);
  }
  const pips = card.querySelector(".pips");
  if (skill.unavailable) pips.append(element("span", "未実装", "unavailable-note"));
  const dots = Array.from({ length: skill.unavailable ? 0 : skill.max }, (_, index) => {
    const level = index + 1;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pip";
    button.dataset.level = String(level);
    button.setAttribute("aria-label", skill.name + " Lv " + level);
    button.title = "Lv " + level;
    button.addEventListener("click", () => applyLevel(skill.id, level));
    pips.append(button);
    return button;
  });
  pips.addEventListener("keydown", event => {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 }[event.key];
    if (!offset) return;
    const current = Number(event.target.dataset.level);
    if (!current) return;
    event.preventDefault();
    const target = Math.min(skill.max, Math.max(1, current + offset));
    dots[target - 1].focus();
  });
  pips.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (levels[skill.id]) applyLevel(skill.id, levels[skill.id] - 1);
  });
  grid.append(card);
  cardById[skill.id] = { card, nameButton, dots };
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
      const nextLimits = [...jobLimits];
      nextLimits[id] = next;
      const usage = pointUsage(levels, nextLimits);
      if (!usage.valid) {
        limitSelect.value = String(jobLimits[id]);
        planError.textContent = "上限を " + next + " にするには、使用ポイントを " + usage.shortage + " pt 減らしてください。";
        return;
      }
      historyStack.push({ levels, jobLimits });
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
  viewport.addEventListener("scroll", queueCrossConnections, { passive: true });
  const slots = layout[id];
  grid.style.setProperty("--tree-rows", Math.ceil(slots.length / columns));
  for (const [slot, skillId] of slots.entries()) {
    if (skillId !== null) drawSkill(skills[skillId], grid, slot);
  }
  jobViews.push({
    group, viewport, grid, limitSelect, canvas: grid.querySelector("canvas"), note: group.querySelector(".job-points"),
    borrowed: group.querySelector(".borrowed"), balance: group.querySelector(".balance"),
  });
}

function drawConnections() {
  const focus = activeSkill();
  for (const [job, view] of jobViews.entries()) {
    if (view.group.hidden) continue;
    const { viewport, grid, canvas } = view;
    const overflow = viewport.scrollWidth > viewport.clientWidth;
    viewport.tabIndex = overflow ? 0 : -1;
    const area = grid.getBoundingClientRect();
    if (!area.width || !area.height) continue;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const width = Math.ceil(area.width * scale);
    const height = Math.ceil(area.height * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width / scale, height / scale);
    const paths = [];
    const styles = getComputedStyle(grid);
    const gap = parseFloat(styles.columnGap);
    const tracks = new Map();
    const rects = new Map();
    for (const id of layout[job]) {
      if (id !== null && !cardById[id].card.hidden) {
        rects.set(id, cardById[id].card.getBoundingClientRect());
      }
    }
    const segments = [];
    for (const [childId, to] of rects) {
      for (const [parentId, required] of skills[childId].prerequisites) {
        const from = rects.get(parentId);
        if (!from) continue;
        const a = cardEdge(from, to), b = cardEdge(to, from);
        const points = clearSegment(a, b, rects.values(), segments, from, to)
          ? [a, b] : localDetour(from, to, gap, tracks);
        const path = new Path2D();
        path.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          path.lineTo(points[i].x, points[i].y);
          segments.push([points[i - 1], points[i]]);
        }
        paths.push({ path, relation: relationOf(parentId, childId, focus), met: levels[parentId] >= required });
      }
    }
    view.localSegments = segments.map(segment => segment.map(p => ({ x: p.x - area.left, y: p.y - area.top })));
    ctx.translate(-area.left, -area.top);
    for (const { path, relation, met } of paths.sort(backgroundFirst)) {
      strokeConnection(ctx, path, relation, met, false);
    }
  }
  queueCrossConnections();
}

// Reuse a lane only when its segments do not overlap.
function reserveLane(tracks, key, a, b) {
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  const lanes = tracks.get(key) ?? [];
  tracks.set(key, lanes);
  let lane = lanes.findIndex(segments => segments.every(([l, r]) => end + 2 < l || start > r + 2));
  if (lane < 0) lane = lanes.push([]) - 1;
  lanes[lane].push([start, end]);
  return lane;
}

function localDetour(from, to, gap, tracks) {
  const x1 = from.left + from.width / 2;
  const x2 = to.left + to.width / 2;
  const right = x2 > x1;
  const sameRow = Math.abs(from.top - to.top) < 1;
  const points = [];
  const add = (x, y) => points.push({ x, y });
  function rowOffset(edge, a, b) {
    const lane = reserveLane(tracks, "row" + Math.round(edge), a, b);
    return 5 + 6 * lane / (lane + 2);
  }
  if (sameRow) {
    const y = from.top - rowOffset(from.top, x1, x2);
    add(x1, from.top);
    add(x1, y);
    add(x2, y);
    add(x2, to.top);
  } else {
    const below = to.top > from.top;
    const direction = below ? 1 : -1;
    const start = below ? from.bottom : from.top;
    const end = below ? to.top : to.bottom;
    add(x1, start);
    if (Math.abs(end - start) > 40) {
      const middle = right ? from.right + gap / 2 : from.left - gap / 2;
      const lane = reserveLane(tracks, "col" + Math.round(middle), start, end);
      const spread = (lane % 2 ? 1 : -1) * Math.ceil(lane / 2);
      const rail = middle + (gap / 2 - 2) * spread / (1 + Math.abs(spread));
      const exit = start + direction * rowOffset(start, x1, rail);
      const entry = end - direction * rowOffset(end, rail, x2);
      add(x1, exit);
      add(rail, exit);
      add(rail, entry);
      add(x2, entry);
    } else if (Math.abs(x2 - x1) > 1) {
      const elbow = start + direction * rowOffset(start, x1, x2);
      add(x1, elbow);
      add(x2, elbow);
    }
    add(x2, end);
  }
  return points;
}

function relationOf(parent, child, focus) {
  if (child === focus) return "prerequisite";
  if (parent === focus) return "dependent";
  return "background";
}

function backgroundFirst(a, b) {
  return Number(a.relation !== "background") - Number(b.relation !== "background");
}

function connectionColors() {
  const style = getComputedStyle(document.documentElement);
  return {
    surface: style.getPropertyValue("--surface").trim(),
    prerequisite: style.getPropertyValue("--amber").trim(),
    dependent: style.getPropertyValue("--aqua").trim(),
    background: style.getPropertyValue("--connection").trim(),
  };
}

let palette = connectionColors();
window.addEventListener("themechange", () => {
  palette = connectionColors();
  drawConnections();
});

function strokeConnection(ctx, path, relation, met, crossJob) {
  const focused = relation !== "background";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash([]);
  if (focused) {
    ctx.strokeStyle = palette.surface;
    ctx.lineWidth = 4.8;
    ctx.stroke(path);
  }
  ctx.strokeStyle = palette[relation];
  const restingAlpha = met ? .78 : .60;
  ctx.globalAlpha = focused ? 1 : activeSkill() !== null ? .3 : restingAlpha;
  ctx.lineWidth = focused ? 2.4 : 1.25;
  if (crossJob) ctx.setLineDash([5, 4]);
  ctx.stroke(path);
  ctx.globalAlpha = 1;
}

function queueCrossConnections() {
  if (crossFrame) return;
  crossFrame = requestAnimationFrame(() => {
    crossFrame = 0;
    drawCrossConnections();
  });
}

function crossEndpoint(card, viewport, area, outgoing) {
  const viewportRect = viewport.getBoundingClientRect();
  const rect = card.getBoundingClientRect();
  const visibleLeft = Math.max(rect.left, viewportRect.left);
  const visibleRight = Math.min(rect.right, viewportRect.right);
  const visible = visibleRight > visibleLeft;
  let x = (visibleLeft + visibleRight) / 2;
  if (!visible) x = rect.right <= viewportRect.left ? viewportRect.left : viewportRect.right;
  return {
    x: x - area.left,
    y: (outgoing ? rect.bottom : rect.top) - area.top,
    visible, room: Math.max(0, (visibleRight - visibleLeft) / 2 - 2),
  };
}

function drawCrossConnections() {
  const area = tree.getBoundingClientRect();
  if (!area.width || !area.height) return;
  // Fit the full tree within the canvas dimension limit on smaller devices.
  const scale = Math.min(devicePixelRatio || 1, 2, 4096 / area.height, 4096 / area.width);
  const width = Math.ceil(area.width * scale);
  const height = Math.ceil(area.height * scale);
  if (crossCanvas.width !== width) crossCanvas.width = width;
  if (crossCanvas.height !== height) crossCanvas.height = height;
  const ctx = crossCanvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width / scale, height / scale);

  const focus = activeSkill();
  const paths = [];
  const branches = new Map();
  const incoming = new Map();
  // Find vertical corridors using the visible cards, including independently scrolled job panels.
  const obstacles = [];
  const labels = [];
  const segments = [];
  for (const view of jobViews) {
    if (view.group.hidden) continue;
    const viewport = view.viewport.getBoundingClientRect();
    const grid = view.grid.getBoundingClientRect();
    for (const segment of view.localSegments ?? []) {
      segments.push(segment.map(p => ({ x: p.x + grid.left - area.left, y: p.y + grid.top - area.top })));
    }
    for (const label of view.group.querySelectorAll(".job-heading > :not([hidden])")) {
      const box = label.getBoundingClientRect();
      if (box.width) labels.push({ left: box.left - area.left, right: box.right - area.left,
        top: box.top - area.top, bottom: box.bottom - area.top });
    }
    for (const card of view.grid.querySelectorAll(".skill:not([hidden])")) {
      const rect = card.getBoundingClientRect();
      const left = Math.max(rect.left, viewport.left);
      const right = Math.min(rect.right, viewport.right);
      if (right > left) obstacles.push({
        card, left: left - area.left - 3, right: right - area.left + 3,
        top: rect.top - area.top, bottom: rect.bottom - area.top,
      });
    }
  }
  obstacles.sort((a, b) => a.left - b.left);
  const directObstacles = obstacles.concat(labels);
  for (const { parentId, childId, required } of crossRequirements) {
    const parent = cardById[parentId].card;
    const child = cardById[childId].card;
    if (parent.hidden || child.hidden) continue;
    const from = crossEndpoint(parent, jobViews[skills[parentId].job].viewport, area, true);
    const to = crossEndpoint(child, jobViews[skills[childId].job].viewport, area, false);
    if (!from.visible && !to.visible) continue;
    const relation = relationOf(parentId, childId, focus);
    const met = levels[parentId] >= required;
    if (from.visible && to.visible && clearSegment(from, to, directObstacles, segments, parent, child)) {
      segments.push([from, to]);
      paths.push({ direct: true, from, to, relation, met });
      continue;
    }
    const branch = branches.get(parentId) ?? { from, targets: [] };
    branches.set(parentId, branch);
    const edge = { branch, to, relation, met };
    const entries = incoming.get(childId) ?? [];
    incoming.set(childId, entries);
    entries.push(edge);
    branch.targets.push(to);
    paths.push(edge);
  }
  if (!paths.length) return;

  const ordered = [...branches.values()].sort((a, b) => a.from.y - b.from.y);
  const occupied = segments.filter(([a, b]) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) > 6)
    .map(([a, b]) => ({ x: a.x, top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) }));
  for (const branch of ordered) {
    const { from, targets } = branch;
    const bottom = Math.max(...targets.map(t => t.y));
    const stops = [from.x, ...targets.map(t => t.x)];
    const nearby = occupied.filter(lane => lane.bottom > from.y && lane.top < bottom);
    let best = Infinity;
    function considerGap(left, right) {
      if (right < left) return;
      const candidates = [left, right, (left + right) / 2, ...stops];
      for (const lane of nearby) candidates.push(lane.x - 4, lane.x + 4);
      for (const candidate of candidates) {
        const x = Math.max(left, Math.min(right, candidate));
        const travel = targets.reduce((sum, t) => sum + Math.abs(t.x - x), 0) / targets.length;
        const crowding = nearby.reduce((sum, lane) => sum + Math.max(0, 4 - Math.abs(lane.x - x)), 0);
        const cost = Math.abs(from.x - x) * 1.05 + travel + crowding * 8;
        if (cost < best) {
          best = cost;
          branch.rail = x;
        }
      }
    }
    let left = 3;
    for (const box of obstacles) {
      if (box.bottom <= from.y + 1 || box.top >= bottom - 1) continue;
      considerGap(left, box.left);
      left = Math.max(left, box.right);
    }
    considerGap(left, area.width - 3);
    occupied.push({ x: branch.rail, top: from.y, bottom });
  }
  const tracks = new Map();
  function offset(point, rail) {
    const lane = reserveLane(tracks, Math.round(point.y), point.x, rail);
    return 2 + 9 * lane / (lane + 2);
  }
  for (const branch of ordered) {
    branch.exit = branch.from.y + offset(branch.from, branch.rail);
  }
  for (const edges of incoming.values()) {
    edges.sort((a, b) => a.branch.rail - b.branch.rail);
    for (const [i, edge] of edges.entries()) {
      const spread = (i - (edges.length - 1) / 2) * 6;
      if (edge.to.visible) edge.to.x += Math.max(-edge.to.room, Math.min(edge.to.room, spread));
      edge.entry = edge.to.y - offset(edge.to, edge.branch.rail);
    }
  }
  // Stroke shared segments together so a prerequisite with many branches has the same weight.
  const strokes = new Map();
  for (const edge of paths.sort(backgroundFirst)) {
    const { to, entry, relation, met } = edge;
    const key = relation + met;
    const stroke = strokes.get(key) ?? { path: new Path2D(), relation, met };
    strokes.set(key, stroke);
    const { path } = stroke;
    if (edge.direct) {
      path.moveTo(edge.from.x, edge.from.y);
      path.lineTo(to.x, to.y);
      continue;
    }
    const { from, exit, rail } = edge.branch;
    path.moveTo(from.x, from.visible ? from.y : exit);
    path.lineTo(from.x, exit);
    path.lineTo(rail, exit);
    path.lineTo(rail, entry);
    path.lineTo(to.x, entry);
    if (to.visible) path.lineTo(to.x, to.y);
  }
  for (const { path, relation, met } of strokes.values()) {
    strokeConnection(ctx, path, relation, met, true);
  }
}

function filterSkills() {
  closePreview();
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

function drawPreview(id) {
  const skill = skills[id];
  const info = officialDetails[skill.officialId];
  const body = element("div", undefined, "preview-body");
  body.append(element("h2", skill.name), element("p", "MAX Lv：" + skill.max),
    element("p", "習得条件：" + (info.requirements || "なし")), element("p", "系列：" + info.type),
    element("p", "内容：" + info.description));
  if (info.effects) body.append(element("p", info.effects));
  inspector.replaceChildren(body);
  const columnCount = popupStatCount(skill);
  if (columnCount === 4) return;
  const footer = element("div", undefined, "preview-costs");
  for (const [index, label, style] of [[4, "消費SP", "sp"], [5, "消費AP", "ap"]]) {
    if (index >= columnCount) continue;
    const values = info.levels.map(row => row[index]);
    const costs = values.every(value => value === null) ? "−" : values.map(v => v ?? "−").join(", ");
    footer.append(element("p", label + "：" + costs, style));
  }
  inspector.append(footer);
}

function drawDetails(id) {
  const skill = skills[id];
  const current = levels[id];
  const header = element("header", undefined, "detail-head");
  header.append(element("p", jobs[skill.job].name, "overline"), element("h2", skill.name),
    element("p", skill.unavailable ? "未実装" : "習得 Lv " + current + " / " + skill.max, "detail-level"));
  const body = officialBody(skill, current, popupStatCount(skill));
  const treeRequirements = skill.prerequisites.filter(([parent]) => !skills[parent].free);
  if (treeRequirements.length) {
    const list = element("ul", undefined, "requires");
    for (const [parent, level] of treeRequirements) {
      const met = levels[parent] >= level;
      const button = element("button", skills[parent].name + " Lv " + level + (met ? " ✓" : ""), "require");
      button.type = "button";
      button.dataset.jump = String(parent);
      button.classList.toggle("is-met", met);
      const item = element("li");
      item.append(button);
      list.append(item);
    }
    body.append(element("h3", "スキルツリー上の前提スキル"), list);
  }
  appendRecipe(body, skill);
  dialogInspector.replaceChildren(header, body);
}

function update() {
  const usage = pointUsage(levels, jobLimits);
  for (const skill of treeSkills) {
    const level = levels[skill.id];
    const { card, dots } = cardById[skill.id];
    card.classList.toggle("is-locked", unmetRequirements(levels, skill).length > 0);
    card.classList.toggle("is-learned", level > 0);
    for (const [i, dot] of dots.entries()) {
      const filled = i < level;
      const current = level === i + 1;
      dot.classList.toggle("is-filled", filled);
      dot.classList.toggle("is-current", current);
      dot.setAttribute("aria-pressed", String(current));
      dot.tabIndex = (current || (level === 0 && i === 0)) ? 0 : -1;
    }
  }
  for (const [id, view] of jobViews.entries()) {
    const limit = jobLimits[id];
    if (view.limitSelect) view.limitSelect.value = String(limit);
    view.note.textContent = "JobLv " + (limit - usage.remaining[id]) + "/" + limit +
      "　使用ポイント " + usage.used[id] + " pt" +
      (usage.spentOnLower[id] ? "（下位職に " + usage.spentOnLower[id] + " pt使用）" : "");
    view.balance.textContent = "残り " + usage.remaining[id] + " pt";
    const sources = usage.borrowedFrom[id];
    view.borrowed.hidden = sources.length === 0;
    const total = sources.reduce((sum, source) => sum + source.cost, 0);
    const breakdown = sources.map(({ pool, cost }) => jobs[pool].name + " " + cost + " pt");
    view.borrowed.textContent = sources.length
      ? "上位職のポイントを " + total + " pt 使用（" + breakdown.join("、") + "）"
      : "";
  }
  undoButton.disabled = historyStack.length === 0;
  resetButton.disabled = treeSkills.every(skill => levels[skill.id] === 0);
  if (previewed !== null) drawPreview(previewed);
  if (dialog.open) drawDetails(selected);
  updateRelations();
}

function activeSkill() {
  return hovered ?? previewed ?? selected;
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
  closePreview();
  updateRelations();
  if (showDetails) {
    drawDetails(id);
    dialog.showModal();
    dialog.scrollTop = 0;
  }
}

function queuePreview(id) {
  clearTimeout(previewTimeout);
  if (dialog.open || previewed === id) return;
  previewTimeout = setTimeout(() => {
    previewed = id;
    drawPreview(id);
    inspector.hidden = false;
    positionPreview();
    updateRelations();
  }, 165);
}

function schedulePreviewClose() {
  clearTimeout(previewTimeout);
  if (inspector.classList.contains("can-scroll")) previewTimeout = setTimeout(closePreview, 150);
  else closePreview();
}

inspector.addEventListener("pointerenter", () => clearTimeout(previewTimeout));
inspector.addEventListener("pointerleave", closePreview);

function closePreview() {
  clearTimeout(previewTimeout);
  if (previewed === null) return;
  previewed = null;
  inspector.hidden = true;
  updateRelations();
}

function positionPreview() {
  if (previewed === null) return;
  const card = cardById[previewed].card;
  const anchor = card.getBoundingClientRect();
  const frame = card.closest(".tree-viewport").getBoundingClientRect();
  const page = document.documentElement;
  const space = 10;
  const left = Math.max(anchor.left, frame.left);
  const right = Math.min(anchor.right, frame.right);
  if (card.hidden || right <= left || anchor.bottom <= 0 || anchor.top >= page.clientHeight) {
    closePreview();
    return;
  }
  const maxLeft = page.clientWidth - inspector.offsetWidth - space;
  const maxTop = page.clientHeight - inspector.offsetHeight - space;
  const side = right + 5 <= maxLeft ? right + 5 : left - inspector.offsetWidth - 5;
  const body = inspector.querySelector(".preview-body");
  inspector.classList.toggle("can-scroll", body.scrollHeight > body.clientHeight);
  inspector.style.left = Math.max(space, Math.min(side, maxLeft)) + "px";
  inspector.style.top = Math.max(space, Math.min(anchor.top, maxTop)) + "px";
}

function applyLevel(id, next) {
  const result = changeLevel(levels, id, next, jobLimits);
  selected = id;
  if (result.error) {
    planError.textContent = jobs[result.error.job].name + "で使えるポイントが " + result.error.shortage + " pt 足りません。";
  } else if (result.levels !== levels) {
    historyStack.push({ levels, jobLimits });
    levels = result.levels;
    saveDraft();
  } else {
    planError.textContent = "";
  }
  update();
}

function goToRequirement(event) {
  const button = event.target.closest("[data-jump]");
  if (!button) return;
  const id = Number(button.dataset.jump);
  if (dialog.open) dialog.close();
  search.value = "";
  filterSkills();
  selectSkill(id, false);
  cardById[id].card.scrollIntoView({ block: "center" });
  cardById[id].nameButton.focus({ preventScroll: true });
}

// Older browsers do not implement native light dismissal for dialogs.
if (!("closedBy" in dialog)) {
  let startedOutside = false;
  function onBackdrop(event) {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX >= box.right ||
      event.clientY < box.top || event.clientY >= box.bottom;
  }
  dialog.addEventListener("pointerdown", event => {
    startedOutside = event.isPrimary && event.button === 0 && onBackdrop(event);
  });
  dialog.addEventListener("click", event => {
    if (startedOutside && onBackdrop(event)) dialog.close();
    startedOutside = false;
  });
  dialog.addEventListener("pointercancel", () => { startedOutside = false; });
}

dialogInspector.addEventListener("click", goToRequirement);
window.addEventListener("keydown", event => {
  if (event.key === "Escape") closePreview();
});
window.addEventListener("resize", positionPreview);
window.addEventListener("scroll", positionPreview, { capture: true, passive: true });
search.addEventListener("input", filterSkills);

undoButton.addEventListener("click", () => {
  if (historyStack.length === 0) return;
  ({ levels, jobLimits } = historyStack.pop());
  saveDraft();
  update();
});
resetButton.addEventListener("click", () => {
  historyStack.push({ levels, jobLimits });
  levels = emptyPlan();
  saveDraft();
  update();
});

function restoreSavedPlan(build) {
  const plan = decodePlan(build);
  if (!plan) return false;
  if (build !== encodePlan(levels, jobLimits)) historyStack.push({ levels, jobLimits });
  ({ levels, jobLimits } = plan);
  saveDraft();
  update();
  return true;
}

setupSaveSlots({
  family,
  readPlan: () => encodePlan(levels, jobLimits),
  restorePlan: restoreSavedPlan,
});

setupPlanCodes({
  job: family.slug,
  readPlan: () => encodePlan(levels, jobLimits),
  restorePlan: restoreSavedPlan,
});

const resize = new ResizeObserver(drawConnections);
for (const { grid, viewport } of jobViews) {
  resize.observe(grid);
  resize.observe(viewport);
}

function showBuildError(valid) {
  planError.textContent = valid ? "" : "この共有用URLは読み込めませんでした。";
}

window.addEventListener("hashchange", () => {
  const incomingBuild = linkBuild(location.hash);
  if (incomingBuild === null) return;
  const plan = decodePlan(incomingBuild);
  if (plan && (jobLimits.some((limit, id) => limit !== plan.jobLimits[id]) || levels.some((level, id) => level !== plan.levels[id]))) {
    historyStack.push({ levels, jobLimits });
    ({ levels, jobLimits } = plan);
    update();
  }
  showBuildError(plan !== null);
});

update();
if (incoming !== null) showBuildError(sharedPlan !== null);

const slotUrl = new URL(location.href);
if (slotUrl.searchParams.has("slot")) {
  const number = Number(slotUrl.searchParams.get("slot"));
  slotUrl.searchParams.delete("slot");
  slotUrl.hash = "";
  history.replaceState(history.state, "", slotUrl);
  try {
    const record = listSlots().find(item => item.n === number)?.record;
    if (record?.job !== family.slug || !restoreSavedPlan(record.build)) {
      planError.textContent = "この保存枠のスキル構成を読み込めませんでした。";
    }
  } catch {
    planError.textContent = "ブラウザの保存領域を開けませんでした。";
  }
}
