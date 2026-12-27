import test from "node:test";
import assert from "node:assert/strict";
import { createPlanner, data, load, plan, read } from "./fixture.mjs";

const { createEditHistory } = await load("tree/edit-history.js");
const { shareURL, linkBuild } = await load("sharing/plan-sharing.js");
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
      const url = new URL(shareURL(job, build));
      assert.ok(url.pathname.endsWith("/pages/tree/" + job + ".html"));
      assert.equal(url.search, "");
      assert.equal(linkBuild(url.hash), build);
      assert.deepEqual(p.decodePlan(linkBuild(url.hash)).jobLimits, limits);
      assert.equal(linkBuild("#" + job + ":" + build), null);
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
      assert.equal(linkBuild("#" + id + ":" + value), null);
    }
  }
  for (const hash of ["", "#slot=10", "#build=1-" + "0".repeat(57), "#AAGI。", "knight:3-AAGI"]) {
    assert.equal(linkBuild(hash), null);
  }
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
    const ids = ["open-saves", "retry-slots", "save-memo", "save-modes", "mode-save", "mode-load",
      "load-actions", "discard-memo", "slot-management", "cancel-action", "confirm-action", "tree-save-actions", "write-slot", "mode-manage", "memo-preview", "load-slot", "copy-slot", "copy-options", "copy-target", "copy-actions", "cancel-copy", "confirm-copy", "delete-slot", "menu-backup", "backup-dialog"];
    for (const id of ["tree-save-actions", "load-actions"]) {
      const section = html.split('id="' + id + '"')[1].split("</div>")[0];
      assert.equal(section.match(/<button\b/g)?.length, 1, id);
    }
    assert.match(html, /<label for="copy-target">複製先.*<\/label>\s*<input id="copy-target"[^>]+inputmode="numeric"/, path);
    for (const id of ["save-number", "copy-target"]) {
      assert.match(html, new RegExp('<input id="' + id + '"[^>]*maxlength="4"'), path);
    }
    ids.push("save-number", "save-number-field", "more-toggle", "more-panel", "slot-sort", "slot-search", "save-first", "plan-state");
    const nav = html.match(/<nav[^>]+id="family-nav"[\s\S]*?<\/nav>/)[0];
    assert.doesNotMatch(nav, /id="(?:menu-backup|url-copy|reset)"/, path);
    const panel = html.match(/<div id="more-panel"[^>]*hidden[\s\S]*?<\/div>/)[0];
    assert.match(panel, /id="menu-backup"/, path);
    if (path === "index.html" || path.includes("tree/")) {
      ids.push("menu-official", "official-import", "official-url", "official-status");
      const trigger = /id="menu-official"[^>]*aria-controls="official-import"[^>]*>[\s\S]*?公式URLから読み込む<\/button>/;
      if (path === "index.html") {
        assert.doesNotMatch(panel, /id="menu-official"/);
        assert.match(html.match(/<div class="job-toolbar">[\s\S]*?<\/div>/)[0], trigger);
      } else assert.match(panel, trigger, path);
      assert.match(html, /<dialog id="official-import"/, path);
      assert.doesNotMatch(html, /<details id="official-import"/, path);
    } else assert.doesNotMatch(html, /id="(?:menu-official|official-import)"/, path);
    assert.doesNotMatch(html, /id="(?:compare-slot|new-slot|save-name|home-backup|open-backup)"/);
    assert.doesNotMatch(html, /id="code-(?:copy|output)"|URLまたはコードを貼り付け/);
    assert.doesNotMatch(html, /id="(?:open-share|share-dialog|url-output|share-import|share-input|share-export)"|共有用URLを貼り付け/);
    if (path.includes("tree/")) {
      assert.match(html, /スマホで長押しすると、変更前にポイントと影響を確認できます。長押し後は指を離してもLvは変わりません/);
      ids.push("impact", "impact-close", "open-comparison", "comparison-body", "source-a", "source-b", "url-a", "url-b", "paste-a", "paste-b", "comparison-swap");
      assert.doesNotMatch(html, /id="share-(?:note|toggle)"|端末で共有/);
      ids.push("url-copy", "share-native", "share-status", "comparison", "comparison-toggle", "comparison-end", "comparison-list", "comparison-help");
      assert.match(panel, /<button type="button" id="url-copy" disabled>[\s\S]*?URLをコピー/);
      assert.match(panel, /id="url-copy"[\s\S]*?URLをコピー<\/button>\s*<button type="button" id="share-native" hidden>[\s\S]*?<\/svg>共有<\/button>/);
      assert.doesNotMatch(html, /id="share-x"|Xに投稿/);
      assert.match(html, /id="share-status" role="status"/);
      ids.push("open-overview", "tree-overview", "overview-map", "overview-preview", "draft-conflict", "draft-use-current", "draft-use-other");
      assert.match(html, /別のタブ.*このタブの自動保存を一時停止/);
      assert.match(html, /セーブ・ロード.*このタブの構成を空き枠に保存/);
      assert.match(html, /id="draft-use-other"[^>]*>別のタブの構成を読み込む</);
      assert.match(html, /id="draft-use-current"[^>]*>このタブの構成で上書きする</);
    }
    if (path === "index.html") {
      assert.doesNotMatch(html, /home-saves|id="saved-(?:list|filter|count|retry|note|title)"/);
      ids.push("resume", "resume-name", "slot-count", "job-selection");
      assert.doesNotMatch(html.replaceAll("<wbr>", ""), /共有URLを読み込む/);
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

test("全職業の全体表示ボタンは固定ヘッダーに1つだけ置き、ツリー以外には表示しない", () => {
  const styles = read("assets/css/navigation.css");
  assert.match(styles, /\.masthead\s*\{[^}]*position:\s*sticky[^}]*top:\s*0/);
  for (const { slug } of families) {
    const html = read("pages/tree/" + slug + ".html");
    const header = html.match(/<header class="masthead">([\s\S]*?)<\/header>/)?.[1] ?? "";
    assert.equal(html.split('id="open-overview"').length - 1, 1, slug);
    assert.match(header, /<button[^>]*id="open-overview"[^>]*aria-controls="tree-overview"[^>]*>/, slug);
    assert.ok(header.indexOf('id="open-overview"') < header.indexOf('id="theme-toggle"'), slug);
  }
  for (const path of ["index.html", "pages/history.html", "pages/skills.html"]) {
    assert.ok(!read(path).includes('id="open-overview"'), path);
  }
});

