import { previewChange, shortageMessage } from "./analysis.js";
import { element } from "../ui/ui-element.js";

const signed = delta => (delta > 0 ? "+" : "−") + Math.abs(delta);

function impactRow({ skill, before, after, delta }, jump) {
  const row = element("button", undefined, "impact-row");
  row.type = "button";
  row.title = skill.name + "に移動";
  row.append(element("span", skill.name), element("span", "Lv " + before + " → " + after),
    element("strong", signed(delta)));
  row.addEventListener("click", () => jump(skill.id));
  return row;
}

function relatedSkills(changes, jobs, jump, reposition) {
  if (changes.length < 2) return [];
  const [target, ...others] = changes;
  const heading = target.delta > 0 ? "前提スキル" : "連鎖解除";
  const groups = jobs.map(() => []);
  for (const row of others) groups[row.skill.job].push(row);
  const multiple = groups.filter(rows => rows.length).length > 1;
  const firstJob = groups.findIndex(group => group.length);
  const nodes = [];
  if (multiple) nodes.push(element("h3", heading + "　" + others.length + "件"));
  for (const [id, job] of jobs.entries()) {
    const rows = groups[id];
    if (!rows.length) continue;
    const section = element("details");
    const name = multiple ? job.name : heading + "　" + job.name;
    section.append(element("summary", name + "　" + rows.length + "件"),
      ...rows.map(row => impactRow(row, jump)));
    section.open = !multiple || others.length <= 6 || id === firstJob;
    section.addEventListener("toggle", reposition);
    nodes.push(section);
  }
  return nodes;
}

function renderImpact(result, jobs, summary, list, warning, jump, reposition) {
  const { skill, before, next, points, changes, balances } = result;
  const action = (points > 0 ? "必要 " : "返却 ") + Math.abs(points) + " pt";
  summary.replaceChildren(element("strong", skill.name + "　Lv " + before + " → " + next),
    element("span", action));
  const rows = [];
  if (warning) rows.push(element("p", warning, "impact-error"));
  for (const { job, before, after } of balances) {
    rows.push(element("p", jobs[job].name + "　残り " + before + " → " + after + " pt"));
  }
  list.replaceChildren(...rows, ...relatedSkills(changes, jobs, jump, reposition));
  list.scrollTop = 0;
}

// On narrow screens collapsing the comparison panel may expose a button under a stationary mouse.
// Place the bubble inside the space above the dock, never hide the controls.
export function impactPlacement(rect, width, height, page, dock) {
  const gap = 8;
  const right = rect.right + gap, left = rect.left - gap - width;
  const side = right + width <= page.clientWidth - gap ? right : left;
  const center = (rect.left + rect.right - width) / 2;
  const x = Math.max(gap, Math.min(side < gap ? center : side, page.clientWidth - width - gap));
  const overlapsDock = dock && x < dock.right && x + width > dock.left;
  const bottom = (overlapsDock ? dock.top : page.clientHeight) - gap;
  let maxHeight = bottom - gap;
  let y = rect.top;
  if (side < gap) {
    const above = rect.top - gap * 2, below = bottom - rect.bottom - gap;
    const placeBelow = below >= height || below >= above;
    maxHeight = placeBelow ? below : above;
    y = placeBelow ? rect.bottom + gap : rect.top - Math.min(height, above) - gap;
  }
  return { x, y: Math.max(gap, Math.min(y, bottom - height)), maxHeight };
}

export function setupImpact({ hoverControl, planner, skills, jobs, cardById, readCurrent, canShow, preview, redraw, onJump }) {
  const box = document.querySelector("#impact");
  const summary = document.querySelector("#impact-summary");
  const list = document.querySelector("#impact-list");
  const panel = document.querySelector("#comparison");
  const marked = new Set();
  let anchor, touch;
  const mouse = hoverControl.bind(box, close);

  function close() {
    mouse.cancel();
    clear();
  }

  function clear() {
    if (!anchor) return;
    anchor = null;
    box.hidden = true;
    for (const card of marked) delete card.dataset.impact;
    marked.clear();
    redraw();
  }

  function position() {
    if (!anchor || touch) return;
    box.style.maxHeight = "";
    const { x, y, maxHeight } = impactPlacement(anchor.getBoundingClientRect(),
      box.offsetWidth, box.offsetHeight, document.documentElement, panel.hidden ? null : panel.getBoundingClientRect());
    if (maxHeight < 64) return close();
    if (maxHeight < box.offsetHeight) box.style.maxHeight = maxHeight + "px";
    box.style.left = x + "px";
    box.style.top = y + "px";
  }

  function show(skill, next, held) {
    clear();
    if (!canShow()) return close();
    const current = readCurrent();
    if (current.levels[skill.id] === next) return close();
    const result = previewChange(planner, skills, current, skill.id, next);
    if (!result?.changes.length) return close();
    preview.close();
    anchor = cardById[skill.id].card;
    touch = held;
    box.dataset.touch = String(held);
    box.style.maxHeight = "";
    box.dataset.direction = next < result.before ? "down" : "up";
    const warning = result.error && shortageMessage(planner, jobs, current, skill.id, next, result.error);
    renderImpact(result, jobs, summary, list, warning, onJump, position);
    for (const { skill, delta } of result.changes) {
      const card = cardById[skill.id].card;
      card.dataset.impact = signed(delta);
      marked.add(card);
    }
    box.hidden = false;
    position();
    redraw();
  }

  function bind(button, skill, next) {
    const queue = () => mouse.queue(() => show(skill, next, false), 180);
    button.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse") queue();
    });
    button.addEventListener("pointerleave", mouse.leave);
    button.addEventListener("focus", () => {
      if (button.matches(":focus-visible")) queue();
    });
    button.addEventListener("blur", event => {
      if (!touch && !box.contains(event.relatedTarget)) close();
    });
  }

  document.querySelector("#impact-close").addEventListener("click", close);
  window.addEventListener("click", event => {
    if (anchor && !box.contains(event.target)) close();
  });
  window.addEventListener("keydown", event => { if (event.key === "Escape") close(); }, true);
  window.addEventListener("blur", close);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", event => {
    if (!touch && event.target !== list) close();
  }, { capture: true, passive: true });
  return {
    bind, close,
    get active() { return marked.size > 0; },
    hold(skill, next) {
      mouse.cancel();
      show(skill, next, true);
    },
  };
}
