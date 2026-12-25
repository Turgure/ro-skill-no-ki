// Run repository tests against the exact directory that will be served.
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = fileURLToPath(new URL("../", import.meta.url));
const testDir = join(base, "tests");
// Playwright owns its package, dependencies and reports under tests/e2e.
function testFiles(dir = "", folder = testDir) {
  return readdirSync(join(folder, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (path === "e2e") return [];
    if (entry.isDirectory()) return testFiles(path, folder);
    return path.endsWith(".test.mjs") ? [path] : [];
  }).sort();
}

export function testAssets() {
  const assets = [join("scripts", "test-site.mjs"), join("tests", "fixture.mjs"),
    join("tests", "test_skill_db.py"), ...testFiles().map(f => join("tests", f))];
  for (const path of assets) {
    if (!lstatSync(join(base, path)).isFile()) throw new Error("テストに通常ファイルを指定してください " + path);
  }
  return assets;
}

function verifySources(root) {
  const assets = testAssets();
  // When verifying an exported candidate from the development checkout, ensure
  // the separate repository still contains the exact same test suite.
  if (root !== join(base, "out") && root !== join(base, "dist")) {
    const repo = resolve(root, "..");
    for (const path of assets) {
      const target = join(repo, path);
      if (!lstatSync(target).isFile() || !readFileSync(target).equals(readFileSync(join(base, path)))) {
        throw new Error("公開候補のテストが開発元と一致しません " + path);
      }
    }
    for (const path of testFiles("", join(repo, "tests"))) {
      if (!assets.includes(join("tests", path))) throw new Error("未検証のテストファイル " + path);
    }
  }
}

export function testSite(root, environment, coverage = false) {
  if (!root || !["development", "production"].includes(environment)) {
    throw new Error("テスト対象のディレクトリと環境を指定してください。");
  }
  const files = testFiles();
  verifySources(resolve(root));
  for (const required of ["analysis.test.mjs", "backup.test.mjs", "build.test.mjs", "planner.test.mjs", "storage.test.mjs", "ui.test.mjs"]) {
    if (!files.includes(required)) throw new Error("必須テストがありません " + required);
  }
  const flags = coverage ? ["--experimental-test-coverage", "--test-coverage-include-all",
    "--test-coverage-include=**/" + resolve(root).split(/[\\/]/).at(-1) + "/assets/js/**",
    "--test-coverage-exclude=**/js/admin.js"] : [];
  const result = spawnSync(process.execPath,
    [...flags, "--test", "--test-reporter=tap", ...files.map(f => join(testDir, f))], {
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
  if (coverage) {
    const report = result.stdout.match(/# start of coverage report([\s\S]*?)# end of coverage report/)?.[1];
    if (!report?.includes("comparison.js")) throw new Error("カバレッジを取得できませんでした。");
    return "Node.js " + process.version + "　" + passed + "件成功　" + environment +
      "\n公開用JavaScriptの行・分岐・関数の実行率（ブラウザテストは集計外）\n" + report.replace(/^# /gm, "");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = testSite(process.argv[2], process.argv[3], process.argv.includes("--coverage"));
  if (report) console.log(report);
}
