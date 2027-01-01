"""Zero-dependency local Google Custom Search JSON API (/customsearch/v1) compatibility shim.

Allows legacy clients (gpt-researcher, langchain, google-api-python-client, custom apps) to
migrate off the 2027-01-01 Google CSE sunset with ZERO code changes by setting:

    export GOOGLE_CSE_BASE_URL="http://127.0.0.1:8787"

Neutral MIT tool: defaults to EveryInfra POST /api/v1/search (overridable via --upstream or
CSESHIFT_UPSTREAM_URL). Never logs API keys. Supports --mock for offline CI smoke tests.
"""
from __future__ import annotations

import datetime as dt
import html
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from . import __version__

DEFAULT_UPSTREAM_URL = "https://api.everyinfra.com/api/v1/search"
HANDLED_PARAMS = {
    "q", "exactTerms", "excludeTerms", "orTerms", "fileType",
    "siteSearch", "siteSearchFilter", "gl", "cr", "dateRestrict",
    "num", "start", "searchType", "key",
}


def _date_restrict_to_after(dr: str | None) -> str | None:
    if not dr:
        return None
    m = re.match(r"^([dwmy])(\d+)$", str(dr).strip(), re.I)
    if not m:
        return None
    unit, n = m.group(1).lower(), int(m.group(2))
    mult = {"d": 1, "w": 7, "m": 30, "y": 365}[unit]
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=n * mult)).strftime("%Y-%m-%d")


