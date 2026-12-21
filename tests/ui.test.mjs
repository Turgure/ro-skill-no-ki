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
  style = { setProperty() {} };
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
  addEventListener(event, fn) { this.events.set(event, fn); }
  fire(event, detail = {}) {
    assert.ok(this.events.has(event), event);
    return this.events.get(event)({ target: this, preventDefault() {}, ...detail });
  }
  replaceChildren(...items) { this.children = items; }
  append(...items) { this.children.push(...items); }
  prepend(...items) { this.children.unshift(...items); }
  add(item) { this.append(item); }
  get selectedIndex() { return Number(this.value) - 1; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
  select() { this.selected = true; }
  after() {}
}

let serial = 0;
async function openPage(page = "tree", hash = "") {
  const dom = new Element(), created = [];
  const get = selector => dom.querySelector(selector);
  Object.assign(globalThis, {
    window: new Element(), location: { hash, pathname: "/pages/tree/knight.html", search: "" },
    document: {
      documentElement: { dataset: { page, job: "knight" } }, querySelector: get,
      createElement() { const e = new Element(); created.push(e); return e; }
    },
    Option: Element, ResizeObserver: class { observe() {} },
    history: { replaceState() { globalThis.location.hash = ""; } },
    getComputedStyle: () => ({ getPropertyValue: () => "" }), requestAnimationFrame: () => 1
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

test("職業一覧の503はツリーと共有操作を妨げず、保存ダイアログで再試行できる", async () => {
  fault.file = "/data/families.json";
  const { get, dot } = await openPage();
  dot(3).fire("click");
  await settle();
  assert.equal(storage.get(key), build(3));
  get("#open-share").fire("click");
  assert.ok(get("#url-output").value.endsWith("/pages/tree/knight.html" + link(3)));
  get("#share-dialog").close();
  await get("#open-saves").fire("click");
  const field = id => get("#saves-dialog").querySelector(id);
  assert.equal(field("#write-slot").disabled, true);
  assert.equal(field("#retry-slots").hidden, false);
  assert.match(field("#save-status").textContent, /職業一覧/);
  fault.file = "";
  await field("#retry-slots").fire("click");
  assert.equal(field("#save-slot").children.length, 100);
  assert.equal(field("#write-slot").disabled, false);
  field("#write-slot").fire("click");
  assert.equal(JSON.parse(storage.get("ro-skill-planner.shared-slot.1")).build, build(3));
});

test("共有用URLをコピーし、復元用コードは拒否して同じ職業のURLだけを反映", async t => {
  const { get, dot } = await openPage("tree", link(3));
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  let copied;
  Object.defineProperty(navigator, "clipboard", { configurable: true,
    value: { writeText: async text => { copied = text; } } });
  t.after(() => original ? Object.defineProperty(navigator, "clipboard", original) : delete navigator.clipboard);
  get("#open-share").fire("click");
  await get("#url-copy").fire("click");
  assert.ok(copied.endsWith("/pages/tree/knight.html" + link(3)));
  get("#share-input").value = "knight:" + build(5);
  await get("#share-import").fire("submit");
  assert.match(get("#share-status").textContent, /共有用URL/);
  assert.equal(get("#share-dialog").open, true);
  assert.equal(dot(3).attrs["aria-pressed"], "true");
  assert.equal(storage.has(key), false);
  get("#share-input").value = "https://example.org/ro-skill-no-ki/pages/tree/knight.html" + link(5);
  get("#share-input").fire("input");
  assert.equal(get("#share-status").textContent, "");
  await get("#share-import").fire("submit");
  await settle();
  assert.equal(get("#share-dialog").open, false);
  assert.equal(dot(5).attrs["aria-pressed"], "true");
  assert.equal(storage.get(key), build(5));
});

test("クリップボードに書き込めない場合は手動コピー用に共有用URLを選択", async t => {
  const { get } = await openPage("tree", link(4));
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true,
    value: { writeText: async () => { throw new DOMException("blocked", "NotAllowedError"); } } });
  t.after(() => original ? Object.defineProperty(navigator, "clipboard", original) : delete navigator.clipboard);
  get("#open-share").fire("click");
  await get("#url-copy").fire("click");
  assert.equal(get("#url-output").selected, true);
  assert.ok(get("#url-output").value.endsWith("/pages/tree/knight.html" + link(4)));
  assert.match(get("#share-status").textContent, /選択した共有用URLをコピー/);
});

test("職業選択画面ではURLの入力だけを表示し、共有先の職業へ移動", async () => {
  const { get } = await openPage("home");
  const { setupPlanSharing } = await load("sharing/plan-sharing.js");
  setupPlanSharing();
  let destination;
  location.assign = url => { destination = url; };
  get("#open-share").fire("click");
  assert.equal(get("#share-export").hidden, true);
  get("#share-input").value = "knight:" + build(3);
  await get("#share-import").fire("submit");
  assert.equal(destination, undefined);
  get("#share-input").value = "https://example.org/pages/tree/knight.html" + link(3);
  await get("#share-import").fire("submit");
  assert.ok(destination.endsWith("/pages/tree/knight.html" + link(3)));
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
  get("#saves-dialog").querySelector("#write-slot").fire("click");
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

test("保存枠と共有URLの読み込み直後は再開を出さず、編集すると表示する", async () => {
  storage.set("ro-skill-planner.shared-slot.100", JSON.stringify({ job: "knight", memo: "", build: build(4) }));
  const { dot } = await openPage("tree", "#slot=100");
  await settle();
  assert.equal(storage.get(key), build(4));
  assert.equal(await resumeVisible(), false);
  dot(5).fire("click");
  await settle();
  assert.equal(await resumeVisible(), true);
  const { get } = await openPage();
  get("#open-share").fire("click");
  get("#share-input").value = "https://example.org/pages/tree/knight.html" + link(7);
  await get("#share-import").fire("submit");
  await settle();
  assert.equal(storage.get(key), build(7));
  assert.equal(await resumeVisible(), false);
});

test("別職業の同じ配分やセーブ失敗で再開を隠さず、別タブで同じ構成をセーブすると隠す", async () => {
  const { dot, get } = await openPage();
  dot(4).fire("click");
  await settle();
  const slotKey = "ro-skill-planner.shared-slot.2";
  storage.set(slotKey, JSON.stringify({ job: "crusader", memo: "", build: build(4) }));
  await get("#open-saves").fire("click");
  fault.full = true;
  get("#saves-dialog").querySelector("#write-slot").fire("click");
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
