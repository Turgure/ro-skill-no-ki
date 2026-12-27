import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join, relative, sep } from "node:path";
import { root, read, load } from "./fixture.mjs";

test("各職業のHTML、習得条件、ツリー配置が職業一覧と過不足なく一致する", () => {
  const slugs = JSON.parse(read("data/families.json")).map(f => f.slug).sort();
  assert.ok(slugs.length > 0);
  for (const [dir, suffix] of [["pages/tree", ".html"], ["data/jobs", ".json"], ["data/view/trees", ".json"]]) {
    assert.deepEqual(readdirSync(join(root, dir)).sort(), slugs.map(slug => slug + suffix).sort(), dir);
  }
});

test("配信対象にGitHub設定や作業ディレクトリを含めず、本番に管理画面を含めない", () => {
  const excluded = [".github", ".gitignore", "_site", "out", "AGENTS.md",
    "dev", "source", "tests", "scripts", "README.md", "view-data", "css", "images", "js",
    "e2e", "node_modules", "package.json", "package-lock.json", "playwright.config.mjs",
    "coverage.txt", "test-results", "playwright-report"];
  if (process.env.RO_TEST_ENV === "production") {
    for (const dir of ["pages", "assets/css", "assets/js", "."]) {
      assert.equal(readdirSync(join(root, dir)).some(name => /^admin(\.|$)/.test(name)), false, dir);
    }
  }
  for (const name of excluded) assert.equal(existsSync(join(root, name)), false, name);
});

test("本番配信は閲覧用ファイルとサイトマップだけに限定し、開発版は管理用の出力だけを追加する", () => {
  const top = ["api", "assets", "data", "index.html", "pages"];
  const production = process.env.RO_TEST_ENV === "production";
  if (production) top.push("sitemap.xml");
  if (!production && existsSync(join(root, "pages/admin.html"))) top.unshift("admin");
  assert.deepEqual(readdirSync(root).sort(), top);
  assert.deepEqual(readdirSync(join(root, "assets")).sort(), ["css", "images", "js"]);
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = relative(root, join(item.parentPath, item.name)).split(sep).join("/");
    assert.ok(!item.isSymbolicLink() && !item.name.startsWith("."), path);
    if (item.isDirectory()) continue;
    if (!production && /^admin\/(files|previews)\.json$/.test(path)) continue;
    if (production && path === "sitemap.xml") continue;
    if (/^api\/v1\/(?:(?:openapi|jobs)|jobs\/\w+\/skills|skills\/\w+)\.json$/.test(path)) continue;
    if (/^api\/docs\/(?:(?:LICENSE|NOTICE)\.txt|swagger-ui\.css|swagger-ui-bundle\.js(?:\.LICENSE\.txt)?)$/.test(path)) continue;
    assert.match(path, /^(?:index\.html|pages\/.+\.html|assets\/(?:js\/.+\.js|css\/.+\.css|images\/.+\.(?:png|ico))|data\/.+\.json)$/);
  }
});

test("プロジェクト配下の全ページで画像、スタイル、スクリプト、先読みデータと内部リンクの参照先が存在する", () => {
  const prefix = "https://example.org/ro-skill-no-ki/";
  const pages = readdirSync(root, {recursive:true}).filter(name => name.endsWith(".html"));
  for (const page of pages) {
    for (const [, value] of read(page).matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      if (/^(?:https?:|mailto:|#)/.test(value)) continue;
      const url = new URL(value, prefix + page);
      assert.ok(url.href.startsWith(prefix), page + " " + value);
      const file = decodeURIComponent(url.pathname.slice(new URL(prefix).pathname.length));
      assert.ok(existsSync(join(root, file || "index.html")), page + " " + value);
    }
  }
});

test("共有用URLとスキル画像はプロジェクトの配信ルートから解決する", async () => {
  const { treeURL, skillIconURL } = await load("shared/paths.js");
  const icon = "assets/images/skills/SM_SWORD.png";
  assert.equal(treeURL("knight").href, pathToFileURL(join(root, "pages/tree/knight.html")).href);
  assert.equal(skillIconURL("SM_SWORD"), pathToFileURL(join(root, icon)).href);
  assert.ok(existsSync(join(root, icon)));
});
