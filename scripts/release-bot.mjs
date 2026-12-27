// Never run from a pull_request job. Only use the reviewed bootstrap or a deployed main.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";

const repo = "Turgure/ro-skill-no-ki";
const bot = "ro-skill-no-ki-bot[bot]";
const owner = "Turgure";
const site = "https://turgure.github.io/ro-skill-no-ki/";
const oid = /^[0-9a-f]{40}$/;
const digest = /^[0-9a-f]{64}$/;
const one = list => { assert.equal(list.length,1); return list[0]; };
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

export function names(version) {
  assert.match(version,/^v[0-9]+\.[0-9]+(?:\.[0-9]+)?$/);
  return {release:"release/"+version, feature:"feature/prepare-"+version, temp:"automation/prepare-"+version};
}

async function github(path,method="GET",data,optional=false) {
  const res = await fetch("https://api.github.com/repos/"+repo+"/"+path, {
    method, redirect:"error", body:data && JSON.stringify(data),
    headers:{Authorization:"Bearer "+process.env.BOT_TOKEN,Accept:"application/vnd.github+json","Content-Type":"application/json"}
  });
  if (optional && res.status===404) return null;
  if (!res.ok) throw Error(method+" "+path+" "+res.status+" "+(await res.json()).message);
  return res.status===204 ? null : res.json();
}

function verifyPR(pr,head,base,sha) {
  assert.equal(pr.user.login,bot);
  assert.equal(pr.head.repo.full_name,repo);
  assert.equal(pr.base.repo.full_name,repo);
  assert.equal(pr.head.ref,head);
  assert.equal(pr.base.ref,base);
  assert.equal(pr.head.sha,sha);
  assert.match(sha,oid);
}

export function checkWork(pr,c) {
  const {feature,release}=names(c.version);
  verifyPR(pr,feature,release,c.head);
  assert.equal(pr.number,c.work);
  assert.equal(pr.base.sha,c.base);
  assert.equal(pr.merge_commit_sha,c.merge);
  assert.equal(pr.state,"open");
  assert.equal(pr.draft,false);
  assert.equal(pr.mergeable,true);
  assert.equal(pr.mergeable_state,"clean");
}

export function checkPublication(pr,c,sha,tree,hash) {
  verifyPR(pr,names(c.version).release,"main",c.releaseHead);
  assert.equal(pr.merged,true);
  assert.equal(pr.merged_by.login,owner);
  assert.equal(pr.merge_commit_sha,sha);
  assert.match(sha,oid);
  assert.match(c.tree,oid);
  assert.equal(c.tree,tree);
  assert.match(c.hash,digest);
  assert.equal(c.hash,hash);
  assert.ok(Number.isSafeInteger(c.work) && c.work>0);
  for(const key of ["base","head","launch"])assert.match(c[key],oid);
}

