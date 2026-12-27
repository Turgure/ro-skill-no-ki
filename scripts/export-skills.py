"""Build reusable domain records and separate planner assets from SQLite."""
import argparse
from export_api import api_outputs
import json
import re
from collections import defaultdict
from pathlib import Path

from skill_db import DATABASE, snapshot, validate
from review_db import check_actions
from search_filters import catalog_filters
from skill_rules import add_ap, classify, read_requirements, rule_masters

ROOT = Path(__file__).resolve().parents[1]

def masters(db):
    jobs = {key: dict(name=name, official=url) for key, name, url in
            db.execute("SELECT job_id, name, official_url FROM jobs ORDER BY job_id")}
    categories = {key: dict(name=name, order=ordinal) for key, name, ordinal in
                  db.execute("SELECT category_id, name, ordinal FROM skill_categories ORDER BY ordinal")}
    users = {}
    for key, category, name, job_id, url in db.execute("""
        SELECT user_id, category_id, name, job_id, official_url FROM skill_users ORDER BY user_id
    """):
        entry = dict(categoryId=category)
        if name:
            entry["name"] = name
        if job_id:
            entry["jobId"] = job_id
        if url:
            entry["official"] = url
        users[key] = entry
    return {"data/jobs.json": jobs, "data/skill-categories.json": categories, "data/skill-users.json": users}


def skill_records(db):
    levels = defaultdict(list)
    for code, lv, fixed, variable, delay, cooldown, sp, ap in db.execute("""
        SELECT code, level, fixed_cast, variable_cast, skill_delay, cooldown, sp_cost, ap_cost
        FROM skill_levels ORDER BY code, level
    """):
        if lv != len(levels[code]) + 1:
            raise ValueError(f"{code}: level sequence has a gap at {lv}")
        levels[code].append(dict(level=lv, fixedCastMs=fixed, variableCastMs=variable,
                                 skillDelayMs=delay, cooldownMs=cooldown, spCost=sp, apCost=ap))

    owners = defaultdict(list)
    for code, job_id in db.execute("SELECT code, job_id FROM learnable_jobs ORDER BY code, ordinal"):
        owners[code].append(job_id)
    conditions = read_requirements(db)
    skills = {}
    for code, name, maximum, kind, description, effects, requirements, note, mark in db.execute("""
        SELECT code, name, max_level, skill_type, description, effects, requirements, note, ap_mark
        FROM skills LEFT JOIN skill_annotations USING(code) ORDER BY code
    """):
        type_id, attributes = classify(kind)
        rules = conditions[code]
        if requirements and not rules:
            rules = [dict(typeId="TEXT", text=requirements)]
        info = dict(name=name, max=maximum, typeId=type_id, attributeIds=attributes,
                    jobIds=owners[code], requirements=rules,
                    officialText=dict(type=kind, requirements=requirements),
                    description=description, effects=effects, levels=levels[code])
        if note is not None:
            info["note"] = note
        add_ap(info, mark)
        skills[code] = info
    # Only the recipe and implementation status supplement the official data.
    for code, raw in db.execute("SELECT code, fields_json FROM tree_skill_extras"):
        for key, value in json.loads(raw).items():
            if key in ("unavailable", "extra"):
                if skills[code].setdefault(key, value) != value:
                    raise ValueError(f"{code}: inconsistent {key}")
    return skills


