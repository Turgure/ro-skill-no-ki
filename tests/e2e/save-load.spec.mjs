import { test, expect, tree, level, pip, click, save, saves, closeSaves, seed, slot, builds, compare, source, diff, summary } from "./helpers.mjs";

test("@all 新規セーブした枠をトップから開ける", async ({ page }) => {
  await tree(page);
  await level(page, 3);
  await save(page, 1, "再開テスト");
  await page.goto("/");
  await expect(page.locator("#resume")).toBeHidden();
  await expect(page.locator("#open-saves")).toHaveText("保存した構成（1件）");
  await expect(page.locator("#saved-list, #saved-filter, .home-saves")).toHaveCount(0);
  await expect(page.locator("#chooser")).not.toContainText("再開テスト");
  await saves(page);
  await expect(page.locator("#save-slot")).toHaveValue("1");
  await expect(page.locator("#save-slot option:checked")).toContainText("再開テスト");
  await click(page, "load-slot");
  await expect(pip(page, 3)).toHaveAttribute("aria-pressed", "true");
});

test("ロード後に編集しても元の枠を選ぶ", async ({ page }) => {
  await seed(page, [[7, 3, "元の案"]]);
  await tree(page);
  await saves(page);
  await click(page, "mode-load");
  await click(page, "load-slot");
  await expect(page.locator("#saves-dialog")).toBeHidden();
  await level(page, 4);
  await saves(page);
  await expect(page.locator("#save-slot")).toHaveValue("7");
  await expect(page.locator("#save-memo")).toHaveValue("元の案");
});

test("上書きのキャンセルでメモと配分を保つ", async ({ page }) => {
  await seed(page, [[1,3,"維持"]]);
  await tree(page);
  await saves(page);
  await page.locator("#save-slot").selectOption("1");
  await page.locator("#save-memo").fill("破棄");
  await click(page, "write-slot");
  await click(page, "cancel-action");
  expect(await slot(page)).toMatchObject({ memo: "維持", build: "3-" + builds[3] });
});

test("未保存の構成をロードで失う前にキャンセルできる", async ({ page }) => {
  await seed(page, [[1,2]]);
  await tree(page);
  await level(page, 5);
  await saves(page);
  await click(page, "mode-load");
  await click(page, "load-slot");
  await expect(page.locator("#save-confirm")).toBeVisible();
  await click(page, "cancel-action");
  await closeSaves(page);
  await expect(pip(page, 5)).toHaveAttribute("aria-pressed", "true");
});

test("0、先頭ゼロ、使用中の番号は拒否し全角9999を受け付ける", async ({ page }) => {
  await seed(page, [[1,2]]);
  await tree(page);
  await saves(page);
  for (const number of ["0", "001", "1"]) {
    await page.locator("#save-number").fill(number);
    await expect(page.locator("#write-slot")).toBeDisabled();
  }
  await page.locator("#save-number").fill("９９９９");
  await click(page, "write-slot");
  await expect(page.locator("#save-status")).toContainText("9999番");
  expect(await slot(page, 9999)).toMatchObject({ job: "knight" });
});

test("複製先に空き番号を指定し元の保存枠を維持", async ({ page }) => {
  await seed(page, [[1,4,"原案"]]);
  await tree(page);
  await saves(page);
  await click(page, "mode-manage");
  await click(page, "copy-slot");
  await page.locator("#copy-target").fill("101");
  await click(page, "confirm-copy");
  await expect(page.locator("#save-status")).toContainText("複製しました");
  expect(await slot(page, 101)).toMatchObject(await slot(page));
});

test("削除を取り消すと保存枠が残る", async ({ page }) => {
  await seed(page, [[1,2]]);
  await tree(page);
  await saves(page);
  await click(page, "mode-manage");
  await click(page, "delete-slot");
  await click(page, "cancel-action");
  await expect(page.locator("#save-slot")).toHaveValue("1");
  expect((await slot(page)).build).toBe("3-" + builds[2]);
});

test("管理のメモ検索がセーブ先を絞り込まない", async ({ page }) => {
  await seed(page, [[1,2,"ボス用"],[2,4,"育成用"]]);
  await tree(page);
  await saves(page);
  await click(page, "mode-manage");
  await page.locator("#slot-search").fill("育成");
  await expect(page.locator("#save-slot option")).toHaveCount(1);
  await click(page, "mode-save");
  await expect(page.locator("#save-slot option")).toHaveCount(3);
});

