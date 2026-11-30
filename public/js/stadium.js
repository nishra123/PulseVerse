// Stadium bowl: two raked seating tiers with an animated crowd, phone lights,
// a scrolling LED ribbon board, floodlight towers, line-array speakers,
// a front-of-stage barricade, textured floor and a night-sky dome.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { material, getTextureQuality } from './textures.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const GAP = 1.05;
/** Runway geometry shared with the stage, the barriers and player collision (world units). */
export const RUNWAY = { W: 3.7, R_MAIN: 24.4, B_Z: 14, B_R: 7, HALF: 2.3, B_STAGE_R: 5.5, H: 2 }; // H = stage, runway and B-stage height (m)                 // radians left open behind the stage (stage faces +z from z=-32)
const PHI_START = Math.PI + GAP / 2, PHI_LEN = Math.PI * 2 - GAP;

function tierProfile(r0, y0, rows, tread, rise) {
  const pts = [new THREE.Vector2(r0 - 0.5, 0), new THREE.Vector2(r0 - 0.5, y0)];
  for (let i = 0; i < rows; i++) {
    const r = r0 + i * tread, y = y0 + i * rise;
    pts.push(new THREE.Vector2(r, y), new THREE.Vector2(r + tread, y), new THREE.Vector2(r + tread, y + rise));
  }
  const last = pts[pts.length - 1];
  pts.push(new THREE.Vector2(last.x + 1.5, last.y), new THREE.Vector2(last.x + 1.5, 0));
  return pts;
}

