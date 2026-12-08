/**
 * 9:16 Vertical Reels Motion Graphics 3D Engine (Three.js ES Module)
 * Activated ONLY via ?mode=reel; keeps default desk_scene.js completely untouched.
 * 把一日交易資料做成 5 幕 motion graphics（每幕約 4 秒、各自配色、硬切鏡頭＋光刀轉場）：
 *   08:30 盤前儀表板（報酬相位軌跡 3D）／09:00 開盤 3D 日 K／11:00 盤中風控雷達／
 *   13:30 收盤事件爆發／16:30 結算大數字
 * - 3D 日 K 線柱（真實 OHLC，紅漲綠跌）+ 收盤價光軌 + MA20 + 成交量柱（張）
 * - 報酬相位軌跡：X=當日報酬%、Y=隔日報酬%、Z=量變化%（近 N 日真實資料）
 * - 粒子、底部波浪、光刀、閃白：純視覺效果（畫面上有標示）
 * - 只顯示當下時間點已知的數值，不提前洩漏收盤；暫停時所有動畫凍結
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const EASE_IN_OUT = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const EASE_OUT = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);

export function makeParticleSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.35, 'rgba(210,245,255,0.65)');
  g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * Extracts real-data metrics for the current step without ever leaking future close/settlement.
 */
export function computeReelStepMetrics(dayData, stepIdx, settleProgress = 0.0) {
  const mdate = String(dayData.date || '');
  const st = dayData.left_screen || {};
  const eq = dayData.equity || {};
  const ev = dayData.events || {};

  const allCandles = (st.candles || []).filter((b) => !mdate || String(b.time || '') <= mdate);
  const histCandles = mdate ? allCandles.filter((b) => String(b.time || '') < mdate) : allCandles.slice(0, -1);
  const todayCandle = mdate ? allCandles.find((b) => String(b.time || '') === mdate) : allCandles[allCandles.length - 1];

  const prevPx = st.prev_close != null
    ? Number(st.prev_close)
    : (histCandles.length ? Number(histCandles[histCandles.length - 1].close) : null);
  const openPx = st.open != null
    ? Number(st.open)
    : (todayCandle && todayCandle.open != null ? Number(todayCandle.open) : prevPx);
  const closePx = st.price != null ? Number(st.price) : (todayCandle ? Number(todayCandle.close) : prevPx);

  let dispPx = prevPx;
  let dispChg = 0;
  let pxTag = '盤前';
  if (stepIdx === 1 || stepIdx === 2) {
    dispPx = openPx;
    dispChg = (prevPx && openPx != null) ? ((openPx - prevPx) / prevPx) * 100 : 0;
    pxTag = stepIdx === 1 ? '開盤' : '開盤價（日線無分時）';
  } else if (stepIdx >= 3) {
    dispPx = closePx;
    dispChg = Number(st.change_pct || 0);
    pxTag = stepIdx === 3 ? '收盤' : '結算';
  }

  const sp = stepIdx === 4 ? Math.max(0, Math.min(1, settleProgress)) : 0.0;
  const initCap = Number(eq.initial_capital || 5000);
  const prevEq = eq.prev_equity != null ? Number(eq.prev_equity) : initCap;
  const prevRet = eq.prev_return_pct != null ? Number(eq.prev_return_pct) : 0;
  const curEq = Number(eq.total_equity || initCap);
  const curRet = Number(eq.total_return_pct || 0);

  const dispEq = Math.round(prevEq + (curEq - prevEq) * sp);
  const dispRet = prevRet + (curRet - prevRet) * sp;
  const isSettled = stepIdx === 4 && sp > 0.01;

  const statusText = isSettled ? (ev.status_badge || '空手・紀律觀望') : '待盤後結算';
  const signalText = stepIdx >= 2 && ev.key_signal ? ev.key_signal : (stepIdx === 1 ? `${st.code || '0050'} 開盤 ${openPx != null ? openPx.toFixed(2) : '—'}` : '盤前風控檢查');

  return {
    code: st.code || '0050',
    name: st.name || '',
    dispPx,
    dispChg,
    pxTag,
    dispEq,
    dispRet,
    isSettled,
    statusText,
    signalText,
    ma20: st.ma20 != null ? Number(st.ma20) : null,
    allCandles,
    histCandles,
    todayCandle,
    series: (dayData.equity_series || []).filter((p) => !mdate || String(p.date || '') <= mdate),
    sp,
  };
}

/** 20 日均線（由 K 線收盤價計算；不足 20 根時回傳 null） */
export function computeMa20Series(bars) {
  const out = new Array(bars.length).fill(null);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += Number(bars[i].close);
    if (i >= 20) sum -= Number(bars[i - 20].close);
    if (i >= 19) out[i] = sum / 20;
  }
  return out;
}

export function makeTextSprite(text, opts = {}) {
  const {
    color = '#dfe6ee', size = 0.085, weight = 600, mono = false,
    bg = null, border = null, align = 'center', opacity = 1,
  } = opts;
  const fontPx = 56;
  const font = `${weight} ${fontPx}px ${mono ? '"JetBrains Mono", monospace' : '"Noto Sans TC", "Microsoft JhengHei", sans-serif'}`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font;
  const padX = bg ? 22 : 6, padY = bg ? 12 : 6;
  const tw = Math.ceil(ctx.measureText(text).width);
  c.width = tw + padX * 2;
  c.height = fontPx + padY * 2;
  const ctx2 = c.getContext('2d');
  if (bg) {
    ctx2.fillStyle = bg;
    const r = 14;
    ctx2.beginPath();
    ctx2.roundRect(1, 1, c.width - 2, c.height - 2, r);
    ctx2.fill();
    if (border) { ctx2.strokeStyle = border; ctx2.lineWidth = 3; ctx2.stroke(); }
  }
  ctx2.font = font;
  ctx2.fillStyle = color;
  ctx2.textBaseline = 'middle';
  ctx2.shadowColor = 'rgba(0,0,0,0.85)';
  ctx2.shadowBlur = bg ? 0 : 8;
  ctx2.fillText(text, padX, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity });
  const sp = new THREE.Sprite(mat);
  const aspect = c.width / c.height;
  sp.scale.set(size * aspect, size, 1);
  sp.center.set(align === 'left' ? 0 : align === 'right' ? 1 : 0.5, 0.5);
  sp.renderOrder = 20;
  return sp;
}

