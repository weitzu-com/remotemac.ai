#!/usr/bin/env python3
"""Validate and package a public remotemac.ai Next.js static export."""

import argparse
from hashlib import sha256
from html.parser import HTMLParser
from os import link
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SOURCE = Path(__file__).resolve().parents[1]
SITE = "https://www.remotemac.ai"
PUBLIC_PAGES = ("pricing", "regions", "membership", "enterprise", "workloads", "security", "faq", "docs", "status")
PRIVATE_PAGES = ("console", "checkout")
EXTENSIONLESS_IMAGES = {"apple-icon", "opengraph-image"}
REQUIRED = (".htaccess", "index.html", "robots.txt", "sitemap.xml", "404.html", *EXTENSIONLESS_IMAGES)
STATIC_EXTENSIONS = {
    ".avif", ".css", ".gif", ".html", ".ico", ".jpeg", ".jpg", ".js", ".json", ".mp4",
    ".png", ".svg", ".txt", ".webm", ".webp", ".woff", ".woff2", ".xml",
}
FORBIDDEN_DIRECTORIES = {"node_modules", "pilot-api", "scripts", "out", "src"}
LOOPBACK_URL = re.compile(rb"https?://(?:localhost|127\.0\.0\.1|\[::1\]):[0-9]+", re.I)
SECRET = re.compile(rb"-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|\b(?:rms_demo_|rmk_demo_)[\w-]{43}\b|\b(?:sk_live_|rk_live_|sk_test_)[A-Za-z0-9]{16,}\b")


