import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import lan_release as lan

SHA = "a" * 40
VERSION = "0.97.0"
TAG = "lan-v" + VERSION
BRANCH = "personal/preferred-lan-addresses-" + VERSION


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.assets = []
        self.info = {"tag_name": TAG, "target_commitish": SHA, "draft": True, "id": 7}
        self.refs = []
        self.created = False
        self.uploads = []
        self.run_data = {
            "head_repository": {"full_name": lan.REPO}, "head_branch": BRANCH,
            "head_sha": SHA, "event": "push", "status": "completed", "conclusion": "success",
            "path": ".github/workflows/lan-appimage.yml", "run_attempt": 2,
        }
        self.enterContext(patch.object(lan, "api", self.api))
        self.enterContext(patch.dict(os.environ, {"CANDIDATE_RUN": "12"}, clear=True))
        directory = self.enterContext(tempfile.TemporaryDirectory(dir="."))
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(directory)
        Path("dist").mkdir()

    def api(self, path, *args):
        if path == "actions/runs/12":
            return self.run_data
        if path == "git/ref/heads/" + BRANCH:
            return {"object": {"sha": SHA}}
        if path == "git/matching-refs/tags/" + TAG:
            return self.refs
        if path == "releases?per_page=100":
            return [[self.info] if self.created else []]
        if path == "releases":
            self.assertIn("draft=true", args)
            self.assertIn("target_commitish=" + SHA, args)
            self.created = True
            return self.info
        if path == "releases/7":
            return self.info
        if path == "releases/7/assets?per_page=100":
            return [self.assets]
        self.assertTrue(path.startswith("https://uploads.github.com/repos/Edd-Gao/openbot/releases/7/assets?name="))
        name = path.split("=")[1]
        self.uploads.append(name)
        item = {"name": name, "state": "uploaded", "digest": "sha256:" + lan.digest(Path(args[args.index("--input") + 1]))}
        self.assets.append(item)
        return item

    def record(self, platform="linux"):
        for name in lan.filenames(platform, VERSION):
            Path("dist", name).write_text(name)
        hashes = lan.candidate(platform, VERSION, SHA, True)
        os.environ["RECEIPT_SHA256"] = hashes[f"SHA256SUMS-{platform}.txt"]
        return lan.candidate(platform, VERSION, SHA)

    def attach(self, hashes, mode="draft"):
        lan.attach(VERSION, SHA, BRANCH, hashes, mode)

    def test_resume(self):
        hashes = self.record()
        self.attach(hashes)
        self.assertEqual(self.uploads[-1], "latest-linux.yml")
        self.attach(hashes)
        self.assertCountEqual(self.uploads, hashes)

    def test_reject_mac_candidate(self):
        with self.assertRaisesRegex(ValueError, "Only Linux"):
            lan.candidate("macos", VERSION, SHA, True)
        self.run_data["path"] = ".github/workflows/macos-signing.yml"
        for platform in ("linux", "macos"):
            with self.assertRaises(ValueError):
                lan.select(platform, SHA, BRANCH)
        with self.assertRaisesRegex(ValueError, "exact Linux"):
            self.attach({**self.record(), "latest-mac.yml": "a" * 64})
        self.assertFalse(self.created)
        self.assertFalse(self.uploads)

    def test_public_supplement(self):
        hashes = self.record()
        self.created = True
        self.info["draft"] = False
        self.refs = [{"ref": "refs/tags/" + TAG, "object": {"type": "commit", "sha": SHA}}]
        self.assets.append({"name": "latest-mac.yml"})
        self.attach(hashes, "supplement-public")
        self.assertCountEqual(self.uploads, hashes)
        self.assertEqual(self.uploads[-1], "latest-linux.yml")

    def test_reject_wrong_tag(self):
        self.refs = [{"ref": "refs/tags/" + TAG, "object": {"type": "commit", "sha": "b" * 40}}]
        with self.assertRaisesRegex(ValueError, "tag target"):
            self.attach(self.record())
        self.assertFalse(self.created)

    def test_reject_release_mismatch(self):
        self.created = True
        hashes = self.record()
        self.info["target_commitish"] = "main"
        with self.assertRaisesRegex(ValueError, "release state"):
            self.attach(hashes)
        self.info.update(target_commitish=SHA, draft=False)
        with self.assertRaisesRegex(ValueError, "release state"):
            self.attach(hashes)
        with self.assertRaisesRegex(ValueError, "Missing public tag"):
            self.attach(hashes, "supplement-public")
        self.assertFalse(self.uploads)

    def test_reject_collision_before_upload(self):
        self.created = True
        hashes = self.record()
        for value in (None, "sha256:wrong"):
            self.assets = [{"name": "latest-linux.yml", "state": "uploaded", "digest": value}]
            with self.assertRaisesRegex(ValueError, "Unverified"):
                self.attach(hashes)
        self.assertFalse(self.uploads)

    def test_reject_changed_bytes(self):
        self.record()
        Path("candidate/latest-linux.yml").write_text("different")
        with self.assertRaisesRegex(ValueError, "checksums"):
            lan.candidate("linux", VERSION, SHA)

    def test_reject_wrong_approval_or_source(self):
        self.record()
        os.environ["RECEIPT_SHA256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "approved"):
            lan.candidate("linux", VERSION, SHA)
        with self.assertRaisesRegex(ValueError, "candidate source"):
            lan.candidate("linux", VERSION, "b" * 40)

    def test_wrong_dispatch(self):
        Path("package.json").write_text('{"version": "0.97.0"}')
        os.environ.update(GITHUB_REPOSITORY=lan.REPO, GITHUB_REF="refs/heads/" + BRANCH,
                          GITHUB_EVENT_NAME="workflow_dispatch", BUILD_SOURCE_SHA=SHA,
                          GITHUB_SHA=SHA, EXPECTED_SHA="b" * 40)
        with self.assertRaisesRegex(ValueError, "Dispatch SHA"):
            lan.source()
        os.environ.update(EXPECTED_SHA=SHA, GITHUB_REF="refs/tags/" + TAG)
        with self.assertRaisesRegex(ValueError, "branch"):
            lan.source()

    def test_partial_retry(self):
        hashes = self.record()
        self.created = True
        name = "source-linux.txt"
        self.assets.append({"name": name, "state": "uploaded", "digest": "sha256:" + hashes[name]})
        self.attach(hashes)
        self.assertCountEqual(self.uploads, set(hashes) - {name})

    def test_select(self):
        self.assertEqual(lan.select("linux", SHA, BRANCH), f"lan-linux-{SHA}-2")
        for platform, sha in (("macos", SHA), ("linux", "b" * 40)):
            with self.assertRaises(ValueError):
                lan.select(platform, sha, BRANCH)
        self.run_data["conclusion"] = "failure"
        with self.assertRaises(ValueError):
            lan.select("linux", SHA, BRANCH)


if __name__ == "__main__":
    unittest.main()
