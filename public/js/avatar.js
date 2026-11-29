// Human avatars: a jointed skeleton (hips, knees, ankles, shoulders, elbows, neck)
// dressed with procedurally textured clothing, a painted face and hairstyles.
import * as THREE from 'three';
import { material, surface, getTextureQuality } from './textures.js';

export const SCHEMA = await (await fetch('/js/avatar-schema.json')).json();

const pick = a => a[Math.floor(Math.random() * a.length)];
export function randomAvatar() {
  const o = {};
  for (const [k, list] of Object.entries(SCHEMA.options)) o[k] = pick(list);
  for (const [k, list] of Object.entries(SCHEMA.colors)) o[k] = pick(list);
  if (Math.random() < 0.6) o.facial = 'none';
  if (Math.random() < 0.5) o.acc = 'none';
  return o;
}
/** Fill missing/unknown fields (e.g. avatars saved by an older version). */
export function normalizeAvatar(a = {}) {
  const o = {};
  for (const [k, list] of Object.entries(SCHEMA.options)) o[k] = list.includes(a[k]) ? a[k] : list[0];
  for (const [k, list] of Object.entries(SCHEMA.colors)) o[k] = list.includes(a[k]) ? a[k] : list[0];
  return o;
}

const BODY = {
  slim: { shoulder: 0.9, chest: 0.92, hip: 0.92, limb: 0.9 },
  average: { shoulder: 1, chest: 1, hip: 1, limb: 1 },
  athletic: { shoulder: 1.14, chest: 1.08, hip: 0.98, limb: 1.15 },
  curvy: { shoulder: 0.98, chest: 1.06, hip: 1.16, limb: 1.08 },
};
const HEIGHT = { short: 0.93, medium: 1, tall: 1.07 };

function shade(hex, k) {
  const c = new THREE.Color(hex); c.multiplyScalar(k);
  return '#' + c.getHexString();
}

