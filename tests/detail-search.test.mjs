import test from "node:test";
import assert from "node:assert/strict";
import {read} from "./fixture.mjs";
const {filters} = JSON.parse(read("data/view/catalog.json"));
test("凍結の付与だけを抽出し、解除・耐性・使用条件と区別する",()=>{
  for (const code of ["WZ_STORMGUST","MG_FROSTDIVER","WL_JACKFROST"]) assert.ok(filters[code].effect.includes("凍結"));
  for (const code of ["SO_WARMER","AB_LAUDAAGNUS","BD_SIEGFRIED","PR_LEXAETERNA"]) assert.ok(!filters[code].effect?.includes("凍結"));
  assert.deepEqual(filters.MG_FROSTDIVER.element,["水属性"]);
  assert.deepEqual(filters.WZ_STORMGUST.area,["範囲攻撃"]);
  assert.deepEqual(filters.MG_FROSTDIVER.area,["単体攻撃"]);
});
test("複数の装備条件とAP消費・回復を分類する",()=>{
  assert.ok(["両手槍","片手槍"].every(x=>filters.KN_PIERCE.equipment.includes(x)));
  assert.deepEqual(filters.SHC_CROSS_SLASH.ap,["AP回復"]);
  assert.deepEqual(filters.SHC_FATAL_SHADOW_CROW.ap,["AP消費"]);
});

const varies = id => filters[id]?.element?.includes("属性変動") ?? false;
test("暖かい風の対象は基本属性と変動の両方で検索可能",()=>{
  const names = ["CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS","EXORCISM_OF_MALICIOUS_SOUL","FIELD_OF_KIRIN",
    "TALISMAN_OF_BLACK_TORTOISE","TALISMAN_OF_BLUE_DRAGON","TALISMAN_OF_FOUR_BEARING_GOD",
    "TALISMAN_OF_RED_PHOENIX","TALISMAN_OF_SOUL_STEALING","TALISMAN_OF_WHITE_TIGER"];
  assert.deepEqual(Object.keys(filters).filter(id=>id.startsWith("SOA_")&&varies(id)).sort(),names.map(n=>"SOA_"+n).sort());
  for (const id of [...names.map(n=>"SOA_"+n),"SL_SMA","SL_STIN","SL_STUN","SP_SHA","SP_SPA","SP_SWHOO"]) {
    assert.ok(varies(id) && filters[id].element.includes("無属性"),id);
  }
});
test("装備・付与・Lvと別スキル由来の属性を識別し、付与側を攻撃に含めない",()=>{
  const targets = ["EM_ELEMENTAL_BUSTER","GN_CARTCANNON","KO_KAIHOU","NC_ARMSCANNON","TR_METALIC_FURY",
    "TR_RHYTHMICAL_WAVE","TR_SOUNDBLEND","WL_TETRAVORTEX","WM_REVERBERATION",
    "NW_BASIC_GRENADE","NW_GRENADES_DROPPING","NW_HASTY_FIRE_IN_THE_HOLE","NW_MISSION_BOMBARD",
    "KO_HAPPOKUNAI","NJ_KUNAI","SS_FUUMAKOUCHIKU","SS_FUUMASHOUAKU","SS_HITOUAKUMU",
    "SS_KUNAIKAITEN","SS_KUNAIKUSSETSU","SS_KUNAIWAIKYOKU","SH_HYUN_ROKS_BREEZE",
    "SH_HYUN_ROK_CANNON","SH_HYUN_ROK_SPIRIT_POWER","SO_PSYCHIC_WAVE","SU_CN_METEOR","SU_SV_STEMSPEAR"];
  for (const id of targets) assert.ok(varies(id),id);
  for (const id of ["EL_HEATER","NW_GRENADE_FRAGMENT","SH_COLORS_OF_HYUN_ROK","MG_FROSTDIVER","NC_SHAPESHIFT","PR_ASPERSIO"]) {
    assert.ok(filters[id],id);
    assert.equal(varies(id),false,id);
  }
  assert.deepEqual(new Set(filters.SU_SV_STEMSPEAR.element),new Set(["念属性","水属性","風属性","地属性","火属性","属性変動"]));
});
