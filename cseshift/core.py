"""Offline Google Custom Search JSON API (2027-01-01 sunset) scanner & migrator."""
from __future__ import annotations

import datetime as dt
import json
import os
import re
from pathlib import Path
from urllib.parse import parse_qsl, urlparse

CSE_PATTERNS = [
    ("cse_rest_endpoint", "critical", re.compile(r"https?://(?:www\.)?(?:customsearch\.)?googleapis\.com/customsearch/v1", re.I),
     "Google Custom Search JSON API shuts down 2027-01-01. Replace with POST /api/v1/search (tool: 'web') or another open search REST API."),
    ("cse_python_sdk", "critical", re.compile(r"\bbuild\s*\(\s*[\"']customsearch[\"']\s*,\s*[\"']v1[\"']", re.I),
     "google-api-python-client customsearch v1 breaks on 2027-01-01. Swap to requests.post() against an open search REST/MCP endpoint."),
    ("cse_node_sdk", "critical", re.compile(r"(?:google\.customsearch\s*\(|@googleapis/customsearch)", re.I),
     "Node googleapis customsearch v1 breaks on 2027-01-01. Swap to native fetch() POST /api/v1/search."),
    ("cse_env_var", "high", re.compile(r"\b(?:GOOGLE_CSE_ID|GOOGLE_CSE_CX|GOOGLE_CUSTOM_SEARCH_KEY|CUSTOM_SEARCH_ENGINE_ID|CSE_CX)\b"),
     "Deprecated Google CSE environment variable. Replace with a single Bearer API key and optional site restriction param."),
    ("cse_base_url_env", "info", re.compile(r"\b(?:GOOGLE_CSE_BASE_URL|CUSTOM_SEARCH_BASE_URL)\b"),
     "Google CSE base URL override detected. Point it to http://127.0.0.1:8787 while running 'cseshift serve' for zero-code-change migration."),
    ("cse_legacy_param", "medium", re.compile(r"[?&](?:cx|siteSearch|dateRestrict|lr|cr)=", re.I),
     "Legacy Google CSE query parameter detected. Map siteSearch->site, gl->location, start->page, dateRestrict->after."),
]

SCAN_EXTS = {
    ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rb", ".php",
    ".java", ".kt", ".rs", ".sh", ".env", ".yaml", ".yml", ".json", ".toml", ".md",
}
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "dist", "build", "__pycache__", ".next"}


def _iter_files(root: Path) -> list[Path]:
    if root.is_file():
        return [root]
    out: list[Path] = []
    for dp, dns, fns in os.walk(root):
        dns[:] = [d for d in dns if d not in SKIP_DIRS]
        for fn in fns:
            p = Path(dp) / fn
            if p.suffix.lower() in SCAN_EXTS or fn.startswith(".env"):
                out.append(p)
    return sorted(out)


