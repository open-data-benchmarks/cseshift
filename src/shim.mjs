import http from "node:http";

export const DEFAULT_UPSTREAM_URL = "https://api.everyinfra.com/api/v1/search";
const HANDLED_PARAMS = new Set([
  "q", "exactTerms", "excludeTerms", "orTerms", "fileType",
  "siteSearch", "siteSearchFilter", "gl", "cr", "dateRestrict",
  "num", "start", "searchType", "key",
]);

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dateRestrictToAfter(dr) {
  if (!dr) return null;
  const m = String(dr).trim().match(/^([dwmy])(\d+)$/i);
  if (!m) return null;
  const unit = m[1].toLowerCase();
  const n = parseInt(m[2], 10);
  const days = unit === "d" ? n : unit === "w" ? n * 7 : unit === "m" ? n * 30 : n * 365;
  return new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
}

export function mapCseQueryToEveryinfra(qs) {
  const baseQ = String(qs.q || "").trim();
  if (!baseQ) throw new Error("Missing required query parameter: q");

  const parts = [baseQ];
  const exact = String(qs.exactTerms || "").trim();
  if (exact) parts.push(`"${exact}"`);

  const exclude = String(qs.excludeTerms || "").trim();
  if (exclude) {
    for (const tok of exclude.split(/\s+/)) {
      if (tok) parts.push(`-${tok.replace(/^-+/, "")}`);
    }
  }

  const orTerms = String(qs.orTerms || "").trim();
  if (orTerms) {
    const toks = orTerms.split(/\s+/).filter(Boolean);
    if (toks.length > 1) parts.push(`(${toks.join(" OR ")})`);
    else if (toks.length === 1) parts.push(toks[0]);
  }

  const fileType = String(qs.fileType || "").trim().replace(/^\.+/, "");
  if (fileType) parts.push(`filetype:${fileType}`);

  const siteSearch = String(qs.siteSearch || "").trim();
  const siteFilter = String(qs.siteSearchFilter || "i").trim().toLowerCase();
  if (siteSearch && siteFilter === "e") parts.push(`-site:${siteSearch}`);

  const qFinal = parts.join(" ");
  const num = Math.max(1, Math.min(50, parseInt(qs.num || "10", 10) || 10));
  const start = Math.max(1, parseInt(qs.start || "1", 10) || 1);
  const page = Math.floor((start - 1) / num) + 1;
  const searchType = String(qs.searchType || "").trim().toLowerCase();
  const ignored = Object.keys(qs)
    .filter((k) => !HANDLED_PARAMS.has(k) && qs[k] !== undefined && qs[k] !== "")
    .sort();

  let payload;
  if (searchType === "image") {
    payload = { tool: "media", params: { q: qFinal, kind: "image", num } };
  } else {
    const params = { q: qFinal, num, page };
    if (siteSearch && siteFilter !== "e") params.site = siteSearch;
    const gl = String(qs.gl || "").trim();
    const cr = String(qs.cr || "").trim();
    if (gl) params.location = gl.toUpperCase();
    else if (cr.toLowerCase().startsWith("country") && cr.length > 7) params.location = cr.slice(7).toUpperCase();
    const after = dateRestrictToAfter(qs.dateRestrict);
    if (after) params.after = after;
    payload = { tool: "web", params };
  }

  return {
    payload,
    meta: { query: qFinal, start, num, page, search_type: searchType || "web", ignored_params: ignored },
  };
}

export function everyinfraToCseResponse(eiResp, opts = {}) {
  const { query = "", start = 1, num = 10, latencySec = 0, baseUrl = "http://127.0.0.1:8787", searchType = "web" } = opts;
  const raw = Array.isArray(eiResp?.results) ? eiResp.results : Array.isArray(eiResp?.items) ? eiResp.items : [];
  const items = raw
    .filter((r) => r && typeof r === "object")
    .map((row) => {
      const link = String(row.url || row.link || "").trim();
      const title = String(row.title || link || "").trim();
      const snippet = String(row.snippet || row.content || "").slice(0, 300).trim();
      let displayLink = "";
      try {
        displayLink = link ? new URL(link).host : "";
      } catch {
        displayLink = "";
      }
      const item = {
        kind: "customsearch#result",
        title,
        htmlTitle: escapeHtml(title),
        link,
        displayLink,
        snippet,
        htmlSnippet: escapeHtml(snippet),
        formattedUrl: link,
      };
      if (searchType === "image" && link) {
        item.mime = "image/*";
        item.image = { contextLink: String(row.context_url || link), thumbnailLink: String(row.thumbnail || link) };
      }
      return item;
    });

  const total = items.length;
  const queries = {
    request: [
      {
        title: `Google Custom Search - ${query}`,
        totalResults: String(total),
        searchTerms: query,
        count: total,
        startIndex: start,
        inputEncoding: "utf8",
        outputEncoding: "utf8",
        safe: "off",
      },
    ],
  };
  if (total >= num) {
    queries.nextPage = [
      {
        title: `Google Custom Search - ${query}`,
        totalResults: String(start + total),
        searchTerms: query,
        count: num,
        startIndex: start + num,
        inputEncoding: "utf8",
        outputEncoding: "utf8",
        safe: "off",
      },
    ];
  }

  const base = baseUrl.replace(/\/+$/, "");
  return {
    kind: "customsearch#search",
    url: {
      type: "application/json",
      template: `${base}/customsearch/v1?q={searchTerms}&num={count?}&start={startIndex?}&gl={gl?}&siteSearch={siteSearch?}`,
    },
    queries,
    searchInformation: {
      searchTime: Number(Math.max(0, latencySec).toFixed(6)),
      formattedSearchTime: Math.max(0, latencySec).toFixed(2),
      totalResults: String(total),
      formattedTotalResults: total.toLocaleString("en-US"),
    },
    items,
  };
}

