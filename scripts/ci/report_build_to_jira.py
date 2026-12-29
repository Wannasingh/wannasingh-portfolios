#!/usr/bin/env python3
"""Post a Jenkins build/deploy report to every PF-<n> Jira issue referenced by the build (PF-16).

Keys are collected from the branch name and from every commit since the last successful build
(GIT_PREVIOUS_SUCCESSFUL_COMMIT..GIT_COMMIT), falling back to the latest commit.
Standard library only. Never fails the build: errors are printed and the exit code is 0.

  JIRA_USER / JIRA_TOKEN come from the `jira-api-creds` Jenkins credential.
  python3 scripts/ci/report_build_to_jira.py --status SUCCESS --deployed staging [--dry-run]
"""

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

JIRA_BASE_URL = os.environ.get("JIRA_BASE_URL", "https://sarankhtn.atlassian.net")
GITHUB_URL = "https://github.com/Wannasingh/wannasingh-portfolios"
KEY_PATTERN = re.compile(r"\bPF-\d+\b", re.IGNORECASE)


def plain(text: str, limit: int = 200) -> str:
    """Commit text is written by anyone who can push: strip Jira wiki markup (links, macros,
    tables, mentions) so a commit message cannot inject content into the issue comment."""
    text = re.sub(r"[\[\]{}|!~^*_+#@<>\\]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]
ICONS = {"SUCCESS": "(/)", "UNSTABLE": "(!)", "FAILURE": "(x)", "ABORTED": "(off)"}


def git(*args: str) -> str:
    try:
        return subprocess.check_output(["git", *args], text=True, stderr=subprocess.DEVNULL).strip()
    except Exception:
        return ""


def unique_keys(*texts: str) -> list[str]:
    seen: list[str] = []
    for text in texts:
        for key in KEY_PATTERN.findall(text or ""):
            if key.upper() not in seen:
                seen.append(key.upper())
    return seen


def commits_in_build() -> list[tuple[str, str]]:
    head = os.environ.get("GIT_COMMIT") or git("rev-parse", "HEAD")
    previous = os.environ.get("GIT_PREVIOUS_SUCCESSFUL_COMMIT", "")
    revs = f"{previous}..{head}" if previous and previous != head else f"-1 {head}"
    log = git("log", "--format=%H%x1f%B%x1e", *revs.split())
    commits = []
    for entry in log.split("\x1e"):
        if "\x1f" in entry:
            sha, body = entry.strip().split("\x1f", 1)
            commits.append((sha, body.strip()))
    return commits


def build_comment(args: argparse.Namespace, commits: list[tuple[str, str]]) -> str:
    status = args.status.upper()
    lines = [
        f"h3. {ICONS.get(status, '(?)')} Jenkins build #{args.build_number}: {status}",
        "||Field||Value||",
        f"|Branch|{args.branch or 'unknown'}|",
        f"|Image tag|{args.image_tag or 'n/a'}|",
        f"|Deployed to|{args.deployed or 'not deployed'}|",
    ]
    if args.build_url:
        lines.append(f"|Console|[Open build|{args.build_url}]|")
    if commits:
        lines.append("")
        lines.append("*Commits*")
        for sha, body in commits[:20]:
            subject = plain(body.splitlines()[0] if body else "")
            if not re.fullmatch(r"[0-9a-f]{40}", sha):
                continue
            lines.append(f"* [{sha[:7]}|{GITHUB_URL}/commit/{sha}] {subject}")
    return "\n".join(lines)


def post_comment(key: str, body: str, user: str, token: str) -> bool:
    auth = base64.b64encode(f"{user}:{token}".encode()).decode()
    req = urllib.request.Request(
        f"{JIRA_BASE_URL}/rest/api/2/issue/{key}/comment",
        data=json.dumps({"body": body}).encode(),
        headers={"Authorization": f"Basic {auth}", "Content-Type": "application/json", "User-Agent": "portfolio-ci/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            print(f"[OK] report posted to {key} (HTTP {resp.status})")
            return True
    except urllib.error.HTTPError as err:
        print(f"[WARN] {key}: HTTP {err.code} {err.read().decode(errors='replace')[:200]}", file=sys.stderr)
    except Exception as err:  # network errors must not fail the build
        print(f"[WARN] {key}: {err}", file=sys.stderr)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--status", default=os.environ.get("CI_BUILD_RESULT", "SUCCESS"))
    parser.add_argument("--branch", default=os.environ.get("BRANCH_NAME", ""))
    parser.add_argument("--build-number", default=os.environ.get("BUILD_NUMBER", "0"))
    parser.add_argument("--build-url", default=os.environ.get("BUILD_URL", ""))
    parser.add_argument("--image-tag", default=os.environ.get("IMAGE_TAG", ""))
    parser.add_argument("--deployed", default=os.environ.get("CI_DEPLOYED_TO", ""))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    commits = commits_in_build()
    keys = unique_keys(args.branch, *(body for _, body in commits))
    if not keys:
        print("[INFO] no PF issue key in branch or commits; nothing to report")
        return 0

    body = build_comment(args, commits)
    if args.dry_run:
        print(f"[DRY RUN] would post to {', '.join(keys)}:\n{body}")
        return 0

    user, token = os.environ.get("JIRA_USER", ""), os.environ.get("JIRA_TOKEN", "")
    if not user or not token:
        print("[WARN] JIRA_USER / JIRA_TOKEN not set; skipping", file=sys.stderr)
        return 0
    for key in keys:
        post_comment(key, body, user, token)
    return 0


if __name__ == "__main__":
    sys.exit(main())
