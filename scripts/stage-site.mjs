import { execFileSync } from "node:child_process";
import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { testAssets } from "./test-site.mjs";

const base = fileURLToPath(new URL("../", import.meta.url));
const assets = ["css", "images", "js"];
const inputs = [
  "scripts/release-bot.mjs", "scripts/export_api.py", "source/api",
  "source/ro-skills.sqlite3", "source/README.md", "source/templates", "source/config",
  "scripts/search_filters.py", "scripts/export-skills.py", "scripts/skill_rules.py", "scripts/skill_db.py",
  "scripts/review_db.py", "scripts/render-pages.mjs",
];

export async function copyAssets(output) {
  for (const file of ["LICENSE", "NOTICE", "swagger-ui-bundle.js", "swagger-ui-bundle.js.LICENSE.txt", "swagger-ui.css"]) {
    const name = ["LICENSE", "NOTICE"].includes(file) ? file + ".txt" : file;
    await cp(join(base, "source/api/vendor", file), join(output, "api/docs", name));
  }
  for (const name of assets) {
    await cp(join(base, "source/assets", name), join(output, "assets", name), { recursive: true });
  }
}

// Only the GitHub source export needs build inputs and tests.
export async function copyInputs(output) {
  for (const path of inputs) {
    await cp(join(base, path), join(output, path), { recursive: true });
  }
  for (const path of testAssets()) await cp(join(base, path), join(output, path));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const output = join(base, "_site");
  // Fail on an existing directory so stale files can never be published.
  await mkdir(output);
  await copyAssets(output);
  // Run the generators from the repository. Only their browser outputs go into _site.
  const options = { cwd: base, stdio: "inherit", env: { ...process.env, APP_ENV: process.env.APP_ENV ?? "production" } };
  for (const flags of [[], ["--check"]]) {
    execFileSync("python3", ["-B", "scripts/export-skills.py", "--site", ...flags], options);
    execFileSync(process.execPath, ["scripts/render-pages.mjs", "--site", ...flags], options);
  }
}
