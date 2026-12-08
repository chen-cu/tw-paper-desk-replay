/**
 * Late-Night Trading Desk Diorama (Three.js ES Module)
 * Cinematic camera choreography, PBR walnut/glass/shadow depth,
 * delta-time playback engine, and real-data event synchronization.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

// Smooth Ease-In-Out (quintic smootherstep) for natural camera starts & stops
const EASE_IN_OUT = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
// Fast-out gentle-settle for numeric counters & chart drawing
const EASE_OUT = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);

/**
 * Generates matched procedural Walnut PBR textures (albedo + bump + roughness)
 * so grazing lamp & screen light reveals subtle wood grain and satin sheen.
 */
function makeWoodTextures() {
  const size = 512;
  const colC = document.createElement('canvas');
  colC.width = colC.height = size;
  const colCtx = colC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = bumpC.height = size;
  const bumpCtx = bumpC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = roughC.height = size;
  const roughCtx = roughC.getContext('2d');

  colCtx.fillStyle = '#271e18';
  colCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = '#9c9c9c';
  roughCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const wave = Math.sin(y * 0.038) * 7 + Math.sin(y * 0.11) * 2.5 + Math.cos(y * 0.017) * 4;
    const grain = Math.sin((y + wave) * 0.21) * 0.5 + 0.5;
    const fine = Math.sin(y * 0.85) * 0.5 + 0.5;
    const shade = Math.floor(26 + grain * 20 + fine * 4);

    colCtx.fillStyle = `rgb(${shade + 16}, ${shade + 6}, ${shade - 1})`;
    colCtx.fillRect(0, y, size, 1);

    const bVal = Math.floor(110 + grain * 36 + fine * 10);
    bumpCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bumpCtx.fillRect(0, y, size, 1);

    // Darker grain bands slightly more matte, lighter bands slightly satin
    const rVal = Math.floor(138 + (1 - grain) * 42);
    roughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    roughCtx.fillRect(0, y, size, 1);
  }

  // Subtle walnut pores & micro-scratches
  for (let i = 0; i < 650; i++) {
    const x = (i * 73 + (i % 13) * 19) % size;
    const y = (i * 139 + (i % 7) * 11) % size;
    const len = 14 + (i % 42);
    colCtx.fillStyle = 'rgba(10,6,4,0.16)';
    colCtx.fillRect(x, y, len, 1);
    bumpCtx.fillStyle = 'rgba(40,40,40,0.32)';
    bumpCtx.fillRect(x, y, len, 1);
    roughCtx.fillStyle = 'rgba(215,215,215,0.28)';
    roughCtx.fillRect(x, y, len, 1);
  }

  const map = new THREE.CanvasTexture(colC);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpC);
  const roughnessMap = new THREE.CanvasTexture(roughC);
  [map, bumpMap, roughnessMap].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.3, 1.0);
  });
  return { map, bumpMap, roughnessMap };
}

