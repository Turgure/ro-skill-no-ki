"""Build filters from the current official skill description and effect text only."""
import json
import re
from collections import defaultdict
from pathlib import Path

RULES = json.loads((Path(__file__).resolve().parents[1] / "source/config/search-filters.json").read_text("utf8"))
RX = {name: re.compile(value, re.M) for name, value in RULES["regex"].items() if isinstance(value, str)}


def catalog_filters(skills):
    # Only index attacks mentioned explicitly in a modifier's official description.
    affected = set()
    for info in skills.values():
        text = info["description"] + "\n" + info["effects"]
        for names in RX["changedTargets"].findall(text):
            affected.update(names.split("・"))
    return {code: classify(info, info["name"] in affected) for code, info in skills.items()}


def classify(info, modified=False):
    raw = info["description"] + "\n" + info["effects"]
    text = "\n".join(line for line in raw.splitlines()
                     if not re.match(r"\s*(使用条件|発動条件|影響|射程)\s*[:：]", line))
    tags = defaultdict(set)
    for elements, distance, kind in RX["attack"].findall(text):
        tags["damage"].add(kind)
        if distance:
            tags["distance"].add(distance)
        if elements:
            tags["element"].update(elements.split("と"))
    if tags["damage"]:
        by_level = set(RX["levelElement"].findall(text))
        tags["element"].update(by_level)
        if (modified or len(by_level) > 1 or RX["dynamicAttack"].search(text)
                or RX["appliedElement"].search(text)):
            tags["element"].add("属性変動")
        if RX["area"].search(text):
            tags["area"].add("範囲攻撃")
        elif RX["single"].search(text):
            tags["area"].add("単体攻撃")
    for hit in RX["statusGroup"].finditer(text):
        if not RX["selfStatus"].search(text[max(0, hit.start()-36):hit.start()]):
            tags["effect"].update(set(re.findall("「([^」]+)」", hit[0])) & set(RULES["statusNames"]))
    if RX["knockback"].search(text):
        tags["effect"].add("ノックバック")
    if info.get("apTypeId"):
        tags["ap"].add({"GAIN": "AP回復", "COST": "AP消費"}[info["apTypeId"]])
    for line in RX["conditionsLine"].findall(raw):
        tags["condition"].add("使用条件あり")
        for part in line.split("、"):
            equipment = RX["equipmentPart"].fullmatch(part.strip())
            if equipment:
                items = equipment[1].replace("(右手)", "").split("・")
                tags["equipment"].update(set(items) & set(RULES["equipmentNames"]))
            for label, pattern in RULES["regex"]["conditionTags"].items():
                if re.search(pattern, part):
                    tags["condition"].add(label)
    return {key: sorted(values) for key, values in tags.items() if values}
