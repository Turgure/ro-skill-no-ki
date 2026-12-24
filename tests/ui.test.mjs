import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { load, requests, storage, fault, build, reset, key, read, data, createPlanner } from "./fixture.mjs";

test.beforeEach(reset);

// Model event handlers only. Layout, painting and browser-native dialogs need a browser.
class Element {
  children = [];
  dataset = {};
  value = "";
  textContent = "";
  hidden = false;
  style = { setProperty(key, value) { this[key] = String(value); } };
  classList = { toggle() {}, contains() { return false; } };
  events = new Map();
  parts = new Map();
  attrs = {};
  querySelector(selector) {
    if (!this.parts.has(selector)) this.parts.set(selector, new Element());
    return this.parts.get(selector);
  }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getBoundingClientRect() { return { width: 0, height: 0 }; }
  capture = new Map();
  addEventListener(event, fn, capture) {
    (capture === true ? this.capture : this.events).set(event, fn);
  }
  fire(event, detail = {}) {
    assert.ok(this.events.has(event) || this.capture.has(event), event);
    let stopped = false;
    const input = { target:this, preventDefault() {}, ...detail,
      stopImmediatePropagation() { stopped = true; detail.stopImmediatePropagation?.(); } };
    this.capture.get(event)?.(input);
    if (!stopped) return this.events.get(event)?.(input);
  }
  replaceChildren(...items) { this.children = items; }
  append(...items) { this.children.push(...items); }
  prepend(...items) { this.children.unshift(...items); }
  add(item) { this.append(item); }
  get selectedIndex() { return Number(this.value) - 1; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() { this.focused = true; }
  scrollIntoView(options) { this.scrolled = options; }
  after() {}
}

let serial = 0;
async function openPage(page = "tree", hash = "", job = "knight") {
  const dom = new Element(), created = [];
  const get = selector => dom.querySelector(selector);
  Object.assign(globalThis, {
    window: new Element(), location: { hash, pathname: "/pages/tree/knight.html", search: "" },
    document: {
      documentElement: { dataset: { page, job } }, querySelector: get,
      createElement() { const e = new Element(); created.push(e); return e; }
    },
    Option: class extends Element {
      constructor(label, value) { super(); this.textContent = label; this.value = value; }
    },
    ResizeObserver: class { observe() {} },
    history: { replaceState() { globalThis.location.hash = ""; } },
    getComputedStyle: () => ({ paddingLeft:"6px", getPropertyValue: () => "" }), requestAnimationFrame: () => 1
  });
  if (page !== "home") await load((page === "tree" ? "tree/app.js" : "catalog/skill-index.js") + "?case=" + (++serial));
  function dot(level) {
    const target = created.find(e => e.attrs["aria-label"] === "剣修練 Lv " + level);
    assert.ok(target);
    return target;
  }
  return { get, dot, created };
}
const link = level => "#" + build(level).slice(2);

function mockClipboard(t, clipboard) {
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  t.after(() => original ? Object.defineProperty(navigator, "clipboard", original) : delete navigator.clipboard);
  t.mock.timers.enable({ apis: ["setTimeout"] });
}

test("職業一覧の503はツリーと共有操作を妨げず、保存ダイアログで再試行できる", async t => {
  fault.file = "/data/families.json";
  const { get, dot } = await openPage();
  dot(3).fire("click");
  await settle();
  assert.equal(storage.get(key), build(3));
  let copied;
  mockClipboard(t, { writeText: async text => { copied = text; } });
  await get("#url-copy").fire("click");
  assert.ok(copied.endsWith("/pages/tree/knight.html" + link(3)));
  await get("#open-saves").fire("click");
  const field = id => get("#saves-dialog").querySelector(id);
  assert.equal(field("#write-slot").disabled, true);
  assert.equal(field("#retry-slots").hidden, false);
  assert.match(field("#save-status").textContent, /職業一覧/);
  fault.file = "";
  await field("#retry-slots").fire("click");
  assert.equal(field("#save-slot").children.length, 1);
  assert.equal(field("#write-slot").disabled, false);
  await field("#write-slot").fire("click");
  assert.equal(JSON.parse(storage.get("ro-skill-planner.shared-slot.1")).build, build(3));
});

test("共有用URLは1回の操作で最新の構成をコピーし、リンクを開くだけで復元できる", async t => {
  const copies = [];
  mockClipboard(t, { writeText: async text => copies.push(text) });
  const { get, dot } = await openPage("tree", link(3));
  const copy = get("#url-copy"), status = get("#share-status");
  assert.equal(copy.disabled, false);
  assert.equal(copies.length, 0);
  await copy.fire("click");
  assert.equal(copies.length, 1);
  assert.ok(copies[0].endsWith("/pages/tree/knight.html" + link(3)));
  assert.equal(status.textContent, "共有用URLをコピーしました。");
  assert.equal(storage.has(key), false);
  t.mock.timers.tick(1500);
  dot(5).fire("click");
  await settle();
  await copy.fire("click");
  assert.equal(copies.length, 2);
  assert.ok(copies[1].endsWith("/pages/tree/knight.html" + link(5)));
  t.mock.timers.tick(1500);
  assert.equal(status.textContent, "共有用URLをコピーしました。");
  t.mock.timers.tick(2000);
  assert.equal(status.textContent, "");
  storage.clear();
  const opened = await openPage("tree", new URL(copies[1]).hash);
  assert.equal(opened.dot(5).attrs["aria-pressed"], "true");
  assert.equal(storage.size, 0);
});

test("コピー拒否時はURLを表示せず失敗を伝え、再試行できる", async t => {
  let refused = true;
  mockClipboard(t, { writeText: async () => {
    if (refused) throw new DOMException("blocked", "NotAllowedError");
  } });
  const { get } = await openPage("tree", link(4));
  await get("#url-copy").fire("click");
  const status = get("#share-status");
  assert.match(status.textContent, /コピーできません/);
  assert.ok(!status.textContent.includes(link(4)));
  assert.equal(get("#url-copy").disabled, false);
  refused = false;
  await get("#url-copy").fire("click");
  assert.equal(status.textContent, "共有用URLをコピーしました。");
});

test("クリップボード未対応でも構成を変えず、コピー成功と表示しない", async t => {
  mockClipboard(t, undefined);
  const { get, dot } = await openPage("tree", link(4));
  await get("#url-copy").fire("click");
  assert.match(get("#share-status").textContent, /コピーできません/);
  assert.equal(dot(4).attrs["aria-pressed"], "true");
  assert.equal(storage.size, 0);
});

test("旧形式の自動保存データは復元せず、起動時には書き換えない。編集後は現行形式で再開", async () => {
  const old = "1-1" + "0".repeat(56);
  storage.set(key, old);
  const { dot } = await openPage();
  assert.notEqual(dot(1).attrs["aria-pressed"], "true");
  assert.equal(storage.get(key), old);
  dot(4).fire("click");
  await settle();
  assert.equal(storage.get(key), build(4));
  assert.equal((await openPage()).dot(4).attrs["aria-pressed"], "true");
});

test("他のタブの自動保存を保護し、取り込んだ後も元に戻せる", async () => {
  storage.set(key, build(1));
  const { get, dot } = await openPage();
  const manual = "ro-skill-planner.shared-slot.1";
  const saved = JSON.stringify({ job: "knight", build: build(5), memo: "手動" });
  storage.set(manual, saved);
  storage.set(key, build(8));
  dot(3).fire("click");
  await settle();
  assert.equal(storage.get(key), build(8));
  assert.equal(dot(3).attrs["aria-pressed"], "true");
  assert.equal(get("#draft-conflict").hidden, false);
  assert.equal(get("#plan-error").textContent, "");
  get("#draft-use-other").fire("click");
  assert.equal(dot(8).attrs["aria-pressed"], "true");
  assert.equal(get("#draft-conflict").hidden, true);
  get("#undo").fire("click");
  await settle();
  assert.equal(dot(3).attrs["aria-pressed"], "true");
  assert.equal(storage.get(manual), saved);
});

test("共有URLから開いた場合も競合を検出し、明示的な上書きで保存を再開", async () => {
  storage.set(key, build(8));
  const { get, dot } = await openPage("tree", link(3));
  assert.equal(dot(3).attrs["aria-pressed"], "true");
  assert.equal(storage.get(key), build(8));
  storage.set(key, build(7));
  dot(4).fire("click");
  await settle();
  assert.equal(storage.get(key), build(7));
  get("#draft-use-current").fire("click");
  await settle();
  assert.equal(storage.get(key), build(4));
  assert.equal(get("#draft-conflict").hidden, true);
  dot(5).fire("click");
  await settle();
  assert.equal(storage.get(key), build(5));
});

test("保存領域が満杯の場合、元の自動保存データを保持し共有用URLを案内", async () => {
  storage.set(key, build(1));
  fault.full = true;
  const { get, dot } = await openPage();
  dot(2).fire("click");
  await settle();
  assert.equal(storage.get(key), build(1));
  assert.match(get("#plan-error").textContent, /共有用URLをコピー/);
  assert.equal(dot(2).attrs["aria-pressed"], "true");
});

test("不正な共有URLを初回表示とハッシュ変更の両方で警告し、正しいURLで復帰", async () => {
  storage.set(key, build(8));
  const { get, dot } = await openPage("tree", link(3) + encodeURIComponent("。"));
  assert.equal(dot(8).attrs["aria-pressed"], "true");
  assert.match(get("#plan-error").textContent, /復元できません.*自動保存されたスキル構成/);
  for (const hash of ["#A", "#???", link(2)]) {
    location.hash = hash;
    await window.fire("hashchange");
    if (hash === link(2)) assert.equal(get("#plan-error").textContent, "");
    else assert.match(get("#plan-error").textContent, /変更前/);
  }
  assert.equal(dot(2).attrs["aria-pressed"], "true");
  assert.equal(storage.get(key), build(8));
});

test("保存枠のリンクを共有URLと区別し、待機中に編集した内容を上書きしない", async () => {
  storage.set("ro-skill-planner.shared-slot.100", JSON.stringify({ job: "knight", memo: "", build: build(4) }));
  const { dot, get } = await openPage();
  location.hash = "#slot=1e2";
  await window.fire("hashchange");
  assert.match(get("#plan-error").textContent, /読み込めません/);
  assert.notEqual(dot(4).attrs["aria-pressed"], "true");
  location.hash = "#slot=100";
  await window.fire("hashchange");
  assert.equal(dot(4).attrs["aria-pressed"], "true");
  location.hash = "#slot=100";
  const pending = window.fire("hashchange");
  dot(6).fire("click");
  await settle();
  await pending;
  assert.equal(dot(6).attrs["aria-pressed"], "true");
});

test("詳細の通信障害時にも検索でき、初回の説明文取得は索引1件のみ", async () => {
  fault.file = "/data/skills/outside.json";
  const { get } = await openPage("skills");
  const query = get("#catalog-query");
  requests.length = 0;
  query.value = "バッシュ";
  await query.fire("input");
  assert.ok(get("#catalog-list").children.length > 0);
  assert.ok(get("#catalog-list").children.length < 50);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].endsWith("/view-data/search.json"));
  assert.equal(get("#catalog-notice").hidden, true);
});

