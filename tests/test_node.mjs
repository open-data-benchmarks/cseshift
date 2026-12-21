import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanDirectory, convertCseRequest, estimateCseTco } from "../src/core.mjs";
import { handleRpc } from "../src/mcp.mjs";

test("scanDirectory detects CSE URL and SDK", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cseshift-"));
  fs.writeFileSync(path.join(tmp, "search.py"), 'URL = "https://customsearch.googleapis.com/customsearch/v1?key=abc&cx=123"\nsvc = build("customsearch", "v1")\n');
  const res = scanDirectory(tmp);
  assert.ok(res.total_hits >= 2);
  assert.equal(res.sunset_date, "2027-01-01");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("convertCseRequest maps params & strips key", () => {
  const res = convertCseRequest("https://customsearch.googleapis.com/customsearch/v1?key=SECRET&q=rust+mcp&siteSearch=github.com&gl=us&num=10&start=21&dateRestrict=d7");
  assert.equal(res.mapped_payload.tool, "web");
  assert.equal(res.mapped_payload.params.page, 3);
  assert.equal(res.mapped_payload.params.site, "github.com");
  assert.equal(res.mapped_payload.params.location, "US");
  assert.equal(res.legacy_params.key, "***REDACTED***");
});

test("estimateCseTco & MCP tools/list flat schema", () => {
  const tco = estimateCseTco(50000);
  assert.ok(tco.everyinfra_web_usd < tco.google_cse_legacy_usd);
  const rpc = handleRpc({ id: 1, method: "tools/list" });
  assert.equal(rpc.result.tools.length, 3);
});
