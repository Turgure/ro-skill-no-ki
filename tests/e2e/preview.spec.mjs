import { test, expect, tree, level, pip, compare, click, summary, fromURL } from "./helpers.mjs";

test.beforeEach(async ({ page }) => { await tree(page); });
test("前提ポイントをプレビューしても配分を変えない", async ({ page }) => {
  await pip(page,1,"マグナムブレイク").hover();
  await expect(page.locator("#impact-summary")).toContainText("必要 6 pt");
  await expect(page.locator("#impact-list")).toContainText("バッシュ");
  await expect(pip(page,5,"バッシュ")).toHaveAttribute("aria-pressed","false");
  await expect(page.locator("#undo")).toBeDisabled();
});

test("アイコンのプレビューは返却ポイントと連鎖解除を表示", async ({ page }) => {
  await level(page, 1, "マグナムブレイク");
  await page.getByLabel("バッシュをLv0に戻す", { exact: true }).hover();
  await expect(page.locator("#impact-summary")).toContainText("返却 6 pt");
  await expect(page.locator("#impact-list")).toContainText("連鎖解除");
});

test("現在のLvにカーソルを戻したらプレビューを消す", async ({ page }) => {
  await level(page, 3);
  await pip(page,4).hover();
  await expect(page.locator("#impact")).toBeVisible();
  await pip(page,3).hover();
  await expect(page.locator("#impact")).toBeHidden();
});

test("前提スキルへの移動で比較を保ちプレビューだけを閉じる", async ({ page }) => {
  await compare(page);
  await fromURL(page, "a", 3);
  await pip(page,1,"マグナムブレイク").hover();
  await page.locator("#impact-list .impact-row").filter({hasText:"バッシュ"}).click();
  await expect(page.locator("#impact")).toBeHidden();
  await expect(summary(page)).toContainText("差分 1件");
  await expect(page.locator("#undo")).toBeDisabled();
});

// OSの長押しメニューを避け、プレビューが開くまでタッチの押下状態を維持する。
test("@mobile 長押し後のクリックを消費し、次のタップは通す", async ({ page }) => {
  const target = pip(page,3);
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true };
  await target.dispatchEvent("pointerdown", touch);
  await expect(page.locator("#impact")).toBeVisible();
  await target.dispatchEvent("pointerup", touch);
  await target.dispatchEvent("click", { detail: 1, bubbles: true });
  await expect(target).toHaveAttribute("aria-pressed", "false");
  await click(page, "impact-close");
  await target.tap();
  await expect(target).toHaveAttribute("aria-pressed", "true");
});

test("@mobile 指を動かしてから離した操作を編集扱いにしない", async ({ page }) => {
  const target = pip(page,3);
  const touch = { pointerType:"touch", pointerId:1, isPrimary:true, bubbles:true, clientX:30, clientY:30 };
  await target.dispatchEvent("pointerdown", touch);
  await target.dispatchEvent("pointermove", { ...touch, clientY:45 });
  await target.dispatchEvent("pointerup", touch);
  await target.dispatchEvent("click", { detail:1, bubbles:true });
  await expect(target).toHaveAttribute("aria-pressed","false");
  await expect(page.locator("#undo")).toBeDisabled();
  await expect(page.locator("#impact")).toBeHidden();
});