export function automation(api=github) {
  const ref = async (name,optional=false) => (await api("git/ref/"+name,"GET",undefined,optional))?.object.sha;
  const branch = name => ref("heads/"+name);
  const create = (name,sha) => api("git/refs","POST",{ref:"refs/"+name,sha});
  const commit = sha => api("git/commits/"+sha);
  const pull = id => api("pulls/"+id);
  const otherPRs = name => api("pulls?state=open&head=Turgure:"+encodeURIComponent(name));
  async function prepare(c) {
    const {feature,release}=names(c.version);
    assert.equal(await branch("main"),c.base);
    assert.equal(await ref("tags/"+c.version,true),undefined);
    assert.equal((await api("git/trees/"+c.tree)).sha,c.tree);
    for(const name of [release,feature]){
      assert.equal((await otherPRs(name)).length,0);
      const existing=await ref("heads/"+name,true);
      if(!existing)await create("heads/"+name,c.base);
      assert.equal(await branch(name),c.base);
    }
    const result=await api("git/commits","POST",{message:c.title,tree:c.tree,parents:[c.base]});
    assert.equal(result.tree.sha,c.tree);
    assert.equal((await api("commits/"+result.sha)).author.login,bot);
    await api("git/refs/heads/"+feature,"PATCH",{sha:result.sha,force:false});
    assert.equal(await branch(feature),result.sha);
    const pr=await api("pulls","POST",{head:feature,base:release,title:c.title,body:c.body});
    verifyPR(pr,feature,release,result.sha);
    console.log(pr.html_url,result.sha);
  }

  async function promote(c,launch) {
    const {feature,release}=names(c.version);
    assert.equal(await branch("main"),c.base);
    assert.equal(await ref("tags/"+c.version,true),undefined);
    assert.equal((await otherPRs(release)).length,0);
    const check=await api("actions/runs/"+c.run);
    assert.equal(check.event,"pull_request");
    assert.equal(check.path,".github/workflows/verify-release.yml");
    assert.equal(check.head_sha,c.head);
    assert.equal(check.conclusion,"success");
    assert.equal(check.run_attempt,c.attempt);
    const job=one((await api("actions/runs/"+c.run+"/jobs")).jobs.filter(j=>j.name==="Verify release candidate (Node 24)"));
    assert.equal(job.id,c.job);
    assert.equal(job.conclusion,"success");
    const planned=await commit(c.merge);
    assert.deepEqual(planned.parents.map(p=>p.sha),[c.base,c.head]);
    assert.equal(planned.tree.sha,c.tree);
    assert.equal((await commit(c.head)).tree.sha,c.tree);
    assert.equal(await branch(feature),c.head);
    assert.equal(await branch(release),c.base);
    checkWork(await pull(c.work),c);
    const result=await api("pulls/"+c.work+"/merge","PUT",{sha:c.head,merge_method:"merge"});
    assert.equal(result.merged,true);
    const merged=await commit(result.sha);
    assert.deepEqual(merged.parents.map(p=>p.sha),[c.base,c.head]);
    assert.equal(merged.tree.sha,c.tree);
    assert.equal(await branch(release),result.sha);
    assert.equal(await branch("main"),c.base);
    const {work,head,base,hash,tree,version}=c;
    const metadata={version,work,head,base,hash,tree,launch,releaseHead:result.sha};
    const pr=await api("pulls","POST",{head:release,base:"main",title:c.title,
      body:c.body+"\n\n<!-- ro-release "+JSON.stringify(metadata)+" -->"});
    verifyPR(pr,release,"main",result.sha);
    console.log(pr.html_url,result.sha);
    await api("pulls/"+pr.number+"/requested_reviewers","POST",{reviewers:[owner]});
  }

  async function cleanup(c) {
    const {feature,temp}=names(c.version);
    for(const [name,expected] of [[feature,c.head],[temp,c.launch]]){
      if(!(await ref("heads/"+name,true)))continue;
      assert.equal((await otherPRs(name)).length,0);
      if(name===temp){
        const diff=await api("compare/"+c.base+"..."+expected);
        assert.equal(one(diff.files).filename,".github/workflows/prepare-release.yml");
        assert.equal(diff.merge_base_commit.sha,c.base);
        const runs=await api("actions/runs?branch="+encodeURIComponent(name)+"&per_page=100");
        assert.equal(runs.total_count,runs.workflow_runs.length);
        assert.ok(runs.workflow_runs.some(r=>r.head_sha===expected && r.conclusion==="success"));
        assert.ok(runs.workflow_runs.every(r=>r.status==="completed"));
      }
      assert.equal((await api("pulls?state=open&base="+encodeURIComponent(name))).length,0);
      const info=await api("branches/"+encodeURIComponent(name));
      assert.equal(info.protected,false);
      assert.equal(info.commit.sha,expected);
      assert.equal(await branch(name),expected);
      await api("git/refs/heads/"+name,"DELETE");
      console.log("Deleted",name);
    }
  }

  async function finish(sha,hash,live=checkLive) {
    const matches=(await api("commits/"+sha+"/pulls")).filter(p=>p.merge_commit_sha===sha &&
      p.user.login===bot && p.base.ref==="main" && p.head.ref.startsWith("release/"));
    if(!matches.length){console.log("No managed release for this commit");return;}
    const pr=await pull(one(matches).number);
    const c=JSON.parse(pr.body.match(/<!-- ro-release (\{[^\n]+\}) -->/)?.[1]??"null");
    assert.ok(c,"Missing release manifest");
    checkPublication(pr,c,sha,(await commit(sha)).tree.sha,hash);
    assert.equal(await branch("main"),sha);
    const source=await commit(pr.head.sha);
    assert.equal(source.tree.sha,c.tree);
    assert.deepEqual(source.parents.map(p=>p.sha),[c.base,c.head]);
    const work=await pull(c.work);
    const {feature,release}=names(c.version);
    verifyPR(work,feature,release,c.head);
    assert.ok(work.merged && work.merge_commit_sha===pr.head.sha && work.merged_by.login===bot);
    await live(c.version,sha);
    assert.equal(await branch("main"),sha);
    const tag="tags/"+c.version;
    const existing=await ref(tag,true);
    if(!existing)await create(tag,pr.head.sha);
    assert.equal(await ref(tag),pr.head.sha,"Refusing to move existing tag");
    console.log("Published",c.version,pr.head.sha);
    const comparison=await api("compare/"+c.head+"..."+sha);
    assert.equal(comparison.merge_base_commit.sha,c.head,"Not an ancestor; preserve branches");
    await cleanup(c);
  }
  return {prepare,promote,finish};
}

async function checkLive(version,sha) {
  for(let i=0;i<12;i++){
    try{
      const read=async path=>{
        const res=await fetch(site+path+"?deploy="+sha+"-"+i,{redirect:"error",signal:AbortSignal.timeout(10000)});
        assert.ok(res.ok);
        return res.text();
      };
      const home=await read("");
      const history=await read("pages/history.html");
      assert.ok(home.includes('data-release="'+version+'"'));
      assert.equal(history.match(/<summary><strong>(v[\d.]+)/)?.[1],version);
      assert.equal(JSON.parse(await read("api/v1/jobs.json")).dataVersion,version);
      return;
    }catch(error){if(i===11)throw error;await pause(10000);}
  }
}

export async function run() {
  const {GITHUB_REPOSITORY,GITHUB_REF,GITHUB_SHA,BOT_MODE,PLAN,SITE_HASH}=process.env;
  assert.equal(GITHUB_REPOSITORY,repo);
  assert.match(GITHUB_SHA,oid);
  const botActions=automation();
  if(BOT_MODE==="finish"){
    assert.equal(GITHUB_REF,"refs/heads/main");
    return botActions.finish(GITHUB_SHA,SITE_HASH);
  }
  const c=JSON.parse(PLAN);
  assert.equal(GITHUB_REF,"refs/heads/"+names(c.version).temp);
  assert.match(c.base,oid);
  assert.match(c.tree,oid);
  assert.match(c.hash,digest);
  assert.ok(["prepare","promote"].includes(BOT_MODE));
  return botActions[BOT_MODE](c,GITHUB_SHA);
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await run();
