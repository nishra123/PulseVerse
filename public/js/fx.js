// Stadium show effects, cued from the music like a real show controller:
//   LED wristbands on every fan (pulses, waves around the bowl, sparkles),
//   flame jets on the stage front, CO2 smoke cannons, fireworks scheduled so
//   they burst exactly on the downbeat, confetti cannons, giant crowd balloons,
//   and searchlights sweeping the sky.
// Everything reads the LightDirector cues (kick / snare / level / build / drop / phrase).
import * as THREE from 'three';

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- GPU particle system (one draw call per system) -------------------------
const particleVS = `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vColor; varying float vAlpha;
  void main(){ vColor = color; vAlpha = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * (420.0 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const particleFS = `varying vec3 vColor; varying float vAlpha; uniform float soft;
  void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, soft, d) * vAlpha; if (a < 0.003) discard; gl_FragColor = vec4(vColor * a, a); }`;

class Particles {
  constructor(capacity, { additive = true, soft = 0.0 } = {}) {
    this.n = capacity;
    this.pos = new Float32Array(capacity * 3).fill(-9999);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.max = new Float32Array(capacity);
    this.c0 = new Float32Array(capacity * 3); this.c1 = new Float32Array(capacity * 3);
    this.s0 = new Float32Array(capacity); this.s1 = new Float32Array(capacity);
    this.drag = new Float32Array(capacity); this.grav = new Float32Array(capacity); this.flick = new Uint8Array(capacity);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: particleVS, fragmentShader: particleFS, uniforms: { soft: { value: soft } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.mesh.frustumCulled = false;
  }
  /** spawn one particle: o = { p:[x,y,z], v:[x,y,z], life, s0, s1, c0:[r,g,b], c1:[r,g,b], drag, grav, flicker } */
  spawn(o) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
    this.pos.set(o.p, i * 3); this.vel.set(o.v, i * 3);
    this.life[i] = this.max[i] = o.life;
    this.s0[i] = o.s0; this.s1[i] = o.s1 ?? o.s0;
    this.c0.set(o.c0, i * 3); this.c1.set(o.c1 ?? o.c0, i * 3);
    this.drag[i] = o.drag ?? 0; this.grav[i] = o.grav ?? 0; this.flick[i] = o.flicker ? 1 : 0;
    return i;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.pos[i * 3 + 1] = -9999; } continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]), u = 1 - k, j = i * 3;
      const damp = Math.exp(-this.drag[i] * dt);
      this.vel[j] *= damp; this.vel[j + 1] = this.vel[j + 1] * damp - this.grav[i] * dt; this.vel[j + 2] *= damp;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      for (let c = 0; c < 3; c++) this.col[j + c] = this.c0[j + c] * k + this.c1[j + c] * u;
      this.size[i] = this.s0[i] * k + this.s1[i] * u;
      this.alpha[i] = Math.pow(k, 0.7) * (this.flick[i] && Math.random() < 0.35 ? 0.15 : 1);
    }
    const a = this.mesh.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const PALETTE = ['#ff3df2', '#00e5ff', '#fff200', '#ff2d55', '#4dffa6', '#ff8a00', '#ffffff', '#9d7bff'].map(rgb);
const pick = a => a[Math.floor(Math.random() * a.length)];
const TMP = new THREE.Color();

export class ShowFX {
  /** opts: { mobile, stage (Stage), stadium (Stadium) } */
  constructor(scene, opts) {
    this.scene = scene; this.opts = opts;
    const m = opts.mobile;
    this.fire = new Particles(m ? 500 : 1200, { soft: 0.0 });
    this.smoke = new Particles(m ? 300 : 700, { additive: false, soft: 0.0 });
    this.sparks = new Particles(m ? 2500 : 7000, { soft: 0.25 });
    this.bands = null;
    for (const p of [this.fire, this.smoke, this.sparks]) scene.add(p.mesh);
    this.queue = []; this.time = 0; this.lastBeat = -1; this.wristMode = 0;
    this.flameLevel = 0;
    this.buildJets(); this.buildWristbands(); this.buildConfetti(m ? 600 : 1600); this.buildBalloons(); this.buildSearchlights();
  }

  // ---- stage-front flame and CO2 jets ------------------------------------------
  buildJets() {
    this.jets = [];
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI * 0.36 + (i / 7) * Math.PI * 0.72;
      this.jets.push(new THREE.Vector3(Math.sin(a) * 21.2, 3.1, -32 + Math.cos(a) * 21.2));
    }
    this.co2 = [new THREE.Vector3(-26, 3.2, -26), new THREE.Vector3(26, 3.2, -26), new THREE.Vector3(-12, 3.2, -11), new THREE.Vector3(12, 3.2, -11)];
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#222228', metalness: 0.8, roughness: 0.3 }));
    for (const j of [...this.jets, ...this.co2]) { const b = base.clone(); b.position.copy(j).setY(3.25); this.scene.add(b); }
    this.flameLight = new THREE.PointLight('#ff8a2a', 0, 140, 1);
    this.flameLight.position.set(0, 9, -10);
    this.scene.add(this.flameLight);
  }

  flame(i, strength = 1) {
    const p = this.jets[i], n = Math.round((this.opts.mobile ? 26 : 60) * strength);
    for (let k = 0; k < n; k++) {
      const delay = Math.random() * 0.3, core = k % 3 === 0;
      this.at(this.time + delay, () => this.fire.spawn({
        p: [p.x + (Math.random() - 0.5) * 0.4, p.y + 0.3, p.z + (Math.random() - 0.5) * 0.4],
        v: [(Math.random() - 0.5) * (core ? 1 : 3), (core ? 30 : 22) + Math.random() * 8 * strength, (Math.random() - 0.5) * (core ? 1 : 3)],
        life: 0.6 + Math.random() * 0.4, s0: core ? 2.2 : 2.8, s1: core ? 3 : 7.5,
        c0: core ? [1, 1, 0.85] : [1, 0.75, 0.3], c1: [0.75, 0.12, 0.02], drag: 1.3, grav: -2,
      }));
    }
    this.flameLevel = Math.min(1.5, this.flameLevel + 0.35 * strength);
  }

  co2Burst(strength = 1) {
    for (const p of this.co2) {
      const n = Math.round((this.opts.mobile ? 24 : 55) * strength);
      for (let k = 0; k < n; k++) this.smoke.spawn({
        p: [p.x, p.y + 0.4, p.z], v: [(Math.random() - 0.5) * 6, 18 + Math.random() * 10, (Math.random() - 0.3) * 6],
        life: 1.4 + Math.random() * 0.8, s0: 1.2, s1: 9, c0: [0.92, 0.94, 1], c1: [0.6, 0.6, 0.7], drag: 2.2, grav: 1,
      });
    }
  }

  // ---- fireworks, timed to burst on a downbeat ----------------------------------
  /** Launch a shell so that it bursts `inSec` seconds from now. */
  shell(inSec, type = pick(['peony', 'ring', 'willow', 'crackle']), color = pick(PALETTE)) {
    const flight = 1.3;
    const launchIn = Math.max(0, inSec - flight);
    const ang = Math.PI + (Math.random() - 0.5) * 2.2, r = 95 + Math.random() * 20; // the stage end of the bowl
    const from = new THREE.Vector3(Math.sin(ang) * r, 46, Math.cos(ang) * r - 10);
    const to = new THREE.Vector3(from.x * 0.5 + (Math.random() - 0.5) * 30, 58 + Math.random() * 18, -45 + (Math.random() - 0.5) * 40);
    this.at(this.time + launchIn, () => {
      const steps = 12;
      for (let s = 0; s < steps; s++) { // rocket trail
        const f = s / steps, pt = from.clone().lerp(to, f);
        this.at(this.time + f * flight, () => this.sparks.spawn({ p: pt.toArray(), v: [0, -2, 0], life: 0.5, s0: 0.9, c0: [1, 0.85, 0.55], c1: [0.4, 0.1, 0], grav: 2 }));
      }
      this.at(this.time + flight, () => this.burst(to, type, color));
    });
  }

  burst(at, type, color) {
    const m = this.opts.mobile ? 0.45 : 1;
    const c1 = type === 'willow' ? [0.6, 0.25, 0] : [color[0] * 0.25, color[1] * 0.25, color[2] * 0.25];
    const n = Math.round((type === 'ring' ? 110 : type === 'willow' ? 200 : 170) * m);
    const axis = new THREE.Vector3().randomDirection(), tmp = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      let v;
      if (type === 'ring') { tmp.set(Math.cos(i / n * Math.PI * 2), Math.sin(i / n * Math.PI * 2), 0).applyAxisAngle(axis, 1.1); v = tmp.multiplyScalar(17); }
      else v = tmp.randomDirection().multiplyScalar(type === 'willow' ? 11 + Math.random() * 2 : 13 + Math.random() * 6);
      this.sparks.spawn({
        p: at.toArray(), v: v.toArray(),
        life: type === 'willow' ? 3 + Math.random() : 1.6 + Math.random() * 0.7,
        s0: type === 'willow' ? 1.3 : 1.6, s1: 0.4,
        c0: type === 'willow' ? [1, 0.78, 0.35] : color, c1,
        drag: type === 'willow' ? 1.6 : 1.1, grav: type === 'willow' ? 5 : 7, flicker: type === 'crackle',
      });
    }
    this.flashAt = this.time; this.flashColor = color;
  }

  /** Schedule shells to burst on the next downbeat(s). */
  barrage(show, bpm, shells = 4, bars = 1) {
    const beatSec = 60 / bpm;
    let beatsToDown = 4 - (show.beat % 4);
    if (beatsToDown * beatSec < 1.4) beatsToDown += 4; // need time for the rocket to fly
    for (let b = 0; b < bars; b++) for (let i = 0; i < shells; i++) this.shell((beatsToDown + b * 4) * beatSec + (i % 2) * 0.03);
  }

  // ---- LED wristbands on every fan --------------------------------------------------
  buildWristbands() {
    const fans = this.opts.stadium.fans;
    const p = new Particles(fans.length, { soft: 0.0 });
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i];
      p.pos.set([f.x * 0.993, f.y + 1.95, f.z * 0.993], i * 3);
      f.phi = Math.atan2(f.x, f.z);
    }
    p.mesh.geometry.attributes.position.needsUpdate = true;
    p.update = () => {}; // driven by updateWristbands()
    this.bands = p;
    this.scene.add(p.mesh);
  }

  updateWristbands(show, cues, t, colA, colB) {
    const fans = this.opts.stadium.fans, b = this.bands;
    const kick = cues.kick, beat = show.beat, lvl = cues.level;
    // pattern follows the energy: sparkle when chill, wave in grooves, pulse/rainbow in drops
    const mode = cues.dropAge < 2 ? 'flash' : cues.dropAge < 32 ? (Math.floor(beat / 16) % 2 ? 'rainbow' : 'pulse')
      : lvl < 0.5 ? 'sparkle' : cues.build > 0.3 ? 'build' : ['wave', 'split', 'pulse'][this.wristMode % 3];
    const A = colA, B = colB, size = this.opts.mobile ? 3.2 : 2.8;
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i], j = i * 3;
      let r, g, bl, a;
      switch (mode) {
        case 'flash': r = g = bl = 1; a = 1; break;
        case 'rainbow': { const c = TMP.setHSL((((f.phi / (Math.PI * 2)) + beat / 16) % 1 + 1) % 1, 1, 0.55); r = c.r; g = c.g; bl = c.b; a = 0.45 + kick * 0.55; break; }
        case 'pulse': r = A.r; g = A.g; bl = A.b; a = 0.2 + kick * 0.8; break;
        case 'wave': { const d = Math.cos(f.phi - beat * Math.PI / 4); const w = Math.max(0, d) ** 6; r = A.r * (1 - w) + 1 * w; g = A.g * (1 - w) + 1 * w; bl = A.b * (1 - w) + 1 * w; a = 0.25 + w * 0.75; break; }
        case 'split': { const left = f.x < 0; const on = (Math.floor(beat) % 2 === 0) === left; const c = on ? A : B; r = c.r; g = c.g; bl = c.b; a = on ? 0.4 + kick * 0.6 : 0.15; break; }
        case 'build': { const c = B; r = c.r; g = c.g; bl = c.b; a = 0.15 + cues.build * 0.85 * (Math.sin(t * (8 + cues.build * 30) + f.phase * 6) * 0.5 + 0.5); break; }
        default: { const tw = Math.sin(t * 2 + f.phase * 40) * 0.5 + 0.5; r = 0.85; g = 0.9; bl = 1; a = 0.08 + tw * tw * 0.6; } // sparkle
      }
      // LED bands are vivid: lift dim colours, keep a visible minimum glow during the show
      const boost = show.section.intermission ? 0.4 : 1.6;
      b.col[j] = Math.min(1, r * boost); b.col[j + 1] = Math.min(1, g * boost); b.col[j + 2] = Math.min(1, bl * boost);
      b.alpha[i] = show.section.intermission ? a * 0.3 : Math.max(0.45, a); b.size[i] = size;
      b.pos[j + 1] = f.y + 1.95 + (f.jy || 0);
    }
    const at = b.mesh.geometry.attributes;
    at.color.needsUpdate = at.alpha.needsUpdate = at.size.needsUpdate = at.position.needsUpdate = true;
  }

  // ---- confetti cannons ----------------------------------------------------------------
  buildConfetti(n) {
    const geo = new THREE.PlaneGeometry(0.16, 0.24);
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4, metalness: 0.35, emissive: '#222' });
    this.confetti = new THREE.InstancedMesh(geo, mat, n);
    this.confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.conf = [];
    const hidden = new THREE.Matrix4().makeTranslation(0, -999, 0);
    for (let i = 0; i < n; i++) {
      this.confetti.setMatrixAt(i, hidden);
      this.confetti.setColorAt(i, new THREE.Color().fromArray(pick(PALETTE)));
      this.conf.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(), spin: 0, rest: 0 });
    }
    this.confetti.frustumCulled = false;
    this.scene.add(this.confetti);
    this.confCursor = 0;
  }

  confettiBurst() {
    const cannons = [[-16, 3.2, -14], [-6, 3.2, -10.5], [6, 3.2, -10.5], [16, 3.2, -14]];
    const per = Math.floor(this.conf.length / 4);
    for (const c of cannons) for (let k = 0; k < per; k++) {
      const pc = this.conf[this.confCursor]; this.confCursor = (this.confCursor + 1) % this.conf.length;
      pc.alive = true; pc.rest = 0;
      pc.p.set(c[0], c[1], c[2]);
      pc.v.set((Math.random() - 0.5) * 14, 20 + Math.random() * 14, 8 + Math.random() * 16);
      pc.axis.randomDirection(); pc.spin = 4 + Math.random() * 8; pc.q.random();
    }
  }

  updateConfetti(dt, t) {
    const m4 = new THREE.Matrix4(), dq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    let any = false;
    for (let i = 0; i < this.conf.length; i++) {
      const c = this.conf[i];
      if (!c.alive) continue;
      any = true;
      if (c.p.y > 0.03) {
        // heavy air drag -> slow flutter down
        c.v.multiplyScalar(Math.exp(-2.6 * dt)); c.v.y -= 9.8 * dt * 0.35;
        c.v.x += Math.sin(t * 3 + i) * dt * 2;
        c.p.addScaledVector(c.v, dt);
        c.q.multiply(dq.setFromAxisAngle(c.axis, c.spin * dt));
      } else { c.p.y = 0.02; c.rest += dt; if (c.rest > 12) { c.alive = false; this.confetti.setMatrixAt(i, m4.makeTranslation(0, -999, 0)); continue; } }
      this.confetti.setMatrixAt(i, m4.compose(c.p, c.q, one));
    }
    if (any) this.confetti.instanceMatrix.needsUpdate = true;
  }

  // ---- giant balloons bouncing over the crowd ---------------------------------------
  buildBalloons() {
    this.balloons = [];
    const geo = new THREE.SphereGeometry(1.2, 32, 24);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().fromArray(PALETTE[i]), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, emissive: new THREE.Color().fromArray(PALETTE[i]), emissiveIntensity: 0.15 });
      const b = new THREE.Mesh(geo, mat);
      b.position.set((Math.random() - 0.5) * 50, 5 + Math.random() * 4, 2 + Math.random() * 34);
      b.userData = { v: new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2) };
      this.scene.add(b); this.balloons.push(b);
    }
  }

  updateBalloons(dt, players, kick) {
    for (const b of this.balloons) {
      const v = b.userData.v, p = b.position;
      v.y -= 3.2 * dt; // very light
      // the crowd keeps them up: bounce off raised hands
      if (p.y < 3.6 && v.y < 0) { v.y = 4.5 + Math.random() * 2.5; v.x += (Math.random() - 0.5) * 3; v.z += (Math.random() - 0.5) * 3; }
      for (const pl of players) { const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz); if (d < 2.2 && p.y < 4.5) { v.x += (dx / (d || 1)) * 4; v.z += (dz / (d || 1)) * 4; v.y = Math.max(v.y, 5); } }
      v.x *= Math.exp(-0.4 * dt); v.z *= Math.exp(-0.4 * dt);
      p.addScaledVector(v, dt);
      const r = Math.hypot(p.x, p.z); if (r > 44) { p.x *= 44 / r; p.z *= 44 / r; v.x *= -0.5; v.z *= -0.5; }
      if (p.z < -5) { p.z = -5; v.z = Math.abs(v.z); }
      b.scale.setScalar(1 + kick * 0.03);
    }
  }

  // ---- searchlights sweeping the sky from the stadium roof ------------------------
  buildSearchlights() {
    this.search = [];
    const mat = () => new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color('#cfe0ff') }, opacity: { value: 0.12 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 color; uniform float opacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(vN, vV)), 2.0); float a = e * pow(1.0 - vUv.y, 1.2) * opacity; gl_FragColor = vec4(color*a, a); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const geo = new THREE.CylinderGeometry(0.6, 9, 260, 20, 1, true); geo.translate(0, 130, 0);
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * (0.2 + i / 7 * 1.6);
      const piv = new THREE.Group(); piv.position.set(Math.sin(a) * 124, 49, Math.cos(a) * 124 - 6);
      const m = new THREE.Mesh(geo, mat()); piv.add(m);
      this.scene.add(piv); this.search.push({ piv, m, i });
    }
  }

  // ---- scheduler + cue logic ------------------------------------------------------------
  at(time, fn) { this.queue.push({ time, fn }); }

  /**
   * @param show   show state (beat clock)
   * @param cues   LightDirector cues
   * @param bpm    current tempo (for timing fireworks to downbeats)
   * @param players [{x,z}] positions that can bump balloons
   */
  update(dt, show, cues, t, colA, colB, bpm, players) {
    this.time += dt;
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].time <= this.time) { const q = this.queue[i]; this.queue.splice(i, 1); q.fn(); }

    const beatIdx = Math.floor(show.beat), newBeat = beatIdx !== this.lastBeat, bar = Math.floor(show.beat / 4), downbeat = newBeat && beatIdx % 4 === 0;
    const hot = cues.level >= 0.9 && !show.section.intermission;
    if (cues.drop) {
      // THE DROP: CO2 blast, confetti, flame chase for 2 bars, fireworks on the next downbeats
      this.co2Burst(1.4); this.confettiBurst(); this.barrage(show, bpm, 6, 2);
      for (let k = 0; k < 8; k++) this.at(this.time + k * 60 / bpm, () => { this.flame(k % 8, 1.2); this.flame(7 - (k % 8), 1.2); });
    }
    if (newBeat) {
      this.lastBeat = beatIdx;
      if (downbeat && bar % 8 === 0) this.wristMode++;
      if (hot && cues.dropAge > 8) {
        if (downbeat && bar % 4 === 0) for (let k = 0; k < 8; k++) this.flame(k, 0.9);                 // every 4 bars: full flame line
        else if (downbeat && bar % 2 === 0) { this.flame(beatIdx % 8, 0.8); this.flame(7 - beatIdx % 8, 0.8); }
        if (downbeat && bar % 4 === 2) this.barrage(show, bpm, 2, 1);                                    // shells land on the next downbeat
      }
      if (hot && cues.phrase) this.co2Burst(0.7);
      if (cues.build > 0.75 && beatIdx % 2 === 0) this.co2Burst(0.25);                                  // short puffs as the build peaks
      if (show.section.name === 'Afterglow' && downbeat && bar % 4 === 0) this.barrage(show, bpm, 3, 1);
    }

    this.fire.update(dt); this.smoke.update(dt); this.sparks.update(dt);
    this.updateWristbands(show, cues, t, colA, colB);
    const crowdMat = this.opts.stadium.crowd.material;
    const target = show.section.intermission ? 1 : 0.32;
    crowdMat.color.setScalar(crowdMat.color.r + (target - crowdMat.color.r) * Math.min(1, dt * 2));
    this.updateConfetti(dt, t);
    this.updateBalloons(dt, players, cues.kick);

    // fire lights up the stage and the front rows; shells flash the sky
    this.flameLevel *= Math.exp(-dt / 0.35);
    this.flameLight.intensity = this.flameLevel * (REDUCED_MOTION ? 40 : 110);
    for (const s of this.search) {
      const sp = cues.level > 0.9 ? 0.9 : 0.3;
      s.piv.rotation.set(Math.sin(t * sp + s.i) * 0.45, 0, Math.cos(t * sp * 0.8 + s.i * 1.7) * 0.45);
      s.m.material.uniforms.color.value.copy(s.i % 2 ? colA : colB).lerp(new THREE.Color('#ffffff'), 0.5);
      s.m.material.uniforms.opacity.value = show.section.intermission ? 0.05 : 0.07 + cues.kick * 0.06;
    }
  }
}
