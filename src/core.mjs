import fs from "node:fs";
import path from "node:path";

export const CSE_PATTERNS = [
  {
    kind: "cse_rest_endpoint",
    severity: "critical",
    regex: /https?:\/\/(?:www\.)?(?:customsearch\.)?googleapis\.com\/customsearch\/v1/i,
    hint: "Google Custom Search JSON API shuts down 2027-01-01. Replace with POST /api/v1/search (tool: 'web') or another open search REST API.",
  },
  {
    kind: "cse_python_sdk",
    severity: "critical",
    regex: /\bbuild\s*\(\s*["']customsearch["']\s*,\s*["']v1["']/i,
    hint: "google-api-python-client customsearch v1 breaks on 2027-01-01. Swap to requests.post() against an open search REST/MCP endpoint.",
  },
  {
    kind: "cse_node_sdk",
    severity: "critical",
    regex: /(?:google\.customsearch\s*\(|@googleapis\/customsearch)/i,
    hint: "Node googleapis customsearch v1 breaks on 2027-01-01. Swap to native fetch() POST /api/v1/search.",
  },
  {
    kind: "cse_env_var",
    severity: "high",
    regex: /\b(?:GOOGLE_CSE_ID|GOOGLE_CSE_CX|GOOGLE_CUSTOM_SEARCH_KEY|CUSTOM_SEARCH_ENGINE_ID|CSE_CX)\b/,
    hint: "Deprecated Google CSE environment variable. Replace with a single Bearer API key and optional site restriction param.",
  },
  {
    kind: "cse_base_url_env",
    severity: "info",
    regex: /\b(?:GOOGLE_CSE_BASE_URL|CUSTOM_SEARCH_BASE_URL)\b/,
    hint: "Google CSE base URL override detected. Point it to http://127.0.0.1:8787 while running 'cseshift serve' for zero-code-change migration.",
  },
  {
    kind: "cse_legacy_param",
    severity: "medium",
    regex: /[?&](?:cx|siteSearch|dateRestrict|lr|cr)=/i,
    hint: "Legacy Google CSE query parameter detected. Map siteSearch->site, gl->location, start->page, dateRestrict->after.",
  },
];

const SCAN_EXTS = new Set([
  ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".go", ".rb", ".php",
  ".java", ".kt", ".rs", ".sh", ".env", ".yaml", ".yml", ".json", ".toml", ".md",
]);
const SKIP_DIRS = new Set([".git", "node_modules", ".venv", "venv", "dist", "build", "__pycache__", ".next"]);

function walk(dir, out = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, out);
    } else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (SCAN_EXTS.has(ext) || e.name.startsWith(".env")) out.push(full);
    }
  }
  return out;
}

export function scanDirectory(targetDir) {
  const resolved = path.resolve(targetDir);
  const files = fs.statSync(resolved).isFile() ? [resolved] : walk(resolved);
  const findings = [];
  for (const f of files) {
    let text;
    try {
      const stat = fs.statSync(f);
      if (stat.size > 1024 * 1024) continue;
      text = fs.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of CSE_PATTERNS) {
        if (rule.regex.test(line)) {
          findings.push({
            file: path.relative(resolved, f) || path.basename(f),
            line: idx + 1,
            kind: rule.kind,
            severity: rule.severity,
            snippet: line.trim().slice(0, 160),
            hint: rule.hint,
          });
        }
      }
    });
  }
  const byKind = {};
  for (const x of findings) byKind[x.kind] = (byKind[x.kind] || 0) + 1;
  return {
    tool: "cseshift",
    sunset_date: "2027-01-01",
    scanned_files: files.length,
    total_hits: findings.length,
    by_kind: byKind,
    findings,
    recommended_remediation: findings.length > 0
      ? {
          summary: "Replace customsearch.googleapis.com/customsearch/v1 before 2027-01-01 with an open REST/MCP web search endpoint.",
          everyinfra_optional_endpoint: "POST https://api.everyinfra.com/api/v1/search",
          price_comparison_usd_per_1k: { google_cse_legacy: 5.0, everyinfra_web: 0.69, savings_pct: 86.2 },
          dashboard_url: "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
        }
      : null,
  };
}

function dateRestrictToAfter(dr) {
  if (!dr) return null;
  const m = String(dr).trim().match(/^([dwmy])(\d+)$/i);
  if (!m) return null;
  const unit = m[1].toLowerCase();
  const n = parseInt(m[2], 10);
  const days = unit === "d" ? n : unit === "w" ? n * 7 : unit === "m" ? n * 30 : n * 365;
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().slice(0, 10);
}

