"""Exercise real database constraints on throwaway in-memory copies only."""
from pathlib import Path
import sqlite3
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from review_db import report
from skill_db import DATABASE, snapshot, validate


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.base = self.enterContext(snapshot(DATABASE))
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.base.backup(self.db)
        self.db.execute("PRAGMA foreign_keys=OFF")  # simulate a broken import

    def rejects(self, sql, reason):
        self.assertGreater(self.db.execute(sql).rowcount, 0)
        with self.assertRaisesRegex(ValueError, reason):
            validate(self.db, self.base)

    def test_release_baseline(self):
        self.rejects("UPDATE skill_release_baselines SET baseline_on='2026-11-27' WHERE code='SM_SWORD'", "基準日")

    def test_same_data(self):
        validate(self.db, self.base)
        self.assertIn("データの変更はありません", report(self.base, self.db))

    def test_fk(self):
        self.rejects("UPDATE learnable_jobs SET job_id='__missing__' WHERE code='WZ_METEOR' AND ordinal=0", "外部キー")

    def test_last_level_missing(self):
        self.rejects("DELETE FROM skill_levels WHERE code='WZ_METEOR' AND level=10", "公式表")

    def test_negative_cost(self):
        self.rejects("UPDATE skill_levels SET sp_cost=-1 WHERE code='WZ_METEOR'", "消費量")

    def test_bad_job_limits(self):
        self.rejects("UPDATE tree_jobs SET min_limit=job_level_limit+1 WHERE family='wizard'", "JobLv")

    def test_excessive_requirement(self):
        self.rejects("UPDATE tree_prerequisites SET required_level=999 WHERE code='WZ_METEOR'", "前提Lv")

    def test_cycle(self):
        self.rejects("INSERT INTO tree_prerequisites VALUES ('wizard','WZ_SIGHTRASHER','WZ_METEOR',1,99)", "循環")

    def test_missing_icon(self):
        self.rejects("DELETE FROM skill_icons WHERE code='WZ_METEOR'", "アイコン")

    def test_save_ids_swapped(self):
        for old, new in [(0, 99999), (1, 0), (99999, 1)]:
            self.db.execute("UPDATE tree_slots SET planner_id=? WHERE family='wizard' AND planner_id=?", (new, old))
        with self.assertRaisesRegex(ValueError, "保存用番号の変更"):
            validate(self.db, self.base)

    def test_history_date_and_source(self):
        self.rejects("UPDATE skill_checks SET checked_on='2026-02-29' WHERE code='DK_VIGOR'", "確認日")
        self.rejects("UPDATE skill_checks SET checked_on='2026-11-30' WHERE code='DK_VIGOR'", "変更日以降")
        self.rejects("UPDATE skill_checks SET source_sha256='other' WHERE code='DK_VIGOR'", "保存資料")

    def test_history_notice(self):
        self.rejects("UPDATE skill_changes SET notice_url='https://ragnarokonline.gungho.jp.invalid/news' "
                     "WHERE code='DK_VIGOR'", "公式告知")

    def test_history_chain(self):
        row = self.db.execute("SELECT previous_value,notice_url FROM skill_changes "
                              "WHERE code='DK_VIGOR' AND field='requirements'").fetchone()
        self.db.execute("INSERT INTO skill_changes VALUES ('DK_VIGOR','2026-11-30','requirements','test',?,?)", row)
        validate(self.db, self.base)
        self.rejects("UPDATE skill_changes SET next_value='broken' WHERE changed_on='2026-11-30'", "原文")

    def test_report(self):
        self.db.execute("UPDATE skill_levels SET sp_cost=99,ap_cost=0 WHERE code='WZ_METEOR' AND level=1")
        self.db.execute("DELETE FROM skill_levels WHERE code='WZ_METEOR' AND level=2")
        self.db.execute("INSERT INTO skill_levels(code,level) VALUES ('WZ_METEOR',999)")
        output = report(self.base, self.db)
        for value in ("skill_levels</code> | 1 | 1 | 1", "メテオストーム", "level=1", "sp_cost",
                      "<code>99</code>", "ap_cost", "NULL", "<code>0</code>", "追加", "削除"):
            self.assertIn(value, output)

    def test_summary_safety(self):
        self.db.execute("UPDATE skills SET name=? WHERE code='WZ_METEOR'", ("<img>|@someone" + chr(96) + "\n## X",))
        self.db.execute("UPDATE skill_icons SET image=? WHERE code='WZ_METEOR'", (b"binary-marker",))
        output = report(self.base, self.db)
        for text in ("<img>", "|@someone", "\n## X", "binary-marker"):
            self.assertNotIn(text, output)
        self.assertIn("SHA256", output)

    def test_limit_and_schema(self):
        self.db.execute("CREATE TABLE extra (id INTEGER PRIMARY KEY)")
        self.db.executemany("INSERT INTO extra VALUES (?)", [(i,) for i in range(101)])
        output = report(self.base, self.db)
        self.assertIn("定義変更", output)
        self.assertIn("100 / 101", output)
        self.assertIn("101 | 0 | 0", output)


if __name__ == "__main__":
    unittest.main()
