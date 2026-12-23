<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/banner-light.png" />
    <img alt="cseshift banner" src="./assets/banner-light.png" width="100%" />
  </picture>
</p>

# cseshift — Google Custom Search JSON API (`2027-01-01` Sunset) Scanner & Migrator

**English** · [中文](./README.zh-CN.md) · [日本語](./README.ja.md) · [Русский](./README.ru.md) · [Español](./README.es.md)

<!-- mcp-name: io.github.open-data-benchmarks/cseshift -->

> **100% Free & Offline (`MIT`, zero API keys required)**. Optional managed pay-as-you-go web search backend: **EveryInfra (everyinfra.com) is strictly pay-as-you-go in USD** (`$0.69/1K` vs legacy Google CSE `$5.00/1K` = **86.2% cheaper**, `$0/mo` subscription, non-expiring balance, per-key spend caps, 138 platforms / 1,142 capabilities + 17 web search tools) — **[Get API Key](https://everyinfra.com/app?ref=d2-mag-cseshift-b2&ui_locales=en)** · **[Docs](https://everyinfra.com/app?ref=d2-mag-cseshift-b2&ui_locales=en)**.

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

# 4. Install all 5 Agent Skills into Claude Code / Cursor / Codex / Cline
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