test("索引取得失敗では名称・IDだけでも検索でき、再試行後は説明文も対象になる", async () => {
  fault.file = "/view-data/search.json";
  const { get } = await openPage("skills");
  const query = get("#catalog-query");
  query.value = "SM_BASH";
  await query.fire("input");
  assert.equal(get("#catalog-list").children.length, 1);
  assert.equal(get("#catalog-notice").hidden, false);
  query.value = "アビスダガー フェイタルメナス";
  await query.fire("input");
  assert.equal(get("#catalog-list").children.length, 0);
  fault.file = "";
  await get("#retry-search").fire("click");
  assert.equal(get("#catalog-notice").hidden, true);
  assert.ok(get("#catalog-list").children.length > 0);
});

test("連続入力で以前の検索結果を後から表示しない", async () => {
  const { get } = await openPage("skills");
  const q = get("#catalog-query");
  q.value = "バッシュ";
  const pending = q.fire("input");
  q.value = "";
  await q.fire("input");
  await pending;
  assert.equal(get("#catalog-list").children.length, 50);
  assert.equal(get("#catalog-notice").hidden, true);
});

test("トップの保存ボタンは手動セーブ件数を表示し、最後の削除後に隠れる", async () => {
  const { get } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  slots.showHomeSlots();
  await settle();
  const button = get("#open-saves");
  assert.equal(button.hidden, true);
  slots.writeSlot(7, { job: "knight", memo: "", build: build(4) });
  await window.fire("saveschange");
  assert.equal(button.hidden, false);
  assert.equal(get("#slot-count").textContent, "（1件）");
  assert.equal(get("#saved-count").textContent, "1件");
  slots.writeSlot(7, null);
  await window.fire("pageshow", { persisted: true });
  assert.equal(button.hidden, true);
});

test("共有URLの閲覧では再開先を変えず、編集・自動保存後に職業名と通常のリンクを表示", async () => {
  const { dot } = await openPage("tree", link(2));
  assert.equal(storage.size, 0);
  dot(4).fire("click");
  await settle();
  const { get } = await openPage("home");
  const { setupResume } = await load("ui/home-resume.js");
  await setupResume();
  const resume = get("#resume");
  assert.equal(resume.hidden, false);
  assert.equal(get("#resume-name").textContent, "ドラゴンナイト");
  assert.ok(resume.href.endsWith("/pages/tree/knight.html"));
  storage.set(key, "3-bad");
  await window.fire("pageshow", { persisted: true });
  assert.equal(resume.hidden, true);
  storage.set(key, build(6));
  await window.fire("pageshow", { persisted: true });
  assert.equal(resume.hidden, false);
  storage.clear();
  await window.fire("pageshow", { persisted: true });
  assert.equal(resume.hidden, true);
});

test("職業IDとURLが異なる職業でも再開でき、競合や保存失敗で再開先が変わらない", async () => {
  const { openDraft } = await load("tree/draft.js");
  const family = await data.loadFamily("crusader");
  const planner = createPlanner(family);
  const stale = openDraft("knight");
  storage.set(key, build(4));
  const sword = family.skills.find(skill => skill.officialId === "SM_SWORD");
  const levels = planner.changeLevel(planner.emptyPlan(), sword.id, 3).levels;
  await openDraft(family.id, family.slug).save(planner.encodePlan(levels));
  assert.equal(await stale.save(build(2)), "conflict");
  fault.full = true;
  await assert.rejects(async () => openDraft("knight").save(build(5)));
  const { get } = await openPage("home");
  const { setupResume } = await load("ui/home-resume.js");
  await setupResume();
  assert.equal(get("#resume").hidden, false);
  assert.ok(get("#resume").href.endsWith("/pages/tree/crusader.html"));
  assert.equal(get("#resume-name").textContent, "インペリアルガード");
});

