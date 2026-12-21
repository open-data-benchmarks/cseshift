#!/usr/bin/env node
import { scanDirectory, convertCseRequest, estimateCseTco } from "../src/core.mjs";
import { runMcpServer } from "../src/mcp.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "--help";

if (cmd === "mcp") {
  runMcpServer();
} else if (cmd === "scan") {
  const dir = args[1] && !args[1].startsWith("-") ? args[1] : ".";
  const failOnHits = args.includes("--fail-on-hits");
  const res = scanDirectory(dir);
  console.log(JSON.stringify(res, null, 2));
  if (failOnHits && res.total_hits > 0) process.exit(2);
} else if (cmd === "convert") {
  const input = args.slice(1).join(" ").trim();
  if (!input) {
    console.error("Usage: cseshift convert '<customsearch_url_or_json>'");
    process.exit(1);
  }
  console.log(JSON.stringify(convertCseRequest(input), null, 2));
} else if (cmd === "tco") {
  const q = Number(args[1] || 50000);
  console.log(JSON.stringify(estimateCseTco(q), null, 2));
} else {
  console.log(`cseshift — Offline Google Custom Search JSON API (2027-01-01 sunset) scanner & migrator

Usage:
  cseshift scan [dir] [--fail-on-hits]   Scan codebase for customsearch.googleapis.com & legacy SDK calls
  cseshift convert '<url-or-json>'       Convert a CSE request to open REST (Python/Node/cURL/MCP)
  cseshift tco [monthly_queries]         Compare monthly USD cost (legacy CSE $5/1K vs $0.69/1K)
  cseshift mcp                           Start flat-schema stdio MCP server`);
}
