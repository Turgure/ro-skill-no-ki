import { test, expect, tree, level, compare, overview, closeOverview, sword, fromURL, click, summary, pip, source, treePath } from "./helpers.mjs";

test("@all 入れ替えると比較Bの色・増減・残りポイントが変わる", async ({ page }) => {
  await tree(page);
  await compare(page);
  await fromURL(page, "a", 2);
  await fromURL(page, "b", 7);
  await overview(page);
  await expect(sword(page)).toHaveAttribute("data-delta","+5");
  const color = () => sword(page).evaluate(e=>getComputedStyle(e).borderColor);
  const gain = await color();
  await expect(page.locator(".overview-balance").first()).toHaveText("残り 42 pt");
  await closeOverview(page);
  await click(page, "comparison-swap");
  await overview(page);
  await expect(sword(page)).toHaveAttribute("data-delta","−5");
  await expect(page.locator(".overview-balance").first()).toHaveText("残り 47 pt");
  expect(await color()).not.toEqual(gain);
});

test("接続線は編集内容と独立してBの前提習得状態を反映", async ({ page }) => {
  await tree(page);
  await compare(page);
  await overview(page);
  const canvas = page.locator("#overview-map .job canvas").first();
  const pixels = () => canvas.evaluate(e => e.toDataURL());
  const empty = await pixels();
  await closeOverview(page);
  await source(page, "b", "url");
  await page.locator("#url-b").fill("https://turgure.github.io/ro-skill-no-ki/pages/tree/knight.html#AAJqUQ");
  await overview(page);
  await expect(page.locator('#overview-map [aria-label^="バッシュ Lv 0 → 5"]')).toHaveCount(1);
  expect((await pixels()) !== empty).toBeTruthy();
  await closeOverview(page);
  await expect(pip(page, 5, "バッシュ")).toHaveAttribute("aria-pressed","false");
});

test("全体表示から編集位置にジャンプし比較を折りたたむ", async ({ page }) => {
  await tree(page);
  await compare(page);
  await fromURL(page, "a", 3);
  await overview(page);
  await sword(page).click();
  await expect(summary(page)).toHaveAttribute("aria-expanded","false");
  await expect(page.locator("#tree [data-change] .skill-info")).toBeFocused();
});

test("比較終了後は現在の構成を表示", async ({ page }) => {
  await tree(page);
  await level(page,4);
  await compare(page);
  await fromURL(page, "b", 8);
  await click(page, "comparison-end");
  await overview(page);
  await expect(sword(page)).not.toHaveAttribute("data-delta");
  await expect(sword(page)).toHaveAccessibleName("剣修練 Lv 4 に移動");
});

test("JobLvだけの増減を全体表示で区別", async ({ page }) => {
  await tree(page);
  await page.getByLabel("ソードマンのJobLv上限").selectOption("40");
  await compare(page);
  await overview(page);
  await expect(page.locator(".overview-balance").first()).toContainText("上限 50 → 40");
  await expect(page.locator("#overview-map [data-delta]")).toHaveCount(0);
});