function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function makeStudioBackdropTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(256, 210, 30, 256, 260, 340);
  g.addColorStop(0.0, '#181c22');
  g.addColorStop(0.55, '#101216');
  g.addColorStop(1.0, '#0a0b0d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSteamTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
  g.addColorStop(0.0, 'rgba(225,220,210,0.34)');
  g.addColorStop(0.5, 'rgba(210,208,205,0.12)');
  g.addColorStop(1.0, 'rgba(200,200,200,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function drawLeftScreen(ctx, W, H, data, progress = 1.0, highlightAlpha = 0.0, showSignal = false) {
  ctx.fillStyle = '#131518';
  ctx.fillRect(0, 0, W, H);

  // Subtle chart grid
  ctx.strokeStyle = 'rgba(255,255,255,0.048)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) {
    const y = 76 + ((H - 120) * i) / 5;
    ctx.beginPath(); ctx.moveTo(28, y); ctx.lineTo(W - 28, y); ctx.stroke();
  }

  const st = data.left_screen || {};
  const ev = data.events || {};
  const candles = st.candles || [];
  const exactPos = Math.max(1, candles.length * progress);
  const visibleCount = Math.min(candles.length, Math.max(1, Math.ceil(exactPos)));
  const slice = candles.slice(0, visibleCount);

  // Header
  ctx.fillStyle = '#ECECED';
  ctx.font = '700 25px "Noto Sans TC", sans-serif';
  ctx.fillText(`${st.code || '0050'} ${st.name || ''}`, 28, 42);

  const last = slice[slice.length - 1] || {};
  const chg = Number(st.change_pct || 0);
  const pxVal = last.close != null ? Number(last.close) : (st.price != null ? Number(st.price) : null);
  const pxTxt = pxVal != null ? pxVal.toFixed(2) : '—';
  const chgTxt = `${chg > 0 ? '+' : ''}${chg.toFixed(2)}%`;

  ctx.fillStyle = chg > 0 ? '#D9534F' : chg < 0 ? '#3FA37A' : '#A0A4AB';
  ctx.font = '700 23px "JetBrains Mono", monospace';
  ctx.fillText(`${pxTxt}  ${chgTxt}`, 262, 42);

  ctx.fillStyle = '#7C8088';
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText(data.date || '', W - 126, 40);

  if (candles.length >= 2) {
    let lo = Infinity, hi = -Infinity;
    for (const b of candles) {
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    const pad = (hi - lo) * 0.13 || 1;
    lo -= pad; hi += pad;

    const plotX = 32, plotY = 74, plotW = W - 114, plotH = H - 122;
    const stepX = plotW / Math.max(1, candles.length);
    const barW = Math.max(3, Math.min(11, stepX * 0.62));
    const yOf = (v) => plotY + plotH * (1 - (v - lo) / (hi - lo));

    // Price scale labels
    ctx.fillStyle = '#7C8088';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    for (let i = 0; i <= 4; i++) {
      const val = hi - ((hi - lo) * i) / 4;
      ctx.fillText(val.toFixed(2), W - 74, plotY + (plotH * i) / 4 + 5);
    }

    // MA20 dashed reference line
    if (st.ma20 != null) {
      const my = yOf(Number(st.ma20));
      ctx.strokeStyle = showSignal ? 'rgba(201,169,98,0.88)' : 'rgba(201,169,98,0.55)';
      ctx.lineWidth = showSignal ? 1.8 : 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(plotX, my); ctx.lineTo(plotX + plotW, my); ctx.stroke();
      ctx.setLineDash([]);

      // MA20 subtle label
      ctx.fillStyle = 'rgba(201,169,98,0.82)';
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillText(`MA20 ${Number(st.ma20).toFixed(2)}`, plotX + 4, Math.max(plotY + 14, my - 6));
    }

    // Draw candles chronologically
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      const cx = plotX + i * stepX + stepX * 0.5;
      const isUp = b.close >= b.open;
      const col = isUp ? '#D9534F' : '#3FA37A';
      const isNewest = i === slice.length - 1;

      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = isNewest ? 2.0 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(b.high));
      ctx.lineTo(cx, yOf(b.low));
      ctx.stroke();

      const yTop = yOf(Math.max(b.open, b.close));
      const yBot = yOf(Math.min(b.open, b.close));
      ctx.fillRect(cx - barW / 2, yTop, barW, Math.max(2, yBot - yTop));

      // Subtle live-bar visual emphasis on the latest candle
      if (isNewest && highlightAlpha > 0.02) {
        ctx.save();
        ctx.strokeStyle = isUp ? `rgba(217,83,79,${0.55 * highlightAlpha})` : `rgba(63,163,122,${0.55 * highlightAlpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, yOf(b.close), 10 + (1 - highlightAlpha) * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Current price tag on right scale
    if (pxVal != null) {
      const py = Math.max(plotY + 10, Math.min(plotY + plotH - 10, yOf(pxVal)));
      ctx.fillStyle = chg >= 0 ? 'rgba(217,83,79,0.22)' : 'rgba(63,163,122,0.22)';
      ctx.fillRect(W - 78, py - 10, 68, 20);
      ctx.fillStyle = chg >= 0 ? '#E87370' : '#57C496';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(pxVal.toFixed(2), W - 74, py + 5);
    }
  }

  // Bottom real-event / signal strip (100% factual from snapshot)
  if (showSignal && ev.key_signal) {
    ctx.fillStyle = 'rgba(201,169,98,0.12)';
    ctx.fillRect(28, H - 38, W - 56, 24);
    ctx.fillStyle = '#C9A962';
    ctx.font = '600 13px "Noto Sans TC", sans-serif';
    ctx.fillText(`盤中訊號：${ev.key_signal}`, 38, H - 21);
  }
}

function drawRightScreen(ctx, W, H, data, progress = 1.0, badgeHighlight = 0.0) {
  ctx.fillStyle = '#131518';
  ctx.fillRect(0, 0, W, H);

  const eq = data.equity || {};
  const ev = data.events || {};
  const initCap = Number(eq.initial_capital || 5000);
  const curEq = Number(eq.total_equity || initCap);
  const dispEq = Math.round(initCap + (curEq - initCap) * progress);
  const retPct = Number(eq.total_return_pct || 0) * progress;
  const vs0050 = eq.vs_0050_pct != null ? Number(eq.vs_0050_pct) : null;

  ctx.fillStyle = '#7C8088';
  ctx.font = '500 17px "Noto Sans TC", sans-serif';
  ctx.fillText('帳戶淨值', 32, 40);

  // Real trading status pill top-right (never fabricated)
  const badgeTxt = ev.status_badge || (eq.position_text || '空手觀望');
  ctx.font = '600 13px "Noto Sans TC", sans-serif';
  const tw = ctx.measureText(badgeTxt).width;
  const bx = W - tw - 54;
  ctx.fillStyle = badgeHighlight > 0.05
    ? `rgba(201,169,98,${0.14 + 0.16 * badgeHighlight})`
    : 'rgba(255,255,255,0.06)';
  ctx.fillRect(bx, 20, tw + 24, 26);
  ctx.strokeStyle = badgeHighlight > 0.05
    ? `rgba(201,169,98,${0.45 + 0.35 * badgeHighlight})`
    : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, 20, tw + 24, 26);
  ctx.fillStyle = badgeHighlight > 0.05 ? '#E2C98A' : '#B4B7BC';
  ctx.fillText(badgeTxt, bx + 12, 38);

  ctx.fillStyle = '#C9A962';
  ctx.font = '700 44px "JetBrains Mono", monospace';
  ctx.fillText(`NT$ ${dispEq.toLocaleString('en-US')}`, 32, 94);

  ctx.fillStyle = retPct >= 0 ? '#D9534F' : '#3FA37A';
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(`${retPct >= 0 ? '+' : ''}${retPct.toFixed(2)}%`, 32, 128);

  if (vs0050 !== null) {
    ctx.fillStyle = '#B4B7BC';
    ctx.font = '500 17px "Noto Sans TC", sans-serif';
    ctx.fillText(`對照 0050：${vs0050 >= 0 ? '+' : ''}${vs0050.toFixed(2)}%`, 155, 128);
  }

  // Dual line chart (Paper vs 0050) with smooth fractional drawing
  const series = data.equity_series || [];
  if (series.length >= 2) {
    const plotX = 48, plotY = 158, plotW = W - 82, plotH = H - 208;
    const vals = [0];
    for (const p of series) {
      vals.push(Number(p.paper_ret || 0));
      if (p.bench_ret != null) vals.push(Number(p.bench_ret));
    }
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const span = Math.max(hi - lo, 2);
    lo -= span * 0.14; hi += span * 0.14;
    const xOf = (idx) => plotX + (plotW * idx) / (series.length - 1);
    const yOf = (v) => plotY + plotH * (1 - (v - lo) / (hi - lo));

    // Zero baseline
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    const zy = yOf(0);
    ctx.beginPath(); ctx.moveTo(plotX, zy); ctx.lineTo(plotX + plotW, zy); ctx.stroke();

    // 0050 benchmark dashed
    ctx.strokeStyle = '#7C8088';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    let startedB = false;
    series.forEach((p, i) => {
      if (p.bench_ret == null) return;
      const x = xOf(i), y = yOf(Number(p.bench_ret));
      if (!startedB) { ctx.moveTo(x, y); startedB = true; } else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Paper gold line with continuous fractional tip interpolation
    const maxSeg = (series.length - 1) * Math.max(0, Math.min(1, progress));
    const whole = Math.floor(maxSeg);
    const frac = maxSeg - whole;

    ctx.strokeStyle = '#C9A962';
    ctx.lineWidth = 3;
    ctx.beginPath();
    let tipX = xOf(0), tipY = yOf(Number(series[0].paper_ret || 0));
    ctx.moveTo(tipX, tipY);
    for (let i = 1; i <= whole && i < series.length; i++) {
      tipX = xOf(i);
      tipY = yOf(Number(series[i].paper_ret || 0));
      ctx.lineTo(tipX, tipY);
    }
    if (whole < series.length - 1 && frac > 0.001) {
      const nextX = xOf(whole + 1);
      const nextY = yOf(Number(series[whole + 1].paper_ret || 0));
      tipX = tipX + (nextX - tipX) * frac;
      tipY = tipY + (nextY - tipY) * frac;
      ctx.lineTo(tipX, tipY);
    }
    ctx.stroke();

    // Soft lead dot
    ctx.fillStyle = 'rgba(201,169,98,0.28)';
    ctx.beginPath(); ctx.arc(tipX, tipY, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#C9A962';
    ctx.beginPath(); ctx.arc(tipX, tipY, 4.5, 0, Math.PI * 2); ctx.fill();
  }

  // Footer info
  ctx.fillStyle = '#8B8F96';
  ctx.font = '500 14px "Noto Sans TC", sans-serif';
  const footExtra = ev.order_summary ? `   ｜   ${ev.order_summary}` : '';
  ctx.fillText(`現金 NT$ ${Number(eq.available_cash || 0).toLocaleString('en-US')}   ｜   ${eq.position_text || '空手'}${footExtra}`, 32, H - 22);
}

function drawNotebookTexture(data) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfc9bc';
  ctx.fillRect(0, 0, 512, 384);

  // Center crease
  const g = ctx.createLinearGradient(246, 0, 266, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(246, 0, 20, 384);

  // Ruled lines
  ctx.strokeStyle = 'rgba(30,35,45,0.16)';
  ctx.lineWidth = 1;
  for (let y = 52; y < 360; y += 26) {
    ctx.beginPath(); ctx.moveTo(22, y); ctx.lineTo(238, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(274, y); ctx.lineTo(490, y); ctx.stroke();
  }

  ctx.fillStyle = '#14161a';
  ctx.font = '700 18px "Noto Sans TC", sans-serif';
  ctx.fillText(`交易日誌 ${data.date || ''}`, 24, 38);
  ctx.fillText('今日劇本', 278, 38);

  const notes = data.notebook_lines || ['① 跌破支撐：維持空手', '② 量縮止穩：盤後篩選', '③ 跳空遠離：不追價'];
  ctx.font = '600 15px "Noto Sans TC", sans-serif';
  ctx.fillStyle = '#1e2127';
  (data.notebook_left || ['盤前確認美股與夜盤', '檢查掛單與停損位', '嚴守零股手續費紀律']).forEach((line, idx) => {
    ctx.fillText(line.slice(0, 16), 24, 72 + idx * 34);
  });
  notes.slice(0, 4).forEach((line, idx) => {
    ctx.fillText(line.slice(0, 16), 278, 72 + idx * 42);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function initDeskReplay(containerEl, dayData, hooks = {}) {
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = window.innerWidth <= 768;

  // Scene & Renderer
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0f12);
  scene.fog = new THREE.FogExp2(0x0d0f12, 0.065);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.setSize(containerEl.clientWidth, containerEl.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  // Neutral architectural studio environment reflection
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.30;
  RectAreaLightUniformsLib.init();

  // Subtle architectural studio backdrop plane (prevents flat dead-black void)
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.MeshBasicMaterial({ map: makeStudioBackdropTexture(), depthWrite: false })
  );
  backdrop.position.set(0, 2.2, -4.6);
  scene.add(backdrop);

  // Camera & Controls
  const camera = new THREE.PerspectiveCamera(34, containerEl.clientWidth / containerEl.clientHeight, 0.1, 40);
  camera.position.set(2.95, 2.55, 3.45);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 1.15;
  controls.maxDistance = 6.2;
  controls.minPolarAngle = 0.28;
  controls.maxPolarAngle = Math.PI * 0.46; // Cannot look under the desk
  controls.minAzimuthAngle = -Math.PI * 0.48;
  controls.maxAzimuthAngle = Math.PI * 0.48;
  controls.target.set(0, 0.85, 0);

  let userDragging = false;
  let manualHold = false;
  controls.addEventListener('start', () => {
    userDragging = true;
    manualHold = true;
  });
  controls.addEventListener('end', () => {
    userDragging = false;
  });

  // Soft contact shadows helper (AO grounding for every prop)
  const contactTex = makeContactShadowTexture();
  const addContactShadow = (w, d, x, y, z, opacity = 0.65, rotY = 0) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, opacity, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rotY;
    m.position.set(x, y, z);
    scene.add(m);
  };

  // 1. Softly reflective architectural stage floor with radial edge fade + plinth slab
  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = 512; stageCanvas.height = 512;
  const stCtx = stageCanvas.getContext('2d');
  const stGrad = stCtx.createRadialGradient(256, 256, 56, 256, 256, 252);
  stGrad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  stGrad.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  stGrad.addColorStop(0.82, 'rgba(255,255,255,0.22)');
  stGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  stCtx.fillStyle = stGrad;
  stCtx.fillRect(0, 0, 512, 512);
  const stageAlphaTex = new THREE.CanvasTexture(stageCanvas);

  const stageFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(6.6, 6.6),
    new THREE.MeshStandardMaterial({
      color: 0x22252b,
      roughness: 0.34,
      metalness: 0.24,
      transparent: true,
      alphaMap: stageAlphaTex,
      depthWrite: true,
    })
  );
  stageFloor.rotation.x = -Math.PI / 2;
  stageFloor.position.set(0, -0.002, 0.05);
  stageFloor.receiveShadow = true;
  scene.add(stageFloor);

  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.48, metalness: 0.16 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.055, 2.05), plinthMat);
  plinth.position.set(0, -0.028, 0.02);
  plinth.receiveShadow = true;
  scene.add(plinth);

  const rimMat = new THREE.MeshStandardMaterial({ color: 0x363b44, roughness: 0.36, metalness: 0.48 });
  const rim = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.01, 2.08), rimMat);
  rim.position.set(0, -0.003, 0.02);
  scene.add(rim);

  // 2. Dark Walnut Desk with matched PBR albedo + bump + roughness maps
  const woodMaps = makeWoodTextures();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodMaps.map,
    bumpMap: woodMaps.bumpMap,
    bumpScale: 0.006,
    roughnessMap: woodMaps.roughnessMap,
    roughness: 0.68,
    metalness: 0.06,
  });
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.06, 1.25), woodMat);
  deskTop.position.set(0, 0.72, 0);
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  scene.add(deskTop);

  const legMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.45, metalness: 0.68 });
  [[-1.08, -0.5], [1.08, -0.5], [-1.08, 0.5], [1.08, 0.5]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.7, 0.055), legMat);
    leg.position.set(lx, 0.35, lz);
    leg.castShadow = true;
    scene.add(leg);
    addContactShadow(0.28, 0.28, lx, 0.003, lz, 0.74);
  });

  // Desk mat (charcoal felt) + contact shadow
  const matMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 0.008, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.92, metalness: 0.02 })
  );
  matMesh.position.set(0.0, 0.754, 0.18);
  matMesh.receiveShadow = true;
  scene.add(matMesh);
  addContactShadow(1.56, 0.64, 0.0, 0.751, 0.18, 0.42);

  // 3. Dual Monitors (Left: K-line, Right: Equity vs 0050) with anti-glare glass clearcoat
  const leftCanvas = document.createElement('canvas'); leftCanvas.width = 640; leftCanvas.height = 400;
  const leftCtx = leftCanvas.getContext('2d');
  const leftTex = new THREE.CanvasTexture(leftCanvas); leftTex.colorSpace = THREE.SRGBColorSpace;

  const rightCanvas = document.createElement('canvas'); rightCanvas.width = 640; rightCanvas.height = 400;
  const rightCtx = rightCanvas.getContext('2d');
  const rightTex = new THREE.CanvasTexture(rightCanvas); rightTex.colorSpace = THREE.SRGBColorSpace;

  const screenMats = [];
  const screenSpills = [];

  function buildMonitor(tex, x, z, rotY) {
    const grp = new THREE.Group();
    grp.position.set(x, 0.75, z);
    grp.rotation.y = rotY;

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.40, metalness: 0.58 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.015, 0.18), frameMat);
    base.position.set(0, 0.008, 0);
    base.castShadow = true; base.receiveShadow = true;
    grp.add(base);

    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.035), frameMat);
    neck.position.set(0, 0.13, -0.04);
    neck.castShadow = true;
    grp.add(neck);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.52, 0.026), frameMat);
    bezel.position.set(0, 0.42, 0);
    bezel.castShadow = true;
    grp.add(bezel);

    // Physical semi-matte glass coating over emissive chart canvas
    const scrMat = new THREE.MeshPhysicalMaterial({
      map: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: tex,
      emissiveIntensity: 0.72,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.30,
      clearcoatRoughness: 0.24,
      reflectivity: 0.42,
    });
    screenMats.push(scrMat);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.80, 0.48), scrMat);
    screen.position.set(0, 0.42, 0.014);
    grp.add(screen);

    // Subtle cool screen spill light onto desk surface
    const spill = new THREE.RectAreaLight(0x9fb8d8, 0.58, 0.78, 0.46);
    spill.position.set(0, 0.42, 0.03);
    spill.rotation.y = Math.PI;
    grp.add(spill);
    screenSpills.push(spill);

    scene.add(grp);
    addContactShadow(0.38, 0.26, x, 0.751, z, 0.58, rotY);
    return grp;
  }

  buildMonitor(leftTex, -0.45, -0.22, 0.16);
  buildMonitor(rightTex, 0.45, -0.22, -0.16);

  // 4. Architect Desk Lamp (Thin-shell lathe shade, warm interior, beveled rim, grounded shadow)
  const lampGrp = new THREE.Group();
  lampGrp.position.set(-1.14, 0.75, 0.16);
  const metalDark = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.36, metalness: 0.84 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a962, roughness: 0.34, metalness: 0.80 });

  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.022, 32), metalDark);
  lampBase.position.y = 0.011; lampBase.castShadow = true; lampBase.receiveShadow = true;
  lampGrp.add(lampBase);
  addContactShadow(0.32, 0.32, -1.14, 0.751, 0.16, 0.62);

  const arm1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.40, 14), metalDark);
  arm1.position.set(0.03, 0.20, 0.01); arm1.rotation.z = -0.18; arm1.castShadow = true;
  lampGrp.add(arm1);

  const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 16), brassMat);
  elbowJoint.position.set(0.068, 0.39, 0.02);
  lampGrp.add(elbowJoint);

  const arm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.34, 14), metalDark);
  arm2.position.set(0.21, 0.47, 0.05); arm2.rotation.z = -1.06; arm2.castShadow = true;
  lampGrp.add(arm2);

  // Thin-shell architect bell shade with rolled beveled lip + warm cream inner reflector
  const shadeHead = new THREE.Group();
  shadeHead.position.set(0.36, 0.50, 0.08);
  shadeHead.rotation.z = -0.42;
  shadeHead.rotation.x = 0.10;

  const outerPts = [
    new THREE.Vector2(0.004, 0.082),
    new THREE.Vector2(0.026, 0.080),
    new THREE.Vector2(0.032, 0.064),
    new THREE.Vector2(0.048, 0.042),
    new THREE.Vector2(0.084, -0.018),
    new THREE.Vector2(0.112, -0.062),
    new THREE.Vector2(0.116, -0.068),
    new THREE.Vector2(0.111, -0.072),
    new THREE.Vector2(0.106, -0.066),
  ];
  const outerShade = new THREE.Mesh(new THREE.LatheGeometry(outerPts, 36), metalDark);
  outerShade.castShadow = true;
  shadeHead.add(outerShade);

  const innerPts = [
    new THREE.Vector2(0.102, -0.064),
    new THREE.Vector2(0.077, -0.018),
    new THREE.Vector2(0.042, 0.038),
    new THREE.Vector2(0.022, 0.062),
    new THREE.Vector2(0.004, 0.066),
  ];
  const innerShadeMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead4,
    emissive: 0xffd28a,
    emissiveIntensity: 0.45,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.BackSide,
  });
  const innerShade = new THREE.Mesh(new THREE.LatheGeometry(innerPts, 36), innerShadeMat);
  shadeHead.add(innerShade);

  const neckCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.026, 20), brassMat);
  neckCollar.position.y = 0.084;
  shadeHead.add(neckCollar);

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xfff0d4, emissive: 0xffd79a, emissiveIntensity: 1.8, roughness: 0.2 })
  );
  bulb.position.y = 0.018;
  shadeHead.add(bulb);
  lampGrp.add(shadeHead);
  scene.add(lampGrp);

  const spot = new THREE.SpotLight(0xffe0b2, 4.8, 6.2, Math.PI * 0.40, 0.68, 1.35);
  spot.position.set(-0.76, 1.24, 0.24);
  spot.target.position.set(-0.08, 0.75, 0.22);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.radius = 4;
  spot.shadow.bias = -0.0005;
  scene.add(spot);
  scene.add(spot.target);

  // Soft studio fill + subtle cool-slate rim light for silhouette separation
  const hemi = new THREE.HemisphereLight(0xd2dce8, 0x16181c, 0.28);
  scene.add(hemi);

  const rimLight = new THREE.DirectionalLight(0x8fa8c8, 0.58);
  rimLight.position.set(2.8, 2.5, -2.6);
  scene.add(rimLight);

  // 5. Open Notebook + Flip Leaf + Brass Pen + Contact Shadow
  const nbGrp = new THREE.Group();
  nbGrp.position.set(-0.22, 0.764, 0.26);
  nbGrp.rotation.y = 0.08;
  const coverMat = new THREE.MeshStandardMaterial({ color: 0x25272b, roughness: 0.85, metalness: 0.05 });
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.012, 0.30), coverMat);
  cover.castShadow = true; cover.receiveShadow = true;
  nbGrp.add(cover);

  const paperTex = drawNotebookTexture(dayData);
  const paperMat = new THREE.MeshStandardMaterial({ map: paperTex, roughness: 0.88, metalness: 0.0 });
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.012, 0.285), paperMat);
  pages.position.y = 0.008; pages.receiveShadow = true;
  nbGrp.add(pages);

  const flipPivot = new THREE.Group();
  flipPivot.position.set(0, 0.015, 0);
  const flipSheet = new THREE.Mesh(
    new THREE.PlaneGeometry(0.195, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.9, side: THREE.DoubleSide })
  );
  flipSheet.rotation.x = -Math.PI / 2;
  flipSheet.position.x = 0.098;
  flipPivot.add(flipSheet);
  nbGrp.add(flipPivot);

  const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.005, 0.22, 10), brassMat);
  pen.rotation.z = Math.PI / 2; pen.rotation.y = 0.25;
  pen.position.set(0.27, 0.008, 0.02); pen.castShadow = true;
  nbGrp.add(pen);
  scene.add(nbGrp);
  addContactShadow(0.50, 0.36, -0.22, 0.759, 0.26, 0.45, 0.08);

  // 6. White Ceramic Coffee Mug + Coaster + Grounded Shadow + Delicate Steam Wisps
  const mugGrp = new THREE.Group();
  mugGrp.position.set(0.68, 0.755, 0.26);
  const coaster = new THREE.Mesh(
    new THREE.CylinderGeometry(0.078, 0.08, 0.008, 24),
    new THREE.MeshStandardMaterial({ color: 0x26282b, roughness: 0.88 })
  );
  coaster.position.y = 0.004; coaster.receiveShadow = true;
  mugGrp.add(coaster);
  addContactShadow(0.21, 0.21, 0.68, 0.759, 0.26, 0.55);

  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xebe9e3, roughness: 0.24, metalness: 0.04 });
  const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.047, 0.115, 24), ceramicMat);
  mugBody.position.y = 0.065; mugBody.castShadow = true; mugBody.receiveShadow = true;
  mugGrp.add(mugBody);

  const coffee = new THREE.Mesh(
    new THREE.CircleGeometry(0.046, 20),
    new THREE.MeshStandardMaterial({ color: 0x24140c, roughness: 0.15, metalness: 0.1 })
  );
  coffee.rotation.x = -Math.PI / 2; coffee.position.y = 0.116;
  mugGrp.add(coffee);

  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.007, 10, 20, Math.PI), ceramicMat);
  handle.position.set(0.052, 0.068, 0); handle.rotation.z = -Math.PI / 2;
  mugGrp.add(handle);

  // Restrained warm coffee steam (3 ultra-soft wisps, hidden under reduced-motion)
  const steamTex = makeSteamTexture();
  const steamWisps = [];
  if (!reducedMotion) {
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: steamTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const wisp = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.13), mat);
      wisp.position.set(0, 0.16, 0);
      mugGrp.add(wisp);
      steamWisps.push({ mesh: wisp, mat, phase: i / 3 });
    }
  }
  scene.add(mugGrp);

  // Minimalist Keyboard + Contact Shadow
  const kb = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.016, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.52, metalness: 0.38 })
  );
  kb.position.set(0.18, 0.764, 0.14); kb.castShadow = true; kb.receiveShadow = true;
  scene.add(kb);
  addContactShadow(0.52, 0.21, 0.18, 0.759, 0.14, 0.45);

  // Initial screen render
  drawLeftScreen(leftCtx, 640, 400, dayData, 1.0, 0.0, false); leftTex.needsUpdate = true;
  drawRightScreen(rightCtx, 640, 400, dayData, 1.0, 0.0); rightTex.needsUpdate = true;

  // 5-Step Cinematic Camera Choreography (varied durations, dwell times, and curved arc offsets)
  const CAM_PRESETS = [
    // 0: 08:30 盤前 — graceful crane-in establishing shot
    { pos: [1.95, 2.02, 2.35], target: [-0.20, 0.84, 0.16], lamp: 4.8, scrEm: 0.72, spill: 0.56, moveDelay: 0.0, moveDur: 2.8, stepDur: 4.6, arcLift: 0.22, arcSide: 0.12 },
    // 1: 09:00 開盤 — sweeping push-in to left K-line monitor
    { pos: [-0.20, 1.23, 0.84], target: [-0.45, 1.16, -0.22], lamp: 4.8, scrEm: 0.75, spill: 0.60, moveDelay: 0.0, moveDur: 2.3, stepDur: 4.6, arcLift: 0.12, arcSide: -0.18 },
    // 2: 11:00 盤中 — smooth dolly-back framing both monitors with clean left/right margin
    { pos: [0.0, 1.32, 2.52], target: [0.0, 1.12, -0.18], lamp: 4.6, scrEm: 0.78, spill: 0.65, moveDelay: 0.0, moveDur: 2.5, stepDur: 4.4, arcLift: 0.16, arcSide: 0.06 },
    // 3: 13:30 收盤 — calm crane-out to full miniature diorama overview
    { pos: [2.52, 2.12, 2.92], target: [0.0, 0.86, 0.02], lamp: 3.4, scrEm: 0.84, spill: 0.80, moveDelay: 0.0, moveDur: 2.7, stepDur: 4.4, arcLift: 0.20, arcSide: 0.14 },
    // 4: 16:30 結算 — hold overview 1.1s while lamp dims, then intimate push-in to equity monitor
    { pos: [0.24, 1.24, 1.02], target: [0.45, 1.15, -0.22], lamp: 1.9, scrEm: 0.98, spill: 1.12, moveDelay: 1.1, moveDur: 2.5, stepDur: 5.2, arcLift: 0.14, arcSide: 0.16 },
  ];

  // Pre-allocated scratch vectors (zero per-frame GC allocations)
  const camFromPos = camera.position.clone();
  const camFromTgt = controls.target.clone();
  const camCtrlPos = new THREE.Vector3();
  const camToPos = new THREE.Vector3();
  const camToTgt = new THREE.Vector3();

  let curStep = reducedMotion ? 4 : 0;
  let playing = !reducedMotion;
  let speed = 1;
  let stepElapsed = 0; // Accumulated in seconds via clamped delta-time
  let totalTime = 0;
  let lampFrom = spot.intensity;
  let scrEmFrom = 0.72;
  let spillFrom = 0.56;
  let lastLeftKey = '';
  let lastRightKey = '';
  let stepTransitionActive = !reducedMotion;

  function applyLighting(lampVal, scrEmVal, spillVal, breathe = 1.0) {
    spot.intensity = lampVal;
    const ratio = Math.max(0.2, lampVal / 4.8);
    bulb.material.emissiveIntensity = 1.8 * ratio;
    innerShadeMat.emissiveIntensity = 0.45 * ratio;
    const em = scrEmVal * breathe;
    for (let i = 0; i < screenMats.length; i++) screenMats[i].emissiveIntensity = em;
    for (let i = 0; i < screenSpills.length; i++) screenSpills[i].intensity = spillVal * breathe;
  }

  function computeArcControlPoint(from, to, lift, side, out) {
    out.addVectors(from, to).multiplyScalar(0.5);
    out.y += lift;
    out.x += side;
    // Keep camera control point safely above desk height & in front of monitors
    if (out.y < 1.08) out.y = 1.08;
    if (out.z < 0.72) out.z = 0.72;
    return out;
  }

  function applyStep(idx, instant = false) {
    curStep = Math.max(0, Math.min(4, idx));
    stepElapsed = 0;
    manualHold = false;
    stepTransitionActive = !instant;
    camFromPos.copy(camera.position);
    camFromTgt.copy(controls.target);
    const p = CAM_PRESETS[curStep];
    camToPos.set(...p.pos);
    camToTgt.set(...p.target);
    computeArcControlPoint(camFromPos, camToPos, p.arcLift, p.arcSide, camCtrlPos);

    lampFrom = spot.intensity;
    scrEmFrom = screenMats[0] ? screenMats[0].emissiveIntensity : 0.72;
    spillFrom = screenSpills[0] ? screenSpills[0].intensity : 0.56;
    lastLeftKey = '';
    lastRightKey = '';

    if (instant) {
      camera.position.copy(camToPos);
      controls.target.copy(camToTgt);
      applyLighting(p.lamp, p.scrEm, p.spill, 1.0);
      flipPivot.rotation.z = curStep === 0 ? 0 : Math.PI;
      drawLeftScreen(leftCtx, 640, 400, dayData, 1.0, 0.0, curStep >= 2); leftTex.needsUpdate = true;
      drawRightScreen(rightCtx, 640, 400, dayData, 1.0, curStep === 4 ? 0.6 : 0.0); rightTex.needsUpdate = true;
    }
    if (hooks.onStep) hooks.onStep(curStep);
  }

  function updateData(newDayData) {
    dayData = newDayData;
    pages.material.map = drawNotebookTexture(dayData);
    pages.material.needsUpdate = true;
    lastLeftKey = ''; lastRightKey = '';
    drawLeftScreen(leftCtx, 640, 400, dayData, 1.0, 0.0, false); leftTex.needsUpdate = true;
    drawRightScreen(rightCtx, 640, 400, dayData, 1.0, 0.0); rightTex.needsUpdate = true;
    applyStep(reducedMotion ? 4 : 0, reducedMotion);
  }

  applyStep(curStep, reducedMotion);

  // Resize handling (adaptive FOV on narrow portrait mobile screens)
  const onResize = () => {
    const w = containerEl.clientWidth, h = containerEl.clientHeight;
    if (!w || !h) return;
    const asp = w / h;
    camera.aspect = asp;
    camera.fov = asp < 1.0 ? Math.min(52, Math.round((34 / Math.max(asp, 0.56)) * 0.78)) : 34;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  onResize();
  window.addEventListener('resize', onResize);

  // Delta-time Render Loop (consistent speed across 30/60/120Hz displays)
  let rafId = 0;
  let lastNow = performance.now();

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const rawDt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    totalTime += rawDt;

    const preset = CAM_PRESETS[curStep];
    // Advance timeline clock when playing, or finish a manual step jump transition smoothly
    if (!reducedMotion && (playing || stepTransitionActive)) {
      stepElapsed += rawDt * speed;
      if (!playing && stepElapsed >= preset.moveDelay + preset.moveDur + 1.8) {
        stepTransitionActive = false;
      }
    }

    // 1. Curved Cinematic Camera Motion (Bezier Position + Synchronized Target)
    if (!userDragging && !manualHold && !reducedMotion) {
      const moveT = Math.min(1, Math.max(0, (stepElapsed - preset.moveDelay) / preset.moveDur));
      const e = EASE_IN_OUT(moveT);
      const inv = 1 - e;
      // Quadratic Bezier: (1-e)^2 * P0 + 2(1-e)e * Pc + e^2 * P1
      camera.position.set(
        inv * inv * camFromPos.x + 2 * inv * e * camCtrlPos.x + e * e * camToPos.x,
        inv * inv * camFromPos.y + 2 * inv * e * camCtrlPos.y + e * e * camToPos.y,
        inv * inv * camFromPos.z + 2 * inv * e * camCtrlPos.z + e * e * camToPos.z
      );
      controls.target.set(
        camFromTgt.x + (camToTgt.x - camFromTgt.x) * e,
        camFromTgt.y + (camToTgt.y - camFromTgt.y) * e,
        camFromTgt.z + (camToTgt.z - camFromTgt.z) * e
      );
      // Ultra-subtle cinematic breathing drift after settling (<0.4% amplitude)
      if (moveT >= 1) {
        const settleFade = Math.min(1, (stepElapsed - preset.moveDelay - preset.moveDur) * 0.8);
        const drift = Math.sin(totalTime * 0.65) * 0.006 * settleFade;
        camera.position.x += drift;
        camera.position.y += drift * 0.35;
      }
    }

    // 2. Lighting, Notebook Flip & Subtle Screen Luminance Breathing
    if (!reducedMotion) {
      const breathe = 1.0 + Math.sin(totalTime * 2.2) * 0.014;
      if (curStep === 0) {
        const lp = EASE_IN_OUT(Math.min(1, stepElapsed / 1.5));
        applyLighting(0.9 + (preset.lamp - 0.9) * lp, 0.35 + (preset.scrEm - 0.35) * lp, preset.spill * (0.4 + 0.6 * lp), breathe);
        const fp = EASE_IN_OUT(Math.min(1, Math.max(0, (stepElapsed - 0.55) / 0.95)));
        flipPivot.rotation.z = Math.PI * fp;
      } else {
        flipPivot.rotation.z = Math.PI;
        const lp = EASE_IN_OUT(Math.min(1, stepElapsed / 1.15));
        applyLighting(
          lampFrom + (preset.lamp - lampFrom) * lp,
          scrEmFrom + (preset.scrEm - scrEmFrom) * lp,
          spillFrom + (preset.spill - spillFrom) * lp,
          breathe
        );
      }

      // 3. Event-Driven Screen Animations (Real Data Only)
      if (curStep === 1) {
        const rawKp = EASE_OUT(Math.min(1, stepElapsed / 2.3));
        const kp = rawKp >= 0.99 ? 1.0 : rawKp;
        const pulse = kp < 1.0 ? 0.85 : Math.max(0, 1 - (stepElapsed - 2.3) * 0.9);
        const key = `1:${kp.toFixed(2)}:${pulse.toFixed(2)}`;
        if (key !== lastLeftKey) {
          lastLeftKey = key;
          drawLeftScreen(leftCtx, 640, 400, dayData, Math.max(0.12, kp), pulse, kp >= 0.95);
          leftTex.needsUpdate = true;
        }
      } else {
        const showSig = curStep >= 2;
        const key = `s:${showSig ? 1 : 0}`;
        if (key !== lastLeftKey) {
          lastLeftKey = key;
          drawLeftScreen(leftCtx, 640, 400, dayData, 1.0, 0.0, showSig);
          leftTex.needsUpdate = true;
        }
      }

      if (curStep === 4) {
        const rawRp = EASE_OUT(Math.min(1, Math.max(0, (stepElapsed - 1.0) / 1.7)));
        const rp = rawRp >= 0.99 ? 1.0 : rawRp;
        const badgeHi = Math.sin(Math.min(1, Math.max(0, (stepElapsed - 2.4) / 1.4)) * Math.PI) * 0.85;
        const key = `4:${rp.toFixed(3)}:${badgeHi.toFixed(2)}`;
        if (key !== lastRightKey) {
          lastRightKey = key;
          drawRightScreen(rightCtx, 640, 400, dayData, rp, badgeHi);
          rightTex.needsUpdate = true;
        }
      } else {
        const key = `r:1`;
        if (key !== lastRightKey) {
          lastRightKey = key;
          drawRightScreen(rightCtx, 640, 400, dayData, 1.0, 0.0);
          rightTex.needsUpdate = true;
        }
      }

      // 4. Delicate Coffee Steam Wisps (billboarded softly toward camera)
      for (let i = 0; i < steamWisps.length; i++) {
        const s = steamWisps[i];
        const cyc = (totalTime * 0.16 + s.phase) % 1.0;
        s.mesh.position.y = 0.13 + cyc * 0.16;
        s.mesh.position.x = Math.sin(totalTime * 0.9 + i * 2.1) * 0.012 * cyc;
        s.mesh.scale.setScalar(0.65 + cyc * 0.7);
        s.mesh.lookAt(camera.position);
        s.mat.opacity = Math.sin(cyc * Math.PI) * 0.22;
      }
    }

    // 5. Auto-advance (stops cleanly at 16:30 settlement without looping)
    if (playing && !reducedMotion && stepElapsed >= preset.stepDur) {
      if (curStep < 4) {
        applyStep(curStep + 1);
      } else {
        playing = false;
        stepTransitionActive = false;
        if (hooks.onPlayState) hooks.onPlayState(false);
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(tick);
  if (hooks.onReady) hooks.onReady();

  return {
    jump: (i, instant = false) => applyStep(i, instant),
    next: () => applyStep(Math.min(4, curStep + 1)),
    prev: () => applyStep(Math.max(0, curStep - 1)),
    setPlaying: (v) => {
      const wantPlay = !!v;
      if (wantPlay === playing) return;
      playing = wantPlay;
      if (playing) {
        manualHold = false;
        if (curStep === 4 && stepElapsed >= CAM_PRESETS[4].stepDur - 0.1) {
          applyStep(0);
        } else {
          // Resume smoothly from current pause position without resetting stepElapsed
          lastNow = performance.now();
        }
      }
      if (hooks.onPlayState) hooks.onPlayState(playing);
    },
    isPlaying: () => playing,
    setSpeed: (s) => { speed = s; },
    updateData,
    destroy: () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
    },
  };
}
