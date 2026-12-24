import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { root, read } from "./fixture.mjs";

test("各職業のHTML、習得条件、ツリー配置が職業一覧と過不足なく一致する", () => {
  const slugs = JSON.parse(read("data/families.json")).map(f => f.slug).sort();
  assert.ok(slugs.length > 0);
  for (const [dir, suffix] of [["pages/tree", ".html"], ["data/jobs", ".json"], ["view-data/trees", ".json"]]) {
    assert.deepEqual(readdirSync(join(root, dir)).sort(), slugs.map(slug => slug + suffix).sort(), dir);
  }
});

test("配信対象にGitHub設定や作業ディレクトリを含めず、本番に管理画面を含めない", () => {
  const excluded = [".github", ".gitignore", "_site", "out", "AGENTS.md"];
  if (process.env.RO_TEST_ENV === "production") {
    for (const dir of ["pages", "css", "js", "."]) {
      assert.equal(readdirSync(join(root, dir)).some(name => /^admin(\.|$)/.test(name)), false, dir);
    }
  }
  for (const name of excluded) assert.equal(existsSync(join(root, name)), false, name);
});
