import test from "node:test";
import assert from "node:assert/strict";
import { load, data, plan, knight, build, reset, storage, fault, requests } from "./fixture.mjs";

const { matchesPeriod, savedWithSkill } = await load("catalog/skill-history.js");
const { buildCatalog } = await load("catalog/catalog-model.js");
test.beforeEach(reset);

test("変更履歴と確認日を区別し、直近の記録が公式個別ページの原文と一致する", async () => {
  const catalog = await data.loadCatalog();
  const { entries } = buildCatalog(catalog);
  const history = await data.loadSkillDetails(entries.get("DK_VIGOR").skill);
  const event = history.revisions.find(x => x.date === "2026-12-01");
  assert.equal(event.notice, "https://ragnarokonline.gungho.jp/cms/news/skillrenewal2612");
  const diff = event.changes.find(c => c.field === "requirements");
  assert.match(diff.before, /ストームスラッシュLv 5/);
  assert.equal(diff.after, "サーヴァントウェポン：デモリッションLv 3");
  let verifiedOnly = 0;
  for (const [id, { skill }] of entries) {
    const info = await data.loadSkillDetails(skill);
    assert.equal(info.revisions?.[0]?.date, catalog.changedOn[id]);
    if (info.checkedOn && !info.revisions) verifiedOnly++;
    if (!info.revisions) continue;
    const current = { ...info, ...info.officialText, max: String(info.max) };
    for (const revision of info.revisions) {
      assert.ok(revision.date <= info.checkedOn);
      for (const { field, before, after } of revision.changes) {
        assert.equal(after, current[field], id);
        current[field] = before;
      }
    }
  }
  assert.ok(verifiedOnly > 0);
});

test("v1.0公開時の基準日は公式確認日やゲームの変更履歴に含めない", async () => {
  const catalog = await data.loadCatalog();
  const { entries } = buildCatalog(catalog);
  const sword = await data.loadSkillDetails(entries.get("SM_SWORD").skill);
  assert.equal(sword.baselineOn, "2026-11-29");
  assert.equal(sword.checkedOn, undefined);
  assert.equal(sword.revisions, undefined);
  assert.equal(catalog.changedOn.SM_SWORD, undefined);
  const vigor = await data.loadSkillDetails(entries.get("DK_VIGOR").skill);
  assert.equal(vigor.checkedOn, "2026-12-01");
  assert.equal(vigor.baselineOn, undefined);
});

test("変更日フィルターは日本時間の当日を1日目として集計する", () => {
  const now = Date.parse("2026-12-30T15:00:00Z"); // 12/31 00:00 JST
  assert.equal(matchesPeriod("2026-12-01", "30", now), false);
  assert.equal(matchesPeriod("2026-12-02", "30", now), true);
  assert.equal(matchesPeriod("2026-12-01", "90", now), true);
  assert.equal(matchesPeriod("2027-01-01", "30", now), false);
  assert.equal(matchesPeriod(undefined, "all", now), false);
  assert.equal(matchesPeriod(undefined, "", now), true);
});

function save(n, value) {
  storage.set("ro-skill-planner.shared-slot." + n, JSON.stringify({ job: "knight", build: value, memo: "非公開" }));
}

test("手動セーブした枠だけを公式IDで照合し、不正な保存データは別に数える", async () => {
  const vigor = knight.skills.find(s => s.officialId === "DK_VIGOR");
  const value = plan.encodePlan(plan.changeLevel(plan.emptyPlan(), vigor.id, 3).levels);
  save(9999, value);
  save(3, build(1));
  save(1, value);
  save(9, "3-broken");
  storage.set("dragonknight-planner.v1", value);
  const original = new Map(storage);
  const result = await savedWithSkill("DK_VIGOR");
  assert.deepEqual(result.matches.map(m => [m.n, m.lv]), [[1, 3], [9999, 3]]);
  assert.equal(result.unreadable, 1);
  assert.equal(requests.filter(p => p.endsWith("/jobs/knight.json")).length, 1);
  assert.doesNotMatch(JSON.stringify(result.matches), /非公開/);
  assert.deepEqual(storage, original);
});

test("職業取得エラー時に該当なしと断定せず、再試行できる", async () => {
  save(8, build(2));
  fault.file = "/jobs/knight.json";
  assert.equal((await savedWithSkill("SM_SWORD")).unreadable, 1);
  fault.file = "";
  const { matches } = await savedWithSkill("SM_SWORD");
  assert.equal(matches[0].lv, 2);
  assert.ok(matches[0].href.endsWith("knight.html#slot=8"));
});
