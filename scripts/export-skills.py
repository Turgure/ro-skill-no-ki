"""Generate static JSON from the canonical SQLite database (Python standard library)."""
import argparse
import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATABASE = ROOT / "source" / "ro-skills.sqlite3"
DATA = (ROOT / "dist" if (ROOT / "dist" / "index.html").is_file() else ROOT) / "data"


def skill_records(db):
    levels = defaultdict(list)
    for code, level, *values in db.execute("""
        SELECT code, level, fixed_cast, variable_cast, skill_delay, cooldown, sp_cost, ap_cost
        FROM skill_levels ORDER BY code, level
    """):
        if level != len(levels[code]) + 1:
            raise ValueError(f"{code}: level sequence has a gap at {level}")
        levels[code].append(values)

    owners = defaultdict(list)
    for code, name in db.execute("SELECT code, job_name FROM learnable_jobs ORDER BY rowid"):
        owners[code].append(name)
    tree_codes = {code for code, in db.execute("SELECT DISTINCT code FROM tree_slots WHERE code IS NOT NULL")}
    cards, details = {}, {}
    for code, name, maximum, kind, description, effects, requirements, note, mark in db.execute("""
        SELECT code, name, max_level, skill_type, description, effects, requirements, note, ap_mark
        FROM skills LEFT JOIN skill_annotations USING(code) ORDER BY code
    """):
        if kind.startswith("パッシブ"):
            category = "passive"
        elif kind.startswith("アクティブ"):
            category = "active"
        else:
            category = "unknown"
        cards[code] = dict(officialId=code, name=name, max=maximum, kind=category)
        info = dict(description=description, effects=effects, requirements=requirements,
                    type=kind, levels=levels[code])
        if code in tree_codes:
            info["jobs"] = owners[code]
        if note is not None:
            info["note"] = note
        if mark is not None:
            info["apMark"] = mark
        details[code] = info
    return cards, details


def build_family(db, row, cards, details):
    family, slug, name, route, official, draft_key, example = row
    jobs = []
    for tier, job, limit, minimum in db.execute("""
        SELECT tier, job_name, job_level_limit, min_limit FROM tree_jobs
        WHERE family=? ORDER BY tier
    """, (family,)):
        if tier != len(jobs):
            raise ValueError(f"{family}: non-contiguous tier {tier}")
        jobs.append(dict(name=job, limit=limit))
        if minimum is not None:
            jobs[-1]["minLimit"] = minimum

    prerequisites = defaultdict(list)
    for code, parent_id, level in db.execute("""
        SELECT p.code, s.planner_id, p.required_level FROM tree_prerequisites p
        JOIN tree_slots s ON s.family=p.family AND s.code=p.parent_code
        WHERE p.family=? ORDER BY p.code, p.ordinal
    """, (family,)):
        prerequisites[code].append([parent_id, level])

    layout = [[] for job in jobs]
    by_id = {}
    info = {}
    for tier, slot, code, free, planner_id, extras in db.execute("""
        SELECT tier, slot, code, free, planner_id, fields_json FROM tree_slots
        LEFT JOIN tree_skill_extras USING(family, code) WHERE family=? ORDER BY tier, slot
    """, (family,)):
        if slot != len(layout[tier]) or (code is None) != (planner_id is None):
            raise ValueError(f"{family}: invalid planner slot {tier}/{slot}")
        layout[tier].append(planner_id)
        if code is None:
            continue
        card = dict(cards[code], id=planner_id, job=tier, free=bool(free),
                    prerequisites=prerequisites[code], effects=[], other=[])
        if extras:
            fields = json.loads(extras)
            if (card.keys() & fields.keys()) - {"effects", "other"}:
                raise ValueError(f"{family}/{code}: extras shadow a canonical field")
            card.update(fields)
        by_id[planner_id] = card
        info[code] = details[code]
    skills = [by_id[i] for i in range(len(by_id))]
    return dict(id=family, slug=slug, name=name, route=route, official=official,
                draftKey=draft_key, searchExample=example, jobs=jobs, skills=skills,
                layout=layout, officialDetails=info)


def generate(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("SQLite integrity check failed")
    cards, details = skill_records(db)
    outputs, families, visible = {}, [], set()
    for row in db.execute("""
        SELECT family, slug, name, route, official_url, draft_key, search_example
        FROM planner_families ORDER BY ordinal
    """):
        family = build_family(db, row, cards, details)
        slug = family["slug"]
        if not re.fullmatch(r"[a-z_]+", slug):
            raise ValueError(f"Invalid family slug: {slug}")
        outputs[f"jobs/{slug}.json"] = family
        keys = ("id", "officialId", "name", "max", "kind", "job", "extra", "unavailable")
        index = [{k: skill[k] for k in keys if k in skill} for skill in family["skills"]]
        families.append(dict(id=family["id"], jobs=family["jobs"], skills=index))
        visible.update(family["officialDetails"])

    users = defaultdict(list)
    for code, name in db.execute("SELECT code, user_name FROM catalog_users ORDER BY code, ordinal"):
        users[code].append(name)
    outside = []
    for code, label in db.execute("SELECT code, label FROM catalog_skills ORDER BY ordinal"):
        if code in visible or not users[code]:
            raise ValueError(f"{code}: duplicate catalog entry or missing user")
        card = dict(cards[code], users=users[code])
        if label is not None:
            card["label"] = label
        outside.append(card)
        visible.add(code)
    if visible != details.keys():
        raise ValueError(f"Unclassified skills: {sorted(details.keys() - visible)}")
    outputs["catalog/index.json"] = dict(families=families, outside=outside)
    outputs["catalog/details.json"] = details
    return outputs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if generated JSON differs")
    args = parser.parse_args()
    connection = sqlite3.connect(DATABASE.as_uri() + "?mode=ro", uri=True)
    try:
        connection.execute("BEGIN")
        outputs = generate(connection)
    finally:
        connection.close()
    for name, obj in outputs.items():
        path = DATA / name
        content = (json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
        if path.exists() and path.read_bytes() == content:
            continue
        if args.check:
            raise SystemExit(f"Regenerate {name}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    for path in (DATA / "jobs").glob("*.json"):
        if path.relative_to(DATA).as_posix() not in outputs:
            if args.check:
                raise SystemExit(f"Obsolete output: {path}")
            path.unlink()


if __name__ == "__main__":
    main()