test("全体表示の狭い行間でも接続線は隣の行に入り込まず、中間のカードを迂回する", async () => {
  const { localDetour } = await load("tree/connection-geometry.js");
  const from = { left:10, right:110, width:100, top:10, bottom:28 };
  const to = { ...from, top:56, bottom:74 };
  const tracks = new Map();
  for (let n = 0; n < 4; n++) {
    const path = localDetour(from, to, 10, tracks, 5);
    assert.equal(path.length, 6);
    assert.ok(path[1].y > 28 && path[1].y < 33);
    assert.ok(path[2].x < from.left || path[2].x > from.right);
    assert.ok(path[3].y > 51 && path[3].y < 56);
  }
});

test("スマホの全体表示は7列と残りポイントを維持し、画面高に合わせてもタップ領域に下限を設ける", () => {
  const css = read("assets/css/tree.css").split("body:has(#tree-overview[open])")[1].split("@media (min-width: 60rem)")[0];
  for (const rule of [
    /--row-pitch:[^;]*100dvh[^;]*var\(--overview-jobs\)[^;]*var\(--overview-rows\)/,
    /--row-height: clamp\(1\.75rem, [^;]*var\(--row-pitch\)/,
    /--icon-size: clamp\(18px, [^;]*24px\)/,
    /grid-template-columns: repeat\(7, minmax\(0, 1fr\)\)/,
    /grid-auto-rows: var\(--row-height\)/,
    /\.overview-balance\s*\{[^}]*display: block/,
  ]) assert.ok(rule.test(css), String(rule));
});

test("ツリーのセーブ・ロードは文字で表示し、その他の操作は別にまとめる", () => {
  for (const { slug } of families) {
    const html = read("pages/tree/" + slug + ".html");
    const header = html.match(/<header class="masthead">([\s\S]*?)<\/header>/)[1];
    const panel = header.match(/<div id="more-panel"[\s\S]*?<\/div>/)[0];
    const bar = header.replace(panel, "").replace(/<nav[\s\S]*?<\/nav>/, "");
    for (const id of ["undo", "redo", "theme-toggle", "family-toggle"]) {
      assert.ok(bar.includes('id="' + id + '"'), slug + " " + id);
    }
    for (const [id, label] of [["open-overview", "全体表示"], ["open-saves", "セーブ・ロード"], ["more-toggle", "その他の操作"]]) {
      const button = bar.split('id="' + id + '"')[1].split("</button>")[0];
      assert.ok(button.includes('aria-label="' + label + '"') && button.includes('title="' + label + '"'), slug);
      if (id === "open-saves") {
        assert.match(button, />セーブ<span[^>]*>・<\/span>ロード</, slug);
        assert.doesNotMatch(button, /<svg/, slug);
        continue;
      }
      assert.match(button, />\s*<svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>\s*$/, slug);
    }
    assert.match(panel, /id="url-copy"[\s\S]*id="menu-official"[\s\S]*id="open-comparison"[\s\S]*id="menu-backup"[\s\S]*id="reset"/, slug);
    assert.equal(html.split('id="reset"').length, 2, slug);
  }
  for (const path of ["index.html", "pages/skills.html", "pages/history.html"]) {
    const html = read(path);
    assert.ok(!html.includes('id="reset"'), path);
    assert.doesNotMatch(html, /id="(?:url-copy|share-native|share-x|open-comparison|open-diagnosis|impact|comparison|share-status)"/, path);
  }
});

test("セーブ・ロード・管理は共通の高さを使い、長い内容はタブの下だけでスクロールする", () => {
  const css = read("assets/css/dialogs.css");
  assert.match(css, /#saves-dialog:has\(#save-body:not\(\[hidden\]\)\)\s*\{[^}]*\sheight:\s*min\([\d.]+rem,\s*calc\(100dvh - 2rem\)\)/);
  assert.match(css, /#save-fields\s*\{[^}]*overflow-y:\s*auto/);
  for (const path of ["index.html", "pages/skills.html", "pages/history.html",
    ...families.map(({ slug }) => "pages/tree/" + slug + ".html")]) {
    const dialog = read(path).split('id="saves-dialog"')[1].split("</dialog>")[0];
    const [fixed, fields] = dialog.split('id="save-fields"');
    assert.match(fixed, /id="saves-title"[\s\S]*id="save-modes"[\s\S]*id="mode-manage"/, path);
    assert.match(fields, /id="save-filter"[\s\S]*id="save-slot"[\s\S]*id="save-memo"[\s\S]*id="slot-management"/, path);
  }
});

test("保存画面の入口は文字で示し、セーブとロードのタブに逆向きの矢印を表示する", () => {
  function icon(html, id) {
    const button = html.split('id="' + id + '"')[1].split("</button>")[0];
    assert.match(button, /<svg[^>]*aria-hidden="true"/, id);
    return button.match(/<svg[^>]*>(.*?)<\/svg>/s)[1];
  }
  for (const path of ["index.html", "pages/skills.html", "pages/history.html",
    ...families.map(({ slug }) => "pages/tree/" + slug + ".html")]) {
    const html = read(path);
    const trigger = html.split('id="open-saves"')[1].split("</button>")[0];
    assert.doesNotMatch(trigger, /<svg/, path);
    assert.match(trigger, path === "index.html" ? />保存した構成</ : />セーブ<span[^>]*>・<\/span>ロード</, path);
    const save = icon(html, "mode-save"), load = icon(html, "mode-load");
    assert.match(save, /M12 3v12/, path);
    assert.match(load, /M12 15V3/, path);
    assert.equal(save.split("M4 15")[1], load.split("M4 15")[1], path);
    assert.match(load, /M4 15v4/, path);
    if (path.includes("tree/")) assert.doesNotMatch(html, /しおりのアイコン/, path);
  }
});


test("全職業で構成比較は単独のパネルを開き、診断メニューや切り替えタブを表示しない", () => {
  for (const { slug } of families) {
    const html = read("pages/tree/" + slug + ".html");
    assert.doesNotMatch(html, /構成を診断|構成診断|診断終了|open-diagnosis|tab-diagnosis|diagnosis-results|tab-comparison|analysis-switch/, slug);
    assert.match(html, /id="open-comparison" aria-controls="comparison"/, slug);
    assert.match(html, /<section id="comparison" aria-label="構成比較" hidden>/, slug);
    assert.doesNotMatch(html, /仮保存|比較基準|基準に戻す|基準を更新|構成を基準にする|id="baseline-/, slug);
    assert.match(html, /id="comparison-end"[^>]*aria-label="構成比較を閉じる"[^>]*>\s*<svg aria-hidden="true"/, slug);
    assert.match(html, /<div id="comparison-body">\s*<div class="comparison-sources">/, slug);
  }
});