export function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((mm) => { if (mm.map) mm.map.dispose(); mm.dispose(); });
    }
  });
  while (group.children.length) group.remove(group.children[0]);
}

// 台股慣例：紅漲綠跌
export const COL_UP = 0xff4d5e;
export const COL_DN = 0x22c55e;
export const COL_FLAT = 0x9aa3b2;
export const CHART_W = 2.7;   // X 方向（時間）
export const DISPLAY_BARS = 26; // 3D 區顯示最近 N 個交易日（MA20 仍用完整歷史計算）
export const PRICE_Y0 = 0.0;  // 區間最低價的高度
export const PRICE_H = 1.45;  // 區間最高價的高度
export const VOL_Y0 = -0.74;  // 成交量柱底部
export const VOL_H = 0.46;


// 每幕 3D 主題（背景、霧、光、底部網格顏色）
const SCENE3D = [
  { bg: 0x03100b, wire: 0x34f5a4, key: 0x7dffc9, rim: 0x2dd4bf, fill: 0x0f766e },
  { bg: 0x0a0614, wire: 0xa78bfa, key: 0xc4b5fd, rim: 0x7c5cff, fill: 0x6d28d9 },
  { bg: 0x020a14, wire: 0x4fd8ff, key: 0x9fefff, rim: 0x3b82f6, fill: 0x1d4ed8 },
  { bg: 0x120306, wire: 0xff3b55, key: 0xff8a8a, rim: 0xff3b55, fill: 0x9f1239 },
  { bg: 0x0f0a03, wire: 0xf5c76a, key: 0xffe2a8, rim: 0xff9f43, fill: 0xb45309 },
];

/**
 * 報酬相位軌跡的資料點：(當日報酬%, 隔日報酬%, 量變化%)，只用昨收以前的 K 線。
 */
export function computePhasePoints(histCandles, maxPts = 30) {
  const ch = [];
  for (let i = 1; i < histCandles.length; i++) {
    const p = Number(histCandles[i - 1].close), c = Number(histCandles[i].close);
    const pv = Number(histCandles[i - 1].volume || 0), v = Number(histCandles[i].volume || 0);
    ch.push({ time: histCandles[i].time, r: p ? (c - p) / p * 100 : 0, dv: pv > 0 ? (v - pv) / pv * 100 : 0 });
  }
  const pts = [];
  for (let i = 0; i + 1 < ch.length; i++) pts.push({ time: ch[i + 1].time, x: ch[i].r, y: ch[i + 1].r, z: ch[i].dv });
  return pts.slice(-maxPts);
}

