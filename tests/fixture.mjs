// No external requests or persistent storage. The test runner supplies the exact build root.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const root = resolve(process.env.RO_TEST_ROOT || "dist");
export const load = path => import(new URL(path, pathToFileURL(resolve(root, "assets/js/entry.js"))));
export const read = name => readFileSync(resolve(root, name), "utf8");
export const requests = [];
export const storage = new Map();
export const fault = { file: "", full: false };
export function reset() {
  fault.file = "";
  fault.full = false;
  requests.length = 0;
  storage.clear();
}
globalThis.fetch = async url => {
  assert.equal(url.protocol, "file:");
  requests.push(url.pathname);
  if (fault.file && url.pathname.endsWith(fault.file)) return { ok: false, status: 503 };
  return { ok: true, json: async () => JSON.parse(readFileSync(fileURLToPath(url), "utf8")) };
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  get length() { return storage.size; },
  key: index => [...storage.keys()][index] ?? null,
  getItem: key => storage.get(key) ?? null,
  removeItem: key => storage.delete(key),
  setItem(key, value) {
    if (fault.full) throw new DOMException("full", "QuotaExceededError");
    storage.set(key, String(value));
  }
}});
export const data = await load("shared/skill-data.js");
export const { createPlanner } = await load("tree/plan.js");
export const knight = await data.loadFamily("knight");
export const plan = createPlanner(knight);
export const sword = knight.skills.find(s => s.officialId === "SM_SWORD");
export const build = level => plan.encodePlan(plan.changeLevel(plan.emptyPlan(), sword.id, level).levels);
export const key = "dragonknight-planner.v1";
