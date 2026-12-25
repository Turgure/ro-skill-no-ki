import { element } from "../ui/ui-element.js";
import { skillIconURL } from "../shared/paths.js";
import { setupConnections } from "./connections.js";
import { createHoverPreview } from "./skill-preview.js";
import { setupTouch } from "./touch.js";

// The overview has navigation buttons only. It shares the editor's slots and line routing.
export function setupOverview({ hoverControl, skills, jobs, layout, columns, readLevel, readRemaining, readComparison, onJump, beforeOpen }) {
  const dialog = document.querySelector("#tree-overview");
  const tree = document.querySelector("#overview-map");
  const opener = document.querySelector("#open-overview");
  const guide = document.querySelector("#overview-guide");
  const normalGuide = guide.textContent;
  const cardById = [];
  const balances = [];
  const hover = createHoverPreview({
    hoverControl, inspector:document.querySelector("#overview-preview"), skills, cardById,
    canShow:() => dialog.open && window.matchMedia("(min-width: 60rem)").matches,
  });
  dialog.addEventListener("scroll", hover.close);
  dialog.addEventListener("close", hover.close);
  window.addEventListener("resize", hover.close);
  let draw, difference;
  const displayedLevel = id => difference?.second.levels[id] ?? readLevel(id);

  function makeNode(skill) {
    const card = element("button", undefined, "skill overview-node");
    card.type = "button";
    card.style.gridRowStart = Math.floor(skill.slot / columns) + 1;
    card.style.gridColumnStart = skill.slot % columns + 1;
    const icon = element("img");
    icon.src = skillIconURL(skill.officialId);
    icon.alt = "";
    icon.draggable = false;
    const badge = element("span", undefined, "overview-level");
    card.append(icon, badge, element("span", skill.name, "overview-name"));
    card.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse") hover.queue(skill.id);
    });
    card.addEventListener("pointerleave", hover.scheduleClose);
    card.addEventListener("focus", () => {
      if (card.matches(":focus-visible")) hover.queue(skill.id);
    });
    card.addEventListener("blur", hover.close);
    setupTouch(card);
    card.addEventListener("click", () => {
      if (!dialog.open) return;
      hover.close();
      dialog.close();
      onJump(skill.id);
    });
    cardById[skill.id] = { card, badge, skill };
    return card;
  }

  function makeJob(jobSkills, id) {
    const group = element("section", undefined, "job");
    group.dataset.tier = String(id);
    const heading = element("div", undefined, "job-heading");
    balances[id] = element("p", undefined, "balance overview-balance");
    heading.append(element("h2", jobs[id].name), balances[id]);
    const grid = element("div", undefined, "cards");
    const canvas = element("canvas", undefined, "connections");
    canvas.setAttribute("aria-hidden", "true");
    grid.append(canvas);
    for (const skill of jobSkills) grid.append(makeNode(skill));
    group.append(heading, grid);
    tree.append(group);
    return { group, viewport:grid, grid, canvas };
  }

  function refresh() {
    difference = readComparison();
    guide.textContent = difference ? "A → B の増減　Lvと残りはBの値" : normalGuide;
    const remaining = difference?.second.usage.remaining ?? readRemaining();
    balances.forEach((balance, id) => {
      let text = "残り " + remaining[id] + " pt";
      if (difference) {
        const from = difference.first.jobLimits[id], to = difference.second.jobLimits[id];
        if (from !== to) text = "上限 " + from + " → " + to + "　" + text;
      }
      balance.textContent = text;
    });
    for (const node of cardById) {
      if (!node) continue;
      const { card, badge, skill } = node;
      const level = displayedLevel(skill.id);
      const before = difference?.first.levels[skill.id] ?? level;
      let label = skill.name + (skill.unavailable ? " 未実装" : " Lv " + level);
      if (before !== level) {
        const delta = (level > before ? "+" : "−") + Math.abs(level - before);
        card.dataset.delta = delta;
        label = skill.name + " Lv " + before + " → " + level + "（" + delta + "）";
      } else {
        delete card.dataset.delta;
      }
      badge.textContent = skill.unavailable ? "–" : String(level);
      card.setAttribute("aria-label", label + " に移動");
      card.classList.toggle("is-learned", level > 0);
    }
    draw();
  }

  opener.disabled = false;
  opener.addEventListener("click", () => {
    beforeOpen();
    if (!draw) {
      // Count actual grid tracks, including empty slots but excluding non-tree skills.
      const rows = layout.reduce((sum, row) => sum + Math.floor((row.at(-1)?.slot ?? 0) / columns) + 1, 0);
      tree.style.setProperty("--overview-rows", rows);
      tree.style.setProperty("--overview-jobs", layout.length);
      draw = setupConnections({
        tree, skills, layout, jobViews:layout.map(makeJob), cardById, readLevel: displayedLevel,
        activeSkill:() => null, crossCanvas:tree.querySelector("canvas"),
      });
    }
    dialog.showModal();
    dialog.scrollTop = 0;
    refresh();
  });
  return { get open() { return dialog.open; }, refresh };
}
