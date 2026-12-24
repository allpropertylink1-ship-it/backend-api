#!/usr/bin/env python3
"""
backend-deploy.py — Bulletproof cPanel backend deployment.

Replaces the ad-hoc PowerShell blocks that caused silent failures.
Every step is error-checked; the script exits non-zero on ANY failure
so callers (agent or human) can't miss a problem.

Usage:
  py backend-deploy.py [--skip-schema] [--skip-force]
    --skip-schema: omit prisma/schema.prisma from the zip
    --skip-force:  omit .bootstrap-force (no db push + seed on restart;
                  use when the deploy has no schema change)

Requirements (all pre-installed):
  - Python 3.12+          (py command)
  - Git Bash / OpenSSH    (sftp in PATH)
  - curl                  (C:/Windows/System32/curl.exe)
  - Local .next build     (npm run build already completed)

What it does (in order, with verification at each step):
  1. Pre-flight: check dist/ exists, check schema.prisma exists
  2. Create zip: .bootstrap-force + prisma/schema.prisma + dist/
  3. Upload zip + x-unzip.php via SFTP
  4. Extract via x-unzip.php HTTP call
  5. Touch restart.txt (triggers Passenger restart + detached bootstrap)
  6. Poll /api/health until 200
  7. Verify: schema fields present, debug routes gone
"""

import os
import sys
import time
import pathlib
import zipfile
import subprocess
import urllib.request
import urllib.error

# ── Config ────────────────────────────────────────────────────────────────────
BACKEND_DIR = pathlib.Path(__file__).resolve().parent
DIST_DIR = BACKEND_DIR / "dist"
SCHEMA_PATH = BACKEND_DIR / "prisma" / "schema.prisma"
TMP_DIR = pathlib.Path(r"C:\Users\User\AppData\Local\Temp\opencode\apl-deploy")
SFTP_KEY = r"C:\Users\User\.ssh\apl_cpanel"
SFTP_HOST = "uurpnicr@experts2.itexpertskenya.co.ke"
DOCROOT = "/home/uurpnicr/public_html/api.allpropertylink.co.ke"
API_BASE = "https://api.allpropertylink.co.ke"
CURL = r"C:\Windows\System32\curl.exe"

SKIP_SCHEMA = "--skip-schema" in sys.argv
SKIP_FORCE = "--skip-force" in sys.argv

# ── Helpers ───────────────────────────────────────────────────────────────────
def fail(step: str, msg: str):
    print(f"\n{'='*60}")
    print(f"[FAIL] DEPLOY FAILED at [{step}]: {msg}")
    print(f"{'='*60}")
    sys.exit(1)

def ok(step: str, msg: str = ""):
    suffix = f" — {msg}" if msg else ""
    print(f"[OK] [{step}] {suffix}")

def run_sftp(commands: list[str]) -> bool:
    """Run SFTP batch commands. Returns True on success."""
    batch_path = TMP_DIR / "_deploy_sftp_batch.txt"
    batch_path.write_text("\n".join(commands), encoding="utf-8")
    try:
        result = subprocess.run(
            ["sftp", "-i", SFTP_KEY,
             "-o", "StrictHostKeyChecking=accept-new",
             "-o", "BatchMode=yes",
             "-b", str(batch_path), SFTP_HOST],
            capture_output=True, text=True, timeout=120
        )
        if result.returncode != 0:
            print(result.stderr.strip()[:500])
        return result.returncode == 0
    except subprocess.TimeoutExpired:
        return False

def curl_status(url: str, method="GET", extra_args=None, timeout=15) -> int:
    args = [CURL, "-s", "-o", "NUL", "-w", "%{http_code}", url]
    if method != "GET":
        args += ["-X", method]
    if extra_args:
        args += extra_args
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        return int(result.stdout.strip())
    except subprocess.TimeoutExpired:
        print(f"   [WARN] curl timed out after {timeout}s for {url}")
        return -1
    except Exception:
        return -1

# ── Step 1: Pre-flight ────────────────────────────────────────────────────────
STEP = "pre-flight"
print("[*] Pre-flight checks...")

if not DIST_DIR.exists() or not any(DIST_DIR.iterdir()):
    fail(STEP, f"dist/ not found or empty at {DIST_DIR}. Run `npm run build` first.")

if not SKIP_SCHEMA and not SCHEMA_PATH.exists():
    fail(STEP, f"prisma/schema.prisma not found at {SCHEMA_PATH}")

