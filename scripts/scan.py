#!/usr/bin/env python3
import argparse
import hashlib
import json
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config" / "sources.json"
STATUS = ROOT / "data" / "source-status.json"
DISCOVERY = ROOT / "data" / "discovery.json"
SEEN = ROOT / "data" / "discovered-links.json"
UA = "Mozilla/5.0 (compatible; PetLaunchRadar/1.0; +https://github.com/vinge777/pet-launch-radar)"

try:
    import certifi
    SSL_CONTEXT = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CONTEXT = ssl.create_default_context()
VALID_CHANNELS = {
    "brand_official", "specialty_retail", "mass_retail",
    "drugstore", "marketplace", "trade_media"
}


def now_iso():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def stable_id(prefix, value):
    return f"{prefix}-{hashlib.sha1(value.encode('utf-8')).hexdigest()[:16]}"


def load_json(path, default):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self._href = None
        self._parts = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            self._href = dict(attrs).get("href")
            self._parts = []

    def handle_data(self, data):
        if self._href is not None:
            self._parts.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            text = re.sub(r"\s+", " ", " ".join(self._parts)).strip()
            self.links.append((self._href, text))
            self._href = None
            self._parts = []


def decode_response(resp):
    raw = resp.read()
    ctype = resp.headers.get_content_charset() or "utf-8"
    try:
        return raw.decode(ctype, errors="replace")
    except Exception:
        return raw.decode("utf-8", errors="replace")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=25, context=SSL_CONTEXT) as resp:
            return decode_response(resp)
    except (ssl.SSLCertVerificationError, urllib.error.URLError) as exc:
        reason = getattr(exc, "reason", exc)
        if not isinstance(reason, ssl.SSLCertVerificationError):
            raise

        # Keep TLS verification enabled. For public pages with a broken origin
        # certificate chain, retry through Jina Reader's standard browser fetch.
        # Reader is explicitly asked to honor the target site's robots.txt.
        proxy_url = "https://r.jina.ai/" + url
        proxy_req = urllib.request.Request(
            proxy_url,
            headers={
                "User-Agent": UA,
                "X-Respond-With": "html",
                "X-Robots-Txt": "true",
                "X-Timeout": "30",
            },
        )
        with urllib.request.urlopen(proxy_req, timeout=45, context=SSL_CONTEXT) as resp:
            content = decode_response(resp)
            if "<html" not in content.lower() and "<!doctype" not in content.lower():
                raise RuntimeError(f"Jina Reader did not return HTML for {url}")
            return content


def host_matches(candidate_url, source_url):
    try:
        ch = urllib.parse.urlparse(candidate_url).hostname or ""
        sh = urllib.parse.urlparse(source_url).hostname or ""
        ch = ch.lower().removeprefix("www.")
        sh = sh.lower().removeprefix("www.")
        return ch == sh or ch.endswith("." + sh) or sh.endswith("." + ch)
    except Exception:
        return False


def clean_url(base, href):
    if not href or href.startswith(("javascript:", "mailto:", "tel:", "#")):
        return None
    u = urllib.parse.urljoin(base, href)
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https"):
        return None
    if re.search(r"\.(jpg|jpeg|png|gif|webp|svg|pdf|css|js)(\?|$)", p.path, re.I):
        return None
    return urllib.parse.urlunparse((p.scheme, p.netloc, p.path, p.params, p.query, ""))


def scan_html(source):
    html = fetch(source["url"])
    parser = AnchorParser()
    parser.feed(html)
    out = []
    patterns = source.get("link_patterns") or []
    for href, text in parser.links:
        url = clean_url(source["url"], href)
        if not url:
            continue
        if source.get("same_domain_only", True) and not host_matches(url, source["url"]):
            continue
        if patterns and not any(pat in url for pat in patterns):
            continue
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 3:
            text = urllib.parse.unquote(urllib.parse.urlparse(url).path.rstrip("/").split("/")[-1]).replace("-", " ")
        if len(text) < 3:
            continue
        out.append({"url": url, "title": text[:240], "published_at": None})
    dedup = {}
    for item in out:
        dedup.setdefault(item["url"], item)
    return list(dedup.values())


def parse_rss_date(raw):
    if not raw:
        return None
    try:
        dt = parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    except Exception:
        return None


