export function setupFamilyMenu() {
  const more = { root: ".more-actions", toggle: document.querySelector("#more-toggle"), panel: document.querySelector("#more-panel") };
  const menus = [
    { root: ".family-menu", toggle: document.querySelector("#family-toggle"), panel: document.querySelector("#family-nav") },
    more,
  ];
  function showOnly(active) {
    for (const menu of menus) {
      menu.panel.hidden = menu !== active;
      menu.toggle.setAttribute("aria-expanded", String(menu === active));
    }
  }
  for (const menu of menus) {
    menu.toggle.addEventListener("click", () => showOnly(menu.panel.hidden ? menu : null));
  }
  // Move focus before the action opens a dialog so closing it returns to a visible button.
  more.panel.addEventListener("click", event => {
    if (!event.target.closest("button")) return;
    showOnly(null);
    more.toggle.focus();
  }, true);
  function closeOutside(event) {
    const active = menus.find(menu => !menu.panel.hidden);
    if (active && !event.target.closest(active.root)) showOnly(null);
  }
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const active = menus.find(menu => !menu.panel.hidden);
    if (active) {
      showOnly(null);
      active.toggle.focus();
    }
  });
  window.addEventListener("pageshow", () => showOnly(null));
}
