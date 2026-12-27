import {test, expect, tree, click, level, save, shared} from "./helpers.mjs";

async function setup(page,mode="files") {
  await page.addInitScript(mode=>{
    const original = CanvasRenderingContext2D.prototype.fillText;
    window.drawn = [];
    window.posts = [];
    CanvasRenderingContext2D.prototype.fillText = function(...args) {
      window.drawn.push(args[0]);
      return original.apply(this,args);
    };
    Object.defineProperties(navigator,{
      canShare:{ value: data=>!data.files || (mode!=="text" && !(data.url && mode==="reject")) },
      share:{value:async ({text,url,files})=>{
        const file=files?.[0];
        if(mode==="cancel")throw new DOMException("cancel","AbortError");
        window.posts.push({text,url,name:file?.name,type:file?.type,size:file?.size});
      }}
    });
  },mode);
  await tree(page);
}
async function preview(page) {
  await click(page,"more-toggle");
  await click(page,"share-native");
  await expect(page.locator("#image-dialog")).toBeVisible();
}
test("@all 初期設定で全体表示を添付し、現在の配分の画像と本番URLを渡す",async({page})=>{
  await setup(page);
  await level(page,2);
  await save(page,3,"非公開メモ");
  await level(page,4);
  await preview(page);
  await expect(page.locator("#attach-overview")).toBeChecked();
  const image=page.locator("#image-preview");
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("alt",/剣修練 Lv 4/);
  const drawn=await page.evaluate(()=>window.drawn);
  expect(drawn).toContain("Lv 0");
  expect(drawn).toContain("剣修練");
  expect(drawn.join(" ")).not.toContain("非公開メモ");
  expect(await image.evaluate(i=>i.naturalWidth>1000 && i.naturalHeight<=4096 && i.getBoundingClientRect().right<=innerWidth)).toBe(true);
  expect(await page.locator("#image-dialog a[download],#export-image").count()).toBe(0);
  expect(await page.evaluate(()=>window.posts)).toEqual([]);
  await click(page,"image-send");
  await expect(page.locator("#image-dialog")).toBeHidden();
  const posts=await page.evaluate(()=>window.posts);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({url:shared(4),type:"image/png",name:"すきるの樹-ドラゴンナイト.png"});
  expect(posts[0].size).toBeGreaterThan(1000);
  expect(JSON.stringify(posts)).not.toContain("非公開メモ");
  await expect(image).not.toHaveAttribute("src",/blob:/);
  await click(page,"more-toggle");
  await expect(page.locator("#more-panel #attach-overview")).toHaveCount(0);
});
test("@all ファイル非対応でも通常共有できる",async({page})=>{
  await setup(page,"text");
  await click(page,"more-toggle");
  await expect(page.locator("#image-option")).toBeHidden();
  await click(page,"share-native");
  expect(await page.evaluate(()=>window.posts.length)).toBe(1);
  await expect(page.locator("#image-dialog")).toBeHidden();
});
test("画像とURLの同時共有を拒否されたら再確認し、画像なしで送れる",async({page})=>{
  await setup(page,"reject");
  await level(page,3);
  await preview(page);
  await expect(page.locator("#image-send")).toHaveText("画像なしで共有");
  expect(await page.evaluate(()=>window.posts)).toEqual([]);
  await click(page,"image-send");
  expect(await page.evaluate(()=>window.posts[0].url)).toBe(shared(3));
  expect(await page.evaluate(()=>window.posts[0].name)).toBeUndefined();
});
test("キャンセルで送信せず、再度開くと新しい配分を描画する",async({page})=>{
  await setup(page,"cancel");
  await level(page,3);
  await preview(page);
  await click(page,"image-send");
  await expect(page.locator("#image-send")).toBeEnabled();
  await page.locator("#image-dialog form button").click();
  await level(page,5);
  await preview(page);
  await expect(page.locator("#image-preview")).toHaveAttribute("alt",/剣修練 Lv 5/);
  expect(await page.evaluate(()=>window.posts)).toEqual([]);
});

test("@all プレビューで画像を外せて、次の共有は画像ありで始まる",async({page})=>{
  await setup(page);
  await level(page,4);
  await preview(page);
  const option=page.locator("#attach-overview");
  const image=page.locator("#image-preview");
  await expect(option).toBeChecked();
  await expect(image).toBeVisible();
  await option.uncheck();
  await expect(image).toBeHidden();
  await expect(page.locator("#image-send")).toHaveText("画像なしで共有");
  await option.check();
  await expect(image).toBeVisible();
  await option.uncheck();
  await click(page,"image-send");
  await expect(page.locator("#image-dialog")).toBeHidden();
  const posts=await page.evaluate(()=>window.posts);
  expect(posts).toHaveLength(1);
  expect(posts[0].url).toBe(shared(4));
  expect(posts[0].name).toBeUndefined();
  await preview(page);
  await expect(option).toBeChecked();
  await expect(image).toBeVisible();
});
