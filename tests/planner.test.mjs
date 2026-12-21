import test from "node:test";
import assert from "node:assert/strict";
import { createPlanner, data, load, plan, read } from "./fixture.mjs";

const { createEditHistory } = await load("tree/edit-history.js");
const { readShareText } = await load("sharing/plan-sharing.js");
const { buildCatalog } = await load("catalog/catalog-model.js");
const families = await Promise.all(JSON.parse(read("data/families.json")).map(x => data.loadFamily(x.slug)));

test("全系統の取得・前提解除・保存形式の往復", t => {
  assert.ok(families.length >= 21);
  let count = 0, edges = 0;
  for (const family of families) {
    const p = createPlanner(family);
    for (const skill of family.skills.filter(s => !s.free && !s.unavailable)) {
      const { levels } = p.changeLevel(p.emptyPlan(), skill.id, skill.max);
      const context = family.slug + " " + skill.officialId;
      assert.equal(levels?.[skill.id], skill.max, context);
      assert.deepEqual(p.decodePlan(p.encodePlan(levels))?.levels, levels, context);
      count++;
      for (const [id, required] of skill.prerequisites) {
        assert.ok(levels[id] >= required, context);
        const reduced = p.changeLevel(levels, id, required - 1).levels;
        assert.equal(reduced[skill.id], 0, context);
        assert.deepEqual(p.decodePlan(p.encodePlan(reduced))?.levels, reduced, context);
        edges++;
      }
    }
  }
  t.diagnostic("対象スキル延べ " + count + " 件、前提解除 " + edges + " 件");
});

test("JobLvの上限・下限・超過と全職業の共有用URLの読み戻し", () => {
  for (const family of families) {
    const p = createPlanner(family);
    for (const limits of [family.jobs.map(j => j.minLimit ?? j.limit), family.jobs.map(j => j.limit)]) {
      const build = p.encodePlan(p.emptyPlan(), limits);
      assert.deepEqual(p.decodePlan(build).jobLimits, limits);
      const job = family.slug;
      const url = "https://example.org/pages/tree/" + job + ".html#" + build.slice(2);
      assert.deepEqual(readShareText(url), { job, build });
      assert.equal(readShareText(job + ":" + build), null);
    }
    for (const [i, job] of family.jobs.entries()) {
      const limits = family.jobs.map(j => j.limit);
      limits[i] = (job.minLimit ?? job.limit) - 1;
      assert.equal(p.decodePlan(p.encodePlan(p.emptyPlan(), limits)), null);
      limits[i] = job.limit + 1;
      assert.equal(p.decodePlan(p.encodePlan(p.emptyPlan(), limits)), null);
    }
  }
});

test("上位職から補填できるが下位職からの逆流や総量超過は拒否", () => {
  const p = createPlanner({ jobs: [{ limit: 5 }, { limit: 5 }],
    skills: [0, 1].map(i => ({ id: i, job: i, prerequisites: [] })) });
  assert.deepEqual(p.pointUsage([6, 1]).spentOnLower, [0, 2]);
  assert.deepEqual(p.pointUsage([6, 1]).remaining, [0, 1]);
  assert.equal(p.pointUsage([0, 5]).valid, false);
  assert.equal(p.pointUsage([6, 3]).valid, false);
});

test("不正入力と廃止した形式の構成コードを拒否", () => {
  for (const x of [null, "", "3-", "3-@", "3-A", "3-" + "A".repeat(999), {}, "2-01-" + "0".repeat(57)]) {
    assert.equal(plan.decodePlan(x), null);
  }
  for (const [id, size] of [["knight", 57], ["imperialguard", 71], ["druid", 77]]) {
    const p = createPlanner(families.find(f => f.id === id));
    for (const prefix of ["1-", "2-40-"]) {
      const value = prefix + "0".repeat(size);
      assert.equal(p.decodePlan(value), null);
      assert.equal(readShareText(id + ":" + value), null);
    }
  }
  assert.equal(readShareText("https://example.org/?job=knight#AAGI"), null);
  assert.equal(readShareText("https://example.org/?job=knight#build=1-" + "0".repeat(57)), null);
  assert.equal(readShareText("https://example.org/pages/tree/knight.html#AAGI。"), null);
});

test("元に戻す・やり直す・再編集", () => {
  const h = createEditHistory();
  h.record("A");
  assert.equal(h.undo("B"), "A");
  assert.equal(h.redo("A"), "B");
  h.undo("B");
  h.record("A");
  assert.equal(h.canRedo, false);
});

test("一覧・詳細・全文検索索引が全スキルで一致", async () => {
  const { entries } = buildCatalog(await data.loadCatalog());
  const index = await data.loadSearchText();
  assert.equal(Object.keys(index).length, entries.size);
  assert.ok(entries.size >= 1418);
  for (const [id, entry] of entries) {
    const info = await data.loadSkillDetails(entry.skill);
    assert.equal(index[id], [info.description, info.effects, info.officialText.requirements,
      info.officialText.type].join(" "), id);
  }
});

test("生成HTMLに保存、検索、競合解決のUIがあり、環境別のフォームを選択できる", async () => {
  const { feedbackFormId } = await load("ui/feedback-form.js");
  const env = process.env.RO_TEST_ENV ?? "development";
  for (const path of ["index.html", "pages/skills.html", "pages/history.html",
    ...families.map(f => "pages/tree/" + f.slug + ".html")]) {
    const html = read(path);
    assert.ok(html.includes('data-environment="' + env + '"'), path);
    const ids = ["open-saves", "retry-slots", "open-share", "share-dialog", "url-output",
      "url-copy", "share-import", "share-input", "share-status"];
    assert.doesNotMatch(html, /id="code-(?:copy|output)"|URLまたはコードを貼り付け/);
    assert.match(html, /共有用URLを貼り付け/);
    if (path.includes("tree/")) {
      ids.push("draft-conflict", "draft-use-current", "draft-use-other");
      assert.match(html, /別のタブ.*このタブの自動保存を一時停止/);
      assert.match(html, /セーブ・ロード.*このタブの構成を空き枠に保存/);
      assert.match(html, /id="draft-use-other"[^>]*>別のタブの構成を読み込む</);
      assert.match(html, /id="draft-use-current"[^>]*>このタブの構成で上書きする</);
    }
    if (path === "index.html") {
      ids.push("saved-retry", "resume", "resume-name", "slot-count", "job-selection");
      assert.match(html.replaceAll("<wbr>", ""), />共有URLを読み込む</);
      assert.match(html, /id="open-saves" hidden/);
      assert.match(html, /id="resume" hidden/);
      assert.match(html, />編集中の構成を再開</);
      assert.doesNotMatch(html, /前回の続きから始める/);
      assert.doesNotMatch(html, /職業を選んで始める|職業別のスキル構成を試す/);
      assert.ok(!html.includes('id="saved-archive"'));
    }
    if (path === "pages/skills.html") ids.push("catalog-notice", "retry-search");
    for (const id of ids) assert.equal(html.split('id="' + id + '"').length, 2, path + " " + id);
  }
  assert.equal(feedbackFormId("production"), "aOB6Pv");
  assert.notEqual(feedbackFormId("development"), feedbackFormId("production"));
});