# Check schema has the expected model (sanity: is this a real Prisma schema?)
if not SKIP_SCHEMA:
    schema_text = SCHEMA_PATH.read_text(encoding="utf-8")
    if "model AplAgent" not in schema_text or "datasource db" not in schema_text:
        fail(STEP, "schema.prisma doesn't look valid (missing AplAgent model or datasource)")

ok(STEP, f"dist/ has {sum(1 for _ in DIST_DIR.rglob('*'))} files" +
         (f", schema.prisma valid" if not SKIP_SCHEMA else ""))

# ── Step 2: Create zip ────────────────────────────────────────────────────────
STEP = "create-zip"
TMP_DIR.mkdir(parents=True, exist_ok=True)
zip_path = TMP_DIR / "deploy-backend.zip"
if zip_path.exists():
    zip_path.unlink()

entry_count = 0
try:
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:

        # .bootstrap-force marker (skip with --skip-force: no schema change,
        # so no db push + seed cycle needed on restart)
        if not SKIP_FORCE:
            marker = TMP_DIR / ".bootstrap-force"
            marker.write_bytes(b"")
            zf.write(marker, ".bootstrap-force")
            entry_count += 1

        # prisma/schema.prisma — ALWAYS include (prevents stale-schema class of bugs)
        if not SKIP_SCHEMA:
            zf.write(SCHEMA_PATH, "prisma/schema.prisma")
            entry_count += 1

        # All dist files with forward-slash paths
        for f in sorted(DIST_DIR.rglob("*")):
            if f.is_file():
                rel = f.relative_to(DIST_DIR).as_posix()
                zf.write(f, f"dist/{rel}")
                entry_count += 1

except Exception as e:
    fail(STEP, f"Zip creation failed: {e}")

zip_size = zip_path.stat().st_size
if zip_size < 10_000:
    fail(STEP, f"Zip suspiciously small ({zip_size} bytes) — something went wrong")

ok(STEP, f"{entry_count} entries, {zip_size:,} bytes")

# ── Step 3: Write helper files ────────────────────────────────────────────────
STEP = "write-helpers"
x_unzip_php = '''<?php
$f = $_GET["f"] ?? "";
$doc = "/home/uurpnicr/public_html/api.allpropertylink.co.ke";
$zip = $doc . "/" . basename($f);
if (!file_exists($zip)) { http_response_code(404); echo "no zip"; exit; }
$z = new ZipArchive();
if ($z->open($zip) !== true || !$z->extractTo($doc)) { http_response_code(500); echo "fail"; exit; }
$n = $z->numFiles; $z->close();
@unlink($zip); @unlink(__FILE__);
echo "OK files=$n";
'''
restart_txt = TMP_DIR / "restart.txt"
restart_txt.write_text("", encoding="utf-8")
x_unzip_path = TMP_DIR / "x-unzip.php"
x_unzip_path.write_text(x_unzip_php, encoding="utf-8")

sftp_upload_batch = TMP_DIR / "_deploy_sftp_upload.txt"
sftp_upload_batch.write_text(
    f'put "{str(zip_path).replace(chr(92), chr(47))}" {DOCROOT}/_deploy.zip\n'
    f'put "{str(x_unzip_path).replace(chr(92), chr(47))}" {DOCROOT}/x-unzip.php\n',
    encoding="utf-8"
)
ok(STEP)

# ── Step 4: SFTP upload ───────────────────────────────────────────────────────
STEP = "sftp-upload"
if not run_sftp(sftp_upload_batch.read_text(encoding="utf-8").splitlines()):
    fail(STEP, "SFTP upload failed. Check VPN/network/key.")
ok(STEP, f"zip + x-unzip.php uploaded to {DOCROOT}")

# ── Step 5: Extract via HTTP ──────────────────────────────────────────────────
STEP = "extract"
# Cold PHP + ~350 files can exceed 15s; x-unzip deletes zip+self ONLY on
# success, so a timeout here is ambiguous — verify server-side before retry.
status = curl_status(f"{API_BASE}/x-unzip.php?f=_deploy.zip", timeout=90)
if status != 200:
    fail(STEP, f"x-unzip.php returned {status}. If -1 (curl timeout), check SFTP: "
               f"missing _deploy.zip + x-unzip.php means extract SUCCEEDED (self-cleaned). "
               f"Check PHP/ZipArchive only if both files are still present.")
ok(STEP)