export function initReelReplay(containerEl, dayData, hooks = {}) {
  let reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const show = hooks.showModule || null; // { buildScene, updateScene }
  const showRoot = hooks.showRoot || null;
  let showCtx = null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SCENE3D[0].bg);
  scene.fog = new THREE.FogExp2(SCENE3D[0].bg, 0.05);

  const w0 = Math.max(240, containerEl.clientWidth || 360);
  const h0 = Math.max(320, containerEl.clientHeight || 640);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w0, h0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(46, w0 / h0, 0.1, 80);
  camera.position.set(0.0, 1.0, 6.4);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 2.1;
  controls.maxDistance = 11;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI * 0.52;

  let userDragging = false;
  let manualHold = false;
  let resumeBlendFromManual = false;
  controls.addEventListener('start', () => { userDragging = true; manualHold = true; });
  controls.addEventListener('end', () => { userDragging = false; resumeBlendFromManual = true; });

  scene.add(new THREE.AmbientLight(0x283244, 1.1));
  const keyLight = new THREE.DirectionalLight(0x9fefff, 1.4);
  keyLight.position.set(3.2, 5.2, 3.6);
  scene.add(keyLight);
  const goldRim = new THREE.PointLight(0xe5be68, 4.5, 14, 1.5);
  goldRim.position.set(-2.6, 2.4, -2.2);
  scene.add(goldRim);
  const violetFill = new THREE.PointLight(0x7c4dff, 3.2, 12, 1.6);
  violetFill.position.set(2.4, 1.4, -2.6);
  scene.add(violetFill);

  // ── 1. 底部波浪網格（純裝飾）──
  const SEG = 44;
  const SURF_SIZE = 7.0;
  const surfGeo = new THREE.PlaneGeometry(SURF_SIZE, SURF_SIZE, SEG, SEG);
  surfGeo.rotateX(-Math.PI / 2);
  const vCount = surfGeo.attributes.position.count;
  const baseX = new Float32Array(vCount);
  const baseZ = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    baseX[i] = surfGeo.attributes.position.getX(i);
    baseZ[i] = surfGeo.attributes.position.getZ(i);
  }
  const wireMat = new THREE.MeshBasicMaterial({ color: SCENE3D[0].wire, wireframe: true, transparent: true, opacity: 0.16, depthWrite: false });
  const wireMesh = new THREE.Mesh(surfGeo, wireMat);
  wireMesh.position.y = -1.02;
  scene.add(wireMesh);

  const ringGroup = new THREE.Group();
  ringGroup.position.y = -0.98;
  const ringMats = [];
  [1.9, 2.5, 3.0].forEach((r, idx) => {
    const rGeo = new THREE.RingGeometry(r, r + 0.018, 96);
    rGeo.rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({ color: SCENE3D[0].wire, transparent: true, opacity: idx === 1 ? 0.30 : 0.16, side: THREE.DoubleSide, depthWrite: false });
    ringMats.push(rMat);
    ringGroup.add(new THREE.Mesh(rGeo, rMat));
  });
  scene.add(ringGroup);

  // ── 2. 真實資料 3D 日 K 線圖（每次換時段重建，只用當下已知資料）──
  const chartGroup = new THREE.Group();
  scene.add(chartGroup);
  let chart = null; // { curve, today: {...} | null, ... }

  function buildChart(stepIdx) {
    disposeGroup(chartGroup);
    const m = computeReelStepMetrics(dayData, stepIdx, stepIdx === 4 ? 1 : 0);
    const hist = m.histCandles.map((b) => ({ ...b, open: +b.open, high: +b.high, low: +b.low, close: +b.close, volume: +(b.volume || 0) }));
    const showToday = stepIdx >= 3 && m.todayCandle;
    const today = showToday ? { ...m.todayCandle, open: +m.todayCandle.open, high: +m.todayCandle.high, low: +m.todayCandle.low, close: +m.todayCandle.close, volume: +(m.todayCandle.volume || 0) } : null;
    const openOnly = (stepIdx === 1 || stepIdx === 2) && m.dispPx != null ? Number(m.dispPx) : null;
    const fullBars = today ? hist.concat([today]) : hist;
    const maFull = computeMa20Series(fullBars);
    const cut = Math.max(0, hist.length - DISPLAY_BARS);
    const bars = fullBars.slice(cut);
    const ma = maFull.slice(cut);
    const histShown = hist.length - cut;
    if (bars.length < 2) { chart = null; return; }

    const slots = histShown + 1; // 永遠保留今天的位置，版面不跳動
    const slotW = CHART_W / slots;
    const barW = slotW * 0.62;
    const xOf = (i) => -CHART_W / 2 + slotW * (i + 0.5);

    let lo = Infinity, hi = -Infinity, hiIdx = 0, loIdx = 0;
    bars.forEach((b, i) => {
      if (b.high > hi) { hi = b.high; hiIdx = i; }
      if (b.low < lo) { lo = b.low; loIdx = i; }
    });
    if (openOnly != null) { lo = Math.min(lo, openOnly); hi = Math.max(hi, openOnly); }
    const span = Math.max(hi - lo, 0.01);
    const yOf = (p) => PRICE_Y0 + PRICE_H * (p - lo) / span;
    let vMax = 1;
    bars.forEach((b) => { if (b.volume > vMax) vMax = b.volume; });

    // 價格格線（背板）＋ 價格刻度（元）
    const backZ = -barW * 0.9;
    const gridMat = new THREE.LineBasicMaterial({ color: 0x3a5a72, transparent: true, opacity: 0.35, depthWrite: false });
    const levels = [lo, lo + span / 2, hi];
    levels.forEach((p, k) => {
      const y = yOf(p);
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-CHART_W / 2 - 0.05, y, backZ), new THREE.Vector3(CHART_W / 2 + 0.05, y, backZ),
      ]);
      chartGroup.add(new THREE.Line(g, gridMat));
      const lbl = makeTextSprite(`${p.toFixed(2)} 元`, { color: '#8fa3b8', size: 0.066, mono: true, align: 'left', weight: 600, opacity: 0.85 });
      lbl.position.set(-CHART_W / 2 - 0.04, y + 0.045, backZ);
      chartGroup.add(lbl);
    });

    // K 棒
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const mkMat = (col, isToday) => new THREE.MeshStandardMaterial({
      color: col, emissive: col, emissiveIntensity: isToday ? 0.9 : 0.5,
      roughness: 0.35, metalness: 0.2, transparent: true, opacity: isToday ? 0.98 : 0.86,
    });
    const volMat = new THREE.MeshBasicMaterial({ color: 0x8862ff, transparent: true, opacity: 0.5, depthWrite: false });
    const volMatToday = new THREE.MeshBasicMaterial({ color: 0xb79bff, transparent: true, opacity: 0.85, depthWrite: false });
    let todayParts = null;
    bars.forEach((b, i) => {
      const prevClose = i > 0 ? bars[i - 1].close : b.open;
      const up = b.close > b.open || (b.close === b.open && b.close >= prevClose);
      const flat = b.close === b.open && b.close === prevClose;
      const col = flat ? COL_FLAT : (up ? COL_UP : COL_DN);
      const isToday = today && i === bars.length - 1;
      const mat = mkMat(col, isToday);
      const yTop = yOf(Math.max(b.open, b.close));
      const yBot = yOf(Math.min(b.open, b.close));
      const body = new THREE.Mesh(bodyGeo, mat);
      body.scale.set(barW, Math.max(0.012, yTop - yBot), barW * 0.9);
      body.position.set(xOf(i), (yTop + yBot) / 2, 0);
      chartGroup.add(body);
      const wick = new THREE.Mesh(bodyGeo, mat);
      wick.scale.set(Math.max(0.008, barW * 0.16), Math.max(0.004, yOf(b.high) - yOf(b.low)), Math.max(0.008, barW * 0.16));
      wick.position.set(xOf(i), (yOf(b.high) + yOf(b.low)) / 2, 0);
      chartGroup.add(wick);
      const vh = Math.max(0.006, VOL_H * b.volume / vMax);
      const vol = new THREE.Mesh(bodyGeo, isToday ? volMatToday : volMat);
      vol.scale.set(barW, vh, barW * 0.5);
      vol.position.set(xOf(i), VOL_Y0 + vh / 2, 0);
      chartGroup.add(vol);
      if (isToday) {
        todayParts = {
          body, wick, vol,
          bodyFull: { sy: body.scale.y, y: body.position.y },
          wickFull: { sy: wick.scale.y, y: wick.position.y },
          volFull: { sy: vol.scale.y, y: vol.position.y },
          yOpen: yOf(b.open),
        };
      }
    });

    // 收盤價光軌（青色）
    const pts = bars.map((b, i) => new THREE.Vector3(xOf(i), yOf(b.close), barW * 0.62));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const tubeSeg = Math.max(64, pts.length * 8);
    chartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubeSeg, 0.011, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x5ff0ff })));
    chartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubeSeg, 0.034, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x38d2e2, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })));

    // MA20（金色，由收盤價計算）
    const maPts = [];
    ma.forEach((v, i) => { if (v != null) maPts.push(new THREE.Vector3(xOf(i), yOf(v), barW * 0.62 + 0.01)); });
    let maLast = null;
    if (maPts.length >= 2) {
      const maCurve = new THREE.CatmullRomCurve3(maPts, false, 'centripetal');
      chartGroup.add(new THREE.Mesh(new THREE.TubeGeometry(maCurve, maPts.length * 6, 0.008, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xe2be68, transparent: true, opacity: 0.9 })));
      maLast = ma[ma.length - 1];
      const mlbl = makeTextSprite(`MA20 ${maLast.toFixed(2)}`, { color: '#e8c878', size: 0.07, mono: true, align: 'left' });
      mlbl.position.set(maPts[maPts.length - 1].x + 0.06, maPts[maPts.length - 1].y + 0.07, maPts[maPts.length - 1].z);
      chartGroup.add(mlbl);
    }

    // 區間最高／最低標註
    const hiL = makeTextSprite(`最高 ${hi.toFixed(2)}`, { color: '#ff8b96', size: 0.07, mono: true });
    hiL.position.set(xOf(hiIdx) + (hiIdx < 3 ? 0.18 : 0), yOf(bars[hiIdx] ? bars[hiIdx].high : hi) + 0.1, 0);
    if (hiIdx < bars.length) chartGroup.add(hiL);
    const loL = makeTextSprite(`最低 ${bars[loIdx].low.toFixed(2)}`, { color: '#6ee7a0', size: 0.07, mono: true });
    loL.position.set(xOf(loIdx), yOf(bars[loIdx].low) - 0.09, 0);
    chartGroup.add(loL);

    // 最新價標籤（不提前洩漏收盤）
    const lastI = bars.length - 1;
    let tagText, tagColor, tagY, tagX;
    if (today) {
      const chg = Number(m.dispChg || 0);
      tagText = `今日收盤 ${today.close.toFixed(2)} 元 ${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
      tagColor = chg > 0 ? '#ff7b86' : chg < 0 ? '#5fe39a' : '#dfe6ee';
      tagY = yOf(today.close); tagX = xOf(lastI);
    } else if (openOnly != null) {
      tagText = `今日開盤 ${openOnly.toFixed(2)} 元`;
      tagColor = '#f1d58e';
      tagY = yOf(openOnly); tagX = xOf(histShown);
    } else {
      tagText = `前收 ${hist[hist.length - 1].close.toFixed(2)} 元`;
      tagColor = '#bfefff';
      tagY = yOf(hist[hist.length - 1].close); tagX = xOf(histShown - 1);
    }
    const tag = makeTextSprite(tagText, { color: tagColor, size: 0.085, mono: false, weight: 700, bg: 'rgba(7,10,16,0.82)', border: 'rgba(120,220,240,0.35)', align: 'right' });
    tag.position.set(tagX - 0.06, tagY + 0.2, barW);
    chartGroup.add(tag);

    // 今日開盤價標記（09:00 / 11:00：日線資料只有開盤價，沒有分時走勢）
    if (openOnly != null) {
      const ob = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({ color: 0xf1d58e }));
      ob.scale.set(barW * 1.5, 0.014, barW * 0.9);
      ob.position.set(xOf(histShown), yOf(openOnly), 0);
      chartGroup.add(ob);
      const halo = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({ color: 0xf1d58e, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(barW * 2.6, 0.06, barW * 1.6);
      halo.position.copy(ob.position);
      chartGroup.add(halo);
    }

    // 日期刻度 + 成交量標示
    const fmtD = (s) => String(s || '').slice(5).replace('-', '/');
    const d0 = makeTextSprite(fmtD(bars[0].time), { color: '#6f8094', size: 0.068, mono: true, align: 'left' });
    d0.position.set(xOf(0) - barW / 2, VOL_Y0 - 0.1, 0.2);
    chartGroup.add(d0);
    const d1 = makeTextSprite(fmtD(String(dayData.date || bars[lastI].time)), { color: '#9fb2c6', size: 0.068, mono: true, align: 'right' });
    d1.position.set(xOf(histShown) + barW / 2, VOL_Y0 - 0.1, 0.2);
    chartGroup.add(d1);
    const vl = makeTextSprite(`成交量（張）最大 ${Math.round(vMax).toLocaleString('en-US')}`, { color: '#a48cff', size: 0.064, align: 'left' });
    vl.position.set(-CHART_W / 2 + 0.02, VOL_Y0 + VOL_H + 0.08, -barW);
    chartGroup.add(vl);

    if (hooks.onChartMeta) {
      hooks.onChartMeta({ first: bars[0].time, last: bars[lastI].time, count: bars.length, todayPending: !today });
    }
    chart = { curve, today: todayParts, xOf, yOf, slots, barW, count: bars.length, burstAt: today ? new THREE.Vector3(xOf(lastI), yOf(today.close), 0) : null };
    setTodayGrow(todayGrow);
  }


  // 今日 K 棒「從開盤價長出來」的動畫進度（只影響呈現，不改變數值）
  let todayGrow = 1;
  function setTodayGrow(g) {
    todayGrow = g;
    if (!chart || !chart.today) return;
    const t = chart.today;
    const e = EASE_OUT(g);
    const lerp = (a, b) => a + (b - a) * e;
    t.body.scale.y = Math.max(0.004, t.bodyFull.sy * e);
    t.body.position.y = lerp(t.yOpen, t.bodyFull.y);
    t.wick.scale.y = Math.max(0.002, t.wickFull.sy * e);
    t.wick.position.y = lerp(t.yOpen, t.wickFull.y);
    t.vol.scale.y = Math.max(0.004, t.volFull.sy * e);
    t.vol.position.y = VOL_Y0 + t.vol.scale.y / 2;
  }

  // ── 3. 報酬相位軌跡 3D（08:30 盤前主視覺，真實資料）──
  const phaseGroup = new THREE.Group();
  phaseGroup.position.set(0, 0.55, 0);
  scene.add(phaseGroup);
  let phaseCurve = null;
  function buildPhase() {
    disposeGroup(phaseGroup);
    phaseCurve = null;
    const m = computeReelStepMetrics(dayData, 0, 0);
    const pts = computePhasePoints(m.histCandles, 30);
    if (pts.length < 3) return;
    const mx = Math.max(0.5, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
    const mz = Math.max(5, ...pts.map((p) => Math.abs(p.z)));
    const S = 0.78;
    const v3 = pts.map((p) => new THREE.Vector3(p.x / mx * S, p.y / mx * S, p.z / mz * S * 0.8));
    phaseCurve = new THREE.CatmullRomCurve3(v3, false, 'centripetal');
    const TS = v3.length * 14, RS = 8;
    const tGeo = new THREE.TubeGeometry(phaseCurve, TS, 0.014, RS, false);
    const cols = new Float32Array(tGeo.attributes.position.count * 3);
    const cA = new THREE.Color(0x6d28d9), cB = new THREE.Color(0x34f5a4), cC = new THREE.Color(0xfff3b0), c = new THREE.Color();
    for (let i = 0; i <= TS; i++) {
      const u = i / TS;
      if (u < 0.7) c.lerpColors(cA, cB, u / 0.7); else c.lerpColors(cB, cC, (u - 0.7) / 0.3);
      for (let j = 0; j <= RS; j++) { const k = (i * (RS + 1) + j) * 3; cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; }
    }
    tGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    phaseGroup.add(new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ vertexColors: true })));
    phaseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(phaseCurve, TS, 0.05, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x34f5a4, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false })));
    const dotGeo = new THREE.SphereGeometry(0.03, 10, 8);
    v3.forEach((v, i) => {
      const last = i === v3.length - 1;
      const d = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: last ? 0xfff3b0 : 0x9ff5d2, transparent: true, opacity: last ? 1 : 0.6 }));
      d.position.copy(v); if (last) d.scale.setScalar(2.2);
      phaseGroup.add(d);
    });
    const lp = pts[pts.length - 1];
    const ll = makeTextSprite(`${String(lp.time).slice(5).replace('-', '/')}　報酬 ${lp.y >= 0 ? '+' : ''}${lp.y.toFixed(2)}%`, { color: '#fff3b0', size: 0.09, weight: 700, bg: 'rgba(4,16,12,0.85)', border: 'rgba(52,245,164,0.5)' });
    ll.position.copy(v3[v3.length - 1]).add(new THREE.Vector3(0, 0.2, 0));
    phaseGroup.add(ll);
    // 座標框與軸標
    const B = S * 1.08;
    phaseGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(B * 2, B * 2, B * 1.6)),
      new THREE.LineBasicMaterial({ color: 0x2c6b58, transparent: true, opacity: 0.55 })));
    const axMat = new THREE.LineBasicMaterial({ color: 0x34f5a4, transparent: true, opacity: 0.35 });
    [[[-B, 0, 0], [B, 0, 0]], [[0, -B, 0], [0, B, 0]], [[0, 0, -B * 0.8], [0, 0, B * 0.8]]].forEach(([a, b]) => {
      phaseGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), axMat));
    });
    const lx = makeTextSprite(`當日報酬 ±${mx.toFixed(1)}%`, { color: '#7fe8c0', size: 0.075, align: 'right' }); lx.position.set(B, -0.08, 0); phaseGroup.add(lx);
    const ly = makeTextSprite('隔日報酬', { color: '#7fe8c0', size: 0.075, align: 'left' }); ly.position.set(0.05, B + 0.04, 0); phaseGroup.add(ly);
    const lz = makeTextSprite('量變化', { color: '#7fe8c0', size: 0.075, align: 'left' }); lz.position.set(0.05, 0, B * 0.8); phaseGroup.add(lz);
  }

  // ── 4. 粒子（純視覺效果）：沿當前主曲線流動／收盤爆發／結算金色上升 ──
  const P_FLOW = 560;
  const P_DUST = 260;
  const P_COUNT = P_FLOW + P_DUST;
  const pPos = new Float32Array(P_COUNT * 3);
  const pCol = new Float32Array(P_COUNT * 3);
  const pSeed = new Float32Array(P_COUNT);
  const pSpeed = new Float32Array(P_COUNT);
  const pRad = new Float32Array(P_COUNT);
  const pDir = new Float32Array(P_COUNT * 3);
  for (let i = 0; i < P_COUNT; i++) {
    pSeed[i] = (i * 0.6180339887) % 1.0;
    pSpeed[i] = 0.045 + ((i * 37) % 100) / 100 * 0.06;
    pRad[i] = 0.015 + (((i * 53) % 100) / 100) * 0.07;
    const th = pSeed[i] * Math.PI * 2 * 7.0, ph = Math.acos(1 - 2 * (((i * 71) % 997) / 997));
    pDir[i * 3] = Math.sin(ph) * Math.cos(th); pDir[i * 3 + 1] = Math.abs(Math.cos(ph)) * 0.8 + 0.2; pDir[i * 3 + 2] = Math.sin(ph) * Math.sin(th);
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.05, map: makeParticleSpriteTexture(), vertexColors: true, transparent: true,
    opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);
  function paintParticles(stepIdx) {
    const th = SCENE3D[stepIdx];
    const a = new THREE.Color(th.wire), b = new THREE.Color(th.key), w = new THREE.Color(0xffffff), c = new THREE.Color();
    for (let i = 0; i < P_COUNT; i++) {
      if (i < P_FLOW) c.copy(i % 9 === 0 ? w : (i % 2 ? a : b));
      else c.copy(a).multiplyScalar(0.4);
      pCol[i * 3] = c.r; pCol[i * 3 + 1] = c.g; pCol[i * 3 + 2] = c.b;
    }
    pGeo.attributes.color.needsUpdate = true;
  }

  let surfaceChecksum = 0;
  let particleChecksum = 0;
  const DECOR_AMP = 0.16; // 固定幅度：裝飾用，不從行情推算（避免盤前洩漏當日漲跌）

  function updateSurface(t, stepIdx) {
    const pos = surfGeo.attributes.position;
    const stepBoost = stepIdx === 3 ? 1.6 : stepIdx === 4 ? 1.2 : 1.0;
    let chk = 0;
    for (let i = 0; i < vCount; i++) {
      const x = baseX[i];
      const z = baseZ[i];
      const dist = Math.sqrt(x * x + z * z);
      const y = (
        Math.sin(x * 1.1 + t * 1.1) * Math.cos(z * 0.95 - t * 0.8) * 0.55 +
        Math.sin(dist * 1.8 - t * 1.5) * 0.34 +
        Math.cos((x - z) * 0.75 + t * 0.6) * 0.22
      ) * DECOR_AMP * stepBoost;
      pos.setY(i, y);
      if ((i & 31) === 0) chk += y * (i + 1);
    }
    pos.needsUpdate = true;
    surfaceChecksum = Math.round(chk * 1000) / 1000;
  }

  const _pt = new THREE.Vector3();
  function updateParticles(t) {
    const pos = pGeo.attributes.position;
    let chk = 0;
    const flowCurve = chart ? chart.curve : null;
    const flowOffset = null;
    const burst = curStep === 3 && chart && chart.burstAt;
    const fountain = false;
    for (let i = 0; i < P_COUNT; i++) {
      let x, y, z;
      if (i < P_FLOW && burst && i % 2 === 0 && stepElapsed < 3.2) {
        // 收盤爆發：從今日 K 棒噴出（視覺效果）
        const k = Math.max(0, stepElapsed - 0.9) * (0.6 + pSpeed[i] * 8);
        const g = k * k * 0.12;
        x = burst.x + pDir[i * 3] * k; y = burst.y + pDir[i * 3 + 1] * k * 0.9 - g; z = burst.z + pDir[i * 3 + 2] * k;
      } else if (i < P_FLOW && fountain) {
        const u = (pSeed[i] + t * pSpeed[i] * 2.2) % 1.0;
        const a = pSeed[i] * Math.PI * 2 * 13 + t * 0.6;
        const r = 0.25 + pRad[i] * 8 * (1 - u * 0.5);
        x = Math.cos(a) * r; z = Math.sin(a) * r - 0.2; y = -0.9 + u * 3.2;
      } else if (i < P_FLOW && flowCurve) {
        const u = (pSeed[i] + t * pSpeed[i]) % 1.0;
        flowCurve.getPointAt(u, _pt);
        if (flowOffset) _pt.applyMatrix4(flowOffset.matrixWorld);
        const a = t * 2.2 + i * 1.7;
        const r = pRad[i];
        x = _pt.x; y = _pt.y + Math.sin(a) * r; z = _pt.z + Math.cos(a) * r;
      } else {
        const a = pSeed[i] * Math.PI * 2 + t * 0.05;
        const r = 2.6 + ((i * 29) % 100) / 100 * 2.2;
        x = Math.cos(a) * r; z = Math.sin(a) * r - 0.8;
        y = -0.6 + ((i * 71) % 100) / 100 * 3.2 + Math.sin(t * 0.4 + i) * 0.06;
      }
      pos.setXYZ(i, x, y, z);
      if ((i & 31) === 0) chk += (x + y + z);
    }
    pos.needsUpdate = true;
    particleChecksum = Math.round(chk * 1000) / 1000;
  }

  // 鏡頭：每幕先以 Bezier 運鏡進場，之後在 cuts 的時間點「硬切」到下一個機位並緩推
  const CAM_PRESETS = [
    { pos: [0.0, 0.95, 4.5], target: [0.0, 0.35, 0.0], moveDur: 1.2, stepDur: 4.4, arcLift: 0.35, arcSide: 0.45,
      cuts: [{ at: 2.1, pos: [2.3, 1.3, 2.9], target: [0.3, 0.4, 0], push: [-0.4, -0.1, -0.3] },
             { at: 3.2, pos: [-2.1, 0.5, 3.0], target: [-0.2, 0.45, 0], push: [0.5, 0.2, 0.3] }] },
    { pos: [-0.3, 0.6, 4.1], target: [0.0, 0.35, 0.0], moveDur: 1.0, stepDur: 4.4, arcLift: 0.25, arcSide: -0.55,
      cuts: [{ at: 1.7, pos: [-1.9, 0.55, 1.4], target: [-0.4, 0.45, 0], push: [1.8, 0.1, 0.3] },
             { at: 3.0, pos: [1.9, 0.7, 2.1], target: [0.85, 0.35, 0], push: [-0.3, 0.05, 0.4] }] },
    { pos: [-1.6, 3.2, 3.3], target: [0.1, 0.1, 0.0], moveDur: 1.2, stepDur: 4.4, arcLift: 0.42, arcSide: 0.65,
      cuts: [{ at: 2.2, pos: [0.3, 4.0, 1.7], target: [0.2, 0.0, 0], push: [0.5, -0.4, 0.3] }] },
    { pos: [2.2, 0.6, 2.7], target: [0.8, 0.3, 0.0], moveDur: 0.6, stepDur: 4.6, arcLift: 0.22, arcSide: 0.35,
      cuts: [{ at: 2.0, pos: [1.55, 0.4, 1.15], target: [1.15, 0.35, 0], push: [0.1, 0.05, -0.2] },
             { at: 3.0, pos: [-0.4, 1.1, 4.3], target: [0.1, 0.3, 0], push: [0.3, 0.1, 0.3] }] },
    { pos: [0.0, 1.6, 5.0], target: [0.0, 0.35, 0.0], moveDur: 1.6, stepDur: 5.2, arcLift: 0.30, arcSide: -0.35, cuts: [] },
  ];

  const camFromPos = camera.position.clone();
  const camFromTgt = controls.target.clone();
  const camCtrlPos = new THREE.Vector3();
  const camCtrlTgt = new THREE.Vector3();
  const camToPos = new THREE.Vector3();
  const camToTgt = new THREE.Vector3();

  let curStep = 0;
  let playing = !reducedMotion;
  let speed = 1;
  let stepElapsed = 0;
  let simTime = 0; // Strictly frozen on pause
  let jumpTransitionActive = false;
  let restMode = false; // 暫停狀態跳段：面板直接顯示完成狀態

  function buildBezier(fromPos, toPos, fromTgt, toTgt, lift, side) {
    camCtrlPos.addVectors(fromPos, toPos).multiplyScalar(0.5);
    camCtrlPos.y += lift;
    camCtrlPos.x += side;
    camCtrlTgt.addVectors(fromTgt, toTgt).multiplyScalar(0.5);
    camCtrlTgt.y += lift * 0.2;
  }

  function applyTheme3D(stepIdx) {
    const th = SCENE3D[stepIdx];
    scene.background.setHex(th.bg);
    scene.fog.color.setHex(th.bg);
    wireMat.color.setHex(th.wire);
    ringMats.forEach((m) => m.color.setHex(th.wire));
    keyLight.color.setHex(th.key);
    goldRim.color.setHex(th.rim);
    violetFill.color.setHex(th.fill);
    chartGroup.visible = true;
    phaseGroup.visible = false; // 報酬相位軌跡停用：真實報酬太雜亂，畫面像亂線
    chartGroup.position.set(0, 0, 0);
    chartGroup.scale.setScalar(stepIdx === 4 ? 0.8 : 1);
    if (stepIdx === 4) chartGroup.position.set(0, -0.2, -0.6);
    paintParticles(stepIdx);
  }

  let lastSettle = 0;
  function notifyHud(settleP) {
    lastSettle = settleP;
    if (hooks.onHudUpdate) {
      hooks.onHudUpdate(computeReelStepMetrics(dayData, curStep, settleP), curStep, settleP);
    }
  }

  function applyStep(idx, instant = false, fromUserJump = false) {
    const prevStep = curStep;
    curStep = Math.max(0, Math.min(4, idx));
    stepElapsed = 0;
    manualHold = false;
    resumeBlendFromManual = false;
    const useInstant = instant || reducedMotion;
    jumpTransitionActive = !useInstant && fromUserJump && !playing;
    restMode = useInstant || !playing;

    todayGrow = (curStep === 3 && playing && !useInstant && prevStep !== 3) ? 0 : 1;
    buildChart(curStep);
    applyTheme3D(curStep);
    if (show && showRoot) {
      showCtx = show.buildScene(showRoot, dayData, curStep, computeReelStepMetrics(dayData, curStep, curStep === 4 ? 1 : 0));
      windowEl = showRoot.querySelector('.sx-window');
      lastShowKey = '';
    }

    camFromPos.copy(camera.position);
    camFromTgt.copy(controls.target);
    const p = CAM_PRESETS[curStep];
    camToPos.set(...p.pos);
    camToTgt.set(...p.target);
    buildBezier(camFromPos, camToPos, camFromTgt, camToTgt, p.arcLift, p.arcSide);

    if (useInstant || !playing) {
      camera.position.copy(camToPos);
      controls.target.copy(camToTgt);
    }
    updateSurface(simTime, curStep);
    phaseGroup.updateMatrixWorld(true);
    updateParticles(simTime);
    notifyHud(curStep === 4 && restMode ? 1.0 : 0.0);
    if (hooks.onStep) hooks.onStep(curStep);
  }

  let lastShowKey = '';
  let windowEl = null;
  function updateShow(force = false) {
    if (!show || !showCtx) return;
    const sp = curStep === 4 ? (restMode ? 1 : lastSettle) : 0;
    const key = `${curStep}:${stepElapsed.toFixed(3)}:${simTime.toFixed(3)}:${sp.toFixed(3)}:${restMode}`;
    if (!force && key === lastShowKey) return;
    lastShowKey = key;
    show.updateScene(showCtx, stepElapsed, sp, simTime, restMode);
  }

  // Initial static frame
  updateSurface(0, 0);
  applyStep(0, reducedMotion, false);

  const onResize = () => {
    const w = containerEl.clientWidth, h = containerEl.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.fov = (w / h) < 0.72 ? 46 : 40;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (showCtx) { showCtx.cvs.forEach((c) => { c.lastP = -1; }); updateShow(true); }
  };
  onResize();
  window.addEventListener('resize', onResize);

  let rafId = 0;
  let lastNow = performance.now();
  let lastHudKey = '';
  let lastCutIdx = -1;

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const rawDt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    const preset = CAM_PRESETS[curStep];
    const shouldAdvance = !reducedMotion && (playing || jumpTransitionActive);

    if (shouldAdvance) {
      const dt = rawDt * speed;
      stepElapsed += dt;
      if (playing) simTime += dt;
      if (!playing && jumpTransitionActive && stepElapsed >= preset.moveDur) {
        jumpTransitionActive = false;
      }
    }

    // 1. 鏡頭：進場 Bezier → 硬切機位（只在播放中）
    if (shouldAdvance && !userDragging && !manualHold) {
      const cuts = playing ? (preset.cuts || []) : [];
      let ci = -1;
      for (let k = 0; k < cuts.length; k++) if (stepElapsed >= cuts[k].at) ci = k;
      if (ci >= 0) {
        const c = cuts[ci];
        const nextAt = ci + 1 < cuts.length ? cuts[ci + 1].at : preset.stepDur;
        const u = EASE_IN_OUT(Math.min(1, (stepElapsed - c.at) / Math.max(0.2, nextAt - c.at)));
        camera.position.set(c.pos[0] + c.push[0] * u, c.pos[1] + c.push[1] * u, c.pos[2] + c.push[2] * u);
        controls.target.set(...c.target);
      } else {
        const moveT = Math.min(1, stepElapsed / preset.moveDur);
        const e = EASE_IN_OUT(moveT);
        const inv = 1 - e;
        camera.position.set(
          inv * inv * camFromPos.x + 2 * inv * e * camCtrlPos.x + e * e * camToPos.x,
          inv * inv * camFromPos.y + 2 * inv * e * camCtrlPos.y + e * e * camToPos.y,
          inv * inv * camFromPos.z + 2 * inv * e * camCtrlPos.z + e * e * camToPos.z
        );
        controls.target.set(
          inv * inv * camFromTgt.x + 2 * inv * e * camCtrlTgt.x + e * e * camToTgt.x,
          inv * inv * camFromTgt.y + 2 * inv * e * camCtrlTgt.y + e * e * camToTgt.y,
          inv * inv * camFromTgt.z + 2 * inv * e * camCtrlTgt.z + e * e * camToTgt.z
        );
        if (moveT >= 1) {
          // 進場完成後緩慢推近
          const drift = Math.min(1, (stepElapsed - preset.moveDur) / 3);
          camera.position.lerp(controls.target, drift * 0.06);
        }
      }
      lastCutIdx = ci;
    }

    // 2. Surface Deformation, Particle Motion & Ring Rotation (STRICTLY frozen when paused)
    if (!reducedMotion && playing) {
      updateSurface(simTime, curStep);
      phaseGroup.rotation.y = simTime * 0.35;
      phaseGroup.rotation.x = Math.sin(simTime * 0.4) * 0.12;
      phaseGroup.updateMatrixWorld(true);
      updateParticles(simTime);
      ringGroup.rotation.y = simTime * 0.25;
      wireMat.opacity = 0.14 + Math.sin(simTime * 1.8) * 0.04;
      if (curStep === 3 && todayGrow < 1) {
        setTodayGrow(Math.min(1, Math.max(0, (stepElapsed - 0.5) / 1.2)));
      }

      const settleP = curStep === 4 ? EASE_OUT(Math.min(1, Math.max(0, stepElapsed - 0.6) / 1.8)) : 0.0;
      const hudKey = `${curStep}:${settleP.toFixed(2)}`;
      if (hudKey !== lastHudKey) {
        lastHudKey = hudKey;
        notifyHud(settleP);
      }
    }
    updateShow();

    // 3. Auto-advance across 5 steps (stops cleanly at 16:30)
    if (playing && !reducedMotion && stepElapsed >= preset.stepDur) {
      if (curStep < 4) {
        applyStep(curStep + 1, false, false);
      } else {
        playing = false;
        jumpTransitionActive = false;
        notifyHud(1.0);
        if (hooks.onPlayState) hooks.onPlayState(false);
      }
    }

    window.__REEL_DEBUG__ = {
      simTime: Number(simTime.toFixed(4)),
      stepElapsed: Number(stepElapsed.toFixed(4)),
      curStep,
      playing,
      speed,
      restMode,
      surfaceChecksum,
      particleChecksum,
      todayGrow: Number(todayGrow.toFixed(3)),
      chartBars: chart ? chart.count : 0,
      cameraPos: [
        Number(camera.position.x.toFixed(3)),
        Number(camera.position.y.toFixed(3)),
        Number(camera.position.z.toFixed(3)),
      ],
    };

    controls.update();
    renderClipped();
  }

  // 只把 3D 畫在當前幕的「3D 視窗」框內（照參考片：3D 物件待在自己的格子裡）
  const _clear = new THREE.Color();
  function renderClipped() {
    const cw = containerEl.clientWidth, ch = containerEl.clientHeight;
    renderer.setScissorTest(false);
    _clear.copy(scene.background);
    renderer.setClearColor(_clear, 1);
    renderer.clear();
    if (show && showRoot) {
      if (!windowEl) return;
      const cr = containerEl.getBoundingClientRect();
      const wr = windowEl.getBoundingClientRect();
      const sx = cr.width ? cw / cr.width : 1;
      const x = (wr.left - cr.left) * sx, y = (wr.top - cr.top) * sx;
      const w = wr.width * sx, h = wr.height * sx;
      if (w < 4 || h < 4) return;
      const yGl = ch - y - h;
      renderer.setViewport(x, yGl, w, h);
      renderer.setScissor(x, yGl, w, h);
      renderer.setScissorTest(true);
      const asp = w / h;
      if (Math.abs(camera.aspect - asp) > 1e-3 || camera.fov !== 40) { camera.aspect = asp; camera.fov = 40; camera.updateProjectionMatrix(); }
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, cw, ch);
    } else {
      renderer.render(scene, camera);
    }
  }

  rafId = requestAnimationFrame(tick);
  if (hooks.onReady) hooks.onReady();

  return {
    jump: (i, instant = false) => applyStep(i, instant, true),
    next: () => applyStep(Math.min(4, curStep + 1), false, true),
    prev: () => applyStep(Math.max(0, curStep - 1), false, true),
    getStep: () => curStep,
    setReducedMotion: (v) => {
      reducedMotion = !!v;
      if (reducedMotion) {
        playing = false;
        jumpTransitionActive = false;
        restMode = true;
        setTodayGrow(1);
        updateShow(true);
      }
    },
    setPlaying: (v) => {
      const wantPlay = !!v;
      if (wantPlay === playing) return;
      playing = wantPlay;
      if (playing) {
        jumpTransitionActive = false;
        if ((curStep === 4 && stepElapsed >= CAM_PRESETS[4].stepDur - 0.1) || restMode) {
          applyStep(curStep === 4 && stepElapsed >= CAM_PRESETS[4].stepDur - 0.1 ? 0 : curStep, false, false);
        } else {
          if (resumeBlendFromManual || manualHold) {
            manualHold = false;
            resumeBlendFromManual = false;
          }
          lastNow = performance.now();
        }
      } else {
        jumpTransitionActive = false;
      }
      if (hooks.onPlayState) hooks.onPlayState(playing);
    },
    isPlaying: () => playing,
    setSpeed: (s) => { speed = s; },
    updateData: (newDayData) => {
      dayData = newDayData;
      lastHudKey = '';
      updateSurface(simTime, curStep);
      applyStep(reducedMotion ? curStep : 0, reducedMotion, false);
    },
    destroy: () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeGroup(chartGroup);
      disposeGroup(phaseGroup);
      controls.dispose();
      renderer.dispose();
    },
  };
}