test("メニューは開いている間だけ背景を固定し、メニュー内のスクロールを上下端で止める", async () => {
  const css = read("css/navigation.css");
  assert.match(css, /:root:has\(#family-nav:not\(\[hidden\]\)\)\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.families\s*\{[^}]*overflow-y:\s*auto[^}]*overscroll-behavior:\s*contain/);
  const { get } = await openPage("home");
  const doc = new Element();
  document.addEventListener = doc.addEventListener.bind(doc);
  const { setupFamilyMenu } = await load("ui/family-menu.js");
  setupFamilyMenu();
  const toggle = get("#family-toggle"), nav = get("#family-nav");
  window.fire("pageshow");
  for (const close of [() => toggle.fire("click"), () => doc.events.get("keydown")({ key: "Escape" }),
    () => doc.events.get("click")({ target: { closest: () => null } }), () => window.fire("pageshow")]) {
    toggle.fire("click");
    assert.equal(nav.hidden, false);
    assert.equal(toggle.attrs["aria-expanded"], "true");
    close();
    assert.equal(nav.hidden, true);
    assert.equal(toggle.attrs["aria-expanded"], "false");
  }
});

test("再開先のない初回と未知の職業は非表示にし、別タブの自動保存と削除に追従", async () => {
  const { get } = await openPage("home");
  const { lastJobKey, openDraft } = await load("tree/draft.js");
  const { setupResume } = await load("ui/home-resume.js");
  await setupResume();
  const resume = get("#resume");
  assert.equal(resume.hidden, true);
  storage.set(lastJobKey, "../unknown");
  await window.fire("storage", { key: lastJobKey });
  assert.equal(resume.hidden, true);
  assert.equal(requests.length, 0);
  await openDraft("knight").save(build(3));
  await window.fire("storage", { key: lastJobKey });
  assert.equal(resume.hidden, false);
  storage.delete(key);
  await window.fire("storage", { key });
  assert.equal(resume.hidden, true);
});

async function resumeVisible() {
  const { get } = await openPage("home");
  const { setupResume } = await load("ui/home-resume.js");
  await setupResume();
  return !get("#resume").hidden;
}

test("手動セーブの成功で再開を隠し、再編集・元に戻す・やり直すに追従", async () => {
  const { get, dot } = await openPage();
  dot(3).fire("click");
  await settle();
  await get("#open-saves").fire("click");
  await get("#saves-dialog").querySelector("#write-slot").fire("click");
  assert.equal(storage.get(key), build(3));
  assert.equal(await resumeVisible(), false);
  const tree = await openPage();
  tree.dot(5).fire("click");
  await settle();
  assert.equal(await resumeVisible(), true);
  tree.get("#undo").fire("click");
  await settle();
  assert.equal(storage.get(key), build(3));
  assert.equal(await resumeVisible(), false);
  tree.get("#redo").fire("click");
  await settle();
  assert.equal(await resumeVisible(), true);
});

test("JobLvだけの編集は再開でき、リセット時はJobLvを維持して再開を隠す", async () => {
  const { get, dot, created } = await openPage();
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "45";
  limit.fire("change");
  await settle();
  const adjusted = storage.get(key);
  assert.notEqual(adjusted, build(0));
  assert.equal(await resumeVisible(), true);
  dot(4).fire("click");
  await settle();
  get("#reset").fire("click");
  await settle();
  assert.equal(storage.get(key), adjusted);
  assert.equal(await resumeVisible(), false);
  get("#undo").fire("click");
  await settle();
  assert.equal(await resumeVisible(), true);
  get("#redo").fire("click");
  await settle();
  assert.equal(await resumeVisible(), false);
});

test("保存枠は編集後に再開でき、別の共有URLを開いても編集内容を保持する", async () => {
  storage.set("ro-skill-planner.shared-slot.100", JSON.stringify({ job: "knight", memo: "", build: build(4) }));
  const { dot } = await openPage("tree", "#slot=100");
  await settle();
  assert.equal(storage.get(key), build(4));
  assert.equal(await resumeVisible(), false);
  dot(5).fire("click");
  await settle();
  assert.equal(await resumeVisible(), true);
  const shared = await openPage("tree", link(7));
  assert.equal(shared.dot(7).attrs["aria-pressed"], "true");
  assert.equal(storage.get(key), build(5));
  assert.equal(await resumeVisible(), true);
});

test("別職業の同じ配分やセーブ失敗で再開を隠さず、別タブで同じ構成をセーブすると隠す", async () => {
  const { dot, get } = await openPage();
  dot(4).fire("click");
  await settle();
  const slotKey = "ro-skill-planner.shared-slot.2";
  storage.set(slotKey, JSON.stringify({ job: "crusader", memo: "", build: build(4) }));
  await get("#open-saves").fire("click");
  fault.full = true;
  await get("#saves-dialog").querySelector("#write-slot").fire("click");
  assert.match(get("#saves-dialog").querySelector("#save-status").textContent, /保存領域/);
  assert.equal(await resumeVisible(), true);
  storage.set(slotKey, JSON.stringify({ job: "knight", memo: "別タブ", build: build(4) }));
  await window.fire("storage", { key: slotKey });
  assert.equal(document.querySelector("#resume").hidden, true);
});

test("以前の空の自動保存と初期状態に戻した構成では再開を隠す", async () => {
  const { openDraft } = await load("tree/draft.js");
  await openDraft("knight").save(build(0));
  assert.equal(await resumeVisible(), false);
  const { dot, get } = await openPage();
  dot(2).fire("click");
  await settle();
  get("#undo").fire("click");
  await settle();
  assert.equal(await resumeVisible(), false);
});

test("職業で絞り込み、統合したメモを編集し、元の枠を変えずに複製", async () => {
  const { get } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const { setupSaveSlots } = await load("storage/save-slots.js?view=modules");
  slots.writeSlot(2, {job:"priest", build:build(0), memo:"別の職業"});
  slots.writeSlot(99, {job:"knight", build:build(4), name:"狩り用",memo:"以前のメモ"});
  setupSaveSlots();
  await get("#open-saves").fire("click");
  const field = id => get("#saves-dialog").querySelector(id);
  field("#mode-manage").fire("click");
  field("#save-filter").value = "knight";
  field("#save-filter").fire("change");
  assert.equal(field("#save-slot").value, "99");
  assert.equal(field("#save-slot").children.length, 1);
  assert.match(field("#save-date").textContent, /未記録/);
  assert.equal(field("#save-memo").value, "狩り用\n以前のメモ");
  field("#save-memo").value = "対ボス\n以前のメモ";
  field("#save-memo").fire("input");
  await field("#edit-slot").fire("click");
  const source = slots.readSlot(99);
  assert.ok(!("name" in source.record));
  assert.ok(Date.parse(source.record.updatedAt));
  assert.equal(source.record.memo, "対ボス\n以前のメモ");
  field("#copy-slot").fire("click");
  assert.equal(field("#copy-target").value, "1");
  field("#copy-target").value = "2";
  field("#copy-target").fire("input");
  assert.equal(field("#confirm-copy").disabled, true);
  field("#copy-target").value = "1";
  field("#copy-target").fire("input");
  assert.equal(field("#confirm-copy").disabled, false);
  assert.equal(slots.readSlot(1).raw, null);
  await field("#confirm-copy").fire("click");
  assert.equal(slots.readSlot(99).raw, source.raw);
  assert.equal(field("#save-slot").value, "1");
  const copy = slots.readSlot(1).record;
  assert.deepEqual(copy, { ...source.record, updatedAt: copy.updatedAt });
  selectSlot(field, 1);
  field("#copy-slot").fire("click");
  assert.equal(field("#copy-target").value, "3");
  slots.writeSlot(3, { ...copy, memo:"別タブ" });
  await field("#confirm-copy").fire("click");
  assert.equal(slots.readSlot(4).raw, null);
  assert.equal(slots.readSlot(3).record.memo, "別タブ");
  assert.match(field("#save-status").textContent, /別のタブ/);
  for (let n = 1; n <= 100; n++) slots.writeSlot(n, copy);
  field("#save-filter").fire("change");
  assert.equal(field("#copy-slot").disabled, false);
  field("#copy-slot").fire("click");
  assert.equal(field("#copy-target").value, "101");
});

test("バックアップは上書き先の確認と明示的な実行が必要で、キャンセル時は変更なし", async () => {
  const { get } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const { exportBackup } = await load("storage/backup.js");
  const { setupBackup } = await load("storage/backup-dialog.js");
  slots.writeSlot(7, {job:"knight",build:build(5),memo:"復元"});
  const text = await exportBackup();
  slots.writeSlot(7, {job:"knight",build:build(1),memo:"現在"});
  let changes = 0;
  setupBackup(() => changes++);
  get("#menu-backup").fire("click");
  assert.equal(get("#backup-dialog").open, true);
  const field = id => get("#backup-dialog").querySelector(id);
  const file = field("#backup-file");
  file.files = [{ name: "slots.json", size: text.length, text: async () => text }];
  await file.fire("change");
  assert.match(field("#backup-preview").children[0].textContent, /7番.*上書き.*現在.*復元/);
  field("#cancel-backup").fire("click");
  await field("#apply-backup").fire("click");
  assert.equal(slots.readSlot(7).record.memo, "現在");
  await file.fire("change");
  await field("#apply-backup").fire("click");
  assert.equal(slots.readSlot(7).record.memo, "復元");
  assert.equal(changes, 1);
});

test("スクロールと長押しは詳細も編集も発火せず、通常タップ・マウス操作は通す", async t => {
  const { setupTouch } = await load("tree/touch.js");
  t.mock.timers.enable({apis:["setTimeout"]});
  const card = new Element();
  card.isConnected = true;
  let details = 0, stopped = 0;
  setupTouch(card);
  card.addEventListener("click", () => details++);
  const point = { pointerType:"touch", isPrimary:true, pointerId:1, clientX:5, clientY:6,
    detail:1, stopImmediatePropagation() { stopped++; } };
  for (const event of ["pointermove", "pointercancel"]) {
    card.fire("pointerdown", point);
    card.fire(event, { ...point, clientY:25 });
    t.mock.timers.tick(600);
    card.fire("click", point);
  }
  assert.equal(stopped, 2);
  assert.equal(details, 0);
  card.fire("pointerdown", point);
  card.fire("contextmenu", point);
  t.mock.timers.tick(500);
  card.fire("pointerup", point);
  card.fire("click", point);
  assert.equal(stopped, 4);
  assert.equal(details, 0);
  card.fire("pointerdown", point);
  card.fire("pointerup", point);
  card.fire("click", point);
  card.fire("pointerdown", {pointerType:"mouse"});
  card.fire("contextmenu", { ...point, pointerType:"mouse" });
  t.mock.timers.tick(600);
  assert.equal(details, 1);
  assert.equal(stopped, 4);
});

test("Ctrl+ZとCtrl+Yは編集履歴を移動し、検索・メモ・IME・ダイアログを妨げない", async () => {
  const { dot, get } = await openPage();
  dot(4).fire("click");
  await settle();
  let count = 0;
  const press = (key, extra) => window.fire("keydown", { key, ctrlKey:true, preventDefault(){ count++; }, ...extra });
  for (const tag of ["input","textarea","select"]) {
    press("z", { target:{ closest: selector => selector.includes(tag) } });
  }
  press("z", {isComposing:true});
  press("z", {target:{isContentEditable:true}});
  get("dialog[open]").open = true;
  press("z");
  get("dialog[open]").open = false;
  assert.equal(count, 0);
  press("z");
  await settle();
  assert.equal(storage.get(key), build(0));
  press("y");
  await settle();
  assert.equal(storage.get(key), build(4));
  assert.equal(count, 2);
});

test("トップとツリーから同じ構成をロードした場合は元の枠を優先し、絞り込みや別タブ更新を反映する", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const record = { job:"knight", build:build(4), memo:"訓練用" };
  slots.writeSlot(1, { ...record, job:"crusader" });
  slots.writeSlot(7, record);
  slots.writeSlot(100, { ...record, memo:"ボス戦" });
  const { get, dot } = await openPage("tree", "#slot=100");
  await settle();
  const dialog = get("#saves-dialog");
  const field = id => dialog.querySelector(id);
  const open = () => get("#open-saves").fire("click");
  await open();
  assert.equal(field("#save-slot").value, "100");
  assert.equal(field("#save-memo").value, "ボス戦");
  field("#save-filter").value = "crusader";
  field("#save-filter").fire("change");
  assert.equal(field("#save-slot").value, "1");
  dialog.close();
  await open();
  assert.equal(field("#save-slot").value, "100");
  field("#mode-load").fire("click");
  field("#save-slot").value = "7";
  field("#save-slot").fire("change");
  await field("#load-slot").fire("click");
  assert.equal(dialog.open, false);
  await open();
  assert.equal(field("#save-slot").value, "7");
  assert.equal(field("#save-memo").value, "訓練用");
  dialog.close();
  slots.writeSlot(7, {...record, build:build(5)});
  await open();
  assert.equal(field("#save-slot").value, "100");
  dialog.close();
  dot(5).fire("click");
  await open();
  assert.equal(field("#save-slot").value, "7");
  dialog.close();
  dot(6).fire("click");
  await open();
  assert.equal(field("#save-slot").value, "new");
  assert.equal(field("#save-number").value, "2");
  assert.equal(field("#save-memo").value, "");
});

test("共有URLと同じ職業・配分・JobLv上限のうち最小番号を選び、JobLvだけ変わっても再判定する", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const record = { job:"knight", build:build(4), memo:"" };
  slots.writeSlot(1, {...record, job:"crusader"});
  slots.writeSlot(6, record);
  slots.writeSlot(99, record);
  const { get, created } = await openPage("tree", link(4));
  const dialog = get("#saves-dialog");
  const slot = dialog.querySelector("#save-slot");
  await get("#open-saves").fire("click");
  assert.equal(slot.value, "6");
  dialog.close();
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "45";
  limit.fire("change");
  await settle();
  await get("#open-saves").fire("click");
  assert.equal(slot.value, "new");
  assert.equal(dialog.querySelector("#save-number").value, "2");
  dialog.close();
  slots.writeSlot(27, { ...record, build:storage.get(key) });
  await get("#open-saves").fire("click");
  assert.equal(slot.value, "27");
});

