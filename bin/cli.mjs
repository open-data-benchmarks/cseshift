#!/usr/bin/env node
import fs from "node:fs";
import { scanDirectory, convertCseRequest, estimateCseTco } from "../src/core.mjs";
import { runMcpServer } from "../src/mcp.mjs";
import { createShimServer } from "../src/shim.mjs";

const PKG_VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const args = process.argv.slice(2);
const cmd = args[0] || "--help";

function getFlag(flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) return args[idx + 1];
  return fallback;
}

if (cmd === "--version" || cmd === "-V") {
  console.log(`cseshift ${PKG_VERSION}`);
} else if (cmd === "mcp") {
  runMcpServer();
} else if (cmd === "serve") {
  const host = getFlag("--host", "127.0.0.1");
  const port = Number(getFlag("--port", "8787"));
  const upstreamUrl = getFlag("--upstream", undefined);
  const apiKeyEnv = getFlag("--api-key-env", "EVERYINFRA_API_KEY");
  const mock = args.includes("--mock");
  const srv = createShimServer({ upstreamUrl, apiKeyEnv, mock, version: PKG_VERSION });
  srv.listen(port, host, () => {
    const bound = srv.address();
    const p = typeof bound === "object" && bound ? bound.port : port;
    console.error(
      `cseshift v${PKG_VERSION} /customsearch/v1 shim listening on http://${host}:${p} (mode=${mock ? "mock" : "live"})\n` +
      `Set: export GOOGLE_CSE_BASE_URL=http://${host}:${p}`
    );
  });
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
  console.log(`cseshift v${PKG_VERSION} — Google Custom Search JSON API (2027-01-01 sunset) scanner, migrator & local /customsearch/v1 shim

Usage:
  cseshift scan [dir] [--fail-on-hits]               Scan codebase for deprecated Google CSE calls
  cseshift convert '<url-or-json>'                   Convert CSE URL to open REST/MCP/shim snippets
  cseshift serve [--host 127.0.0.1] [--port 8787]    Run local /customsearch/v1 GOOGLE_CSE_BASE_URL shim
                 [--upstream URL] [--mock]
  cseshift tco [monthly_queries]                     Compare monthly USD cost ($5/1K vs $0.69/1K)
  cseshift mcp                                       Start flat-schema stdio MCP server`);
}