// ---- Face texture (equirectangular, face centred at u = 0.25) ---------------
const faceCache = new Map();
function faceTexture(o) {
  const key = [o.skin, o.eyes, o.hairColor, o.facial, o.freckles].join('|');
  if (faceCache.has(key)) return faceCache.get(key);
  const W = 512, H = 256, k = getTextureQuality().size >= 512 ? 2 : 1, c = document.createElement('canvas'); c.width = W * k; c.height = H * k;
  const g = c.getContext('2d'); g.scale(k, k); // high-DPI face on desktops
  const skinImg = surface('skin', o.skin).map.image;
  g.fillStyle = g.createPattern(skinImg, 'repeat'); g.fillRect(0, 0, W, H);
  const cx = 128, cy = 128;
  const lipRed = new THREE.Color(shade(o.skin, 0.78)).lerp(new THREE.Color('#b3424a'), 0.35).getStyle();

  // cheeks
  for (const s of [-1, 1]) { const gr = g.createRadialGradient(cx + s * 36, cy + 16, 2, cx + s * 36, cy + 16, 20); gr.addColorStop(0, 'rgba(200,80,80,0.16)'); gr.addColorStop(1, 'rgba(200,80,80,0)'); g.fillStyle = gr; g.fillRect(cx + s * 36 - 20, cy - 4, 40, 40); }
  // nose shading + nostrils
  const ns = g.createLinearGradient(cx - 6, 0, cx + 6, 0); ns.addColorStop(0, 'rgba(0,0,0,0.10)'); ns.addColorStop(0.5, 'rgba(255,255,255,0.05)'); ns.addColorStop(1, 'rgba(0,0,0,0.10)');
  g.fillStyle = ns; g.fillRect(cx - 6, cy - 6, 12, 26);
  g.fillStyle = 'rgba(60,30,20,0.45)';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 4.5, cy + 19, 2.6, 1.6, 0, 0, Math.PI * 2); g.fill(); }
  // eyes
  for (const s of [-1, 1]) {
    const ex = cx + s * 22, ey = cy - 8;
    g.fillStyle = 'rgba(70,40,30,0.18)'; g.beginPath(); g.ellipse(ex, ey - 1, 12, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f4f1ec'; g.beginPath(); g.ellipse(ex, ey, 9.5, 5.4, 0, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.ellipse(ex, ey, 9.5, 5.4, 0, 0, Math.PI * 2); g.clip();
    const ir = g.createRadialGradient(ex, ey, 1, ex, ey, 5.2); ir.addColorStop(0, shade(o.eyes, 0.6)); ir.addColorStop(0.55, o.eyes); ir.addColorStop(1, shade(o.eyes, 0.45));
    g.fillStyle = ir; g.beginPath(); g.arc(ex, ey, 5.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b0807'; g.beginPath(); g.arc(ex, ey, 2.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(ex + 1.6, ey - 1.6, 1.1, 0, Math.PI * 2); g.fill();
    g.restore();
    g.strokeStyle = '#2a1a14'; g.lineWidth = 2.2; g.lineCap = 'round';
    g.beginPath(); g.ellipse(ex, ey + 0.5, 10, 6, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    g.lineWidth = 0.8; g.strokeStyle = 'rgba(60,30,20,0.35)';
    g.beginPath(); g.ellipse(ex, ey + 1.5, 9, 5, 0, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    g.strokeStyle = o.hairColor; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(ex - s * 9, ey - 10); g.quadraticCurveTo(ex + s * 2, ey - 15, ex + s * 12, ey - 11); g.stroke();
  }
  // lips
  g.fillStyle = lipRed;
  g.beginPath(); g.moveTo(cx - 13, cy + 31); g.quadraticCurveTo(cx - 5, cy + 26, cx, cy + 28); g.quadraticCurveTo(cx + 5, cy + 26, cx + 13, cy + 31); g.quadraticCurveTo(cx, cy + 33, cx - 13, cy + 31); g.fill();
  g.beginPath(); g.moveTo(cx - 12, cy + 31); g.quadraticCurveTo(cx, cy + 40, cx + 12, cy + 31); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(70,25,25,0.6)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(cx - 12, cy + 31); g.quadraticCurveTo(cx, cy + 33, cx + 12, cy + 31); g.stroke();
  if (o.freckles === 'yes') { g.fillStyle = 'rgba(120,60,30,0.45)'; for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 26; g.beginPath(); g.arc(cx + Math.cos(a) * r * 1.3, cy + 6 + Math.sin(a) * r * 0.45, 0.9 + Math.random() * 0.6, 0, Math.PI * 2); g.fill(); } }
  // facial hair
  const hc = new THREE.Color(o.hairColor), rgb = `${hc.r * 255 | 0},${hc.g * 255 | 0},${hc.b * 255 | 0}`;
  const dots = (n, area, alpha, size) => { for (let i = 0; i < n; i++) { const [x, y] = area(); g.fillStyle = `rgba(${rgb},${alpha * (0.5 + Math.random() * 0.5)})`; g.fillRect(x, y, size, size); } };
  const beardPath = () => { g.beginPath(); g.moveTo(cx - 46, cy + 10); g.quadraticCurveTo(cx - 44, cy + 56, cx, cy + 70); g.quadraticCurveTo(cx + 44, cy + 56, cx + 46, cy + 10); g.quadraticCurveTo(cx + 36, cy + 30, cx + 18, cy + 27); g.lineTo(cx - 18, cy + 27); g.quadraticCurveTo(cx - 36, cy + 30, cx - 46, cy + 10); g.closePath(); };
  if (o.facial === 'stubble' || o.facial === 'beard') {
    g.save(); beardPath(); g.clip();
    g.fillStyle = `rgba(${rgb},${o.facial === 'beard' ? 0.72 : 0.18})`; g.fillRect(0, 0, W, H);
    dots(o.facial === 'beard' ? 2500 : 1400, () => [cx - 55 + Math.random() * 110, cy + Math.random() * 75], o.facial === 'beard' ? 0.9 : 0.35, 1.1);
    g.restore();
  }
  if (o.facial === 'mustache' || o.facial === 'beard') {
    g.fillStyle = `rgba(${rgb},0.9)`;
    g.beginPath(); g.moveTo(cx - 16, cy + 30); g.quadraticCurveTo(cx - 8, cy + 20, cx, cy + 24); g.quadraticCurveTo(cx + 8, cy + 20, cx + 16, cy + 30); g.quadraticCurveTo(cx, cy + 27, cx - 16, cy + 30); g.fill();
  }
  if (o.facial === 'beard') { // keep lips visible
    g.fillStyle = lipRed; g.beginPath(); g.ellipse(cx, cy + 33, 10, 3.2, 0, 0, Math.PI * 2); g.fill();
  }

  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  faceCache.set(key, tex);
  return tex;
}

// ---- Geometry helpers -------------------------------------------------------
const geoCache = new Map();
const cached = (k, f) => { if (!geoCache.has(k)) geoCache.set(k, f()); return geoCache.get(k); };
function limbGeo(r, len) {
  return cached(`limb${r.toFixed(4)}:${len}`, () => { const g = new THREE.CapsuleGeometry(r, len, 6, 14); g.translate(0, -(len / 2 + r * 0.6), 0); return g; });
}
const lathe = (key, points) => cached(key, () => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 28));
const HIPS_PROFILE = [[0.02, -0.09], [0.1, -0.085], [0.15, -0.04], [0.163, 0.04], [0.155, 0.15]];
const CHEST_PROFILE = [[0.155, 0.13], [0.146, 0.2], [0.158, 0.3], [0.178, 0.4], [0.182, 0.47], [0.165, 0.52], [0.11, 0.56], [0.05, 0.58]];
const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
const joint = (parent, x, y, z = 0) => { const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j); return j; };
const plain = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });

