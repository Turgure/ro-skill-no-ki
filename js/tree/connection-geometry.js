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
