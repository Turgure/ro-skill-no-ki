import { test, expect, tree, pip, level, click } from "./helpers.mjs";

test("@all トップでドラゴンナイトを選び前提スキルと使用ポイントを確認", async ({ page }) => {
  await page.goto("/");
  await page.locator("a.career").filter({ hasText:"ドラゴンナイト" }).click();
  await level(page, 1, "マグナムブレイク");
  await expect(pip(page, 5, "バッシュ")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("#job-0 .job-points")).toContainText("使用ポイント 6 pt");
});

test("前提スキルの解除で後続も解除", async ({ page }) => {
  await tree(page);
  await level(page, 1, "マグナムブレイク");
  await page.getByLabel("バッシュをLv0に戻す", { exact: true }).click();
  await expect(pip(page, 1, "マグナムブレイク")).toHaveAttribute("aria-pressed","false");
  await expect(page.locator("#job-0 .job-points")).toContainText("使用ポイント 0 pt");
});

test("キーボードで編集を取り消してやり直す", async ({ page }) => {
  await tree(page);
  await level(page, 3);
  await page.keyboard.press("Control+z");
  await expect(pip(page, 3)).toHaveAttribute("aria-pressed","false");
  await page.keyboard.press("Control+y");
  await expect(pip(page, 3)).toHaveAttribute("aria-pressed","true");
});

test("スキル検索で該当なしから復帰", async ({ page }) => {
  await tree(page);
  await page.locator("#skill-search").fill("該当しない名前");
  await expect(page.locator("#no-results")).toBeVisible();
  await page.locator("#skill-search").fill("剣修練");
  await expect(pip(page, 4)).toBeVisible();
  await expect(page.locator("#no-results")).toBeHidden();
});

test("@all ツリーからスキルDBと更新履歴を開く", async ({ page }) => {
  await tree(page);
  await click(page,"family-toggle");
  await click(page,"menu-skill-db");
  await expect(page).toHaveTitle(/スキルDB/);
  // 一覧の描画でフッターの位置が変わるため、先頭行の表示を待つ。
  await expect(page.locator("#catalog-list .catalog-row").first()).toBeVisible();
  await page.getByRole("link", { name:"更新履歴" }).click();
  await expect(page.locator("#history-title")).toBeVisible();
});

if ((process.env.PW_SITE_DIR || "out") === "out") {
  test("@all 管理から設定・テスト一覧・手順・カバレッジを参照できる", async ({ page }) => {
    // Finish the async header imports before leaving each page. A fast
    // navigation in WebKit otherwise cancels a pending module request.
    const headerReady = async () => {
      await expect(page.locator("#menu-backup")).toBeEnabled();
      await expect(page.locator("#open-saves")).toBeEnabled();
    };
    for (const [name, selector, expected] of [
      ["ブラウザと実行設定", "pre", "defineConfig"],
      ["テスト一覧", "#content", "comparison.spec.mjs"],
      ["実行手順と結果の見方", "pre", "npm run e2e"],
      ["Node.js のカバレッジ", "pre", "comparison.js"],
    ]) {
      await page.goto("/pages/admin.html");
      await headerReady();
      await page.getByRole("link", { name, exact:true }).click();
      await expect(page.locator(selector)).toContainText(expected);
      await headerReady();
    }
  });

  test("@all GitHub用と本番配信の配置を切り替え、旧リンクでも設定を読める", async ({ page }) => {
    await page.goto("/pages/admin/files.html");
    const rows = page.locator("#content .row b");
    const roots = [".github", "scripts", "source", "tests", ".gitignore", "README.md"];
    await expect(rows).toHaveText(roots);
    await page.locator("#search").fill("js/entry.js");
    await expect(rows).toHaveText(["source/assets/js/entry.js"]);
    await rows.click();
    const preview = page.locator("#content pre");
    await expect(preview).toContainText("import");
    const original = await preview.innerText();
    await page.getByRole("link", { name: "本番配信" }).click();
    await expect(page.locator("#site-files")).toHaveAttribute("aria-current", "page");
    await expect(rows).toHaveText(["api", "assets", "data", "pages", "index.html", "sitemap.xml"]);
    await rows.filter({hasText:"sitemap.xml"}).click();
    await expect(preview).toContainText("<urlset");
    await page.getByRole("button", { name: "一覧に戻る" }).click();
    await page.locator("#search").fill("js/entry.js");
    await expect(rows).toHaveText(["assets/js/entry.js"]);
    await rows.click();
    await expect(preview).toHaveText(original);
    await page.locator("#search").fill("playwright");
    await expect(page.locator("#content")).toContainText("一致するファイルはありません");
    await page.getByRole("link", { name: "GitHub用" }).click();
    await expect(rows).toHaveText(roots);
    await page.locator("#search").fill("tests/ui.test.mjs");
    await rows.click();
    await expect(preview).toContainText("node:test");
    await page.goto("/pages/admin/files.html#_site%2Fdata%2Fview%2Fcatalog.json");
    await expect(preview).toContainText("families");
    await page.goto("/pages/admin/files.html#playwright.config.mjs");
    await expect(preview).toContainText("defineConfig");
    await expect(page.locator("#crumbs")).toContainText("tests / e2e");
  });
}
