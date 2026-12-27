import { test, expect, tree, treePath, builds, shared, save, pip, more, click } from "./helpers.mjs";

// The browser never contacts X or displays the operating system's share sheet.
test("@all 共有先を選ぶ直前に配分を取得し、メモや非公開URLを渡さない", async ({ page, context }) => {
  await page.addInitScript(() => {
    window.posts = [];
    window.open = (...args) => window.posts.push(args);
    Object.defineProperties(navigator, {
      share: { value: async data => window.posts.push(data) },
      canShare: { value: () => true },
      clipboard: { value: { writeText: async url => { window.copied = url; } } },
    });
  });
  await tree(page);
  await pip(page, 2).click();
  await save(page, 3, "非公開メモ");
  await pip(page, 4).click();
  await click(page, "more-toggle");
  const panel = page.locator("#more-panel");
  await expect(panel.locator("#share-toggle, #share-note")).toHaveCount(0);
  const copy = panel.getByRole("button", { name: "URLをコピー", exact: true });
  const share = panel.getByRole("button", { name: "共有", exact: true });
  await expect(copy).toBeVisible();
  await expect(share).toBeVisible();
  await copy.click();
  await expect(panel).toBeHidden();
  expect(await page.evaluate(() => window.copied)).toBe(page.url() + "#" + builds[4]);
  expect(await page.evaluate(() => window.posts)).toEqual([]);
  await click(page, "more-toggle");
  await expect(page.locator("#share-x")).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click(page, "share-native");
  await expect(panel).toBeHidden();
  await page.locator("#attach-overview").uncheck();
  await click(page, "image-send");
  await expect(page.locator("#image-dialog")).toBeHidden();
  await pip(page, 5).click();
  await click(page, "more-toggle");
  await share.click();
  await expect(panel).toBeHidden();
  await expect(page.locator("#attach-overview")).toBeChecked();
  await page.locator("#attach-overview").uncheck();
  await click(page, "image-send");
  await expect(page.locator("#image-dialog")).toBeHidden();
  const posts = await page.evaluate(() => window.posts);
  const text = "すきるの樹でスキル構成を作成しました。\n\n#RO #すきるの樹 #ドラゴンナイト";
  expect(posts).toEqual([{ text, url: shared(4) }, { text, url: shared(5) }]);
  const other = await context.newPage();
  await tree(other, treePath + new URL(posts[1].url).hash);
  await expect(pip(other, 5)).toHaveAttribute("aria-pressed", "true");
});

test("@all 端末の共有がないブラウザではURLコピーだけを表示する", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperties(navigator, {
    share: { value: undefined },
    clipboard: { value: { writeText: async url => { window.copied = url; } } },
  }));
  await tree(page);
  await click(page, "more-toggle");
  await expect(page.locator("#share-native")).toBeHidden();
  await expect(page.locator("#url-copy")).toBeEnabled();
  await expect(page.locator("#share-x")).toHaveCount(0);
  await expect(page.locator("#share-note")).toHaveCount(0);
  await expect(page.locator("#share-toggle")).toHaveCount(0);
  await click(page, "url-copy");
  expect((await page.evaluate(() => window.copied)).split("#")[0]).toBe(page.url());
  await expect(page.locator("#more-panel")).toBeHidden();
});

test("@mobile 共有メニューを閉じても背面のスキル説明が比較操作を遮らない", async ({ page }) => {
  await tree(page);
  await pip(page, 3).click();
  await more(page, "open-comparison");
  // Closing the menu can dispatch a synthetic mouse enter on the card below it.
  await page.locator(".skill-info").first().dispatchEvent("pointerenter", { pointerType: "mouse" });
  await page.waitForTimeout(350);
  await expect(page.locator("#inspector")).toBeHidden();
  await click(page, "comparison-swap");
  await expect(page.locator("#source-a")).toHaveValue("current");
});