export class Stadium {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.mobile = !!opts.mobile;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.buildSky();
    this.buildFloor();
    this.buildStands();
    this.buildCrowd(this.mobile ? 900 : 2600);
    this.buildRibbon();
    this.buildFloodlights();
    this.buildBarrier();
    this.ribbonText = '';
  }

  buildSky() {
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#02010a'); gr.addColorStop(0.55, '#0b0a2e'); gr.addColorStop(0.8, '#2a1747'); gr.addColorStop(1, '#3a1d3f');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -1;
    this.group.add(sky);
    // stars + a faint city glow on the horizon
    const n = 1800, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(380);
      v.y = Math.abs(v.y) * 0.9 + 40;
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.group.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 1.1, fog: false, transparent: true, opacity: 0.8 })));
  }

  buildFloor() {
    // event flooring over the pitch, concrete around it
    const tiles = material('floor', '#1d1d22', { roughness: 0.55, metalness: 0.15, size: getTextureQuality().floor });
    const field = new THREE.Mesh(new THREE.CircleGeometry(56, 96), tiles);
    field.rotation.x = -Math.PI / 2;
    field.receiveShadow = true;
    this.group.add(field);
    this.field = field;
    const apron = material('concrete', '#3b3a40', { repeat: [30, 4] });
    const ring = new THREE.Mesh(new THREE.RingGeometry(56, 70, 72, 1), apron);
    ring.rotation.x = -Math.PI / 2; ring.position.y = -0.01; ring.receiveShadow = true;
    this.group.add(ring);
  }

  /** Ultra: a real mirror under a semi-transparent tiled floor -> polished floor reflecting the show. */
  setReflections(on, renderer) {
    if (on && !this.mirror) {
      const size = new THREE.Vector2(); renderer.getDrawingBufferSize(size);
      this.mirror = new Reflector(new THREE.CircleGeometry(56, 96), { textureWidth: Math.min(1024, size.x * 0.5), textureHeight: Math.min(1024, size.y * 0.5), color: 0x5a5a66, clipBias: 0.003 });
      this.mirror.rotation.x = -Math.PI / 2; this.mirror.position.y = -0.02;
      this.group.add(this.mirror);
    }
    if (this.mirror) this.mirror.visible = on;
    const m = this.field.material;
    m.transparent = on; m.opacity = on ? 0.8 : 1; m.depthWrite = true; m.needsUpdate = true;
  }

  buildStands() {
    const concrete = material('concrete', '#56545c');
    concrete.side = THREE.DoubleSide;
    const lower = new THREE.Mesh(new THREE.LatheGeometry(tierProfile(60, 1.2, 14, 2.1, 1.05), 96, PHI_START, PHI_LEN), concrete);
    const upper = new THREE.Mesh(new THREE.LatheGeometry(tierProfile(93, 21, 14, 2.1, 1.35), 96, PHI_START, PHI_LEN), concrete);
    this.group.add(lower, upper);
    this.rows = [];
    for (let i = 0; i < 14; i++) this.rows.push({ r: 60 + i * 2.1 + 1.05, y: 1.2 + i * 1.05 });
    for (let i = 0; i < 14; i++) this.rows.push({ r: 93 + i * 2.1 + 1.05, y: 21 + i * 1.35 });
    // coloured seat rows (team-colour bands)
    const seatColors = ['#1d3b8f', '#22264f', '#7a1c33'];
    for (let i = 0; i < this.rows.length; i++) {
      const { r, y } = this.rows[i];
      const geo = new THREE.CylinderGeometry(r + 0.6, r + 0.6, 0.5, 96, 1, true, PHI_START, PHI_LEN);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: seatColors[Math.floor(i / 5) % 3], roughness: 0.7, side: THREE.DoubleSide }));
      m.position.y = y + 0.3;
      this.group.add(m);
    }
    // roof canopy over the upper tier
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(132, 118, 3, 96, 1, true, PHI_START, PHI_LEN), new THREE.MeshStandardMaterial({ color: '#1a1a22', metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide }));
    roof.position.y = 48;
    this.group.add(roof);
  }

  buildCrowd(count) {
    const body = new THREE.CapsuleGeometry(0.28, 0.75, 3, 6); body.translate(0, 0.65, 0);
    const head = new THREE.SphereGeometry(0.2, 8, 6); head.translate(0, 1.42, 0);
    const geo = mergeGeometries([body, head]);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const palette = ['#e8e8e8', '#141418', '#b8282f', '#2d4fd6', '#f2b632', '#2f7d4a', '#7b5cff', '#ff6aa8', '#5b5f66', '#c68b62'].map(c => new THREE.Color(c));
    this.fans = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const row = this.rows[Math.floor(Math.random() * this.rows.length)];
      const phi = PHI_START + 0.04 + Math.random() * (PHI_LEN - 0.08);
      const x = Math.sin(phi) * row.r, z = Math.cos(phi) * row.r;
      const face = Math.atan2(0 - x, -20 - z); // look toward the stage
      const fan = { x, y: row.y, z, rot: face, phase: Math.random(), hype: 0.4 + Math.random() * 0.8, scale: 0.9 + Math.random() * 0.2 };
      this.fans.push(fan);
      q.setFromAxisAngle(up, face);
      m4.compose(new THREE.Vector3(x, row.y, z), q, new THREE.Vector3(fan.scale, fan.scale, fan.scale));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, palette[Math.floor(Math.random() * palette.length)]);
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.crowd = mesh;
    this.group.add(mesh);

    // phone flashlights (one per ~3 fans)
    const lights = this.fans.filter((_, i) => i % 3 === 0);
    const pos = new Float32Array(lights.length * 3);
    lights.forEach((f, i) => pos.set([f.x * 0.995, f.y + 2.0, f.z * 0.995], i * 3));
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.phones = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#fff6dc', size: 0.9, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.group.add(this.phones);
  }

  buildRibbon() {
    // scrolling LED ribbon board on the upper-tier fascia
    const c = document.createElement('canvas'); c.width = 2048; c.height = 64;
    this.ribbonCanvas = c; this.ribbonCtx = c.getContext('2d');
    this.ribbonTex = new THREE.CanvasTexture(c); this.ribbonTex.colorSpace = THREE.SRGBColorSpace;
    this.ribbonTex.wrapS = THREE.RepeatWrapping; this.ribbonTex.repeat.set(-4, 1); // seen from inside the bowl
    const geo = new THREE.CylinderGeometry(92.2, 92.2, 2.2, 128, 1, true, PHI_START, PHI_LEN);
    this.ribbonMat = new THREE.MeshBasicMaterial({ map: this.ribbonTex, side: THREE.BackSide });
    const ribbon = new THREE.Mesh(geo, this.ribbonMat);
    ribbon.position.y = 19.4;
    this.group.add(ribbon);
    this.drawRibbon('PULSEVERSE  •  THE CONCERT WHERE THE WHOLE WORLD SHOWS UP', '#00e5ff');
  }

  drawRibbon(text, color) {
    const g = this.ribbonCtx;
    g.fillStyle = '#050308'; g.fillRect(0, 0, 2048, 64);
    g.font = 'bold 40px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillStyle = color;
    const unit = text + '   •   ', w = g.measureText(unit).width, n = Math.max(1, Math.round(2048 / w));
    g.save(); g.scale(2048 / (n * w), 1); // whole number of repeats -> seamless wrap
    for (let i = 0; i < n; i++) g.fillText(unit, i * w, 34);
    g.restore();
    this.ribbonTex.needsUpdate = true;
  }

  buildFloodlights() {
    this.floods = [];
    const steel = material('metal', '#8a8d96');
    for (const a of [-0.55, 0.55, Math.PI - 1.15, -(Math.PI - 1.15)]) {
      const x = Math.sin(a) * 128, z = Math.cos(a) * 128;
      const tower = new THREE.Group(); tower.position.set(x, 0, z); tower.rotation.y = Math.atan2(-x, -z);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 62, 10), steel); mast.position.y = 31; tower.add(mast);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 1), steel); frame.position.set(0, 64, 0); frame.rotation.x = 0.35; tower.add(frame);
      const lampMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      for (let i = 0; i < 12; i++) {
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.8, 12), lampMat);
        lamp.position.set(-5 + (i % 4) * 3.3, 61.8 + Math.floor(i / 4) * 2.4, 0.9); lamp.rotation.x = 0.35;
        tower.add(lamp);
      }
      const beam = new THREE.Mesh(new THREE.ConeGeometry(18, 120, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#cfd8ff', transparent: true, opacity: 0.03, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.set(0, 30, 52); beam.rotation.x = -1.05;
      tower.add(beam);
      this.group.add(tower);
      this.floods.push({ lampMat, beam });
    }
  }

  buildBarrier() {
    // steel crowd barricade: arc in front of the main stage (open where the runway
    // passes through), along both sides of the runway, and round the B-stage
    const steel = material('metal', '#9a9ca4');
    const pieces = [];
    const run = (pts) => {
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i];
        const post = new THREE.BoxGeometry(0.12, 1.15, 0.12); post.translate(x, 0.58, z); pieces.push(post);
        if (i === pts.length - 1) break;
        const [x2, z2] = pts[i + 1], len = Math.hypot(x2 - x, z2 - z);
        for (const h of [1.1, 0.25]) {
          const rail = new THREE.CylinderGeometry(0.04, 0.04, len, 6); rail.rotateZ(Math.PI / 2);
          rail.rotateY(-Math.atan2(z2 - z, x2 - x)); rail.translate((x + x2) / 2, h, (z + z2) / 2); pieces.push(rail);
        }
      }
    };
    const arc = (cx, cz, r, a0, a1, step = 1.6) => {
      const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * r / step)), out = [];
      for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); out.push([cx + Math.sin(a) * r, cz + Math.cos(a) * r]); }
      return out;
    };
    const { W, R_MAIN, B_Z, B_R } = RUNWAY;
    const gap = Math.asin(W / R_MAIN);
    run(arc(0, -32, R_MAIN, -Math.PI / 2, -gap));                     // main arc, left part
    run(arc(0, -32, R_MAIN, gap, Math.PI / 2));                       // main arc, right part
    const zJoin = -32 + Math.cos(gap) * R_MAIN, bJoin = Math.asin(W / B_R), zB = B_Z - Math.cos(bJoin) * B_R;
    for (const sx of [-1, 1]) { const pts = []; for (let z = zJoin; z < zB; z += 1.8) pts.push([sx * W, z]); pts.push([sx * W, zB]); run(pts); }
    run(arc(0, B_Z, B_R, Math.PI - bJoin, -(Math.PI - bJoin)));       // round the far side of the B-stage
    this.group.add(new THREE.Mesh(mergeGeometries(pieces), steel));
  }

  update(dt, show, energy, t, colA, colB, nowPlaying) {
    const sec = show.section, ph = show.beat % 1, hit = Math.pow(1 - ph, 3);
    // crowd: jump on the beat during high energy, sway otherwise (update a slice per frame on phones)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    const n = this.fans.length, step = this.mobile ? 3 : 1, start = this.mobile ? Math.floor(t * 60) % 3 : 0;
    for (let i = start; i < n; i += step) {
      const f = this.fans[i];
      const beatHit = Math.pow(1 - ((show.beat + f.phase * 0.15) % 1), 3);
      const jump = sec.energy >= 1 ? beatHit * 0.55 * f.hype : beatHit * 0.12 * f.hype;
      f.jy = jump; // wristbands follow the jump
      q.setFromAxisAngle(up, f.rot + Math.sin(t * 1.3 + f.phase * 6) * 0.15 * (sec.energy < 0.6 ? 1 : 0.3));
      p.set(f.x, f.y + jump, f.z); s.setScalar(f.scale);
      this.crowd.setMatrixAt(i, m4.compose(p, q, s));
    }
    this.crowd.instanceMatrix.needsUpdate = true;

    // phone lights come out for the chill moments
    const chill = ['Breakdown', 'Intro', 'Outro', 'Zero Gravity'].includes(sec.name);
    const target = chill ? 0.9 : 0;
    this.phones.material.opacity += (target - this.phones.material.opacity) * Math.min(1, dt * 1.5);
    this.phones.rotation.y = Math.sin(t * 0.6) * 0.004;

    // stadium floodlights are on only between shows
    const floodOn = sec.intermission ? 1 : 0.06 + hit * 0.04 * sec.energy;
    for (const f of this.floods) { f.lampMat.color.setScalar(floodOn); f.beam.material.opacity = sec.intermission ? 0.06 : 0.008; }

    // ribbon board
    this.ribbonTex.offset.x += dt * 0.012;
    const text = nowPlaying ? `NOW PLAYING  ${nowPlaying.toUpperCase()}` : `PULSEVERSE  •  ${sec.name.toUpperCase()}`;
    const col = '#' + colB.getHexString();
    if (text !== this.ribbonText || (t - (this.ribbonAt || 0) > 4 && col !== this.ribbonCol)) { this.ribbonText = text; this.ribbonCol = col; this.ribbonAt = t; this.drawRibbon(text, col); }
  }
}
