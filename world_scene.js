/**
 * Futuristic Financial Motion Graphics 2.0 — 連續 3D 金融世界（?mode 預設）
 *
 * 設計邏輯：
 *  - 3D 核心雕塑負責視覺吸引力（純藝術，標「視覺效果」）
 *  - 懸浮面板負責資訊密度（真實資料畫成貼圖，放在不同深度與角度）
 *  - 一條連續鏡頭路徑負責空間探索（環繞、roll、dolly、穿越，不硬切）
 *  - 3D 大字負責情緒與節奏（放在場景裡，有透視）
 *  - 金融數據負責真實性：收盤前不出現收盤價，裝飾元素一律標示
 * 暫停時所有動畫由同一個時鐘驅動，完全凍結。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import {
  computeReelStepMetrics, computeMa20Series, makeTextSprite, disposeGroup, makeParticleSpriteTexture,
  COL_UP, COL_DN, COL_FLAT, CHART_W, DISPLAY_BARS, PRICE_Y0, PRICE_H, VOL_Y0, VOL_H,
} from './reel_scene.js';

const EASE_OUT = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);
const SMOOTH = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const SANS = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, monospace';

// 世界座標配置
const CORE_POS = new THREE.Vector3(0, 1.15, 0);
const GATE_POS = new THREE.Vector3(0, 0.85, -2.6);
const CHART_POS = new THREE.Vector3(0, 0.2, -6.2);

// 場景配色邏輯：青綠＝行情、紫＝運算、藍＝空間/風控、紅黑＝風險、金＝績效
export const WORLD_THEMES = [
  { name: '盤前・行情', bg: 0x020b0a, a: 0x2ef2c0, b: 0x1d8fff, c: 0xd6fff4, css: '#2ef2c0' },
  { name: '開盤・運算', bg: 0x07040f, a: 0xb46cff, b: 0xff4fd8, c: 0xf0e4ff, css: '#c08bff' },
  { name: '盤中・風控', bg: 0x020814, a: 0x3fb8ff, b: 0x2ef2c0, c: 0xe0f2ff, css: '#4fc3ff' },
  { name: '收盤・風險', bg: 0x0d0204, a: 0xff2d4a, b: 0xff8a3d, c: 0xffe2e2, css: '#ff4058' },
  { name: '結算・績效', bg: 0x0c0802, a: 0xffc65a, b: 0xff7a2f, c: 0xfff4d6, css: '#ffc65a' },
];
/* 節奏（劇本時間 vs 實際時間）
 *  - 每幕有一段「劇本時間」BASE_DUR（鏡頭路徑、面板、字卡都用它排程），實際播放 STEP_DUR 秒。
 *  - 速度曲線：進場 → 主動作 → 減速停留（看清楚重點）→ 換幕。換幕前後的速度相同，鏡頭不會被「推一下」。
 *  - 每個換幕點速度不同：0→1 穿門中速、1→2 升降機慢、2→3 橫甩快速、3→4 緩慢拉遠，避免每次都同一種放大。 */
const BASE_DUR = [5.0, 5.0, 4.6, 4.6, 5.6];
const BASE_START = BASE_DUR.reduce((acc, d, i) => { acc.push(i ? acc[i - 1] + BASE_DUR[i - 1] : 0); return acc; }, []);
export const STEP_DUR = [8.5, 8.0, 8.0, 8.5, 12.0];
const EDGE_V = [0.55, 0.5, 0.32, 1.25, 0.4, 0.0]; // 第 i 幕開始的劇本速度；最後一格 = 片尾
const PROFILE = [ // a: 進場加速段、b: 開始減速停留的位置、re: 停留後再加速（可省略）（皆為該幕比例）、dw: 停留時的殘餘速度
  { a: 0.06, b: 0.16, re: 0.44, dw: 0.08 },
  { a: 0.10, b: 0.60, dw: 0.12 },
  { a: 0.12, b: 0.55, dw: 0.10 },
  { a: 0.05, b: 0.58, dw: 0.10 },
  { a: 0.10, b: 0.45, dw: 0.06 },
];
const STEP_START = STEP_DUR.reduce((acc, d, i) => { acc.push(i ? acc[i - 1] + STEP_DUR[i - 1] : 0); return acc; }, []);
const _ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const TIME_LUT = BASE_DUR.map((base, s) => {
  const N = 480, D = STEP_DUR[s], { a, b, re, dw } = PROFILE[s], eIn = EDGE_V[s], eOut = EDGE_V[s + 1];
  const A = new Float64Array(N + 1), B = new Float64Array(N + 1);
  const mix = (x, y, f) => x + (y - x) * f;
  const speedAt = (u, c) => {
    let v = mix(eIn, c, _ss(0, a, u));
    v = mix(v, dw, _ss(b, b + 0.12, u));
    if (re != null) v = mix(v, c, _ss(re, re + 0.12, u));
    return mix(v, eOut, _ss(0.88, 1, u));
  };
  for (let i = 0; i <= N; i++) { const u = i / N; A[i] = speedAt(u, 0); B[i] = speedAt(u, 1) - A[i]; }
  let iA = 0, iB = 0;
  for (let i = 0; i < N; i++) { iA += (A[i] + A[i + 1]) / 2 * D / N; iB += (B[i] + B[i + 1]) / 2 * D / N; }
  const c = Math.max(0.2, (base - iA) / iB);
  const cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + ((A[i] + c * B[i]) + (A[i + 1] + c * B[i + 1])) / 2 * D / N;
  const k = base / cum[N];
  for (let i = 0; i <= N; i++) cum[i] *= k;
  return cum;
});
/* 實際經過秒數 e → 劇本時間 T（0..BASE_DUR），單調遞增、速度連續 */
function scriptTime(step, e) {
  const lut = TIME_LUT[step], N = lut.length - 1;
  const x = Math.max(0, Math.min(1, e / STEP_DUR[step])) * N, i = Math.min(N - 1, Math.floor(x)), f = x - i;
  return lut[i] + (lut[i + 1] - lut[i]) * f;
}

/* 鏡頭關鍵影格（劇本時間 t、位置、注視點、roll 弧度）。Catmull-Rom 連續插值，不硬切。 */
const CAM_KEYS = [
  // 08:30 環繞核心（由右上斜俯 → 左側低角度，roll 逐步回正）
  { t: 0.0, p: [2.7, 2.45, 5.9], q: [0, 1.05, 0], r: -0.26 },
  { t: 1.55, p: [0.8, 1.7, 4.9], q: [0, 1.15, 0], r: -0.04 },     // 停留：正面看核心＋盤前面板
  { t: 3.3, p: [-2.6, 1.4, 3.2], q: [0, 1.0, 0], r: 0.10 },
  { t: 4.4, p: [-2.4, 1.0, 0.3], q: [0, 0.85, -2.6], r: 0.18 },
  // 09:00 穿過漲跌軌道門 → 斜飛看 K 線
  { t: 5.1, p: [-1.0, 0.88, -1.1], q: [0, 0.7, -4.5], r: 0.08 },
  { t: 6.0, p: [0.0, 0.85, -2.6], q: [0, 0.6, -6.2], r: 0.0 },
  { t: 7.3, p: [-2.1, 1.25, -3.45], q: [0.0, 0.55, -6.2], r: -0.05 },   // 穿門後先往前，再側移（不擦過門框）
  { t: 8.7, p: [-0.6, 1.2, -3.25], q: [0.4, 0.55, -6.2], r: 0.0 },
  { t: 9.75, p: [0.3, 1.3, -1.75], q: [0.25, 0.55, -6.2], r: 0.0 },   // 停留：退到門後的廣角，門框住整個 K 線空間
  // 11:00 升降機往上 → 俯瞰 K 線與成交量
  { t: 11.7, p: [0.7, 3.6, -3.3], q: [0.1, 0.1, -6.3], r: 0.0 },
  { t: 14.0, p: [-1.3, 3.8, -3.9], q: [0.0, 0.05, -6.5], r: -0.10 },
  // 13:30 快速橫甩下降 → 貼近今日 K 棒
  { t: 15.4, p: [2.3, 0.95, -3.7], q: [1.1, 0.55, -6.2], r: 0.16 },
  { t: 17.2, p: [1.95, 0.75, -4.2], q: [1.15, 0.52, -6.2], r: 0.05 },
  { t: 19.2, p: [2.2, 0.9, -3.4], q: [0.9, 0.6, -6.0], r: 0.0 },
  // 16:30 緩慢拉遠並環繞回核心（金色），最後停在正面
  { t: 21.0, p: [3.4, 2.2, -0.8], q: [0, 1.1, 0], r: -0.10 },
  { t: 23.0, p: [1.6, 1.85, 4.4], q: [0, 1.25, 0.8], r: -0.03 },
  { t: 24.8, p: [0.0, 1.55, 5.6], q: [0, 1.3, 1.0], r: 0.0 },
];

function catmull(p0, p1, p2, p3, u) {
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
}
function sampleCam(t, outP, outQ) {
  const K = CAM_KEYS;
  const tt = Math.max(K[0].t, Math.min(K[K.length - 1].t, t));
  let i = 0;
  while (i < K.length - 2 && tt > K[i + 1].t) i++;
  const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)];
  const u = (tt - b.t) / Math.max(1e-6, c.t - b.t);
  outP.set(catmull(a.p[0], b.p[0], c.p[0], d.p[0], u), catmull(a.p[1], b.p[1], c.p[1], d.p[1], u), catmull(a.p[2], b.p[2], c.p[2], d.p[2], u));
  outQ.set(catmull(a.q[0], b.q[0], c.q[0], d.q[0], u), catmull(a.q[1], b.q[1], c.q[1], d.q[1], u), catmull(a.q[2], b.q[2], c.q[2], d.q[2], u));
  return catmull(a.r, b.r, c.r, d.r, u);
}

/* 以「某個停留鏡位」為基準擺放物件：保證停留時完整入鏡（直式 9:16 安全框），鏡頭移動時又是真正的 3D 物件（有視差）。
 * d：離鏡頭距離；x、y：在該距離平面上的偏移；yaw：微轉角，製造厚度感。 */
