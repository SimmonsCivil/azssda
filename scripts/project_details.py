"""Read public detail fields for the leading cards and examples from azSSDA."""
import argparse
import json
from pathlib import Path
import re
from urllib.error import HTTPError, URLError

from portal import SOURCE, _txt, get
from refresh import ROOT, write_snapshot

FEATURED = ROOT / "docs/data/featured.json"
DETAILS = ROOT / "docs/data/details.json"
LISTING = ROOT / "docs/data/projects.json"


def field(html, key):
    match = re.search(r'class="field ' + re.escape(key) + r'\b[^>]*>(.*?)</div>', html, re.S)
    return _txt(match[1]) if match else ""


def parse_details(html):
    title = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S)
    app_no = field(html, "field-field-case-id")
    if not title or not app_no:
        raise ValueError("Project title or application number missing")

    parsed = {
        "app_no": app_no,
        "title": _txt(title[1]),
        "description": field(html, "field-field-project-description"),
        "development": field(html, "field-field-development"),
    }
    status = re.search(r'Current Status:\s*<span[^>]*>(.*?)</span>', html, re.S)
    lga = re.search(r'<b>Local Government Areas</b>\s*<div>(.*?)</div>', html, re.S)
    address = re.search(r'<b>Project Address</b>\s*<div>(.*?)</div>', html, re.S)
    case_type = re.search(r'<b>Assessment Type</b>\s*<div>(.*?)</div>', html, re.S)
    parsed.update(
        status=_txt(status[1]) if status else "",
        lga=_txt(lga[1]) if lga else "",
        address=_txt(address[1]) if address else "",
        case_type=_txt(case_type[1]) if case_type else "",
    )

    coordinates = re.search(r'"coordinates":\[\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)', html)
    if coordinates:
        lon, lat = map(float, coordinates.groups())
        if 140 < lon < 155 and -38 < lat < -28:
            parsed.update(lat=lat, lon=lon)

    folders = re.findall(r'id="accordion-single-\d+"\s+data-nid="\d+">\s*<p[^>]*>[^<]*\((\d+)\)</p>', html)
    if folders:
        parsed["document_count"] = sum(map(int, folders))
    return parsed


def is_modification(project):
    return bool(re.search(r"modification|part4mod|\bmod\b", project["case_type"], re.I)
                or re.match(r"\s*mod[\s-]*\d", project["title"], re.I))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=60, help="Recent projects to read after the featured set")
    parser.add_argument("--cached-pages", type=Path, help="Reuse local HTML by project slug")
    args = parser.parse_args()
    snapshot = json.loads(LISTING.read_text(encoding="utf-8"))
    featured = json.loads(FEATURED.read_text(encoding="utf-8"))
    ordered = [project["url"] for project in snapshot["projects"] if not is_modification(project)][:args.limit]
    urls = dict.fromkeys(featured + ordered)
    details = json.loads(DETAILS.read_text(encoding="utf-8")) if DETAILS.exists() else {}
    keep = {project["url"] for project in snapshot["projects"]} | set(featured)
    details = {url: data for url, data in details.items() if url in keep}
    failures = 0
    for url in urls:
        if not url.startswith(SOURCE + "/"):
            raise ValueError(f"Unexpected project link {url}")
        try:
            cached = args.cached_pages / (url.rsplit("/", 1)[-1] + ".html") if args.cached_pages else None
            html = cached.read_text(encoding="utf-8") if cached and cached.exists() else get(url, timeout=12)
            details[url] = parse_details(html)
        except (ValueError, URLError, TimeoutError) as error:
            failures += 1
            print(f"Detail skipped for {url}: {error}", flush=True)
            if isinstance(error, HTTPError) and error.code == 429:
                break
    write_snapshot(DETAILS, details)
    print(f"Saved details for {len(details)} projects ({failures} skipped this run)", flush=True)


if __name__ == "__main__":
    main()