export function makeGoogleError(code, message, reason = "invalidArgument") {
  return { error: { code, message, errors: [{ domain: "global", reason, message }] } };
}

function mockEveryinfraResponse(payload) {
  const q = String(payload?.params?.q || "example");
  const num = Math.min(5, Math.max(1, Number(payload?.params?.num) || 3));
  const site = String(payload?.params?.site || "example.org");
  const results = [];
  for (let i = 1; i <= num; i++) {
    results.push({
      title: `[mock #${i}] ${q}`,
      url: `https://${site}/search-result-${i}`,
      snippet: `Offline cseshift --mock result #${i} for query: ${q}`,
    });
  }
  return { id: "mock_cseshift_0", tool: payload?.tool || "web", results };
}

export function createShimServer(opts = {}) {
  const {
    upstreamUrl = process.env.CSESHIFT_UPSTREAM_URL || DEFAULT_UPSTREAM_URL,
    apiKey = null,
    apiKeyEnv = "EVERYINFRA_API_KEY",
    mock = false,
    version = "0.2.0",
  } = opts;

  const sendJson = (res, status, data, extraHeaders = {}) => {
    const body = Buffer.from(JSON.stringify(data), "utf8");
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(body.length),
      "X-CSEShift-Version": version,
      "X-CSEShift-Mode": mock ? "mock" : "live",
      ...extraHeaders,
    });
    res.end(body);
  };

  return http.createServer(async (req, res) => {
    if (req.method !== "GET") {
      sendJson(res, 405, makeGoogleError(405, "Method not allowed; use GET /customsearch/v1.", "methodNotAllowed"));
      return;
    }
    const addr = req.socket.localAddress || "127.0.0.1";
    const port = req.socket.localPort || 8787;
    const u = new URL(req.url || "/", `http://${addr}:${port}`);
    const pathname = u.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/healthz") {
      sendJson(res, 200, {
        ok: true,
        tool: "cseshift",
        version,
        mode: mock ? "mock" : "live",
        compat: "google-customsearch-v1",
        upstream: upstreamUrl,
      });
      return;
    }
    if (pathname !== "/customsearch/v1" && pathname !== "/") {
      sendJson(res, 404, makeGoogleError(404, `Not found: ${pathname}. Expected /customsearch/v1 or /healthz.`, "notFound"));
      return;
    }

    const qs = Object.fromEntries(u.searchParams.entries());
    let mapped;
    try {
      mapped = mapCseQueryToEveryinfra(qs);
    } catch (err) {
      sendJson(res, 400, makeGoogleError(400, err.message, "required"));
      return;
    }

    const t0 = Date.now();
    let eiResp;
    if (mock) {
      eiResp = mockEveryinfraResponse(mapped.payload);
    } else {
      const resolvedKey = String(apiKey || process.env[apiKeyEnv] || qs.key || "").trim();
      if (!resolvedKey) {
        sendJson(
          res,
          401,
          makeGoogleError(
            401,
            `Missing upstream API key. Set ${apiKeyEnv} or pass ?key=..., or start with --mock for offline testing.`,
            "authError",
          ),
        );
        return;
      }
      try {
        const upRes = await fetch(upstreamUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resolvedKey}`,
            "Content-Type": "application/json",
            "User-Agent": `cseshift-shim/${version}`,
          },
          body: JSON.stringify(mapped.payload),
        });
        eiResp = await upRes.json().catch(() => ({ message: `Upstream HTTP ${upRes.status}` }));
        if (!upRes.ok) {
          const msg = eiResp?.error?.message || eiResp?.message || eiResp?.detail || `Upstream HTTP ${upRes.status}`;
          const reason = upRes.status === 429 ? "rateLimitExceeded" : upRes.status === 401 || upRes.status === 403 ? "authError" : "backendError";
          sendJson(res, upRes.status, makeGoogleError(upRes.status, String(msg), reason));
          return;
        }
      } catch (err) {
        sendJson(res, 502, makeGoogleError(502, `Upstream connection error: ${err.message}`, "backendError"));
        return;
      }
    }

    const latencySec = (Date.now() - t0) / 1000;
    const cseJson = everyinfraToCseResponse(eiResp, {
      query: mapped.meta.query,
      start: mapped.meta.start,
      num: mapped.meta.num,
      latencySec,
      baseUrl: `http://127.0.0.1:${port}`,
      searchType: mapped.meta.search_type,
    });
    const extra = mapped.meta.ignored_params.length
      ? { "X-CSEShift-Ignored-Params": mapped.meta.ignored_params.join(",") }
      : {};
    sendJson(res, 200, cseJson, extra);
  });
}
