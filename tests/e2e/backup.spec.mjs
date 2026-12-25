import { test, expect, tree, seed, slot, builds, compare, source, diff, more, click } from "./helpers.mjs";
import { readFile } from "node:fs/promises";

const backup = { app: "すきるの樹", type: "save-slots", version: 2, slots: [
  { n: 1, record: { job: "knight", build: "3-" + builds[6] } },
  { n: 7, record: { job: "knight", build: "3-" + builds[8] } },
] };
async function upload(page, data = backup) {
  await more(page,"menu-backup");
  await page.locator("#backup-file").setInputFiles({
    name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
}
test.beforeEach(async ({ page }) => {
  await seed(page, [[1,3]]);
  await tree(page);
});

test("バックアップの実ファイルは使用中の枠だけを含む", async ({ page }) => {
  await more(page, "menu-backup");
  const download = page.waitForEvent("download");
  await click(page,"export-backup");
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^すきるの樹_バックアップ_.*\.json$/);
  expect(JSON.parse(await readFile(await file.path(), "utf8")).slots).toEqual([
    { n: 1, record: { job:"knight", build:"3-" + builds[3] } },
  ]);
});

test("復元完了後に実際の通知経路で選択枠と新規枠を反映する", async ({ page }) => {
  await compare(page);
  await source(page, "a", 1);
  await upload(page);
  await click(page, "apply-backup");
  await expect(page.locator("#backup-status")).toContainText("2件を復元しました");
  await page.locator("#backup-dialog button[type=submit]").click();
  await expect(diff(page)).toContainText("Lv 6 → 0");
  await source(page, "b", 7);
  await expect(diff(page)).toContainText("Lv 6 → 8");
});

test("復元のキャンセルで既存枠と空き枠を維持", async ({ page }) => {
  await upload(page);
  await click(page,"cancel-backup");
  expect((await slot(page)).build).toBe("3-" + builds[3]);
  expect(await slot(page,7)).toBeNull();
});

test("重複番号の復元を全件拒否", async ({ page }) => {
  await upload(page, { ...backup, slots: [backup.slots[0], backup.slots[0]] });
  await expect(page.locator("#backup-status")).toContainText("重複");
  await expect(page.locator("#apply-backup")).toBeHidden();
  expect((await slot(page)).build).toBe("3-" + builds[3]);
});