/** Build a human avatar from customisation options. ~1.8 units tall. */
export function buildAvatar(input) {
  const o = normalizeAvatar(input);
  const B = BODY[o.body];
  const root = new THREE.Group();
  const rig = new THREE.Group(); root.add(rig);
  rig.scale.setScalar(HEIGHT[o.height]);

  const skin = material('skin', o.skin);
  const topKind = { tshirt: 'cotton', tank: 'cotton', hoodie: 'fleece', leather: 'leather', flannel: 'flannel' }[o.top];
  const top = material(topKind, o.top === 'leather' ? shade(o.topColor, 0.35) : o.topColor);
  const botKind = { jeans: 'denim', joggers: 'fleece', shorts: 'cotton', skirt: 'cotton' }[o.bottom];
  const bottom = material(botKind, o.bottomColor);
  const shoe = material(o.shoes === 'boots' ? 'leather' : 'cotton', o.shoes === 'boots' ? shade(o.shoeColor, 0.55) : o.shoeColor);
  const sole = plain(o.shoes === 'boots' ? '#1a1412' : '#f3f3f0', { roughness: 0.8 });
  const hairMat = material('hair', o.hairColor, { side: THREE.DoubleSide });

  // pelvis + legs
  const pelvis = joint(rig, 0, 0.92);
  const hips = mesh(lathe('hips', HIPS_PROFILE), bottom, pelvis);
  hips.scale.set(B.hip, 1, 0.66 * B.hip);
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = joint(pelvis, s * 0.088 * B.hip, -0.02);
    mesh(limbGeo(0.076 * B.limb, 0.3), o.bottom === 'skirt' ? skin : bottom, hip);
    if (o.bottom === 'shorts') mesh(cached('shortcuff', () => new THREE.CylinderGeometry(0.078, 0.074, 0.12, 16)), bottom, hip, 0, -0.3).scale.setScalar(B.limb);
    const knee = joint(hip, 0, -0.43);
    mesh(cached('kneeJ', () => new THREE.SphereGeometry(0.058, 14, 10)), o.bottom === 'jeans' || o.bottom === 'joggers' ? bottom : skin, knee).scale.setScalar(B.limb);
    mesh(limbGeo(0.052 * B.limb, 0.32), o.bottom === 'jeans' || o.bottom === 'joggers' ? bottom : skin, knee);
    if (o.bottom === 'joggers') mesh(cached('cuff', () => new THREE.TorusGeometry(0.05, 0.016, 8, 16)), bottom, knee, 0, -0.4).rotation.x = Math.PI / 2;
    const ankle = joint(knee, 0, -0.43);
    const tall = o.shoes !== 'sneakers';
    mesh(cached(`shoe${tall}`, () => { const g = new THREE.BoxGeometry(0.1, tall ? 0.15 : 0.08, 0.25); g.translate(0, tall ? -0.005 : -0.04, 0.045); return g; }), shoe, ankle);
    mesh(cached('sole', () => { const g = new THREE.BoxGeometry(0.108, 0.028, 0.262); g.translate(0, -0.085, 0.045); return g; }), sole, ankle);
    legs.push({ hip, knee, ankle });
  }
  if (o.bottom === 'skirt') {
    const m = bottom.clone(); m.side = THREE.DoubleSide;
    const sk = mesh(cached('skirt', () => new THREE.CylinderGeometry(0.16, 0.27, 0.36, 24, 1, true)), m, pelvis, 0, -0.14);
    sk.scale.set(B.hip, 1, 0.8 * B.hip);
  }

  // spine + chest
  const spine = joint(pelvis, 0, 0);
  const chest = mesh(lathe('chest', CHEST_PROFILE), top, spine);
  chest.scale.set(B.chest, 1, 0.64 * B.chest);
  const front = 0.104 * B.chest;
  if (o.top === 'hoodie') {
    mesh(cached('hood', () => new THREE.TorusGeometry(0.1, 0.045, 10, 20, Math.PI * 1.3)), top, spine, 0, 0.53, -0.06).rotation.set(Math.PI / 2 + 0.5, 0, Math.PI * 0.85);
    mesh(cached('pocket', () => new THREE.BoxGeometry(0.2, 0.1, 0.03)), top, spine, 0, 0.2, front - 0.005).rotation.x = -0.12;
    for (const s of [-1, 1]) mesh(cached('string', () => new THREE.CylinderGeometry(0.006, 0.006, 0.14, 6)), plain('#eeeeee'), spine, s * 0.035, 0.45, front + 0.012);
  }
  if (o.top === 'leather') {
    mesh(cached('tee', () => new THREE.BoxGeometry(0.075, 0.34, 0.02)), material('cotton', '#d9d9d9'), spine, 0, 0.32, front - 0.004).rotation.x = 0.06;
    for (const s of [-1, 1]) mesh(cached('lapel', () => new THREE.BoxGeometry(0.05, 0.16, 0.02)), top, spine, s * 0.07, 0.44, front).rotation.z = s * 0.35;
  }
  if (o.top === 'flannel') for (let i = 0; i < 4; i++) mesh(cached('btn', () => new THREE.SphereGeometry(0.009, 8, 6)), plain('#e8e0d0'), spine, 0, 0.18 + i * 0.09, front + 0.004 + (i > 1 ? 0.008 : 0));

  // neck + head
  mesh(cached('neck', () => new THREE.CylinderGeometry(0.048, 0.055, 0.12, 16)), skin, spine, 0, 0.6);
  if (o.neck === 'chain') mesh(cached('chain', () => new THREE.TorusGeometry(0.075, 0.008, 8, 32)), plain('#e8c25a', { metalness: 1, roughness: 0.25 }), spine, 0, 0.56, 0.025).rotation.x = Math.PI / 2 - 0.35;
  const neck = joint(spine, 0, 0.64);
  const head = joint(neck, 0, 0.095);
  const headMat = new THREE.MeshStandardMaterial({ map: faceTexture(o), normalMap: surface('skin', o.skin).normalMap, roughness: 0.6 });
  mesh(cached('skull', () => new THREE.SphereGeometry(0.115, 40, 28)), headMat, head).scale.set(0.92, 1.1, 1);
  const nose = mesh(cached('nose', () => new THREE.SphereGeometry(0.016, 12, 10)), skin, head, 0, -0.004, 0.112); nose.scale.set(0.85, 1.5, 1.1); nose.rotation.x = -0.35;
  for (const s of [-1, 1]) mesh(cached('ear', () => new THREE.SphereGeometry(0.026, 10, 8)), skin, head, s * 0.103, -0.002, -0.008).scale.set(0.32, 0.85, 0.6);
  buildHair(o, head, hairMat);
  buildHeadwear(o, head);

  // arms
  const arms = [];
  const longSleeve = ['hoodie', 'leather', 'flannel'].includes(o.top);
  for (const s of [-1, 1]) {
    const shoulder = joint(spine, s * 0.205 * B.shoulder, 0.49);
    if (o.top !== 'tank') mesh(cached('delt', () => new THREE.SphereGeometry(0.054, 14, 10)), top, shoulder, -s * 0.01, -0.01).scale.setScalar(B.limb);
    mesh(limbGeo(0.048 * B.limb, 0.2), o.top === 'tank' ? skin : top, shoulder);
    const elbow = joint(shoulder, 0, -0.29);
    mesh(cached('elbowJ', () => new THREE.SphereGeometry(0.044, 12, 8)), longSleeve ? top : skin, elbow).scale.setScalar(B.limb);
    mesh(limbGeo(0.04 * B.limb, 0.18), longSleeve ? top : skin, elbow);
    const wrist = joint(elbow, 0, -0.26);
    mesh(cached('hand', () => new THREE.SphereGeometry(0.045, 12, 10)), skin, wrist, 0, -0.04).scale.set(0.75, 1.15, 0.5);
    mesh(cached('thumb', () => new THREE.CapsuleGeometry(0.012, 0.03, 4, 6)), skin, wrist, -s * 0.03, -0.03, 0.02).rotation.z = s * 0.6;
    if (o.band === 'both wrists' || (o.band === 'one wrist' && s === 1)) mesh(cached('band', () => new THREE.TorusGeometry(0.043, 0.012, 8, 20)), new THREE.MeshBasicMaterial({ color: o.glowColor }), wrist, 0, 0.02).rotation.x = Math.PI / 2;
    arms.push({ shoulder, elbow, wrist, side: s });
  }

  root.traverse(o => { if (o.isMesh) o.castShadow = true; }); // used when the tier has shadows
  root.add(contactShadow());
  root.userData = { rig, pelvis, spine, neck, head, legs, armL: arms[0], armR: arms[1], emote: null, emoteT: 0, style: Math.floor(Math.random() * 3) };
  return root;
}

