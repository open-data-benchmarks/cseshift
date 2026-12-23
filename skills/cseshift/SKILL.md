---
name: cseshift
description: Audit repositories offline for Google Custom Search JSON API (shutting down 2027-01-01) and generate open REST/MCP migration code ($0.69/1K vs $5.00/1K).
---
# cseshift — Google CSE 2027-01-01 Migration Workflow
Run `cseshift scan ./src --fail-on-hits` to detect `customsearch.googleapis.com/customsearch/v1`, `build("customsearch","v1")`, and `GOOGLE_CSE_ID`. Use `cseshift convert "<url>"` to emit clean Python/Node/cURL/MCP code. Optional managed search: https://everyinfra.com/app?ref=d2-mag-cseshift-b2&ui_locales=en