def build_family(db, family):
    jobs = []
    for tier, job, limit, minimum in db.execute("""
        SELECT tier, job_id, job_level_limit, min_limit FROM tree_jobs
        WHERE family=? ORDER BY tier
    """, (family,)):
        if tier != len(jobs):
            raise ValueError(f"{family}: non-contiguous tier {tier}")
        jobs.append(dict(jobId=job, limit=limit))
        if minimum is not None:
            jobs[-1]["minLimit"] = minimum

    prerequisites = defaultdict(dict)
    for code, parent, level in db.execute("""
        SELECT code, parent_code, required_level FROM tree_prerequisites
        WHERE family=? ORDER BY code, ordinal
    """, (family,)):
        if parent in prerequisites[code]:
            raise ValueError(f"{family}: duplicate prerequisite {code}/{parent}")
        prerequisites[code][parent] = level

    slot_counts = [0 for job in jobs]
    rules, placement = {}, {}
    for tier, slot, code, free, save_id in db.execute("""
        SELECT tier, slot, code, free, planner_id FROM tree_slots
        WHERE family=? ORDER BY tier, slot
    """, (family,)):
        if slot != slot_counts[tier] or (code is None) != (save_id is None):
            raise ValueError(f"{family}: invalid planner slot {tier}/{slot}")
        slot_counts[tier] += 1
        if code is None:
            continue
        if code in rules:
            raise ValueError(f"{family}: duplicate skill {code}")
        rules[code] = dict(jobId=jobs[tier]["jobId"], free=bool(free), prerequisites=prerequisites[code])
        placement[code] = dict(slot=slot, saveIndex=save_id)
    if sorted(item["saveIndex"] for item in placement.values()) != list(range(len(rules))):
        raise ValueError(f"{family}: invalid save order")
    for code, required in prerequisites.items():
        if code not in rules or not required.keys() <= rules.keys():
            raise ValueError(f"{family}: unresolved prerequisite {code}")
    return dict(jobs=jobs, skills=rules), dict(id=family, placement=placement)


def add_history(db, skills):
    for code, day in db.execute("SELECT code,checked_on FROM skill_checks ORDER BY code"):
        skills[code]["checkedOn"] = day
    for code, day in db.execute("""
        SELECT code,baseline_on FROM skill_release_baselines LEFT JOIN skill_checks USING(code)
        WHERE checked_on IS NULL ORDER BY code"""):
        skills[code]["baselineOn"] = day
    latest = {}
    for code, day, field, previous, updated, url in db.execute("""
        SELECT code,changed_on,field,previous_value,next_value,notice_url
        FROM skill_changes ORDER BY code,changed_on DESC,field"""):
        revisions = skills[code].setdefault("revisions", [])
        if not revisions or revisions[-1]["date"] != day:
            revisions.append(dict(date=day, notice=url, changes=[]))
        revisions[-1]["changes"].append(dict(field=field, before=previous, after=updated))
        latest.setdefault(code, day)
    return latest


