import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from cseshift import __version__
from cseshift.cli import handle_rpc
from cseshift.core import convert_cse_request, estimate_cse_tco, scan_directory
from cseshift.shim import (
    create_shim_server,
    everyinfra_to_cse_response,
    map_cse_query_to_everyinfra,
)


class TestCseShift(unittest.TestCase):
    def test_01_scan_and_convert_with_base_url_env(self):
        with tempfile.TemporaryDirectory() as td:
            Path(td, "app.py").write_text(
                'u = "https://www.googleapis.com/customsearch/v1?cx=abc&q=test"\n'
                'base = os.getenv("GOOGLE_CSE_BASE_URL")\n'
            )
            res = scan_directory(td)
            self.assertGreaterEqual(res["total_hits"], 2)
            self.assertIn("cse_base_url_env", res["by_kind"])
            conv = convert_cse_request("q=ai+agents&siteSearch=docs.python.org&start=11&num=10&key=TOPSECRET")
            self.assertEqual(conv["mapped_payload"]["params"]["page"], 2)
            self.assertEqual(conv["legacy_params"]["key"], "***REDACTED***")
            self.assertIn("GOOGLE_CSE_BASE_URL", conv["snippets"]["base_url_shim"])

    def test_02_tco_and_mcp_dynamic_version(self):
        tco = estimate_cse_tco(50000)
        self.assertLess(tco["everyinfra_web_usd"], tco["google_cse_legacy_usd"])
        init = handle_rpc({"id": 1, "method": "initialize"})
        self.assertEqual(init["result"]["serverInfo"]["version"], __version__)
        self.assertEqual(__version__, "0.2.0")
        res = handle_rpc({"id": 7, "method": "tools/list"})
        self.assertEqual(len(res["result"]["tools"]), 3)

    def test_03_shim_query_mapping_modifiers(self):
        payload, meta = map_cse_query_to_everyinfra({
            "q": "ai agent framework",
            "exactTerms": "mcp server",
            "excludeTerms": "deprecated legacy",
            "orTerms": "python node",
            "fileType": "pdf",
            "siteSearch": "github.com",
            "siteSearchFilter": "i",
            "gl": "us",
            "num": "10",
            "start": "21",
            "dateRestrict": "m1",
            "key": "ei_live_secret_do_not_log",
            "cx": "legacy_cx",
        })
        self.assertEqual(payload["tool"], "web")
        p = payload["params"]
        self.assertIn("ai agent framework", p["q"])
        self.assertIn('"mcp server"', p["q"])
        self.assertIn("-deprecated", p["q"])
        self.assertIn("-legacy", p["q"])
        self.assertIn("(python OR node)", p["q"])
        self.assertIn("filetype:pdf", p["q"])
        self.assertEqual(p["site"], "github.com")
        self.assertEqual(p["location"], "US")
        self.assertEqual(p["num"], 10)
        self.assertEqual(p["page"], 3)
        self.assertRegex(p["after"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertIn("cx", meta["ignored_params"])

    def test_04_shim_site_exclude_and_image_mode(self):
        payload_e, _ = map_cse_query_to_everyinfra({
            "q": "python",
            "siteSearch": "pinterest.com",
            "siteSearchFilter": "e",
        })
        self.assertNotIn("site", payload_e["params"])
        self.assertIn("-site:pinterest.com", payload_e["params"]["q"])

        payload_img, meta_img = map_cse_query_to_everyinfra({
            "q": "mcp architecture",
            "searchType": "image",
            "num": "5",
        })
        self.assertEqual(payload_img["tool"], "media")
        self.assertEqual(payload_img["params"]["kind"], "image")
        self.assertEqual(payload_img["params"]["num"], 5)
        self.assertEqual(meta_img["search_type"], "image")

    def test_05_shim_response_mapping_google_cse_schema(self):
        ei_resp = {
            "id": "req_123",
            "tool": "web",
            "results": [
                {
                    "title": "GPT Researcher & Docs",
                    "url": "https://docs.gptr.dev/docs/getting-started",
                    "snippet": "Autonomous research agent <v2>.",
                }
            ],
        }
        out = everyinfra_to_cse_response(ei_resp, query="gpt researcher", start=1, num=10, latency_s=0.123)
        self.assertEqual(out["kind"], "customsearch#search")
        self.assertEqual(out["queries"]["request"][0]["startIndex"], 1)
        self.assertEqual(out["queries"]["request"][0]["count"], 1)
        self.assertEqual(out["searchInformation"]["totalResults"], "1")
        item = out["items"][0]
        self.assertEqual(item["kind"], "customsearch#result")
        self.assertEqual(item["link"], "https://docs.gptr.dev/docs/getting-started")
        self.assertEqual(item["displayLink"], "docs.gptr.dev")
        self.assertEqual(item["formattedUrl"], item["link"])
        self.assertEqual(item["htmlTitle"], "GPT Researcher &amp; Docs")
        self.assertIn("&lt;v2&gt;", item["htmlSnippet"])

    def test_06_shim_empty_result_envelope(self):
        out = everyinfra_to_cse_response({"id": "req_empty", "tool": "web", "results": []}, query="none", start=1, num=10)
        self.assertEqual(out["searchInformation"]["totalResults"], "0")
        self.assertEqual(out["items"], [])
        self.assertNotIn("nextPage", out["queries"])

    def test_07_http_server_mock_e2e_and_400(self):
        srv = create_shim_server(host="127.0.0.1", port=0, mock=True)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=3) as r:
                self.assertEqual(r.status, 200)
                h = json.loads(r.read().decode())
                self.assertTrue(h["ok"])
                self.assertEqual(h["version"], "0.2.0")
                self.assertEqual(h["mode"], "mock")

            with urllib.request.urlopen(
                f"http://127.0.0.1:{port}/customsearch/v1?q=gpt+researcher&siteSearch=github.com&num=3&cx=demo&key=dummy",
                timeout=3,
            ) as r:
                self.assertEqual(r.status, 200)
                self.assertEqual(r.headers.get("X-CSEShift-Ignored-Params"), "cx")
                body = json.loads(r.read().decode())
                self.assertEqual(body["kind"], "customsearch#search")
                self.assertEqual(len(body["items"]), 3)
                self.assertEqual(body["items"][0]["displayLink"], "github.com")

            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/customsearch/v1?cx=only", timeout=3)
            self.assertEqual(ctx.exception.code, 400)
            err = json.loads(ctx.exception.read().decode())
            ctx.exception.close()
            self.assertEqual(err["error"]["code"], 400)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_08_http_server_live_mode_missing_key_401(self):
        srv = create_shim_server(host="127.0.0.1", port=0, mock=False, api_key="", api_key_env="NONEXISTENT_KEY_ENV_999")
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/customsearch/v1?q=test", timeout=3)
            self.assertEqual(ctx.exception.code, 401)
            err = json.loads(ctx.exception.read().decode())
            ctx.exception.close()
            self.assertEqual(err["error"]["code"], 401)
            self.assertEqual(err["error"]["errors"][0]["reason"], "authError")
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
