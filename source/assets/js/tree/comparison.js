import { comparisonSource, snapshotSlots } from "./comparison-sources.js";
import { element } from "../ui/ui-element.js";

function transition(before, after) {
  return before === after ? String(after) : before + " → " + after;
}

function skillChange(skill, before, after, jump) {
  const gain = after > before;
  const sign = (gain ? "+" : "−") + Math.abs(after - before);
  const label = before === 0 ? "習得 " : after === 0 ? "解除 " : "";
  const row = element("button", undefined, "comparison-row");
  row.type = "button";
  row.append(element("span", skill.name), element("span", "Lv " + transition(before, after)),
    element("strong", label + sign, gain ? "increase" : "decrease"));
  row.addEventListener("click", () => jump(skill.id));
  return { row, sign };
}

function jobSummary(job, id, first, second) {
  const stats = [];
  if (first.jobLimits[id] !== second.jobLimits[id]) {
    stats.push("JobLv上限 " + transition(first.jobLimits[id], second.jobLimits[id]));
  }
  for (const [key, label] of [["used", "使用"], ["remaining", "残り"], ["spentOnLower", "下位職に使用"]]) {
    const before = first.usage[key][id], after = second.usage[key][id];
    if (key !== "spentOnLower" || before || after) stats.push(label + " " + transition(before, after) + " pt");
  }
  const heading = element("h3");
  heading.append(element("span", job.name), element("span", stats.join("　")));
  return heading;
}

export function setupComparison(options) {
  const { job, jobs, layout, cardById, pointUsage, onJump } = options;
  const panel = document.querySelector("#comparison");
  const open = document.querySelector("#open-comparison");
  const toggle = document.querySelector("#comparison-toggle");
  const body = document.querySelector("#comparison-body");
  const help = document.querySelector("#comparison-help");
  const notice = document.querySelector("#comparison-notice");
  const list = document.querySelector("#comparison-list");
  const marked = new Set();
  const a = comparisonSource("a", options, changed);
  const b = comparisonSource("b", options, changed);
  let snapshot, comparison;
  let generation = 0;

  function expand(expanded) {
    toggle.setAttribute("aria-expanded", String(expanded));
    body.hidden = !expanded;
  }

  function clear() {
    for (const card of marked) delete card.dataset.change;
    marked.clear();
    comparison = null;
    list.replaceChildren();
    help.hidden = true;
    help.textContent = "";
  }

  function jump(id) {
    expand(false);
    onJump(id);
  }

  function renderChanges(first, second) {
    first.usage ??= pointUsage(first.levels, first.jobLimits);
    second.usage ??= pointUsage(second.levels, second.jobLimits);
    let count = 0;
    for (const [id, skills] of layout.entries()) {
      const rows = [];
      for (const skill of skills) {
        const before = first.levels[skill.id], after = second.levels[skill.id];
        if (before === after) continue;
        const { row, sign } = skillChange(skill, before, after, jump);
        const { card } = cardById[skill.id];
        card.dataset.change = sign;
        marked.add(card);
        rows.push(row);
      }
      const limitChanged = first.jobLimits[id] !== second.jobLimits[id];
      count += rows.length + Number(limitChanged);
      if (rows.length || limitChanged || first.usage.spentOnLower[id] !== second.usage.spentOnLower[id]) {
        list.append(jobSummary(jobs[id], id, first, second), ...rows);
      }
    }
    return count;
  }

  function showSkillHelp() {
    const live = [a, b].some(source => source.get().value === "current");
    help.textContent = live ? "スキルを選ぶとツリーに移動します。" : "± はAからBへの変化です。ツリーは編集中の配分です。";
    help.hidden = false;
  }

  function refresh() {
    if (!snapshot) return;
    const scroll = body.scrollTop;
    clear();
    // A failed re-read invalidates only stored plans. Keep the selected numbers for retry.
    const resolve = source => snapshot.warning && /^\d+$/.test(source.get().value)
      ? {} : source.resolve(snapshot.slots);
    const left = resolve(a), right = resolve(b);
    const errors = [left, right].map((source, i) => source.error ? (i ? "B　" : "A　") + source.error : "");
    notice.textContent = [...errors, snapshot.warning].filter(Boolean).join("　");
    notice.hidden = !notice.textContent;
    if (!left.plan || !right.plan) {
      toggle.textContent = "構成比較　入力を確認";
      return;
    }
    const count = renderChanges(left.plan, right.plan);
    comparison = { first: left.plan, second: right.plan };
    if (marked.size) showSkillHelp();
    const label = left.label === right.label ? "構成A → B" : left.label + " → " + right.label;
    toggle.textContent = label + "　" + (count ? "差分 " + count + "件" : "差分なし");
    body.scrollTop = scroll;
  }

  // Reuse the save dialog's and storage listener's lists. Skill edits never scan storage.
  function updateSlots(records) {
    if (!snapshot) return false;
    if (records === null) {
      snapshot.warning = "保存枠を更新できませんでした。セーブ・ロードを開いて再取得してください。";
      refresh();
      return true;
    }
    const previous = snapshot.slots;
    let labelsChanged = previous.size !== records.length;
    let changedBuild = false;
    for (const { n, record } of records) {
      const old = previous.get(String(n));
      if (old?.memo !== record.memo) labelsChanged = true;
      if (old?.build !== record.build) changedBuild = true;
    }
    if (!labelsChanged && !changedBuild && !snapshot.warning) return false;
    const slots = new Map(records.map(({ n, record }) => [String(n), record]));
    snapshot = { slots };
    if (labelsChanged) {
      const missing = new Set([a.get().value, b.get().value].filter(value => /^\d+$/.test(value) && !slots.has(value)));
      a.updateChoices(slots, missing);
      b.updateChoices(slots, missing);
    }
    refresh();
    return true;
  }

  function changed() {
    refresh();
    options.onSourcesChange();
    body.scrollTop = 0;
  }

  function end() {
    generation++;
    snapshot = null;
    a.clear();
    b.clear();
    clear();
    panel.hidden = true;
  }

  async function show() {
    const request = ++generation;
    if (!snapshot) {
      const result = await snapshotSlots(job);
      if (request !== generation) return;
      snapshot = result;
      a.populate(result.slots, "start");
      b.populate(result.slots, "current");
    }
    panel.hidden = false;
    expand(true);
    changed();
    toggle.focus({ preventScroll: true });
  }

  open.disabled = false;
  open.addEventListener("click", show);
  document.querySelector("#comparison-swap").addEventListener("click", () => {
    const previous = a.get();
    a.set(b.get());
    b.set(previous);
    changed();
  });
  toggle.addEventListener("click", () => expand(body.hidden));
  document.querySelector("#comparison-end").addEventListener("click", () => {
    end();
    document.querySelector("#more-toggle").focus({ preventScroll: true });
  });
  return { refresh, updateSlots, end, collapse() { if (snapshot) expand(false); }, get difference() { return comparison; } };
}
