import test from "node:test";
import assert from "node:assert/strict";
import { createPlanner, data, load, read, knight, plan } from "./fixture.mjs";

const { previewChange } = await load("tree/analysis.js");
const id = code => knight.skills.find(skill => skill.officialId === code).id;
const bash = id("SM_BASH"), magnum = id("SM_MAGNUM");

test("全系統でプレビューの増減・残り・連鎖解除が確定時と一致し、入力は変わらない", async t => {
  let checked = 0;
  for (const { slug } of JSON.parse(read("data/families.json"))) {
    const family = await data.loadFamily(slug);
    const planner = createPlanner(family);
    const jobLimits = Object.freeze(family.jobs.map(j => j.limit));
    function check(levels, id, next) {
      Object.freeze(levels);
      const result = previewChange(planner, family.skills, { levels, jobLimits }, id, next);
      const actual = planner.changeLevel(levels, id, next, jobLimits).levels;
      const before = planner.pointUsage(levels, jobLimits), after = planner.pointUsage(actual, jobLimits);
      const remaining = [...before.remaining];
      for (const row of result.balances) {
        assert.equal(remaining[row.job], row.before);
        remaining[row.job] = row.after;
      }
      assert.deepEqual(remaining, after.remaining);
      assert.equal(result.points, before.remaining.reduce((n, r, i) => n + r - remaining[i], 0));
      const projected = [...levels];
      for (const row of result.changes) projected[row.skill.id] += row.delta;
      for (const s of family.skills) if (!s.free) assert.equal(projected[s.id], actual[s.id], s.name);
      checked++;
      return actual;
    }
    for (const skill of family.skills.filter(s => !s.free && !s.unavailable)) {
      const levels = check(planner.emptyPlan(), skill.id, skill.max);
      for (const [parent, required] of skill.prerequisites) {
        if (!family.skills[parent].free) check(levels, parent, required - 1);
      }
    }
  }
  t.diagnostic(checked + "件の配分と照合");
});

test("影響プレビューで指定Lvの境界値、ポイント不足、差分なしを扱う", () => {
  const levels = plan.emptyPlan();
  const jobLimits = knight.jobs.map(() => 1);
  const preview = next => previewChange(plan, knight.skills, { levels, jobLimits }, magnum, next);
  for (const invalid of [null, -1, "1", 1.1, 11, NaN]) assert.equal(preview(invalid), null);
  assert.equal(preview(0).changes.length, 0);
  assert.equal(preview(1).points, 6);
  assert.equal(preview(1).error.shortage, 6);
  assert.deepEqual(preview(1).balances, []);
  assert.equal(levels[bash], 0);
});

test("狭い画面で比較パネルの高さが変わっても、吹き出しは対象カードとパネルを覆わない", async () => {
  const { impactPlacement } = await load("tree/impact.js");
  const page = { clientWidth: 360, clientHeight: 740 };
  const rect = { top: 340, bottom: 410, left: 120, right: 260 };
  for (const top of [453, 670]) {
    const { x, y, maxHeight } = impactPlacement(rect, 320, 170, page, { top, left: 8, right: 352 });
    assert.ok(x >= 8 && x + 320 <= 352);
    const bottom = y + Math.min(170, maxHeight);
    assert.ok(y >= 8 && bottom <= top - 8);
    assert.ok(bottom < rect.top || y > rect.bottom);
  }
});