def generate(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("SQLite integrity check failed")
    skills = skill_records(db)
    latest = add_history(db, skills)
    outputs, careers, trees = masters(db), [], {}
    outputs.update(rule_masters())
    members = defaultdict(list)
    for family, slug, official in db.execute("""
        SELECT family, slug, official_url FROM planner_families ORDER BY ordinal
    """):
        if not re.fullmatch(r"[a-z_]+", slug):
            raise ValueError(f"Invalid family slug: {slug}")
        rules, layout = build_family(db, family)
        outputs[f"data/jobs/{slug}.json"] = rules
        trees[slug] = layout
        route = [job_id for job_id, in db.execute(
            "SELECT job_id FROM family_routes WHERE family=? ORDER BY ordinal", (family,))]
        stages = [job["jobId"] for job in rules["jobs"]]
        if not route or route[-1] != stages[-1] or [j for j in route if j in stages] != stages:
            raise ValueError(f"{family}: inconsistent job route")
        careers.append(dict(slug=slug, jobId=route[-1], routeIds=route[:-1], official=official))
        for code in rules["skills"]:
            members[code].append((slug, route[0]))
    outputs["data/families.json"] = careers

    users = defaultdict(list)
    for code, user_id in db.execute("SELECT code, user_id FROM catalog_users ORDER BY code, ordinal"):
        users[code].append(user_id)
    outside = dict(db.execute("SELECT code, label FROM catalog_skills ORDER BY ordinal"))
    if members.keys() & outside.keys() or (members.keys() | outside.keys()) != skills.keys():
        raise ValueError("Skill coverage is incomplete or overlaps")

    # One definition per official ID. A shared skill is stored once under its
    # first family group in display order, irrespective of who can learn it.
    groups = {}
    for code, info in skills.items():
        owners = members.get(code, [])
        if not owners:
            if not users[code]:
                raise ValueError(f"{code}: missing user")
            info["userIds"] = users[code]
            group = "outside"
        elif len(owners) == 1:
            group = owners[0][0]
        elif len(owners) == len(careers):
            group = "shared/common"
        else:
            # Preserve the original file path for the official SWORDMAN identifier.
            base = owners[0][1]
            group = "shared/" + ("swordsman" if base == "SWORDMAN" else base.lower())
        groups[code] = group
        outputs.setdefault(f"data/skills/{group}.json", {})[code] = info

    def summary(code):
        info = skills[code]
        card = dict(officialId=code, group=groups[code], name=info["name"], max=info["max"], typeId=info["typeId"])
        if info.get("unavailable"):
            card["unavailable"] = True
        return card

    # The DB list needs only a compact projection. Never copy skill descriptions or levels.
    families = []
    for slug, layout in trees.items():
        rules = outputs[f"data/jobs/{slug}.json"]
        cards = [dict(summary(code), id=pos["saveIndex"], jobId=rules["skills"][code]["jobId"])
                 for code, pos in layout["placement"].items()]
        families.append(dict(id=layout["id"], jobIds=[j["jobId"] for j in rules["jobs"]], skills=sorted(cards, key=lambda s: s["id"])))
        # Project only what is needed to paint the initial tree. Details stay in data/skills.
        for code, position in layout["placement"].items():
            card = summary(code)
            del card["officialId"]
            position.update(card)
            if "apTypeId" in skills[code]:
                position["apTypeId"] = skills[code]["apTypeId"]
        outputs[f"data/view/trees/{slug}.json"] = layout
    other = []
    for code, label in outside.items():
        card = dict(summary(code), userIds=users[code])
        if label is not None:
            card["label"] = label
        other.append(card)
    outputs["data/view/catalog.json"] = dict(families=families, outside=other, changedOn=latest,
        filters=catalog_filters(skills))
    # Search needs the text only. Fetch level tables and recipes on demand.
    outputs["data/view/search.json"] = {
        code: " ".join(value or "" for value in (
            info["description"], info["effects"], info["officialText"]["requirements"],
            info["officialText"]["type"]))
        for code, info in skills.items()
    }
    icons = dict(db.execute("SELECT code, image FROM skill_icons"))
    if icons.keys() != skills.keys():
        raise ValueError(f"Skill/icon mismatch: {sorted(icons.keys() ^ skills.keys())}")
    if len({code.casefold() for code in icons}) != len(icons):
        raise ValueError("Skill IDs would collide on case-insensitive filesystems")
    for code, image in icons.items():
        if not re.fullmatch(r"[A-Za-z0-9_]+", code) or not image.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError(f"Invalid skill icon: {code}")
        outputs[f"assets/images/skills/{code}.png"] = image
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if generated JSON or icons differ")
    parser.add_argument("--site", action="store_true", help="write Pages outputs to _site")
    args = parser.parse_args()
    site = ROOT / ("_site" if args.site else "dist")
    if not args.check:
        check_actions()
    with snapshot(DATABASE) as connection:
        validate(connection)
        outputs = generate(connection)
        skills = {code: info for path, group in outputs.items()
                  if path.startswith("data/skills/") for code, info in group.items()}
        outputs.update(api_outputs(outputs["data/jobs.json"], skills))
    # Keep the tracked icons in sync during development. A Pages build only checks them.
    for destination in (site, ROOT / "source"):
        for name, obj in outputs.items():
            if destination != site and not name.startswith("assets/images/skills/"):
                continue
            path = destination / name
            content = obj if isinstance(obj, bytes) else (json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
            if path.exists() and path.read_bytes() == content:
                continue
            if args.check or (args.site and destination != site):
                raise SystemExit(f"Regenerate {path}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        folders = [("assets/images/skills", "*.png")]
        if destination == site:
            folders.extend([("api/v1", "*.json"), ("data/jobs", "*.json"), ("data/skills", "*.json"), ("data/view/trees", "*.json")])
        for folder, pattern in folders:
            for path in (destination / folder).rglob(pattern):
                if path.relative_to(destination).as_posix() not in outputs:
                    if args.check or (args.site and destination != site):
                        raise SystemExit(f"Obsolete output: {path}")
                    path.unlink()
    for name in ("data/catalog/index.json", "data/catalog/details.json"):
        if (site / name).exists():
            if args.check:
                raise SystemExit(f"Obsolete output: {name}")
            (site / name).unlink()


if __name__ == "__main__":
    main()
