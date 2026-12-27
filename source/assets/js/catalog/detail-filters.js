const labels = {
  element: "攻撃属性", damage: "ダメージ種別", area: "攻撃範囲", distance: "攻撃距離",
  effect: "付与効果", ap: "AP", equipment: "必要装備", condition: "使用条件"
};

export function setupDetailFilters(index, refresh) {
  const panel = document.querySelector("#detail-filters");
  if (!index) return () => () => true;
  const fields = document.querySelector("#detail-fields");
  const reset = document.querySelector("#detail-clear");
  const summary = document.querySelector("#detail-selected");
  const controls = new Map();
  for (const [key, label] of Object.entries(labels)) {
    const values = new Set(Object.values(index).flatMap(record => record[key] || []));
    const select = document.createElement("select");
    select.id = "filter-" + key;
    select.add(new Option("すべて", ""));
    for (const option of [...values].sort((a,b) => a.localeCompare(b,"ja"))) {
      select.add(new Option(option,option));
    }
    const field = document.createElement("label");
    field.append(label, select);
    fields.append(field);
    controls.set(key,select);
  }
  panel.hidden = false;
  fields.addEventListener("change",refresh);
  reset.addEventListener("click", () => {
    for (const control of controls.values()) control.value = "";
    refresh();
  });
  return () => {
    const active = [...controls].filter(([,control]) => control.value).map(([key,control]) => [key, control.value]);
    summary.textContent = active.map(([,value]) => value).join("・");
    reset.disabled = !active.length;
    return id => active.every(([key,value]) => index[id]?.[key]?.includes(value));
  };
}