let shadowMesh = null;
function contactShadow() {
  if (!shadowMesh) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(0.9, 0.9); geo.rotateX(-Math.PI / 2);
    shadowMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    shadowMesh.position.y = 0.015; shadowMesh.renderOrder = 1;
  }
  return shadowMesh.clone();
}

function buildHair(o, head, mat) {
  const R = 0.118;
  const cap = (theta, scale = 1.06, tilt = -0.32) => {
    const m = mesh(cached(`cap${theta.toFixed(3)}:${scale}`, () => new THREE.SphereGeometry(R * scale, 32, 16, 0, Math.PI * 2, 0, theta)), mat, head, 0, 0.012, -0.004);
    m.scale.set(0.95, 1.1, 1.03); m.rotation.x = tilt; return m;
  };
  switch (o.hair) {
    case 'bald': return;
    case 'buzz': cap(Math.PI * 0.42, 1.015); return;
    case 'short': cap(Math.PI * 0.46, 1.06, -0.45); return;
    case 'quiff': { cap(Math.PI * 0.44, 1.06, -0.5); const q = mesh(cached('quiff', () => new THREE.SphereGeometry(0.06, 16, 12)), mat, head, 0, 0.11, 0.06); q.scale.set(1.5, 0.7, 1.1); q.rotation.x = -0.5; return; }
    case 'long': {
      cap(Math.PI * 0.5, 1.07, -0.5);
      mesh(cached('longback', () => new THREE.CylinderGeometry(R * 1.04, R * 1.25, 0.34, 24, 1, true, Math.PI * 0.42, Math.PI * 1.16)), mat, head, 0, -0.12, -0.012).scale.set(0.95, 1, 0.95);
      return;
    }
    case 'ponytail': {
      cap(Math.PI * 0.5, 1.05, -0.55);
      mesh(cached('tie', () => new THREE.SphereGeometry(0.03, 10, 8)), mat, head, 0, 0.05, -0.12);
      mesh(cached('tail', () => { const g = new THREE.CapsuleGeometry(0.035, 0.22, 6, 10); g.translate(0, -0.13, 0); return g; }), mat, head, 0, 0.05, -0.13).rotation.x = 0.35;
      return;
    }
    case 'bun': cap(Math.PI * 0.5, 1.05, -0.55); mesh(cached('bun', () => new THREE.SphereGeometry(0.058, 16, 12)), mat, head, 0, 0.12, -0.08); return;
    case 'curly': {
      const g = cached('curly', () => {
        const geo = new THREE.SphereGeometry(R * 1.3, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.56);
        const p = geo.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + 0.06 * Math.sin(v.x * 140) * Math.sin(v.y * 150) * Math.sin(v.z * 130)); p.setXYZ(i, v.x, v.y, v.z); }
        geo.computeVertexNormals(); return geo;
      });
      mesh(g, mat, head, 0, 0.015, -0.02).rotation.x = -0.42;
    }
  }
}

