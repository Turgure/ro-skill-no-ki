import { test, expect, builds, shared, pip, level, save, slot, seed, more, tree } from "./helpers.mjs";

const base = "https://rotool.gungho.jp/character_skill_tree/";
const url = base + "KNIGHT?SM_SWORD=4&reincarnation=true";

async function home(page) {
  await page.goto("/");
  return openImport(page);
}

async function openImport(page) {
  if (await page.locator("#chooser").count()) {
    const trigger = page.getByRole("button", { name: "公式URLから読み込む", exact: true });
    await expect(trigger).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#more-panel #menu-official")).toHaveCount(0);
    await trigger.click();
  } else {
    await more(page, "menu-official");
  }
  await expect(page.locator("#more-panel")).toBeHidden();
  await expect(page.locator("#official-import")).toBeVisible();
  await expect(page.locator("#official-url")).toBeFocused();
  await expect(page.locator("#official-note")).toHaveText("JobLv上限は初期値を使用します。転生設定は引き継ぎません。");
  await expect(page.locator("#official-status")).toBeEmpty();
  return {
    input: page.locator("#official-url"),
    result: page.locator("#official-status"),
    open: page.locator("#official-import button[type=submit]"),
  };
}

test("@all 公式URLで新しいツリーを開き、既存枠を残して編集・セーブできる", async ({ page }) => {
  await seed(page, [[1, 2, "以前の構成"]]);
  const { input, result, open } = await home(page);
  await input.fill(url);
  await expect(result).toHaveText(/^ドラゴンナイト（1スキル）\nJobLv上限　50 \/ 70 \/ 70 \/ 65$/);
  await expect(result).toHaveCSS("white-space", "pre-line");
  await expect(page.locator("#official-note")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await open.click();
  await expect(page).toHaveURL(/\/pages\/tree\/knight\.html#AAGg$/);
  await expect(pip(page, 4)).toHaveAttribute("aria-pressed", "true");
  await level(page, 5);
  await save(page, 2);
  expect(await slot(page, 1)).toMatchObject({ build: "3-" + builds[2], memo: "以前の構成" });
  expect(await slot(page, 2)).toMatchObject({ build: "3-" + builds[5], job: "knight" });
});

test("不正な貼り替えは前の変換結果を破棄し、編集中の構成と保存データを保持", async ({ page }) => {
  await seed(page, [[1, 2]]);
  const { input, result, open } = await home(page);
  await page.evaluate(() => localStorage.setItem("dragonknight-planner.v1", "3-AAGI"));
  await input.fill(url);
  await expect(open).toBeEnabled();
  await input.fill(base + "KNIGHT?SM_MAGNUM=3");
  await expect(open).toBeDisabled();
  await expect(result).toContainText("必要");
  await input.fill("https://example.com/?SM_SWORD=2");
  await expect(result).toContainText("RO公式");
  await expect(open).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem("dragonknight-planner.v1"))).toBe("3-AAGI");
  expect(await slot(page, 1)).toMatchObject({ build: "3-" + builds[2] });
});

test("貼り替え前の応答が遅れても最後の職業だけを開く", async ({ page }) => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  await page.route("**/data/jobs/knight.json", async route => {
    await pending;
    await route.fallback();
  });
  const { input, result, open } = await home(page);
  const started = page.waitForRequest("**/data/jobs/knight.json");
  await input.fill(url);
  await started;
  await input.fill(base + "DRUID?DR_WERERAPTOR=1&reincarnation=false");
  await expect(result).toContainText("アリテア");
  const received = page.waitForResponse("**/data/jobs/knight.json");
  finish();
  await received;
  await expect(result).toContainText("アリテア");
  await open.click();
  await expect(pip(page, 1, "シェイプシフト：ウェアラプター")).toHaveAttribute("aria-pressed", "true");
});

test("公式で初期有効な生命倫理の指定がなくても安息を再現できる", async ({ page }) => {
  const { input, result, open } = await home(page);
  await input.fill(base + "ALCHEMIST?AM_REST=1&reincarnation=false");
  await expect(result).toContainText("バイオロ（1スキル）");
  await open.click();
  await expect(pip(page, 1, "安息")).toHaveAttribute("aria-pressed", "true");
});

test("@all 編集中のツリーでプレビューを閉じても構成を保持し、確定時だけ読み込む", async ({ page }) => {
  await tree(page);
  await level(page, 2);
  const { input, result, open } = await openImport(page);
  await input.fill(url);
  await expect(result).toContainText("ドラゴンナイト");
  await expect(pip(page, 2)).toHaveAttribute("aria-pressed", "true");
  await page.locator("#official-close").click();
  await expect(page.locator("#official-import")).toBeHidden();
  await expect(pip(page, 2)).toHaveAttribute("aria-pressed", "true");
  await openImport(page);
  await expect(input).toHaveValue("");
  await expect(open).toBeDisabled();
  await input.fill(url);
  await open.click();
  await expect(page.locator("#official-import")).toBeHidden();
  await expect(pip(page, 4)).toHaveAttribute("aria-pressed", "true");
  await page.locator("#undo").click();
  await expect(pip(page, 2)).toHaveAttribute("aria-pressed", "true");
});

test("@all 新着案内を表示したトップから公式URLを開き、同じ構成をコピー・共有できる", async ({ page }) => {
  await page.addInitScript(() => {
    const key = "ro-skill-planner.history.read";
    if (!localStorage.getItem(key)) localStorage.setItem(key, "v0.1");
    Object.defineProperties(navigator, {
      share: { value: async data => { window.post = data; } },
      canShare: { value: () => true },
      clipboard: { value: { writeText: async value => { window.copied = value; } } },
    });
  });
  await page.goto("/");
  await expect(page.locator("#release-notice")).toBeVisible();
  const { input, open } = await openImport(page);
  await input.fill(url);
  await open.click();
  await expect(pip(page, 4)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#history-badge")).toBeHidden();
  await more(page, "url-copy");
  expect(await page.evaluate(() => window.copied)).toBe(page.url());
  await more(page, "share-native");
  await expect(page.locator("#attach-overview")).toBeChecked();
  await page.locator("#image-send").click();
  await expect(page.locator("#image-dialog")).toBeHidden();
  expect(await page.evaluate(() => window.post.url)).toBe(shared(4));
  await openImport(page);
  await page.locator("#official-close").click();
  await expect(pip(page, 4)).toHaveAttribute("aria-pressed", "true");
});

test("@all 狭いトップでも保存した構成と公式URLを直接開ける", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await seed(page, [[1, 2, "残す構成"]]);
  await page.goto("/");
  const saved = page.locator("#open-saves");
  const trigger = page.locator("#menu-official");
  await expect(saved).toHaveText("保存した構成（1件）");
  await expect(saved).toBeInViewport({ ratio: 0.99 });
  await expect(trigger).toBeInViewport({ ratio: 0.99 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await openImport(page);
  await page.locator("#official-close").click();
  await expect(page.locator("#official-import")).toBeHidden();
  await saved.click();
  await expect(page.locator("#saves-dialog")).toBeVisible();
  expect(await slot(page, 1)).toMatchObject({ memo: "残す構成" });
});
