import { batchSlotChanges, ensureJobNames, isSlotKey, listSlots } from "../storage/shared-slots.js?view=modules";

// Refresh the slot index on writes and dialog open, never on each skill tap.
export function createSaveState({ family, readPlan, getContext, emptyBuild, initial, draftKey, onSlots }) {
  const label = document.querySelector("#saves-dialog").querySelector("#plan-state");
  let records;
  let auto = initial ? "saved" : "";
  let autoBuild = initial;

  function render(all) {
    if (all) {
      records = all.filter(item => item.record?.job === family.slug);
      onSlots(records);
    }
    const context = getContext();
    // The first successful slot listing may arrive after an edit. Match the opening
    // build once, in slot order. A null origin (reset, deletion or no match) stays unbound.
    if (records && context.origin === undefined) {
      const match = records.find(item => item.record.build === context.start);
      context.origin = match ? { n: match.n, raw: match.raw } : null;
    }
    const build = readPlan();
    const { origin, resetBuild, sharedBuild } = context;
    const original = origin && records?.find(item => item.n === origin.n && item.raw === origin.raw);
    // A matching build in a different slot must not switch the editing context.
    const candidate = original ?? records?.find(item => item.record.build === build);
    const saved = candidate?.record.build === build ? candidate : null;
    const shared = !original && build === sharedBuild;
    const changed = !saved && (Boolean(original) || (!shared && build !== resetBuild && build !== emptyBuild));
    const state = autoBuild === build ? auto : "";
    let text = "新しい構成";
    if (saved) text = saved.n + "番・保存済み";
    else if (shared) text = "共有用URLの構成";
    else if (original) text = original.n + "番・変更あり";
    else if (state === "saved") text = "自動保存済み";
    else if (changed) text = "変更あり";
    if (!saved && state === "failed") text = "自動保存に失敗しました";
    if (!saved && state === "conflict") text = "自動保存を一時停止中";
    if (state === "pending" && !saved) text = "自動保存中…";
    if (label.textContent !== text) label.textContent = text;
    label.hidden = false;
    return changed;
  }

  function unavailable() {
    records = undefined;
    onSlots(null);
    render();
  }

  function refresh() {
    let all;
    try { all = listSlots(); } catch { return unavailable(); }
    render(all);
  }
  const schedule = batchSlotChanges(refresh);
  window.addEventListener("storage", event => {
    if ((!event.key || event.key === draftKey) && auto === "saved") {
      autoBuild = event.newValue ?? null;
      render();
    }
    if (!event.key || isSlotKey(event.key)) return schedule();
  });
  window.addEventListener("saveschange", refresh);
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
  ensureJobNames().then(refresh, () => render());

  function autosave(build, state) {
    auto = state;
    autoBuild = build;
    render();
  }

  return { render, autosave, unavailable };
}