function buildHeadwear(o, head) {
  const R = 0.118;
  if (o.acc === 'sunglasses') {
    const lens = plain('#0d0d12', { metalness: 0.9, roughness: 0.08 }), frame = plain('#111', { roughness: 0.4 });
    for (const s of [-1, 1]) { const l = mesh(cached('lens', () => new THREE.CircleGeometry(0.03, 20)), lens, head, s * 0.042, 0.018, 0.112); l.rotation.y = s * 0.28; l.scale.set(1.2, 0.85, 1); }
    mesh(cached('bridge', () => new THREE.BoxGeometry(0.03, 0.007, 0.007)), frame, head, 0, 0.026, 0.118);
    for (const s of [-1, 1]) mesh(cached('temple', () => new THREE.BoxGeometry(0.006, 0.007, 0.12)), frame, head, s * 0.1, 0.022, 0.05);
  }
  if (o.acc === 'headphones') {
    const m = plain('#1b1b22', { roughness: 0.35, metalness: 0.4 });
    mesh(cached('hpband', () => new THREE.TorusGeometry(0.128, 0.013, 8, 32, Math.PI)), m, head);
    for (const s of [-1, 1]) {
      mesh(cached('cup', () => new THREE.CylinderGeometry(0.045, 0.045, 0.035, 20)), m, head, s * 0.115, -0.005).rotation.z = Math.PI / 2;
      mesh(cached('cupglow', () => new THREE.TorusGeometry(0.03, 0.005, 6, 20)), new THREE.MeshBasicMaterial({ color: o.glowColor }), head, s * 0.134, -0.005).rotation.y = Math.PI / 2;
    }
  }
  if (o.acc === 'cap') {
    const m = material('cotton', o.topColor === '#f2f2f2' ? '#16161c' : o.topColor);
    const dome = mesh(cached('capdome', () => new THREE.SphereGeometry(R * 1.1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5)), m, head, 0, 0.03); dome.scale.set(0.96, 0.92, 1.02); dome.rotation.x = -0.12;
    const brim = mesh(cached('brim', () => new THREE.CylinderGeometry(0.09, 0.09, 0.01, 24, 1, false, -Math.PI / 2, Math.PI)), m, head, 0, 0.045, 0.085); brim.rotation.x = 0.12;
  }
  if (o.acc === 'beanie') {
    const m = material('knit', o.topColor);
    const dome = mesh(cached('beanie', () => new THREE.SphereGeometry(R * 1.12, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)), m, head, 0, 0.03, -0.006); dome.scale.set(0.96, 1.08, 1.02); dome.rotation.x = -0.2;
    const fold = mesh(cached('fold', () => new THREE.TorusGeometry(R * 1.06, 0.02, 8, 32)), m, head, 0, 0.03, -0.01); fold.rotation.x = Math.PI / 2 - 0.2; fold.scale.set(0.97, 1.03, 1);
  }
}

