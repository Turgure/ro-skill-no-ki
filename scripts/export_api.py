"""Generate versioned API documents from the same snapshot as the planner."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "api/v1/"


def api_outputs(jobs, skills):
    history = (ROOT / "source/templates/pages/history.tpl").read_text("utf8")
    version = re.search(r"<summary>\s*<strong>(v\d+\.\d+(?:\.\d+)?)", history)[1]
    # JSON flow syntax is a subset of YAML 1.2. Keep the CI build dependency-free.
    spec = json.loads((ROOT / "source/api/openapi.yaml").read_text("utf8"))
    outputs = {}
    groups = {}
    for job in sorted(jobs):
        if not re.fullmatch(r"[a-zA-Z0-9_]+", job):
            raise ValueError("Invalid job ID")
        groups[job] = []
    outputs[PREFIX + "jobs.json"] = dict(dataVersion=version, jobs=[
        dict(jobId=job, name=jobs[job]["name"]) for job in groups])
    for code, info in sorted(skills.items()):
        if not re.fullmatch(r"[a-zA-Z0-9_]+", code):
            raise ValueError("Invalid skill ID")
        for job in info["jobIds"]:
            groups[job].append(dict(skillId=code, name=info["name"], max=info["max"], typeId=info["typeId"]))
        details = {key: value for key, value in info.items() if key != "extra"}
        outputs[PREFIX + f"skills/{code}.json"] = dict(dataVersion=version, skillId=code, **details)
    for job, entries in groups.items():
        outputs[PREFIX + f"jobs/{job}/skills.json"] = dict(dataVersion=version, jobId=job, skills=entries)
    for path, resource in spec["paths"].items():
        operation = resource["get"]
        concrete = path.lstrip("/")
        for param in operation["parameters"]:
            concrete = concrete.replace("{" + param["name"] + "}", param["example"])
        example = outputs[PREFIX + concrete]
        operation["responses"]["200"]["content"]["application/json"]["example"] = example
    outputs[PREFIX + "openapi.json"] = spec
    return outputs
