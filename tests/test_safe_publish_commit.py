import os
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / "scripts" / "safe-publish-commit.sh"


def git(cwd, *args):
    return subprocess.run(
        ["git", *args], cwd=cwd, check=True, text=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )


class SafePublishCommitTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.remote = self.root / "remote.git"
        self.seed = self.root / "seed"
        self.work = self.root / "work"
        self.other = self.root / "other"
        git(self.root, "init", "--bare", "--initial-branch=main", str(self.remote))
        git(self.root, "clone", str(self.remote), str(self.seed))
        self.configure(self.seed)
        (self.seed / "README.md").write_text("base\n", encoding="utf-8")
        git(self.seed, "add", "README.md")
        git(self.seed, "commit", "-m", "base")
        git(self.seed, "push", "origin", "main")
        git(self.root, "clone", str(self.remote), str(self.work))
        git(self.root, "clone", str(self.remote), str(self.other))
        self.configure(self.work)
        self.configure(self.other)

    def tearDown(self):
        self.tmp.cleanup()

    @staticmethod
    def configure(repo):
        git(repo, "config", "user.name", "Publishing test")
        git(repo, "config", "user.email", "publishing-test@example.invalid")

    def test_rebases_local_output_onto_new_main_without_force_push(self):
        (self.other / "editor-change.txt").write_text("keep this\n", encoding="utf-8")
        git(self.other, "add", "editor-change.txt")
        git(self.other, "commit", "-m", "concurrent editor change")
        git(self.other, "push", "origin", "main")

        (self.work / "generated-output.txt").write_text("new stories\n", encoding="utf-8")
        git(self.work, "add", "generated-output.txt")
        subprocess.run(
            ["bash", str(HELPER), "publish generated output"],
            cwd=self.work, check=True, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )

        git(self.work, "fetch", "origin", "main")
        git(self.work, "reset", "--hard", "origin/main")
        self.assertEqual((self.work / "editor-change.txt").read_text(encoding="utf-8"), "keep this\n")
        self.assertEqual((self.work / "generated-output.txt").read_text(encoding="utf-8"), "new stories\n")

    def test_conflict_fails_safely_and_preserves_remote_main(self):
        (self.other / "README.md").write_text("editor version\n", encoding="utf-8")
        git(self.other, "add", "README.md")
        git(self.other, "commit", "-m", "editor updates same file")
        git(self.other, "push", "origin", "main")

        (self.work / "README.md").write_text("generated version\n", encoding="utf-8")
        git(self.work, "add", "README.md")
        result = subprocess.run(
            ["bash", str(HELPER), "conflicting generated output"],
            cwd=self.work, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("No force-push was attempted", result.stdout)
        git(self.other, "fetch", "origin", "main")
        git(self.other, "reset", "--hard", "origin/main")
        self.assertEqual((self.other / "README.md").read_text(encoding="utf-8"), "editor version\n")


if __name__ == "__main__":
    unittest.main()