/** Name tag sprite floating above an avatar. */
export function nameTag(text, color = '#ffffff') {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = 'bold 44px system-ui, sans-serif';
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w; c.height = 64;
  g.font = 'bold 44px system-ui, sans-serif';
  g.fillStyle = 'rgba(10,6,24,0.7)';
  g.beginPath();
  if (g.roundRect) g.roundRect(0, 0, w, 64, 32); else g.rect(0, 0, w, 64); // older Safari
  g.fill();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set((w / 64) * 0.3, 0.3, 1);
  s.position.y = 2.2;
  s.renderOrder = 10;
  return s;
}

export function playEmote(avatar, name) {
  avatar.userData.emote = name;
  avatar.userData.emoteT = 0;
}

// ---- Animation ----------------------------------------------------------------
function pose(u) {
  u.rig.position.y = 0; u.rig.rotation.set(0, 0, 0);
  u.pelvis.position.y = 0.92; u.pelvis.rotation.set(0, 0, 0);
  u.spine.rotation.set(0, 0, 0); u.neck.rotation.set(0, 0, 0); u.head.rotation.set(0, 0, 0);
  for (const l of u.legs) { l.hip.rotation.set(0, 0, 0); l.knee.rotation.set(0, 0, 0); l.ankle.rotation.set(0, 0, 0); }
  for (const a of [u.armL, u.armR]) { a.shoulder.rotation.set(0, 0, a.side * 0.1); a.elbow.rotation.set(-0.18, 0, 0); a.wrist.rotation.set(0, 0, 0); }
}
// raise an arm out to the side (positive = away from the body, for either arm)
const armSide = (a, v) => { a.shoulder.rotation.z = a.side * v; };

