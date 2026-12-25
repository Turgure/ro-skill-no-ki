import { test, expect, tree, click, level, saves, compare, fromURL, overview, closeOverview, summary, pip } from "./helpers.mjs";

test.beforeEach(async ({ page }) => { await tree(page); });
test("@all 比較パネルの幅と閉じるボタンが画面内に収まる", async ({ page }) => {
  await compare(page);
  await fromURL(page, "a", 5);
  await fromURL(page, "b", 2);
  await expect(page.locator("#comparison-end")).toBeInViewport({ ratio:0.99 });
  expect(await page.locator("#comparison-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(summary(page)).toBeInViewport();
});

test("@all 全体表示で最下段のスキルまでスクロール不要", async ({ page }) => {
  await overview(page);
  await expect(page.locator(".overview-node").first()).toBeInViewport({ ratio:0.99 });
  await expect(page.locator(".overview-node").last()).toBeInViewport({ ratio:0.99 });
  expect(await page.locator("#tree-overview").evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test("@all セーブ・ロード・管理の切り替えで上端が動かない", async ({ page }) => {
  await saves(page);
  const top = async () => (await page.locator("#saves-dialog").boundingBox()).y;
  const initial = await top();
  for (const id of ["mode-load","mode-manage","mode-save"]) {
    await click(page, id);
    expect(Math.abs(await top() - initial)).toBeLessThanOrEqual(1);
  }
});

test("@mobile ハンバーガー展開中は背面を固定しメニュー内だけスクロール可能", async ({ page }) => {
  await page.setViewportSize({ width:360, height:480 });
  await click(page, "family-toggle");
  await expect(page.locator("#family-nav")).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("overflow-y","hidden");
  const before = await page.evaluate(() => scrollY);
  const menu = page.locator("#family-nav");
  await menu.evaluate(e => { e.scrollTop = e.scrollHeight; });
  expect(await menu.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await click(page, "family-toggle");
  await expect(page.locator("html")).not.toHaveCSS("overflow-y","hidden");
});

test("ツリー・構成比較・全体表示が同じ配分に戻ると描画も一致", async ({ page }, info) => {
  await level(page, 3);
  const lineHeight = () => page.locator("#cross-connections").evaluate(e => e.getBoundingClientRect().height);
  const initialHeight = await lineHeight();
  await compare(page);
  expect(await lineHeight()).toBe(initialHeight);
  const take = async (id, name) => {
    await page.mouse.move(0,0);
    const target = page.locator(id);
    await target.evaluate(async e => {
      await document.fonts.ready;
      await Promise.all([...e.querySelectorAll("img")].map(i => i.decode()));
    });
    const image = await target.screenshot({ animations: "disabled", caret: "hide" });
    await info.attach(name, { body:image, contentType:"image/png" });
    return image;
  };
  async function images(label) {
    // フォーカスとホバーの差でボタンや線の色が変わらないようにする。
    await page.mouse.move(0, 0);
    await page.locator("#comparison-swap").focus();
    await expect(page.locator("#impact")).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 0));
    const treeImage = await take("#job-0", "tree-" + label);
    const compareImage = await take("#comparison", "comparison-" + label);
    await overview(page);
    const mapImage = await take("#overview-map", "overview-" + label);
    await closeOverview(page);
    return [treeImage, compareImage, mapImage];
  }
  const before = await images("before");
  await level(page, 5);
  await click(page, "undo");
  await expect(pip(page,3)).toHaveAttribute("aria-pressed","true");
  const after = await images("after");
  for (const [index, name] of ["tree","comparison","overview"].entries()) {
    if (after[index].equals(before[index])) continue;
    // PNGの圧縮や色の丸めによる差は除き、全ピクセルの各チャンネルを照合する。
    const delta = await page.evaluate(async encoded => {
      const [a, b] = await Promise.all(encoded.map(async data => {
        const img = new Image();
        img.src = "data:image/png;base64," + data;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      }));
      if (a.width !== b.width || a.height !== b.height) return 256;
      let max = 0;
      for (let i = 0; i < a.data.length; i++) max = Math.max(max, Math.abs(a.data[i] - b.data[i]));
      return max;
    }, [before[index], after[index]].map(image => image.toString("base64")));
    expect(delta, name).toBeLessThanOrEqual(2);
  }
  await click(page, "comparison-end");
  expect(await lineHeight()).toBe(initialHeight);
});
