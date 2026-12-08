"""Standalone zero-dependency verification suite for tw-paper-desk-replay.

Run directly from repository root:
    python tests/verify_replay.py
"""

from __future__ import annotations

import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "latest_office.html"
JS_PATH = ROOT / "desk_scene.js"


def _extract_days(html_text: str) -> dict:
    m = re.search(r"const DAYS = (\{.*?\});\s*\nconst dateKeys", html_text, flags=re.S)
    assert m, "Missing DAYS payload in latest_office.html"
    return json.loads(m.group(1).replace("<\\/", "</"))


class VerifyDeskReplayRepo(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.html_text = HTML_PATH.read_text(encoding="utf-8")
        cls.js_text = JS_PATH.read_text(encoding="utf-8")
        cls.days = _extract_days(cls.html_text)

    def test_1_all_historical_dates_strictly_truncated(self) -> None:
        self.assertGreaterEqual(len(self.days), 8)
        for mdate, entry in self.days.items():
            for bar in entry["left_screen"]["candles"]:
                self.assertLessEqual(str(bar["time"]), mdate, f"Candle {bar['time']} > {mdate}")
            for pt in entry["equity_series"]:
                self.assertLessEqual(str(pt["date"]), mdate, f"Equity {pt['date']} > {mdate}")

    def test_2_nov26_and_dec07_exact_values(self) -> None:
        d1126 = self.days["2026-11-26"]
        self.assertAlmostEqual(float(d1126["left_screen"]["price"]), 92.85, places=2)
        self.assertEqual(round(float(d1126["equity"]["total_equity"])), 5008)
        self.assertEqual(d1126["left_screen"]["candles"][-1]["time"], "2026-11-26")
        self.assertEqual(d1126["equity_series"][-1]["date"], "2026-11-26")

        d1207 = self.days["2026-12-07"]
        self.assertAlmostEqual(float(d1207["left_screen"]["open"]), 94.10, places=2)
        self.assertAlmostEqual(float(d1207["left_screen"]["price"]), 91.65, places=2)
        self.assertEqual(round(float(d1207["equity"]["total_equity"])), 5587)
        self.assertIsNotNone(d1207["equity"]["prev_available_cash"])
        self.assertIsNotNone(d1207["equity"]["prev_position_text"])

    def test_3_no_0900_close_price_leakage_or_fake_intraday_ohlc(self) -> None:
        self.assertNotIn("todayProgress", self.js_text)
        self.assertIn("const isOpenOrIntraday = phase === 'open' || phase === 'intraday';", self.js_text)
        self.assertIn("if (isOpenOrIntraday && openPx != null)", self.js_text)
        self.assertIn("if (isClosed && todayCandle)", self.js_text)

    def test_4_no_pre_1630_final_cash_or_position_leakage(self) -> None:
        self.assertIn("if (isSettled) {", self.js_text)
        self.assertIn("eq.prev_available_cash != null && eq.prev_position_text", self.js_text)
        self.assertIn("盤後結算後更新當日現金與持倉", self.js_text)

    def test_5_pause_clock_bezier_handoff_and_reduced_motion(self) -> None:
        self.assertIn("if (playing) ambTime += scaledDt;", self.js_text)
        self.assertIn("camCtrlTgt", self.js_text)
        self.assertIn("resumeBlendFromManual", self.js_text)
        self.assertIn("let curStep = 0;", self.js_text)
        self.assertNotIn("ctrl.jump(4, true);", self.html_text)

    def test_6_reel_mode_surface_particles_and_9_16_layout(self) -> None:
        reel_js = (ROOT / "reel_scene.js").read_text(encoding="utf-8")
        self.assertIn("mode=reel", self.html_text)
        self.assertIn("aspect-ratio: 9 / 16;", self.html_text)
        self.assertIn("import('./reel_scene.js')", self.html_text)
        self.assertIn("updateSurface(simTime, curStep);", reel_js)
        self.assertIn("updateParticles(simTime);", reel_js)
        self.assertIn("if (playing) simTime += dt;", reel_js)
        self.assertIn("window.__REEL_DEBUG__", reel_js)


if __name__ == "__main__":
    unittest.main(verbosity=2)
