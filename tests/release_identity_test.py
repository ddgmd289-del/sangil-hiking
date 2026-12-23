import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from release_identity import choose, MAX_VERSION_CODE, FIRST_RELEASE_REF, COURSE_TEST_REF

class ReleaseIdentityTest(unittest.TestCase):
    def setUp(self):
        self.env = {"GITHUB_RUN_NUMBER": "712", "GITHUB_EVENT_NAME": "push"}

    def play(self, **overrides):
        env = self.env | {"REQUESTED_TARGET": "play-candidate", "GITHUB_EVENT_NAME": "workflow_dispatch", "PLAY_MAX_VERSION": "800", "PLAY_UPLOAD_SHA256": ":".join(["AB"] * 32)}
        return choose(env | overrides)

    def test_default_preview(self):
        result = choose(self.env)
        self.assertEqual(result["SANGIL_APPLICATION_ID"], "kr.sangil.myhiking.preview")
        self.assertEqual(result["SANGIL_VERSION_NAME"], "1.2.712-preview")

    def test_registered_package(self):
        result = self.play()
        self.assertEqual(result["SANGIL_APPLICATION_ID"], "kr.sangil.myhiking")
        self.assertEqual(result["SANGIL_VERSION_CODE"], "801")
        self.assertEqual(result["SANGIL_VERSION_NAME"], "1.2.801")
        self.assertEqual(result["SANGIL_EXPECTED_UPLOAD_SHA256"], "ab" * 32)

    def test_never_decrease_run_version(self):
        self.assertEqual(self.play(PLAY_MAX_VERSION="0")["SANGIL_VERSION_CODE"], "712")

    def test_push_cannot_build_registered_app(self):
        with self.assertRaises(ValueError):
            self.play(GITHUB_EVENT_NAME="push")

    def test_missing_or_invalid_public_metadata(self):
        for fields in ({"PLAY_MAX_VERSION": ""}, {"PLAY_MAX_VERSION": "-1"}, {"PLAY_MAX_VERSION": str(MAX_VERSION_CODE)}, {"PLAY_UPLOAD_SHA256": ""}, {"PLAY_UPLOAD_SHA256": "a" * 64 + "\nOTHER=bad"}):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.play(**fields)

    def test_preview_rejects_play_inputs(self):
        with self.assertRaises(ValueError):
            choose(self.env | {"PLAY_MAX_VERSION": "0"})

    def test_first_upload_isolated_branch(self):
        result = self.play(REQUESTED_TARGET="play-first-candidate", GITHUB_EVENT_NAME="push", GITHUB_REF=FIRST_RELEASE_REF, PLAY_MAX_VERSION="0")
        self.assertEqual(result["SANGIL_APPLICATION_ID"], "kr.sangil.myhiking")
        self.assertEqual(result["SANGIL_VERSION_CODE"], "712")

    def test_first_upload_fails_outside_branch_or_nonempty_library(self):
        for extras in ({"GITHUB_REF": "refs/heads/main"}, {"PLAY_MAX_VERSION": "1"}, {"GITHUB_EVENT_NAME": "workflow_dispatch"}):
            args = {"REQUESTED_TARGET": "play-first-candidate", "GITHUB_EVENT_NAME": "push", "GITHUB_REF": FIRST_RELEASE_REF, "PLAY_MAX_VERSION": "0"} | extras
            with self.subTest(extras=extras), self.assertRaises(ValueError):
                self.play(**args)

    def test_course_update_isolated_and_newer(self):
        args = {"REQUESTED_TARGET": "play-update-candidate", "GITHUB_EVENT_NAME": "push", "GITHUB_REF": COURSE_TEST_REF, "PLAY_MAX_VERSION": "715"}
        result = self.play(**args)
        self.assertEqual(result["SANGIL_APPLICATION_ID"], "kr.sangil.myhiking")
        self.assertEqual(result["SANGIL_VERSION_CODE"], "716")
        for extra in ({"PLAY_MAX_VERSION": "714"}, {"GITHUB_REF": FIRST_RELEASE_REF}, {"GITHUB_EVENT_NAME": "workflow_dispatch"}):
            with self.assertRaises(ValueError):
                self.play(**(args | extra))

    def test_unknown_target(self):
        with self.assertRaises(ValueError):
            choose(self.env | {"REQUESTED_TARGET": "arbitrary"})

if __name__ == "__main__":
    unittest.main()