function selectSlot(field, n) {
  field("#save-slot").value = String(n);
  field("#save-slot").fire("change");
}

function newSlot(field, number) {
  selectSlot(field, "new");
  assert.equal(field("#save-number-field").hidden, false);
  field("#save-number").value = String(number);
  field("#save-number").fire("input");
}

async function loadForEditing() {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const source = {job:"knight", build:build(4), memo:"元の案"};
  slots.writeSlot(5, source);
  const tree = await openPage("tree", "#slot=5");
  await settle();
  const dialog = tree.get("#saves-dialog");
  const field = id => dialog.querySelector(id);
  const open = async () => {
    await tree.get("#open-saves").fire("click");
    return field("#save-slot").value;
  };
  return { ...tree, slots, source, dialog, field, open };
}

test("複製先の変更は選んだ空き枠だけに保存済みの内容を複製し、編集中の構成とロード元を保つ", async () => {
  const { slots, source, dot, field, open } = await loadForEditing();
  slots.writeSlot(1, { ...source, job:"priest" });
  storage.set("ro-skill-planner.shared-slot.2", "読み込み不可");
  dot(7).fire("click");
  await settle();
  await open();
  field("#save-memo").value = "入力中";
  field("#save-memo").fire("input");
  field("#mode-manage").fire("click");
  slots.writeSlot(3, source);
  field("#copy-slot").fire("click");
  const target = field("#copy-target");
  assert.equal(field("#copy-options").hidden, false);
  assert.equal(field("#slot-label").textContent, "複製元");
  assert.equal(field("#save-slot").disabled, true);
  assert.equal(target.value, "4");
  target.value = "2";
  target.fire("input");
  assert.equal(field("#confirm-copy").disabled, true);
  target.value = "100";
  target.fire("input");
  await field("#confirm-copy").fire("click");
  await field("#confirm-copy").fire("click");
  const all = slots.listSlots();
  assert.equal(slots.readSlot(4).raw, null);
  assert.deepEqual(all.map(s => s.n), [1,2,3,5,100]);
  assert.deepEqual(slots.readSlot(5).record, source);
  assert.deepEqual(slots.readSlot(100).record, { ...source, updatedAt:slots.readSlot(100).record.updatedAt });
  assert.equal(field("#save-slot").value, "100");
  assert.match(field("#save-status").textContent, /5番.*100番/);
  field("#mode-save").fire("click");
  assert.equal(field("#save-slot").value, "5");
  assert.equal(field("#save-memo").value, "入力中");
  assert.equal(storage.get(key), build(7));
});

test("複製をキャンセルまたはEscで中止すると、元の枠に戻り再選択時は先頭の空き枠を示す", async () => {
  const { field, dialog, open, slots } = await loadForEditing();
  await open();
  field("#mode-manage").fire("click");
  for (const cancel of [() => field("#cancel-copy").fire("click"), () => dialog.fire("cancel")]) {
    field("#copy-slot").fire("click");
    assert.equal(field("#copy-target").value, "1");
    field("#copy-target").value = "23";
    cancel();
    assert.equal(field("#copy-options").hidden, true);
    assert.equal(field("#copy-slot").focused, true);
    assert.equal(field("#save-slot").disabled, false);
    assert.equal(field("#save-slot").value, "5");
    await field("#confirm-copy").fire("click");
    assert.equal(slots.listSlots().filter(item => item.raw !== null).length, 1);
  }
});

test("複製元の変更、選択先の競合、不正な番号、容量不足のいずれでも別の枠を上書きしない", async () => {
  const { slots, field, open, source } = await loadForEditing();
  slots.writeSlot(12, { ...source, memo:"残す" });
  await open();
  field("#mode-manage").fire("click");
  for (const invalid of ["", "0", "12", "5", "10000", "１００００", "1e3", "-3", "1.5", "9007199254740992"]) {
    selectSlot(field, 5);
    field("#copy-slot").fire("click");
    field("#copy-target").value = invalid;
    field("#copy-target").fire("input");
    assert.equal(field("#confirm-copy").disabled, true);
    await field("#confirm-copy").fire("click");
    assert.equal(slots.readSlot(12).record.memo, "残す");
    assert.equal(slots.listSlots().filter(item => item.raw !== null).length, 2);
    assert.deepEqual(slots.readSlot(5).record, source);
    field("#cancel-copy").fire("click");
  }
  for (const changed of [5, 83]) {
    selectSlot(field, 5);
    field("#copy-slot").fire("click");
    field("#copy-target").value = "83";
    slots.writeSlot(changed, { ...source, memo:"別タブ" });
    await field("#confirm-copy").fire("click");
    assert.match(field("#save-status").textContent, /別のタブ/);
    assert.equal(slots.readSlot(changed).record.memo, "別タブ");
    if (changed === 5) assert.equal(slots.readSlot(83).raw, null);
    assert.equal(slots.readSlot(1).raw, null);
  }
  field("#copy-slot").fire("click");
  fault.full = true;
  await field("#confirm-copy").fire("click");
  assert.match(field("#save-status").textContent, /空き容量/);
  assert.equal(slots.readSlot(1).raw, null);
  assert.equal(field("#save-slot").disabled, false);
});

