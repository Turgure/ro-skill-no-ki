// Node-only runner. The same files are shipped with each build for offline verification.
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = fileURLToPath(new URL("../", import.meta.url));
const testDir = join(base, "tests");
const testFiles = () => readdirSync(testDir, { recursive: true }).filter(f => f.endsWith(".test.mjs")).sort();

export function testAssets() {
  const assets = [join("scripts", "test-site.mjs"), join("tests", "fixture.mjs"),
    join("tests", "test_skill_db.py"), ...testFiles().map(f => join("tests", f))];
  for (const path of assets) {
    if (!lstatSync(join(base, path)).isFile()) throw new Error("テストに通常ファイルを指定してください " + path);
  }
  return assets;
}

function verifyBundle(root) {
  const assets = testAssets();
  for (const path of assets) {
    const target = join(root, path);
    if (!lstatSync(target).isFile() || !readFileSync(target).equals(readFileSync(join(base, path)))) {
      throw new Error("配信テストが開発元と一致しません " + path);
    }
  }
  for (const path of readdirSync(join(root, "tests"), { recursive: true })) {
    const rel = join("tests", path);
    if (!lstatSync(join(root, rel)).isDirectory() && !assets.includes(rel)) {
      throw new Error("配信対象外のテストファイル " + rel);
    }
  }
}

export function testSite(root, environment) {
  if (!root || !["development", "production"].includes(environment)) {
    throw new Error("テスト対象のディレクトリと環境を指定してください。");
  }
  const files = testFiles();
  // Only the intermediate source tree lacks the standalone bundle.
  if (resolve(root) !== join(base, "dist")) verifyBundle(root);
  for (const required of ["planner.test.mjs", "storage.test.mjs", "ui.test.mjs"]) {
    if (!files.includes(required)) throw new Error("必須テストがありません " + required);
  }
  const result = spawnSync(process.execPath,
    ["--test", "--test-reporter=tap", ...files.map(f => join(testDir, f))], {
      encoding: "utf8",
      env: { ...process.env, RO_TEST_ROOT: resolve(root), RO_TEST_ENV: environment },
    });
  if (result.error) throw result.error;
  const total = Number(result.stdout.match(/^# tests (\d+)$/m)?.[1]);
  const passed = Number(result.stdout.match(/^# pass (\d+)$/m)?.[1]);
  if (result.status !== 0 || !total || passed !== total) {
    console.error(result.stdout, result.stderr);
    throw new Error("未実行または失敗したテストがあります。配信を中止します。");
  }
  // Keep stdout of prepare-pages.mjs available for the export path.
  console.error(environment + " 自動テスト " + passed + "/" + total + " 成功");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  testSite(process.argv[2], process.argv[3]);
}
