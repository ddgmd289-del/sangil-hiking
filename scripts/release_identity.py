"""Fail-closed selection of a preview build or the registered Play app.

The Play inputs are public metadata copied from the owner's Play Console.
Never read a key, password or login credential from a workflow input.
"""
import os
import re
import sys

PLAY_PACKAGE = "kr.sangil.myhiking"
PREVIEW_PACKAGE = PLAY_PACKAGE + ".preview"
MAX_VERSION_CODE = 2_100_000_000
FIRST_RELEASE_REF = "refs/heads/release/play-closed-test-20261223"
COURSE_TEST_REF = "refs/heads/release/play-closed-test-course-follow-20261223"


def version_number(value, label, minimum):
    if not re.fullmatch(r"[0-9]{1,10}", value or ""):
        raise ValueError(f"{label}: enter a confirmed integer")
    number = int(value)
    if not minimum <= number <= MAX_VERSION_CODE:
        raise ValueError(f"{label}: outside supported version-code range")
    return number


def normalize_cert(value):
    raw = (value or "").strip()
    if not re.fullmatch(r"(?:[0-9a-fA-F]{64}|(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})", raw):
        raise ValueError("Enter the Play Console UPLOAD key certificate SHA-256 (64 hex digits)")
    return raw.replace(":", "").lower()


def choose(env):
    target = env.get("REQUESTED_TARGET") or "preview"
    run = version_number(env.get("GITHUB_RUN_NUMBER"), "run number", 1)
    expected_cert = ""
    if target == "preview":
        if env.get("PLAY_MAX_VERSION") or env.get("PLAY_UPLOAD_SHA256"):
            raise ValueError("Play inputs are only accepted for Play candidate mode")
        package, code, suffix = PREVIEW_PACKAGE, run, "-preview"
    elif target in ("play-candidate", "play-first-candidate", "play-update-candidate"):
        if target == "play-candidate":
            if env.get("GITHUB_EVENT_NAME") != "workflow_dispatch":
                raise ValueError("Play candidate mode requires a manual workflow dispatch")
        elif target == "play-update-candidate":
            if env.get("GITHUB_EVENT_NAME") != "push" or env.get("GITHUB_REF") != COURSE_TEST_REF:
                raise ValueError("Update candidate restricted to the isolated course test branch")
        elif env.get("GITHUB_EVENT_NAME") != "push" or env.get("GITHUB_REF") != FIRST_RELEASE_REF:
            raise ValueError("First-upload candidate restricted to the dedicated release branch")
        highest = version_number(env.get("PLAY_MAX_VERSION"), "highest uploaded Play version code", 0)
        if target == "play-first-candidate" and highest != 0:
            raise ValueError("First-upload candidate requires an empty observed bundle library")
        if target == "play-update-candidate" and highest < 715:
            raise ValueError("Update candidate must exceed the observed published test version 715")
        expected_cert = normalize_cert(env.get("PLAY_UPLOAD_SHA256"))
        code = max(run, highest + 1)
        if code > MAX_VERSION_CODE:
            raise ValueError("No greater version code is available")
        package, suffix = PLAY_PACKAGE, ""
    else:
        raise ValueError("Unknown build target")
    return {
        "SANGIL_RELEASE_TARGET": target,
        "SANGIL_APPLICATION_ID": package,
        "SANGIL_VERSION_CODE": str(code),
        "SANGIL_VERSION_NAME": f"1.2.{code}{suffix}",
        "SANGIL_EXPECTED_UPLOAD_SHA256": expected_cert,
    }


if __name__ == "__main__":
    try:
        out = choose(os.environ)
    except ValueError as e:
        sys.exit(str(e))
    with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as f:
        f.writelines(f"{k}={v}\n" for k, v in out.items())
    print("Build target:", out["SANGIL_RELEASE_TARGET"], out["SANGIL_APPLICATION_ID"], out["SANGIL_VERSION_NAME"])
    if out["SANGIL_RELEASE_TARGET"] == "play-candidate":
        print("Manual registered-app candidate only; no automatic Play upload.")
    if out["SANGIL_RELEASE_TARGET"] == "play-first-candidate":
        print("First-upload candidate: signer matched to previously verified CI key, NOT yet registered/confirmed by Play. No automatic upload.")
