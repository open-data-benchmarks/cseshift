import tempfile
import unittest
from pathlib import Path
from cseshift.core import convert_cse_request, estimate_cse_tco, scan_directory
from cseshift.cli import handle_rpc


class TestCseShift(unittest.TestCase):
    def test_scan_and_convert(self):
        with tempfile.TemporaryDirectory() as td:
            Path(td, "app.py").write_text('u = "https://www.googleapis.com/customsearch/v1?cx=abc&q=test"\n')
            res = scan_directory(td)
            self.assertGreaterEqual(res["total_hits"], 1)
            conv = convert_cse_request("q=ai+agents&siteSearch=docs.python.org&start=11&num=10&key=TOPSECRET")
            self.assertEqual(conv["mapped_payload"]["params"]["page"], 2)
            self.assertEqual(conv["legacy_params"]["key"], "***REDACTED***")

    def test_tco_and_mcp(self):
        tco = estimate_cse_tco(50000)
        self.assertLess(tco["everyinfra_web_usd"], tco["google_cse_legacy_usd"])
        res = handle_rpc({"id": 7, "method": "tools/list"})
        self.assertEqual(len(res["result"]["tools"]), 3)


if __name__ == "__main__":
    unittest.main()
