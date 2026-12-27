import {test, expect} from "./helpers.mjs";

test("@all Swagger UI で同一環境からスキル詳細を取得し、未知のIDは404になる", async ({page}) => {
  await page.goto("/pages/api.html");
  await expect(page.locator(".opblock")).toHaveCount(3);
  await expect(page.locator("#swagger-ui .scheme-container")).toBeHidden();
  await expect(page.locator("#swagger-ui .servers select")).toBeHidden();
  const operation = page.locator(".opblock").filter({hasText:"スキル詳細"});
  await operation.locator(".opblock-summary-control").click();
  await operation.locator(".try-out__btn").click();
  const field = operation.locator("input[type=text]");
  await field.fill("SM_MAGNUM");
  await operation.locator("button.execute").click();
  await expect(operation.locator(".live-responses-table")).toContainText("マグナムブレイク");
  await field.fill("NO_SUCH_SKILL");
  await operation.locator("button.execute").click();
  await expect(operation.locator(".live-responses-table .response-col_status").last()).toContainText("404");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
});

test("@all API仕様はサイトのテーマを共有し、定義リンクを末尾に置く",async({page})=>{
  await page.goto("/");
  await page.locator("#theme-toggle").click();
  await page.goto("/pages/api.html");
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  await expect(page.locator("footer a[href='../api/v1/openapi.json']")).toHaveText("OpenAPI（JSON）");
  await expect(page.locator(".intro a")).toHaveCount(0);
  const bg=()=>page.locator("#swagger-ui").evaluate(e=>getComputedStyle(e).backgroundColor);
  const light=await bg();
  await page.locator("#theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  expect(await bg()).not.toBe(light);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await expect(page.locator(".opblock")).toHaveCount(3);
  await page.locator(".masthead h1 a").click();
  await expect(page.locator("html")).toHaveAttribute("data-page","home");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
});

test("@all API仕様から共通ヘッダーの保存枠・メニュー・スキルDBを開ける",async({page})=>{
  await page.goto("/pages/api.html");
  await expect(page.locator(".masthead #menu-backup")).toBeEnabled();
  await page.locator("#open-saves").click();
  await expect(page.locator("#saves-dialog")).toBeVisible();
  await page.locator("#saves-dialog .save-close").click();
  await page.locator("#family-toggle").click();
  await expect(page.locator("#family-nav")).toBeVisible();
  await expect(page.locator("#family-nav .family-link")).toHaveCount(21);
  await page.locator("#menu-skill-db").click();
  await expect(page.locator("html")).toHaveAttribute("data-page","skills");
});
