import { cardEdge, clearSegment, crossEndpoint, localDetour, reserveLane } from "./connection-geometry.js";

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
    gain: style.getPropertyValue("--impact-gain").trim(),
    loss: style.getPropertyValue("--impact-loss").trim(),
    background: style.getPropertyValue("--connection").trim(),
  };
}

export function setupConnections({ tree, skills, layout, jobViews, cardById, activeSkill, readLevel,
  previewActive = () => false, crossCanvas = document.querySelector("#cross-connections") }) {
  const crossRequirements = skills.filter(skill => !skill.free).flatMap(child => child.prerequisites
    .filter(([parentId]) => !skills[parentId].free && skills[parentId].job !== child.job)
    .map(([parentId, required]) => ({ parentId, childId: child.id, required })));
  let crossFrame = 0;
  let minRowGap;

  let palette = connectionColors();
  window.addEventListener("themechange", () => {
    palette = connectionColors();
    drawConnections();
  });

  function edgeRelation(parent, child, focus) {
    if (!previewActive()) return relationOf(parent, child, focus);
    const from = cardById[parent].card.dataset.impact, to = cardById[child].card.dataset.impact;
    if (from && to) return from.startsWith("+") ? "gain" : "loss";
    return "background";
  }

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

  function drawConnections() {
    const focus = activeSkill();
    minRowGap = Infinity;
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
      const rowGap = parseFloat(styles.rowGap) || Infinity;
      minRowGap = Math.min(minRowGap, rowGap);
      const tracks = new Map();
      const rects = new Map();
      for (const { id } of layout[job]) {
        if (!cardById[id].card.hidden) {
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
            ? [a, b] : localDetour(from, to, gap, tracks, rowGap);
          const path = new Path2D();
          path.moveTo(points[0].x, points[0].y);
          for (let i = 1; i < points.length; i++) {
            path.lineTo(points[i].x, points[i].y);
            segments.push([points[i - 1], points[i]]);
          }
          paths.push({ path, relation: edgeRelation(parentId, childId, focus), met: readLevel(parentId) >= required });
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
      const relation = edgeRelation(parentId, childId, focus);
      const met = readLevel(parentId) >= required;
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
      return (2 + 9 * lane / (lane + 2)) * Math.min(1, minRowGap / 14);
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

  const resize = new ResizeObserver(drawConnections);
  for (const { grid, viewport } of jobViews) {
    viewport.addEventListener("scroll", queueCrossConnections, { passive: true });
    resize.observe(grid);
    resize.observe(viewport);
  }
  return drawConnections;
}
