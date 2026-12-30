#!/usr/bin/env python3
"""PF-26 credentials preflight: prove every Jenkins credential the pipeline uses still works.

Prints one OK/FAIL line per check and, for Infisical, only the *names* of missing keys.
No secret value is ever printed, logged, or put on a command line: everything arrives
through the environment (set by withCredentials) and goes out in request bodies/headers.

Checks (each only if its variables are present):
  Infisical  portfolio-infisical-staging / -prod: universal-auth login, then the keys the
             deploy needs exist in /, /Google_Auth and /R2 of that environment.
  Jira       jira-api-creds: /rest/api/3/myself and PF project visibility.
  Slack      slack-bot-token: auth.test.
  GitHub     github-pat: /user and read access to the repository.
Exit code 1 if a deploy credential fails; Slack and GitHub only warn (not needed to deploy).
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

INFISICAL = os.environ.get("INFISICAL_DOMAIN", "https://infisical.tail3c81d5.ts.net").rstrip("/")
PROJECT = os.environ.get("INFISICAL_PROJECT_ID", "")
JIRA = "https://sarankhtn.atlassian.net"
REPO = "Wannasingh/wannasingh-portfolios"

# What remote-deploy.sh refuses to deploy without, per Infisical folder.
REQUIRED = {
    "/": ["MARIADB_URL", "JWT_SECRET", "PUBLIC_BASE_URL"],
    "/Google_Auth": ["web"],
    "/R2": ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"],
}

failures = []


def report(name, ok, detail="", required=True):
    tag = "OK" if ok else ("FAIL" if required else "WARN")
    print(f"[{tag}] {name}{(': ' + detail) if detail else ''}", flush=True)
    if not ok and required:
        failures.append(name)


def call(url, *, method="GET", headers=None, body=None, timeout=20):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    if data is not None:
        req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "pf-ci-preflight")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, TimeoutError) as e:
        return 0, str(getattr(e, "reason", e))


def infisical(label, env_slug, id_var, secret_var):
    cid, csec = os.environ.get(id_var), os.environ.get(secret_var)
    if not (cid and csec):
        return
    status, res = call(f"{INFISICAL}/api/v1/auth/universal-auth/login", method="POST",
                       body={"clientId": cid, "clientSecret": csec})
    token = (res or {}).get("accessToken") if isinstance(res, dict) else None
    if status != 200 or not token:
        report(f"{label}: login", False, f"HTTP {status}")
        return
    report(f"{label}: login", True)
    auth = {"Authorization": f"Bearer {token}"}
    for path, keys in REQUIRED.items():
        q = urllib.parse.urlencode({"workspaceId": PROJECT, "environment": env_slug,
                                    "secretPath": path, "viewSecretValue": "false",
                                    "include_imports": "false"})
        status, res = call(f"{INFISICAL}/api/v3/secrets/raw?{q}", headers=auth)
        if status != 200 or not isinstance(res, dict):
            report(f"{label}: read {path}", False, f"HTTP {status}")
            continue
        present = {s.get("secretKey") for s in res.get("secrets", [])}
        res = None  # drop the response (values are hidden, but keep nothing around)
        missing = [k for k in keys if k not in present]
        report(f"{label}: keys in {path}", not missing,
               ("missing " + ", ".join(missing)) if missing else f"{len(keys)} required present")


def jira():
    user, tok = os.environ.get("JIRA_USER"), os.environ.get("JIRA_TOKEN")
    if not (user and tok):
        return
    basic = base64.b64encode(f"{user}:{tok}".encode()).decode()
    h = {"Authorization": f"Basic {basic}", "Accept": "application/json"}
    status, _ = call(f"{JIRA}/rest/api/3/myself", headers=h)
    report("jira-api-creds: sign-in", status == 200, f"HTTP {status}")
    status, _ = call(f"{JIRA}/rest/api/3/project/PF", headers=h)
    report("jira-api-creds: project PF visible", status == 200, f"HTTP {status}")


def slack():
    tok = os.environ.get("SLACK_TOKEN")
    if not tok:
        return
    status, res = call("https://slack.com/api/auth.test", method="POST",
                       headers={"Authorization": f"Bearer {tok}"}, body={})
    ok = status == 200 and isinstance(res, dict) and res.get("ok") is True
    detail = "signed in" if ok else ((res or {}).get("error") if isinstance(res, dict) else f"HTTP {status}")
    report("slack-bot-token: auth.test", ok, detail, required=False)


def github():
    tok = os.environ.get("GITHUB_TOKEN")
    if not tok:
        return
    h = {"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json"}
    status, _ = call("https://api.github.com/user", headers=h)
    report("github-pat: sign-in", status == 200, f"HTTP {status}", required=False)
    status, _ = call(f"https://api.github.com/repos/{REPO}", headers=h)
    report("github-pat: repository readable", status == 200, f"HTTP {status}", required=False)


if __name__ == "__main__":
    infisical("portfolio-infisical-staging", "staging", "IFS_STAGING_ID", "IFS_STAGING_SECRET")
    infisical("portfolio-infisical-prod", "prod", "IFS_PROD_ID", "IFS_PROD_SECRET")
    jira()
    slack()
    github()
    if failures:
        print(f"{len(failures)} credential check(s) failed: {', '.join(failures)}", flush=True)
        sys.exit(1)
    print("All credential checks passed.", flush=True)
