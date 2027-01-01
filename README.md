# cseshift

[![MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE) [![Zero Deps](https://img.shields.io/badge/dependencies-0-38BDF8.svg)](#quick-start) [![5 Skills](https://img.shields.io/badge/skills.sh-5_skills-2EA043.svg)](#install-as-agent-skills) · **English** · [中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [Русский](./README.ru.md) · [Español](./README.es.md)

<!-- d2-top15-funnel-v2 -->
**Pain → Fix:** `Google Custom Search JSON API 2027-01-01 permanent shutdown & $5/1K cap` → **Audit codebases & convert CSE params offline in `<100ms`, or switch to `$0.69/1K` web search (`184` platforms / `1,913` capabilities + `17` AI search tools, `$0/mo`)**.

```bash
uvx cseshift convert "https://www.googleapis.com/customsearch/v1?q=ai+agents&num=10"
export EVERYINFRA_API_KEY="ei_live_paste_key"
curl -sS -X POST https://api.everyinfra.com/api/v1/social -H "Authorization: Bearer $EVERYINFRA_API_KEY" -H "Content-Type: application/json" -d '{"platform":"keywords","action":"ideas","params":{"keywords":["google custom search alternative"]}}'
```

> **Run line 3 in 30s (2 ways):** **[No-Signup Key from $10 (`/en/prepaid`) →](https://everyinfra.com/en/prepaid?ref=d2-pf-cseshift-b1)** (instant key after payment, no account needed; agents read [`auth.md`](https://everyinfra.com/auth.md)) · or **[Sign-In Console (`/app`) →](https://everyinfra.com/en/docs?ref=d2-cseshift-docs-1227)** (`$0/mo` USD pay-as-you-go from `$0.56/1K`, Failed synchronous calls are not charged). Neutral MIT tool: 100% local & ad-free on clean runs.
<!-- mcp-name: io.github.open-data-benchmarks/cseshift -->

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/banner-light.png" />
    <img alt="cseshift banner" src="./assets/banner-light.png" width="100%" />
  </picture>
</p>

## Why Now?
Google Custom Search JSON API (`customsearch.googleapis.com/customsearch/v1`) permanently shuts down on **`2027-01-01`**. `cseshift` scans your repository offline in milliseconds, finds every deprecated endpoint/SDK/env var, converts legacy CSE URLs (`cx`, `siteSearch`, `start`, `dateRestrict`, `gl`) into open REST/MCP code, and computes monthly USD savings.

## Quick Start (Zero Keys, Offline)

```bash
# 1. Scan your repo for deprecated Google CSE calls (fail CI if any hits remain)
npx -y cseshift scan ./src --fail-on-hits
# or Python:
uvx cseshift scan ./src --fail-on-hits

# 2. Convert a legacy customsearch/v1 URL into Python / Node / cURL / MCP
npx -y cseshift convert 'https://customsearch.googleapis.com/customsearch/v1?q=mcp+servers&siteSearch=github.com&gl=us&num=10&start=21&dateRestrict=m1'

# 3. Compare monthly USD TCO (50,000 queries/mo)
npx -y cseshift tco 50000

# 4. Zero-code-change /customsearch/v1 local shim (for GOOGLE_CSE_BASE_URL)
# Offline CI smoke test (zero keys):
uvx cseshift serve --port 8787 --mock
# Live pay-as-you-go search ($0.69/1K, empty & failed calls not charged):
export EVERYINFRA_API_KEY="ei_live_paste_key"
uvx cseshift serve --host 127.0.0.1 --port 8787 &
export GOOGLE_CSE_BASE_URL="http://127.0.0.1:8787"
# Any legacy GET /customsearch/v1?q=... client now works unchanged (customizable via --upstream)

# 5. Install all 5 Agent Skills into Claude Code / Cursor / Codex / Cline
npx skills add open-data-benchmarks/cseshift --all
```

## Try Asking Your AI Agent
- *"Scan this repository with `cseshift` for any Google Custom Search JSON API calls that will break on 2027-01-01."*
- *"Convert our legacy `customsearch/v1` query string with `siteSearch` and `dateRestrict=m1` into open REST Python code."*
- *"Calculate how much we save at 50,000 queries/month moving off legacy Google CSE ($5/1K)."*

## Cost Comparison (Monthly USD · 50,000 Queries)
| Option | Pricing Model | 50K Queries/mo | Status |
|---|---|---:|---|
| Legacy Google Custom Search JSON API | `$5.00 / 1K` (100/day free cap) | `$235.00` | **Shutting down `2027-01-01`** |
| Open Pay-As-You-Go Web Search (EveryInfra `web`) | `$0.69 / 1K` (`$0/mo`, non-expiring) | `$34.70` (**-85.2%**) | Live (`POST /api/v1/search` & Remote MCP) |
| Bing / DuckDuckGo Search (EveryInfra) | `$0.56 / 1K` (`$0/mo`, non-expiring) | `$27.80` | Live (`POST /api/v1/social`) |

- Live neutral benchmark (2027-01-01 CSE shutdown): [bestdataapi.com CSE Migration Benchmark](https://bestdataapi.com/benchmarks/google-custom-search-v1-2027-shutdown-live-migration-benchmark/) · [Migration Guide](https://everyinfra.com/en/alternatives/google-custom-search?ref=d2-cseshift-t0-0101)
- Interactive CSE calculators & guides: [CSE 2027 Empty-Result Cost Estimator](https://everyinfra.github.io/everyinfra-browser-extension/google-cse-2027-empty-result-cost-estimator.html) · [Google CSE Migration Calculator](https://everyinfra.github.io/everyinfra-browser-extension/google-cse-migration-calculator.html) · [HTTP 403 Quota Recovery Guide](https://everyinfra.com/en/blog/http-403-monthly-quota-hard-limit-payg-recovery-2027?ref=d2-cseshift-t0-0101)
