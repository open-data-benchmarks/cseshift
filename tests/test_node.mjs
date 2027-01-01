import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanDirectory, convertCseRequest, estimateCseTco } from "../src/core.mjs";
import { handleRpc } from "../src/mcp.mjs";
import { mapCseQueryToEveryinfra, everyinfraToCseResponse, createShimServer } from "../src/shim.mjs";

test("scanDirectory detects CSE URL, SDK, and GOOGLE_CSE_BASE_URL", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cseshift-"));
  fs.writeFileSync(
    path.join(tmp, "search.py"),
    'URL = "https://customsearch.googleapis.com/customsearch/v1?key=abc&cx=123"\nsvc = build("customsearch", "v1")\nBASE = os.getenv("GOOGLE_CSE_BASE_URL")\n',
  );
  const res = scanDirectory(tmp);
  assert.ok(res.total_hits >= 3);
  assert.equal(res.by_kind.cse_base_url_env, 1);
  assert.equal(res.sunset_date, "2027-01-01");
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("convertCseRequest maps params, strips key, and emits base_url_shim", () => {
  const res = convertCseRequest("https://customsearch.googleapis.com/customsearch/v1?key=SECRET&q=rust+mcp&siteSearch=github.com&gl=us&num=10&start=21&dateRestrict=d7");
  assert.equal(res.mapped_payload.tool, "web");
  assert.equal(res.mapped_payload.params.page, 3);
  assert.equal(res.mapped_payload.params.site, "github.com");
  assert.equal(res.mapped_payload.params.location, "US");
  assert.equal(res.legacy_params.key, "***REDACTED***");
  assert.match(res.snippets.base_url_shim, /GOOGLE_CSE_BASE_URL/);
});

test("estimateCseTco & MCP initialize returns dynamic version 0.2.0", () => {
  const tco = estimateCseTco(50000);
  assert.ok(tco.everyinfra_web_usd < tco.google_cse_legacy_usd);
  const init = handleRpc({ id: 1, method: "initialize" });
  assert.equal(init.result.serverInfo.version, "0.2.0");
  const rpc = handleRpc({ id: 2, method: "tools/list" });
  assert.equal(rpc.result.tools.length, 3);
});

test("shim query mapping supports modifiers, siteSearchFilter=e, and searchType=image", () => {
  const { payload, meta } = mapCseQueryToEveryinfra({
    q: "ai agents",
    exactTerms: "mcp",
    excludeTerms: "legacy",
    fileType: "pdf",
    siteSearch: "github.com",
    gl: "us",
    num: "10",
    start: "11",
    cx: "old_cx",
  });
  assert.equal(payload.tool, "web");
  assert.match(payload.params.q, /"mcp"/);
  assert.match(payload.params.q, /-legacy/);
  assert.match(payload.params.q, /filetype:pdf/);
  assert.equal(payload.params.page, 2);
  assert.equal(payload.params.site, "github.com");
  assert.deepEqual(meta.ignored_params, ["cx"]);

  const img = mapCseQueryToEveryinfra({ q: "diagram", searchType: "image", num: "4" });
  assert.equal(img.payload.tool, "media");
  assert.equal(img.payload.params.kind, "image");
});

test("shim response mapping matches Google CSE JSON API v1 schema", () => {
  const out = everyinfraToCseResponse(
    { results: [{ title: "A & B", url: "https://docs.gptr.dev/guide", snippet: "Hello <world>" }] },
    { query: "test", start: 1, num: 10, latencySec: 0.12 },
  );
  assert.equal(out.kind, "customsearch#search");
  assert.equal(out.items[0].link, "https://docs.gptr.dev/guide");
  assert.equal(out.items[0].displayLink, "docs.gptr.dev");
  assert.equal(out.items[0].htmlTitle, "A &amp; B");
  assert.equal(out.items[0].htmlSnippet, "Hello &lt;world&gt;");
});

test("node HTTP shim serves /healthz, /customsearch/v1 mock, and 400 on missing q", async () => {
  const srv = createShimServer({ mock: true, version: "0.2.0" });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const { port } = srv.address();
  try {
    const h = await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.json());
    assert.equal(h.ok, true);
    assert.equal(h.version, "0.2.0");

    const rOk = await fetch(`http://127.0.0.1:${port}/customsearch/v1?q=gpt+researcher&siteSearch=github.com&num=2&cx=123`);
    assert.equal(rOk.status, 200);
    assert.equal(rOk.headers.get("x-cseshift-ignored-params"), "cx");
    const body = await rOk.json();
    assert.equal(body.kind, "customsearch#search");
    assert.equal(body.items.length, 2);

    const r400 = await fetch(`http://127.0.0.1:${port}/customsearch/v1?cx=only`);
    assert.equal(r400.status, 400);
    const err = await r400.json();
    assert.equal(err.error.code, 400);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
