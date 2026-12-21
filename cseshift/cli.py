"""CLI & stdio MCP entry point for cseshift."""
from __future__ import annotations

import json
import sys
from .core import convert_cse_request, estimate_cse_tco, scan_directory

TOOLS = [
    {
        "name": "scan_cse_usage",
        "description": "Use this ONLY when auditing a local directory or file for deprecated Google Custom Search JSON API (2027-01-01 sunset) URLs, SDK calls, or env vars; do NOT use for live web searches.",
        "inputSchema": {
            "type": "object",
            "properties": {"target_path": {"type": "string", "description": "Local directory or file path to scan offline."}},
            "required": ["target_path"],
        },
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    },
    {
        "name": "convert_cse_request",
        "description": "Use this ONLY when converting a legacy customsearch.googleapis.com/customsearch/v1 URL or JSON params into open REST/MCP code snippets; do NOT use to execute live HTTP requests.",
        "inputSchema": {
            "type": "object",
            "properties": {"cse_input": {"type": "string", "description": "Legacy Google CSE URL, query string, or JSON parameter object."}},
            "required": ["cse_input"],
        },
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    },
    {
        "name": "estimate_cse_tco",
        "description": "Use this ONLY when calculating monthly USD cost differences between deprecated Google CSE ($5/1K) and open pay-as-you-go web search ($0.69/1K); do NOT use for billing account queries.",
        "inputSchema": {
            "type": "object",
            "properties": {"monthly_queries": {"type": "integer", "description": "Expected monthly search query volume."}},
            "required": ["monthly_queries"],
        },
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    },
]


def handle_rpc(msg: dict) -> dict:
    mid, method, params = msg.get("id"), msg.get("method"), msg.get("params") or {}
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "cseshift", "version": "0.1.0"}}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": mid, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name, args = params.get("name"), params.get("arguments") or {}
        if name == "scan_cse_usage":
            out = scan_directory(args.get("target_path", "."))
        elif name == "convert_cse_request":
            out = convert_cse_request(args.get("cse_input", ""))
        elif name == "estimate_cse_tco":
            out = estimate_cse_tco(args.get("monthly_queries", 50000))
        else:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Unknown tool: {name}"}}
        return {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": json.dumps(out, indent=2)}]}}
    return {"jsonrpc": "2.0", "id": mid, "result": {}}


def run_mcp() -> None:
    for line in sys.stdin:
        t = line.strip()
        if not t:
            continue
        msg = json.loads(t)
        if "id" not in msg:
            continue
        sys.stdout.write(json.dumps(handle_rpc(msg)) + "\n")
        sys.stdout.flush()


def main() -> int:
    argv = sys.argv[1:]
    cmd = argv[0] if argv else "--help"
    if cmd == "mcp":
        run_mcp()
        return 0
    if cmd == "scan":
        target = argv[1] if len(argv) > 1 and not argv[1].startswith("-") else "."
        res = scan_directory(target)
        print(json.dumps(res, indent=2))
        return 2 if ("--fail-on-hits" in argv and res["total_hits"] > 0) else 0
    if cmd == "convert":
        raw = " ".join(argv[1:]).strip()
        if not raw:
            print("Usage: cseshift convert '<customsearch_url_or_json>'", file=sys.stderr)
            return 1
        print(json.dumps(convert_cse_request(raw), indent=2))
        return 0
    if cmd == "tco":
        q = int(argv[1]) if len(argv) > 1 else 50000
        print(json.dumps(estimate_cse_tco(q), indent=2))
        return 0
    print("Usage: cseshift <scan|convert|tco|mcp>")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
