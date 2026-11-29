import * as THREE from 'three';

export const OPTIONS = {
  head: ['round', 'cube', 'bean', 'cat'],
  eyes: ['dots', 'visor', 'happy', 'stars'],
  hat: ['none', 'cap', 'crown', 'headphones', 'beanie', 'halo'],
  aura: ['ring', 'none', 'flame', 'sparkle'],
};
export const COLORS = {
  skin: ['#ffd2a8', '#f1b98a', '#c98a5c', '#8d5a3b', '#5a3a26', '#b5f2ff', '#c6ffb5', '#ffb5e8'],
  outfit: ['#7b5cff', '#ff3df2', '#00e5ff', '#ff8a00', '#1f1f2e', '#f5f5f5', '#2bff88', '#ff2d55'],
  accent: ['#00e5ff', '#ff3df2', '#fff200', '#4dffa6', '#ff6b00', '#9d7bff', '#ffffff', '#ff2d55'],
};

export function randomAvatar() {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const out = {};
  for (const k in OPTIONS) out[k] = pick(OPTIONS[k]);
  for (const k in COLORS) out[k] = pick(COLORS[k]);
  return out;
}

const mat = (color, emissive = 0) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, emissive: emissive ? color : 0x000000, emissiveIntensity: emissive });
const glow = color => new THREE.MeshBasicMaterial({ color });

