import {test,expect} from "./helpers.mjs";
test("@all 詳細検索の組み合わせ・該当なし・条件解除を確認する",async({page})=>{
  await page.goto("/pages/skills.html");
  await page.locator("#detail-filters summary").click();
  for (const [key,value] of [["element","水属性"],["effect","凍結"],["damage","魔法"],["area","範囲攻撃"]]) {
    await page.locator("#filter-"+key).selectOption(value);
  }
  await expect(page.locator("#catalog-list")).toContainText("ストームガスト");
  await expect(page.locator("#catalog-list")).not.toContainText("フロストダイバー");
  await page.locator("#catalog-query").fill("WZ_STORMGUST");
  await page.locator("#filter-area").selectOption("単体攻撃");
  await expect(page.locator("#catalog-empty")).toBeVisible();
  await page.locator("#detail-clear").click();
  await expect(page.locator("#catalog-query")).toHaveValue("WZ_STORMGUST");
  await expect(page.locator("#catalog-count")).toHaveText("1件");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test("@all ソウルアセティックの属性変動9件に青龍符を含め、無属性でも探せる",async({page})=>{
  await page.goto("/pages/skills.html");
  await page.locator("#catalog-job").fill("ソウルアセティック");
  await page.locator("#detail-filters summary").click();
  await page.locator("#filter-element").selectOption("属性変動");
  await expect(page.locator("#catalog-count")).toHaveText("9件");
  await expect(page.locator("#catalog-list")).toContainText("青龍符");
  await page.locator("#filter-element").selectOption("無属性");
  await expect(page.locator("#catalog-list")).toContainText("青龍符");
});

test("@all 検索件数は詳細検索の開閉・選択・該当なし・解除の後も一覧の直前にある",async({page})=>{
  await page.goto("/pages/skills.html");
  const count=page.locator(".catalog-results #catalog-count");
  await expect(count).toContainText("件");
  async function checkPosition() {
    await expect(page.locator(".catalog-results + #catalog-list")).toHaveCount(1);
    expect(await page.locator(".catalog-results").evaluate(el=>{
      const rect=e=>e.getBoundingClientRect();
      const list=el.nextElementSibling;
      const results=list.childElementCount?list:document.querySelector("#catalog-empty");
      return rect(document.querySelector("#detail-filters")).bottom<=rect(el).top
        && rect(el).bottom<=rect(results).top && rect(el).right<=innerWidth;
    })).toBe(true);
  }
  await checkPosition();
  const toggle=page.locator("#detail-filters summary");
  await toggle.click();
  await checkPosition();
  await page.locator("#filter-element").selectOption("属性変動");
  await expect(count).toContainText("件");
  await checkPosition();
  await toggle.click();
  await checkPosition();
  await page.locator("#catalog-query").fill("該当しない架空のスキル名称");
  await expect(count).toHaveText("0件");
  await checkPosition();
  await toggle.click();
  await page.locator("#detail-clear").click();
  await page.locator("#catalog-query").fill("");
  await expect(page.locator("#catalog-list")).toBeVisible();
  await checkPosition();
});
