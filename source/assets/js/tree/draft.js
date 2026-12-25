// Keep the original localStorage keys, independent of page slugs and icon names.
function draftKey(familyId) {
  return (familyId === "knight" ? "dragonknight" : familyId) + "-planner.v1";
}

export const lastJobKey = "ro-skill-planner.last-job";

// Capture the actual stored value even when the initial plan came from a URL.
export function openDraft(familyId, slug = familyId) {
  const key = draftKey(familyId);
  let baseline;
  try { baseline = localStorage.getItem(key); } catch { /* Storage is unavailable. */ }
  let observed;
  let revision = 0;

  function save(build, overwrite = false, { editing = true } = {}) {
    const current = ++revision;
    const accepted = overwrite ? observed : undefined;
    function commit() {
      if (current !== revision) return "superseded";
      const stored = localStorage.getItem(key);
      if (stored !== build && stored !== (overwrite ? accepted : baseline)) {
        observed = stored;
        return "conflict";
      }
      if (stored !== build) localStorage.setItem(key, build);
      // A missing shortcut must never turn a successful autosave into an error.
      try {
        if (editing) localStorage.setItem(lastJobKey, slug);
        else if (localStorage.getItem(lastJobKey) === slug) localStorage.removeItem(lastJobKey);
      } catch { /* No space for metadata. */ }
      baseline = build;
      observed = undefined;
      return "saved";
    }
    // A shared Web Lock covers both comparison and write across cooperating tabs.
    if (globalThis.navigator?.locks) return navigator.locks.request(key, async () => commit());
    return commit();
  }

  function acceptOther(decode) {
    const stored = localStorage.getItem(key);
    const plan = decode(stored);
    if (plan) {
      ++revision;
      baseline = stored;
      observed = undefined;
    }
    return plan;
  }

  return { key, initial: baseline, save, acceptOther };
}
