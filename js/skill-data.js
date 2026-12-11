const root = new URL("../data/", import.meta.url);

async function readJSON(path) {
  const response = await fetch(new URL(path, root));
  if (!response.ok) throw new Error(`Skill data: ${response.status} (${path})`);
  return response.json();
}

export function loadFamily(slug) {
  if (!/^[a-z_]+$/.test(slug)) throw new Error("Invalid job identifier");
  return readJSON(`jobs/${slug}.json`);
}

export function loadCatalog() {
  return readJSON("catalog/index.json");
}

let catalogDetails;
export function loadCatalogDetails() {
  if (!catalogDetails) {
    catalogDetails = readJSON("catalog/details.json").catch(error => {
      catalogDetails = undefined;
      throw error;
    });
  }
  return catalogDetails;
}
