import assert from "node:assert/strict";
import test from "node:test";
import {automation,checkWork,names} from "../scripts/release-bot.mjs";

const sha="1".repeat(40), other="2".repeat(40);
const c={version:"v1.9",work:18,base:"3".repeat(40),head:"4".repeat(40),
  releaseHead:"5".repeat(40),tree:"6".repeat(40),hash:"7".repeat(64),launch:"8".repeat(40),merge:"9".repeat(40)};
const bot="ro-skill-no-ki-bot[bot]";
const repo={full_name:"Turgure/ro-skill-no-ki"};
const {feature,release,temp}=names(c.version);
const work={number:18,user:{login:bot},head:{repo,ref:feature,sha:c.head},base:{repo,ref:release,sha:c.base},
  state:"open",draft:false,mergeable:true,mergeable_state:"clean",merge_commit_sha:c.merge};
test("作業PRの自動マージは検証したBot・リポジトリ・ブランチ・SHAに限定",()=>{
  checkWork(work,c);
  for(const change of [{user:{login:"dependabot[bot]"}},{base:{...work.base,ref:"main"}},
      {base:{...work.base,sha:other}},{head:{...work.head,sha:other}},{head:{...work.head,repo:{full_name:"fork/fork"}}},
      {merge_commit_sha:other},{draft:true},{mergeable_state:"blocked"},{mergeable_state:"unstable"},{mergeable:false}])
    assert.throws(()=>checkWork({...work,...change},c));
  assert.throws(()=>names("v1.9/../main"));
});

function fixture({tag,branch=c.launch}={}) {
  const changes=[];
  const pr={number:19,user:{login:bot},head:{repo,ref:release,sha:c.releaseHead},base:{repo,ref:"main"},
    merge_commit_sha:sha,merged:true,merged_by:{login:"Turgure"},body:"<!-- ro-release "+JSON.stringify(c)+" -->"};
  const data={
    ["commits/"+sha+"/pulls"]:[pr],"pulls/19":pr,
    ["git/commits/"+sha]:{tree:{sha:c.tree}},
    ["git/commits/"+c.releaseHead]:{tree:{sha:c.tree},parents:[{sha:c.base},{sha:c.head}]},
    "git/ref/heads/main":{object:{sha}},"pulls/18":{...work,merged:true,merged_by:{login:bot},merge_commit_sha:c.releaseHead},
    ["compare/"+c.head+"..."+sha]:{merge_base_commit:{sha:c.head}},
    ["git/ref/heads/"+feature]:{object:{sha:c.head}},["git/ref/heads/"+temp]:{object:{sha:branch}},
    ["compare/"+c.base+"..."+c.launch]:{merge_base_commit:{sha:c.base},files:[{filename:".github/workflows/prepare-release.yml"}]}
  };
  const api=async(path,method="GET",body)=>{
    if(method!=="GET"){
      changes.push([method,path,body]);
      if(method==="POST")tag=body.sha;
    }else if(path==="git/ref/tags/v1.9")return tag?{object:{sha:tag}}:null;
    else if(path.startsWith("branches/"))return {protected:false,commit:{sha:path.includes("feature")?c.head:branch}};
    else if(path.startsWith("pulls?"))return [];
    else if(path.startsWith("actions/runs?"))return {total_count:1,workflow_runs:[{head_sha:c.launch,conclusion:"success",status:"completed"}]};
    else {assert.ok(path in data,path);return data[path];}
  };
  return {changes,finish:automation(api).finish,pr};
}

test("公開確認後だけ公開PRの元のSHAにタグを作り、作業用と一時ブランチだけを削除",async()=>{
  const {finish,changes}=fixture();
  await finish(sha,c.hash,async version=>{assert.equal(version,c.version);assert.deepEqual(changes,[]);});
  assert.deepEqual(changes,[["POST","git/refs",{ref:"refs/tags/v1.9",sha:c.releaseHead}],
    ["DELETE","git/refs/heads/"+feature,undefined],["DELETE","git/refs/heads/"+temp,undefined]]);
});
test("公開確認失敗・配信内容不一致・異なる既存タグ・マージ元の変更では書き込まない",async()=>{
  for(const reason of ["live","hash","tag","head"]){
    const {finish,changes,pr}=fixture({tag:reason==="tag"?other:undefined});
    if(reason==="head")pr.head.sha=other;
    await assert.rejects(finish(sha,reason==="hash"?"0".repeat(64):c.hash,async()=>{if(reason==="live")throw Error("not ready");}));
    assert.deepEqual(changes,[]);
  }
});
test("同じタグを再作成せず、先端が変更された一時ブランチを残す",async()=>{
  const {finish,changes}=fixture({tag:c.releaseHead,branch:other});
  await assert.rejects(finish(sha,c.hash,async()=>{}));
  assert.deepEqual(changes,[["DELETE","git/refs/heads/"+feature,undefined]]);
});