test("編集・JobLv・履歴移動はロード元を維持し、上書きは確認が必要で保存後も同じ枠を選ぶ", async () => {
  const { slots, source, dot, get, created, dialog, field, open } = await loadForEditing();
  slots.writeSlot(2, { ...source, build:build(7) });
  dot(7).fire("click");
  assert.equal(await open(), "5");
  assert.equal(field("#save-memo").value, source.memo);
  dialog.close();
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "45";
  limit.fire("change");
  await settle();
  assert.equal(await open(), "5");
  dialog.close();
  for (const button of ["#undo", "#redo"]) {
    get(button).fire("click");
    await settle();
    assert.equal(await open(), "5");
    dialog.close();
  }
  await open();
  field("#write-slot").fire("click");
  assert.equal(field("#save-confirm").hidden, false);
  field("#cancel-action").fire("click");
  assert.deepEqual(slots.readSlot(5).record, source);
  field("#write-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.equal(slots.readSlot(5).record.build, storage.get(key));
  dialog.close();
  dot(8).fire("click");
  assert.equal(await open(), "5");
});

test("新規セーブは編集後の構成とメモを空き枠に保存し、次の保存先も切り替える", async () => {
  const { slots, source, dot, dialog, field, open } = await loadForEditing();
  dot(6).fire("click");
  assert.equal(await open(), "5");
  field("#save-memo").value = "別案";
  field("#save-memo").fire("input");
  assert.equal(field("#write-slot").textContent, "上書きセーブ");
  selectSlot(field, "new");
  assert.equal(field("#write-slot").textContent, "新規セーブ");
  assert.equal(field("#save-memo").value, "別案");
  await field("#write-slot").fire("click");
  assert.deepEqual(slots.readSlot(5).record, source);
  assert.equal(slots.readSlot(1).record.build, build(6));
  assert.equal(slots.readSlot(1).record.memo, "別案");
  assert.equal(field("#save-slot").value, "1");
  dialog.close();
  dot(9).fire("click");
  assert.equal(await open(), "1");
  dialog.close();
  dot(4).fire("click");
  assert.equal(await open(), "1");
});

test("リセットは空き枠を選び、取り消したら編集元へ戻る。共有URLはロード元を引き継がない", async () => {
  const { slots, source, get, dot, dialog, field, open } = await loadForEditing();
  slots.writeSlot(2, { ...source, build:build(0) });
  slots.writeSlot(3, { ...source, build:build(7) });
  dot(6).fire("click");
  get("#reset").fire("click");
  assert.equal(await open(), "new");
  assert.equal(field("#save-number").value, "1");
  dialog.close();
  get("#undo").fire("click");
  assert.equal(await open(), "5");
  dialog.close();
  get("#redo").fire("click");
  assert.equal(await open(), "new");
  assert.equal(field("#save-number").value, "1");
  dialog.close();
  get("#undo").fire("click");
  location.hash = link(7);
  await window.fire("hashchange");
  assert.equal(await open(), "3");
  dialog.close();
  get("#undo").fire("click");
  assert.equal(await open(), "5");
  dialog.close();
  location.hash = link(6);
  await window.fire("hashchange");
  assert.equal(await open(), "new");
  assert.equal(field("#save-number").value, "1");
});

test("新規保存先の競合、100件到達、削除、保存失敗でも既存の枠を保護する", async () => {
  const { slots, source, dot, field, dialog, open } = await loadForEditing();
  dot(8).fire("click");
  await open();
  field("#save-memo").value = "入力中のメモ";
  selectSlot(field, "new");
  const other = { ...source, memo:"別タブ" };
  slots.writeSlot(1, other);
  await field("#write-slot").fire("click");
  assert.deepEqual(slots.readSlot(1).record, other);
  assert.equal(field("#save-memo").value, "入力中のメモ");
  assert.match(field("#save-status").textContent, /別のタブ/);
  assert.equal(field("#write-slot").textContent, "新規セーブ");
  assert.equal(field("#save-number").value, "2");
  fault.full = true;
  await field("#write-slot").fire("click");
  assert.match(field("#save-status").textContent, /保存領域/);
  fault.full = false;
  dialog.close();
  assert.equal(await open(), "5");
  dialog.close();
  for (let n=2; n<=100; n++) if (n !== 5) slots.writeSlot(n, other);
  assert.equal(await open(), "5");
  assert.equal(field("#write-slot").textContent, "上書きセーブ");
  dialog.close();
  slots.writeSlot(5, other);
  assert.equal(await open(), "new");
  assert.equal(field("#save-number").value, "101");
  assert.equal(field("#write-slot").disabled, false);
  await field("#write-slot").fire("click");
  assert.equal(slots.readSlot(101).record.build, build(8));
  slots.writeSlot(101, null);
  dialog.close();
  slots.writeSlot(5, null);
  assert.equal(await open(), "new");
  assert.equal(field("#save-number").value, "5");
  assert.equal(field("#write-slot").textContent, "新規セーブ");
  assert.equal(field("#save-memo").value, "");
});

test("ツリーではセーブとロードを分離し、入力中のメモと元の保存先を維持する", async () => {
  const { open, field, dialog, slots, source } = await loadForEditing();
  await open();
  assert.equal(field("#save-modes").hidden, false);
  assert.equal(field("#mode-save").attrs["aria-pressed"], "true");
  assert.equal(field("#tree-save-actions").hidden, false);
  assert.equal(field("#load-slot").hidden, true);
  assert.equal(field("#slot-management").hidden, true);
  field("#save-memo").value = "編集中";
  field("#save-memo").fire("input");
  field("#save-fields").scrollTop = 100;
  field("#mode-load").fire("click");
  assert.equal(field("#save-fields").scrollTop, 0);
  assert.equal(field("#mode-load").attrs["aria-pressed"], "true");
  assert.equal(field("#tree-save-actions").hidden, true);
  assert.equal(field("#load-slot").hidden, false);
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(field("#save-memo").hidden, true);
  assert.equal(field("#save-slot").children.length, 1);
  assert.equal(field("#memo-preview").textContent, source.memo);
  field("#mode-manage").fire("click");
  assert.equal(field("#slot-management").hidden, false);
  assert.equal(field("#load-slot").hidden, true);
  assert.equal(field("#save-slot").value, "5");
  field("#mode-save").fire("click");
  assert.equal(field("#save-slot").value, "5");
  assert.equal(field("#save-memo").value, "編集中");
  field("#write-slot").fire("click");
  assert.equal(field("#save-body").hidden, true);
  assert.match(field("#confirm-text").textContent, /5番/);
  dialog.fire("cancel");
  assert.equal(field("#save-body").hidden, false);
  assert.equal(field("#save-memo").value, "編集中");
  assert.deepEqual(slots.readSlot(5).record, source);
});

test("トップはロードと管理を分け、管理でのみメモ編集・複製・確認付き削除ができる", async () => {
  const { get } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const source = {job:"knight", build:build(4), memo:"残す"};
  slots.writeSlot(5, source);
  (await load("storage/save-slots.js?view=modules")).setupSaveSlots();
  const field = id => get("#saves-dialog").querySelector(id);
  await get("#open-saves").fire("click");
  assert.equal(field("#mode-save").hidden, true);
  assert.equal(field("#load-slot").hidden, false);
  assert.equal(field("#edit-slot").hidden, true);
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(field("#save-memo").hidden, true);
  field("#mode-manage").fire("click");
  assert.equal(field("#load-slot").hidden, true);
  assert.equal(field("#slot-management").hidden, false);
  field("#save-memo").value = "変更";
  field("#save-memo").fire("input");
  assert.equal(field("#load-slot").hidden, true);
  assert.equal(field("#edit-slot").hidden, false);
  assert.equal(field("#slot-management").hidden, true);
  field("#discard-memo").fire("click");
  assert.equal(field("#save-memo").value, "残す");
  assert.equal(field("#load-slot").hidden, true);
  field("#delete-slot").fire("click");
  assert.equal(field("#save-body").hidden, true);
  assert.match(field("#confirm-text").textContent, /5番/);
  field("#cancel-action").fire("click");
  assert.deepEqual(slots.readSlot(5).record, source);
  field("#delete-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.equal(slots.readSlot(5).raw, null);
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(field("#load-slot").disabled, true);
});


test("空のロード一覧からセーブへ戻り、連続タップしても新しい枠は1つだけ増える", async () => {
  const { get } = await openPage("tree");
  const slots = await load("storage/shared-slots.js?view=modules");
  const field = id => get("#saves-dialog").querySelector(id);
  await get("#open-saves").fire("click");
  field("#mode-load").fire("click");
  assert.equal(field("#load-slot").disabled, true);
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(field("#mode-save").disabled, false);
  field("#mode-save").fire("click");
  assert.equal(field("#save-slot").value, "new");
  assert.equal(field("#save-number").value, "1");
  await field("#write-slot").fire("click");
  assert.equal(field("#write-slot").textContent, "上書きセーブ");
  assert.equal(field("#write-slot").disabled, true);
  await field("#write-slot").fire("click");
  assert.equal(slots.listSlots().filter(item => item.record).length, 1);
});

test("未編集の構成を新規セーブすれば、元の構成とメモを別枠にも残せる", async () => {
  const { open, field, slots, source } = await loadForEditing();
  await open();
  selectSlot(field, "new");
  await field("#write-slot").fire("click");
  const [copy, original] = slots.listSlots();
  assert.deepEqual(original.record, source);
  assert.deepEqual(copy.record, { ...source, updatedAt:copy.record.updatedAt });
});


test("空き枠を選んでから保存済みの枠に戻すと同じボタンで上書きの確認に進む", async () => {
  const { open, field, slots, source } = await loadForEditing();
  await open();
  newSlot(field, 100);
  assert.equal(field("#write-slot").textContent, "新規セーブ");
  selectSlot(field, 5);
  assert.equal(field("#write-slot").textContent, "上書きセーブ");
  await field("#write-slot").fire("click");
  assert.equal(field("#save-confirm").hidden, false);
  assert.equal(slots.readSlot(100).raw, null);
  assert.deepEqual(slots.readSlot(5).record, source);
});

test("管理で保存枠を変えてロードに戻ると選択が残り、ロードからは変更できない", async () => {
  const { open, field, slots, source } = await loadForEditing();
  slots.writeSlot(23, { ...source, memo:"別案" });
  await open();
  field("#mode-manage").fire("click");
  selectSlot(field, 23);
  field("#mode-load").fire("click");
  assert.equal(field("#save-slot").value, "23");
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(field("#memo-preview").textContent, "別案");
  await field("#copy-slot").fire("click");
  field("#delete-slot").fire("click");
  assert.equal(field("#save-confirm").hidden, true);
  assert.equal(slots.readSlot(1).raw, null);
});

test("職業で絞っても空き枠を選択でき、管理で更新したメモを引き継ぐ", async () => {
  const { open, field, slots, source } = await loadForEditing();
  slots.writeSlot(7, { ...source, job:"crusader" });
  await open();
  field("#save-filter").value = "knight";
  field("#save-filter").fire("change");
  assert.deepEqual(field("#save-slot").children.map(o => o.value), ["new","5"]);
  assert.equal(field("#save-slot").value, "5");
  field("#mode-manage").fire("click");
  field("#save-memo").value = "調整中";
  field("#save-memo").fire("input");
  assert.equal(field("#mode-load").disabled, true);
  await field("#edit-slot").fire("click");
  field("#mode-save").fire("click");
  assert.equal(field("#save-memo").value, "調整中");
  newSlot(field, 99);
  await field("#write-slot").fire("click");
  assert.equal(slots.readSlot(99).record.memo, "調整中");
  assert.equal(slots.readSlot(7).record.job, "crusader");
});


test("全体表示には編集ボタンを置かず、アイコン選択で検索解除・該当カードに移動する", async () => {
  const { get, created, dot } = await openPage();
  dot(4).fire("click");
  await settle();
  const before = storage.get(key);
  const search = get("#skill-search");
  search.value = "バッシュ";
  search.fire("input");
  const target = created.find(e => e.className === "skill" && e.querySelector(".pips").children.includes(dot(4)));
  assert.equal(target.hidden, true);
  get("#open-overview").fire("click");
  const overview = get("#tree-overview");
  assert.equal(overview.open, true);
  const buttons = created.filter(e => e.className === "skill overview-node");
  assert.equal(buttons.length, created.filter(e => e.className === "skill").length);
  const jump = buttons.find(e => e.attrs["aria-label"] === "剣修練 Lv 4 に移動");
  assert.ok(jump);
  assert.equal(jump.children[2].textContent, "剣修練");
  assert.equal(created.find(e => e.className === "balance overview-balance").textContent, "残り 45 pt");
  assert.equal(jump.style.gridColumnStart, target.style.gridColumnStart);
  assert.equal(jump.style.gridRowStart, target.style.gridRowStart);
  dot(8).fire("click");
  get("#reset").fire("click");
  window.fire("keydown", { ctrlKey:true, key:"z", target:{} });
  jump.fire("click", { detail:0 });
  await settle();
  assert.equal(overview.open, false);
  assert.equal(search.value, "");
  assert.equal(target.hidden, false);
  assert.equal(target.scrolled.inline, "center");
  assert.equal(target.querySelector(".skill-info").focused, true);
  assert.equal(storage.get(key), before);
  assert.equal(get("#skill-details").open, undefined);
});

test("全体表示を閉じても検索を保持し、再表示は編集した最新のLvを反映する", async () => {
  const { get, created, dot } = await openPage();
  const search = get("#skill-search");
  search.value = "剣修練";
  search.fire("input");
  get("#open-overview").fire("click");
  const jump = created.find(e => e.attrs["aria-label"] === "剣修練 Lv 0 に移動");
  assert.ok(jump);
  const point = { pointerType:"touch", isPrimary:true, pointerId:1, clientX:0, clientY:0 };
  jump.fire("pointerdown", point);
  jump.fire("pointermove", { ...point, clientY:20 });
  jump.fire("click", { detail:1, stopImmediatePropagation() {} });
  assert.equal(get("#tree-overview").open, true);
  get("#tree-overview").close();
  assert.equal(search.value, "剣修練");
  dot(3).fire("click");
  get("#open-overview").fire("click");
  assert.equal(jump.attrs["aria-label"], "剣修練 Lv 3 に移動");
  assert.equal(jump.children[1].textContent, "3");
  assert.equal(created.find(e => e.className === "balance overview-balance").textContent, "残り 46 pt");
});


test("全系統で全体表示と編集用カードの件数・配置・アイコンが一致する", async () => {
  for (const { slug } of JSON.parse(read("data/families.json"))) {
    const { get, created } = await openPage("tree", "", slug);
    const cards = created.filter(e => e.className === "skill");
    assert.ok(cards.length > 0, slug);
    get("#open-overview").fire("click");
    const icons = created.filter(e => e.className === "skill overview-node");
    assert.equal(icons.length, cards.length, slug);
    const map = get("#overview-map");
    const jobs = map.children.filter(e => e.className === "job");
    const rows = jobs.reduce((total, job) => total + Math.max(...job.children[1].children
      .filter(e => e.className === "skill overview-node").map(e => e.style.gridRowStart)), 0);
    assert.equal(Number(map.style["--overview-rows"]), rows, slug);
    assert.equal(Number(map.style["--overview-jobs"]), jobs.length, slug);
    for (const [i, card] of cards.entries()) {
      assert.ok(icons[i].children[2].textContent, slug);
      assert.ok(icons[i].attrs["aria-label"].startsWith(icons[i].children[2].textContent + " "), slug);
      assert.equal(icons[i].style.gridColumnStart, card.style.gridColumnStart, slug);
      assert.equal(icons[i].style.gridRowStart, card.style.gridRowStart, slug);
      assert.ok(card.innerHTML.includes(icons[i].children[0].src), slug);
    }
    get("#tree-overview").close();
  }
});


test("狭い画面の初期表示は左端の空列だけを飛ばし、編集後も横位置を戻さない", async t => {
  // Simulate 160px columns, 12px gaps and 6px grid padding.
  const query = Element.prototype.querySelector;
  t.mock.method(Element.prototype, "querySelector", function(selector) {
    const part = query.call(this, selector);
    if (selector === ".tree-viewport") Object.assign(part, { clientWidth:351, scrollWidth:1204 });
    if (selector === ".pips") this.offsetLeft = 6 + (this.style.gridColumnStart - 1) * 172;
    return part;
  });
  const { created, dot } = await openPage();
  const panels = created.filter(e => e.className === "job").map(e => e.querySelector(".tree-viewport"));
  assert.equal(panels[0].scrollLeft, 172);
  assert.equal(panels[1].scrollLeft, 0);
  panels[0].scrollLeft = 350;
  dot(3).fire("click");
  assert.equal(panels[0].scrollLeft, 350);
});

test("全体表示の説明はPCのマウスで表示し、タッチ・狭い画面・離脱・スクロール・終了時には残さない", async t => {
  const { get, created } = await openPage();
  t.mock.timers.enable({ apis:["setTimeout"] });
  const dialog = get("#tree-overview"), popup = get("#overview-preview");
  popup.hidden = true;
  let wide = false;
  window.matchMedia = () => ({ matches:wide });
  document.documentElement.clientWidth = 1200;
  document.documentElement.clientHeight = 700;
  get("#open-overview").fire("click");
  const button = created.find(e => e.attrs["aria-label"] === "剣修練 Lv 0 に移動");
  button.closest = () => null;
  button.getBoundingClientRect = () => ({ left:50, right:200, top:50, bottom:90 });
  async function hover(pointerType, leave = false) {
    button.fire("pointerenter", { pointerType });
    t.mock.timers.tick(200);
    if (leave) button.fire("pointerleave");
    await settle();
  }
  await hover("mouse");
  assert.equal(popup.hidden, true);
  wide = true;
  await hover("touch");
  assert.equal(popup.hidden, true);
  await hover("mouse", true);
  assert.equal(popup.hidden, true);
  await hover("mouse");
  assert.equal(popup.hidden, false);
  assert.equal(popup.children[0].children[0].textContent, "剣修練");
  assert.ok(popup.children[0].children.some(p => p.textContent.startsWith("内容：") && p.textContent.length > 3));
  dialog.fire("scroll");
  assert.equal(popup.hidden, true);
  await hover("mouse");
  assert.equal(popup.hidden, false);
  dialog.close();
  dialog.fire("close");
  assert.equal(popup.hidden, true);
  assert.equal(storage.has(key), false);
});

test("全体表示で長押しやスクロールをした後も、通常タップだけが編集位置へ移動する", async t => {
  const { get, created, dot } = await openPage();
  dot(5).fire("click");
  await settle();
  const before = storage.get(key);
  t.mock.timers.enable({ apis:["setTimeout"] });
  get("#open-overview").fire("click");
  const dialog = get("#tree-overview");
  const button = created.find(e => e.attrs["aria-label"] === "剣修練 Lv 5 に移動");
  const point = { pointerType:"touch", isPrimary:true, pointerId:1, clientX:15, clientY:20, detail:1 };
  for (const action of ["hold", "pan", "cancel", "tap"]) {
    button.fire("pointerdown", point);
    if (action === "hold") t.mock.timers.tick(500);
    if (action === "pan") button.fire("pointermove", { ...point, clientY:28 });
    button.fire(action === "cancel" ? "pointercancel" : "pointerup", point);
    button.fire("click", point);
    assert.equal(dialog.open, action !== "tap", action);
    assert.equal(storage.get(key), before, action);
  }
});

test("メニューは同時に開かず、その他の操作の選択やEscapeで起点に戻る", async () => {
  const { get } = await openPage("home");
  const doc = new Element();
  document.addEventListener = doc.addEventListener.bind(doc);
  const { setupFamilyMenu } = await load("ui/family-menu.js");
  setupFamilyMenu();
  const menu = get("#family-toggle"), nav = get("#family-nav");
  const toggle = get("#more-toggle"), panel = get("#more-panel");
  window.fire("pageshow");
  menu.fire("click");
  toggle.fire("click");
  assert.equal(nav.hidden, true);
  assert.equal(panel.hidden, false);
  assert.equal(toggle.attrs["aria-expanded"], "true");
  menu.fire("click");
  assert.equal(nav.hidden, false);
  assert.equal(panel.hidden, true);
  for (const close of [
    () => doc.fire("keydown", { key: "Escape" }),
    () => panel.fire("click", { target: { closest: selector => selector === "button" ? get("#url-copy") : null } }),
  ]) {
    toggle.focused = false;
    toggle.fire("click");
    doc.fire("focusin", { target: { closest: selector => selector === ".more-actions" } });
    assert.equal(panel.hidden, false);
    close();
    assert.equal(panel.hidden, true);
    assert.equal(toggle.attrs["aria-expanded"], "false");
    assert.equal(toggle.focused, true);
  }
  for (const type of ["focusin", "click"]) {
    toggle.fire("click");
    doc.fire(type, { target: { closest: () => null } });
    assert.equal(panel.hidden, true);
  }
});

test("未セーブの構成はロード前に確認し、キャンセル・セーブへの移動・明示的なロードを区別する", async () => {
  const { get, dot, dialog, field, open, slots, source } = await loadForEditing();
  slots.writeSlot(8, { ...source, build:build(2) });
  dot(7).fire("click");
  await open();
  field("#mode-load").fire("click");
  selectSlot(field, 8);
  await field("#load-slot").fire("click");
  assert.equal(dialog.open, true);
  assert.equal(field("#save-confirm").dataset.action, "load");
  assert.match(field("#confirm-text").textContent, /8番/);
  await settle();
  assert.equal(storage.get(key), build(7));
  field("#cancel-action").fire("click");
  assert.equal(field("#save-slot").value, "8");
  assert.equal(field("#load-slot").focused, true);
  await field("#load-slot").fire("click");
  field("#save-first").fire("click");
  assert.equal(field("#mode-save").attrs["aria-pressed"], "true");
  assert.equal(field("#save-slot").value, "5");
  assert.deepEqual(slots.readSlot(5).record, source);
  field("#mode-load").fire("click");
  selectSlot(field, 8);
  await field("#load-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.equal(dialog.open, false);
  await settle();
  assert.equal(storage.get(key), build(2));
  get("#undo").fire("click");
  await settle();
  assert.equal(storage.get(key), build(7));
  assert.equal(get("#open-saves").dataset.changed, undefined);
});

test("トップの保存枠リンクも自動保存を保護し、確認中に更新されたロード元を読み込まない", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const source = { job:"knight", memo:"", build:build(3) };
  slots.writeSlot(7, source);
  storage.set(key, build(8));
  const {get} = await openPage("tree", "#slot=7");
  await settle();
  const dialog = get("#saves-dialog");
  const field = id => dialog.querySelector(id);
  await settle();
  assert.equal(storage.get(key), build(8));
  assert.equal(dialog.open, true);
  slots.writeSlot(7, { ...source, build:build(4) });
  await field("#confirm-action").fire("click");
  assert.match(field("#save-status").textContent, /別のタブ/);
  await settle();
  assert.equal(storage.get(key), build(8));
  await field("#load-slot").fire("click");
  field("#save-first").fire("click");
  assert.equal(field("#save-slot").value, "new");
  assert.equal(field("#save-number").value, "1");
  await field("#write-slot").fire("click");
  assert.equal(slots.readSlot(1).record.build, build(8));
  field("#mode-load").fire("click");
  selectSlot(field, 7);
  await field("#load-slot").fire("click");
  assert.equal(dialog.open, false);
  await settle();
  assert.equal(storage.get(key), build(4));
});

test("バッジを表示せず保存状態は編集・履歴・保存・別タブの変更に追従し、選択中の保存先とは独立する", async () => {
  const { get, dot, field, dialog, open, source, slots } = await loadForEditing();
  const button = get("#open-saves");
  const label = field("#plan-state");
  assert.equal(button.dataset.changed, undefined);
  assert.match(label.textContent, /5番.*保存済み/);
  dot(7).fire("click");
  assert.equal(button.dataset.changed, undefined);
  assert.ok(!button.attrs["aria-label"]?.includes("変更あり"));
  await settle();
  assert.equal(label.textContent, "5番・変更あり");
  get("#undo").fire("click");
  assert.equal(label.textContent, "5番・保存済み");
  get("#redo").fire("click");
  await open();
  newSlot(field, 2);
  await settle();
  assert.match(label.textContent, /5番.*変更あり/);
  await field("#write-slot").fire("click");
  assert.equal(button.dataset.changed, undefined);
  assert.match(label.textContent, /2番.*保存済み/);
  assert.match(field("#save-status").textContent, /2番.*保存しました/);
  dialog.close();
  slots.writeSlot(2, source);
  window.fire("storage", {key:"ro-skill-planner.shared-slot.2"});
  assert.equal(button.dataset.changed, undefined);
  get("#reset").fire("click");
  assert.equal(button.dataset.changed, undefined);
});

test("共有URL閲覧・JobLvのみの変更・自動保存失敗を区別する", async () => {
  const {get, created} = await openPage("tree", link(5));
  const state = get("#saves-dialog").querySelector("#plan-state");
  const button = get("#open-saves");
  assert.equal(button.dataset.changed, undefined);
  assert.match(state.textContent, /共有/);
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "45";
  limit.fire("change");
  await settle();
  assert.equal(button.dataset.changed, undefined);
  assert.match(state.textContent, /自動保存済み/);
  fault.full = true;
  limit.value = "46";
  limit.fire("change");
  await settle();
  assert.match(state.textContent, /自動保存.*失敗/);
  assert.equal(button.dataset.changed, undefined);
});

test("メモ検索は職業と併用し、更新順は未記録を末尾・同日時を番号順にする。セーブに検索条件を適用しない", async () => {
  const { slots, source, field, open } = await loadForEditing();
  const date = "2026-12-10T01:30:00.000Z";
  slots.writeSlot(1, {...source, memo:"ＰＶＰ向け", updatedAt:date});
  slots.writeSlot(2, {...source, memo:"pvp2", job:"crusader"});
  slots.writeSlot(4, {...source, memo:"PvP3", updatedAt:date});
  slots.writeSlot(8, {...source, memo:"pvp4", updatedAt:"2026-12-11T00:00:00.000Z"});
  await open();
  field("#mode-load").fire("click");
  const sort = field("#slot-sort"), query = field("#slot-search");
  const numbers = () => field("#save-slot").children.map(o => o.value);
  query.value = " pvp ";
  query.fire("input");
  assert.deepEqual(numbers(), ["1","2","4","8"]);
  sort.value = "newest";
  sort.fire("change");
  assert.deepEqual(numbers(), ["8","1","4","2"]);
  field("#save-filter").value = "knight";
  field("#save-filter").fire("change");
  sort.value = "oldest";
  sort.fire("change");
  assert.deepEqual(numbers(), ["1","4","8"]);
  field("#mode-manage").fire("click");
  assert.deepEqual(numbers(), ["1","4","8"]);
  query.value = "該当なし";
  query.fire("input");
  assert.equal(field("#load-slot").disabled, true);
  assert.equal(field("#slot-management").hidden, true);
  assert.equal(query.disabled, false);
  field("#mode-save").fire("click");
  assert.deepEqual(numbers(), ["new", "1", "2", "4", "5", "8"]);
  assert.equal(field("#save-slot").value, "5");
});

test("他の保存枠と同一の配分になっても、ロード元の変更状態を維持する", async () => {
  const { slots, source, dot, field, open, get } = await loadForEditing();
  slots.writeSlot(2, { ...source, build:build(7) });
  dot(7).fire("click");
  await settle();
  assert.equal(await open(), "5");
  assert.equal(field("#plan-state").textContent, "5番・変更あり");
  assert.equal(get("#open-saves").dataset.changed, undefined);
  field("#mode-load").fire("click");
  await field("#load-slot").fire("click");
  assert.equal(field("#save-confirm").dataset.action, "load");
  assert.equal(storage.get(key), build(7));
});

test("管理中のメモは検索・並び順の変更から保護し、検索対象外に編集しても同じ枠を表示する", async () => {
  const { field, open, slots } = await loadForEditing();
  await open();
  field("#mode-manage").fire("click");
  const query = field("#slot-search");
  query.value = "元の";
  query.fire("input");
  field("#save-memo").value = "変更後";
  field("#save-memo").fire("input");
  assert.equal(query.disabled, true);
  assert.equal(field("#slot-sort").disabled, true);
  await field("#edit-slot").fire("click");
  assert.equal(query.value, "");
  assert.equal(query.disabled, false);
  assert.equal(field("#save-slot").value, "5");
  assert.equal(slots.readSlot(5).record.memo, "変更後");
});

test("新規作成は保存済み枠のみと並び、任意番号はタブ移動で維持し、重複・不正入力・別タブ競合で上書きしない", async () => {
  const { open, field, slots, source, dot } = await loadForEditing();
  slots.writeSlot(600, {...source,job:"priest"});
  dot(9).fire("click");
  await open();
  assert.deepEqual(field("#save-slot").children.map(o => o.value), ["new","5","600"]);
  assert.equal(field("#save-number-field").hidden, true);
  selectSlot(field, "new");
  const number = field("#save-number");
  assert.equal(number.value, "1");
  for (const invalid of ["", "0", "-2", "1e5", "9.2", "5", "６００", "9007199254740993"]) {
    number.value = invalid;
    number.fire("input");
    assert.equal(field("#write-slot").disabled, true);
    await field("#write-slot").fire("click");
    assert.equal(slots.listSlots().length, 2);
  }
  field("#save-memo").value = "別案";
  number.value = "１２３４";
  number.fire("input");
  field("#mode-load").fire("click");
  field("#mode-save").fire("click");
  assert.equal(number.value, "１２３４");
  assert.equal(field("#write-slot").disabled, false);
  slots.writeSlot(1234, source);
  await field("#write-slot").fire("click");
  assert.match(field("#save-status").textContent, /別のタブ/);
  assert.deepEqual(slots.readSlot(1234).record, source);
  assert.equal(field("#save-memo").value, "別案");
  number.value = "１２３５";
  number.fire("input");
  await field("#write-slot").fire("click");
  assert.equal(slots.readSlot(1235).record.build, build(9));
  assert.equal(field("#save-number-field").hidden, true);
  assert.equal(field("#save-slot").value, "1235");
});

test("101番以降にも複製でき、トップの直接リンクでその番号を編集し削除できる", async () => {
  const { open, field, slots, source } = await loadForEditing();
  await open();
  field("#mode-manage").fire("click");
  field("#copy-slot").fire("click");
  field("#copy-target").value = "1500";
  field("#copy-target").fire("input");
  await field("#confirm-copy").fire("click");
  const item = slots.readSlot(1500);
  assert.equal(item.record.build, source.build);
  assert.equal(field("#save-slot").value, "1500");
  const tree = await openPage("tree", new URL(slots.loadLink(item)).hash);
  await settle();
  await tree.get("#open-saves").fire("click");
  const part = id => tree.get("#saves-dialog").querySelector(id);
  assert.equal(part("#save-slot").value, "1500");
  part("#mode-manage").fire("click");
  part("#delete-slot").fire("click");
  await part("#confirm-action").fire("click");
  assert.deepEqual(slots.listSlots().map(s => s.n), [5]);
  assert.deepEqual(slots.readSlot(5).record, source);
});

test("保存番号と複製先は半角・全角の数字だけを受け付け、混在した貼り付けを拒否する", async () => {
  const { open, field } = await loadForEditing();
  await open();
  selectSlot(field, "new");
  for (const [id, action] of [["#save-number", "#write-slot"], ["#copy-target", "#confirm-copy"]]) {
    if (id === "#copy-target") {
      field("#mode-manage").fire("click");
      selectSlot(field, 5);
      field("#copy-slot").fire("click");
    }
    const input = field(id);
    for (const data of ["1a2", "１２円", "-2", "１.５", "1e3", "③", " 1", "10000", "１２３４５", "25", "７９"]) {
      const invalid = !["25", "７９"].includes(data);
      let blocked = false;
      input.fire("beforeinput", { data, preventDefault() { blocked = true; } });
      assert.equal(blocked, invalid, id + data);
      blocked = false;
      input.fire("paste", { clipboardData: { getData: () => data }, preventDefault() { blocked = true; } });
      assert.equal(blocked, invalid, id + data);
    }
    input.value = "1.5";
    input.fire("input");
    assert.equal(input.value, "");
    assert.equal(field(action).disabled, true);
    input.value = "あ";
    input.fire("input", { isComposing: true });
    assert.equal(input.value, "あ");
    input.fire("compositionend");
    assert.equal(input.value, "");
    input.value = "１２3";
    input.fire("compositionend");
    assert.equal(field(action).disabled, false);
  }
});

test("保存番号の最大値は保存でき、超過時は桁を切り捨てずに上限を案内する", async () => {
  const { open, field, slots } = await loadForEditing();
  await open();
  selectSlot(field, "new");
  const input = field("#save-number");
  input.value = "10000";
  input.fire("input");
  assert.equal(field("#write-slot").disabled, true);
  assert.match(field("#save-status").textContent, /9999/);
  input.value = "９９９９";
  input.fire("input");
  assert.equal(field("#write-slot").disabled, false);
  await field("#write-slot").fire("click");
  assert.ok(slots.readSlot(9999).record);
});

test("9999枠使用中は新規・複製を停止し、上書きや空き番号の再利用は可能", async t => {
  const { slots, field, open, source, dialog } = await loadForEditing();
  for (let n = 1; n <= 9999; n++) slots.writeSlot(n, source);
  // The test double otherwise copies the entire Map per key.
  let keys;
  t.mock.method(localStorage, "key", index => {
    if (!index) keys = [...storage.keys()];
    return keys[index] ?? null;
  });
  await open();
  assert.equal(field("#write-slot").textContent, "上書きセーブ");
  assert.equal(field("#write-slot").disabled, false);
  selectSlot(field, "new");
  assert.equal(field("#save-number").value, "");
  assert.equal(field("#write-slot").disabled, true);
  assert.match(field("#save-status").textContent, /空き/);
  field("#mode-manage").fire("click");
  assert.equal(field("#copy-slot").disabled, true);
  assert.equal(field("#delete-slot").disabled, false);
  dialog.close();
  slots.writeSlot(9999, null);
  await open();
  selectSlot(field, "new");
  assert.equal(field("#save-number").value, "9999");
  field("#mode-manage").fire("click");
  field("#copy-slot").fire("click");
  assert.equal(field("#copy-target").value, "9999");
  await field("#confirm-copy").fire("click");
  assert.equal(slots.readSlot(9999).record.build, source.build);
  assert.equal(field("#copy-slot").disabled, true);
});

test("保存番号と複製先は先頭の0も範囲外と同じ案内にし、使用中の番号は区別する", async () => {
  const { open, field } = await loadForEditing();
  await open();
  selectSlot(field, "new");
  function check(id, action) {
    const input = field(id);
    const status = field("#save-status");
    for (const value of ["0", "01", "００１２", "", "10000"]) {
      input.value = value;
      input.fire("input");
      assert.equal(status.textContent, "保存番号は1〜9999番で指定してください。");
      assert.equal(field(action).disabled, true);
    }
    input.value = "5";
    input.fire("input");
    assert.match(status.textContent, /5番は使用中/);
    assert.equal(field(action).disabled, true);
    input.value = "１２";
    input.fire("input");
    assert.equal(status.textContent, "");
    assert.equal(field(action).disabled, false);
  }
  check("#save-number", "#write-slot");
  field("#mode-manage").fire("click");
  selectSlot(field, 5);
  field("#copy-slot").fire("click");
  check("#copy-target", "#confirm-copy");
});
