import { test, expect, tree, treePath } from "./helpers.mjs";

const key = "ro-skill-planner.history.read";

async function visitAfterUpdate(page, path = "/") {
  await page.addInitScript(k => {
    if (localStorage.getItem(k) === null) localStorage.setItem(k, "v0.1");
  }, key);
  await page.goto(path);
}

test("@all 初回は通知せず、次の更新はトップで一度だけ表示し、履歴を見ずに再読み込みしても消える", async ({ page }) => {
  await page.goto("/");
  const badge = page.locator("#history-badge");
  const notice = page.locator("#release-notice");
  const release = await badge.getAttribute("data-release");
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k), key)).toBe(release);
  await expect(badge).toBeHidden();
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await expect(badge).toBeHidden();
  await expect(notice).toBeHidden();
  await page.evaluate(k => localStorage.setItem(k, "v0.1"), key);
  await page.reload();
  await expect(badge).toBeVisible();
  await expect(notice).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe(release);
  await page.reload();
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await expect(notice).toBeHidden();
  await expect(badge).toBeHidden();
});

test("@all 履歴を開くと未読が消え、戻る・リロードでも維持される", async ({ page }) => {
  await visitAfterUpdate(page, treePath);
  const badge = page.locator("#history-badge");
  await expect(badge).toBeVisible();
  const release = await badge.getAttribute("data-release");
  await badge.click();
  await expect(page.locator("#history-title")).toBeVisible();
  await expect(badge).toBeHidden();
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k), key)).toBe(release);
  await page.goBack();
  await expect(badge).toBeHidden();
  await page.reload();
  await expect(badge).toBeHidden();
  await page.evaluate(k => localStorage.setItem(k, "v0.1"), key);
  await tree(page);
  await expect(badge).toBeVisible();
});

test("既読を別タブに反映し古い履歴では新しい既読を上書きしない", async ({ page, context }) => {
  await visitAfterUpdate(page, treePath);
  const badge = page.locator("#history-badge");
  await expect(badge).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator("#release-notice")).toBeVisible();
  await expect(badge).toBeHidden();
  await other.evaluate(k => localStorage.setItem(k, "v999.0"), key);
  await other.reload();
  expect(await other.evaluate(k => localStorage.getItem(k), key)).toBe("v999.0");
  await other.close();
});

test("既読の保存領域が無効でも更新履歴に移動できる", async ({ page }) => {
  await page.addInitScript(k => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (name === k) throw new Error("blocked");
      return get.call(this, name);
    };
  }, key);
  await page.goto("/");
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await expect(page.locator("#history-badge")).toBeHidden();
  await page.getByRole("link", { name: "更新履歴" }).click();
  await expect(page.locator("#history-title")).toBeVisible();
});

test("@all 保存機能の読み込みが中断しても履歴を確認でき、戻ると既読になる", async ({ page }) => {
  await visitAfterUpdate(page);
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await page.route("**/assets/js/sharing/build-codec.js*", route => route.abort());
  await page.locator("#history-badge").click();
  await expect(page.locator("#storage-unavailable")).toBeVisible();
  await expect(page.locator("#history-title")).toBeVisible();
  await page.unroute("**/assets/js/sharing/build-codec.js*");
  await page.goBack();
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await expect(page.locator("#history-badge")).toBeHidden();
  await expect(page.locator("#storage-unavailable")).toBeHidden();
});

test("@all トップの新着から履歴を開くと既読になり職業選択を妨げない", async ({ page }) => {
  await visitAfterUpdate(page);
  const notice = page.locator("#release-notice");
  await expect(notice).toBeInViewport();
  await expect(notice).toContainText(await page.locator("#history-badge").getAttribute("data-release"));
  expect(await notice.evaluate(n => n.getBoundingClientRect().bottom <=
    document.querySelector("#job-selection").getBoundingClientRect().top &&
    document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator("a.career").first().click();
  await expect(page.locator(".site-layout")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#history-badge")).toBeHidden();
  await page.goBack();
  await expect(notice).toBeHidden();
  await page.evaluate(k => localStorage.setItem(k, "v0.1"), key);
  await page.reload();
  await notice.click();
  await expect(page.locator("#history-title")).toBeVisible();
  await expect(page.locator("#menu-backup")).toBeEnabled();
  await page.goBack();
  await expect(notice).toBeHidden();
  await expect(page.locator("#history-badge")).toBeHidden();
});

if ((process.env.PW_SITE_DIR || "out") === "out") {
  test("@all 管理から未読に戻すと別タブにも反映し、セーブは維持する", async ({ page, context }) => {
    await page.goto("/pages/history.html");
    await expect(page.locator("#menu-backup")).toBeEnabled();
    const slot = "ro-skill-planner.shared-slot.3";
    await page.evaluate(k => localStorage.setItem(k, "keep"), slot);
    await page.goto("/");
    const notice = page.locator("#release-notice");
    await expect(page.locator("#menu-backup")).toBeEnabled();
    await expect(notice).toBeHidden();
    const other = await context.newPage();
    await other.goto("/pages/admin.html");
    await other.locator("#reset-history").click();
    await expect(other.locator("#reset-result")).toContainText("未読に戻しました");
    await expect(other.locator("#history-badge")).toBeVisible();
    await expect(notice).toBeVisible();
    expect(await other.evaluate(k => localStorage.getItem(k), slot)).toBe("keep");
    await other.getByRole("link", { name: "トップで確認する" }).click();
    await expect(other.locator("#release-notice")).toBeVisible();
    await other.reload();
    await expect(other.locator("#menu-backup")).toBeEnabled();
    await expect(other.locator("#release-notice")).toBeHidden();
    await other.close();
  });
}