class Document(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.references = []
        self.canonicals = []
        self.robots = []
        self.feed(text)

    def handle_starttag(self, tag, values):
        attrs = dict(values)
        if tag == "meta" and attrs.get("name") == "robots":
            self.robots += [attrs.get("content", "")]
        if tag == "link" and attrs.get("rel") == "canonical":
            self.canonicals += [attrs.get("href")]
        elif tag in {"script", "img", "source"} and attrs.get("src"):
            self.references.append(attrs["src"])
        elif tag in {"a", "link"} and attrs.get("href"):
            self.references.append(attrs["href"])


def require(condition, message):
    if not condition:
        raise ValueError(message)


def static_files(export):
    for path in sorted(export.rglob("*")):
        relative = path.relative_to(export)
        name = relative.as_posix()
        require(not path.is_symlink(), f"Symbolic link in export: {name}")
        if name != ".htaccess":
            require(not any(part.startswith(".") or part.lower() in FORBIDDEN_DIRECTORIES for part in relative.parts),
                    f"Unexpected or private export path: {name}")
        if path.is_dir():
            continue
        require(path.is_file(), f"Export entry is not a regular file: {name}")
        require(name in {".htaccess", *EXTENSIONLESS_IMAGES} or relative.suffix.lower() in STATIC_EXTENSIONS,
                f"Non-static file in export: {name}")
        require(b"cnps" not in path.read_bytes().lower(), f"Retired company branding in export: {name}")
        if relative.suffix.lower() in {".css", ".html", ".js", ".json", ".svg", ".txt", ".xml"} or name == ".htaccess":
            data = path.read_bytes()
            require(not LOOPBACK_URL.search(data), f"Compiled loopback or demo endpoint in export: {name}")
            require(not SECRET.search(data), f"Potential credential in export: {name}")
        yield name, path


def page_file(files, route):
    if route == "index":
        names = ("index.html",)
    else:
        names = (f"{route}.html", f"{route}/index.html")
    return next((files[name] for name in names if name in files), None)


def check_reference(page_url, reference, files):
    if reference.startswith("#"):
        return
    resolved = urlsplit(urljoin(page_url, reference))
    if resolved.scheme not in {"https", "http"} or resolved.hostname not in {"www.remotemac.ai", "remotemac.ai"}:
        return
    resource = unquote(resolved.path).strip("/")
    require(not any(part in {".", ".."} for part in PurePosixPath(resource).parts), f"Unsafe URL in {page_url}")
    if not resource:
        require("index.html" in files, "Root index.html is missing")
    else:
        require(resource in files or page_file(files, resource), f"Missing local reference in {page_url}: {reference}")


def validate(export):
    require(export.is_dir() and not export.is_symlink(), "Static export data is missing. Run npm run build first.")
    files = dict(static_files(export))
    for expected in REQUIRED:
        require(expected in files and files[expected].stat().st_size > 0, f"Missing or empty {expected}")
    for suffix in (".js", ".css"):
        require(any(name.startswith("_next/static/") and name.endswith(suffix) for name in files), f"Missing Next.js {suffix} assets")
    rules = files[".htaccess"].read_text(encoding="utf-8")
    require(re.search(r"(?m)^\s*ErrorDocument\s+404\s+/404\.html\s*$", rules), "Custom 404 rule missing in .htaccess")
    require(re.search(r"(?m)^\s*DirectoryIndex\s+index\.html\s*$", rules), "DirectoryIndex is missing in .htaccess")
    require("R=308" in rules and SITE in rules, "Canonical HTTPS redirect is missing in .htaccess")
    for route in ("index", *PUBLIC_PAGES, *PRIVATE_PAGES, "404"):
        file = page_file(files, route)
        require(file, f"Missing exported page: {route}")
        url = SITE if route == "index" else f"{SITE}/{route}"
        parser = Document(file.read_text(encoding="utf-8"))
        if route in (*PRIVATE_PAGES, "404"):
            require(any("noindex" in value.lower() for value in parser.robots), f"{route} is missing noindex")
        else:
            require(parser.canonicals == [url], f"Unexpected canonical on {route}: {parser.canonicals}")
        for reference in parser.references:
            check_reference(url, reference, files)
    for image in EXTENSIONLESS_IMAGES:
        with files[image].open("rb") as reader:
            require(reader.read(8) == b"\x89PNG\r\n\x1a\n", f"Invalid PNG signature for {image}")
    require(f"Sitemap: {SITE}/sitemap.xml" in files["robots.txt"].read_text(encoding="utf-8"), "robots.txt sitemap target is wrong")
    sitemap = ElementTree.parse(files["sitemap.xml"]).getroot()
    locations = {loc.text for loc in sitemap.findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")}
    require(locations == {SITE, *(f"{SITE}/{route}" for route in PUBLIC_PAGES)}, "sitemap.xml does not match the public routes")
    return files


def package(files, archive):
    checksum = archive.with_suffix(".zip.sha256")
    require(not archive.exists() and not archive.is_symlink() and not checksum.exists() and not checksum.is_symlink(),
            "Release or checksum already exists. Use a new archive name.")
    require(archive.parent.is_dir(), f"Archive output directory is missing: {archive.parent}")
    with TemporaryDirectory(prefix=".hostinger-", dir=archive.parent) as temp:
        temporary_archive = Path(temp) / archive.name
        with ZipFile(temporary_archive, mode="w", compression=ZIP_DEFLATED) as zip_file:
            for name, source in sorted(files.items()):
                entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                entry.compress_type = ZIP_DEFLATED
                entry.file_size = source.stat().st_size
                with source.open("rb") as reader, zip_file.open(entry, "w") as writer:
                    shutil.copyfileobj(reader, writer)
        with ZipFile(temporary_archive, mode="r") as zip_file:
            require(set(zip_file.namelist()) == set(files) and zip_file.testzip() is None, "ZIP integrity check failed")
        with temporary_archive.open("rb") as reader:
            digest = sha256()
            for chunk in iter(lambda: reader.read(1024 * 1024), b""):
                digest.update(chunk)
        temporary_checksum = Path(temp) / checksum.name
        temporary_checksum.write_text(f"{digest.hexdigest()}  {archive.name}\n", encoding="utf-8")
        # Use hard links so concurrent release jobs cannot silently overwrite an existing artifact.
        link(temporary_archive, archive)
        try:
            link(temporary_checksum, checksum)
        except OSError:
            archive.unlink()
            raise
    print(f"Archive: {archive}")
    print(f"SHA-256: {checksum}")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("archive", type=Path, nargs="?", help="path for a new .zip outside the static export directory")
    cli.add_argument("--export", type=Path, default=SOURCE / "out", help="Next.js export directory")
    cli.add_argument("--check-only", action="store_true", help="validate export without writing an archive")
    args = cli.parse_args()
    if args.check_only == bool(args.archive):
        cli.error("pass either --check-only or a new ZIP path")
    try:
        export = args.export.absolute()
        if args.archive:
            archive = args.archive.parent.resolve() / args.archive.name
            require(archive.suffix == ".zip" and not archive.is_relative_to(export.resolve()),
                    "Use a .zip path outside the static export directory")
        files = validate(export)
        print(f"Validated {len(files)} static files, including public routes, 404, assets, and .htaccess.")
        if args.archive:
            package(files, archive)
    except (ValueError, OSError, ElementTree.ParseError) as error:
        print(f"Hostinger release check failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
