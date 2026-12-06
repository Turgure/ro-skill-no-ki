import { officialDetails } from "../../data/catalog/official-details.js?view=maintenance-20261201";

import { element } from "./ui-element.js";
export { element };

// SP and AP occupy the last two columns of the official level table.
export function popupStatCount(skill) {
  if (skill.kind !== "active") return 4;
  return officialDetails[skill.officialId].levels.some(row => row[5] > 0) ? 6 : 5;
}

function officialLevelTable(levels, current, columnCount) {
  const labels = ["固定詠唱時間", "変動詠唱時間", "スキルディレイ", "再使用待機時間", "消費SP", "消費AP"];
  const head = labels.slice(0, columnCount).map(label => '<th scope="col">' + label + '</th>').join("");
  const rows = levels.map((row, i) => '<tr' + (i + 1 === current ? ' class="is-current"' : '') +
    '><th scope="row">' + (i + 1) + '</th>' + row.slice(0, columnCount).map(v => '<td>' + (v ?? "−") + '</td>').join("") + '</tr>');
  return '<h3>その他情報</h3><div class="stat-scroll"><table class="level-table"><thead><tr><th scope="col">Lv</th>' +
    head + '</tr></thead><tbody>' + rows.join("") + '</tbody></table></div>';
}

export function officialBody(skill, current, columnCount = 6, info = officialDetails[skill.officialId]) {
  const body = element("div", undefined, "detail-body");
  const link = element("a", "公式の説明を読む", "detail-source");
  link.href = "https://rotool.gungho.jp/skill/" + encodeURIComponent(skill.officialId);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const facts = element("dl", undefined, "facts");
  for (const [label, value] of [["MaxLv", skill.max], ["系列", info.type], ["習得条件", info.requirements || "なし"]]) {
    facts.append(element("dt", label), element("dd", value));
  }
  body.append(link, facts, element("h3", "内容"), element("p", info.description, "summary"),
    element("h3", "効果詳細"), element("p", info.effects || "−", "official-effects"));
  if (info.note) body.append(element("h3", "その他情報"), element("p", info.note));
  else if (skill.kind !== "passive" ||
      info.levels.some(row => row.slice(0, columnCount).some(value => value != null && value !== 0))) {
    body.insertAdjacentHTML("beforeend", officialLevelTable(info.levels, current, columnCount));
  }
  return body;
}

export function appendRecipe(body, skill) {
  if (skill.extra) {
    const recipe = element("details", undefined, "recipe");
    const list = element("ul");
    for (const item of skill.extra) list.append(element("li", item));
    recipe.append(element("summary", "ルーン別の製造材料"), list);
    body.append(recipe);
  }
}