/**
 * Per-frame animation. `beat` is the continuous beat counter from the show
 * clock, so every avatar on every screen grooves on the same downbeat.
 */
export function animateAvatar(avatar, dt, beat, moving, energy = 1) {
  const u = avatar.userData;
  pose(u);
  const ph = beat % 1, hit = Math.pow(1 - ph, 3);
  const bob = hit * 0.22 * Math.min(1.3, energy);
  const { armL, armR } = u;

  if (moving) {
    const w = (performance.now() / 1000) * 9;
    u.legs[0].hip.rotation.x = Math.sin(w) * 0.55; u.legs[1].hip.rotation.x = -Math.sin(w) * 0.55;
    u.legs[0].knee.rotation.x = Math.max(0, -Math.sin(w + 0.6)) * 0.9; u.legs[1].knee.rotation.x = Math.max(0, Math.sin(w + 0.6)) * 0.9;
    armL.shoulder.rotation.x = -Math.sin(w) * 0.45; armR.shoulder.rotation.x = Math.sin(w) * 0.45;
    armL.elbow.rotation.x = armR.elbow.rotation.x = -0.45;
    u.pelvis.position.y = 0.92 + Math.abs(Math.cos(w)) * 0.025;
    u.spine.rotation.y = Math.sin(w) * 0.08;
  } else {
    // groove: knees bend on every beat, head nods, arms depend on personal style
    for (const l of u.legs) { l.hip.rotation.x = -bob * 0.7; l.knee.rotation.x = bob * 1.4; l.ankle.rotation.x = -bob * 0.7; }
    u.pelvis.position.y = 0.92 - bob * 0.09;
    u.spine.rotation.x = bob * 0.25;
    u.head.rotation.x = Math.sin(beat * Math.PI * 2) * 0.12 * energy;
    u.pelvis.rotation.y = Math.sin(beat * Math.PI) * 0.12 * energy;
    if (energy > 0.85 && u.style === 0) { armSide(armR, 0.2); armR.shoulder.rotation.x = -2.6 - bob * 0.5; armR.elbow.rotation.x = -0.4; }
    else if (energy > 0.85 && u.style === 1) { for (const a of [armL, armR]) { armSide(a, 0.5); a.shoulder.rotation.x = -2.5 + Math.sin(beat * Math.PI) * 0.3 * a.side; a.elbow.rotation.x = -0.3; } }
    else { for (const a of [armL, armR]) { a.shoulder.rotation.x = -0.35 - bob * 0.6; a.elbow.rotation.x = -1.1 - bob * 0.4; } }
  }

  if (u.emote) {
    u.emoteT += dt;
    const t = u.emoteT;
    switch (u.emote) {
      case 'dance':
        u.pelvis.rotation.y = Math.sin(beat * Math.PI) * 0.5;
        u.pelvis.position.y = 0.92 - Math.abs(Math.sin(beat * Math.PI)) * 0.08;
        for (const l of u.legs) l.knee.rotation.x = Math.abs(Math.sin(beat * Math.PI)) * 0.6;
        armSide(armL, 0.6); armSide(armR, 0.6);
        armL.shoulder.rotation.x = -2.6 + Math.sin(beat * Math.PI * 2) * 0.5; armR.shoulder.rotation.x = -2.6 - Math.sin(beat * Math.PI * 2) * 0.5;
        armL.elbow.rotation.x = armR.elbow.rotation.x = -0.5;
        if (t > 4) u.emote = null; break;
      case 'wave':
        armSide(armR, 2.5); armR.elbow.rotation.z = Math.sin(t * 12) * 0.5; armR.elbow.rotation.x = -0.3;
        u.head.rotation.z = -0.1;
        if (t > 2) u.emote = null; break;
      case 'cheer':
        armSide(armL, 2.75); armSide(armR, 2.75);
        u.rig.position.y = Math.abs(Math.sin(t * 8)) * 0.35;
        for (const l of u.legs) l.knee.rotation.x = 0.4 - Math.abs(Math.sin(t * 8)) * 0.4;
        if (t > 2) u.emote = null; break;
      case 'heart':
        for (const a of [armL, armR]) { a.shoulder.rotation.x = -2.7; armSide(a, 0.35); a.elbow.rotation.x = -1.3; a.elbow.rotation.z = -a.side * 0.6; }
        u.head.rotation.x = -0.15;
        if (t > 2.2) u.emote = null; break;
      case 'spin':
        u.rig.rotation.y = t * 11;
        armSide(armL, 1.4); armSide(armR, 1.4);
        if (t > 1.5) u.emote = null; break;
      case 'laugh': // lean back, shoulders shaking, hand on belly
        u.spine.rotation.x = -0.25 + Math.sin(t * 28) * 0.04; u.head.rotation.x = -0.35;
        armL.shoulder.rotation.x = -0.6; armL.elbow.rotation.x = -1.6; armSide(armL, -0.1);
        armR.shoulder.rotation.x = -0.5; armR.elbow.rotation.x = -1.5;
        u.pelvis.position.y = 0.92 + Math.abs(Math.sin(t * 14)) * 0.02;
        if (t > 2) u.emote = null; break;
      case 'clap': {
        const c = Math.abs(Math.sin(t * 10));
        for (const a of [armL, armR]) { a.shoulder.rotation.x = -1.25; armSide(a, -0.35 + c * 0.3); a.elbow.rotation.x = -0.9; }
        if (t > 2) u.emote = null; break;
      }
      case 'shock': // hands on head
        for (const a of [armL, armR]) { armSide(a, 2.3); a.elbow.rotation.z = -a.side * 1.9; }
        u.spine.rotation.x = -0.15; u.head.rotation.x = -0.2;
        u.rig.position.y = t < 0.25 ? Math.sin(t / 0.25 * Math.PI) * 0.12 : 0;
        if (t > 2) u.emote = null; break;
      case 'sad':
        u.head.rotation.x = 0.55; u.spine.rotation.x = 0.25;
        for (const a of [armL, armR]) { armSide(a, -0.05); a.elbow.rotation.x = -0.1; }
        u.pelvis.position.y = 0.9;
        if (t > 2.4) u.emote = null; break;
      case 'facepalm':
        armR.shoulder.rotation.x = -1.9; armSide(armR, -0.35); armR.elbow.rotation.x = -1.9;
        u.head.rotation.x = 0.35; u.head.rotation.y = Math.sin(t * 4) * 0.15;
        if (t > 2) u.emote = null; break;
      case 'thumbs':
        armR.shoulder.rotation.x = -1.4; armR.elbow.rotation.x = -0.9; armSide(armR, 0.15);
        u.head.rotation.x = Math.sin(t * 8) * 0.12;
        if (t > 1.6) u.emote = null; break;
      case 'react': // quick happy hop
        u.rig.position.y = t < 0.4 ? Math.sin(t / 0.4 * Math.PI) * 0.18 : 0;
        armSide(armR, 0.5 + Math.sin(Math.min(1, t * 3) * Math.PI) * 1.4);
        if (t > 1) u.emote = null; break;
    }
  }
}

export const OPTIONS = SCHEMA.options;
export const COLORS = SCHEMA.colors;
