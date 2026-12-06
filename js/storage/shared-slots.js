// Each active slot has its own key so writes to different slots never collide.
export const capacity = 100;
const legacyCapacity = 20;
const prefix = "ro-skill-planner.shared-slot.";
const indexKey = prefix + "legacy-index";
export const jobNames = new Map([...document.querySelectorAll("#chooser .career")].map(link => [
  new URL(link.href).searchParams.get("job"), link.querySelector("strong").textContent,
]));

function decode(raw, legacyJob) {
  try {
    const record = JSON.parse(raw);
    const job = legacyJob ?? record?.job;
    if (jobNames.has(job) && typeof record?.build === "string" && typeof record.memo === "string") {
      return { job, build: record.build, memo: record.memo };
    }
  } catch { /* An unreadable slot can still be replaced explicitly. */ }
  return null;
}

// Freeze the old-to-new mapping in one write. Legacy data stays in place until
// its shared slot is edited. Surplus records remain accessible from the home page.
function legacyIndex() {
  const previous = localStorage.getItem(indexKey);
  if (previous !== null) return JSON.parse(previous);
  const slots = Array(legacyCapacity).fill(null);
  const collisions = [];
  for (const job of jobNames.keys()) {
    for (let n = 1; n <= legacyCapacity; n++) {
      const key = "ro-skill-planner.slot." + job + "." + n;
      if (localStorage.getItem(key) === null) continue;
      const entry = { job, key };
      if (slots[n - 1]) collisions.push(entry);
      else slots[n - 1] = entry;
    }
  }
  for (let i = 0; i < legacyCapacity && collisions.length; i++) {
    if (!slots[i]) slots[i] = collisions.shift();
  }
  const index = slots.concat(collisions);
  if (index.some(Boolean)) localStorage.setItem(indexKey, JSON.stringify(index));
  return index;
}

export function listSlots() {
  const index = legacyIndex();
  return Array.from({ length: Math.max(capacity, index.length) }, (_, i) => {
    const legacy = index[i];
    const n = i + 1;
    let raw = localStorage.getItem(prefix + n);
    let legacyJob;
    if (raw === null && legacy) {
      raw = localStorage.getItem(legacy.key);
      legacyJob = legacy.job;
    }
    // A tombstone prevents an explicitly deleted inherited slot from returning.
    if (raw === "null") raw = null;
    return { n, raw, record: decode(raw, legacyJob) };
  });
}

export function writeSlot(n, record) {
  if (!Number.isInteger(n) || n < 1 || n > capacity) throw new RangeError();
  localStorage.setItem(prefix + n, JSON.stringify(record));
}

export function loadLink({ n, record }) {
  return "?job=" + encodeURIComponent(record.job) + "&slot=" + n;
}

export function showHomeSlots() {
  const list = document.querySelector("#saved-list");
  const count = document.querySelector("#saved-count");
  const note = document.querySelector("#saved-note");
  const archive = document.querySelector("#saved-archive");

  function render() {
    list.replaceChildren();
    archive.hidden = true;
    archive.querySelector("ul").replaceChildren();
    try {
      const slots = listSlots();
      const used = slots.slice(0, capacity).filter(item => item.raw !== null).length;
      count.textContent = used + " / " + capacity;
      note.textContent = used ? "" : "各職業のスキルツリーからスキル構成をセーブできます。";
      for (const item of slots) {
        if (item.raw === null) continue;
        const archived = item.n > capacity;
        const row = document.createElement("li");
        const link = document.createElement(item.record ? "a" : "span");
        const number = document.createElement("small");
        number.textContent = archived ? "旧枠" : String(item.n).padStart(2, "0");
        const job = document.createElement("strong");
        job.textContent = item.record ? jobNames.get(item.record.job) : "読み込み不可";
        const memo = document.createElement("span");
        if (item.record) {
          link.href = loadLink(item);
          memo.textContent = item.record.memo.trim() || "メモなし";
        }
        link.append(number, job, memo);
        row.append(link);
        if (archived) archive.hidden = false;
        (archived ? archive.querySelector("ul") : list).append(row);
      }
    } catch {
      count.textContent = "";
      note.textContent = "ブラウザの保存領域を開けませんでした。";
    }
  }
  render();
  window.addEventListener("pageshow", render);
  window.addEventListener("saveschange", render);
  window.addEventListener("storage", event => {
    if (!event.key || event.key.startsWith("ro-skill-planner.")) render();
  });
}
