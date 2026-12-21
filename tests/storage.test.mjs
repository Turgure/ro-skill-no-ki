import test from "node:test";
import assert from "node:assert/strict";
import { load, storage, fault, build, reset, key } from "./fixture.mjs";

const slots = await load("storage/shared-slots.js?view=modules");
const { openDraft } = await load("tree/draft.js");
await slots.ensureJobNames();
test.beforeEach(reset);
const record = { job: "knight", build: build(3), memo: "テスト" };
const legacyKey = "ro-skill-planner.slot.knight.1";
const indexKey = "ro-skill-planner.shared-slot.legacy-index";

test("現行の共通100枠で新規保存・復元・削除と境界値を検証", () => {
  for (const n of [1, 100]) {
    slots.writeSlot(n, record);
    assert.deepEqual(slots.listSlots()[n - 1].record, record);
    slots.writeSlot(n, null);
    assert.equal(slots.listSlots()[n - 1].raw, null);
  }
  for (const n of [0, 101, 1.5]) assert.throws(() => slots.writeSlot(n, record), RangeError);
});

test("旧職業別枠や移行表を参照せず、現行100枠だけを読む", t => {
  const get = localStorage.getItem;
  const reads = [];
  localStorage.getItem = name => { reads.push(name); return get(name); };
  t.after(() => { localStorage.getItem = get; });
  storage.set(legacyKey, JSON.stringify(record));
  storage.set(indexKey, JSON.stringify([{ job: "knight", key: legacyKey }, ...Array(19).fill(null)]));
  const before = new Map(storage);
  const list = slots.listSlots();
  assert.equal(list.length, 100);
  assert.equal(list[0].raw, null);
  assert.deepEqual(reads, Array.from({length: 100}, (_, i) => "ro-skill-planner.shared-slot." + (i + 1)));
  assert.deepEqual(storage, before);
});

test("壊れた旧移行表があっても現行枠を読み書きし、旧キーは変更しない", () => {
  storage.set(indexKey, "{");
  storage.set(legacyKey, JSON.stringify(record));
  slots.writeSlot(100, record);
  slots.writeSlot(1, record);
  assert.deepEqual(slots.listSlots()[99].record, record);
  slots.writeSlot(1, null);
  assert.equal(slots.listSlots()[0].record, null);
  assert.equal(storage.get(indexKey), "{");
  assert.equal(storage.get(legacyKey), JSON.stringify(record));
});

test("共通枠内の旧コードは復元せず、破損枠と同様に明示的な上書きを待つ", () => {
  for (const build of ["1-" + "0".repeat(57), "2-40-" + "0".repeat(57)]) {
    const raw = JSON.stringify({ ...record, build });
    storage.set("ro-skill-planner.shared-slot.1", raw);
    const item = slots.listSlots()[0];
    assert.equal(item.raw, raw);
    assert.equal(item.record, null);
  }
});

test("保存容量不足でも既存の共通枠とメモを維持", () => {
  slots.writeSlot(100, record);
  fault.full = true;
  assert.throws(() => slots.writeSlot(100, { ...record, memo: "変更" }), { name: "QuotaExceededError" });
  assert.deepEqual(slots.listSlots()[99].record, record);
});

test("Web Locksを使う同時編集で競合を検出し、再更新時に古い上書き許可を使わない", async t => {
  const calls = [];
  const original = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: (name, fn) => { calls.push(name); return Promise.resolve().then(fn); }
  }});
  t.after(() => original ? Object.defineProperty(navigator, "locks", original) : delete navigator.locks);
  const a = openDraft("knight"), b = openDraft("knight");
  assert.deepEqual(await Promise.all([a.save(build(8)), b.save(build(3))]), ["saved", "conflict"]);
  assert.deepEqual(calls, [key, key]);
  assert.equal(await a.save(build(9)), "saved");
  assert.equal(await b.save(build(3), true), "conflict");
  assert.equal(storage.get(key), build(9));
  assert.equal(await b.save(build(3), true), "saved");
  assert.equal(storage.get(key), build(3));
  assert.deepEqual(await Promise.all([b.save(build(2)), b.save(build(1))]), ["superseded", "saved"]);
  assert.equal(storage.get(key), build(1));
});

test("Web Locks がない環境でも直前の変更を検知し、別タブの保存内容を保護", async t => {
  const original = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  t.after(() => original ? Object.defineProperty(navigator, "locks", original) : delete navigator.locks);
  const a = openDraft("knight"), b = openDraft("knight");
  assert.equal(await a.save(build(6)), "saved");
  assert.equal(await b.save(build(4)), "conflict");
  assert.equal(storage.get(key), build(6));
});