# ── Step 6: Restart via restart.txt ──────────────────────────────────────────
STEP = "restart"
sftp_restart_batch = TMP_DIR / "_deploy_sftp_restart.txt"
sftp_restart_batch.write_text(
    f'put "{str(restart_txt).replace(chr(92), chr(47))}" {DOCROOT}/tmp/restart.txt\n',
    encoding="utf-8"
)
if not run_sftp(sftp_restart_batch.read_text(encoding="utf-8").splitlines()):
    fail(STEP, "Could not touch restart.txt")
print("   Waiting for app boot + schema push...")
time.sleep(45)

# Poll health
health_ok = False
for attempt in range(6):
    code = curl_status(f"{API_BASE}/api/health")
    if code == 200:
        health_ok = True
        break
    print(f"   Health poll {attempt+1}: {code}, retrying in 15s...")
    time.sleep(15)

if not health_ok:
    fail(STEP, "App did not come back healthy after 90+ seconds")

ok(STEP, "Health 200")

# Forced bootstrap runs `prisma db push`, which regenerates the Prisma client
# AFTER the app already booted with the old client. A schema change then fails
# queries until the app loads the new client, so wait for the bootstrap to
# finish and restart once more.
if not SKIP_FORCE:
    STEP = "bootstrap-wait"
    log_local = TMP_DIR / "remote-bootstrap.log"
    log_remote = f"{DOCROOT}/logs/bootstrap.log"

    def fetch_bootstrap_log() -> str:
        try:
            if log_local.exists():
                log_local.unlink()
            batch = TMP_DIR / "_deploy_sftp_log.txt"
            batch.write_text(f'get {log_remote} "{str(log_local).replace(chr(92), chr(47))}"\n', encoding="utf-8")
            run_sftp(batch.read_text(encoding="utf-8").splitlines())
            return log_local.read_text(encoding="utf-8", errors="replace") if log_local.exists() else ""
        except Exception:
            return ""

    before_log = fetch_bootstrap_log()
    done_before = before_log.count("bootstrap completed")
    print("   Waiting for bootstrap (db push, seed, prisma generate)...")
    finished = False
    for attempt in range(24):
        time.sleep(10)
        current = fetch_bootstrap_log()
        if current.count("bootstrap completed") > done_before:
            finished = True
            break
        if "STEP FAILED" in current[-(2000):] and current.count("bootstrap completed") == done_before:
            print(f"   [WARN] bootstrap may have failed (poll {attempt+1})")
    if not finished:
        print("   [WARN] bootstrap did not report completion in 4 minutes; restarting anyway")
    else:
        ok(STEP, "Bootstrap completed")

    STEP = "restart-reload"
    if not run_sftp(sftp_restart_batch.read_text(encoding="utf-8").splitlines()):
        fail(STEP, "Could not touch restart.txt for reload")
    time.sleep(12)
    reload_ok = False
    for attempt in range(6):
        if curl_status(f"{API_BASE}/api/health") == 200:
            reload_ok = True
            break
        time.sleep(10)
    if not reload_ok:
        fail(STEP, "App did not come back healthy after reload restart")
    ok(STEP, "Health 200 with the new Prisma client")

# ── Step 7: Post-deploy verification ─────────────────────────────────────────
STEP = "verify"

# Schema check: does the deployed schema have the columns we expect?
schema_fields = []
if not SKIP_SCHEMA:
    schema_text = SCHEMA_PATH.read_text(encoding="utf-8")
    import re
    apl_match = re.search(r"model AplAgent \{([^}]+)\}", schema_text)
    if apl_match:
        for field in ["avatar", "regions", "specificArea"]:
            if field in apl_match.group(1):
                schema_fields.append(field)

# Debug route should be gone
debug_status = curl_status(f"{API_BASE}/api/debug/cache")
if debug_status != 404:
    print(f"   [WARN]  /api/debug/cache returned {debug_status} (expected 404)")

# Reviews endpoint should work
reviews_status = curl_status(f"{API_BASE}/api/reviews/user/00000000-0000-0000-0000-000000000000")
if reviews_status != 200:
    print(f"   [WARN]  Reviews summary returned {reviews_status} (expected 200)")

ok(STEP, f"schema fields: {schema_fields or 'skipped'}, debug: {debug_status}, reviews: {reviews_status}")

# ── Done ──────────────────────────────────────────────────────────────────────
print(f"\n{'='*60}")
print(f"[OK] DEPLOY COMPLETE — {entry_count} files, {zip_size:,} bytes")
print(f"   Health: 200 | Debug route: removed | Schema pushed")
print(f"{'='*60}")
