// Keep the original localStorage keys, independent of page slugs and icon names.
function draftKey(familyId) {
  return (familyId === "knight" ? "dragonknight" : familyId) + "-planner.v1";
}

export function loadDraft(familyId, decodePlan) {
  try {
    return decodePlan(localStorage.getItem(draftKey(familyId)));
  } catch {
    return null;
  }
}

export function writeDraft(familyId, build) {
  try {
    localStorage.setItem(draftKey(familyId), build);
    return true;
  } catch {
    return false;
  }
}
