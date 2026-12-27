import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const templates = join(project, "source/templates");
const site = join(project, process.argv.includes("--site") ? "_site" : "dist");

function escapeHTML(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function render(name, fields = {}) {
  const template = readFileSync(join(templates, name + ".tpl"), "utf8");
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(fields, key)) throw new Error(name + ": missing " + key);
    return fields[key];
  });
}

function menu(groups, root, selected) {
  const sections = [];
  for (const careers of groups.values()) {
    const group = escapeHTML(careers[0].route[0]) + "系";
    const single = careers.length === 1;
    const prefix = single ? '<span class="menu-family-name">' + group + '</span> › ' : "";
    const links = careers.map(({ slug, name }) => {
      const current = selected === slug ? ' aria-current="page"' : "";
      return `<a class="family-link" href="${root}pages/tree/${slug}.html"${current}>${prefix}<strong>${escapeHTML(name)}</strong></a>`;
    }).join("\n");
    const open = careers.some(job => job.slug === selected) ? " open" : "";
    sections.push(single ? links
      : `<details class="menu-family-group" name="menu-family"${open}><summary>${group}</summary>\n${links}\n</details>`);
  }
  return sections.join("\n");
}

const pageStyles = {
  home: ["home"],
  history: ["history"],
  tree: ["skill-detail", "tree"],
  skills: ["skill-detail", "catalog"],
};

function stylesheets(page, root) {
  const styles = ["base", "navigation", "dialogs", "feedback", ...(pageStyles[page] ?? [])];
  return styles.map(name => `  <link rel="stylesheet" href="${root}assets/css/${name}.css${name === "dialogs" ? "?view=url" : ""}">`).join("\n");
}

function careerCards(groups, output) {
  const portraits = JSON.parse(readFileSync(join(project, "source/config/job-portraits.json"), "utf8"));
  const sections = [];
  for (const careers of groups.values()) {
    const cards = careers.map(({ slug, name, route }) => {
      const portrait = portraits[slug];
      if (!portrait || !existsSync(join(output, "assets/images/jobs", portrait))) throw new Error("Missing portrait: " + slug);
      return `<a class="career" href="pages/tree/${slug}.html">
          <img src="assets/images/jobs/${portrait}" alt="" width="100" height="100">
          <span><strong>${escapeHTML(name)}</strong><small>${escapeHTML(route.join(" › "))}</small></span>
        </a>`;
    });
    // Keep the paired classes side by side even on a narrow screen.
    const pair = careers.findIndex(job => job.slug === "bard" || job.slug === "kagerou");
    if (pair >= 0) {
      cards.splice(pair, 2, '<div class="career-pair">' + cards.slice(pair, pair + 2).join("\n") + '</div>');
    }
    sections.push(`      <section><h3>${escapeHTML(careers[0].route[0])}系</h3><div class="career-list">
        ${cards.join("\n        ")}
      </div></section>`);
  }
  return sections.join("\n");
}

