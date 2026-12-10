"""Generate an atomic snapshot of the public azSSDA project directory."""
import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

from portal import SOURCE, get, parse_listing

PAGE_SIZE = 9
ROOT = Path(__file__).resolve().parents[1]


def fetch_page(index):
    url = f"{SOURCE}?{urlencode({'page': index})}" if index else SOURCE
    for attempt in range(3):
        try:
            html = get(url)
            break
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in (429, 500, 502, 503, 504):
                raise
            # Stop the refresh on a long Retry-After and leave the previous build in place.
            retry_after = error.headers.get("Retry-After") if isinstance(error, HTTPError) else None
            if attempt == 2 or (retry_after and (not retry_after.isdecimal() or int(retry_after) > 60)):
                raise
            time.sleep(max(int(retry_after or 0), 3 * (2 ** attempt)))

    total, records = parse_listing(html)
    expected = min(PAGE_SIZE, total - index * PAGE_SIZE)
    pager = re.search(r'class="pager__item" aria-current="page">(\d+)</li>', html)
    if total <= 0 or expected <= 0 or len(records) != expected:
        raise ValueError(f"Portal page {index + 1}: expected {expected} cards, parsed {len(records)}")
    if (pager and int(pager[1]) != index + 1) or (not pager and total > PAGE_SIZE):
        raise ValueError(f"Portal returned the wrong page for page {index + 1}")
    if any(not record["title"] for record in records):
        raise ValueError(f"Portal page {index + 1} contains a card with no title")
    return total, records


def build_snapshot(max_pages=None):
    total, first = fetch_page(0)
    page_count = math.ceil(total / PAGE_SIZE)
    limit = min(max_pages, page_count) if max_pages is not None else page_count
    projects = list(first)
    signatures = {tuple(record["url"] for record in first)}
    for page in range(1, limit):
        page_total, cards = fetch_page(page)
        if page_total != total:
            raise ValueError("Portal result count changed during the crawl. Run the refresh again.")
        signature = tuple(record["url"] for record in cards)
        if signature in signatures:
            raise ValueError(f"Portal page {page + 1} repeats an earlier page")
        signatures.add(signature)
        projects.extend(cards)
        if (page + 1) % 50 == 0:
            print(f"Read {page + 1:,} of {limit:,} pages", flush=True)

    # Application IDs can be blank and several cards can share a portal link.
    # Collapse only identical records, keeping the portal's display order.
    projects = list({tuple(project.items()): project for project in projects}.values())
    return {
        "source": SOURCE,
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "portal_total": total,
        "complete": limit == page_count,
        "projects": projects,
    }


def write_snapshot(output, snapshot):
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=output.parent, delete=False
    ) as temporary:
        path = Path(temporary.name)
        try:
            json.dump(snapshot, temporary, ensure_ascii=False, separators=(",", ":"))
            temporary.write("\n")
            temporary.close()
            path.chmod(0o644)
            path.replace(output)
        finally:
            path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/data/projects.json")
    parser.add_argument("--max-pages", type=int, help="Limit pages for a local preview")
    args = parser.parse_args()
    if args.max_pages is not None and args.max_pages < 1:
        parser.error("--max-pages must be positive")
    snapshot = build_snapshot(args.max_pages)
    write_snapshot(args.output, snapshot)
    print(f"Saved {len(snapshot['projects']):,} listings to {args.output}", flush=True)


if __name__ == "__main__":
    main()
