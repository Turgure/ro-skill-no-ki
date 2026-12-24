"""Compare SQLite snapshots by primary key and write a bounded GitHub step summary."""
import argparse
import os
import subprocess
import sys
import tempfile
from contextlib import ExitStack
from hashlib import sha256
from html import escape
from pathlib import Path
import sqlite3

from skill_db import DATABASE, snapshot, validate

MAX_DETAILS = 100


def quoted(name):
    return '"' + name.replace('"', '""') + '"'


def schema(db):
    return {(kind, name): sql for kind, name, sql in db.execute(
        "SELECT type,name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'")}


def read_table(db, name):
    table = quoted(name)
    fields = db.execute(f"PRAGMA table_info({table})").fetchall()
    keys = [col[1] for col in sorted(fields, key=lambda c: c[5]) if col[5]]
    if not keys:
        raise ValueError(f"主キーのないテーブル {name}")
    rows = {}
    for values in db.execute(f"SELECT * FROM {table}"):
        row = dict(zip((c[1] for c in fields), values, strict=True))
        key = tuple((k, row[k]) for k in keys)
        if key in rows:
            raise ValueError(f"主キー重複 {name}")
        rows[key] = row
    return rows


def cell(value):
    if value is None:
        return "NULL"
    if isinstance(value, bytes):
        return f"{len(value)} bytes / SHA256 {sha256(value).hexdigest()[:16]}"
    text = str(value)
    if len(text) > 100:
        text = text[:80] + "… #" + sha256(text.encode()).hexdigest()[:12]
    text = escape(text).replace("\r", "␍").replace("\n", "␊")
    return "<code>" + text.replace("|", "&#124;").replace(chr(96), "&#96;").replace("@", "&#64;") + "</code>"


def describe(table, key, names):
    values = dict(key)
    code = values.get("code")
    name = names.get(code, "")
    title = name + " " if name else ""
    return cell(table) + " " + cell(title + ", ".join(f"{k}={v}" for k, v in key))


def compare_table(name, old, new, names, details):
    added, removed = new.keys() - old.keys(), old.keys() - new.keys()
    changed = 0
    total = 0

    def add(key, field, left, right):
        nonlocal total
        total += 1
        if len(details) < MAX_DETAILS:
            details.append(f"| {describe(name, key, names)} | {cell(field)} | {cell(left)} | {cell(right)} |")

    for key in sorted(old.keys() & new.keys(), key=str):
        if old[key] == new[key]:
            continue
        changed += 1
        for field in sorted(old[key].keys() | new[key].keys()):
            a, b = old[key], new[key]
            if field not in a or field not in b or a[field] != b[field]:
                add(key, field, a.get(field, "列なし"), b.get(field, "列なし"))
    for key in sorted(added, key=str):
        add(key, "追加", "—", new[key].get("name", "登録"))
    for key in sorted(removed, key=str):
        add(key, "削除", old[key].get("name", "登録"), "—")
    return (len(added), changed, len(removed)), total


def report(before, after):
    old, new = schema(before), schema(after)
    names = dict(before.execute("SELECT code,name FROM skills"))
    names.update(after.execute("SELECT code,name FROM skills"))
    lines = ["## SQLite 変更レポート", ""]
    schemas = [f"{k} {n}" for k, n in sorted(old.keys() | new.keys()) if old.get((k, n)) != new.get((k, n))]
    if schemas:
        lines.extend(["定義変更 " + "、".join(map(cell, schemas[:30])) + f"（計{len(schemas)}件）", ""])
    tables = [n for kind, n in old.keys() | new.keys() if kind == "table"]
    counts, details = [], []
    total = 0
    for name in sorted(tables, key=lambda n: (n not in ("skills", "skill_levels"), n)):
        a = read_table(before, name) if ("table", name) in old else {}
        b = read_table(after, name) if ("table", name) in new else {}
        (added, changed, removed), size = compare_table(name, a, b, names, details)
        total += size
        if size:
            counts.append(f"| {cell(name)} | {added} | {changed} | {removed} |")
    lines.append(f"比較対象 {len(tables)} テーブル。追加・更新・削除は行単位で集計します。")
    if counts:
        lines += ["", "| テーブル | 追加 | 更新 | 削除 |", "|---|---:|---:|---:|", *counts,
                  "", f"変更明細 {len(details)} / {total} 件（更新は列単位）", "",
                  "| 対象・主キー | 項目 | 変更前 | 変更後 |", "|---|---|---|---|", *details]
    else:
        lines += ["", "データの変更はありません。"]
    return "\n".join(lines)


def check_actions():
    """Run once from the initial export of the checked-out Pages candidate."""
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return
    if os.environ.get("GITHUB_EVENT_NAME") not in {"pull_request", "push"}:
        return
    workspace = Path(os.environ["GITHUB_WORKSPACE"]).resolve()
    if DATABASE != workspace / "_site/source/ro-skills.sqlite3":
        raise ValueError("Actionsの検証対象は _site のSQLiteを指定してください")
    # verify-release.yml checks HEAD and the parents before this step (fetch-depth: 2).
    parent = subprocess.check_output(["git", "rev-parse", "HEAD^1"], cwd=workspace, text=True).strip()
    print(f"SQLite base={parent} candidate={os.environ['GITHUB_SHA']}", flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp) / "base.sqlite3"
        with base.open("wb") as stream:
            subprocess.run(["git", "show", "HEAD^1:source/ro-skills.sqlite3"],
                           cwd=workspace, stdout=stream, check=True)
        subprocess.run([sys.executable, "-B", __file__, "--base", str(base),
                        "--summary", os.environ["GITHUB_STEP_SUMMARY"]], check=True)
    subprocess.run([sys.executable, "-B", "tests/test_skill_db.py"], cwd=DATABASE.parents[1], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path)
    parser.add_argument("--database", type=Path, default=DATABASE)
    parser.add_argument("--summary", type=Path)
    args = parser.parse_args()
    lines = []
    try:
        with ExitStack() as stack:
            after = stack.enter_context(snapshot(args.database))
            before = stack.enter_context(snapshot(args.base)) if args.base else None
            if before is not None:
                lines.append(report(before, after))
            validate(after, before)
            lines.append("SQLite 整合性チェック成功")
    except (ValueError, sqlite3.Error, OSError) as exc:
        lines.append("SQLite 整合性チェックまたは比較に失敗しました。 " + cell(exc))
        return 1
    finally:
        content = "\n\n".join(lines) + "\n"
        if args.summary:
            with args.summary.open("a", encoding="utf-8") as stream:
                stream.write(content)
        print(content, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