def scan_google_news(source):
    params = urllib.parse.urlencode({"q": source["query"], "hl": "en", "gl": "US", "ceid": "US:en"})
    url = "https://news.google.com/rss/search?" + params
    xml = fetch(url)
    root = ET.fromstring(xml)
    out = []
    max_age_days = int(source.get("max_age_days", 45))
    freshness_cutoff = datetime.now(timezone.utc) - timedelta(days=max_age_days)
    for item in root.findall(".//item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        published_at = parse_rss_date((item.findtext("pubDate") or "").strip())
        if published_at:
            try:
                if datetime.fromisoformat(published_at.replace("Z", "+00:00")) < freshness_cutoff:
                    continue
            except Exception:
                pass
        if title and link:
            out.append({"url": link, "title": title[:240], "published_at": published_at})
    return out


def parse_scope():
    parser = argparse.ArgumentParser(description="Scan configured pet launch sources")
    parser.add_argument("--channels", default="all", help="all or comma-separated channel types")
    args = parser.parse_args()
    raw = (args.channels or "all").strip()
    if raw == "all":
        return None, "all"
    selected = {x.strip() for x in raw.split(",") if x.strip()}
    invalid = selected - VALID_CHANNELS
    if invalid:
        raise SystemExit("Unknown channel type(s): " + ", ".join(sorted(invalid)))
    if not selected:
        return None, "all"
    return selected, ",".join(sorted(selected))


def main():
    selected_channels, scope_label = parse_scope()
    cfg = load_json(CONFIG, {"sources": []})
    seen = load_json(SEEN, {"sources": {}})
    discovery = load_json(DISCOVERY, {"generated_at": None, "candidates": []})
    previous_status = load_json(STATUS, {"sources": []})
    previous_by_id = {x.get("id"): x for x in previous_status.get("sources", []) if x.get("id")}
    seen_sources = seen.setdefault("sources", {})
    candidates = discovery.setdefault("candidates", [])
    status_rows = []
    checked_at = now_iso()
    scanned_count = 0

    for source in cfg.get("sources", []):
        sid = source["id"]
        channel = source["channel_type"]
        if selected_channels is not None and channel not in selected_channels:
            prior = previous_by_id.get(sid)
            if prior:
                preserved = dict(prior)
                preserved["selected_in_last_run"] = False
                status_rows.append(preserved)
            else:
                status_rows.append({
                    "id": sid, "name": source["name"], "region": source["region"],
                    "country": source.get("country"), "channel_type": channel, "type": channel,
                    "status": "not_scanned", "items_found": 0, "new_candidates": 0,
                    "checked_at": None,
                    "source_url": source.get("url") or ("Google News: " + source.get("query", "")),
                    "selected_in_last_run": False
                })
            continue

        scanned_count += 1
        try:
            items = scan_google_news(source) if source.get("mode") == "google_news" else scan_html(source)
            current_urls = [x["url"] for x in items]
            previous = set(seen_sources.get(sid, []))
            first_run = sid not in seen_sources
            if first_run and source.get("backfill_on_first_run"):
                limit = int(source.get("backfill_limit", 30))
                new_items = items[:limit]
            else:
                new_items = [] if first_run else [x for x in items if x["url"] not in previous]

            for x in new_items:
                candidates.append({
                    "id": stable_id(sid, x["url"]),
                    "title": x["title"],
                    "url": x["url"],
                    "source_id": sid,
                    "source_name": source["name"],
                    "region": source["region"],
                    "country": source.get("country"),
                    "channel_type": channel,
                    "published_at": x.get("published_at"),
                    "discovered_at": checked_at,
                    "review_status": "pending",
                    "note": "Auto-discovered candidate. Verify brand origin, launch recency and product-detail URL before moving to products.json."
                })

            merged = list(dict.fromkeys(list(previous) + current_urls))
            seen_sources[sid] = merged[-6000:]
            status_rows.append({
                "id": sid,
                "name": source["name"],
                "region": source["region"],
                "country": source.get("country"),
                "channel_type": channel,
                "type": channel,
                "status": "ok",
                "items_found": len(items),
                "new_candidates": len(new_items),
                "checked_at": checked_at,
                "source_url": source.get("url") or ("Google News: " + source.get("query", "")),
                "baseline_created": first_run,
                "selected_in_last_run": True
            })
        except Exception as exc:
            status_rows.append({
                "id": sid,
                "name": source["name"],
                "region": source["region"],
                "country": source.get("country"),
                "channel_type": channel,
                "type": channel,
                "status": "error",
                "items_found": 0,
                "new_candidates": 0,
                "checked_at": checked_at,
                "source_url": source.get("url") or ("Google News: " + source.get("query", "")),
                "error": str(exc)[:300],
                "selected_in_last_run": True
            })
        time.sleep(0.25)

    cutoff = datetime.now(timezone.utc) - timedelta(days=180)
    by_url = {}
    for c in candidates:
        try:
            dt = datetime.fromisoformat(c.get("discovered_at", "").replace("Z", "+00:00"))
        except Exception:
            dt = datetime.now(timezone.utc)
        if dt < cutoff:
            continue
        by_url[c["url"]] = c
    candidates = sorted(by_url.values(), key=lambda x: x.get("discovered_at", ""), reverse=True)[:2500]

    save_json(SEEN, {"generated_at": checked_at, "last_scan_scope": scope_label, "sources": seen_sources})
    save_json(DISCOVERY, {"generated_at": checked_at, "last_scan_scope": scope_label, "candidates": candidates})
    save_json(STATUS, {"generated_at": checked_at, "last_scan_scope": scope_label, "sources": status_rows})
    print(f"Scan scope: {scope_label}; scanned {scanned_count} sources; pending candidates: {len(candidates)}")


if __name__ == "__main__":
    main()
