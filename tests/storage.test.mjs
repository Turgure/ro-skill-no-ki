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

test("現行の共通枠で新規保存・復元・削除と境界値を検証", () => {
  for (const n of [1, 100, 101, 9999]) {
    slots.writeSlot(n, record);
    assert.deepEqual(slots.readSlot(n).record, record);
    slots.writeSlot(n, null);
    assert.equal(slots.readSlot(n).raw, null);
  }
  for (const n of [0, -1, 1.5, "1", Infinity, 10000, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => slots.writeSlot(n, record), RangeError);
});

test("旧職業別枠や移行表を参照せず、現行の保存済みの枠だけを読む", t => {
  const get = localStorage.getItem;
  const reads = [];
  localStorage.getItem = name => { reads.push(name); return get(name); };
  t.after(() => { localStorage.getItem = get; });
  storage.set(legacyKey, JSON.stringify(record));
  storage.set(indexKey, JSON.stringify([{ job: "knight", key: legacyKey }, ...Array(19).fill(null)]));
  const before = new Map(storage);
  const list = slots.listSlots();
  assert.deepEqual(list, []);
  assert.deepEqual(reads, []);
  assert.deepEqual(storage, before);
});

test("壊れた旧移行表があっても現行枠を読み書きし、旧キーは変更しない", () => {
  storage.set(indexKey, "{");
  storage.set(legacyKey, JSON.stringify(record));
  slots.writeSlot(100, record);
  slots.writeSlot(1, record);
  assert.deepEqual(slots.readSlot(100).record, record);
  slots.writeSlot(1, null);
  assert.equal(slots.readSlot(1).record, null);
  assert.equal(storage.get(indexKey), "{");
  assert.equal(storage.get(legacyKey), JSON.stringify(record));
});

test("共通枠内の旧コードは復元せず、破損枠と同様に明示的な上書きを待つ", () => {
  for (const build of ["1-" + "0".repeat(57), "2-40-" + "0".repeat(57)]) {
    const raw = JSON.stringify({ ...record, build });
    storage.set("ro-skill-planner.shared-slot.1", raw);
    const item = slots.readSlot(1);
    assert.equal(item.raw, raw);
    assert.equal(item.record, null);
  }
});

test("保存容量不足でも既存の共通枠とメモを維持", () => {
  slots.writeSlot(100, record);
  fault.full = true;
  assert.throws(() => slots.writeSlot(100, { ...record, memo: "変更" }), { name: "QuotaExceededError" });
  assert.deepEqual(slots.readSlot(100).record, record);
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

test("飛び番でも使用中の枠だけを番号順で列挙し、破損枠を飛ばして削除番号を再利用する", () => {
  const prefix = "ro-skill-planner.shared-slot.";
  slots.writeSlot(9999, record);
  slots.writeSlot(3, record);
  storage.set(prefix + "1", "{");
  storage.set(prefix + "2", "null");
  for (const suffix of ["0", "02", "1.5", "-1", "1e2", "10000", "1001101010", "9007199254740992"]) {
    storage.set(prefix + suffix, JSON.stringify(record));
  }
  assert.deepEqual(slots.listSlots().map(s => s.n), [1, 3, 9999]);
  assert.equal(slots.firstAvailable(slots.listSlots()), 2);
  slots.writeSlot(2, record);
  assert.equal(slots.firstAvailable(slots.listSlots()), 4);
  slots.writeSlot(3, null);
  assert.equal(storage.has(prefix + "3"), false);
  assert.equal(slots.firstAvailable(slots.listSlots()), 3);
  assert.equal(storage.get(prefix + "1"), "{");
});
