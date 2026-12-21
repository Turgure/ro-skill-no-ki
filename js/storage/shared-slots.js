import { loadJobNames } from "../shared/skill-data.js";
import { treeURL } from "../shared/paths.js";

// Each active slot has its own key so writes to different slots never collide.
export const capacity = 100;
const prefix = "ro-skill-planner.shared-slot.";
export function isSlotKey(key) {
  return key.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length));
}
export const jobNames = new Map();
let loadingNames;
export function ensureJobNames() {
  return loadingNames ??= loadJobNames().then(names => {
    for (const [slug, name] of names) jobNames.set(slug, name);
  }).catch(error => {
    loadingNames = null;
    throw error;
  });
}

function decode(raw) {
  if (raw === null) return null;
  try {
    const record = JSON.parse(raw);
    if (jobNames.has(record?.job) && typeof record.build === "string" &&
        /^3-[A-Za-z0-9_-]+$/.test(record.build) && typeof record.memo === "string") {
      return { job: record.job, build: record.build, memo: record.memo };
    }
  } catch { /* An unreadable slot can still be replaced explicitly. */ }
  return null;
}

export function listSlots() {
  if (!jobNames.size) throw new Error("Job names not loaded");
  return Array.from({ length: capacity }, (_, i) => {
    const n = i + 1;
    const value = localStorage.getItem(prefix + n);
    const raw = value === "null" ? null : value;
    return { n, raw, record: decode(raw) };
  });
}

export function writeSlot(n, record) {
  if (!Number.isInteger(n) || n < 1 || n > capacity) throw new RangeError();
  if (!jobNames.size) throw new Error("Job names not loaded");
  localStorage.setItem(prefix + n, JSON.stringify(record));
}

export function loadLink({ n, record }) {
  const url = treeURL(record.job);
  url.hash = "slot=" + n;
  return url.href;
}

export function showHomeSlots() {
  const list = document.querySelector("#saved-list");
  const count = document.querySelector("#saved-count");
  const button = document.querySelector("#open-saves");
  const slotCount = document.querySelector("#slot-count");
  const note = document.querySelector("#saved-note");

  const retry = document.querySelector("#saved-retry");
  retry.addEventListener("click", render);
  let revision = 0;
  async function render() {
    const current = ++revision;
    retry.hidden = true;
    try {
      await ensureJobNames();
    } catch {
      if (current !== revision) return;
      note.textContent = "保存枠の職業一覧を取得できませんでした。";
      retry.hidden = false;
      return;
    }
    if (current !== revision) return;
    list.replaceChildren();
    try {
      const slots = listSlots();
      const used = slots.filter(item => item.raw !== null).length;
      button.hidden = used === 0;
      slotCount.textContent = "（" + used + "件）";
      count.textContent = used + " / " + capacity;
      note.textContent = used ? "" : "各職業のスキルツリーからスキル構成をセーブできます。";
      for (const item of slots) {
        if (item.raw === null) continue;
        const row = document.createElement("li");
        const link = document.createElement(item.record ? "a" : "span");
        const number = document.createElement("small");
        number.textContent = String(item.n).padStart(2, "0");
        const job = document.createElement("strong");
        job.textContent = item.record ? jobNames.get(item.record.job) : "読み込み不可";
        const memo = document.createElement("span");
        if (item.record) {
          link.href = loadLink(item);
          memo.textContent = item.record.memo.trim() || "メモなし";
        }
        link.append(number, job, memo);
        row.append(link);
        list.append(row);
      }
    } catch {
      retry.hidden = false;
      button.hidden = true;
      count.textContent = "";
      note.textContent = "ブラウザの保存領域を開けませんでした。";
    }
  }
  render();
  window.addEventListener("pageshow", render);
  window.addEventListener("saveschange", render);
  window.addEventListener("storage", event => {
    if (!event.key || isSlotKey(event.key)) render();
  });
}
