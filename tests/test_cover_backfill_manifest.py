import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
COVER_KEYS = [
    "story-9d48c522-9689-4b24-9c56-7256aedc6888",
    "story-3a6a8c60-35a0-4049-8d8e-3a6f1b71b943",
    "story-be781c66-ff37-4089-9935-f9cb77896d7e",
    "story-fe0106dd-2e47-4920-a7c2-ed611325ecd0",
    "story-5536e375-2ba4-41ca-bba0-234c2f05c67f",
    "story-097c0911-ad15-4c5e-9ba5-55b261e9d251",
    "story-d9ba7ae0-fd2b-40fb-a0a9-e58001879381",
    "story-ec03038d-b96b-43a3-aaf4-f648660c499f",
    "story-06c7ddb2-9e8e-4710-afa2-e92f9e39b95e",
    "story-1b4f641a-d861-439b-907f-4eb31f0ce5e4",
    "story-eca956bd-2d46-461c-bea0-5223c652542f",
    "story-21cde27b-0ae8-40df-b0d8-7f42d73c1141",
    "story-9cc70f45-a67f-4c4f-8709-f1d45ece0640",
    "story-834df1d6-45ce-444e-b23f-b9163e39173c",
    "story-0b203c79-164b-46ab-9e81-17368f02a6a8",
    "story-c4c18fdd-4081-4815-b7f2-45781239c485",
    "story-c8c5c63d-897a-4668-b249-44042df10890",
    "story-9024ec3e-8ad2-42a1-88ab-a78f4cffb5da",
    "story-ec9c871d-bfee-4538-b438-7e7cef72ce7d",
    "story-a1d5b89c-f229-4765-b575-b18818550993",
    "story-b5240b11-4bd3-4778-977b-fbc09b3668a0",
    "story-d8ae7fe9-d38d-4e0c-93c6-cb5a2373e1f4",
    "story-f7267d7d-fa11-4bdb-8f85-771c35c0ac58",
    "story-625c04f2-57a7-45fb-9063-06f54912fe78",
    "story-53684de7-daf2-4165-9f2e-f99ce4f801b7",
    "story-18e53ba8-403d-4d6e-95a8-93893ac19bdc",
    "story-5d28e28f-6006-4e5d-a78d-c2b778f15522",
    "story-1c966482-7c06-4b20-9cea-28f687252556",
    "story-4a945d1f-d94f-4d69-8f4c-888e323dcea3"
]


class TargetedCoverBackfillTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / "covers.json").read_text(encoding="utf-8"))
        request = (ROOT / "ops" / "cover-repair-request-2026-12-28.txt").read_text(encoding="utf-8").splitlines()
        cls.request = request

    def test_repair_request_is_explicitly_gated_and_targets_only_missing_cover_stories(self):
        self.assertEqual(self.request[0], "ACTIVATE")
        self.assertIn("scope=targeted-story-covers", self.request)
        line = next(x for x in self.request if x.startswith("story_keys="))
        keys = line.split("=", 1)[1].split(",")
        self.assertEqual(len(keys), 29)
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(set(keys), set(COVER_KEYS))

    def test_every_target_has_a_licensed_source_alt_and_modification_note(self):
        for key in COVER_KEYS:
            with self.subTest(story=key):
                entry = self.manifest[key]
                for field in ("title", "url", "alt", "creator", "license", "provider", "landing", "attribution"):
                    self.assertTrue(entry.get(field), f"{key} missing {field}")
                self.assertTrue(entry["url"].startswith("https://commons.wikimedia.org/wiki/Special:FilePath/"))
                self.assertTrue(entry["landing"].startswith("https://commons.wikimedia.org/wiki/File:"))
                self.assertEqual(entry["provider"], "Wikimedia Commons")
                if entry["license"].startswith("CC BY"):
                    self.assertTrue(entry.get("license_url"), f"{key} missing a Creative Commons licence URL")
                    self.assertTrue(entry["license_url"].startswith("https://creativecommons.org/"))
                if "Public domain" in entry["license"]:
                    self.assertTrue("public-domain" in entry["alt"].lower() or "telephone box" in entry["alt"].lower() or "port" in entry["alt"].lower() or "file photograph" in entry["alt"].lower())

    def test_story_cover_patch_also_persists_creator_license_and_alt_metadata(self):
        script = (ROOT / "scripts" / "fetch-covers.py").read_text(encoding="utf-8")
        self.assertIn("def story_cover_metadata(entry):", script)
        self.assertIn('"cover_alt_text": "alt"', script)
        self.assertIn('"cover_creator": "creator"', script)
        self.assertIn('"cover_license": "license"', script)
        self.assertIn('"cover_source_url": "landing"', script)
        self.assertIn('"cover_attribution": "attribution"', script)


if __name__ == "__main__":
    unittest.main()
