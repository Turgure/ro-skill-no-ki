import test from "node:test";
import assert from "node:assert/strict";
import { load, build, key, reset, storage, data, createPlanner, fault } from "./fixture.mjs";
const slots = await load("storage/shared-slots.js?view=modules");
const { exportBackup, previewBackup } = await load("storage/backup.js");
await slots.ensureJobNames();
test.beforeEach(reset);
const old = { job: "knight", build: build(3), memo: "残す\nメモ" };
const named = { ...old, memo: "狩り用", updatedAt: "2026-12-21T17:30:00.000Z" };

test("100枠を別ブラウザへ復元し、空き枠・自動保存・旧メモを保護する", async () => {
  const other = createPlanner(await data.loadFamily("priest"));
  const priest = { ...named, job: "priest", build: other.encodePlan(other.emptyPlan()) };
  slots.writeSlot(1, old);
  slots.writeSlot(100, priest);
  const file = await exportBackup();
  assert.deepEqual(JSON.parse(file).slots.map(item => item.n), [1, 100]);
  reset();
  slots.writeSlot(1, named);
  slots.writeSlot(2, named);
  storage.set(key, build(4));
  const changes = await previewBackup(file);
  assert.deepEqual(changes.map(c => [c.n, !!c.raw]), [[1,true],[100,false]]);
  assert.deepEqual(slots.readSlot(1).record, named);
  slots.replaceSlots(changes);
  const results = slots.listSlots();
  assert.deepEqual(results[0].record, old);
  assert.deepEqual(results[1].record, named);
  assert.deepEqual(results.map(s => s.n), [1, 2, 100]);
  assert.deepEqual(results[2].record, priest);
  assert.equal(storage.get(key), build(4));
  assert.deepEqual(await previewBackup(file), []);
});

test("復元前に形式、範囲、重複、職業、名前、日時、構成、データ取得失敗を検出", async () => {
  slots.writeSlot(1, named);
  const file = JSON.parse(await exportBackup());
  const before = new Map(storage);
  file.slots.push({n: 100, record:old});
  for (const update of [
    f => f.version++, f => f.slots[0].record = null, f => f.slots = Array(101).fill(f.slots[0]), f => f.slots[1].n = 1, f => f.slots[0].n = 0,
    f => f.slots[1].n = Number.MAX_SAFE_INTEGER + 1, f => f.slots[1].n = 1.5,
    ...[{job:"unknown"}, {build:"3-xyz"}, {name:5}, {updatedAt:"昨日"}, {memo:null}, {extra:"x"}]
      .map(fields => f => f.slots[1].record = { ...named, ...fields })
  ]) {
    const copy = structuredClone(file);
    update(copy);
    await assert.rejects(previewBackup(JSON.stringify(copy)));
  }
  await assert.rejects(previewBackup("{"));
  fault.file = "knight.json";
  await assert.rejects(previewBackup(JSON.stringify(file)));
  assert.deepEqual(storage, before);
  storage.set("ro-skill-planner.shared-slot.3", "{");
  await assert.rejects(exportBackup(), /3番/);
});

test("別タブ更新後の復元を拒否し、途中の容量不足では書き込み前の全キーに戻す", async t => {
  for (const n of [1,2,3,4]) slots.writeSlot(n, old);
  const file = await exportBackup();
  reset();
  slots.writeSlot(1, named);
  slots.writeSlot(2, null);
  const pending = await previewBackup(file);
  slots.writeSlot(4, named);
  const before = new Map(storage);
  assert.throws(() => slots.replaceSlots(pending), /別のタブ/);
  assert.deepEqual(storage, before);
  const changes = await previewBackup(file);
  const write = localStorage.setItem;
  let calls = 0;
  t.mock.method(localStorage, "setItem", (k,v) => {
    if (++calls === 4) throw new DOMException("full", "QuotaExceededError");
    write(k,v);
  });
  assert.throws(() => slots.replaceSlots(changes), /取り消し/);
  assert.deepEqual(storage, before);
});

test("全職業を含む100枠を復元し、職業別の習得上限を超えた構成は拒否する", async () => {
  const jobs = [...slots.jobNames.keys()];
  const records = await Promise.all(jobs.map(async job => {
    const family = await data.loadFamily(job);
    const planner = createPlanner(family);
    const skill = family.skills.find(s => !s.free && !s.unavailable && !s.prerequisites.length);
    const levels = planner.emptyPlan();
    if (skill) levels[skill.id] = 1;
    return { ...named, job, build:planner.encodePlan(levels) };
  }));
  for (let n = 1; n <= 100; n++) slots.writeSlot(n, { ...records[n % jobs.length], memo:"構成" + n });
  const before = slots.listSlots();
  const file = await exportBackup();
  reset();
  slots.replaceSlots(await previewBackup(file));
  assert.deepEqual(slots.listSlots(), before);
  const family = await data.loadFamily("knight");
  const planner = createPlanner(family);
  const levels = planner.emptyPlan();
  levels[family.skills.find(s => s.officialId === "SM_SWORD").id] = 11;
  const bad = JSON.parse(file);
  bad.slots[99].record = { ...old, build:planner.encodePlan(levels) };
  await assert.rejects(previewBackup(JSON.stringify(bad)), /100番/);
  assert.deepEqual(slots.listSlots(), before);
});

