"""Read-only validation of the planner database. No network or external packages."""
from collections import defaultdict
from contextlib import contextmanager
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
import re
import sqlite3

DATABASE = Path(__file__).resolve().parents[1] / "source/ro-skills.sqlite3"


@contextmanager
def snapshot(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        yield db
    finally:
        db.close()


def reject_row(db, reason, query):
    row = db.execute(query).fetchone()
    if row is not None:
        raise ValueError(f"{reason} {row!r}")


def check_levels(db):
    levels = defaultdict(list)
    for row in db.execute("SELECT code, level, fixed_cast, variable_cast, skill_delay, cooldown, sp_cost, ap_cost "
                          "FROM skill_levels ORDER BY code, level"):
        code, level, *values = row
        if any(v is not None and (type(v) is not int or v < 0) for v in values):
            raise ValueError(f"{code} Lv{level} 詠唱・ディレイ・消費量が不正です")
        levels[code].append(level)
    # The source sometimes lists more levels than a player can learn.
    for code, html in db.execute("SELECT code, level_table_html FROM source_pages"):
        header = [int(n) for n in re.findall(r"<th\b[^>]*>\s*Lv\s*(\d+)\s*</th>", html or "", re.I)]
        if not header and "詠唱条件はありません" not in (html or ""):
            raise ValueError(f"{code} 公式表のレベル見出しを判定できません")
        if header != list(range(1, len(header) + 1)) or levels[code] != header:
            raise ValueError(f"{code} 公式表とレベル行が不一致です {header} / {levels[code]}")


def check_dependencies(db):
    reject_row(db, "公式の前提Lvが範囲外です", """
        SELECT p.code, required_code, required_level FROM prerequisites p
        JOIN skills s ON s.code = p.required_code
        WHERE typeof(required_level) != 'integer' OR required_level NOT BETWEEN 1 AND s.max_level""")
    reject_row(db, "ツリーの前提Lvまたは職業段階が不正です", """
        SELECT t.family, t.code, parent_code, required_level FROM tree_prerequisites p
        JOIN skills s ON s.code = p.parent_code
        JOIN tree_slots t ON t.family=p.family AND t.code=p.code
        JOIN tree_slots b ON b.family=p.family AND b.code=p.parent_code
        WHERE typeof(required_level) != 'integer' OR required_level NOT BETWEEN 1 AND s.max_level
           OR b.tier > t.tier""")
    graph = TopologicalSorter()
    for family, code, parent in db.execute("SELECT family, code, parent_code FROM tree_prerequisites"):
        graph.add((family, code), (family, parent))
    try:
        graph.prepare()
    except CycleError as exc:
        raise ValueError(f"循環する前提条件 {exc.args[1]}") from exc


def save_ids(db):
    return {(family, code): number for family, code, number in db.execute(
        "SELECT family, code, planner_id FROM tree_slots WHERE code IS NOT NULL")}


def check_slots(db, before):
    reject_row(db, "保存用番号または消費設定が不正です", """
        SELECT family, code, planner_id FROM tree_slots
        WHERE (code IS NULL) != (planner_id IS NULL)
           OR (code IS NOT NULL AND (typeof(planner_id) != 'integer' OR free IS NULL OR free NOT IN (0,1)))""")
    reject_row(db, "保存用番号の重複または欠番です", """
        SELECT family FROM tree_slots WHERE code IS NOT NULL GROUP BY family
        HAVING min(planner_id) != 0 OR max(planner_id) != count(*)-1
            OR count(DISTINCT planner_id) != count(*)""")
    if before is not None:
        current = save_ids(db)
        for key, number in save_ids(before).items():
            if current.get(key) != number:
                raise ValueError(f"保存用番号の変更または削除 {key} {number} → {current.get(key)}")


def validate(db, before=None):
    status = db.execute("PRAGMA integrity_check").fetchone()
    if status != ("ok",):
        raise ValueError(f"SQLite integrity_check {status}")
    reject_row(db, "外部キー違反", "PRAGMA foreign_key_check")
    if not db.execute("SELECT 1 FROM skills LIMIT 1").fetchone():
        raise ValueError("スキルがありません")
    reject_row(db, "スキル名、上限、公式資料またはアイコンの不備", """
        SELECT s.code FROM skills s LEFT JOIN source_pages p USING(code)
        LEFT JOIN skill_icons i USING(code)
        WHERE trim(s.name)='' OR typeof(max_level)!='integer' OR max_level<1
           OR p.code IS NULL OR i.code IS NULL OR length(i.image)=0""")
    reject_row(db, "ツリーとツリー外の分類が重複または未登録です", """
        SELECT code FROM skills WHERE (code IN (SELECT code FROM tree_slots WHERE code IS NOT NULL))
            = (code IN (SELECT code FROM catalog_skills))""")
    reject_row(db, "JobLvの範囲が不正です", """
        SELECT family, job_id, min_limit, job_level_limit FROM tree_jobs
        WHERE typeof(job_level_limit)!='integer' OR job_level_limit < 1 OR
        (min_limit IS NOT NULL AND (typeof(min_limit)!='integer' OR min_limit NOT BETWEEN 1 AND job_level_limit))""")
    check_levels(db)
    check_dependencies(db)
    check_slots(db, before)