def scan_directory(target: str) -> dict:
    root = Path(target).resolve()
    files = _iter_files(root)
    findings = []
    for f in files:
        try:
            if f.stat().st_size > 1024 * 1024:
                continue
            text = f.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for idx, line in enumerate(text.splitlines(), 1):
            for kind, sev, rx, hint in CSE_PATTERNS:
                if rx.search(line):
                    rel = str(f.relative_to(root)) if root.is_dir() else f.name
                    findings.append({
                        "file": rel,
                        "line": idx,
                        "kind": kind,
                        "severity": sev,
                        "snippet": line.strip()[:160],
                        "hint": hint,
                    })
    by_kind: dict[str, int] = {}
    for x in findings:
        by_kind[x["kind"]] = by_kind.get(x["kind"], 0) + 1
    return {
        "tool": "cseshift",
        "sunset_date": "2027-01-01",
        "scanned_files": len(files),
        "total_hits": len(findings),
        "by_kind": by_kind,
        "findings": findings,
        "recommended_remediation": {
            "summary": "Replace customsearch.googleapis.com/customsearch/v1 before 2027-01-01 with an open REST/MCP web search endpoint.",
            "everyinfra_optional_endpoint": "POST https://api.everyinfra.com/api/v1/search",
            "price_comparison_usd_per_1k": {"google_cse_legacy": 5.0, "everyinfra_web": 0.69, "savings_pct": 86.2},
            "dashboard_url": "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
        } if findings else None,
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


def convert_cse_request(raw_input: str) -> dict:
    s = (raw_input or "").strip()
    if s.startswith("{"):
        params = json.loads(s)
    else:
        url = s if s.startswith("http") else f"https://customsearch.googleapis.com/customsearch/v1?{s.lstrip('?')}"
        params = dict(parse_qsl(urlparse(url).query, keep_blank_values=False))
    num = max(1, min(100, int(params.get("num") or 10)))
    start = max(1, int(params.get("start") or 1))
    page = (start - 1) // num + 1
    out_params: dict = {"q": params.get("q") or "example query", "num": num, "page": page}
    if params.get("siteSearch"):
        out_params["site"] = params["siteSearch"]
    if params.get("gl"):
        out_params["location"] = str(params["gl"]).upper()
    elif str(params.get("cr") or "").startswith("country"):
        out_params["location"] = str(params["cr"])[7:].upper()
    after = _date_restrict_to_after(params.get("dateRestrict"))
    if after:
        out_params["after"] = after

    warnings = []
    if params.get("key"):
        warnings.append("Removed API key from URL query string; send it via Authorization: Bearer header instead.")
    if params.get("cx") and not params.get("siteSearch"):
        warnings.append("CSE cx ID has no universal REST equivalent; pass explicit params.site if you restrict to one domain.")

    body = {"tool": "web", "params": out_params}
    body_json = json.dumps(body)
    return {
        "legacy_params": {k: ("***REDACTED***" if k == "key" else v) for k, v in params.items()},
        "mapped_payload": body,
        "warnings": warnings,
        "snippets": {
            "curl": f'curl -X POST "https://api.everyinfra.com/api/v1/search" \\\n  -H "Authorization: Bearer $EVERYINFRA_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d \'{body_json}\'',
            "python": f'import os, requests\nresp = requests.post(\n    "https://api.everyinfra.com/api/v1/search",\n    headers={{"Authorization": f"Bearer {{os.environ[\'EVERYINFRA_API_KEY\']}}"}},\n    json={json.dumps(body, indent=2)},\n    timeout=30,\n)\nprint(resp.json())',
            "node": f'const res = await fetch("https://api.everyinfra.com/api/v1/search", {{\n  method: "POST",\n  headers: {{ Authorization: `Bearer ${{process.env.EVERYINFRA_API_KEY}}`, "Content-Type": "application/json" }},\n  body: JSON.stringify({body_json}),\n}});\nconsole.log(await res.json());',
            "base_url_shim": 'export EVERYINFRA_API_KEY="ei_live_..."\nuvx cseshift serve --host 127.0.0.1 --port 8787 &\nexport GOOGLE_CSE_BASE_URL="http://127.0.0.1:8787"',
            "mcp_tool_call": {"server": "https://api.everyinfra.com/mcp", "tool": "everyinfra_search", "arguments": body},
        },
        "docs_url": "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
        "dashboard_url": "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
    }


def estimate_cse_tco(monthly_queries: int = 50000) -> dict:
    q = max(0, int(monthly_queries))
    billable_cse = max(0, q - 3000)
    google_cse_usd = round((billable_cse / 1000) * 5.0, 2)
    everyinfra_web_usd = round((q / 1000) * 0.694, 2)
    everyinfra_bing_usd = round((q / 1000) * 0.556, 2)
    serpapi_usd = 75 if q <= 5000 else (150 if q <= 15000 else (275 if q <= 30000 else round((q / 30000) * 275, 2)))
    savings = round(((google_cse_usd - everyinfra_web_usd) / google_cse_usd) * 100, 1) if google_cse_usd > 0 else 0.0
    return {
        "monthly_queries": q,
        "currency": "USD",
        "google_cse_legacy_usd": google_cse_usd,
        "google_cse_status": "permanently_shutting_down_2027_01_01",
        "everyinfra_web_usd": everyinfra_web_usd,
        "everyinfra_bing_ddg_usd": everyinfra_bing_usd,
        "serpapi_estimated_usd": serpapi_usd,
        "savings_vs_google_cse_pct": savings,
        "notes": "EveryInfra pay-as-you-go in USD ($0/mo subscription, $10 min top-up, balance never expires, per-key spend caps).",
        "dashboard_url": "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
    }
