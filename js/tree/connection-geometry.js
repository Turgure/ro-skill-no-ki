// Fraction of a segment inside a box, obtained by clipping on each axis.
function fractionInside(a, b, left, top, right, bottom) {
  let first = 0, last = 1;
  for (const [start, delta, min, max] of [
    [a.x, b.x - a.x, left, right], [a.y, b.y - a.y, top, bottom],
  ]) {
    if (delta === 0) {
      if (start < min || start > max) return 0;
    } else {
      const t1 = (min - start) / delta, t2 = (max - start) / delta;
      first = Math.max(first, Math.min(t1, t2));
      last = Math.min(last, Math.max(t1, t2));
    }
  }
  return Math.max(0, last - first);
}

function followsSegment(a, b, [start, end]) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 6) return false;
  // In the other segment's coordinate system, y is perpendicular distance.
  const project = p => ({
    x: ((p.x - start.x) * dx + (p.y - start.y) * dy) / length,
    y: ((p.y - start.y) * dx - (p.x - start.x) * dy) / length,
  });
  const p = project(a), q = project(b);
  const run = Math.abs(q.x - p.x);
  if (Math.abs(q.y - p.y) > run * 0.15) return false;
  return run * fractionInside(p, q, 0, -3, length, 3) > 6;
}

export function clearSegment(a, b, obstacles, segments, source, target) {
  for (const box of obstacles) {
    if (box === source || box === target || (source && box.card === source) || (target && box.card === target)) continue;
    if (fractionInside(a, b, box.left - 2, box.top - 2, box.right + 2, box.bottom + 2) > 0) return false;
  }
  return !segments.some(segment => followsSegment(a, b, segment));
}

// Clip the center-to-center line to the source card's perimeter.
export function cardEdge(from, to) {
  const x = from.left + from.width / 2, y = from.top + from.height / 2;
  const dx = to.left + to.width / 2 - x, dy = to.top + to.height / 2 - y;
  const scale = 0.5 / Math.max(Math.abs(dx) / from.width, Math.abs(dy) / from.height);
  return { x: x + dx * scale, y: y + dy * scale };
}

// Reuse a lane only when its segments do not overlap.
export function reserveLane(tracks, key, a, b) {
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  const lanes = tracks.get(key) ?? [];
  tracks.set(key, lanes);
  let lane = lanes.findIndex(segments => segments.every(([l, r]) => end + 2 < l || start > r + 2));
  if (lane < 0) lane = lanes.push([]) - 1;
  lanes[lane].push([start, end]);
  return lane;
}

export function localDetour(from, to, gap, tracks, rowGap = Infinity) {
  const x1 = from.left + from.width / 2;
  const x2 = to.left + to.width / 2;
  const right = x2 > x1;
  const sameRow = Math.abs(from.top - to.top) < 1;
  const points = [];
  const add = (x, y) => points.push({ x, y });
  function rowOffset(edge, a, b) {
    const lane = reserveLane(tracks, "row" + Math.round(edge), a, b);
    return (5 + 6 * lane / (lane + 2)) * Math.min(1, rowGap / 14);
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
    if (Math.abs(end - start) > Math.min(40, rowGap + 1)) {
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

export function crossEndpoint(card, viewport, area, outgoing) {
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
