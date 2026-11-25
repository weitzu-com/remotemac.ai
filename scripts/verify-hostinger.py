#!/usr/bin/env python3
"""Check a staged or live Hostinger release without changing the host or DNS."""

import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MANIFEST = ROOT / "deploy-artifacts" / "remotemac-dns-cutover-20261123.json"
PAGES = {
    "/": "Dedicated Mac mini for development teams",
    "/pricing": "Machines and pricing",
    "/regions": "Regions",
    "/membership": "Membership",
    "/docs": "Purchasing API",
}
MISSING = "/does-not-exist-hostinger-release-check"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(NoRedirect())


def fetch(url):
    req = Request(url, headers={"User-Agent": "remotemac.ai-release-check/1.0", "Cache-Control": "no-cache"})
    try:
        response = OPENER.open(req, timeout=6)
    except HTTPError as error:
        response = error
    with response:
        limit = 256 * 1024 if response.headers.get_content_type() == "text/html" else 0
        body = response.read(limit).decode("utf-8", errors="replace") if limit else ""
        return response.code, response.headers, body


def page_check(base, path, expected_title):
    status, headers, body = fetch(base + path)
    if status != 200:
        return f"HTTP {status}, expected 200"
    platform = headers.get("Platform", "").strip().lower()
    if platform != "hostinger":
        return f"Platform header {platform or '(missing)'!r}, expected 'hostinger'"
    title = re.search(r"<title\b[^>]*>([^<]+)</title>", body, flags=re.I)
    if headers.get_content_type() != "text/html" or not title or expected_title not in title.group(1):
        return "Expected HTML release page was not served"
    if path == "/" and not re.search(r"<script\b[^>]+src=[\"']/_next/static/", body, flags=re.I):
        return "Home page is missing Next.js static bundles"
    return None


def missing_check(url):
    status, _, _ = fetch(url)
    return None if status == 404 else f"HTTP {status}, expected 404"


def archive_check(url):
    status, _, _ = fetch(url)
    return None if status in {403, 404} else f"HTTP {status}, expected 403 or 404 for the upload archive"


def redirect_check(domain):
    path = "/pricing?release-check=1"
    url = "https://" + domain + path
    expected = "https://www." + domain + path
    status, headers, _ = fetch(url)
    location = headers.get("Location")
    if status not in {301, 308} or urljoin(url, location or "") != expected:
        return f"HTTP {status}, Location {location!r}; expected permanent HTTPS www redirect to {expected}"
    return None


def dns_check(nameserver, record):
    if not shutil.which("dig"):
        return "dig is required for authoritative DNS verification"
    query = subprocess.run(
        ["dig", "@" + nameserver, record["name"], record["type"], "+time=2", "+tries=1", "+norecurse", "+noall", "+comments", "+answer"],
        capture_output=True, text=True, check=False, timeout=6,
    )
    if query.returncode != 0:
        return (query.stderr.strip() or query.stdout.strip()).split("\n")[0] or f"dig exit {query.returncode}"
    flags = re.search(r"(?m)^;; flags: ([^;]+);", query.stdout)
    if "status: NOERROR" not in query.stdout or not flags or "aa" not in flags.group(1).split():
        return "No authoritative NOERROR answer"
    records = set()
    for line in query.stdout.splitlines():
        if line.startswith(";"):
            continue
        fields = line.split()
        if len(fields) == 5 and fields[0].rstrip(".").lower() == record["name"].lower() and fields[3] == record["type"]:
            records.add((fields[4].rstrip(".").lower(), fields[1]))
    target = record["after"]["content"].rstrip(".").lower()
    ttl = str(record["after"]["ttl"])
    if records != {(target, ttl)}:
        return f"observed {sorted(records)}; expected {target} TTL {ttl}"
    return None


def read_manifest(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    domain = data["domain"]
    nameservers = data["authoritativeNameservers"]
    records = data["records"]
    preview = urlsplit(data["hostingerPreview"])
    hostname = r"[a-z0-9.-]+\.[a-z]{2,}"
    if not isinstance(domain, str) or not re.fullmatch(hostname, domain):
        raise ValueError("Invalid manifest domain")
    if (preview.scheme != "https" or not preview.hostname or not preview.hostname.endswith(".hostingersite.com")
            or preview.netloc != preview.hostname or preview.path not in {"", "/"} or preview.query or preview.fragment):
        raise ValueError("Manifest preview must be the HTTPS Hostinger preview origin")
    if not nameservers or not all(isinstance(ns, str) and re.fullmatch(hostname, ns) for ns in nameservers):
        raise ValueError("Invalid authoritative nameservers")
    if (len(records) != 2 or {(record["name"], record["type"]) for record in records} != {(domain, "A"), ("www." + domain, "CNAME")}
            or any(not isinstance(record["after"]["content"], str) or record["after"]["ttl"] <= 1 for record in records)):
        raise ValueError("Manifest must specify the new apex A and www CNAME with exact public TTLs")
    return data, f"https://{preview.hostname}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["staged", "live"])
    parser.add_argument("manifest", type=Path, nargs="?", default=DEFAULT_MANIFEST)
    parser.add_argument("--archive-name", help="ZIP basename to check is absent from the document root")
    args = parser.parse_args()
    if args.archive_name and not re.fullmatch(r"[A-Za-z0-9_.-]+\.zip", args.archive_name):
        parser.error("--archive-name requires a ZIP basename")
    try:
        manifest, preview = read_manifest(args.manifest)
    except (AttributeError, KeyError, TypeError, ValueError, OSError) as error:
        print(f"Invalid migration manifest: {error}", file=sys.stderr)
        return 2
    failures = 0

    def check(label, operation, *params):
        nonlocal failures
        try:
            reason = operation(*params)
        except (URLError, OSError, subprocess.TimeoutExpired, ValueError) as error:
            reason = str(error)
        if reason:
            failures += 1
            print(f"FAIL {label}: {reason}", flush=True)
        else:
            print(f"PASS {label}", flush=True)

    domain = manifest["domain"]
    if args.phase == "live":
        for nameserver in manifest["authoritativeNameservers"]:
            for record in manifest["records"]:
                check(f"{nameserver} {record['name']} {record['type']}", dns_check, nameserver, record)
        check("Validated HTTPS apex redirect", redirect_check, domain)
        base = "https://www." + domain
    else:
        base = preview
    for path, title in PAGES.items():
        check(base + path, page_check, base, path, title)
    check(base + MISSING, missing_check, base + MISSING)
    if args.archive_name:
        archive_url = base + "/" + quote(args.archive_name)
        check(archive_url, archive_check, archive_url)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
