import { setupTouch } from "./touch.js";
import { skillIconURL } from "../shared/paths.js";
import { element } from "../ui/ui-element.js";

export function createSkillCard(skill, { columns, selectSkill, hoverSkill, applyLevel, readLevel, preview }) {
  const { slot } = skill;
  const card = document.createElement("article");
  card.className = "skill";
  card.id = "skill-" + skill.id;
  card.style.gridRowStart = Math.floor(slot / columns) + 1;
  card.style.gridColumnStart = (slot % columns) + 1;
  card.innerHTML =
    '<button type="button" class="skill-info" aria-haspopup="dialog">' +
    '<span class="skill-name">' + skill.name + '</span></button>' +
    '<button type="button" class="skill-zero" aria-label="' + skill.name + 'をLv0に戻す">' +
    '<img class="skill-icon" src="' + skillIconURL(skill.officialId) + '" alt="" width="24" height="24" loading="lazy"></button>' +
    '<div class="pips" role="group" aria-label="' + skill.name + 'のレベル"></div>';
  const nameButton = card.querySelector(".skill-info");
  if (skill.typeId !== "UNKNOWN") {
    const typeMark = element("span", skill.typeId === "ACTIVE" ? "A" : "P", "skill-type " + skill.typeId.toLowerCase());
    typeMark.title = skill.typeId === "ACTIVE" ? "アクティブスキル" : "パッシブスキル";
    typeMark.setAttribute("aria-hidden", "true");
    nameButton.querySelector(".skill-name").prepend(typeMark);
    nameButton.setAttribute("aria-description", typeMark.title);
  }

  if (skill.apTypeId) {
    const gain = skill.apTypeId === "GAIN";
    const mark = element("span", gain ? "AP+" : "AP-", "ap-mark " + (gain ? "gain" : "cost"));
    mark.title = gain ? "AP回復" : "AP消費";
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", mark.title);
    card.append(mark);
  }
  const showDetails = () => selectSkill(skill.id, true);
  setupTouch(card);
  nameButton.addEventListener("click", showDetails);
  card.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse" && !preview.dialogOpen) hoverSkill(skill.id, true);
  });
  card.addEventListener("pointerleave", () => hoverSkill(skill.id, false));
  const resetLevel = card.querySelector(".skill-zero");
  resetLevel.disabled = Boolean(skill.unavailable);
  resetLevel.addEventListener("click", () => applyLevel(skill.id, 0));
  for (const button of [nameButton, resetLevel]) {
    button.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse") preview.queue(skill.id);
    });
    button.addEventListener("pointerleave", preview.scheduleClose);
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
    const level = readLevel(skill.id);
    if (level) applyLevel(skill.id, level - 1);
  });
  return { card, nameButton, dots };
}

export function updateSkillCard({ card, dots }, level, locked) {
  card.classList.toggle("is-locked", locked);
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
