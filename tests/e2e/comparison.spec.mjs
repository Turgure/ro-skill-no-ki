import { test, expect, tree, level, save, compare, source, summary, diff, overwrite, overview, sword, closeOverview, click, slot, treePath } from "./helpers.mjs";

test("@all 上書き直後に差分が消え再編集は保存後の配分と比較する", async ({ page }) => {
  await tree(page);
  await level(page, 3);
  await save(page);
  await compare(page);
  await source(page, "a", 1);
  await level(page, 6);
  await expect(diff(page)).toContainText("Lv 3 → 6");
  await overwrite(page);
  await expect(summary(page)).toContainText("1番 → 現在　差分なし");
  await expect(page.locator("#tree [data-change]")).toHaveCount(0);
  await overview(page);
  await expect(sword(page)).not.toHaveAttribute("data-delta");
  await closeOverview(page);
  await level(page, 4);
  await expect(diff(page)).toContainText("Lv 6 → 4");
});

import { seed, fromURL, shared, builds, saves, closeSaves, pip, more } from "./helpers.mjs";

test("@all 編集開始時と現在を初期表示し、閉じて再度開くと選択を初期化", async ({ page }) => {
  await tree(page, treePath + "#" + builds[3]);
  await level(page, 5);
  await compare(page);
  await expect(diff(page)).toContainText("Lv 3 → 5");
  await click(page, "comparison-swap");
  await expect(diff(page)).toContainText("Lv 5 → 3");
  await click(page, "comparison-end");
  await compare(page);
  await expect(page.locator("#source-a")).toHaveValue("start");
  await expect(page.locator("#source-b")).toHaveValue("current");
});

test("保存データ同士の入替と折りたたみで編集内容は変わらない", async ({ page }) => {
  await seed(page, [[1,2],[7,8]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 1);
  await source(page, "b", 7);
  await expect(diff(page)).toContainText("Lv 2 → 8");
  await click(page, "comparison-swap");
  await summary(page).click();
  await expect(summary(page)).toContainText("7番 → 1番");
  await summary(page).click();
  await expect(diff(page)).toContainText("Lv 8 → 2");
  await expect(page.locator("#undo")).toBeDisabled();
});

test("Bへの上書き時もAのURLと表示位置を維持", async ({ page }) => {
  await seed(page, [[1,2]]);
  await tree(page, treePath + "#" + builds[6]);
  await compare(page);
  await fromURL(page, "a", 4);
  await source(page, "b", 1);
  await overwrite(page);
  await expect(page.locator("#url-a")).toHaveValue(shared(4));
  await expect(diff(page)).toContainText("Lv 4 → 6");
});

test("JobLvの上限のみ上書き", async ({ page }) => {
  await seed(page, [[1,0]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 1);
  await page.getByLabel("ソードマンのJobLv上限").selectOption("40");
  await expect(diff(page)).toContainText("JobLv上限 50 → 40");
  await overwrite(page);
  await expect(summary(page)).toContainText("差分なし");
  await source(page, "a", "start");
  await expect(diff(page)).toContainText("JobLv上限 50 → 40");
});

test("メモの変更で再構築しても比較対象を維持", async ({ page }) => {
  await seed(page, [[2,2]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 2);
  await saves(page);
  await click(page, "mode-manage");
  await page.locator("#save-memo").fill("メモだけ更新");
  await click(page, "edit-slot");
  await expect(page.locator("#save-status")).toContainText("保存しました");
  await closeSaves(page);
  await expect(page.locator("#source-a option:checked")).toContainText("メモだけ更新");
  await expect(diff(page)).toContainText("Lv 2 → 0");
});

test("選択中の枠を削除した後に入れ替えて再選択できる", async ({ page }) => {
  await seed(page, [[1,3]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 1);
  await saves(page);
  await click(page, "mode-manage");
  await click(page, "delete-slot");
  await click(page, "confirm-action");
  await expect(page.locator("#save-status")).toContainText("削除しました");
  await closeSaves(page);
  await expect(page.locator("#source-a option:checked")).toBeDisabled();
  await expect(page.locator("#comparison-notice")).toContainText("利用できません");
  await click(page, "comparison-swap");
  await expect(page.locator("#source-b")).toHaveValue("1");
  await source(page, "b", "start");
  await expect(summary(page)).toContainText("差分なし");
});

test("新規追加で比較対象の一覧を更新し、同職だけを番号順に表示", async ({ page }) => {
  await seed(page, [[7,4],[6,4,"異職","crusader"]]);
  await tree(page);
  await compare(page);
  await save(page, 1);
  await expect(page.locator("#source-b optgroup option")).toHaveText([/1番/, /7番/]);
});

test("差分一覧から移動しても編集や保存はしない", async ({ page }) => {
  await tree(page);
  await compare(page);
  await fromURL(page, "a", 3);
  await diff(page).getByRole("button").click();
  await expect(summary(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#tree .skill[data-change] .skill-info")).toBeFocused();
  await expect(page.locator("#undo")).toBeDisabled();
});

test("ロードで比較を終了し編集開始時を更新", async ({ page }) => {
  await seed(page, [[2,3]]);
  await tree(page);
  await compare(page);
  await saves(page);
  await click(page, "mode-load");
  await click(page, "load-slot");
  await expect(page.locator("#comparison")).toBeHidden();
  await level(page, 5);
  await compare(page);
  await expect(diff(page)).toContainText("Lv 3 → 5");
});

test("保存後の取り消しとやり直しでも編集開始時は固定", async ({ page }) => {
  await tree(page, treePath + "#" + builds[2]);
  await level(page, 5);
  await compare(page);
  await save(page);
  await click(page, "undo");
  await expect(summary(page)).toContainText("差分なし");
  await click(page, "redo");
  await expect(diff(page)).toContainText("Lv 2 → 5");
  await expect(pip(page,5)).toHaveAttribute("aria-pressed","true");
});

test("リセット後に比較を継続して解除を表示", async ({ page }) => {
  await tree(page, treePath + "#" + builds[3]);
  await compare(page);
  await more(page, "reset");
  await expect(diff(page)).toContainText("解除 −3");
  await expect(page.locator("#comparison-help")).toBeVisible();
});
