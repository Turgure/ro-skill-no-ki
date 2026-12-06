// Apply the saved palette before the stylesheet is painted.
(() => {
  const key = "ro-skill-planner.theme";
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');

  function apply(value) {
    const theme = value === "light" ? "light" : "dark";
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    meta.content = theme === "light" ? "#eef4f5" : "#101c22";
    const toggle = document.querySelector("#theme-toggle");
    if (toggle) {
      toggle.title = theme === "light" ? "ダークに切り替える" : "ライトに切り替える";
      toggle.setAttribute("aria-label", toggle.title);
    }
    if (changed) window.dispatchEvent(new Event("themechange"));
  }

  function restore() {
    try {
      apply(localStorage.getItem(key));
    } catch {
      apply(root.dataset.theme);
    }
  }

  restore();
  document.addEventListener("DOMContentLoaded", () => {
    apply(root.dataset.theme);
    document.querySelector("#theme-toggle").addEventListener("click", () => {
      apply(root.dataset.theme === "light" ? "dark" : "light");
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {
        // The current page still supports switching when storage is unavailable.
      }
    });
  });
  window.addEventListener("pageshow", restore);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) restore();
  });
})();
