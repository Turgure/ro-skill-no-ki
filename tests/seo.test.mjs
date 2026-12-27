import test from "node:test";
import assert from "node:assert/strict";
import { read } from "./fixture.mjs";

test("本番の正規URLとサイトマップは同一で、環境名や構成を含めない", () => {
  const production = process.env.RO_TEST_ENV === "production";
  const paths = ["index.html","pages/skills.html","pages/api.html","pages/history.html",
    ...JSON.parse(read("data/families.json")).map(({slug})=>"pages/tree/"+slug+".html")];
  const urls = paths.map(p => "https://turgure.github.io/ro-skill-no-ki/" + (p === "index.html" ? "" : p));
  if (production) {
    assert.deepEqual([...read("sitemap.xml").matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),urls);
  } else assert.throws(()=>read("sitemap.xml"));
  const descriptions = new Set();
  for (const [i,path] of paths.entries()) {
    const html=read(path);
    descriptions.add(html.match(/<meta name="description" content="([^"]+)"/)[1]);
    assert.equal((html.match(/noindex/g) ?? []).length,production ? 0 : 1);
    assert.equal(html.includes('rel="canonical"'),production);
    if (production) assert.ok(html.includes('rel="canonical" href="'+urls[i]+'"'));
    if (path.includes("tree/")) assert.match(html,/<title>.+のスキルツリー｜RO スキルシミュレータ/);
  }
  assert.equal(descriptions.size,paths.length);
  const home = read("index.html");
  assert.match(home, /<footer[^>]*>[\s\S]*?更新履歴[\s\S]*?<\/nav>\s*<section class="planner-guide">\s*<h2>ROのスキルシミュレーター/);
  assert.equal(home.match(/class="planner-guide"/g).length, 1);
  for (const path of paths.slice(1)) assert.doesNotMatch(read(path), /class="planner-guide"/);
});
