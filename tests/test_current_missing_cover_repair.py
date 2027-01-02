import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
WRAPPER = ROOT / "scripts" / "repair-missing-covers.py"
SPEC = importlib.util.spec_from_file_location("repair_missing_covers", WRAPPER)
repair = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(repair)


class CurrentMissingCoverRepairTests(unittest.TestCase):
    def test_every_newly_missing_story_has_a_subject_specific_search(self):
        cases = [
            ("U.S. Healthcare Costs Reach Crisis Levels as Lawmakers and Payers Confront Surging Expenses", "Health"),
            ("Global Renewable Energy and Grid Modernization Investments Surge Amid Shifting Power Markets By IronTeal", "Business"),
            ("Cuba Displays Strike Damage as U.S. Intelligence Outlines Drone Assessment", "World"),
            ("Exploring Spiritual Symbolism and the Birds That Represent Loved Ones and Heaven", "Arts"),
            ("Wordle #2023 Arrives on January 2 with Linguistic Challenges and Silent Letters", "Music"),
            ("Dominic Calvert-Lewin Reveals Family Death Threats After Emotional Goal Against Former Club Everton", "Football"),
            ("Molecular Flexibility and Cholesterol Reduction Findings Offer New Clues About Familial Hypercholesterolemia Function", "Health"),
            ("Snap Agrees to Multi-Million Dollar Settlement Over Teen Safety Featuring New Predator Protections", "Technology"),
            ("President Trump Confirms U.S. Airstrikes on Iran as Political Battles Loom in Washington", "World"),
            ("US and Israel Launch Major New Airstrikes Across Iran Prompting Regional Missile Retaliation", "World"),
            ("Global Supply Chains Face Severe Pressure From Tariffs, Regional Conflicts and Protectionist Laws in 2026", "Business"),
            ("Global AI Market Expands Rapidly as Enterprises Shift Toward Autonomous Workflows and Infrastructure Buildouts", "Technology"),
            ("Global Energy Vulnerabilities Highlighted as Geopolitical Conflicts Drive Up Costs and Strains Consumers", "Business"),
            ("Persistent Regulatory Hurdles and Supply Shortages Challenge African Public Health Access", "Health"),
            ("Regional Trade and Infrastructure Development Shape Africa's Economic Integration", "Business"),
            ("US and Israel Launch Major Strikes on Iran Attempting to Kill Supreme Leader Mojtaba Khamenei", "World"),
            ("Seventy-Eight Years After the First Blast, the Crazy Horse Mountain Carving Continues", "Arts"),
            ("NYT Connections #1301 Provides Challenging Word Groups for Players on Saturday, Jan. 2", "Music"),
            ("Mamelodi Sundowns Brazilian Forward Arthur Sales Dies at Age 24 Following Training Collision", "Football"),
            ("Adaptive Apparel Transforms Global Markets", "Health"),
            ("Anthropic Admits Claude Chat Titles and Location Data Were Sent to a Third Party", "Technology"),
        ]
        for title, category in cases:
            with self.subTest(title=title):
                queries = repair.covers.story_query(title, category)
                self.assertGreaterEqual(len(queries), 2)
                self.assertTrue(all(queries), "each search hint must be non-empty")

    def test_contextual_alt_text_disclaims_images_of_violent_or_sensitive_events(self):
        self.assertEqual(len(repair.CONTEXTUAL_NOTES), 7)
        for note in repair.CONTEXTUAL_NOTES.values():
            self.assertIn("file photograph", note.lower())

    def test_repair_request_is_exactly_the_29_existing_plus_21_new_records(self):
        request = (ROOT / "ops" / "cover-repair-request-2027-01-02.txt").read_text(encoding="utf-8").splitlines()
        self.assertEqual(request[0], "ACTIVATE")
        self.assertIn("scope=targeted-story-covers", request)
        keys = next(line.split("=", 1)[1] for line in request if line.startswith("story_keys=")).split(",")
        self.assertEqual(len(keys), 21)
        self.assertEqual(len(keys), len(set(keys)))

    def test_workflow_sources_only_the_requested_records_and_patches_after_asset_deployment(self):
        workflow = (ROOT / ".github" / "workflows" / "refresh-story-covers.yml").read_text(encoding="utf-8")
        self.assertIn('ops/cover-repair-request-2027-01-02.txt', workflow)
        self.assertIn("SUPABASE_SERVICE_KEY: ${{ secrets.SUPABASE_SERVICE_KEY }}", workflow)
        self.assertIn("repair-missing-covers.py", workflow)
        self.assertIn('--only "$COVER_REPAIR_KEYS"', workflow)
        self.assertLess(
            workflow.index("Publish cover files and attribution manifest first"),
            workflow.index("Update only the targeted story cover URLs after assets are published"),
        )
        self.assertNotIn("schedule:", workflow)


if __name__ == "__main__":
    unittest.main()
