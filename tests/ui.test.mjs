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

function mockShare(t, share, canShare) {
  for (const [key, value] of Object.entries({ share, canShare })) {
    const original = Object.getOwnPropertyDescriptor(navigator, key);
    Object.defineProperty(navigator, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(navigator, key, original) : delete navigator[key]);
  }
}

test("端末には投稿文と職業名を含むタグ、本番リンクを渡し、二重共有と意図しない書き込みを防ぐ", async t => {
  const posts = [];
  let finish;
  mockShare(t, data => { posts.push(data); return new Promise(resolve => { finish = resolve; }); });
  const { get, dot } = await openPage("tree", link(3));
  const button = get("#share-native");
  assert.equal(button.hidden, false);
  dot(5).fire("click");
  await settle();
  const before = new Map(storage);
  const pending = button.fire("click");
  await button.fire("click");
  assert.equal(get("#url-copy").disabled, true);
  assert.deepEqual(posts, [{
    text: "すきるの樹でスキル構成を作成しました。\n\n#RO #すきるの樹 #ドラゴンナイト",
    url: "https://turgure.github.io/ro-skill-no-ki/pages/tree/knight.html" + link(5),
  }]);
  finish();
  await pending;
  assert.equal(button.disabled, false);
  assert.deepEqual(storage, before);
});

test("端末共有をキャンセルした場合は何も送らず、失敗時はコピー操作を案内する", async t => {
  let allowed = true, errorName = "AbortError", shares = 0;
  const copies = [], opened = [];
  mockClipboard(t, { writeText: async value => copies.push(value) });
  mockShare(t, async () => { shares++; throw new DOMException("", errorName); }, data => allowed && !data.files);
  const { get } = await openPage("tree", link(3));
  window.open = (...args) => opened.push(args);
  await get("#share-native").fire("click");
  assert.equal(get("#share-status").textContent, "");
  assert.equal(get("#url-copy").disabled, false);
  errorName = "NotAllowedError";
  await get("#share-native").fire("click");
  assert.match(get("#share-status").textContent, /URLをコピー/);
  allowed = false;
  await get("#share-native").fire("click");
  assert.equal(shares, 2);
  assert.deepEqual(copies, []);
  assert.deepEqual(opened, []);
  assert.equal(storage.size, 0);
  await get("#url-copy").fire("click");
  assert.ok(copies[0].endsWith("/pages/tree/knight.html" + link(3)));
});

test("職業を変えると投稿文の職業タグと共有先のURLが切り替わる", async t => {
  const posts = [];
  mockShare(t, async data => posts.push(data));
  const { get } = await openPage("tree", "", "druid");
  await get("#share-native").fire("click");
  assert.deepEqual(posts, [{
    text: "すきるの樹でスキル構成を作成しました。\n\n#RO #すきるの樹 #アリテア",
    url: "https://turgure.github.io/ro-skill-no-ki/pages/tree/druid.html#AAA",
  }]);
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
  assert.match(get("#plan-error").textContent, /URLをコピー/);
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
  assert.ok(requests[0].endsWith("/data/view/search.json"));
  assert.equal(get("#catalog-notice").hidden, true);
});

