/**
 * 9:16 Vertical Reels Motion Graphics 3D Engine (Three.js ES Module)
 * Activated ONLY via ?mode=reel; keeps default desk_scene.js completely untouched.
 * Features:
 * - Real-time deforming 3D market volatility surface mesh + wireframe + coordinate cage
 * - 960 controlled 3D orbital vortex particles (strictly driven by clamped delta-time)
 * - Synchronized Quadratic Bezier cinematic camera & target choreography
 * - 100% real-data mini telemetry canvas (strictly zero future-date or close-price leakage)
 * - Complete freeze on Pause, seamless speed scaling, and reduced-motion compliance
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const EASE_IN_OUT = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const EASE_OUT = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);

function makeParticleSpriteTexture() {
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
    pxTag = stepIdx === 1 ? '開盤' : '盤中';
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

/**
 * Draws the animated real-data mini sparkline & equity telemetry bar inside the 9:16 HUD.
 */
function drawHudSparkCanvas(canvas, dayData, stepIdx, settleProgress) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(13, 16, 22, 0.85)';
  ctx.fillRect(0, 0, W, H);

  const m = computeReelStepMetrics(dayData, stepIdx, settleProgress);
  const bars = stepIdx >= 3 ? m.allCandles : m.histCandles;

  // Left half: K-line / close sparkline
  const padX = 12, padY = 14, halfW = Math.floor(W * 0.52) - padX;
  const plotH = H - padY * 2 - 12;

  ctx.fillStyle = '#7C8494';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillText(`${m.code} TREND (${m.pxTag})`, padX, 12);

  if (bars.length >= 2) {
    let lo = Infinity, hi = -Infinity;
    for (const b of bars) {
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
    }
    const span = Math.max(hi - lo, 0.5);
    const xOf = (i) => padX + (halfW * i) / (bars.length - 1);
    const yOf = (v) => padY + 10 + plotH * (1 - (v - lo) / span);

    // Area fill
    const grad = ctx.createLinearGradient(0, padY + 10, 0, H - padY);
    grad.addColorStop(0, 'rgba(31, 182, 204, 0.28)');
    grad.addColorStop(1, 'rgba(31, 182, 204, 0.0)');
    ctx.beginPath();
    bars.forEach((b, i) => {
      const x = xOf(i), y = yOf(Number(b.close));
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(bars.length - 1), H - padY);
    ctx.lineTo(padX, H - padY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Line stroke
    ctx.strokeStyle = '#38d2e2';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    bars.forEach((b, i) => {
      const x = xOf(i), y = yOf(Number(b.close));
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const lx = xOf(bars.length - 1), ly = yOf(Number(bars[bars.length - 1].close));
    ctx.fillStyle = '#38d2e2';
    ctx.beginPath(); ctx.arc(lx, ly, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Divider
  const divX = Math.floor(W * 0.54);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(divX, 10); ctx.lineTo(divX, H - 10); ctx.stroke();

  // Right half: Equity curve (strictly monotonic, no early 16:30 spoiler)
  const rX = divX + 12, rW = W - rX - 12;
  ctx.fillStyle = '#7C8494';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillText('EQUITY VS 0050', rX, 12);

  const series = m.series;
  if (series.length >= 2) {
    const vals = [0];
    for (const p of series) {
      vals.push(Number(p.paper_ret || 0));
      if (p.bench_ret != null) vals.push(Number(p.bench_ret));
    }
    const lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
    const xOf = (i) => rX + (rW * i) / (series.length - 1);
    const yOf = (v) => padY + 10 + plotH * (1 - (v - lo) / (hi - lo));

    const mdate = String(dayData.date || '');
    const histLen = mdate ? series.filter((p) => String(p.date || '') < mdate).length : series.length - 1;
    const baseEnd = Math.max(0, Math.min(series.length - 1, histLen > 0 ? histLen - 1 : 0));
    const curEnd = baseEnd + (series.length - 1 - baseEnd) * m.sp;
    const whole = Math.floor(curEnd);
    const frac = curEnd - whole;

    // 0050 dashed
    ctx.strokeStyle = '#6c7382';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    let sb = false;
    for (let i = 0; i <= whole && i < series.length; i++) {
      if (series[i].bench_ret == null) continue;
      const x = xOf(i), y = yOf(Number(series[i].bench_ret));
      if (!sb) { ctx.moveTo(x, y); sb = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Gold equity curve
    ctx.strokeStyle = '#E2BE68';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    let tx = xOf(0), ty = yOf(Number(series[0].paper_ret || 0));
    ctx.moveTo(tx, ty);
    for (let i = 1; i <= whole && i < series.length; i++) {
      tx = xOf(i); ty = yOf(Number(series[i].paper_ret || 0));
      ctx.lineTo(tx, ty);
    }
    if (whole < series.length - 1 && frac > 0.001) {
      const nx = xOf(whole + 1), ny = yOf(Number(series[whole + 1].paper_ret || 0));
      tx += (nx - tx) * frac; ty += (ny - ty) * frac;
      ctx.lineTo(tx, ty);
    }
    ctx.stroke();

    ctx.fillStyle = '#E2BE68';
    ctx.beginPath(); ctx.arc(tx, ty, 3.2, 0, Math.PI * 2); ctx.fill();
  }
}

export function initReelReplay(containerEl, dayData, hooks = {}) {
  let reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090e);
  scene.fog = new THREE.FogExp2(0x07090e, 0.085);

  const w0 = Math.max(240, containerEl.clientWidth || 360);
  const h0 = Math.max(320, containerEl.clientHeight || 640);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w0, h0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(42, w0 / h0, 0.1, 60);
  camera.position.set(0.0, 2.75, 5.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 2.1;
  controls.maxDistance = 9.5;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI * 0.48;

  let userDragging = false;
  let manualHold = false;
  let resumeBlendFromManual = false;
  controls.addEventListener('start', () => { userDragging = true; manualHold = true; });
  controls.addEventListener('end', () => { userDragging = false; resumeBlendFromManual = true; });

  // Studio neon-graphite lighting (cyan key + gold rim + deep violet fill)
  scene.add(new THREE.AmbientLight(0x283244, 0.9));
  const keyLight = new THREE.DirectionalLight(0x52e5f5, 1.5);
  keyLight.position.set(3.2, 5.2, 3.6);
  scene.add(keyLight);

  const goldRim = new THREE.PointLight(0xe5be68, 4.5, 14, 1.5);
  goldRim.position.set(-2.6, 2.4, -2.2);
  scene.add(goldRim);

  const violetFill = new THREE.PointLight(0x7c4dff, 3.2, 12, 1.6);
  violetFill.position.set(2.4, 1.4, -2.6);
  scene.add(violetFill);

  // 1. Deforming 3D Volatility / Market Surface Mesh (48x48)
  const SEG = 44;
  const SURF_SIZE = 4.2;
  const surfGeo = new THREE.PlaneGeometry(SURF_SIZE, SURF_SIZE, SEG, SEG);
  surfGeo.rotateX(-Math.PI / 2);

  const vCount = surfGeo.attributes.position.count;
  const baseX = new Float32Array(vCount);
  const baseZ = new Float32Array(vCount);
  const colors = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    baseX[i] = surfGeo.attributes.position.getX(i);
    baseZ[i] = surfGeo.attributes.position.getZ(i);
  }
  surfGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const surfMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.28,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const surfMesh = new THREE.Mesh(surfGeo, surfMat);
  scene.add(surfMesh);

  // Crisp glowing wireframe overlay synced with the exact same BufferGeometry
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x4ae8f5,
    wireframe: true,
    transparent: true,
    opacity: 0.22,
  });
  const wireMesh = new THREE.Mesh(surfGeo, wireMat);
  wireMesh.position.y = 0.006;
  scene.add(wireMesh);

  // 2. Coordinate Cage & Concentric Base Rings (Algory / Voltaq aesthetic)
  const gridHelper = new THREE.GridHelper(5.4, 18, 0x264458, 0x141d29);
  gridHelper.position.y = -0.68;
  scene.add(gridHelper);

  const ringGroup = new THREE.Group();
  ringGroup.position.y = -0.64;
  [1.65, 2.25, 2.75].forEach((r, idx) => {
    const rGeo = new THREE.RingGeometry(r, r + 0.018, 72);
    rGeo.rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({
      color: idx === 1 ? 0xe2be68 : 0x2fd2e4,
      transparent: true,
      opacity: idx === 1 ? 0.35 : 0.20,
      side: THREE.DoubleSide,
    });
    ringGroup.add(new THREE.Mesh(rGeo, rMat));
  });
  scene.add(ringGroup);

  const cageBox = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(SURF_SIZE + 0.16, 1.55, SURF_SIZE + 0.16)),
    new THREE.LineBasicMaterial({ color: 0x284359, transparent: true, opacity: 0.45 })
  );
  cageBox.position.y = 0.12;
  scene.add(cageBox);

  // 3. Controlled 3D Orbital Particle Vortex (960 particles)
  const P_COUNT = 960;
  const pPos = new Float32Array(P_COUNT * 3);
  const pCol = new Float32Array(P_COUNT * 3);
  const pRadius = new Float32Array(P_COUNT);
  const pAngle = new Float32Array(P_COUNT);
  const pSpeed = new Float32Array(P_COUNT);
  const pHeight = new Float32Array(P_COUNT);

  const cCyan = new THREE.Color(0x38e2f0);
  const cGold = new THREE.Color(0xe5c168);
  const cViolet = new THREE.Color(0x8862ff);
  const cTmp = new THREE.Color();

  for (let i = 0; i < P_COUNT; i++) {
    const u = (i * 0.6180339887) % 1.0;
    const v = ((i * 17 + 7) % P_COUNT) / P_COUNT;
    const r = 0.55 + Math.pow(u, 0.72) * 2.35;
    pRadius[i] = r;
    pAngle[i] = v * Math.PI * 2;
    pSpeed[i] = (0.35 + (1.0 - r / 3.0) * 0.95) * (i % 2 === 0 ? 1 : 0.72);
    pHeight[i] = (v - 0.5) * 1.15;

    if (i % 7 === 0) cTmp.copy(cGold);
    else if (i % 3 === 0) cTmp.copy(cViolet);
    else cTmp.copy(cCyan);
    pCol[i * 3] = cTmp.r;
    pCol[i * 3 + 1] = cTmp.g;
    pCol[i * 3 + 2] = cTmp.b;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));

  const pMat = new THREE.PointsMaterial({
    size: 0.068,
    map: makeParticleSpriteTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  // Surface deformation driven by real volatility + smooth time phase
  let surfaceChecksum = 0;
  let particleChecksum = 0;
  const colLow = new THREE.Color(0x1b1538);
  const colMid = new THREE.Color(0x1cb5c9);
  const colHigh = new THREE.Color(0xe8c468);
  const colOut = new THREE.Color();

  function getRealVolatilityAmp() {
    const chg = Math.abs(Number((dayData.left_screen || {}).change_pct || 2.0));
    return Math.max(0.26, Math.min(0.62, 0.24 + chg * 0.055));
  }

  function updateSurface(t, stepIdx) {
    const pos = surfGeo.attributes.position;
    const col = surfGeo.attributes.color;
    const amp = getRealVolatilityAmp();
    const stepBoost = stepIdx === 4 ? 1.18 : (stepIdx === 1 || stepIdx === 2 ? 1.08 : 0.92);
    let chk = 0;

    for (let i = 0; i < vCount; i++) {
      const x = baseX[i];
      const z = baseZ[i];
      const dist = Math.sqrt(x * x + z * z);
      // Multi-harmonic travelling volatility surface + radial ripple
      const y = (
        Math.sin(x * 1.45 + t * 1.35) * Math.cos(z * 1.25 - t * 0.95) * 0.55 +
        Math.sin(dist * 2.2 - t * 1.85) * 0.34 +
        Math.cos((x - z) * 0.95 + t * 0.7) * 0.22
      ) * amp * stepBoost;

      pos.setY(i, y);
      if ((i & 31) === 0) chk += y * (i + 1);

      const norm = Math.max(0, Math.min(1, (y + 0.55) / 1.15));
      if (norm < 0.52) colOut.lerpColors(colLow, colMid, norm / 0.52);
      else colOut.lerpColors(colMid, colHigh, (norm - 0.52) / 0.48);

      col.setXYZ(i, colOut.r, colOut.g, colOut.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    surfGeo.computeVertexNormals();
    surfaceChecksum = Math.round(chk * 1000) / 1000;
  }

  function updateParticles(t) {
    const pos = pGeo.attributes.position;
    let chk = 0;
    for (let i = 0; i < P_COUNT; i++) {
      const r = pRadius[i];
      const a = pAngle[i] + t * pSpeed[i];
      const wobble = Math.sin(t * 1.4 + i * 0.13) * 0.14;
      const x = Math.cos(a) * (r + wobble);
      const z = Math.sin(a) * (r + wobble);
      const y = 0.22 + pHeight[i] * 0.65 + Math.sin(a * 2.0 + t * 1.6) * 0.24;
      pos.setXYZ(i, x, y, z);
      if ((i & 31) === 0) chk += (x + y + z);
    }
    pos.needsUpdate = true;
    particleChecksum = Math.round(chk * 1000) / 1000;
  }

  // 5-Step Distinct Kinetic Camera Presets (optimized for 9:16 portrait framing)
  const CAM_PRESETS = [
    // 0: 08:30 盤前 — low-angle dramatic establishing glide
    { pos: [0.0, 2.35, 5.55], target: [0.0, 0.05, 0.0], moveDur: 2.4, stepDur: 4.2, arcLift: 0.35, arcSide: 0.45 },
    // 1: 09:00 開盤 — sweeping diagonal push-in to glowing wave crest
    { pos: [-2.85, 1.95, 3.35], target: [-0.15, 0.18, 0.0], moveDur: 2.1, stepDur: 4.2, arcLift: 0.25, arcSide: -0.55 },
    // 2: 11:00 盤中 — high orbital top-down vortex scan
    { pos: [2.15, 4.35, 2.95], target: [0.0, 0.0, 0.0], moveDur: 2.3, stepDur: 4.2, arcLift: 0.42, arcSide: 0.65 },
    // 3: 13:30 收盤 — dramatic side-ridge dolly sweep
    { pos: [3.65, 1.45, 2.65], target: [0.0, 0.12, 0.0], moveDur: 2.2, stepDur: 4.2, arcLift: 0.22, arcSide: 0.35 },
    // 4: 16:30 結算 — centered hero pull-back reveal
    { pos: [0.0, 2.85, 5.15], target: [0.0, 0.10, 0.0], moveDur: 2.4, stepDur: 4.8, arcLift: 0.30, arcSide: -0.35 },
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

  function buildBezier(fromPos, toPos, fromTgt, toTgt, lift, side) {
    camCtrlPos.addVectors(fromPos, toPos).multiplyScalar(0.5);
    camCtrlPos.y += lift;
    camCtrlPos.x += side;
    camCtrlTgt.addVectors(fromTgt, toTgt).multiplyScalar(0.5);
    camCtrlTgt.y += lift * 0.2;
  }

  function notifyHud(settleP) {
    if (hooks.onHudUpdate) {
      hooks.onHudUpdate(computeReelStepMetrics(dayData, curStep, settleP), curStep, settleP);
    }
    if (hooks.sparkCanvas) {
      drawHudSparkCanvas(hooks.sparkCanvas, dayData, curStep, settleP);
    }
  }

  function applyStep(idx, instant = false, fromUserJump = false) {
    curStep = Math.max(0, Math.min(4, idx));
    stepElapsed = 0;
    manualHold = false;
    resumeBlendFromManual = false;
    const useInstant = instant || reducedMotion;
    jumpTransitionActive = !useInstant && fromUserJump && !playing;

    camFromPos.copy(camera.position);
    camFromTgt.copy(controls.target);
    const p = CAM_PRESETS[curStep];
    camToPos.set(...p.pos);
    camToTgt.set(...p.target);
    buildBezier(camFromPos, camToPos, camFromTgt, camToTgt, p.arcLift, p.arcSide);

    if (useInstant) {
      camera.position.copy(camToPos);
      controls.target.copy(camToTgt);
      updateSurface(simTime, curStep);
      updateParticles(simTime);
      notifyHud(curStep === 4 ? 1.0 : 0.0);
    } else {
      notifyHud(0.0);
    }
    if (hooks.onStep) hooks.onStep(curStep);
  }

  // Initial static frame
  updateSurface(0, 0);
  updateParticles(0);
  applyStep(0, reducedMotion, false);

  const onResize = () => {
    const w = containerEl.clientWidth, h = containerEl.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.fov = (w / h) < 0.72 ? 46 : 40;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  onResize();
  window.addEventListener('resize', onResize);

  let rafId = 0;
  let lastNow = performance.now();
  let lastHudKey = '';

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
        notifyHud(curStep === 4 ? 1.0 : 0.0);
      }
    }

    // 1. Synchronized Bezier Camera & Target
    if (shouldAdvance && !userDragging && !manualHold) {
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
    }

    // 2. Surface Deformation, Particle Motion & Ring Rotation (STRICTLY frozen when paused)
    if (!reducedMotion && playing) {
      updateSurface(simTime, curStep);
      updateParticles(simTime);
      ringGroup.rotation.y = simTime * 0.25;
      wireMat.opacity = 0.20 + Math.sin(simTime * 1.8) * 0.05;

      const settleP = curStep === 4 ? EASE_OUT(Math.min(1, stepElapsed / 1.8)) : 0.0;
      const hudKey = `${curStep}:${settleP.toFixed(2)}`;
      if (hudKey !== lastHudKey) {
        lastHudKey = hudKey;
        notifyHud(settleP);
      }
    }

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

    // Expose live telemetry for automated verification
    window.__REEL_DEBUG__ = {
      simTime: Number(simTime.toFixed(4)),
      stepElapsed: Number(stepElapsed.toFixed(4)),
      curStep,
      playing,
      speed,
      surfaceChecksum,
      particleChecksum,
      cameraPos: [
        Number(camera.position.x.toFixed(3)),
        Number(camera.position.y.toFixed(3)),
        Number(camera.position.z.toFixed(3)),
      ],
    };

    controls.update();
    renderer.render(scene, camera);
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
      }
    },
    setPlaying: (v) => {
      const wantPlay = !!v;
      if (wantPlay === playing) return;
      playing = wantPlay;
      if (playing) {
        jumpTransitionActive = false;
        if (curStep === 4 && stepElapsed >= CAM_PRESETS[4].stepDur - 0.1) {
          applyStep(0, false, false);
        } else {
          if (resumeBlendFromManual || manualHold) {
            manualHold = false;
            resumeBlendFromManual = false;
            const p = CAM_PRESETS[curStep];
            camFromPos.copy(camera.position);
            camFromTgt.copy(controls.target);
            camToPos.set(...p.pos);
            camToTgt.set(...p.target);
            buildBezier(camFromPos, camToPos, camFromTgt, camToTgt, p.arcLift * 0.5, p.arcSide * 0.5);
            stepElapsed = 0;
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
      controls.dispose();
      renderer.dispose();
    },
  };
}
