import { ensureJobNames, listSlots, readSlot, maxSlot, validNumber, validRecord } from "./shared-slots.js?view=modules";
import { loadFamily } from "../shared/skill-data.js";
import { createPlanner } from "../tree/plan.js?view=modules";

const app = "すきるの樹";
const type = "save-slots";
const version = 2;

export function backupFilename(date = new Date()) {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, "0")).join("-");
  return app + "_バックアップ_" + day + ".json";
}

const invalid = "すきるの樹のバックアップを選んでください。";
export const maxBytes = 16 * 1024 * 1024;

async function validate(slots, fixed = false) {
  if (!Array.isArray(slots) || (fixed && slots.length > 100)) {
    throw new Error(invalid);
  }
  const records = [];
  await ensureJobNames();
  const seen = new Set(), planners = new Map();
  for (const item of slots) {
    const n = item?.n;
    if (!validNumber(n) || (fixed && n > 100)) {
      throw new Error("保存番号は1〜" + (fixed ? 100 : maxSlot) + "番の範囲で指定してください。");
    }
    if (seen.has(n) || Object.keys(item).length !== 2) {
      throw new Error("保存枠の番号が重複しているか、形式が正しくありません。");
    }
    seen.add(n);
    const error = new Error(n + "番の職業または構成データが正しくありません。");
    if (!item.record || typeof item.record !== "object" || Array.isArray(item.record)) throw error;
    const record = { ...item.record };
    if (!("memo" in record)) record.memo = "";
    if (!validRecord(record)) throw error;
    if (!planners.has(record.job)) {
      try {
        planners.set(record.job, createPlanner(await loadFamily(record.job)));
      } catch { throw new Error("職業データを取得できませんでした。通信状態を確認して再度お試しください。"); }
    }
    const planner = planners.get(record.job);
    const plan = planner.decodePlan(record.build);
    if (!plan || planner.encodePlan(plan.levels, plan.jobLimits) !== record.build) throw error;
    records.push({ n, record });
  }
  return records;
}

export async function exportBackup() {
  await ensureJobNames();
  const slots = [];
  for (const { n, record } of listSlots()) {
    if (!record) throw new Error(n + "番が読み込めないため、書き出しを中止しました。");
    if (!record.memo) delete record.memo;
    slots.push({ n, record });
  }
  await validate(slots);
  return JSON.stringify({ app, type, version, slots });
}

export async function previewBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(invalid); }
  if (data?.app !== app || data.type !== type) throw new Error(invalid);
  // Files exported by the previous 100-slot build retain their original bounds.
  const fixed = data.version === 1 && data.capacity === 100;
  if ((!fixed && data.version !== version) || Object.keys(data).length !== (fixed ? 5 : 4)) throw new Error(invalid);
  const records = await validate(data.slots, fixed);
  const changes = [];
  for (const { n, record } of records) {
    const previous = readSlot(n);
    const saved = previous.record;
    if (!saved || saved.job !== record.job || saved.build !== record.build ||
        saved.memo !== record.memo || saved.updatedAt !== record.updatedAt) {
      changes.push({ ...previous, next: record });
    }
  }
  return changes.sort((a, b) => a.n - b.n);
}
