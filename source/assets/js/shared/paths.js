export const productionTrees = "https://turgure.github.io/ro-skill-no-ki/pages/tree/";

// Resolve against this module so GitHub Pages project prefixes are preserved.
export function treeURL(slug) {
  return new URL("../../../pages/tree/" + slug + ".html", import.meta.url);
}

export function skillIconURL(officialId) {
  return new URL("../../images/skills/" + officialId + ".png", import.meta.url).href;
}