test("空き枠のキーと空のメモを省略し、飛び番の保存先は復元後も維持する", async () => {
  assert.deepEqual(JSON.parse(await exportBackup()).slots, []);
  slots.writeSlot(2, { ...old, memo: "" });
  slots.writeSlot(100, named);
  const text = await exportBackup();
  const file = JSON.parse(text);
  assert.equal(file.app, "すきるの樹");
  assert.equal(file.type, "save-slots");
  assert.equal(file.version, 2);
  assert.ok(!("capacity" in file));
  assert.ok(!("format" in file));
  assert.deepEqual(file.slots, [{n:2,record:{job:old.job,build:old.build}}, {n:100,record:named}]);
  assert.deepEqual(await previewBackup(text), []);
  reset();
  slots.writeSlot(1, old);
  slots.replaceSlots(await previewBackup(text));
  assert.deepEqual(slots.listSlots().filter(item => item.record).map(item => item.n), [1, 2, 100]);
  assert.equal(slots.readSlot(2).record.memo, "");
  assert.equal(slots.readSlot(1).record.memo, old.memo);
});

test("旧開発版のJSONと別用途のファイルは拒否し、保存枠を変更しない", async () => {
  slots.writeSlot(90, old);
  const before = new Map(storage);
  const entries = Array.from({length:100}, (_,i) => ({n:i+1,record:null}));
  entries[89].record = { ...old, name: "狩り用" };
  const file = JSON.parse(await exportBackup());
  for (const data of [
    {format:"ro-skill-no-ki", version:1, capacity:100, slots:entries},
    {format:"ro-skill-no-ki", version:2, capacity:100, slots:file.slots},
    {...file, app:"別のアプリ"}, {...file, type:"settings"},
    {...file, slots:[entries[89]]}
  ]) await assert.rejects(previewBackup(JSON.stringify(data)));
  assert.deepEqual(storage, before);
});

test("バックアップのファイル名にはサイト名と端末の保存日を入れる", async () => {
  const { backupFilename } = await load("storage/backup.js");
  assert.equal(backupFilename(new Date(2026, 0, 2, 0, 1)), "すきるの樹_バックアップ_2026-01-02.json");
});

test("100件超と9999番を上限キーなしで書き出し、元の番号で復元する", async () => {
  for (let n = 1; n <= 125; n++) slots.writeSlot(n, { ...old, memo:String(n) });
  slots.writeSlot(9999, named);
  const file = await exportBackup();
  assert.equal(JSON.parse(file).slots.length, 126);
  assert.ok(!("capacity" in JSON.parse(file)));
  reset();
  slots.writeSlot(126, named);
  slots.replaceSlots(await previewBackup(file));
  assert.equal(slots.listSlots().length, 127);
  assert.equal(slots.readSlot(101).record.memo, "101");
  assert.deepEqual(slots.readSlot(9999).record, named);
  assert.deepEqual(slots.readSlot(126).record, named);
  assert.deepEqual(await previewBackup(file), []);
});

test("従来の100枠バックアップは従来の範囲で受け入れ、新形式への上限キー混入は拒否する", async () => {
  const data = {app:"すきるの樹", type:"save-slots", version:1, capacity:100, slots:[{n:100,record:named}]};
  slots.replaceSlots(await previewBackup(JSON.stringify(data)));
  assert.deepEqual(slots.readSlot(100).record, named);
  for (const invalid of [{...data,capacity:200}, {...data,version:2}, {...data,slots:[{n:101,record:old}]}]) {
    await assert.rejects(previewBackup(JSON.stringify(invalid)));
  }
  assert.deepEqual(slots.listSlots().map(s => s.n), [100]);
});

test("10000番以上は書き出さず、範囲外を含むバックアップは一括拒否する", async () => {
  storage.set("ro-skill-planner.shared-slot.10000", JSON.stringify(named));
  slots.writeSlot(1, old);
  const before = new Map(storage);
  const data = JSON.parse(await exportBackup());
  assert.deepEqual(data.slots.map(item => item.n), [1]);
  data.slots.push({ n: 9999, record: named }, { n: 10000, record: old });
  await assert.rejects(previewBackup(JSON.stringify(data)), /9999/);
  assert.throws(() => slots.replaceSlots([{ n: 9999, raw: null, next: named }, { n: 10000, raw: null, next: old }]), RangeError);
  assert.deepEqual(storage, before);
});
