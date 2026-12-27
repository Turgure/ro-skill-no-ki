export const historyReadKey = "ro-skill-planner.history.read";

// A cached page must not roll back the last read version.
export function hasUnreadRelease(release, read) {
  if (read === null) return false;
  if (typeof read !== "string" || !/^v\d+\.\d+(?:\.\d+)?$/.test(read)) return true;
  const current = release.slice(1).split(".").map(Number);
  const previous = read.slice(1).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (current[i] ?? 0) - (previous[i] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
}

export function setupHistoryBadge() {
  const badge = document.getElementById("history-badge");
  if (!badge) return;
  const release = badge.dataset.release;
  const notice = document.getElementById("release-notice");
  const historyPage = document.documentElement.dataset.page === "history";

  function refresh(markRead) {
    try {
      const read = localStorage.getItem(historyReadKey);
      const unread = hasUnreadRelease(release, read);
      badge.hidden = historyPage || !unread;
      if (notice) notice.hidden = !unread;
      // Keep the notice on this view. The next navigation reads the saved version.
      if (markRead && (read === null || (unread && (notice || historyPage)))) {
        localStorage.setItem(historyReadKey, release);
      }
    } catch {
      // A blocked store must not break navigation or imply a known unread state.
      badge.hidden = true;
      if (notice) notice.hidden = true;
    }
  }
  function view() {
    const visible = document.visibilityState === "visible";
    refresh(visible);
    if (!visible) document.addEventListener("visibilitychange", view, { once: true });
  }
  view();
  // The initial pageshow belongs to the same view. Only a cache restore is a new one.
  window.addEventListener("pageshow", event => {
    if (event.persisted) view();
  });
  window.addEventListener("storage", event => {
    if (event.key === historyReadKey || event.key === null) refresh(false);
  });
}
