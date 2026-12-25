import { test, expect, tree, level, pip, click, saves, seed, slot, builds, compare, source, diff, summary, treePath, overwrite, sword, overview } from "./helpers.mjs";

async function pair(page) {
  await seed(page, [[1,3]]);
  await tree(page);
  const second = await page.context().newPage();
  await tree(second, treePath + "#" + builds[6]);
  await compare(page);
  await source(page, "a", 1);
  return second;
}

test("別タブの上書きを比較と開いている全体表示に反映", async ({ page }) => {
  const other = await pair(page);
  await overview(page);
  await expect(sword(page)).toHaveAttribute("data-delta","−3");
  await overwrite(other);
  await expect(sword(page)).toHaveAttribute("data-delta","−6");
  await expect(diff(page)).toContainText("Lv 6 → 0");
});

test("別タブの削除で差分と選択中の枠を無効化", async ({ page }) => {
  const other = await pair(page);
  await saves(other);
  await click(other, "mode-manage");
  await click(other, "delete-slot");
  await click(other, "confirm-action");
  await expect(page.locator("#comparison-notice")).toContainText("1番は利用できません");
  await expect(diff(page).locator("button")).toHaveCount(0);
});

test("上書きの確認中に他タブが変更した枠を保護", async ({ page }) => {
  const other = await pair(page);
  await saves(page);
  await page.locator("#save-slot").selectOption("1");
  await click(page, "write-slot");
  await overwrite(other);
  await click(page, "confirm-action");
  await expect(page.locator("#save-status")).toContainText("別のタブ");
  expect((await slot(page)).build).toBe("3-" + builds[6]);
});

test("別タブでの読み直し失敗中は古い差分を消し、次の取得で復帰", async ({ page }) => {
  const other = await pair(page);
  await page.evaluate(() => {
    const original = Storage.prototype.key;
    Storage.prototype.key = function () {
      Storage.prototype.key = original;
      throw new DOMException("unavailable", "SecurityError");
    };
  });
  await overwrite(other);
  await expect(page.locator("#comparison-notice")).toContainText("更新できません");
  await expect(diff(page).locator("button")).toHaveCount(0);
  await saves(page);
  await expect(diff(page)).toContainText("Lv 6 → 0");
  await expect(page.locator("#comparison-notice")).toBeHidden();
});

test("自動保存の競合を通知して他タブの構成を読み込む", async ({ page }) => {
  const other = await pair(page);
  await level(other, 7);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("dragonknight-planner.v1"))).toBe("3-" + builds[7]);
  await level(page, 2);
  await expect(page.locator("#draft-conflict")).toBeVisible();
  await click(page, "draft-use-other");
  await expect(pip(page, 7)).toHaveAttribute("aria-pressed","true");
  await expect(summary(page)).toBeHidden();
});
