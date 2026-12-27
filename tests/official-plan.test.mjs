import test from "node:test";
import assert from "node:assert/strict";
import { createPlanner, data, fault, load, read, requests, reset, storage } from "./fixture.mjs";

const { readOfficialPlan } = await load("sharing/official-plan.js");
const base = "https://rotool.gungho.jp/character_skill_tree/";
const knight = base + "KNIGHT?";
const druid = base + "DRUID?DR_WERERAPTOR=1&DR_ENRAGE_RAPTOR=5&DR_SHOOTING_FEATHER=5&DR_PREENING=5&DR_SHARPE_EYES=5" +
  "&DR_TRUTH_OF_ICE=1&DR_ICE_TOTEM=5&DR_TRUTH_OF_WIND=1&DR_CUTTING_WIND=5&DR_WIND_BOMB=5&DR_TRUTH_OF_EARTH=1" +
  "&DR_EARTH_FLOWER=5&DR_AROUND_FLOWER=5&DR_NATURE_SHIELD=10&DR_NATURE_LOGIC=10&KR_SHARPEN_GUST=5&KR_SHARPEN_HAIL=3" +
  "&KR_TYPHOON_WING=3&KR_FEATHER_SPRINKLE=5&KR_WIND_VEIL=5&KR_RAPTORIAL_INSTINCT=3&KR_ICE_PILLAR=10&KR_THUNDERING_FOCUS=10" +
  "&KR_THUNDERING_ORB=5&KR_THUNDERING_CALL=5&KR_EARTH_BUD=5&KR_NATURE_VIGOUR=5&KR_NATURE_PROTECTION=5&AT_ROARING_CHARGE=5" +
  "&AT_TERRA_HARVEST=1&AT_GRAVITY_HOLE=5&AT_NATURE_AID=5&AT_NATURE_HARMONY=5&AT_NATURE_RAGE=5&reincarnation=false";

test("公式DRUID実例の34スキルを過不足なく再現し、JobLv上限にはサイトの初期値を使う", async () => {
  const result = await readOfficialPlan(druid);
  assert.equal(result.slug, "druid");
  assert.equal(result.count, 34);
  assert.equal(result.reincarnation, "false");
  const family = await data.loadFamily("druid");
  const plan = createPlanner(family).decodePlan(result.build);
  assert.deepEqual(plan.jobLimits, [70, 70, 65]);
  const query = new URL(druid).searchParams;
  for (const skill of family.skills) {
    assert.equal(plan.levels[skill.id], Number(query.get(skill.officialId)), skill.officialId);
  }
});

test("全21系統の公式パスと各系統のスキルIDは保存番号に変換して復元できる", async () => {
  const routes = JSON.parse(read("data/families.json"));
  assert.ok(routes.length >= 21);
  for (const { slug, official } of routes) {
    const family = await data.loadFamily(slug);
    const planner = createPlanner(family);
    const chosen = family.skills.findLast(skill => !skill.free && !skill.unavailable);
    const { levels } = planner.changeLevel(planner.emptyPlan(), chosen.id, chosen.max);
    const url = new URL(official);
    for (const skill of family.skills) if (levels[skill.id]) url.searchParams.set(skill.officialId, levels[skill.id]);
    const result = await readOfficialPlan(url.href);
    assert.equal(result.slug, slug, result.error);
    assert.deepEqual(planner.decodePlan(result.build).levels, levels);
  }
});

test("公式以外のURL・空値・別ページ・認証情報付き・長すぎるURLを取得前に拒否する", async () => {
  reset();
  for (const value of ["", undefined, 1, null, {}, "javascript:alert(1)", knight + "SM_SWORD=2#test",
    knight.replace("https:", "http:"), knight.replace(".jp/", ".jp.example.org/"),
    knight.replace("//", "//user@"), knight.replace("KNIGHT", "../KNIGHT"), knight + "x".repeat(17000)]) {
    assert.ok((await readOfficialPlan(value)).error);
  }
  assert.deepEqual(requests, []);
});

test("未対応職・不正な指定・前提不足・ポイント超過は部分的に取り込まない", async () => {
  reset();
  storage.set("dragonknight-planner.v1", "3-AAGI");
  assert.match((await readOfficialPlan(base + "OTHER?SM_SWORD=1")).error, /職業/);
  for (const data of ["", "reincarnation=false", "SM_SWORD=1&reincarnation=1", "SM_SWORD=1&SM_SWORD=2",
    "SM_SWORD=2&DR_WERERAPTOR=1", "SM_AUTOBERSERK=1", "SM_SWORD=0", "SM_SWORD=1&jobLv=40"]) {
    assert.ok((await readOfficialPlan(knight + data)).error, data);
  }
  for (const raw of ["", "-1", "01", "1.5", "1e1", "11", "ff"]) {
    assert.match((await readOfficialPlan(knight + "SM_SWORD=" + raw)).error, /スキルLv/);
  }
  assert.match((await readOfficialPlan(knight + "SM_MAGNUM=1")).error, /必要/);
  const family = await data.loadFamily("druid");
  const all = family.skills.filter(s => !s.free && !s.unavailable).map(s => s.officialId + "=" + s.max);
  assert.match((await readOfficialPlan(base + "DRUID?" + all.join("&"))).error, /ポイント/);
  assert.deepEqual([...storage], [["dragonknight-planner.v1", "3-AAGI"]]);
});

test("通信エラー後に同じURLで再試行できる", async () => {
  const url = knight + "SM_SWORD=10&reincarnation=true";
  fault.file = "data/jobs/knight.json";
  try {
    assert.equal((await readOfficialPlan(url)).retry, true);
  } finally {
    fault.file = "";
  }
  const plan = await readOfficialPlan(url);
  assert.equal(plan.build, "3-AAHQ");
  assert.equal(plan.reincarnation, "true");
});

test("公式URLが省略するポイント不要の前提だけを補完し、画面に出ない初期スキルを件数に含めない", async () => {
  for (const [query, auto, spent] of [
    ["BLACKSMITH?MC_INCCARRY=5&MC_PUSHCART=5&BS_HILTBINDING=1&WS_CARTBOOST=1",
      ["MC_CHANGECART", "MC_CARTREVOLUTION"], 12],
    ["ALCHEMIST?AM_REST=1", ["AM_BIOETHICS"], 1],
  ]) {
    const linked = await readOfficialPlan(base + query);
    assert.equal(linked.error, undefined);
    const snapshot = await readOfficialPlan(base + query + auto.map(k => "&" + k + "=1").join("") + "&MC_LOUD=1");
    assert.deepEqual(snapshot, linked);
    const family = await data.loadFamily(linked.slug);
    const planner = createPlanner(family);
    const { levels } = planner.decodePlan(linked.build);
    assert.equal(linked.count, query.split("&").length);
    assert.equal(planner.pointUsage(levels).used.reduce((a,b) => a+b), spent);
    assert.deepEqual(family.skills.filter(s => s.free && levels[s.id]).map(s => s.officialId).sort(), auto.sort());
    assert.match((await readOfficialPlan(base + query + "&" + auto[0] + "=0")).error, /必要/);
  }
  assert.match((await readOfficialPlan(base + "BLACKSMITH?WS_CARTBOOST=1")).error, /必要/);
});
