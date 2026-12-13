"""Derive reusable rules without modifying the official records in SQLite."""
import re
from collections import defaultdict

TYPES = {"ACTIVE": "アクティブスキル", "PASSIVE": "パッシブスキル", "UNKNOWN": "系列の記載なし"}
ATTRIBUTES = {
    "PERFORMANCE": "演奏", "ENSEMBLE": "合奏",
    "PASSIVE_MODE": "パッシブモード", "DEFENSIVE_MODE": "ディフェンシブモード",
    "OFFENSIVE_MODE": "オフェンシブモード", "WEREWOLF": "ウェアウルフ",
    "WERERAPTOR": "ウェアラプター", "PLANT": "プラント", "ANIMAL": "アニマル",
    "SEAFOOD": "シーフード", "HEAL": "ヒール", "UNIVERSE": "宇宙",
    "SUN": "太陽", "MOON": "月", "STAR": "星",
    "SECOND_BRAND": "第二撃烙印", "THIRD_BRAND": "第三撃烙印",
}
CONDITIONS = {
    "SKILL_LEVEL": "前提スキル", "BASE_LEVEL": "BaseLv", "JOB_LEVEL": "JobLv",
    "JOB": "職業制限", "QUEST_CLEAR": "クエストクリア", "STATUS": "状態",
    "PARTY_MEMBER": "パーティー構成", "HOMUNCULUS_LEVEL": "ホムンクルスのBaseLv",
    "INTIMACY": "親密度", "EVOLVED": "進化後", "EVENT": "イベント",
    "TEXT": "原文参照",
}
AP_TYPES = {"GAIN": "AP回復", "COST": "AP消費"}
TYPE_IDS = {name: key for key, name in TYPES.items()}
ATTRIBUTE_IDS = {name: key for key, name in ATTRIBUTES.items()}


def rule_masters():
    return {f"data/{filename}.json": {key: {"name": label} for key, label in rows.items()}
            for filename, rows in (("skill-types", TYPES), ("skill-attributes", ATTRIBUTES),
                                   ("requirement-types", CONDITIONS), ("ap-types", AP_TYPES))}


def classify(text):
    base, *labels = text.split("、")
    return TYPE_IDS.get(base, "UNKNOWN"), [ATTRIBUTE_IDS[label] for label in labels if label in ATTRIBUTE_IDS]


def special_condition(term, jobs):
    # Match complete terms. Unrecognized qualifiers must not silently become weaker rules.
    if term == "クエストクリア":
        return {"typeId": "QUEST_CLEAR"}
    if term == "進化後":
        return {"typeId": "EVOLVED"}
    if term == "親密度がきわめて親しい":
        return dict(typeId="INTIMACY", rankId="EXTREMELY_CLOSE")
    if term == "イベントスキル":
        return {"typeId": "EVENT"}

    match = re.fullmatch(r"(ホムンクルスの)?BaseLv\s*(\d+)以上", term)
    if match:
        return dict(typeId="HOMUNCULUS_LEVEL" if match[1] else "BASE_LEVEL", minLevel=int(match[2]))
    match = re.fullmatch(r"(.+?)(系)?\(JobLv\s*(\d+)以上\)", term)
    if match and match[1] in jobs:
        return dict(typeId="JOB_LEVEL", jobId=jobs[match[1]], minLevel=int(match[3]),
                    includeFamily=bool(match[2]))
    match = re.fullmatch(r"クエストクリア\((.+?)JobLv\s*(\d+)以上\)", term)
    if match and match[1] in jobs:
        return dict(typeId="QUEST_CLEAR", jobId=jobs[match[1]], minJobLevel=int(match[2]))
    match = re.fullmatch(r"クエストクリア\((.+)限定\)", term)
    if match and match[1] in jobs:
        return dict(typeId="QUEST_CLEAR", jobId=jobs[match[1]])
    match = re.fullmatch(r"クエストクリア\(BaseLv\s*(\d+)以上\)(?: クエスト開始NPC : (.+))?", term)
    if match:
        rule = dict(typeId="QUEST_CLEAR", minBaseLevel=int(match[1]))
        if match[2]:
            rule["startNpcText"] = match[2]
        return rule
    match = re.fullmatch(r"「職業系の魂\((.+?)\)」状態", term)
    if match and match[1] in jobs:
        return dict(typeId="STATUS", statusId="JOB_SPIRIT", jobId=jobs[match[1]])
    match = re.fullmatch(r"パーティーに(.+?)(系)?がいる状態でパーティーメンバーが「職業系の魂\((.+?)\)」を付与した場合", term)
    if match and match[1] in jobs and match[3] in jobs:
        return dict(typeId="PARTY_MEMBER", jobId=jobs[match[1]], includeFamily=bool(match[2]),
                    grantedByPartyMember=dict(statusId="JOB_SPIRIT", jobId=jobs[match[3]]))
    return dict(typeId="TEXT", text=term)


def read_requirements(db):
    jobs = {name: job_id for name, job_id in db.execute("SELECT name, job_id FROM jobs")}
    output = defaultdict(list)
    for code, term, parent, level, scope in db.execute("""
        SELECT code, original_term, required_code, required_level, job_id
        FROM prerequisites ORDER BY code, ordinal
    """):
        if parent is not None and level is not None:
            rule = dict(typeId="SKILL_LEVEL", skillId=parent, minLevel=level)
        else:
            rule = special_condition(term, jobs)
        if scope is not None:
            # A job heading restricts where this rule applies. It does not require that job.
            rule["appliesToJobId"] = scope
        output[code].append(rule)
    return output


def add_ap(info, mark):
    if mark is None:
        return
    info["apTypeId"] = {"AP+": "GAIN", "AP-": "COST"}[mark]
    if mark != "AP+":
        return
    # Use only explicit numeric values for annotated gains. Conditional or party-wide
    # recovery remains in the original effects text.
    fixed = re.findall(r"^AP回復量[ \t]*[:：][ \t]*(\d+)[ \t]*$", info["effects"], re.M)
    rows = re.findall(r"^\[Lv\s*(\d+)\] AP回復量 (\d+)(?= /|$)", info["effects"], re.M)
    levels = info["levels"]
    if len(levels) != info["max"]:
        return
    if len(fixed) == 1 and not rows:
        gains = [int(fixed[0])] * len(levels)
    elif not fixed and [int(lv) for lv, _ in rows] == [row["level"] for row in levels]:
        gains = [int(value) for _, value in rows]
    else:
        return
    for row, amount in zip(levels, gains):
        row["apGain"] = amount
