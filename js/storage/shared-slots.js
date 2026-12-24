import { loadJobNames } from "../shared/skill-data.js";
import { treeURL } from "../shared/paths.js";

// Each active slot has its own key so writes to different slots never collide.
const prefix = "ro-skill-planner.shared-slot.";
export const maxSlot = 9999;
export function validNumber(n) {
  return Number.isInteger(n) && n > 0 && n <= maxSlot;
}

export function slotNumber(text) {
  if (typeof text !== "string" || !/^[1-9][0-9]*$/.test(text)) return null;
  const n = Number(text);
  return validNumber(n) ? n : null;
}

export function isSlotKey(key) {
  return typeof key === "string" && key.startsWith(prefix) && slotNumber(key.slice(prefix.length)) !== null;
}

// Only occupied numbers, including unreadable saves, reserve space.
export function firstAvailable(records) {
  let next = 1;
  for (const { n } of records) {
    if (n !== next) break;
    next++;
  }
  return next <= maxSlot ? next : null;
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

export function validRecord(record) {
  if (!record || !jobNames.has(record.job) || typeof record.memo !== "string" ||
      typeof record.build !== "string" || !/^3-[A-Za-z0-9_-]+$/.test(record.build) ||
      Object.keys(record).some(k => !["job", "memo", "build", "updatedAt"].includes(k))) return false;
  if ("updatedAt" in record) {
    const date = record.updatedAt;
    if (typeof date !== "string" || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString() !== date) return false;
  }
  return true;
}

function decode(raw) {
  if (raw === null) return null;
  try {
    const record = JSON.parse(raw);
    // Keep both fields of existing local saves. Backup files never use this path.
    if (record && typeof record === "object" && "name" in record) {
      const { name, memo } = record;
      if (typeof name !== "string" || name.length > 60 || /[\r\n]/.test(name) || typeof memo !== "string") return null;
      record.memo = [name, memo].filter(Boolean).join("\n");
      delete record.name;
    }
    if (validRecord(record)) return record;
  } catch { /* An unreadable slot can still be replaced explicitly. */ }
  return null;
}

const slotDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "short", timeStyle: "short" });
export function updated(record) {
  return record?.updatedAt ? slotDate.format(new Date(record.updatedAt)) : "未記録";
}

export function filterJobs(filter, slots) {
  const jobs = new Set(slots.map(s => s.record?.job).filter(Boolean));
  const selected = filter.value;
  filter.replaceChildren(new Option("すべての職業", ""), ...Array.from(jobs, job => new Option(jobNames.get(job), job)));
  filter.value = jobs.has(selected) ? selected : "";
  filter.disabled = !jobs.size;
  return filter.value ? slots.filter(s => s.record?.job === filter.value) : slots;
}

export function withSlotLock(action) {
  return globalThis.navigator?.locks ? navigator.locks.request(prefix, async () => action()) : action();
}

// Keep the exact previous bytes, including the distinction between missing and cleared keys.
export function replaceSlots(changes) {
  const writes = changes.map(({ n, raw, next }) => {
    if (!validNumber(n) || !validRecord(next)) throw new RangeError();
    const key = prefix + n;
    const old = localStorage.getItem(key);
    if ((old === "null" ? null : old) !== raw) throw new Error("別のタブで保存枠が変更されました。ファイルを選び直してください。");
    const value = JSON.stringify(next);
    return { key, old, value, delta: value.length - (old?.length ?? 0) };
  }).sort((a, b) => a.delta - b.delta);
  const done = [];
  try {
    for (const write of writes) {
      localStorage.setItem(write.key, write.value);
      done.push(write);
    }
  } catch {
    let restored = true;
    for (const { key, old, value } of done.reverse()) {
      try {
        if (localStorage.getItem(key) !== value) restored = false;
        else if (old === null) localStorage.removeItem(key);
        else localStorage.setItem(key, old);
      } catch { restored = false; }
    }
    throw new Error(restored ? "復元できませんでした。変更は取り消しました。空き容量を確認してください。"
      : "一部の変更を取り消せませんでした。保存枠の内容を確認してください。");
  }
}

export function readSlot(n) {
  if (!validNumber(n)) throw new RangeError();
  if (!jobNames.size) throw new Error("Job names not loaded");
  const value = localStorage.getItem(prefix + n);
  const raw = value === "null" ? null : value;
  return { n, raw, record: decode(raw) };
}

export function listSlots() {
  if (!jobNames.size) throw new Error("Job names not loaded");
  // Enumerate names only. Read values exclusively for canonical shared-slot keys.
  const slots = [];
  const length = localStorage.length;
  for (let i = 0; i < length; i++) {
    const key = localStorage.key(i);
    if (!isSlotKey(key)) continue;
    const item = readSlot(Number(key.slice(prefix.length)));
    if (item.raw !== null) slots.push(item);
  }
  return slots.sort((a, b) => a.n - b.n);
}

export function writeSlot(n, record) {
  if (!validNumber(n)) throw new RangeError();
  if (!jobNames.size) throw new Error("Job names not loaded");
  if (record === null) {
    localStorage.removeItem(prefix + n);
    return null;
  }
  const raw = JSON.stringify(record);
  localStorage.setItem(prefix + n, raw);
  return raw;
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

  const filter = document.querySelector("#saved-filter");
  filter.addEventListener("change", render);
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
      const used = slots.length;
      button.hidden = used === 0;
      slotCount.textContent = "（" + used + "件）";
      count.textContent = used + "件";
      note.textContent = used ? "" : "各職業のスキルツリーからスキル構成をセーブできます。";
      const visible = filterJobs(filter, slots);
      filter.hidden = used === 0;
      for (const item of visible) {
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
        if (item.record?.updatedAt) {
          const date = document.createElement("small");
          date.textContent = updated(item.record);
          link.append(date);
        }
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
