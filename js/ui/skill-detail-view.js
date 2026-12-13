import { element } from "./ui-element.js";
export { element };

// SP and AP occupy the last two columns of the official level table.
export function popupStatCount(skill, info) {
  if (skill.typeId !== "ACTIVE") return 4;
  return info.levels.some(row => row.apCost > 0) ? 6 : 5;
}

const stats = [
  ["fixedCastMs", "固定詠唱時間"], ["variableCastMs", "変動詠唱時間"],
  ["skillDelayMs", "スキルディレイ"], ["cooldownMs", "再使用待機時間"],
  ["spCost", "消費SP"], ["apCost", "消費AP"],
];

function officialLevelTable(levels, current, columns) {
  const head = columns.map(([, label]) => '<th scope="col">' + label + '</th>').join("");
  const rows = levels.map(row => '<tr' + (row.level === current ? ' class="is-current"' : '') +
    '><th scope="row">' + row.level + '</th>' + columns.map(([key]) => '<td>' + (row[key] ?? "−") + '</td>').join("") + '</tr>');
  return '<h3>その他情報</h3><div class="stat-scroll"><table class="level-table"><thead><tr><th scope="col">Lv</th>' +
    head + '</tr></thead><tbody>' + rows.join("") + '</tbody></table></div>';
}

export function officialBody(skill, current, columnCount, info) {
  const body = element("div", undefined, "detail-body");
  const link = element("a", "公式の説明を読む", "detail-source");
  link.href = "https://rotool.gungho.jp/skill/" + encodeURIComponent(skill.officialId);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const facts = element("dl", undefined, "facts");
  for (const [label, value] of [["MaxLv", skill.max], ["系列", info.officialText.type], ["習得条件", info.officialText.requirements || "なし"]]) {
    facts.append(element("dt", label), element("dd", value));
  }
  body.append(link, facts, element("h3", "内容"), element("p", info.description, "summary"),
    element("h3", "効果詳細"), element("p", info.effects || "−", "official-effects"));
  const columns = stats.slice(0, columnCount);
  if (info.note) body.append(element("h3", "その他情報"), element("p", info.note));
  else if (skill.typeId !== "PASSIVE" ||
      info.levels.some(row => columns.some(([key]) => row[key] != null && row[key] !== 0))) {
    body.insertAdjacentHTML("beforeend", officialLevelTable(info.levels, current, columns));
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
