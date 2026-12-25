import { test, expect, tree, compare, fromURL, shared, builds, diff, overview, sword, click, more, pip } from "./helpers.mjs";

test("共有用URLをコピーし別タブで同じ配分を復元", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  await tree(page);
  await pip(page, 4).click();
  await more(page, "url-copy");
  await expect(page.locator("#share-status")).toContainText("コピーしました");
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toBe(page.url() + "#" + builds[4]);
  const other = await context.newPage();
  await other.addInitScript(() => localStorage.clear());
  await tree(other, url);
  await expect(pip(other,4)).toHaveAttribute("aria-pressed","true");
});

test("@all 不正URL・異職のURLでは古い表示を消す", async ({ page }) => {
  await tree(page);
  await compare(page);
  await fromURL(page, "b", 4);
  await expect(diff(page)).toContainText("Lv 0 → 4");
  for (const text of ["https://example.org/#AAA",shared(3).replace("knight","wizard")]) {
    await page.locator("#url-b").fill(text);
    await expect(diff(page).locator("button")).toHaveCount(0);
    await expect(page.locator("#comparison-notice")).toBeVisible();
  }
});

test("読み取り権限がないときは手入力で復帰", async ({ page }) => {
  await tree(page);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: {
    readText: async () => { throw new DOMException("NotAllowed"); },
  } }));
  await compare(page);
  await fromURL(page,"b",3);
  await click(page,"paste-b");
  await expect(page.locator("#comparison-notice")).toContainText("直接貼り付け");
  await page.locator("#url-b").fill(shared(5));
  await expect(diff(page)).toContainText("Lv 0 → 5");
});

test("遅い貼り付けの完了で表示中の全体表示と差分が同期", async ({ page }) => {
  await tree(page);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: {
    readText: () => new Promise(resolve => { window.completeRead = resolve; }),
  } }));
  await compare(page);
  await fromURL(page,"b",4);
  await click(page,"paste-b");
  await overview(page);
  await expect(sword(page)).toHaveAttribute("data-delta","+4");
  await page.evaluate(url => window.completeRead(url), shared(8));
  await expect(sword(page)).toHaveAttribute("data-delta","+8");
  await expect(diff(page)).toContainText("Lv 0 → 8");
});
