import { element, officialBody, appendRecipe, popupStatCount } from "../ui/skill-detail-view.js?view=modules";
import { loadSkillDetails } from "../shared/skill-data.js";

// Each inspector stays inside its own dialog layer.
export function createHoverPreview({ hoverControl, inspector, skills, cardById, canShow, onChange = () => {} }) {
  let previewed = null;
  const mouse = hoverControl.bind(inspector, closePreview);

  async function drawPreview(id) {
    const skill = skills[id];
    let info;
    try {
      info = await loadSkillDetails(skill);
    } catch {
      if (previewed === id) closePreview();
      return;
    }
    if (previewed !== id || !canShow()) return;
    const body = element("div", undefined, "preview-body");
    body.append(element("h2", skill.name), element("p", "MAX Lv：" + skill.max),
      element("p", "習得条件：" + (info.officialText.requirements || "なし")), element("p", "系列：" + info.officialText.type),
      element("p", "内容：" + info.description));
    if (info.effects) body.append(element("p", info.effects));
    inspector.replaceChildren(body);
    const columnCount = popupStatCount(skill, info);
    if (columnCount > 4) appendCosts(info, columnCount);
    inspector.hidden = false;
    positionPreview();
  }

  function appendCosts(info, columnCount) {
    const footer = element("div", undefined, "preview-costs");
    for (const [key, label, style] of [["spCost", "消費SP", "sp"], ["apCost", "消費AP", "ap"]]) {
      if (key === "apCost" && columnCount < 6) continue;
      const values = info.levels.map(row => row[key]);
      const costs = values.every(value => value === null) ? "−" : values.map(v => v ?? "−").join(", ");
      footer.append(element("p", label + "：" + costs, style));
    }
    inspector.append(footer);
  }

  function queuePreview(id) {
    if (!canShow()) return;
    mouse.queue(() => {
      if (!canShow()) return closePreview();
      if (previewed === id) return;
      previewed = id;
      inspector.hidden = true;
      drawPreview(id);
      onChange();
    }, 165);
  }

  function closePreview() {
    mouse.cancel();
    if (previewed === null) return;
    previewed = null;
    inspector.hidden = true;
    onChange();
  }

  function positionPreview() {
    if (previewed === null || inspector.hidden) return;
    const card = cardById[previewed].card;
    const anchor = card.getBoundingClientRect();
    const page = document.documentElement;
    const frame = card.closest(".tree-viewport")?.getBoundingClientRect() ?? { left:0, right:page.clientWidth };
    const space = 10;
    const left = Math.max(anchor.left, frame.left);
    const right = Math.min(anchor.right, frame.right);
    if (card.hidden || right <= left || anchor.bottom <= 0 || anchor.top >= page.clientHeight) {
      closePreview();
      return;
    }
    const gap = 5;
    const maxLeft = page.clientWidth - inspector.offsetWidth - space;
    const fitsRight = right + gap <= maxLeft;
    const fitsLeft = left - gap - inspector.offsetWidth >= space;
    if (fitsRight || fitsLeft) {
      inspector.style.maxHeight = "";
      inspector.style.left = (fitsRight ? right + gap : left - inspector.offsetWidth - gap) + "px";
      const maxTop = page.clientHeight - inspector.offsetHeight - space;
      inspector.style.top = Math.max(space, Math.min(anchor.top, maxTop)) + "px";
      return;
    }
    // A pointer-interactive popup must not intercept clicks on its own trigger.
    const above = anchor.top - gap - space;
    const below = page.clientHeight - anchor.bottom - gap - space;
    const room = Math.max(above, below);
    if (room < 64) return closePreview();
    inspector.style.maxHeight = room + "px";
    inspector.style.left = Math.max(space, Math.min(left, maxLeft)) + "px";
    inspector.style.top = (above > below ? anchor.top - gap - inspector.offsetHeight : anchor.bottom + gap) + "px";
  }

  return {
    get current() { return previewed; },
    queue: queuePreview, scheduleClose: mouse.leave, close: closePreview, position: positionPreview,
  };
}

export function createSkillPreview({ hoverControl, skills, jobs, cardById, readLevel, onChange, onJump }) {
  const inspector = document.querySelector("#inspector");
  const dialog = document.querySelector("#skill-details");
  const dialogInspector = document.querySelector("#dialog-inspector");
  const hover = createHoverPreview({ hoverControl, inspector, skills, cardById, onChange, canShow:() => !dialog.open });

  async function drawDetails(id) {
    const skill = skills[id];
    const status = element("p", "読み込み中…");
    dialogInspector.replaceChildren(status);
    let info;
    try {
      info = await loadSkillDetails(skill);
    } catch {
      status.textContent = "詳細を読み込めませんでした。もう一度開いてください。";
      return;
    }
    if (!status.isConnected || !dialog.open) return;
    const current = readLevel(id);
    const header = element("header", undefined, "detail-head");
    header.append(element("p", jobs[skill.job].name, "overline"), element("h2", skill.name),
      element("p", skill.unavailable ? "未実装" : "習得 Lv " + current + " / " + skill.max, "detail-level"));
    const body = officialBody(skill, current, popupStatCount(skill, info), info);
    const treeRequirements = skill.prerequisites.filter(([parent]) => !skills[parent].free);
    if (treeRequirements.length) {
      const list = element("ul", undefined, "requires");
      for (const [parent, level] of treeRequirements) {
        const met = readLevel(parent) >= level;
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
    appendRecipe(body, info);
    dialogInspector.replaceChildren(header, body);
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

  dialogInspector.addEventListener("click", event => {
    const button = event.target.closest("[data-jump]");
    if (!button) return;
    dialog.close();
    onJump(Number(button.dataset.jump));
  });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") hover.close();
  });
  window.addEventListener("resize", hover.position);
  window.addEventListener("scroll", hover.position, { capture: true, passive: true });

  return {
    get current() { return hover.current; },
    get dialogOpen() { return dialog.open; },
    queue: hover.queue,
    scheduleClose: hover.scheduleClose,
    close: hover.close,
    showDetails(id) {
      drawDetails(id);
      dialog.showModal();
      dialog.scrollTop = 0;
    },
    refresh(selected) {
      hover.position();
      if (dialog.open) drawDetails(selected);
    },
  };
}
