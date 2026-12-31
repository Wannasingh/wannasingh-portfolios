#!/usr/bin/env python3
"""PF-36: run sonar-scanner with SONAR_TOKEN read from Infisical.

Jenkins passes the portfolio-infisical-staging machine identity in
INFISICAL_UNIVERSAL_AUTH_CLIENT_ID / _SECRET. This logs in over HTTPS, reads
SONAR_TOKEN from staging /CI_Sonar, and runs `sonar-scanner` with the token in
its environment only (never as an argument, never printed). Extra arguments are
passed to the scanner. The exit code is the scanner's (non-zero when the
quality gate fails, because sonar.qualitygate.wait is on).
"""

import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

INFISICAL = os.environ.get("INFISICAL_DOMAIN", "https://infisical.tail3c81d5.ts.net").rstrip("/")
PROJECT = os.environ.get("INFISICAL_PROJECT_ID", "")
ENV_SLUG = os.environ.get("SONAR_INFISICAL_ENV", "staging")
SECRET_PATH = "/CI_Sonar"
SECRET_KEY = "SONAR_TOKEN"

# Never handed on to the scanner.
CREDENTIAL_VARS = ("INFISICAL_UNIVERSAL_AUTH_CLIENT_ID", "INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET",
                   "INFISICAL_TOKEN", "SONAR_LOGIN", "SONARQUBE_SCANNER_PARAMS")


class Failure(Exception):
    pass


def call(url, *, method="GET", headers=None, body=None, timeout=20):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    if data is not None:
        req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "pf-ci-sonar")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, None
    except (urllib.error.URLError, TimeoutError):
        return 0, None


def sonar_token(env):
    cid = env.get("INFISICAL_UNIVERSAL_AUTH_CLIENT_ID")
    csec = env.get("INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET")
    if not (cid and csec and PROJECT):
        raise Failure("Infisical identity or project id missing")
    if urllib.parse.urlsplit(INFISICAL).scheme != "https":
        raise Failure("Infisical must be reached over HTTPS")
    status, res = call(f"{INFISICAL}/api/v1/auth/universal-auth/login", method="POST",
                       body={"clientId": cid, "clientSecret": csec})
    access = res.get("accessToken") if isinstance(res, dict) else None
    if status != 200 or not access:
        raise Failure(f"Infisical login failed (HTTP {status})")
    q = urllib.parse.urlencode({"workspaceId": PROJECT, "environment": ENV_SLUG,
                                "secretPath": SECRET_PATH, "include_imports": "false"})
    status, res = call(f"{INFISICAL}/api/v3/secrets/raw/{SECRET_KEY}?{q}",
                       headers={"Authorization": f"Bearer {access}"})
    value = (res.get("secret") or {}).get("secretValue") if isinstance(res, dict) else None
    if status != 200 or not isinstance(value, str) or not value.strip():
        raise Failure(f"{SECRET_KEY} not found in Infisical {ENV_SLUG} {SECRET_PATH} (HTTP {status})")
    return value.strip()


def main(argv):
    env = dict(os.environ)
    try:
        token = sonar_token(env)
    except Failure as e:
        print(f"[FAIL] SonarQube: {e}", flush=True)
        return 2
    for key in CREDENTIAL_VARS:
        env.pop(key, None)
    env["SONAR_TOKEN"] = token
    print(f"[OK] SonarQube: {SECRET_KEY} read from Infisical {ENV_SLUG} {SECRET_PATH}", flush=True)
    return subprocess.run(["sonar-scanner", *argv], env=env).returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