export function renderPages(output, environment, check = false, extraFooter = () => "", extraPages = []) {
  if (!["development", "production"].includes(environment)) throw new Error("Invalid APP_ENV");
  const families = JSON.parse(readFileSync(join(output, "data/families.json"), "utf8"));
  const jobs = JSON.parse(readFileSync(join(output, "data/jobs.json"), "utf8"));
  const groups = new Map();
  for (const family of families) {
    if (!/^[a-z_]+$/.test(family.slug)) throw new Error("Invalid job identifier");
    family.name = jobs[family.jobId].name;
    family.route = family.routeIds.map(id => jobs[id].name);
    const group = family.routeIds[0];
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(family);
  }

  const history = render("pages/history");
  const [, release, headline = ""] = history.match(/<summary>\s*<strong>(v\d+\.\d+(?:\.\d+)?)(?:[｜|\s]+([^<]*))?<\/strong>/u) ?? [];
  if (!release) throw new Error("更新履歴の先頭にバージョンが必要です");
  const pages = new Map();
  function add(path, page, title, description, job, extra) {
    const root = path.includes("/") ? "../".repeat(path.split("/").length - 1) : "./";
    const home = page === "home";
    const menuImport = home || job ? render("partials/official-button") : "";
    const saveButton = render("partials/save-button", {
      saveAttributes: home ? " hidden" : ' aria-label="セーブ・ロード" title="セーブ・ロード"',
      saveLabel: home ? '<span>保存した構成<span id="slot-count"></span></span>'
        : '<span>セーブ<span class="save-separator">・</span>ロード</span>',
    });
    const data = ["data/jobs.json"];
    if (job) {
      const layout = "data/view/trees/" + job.slug + ".json?v=rules";
      data.push("data/jobs/" + job.slug + ".json", layout);
    } else if (page === "skills") {
      data.push("data/view/catalog.json?v=rules", "data/skill-users.json", "data/skill-categories.json");
    }
    pages.set(path, render("layout", {
      root, environment, page, release, styles: stylesheets(page, root), extraFooter: extraFooter(root),
      title: escapeHTML(title),
      description: escapeHTML(description),
      preload: (extra?.head(root) ?? "") + data.map(path => `  <link rel="preload" href="${root}${path}" as="fetch" crossorigin>\n`).join(""),
      jobAttribute: job ? ` data-job="${job.slug}"` : "",
      familyTitle: job ? `<span id="family-title">${escapeHTML(job.name)}</span>` : "",
      skillsCurrent: page === "skills" ? ' aria-current="page"' : "",
      official: escapeHTML(job?.official ?? "https://rotool.gungho.jp/character_skill_tree/"),
      menu: menu(groups, root, job?.slug),
      menuShare: job ? render("partials/share-button", { menuImport }) : "",
      menuReset: job ? render("partials/reset-button") : "",
      controls: home ? "" : render("partials/controls", {
        saveButton, actions: job ? render("partials/actions") : "", overview: job ? render("partials/overview-button") : "",
      }),
      content: extra ? extra.body(root) : home ? render("pages/home", { release, headline, saveButton, menuImport, careers: careerCards(groups, output) })
        : page === "history" ? history : render("pages/" + page, { jobName: job ? escapeHTML(job.name) : "" }),
      dialogs: render("partials/dialogs") + (menuImport ? render("partials/official-dialog") : ""),
    }));
  }

  add("index.html", "home", "すきるの樹｜RO",
    "すきるの樹は、日本版ラグナロクオンラインのスキル構成を試せるサイトです。職業別のスキルツリーで習得条件を確認し、作成した構成を保存・共有できます。");
  add("pages/skills.html", "skills", "スキルDB｜すきるの樹", "ラグナロクオンラインのスキルを名前、説明文、職業や使用者から検索できます。");
  add("pages/history.html", "history", "更新履歴｜すきるの樹", "すきるの樹の機能追加、使い方の変更、スキル情報の更新履歴です。");
  for (const job of families) {
    add(`pages/tree/${job.slug}.html`, "tree", job.name + "｜すきるの樹",
      job.name + "のスキルツリーで習得条件や残りポイントを確認し、スキル構成を保存・共有できます。", job);
  }

  for (const extra of extraPages) {
    if (environment !== "development") throw new Error("Development pages are private");
    add(extra.path, extra.page, extra.title + "｜すきるの樹", extra.title, null, extra);
  }

  for (const [name, contents] of pages) {
    const path = join(output, name);
    if (existsSync(path) && readFileSync(path, "utf8") === contents) continue;
    if (check) throw new Error("Regenerate " + name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  for (const file of readdirSync(join(output, "pages/tree"))) {
    if (!file.endsWith(".html") || pages.has("pages/tree/" + file)) continue;
    if (check) throw new Error("Obsolete job page: " + file);
    unlinkSync(join(output, "pages/tree", file));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const environment = process.env.APP_ENV ?? (process.argv.includes("--site") ? "production" : "development");
  renderPages(site, environment, process.argv.includes("--check"));
}
