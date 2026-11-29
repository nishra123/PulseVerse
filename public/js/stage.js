import * as THREE from 'three';
import { buildAvatar, randomAvatar, animateAvatar, playEmote } from './avatar.js';

const PALETTES = {
  'Intro': ['#4b2bff', '#00e5ff'],
  'Warm Up': ['#7b5cff', '#00e5ff'],
  'Groove': ['#ff3df2', '#00e5ff'],
  'Breakdown': ['#2b6bff', '#9d7bff'],
  'Zero Gravity': ['#4dffa6', '#00e5ff'],
  'The Rise': ['#ff8a00', '#ff3df2'],
  'THE DROP': ['#ff2d55', '#fff200'],
  'Afterglow': ['#ff3df2', '#7b5cff'],
  'Outro': ['#4b2bff', '#ff3df2'],
  'Intermission': ['#2a1f55', '#4b2bff'],
};

export class Stage {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.colA = new THREE.Color('#4b2bff');
    this.colB = new THREE.Color('#00e5ff');
    this.buildEnvironment();
    this.buildStage();
    this.buildDJ();
    this.buildLasers();
    this.buildFireworks();
    this.buildCrowd(opts.npcs ?? 36);
    this.lastBeat = -1;
  }

  buildEnvironment() {
    const s = this.scene;
    s.background = new THREE.Color('#05030c');
    s.fog = new THREE.FogExp2('#07041a', 0.012);
    s.add(new THREE.HemisphereLight('#6a5cff', '#080410', 0.6));
    const moon = new THREE.DirectionalLight('#b9a8ff', 0.7);
    moon.position.set(20, 40, 30);
    s.add(moon);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshStandardMaterial({ color: '#0c0820', roughness: 0.35, metalness: 0.6 }));
    floor.rotation.x = -Math.PI / 2;
    s.add(floor);
    const grid = new THREE.PolarGridHelper(50, 24, 10, 64, '#3a2a80', '#1e1650');
    grid.position.y = 0.01;
    s.add(grid);
    this.grid = grid;

    // stars
    const n = 1500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(200 + Math.random() * 60);
      v.y = Math.abs(v.y) + 10;
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    s.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 0.7, fog: false })));

    // glowing pillars around the arena edge
    this.pillars = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      if (Math.sin(a) < -0.5) continue; // leave the stage side open
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 10, 0.6), new THREE.MeshBasicMaterial({ color: '#7b5cff' }));
      p.position.set(Math.cos(a) * 52, 5, Math.sin(a) * 52 + 5);
      s.add(p);
      this.pillars.push(p);
    }
  }

  buildStage() {
    const s = this.scene;
    const g = new THREE.Group();
    g.position.set(0, 0, -32);
    s.add(g);
    this.stage = g;

    const deck = new THREE.Mesh(new THREE.CylinderGeometry(22, 23, 3, 64, 1, false, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: '#15102e', metalness: 0.7, roughness: 0.3 }));
    deck.position.y = 1.5;
    g.add(deck);
    this.deckEdge = new THREE.Mesh(new THREE.TorusGeometry(22.5, 0.12, 8, 64, Math.PI), new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
    this.deckEdge.rotation.x = -Math.PI / 2; this.deckEdge.rotation.z = Math.PI;
    this.deckEdge.position.y = 3.05;
    g.add(this.deckEdge);

    // LED wall
    const c = document.createElement('canvas'); c.width = 512; c.height = 192;
    this.ledCanvas = c; this.led = c.getContext('2d');
    this.ledTex = new THREE.CanvasTexture(c); this.ledTex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(44, 16.5), new THREE.MeshBasicMaterial({ map: this.ledTex, color: '#b8b8b8' }));
    wall.position.set(0, 12, -14);
    g.add(wall);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(46, 18.5, 0.6), new THREE.MeshStandardMaterial({ color: '#0a0718', metalness: 0.8, roughness: 0.4 }));
    frame.position.set(0, 12, -14.4);
    g.add(frame);

    // side towers with speaker stacks
    for (const x of [-27, 27]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(5, 22, 5), new THREE.MeshStandardMaterial({ color: '#100c22', metalness: 0.6 }));
      tower.position.set(x, 11, -8);
      g.add(tower);
      for (let i = 0; i < 4; i++) {
        const cone = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
        cone.position.set(x, 4 + i * 4.5, -5.45);
        g.add(cone);
        (this.speakers ||= []).push(cone);
      }
    }

    // truss arch with spotlights
    const truss = new THREE.Mesh(new THREE.TorusGeometry(26, 0.5, 8, 64, Math.PI), new THREE.MeshStandardMaterial({ color: '#2a2450', metalness: 0.9 }));
    truss.position.set(0, 0, -6);
    g.add(truss);
    this.beams = [];
    const beamGeo = new THREE.ConeGeometry(4, 34, 24, 1, true); beamGeo.translate(0, -17, 0);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.15 + (i / 6) * 0.7);
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(a) * 26, Math.sin(a) * 26, -6);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      pivot.add(beam);
      g.add(pivot);
      this.beams.push({ pivot, beam, i });
    }
  }

  buildDJ() {
    const g = new THREE.Group();
    g.position.set(0, 3, -6);
    this.stage.add(g);
    this.dj = g;
    const dark = new THREE.MeshStandardMaterial({ color: '#16122b', metalness: 0.5, roughness: 0.4 });
    const booth = new THREE.Mesh(new THREE.BoxGeometry(9, 2.4, 3), dark);
    booth.position.set(0, 1.2, 2.5);
    g.add(booth);
    this.boothStrip = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.25, 3.1), new THREE.MeshBasicMaterial({ color: '#ff3df2' }));
    this.boothStrip.position.set(0, 2.2, 2.5);
    g.add(this.boothStrip);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.4, 2.6, 8, 20), dark);
    body.position.y = 3.4;
    g.add(body);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
    core.position.set(0, 3.8, 1.35);
    g.add(core);
    this.djCore = core;

    // cube head with a live equalizer face
    const fc = document.createElement('canvas'); fc.width = fc.height = 128;
    this.faceCtx = fc.getContext('2d');
    this.faceTex = new THREE.CanvasTexture(fc); this.faceTex.colorSpace = THREE.SRGBColorSpace;
    const faceMat = new THREE.MeshBasicMaterial({ map: this.faceTex });
    const head = new THREE.Mesh(new THREE.BoxGeometry(3, 2.6, 2.6), [dark, dark, dark, dark, faceMat, dark]);
    head.position.y = 6.9;
    g.add(head);
    this.djHead = head;
    const phones = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.18, 8, 24, Math.PI), new THREE.MeshStandardMaterial({ color: '#ff3df2', emissive: '#ff3df2', emissiveIntensity: 0.8 }));
    phones.position.y = 0.2;
    head.add(phones);

    const armGeo = new THREE.CapsuleGeometry(0.4, 2.2, 6, 10); armGeo.translate(0, -1.3, 0);
    this.djArmL = new THREE.Mesh(armGeo, dark); this.djArmL.position.set(-1.8, 4.8, 0);
    this.djArmR = new THREE.Mesh(armGeo, dark); this.djArmR.position.set(1.8, 4.8, 0);
    g.add(this.djArmL, this.djArmR);
  }

  buildLasers() {
    this.lasers = [];
    const geo = new THREE.CylinderGeometry(0.06, 0.06, 90, 6, 1, true); geo.translate(0, 45, 0);
    for (let i = 0; i < 10; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-18 + i * 4, 3.2, -12);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff3df2', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      pivot.add(m);
      this.scene.add(pivot);
      this.lasers.push({ pivot, m, i });
    }
  }

  buildFireworks() {
    this.fireworks = [];
    const N = 160;
    for (let k = 0; k < 8; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      pts.visible = false;
      this.scene.add(pts);
      this.fireworks.push({ pts, vel: new Float32Array(N * 3), life: 0 });
    }
  }

  launchFirework() {
    const fw = this.fireworks.find(f => f.life <= 0);
    if (!fw) return;
    const origin = new THREE.Vector3((Math.random() - 0.5) * 70, 22 + Math.random() * 14, -30 + Math.random() * 15);
    const p = fw.pts.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(i, origin.x, origin.y, origin.z);
      const v = new THREE.Vector3().randomDirection().multiplyScalar(6 + Math.random() * 4);
      fw.vel.set([v.x, v.y, v.z], i * 3);
    }
    p.needsUpdate = true;
    fw.pts.material.color.setHSL(Math.random(), 1, 0.6);
    fw.pts.material.opacity = 1;
    fw.pts.visible = true;
    fw.life = 1.8;
  }

  buildCrowd(count) {
    // Ambient NPC fans so the arena never feels empty (purely local).
    this.npcs = [];
    for (let i = 0; i < count; i++) {
      const a = buildAvatar(randomAvatar());
      const ang = Math.random() * Math.PI - Math.PI, r = 14 + Math.random() * 24;
      a.position.set(Math.cos(ang) * r * 1.3, 0, -8 + Math.random() * 34);
      a.rotation.y = Math.atan2(-a.position.x, -32 - a.position.z) + Math.PI;
      a.userData.offset = Math.random() * 0.2;
      a.userData.hype = 0.6 + Math.random() * 0.6;
      this.scene.add(a);
      this.npcs.push(a);
    }
  }

  drawLED(show, energy, t) {
    const g = this.led, W = 512, H = 192;
    const A = '#' + this.colA.getHexString(), B = '#' + this.colB.getHexString();
    g.fillStyle = '#05030c'; g.fillRect(0, 0, W, H);
    const name = show.section.name;
    if (show.section.intermission) {
      g.fillStyle = A; g.font = 'bold 26px system-ui'; g.textAlign = 'center';
      g.fillText('NEXT SHOW IN', W / 2, 70);
      const s = Math.ceil(show.untilNextShow);
      g.fillStyle = '#fff'; g.font = 'bold 72px system-ui';
      g.fillText(`0:${String(s).padStart(2, '0')}`, W / 2, 145);
    } else if (name === 'Breakdown' || name === 'Intro' || name === 'Outro') {
      for (let i = 0; i < 12; i++) {
        const r = ((t * 40 + i * 30) % 360);
        g.strokeStyle = i % 2 ? A : B; g.lineWidth = 3; g.globalAlpha = 1 - r / 360;
        g.beginPath(); g.ellipse(W / 2, H / 2, r, r * 0.45, 0, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
      g.fillStyle = '#fff'; g.font = 'bold 54px system-ui'; g.textAlign = 'center';
      g.fillText('N O V A', W / 2, H / 2 + 18);
    } else {
      const bars = 32, bw = W / bars;
      for (let i = 0; i < bars; i++) {
        const v = 0.25 + 0.75 * Math.abs(Math.sin(i * 0.7 + t * 3 + Math.sin(i + t))) * (0.4 + energy);
        const h = Math.min(H, v * H * 0.9);
        const grad = g.createLinearGradient(0, H, 0, H - h);
        grad.addColorStop(0, A); grad.addColorStop(1, B);
        g.fillStyle = grad;
        g.fillRect(i * bw + 2, H - h, bw - 4, h);
      }
      g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = 'bold 44px system-ui'; g.textAlign = 'center';
      g.fillText(name === 'Zero Gravity' ? 'ZERO  G' : name === 'THE DROP' ? 'D R O P' : 'P U L S E', W / 2, 62);
    }
    this.ledTex.needsUpdate = true;
  }

  drawFace(show, energy) {
    const g = this.faceCtx;
    g.fillStyle = '#07040f'; g.fillRect(0, 0, 128, 128);
    const col = '#' + this.colB.getHexString();
    g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 10;
    const blink = (show.beat % 8) > 7.85;
    // eyes
    for (const x of [36, 92]) g.fillRect(x - 12, 38, 24, blink ? 3 : 18);
    // equalizer mouth
    for (let i = 0; i < 9; i++) {
      const h = 4 + Math.abs(Math.sin(show.beat * Math.PI + i * 0.9)) * 22 * (0.3 + energy);
      g.fillRect(16 + i * 11, 92 - h / 2, 7, h);
    }
    g.shadowBlur = 0;
    this.faceTex.needsUpdate = true;
  }

  update(dt, show, energy, t) {
    const sec = show.section;
    const pal = PALETTES[sec.name];
    this.colA.lerp(new THREE.Color(pal[0]), Math.min(1, dt * 2));
    this.colB.lerp(new THREE.Color(pal[1]), Math.min(1, dt * 2));
    const ph = show.beat % 1;
    const pulse = Math.pow(1 - ph, 2) * sec.energy;

    this.drawLED(show, energy, t);
    this.drawFace(show, energy);

    this.deckEdge.material.color.copy(this.colB).multiplyScalar(0.6 + pulse);
    this.boothStrip.material.color.copy(this.colA).multiplyScalar(0.6 + pulse);
    this.djCore.material.color.copy(this.colB);
    this.djCore.rotation.y += dt * 2;
    this.pillars.forEach((p, i) => p.material.color.copy(i % 2 ? this.colA : this.colB).multiplyScalar(0.3 + pulse));
    this.speakers.forEach(s => { s.scale.setScalar(1 + pulse * 0.15); s.material.color.copy(this.colB).multiplyScalar(0.4 + pulse); });

    // DJ moves
    const hype = sec.drop || sec.name === 'Groove';
    this.dj.position.y = 3 + (sec.float ? 1.5 + Math.sin(t) * 0.8 : pulse * 0.25);
    this.djHead.rotation.x = Math.sin(show.beat * Math.PI) * 0.12 * sec.energy;
    this.djHead.rotation.y = Math.sin(t * 0.4) * 0.25;
    if (hype && show.bar % 8 >= 6) {
      this.djArmL.rotation.z = -2.6 - pulse * 0.3; this.djArmR.rotation.z = 2.6 + pulse * 0.3;
    } else {
      this.djArmL.rotation.set(-1.2 + Math.sin(show.beat * Math.PI * 2) * 0.15, 0, -0.3);
      this.djArmR.rotation.set(-1.2 + Math.cos(show.beat * Math.PI) * 0.2 - (show.beat % 2 < 1 ? pulse * 0.6 : 0), 0, 0.3);
    }

    // lasers
    const lasersOn = sec.energy >= 0.8 && !sec.intermission;
    this.lasers.forEach(({ pivot, m, i }) => {
      pivot.visible = lasersOn;
      if (!lasersOn) return;
      const sweep = sec.drop ? Math.sin(t * 2.2 + i * 0.5) * 0.9 : Math.sin(t * 0.8 + i * 0.3) * 0.6;
      pivot.rotation.set(1.05 + Math.sin(t * 1.3 + i) * 0.15, 0, sweep);
      m.material.color.copy(i % 2 ? this.colA : this.colB);
      m.material.opacity = 0.35 + pulse * 0.65;
    });

    // spotlights
    this.beams.forEach(({ pivot, beam, i }) => {
      pivot.rotation.set(0.5 + Math.sin(t * 0.7 + i) * 0.35, 0, Math.sin(t * 0.5 + i * 0.8) * 0.5);
      beam.material.color.copy(i % 2 ? this.colA : this.colB);
      beam.material.opacity = sec.intermission ? 0.02 : 0.05 + pulse * 0.08;
    });

    // fireworks on the drop
    const beatIdx = Math.floor(show.beat);
    if (beatIdx !== this.lastBeat) {
      this.lastBeat = beatIdx;
      if (sec.drop && beatIdx % 2 === 0) { this.launchFirework(); if (show.bar === sec.from) for (let k = 0; k < 4; k++) this.launchFirework(); }
      if (sec.name === 'Afterglow' && beatIdx % 8 === 0) this.launchFirework();
    }
    for (const fw of this.fireworks) {
      if (fw.life <= 0) continue;
      fw.life -= dt;
      const p = fw.pts.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        fw.vel[i * 3 + 1] -= 4 * dt;
        p.setXYZ(i, p.getX(i) + fw.vel[i * 3] * dt, p.getY(i) + fw.vel[i * 3 + 1] * dt, p.getZ(i) + fw.vel[i * 3 + 2] * dt);
      }
      p.needsUpdate = true;
      fw.pts.material.opacity = Math.max(0, fw.life / 1.8);
      if (fw.life <= 0) fw.pts.visible = false;
    }

    // crowd NPCs
    for (const n of this.npcs) {
      const u = n.userData;
      if (!u.emote && Math.random() < dt * 0.08 * sec.energy) playEmote(n, ['dance', 'cheer', 'wave', 'spin'][Math.floor(Math.random() * 4)]);
      animateAvatar(n, dt, show.beat + u.offset, false, sec.energy * u.hype);
      n.position.y = sec.float ? 2 + Math.sin(t * 0.8 + u.offset * 30) * 1.2 : Math.max(0, n.position.y - dt * 6);
    }
  }
}