test("保存領域がいっぱいのときは差分と元データを維持", async ({ page }) => {
  await seed(page, [[1,3]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 1);
  await saves(page);
  await page.locator("#save-slot").selectOption("1");
  await click(page, "write-slot");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  });
  await click(page, "confirm-action");
  await expect(page.locator("#save-status")).toContainText("空き容量");
  expect((await slot(page)).build).toBe("3-" + builds[3]);
  await expect(diff(page)).toContainText("Lv 3 → 0");
});

test("書き込み後の再読込エラーを通知し再取得で復帰", async ({ page }) => {
  await seed(page, [[1,3]]);
  await tree(page);
  await compare(page);
  await source(page, "a", 1);
  await saves(page);
  await page.locator("#save-slot").selectOption("1");
  await click(page, "write-slot");
  await page.evaluate(() => {
    const key = Storage.prototype.key;
    Storage.prototype.key = function () {
      Storage.prototype.key = key;
      throw new DOMException("unavailable", "SecurityError");
    };
  });
  await click(page, "confirm-action");
  await expect(page.locator("#save-status")).toContainText("保存は完了");
  await expect(page.locator("#comparison-notice")).toContainText("再取得");
  await expect(diff(page).locator("button")).toHaveCount(0);
  await click(page, "retry-slots");
  await expect(summary(page)).toContainText("差分なし");
});

test("9999枠が埋まっていてもトップに保存行や選択肢を作らない", async ({ page }) => {
  await page.addInitScript(build => {
    const raw = JSON.stringify({ job: "knight", build, memo: "大量保存テスト" });
    for (let i = 1; i <= 9999; i++) localStorage.setItem("ro-skill-planner.shared-slot." + i, raw);
  }, "3-" + builds[3]);
  await page.goto("/");
  await expect(page.locator("#slot-count")).toHaveText("（9999件）");
  await expect(page.locator("#chooser")).not.toContainText("大量保存テスト");
  await expect(page.locator("#saved-list, #saved-filter, #save-slot option")).toHaveCount(0);
  await expect(page.locator("#saves-dialog")).toBeHidden();
  await saves(page);
  await expect(page.locator("#save-slot option")).toHaveCount(20);
  await expect(page.locator("#slot-range")).toHaveText("1〜20 / 9999件");
  await click(page, "slot-next");
  await expect(page.locator("#save-slot option")).toHaveCount(20);
  await expect(page.locator("#save-slot")).toHaveValue("21");
});

test("@all 保存した構成は20件ずつ表示し、ページ移動後も全件から検索してロードできる", async ({page}) => {
  await seed(page, Array.from({length: 41}, (_, i) => [i + 1, i === 40 ? 6 : 2, "構成" + (i + 1)]));
  await page.goto("/");
  await saves(page);
  const options = page.locator("#save-slot option");
  const range = page.locator("#slot-range");
  await expect(options).toHaveCount(20);
  await expect(range).toHaveText("1〜20 / 41件");
  await expect(page.locator("#slot-prev")).toBeDisabled();
  await expect(page.locator("#slot-next")).toBeInViewport({ratio: 0.99});
  await click(page, "slot-next");
  await expect(range).toHaveText("21〜40 / 41件");
  await expect(page.locator("#load-slot")).toHaveText("21番をロード");
  await click(page, "slot-next");
  await expect(options).toHaveCount(1);
  await expect(page.locator("#slot-next")).toBeDisabled();
  await click(page, "slot-prev");
  await expect(options).toHaveCount(20);
  await closeSaves(page);
  await saves(page);
  await expect(range).toHaveText("1〜20 / 41件");
  await page.locator("#slot-search").fill("構成41");
  await expect(page.locator("#slot-pager")).toBeHidden();
  await expect(page.locator("#save-slot")).toHaveValue("41");
  await click(page, "load-slot");
  await expect(pip(page, 6)).toHaveAttribute("aria-pressed", "true");
  await saves(page);
  await click(page, "mode-load");
  await expect(range).toHaveText("41 / 41件");
  await expect(page.locator("#save-slot")).toHaveValue("41");
});