def map_cse_query_to_everyinfra(qs: dict[str, str]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Convert Google Custom Search v1 query params to EveryInfra POST /api/v1/search payload."""
    base_q = str(qs.get("q") or "").strip()
    if not base_q:
        raise ValueError("Missing required query parameter: q")

    parts = [base_q]
    exact = str(qs.get("exactTerms") or "").strip()
    if exact:
        parts.append(f'"{exact}"')

    exclude = str(qs.get("excludeTerms") or "").strip()
    if exclude:
        for tok in exclude.split():
            parts.append(f"-{tok.lstrip('-')}")

    or_terms = str(qs.get("orTerms") or "").strip()
    if or_terms:
        or_tokens = [t for t in or_terms.split() if t]
        if len(or_tokens) > 1:
            parts.append("(" + " OR ".join(or_tokens) + ")")
        elif or_tokens:
            parts.append(or_tokens[0])

    file_type = str(qs.get("fileType") or "").strip().lstrip(".")
    if file_type:
        parts.append(f"filetype:{file_type}")

    site_search = str(qs.get("siteSearch") or "").strip()
    site_filter = str(qs.get("siteSearchFilter") or "i").strip().lower()
    if site_search and site_filter == "e":
        parts.append(f"-site:{site_search}")

    q_final = " ".join(parts)

    try:
        num = max(1, min(50, int(qs.get("num") or 10)))
    except ValueError:
        num = 10
    try:
        start = max(1, int(qs.get("start") or 1))
    except ValueError:
        start = 1
    page = (start - 1) // num + 1

    search_type = str(qs.get("searchType") or "").strip().lower()
    ignored = sorted(k for k in qs.keys() if k not in HANDLED_PARAMS and qs.get(k) not in (None, ""))

    if search_type == "image":
        payload: dict[str, Any] = {
            "tool": "media",
            "params": {"q": q_final, "kind": "image", "num": num},
        }
    else:
        params: dict[str, Any] = {"q": q_final, "num": num, "page": page}
        if site_search and site_filter != "e":
            params["site"] = site_search
        gl = str(qs.get("gl") or "").strip()
        cr = str(qs.get("cr") or "").strip()
        if gl:
            params["location"] = gl.upper()
        elif cr.lower().startswith("country") and len(cr) > 7:
            params["location"] = cr[7:].upper()
        after = _date_restrict_to_after(qs.get("dateRestrict"))
        if after:
            params["after"] = after
        payload = {"tool": "web", "params": params}

    meta = {
        "query": q_final,
        "start": start,
        "num": num,
        "page": page,
        "search_type": search_type or "web",
        "ignored_params": ignored,
    }
    return payload, meta


def everyinfra_to_cse_response(
    ei_resp: dict[str, Any],
    *,
    query: str,
    start: int = 1,
    num: int = 10,
    latency_s: float = 0.0,
    base_url: str = "http://127.0.0.1:8787",
    search_type: str = "web",
) -> dict[str, Any]:
    """Convert EveryInfra /api/v1/search response JSON to Google CSE JSON API v1 schema."""
    raw_results = ei_resp.get("results") or ei_resp.get("items") or []
    items: list[dict[str, Any]] = []
    for row in raw_results:
        if not isinstance(row, dict):
            continue
        link = str(row.get("url") or row.get("link") or "").strip()
        title = str(row.get("title") or link or "").strip()
        snippet = str(row.get("snippet") or row.get("content") or "")[:300].strip()
        display_link = urllib.parse.urlparse(link).netloc if link else ""
        item: dict[str, Any] = {
            "kind": "customsearch#result",
            "title": title,
            "htmlTitle": html.escape(title),
            "link": link,
            "displayLink": display_link,
            "snippet": snippet,
            "htmlSnippet": html.escape(snippet),
            "formattedUrl": link,
        }
        if search_type == "image" and link:
            item["mime"] = "image/*"
            item["image"] = {
                "contextLink": str(row.get("context_url") or link),
                "thumbnailLink": str(row.get("thumbnail") or link),
            }
        items.append(item)

    total = len(items)
    queries: dict[str, Any] = {
        "request": [
            {
                "title": f"Google Custom Search - {query}",
                "totalResults": str(total),
                "searchTerms": query,
                "count": total,
                "startIndex": start,
                "inputEncoding": "utf8",
                "outputEncoding": "utf8",
                "safe": "off",
            }
        ]
    }
    if total >= num:
        queries["nextPage"] = [
            {
                "title": f"Google Custom Search - {query}",
                "totalResults": str(start + total),
                "searchTerms": query,
                "count": num,
                "startIndex": start + num,
                "inputEncoding": "utf8",
                "outputEncoding": "utf8",
                "safe": "off",
            }
        ]

    base = base_url.rstrip("/")
    return {
        "kind": "customsearch#search",
        "url": {
            "type": "application/json",
            "template": f"{base}/customsearch/v1?q={{searchTerms}}&num={{count?}}&start={{startIndex?}}&gl={{gl?}}&siteSearch={{siteSearch?}}",
        },
        "queries": queries,
        "searchInformation": {
            "searchTime": round(max(0.0, latency_s), 6),
            "formattedSearchTime": f"{max(0.0, latency_s):.2f}",
            "totalResults": str(total),
            "formattedTotalResults": f"{total:,}",
        },
        "items": items,
    }


def make_google_error(code: int, message: str, reason: str = "invalidArgument") -> dict[str, Any]:
    return {
        "error": {
            "code": code,
            "message": message,
            "errors": [{"domain": "global", "reason": reason, "message": message}],
        }
    }


def _mock_everyinfra_response(payload: dict[str, Any]) -> dict[str, Any]:
    params = payload.get("params") or {}
    q = str(params.get("q") or "example")
    num = min(5, max(1, int(params.get("num") or 3)))
    site = str(params.get("site") or "example.org")
    rows = []
    for i in range(1, num + 1):
        rows.append({
            "title": f"[mock #{i}] {q}",
            "url": f"https://{site}/search-result-{i}",
            "snippet": f"Offline cseshift --mock result #{i} for query: {q}",
        })
    return {"id": "mock_cseshift_0", "tool": payload.get("tool", "web"), "results": rows}


def _call_upstream(upstream_url: str, api_key: str, payload: dict[str, Any], timeout: float) -> tuple[int, dict[str, Any]]:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        upstream_url,
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": f"cseshift-shim/{__version__}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8", "ignore"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "ignore")
        try:
            err_json = json.loads(raw)
        except Exception:
            err_json = {"message": raw[:240] or f"Upstream HTTP {e.code}"}
        return e.code, err_json


def create_shim_server(
    host: str = "127.0.0.1",
    port: int = 8787,
    *,
    upstream_url: str | None = None,
    api_key: str | None = None,
    api_key_env: str = "EVERYINFRA_API_KEY",
    mock: bool = False,
    timeout: float = 25.0,
) -> ThreadingHTTPServer:
    """Create a stdlib ThreadingHTTPServer exposing Google CSE /customsearch/v1."""
    resolved_upstream = (upstream_url or os.environ.get("CSESHIFT_UPSTREAM_URL") or DEFAULT_UPSTREAM_URL).strip()

    class CseShimHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            # Suppress default stderr logging to guarantee query-string ?key= is never printed.
            return

        def _send_json(self, status: int, data: dict[str, Any], extra_headers: dict[str, str] | None = None) -> None:
            raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("X-CSEShift-Version", __version__)
            self.send_header("X-CSEShift-Mode", "mock" if mock else "live")
            for k, v in (extra_headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"

            if path == "/healthz":
                self._send_json(200, {
                    "ok": True,
                    "tool": "cseshift",
                    "version": __version__,
                    "mode": "mock" if mock else "live",
                    "compat": "google-customsearch-v1",
                    "upstream": resolved_upstream,
                })
                return

            if path not in ("/customsearch/v1", "/"):
                self._send_json(404, make_google_error(404, f"Not found: {path}. Expected /customsearch/v1 or /healthz.", "notFound"))
                return

            qs = dict(urllib.parse.parse_qsl(parsed.query, keep_blank_values=False))
            try:
                payload, meta = map_cse_query_to_everyinfra(qs)
            except ValueError as exc:
                self._send_json(400, make_google_error(400, str(exc), "required"))
                return

            t0 = time.monotonic()
            if mock:
                ei_resp = _mock_everyinfra_response(payload)
            else:
                resolved_key = (api_key or os.environ.get(api_key_env) or qs.get("key") or "").strip()
                if not resolved_key:
                    self._send_json(
                        401,
                        make_google_error(
                            401,
                            f"Missing upstream API key. Set {api_key_env} or pass ?key=..., or start with --mock for offline testing.",
                            "authError",
                        ),
                    )
                    return
                try:
                    up_code, ei_resp = _call_upstream(resolved_upstream, resolved_key, payload, timeout)
                except Exception as exc:
                    self._send_json(502, make_google_error(502, f"Upstream connection error: {exc}", "backendError"))
                    return
                if up_code >= 400:
                    msg = (
                        (ei_resp.get("error") or {}).get("message")
                        if isinstance(ei_resp.get("error"), dict)
                        else ei_resp.get("message") or ei_resp.get("detail") or f"Upstream HTTP {up_code}"
                    )
                    reason = "rateLimitExceeded" if up_code == 429 else ("authError" if up_code in (401, 403) else "backendError")
                    self._send_json(up_code, make_google_error(up_code, str(msg), reason))
                    return

            elapsed = time.monotonic() - t0
            bound_host, bound_port = self.server.server_address[:2]
            cse_json = everyinfra_to_cse_response(
                ei_resp,
                query=meta["query"],
                start=meta["start"],
                num=meta["num"],
                latency_s=elapsed,
                base_url=f"http://{bound_host}:{bound_port}",
                search_type=meta["search_type"],
            )
            extra = {}
            if meta["ignored_params"]:
                extra["X-CSEShift-Ignored-Params"] = ",".join(meta["ignored_params"])
            self._send_json(200, cse_json, extra_headers=extra)

    return ThreadingHTTPServer((host, port), CseShimHandler)