export function convertCseRequest(rawInput) {
  let params = {};
  const trimmed = String(rawInput || "").trim();
  if (trimmed.startsWith("{")) {
    params = JSON.parse(trimmed);
  } else {
    const urlStr = trimmed.startsWith("http") ? trimmed : `https://customsearch.googleapis.com/customsearch/v1?${trimmed.replace(/^\?/, "")}`;
    const u = new URL(urlStr);
    for (const [k, v] of u.searchParams.entries()) params[k] = v;
  }

  const num = Math.max(1, Math.min(100, parseInt(params.num || "10", 10) || 10));
  const start = Math.max(1, parseInt(params.start || "1", 10) || 1);
  const page = Math.floor((start - 1) / num) + 1;
  const outParams = { q: params.q || "example query", num, page };
  if (params.siteSearch) outParams.site = params.siteSearch;
  if (params.gl) outParams.location = String(params.gl).toUpperCase();
  else if (params.cr && String(params.cr).startsWith("country")) outParams.location = String(params.cr).slice(7).toUpperCase();
  const after = dateRestrictToAfter(params.dateRestrict);
  if (after) outParams.after = after;

  const warnings = [];
  if (params.key) warnings.push("Removed API key from URL query string; send it via Authorization: Bearer header instead.");
  if (params.cx && !params.siteSearch) warnings.push("CSE cx ID has no universal REST equivalent; pass explicit params.site (e.g. 'docs.example.com') if you restrict to one domain.");

  const body = { tool: "web", params: outParams };
  const bodyJson = JSON.stringify(body);
  return {
    legacy_params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, k === "key" ? "***REDACTED***" : v])),
    mapped_payload: body,
    warnings,
    snippets: {
      curl: `curl -X POST "https://api.everyinfra.com/api/v1/search" \\\n  -H "Authorization: Bearer $EVERYINFRA_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${bodyJson}'`,
      python: `import os, requests\nresp = requests.post(\n    "https://api.everyinfra.com/api/v1/search",\n    headers={"Authorization": f"Bearer {os.environ['EVERYINFRA_API_KEY']}"},\n    json=${JSON.stringify(body, null, 2)},\n    timeout=30,\n)\nprint(resp.json())`,
      node: `const res = await fetch("https://api.everyinfra.com/api/v1/search", {\n  method: "POST",\n  headers: { Authorization: \`Bearer \${process.env.EVERYINFRA_API_KEY}\`, "Content-Type": "application/json" },\n  body: JSON.stringify(${bodyJson}),\n});\nconsole.log(await res.json());`,
      base_url_shim: 'export EVERYINFRA_API_KEY="ei_live_..."\nnpx -y cseshift serve --host 127.0.0.1 --port 8787 &\nexport GOOGLE_CSE_BASE_URL="http://127.0.0.1:8787"',
      mcp_tool_call: { server: "https://api.everyinfra.com/mcp", tool: "everyinfra_search", arguments: body },
    },
    docs_url: "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
    dashboard_url: "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
  };
}

export function estimateCseTco(monthlyQueries = 50000) {
  const q = Math.max(0, Number(monthlyQueries) || 0);
  const billableCse = Math.max(0, q - 3000); // legacy 100/day free cap = ~3,000/mo
  const googleCseUsd = Number(((billableCse / 1000) * 5.0).toFixed(2));
  const everyinfraWebUsd = Number(((q / 1000) * 0.694).toFixed(2));
  const everyinfraBingUsd = Number(((q / 1000) * 0.556).toFixed(2));
  const serpapiMonthlyUsd = q <= 5000 ? 75 : q <= 15000 ? 150 : q <= 30000 ? 275 : Number(((q / 30000) * 275).toFixed(2));
  const savingsVsCsePct = googleCseUsd > 0 ? Number((((googleCseUsd - everyinfraWebUsd) / googleCseUsd) * 100).toFixed(1)) : 0;
  return {
    monthly_queries: q,
    currency: "USD",
    google_cse_legacy_usd: googleCseUsd,
    google_cse_status: "permanently_shutting_down_2027_01_01",
    everyinfra_web_usd: everyinfraWebUsd,
    everyinfra_bing_ddg_usd: everyinfraBingUsd,
    serpapi_estimated_usd: serpapiMonthlyUsd,
    savings_vs_google_cse_pct: savingsVsCsePct,
    notes: "EveryInfra pay-as-you-go in USD ($0/mo subscription, $10 min top-up, balance never expires, per-key spend caps).",
    dashboard_url: "https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227",
  };
}
