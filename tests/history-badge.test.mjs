import test from "node:test";
import assert from "node:assert/strict";
import { read, load } from "./fixture.mjs";

const { hasUnreadRelease } = await load("ui/history-badge.js");

test("更新履歴の先頭バージョンだけを全ページのフッターに渡す", () => {
  const release = read("pages/history.html").match(/<summary><strong>(v[\d.]+)/)[1];
  assert.equal(JSON.parse(read("api/v1/jobs.json")).dataVersion, release);
  const trees = JSON.parse(read("data/families.json")).map(job => "pages/tree/" + job.slug + ".html");
  for (const path of ["index.html", "pages/history.html", "pages/skills.html", "pages/api.html", ...trees]) {
    const [body, footer] = read(path).split('<footer class="site-footer">');
    assert.ok(!body.includes('id="history-badge"'), path);
    assert.ok(footer.includes('pages/history.html">更新履歴<span id="history-badge" data-release="' +
      release + '" hidden>未読</span></a>'), path);
  }
});

test("初回は通知せず、古いタブで既読を戻さない", () => {
  for (const old of ["", "v", "v1.1x", 123, "v1.9.9", "v1.10"]) {
    assert.equal(hasUnreadRelease("v1.10.1", old), true);
  }
  for (const old of [null, "v1.10.1", "v1.11", "v2.0"]) {
    assert.equal(hasUnreadRelease("v1.10.1", old), false);
  }
  assert.equal(hasUnreadRelease("v1.10.0", "v1.10"), false);
});

test("新着案内はトップの職業選択より上だけ、デバッグ機能は管理専用", () => {
  const home = read("index.html");
  const history = read("pages/history.html");
  const version = history.match(/<summary><strong>(v[\d.]+)/)[1];
  const notice = home.split('id="release-notice"')[1].split("</a>")[0];
  assert.ok(notice.includes('href="pages/history.html" hidden'));
  assert.ok(notice.includes("<strong>" + version + "</strong>"));
  assert.ok(home.indexOf('id="release-notice"') < home.indexOf('id="job-selection"'));
  for (const path of ["pages/tree/knight.html", "pages/skills.html", "pages/history.html"]) {
    assert.ok(!read(path).includes('id="release-notice"'));
  }
  assert.doesNotMatch(home + history + read("assets/js/ui/history-badge.js"), /reset-history|admin-history|未読に戻す/);
  if (process.env.RO_TEST_ENV === "production") {
    assert.throws(() => read("assets/js/admin-history.js"), { code: "ENOENT" });
  } else if (process.env.RO_TEST_ENV === "development") {
    assert.match(read("pages/admin.html"), /id="reset-history"/);
    assert.match(read("assets/js/admin-history.js"), /setItem\(historyReadKey, "v0\.0"\)/);
  }
});
