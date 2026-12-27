import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./fixture.mjs";
const {imagePlan} = await load("./sharing/plan-image.js");

test("共有画像の全体表示は空きセル・未習得・前提を維持し、保存情報と比較相手を除外する", () => {
  const family = {name:"ドラゴンナイト", jobs:[{name:"ソードマン"},{name:"ナイト"}], memo:"非公開"};
  const layout = [[{id:0,slot:2,name:"剣修練",officialId:"SM_SWORD",memo:"非公開",prerequisites:[]}],
    [{id:1,slot:8,name:"槍修練",officialId:"KN_SPEARMASTERY",prerequisites:[[0,3]]}]];
  const state = {levels:[4,0], memo:"非公開", number:333,second:{levels:[7,5]}};
  const plan = imagePlan(family, layout, state,[45,69],7);
  state.levels[0] = 0;
  assert.deepEqual(plan, {job:"ドラゴンナイト",columns:7,groups:[
    {job:"ソードマン",remaining:45,skills:[{id:0,slot:2,name:"剣修練",officialId:"SM_SWORD",level:4,prerequisites:[]}]},
    {job:"ナイト",remaining:69,skills:[{id:1,slot:8,name:"槍修練",officialId:"KN_SPEARMASTERY",level:0,prerequisites:[[0,3]]}]},
  ]});
});