test("索引取得失敗では名称・IDだけでも検索でき、再試行後は説明文も対象になる", async () => {
  fault.file = "/data/view/search.json";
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
  await slots.ensureJobNames();
  slots.showHomeSlots();
  const button = get("#open-saves");
  assert.equal(button.hidden, true);
  slots.writeSlot(7, { job: "knight", memo: "", build: build(4) });
  await window.fire("saveschange");
  assert.equal(button.hidden, false);
  assert.equal(get("#slot-count").textContent, "（1件）");
  assert.equal(get("#slot-count").children.length, 0);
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
  const css = read("assets/css/navigation.css");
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

test("共有URLの開始時に一致した最小番号をJobLv変更後も保持し、削除時は現在の配分で再判定する", async () => {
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
  assert.equal(slot.value, "6");
  assert.equal(dialog.querySelector("#plan-state").textContent, "6番・変更あり");
  dialog.close();
  slots.writeSlot(27, { ...record, build:storage.get(key) });
  await get("#open-saves").fire("click");
  assert.equal(slot.value, "6");
  dialog.close();
  slots.writeSlot(6, null);
  await get("#open-saves").fire("click");
  assert.equal(slot.value, "27");
});

for (const route of ["共有URL", "自動保存", "ロード後の再読み込み"]) {
  test(route + "から開いてすぐ編集しても、最初のセーブで元の保存枠とメモを選ぶ", async () => {
    const slots = await load("storage/shared-slots.js?view=modules");
    await slots.ensureJobNames();
    const source = { job:"knight", build:build(4), memo:"元の案" };
    slots.writeSlot(7, source);
    slots.writeSlot(1, { ...source, job:"crusader" });
    slots.writeSlot(2, { ...source, build:build(5), memo:"別の案" });
    if (route === "自動保存") storage.set(key, source.build);
    if (route === "ロード後の再読み込み") {
      await openPage("tree", "#slot=7");
      await settle();
      assert.equal(storage.get(key), source.build);
    }
    const { get, dot } = await openPage("tree", route === "共有URL" ? link(4) : "");
    dot(5).fire("click");
    await settle();
    const dialog = get("#saves-dialog");
    const field = id => dialog.querySelector(id);
    await get("#open-saves").fire("click");
    assert.equal(field("#save-slot").value, "7");
    assert.equal(field("#save-memo").value, "元の案");
    assert.equal(field("#plan-state").textContent, "7番・変更あり");
    field("#write-slot").fire("click");
    assert.equal(field("#save-confirm").hidden, false);
    field("#cancel-action").fire("click");
    assert.deepEqual(slots.readSlot(7).record, source);
    assert.equal(slots.readSlot(2).record.memo, "別の案");
  });
}

test("自動保存から推定した枠はリセットで解除、取り消しで復帰し、別タブの変更時は新規作成に戻る", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const source = { job:"knight", build:build(4), memo:"元の案" };
  slots.writeSlot(7, source);
  storage.set(key, source.build);
  const { get, dot } = await openPage();
  const dialog = get("#saves-dialog");
  const open = async () => {
    await get("#open-saves").fire("click");
    const value = dialog.querySelector("#save-slot").value;
    dialog.close();
    return value;
  };
  dot(6).fire("click");
  get("#reset").fire("click");
  assert.equal(await open(), "new");
  get("#undo").fire("click");
  assert.equal(await open(), "7");
  slots.writeSlot(7, { ...source, build:build(8) });
  await window.fire("storage", { key:"ro-skill-planner.shared-slot.7" });
  assert.equal(await open(), "new");
  assert.match(dialog.querySelector("#save-status").textContent, /元の保存枠が変更/);
  assert.equal(slots.readSlot(7).record.build, build(8));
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
  await window.fire("storage", {key:"ro-skill-planner.shared-slot.2"});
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

test("101番以降にも複製でき、保存枠リンクでその番号を編集し削除できる", async () => {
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

async function openComparison(level, hash = "") {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  const record = { job: "knight", memo: "比較元", build: build(level) };
  slots.writeSlot(9999, record);
  const page = await openPage("tree", hash);
  await settle();
  const dialog = page.get("#saves-dialog");
  const field = id => dialog.querySelector(id);
  await page.get("#open-comparison").fire("click");
  assert.equal(page.get("#source-a").value, "start");
  assert.equal(page.get("#source-b").value, "current");
  return { ...page, slots, record, dialog, field,
    toggle: page.get("#comparison-toggle"), list: page.get("#comparison-list") };
}

function chooseSource(get, side, value, url) {
  const select = get("#source-" + side);
  select.value = value;
  select.fire("change");
  if (url !== undefined) {
    const input = get("#url-" + side);
    input.value = url;
    input.fire("input");
  }
}

test("構成比較で差分なしの表示は見出しだけにし、移動できるスキルがある間だけ案内する", async () => {
  const { get, dot, toggle, list } = await openComparison(3);
  const help = get("#comparison-help");
  function checkEmpty() {
    assert.match(toggle.textContent, /差分なし/);
    assert.equal(list.children.length, 0);
    assert.equal(help.hidden, true);
    assert.equal(help.textContent, "");
  }
  checkEmpty();
  dot(3).fire("click");
  assert.equal(help.hidden, false);
  assert.match(help.textContent, /スキルを選ぶとツリーに移動/);
  get("#undo").fire("click");
  checkEmpty();
  chooseSource(get, "a", "9999");
  chooseSource(get, "b", "start");
  assert.match(help.textContent, /± はAからBへの変化/);
  assert.doesNotMatch(help.textContent, /比較開始時点/);
  chooseSource(get, "b", "9999");
  checkEmpty();
  chooseSource(get, "b", "url", "");
  assert.match(toggle.textContent, /入力を確認/);
  assert.equal(help.hidden, true);
  assert.match(get("#comparison-notice").textContent, /入力してください/);
});

test("構成比較の初期値は新規編集でもロード後でも編集開始時と現在の構成になる", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  slots.writeSlot(7, { job: "knight", build: build(3), memo: "ロード元" });
  const { get, dot } = await openPage();
  const compare = async () => {
    await get("#open-comparison").fire("click");
    assert.equal(get("#source-a").value, "start");
    assert.equal(get("#source-b").value, "current");
    return get("#comparison-list").children[1].children[1].textContent;
  };
  dot(5).fire("click");
  await settle();
  assert.equal(await compare(), "Lv 0 → 5");
  await get("#open-saves").fire("click");
  const field = id => get("#saves-dialog").querySelector(id);
  field("#mode-load").fire("click");
  selectSlot(field, 7);
  await field("#load-slot").fire("click");
  await field("#confirm-action").fire("click");
  await settle();
  assert.equal(get("#comparison").hidden, true);
  dot(8).fire("click");
  await settle();
  assert.equal(await compare(), "Lv 3 → 8");
  chooseSource(get, "a", "7");
  get("#comparison-swap").fire("click");
  get("#comparison-toggle").fire("click");
  get("#comparison-toggle").fire("click");
  assert.equal(get("#source-a").value, "current");
  assert.equal(get("#source-b").value, "7");
  get("#comparison-end").fire("click");
  assert.equal(await compare(), "Lv 3 → 8");
});

test("構成比較は習得・解除と増減を示し、共有URL・保存枠・編集履歴を変更しない", async () => {
  const { get, created, dialog, toggle, list } = await openComparison(0, link(4));
  chooseSource(get, "a", "9999");
  const before = new Map(storage);
  assert.ok(!dialog.open);
  assert.equal(toggle.textContent, "9999番 → 現在　差分 1件");
  assert.equal(list.children[0].children[1].textContent, "使用 0 → 4 pt　残り 49 → 45 pt");
  const row = list.children[1];
  assert.deepEqual(row.children.map(e => e.textContent), ["剣修練", "Lv 0 → 4", "習得 +4"]);
  const card = created.find(e => e.dataset.change === "+4");
  row.fire("click");
  assert.equal(get("#comparison-body").hidden, true);
  assert.equal(card.scrolled.block, "center");
  toggle.fire("click");
  assert.equal(get("#comparison-body").hidden, false);
  get("#comparison-end").fire("click");
  await settle();
  assert.equal(get("#comparison").hidden, true);
  assert.equal(card.dataset.change, undefined);
  assert.equal(location.hash, link(4));
  assert.equal(get("#undo").disabled, true);
  assert.deepEqual(storage, before);
});

test("構成比較は保存枠の更新通知がない編集・取り消し・やり直し・上限変更で保存領域を読み直さない", async () => {
  const { get, created, dot, slots, record, toggle, list } = await openComparison(4);
  chooseSource(get, "a", "9999");
  assert.equal(list.children[1].children[2].textContent, "解除 −4");
  slots.writeSlot(9999, { ...record, build: build(2) });
  dot(3).fire("click");
  assert.equal(list.children[1].children[2].textContent, "−1");
  dot(6).fire("click");
  assert.equal(list.children[1].children[2].textContent, "+2");
  get("#undo").fire("click");
  assert.equal(list.children[1].children[2].textContent, "−1");
  get("#redo").fire("click");
  assert.equal(list.children[1].children[2].textContent, "+2");
  dot(4).fire("click");
  assert.match(toggle.textContent, /差分なし/);
  assert.equal(created.some(e => e.dataset.change), false);
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "45";
  limit.fire("change");
  assert.match(toggle.textContent, /差分 1件/);
  assert.equal(get("#comparison-help").hidden, true);
  assert.match(list.children[0].children[1].textContent, /JobLv上限 50 → 45.*残り 45 → 40/);
  get("#comparison-end").fire("click");
  await settle();
  assert.equal(slots.readSlot(9999).record.build, build(2));
  assert.notEqual(storage.get(key), build(4));
});

test("構成比較は異職を除外し、無効な配分を拒否、再開時には最新の保存枠を取得", async () => {
  const { get, slots, record, list, toggle } = await openComparison(4, link(3));
  chooseSource(get, "a", "9999");
  slots.writeSlot(9999, { ...record, build: "3-A" });
  slots.writeSlot(7, { ...record, job: "crusader" });
  assert.equal(list.children[1].children[2].textContent, "−1");
  get("#comparison-end").fire("click");
  await get("#open-comparison").fire("click");
  assert.deepEqual(get("#source-a").children.at(-1).children.map(o => o.value), ["9999"]);
  assert.equal(get("#source-a").value, "start");
  assert.match(toggle.textContent, /差分なし/);
  chooseSource(get, "a", "9999");
  assert.match(get("#comparison-notice").textContent, /読み取れません/);
  assert.equal(list.children.length, 0);
  get("#comparison-end").fire("click");
  slots.writeSlot(9999, null);
  await get("#open-comparison").fire("click");
  assert.equal(get("#source-a").value, "start");
  assert.match(toggle.textContent, /差分なし/);
  assert.equal(location.hash, link(3));
  assert.equal(get("#undo").disabled, true);
});

test("構成比較は前提の自動取得と連鎖解除を含め、上位職の割り当ても計算する", async () => {
  const { created, toggle, list } = await openComparison(0);
  const press = name => created.find(e => e.attrs["aria-label"] === name).fire("click");
  press("マグナムブレイク Lv 2");
  assert.deepEqual(list.children.slice(1).map(row => row.children[0].textContent), ["バッシュ", "マグナムブレイク"]);
  const bash = created.find(e => e.dataset.change === "+5");
  bash.querySelector(".skill-zero").fire("click");
  assert.match(toggle.textContent, /差分なし/);
  for (const name of ["剣修練", "両手剣修練", "バッシュ", "マグナムブレイク", "プロボック"]) {
    press(name + " Lv 10");
  }
  assert.match(list.children.at(-1).children[1].textContent, /残り 69 → 68 pt.*下位職に使用 0 → 1 pt/);
  await settle();
});

test("構成比較で別枠を選んでもセーブ先は編集元のまま、実際のロードで比較を終了する", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  slots.writeSlot(2, { job: "knight", build: build(3), memo: "編集元" });
  const { get, field, dialog, dot } = await openComparison(5, "#slot=2");
  assert.match(get("#comparison-toggle").textContent, /差分なし/);
  chooseSource(get, "a", "9999");
  dot(4).fire("click");
  await settle();
  await get("#open-saves").fire("click");
  assert.equal(field("#save-slot").value, "2");
  assert.equal(field("#save-memo").value, "編集元");
  field("#mode-load").fire("click");
  await field("#load-slot").fire("click");
  await field("#confirm-action").fire("click");
  await settle();
  assert.equal(dialog.open, false);
  assert.equal(get("#comparison").hidden, true);
  assert.equal(storage.get(key), build(3));
});

const comparisonLink = level => "https://turgure.github.io/ro-skill-no-ki/pages/tree/knight.html" + link(level);

test("構成比較は保存枠同士を両方向で比較し、編集中の配分とは独立する", async () => {
  const slots = await load("storage/shared-slots.js?view=modules");
  await slots.ensureJobNames();
  slots.writeSlot(5, { job: "knight", build: build(1), memo: "A" });
  const { get, dot, list, toggle } = await openComparison(6, link(8));
  chooseSource(get, "a", "5");
  const before = new Map(storage);
  chooseSource(get, "b", "9999");
  assert.equal(toggle.textContent, "5番 → 9999番　差分 1件");
  assert.equal(list.children[1].children[1].textContent, "Lv 1 → 6");
  get("#comparison-swap").fire("click");
  assert.equal(list.children[1].children[2].textContent, "−5");
  assert.equal(get("#source-b").value, "5");
  assert.equal(location.hash, link(8));
  assert.deepEqual(storage, before);
  dot(4).fire("click");
  await settle();
  assert.equal(list.children[1].children[1].textContent, "Lv 6 → 1");
  assert.equal(storage.get(key), build(4));
  chooseSource(get, "b", "9999");
  assert.match(toggle.textContent, /差分なし/);
});

test("構成比較は共有用URL同士・保存枠・現在・編集開始時を切り替え、入替時にURLも移す", async () => {
  const { get, list, dot } = await openComparison(4, link(2));
  chooseSource(get, "a", "9999");
  const before = new Map(storage);
  const level = () => list.children[1].children[1].textContent;
  chooseSource(get, "b", "url", comparisonLink(7));
  assert.equal(level(), "Lv 4 → 7");
  chooseSource(get, "a", "url", comparisonLink(3).replace(".html", ""));
  assert.equal(level(), "Lv 3 → 7");
  assert.equal(get("#source-a").children[2].textContent, "共有用URL（3 pt）");
  get("#comparison-swap").fire("click");
  assert.equal(level(), "Lv 7 → 3");
  assert.equal(get("#source-a").children[2].textContent, "共有用URL（7 pt）");
  assert.equal(get("#url-a").value, comparisonLink(7));
  chooseSource(get, "b", "current");
  assert.equal(get("#link-b").hidden, true);
  assert.equal(level(), "Lv 7 → 2");
  assert.equal(location.hash, link(2));
  assert.deepEqual(storage, before);
  dot(9).fire("click");
  await settle();
  assert.equal(level(), "Lv 7 → 9");
  chooseSource(get, "a", "start");
  assert.equal(level(), "Lv 2 → 9");
  get("#reset").fire("click");
  assert.equal(level(), "Lv 2 → 0");
  get("#undo").fire("click");
  assert.equal(level(), "Lv 2 → 9");
  get("#comparison-end").fire("click");
  assert.equal(get("#url-a").value, "");
  assert.equal(get("#url-b").value, "");
  await settle();
});

test("構成比較は不正なURL・異職・旧形式・保存枠リンクを拒否し、差分と強調を消す", async () => {
  const { get, list, created } = await openComparison(4, link(2));
  chooseSource(get, "a", "9999");
  const good = comparisonLink(6);
  const before = new Map(storage);
  const requestsBefore = requests.length;
  for (const text of ["", "3-AAA", "https://example.org/pages/tree/knight.html#AAA",
      good.replace("knight", "crusader"), good.replace("turgure.github.io", "turgure.github.io@invalid.example"),
      good.split("#")[0], good.split("#")[0] + "#slot=1", good.split("#")[0] + "#A", "javascript:alert(1)"]) {
    chooseSource(get, "b", "url", text);
    assert.equal(list.children.length, 0);
    assert.equal(created.some(e => e.dataset.change), false);
    assert.match(get("#comparison-notice").textContent, /^B/);
  }
  chooseSource(get, "b", "url", good);
  assert.equal(get("#comparison-notice").hidden, true);
  assert.equal(list.children[1].children[2].textContent, "+2");
  assert.equal(location.hash, link(2));
  assert.deepEqual(storage, before);
  assert.equal(requests.length, requestsBefore);
});

test("構成比較の貼り付けは権限拒否時に手入力を案内し、遅い読み取りで入力や終了を覆さない", async t => {
  const { get, list } = await openComparison(4);
  chooseSource(get, "a", "9999");
  let read;
  mockClipboard(t, { readText: () => read() });
  chooseSource(get, "b", "url");
  const paste = () => get("#paste-b").fire("click");
  read = async () => { throw new Error("denied"); };
  await paste();
  assert.match(get("#comparison-notice").textContent, /直接貼り付け/);
  read = async () => comparisonLink(3);
  await paste();
  assert.equal(list.children[1].children[2].textContent, "−1");
  let release;
  read = () => new Promise(resolve => { release = resolve; });
  const pending = paste();
  get("#url-b").value = comparisonLink(8);
  get("#url-b").fire("input");
  release(comparisonLink(5));
  await pending;
  assert.equal(list.children[1].children[2].textContent, "+4");
  const closing = paste();
  get("#comparison-end").fire("click");
  release(comparisonLink(5));
  await closing;
  assert.equal(get("#url-b").value, "");
  assert.equal(get("#comparison").hidden, true);
});

test("丸のホバーで前提込みの必要pt、アイコンで連鎖解除を表示し、保存や履歴を変更しない", async t => {
  const { get, created } = await openPage("tree", link(2));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const magnum = created.find(e => e.attrs["aria-label"] === "マグナムブレイク Lv 1");
  const mouse = { pointerType: "mouse" };
  const list = get("#impact-list"), box = get("#impact");
  magnum.fire("pointerenter", mouse);
  t.mock.timers.tick(180);
  assert.equal(box.hidden, false);
  assert.equal(get("#impact-summary").children[1].textContent, "必要 6 pt");
  assert.equal(list.children[0].textContent, "ソードマン　残り 47 → 41 pt");
  assert.equal(list.children.length, 2);
  assert.equal(list.children[1].children[0].textContent, "前提スキル　ソードマン　1件");
  assert.deepEqual(list.children[1].children[1].children.map(e => e.textContent), ["バッシュ", "Lv 0 → 5", "+5"]);
  const card = created.find(e => e.dataset.impact === "+5");
  assert.equal(get("#undo").disabled, true);
  assert.equal(location.hash, link(2));
  assert.equal(storage.size, 0);
  magnum.fire("click");
  await settle();
  assert.equal(box.hidden, true);
  const saved = new Map(storage);
  const icon = card.querySelector(".skill-zero");
  icon.fire("pointerenter", mouse);
  t.mock.timers.tick(180);
  assert.equal(get("#impact-summary").children[1].textContent, "返却 6 pt");
  assert.equal(list.children[1].children[0].textContent, "連鎖解除　ソードマン　1件");
  assert.deepEqual(list.children[1].children[1].children.map(e => e.textContent), ["マグナムブレイク", "Lv 1 → 0", "−1"]);
  icon.fire("pointerleave", mouse);
  t.mock.timers.tick(400);
  assert.equal(box.hidden, true);
  assert.equal(card.dataset.impact, undefined);
  assert.deepEqual(storage, saved);
  get("#undo").fire("click");
  assert.equal(magnum.attrs["aria-pressed"], "false");
  await settle();
});

test("長押しは0.5秒で表示し指を離しても変更なし、移動・キャンセル・全体表示では発動しない", async t => {
  const { get, created, dot } = await openPage();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const card = created.find(e => e.id === "skill-0"), box = get("#impact");
  const point = { pointerType:"touch", pointerId:1, isPrimary:true, clientX:0, clientY:0,
    detail:1, target: { closest: () => dot(5) } };
  card.fire("pointerdown", point);
  t.mock.timers.tick(499);
  assert.equal(box.dataset.touch, undefined);
  t.mock.timers.tick(1);
  card.fire("pointerup", point);
  let stopped = false;
  card.fire("click", { ...point, stopImmediatePropagation() { stopped = true; } });
  assert.ok(stopped);
  assert.equal(box.dataset.touch, "true");
  assert.equal(box.hidden, false);
  assert.equal(card.dataset.impact, "+5");
  window.fire("scroll");
  assert.equal(box.hidden, false);
  get("#impact-close").fire("click");
  for (const event of ["pointermove", "pointercancel"]) {
    card.fire("pointerdown", point);
    card.fire(event, { ...point, clientX:10 });
    t.mock.timers.tick(600);
    assert.equal(box.hidden, true);
  }
  card.fire("pointerdown", point);
  get("#open-overview").fire("click");
  t.mock.timers.tick(550);
  assert.equal(box.hidden, true);
  assert.equal(storage.size, 0);
  assert.equal(get("#undo").disabled, true);
});

test("比較中の影響プレビューは選択した保存枠と差分を上書きせず、閉じると比較だけが残る", async t => {
  const { get, created, dot, list, toggle } = await openComparison(3, link(5));
  chooseSource(get, "a", "9999");
  const sword = created.find(e => e.id === "skill-0");
  const saved = new Map(storage);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  dot(4).fire("pointerenter", { pointerType: "mouse" });
  t.mock.timers.tick(180);
  assert.equal(sword.dataset.impact, "−1");
  assert.equal(sword.dataset.change, "+2");
  assert.equal(get("#comparison").hidden, false);
  dot(4).fire("pointerleave", { pointerType: "mouse" });
  t.mock.timers.tick(400);
  assert.equal(get("#impact").hidden, true);
  assert.equal(sword.dataset.impact, undefined);
  assert.equal(sword.dataset.change, "+2");
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 5");
  toggle.fire("click");
  toggle.fire("click");
  assert.equal(get("#source-a").value, "9999");
  assert.equal(get("#source-b").value, "current");
  assert.deepEqual(storage, saved);
  assert.equal(get("#undo").disabled, true);
  get("#comparison-end").fire("click");
  assert.equal(sword.dataset.change, undefined);
});

test("影響プレビューへゆっくり移動中に隣のLvを通過しても、到着後は元の内容を保持する", async t => {
  const { get, dot } = await openPage();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const box = get("#impact"), mouse = { pointerType: "mouse", clientX: 70, clientY: 60 };
  box.getBoundingClientRect = () => ({ left: 160, right: 460, top: 25, bottom: 175 });
  dot(2).fire("pointerenter", mouse);
  t.mock.timers.tick(200);
  dot(2).fire("pointerleave", mouse);
  dot(3).fire("pointerenter", mouse);
  const check = () => {
    assert.equal(box.hidden, false);
    assert.equal(get("#impact-summary").children[1].textContent, "必要 2 pt");
  };
  check();
  for (const clientX of [75, 83, 94, 105, 122, 146, 159]) {
    window.fire("pointermove", { ...mouse, clientX });
    t.mock.timers.tick(195);
    check();
  }
  dot(3).fire("pointerleave", { ...mouse, clientX: 159 });
  box.fire("pointerenter", mouse);
  t.mock.timers.tick(2000);
  check();
  box.fire("pointerleave", mouse);
  t.mock.timers.tick(550);
  assert.equal(box.hidden, true);
  assert.equal(storage.size, 0);
});

test("スキル説明と影響プレビューを横切るときは表示を保ち、別の丸で止まれば切り替える", async t => {
  const { get, dot, created } = await openPage();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const card = created.find(e => e.id === "skill-0");
  const name = card.querySelector(".skill-info"), inspector = get("#inspector"), impact = get("#impact");
  Object.assign(document.documentElement, { clientWidth: 1200, clientHeight: 750 });
  card.closest = () => null;
  card.getBoundingClientRect = () => ({ left: 50, right: 180, top: 50, bottom: 130 });
  Object.assign(inspector, { hidden: true, offsetWidth: 365, offsetHeight: 190 });
  inspector.getBoundingClientRect = () => ({ left: 185, right: 550, top: 50, bottom: 240 });
  const mouse = { pointerType: "mouse", clientX: 120, clientY: 80 };
  name.fire("pointerenter", mouse);
  t.mock.timers.tick(200);
  await settle();
  assert.equal(inspector.hidden, false);
  name.fire("pointerleave", mouse);
  dot(1).fire("pointerenter", mouse);
  t.mock.timers.tick(210);
  assert.equal(inspector.hidden, false);
  dot(1).fire("pointerleave", mouse);
  inspector.fire("pointerenter", mouse);
  t.mock.timers.tick(1200);
  assert.equal(inspector.hidden, false);
  inspector.fire("pointerleave", { ...mouse, clientX:185 });
  dot(5).fire("pointerenter", mouse);
  t.mock.timers.tick(550);
  assert.equal(inspector.hidden, true);
  assert.equal(impact.hidden, false);
  assert.equal(get("#impact-summary").children[1].textContent, "必要 5 pt");
  window.fire("keydown", { key:"Escape" });
  assert.equal(impact.hidden, true);
  assert.equal(get("#undo").disabled, true);
});

test("横に収まらない説明はカードの上下に置き、吹き出しの外に移動すると閉じる", async t => {
  const { get, created } = await openPage();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const card = created.find(e => e.id === "skill-0"), popup = get("#inspector");
  card.closest = () => null;
  Object.assign(document.documentElement, { clientWidth: 800, clientHeight: 680 });
  Object.assign(popup, { hidden: true, offsetWidth: 464, offsetHeight: 240 });
  const name = card.querySelector(".skill-info"), mouse = { pointerType: "mouse", clientX:385, clientY:165 };
  for (const top of [150, 400]) {
    card.getBoundingClientRect = () => ({ left: 350, right: 470, top, bottom: top + 60 });
    name.fire("pointerenter", mouse);
    t.mock.timers.tick(180);
    await settle();
    assert.equal(popup.hidden, false);
    const y = parseFloat(popup.style.top);
    assert.ok(y + 240 < top || y > top + 60);
    name.fire("pointerleave", mouse);
    t.mock.timers.tick(220);
    assert.equal(popup.hidden, false);
    t.mock.timers.tick(230);
    assert.equal(popup.hidden, true);
  }
});

test("同じLvや未習得アイコンでは変更プレビューを開かず、表示中の強調も消す", async t => {
  const { get, dot, created } = await openPage("tree", link(4));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hover = button => {
    button.fire("pointerenter", { pointerType: "mouse" });
    t.mock.timers.tick(500);
  };
  const box = get("#impact");
  hover(dot(5));
  assert.equal(box.hidden, false);
  hover(dot(4));
  assert.equal(box.hidden, true);
  assert.ok(!created.some(e => e.dataset.impact));
  const other = created.find(e => e.id === "skill-1");
  hover(other.querySelector(".skill-zero"));
  assert.equal(box.hidden, true);
  const card = created.find(e => e.id === "skill-0");
  card.fire("pointerdown", { pointerType: "touch", isPrimary: true, pointerId: 7, clientX: 5, clientY: 5,
    target: { closest: () => dot(4) } });
  t.mock.timers.tick(520);
  assert.equal(box.hidden, true);
  assert.equal(location.hash, link(4));
  assert.equal(storage.size, 0);
});

test("複数職の前提を職業ごとにまとめ、内訳の選択は比較を保って移動だけ行う", async t => {
  const { get, created } = await openComparison(0);
  const saved = new Map(storage);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const target = created.find(e => e.attrs["aria-label"] === "ドラゴニックオーラ Lv 10");
  target.fire("pointerenter", { pointerType: "mouse" });
  t.mock.timers.tick(200);
  const items = get("#impact-list").children;
  const groups = items.filter(e => e.events.has("toggle"));
  const rows = groups.flatMap(group => group.children.slice(1));
  assert.ok(groups.length > 1);
  assert.equal(groups[0].open, true);
  assert.equal(groups.at(-1).open, false);
  assert.equal(rows.length, 14);
  assert.ok(items.some(item => item.textContent === "前提スキル　14件"));
  assert.ok(!rows.some(row => row.children[0].textContent === "ドラゴニックオーラ"));
  const first = rows[0];
  const pip = created.find(e => e.attrs["aria-label"] === first.children[0].textContent + " Lv 1");
  const card = created.find(e => e.className === "skill" && e.querySelector(".pips").children.includes(pip));
  first.fire("click");
  assert.equal(card.scrolled.block, "center");
  assert.equal(get("#impact").hidden, true);
  assert.equal(get("#comparison").hidden, false);
  assert.equal(get("#comparison-body").hidden, true);
  assert.equal(get("#undo").disabled, true);
  assert.deepEqual(storage, saved);
});

test("残り4ptから前提3ptを引いた習得可能Lvを長押し・クリックで同じように案内する", async t => {
  const { get, created } = await openPage();
  const pip = label => created.find(e => e.attrs["aria-label"] === label);
  for (const label of ["サーヴァントウェポン Lv 5", "ツーハンドディフェンディング Lv 10", "チャージングピアース Lv 10",
    "サーヴァントウェポン：サイン Lv 5", "サーヴァントウェポン：クリーブ Lv 5", "ハックアンドスラッシャー Lv 10",
    "ドラゴニックブレス Lv 10", "サーヴァントウェポン：ファントム Lv 5"]) pip(label).fire("click");
  await settle();
  const saved = new Map(storage);
  const target = pip("ヴィゴール Lv 10");
  const card = created.find(e => e.className === "skill" && e.querySelector(".pips").children.includes(target));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  card.fire("pointerdown", { pointerType: "touch", isPrimary: true, pointerId: 1, clientX: 0, clientY: 0,
    target: { closest: () => target } });
  t.mock.timers.tick(500);
  const warning = get("#impact-list").children[0].textContent;
  assert.match(warning, /9 pt 足りません。.*Lv 1まで習得/);
  target.fire("click");
  assert.equal(get("#plan-error").textContent, warning);
  assert.deepEqual(storage, saved);
  pip("ヴィゴール Lv 1").fire("click");
  assert.equal(pip("ヴィゴール Lv 1").attrs["aria-pressed"], "true");
  target.fire("click");
  assert.match(get("#plan-error").textContent, /現在のLvから上げられません/);
  pip("ドラゴニックオーラ Lv 1").fire("click");
  assert.match(get("#plan-error").textContent, /Lv 1を習得できません/);
  await settle();
});

test("比較の選択肢は編集後も現在・編集開始時・共有用URL・同職の保存枠に限り、再表示で初期値に戻る", async () => {
  const { get, dot, list } = await openComparison(3, link(3));
  function checkSources() {
    for (const side of ["a", "b"]) {
      const values = get("#source-" + side).children.flatMap(item =>
        item.children.length ? item.children.map(option => option.value) : [item.value]);
      assert.deepEqual(values, ["current", "start", "url", "9999"]);
    }
  }
  dot(5).fire("click");
  await settle();
  get("#comparison-swap").fire("click");
  checkSources();
  assert.equal(list.children[1].children[1].textContent, "Lv 5 → 3");
  get("#comparison-end").fire("click");
  await get("#open-comparison").fire("click");
  checkSources();
  assert.equal(get("#source-a").value, "start");
  assert.equal(get("#source-b").value, "current");
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 5");
});

test("全体表示は比較中だけBのLv・残りとAからの増減を示し、編集中の配分を変更しない", async () => {
  const { get, dot, created } = await openComparison(0, link(3));
  chooseSource(get, "a", "9999");
  chooseSource(get, "b", "url", comparisonLink(7));
  const saved = new Map(storage);
  const show = () => get("#open-overview").fire("click");
  const close = () => get("#tree-overview").close();
  show();
  const node = created.find(e => e.className === "skill overview-node" && e.children[2].textContent === "剣修練");
  const balance = created.find(e => e.className === "balance overview-balance");
  assert.equal(node.dataset.delta, "+7");
  assert.equal(node.children[1].textContent, "7");
  assert.match(node.attrs["aria-label"], /Lv 0 → 7/);
  assert.equal(balance.textContent, "残り 42 pt");
  close();
  get("#comparison-swap").fire("click");
  show();
  assert.equal(node.dataset.delta, "−7");
  assert.equal(node.children[1].textContent, "0");
  node.fire("click");
  assert.equal(get("#comparison-body").hidden, true);
  assert.equal(dot(3).attrs["aria-pressed"], "true");
  chooseSource(get, "a", "url", "invalid");
  show();
  assert.equal(node.dataset.delta, undefined);
  assert.equal(node.children[1].textContent, "3");
  close();
  chooseSource(get, "a", "url", comparisonLink(1));
  show();
  assert.equal(node.dataset.delta, "−1");
  close();
  get("#comparison-end").fire("click");
  show();
  assert.equal(node.dataset.delta, undefined);
  assert.equal(node.children[1].textContent, "3");
  assert.equal(balance.textContent, "残り 46 pt");
  assert.deepEqual(storage, saved);
  assert.equal(location.hash, link(3));
});

test("全体表示はJobLvだけの差分でも上限と残りを示し、スキルに増減を表示しない", async () => {
  const { get, created } = await openComparison(3, link(3));
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  limit.value = "40";
  limit.fire("change");
  await settle();
  get("#open-overview").fire("click");
  const balance = created.find(e => e.className === "balance overview-balance");
  assert.equal(balance.textContent, "上限 50 → 40　残り 36 pt");
  assert.equal(created.some(e => e.dataset.delta), false);
  get("#tree-overview").close();
});

test("比較中の編集で別タブの変更を上書きせず、元の保存枠を維持する", async () => {
  const { get, dot, slots, field } = await openComparison(3, link(3));
  storage.set(key, build(8));
  dot(4).fire("click");
  await settle();
  assert.equal(storage.get(key), build(8));
  assert.equal(get("#draft-conflict").hidden, false);
  assert.equal(dot(4).attrs["aria-pressed"], "true");
  assert.equal(slots.readSlot(9999).record.build, build(3));
  await get("#open-saves").fire("click");
  assert.equal(field("#save-slot").value, "9999");
});

test("比較中にAの保存枠を上書きすると選択と折りたたみを保って差分が消え、次の編集は新しい内容と比較する", async () => {
  const { get, field, dialog, dot, created, slots, toggle, list } = await openComparison(3, link(3));
  chooseSource(get, "a", "9999");
  dot(6).fire("click");
  await settle();
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 6");
  toggle.fire("click");
  await get("#open-saves").fire("click");
  assert.equal(field("#save-slot").value, "9999");
  field("#write-slot").fire("click");
  await field("#confirm-action").fire("click");
  dialog.close();
  assert.equal(slots.readSlot(9999).record.build, build(6));
  assert.match(toggle.textContent, /9999番 → 現在.*差分なし/);
  assert.equal(get("#comparison-body").hidden, true);
  assert.equal(list.children.length, 0);
  assert.equal(get("#comparison-help").hidden, true);
  assert.equal(created.some(e => e.dataset.change), false);
  toggle.fire("click");
  dot(4).fire("click");
  assert.equal(list.children[1].children[1].textContent, "Lv 6 → 4");
  chooseSource(get, "a", "start");
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 4");
  await settle();
});

test("比較中のBを上書きするとURLとメモを保ち、全体表示も保存後の配分で開く", async () => {
  const { get, field, dialog, created, list } = await openComparison(3, link(8));
  chooseSource(get, "a", "url", comparisonLink(5));
  chooseSource(get, "b", "9999");
  assert.equal(list.children[1].children[1].textContent, "Lv 5 → 3");
  await get("#open-saves").fire("click");
  selectSlot(field, 9999);
  field("#save-memo").value = "更新後";
  field("#write-slot").fire("click");
  await field("#confirm-action").fire("click");
  dialog.close();
  assert.equal(get("#url-a").value, comparisonLink(5));
  assert.equal(get("#source-b").value, "9999");
  assert.match(get("#source-b").children.at(-1).children[0].textContent, /更新後/);
  assert.equal(list.children[1].children[1].textContent, "Lv 5 → 8");
  get("#open-overview").fire("click");
  const node = created.find(e => e.className === "skill overview-node" && e.children[2].textContent === "剣修練");
  assert.equal(node.dataset.delta, "+3");
  assert.equal(node.children[1].textContent, "8");
});

test("比較中に上書きを取り消した場合や書き込みに失敗した場合は保存枠の差分を維持する", async () => {
  const { get, field, slots, list } = await openComparison(4, link(7));
  chooseSource(get, "a", "9999");
  await get("#open-saves").fire("click");
  selectSlot(field, 9999);
  field("#write-slot").fire("click");
  field("#cancel-action").fire("click");
  assert.equal(list.children[1].children[1].textContent, "Lv 4 → 7");
  fault.full = true;
  field("#write-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.match(field("#save-status").textContent, /空き容量/);
  assert.equal(slots.readSlot(9999).record.build, build(4));
  assert.equal(list.children[1].children[1].textContent, "Lv 4 → 7");
});

test("保存枠同士の比較は別タブの上書きや復元に追従し、削除時には差分を消して再選択を促す", async () => {
  const { get, field, slots, record, created, list } = await openComparison(4, link(6));
  await get("#open-saves").fire("click");
  newSlot(field, 2);
  await field("#write-slot").fire("click");
  get("#saves-dialog").close();
  assert.equal(get("#source-a").children.at(-1).children[0].value, "2");
  chooseSource(get, "a", "2");
  chooseSource(get, "b", "9999");
  get("#open-overview").fire("click");
  const node = created.find(e => e.className === "skill overview-node" && e.children[2].textContent === "剣修練");
  assert.equal(node.dataset.delta, "−2");
  slots.writeSlot(9999, { ...record, build: build(8) });
  await window.fire("storage", { key: "ro-skill-planner.shared-slot.9999" });
  assert.equal(list.children[1].children[1].textContent, "Lv 6 → 8");
  assert.equal(node.dataset.delta, "+2");
  get("#tree-overview").close();
  slots.writeSlot(2, { ...record, build: build(1) });
  window.fire("saveschange");
  assert.equal(list.children[1].children[1].textContent, "Lv 1 → 8");
  await get("#open-saves").fire("click");
  field("#mode-manage").fire("click");
  selectSlot(field, 2);
  field("#delete-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.equal(list.children.length, 0);
  assert.equal(created.some(e => e.dataset.change), false);
  assert.match(get("#comparison-notice").textContent, /A.*2番.*選び直し/);
  get("#comparison-swap").fire("click");
  assert.match(get("#comparison-notice").textContent, /B.*2番.*選び直し/);
  chooseSource(get, "b", "current");
  assert.equal(list.children[1].children[1].textContent, "Lv 8 → 6");
});

for (const { slug } of JSON.parse(read("data/families.json"))) {
  test(slug + "で4種類の比較対象を全組み合わせで検証し、1番への上書き後も選択・差分が正しい", async () => {
    const family = await data.loadFamily(slug);
    const planner = createPlanner(family);
    const skill = family.skills.find(s => !s.free && !s.unavailable && s.max >= 4 && !s.prerequisites.length);
    const make = level => {
      const levels = planner.emptyPlan();
      levels[skill.id] = level;
      return planner.encodePlan(levels);
    };
    const slots = await load("storage/shared-slots.js?view=modules");
    await slots.ensureJobNames();
    slots.writeSlot(1, { job: slug, build: make(3), memo: "比較" });
    const url = "https://turgure.github.io/ro-skill-no-ki/pages/tree/" + slug + ".html#" + make(4).slice(2);
    const { get, created } = await openPage("tree", "#" + make(1).slice(2), slug);
    created.find(e => e.attrs["aria-label"] === skill.name + " Lv 2").fire("click");
    await settle();
    await get("#open-comparison").fire("click");
    const levels = { start: 1, current: 2, "1": 3, url: 4 };
    const card = created.find(e => e.id === "skill-" + skill.id);
    const list = get("#comparison-list");
    function check(a, b) {
      const from = levels[a], to = levels[b];
      assert.equal(get("#source-a").value, a);
      assert.equal(get("#source-b").value, b);
      assert.equal(get("#comparison-notice").hidden, true);
      if (from === to) {
        assert.equal(list.children.length, 0);
        assert.equal(card.dataset.change, undefined);
        assert.match(get("#comparison-toggle").textContent, /差分なし/);
      } else {
        assert.equal(list.children.length, 2);
        assert.equal(list.children[1].children[0].textContent, skill.name);
        assert.equal(list.children[1].children[1].textContent, "Lv " + from + " → " + to);
        assert.equal(card.dataset.change, (from < to ? "+" : "−") + Math.abs(to - from));
      }
    }
    function matrix() {
      for (const a of Object.keys(levels)) for (const b of Object.keys(levels)) {
        chooseSource(get, "a", a, a === "url" ? url : undefined);
        chooseSource(get, "b", b, b === "url" ? url : undefined);
        check(a, b);
      }
    }
    matrix();
    chooseSource(get, "a", "1");
    chooseSource(get, "b", "current");
    await get("#open-saves").fire("click");
    const field = id => get("#saves-dialog").querySelector(id);
    selectSlot(field, 1);
    field("#write-slot").fire("click");
    await field("#confirm-action").fire("click");
    assert.equal(slots.readSlot(1).record.build, make(2));
    get("#saves-dialog").close();
    levels["1"] = 2;
    check("1", "current");
    matrix();
  });
}

test("書き込み後の一覧取得失敗は保存成功と区別して通知し、再読み込みで同じ枠を再比較する", async t => {
  const { get, field, slots, list, toggle, created } = await openComparison(3, link(6));
  chooseSource(get, "a", "9999");
  await get("#open-saves").fire("click");
  selectSlot(field, 9999);
  field("#write-slot").fire("click");
  const fail = t.mock.method(localStorage, "key", () => { throw new Error("一時停止"); });
  await field("#confirm-action").fire("click");
  assert.equal(slots.readSlot(9999).record.build, build(6));
  assert.match(field("#save-status").textContent, /保存は完了.*再取得/);
  assert.equal(field("#retry-slots").hidden, false);
  assert.equal(list.children.length, 0);
  assert.equal(created.some(e => e.dataset.change), false);
  assert.match(get("#comparison-notice").textContent, /更新できません/);
  fail.mock.restore();
  await field("#retry-slots").fire("click");
  assert.equal(get("#comparison-notice").hidden, true);
  assert.match(toggle.textContent, /9999番 → 現在.*差分なし/);
});

test("別タブの保存枠が読めない間は古い差分を全体表示からも消し、URLや編集開始時の比較は続けられる", async t => {
  const { get, slots, record, created, list, toggle } = await openComparison(3, link(6));
  chooseSource(get, "a", "9999");
  get("#open-overview").fire("click");
  slots.writeSlot(9999, { ...record, build: build(6) });
  const fail = t.mock.method(localStorage, "key", () => { throw new Error("一時停止"); });
  await window.fire("storage", { key: "ro-skill-planner.shared-slot.9999" });
  assert.equal(get("#comparison-notice").hidden, false);
  assert.equal(list.children.length, 0);
  assert.equal(created.some(e => e.dataset.delta), false);
  get("#tree-overview").close();
  chooseSource(get, "a", "url", comparisonLink(4));
  assert.equal(list.children[1].children[1].textContent, "Lv 4 → 6");
  chooseSource(get, "a", "9999");
  assert.equal(list.children.length, 0);
  fail.mock.restore();
  window.fire("pageshow", { persisted: true });
  assert.match(toggle.textContent, /9999番 → 現在.*差分なし/);
  assert.equal(get("#comparison-notice").hidden, true);
});

test("貼り付け完了前に開いた全体表示も新しいURLのLvと増減に同期する", async t => {
  const { get, created, list } = await openComparison(3, link(3));
  chooseSource(get, "b", "url", comparisonLink(4));
  let release;
  mockClipboard(t, { readText: () => new Promise(resolve => { release = resolve; }) });
  const pending = get("#paste-b").fire("click");
  get("#open-overview").fire("click");
  const node = created.find(e => e.className === "skill overview-node" && e.children[2].textContent === "剣修練");
  assert.equal(node.dataset.delta, "+1");
  release(comparisonLink(8));
  await pending;
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 8");
  assert.equal(node.dataset.delta, "+5");
  assert.equal(node.children[1].textContent, "8");
});

test("JobLvだけの上書きとメモだけの編集、別職への置換と復帰に追従する", async () => {
  const { get, created, field, dialog, slots, record, list, toggle } = await openComparison(3, link(3));
  chooseSource(get, "a", "9999");
  const limit = created.find(e => e.attrs["aria-label"] === "ソードマンのJobLv上限");
  for (const value of ["40", "45", "50"]) {
    limit.value = value;
    limit.fire("change");
    await settle();
    assert.match(toggle.textContent, /差分 1件/);
    await get("#open-saves").fire("click");
    field("#write-slot").fire("click");
    await field("#confirm-action").fire("click");
    dialog.close();
    assert.match(toggle.textContent, /差分なし/);
  }
  await get("#open-saves").fire("click");
  field("#mode-manage").fire("click");
  field("#save-memo").value = "変更済";
  field("#save-memo").fire("input");
  await field("#edit-slot").fire("click");
  dialog.close();
  assert.equal(get("#source-a").children.at(-1).children[0].textContent, "9999番　変更済");
  slots.writeSlot(9999, { ...record, job: "crusader" });
  await window.fire("storage", { key: "ro-skill-planner.shared-slot.9999" });
  assert.match(get("#comparison-notice").textContent, /利用できません/);
  assert.equal(get("#source-a").children.find(o => o.value === "9999").disabled, true);
  slots.writeSlot(9999, { ...record, build: build(5) });
  window.fire("pageshow", { persisted: true });
  assert.equal(list.children[1].children[1].textContent, "Lv 5 → 3");
  storage.clear();
  await window.fire("storage", { key: null });
  assert.equal(list.children.length, 0);
});

test("同件数で番号が入れ替わっても古い枠を再選択せず、入替後もURLを維持する", async () => {
  const { get, slots, record, list } = await openComparison(3, link(4));
  chooseSource(get, "a", "9999");
  chooseSource(get, "b", "url", comparisonLink(8));
  slots.writeSlot(9999, null);
  slots.writeSlot(2, record);
  window.fire("saveschange");
  for (const side of ["a","b"]) {
    const options = get("#source-" + side).children;
    assert.equal(options.find(o => o.value === "9999").disabled, true);
    assert.deepEqual(options.find(o => o.label === "保存データ").children.map(o => o.value), ["2"]);
  }
  get("#comparison-swap").fire("click");
  assert.equal(get("#url-a").value, comparisonLink(8));
  assert.equal(list.children.length, 0);
  chooseSource(get, "b", "2");
  assert.equal(list.children[1].children[1].textContent, "Lv 8 → 3");
});

test("保存枠の取得中に比較を終了したら遅れた処理で再表示しない", async () => {
  const { get } = await openPage();
  const pending = get("#open-comparison").fire("click");
  get("#comparison-end").fire("click");
  await pending;
  assert.equal(get("#comparison").hidden, true);
  assert.equal(get("#source-a").children.length, 0);
});

test("100件の保存通知をまとめて1回の一覧取得で最後の変更まで反映する", async t => {
  const { get, slots, record, list } = await openComparison(3, link(6));
  chooseSource(get, "a", "9999");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reads = t.mock.method(localStorage, "getItem");
  for (let n = 1; n < 100; n++) {
    slots.writeSlot(n, record);
    window.fire("storage", { key: "ro-skill-planner.shared-slot." + n });
  }
  slots.writeSlot(9999, { ...record, build: build(9) });
  window.fire("storage", { key: "ro-skill-planner.shared-slot.9999" });
  t.mock.timers.tick(50);
  assert.equal(reads.mock.callCount(), 100);
  assert.equal(list.children[1].children[1].textContent, "Lv 9 → 6");
  slots.writeSlot(9999, record);
  window.fire("storage", { key: "ro-skill-planner.shared-slot.9999" });
  t.mock.timers.tick(50);
  assert.equal(list.children[1].children[1].textContent, "Lv 3 → 6");
});

test("トップは別タブの追加・削除に合わせて件数だけ更新し、空き枠は数えない", async () => {
  const { get, created } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  const prefix = "ro-skill-planner.shared-slot.";
  const button = get("#open-saves");
  const count = get("#slot-count");
  storage.set(prefix + "1", "null");
  storage.set(prefix + "10000", "invalid");
  slots.showHomeSlots();
  assert.equal(button.hidden, true);
  storage.set(prefix + "9999", "unreadable");
  await window.fire("storage", { key: prefix + "9999" });
  assert.equal(button.hidden, false);
  assert.equal(count.textContent, "（1件）");
  storage.clear();
  await window.fire("storage", { key: null });
  assert.equal(button.hidden, true);
  assert.equal(count.textContent, "");
  assert.equal(created.length, 0);
});

test("トップで保存件数を取得できなくてもダイアログの再読み込みに進める", async t => {
  const { get } = await openPage("home");
  const slots = await load("storage/shared-slots.js?view=modules");
  storage.set("ro-skill-planner.shared-slot.1", "unreadable");
  slots.showHomeSlots();
  assert.equal(get("#slot-count").textContent, "（1件）");
  const reader = t.mock.method(localStorage, "key", () => { throw new Error("unavailable"); });
  await window.fire("saveschange");
  assert.equal(get("#open-saves").hidden, false);
  assert.equal(get("#slot-count").textContent, "");
  reader.mock.restore();
  await window.fire("saveschange");
  assert.equal(get("#slot-count").textContent, "（1件）");
});

test("保存枠のページ送りは絞り込み・並び替え後の20件単位で、管理時の編集を保護する", async () => {
  const { slots, source, field, open } = await loadForEditing();
  for (let i = 1; i <= 40; i++) {
    slots.writeSlot(i * 10, { ...source, job: i % 2 ? "knight" : "priest", memo: "案" + i });
  }
  await open();
  field("#mode-load").fire("click");
  const numbers = () => field("#save-slot").children.map(o => o.value);
  const prev = field("#slot-prev"), next = field("#slot-next"), pager = field("#slot-pager");
  assert.equal(numbers().length, 20);
  assert.equal(numbers().at(-1), "190");
  assert.equal(prev.disabled, true);
  next.fire("click");
  assert.equal(field("#save-slot").value, "200");
  assert.equal(numbers().at(-1), "390");
  next.fire("click");
  assert.deepEqual(numbers(), ["400"]);
  assert.equal(next.disabled, true);
  field("#mode-manage").fire("click");
  assert.equal(field("#save-slot").value, "400");
  field("#save-memo").value = "編集中";
  field("#save-memo").fire("input");
  assert.equal(prev.disabled, true);
  field("#discard-memo").fire("click");
  prev.fire("click");
  assert.equal(numbers()[0], "200");
  field("#save-filter").value = "priest";
  field("#save-filter").fire("change");
  assert.equal(pager.hidden, true);
  assert.equal(numbers().length, 20);
  assert.equal(numbers()[0], "20");
  field("#save-filter").value = "";
  field("#save-filter").fire("change");
  next.fire("click");
  const query = field("#slot-search");
  query.value = "案40";
  query.fire("input");
  assert.deepEqual(numbers(), ["400"]);
  assert.equal(pager.hidden, true);
  query.value = "";
  query.fire("input");
  assert.equal(numbers()[0], "5");
  slots.writeSlot(400, {...source, updatedAt:"2026-12-20T00:00:00.000Z"});
  next.fire("click");
  field("#slot-sort").value = "newest";
  field("#slot-sort").fire("change");
  assert.equal(numbers()[0], "400");
  assert.equal(prev.disabled, true);
  field("#mode-save").fire("click");
  assert.equal(pager.hidden, true);
  assert.equal(field("#save-slot").value, "5");
});

test("保存枠のページ送りで最終ページの1件を削除すると前のページに戻る", async () => {
  const { slots, source, field, open } = await loadForEditing();
  for (let n = 6; n <= 45; n++) slots.writeSlot(n, source);
  await open();
  field("#mode-manage").fire("click");
  field("#slot-next").fire("click");
  field("#slot-next").fire("click");
  assert.equal(field("#save-slot").value, "45");
  field("#delete-slot").fire("click");
  await field("#confirm-action").fire("click");
  assert.equal(slots.readSlot(45).raw, null);
  assert.equal(field("#save-slot").value, "25");
  assert.equal(field("#slot-next").disabled, true);
  assert.equal(field("#slot-prev").disabled, false);
});
