"""Read the public major-projects index using azSSDA's listing parser."""
import html as _html
import re
import time
import urllib.parse
import urllib.request

BASE = "https://www.planningportal.nsw.gov.au"
SOURCE = BASE + "/major-projects/projects"
UA = "azSSDA/1.0 (daily public project directory)"
_next_request = 0.0


def get(url, timeout=30):
    global _next_request
    time.sleep(max(0, _next_request - time.monotonic()))
    _next_request = time.monotonic() + 1
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read().decode("utf-8", "replace")


def _txt(s):
    return _html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s or ""))).strip()


def abs_url(href):
    return urllib.parse.urljoin(BASE + "/", _html.unescape(href))


def parse_listing(s):
    """The portal's project search page: 9 cards a page, each with case id, planning stage, case type, LGA,
    title, address and link. Returns (total_results, [cards])."""
    tot = re.search(r"([\d,]+)\s+results", s)
    total = int(tot.group(1).replace(",", "")) if tot else 0
    out = []
    for blk in re.split(r'<div class="card ', s)[1:]:
        h = re.search(r'href="(/major-projects/projects/[^"#?]+)"', blk)
        if not h:
            continue
        cid = re.search(r'field-field-case-id[^>]*>(.*?)</div>', blk, re.S)
        st = re.search(r'<div class="tag[^"]*tag--fixed">\s*([^<]+?)\s*</div>', blk)
        ct = re.search(r'field-field-case-type[^>]*>(.*?)</div>', blk, re.S)
        lga = re.search(r'class="card__sub">([^<]*)<', blk)
        ti = re.search(r'class="card__title">(.*?)</h3>', blk, re.S)
        ad = re.search(r'icon--pin"></span>(.*?)</div>', blk, re.S)
        out.append({"url": abs_url(h.group(1)).rstrip("/"), "app_no": _txt(cid.group(1)) if cid else "",
                    "status": _txt(st.group(1)) if st else "", "case_type": _txt(ct.group(1)) if ct else "",
                    "lga": _txt(lga.group(1)) if lga else "", "title": _txt(ti.group(1)) if ti else "",
                    "address": _txt(ad.group(1)) if ad else ""})
    return total, out
