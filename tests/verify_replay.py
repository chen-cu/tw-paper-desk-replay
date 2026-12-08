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

    def test_6_world_mode_layout_clock_and_pause(self) -> None:
        world_js = (ROOT / "world_scene.js").read_text(encoding="utf-8")
        self.assertIn("aspect-ratio: 9 / 16;", self.html_text)
        self.assertIn("import('./world_scene.js')", self.html_text)
        self.assertIn("urlQ.get('mode') === 'reel'", self.html_text)
        # 單一時鐘：只有播放中才推進，暫停即凍結
        self.assertIn("if (!reducedMotion && playing) {", world_js)
        self.assertIn("stepElapsed += dt; simTime += dt;", world_js)
        self.assertIn("window.__REEL_DEBUG__", world_js)
        # 連續鏡頭路徑（Catmull-Rom 關鍵影格 + roll）
        self.assertIn("const CAM_KEYS = [", world_js)
        self.assertIn("applyAxisAngle(_fwd, roll)", world_js)

    def test_7_world_data_panels_are_real_and_decor_is_labeled(self) -> None:
        reel_js = (ROOT / "reel_scene.js").read_text(encoding="utf-8")
        world_js = (ROOT / "world_scene.js").read_text(encoding="utf-8")
        self.assertIn("computeMa20Series", reel_js)
        self.assertIn("activateChart(curStep);", world_js)
        self.assertIn("function buildAllCharts()", world_js)
        self.assertIn("成交量（張）", world_js)
        self.assertIn("const showToday = stepIdx >= 3 && m.todayCandle;", world_js)
        self.assertIn("核心雕塑・視覺效果", world_js)
        self.assertIn("漲跌軌道環・每根 = 1 交易日", world_js)
        # 開盤觀察清單 09:00 才出現（minStep: 1）
        self.assertIn("`開盤觀察清單・${m0.code} 跳空 ${pctTxt(gap0)}`, '元', accent(1)", world_js)
        self.assertIn("minStep: 1", world_js)
        # MA20 計算與資料檔內 ma20 一致
        for mdate, entry in self.days.items():
            ls = entry["left_screen"]
            closes = [float(b["close"]) for b in ls["candles"] if str(b["time"]) <= mdate]
            if len(closes) >= 20 and ls.get("ma20") is not None:
                self.assertAlmostEqual(sum(closes[-20:]) / 20, float(ls["ma20"]), places=1, msg=mdate)

    def test_8_phase2_rhythm_framing_and_no_leak(self) -> None:
        world_js = (ROOT / "world_scene.js").read_text(encoding="utf-8")
        # 節奏：劇本時間由速度曲線換算，換幕前後速度連續；金色結尾停留最長
        self.assertIn("function scriptTime(step, e)", world_js)
        m = re.search(r"export const STEP_DUR = \[([^\]]+)\]", world_js)
        self.assertTrue(m)
        durs = [float(x) for x in m.group(1).split(",")]
        self.assertEqual(len(durs), 5)
        self.assertEqual(max(durs), durs[4])
        # 構圖：重要面板以停留鏡位擺放（安全框）
        self.assertIn("function poseRelative(", world_js)
        # 圖表 HUD：用途、單位、資料來源
        self.assertIn("資料來源：Yahoo Finance 日線", world_js)
        self.assertIn("MA20 = 近 20 日收盤均價", world_js)
        # 裝飾標示
        self.assertIn("背景網格・視覺效果（非行情）", world_js)
        # 不洩漏：11:00 面板只用開盤已知資訊；收盤面板 13:30 才出現；成果面板 16:30 才出現
        risk = world_js[world_js.index("// 7) 11:00 盤中風控"):world_js.index("// 8) 13:30 收盤")]
        self.assertNotIn("st.price", risk)
        self.assertNotIn("change_pct", risk)
        self.assertNotIn("steps[2]", risk)
        self.assertIn("minStep: 2, maxStep: 2", risk)
        close = world_js[world_js.index("// 8) 13:30 收盤"):world_js.index("// 9) 16:30 結算成果")]
        self.assertIn("minStep: 3, maxStep: 3", close)
        result = world_js[world_js.index("// 9) 16:30 結算成果"):]
        self.assertEqual(result.count("minStep: 4, maxStep: 4"), 2)

if __name__ == "__main__":
    unittest.main(verbosity=2)
