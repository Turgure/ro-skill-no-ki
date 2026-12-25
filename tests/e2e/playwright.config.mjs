import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// 本番や利用者の保存データには接続しない。通常はローカルの開発ビルドを使用。
const external = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = external || "http://127.0.0.1:4173/";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(baseURL)) throw new Error("E2Eはローカルのビルドで実行してください。");
const target = process.env.PW_SITE_DIR || "out";
if (!["out", "_site"].includes(target)) throw new Error("out または _site を指定してください。");
const launch = executablePath => executablePath ? { executablePath } : {};
const chromium = { browserName: "chromium", launchOptions: launch(process.env.PW_CHROMIUM) };

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.mjs",
  forbidOnly: true,
  // 同時実行は2件。失敗時は自動再試行せず、画像と操作記録を残す。
  workers: 2,
  retries: 0,
  timeout: 30000,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL, locale: "ja-JP", timezoneId: "Asia/Tokyo",
    colorScheme: "dark", reducedMotion: "reduce", actionTimeout: 6500,
    trace: "retain-on-failure", screenshot: "only-on-failure",
  },
  webServer: external || process.env.PW_OFFLINE ? undefined : {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    command: "python3 -m http.server 4173 --bind 127.0.0.1 --directory " + target,
    url: baseURL, reuseExistingServer: false, stderr: "ignore",
  },
  // 無印はPC、@mobileはスマホ2環境、@allは全3環境で実行。実機ではなく端末設定を再現する。
  projects: [
    { name: "desktop", grepInvert: /@mobile/, use: { ...devices["Desktop Chrome"], ...chromium, viewport: { width: 1366, height: 900 } } },
    { name: "android", grep: /@mobile|@all/, use: { ...devices["Pixel 7"], ...chromium } },
    { name: "iphone", grep: /@mobile|@all/, use: { ...devices["iPhone 13"], browserName: "webkit", launchOptions: launch(process.env.PW_WEBKIT) } },
  ],
});