function eyeTexture(style, accent) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = style === 'visor' ? accent : '#141020';
  g.strokeStyle = '#141020';
  g.lineWidth = 14; g.lineCap = 'round';
  if (style === 'dots') { [80, 176].forEach(x => { g.beginPath(); g.arc(x, 64, 18, 0, Math.PI * 2); g.fill(); }); }
  if (style === 'visor') { g.shadowColor = accent; g.shadowBlur = 20; g.fillRect(30, 40, 196, 48); }
  if (style === 'happy') { [80, 176].forEach(x => { g.beginPath(); g.arc(x, 74, 22, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }); }
  if (style === 'stars') {
    g.fillStyle = accent;
    [80, 176].forEach(cx => {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 10 : 26, a = (i / 10) * Math.PI * 2 - Math.PI / 2; g.lineTo(cx + Math.cos(a) * r, 64 + Math.sin(a) * r); }
      g.fill();
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build an avatar group from customisation options. Units: ~1.8 tall. */
export function buildAvatar(o) {
  const root = new THREE.Group();
  const rig = new THREE.Group(); // bounced/rotated by animation
  root.add(rig);

  const outfit = mat(o.outfit);
  const skin = mat(o.skin);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.55, 6, 16), outfit);
  body.position.y = 0.72;
  rig.add(body);

  // glowing chest stripe
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.03, 8, 32), glow(o.accent));
  stripe.rotation.x = Math.PI / 2; stripe.position.y = 0.82;
  rig.add(stripe);

  const legGeo = new THREE.CapsuleGeometry(0.11, 0.25, 4, 8);
  const legL = new THREE.Mesh(legGeo, mat('#18142a')); legL.position.set(-0.15, 0.2, 0);
  const legR = legL.clone(); legR.position.x = 0.15;
  rig.add(legL, legR);

  const armGeo = new THREE.CapsuleGeometry(0.09, 0.38, 4, 8);
  armGeo.translate(0, -0.22, 0); // pivot at shoulder
  const armL = new THREE.Mesh(armGeo, outfit); armL.position.set(-0.42, 1.05, 0); armL.rotation.z = 0.25;
  const armR = new THREE.Mesh(armGeo, outfit); armR.position.set(0.42, 1.05, 0); armR.rotation.z = -0.25;
  rig.add(armL, armR);

  const head = new THREE.Group();
  head.position.y = 1.52;
  rig.add(head);
  let headMesh;
  if (o.head === 'cube') headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.58, 0.58), skin);
  else if (o.head === 'bean') { headMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.22, 8, 16), skin); }
  else headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16), skin);
  head.add(headMesh);
  if (o.head === 'cat') {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), skin);
    const e1 = ear.clone(); e1.position.set(-0.2, 0.3, 0); e1.rotation.z = 0.35;
    const e2 = ear.clone(); e2.position.set(0.2, 0.3, 0); e2.rotation.z = -0.35;
    head.add(e1, e2);
  }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), new THREE.MeshBasicMaterial({ map: eyeTexture(o.eyes, o.accent), transparent: true }));
  face.position.set(0, 0.04, o.head === 'cube' ? 0.295 : 0.33);
  if (o.head !== 'cube') face.position.z = 0.335;
  head.add(face);

  const accentMat = mat(o.accent, 0.6);
  if (o.hat === 'cap') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), accentMat);
    cap.position.y = 0.08;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 20), accentMat);
    brim.position.set(0, 0.1, 0.3); brim.scale.z = 1.4;
    head.add(cap, brim);
  } else if (o.hat === 'crown') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.18, 8, 1, true), mat('#ffd43b', 0.5));
    crown.position.y = 0.4;
    head.add(crown);
    for (let i = 0; i < 8; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 4), mat('#ffd43b', 0.5));
      const a = (i / 8) * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.23, 0.55, Math.sin(a) * 0.23);
      head.add(spike);
    }
  } else if (o.hat === 'headphones') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.04, 8, 24, Math.PI), mat('#222'));
    band.position.y = 0.02;
    const cupGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.1, 20);
    const c1 = new THREE.Mesh(cupGeo, accentMat); c1.rotation.z = Math.PI / 2; c1.position.x = -0.38;
    const c2 = c1.clone(); c2.position.x = 0.38;
    head.add(band, c1, c2);
  } else if (o.hat === 'beanie') {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.37, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), accentMat);
    b.position.y = 0.06;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), mat('#fff'));
    pom.position.y = 0.44;
    head.add(b, pom);
  } else if (o.hat === 'halo') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.03, 8, 32), glow(o.accent));
    halo.rotation.x = Math.PI / 2; halo.position.y = 0.55;
    head.add(halo);
    head.userData.halo = halo;
  }

  // Aura under the feet
  let aura = null;
  if (o.aura === 'ring') {
    aura = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 40), new THREE.MeshBasicMaterial({ color: o.accent, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    aura.rotation.x = -Math.PI / 2; aura.position.y = 0.02;
  } else if (o.aura === 'flame' || o.aura === 'sparkle') {
    const n = o.aura === 'flame' ? 40 : 24;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 0.3; pos.set([Math.cos(a) * r, Math.random() * 1.6, Math.sin(a) * r], i * 3); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    aura = new THREE.Points(geo, new THREE.PointsMaterial({ color: o.aura === 'flame' ? '#ff7a1a' : o.accent, size: o.aura === 'flame' ? 0.12 : 0.08, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  }
  if (aura) root.add(aura);

  root.userData = { rig, head, armL, armR, legL, legR, aura, auraType: o.aura, emote: null, emoteT: 0 };
  return root;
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
  s.scale.set((w / 64) * 0.32, 0.32, 1);
  s.position.y = 2.35;
  s.renderOrder = 10;
  return s;
}

export function playEmote(avatar, name) {
  avatar.userData.emote = name;
  avatar.userData.emoteT = 0;
}

/**
 * Per-frame animation. `beat` is the continuous beat counter from the show
 * clock, so every avatar on every screen bobs on the same downbeat.
 */
export function animateAvatar(avatar, dt, beat, moving, energy = 1) {
  const u = avatar.userData;
  const ph = beat % 1;
  const bounce = Math.pow(1 - ph, 3) * 0.12 * energy;
  u.rig.position.y = bounce;
  u.rig.rotation.set(0, 0, 0);
  u.head.rotation.set(Math.sin(beat * Math.PI) * 0.12 * energy, 0, 0);
  u.armL.rotation.set(0, 0, 0.25); u.armR.rotation.set(0, 0, -0.25);

  if (moving) {
    const s = Math.sin(performance.now() / 90);
    u.legL.position.z = s * 0.12; u.legR.position.z = -s * 0.12;
    u.armL.rotation.x = -s * 0.6; u.armR.rotation.x = s * 0.6;
  } else {
    u.legL.position.z = u.legR.position.z = 0;
    // default groove: fist pump on the beat
    u.armR.rotation.z = -0.25 - bounce * 6;
  }

  if (u.emote) {
    u.emoteT += dt;
    const t = u.emoteT;
    switch (u.emote) {
      case 'dance':
        u.rig.rotation.y = Math.sin(beat * Math.PI) * 0.6;
        u.armL.rotation.z = 2.4 + Math.sin(beat * Math.PI * 2) * 0.4;
        u.armR.rotation.z = -2.4 - Math.sin(beat * Math.PI * 2) * 0.4;
        u.rig.position.y = Math.abs(Math.sin(beat * Math.PI)) * 0.3;
        if (t > 4) u.emote = null; break;
      case 'wave':
        u.armR.rotation.z = -2.6 + Math.sin(t * 14) * 0.4;
        if (t > 2) u.emote = null; break;
      case 'cheer':
        u.armL.rotation.z = 2.9; u.armR.rotation.z = -2.9;
        u.rig.position.y = Math.abs(Math.sin(t * 9)) * 0.45;
        if (t > 2) u.emote = null; break;
      case 'heart':
        u.armL.rotation.z = 2.3; u.armR.rotation.z = -2.3; u.armL.rotation.x = u.armR.rotation.x = -0.6;
        if (t > 2) u.emote = null; break;
      case 'spin':
        u.rig.rotation.y = t * 12;
        u.armL.rotation.z = 1.5; u.armR.rotation.z = -1.5;
        if (t > 1.5) u.emote = null; break;
    }
  }

  if (u.head.userData.halo) u.head.userData.halo.rotation.z += dt * 2;
  if (u.aura) {
    if (u.auraType === 'ring') { const s = 1 + bounce * 2; u.aura.scale.set(s, s, s); u.aura.material.opacity = 0.5 + bounce * 4; }
    else {
      const p = u.aura.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * (u.auraType === 'flame' ? 1.4 : 0.5); if (y > 1.7) y = 0; p.setY(i, y); }
      p.needsUpdate = true;
      u.aura.rotation.y += dt * 0.8;
    }
  }
}
