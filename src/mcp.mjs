import fs from "node:fs";
import readline from "node:readline";
import { scanDirectory, convertCseRequest, estimateCseTco } from "./core.mjs";

const PKG_VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const TOOLS = [
  {
    name: "scan_cse_usage",
    description: "Use this ONLY when auditing a local directory or file for deprecated Google Custom Search JSON API (2027-01-01 sunset) URLs, SDK calls, or env vars; do NOT use for live web searches.",
    inputSchema: {
      type: "object",
      properties: {
        target_path: { type: "string", description: "Local directory or file path to scan offline." },
      },
      required: ["target_path"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "convert_cse_request",
    description: "Use this ONLY when converting a legacy customsearch.googleapis.com/customsearch/v1 URL or JSON params into open REST/MCP code snippets; do NOT use to execute live HTTP requests.",
    inputSchema: {
      type: "object",
      properties: {
        cse_input: { type: "string", description: "Legacy Google CSE URL, query string, or JSON parameter object." },
      },
      required: ["cse_input"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "estimate_cse_tco",
    description: "Use this ONLY when calculating monthly USD cost differences between deprecated Google CSE ($5/1K) and open pay-as-you-go web search ($0.69/1K); do NOT use for billing account queries.",
    inputSchema: {
      type: "object",
      properties: {
        monthly_queries: { type: "integer", description: "Expected monthly search query volume (e.g. 50000)." },
      },
      required: ["monthly_queries"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

export function handleRpc(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "cseshift", version: PKG_VERSION },
      },
    };
  }
  if (method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  if (method === "tools/call") {
    const name = params?.name;
    const a = params?.arguments || {};
    let out;
    if (name === "scan_cse_usage") out = scanDirectory(a.target_path || ".");
    else if (name === "convert_cse_request") out = convertCseRequest(a.cse_input || "");
    else if (name === "estimate_cse_tco") out = estimateCseTco(a.monthly_queries ?? 50000);
    else return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] } };
  }
  return { jsonrpc: "2.0", id, result: {} };
}

export function runMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const t = line.trim();
    if (!t) return;
    try {
      const msg = JSON.parse(t);
      if (msg.id === undefined) return;
      process.stdout.write(JSON.stringify(handleRpc(msg)) + "\n");
    } catch (err) {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: String(err) } }) + "\n");
    }
  });
}