const _pp = new THREE.Vector3(), _pq = new THREE.Vector3(), _pf = new THREE.Vector3(), _pr = new THREE.Vector3(), _pu = new THREE.Vector3();
const _pdummy = new THREE.Object3D();
function poseRelative(T, d, x, y, yaw = 0) {
  const roll = sampleCam(T, _pp, _pq);
  _pf.subVectors(_pq, _pp).normalize();
  _pu.set(0, 1, 0).applyAxisAngle(_pf, roll);
  _pr.crossVectors(_pf, _pu).normalize();
  _pu.crossVectors(_pr, _pf).normalize();
  const pos = _pp.clone().addScaledVector(_pf, d).addScaledVector(_pr, x).addScaledVector(_pu, y);
  _pdummy.position.copy(pos); _pdummy.up.copy(_pu); _pdummy.lookAt(_pp); _pdummy.rotateY(yaw);
  return { pos: pos.toArray(), quat: _pdummy.quaternion.clone() };
}

/* ---------------- 面板貼圖（真實資料）---------------- */
function panelCanvas(wPx, hPx) {
  const c = document.createElement('canvas');
  c.width = wPx; c.height = hPx;
  return c;
}
function drawPanelFrame(ctx, W, H, title, unit, accent) {
  ctx.clearRect(0, 0, W, H);
  const bgG = ctx.createLinearGradient(0, 0, 0, H);
  bgG.addColorStop(0, 'rgba(10,18,26,0.84)'); bgG.addColorStop(1, 'rgba(4,8,12,0.80)'); // V3：較通透的玻璃
  ctx.fillStyle = bgG;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, accent); g.addColorStop(1, 'rgba(255,255,255,0.05)');
  ctx.fillStyle = g; ctx.globalAlpha = 0.12; ctx.fillRect(0, 0, W, 58); ctx.globalAlpha = 1;
  ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.globalAlpha = 0.45; ctx.strokeRect(1, 1, W - 2, H - 2); ctx.globalAlpha = 1;
  ctx.fillStyle = accent; ctx.fillRect(0, 0, 8, 58);
  ctx.font = `700 35px ${SANS}`; ctx.fillStyle = '#f4f8fb'; ctx.textBaseline = 'middle';
  ctx.fillText(title, 26, 30);
  if (unit) { ctx.font = `500 22px ${MONO}`; ctx.fillStyle = 'rgba(184,166,255,0.62)'; ctx.textAlign = 'right'; ctx.fillText(unit, W - 18, 31); ctx.textAlign = 'left'; } // 次要資訊＝紫
  ctx.textBaseline = 'alphabetic';
}
const pctTxt = (v) => (v == null || !isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
const mmdd = (s) => String(s || '').slice(5).replace('-', '/');

function parseStepTable(html) {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const tb = doc.querySelector('table');
  if (!tb) return null;
  return { head: [...tb.querySelectorAll('thead th')].map((x) => x.textContent.trim()), rows: [...tb.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim())) };
}
function parseStepItems(html) {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  return [...doc.querySelectorAll('li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim());
}
function wrapText(ctx, text, maxW) {
  const out = []; let line = '';
  for (const ch of text) {
    if (ctx.measureText(line + ch).width > maxW) { out.push(line); line = ch; } else line += ch;
  }
  if (line) out.push(line);
  return out;
}

export function initReelReplay(containerEl, dayData, hooks = {}) {
  let reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const hudRoot = hooks.showRoot || null;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WORLD_THEMES[0].bg);
  scene.fog = new THREE.FogExp2(WORLD_THEMES[0].bg, 0.06);

  const w0 = Math.max(240, containerEl.clientWidth || 360);
  const h0 = Math.max(320, containerEl.clientHeight || 640);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w0, h0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false; // 一幀內含多個後製 pass，手動歸零才能統計整幀繪製次數
  renderer.toneMappingExposure = 1.0;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const camera = new THREE.PerspectiveCamera(52, w0 / h0, 0.05, 80);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.2;
  controls.maxDistance = 12;
  let manualHold = false;
  controls.addEventListener('start', () => { manualHold = true; camera.up.set(0, 1, 0); });

  // 選擇性光暈（V3）：場景先以「文字與面板塗黑」畫一次並做 Bloom，再把文字／面板原色疊回（不吃光暈）
  // → 光軌照樣發光，文字與數字保持銳利。Bloom 強度 0.55 → 0.42（約 -24%）
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.42, 0.4, 0.32);
  composer.addPass(bloom);
  const _noBloom = []; const _noBloomCol = [];
  const restorePass = new Pass(); restorePass.needsSwap = false;
  let _bgKeep = null;
  restorePass.render = () => { for (let i = 0; i < _noBloom.length; i++) _noBloom[i].color.setHex(_noBloomCol[i]); _bgKeep = scene.background; scene.background = null; }; // 背景色會強制清畫面，疊字前先拿掉
  composer.addPass(restorePass);
  const overlayCam = camera.clone();
  const overlayPass = new RenderPass(scene, overlayCam); overlayPass.clear = false;
  composer.addPass(overlayPass);
  composer.addPass(new OutputPass());
  function renderFrame() {
    _noBloom.length = 0; _noBloomCol.length = 0;
    scene.traverseVisible((o) => {
      const m = o.material;
      if (!m || !m.color || !(o.isSprite || o.userData.noBloom)) return;
      o.layers.enable(1);
      _noBloom.push(m); _noBloomCol.push(m.color.getHex()); m.color.setHex(0x000000);
    });
    overlayCam.copy(camera); overlayCam.layers.set(1);
    composer.render();
    if (_bgKeep) { scene.background = _bgKeep; _bgKeep = null; }
  }

  scene.add(new THREE.AmbientLight(0x30384a, 1.2));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(3, 5, 4);
  scene.add(keyLight);
  const rim = new THREE.PointLight(0xffffff, 6, 14, 1.4);
  rim.position.set(-2.5, 2.5, -3.5);
  scene.add(rim);

  /* ── A. 核心雕塑：多層參數曲線 + 流動光軌（純視覺效果）── */
  const coreUniforms = { uTime: { value: 0 }, uA: { value: new THREE.Color(WORLD_THEMES[0].a) }, uB: { value: new THREE.Color(WORLD_THEMES[0].b) }, uC: { value: new THREE.Color(WORLD_THEMES[0].c) }, uFade: { value: 1 } };
  const coreMat = new THREE.ShaderMaterial({
    uniforms: coreUniforms,
    vertexShader: `attribute float aU; attribute float aL; varying float vU; varying float vL; varying float vDepth;
      void main(){ vU=aU; vL=aL; vec4 mv=modelViewMatrix*vec4(position,1.0); vDepth=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uFade; varying float vU; varying float vL; varying float vDepth;
      void main(){
        float w = 0.5+0.5*sin(vU*6.2831*2.0 + vL*1.7);
        vec3 col = mix(uA, uB, w);
        float pulse = pow(fract(vU*3.0 - uTime*0.22 + vL*0.137), 14.0);
        col = mix(col, uC, pulse*0.9);
        float major = vL > 29.0 ? 1.0 : (mod(vL, 3.0) < 0.5 ? 1.0 : 0.0);
        float lay = mix(0.55, 1.0, major);            // V3：主軌道／輔助軌道分層，減少同亮度交錯
        float a = (0.38 + 0.62*pulse + 0.22*w) * uFade * lay;
        gl_FragColor = vec4(col*(0.7+1.35*pulse), a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const coreGroup = new THREE.Group();
  coreGroup.position.copy(CORE_POS);
  coreGroup.scale.setScalar(1.2);
  scene.add(coreGroup);
  const LAYERS = 18, NPT = 700;
  const knot = (t, out) => out.set(Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)).multiplyScalar(0.24);
  const _k0 = new THREE.Vector3(), _k1 = new THREE.Vector3(), _T = new THREE.Vector3(), _N = new THREE.Vector3(), _B = new THREE.Vector3(), _UP = new THREE.Vector3(0.3, 1, 0.2).normalize();
  for (let L = 0; L < LAYERS; L++) {
    const pos = new Float32Array(NPT * 3), aU = new Float32Array(NPT), aL = new Float32Array(NPT);
    const th = (L / LAYERS) * Math.PI * 2;
    for (let i = 0; i < NPT; i++) {
      const t = (i / (NPT - 1)) * Math.PI * 2;
      knot(t, _k0); knot(t + 0.002, _k1);
      _T.subVectors(_k1, _k0).normalize();
      _N.crossVectors(_T, _UP).normalize(); _B.crossVectors(_T, _N).normalize();
      // 帶狀截面：扁橢圓，沿曲線緩慢扭轉 → 像織帶而不是亂線
      const tw = th + t * 1.5;
      const w = 0.11, h = 0.035;
      const x = _k0.x + _N.x * Math.cos(tw) * w + _B.x * Math.sin(tw) * h;
      const y = _k0.y + _N.y * Math.cos(tw) * w + _B.y * Math.sin(tw) * h;
      const z = _k0.z + _N.z * Math.cos(tw) * w + _B.z * Math.sin(tw) * h;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      aU[i] = i / (NPT - 1); aL[i] = L;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aU', new THREE.BufferAttribute(aU, 1));
    g.setAttribute('aL', new THREE.BufferAttribute(aL, 1));
    coreGroup.add(new THREE.Line(g, coreMat));
  }
  // 兩道外圍軌道
  [[1.05, 0.5], [1.15, -0.7]].forEach(([r, tilt]) => {
    const pts = []; const aUo = []; const aLo = [];
    for (let i = 0; i <= 256; i++) { const a = i / 256 * Math.PI * 2; pts.push(Math.cos(a) * r, Math.sin(a) * r * 0.28, Math.sin(a) * r); aUo.push(i / 256); aLo.push(40 + tilt * 10); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.setAttribute('aU', new THREE.Float32BufferAttribute(aUo, 1)); g.setAttribute('aL', new THREE.Float32BufferAttribute(aLo, 1));
    const ln = new THREE.Line(g, coreMat); ln.rotation.z = tilt; ln.userData.orbit = true; coreGroup.add(ln);
  });
  // 外層線框殼與內核
  const shellMat = new THREE.MeshBasicMaterial({ color: WORLD_THEMES[0].a, wireframe: true, transparent: true, opacity: 0.03, depthWrite: false });
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), shellMat);
  coreGroup.add(shell);
  const nucleusMat = new THREE.MeshBasicMaterial({ color: WORLD_THEMES[0].c, transparent: true, opacity: 0.9 });
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), nucleusMat);
  coreGroup.add(nucleus);
  // 陀螺儀環：三層細環，各自不同軸向與轉速（純視覺效果）
  const gyroMats = [];
  const gyros = [[0.62, 0.0035, [0.9, 0.0, 0.3], 0.55], [0.82, 0.0028, [0.2, 0.7, -0.4], -0.33], [0.98, 0.0022, [-0.5, 0.3, 0.8], 0.21]].map(([r, tube, axis, spd], i) => {
    const m = new THREE.MeshBasicMaterial({ color: WORLD_THEMES[0].b, transparent: true, opacity: 0.4 - i * 0.09, blending: THREE.AdditiveBlending, depthWrite: false });
    gyroMats.push(m);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 180), m);
    mesh.rotation.set(axis[0] * 1.3, axis[1] * 1.3, axis[2] * 1.3);
    const pivot = new THREE.Group(); pivot.add(mesh); coreGroup.add(pivot);
    return { pivot, mesh, axis: new THREE.Vector3(...axis).normalize(), spd };
  });
  const coreLbl = makeTextSprite('核心雕塑・視覺效果', { color: '#7f8ea0', size: 0.06, align: 'center' });
  coreLbl.position.set(0, -0.95, 0); coreGroup.add(coreLbl);

  /* ── B. 漲跌軌道環（真實資料：每顆光珠 = 1 個交易日漲跌）+ 穿越門 ── */
  const ringGroup = new THREE.Group();
  ringGroup.position.copy(CORE_POS);
  ringGroup.rotation.x = 0.42;
  scene.add(ringGroup);
  const gateGroup = new THREE.Group();
  gateGroup.position.copy(GATE_POS);
  scene.add(gateGroup);
  const gateMats = [];
  [0.95, 1.02, 1.12].forEach((r, i) => {
    const m = new THREE.MeshBasicMaterial({ color: WORLD_THEMES[0].a, transparent: true, opacity: i === 1 ? 0.9 : 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    gateMats.push(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + (i === 1 ? 0.012 : 0.006), 128), m);
    gateGroup.add(ring);
  });
  // 刻度
  const tickGeo = new THREE.BufferGeometry();
  const tickPts = [];
  for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2, r1 = 1.12, r2 = i % 10 === 0 ? 1.2 : 1.15; tickPts.push(Math.cos(a) * r1, Math.sin(a) * r1, 0, Math.cos(a) * r2, Math.sin(a) * r2, 0); }
  tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
  const tickMat = new THREE.LineBasicMaterial({ color: WORLD_THEMES[0].a, transparent: true, opacity: 0.5 });
  gateGroup.add(new THREE.LineSegments(tickGeo, tickMat));

  function buildRing() {
    disposeGroup(ringGroup);
    const m = computeReelStepMetrics(dayData, 0, 0);
    const bars = m.histCandles;
    const ch = [];
    for (let i = 1; i < bars.length; i++) { const p = +bars[i - 1].close, c = +bars[i].close; ch.push({ t: bars[i].time, v: p ? (c - p) / p * 100 : 0 }); }
    const days = ch.slice(-24);
    const R = 1.3;
    const base = new THREE.Mesh(new THREE.TorusGeometry(R, 0.004, 6, 160), new THREE.MeshBasicMaterial({ color: 0x5f7488, transparent: true, opacity: 0.6 }));
    base.rotation.x = Math.PI / 2;
    ringGroup.add(base);
    const mx = Math.max(1, ...days.map((d) => Math.abs(d.v)));
    days.forEach((d, i) => {
      const a = (i / days.length) * Math.PI * 2;
      const col = d.v > 0 ? COL_UP : d.v < 0 ? COL_DN : COL_FLAT;
      const h = 0.03 + 0.22 * Math.abs(d.v) / mx;
      const bead = new THREE.Mesh(new THREE.BoxGeometry(0.022, h, 0.022), new THREE.MeshBasicMaterial({ color: col }));
      bead.position.set(Math.cos(a) * R, (d.v >= 0 ? 1 : -1) * h / 2, Math.sin(a) * R);
      ringGroup.add(bead);
      if (i === days.length - 1 || Math.abs(d.v) === mx) {
        const l = makeTextSprite(`${mmdd(d.t)} ${pctTxt(d.v)}`, { color: d.v >= 0 ? '#ff8b96' : '#6ee7a0', size: 0.06, mono: true });
        l.position.set(Math.cos(a) * (R + 0.18), (d.v >= 0 ? 1 : -1) * (h + 0.08), Math.sin(a) * (R + 0.18));
        ringGroup.add(l);
      }
    });
    const lbl = makeTextSprite(`漲跌軌道環・每根 = 1 交易日（近 ${days.length} 日・紅漲綠跌）`, { color: '#a9b8c8', size: 0.06 });
    lbl.position.set(0, -0.42, R); ringGroup.add(lbl);
  }

  /* ── C. 3D 日 K 線空間（真實資料）── */
  // ── 2. 真實資料 3D 日 K 線圖（每次換時段重建，只用當下已知資料）──
  const chartGroup = new THREE.Group();
  chartGroup.position.copy(CHART_POS);
  scene.add(chartGroup);
  let chart = null; // { curve, today: {...} | null, ... }

  function buildChart(stepIdx) {
    const cg = new THREE.Group();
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
    if (bars.length < 2) return { group: cg, chart: null, meta: null };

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
      cg.add(new THREE.Line(g, gridMat));
      const lbl = makeTextSprite(`${p.toFixed(2)} 元`, { color: '#8fa3b8', size: 0.066, mono: true, align: 'left', weight: 600, opacity: 0.85 });
      lbl.position.set(-CHART_W / 2 - 0.04, y + 0.045, backZ);
      cg.add(lbl);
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
      cg.add(body);
      const wick = new THREE.Mesh(bodyGeo, mat);
      wick.scale.set(Math.max(0.008, barW * 0.16), Math.max(0.004, yOf(b.high) - yOf(b.low)), Math.max(0.008, barW * 0.16));
      wick.position.set(xOf(i), (yOf(b.high) + yOf(b.low)) / 2, 0);
      cg.add(wick);
      const vh = Math.max(0.006, VOL_H * b.volume / vMax);
      const vol = new THREE.Mesh(bodyGeo, isToday ? volMatToday : volMat);
      vol.scale.set(barW, vh, barW * 0.5);
      vol.position.set(xOf(i), VOL_Y0 + vh / 2, 0);
      cg.add(vol);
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
    cg.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubeSeg, 0.011, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x5ff0ff })));
    cg.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tubeSeg, 0.034, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x38d2e2, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })));

    // MA20（金色，由收盤價計算）
    const maPts = [];
    ma.forEach((v, i) => { if (v != null) maPts.push(new THREE.Vector3(xOf(i), yOf(v), barW * 0.62 + 0.01)); });
    let maLast = null;
    if (maPts.length >= 2) {
      const maCurve = new THREE.CatmullRomCurve3(maPts, false, 'centripetal');
      cg.add(new THREE.Mesh(new THREE.TubeGeometry(maCurve, maPts.length * 6, 0.008, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xe2be68, transparent: true, opacity: 0.9 })));
      maLast = ma[ma.length - 1];
      const mlbl = makeTextSprite(`MA20 ${maLast.toFixed(2)}`, { color: '#e8c878', size: 0.07, mono: true, align: 'left' });
      mlbl.position.set(maPts[maPts.length - 1].x + 0.06, maPts[maPts.length - 1].y + 0.07, maPts[maPts.length - 1].z);
      cg.add(mlbl);
    }

    // 區間最高／最低標註
    const hiL = makeTextSprite(`最高 ${hi.toFixed(2)}`, { color: '#ff8b96', size: 0.07, mono: true });
    hiL.position.set(xOf(hiIdx) + (hiIdx < 3 ? 0.18 : 0), yOf(bars[hiIdx] ? bars[hiIdx].high : hi) + 0.1, 0);
    if (hiIdx < bars.length) cg.add(hiL);
    const loL = makeTextSprite(`最低 ${bars[loIdx].low.toFixed(2)}`, { color: '#6ee7a0', size: 0.07, mono: true });
    loL.position.set(xOf(loIdx), yOf(bars[loIdx].low) - 0.09, 0);
    cg.add(loL);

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
    cg.add(tag);

    // 今日開盤價標記（09:00 / 11:00：日線資料只有開盤價，沒有分時走勢）
    if (openOnly != null) {
      const ob = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({ color: 0xf1d58e }));
      ob.scale.set(barW * 1.5, 0.014, barW * 0.9);
      ob.position.set(xOf(histShown), yOf(openOnly), 0);
      cg.add(ob);
      const halo = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({ color: 0xf1d58e, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(barW * 2.6, 0.06, barW * 1.6);
      halo.position.copy(ob.position);
      cg.add(halo);
    }

    // 日期刻度 + 成交量標示
    const fmtD = (s) => String(s || '').slice(5).replace('-', '/');
    const d0 = makeTextSprite(fmtD(bars[0].time), { color: '#6f8094', size: 0.068, mono: true, align: 'left' });
    d0.position.set(xOf(0) - barW / 2, VOL_Y0 - 0.1, 0.2);
    cg.add(d0);
    const d1 = makeTextSprite(fmtD(String(dayData.date || bars[lastI].time)), { color: '#9fb2c6', size: 0.068, mono: true, align: 'right' });
    d1.position.set(xOf(histShown) + barW / 2, VOL_Y0 - 0.1, 0.2);
    cg.add(d1);
    const vl = makeTextSprite(`成交量（張）最大 ${Math.round(vMax).toLocaleString('en-US')}`, { color: '#a48cff', size: 0.064, align: 'left' });
    vl.position.set(-CHART_W / 2 + 0.02, VOL_Y0 + VOL_H + 0.08, -barW);
    cg.add(vl);

    return {
      group: cg,
      meta: { first: bars[0].time, last: bars[lastI].time, count: bars.length, todayPending: !today },
      chart: { curve, today: todayParts, xOf, yOf, slots, barW, count: bars.length, burstAt: today ? new THREE.Vector3(xOf(lastI), yOf(today.close), 0) : null, openAt: openOnly != null ? new THREE.Vector3(xOf(histShown), yOf(openOnly), 0) : null },
    };
  }

  /* 五個時段的 K 線圖在載入時一次建好（每張只含該時段已知資料），換幕時只切換顯示，
   * 避免換幕當下重建幾何與文字貼圖造成卡頓。 */
  const chartCache = [];
  function buildAllCharts() {
    disposeGroup(chartGroup); chartCache.length = 0;
    for (let i = 0; i < 5; i++) { const e = buildChart(i); e.group.visible = false; chartGroup.add(e.group); chartCache.push(e); }
  }
  function activateChart(stepIdx) {
    chartCache.forEach((e, i) => { e.group.visible = i === stepIdx; });
    const e = chartCache[stepIdx];
    chart = e ? e.chart : null;
    if (e && e.meta && hooks.onChartMeta) hooks.onChartMeta(e.meta);
    setTodayGrow(todayGrow);
  }


  let todayGrow = 1;
  function setTodayGrow(g) {
    todayGrow = g;
    if (!chart || !chart.today) return;
    const t = chart.today; const e = EASE_OUT(g); const lerp = (a, b) => a + (b - a) * e;
    t.body.scale.y = Math.max(0.004, t.bodyFull.sy * e); t.body.position.y = lerp(t.yOpen, t.bodyFull.y);
    t.wick.scale.y = Math.max(0.002, t.wickFull.sy * e); t.wick.position.y = lerp(t.yOpen, t.wickFull.y);
    t.vol.scale.y = Math.max(0.004, t.volFull.sy * e); t.vol.position.y = VOL_Y0 + t.vol.scale.y / 2;
  }

  /* ── D. 線框地形（裝飾）── */
  const terrGeo = new THREE.PlaneGeometry(16, 22, 64, 88);
  terrGeo.rotateX(-Math.PI / 2);
  const tCount = terrGeo.attributes.position.count;
  const tBX = new Float32Array(tCount), tBZ = new Float32Array(tCount);
  for (let i = 0; i < tCount; i++) { tBX[i] = terrGeo.attributes.position.getX(i); tBZ[i] = terrGeo.attributes.position.getZ(i); }
  // V3：遠方淡出、前景降亮、一道緩慢流過的亮帶（時間跟著動畫時鐘，暫停就停）
  const terrUniforms = { uColor: { value: new THREE.Color(WORLD_THEMES[0].a) }, uOpacity: { value: 0.095 }, uTime: { value: 0 } };
  const terrMat = new THREE.ShaderMaterial({
    uniforms: terrUniforms, wireframe: true, transparent: true, depthWrite: false,
    vertexShader: `varying float vDepth; varying float vZ; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vZ = wp.z; vec4 mv = viewMatrix * wp; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying float vDepth; varying float vZ;
      void main(){
        float farFade = 1.0 - smoothstep(3.0, 9.0, vDepth);
        float nearDim = mix(0.38, 1.0, smoothstep(0.4, 2.8, vDepth));
        float band = 0.72 + 0.28 * smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(vZ * 0.55 - uTime * 0.35));
        gl_FragColor = vec4(uColor, uOpacity * farFade * nearDim * band);
      }`,
  });
  const terrain = new THREE.Mesh(terrGeo, terrMat);
  terrain.position.set(0, -0.95, -4);
  scene.add(terrain);
  const terrLbl = makeTextSprite('背景網格・視覺效果（非行情）', { color: '#5f6f80', size: 0.06, align: 'left', opacity: 0.8 });
  terrLbl.position.set(-1.25, -0.55, 0.9); scene.add(terrLbl);

  /* ── D2. 前景碎片（視覺效果）：沿鏡頭路徑兩側的小線框，製造前景視差；各自轉軸、轉速不同 ── */
  const shardGroup = new THREE.Group(); scene.add(shardGroup);
  const shardMat = new THREE.LineBasicMaterial({ color: WORLD_THEMES[0].a, transparent: true, opacity: 0.35, depthWrite: false });
  const shardGeos = [new THREE.EdgesGeometry(new THREE.TetrahedronGeometry(0.07)), new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.06)), new THREE.EdgesGeometry(new THREE.BoxGeometry(0.08, 0.08, 0.08))];
  const SHARD_SPOTS = [
    [2.4, 2.6, 3.9], [-1.6, 0.6, 3.9], [-2.9, 2.0, 1.6], [-3.1, 0.5, 2.2], [-1.9, 1.5, -0.6], [-1.3, 0.3, -1.7], [0.9, 1.4, -1.6],
    [-1.6, 1.9, -2.2], [-3.0, 0.7, -3.1], [0.4, 1.6, -3.1], [1.9, 0.4, -2.9], [2.9, 1.3, -3.2], [-0.8, 2.9, -3.6], [1.6, 3.0, -4.2],
    [2.9, 0.4, -4.6], [3.6, 0.6, -2.0], [2.95, 3.05, 0.6], [3.6, 1.0, 1.2], [2.8, 0.85, 3.3], [-0.9, 2.6, 3.3], [0.3, 0.1, 3.4],
  ];
  const shards = SHARD_SPOTS.map((pp, i) => {
    const m = new THREE.LineSegments(shardGeos[i % 3], shardMat);
    m.position.set(...pp); m.scale.setScalar(0.8 + ((i * 37) % 10) / 10);
    shardGroup.add(m);
    return { m, base: new THREE.Vector3(...pp), sx: 0.3 + (i % 4) * 0.21, sy: (i % 2 ? -1 : 1) * (0.2 + (i % 5) * 0.13), ph: i * 1.7 };
  });
  function updateShards(t) {
    shards.forEach((d) => {
      d.m.rotation.set(t * d.sx + d.ph, t * d.sy, 0);
      d.m.position.set(d.base.x, d.base.y + Math.sin(t * 0.5 + d.ph) * 0.06, d.base.z);
    });
  }

  let surfaceChecksum = 0;
  function updateSurface(t) {
    const pos = terrGeo.attributes.position; let chk = 0;
    for (let i = 0; i < tCount; i++) {
      const x = tBX[i], z = tBZ[i];
      const edge = Math.min(1, Math.abs(x) / 3.5);
      const y = (Math.sin(x * 0.7 + t * 0.6) * Math.cos(z * 0.5 - t * 0.4) * 0.35 + Math.sin((x + z) * 0.35 + t * 0.3) * 0.25) * (0.25 + edge);
      pos.setY(i, y); if ((i & 63) === 0) chk += y * (i + 1);
    }
    terrUniforms.uTime.value = t;
    pos.needsUpdate = true; surfaceChecksum = Math.round(chk * 1000) / 1000;
  }

  /* ── E. 懸浮資料面板（真實資料貼圖）── */
  const panels = []; // { mesh, frame, minStep, maxStep, draw, canvas, tex, anchor, float }
  const PANEL_DEPTH = 0.045;
  function makePanel({ w, h, pos, rotY = 0, rotX = 0, pose = null, minStep = 0, maxStep = 4, draw, pxW = 900, delay = 0.3, hideAt = null, accent = null, thick = true }) {
    let quat = null;
    if (pose) { const r = poseRelative(pose.T, pose.d, pose.x || 0, pose.y || 0, pose.yaw || 0); pos = r.pos; quat = r.quat; }
    const pxH = Math.round(pxW * h / w);
    const canvas = panelCanvas(pxW, pxH);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.FrontSide, toneMapped: false, opacity: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos); if (quat) mesh.quaternion.copy(quat); else mesh.rotation.set(rotX, rotY, 0);
    mesh.renderOrder = 25; mesh.userData.noBloom = true; // 高於場景文字標籤（20），面板後方的標籤不會再穿透到面板上
    scene.add(mesh);
    // 空間厚度：深色背板 + 發光邊框（跟著面板一起淡入淡出）
    let slabMat = null, edgeMat = null;
    if (thick) {
      slabMat = new THREE.MeshBasicMaterial({ color: 0x03060a, transparent: true, opacity: 0, depthWrite: false });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, h * 1.03, PANEL_DEPTH), slabMat);
      slab.position.z = -PANEL_DEPTH / 2 - 0.004; slab.renderOrder = 24; mesh.add(slab);
      edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(accent || '#7fd6ff'), transparent: true, opacity: 0, depthWrite: false });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w * 1.02, h * 1.03, PANEL_DEPTH)), edgeMat);
      edges.position.z = slab.position.z; edges.renderOrder = 26; mesh.add(edges);
    }
    const p = { mesh, mat, slabMat, edgeMat, w, h, canvas, tex, minStep, maxStep, draw, delay, hideAt, base: new THREE.Vector3(...pos), seed: panels.length * 1.37, lastKey: '' };
    panels.push(p);
    return p;
  }
  function redrawPanel(p, stepIdx, k) {
    k = k >= 1 ? 1 : Math.floor(k * 24) / 24; // 動畫中最多重畫 24 次，避免每幀重繪貼圖
    const key = `${stepIdx}:${k.toFixed(3)}`;
    if (key === p.lastKey) return;
    p.lastKey = key;
    const ctx = p.canvas.getContext('2d');
    p.draw(ctx, p.canvas.width, p.canvas.height, stepIdx, k);
    p.tex.needsUpdate = true;
  }

  function buildPanels() {
    panels.forEach((p) => { scene.remove(p.mesh); p.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); p.tex.dispose(); });
    panels.length = 0;
    const st = dayData.left_screen || {}; const eq = dayData.equity || {};
    const m0 = computeReelStepMetrics(dayData, 0, 0);
    const hist = m0.histCandles;
    const prevClose = hist.length ? +hist[hist.length - 1].close : null;
    const prevEq = eq.prev_equity != null ? +eq.prev_equity : +(eq.initial_capital || 5000);
    const prevRet = eq.prev_return_pct != null ? +eq.prev_return_pct : 0;
    const accent = (i) => WORLD_THEMES[i].css;

    // 1) 盤前快照 KPI（08:30）
    makePanel({ w: 1.3, h: 0.6, pose: { T: 1.55, d: 2.9, y: 0.8, yaw: 0.18 }, minStep: 0, maxStep: 3, accent: accent(0), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, '盤前快照', '昨收資料', accent(0));
      const items = [[`${m0.code} 前收`, prevClose != null ? prevClose.toFixed(2) : '—', '元', '#f2f6fa'], ['帳戶淨值', Math.round(prevEq).toLocaleString('en-US'), 'NT$', '#ffc65a'], ['累積報酬', pctTxt(prevRet), '', prevRet >= 0 ? '#ff6b78' : '#3ee68a']];
      items.forEach((it, i) => {
        const x = 28 + i * (W - 40) / 3;
        ctx.font = `500 22px ${SANS}`; ctx.fillStyle = 'rgba(210,220,232,0.65)'; ctx.fillText(it[0], x, 100);
        ctx.font = `800 ${i === 1 ? 46 : 50}px ${MONO}`; ctx.fillStyle = it[3];
        const v = it[1]; ctx.fillText(v, x, 165);
        ctx.font = `500 20px ${MONO}`; ctx.fillStyle = 'rgba(210,220,232,0.38)'; ctx.fillText(it[2], x, 200);
      });
      ctx.font = `500 20px ${SANS}`; ctx.fillStyle = 'rgba(200,210,222,0.42)'; ctx.fillText(`${dayData.date || ''}・紅漲綠跌`, 28, H - 26);
    } });

    // 2) 每日漲跌熱力格（08:30）
    const chg = [];
    for (let i = 1; i < hist.length; i++) { const p = +hist[i - 1].close, c = +hist[i].close; chg.push({ t: hist[i].time, v: p ? (c - p) / p * 100 : 0 }); }
    const days = chg.slice(-24);
    makePanel({ w: 1.12, h: 0.7, pose: { T: 1.55, d: 2.85, y: -0.74, yaw: -0.2 }, minStep: 0, maxStep: 3, delay: 0.6, accent: accent(0), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, `${m0.code} 每日漲跌`, '% ・近 24 日', accent(0));
      const cols = 6, gx = 22, gy = 74, cw = (W - gx * 2) / cols, rows = Math.ceil(days.length / cols), chh = (H - gy - 20) / rows;
      const mx = Math.max(1.5, ...days.map((d) => Math.abs(d.v)));
      const shown = Math.ceil(days.length * clamp01(k));
      days.forEach((d, i) => {
        if (i >= shown) return;
        const x = gx + (i % cols) * cw, y = gy + Math.floor(i / cols) * chh;
        const a = 0.25 + 0.7 * Math.min(1, Math.abs(d.v) / mx);
        ctx.fillStyle = d.v > 0 ? `rgba(255,64,88,${a})` : d.v < 0 ? `rgba(30,200,110,${a})` : 'rgba(150,160,175,0.3)';
        ctx.fillRect(x + 3, y + 3, cw - 6, chh - 6);
        ctx.fillStyle = '#fff'; ctx.font = `800 28px ${MONO}`; ctx.textAlign = 'center';
        ctx.fillText(`${d.v >= 0 ? '+' : ''}${d.v.toFixed(1)}`, x + cw / 2, y + chh / 2 + 4);
        ctx.font = `500 16px ${MONO}`; ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(mmdd(d.t), x + cw / 2, y + chh / 2 + 26);
        ctx.textAlign = 'left';
      });
    } });

    // 3) 盤前 LOG（08:30）
    const items0 = parseStepItems((dayData.steps[0] || {}).html);
    makePanel({ w: 1.05, h: 0.62, pose: { T: 3.3, d: 2.5, x: 0.05, y: 0.75, yaw: 0.25 }, minStep: 0, maxStep: 3, delay: 1.6, accent: accent(0), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, '盤前檢查 LOG', '08:30', accent(0));
      ctx.font = `500 24px ${SANS}`; ctx.fillStyle = 'rgba(190,255,232,0.9)';
      const full = items0.length ? items0 : ['（無盤前紀錄）'];
      let budget = Math.floor(clamp01(k) * 400);
      let y = 96;
      for (const it of full) {
        const lines = wrapText(ctx, `› ${it}`, W - 50);
        for (const ln of lines) {
          if (budget <= 0 || y > H - 20) break;
          const take = ln.slice(0, budget); budget -= take.length;
          ctx.fillText(take, 26, y); y += 34;
        }
        y += 6;
      }
    } });

    // 4) 開盤觀察清單（09:00 起才出現；只含開盤時已知欄位）
    const tb = parseStepTable((dayData.steps[1] || {}).html);
    makePanel({ w: 1.2, h: 0.72, pose: { T: 9.75, d: 3.0, y: 0.84, yaw: 0.15 }, minStep: 1, maxStep: 1, delay: 1.2, accent: accent(1), draw: (ctx, W, H, s, k) => {
      const op0 = st.open != null ? +st.open : null, gap0 = prevClose && op0 != null ? (op0 - prevClose) / prevClose * 100 : null;
      drawPanelFrame(ctx, W, H, `開盤觀察清單・${m0.code} 跳空 ${pctTxt(gap0)}`, '元', accent(1));
      if (!tb) { ctx.font = `500 24px ${SANS}`; ctx.fillStyle = '#8b95a5'; ctx.fillText('（當日報表無此資料）', 26, 110); return; }
      const colX = [26, W * 0.5, W * 0.68, W * 0.84];
      ctx.font = `600 20px ${SANS}`; ctx.fillStyle = 'rgba(200,210,222,0.46)';
      tb.head.slice(0, 4).forEach((h, i) => ctx.fillText(h, colX[i], 92));
      const rows = tb.rows.slice(0, 4); const shown = Math.ceil(rows.length * clamp01(k * 1.2));
      rows.forEach((r, j) => {
        if (j >= shown) return;
        const y = 140 + j * 50;
        ctx.fillStyle = j % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)'; ctx.fillRect(16, y - 32, W - 32, 46);
        r.slice(0, 4).forEach((c, i) => { ctx.font = i ? `600 24px ${MONO}` : `600 23px ${SANS}`; ctx.fillStyle = i ? '#f2f6fa' : '#d4dbe4'; ctx.fillText(i ? c : c.slice(0, 11), colX[i], y); });
      });
    } });

    // 6) K 線圖 HUD：用途＋圖例（單位）＋資料來源 —— 09:00、11:00 各一張，擺在該幕停留鏡位的安全框內
    const nBars = Math.min(DISPLAY_BARS, hist.length);
    const drawChartHud = (ctx, W, H, s) => {
      drawPanelFrame(ctx, W, H, `${m0.code} ${m0.name}・日 K 線`, `近 ${nBars} 日＋今日・元`, WORLD_THEMES[s].css);
      const items = [['#ff4d5e', 'bar', '收漲'], ['#22c55e', 'bar', '收跌'], ['#5ff0ff', 'line', '收盤價'], ['#e2be68', 'line', 'MA20'], ['#8862ff', 'bar', '成交量（張）']];
      let x = 26; ctx.font = `600 24px ${SANS}`; ctx.textBaseline = 'middle';
      items.forEach(([c, kind, label]) => {
        ctx.fillStyle = c;
        if (kind === 'bar') ctx.fillRect(x, 88, 13, 28); else ctx.fillRect(x - 2, 99, 28, 6);
        x += kind === 'bar' ? 22 : 34;
        ctx.fillStyle = '#e6edf5'; ctx.fillText(label, x, 102); x += ctx.measureText(label).width + 26;
      });
      ctx.textBaseline = 'alphabetic';
      ctx.font = `500 20px ${SANS}`; ctx.fillStyle = 'rgba(214,224,236,0.72)';
      ctx.fillText('MA20 = 近 20 日收盤均價・今日只有開盤價（日線無分時），收盤後才畫今日 K 棒', 26, 160);
      ctx.fillStyle = 'rgba(190,202,216,0.55)';
      ctx.fillText('資料來源：Yahoo Finance 日線（備援：證交所／櫃買）', 26, 196);
    };
    makePanel({ w: 1.2, h: 0.27, pose: { T: 9.75, d: 2.8, y: -0.96, yaw: -0.1 }, minStep: 1, maxStep: 1, delay: 2.2, accent: accent(1), pxW: 1000, draw: drawChartHud });
    makePanel({ w: 1.2, h: 0.27, pose: { T: 13.9, d: 2.7, y: 0.9, yaw: 0.08 }, minStep: 2, maxStep: 2, delay: 0.9, accent: accent(2), pxW: 1000, draw: drawChartHud });

    // 7) 11:00 盤中風控（只用開盤時已知資訊）
    const openPx = st.open != null ? +st.open : null;
    const maHist = computeMa20Series(hist.map((b) => ({ close: +b.close })));
    const ma20Prev = maHist.length ? maHist[maHist.length - 1] : null;
    const openVsMa = openPx != null && ma20Prev ? (openPx - ma20Prev) / ma20Prev * 100 : null;
    makePanel({ w: 1.1, h: 0.7, pose: { T: 13.9, d: 2.5, y: -0.62, yaw: -0.12 }, minStep: 2, maxStep: 2, delay: 1.4, accent: accent(2), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, '11:00 盤中風控', '開盤已知資訊', accent(2));
      const rows = [
        ['開盤價', openPx != null ? `${openPx.toFixed(2)} 元` : '—', '#f2f6fa'],
        ['MA20（前 20 日收盤）', ma20Prev ? `${ma20Prev.toFixed(2)} 元` : '—', '#e8c878'],
        ['開盤 vs MA20', pctTxt(openVsMa), openVsMa == null ? '#f2f6fa' : openVsMa >= 0 ? '#ff6b78' : '#3ee68a'],
        ['開盤前部位', String(eq.prev_position_text || '—'), '#bfefff'],
      ];
      const shown = Math.ceil(rows.length * clamp01(k * 1.3));
      rows.forEach((r, i) => {
        if (i >= shown) return;
        const y = 112 + i * 92;
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)'; ctx.fillRect(16, y - 46, W - 32, 80);
        ctx.font = `500 27px ${SANS}`; ctx.fillStyle = 'rgba(210,220,232,0.75)'; ctx.fillText(r[0], 30, y + 6);
        ctx.font = `800 40px ${MONO}`; ctx.fillStyle = r[2]; ctx.textAlign = 'right'; ctx.fillText(r[1], W - 30, y + 8); ctx.textAlign = 'left';
      });
      ctx.font = `500 21px ${SANS}`; ctx.fillStyle = 'rgba(200,210,222,0.46)';
      ctx.fillText('日線資料沒有 11:00 的即時價，這裡不顯示盤中價格', 26, H - 22);
    } });

    // 8) 13:30 收盤（收盤後才出現）
    const tb3 = parseStepTable((dayData.steps[3] || {}).html);
    const closePx = st.price != null ? +st.price : null;
    const chgPct = st.change_pct != null ? +st.change_pct : null;
    const ev = dayData.events || {};
    makePanel({ w: 0.9, h: 0.7, pose: { T: 18.9, d: 2.1, y: 0.42, yaw: 0.15 }, minStep: 3, maxStep: 3, delay: 3.4, accent: accent(3), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, `13:30 收盤・${m0.code}`, '元', accent(3));
      ctx.font = `900 84px ${MONO}`; ctx.fillStyle = '#f7f9fb';
      ctx.fillText(closePx != null ? closePx.toFixed(2) : '—', 26, 150);
      ctx.font = `800 46px ${MONO}`; ctx.fillStyle = chgPct > 0 ? '#ff6b78' : chgPct < 0 ? '#3ee68a' : '#f2f6fa';
      ctx.fillText(pctTxt(chgPct == null ? null : chgPct * EASE_OUT(k)), 26, 212);
      if (ev.key_signal) { ctx.font = `700 27px ${SANS}`; ctx.fillStyle = '#ffb3bb'; ctx.fillText(`⚠ ${ev.key_signal}`.slice(0, 26), 26, 268); }
      if (tb3 && tb3.rows.length) {
        ctx.font = `500 20px ${SANS}`; ctx.fillStyle = 'rgba(200,210,222,0.46)'; ctx.fillText(tb3.head[0] || '盤後資料', 26, 314);
        tb3.rows.slice(0, 3).forEach((r, j) => {
          if (j >= Math.ceil(3 * clamp01(k * 1.4))) return;
          const y = 352 + j * 40;
          ctx.font = `500 23px ${SANS}`; ctx.fillStyle = '#cfd8e2'; ctx.fillText(String(r[0] || '').slice(0, 10), 26, y);
          const val = String(r[1] || ''); let fs = 23; ctx.font = `700 ${fs}px ${MONO}`; while (fs > 15 && ctx.measureText(val).width > W * 0.56) { fs -= 1; ctx.font = `700 ${fs}px ${MONO}`; } // 不截字，必要時縮小
          ctx.fillStyle = '#f2f6fa'; ctx.textAlign = 'right'; ctx.fillText(val, W - 24, y); ctx.textAlign = 'left';
        });
      }
    } });

    // 9) 16:30 結算成果（金色主視覺）
    const series = (dayData.equity_series || []).filter((pt) => !dayData.date || String(pt.date || '') <= String(dayData.date));
    const curEq = eq.total_equity != null ? +eq.total_equity : prevEq;
    const curRet = eq.total_return_pct != null ? +eq.total_return_pct : prevRet;
    const vs = eq.vs_0050_pct != null ? +eq.vs_0050_pct : null;
    makePanel({ w: 1.55, h: 0.7, pos: [0, 2.5, 1.75], rotX: 0.06, minStep: 4, maxStep: 4, delay: 2.6, accent: accent(4), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, '16:30 結算・帳戶成果', 'NT$', accent(4));
      const e = EASE_OUT(k);
      ctx.font = `500 24px ${SANS}`; ctx.fillStyle = 'rgba(255,236,200,0.7)'; ctx.fillText('帳戶淨值', 28, 100);
      ctx.font = `900 92px ${MONO}`; ctx.fillStyle = '#ffd77a';
      ctx.fillText(Math.round(prevEq + (curEq - prevEq) * e).toLocaleString('en-US'), 28, 190);
      const cols = [['累積報酬', pctTxt(prevRet + (curRet - prevRet) * e)], ['對照 0050', vs == null ? '—' : `${vs >= 0 ? '領先' : '落後'} ${Math.abs(vs * e).toFixed(2)} 個百分點`], ['今日部位', String(eq.position_text || '—')]];
      cols.forEach((c, i) => {
        const x = 28 + i * (W - 40) / 3;
        ctx.font = `500 22px ${SANS}`; ctx.fillStyle = 'rgba(255,236,200,0.6)'; ctx.fillText(c[0], x, 246);
        ctx.font = `800 ${i === 1 ? 26 : 34}px ${i === 0 ? MONO : SANS}`; ctx.fillStyle = '#fff1d0'; ctx.fillText(c[1], x, 290);
      });
      ctx.font = `500 19px ${SANS}`; ctx.fillStyle = 'rgba(255,236,200,0.45)'; ctx.fillText(`起始資金 NT$ ${Math.round(+(eq.initial_capital || 5000)).toLocaleString('en-US')}・資料：模擬盤每日結算`, 28, H - 18);
    } });
    makePanel({ w: 1.55, h: 0.82, pos: [0, 0.33, 2.0], rotX: -0.12, minStep: 4, maxStep: 4, delay: 3.0, accent: accent(4), draw: (ctx, W, H, s, k) => {
      drawPanelFrame(ctx, W, H, '累積報酬率：模擬帳戶 vs 0050', '%', accent(4));
      if (series.length < 2) { ctx.font = `500 24px ${SANS}`; ctx.fillStyle = '#8b95a5'; ctx.fillText('（資料點不足）', 26, 120); return; }
      const L = 96, R = W - 150, T0 = 86, B0 = H - 62;
      const vals = series.flatMap((pt) => [+pt.paper_ret, +pt.bench_ret]);
      let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); const pad = (hi - lo) * 0.12 || 1; lo -= pad; hi += pad;
      const X = (i) => L + (R - L) * i / (series.length - 1), Y = (v) => B0 - (B0 - T0) * (v - lo) / (hi - lo);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(R, Y(0)); ctx.stroke();
      ctx.font = `500 19px ${MONO}`; ctx.fillStyle = 'rgba(255,236,200,0.5)'; ctx.textAlign = 'right'; ctx.fillText('0%', L - 10, Y(0) + 6);
      ctx.fillText(`${hi.toFixed(0)}%`, L - 10, T0 + 8); ctx.textAlign = 'left';
      const upto = Math.max(1, (series.length - 1) * clamp01(k * 1.15));
      const drawLine = (key, col, w) => {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
        for (let i = 0; i <= Math.floor(upto); i++) { const v = +series[i][key]; if (i) ctx.lineTo(X(i), Y(v)); else ctx.moveTo(X(i), Y(v)); }
        const f = upto - Math.floor(upto), i0 = Math.floor(upto);
        if (f > 0 && i0 + 1 < series.length) ctx.lineTo(X(i0 + f), Y(+series[i0][key] + (+series[i0 + 1][key] - +series[i0][key]) * f));
        ctx.stroke();
      };
      drawLine('bench_ret', '#7fb8d6', 4); drawLine('paper_ret', '#ffc65a', 6);
      if (k >= 0.87) {
        const last = series[series.length - 1];
        ctx.font = `800 26px ${MONO}`; ctx.fillStyle = '#ffc65a'; ctx.fillText(pctTxt(+last.paper_ret), R + 12, Y(+last.paper_ret) + 8);
        ctx.fillStyle = '#9fd0ea'; ctx.fillText(pctTxt(+last.bench_ret), R + 12, Y(+last.bench_ret) + 8);
      }
      ctx.font = `500 19px ${MONO}`; ctx.fillStyle = 'rgba(255,236,200,0.5)';
      ctx.fillText(mmdd(series[0].date), L, H - 30); ctx.textAlign = 'right'; ctx.fillText(mmdd(series[series.length - 1].date), R, H - 30); ctx.textAlign = 'left';
      ctx.font = `600 21px ${SANS}`; ctx.fillStyle = '#ffc65a'; ctx.fillRect(L + 150, H - 40, 26, 6); ctx.fillText('模擬帳戶', L + 184, H - 30);
      ctx.fillStyle = '#7fb8d6'; ctx.fillRect(L + 300, H - 40, 26, 6); ctx.fillText('0050 同期報酬', L + 334, H - 30);
    } });
  }

  /* ── F. 3D 大字（在場景中，有透視）── */
  const words = [];
  function makeWord(small, big, pos, rotY, step, t0, t1, color, rotX = 0, pose = null) {
    const c = panelCanvas(1400, 360); const ctx = c.getContext('2d');
    ctx.textAlign = 'center';
    ctx.font = `italic 400 92px Georgia, "Times New Roman", serif`; ctx.fillStyle = 'rgba(235,240,245,0.85)'; ctx.fillText(small, 700, 110);
    ctx.font = `900 200px ${SANS}`; ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 18; ctx.fillText(big, 700, 300);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0, toneMapped: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35 * 360 / 1400), mat);
    mesh.userData.noBloom = true; // 字卡不吃光暈，保持銳利
    if (pose) { const r = poseRelative(pose.T, pose.d, pose.x || 0, pose.y || 0, pose.yaw || 0); pos = r.pos; mesh.quaternion.copy(r.quat); }
    else mesh.rotation.set(rotX, rotY, 0, 'YXZ');
    mesh.position.set(...pos); mesh.renderOrder = 30;
    scene.add(mesh);
    words.push({ mesh, mat, tex, step, t0, t1, base: new THREE.Vector3(...pos) });
  }
  function buildWords() {
    words.forEach((w) => { scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); w.tex.dispose(); });
    words.length = 0;
    const st = dayData.left_screen || {};
    const m0 = computeReelStepMetrics(dayData, 0, 0);
    const prevClose = m0.histCandles.length ? +m0.histCandles[m0.histCandles.length - 1].close : null;
    const gap = prevClose && st.open != null ? (+st.open - prevClose) / prevClose * 100 : null;
    makeWord('pre-market', '盤前掃描', [0.45, 1.25, 2.4], 0.2, 0, 0.35, 2.4, WORLD_THEMES[0].css);
    makeWord('the gap', `開盤 ${pctTxt(gap)}`, null, 0, 1, 1.0, 2.6, WORLD_THEMES[1].css, 0, { T: 6.6, d: 2.7, y: -0.1, yaw: 0.12 });
    makeWord('intraday', '盤中風控', null, 0, 2, 0.4, 2.6, WORLD_THEMES[2].css, 0, { T: 11.4, d: 2.7, y: 0.45 });
    makeWord('the close', `收盤 ${pctTxt(st.change_pct != null ? +st.change_pct : null)}`, null, 0, 3, 1.0, 3.0, WORLD_THEMES[3].css, 0, { T: 16.6, d: 2.7, y: 0.95, yaw: 0.15 });
    const eqd = dayData.equity || {};
    if (eqd.vs_0050_pct != null) makeWord(`vs 0050・${+eqd.vs_0050_pct >= 0 ? '領先' : '落後'}`, `${+eqd.vs_0050_pct >= 0 ? '+' : '−'}${Math.abs(+eqd.vs_0050_pct).toFixed(2)} pt`, null, 0, 4, 0.3, 3.0, WORLD_THEMES[4].css, 0, { T: 20.5, d: 2.8, y: 0.3 });
  }

  /* ── G. 粒子：沿「數據光軌」從核心流向 K 線空間（視覺效果）── */
  const flowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 1.15, 0.0), new THREE.Vector3(-0.9, 0.9, -1.2), new THREE.Vector3(0.0, 0.85, -2.6),
    new THREE.Vector3(0.6, 0.7, -4.0), new THREE.Vector3(-1.2, 0.6, -5.6), new THREE.Vector3(1.3, 0.55, -6.3),
  ], false, 'catmullrom', 0.5);
  const P_COUNT = 1400;
  const pPos = new Float32Array(P_COUNT * 3), pCol = new Float32Array(P_COUNT * 3);
  const pSeed = new Float32Array(P_COUNT), pSpd = new Float32Array(P_COUNT), pRad = new Float32Array(P_COUNT);
  for (let i = 0; i < P_COUNT; i++) { pSeed[i] = (i * 0.6180339887) % 1; pSpd[i] = 0.03 + ((i * 37) % 100) / 100 * 0.05; pRad[i] = 0.02 + ((i * 53) % 100) / 100 * 0.16; }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.022, map: makeParticleSpriteTexture(), vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(particles);
  let particleChecksum = 0;
  const _v = new THREE.Vector3();
  function paintParticles(th) {
    const a = new THREE.Color(th.a), b = new THREE.Color(th.b), c = new THREE.Color(th.c), o = new THREE.Color();
    for (let i = 0; i < P_COUNT; i++) {
      o.copy(i % 11 === 0 ? c : (i % 3 ? a : b));
      if (i >= 900) o.multiplyScalar(0.35);
      pCol[i * 3] = o.r; pCol[i * 3 + 1] = o.g; pCol[i * 3 + 2] = o.b;
    }
    pGeo.attributes.color.needsUpdate = true;
  }
  function updateParticles(t) {
    const pos = pGeo.attributes.position; let chk = 0;
    for (let i = 0; i < P_COUNT; i++) {
      let x, y, z;
      if (i < 600) {
        const u = (pSeed[i] + t * pSpd[i]) % 1; flowCurve.getPointAt(u, _v);
        const a = t * 1.6 + i * 2.3, r = pRad[i] * (0.4 + 0.6 * Math.sin(u * Math.PI));
        x = _v.x + Math.cos(a) * r; y = _v.y + Math.sin(a) * r; z = _v.z;
      } else if (i < 900) {
        // 核心周圍的軌道粒子
        const a = pSeed[i] * Math.PI * 2 + t * (0.3 + pSpd[i] * 4), r = 1.0 + pRad[i] * 3.5, tilt = (i % 5) * 0.5;
        x = CORE_POS.x + Math.cos(a) * r; z = CORE_POS.z + Math.sin(a) * r * Math.cos(tilt); y = CORE_POS.y + Math.sin(a) * r * Math.sin(tilt) * 0.5;
      } else {
        // 背景星塵（視差層）
        const a = pSeed[i] * Math.PI * 2 + t * 0.02, r = 5 + ((i * 29) % 100) / 100 * 6;
        x = Math.cos(a) * r; z = -4 + Math.sin(a) * r; y = -0.5 + ((i * 71) % 100) / 100 * 5;
      }
      pos.setXYZ(i, x, y, z); if ((i & 63) === 0) chk += x + y + z;
    }
    pos.needsUpdate = true; particleChecksum = Math.round(chk * 1000) / 1000;
  }

  /* ── H. 最上方細 HUD（2D）── */
  let hud = null;
  function buildHud() {
    if (!hudRoot) return;
    hudRoot.innerHTML = `<div class="wx-hud"><div class="wx-l"><span class="wx-k wx-date">回放時段</span><span class="wx-phase"></span></div><div class="wx-r"><span class="wx-k">帳戶淨值</span><span class="wx-eq"></span></div></div>`;
    hud = { phase: hudRoot.querySelector('.wx-phase'), date: hudRoot.querySelector('.wx-date'), eq: hudRoot.querySelector('.wx-eq'), root: hudRoot };
  }

  /* ── 狀態與時鐘 ── */
  let curStep = 0;
  let playing = !reducedMotion;
  let speed = 1;
  let stepElapsed = 0;
  let simTime = 0;
  let restMode = false;
  let idleStart = -1; // 16:30 播完後進入待機的時間點
  let jumpTransitionActive = false;
  const themeCol = { bg: new THREE.Color(), a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() };

  function applyTheme(stepIdx, mix = 1) {
    const to = WORLD_THEMES[stepIdx], from = WORLD_THEMES[Math.max(0, stepIdx - 1)];
    const f = stepIdx === 0 ? 1 : mix;
    const L = (key, out) => out.setHex(from[key]).lerp(new THREE.Color(to[key]), f);
    L('bg', themeCol.bg); L('a', themeCol.a); L('b', themeCol.b); L('c', themeCol.c);
    scene.background.copy(themeCol.bg); scene.fog.color.copy(themeCol.bg);
    coreUniforms.uA.value.copy(themeCol.a); coreUniforms.uB.value.copy(themeCol.b); coreUniforms.uC.value.copy(themeCol.c);
    shellMat.color.copy(themeCol.a); nucleusMat.color.copy(themeCol.c);
    gyroMats.forEach((m) => m.color.copy(themeCol.b)); shardMat.color.copy(themeCol.a);
    gateMats.forEach((m) => m.color.copy(themeCol.a)); tickMat.color.copy(themeCol.a);
    terrUniforms.uColor.value.copy(themeCol.a); rim.color.copy(themeCol.b);
    if (hud) { document.body.style.setProperty('--ac', to.css); hud.root.style.setProperty('--ac', to.css); } // 讓上方 HUD、控制列、背景一起換場景主色
  }

  function notifyHud(sp) {
    const m = computeReelStepMetrics(dayData, curStep, sp);
    if (hud) {
      const st = (dayData.steps || [])[curStep] || {};
      hud.phase.textContent = String(st.label || '').replace('・', ' ');
      if (hud.date) hud.date.textContent = `${dayData.date || ''} 回放`;
      hud.eq.innerHTML = `NT$ ${Number(m.dispEq || 0).toLocaleString('en-US')}<em>累積 ${m.dispRet >= 0 ? '+' : ''}${m.dispRet.toFixed(2)}%</em>`;
    }
    if (hooks.onHudUpdate) hooks.onHudUpdate(m, curStep, sp);
  }

  function applyStep(idx, instant = false, fromUserJump = false) {
    const prevStep = curStep;
    curStep = Math.max(0, Math.min(4, idx));
    idleStart = -1;
    stepElapsed = (instant || reducedMotion || (!playing && fromUserJump)) ? STEP_DUR[curStep] * 0.62 : 0;
    restMode = instant || reducedMotion || !playing;
    manualHold = false; camera.up.set(0, 1, 0);
    todayGrow = (curStep === 3 && playing && !restMode && prevStep !== 3) ? 0 : 1;
    activateChart(curStep);
    applyTheme(curStep, restMode ? 1 : 0);
    paintParticles(WORLD_THEMES[curStep]);
    panels.forEach((p) => { p.lastKey = ''; });
    updateFrame(true);
    notifyHud(curStep === 4 && restMode ? 1 : 0);
    if (hooks.onStep) hooks.onStep(curStep);
  }

  const _cp = new THREE.Vector3(), _cq = new THREE.Vector3(), _fwd = new THREE.Vector3(), _up = new THREE.Vector3();
  function placeCamera() {
    const g = BASE_START[curStep] + scriptTime(curStep, stepElapsed);
    const roll = sampleCam(g, _cp, _cq);
    // 視差：前景面板與鏡頭之間的微小呼吸
    // 16:30 待機：鏡頭以核心為中心小幅左右環繞（幅度小，面板維持可讀）
    if (curStep === 4 && idleStart >= 0) {
      const it = simTime - idleStart, ang = 0.1 * Math.sin(it * 0.22) * SMOOTH(it / 4);
      const dx = _cp.x - CORE_POS.x, dz = _cp.z - CORE_POS.z, c = Math.cos(ang), sn = Math.sin(ang);
      _cp.x = CORE_POS.x + dx * c + dz * sn; _cp.z = CORE_POS.z - dx * sn + dz * c;
      _cp.y += 0.06 * Math.sin(it * 0.17) * SMOOTH(it / 4);
    }
    // 手持感微漂移（由同一時鐘驅動，暫停即凍結）→ 前景與背景產生視差
    const ht = simTime;
    _cp.x += Math.sin(ht * 0.53) * 0.035 + Math.sin(ht * 1.31) * 0.008;
    _cp.y += Math.sin(ht * 0.41 + 1.3) * 0.025;
    _cp.z += Math.sin(ht * 0.37 + 2.1) * 0.02;
    camera.position.copy(_cp);
    _fwd.subVectors(_cq, _cp).normalize();
    _up.set(0, 1, 0).applyAxisAngle(_fwd, roll);
    camera.up.copy(_up);
    camera.lookAt(_cq);
    controls.target.copy(_cq);
  }

  function updateFrame(force = false) {
    const t = simTime;
    const s = curStep;
    const T = scriptTime(s, stepElapsed); // 劇本時間（換幕前放慢停留）
    // 主題在每幕前 1.2 秒內漸變
    applyTheme(s, restMode ? 1 : SMOOTH(T / 1.2));
    coreUniforms.uTime.value = t;
    // 多層獨立運動：每一層用不同轉軸、方向與速度，避免整團一起轉
    coreGroup.rotation.y = t * 0.16;
    coreGroup.rotation.z = Math.sin(t * 0.3) * 0.12;
    let oi = 0;
    coreGroup.children.forEach((ch) => {
      if (!(ch.isLine && ch.userData.orbit)) return;
      if (oi === 0) ch.rotation.y = -t * 0.42; else { ch.rotation.x = Math.sin(t * 0.21) * 0.5; ch.rotation.y = t * 0.27; }
      oi++;
    });
    gyros.forEach((g) => { g.pivot.quaternion.setFromAxisAngle(g.axis, t * g.spd); });
    shell.rotation.set(t * 0.05, -t * 0.09, 0);
    nucleus.scale.setScalar(1 + 0.18 * Math.sin(t * 2.1));
    ringGroup.rotation.y = -t * 0.06;           // 資料環：慢、反向，維持可讀
    gateGroup.rotation.z = t * 0.15;
    gateGroup.children.forEach((ch, i) => { if (ch.isMesh) ch.rotation.z = (i % 2 ? -1 : 1) * t * 0.11 * (i + 1); });
    // 視覺主次：K 線場景時核心退後
    const fadeTo = [1, 0.5, 0.35, 0.3, 1][s], fadeFrom = [1, 1, 0.5, 0.35, 0.3][s];
    coreUniforms.uFade.value = restMode ? fadeTo : fadeFrom + (fadeTo - fadeFrom) * SMOOTH(T / 1.4);
    updateShards(t);
    updateSurface(t);
    updateParticles(t);
    // 面板：依時段淡入，輕微漂浮（視差層）
    panels.forEach((p) => {
      const vis = s >= p.minStep && s <= p.maxStep;
      let appear = s === p.minStep && !restMode ? SMOOTH((T - p.delay + 0.1) / 0.8) : 1;
      if (s === p.maxStep && s < 4 && !restMode) appear *= 1 - SMOOTH((T - (p.hideAt != null ? p.hideAt : BASE_DUR[s] - 0.3)) / 0.28);
      p.mat.opacity = vis ? 0.97 * appear : 0;
      if (p.slabMat) { p.slabMat.opacity = vis ? 0.82 * appear : 0; p.edgeMat.opacity = vis ? 0.38 * appear : 0; }
      p.mesh.visible = vis && appear > 0.005;
      p.mesh.position.set(p.base.x, p.base.y + Math.sin(t * 0.6 + p.seed) * 0.03, p.base.z);
      if (p.mesh.visible) redrawPanel(p, s, s === p.minStep && !restMode ? clamp01((T - p.delay) / 1.6) : 1);
    });
    // 3D 大字：在指定時段內淡入淡出，帶輕微推移
    words.forEach((w) => {
      let a = 0;
      if (s === w.step) {
        if (restMode) a = 0;
        else a = SMOOTH((T - w.t0) / 0.35) * (1 - SMOOTH((T - w.t1) / 0.5));
      }
      w.mat.opacity = a; w.mesh.visible = a > 0.01;
      w.mesh.position.set(w.base.x - (T - w.t0) * 0.05, w.base.y, w.base.z);
    });
    chartGroup.visible = !(s === 0 && !restMode && T < 3.6);
    if (s === 3 && todayGrow < 1 && !restMode) setTodayGrow(clamp01((T - 0.8) / 1.4));
    if (!manualHold) placeCamera();
  }

  // 初始化
  buildRing(); buildAllCharts(); buildPanels(); buildWords(); buildHud();
  // 預熱：先把所有材質編譯、貼圖上傳到 GPU，第一次換幕時才不會卡一下
  function prewarm() {
    const hidden = [];
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try { renderer.compile(scene, camera); } catch (e) { /* 舊瀏覽器略過 */ }
    scene.traverse((o) => { const m = o.material; if (m && m.map && renderer.initTexture) renderer.initTexture(m.map); });
    // 幾何資料也先上傳：關掉視錐裁切畫一張 1×1 的離屏圖
    const culled = [];
    scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const rt = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null); rt.dispose();
    culled.forEach((o) => { o.frustumCulled = true; });
    hidden.forEach((o) => { o.visible = false; });
  }
  prewarm();
  updateSurface(0);
  applyStep(0, reducedMotion, false);

  const onResize = () => {
    const w = containerEl.clientWidth, h = containerEl.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); composer.setSize(w, h); bloom.setSize(w, h);
  };
  onResize();
  window.addEventListener('resize', onResize);

  let rafId = 0, lastNow = performance.now(), lastHudKey = '';
  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const rawDt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (!reducedMotion && playing) {
      const dt = rawDt * speed;
      if (curStep === 4 && stepElapsed >= STEP_DUR[4]) {
        simTime += dt; // 16:30 待機：劇本已播完，鏡頭停在終點緩慢擺動，環境動畫持續（暫停仍會凍結）
      } else {
        stepElapsed += dt; simTime += dt;
      }
      updateFrame();
      const settleP = curStep === 4 ? EASE_OUT(clamp01((scriptTime(4, stepElapsed) - 0.8) / 1.8)) : 0;
      const key = `${curStep}:${settleP.toFixed(2)}`;
      if (key !== lastHudKey) { lastHudKey = key; notifyHud(settleP); }
      if (stepElapsed >= STEP_DUR[curStep]) {
        if (curStep < 4) applyStep(curStep + 1, false, false);
        else if (idleStart < 0) { idleStart = simTime; stepElapsed = STEP_DUR[4]; notifyHud(1); }
      }
    }
    if (manualHold) controls.update();
    window.__REEL_DEBUG__ = {
      simTime: Number(simTime.toFixed(4)), stepElapsed: Number(stepElapsed.toFixed(4)), curStep, playing, speed, restMode,
      calls: renderer.info.render.calls, tris: renderer.info.render.triangles, surfaceChecksum, particleChecksum, todayGrow: Number(todayGrow.toFixed(3)), chartBars: chart ? chart.count : 0,
      cameraPos: [Number(camera.position.x.toFixed(3)), Number(camera.position.y.toFixed(3)), Number(camera.position.z.toFixed(3))],
    };
    renderer.info.reset();
    renderFrame();
  }
  // 測試用：跳到某幕的某一秒（暫停狀態），並回報可見面板是否完整在畫面內
  window.__REEL_SEEK__ = (step, sec) => {
    playing = false; if (hooks.onPlayState) hooks.onPlayState(false);
    applyStep(step, true, true);
    restMode = false; stepElapsed = Math.max(0, Math.min(STEP_DUR[step], sec)); simTime = STEP_START[step] + stepElapsed;
    panels.forEach((p) => { p.lastKey = ''; });
    if (step === 3) { todayGrow = 0; }
    updateFrame(true); camera.updateMatrixWorld();
  };
  const _pc = new THREE.Vector3();
  window.__REEL_FRAMING__ = () => panels.filter((p) => p.mesh.visible && p.mat.opacity > 0.3).map((p) => {
    let worst = 0;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      _pc.set(sx * p.w / 2, sy * p.h / 2, 0); p.mesh.localToWorld(_pc); _pc.project(camera);
      worst = Math.max(worst, Math.abs(_pc.x), Math.abs(_pc.y), _pc.z > 1 ? 9 : 0);
    });
    return { i: panels.indexOf(p), at: p.base.toArray().map((v) => +v.toFixed(2)), worst: Number(worst.toFixed(3)) };
  });
  rafId = requestAnimationFrame(tick);
  if (hooks.onReady) hooks.onReady();

  return {
    jump: (i, instant = false) => applyStep(i, instant, true),
    next: () => applyStep(Math.min(4, curStep + 1), false, true),
    prev: () => applyStep(Math.max(0, curStep - 1), false, true),
    getStep: () => curStep,
    // 只讀：目前幕內進度（給外框時間軸定位器用，不影響動畫）
    getProgress: () => ({ step: curStep, frac: curStep >= 4 ? 0 : Math.max(0, Math.min(1, stepElapsed / STEP_DUR[curStep])) }),
    setReducedMotion: (v) => { reducedMotion = !!v; if (reducedMotion) { playing = false; restMode = true; setTodayGrow(1); updateFrame(true); } },
    setPlaying: (v) => {
      const want = !!v; if (want === playing) return;
      playing = want;
      if (playing) {
        if (curStep === 4 && idleStart >= 0) { /* 待機中按播放：繼續 16:30 待機 */ }
        else if (restMode) applyStep(curStep, false, false);
        manualHold = false; lastNow = performance.now();
      }
      if (hooks.onPlayState) hooks.onPlayState(playing);
    },
    isPlaying: () => playing,
    setSpeed: (s) => { speed = s; },
    updateData: (nd) => { dayData = nd; lastHudKey = ''; buildRing(); buildAllCharts(); buildPanels(); buildWords(); prewarm(); applyStep(reducedMotion ? curStep : 0, reducedMotion, false); },
    destroy: () => { cancelAnimationFrame(rafId); window.removeEventListener('resize', onResize); controls.dispose(); renderer.dispose(); },
  };
}
