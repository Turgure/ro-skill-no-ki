export function setupFamilyMenu() {
  const familyToggle = document.querySelector("#family-toggle");
  const familyNav = document.querySelector("#family-nav");
  function showFamilyMenu(open) {
    familyNav.hidden = !open;
    familyToggle.setAttribute("aria-expanded", String(open));
  }
  familyToggle.addEventListener("click", () => showFamilyMenu(familyNav.hidden));
  document.addEventListener("click", event => {
    if (!familyNav.hidden && !event.target.closest(".family-menu")) showFamilyMenu(false);
  });
  document.addEventListener("focusin", event => {
    if (!familyNav.hidden && !event.target.closest(".family-menu")) showFamilyMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !familyNav.hidden) {
      showFamilyMenu(false);
      familyToggle.focus();
    }
  });
  window.addEventListener("pageshow", () => showFamilyMenu(false));
}
