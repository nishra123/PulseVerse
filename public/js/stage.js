// Main stage: solid deck with LED fascia, subwoofers, steel truss roof on four
// towers, line-array PA, LED backdrop with a video screen, a human DJ at a
// real booth, and a lighting rig driven by cues from the LightDirector.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildAvatar, randomAvatar, animateAvatar, playEmote } from './avatar.js';
import { Stadium, RUNWAY } from './stadium.js';
import { material, getTextureQuality } from './textures.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  'Encore': ['#ff3df2', '#fff200'],
};

// The DJ's look: a human built with the same avatar system as the fans.
const DJ_LOOK = {
  body: 'athletic', height: 'tall', skin: '#a8714b', eyes: '#5b3a1e', facial: 'stubble', freckles: 'no',
  hair: 'quiff', hairColor: '#1b1410', top: 'leather', topColor: '#16161c', bottom: 'jeans', bottomColor: '#16161c',
  shoes: 'hightops', shoeColor: '#f5f5f5', acc: 'headphones', neck: 'chain', band: 'both wrists', glowColor: '#00e5ff',
};
const DJ_SCALE = 4.2;
const H = RUNWAY.H;              // deck height shared by main stage, runway and B-stage
const BOOTH_SCALE = 0.3;          // booth + DJ at human scale (NOVA ~2.3 m, a little larger than life)
const WALK_SPEED = 3.2;           // m/s when jogging down the runway
// walk-outs: arrive on the B-stage at these bars of the show and head back at `back`
const WALKOUTS = [{ arrive: 20, back: 27 }, { arrive: 56, back: 66 }];

// ---- geometry helpers ---------------------------------------------------------
/** Box truss (4 chords + zig-zag lacing) along +x, length L, cross-section s. */
function trussGeometry(L, s = 1.2, r = 0.07) {
  const parts = [], h = s / 2;
  const tube = (a, b) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, 6, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate(a.x, a.y, a.z);
    parts.push(g);
  };
  const corners = [[-h, -h], [-h, h], [h, h], [h, -h]];
  for (const [y, z] of corners) tube(new THREE.Vector3(0, y, z), new THREE.Vector3(L, y, z));
  const n = Math.max(2, Math.round(L / s));
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * L, x1 = ((i + 1) / n) * L;
    for (let c = 0; c < 4; c++) {
      const [y0, z0] = corners[c], [y1, z1] = corners[(c + 1) % 4];
      tube(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)); // diagonal lacing
    }
  }
  return mergeGeometries(parts);
}

/** Soft volumetric light cone: bright at the source, fading along its length and at the edges. */
function beamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color('#ffffff') }, opacity: { value: 0.1 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float opacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float edge = pow(abs(dot(vN, vV)), 1.6); float along = pow(clamp(vUv.y, 0.0, 1.0), 1.6); float a = edge * along * opacity; gl_FragColor = vec4(color * a, a); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

function canvasTexture(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { c, g: c.getContext('2d'), t };
}

/** LED pixel grid used as an AO mask so screens read as real LED panels. */
function pixelMask() {
  const { c, g, t } = canvasTexture(16, 16);
  g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 16, 16);
  const gr = g.createRadialGradient(8, 8, 1, 8, 8, 7); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.7, '#d0d0d0'); gr.addColorStop(1, '#3a3a3a');
  g.fillStyle = gr; g.beginPath(); g.arc(8, 8, 7, 0, Math.PI * 2); g.fill();
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

export class Stage {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.opts = opts;
    this.colA = new THREE.Color('#4b2bff');
    this.colB = new THREE.Color('#00e5ff');
    this.nowPlaying = '';
    this.cues = { kick: 0, snare: 0, hat: 0, level: 0.5, build: 0, drop: false, downbeat: false, phrase: false };
    this.buildEnvironment(opts);
    this.buildStage();
    this.buildRunway();
    this.buildRoof();
    this.buildScreens();
    this.buildDJ();
    this.buildImag();
    this.buildLasers();
    this.buildFireworks();
    this.buildHaze();
    this.buildCrowd(opts.npcs ?? 24);
    this.lastBeat = -1;
  }

  buildEnvironment(opts) {
    const s = this.scene;
    s.background = new THREE.Color('#05030c');
    s.fog = new THREE.FogExp2('#0a0618', 0.0055);
    this.hemi = new THREE.HemisphereLight('#6a5cff', '#120a20', 0.9);
    s.add(this.hemi);
    // stage wash: coloured light thrown from the rig onto the crowd and stands
    this.wash = new THREE.DirectionalLight('#ff3df2', 1.2);
    this.wash.position.set(0, 30, -40); this.wash.target.position.set(0, 0, 30);
    // front-of-house key light: lights the stage front and the backs of the crowd
    this.foh = new THREE.DirectionalLight('#ffe2c4', 0.9);
    this.foh.position.set(0, 26, 70); this.foh.target.position.set(0, 4, -32);
    const moon = new THREE.DirectionalLight('#b9a8ff', 0.4);
    moon.position.set(30, 80, 60);
    s.add(this.wash, this.wash.target, this.foh, this.foh.target, moon);
    this.stadium = new Stadium(s, { mobile: opts.mobile });
  }

  buildStage() {
    const g = new THREE.Group();
    g.position.set(0, 0, -32);
    this.scene.add(g);
    this.stage = g;

    // deck: LED fascia on the front face, glossy flooring on top
    this.fascia = canvasTexture(1024, 32);
    this.fascia.t.wrapS = THREE.RepeatWrapping;
    const fasciaMat = this.fasciaMat = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffffff', emissiveMap: this.fascia.t, emissiveIntensity: 1.2, roughness: 0.5 });
    const top = material('floor', '#121216', { roughness: 0.35, metalness: 0.3, repeat: 8, envMapIntensity: 0.35, size: getTextureQuality().floor });
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, H, 96, 1, false, -Math.PI / 2, Math.PI), [fasciaMat, top, top]);
    deck.position.y = H / 2; deck.receiveShadow = true;
    g.add(deck);
    // back of the deck (flat side) so the stage is solid from every angle
    const back = new THREE.Mesh(new THREE.BoxGeometry(44, H, 0.4), material('metal', '#2a2a30'));
    back.position.set(0, H / 2, -0.2);
    g.add(back);
    this.deckEdge = new THREE.Mesh(new THREE.TorusGeometry(22.02, 0.08, 6, 96, Math.PI), new THREE.MeshBasicMaterial({ color: '#00e5ff' }));
    this.deckEdge.rotation.x = -Math.PI / 2; this.deckEdge.rotation.z = Math.PI; this.deckEdge.position.y = H + 0.02;
    g.add(this.deckEdge);

    // subwoofer row in the pit (front of stage)
    const grille = material('cotton', '#1a1a1e', { roughness: 0.9, repeat: 2 });
    const subGeo = new THREE.BoxGeometry(1.5, 1.0, 1);
    const cone = new THREE.CircleGeometry(0.42, 24);
    const coneMat = new THREE.MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.6, metalness: 0.3 });
    this.subCones = [];
    for (let i = 0; i < 26; i++) {
      const a = -Math.PI * 0.42 + (i / 25) * Math.PI * 0.84;
      const sub = new THREE.Group();
      sub.position.set(Math.sin(a) * 23.1, 0.5, Math.cos(a) * 23.1); sub.rotation.y = a;
      sub.add(new THREE.Mesh(subGeo, grille));
      const c1 = new THREE.Mesh(cone, coneMat); c1.position.z = 0.51; sub.add(c1);
      this.subCones.push(c1);
      g.add(sub);
    }

    // backstage wall + side masking that close the gap in the stadium bowl
    const scrim = material('fleece', '#0e0c14', { roughness: 1, repeat: [10, 5] });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(96, 46), scrim);
    wall.position.set(0, 23, -22);
    g.add(wall);
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(24, 40), scrim);
      wing.position.set(sx * 33, 20, -10); wing.rotation.y = -sx * Math.PI / 2.4;
      g.add(wing);
    }
    // scaffold pipes on the backstage wall
    const pipes = [];
    for (let i = 0; i <= 8; i++) { const p = new THREE.CylinderGeometry(0.12, 0.12, 46, 6); p.translate(-48 + i * 12, 23, -21.6); pipes.push(p); }
    for (let j = 0; j <= 4; j++) { const p = new THREE.CylinderGeometry(0.1, 0.1, 96, 6); p.rotateZ(Math.PI / 2); p.translate(0, 2 + j * 11, -21.6); pipes.push(p); }
    g.add(new THREE.Mesh(mergeGeometries(pipes), material('metal', '#55565c')));
  }

  /** Catwalk from the stage front into the crowd, ending in a round B-stage. */
  buildRunway() {
    const g = this.stage, { HALF, B_Z, B_STAGE_R } = RUNWAY;
    const zStart = 20.5, zEnd = B_Z + 32;        // stage-local (stage group sits at world z = -32)
    const len = zEnd - zStart;
    const sideTex = this.fascia.t.clone(); sideTex.repeat.set(3, 1);
    const sideMat = this.fasciaMat.clone(); sideMat.emissiveMap = sideTex;
    const top = material('floor', '#121216', { roughness: 0.32, metalness: 0.3, repeat: [1, 6], envMapIntensity: 0.35, size: getTextureQuality().floor });
    const dark = material('metal', '#141418');
    const walk = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, H, len), [sideMat, sideMat, top, dark, dark, dark]);
    walk.position.set(0, H / 2, zStart + len / 2); walk.receiveShadow = true;
    g.add(walk);
    const ringTex = this.fascia.t.clone(); ringTex.repeat.set(2, 1);
    const ringMat = this.fasciaMat.clone(); ringMat.emissiveMap = ringTex;
    const bTop = material('floor', '#121216', { roughness: 0.32, metalness: 0.3, repeat: 3, envMapIntensity: 0.35 });
    const bstage = new THREE.Mesh(new THREE.CylinderGeometry(B_STAGE_R, B_STAGE_R, H, 72), [ringMat, bTop, bTop]);
    bstage.position.set(0, H / 2, zEnd); bstage.receiveShadow = true;
    g.add(bstage);
    // glowing edge strips along the runway and round the B-stage
    this.runwayGlow = new THREE.MeshBasicMaterial({ color: '#00e5ff' });
    for (const sx of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, len - 2), this.runwayGlow); st.position.set(sx * (HALF - 0.04), H + 0.03, zStart + (len - 2) / 2); g.add(st); }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(B_STAGE_R - 0.04, 0.05, 6, 96), this.runwayGlow);
    ring.rotation.x = Math.PI / 2; ring.position.set(0, H + 0.03, zEnd); g.add(ring);
  }

  buildRoof() {
    const g = this.stage, steel = material('metal', '#b9bcc4');
    steel.envMapIntensity = 1.2;
    const H = 33, X = 28, Z0 = 2, Z1 = -18;
    const towerGeo = trussGeometry(H, 1.4);
    for (const x of [-X, X]) for (const z of [Z0, Z1]) {
      const t = new THREE.Mesh(towerGeo, steel); t.rotation.z = Math.PI / 2; t.position.set(x, 0, z); g.add(t);
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 2.4), steel); base.position.set(x, 0.2, z); g.add(base);
    }
    const spanX = trussGeometry(2 * X, 1.4);
    for (const z of [Z0, Z1, (Z0 + Z1) / 2]) { const b = new THREE.Mesh(spanX, steel); b.position.set(-X, H, z); g.add(b); }
    const spanZ = trussGeometry(Z0 - Z1, 1.4);
    for (const x of [-X, -X / 2, 0, X / 2, X]) { const b = new THREE.Mesh(spanZ, steel); b.rotation.y = Math.PI / 2; b.position.set(x, H, Z0); g.add(b); }

    // moving-head fixtures hung from the front truss, each with a soft beam
    this.beams = [];
    const headGeo = new THREE.CylinderGeometry(0.45, 0.6, 1.1, 16);
    const headMat = new THREE.MeshStandardMaterial({ color: '#15151a', metalness: 0.6, roughness: 0.35 });
    const beamGeo = new THREE.ConeGeometry(4.5, 44, 32, 1, true); beamGeo.translate(0, -22, 0);
    for (let i = 0; i < 9; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-24 + i * 6, H - 1.6, Z0);
      pivot.add(new THREE.Mesh(headGeo, headMat));
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.4, 16), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      lens.rotation.x = Math.PI / 2; lens.position.y = -0.56; pivot.add(lens);
      const beam = new THREE.Mesh(beamGeo, beamMaterial());
      pivot.add(beam);
      g.add(pivot);
      this.beams.push({ pivot, beam, lens, i, rx: 0.5, rz: 0, tx: 0.5, tz: 0 });
    }

    // blinders: rows of warm lamps on the front truss, fired on downbeats
    this.blinderMat = new THREE.MeshBasicMaterial({ color: '#000000' });
    const lamp = new THREE.CircleGeometry(0.5, 16), lamps = [];
    for (let i = 0; i < 16; i++) for (const row of [0, 1]) { const l = lamp.clone(); l.translate(-22.5 + i * 3, H - 3.2 - row * 1.2, Z0 + 0.8); lamps.push(l); }
    g.add(new THREE.Mesh(mergeGeometries(lamps), this.blinderMat));

    // line-array PA hung from the front towers (J-shaped curve)
    const box = new THREE.BoxGeometry(3.2, 0.9, 1.6);
    const paMat = material('cotton', '#16161a', { roughness: 0.85 });
    for (const sx of [-1, 1]) {
      const hang = new THREE.Group(); hang.position.set(sx * (X + 3.6), H - 2, Z0 + 1); hang.rotation.y = -sx * 0.25;
      let y = 0, tilt = 0;
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(box, paMat);
        tilt += i < 6 ? 0.02 : 0.06; y -= 0.92;
        m.position.set(0, y, Math.sin(tilt) * i * 0.4); m.rotation.x = tilt;
        hang.add(m);
      }
      g.add(hang);
    }
  }

  buildScreens() {
    const g = this.stage;
    // LED backdrop (visuals) with a visible pixel grid
    this.ledCv = canvasTexture(1024, 448);
    const mask = pixelMask(); mask.repeat.set(192, 84);
    this.ledMat = new THREE.MeshBasicMaterial({ map: this.ledCv.t, aoMap: mask, aoMapIntensity: 0.65, color: '#c8c8c8' });
    const geo = new THREE.PlaneGeometry(50, 22);
    const led = new THREE.Mesh(geo, this.ledMat);
    led.position.set(0, 13.5, -15);
    g.add(led);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(51.5, 23.5, 0.8), material('metal', '#1c1c22'));
    frame.position.set(0, 13.5, -15.5);
    g.add(frame);
    // centre video screen above the DJ (YouTube video is mapped here when playing)
    // the LED wall lights the stage, DJ and front rows with its own colours
    RectAreaLightUniformsLib.init();
    this.ledLight = new THREE.RectAreaLight('#ff3df2', 4, 50, 22);
    this.ledLight.position.set(0, 13.5, -32 - 14.6); this.ledLight.lookAt(0, 6, 0);
    this.scene.add(this.ledLight);
    this.videoScreen = new THREE.Mesh(new THREE.PlaneGeometry(19.2, 10.8), new THREE.MeshBasicMaterial({ color: '#000000' }));
    this.videoScreen.position.set(0, 18, -14.6);
    g.add(this.videoScreen);
    const vframe = new THREE.Mesh(new THREE.BoxGeometry(20, 11.6, 0.5), material('metal', '#0e0e12'));
    vframe.position.set(0, 18, -14.85);
    g.add(vframe);
    this.setVideoActive(false);
  }

  /** While YouTube plays, the screen is black and the video is mapped on top of it. */
  setVideoActive(on) {
    if (this.videoActive === on) return;
    this.videoActive = on;
    const m = this.videoScreen.material;
    if (!this.centerTex) { this.centerTex = this.ledCv.t.clone(); this.centerTex.repeat.set(0.4, 0.5); this.centerTex.offset.set(0.3, 0.32); } // shares the canvas, shows its centre
    m.map = on ? null : this.centerTex; m.color.set(on ? '#000000' : '#ffffff'); m.needsUpdate = true;
  }

  /** Side "IMAG" screens fed by a live camera (DJ close-up / crowd shot), like stadium shows. */
  buildImag() {
    this.imagRT = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType });
    this.imagCam = new THREE.PerspectiveCamera(26, 16 / 9, 0.5, 400);
    const mask = pixelMask(); mask.repeat.set(96, 54);
    this.imagMat = new THREE.MeshBasicMaterial({ map: this.imagRT.texture, aoMap: mask, aoMapIntensity: 0.4 });
    this.imagScreens = [];
    for (const sx of [-1, 1]) {
      const scr = new THREE.Group();
      scr.position.set(sx * 41, 21, -2); scr.rotation.y = -sx * 0.32;
      scr.add(new THREE.Mesh(new THREE.PlaneGeometry(17.6, 9.9), this.imagMat));
      const fr = new THREE.Mesh(new THREE.BoxGeometry(18.4, 10.7, 0.5), material('metal', '#141418')); fr.position.z = -0.3; scr.add(fr);
      this.stage.add(scr);
      this.imagScreens.push(scr);
    }
    this.imagEvery = 2; this.imagFrame = 0;
  }

  /** Render the live camera feed (call before the main render). */
  renderImag(renderer, scene, show, t) {
    if (!this.imagEvery) return;
    if (this.imagFrame++ % this.imagEvery) return;
    const shot = Math.floor(show.beat / 8) % 3, cam = this.imagCam;
    const djHead = new THREE.Vector3(); this.dj.userData.head.getWorldPosition(djHead);
    if (shot === 1) { cam.position.set(Math.sin(t * 0.2) * 6, 7, -20); cam.lookAt(0, 3, 25); cam.fov = 40; }                 // crowd shot from the stage
    else { cam.position.set(djHead.x + Math.sin(t * 0.3) * 1.2 + (shot ? 1.5 : -1), djHead.y + 0.2, djHead.z + (shot ? 9 : 5.5)); cam.lookAt(djHead.x, djHead.y - (shot ? 0.8 : 0.35), djHead.z); cam.fov = shot ? 28 : 20; } // DJ close-up / mid shot
    cam.updateProjectionMatrix();
    for (const s of this.imagScreens) s.visible = false; // no feedback loop
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.imagRT); renderer.render(scene, cam); renderer.setRenderTarget(prev);
    for (const s of this.imagScreens) s.visible = true;
  }

  /** Apply a graphics tier: area light, shadow map size, floor reflections. */
  setQuality(spec, renderer) {
    this.imagEvery = spec.imag;
    this.imagMat.map = spec.imag ? this.imagRT.texture : this.centerTex || this.ledCv.t; this.imagMat.needsUpdate = true;
    this.ledLight.visible = spec.area;
    const w = this.wash;
    w.castShadow = !!spec.shadows;
    if (spec.shadows && w.shadow.mapSize.x !== spec.shadows) { w.shadow.mapSize.set(spec.shadows, spec.shadows); w.shadow.map?.dispose(); w.shadow.map = null; }
    const cam = w.shadow.camera; // backlight shadows over the standing area and stage
    Object.assign(cam, { left: -55, right: 55, top: 50, bottom: -50, near: 5, far: 170 }); cam.updateProjectionMatrix();
    w.shadow.bias = -0.0004; w.shadow.normalBias = 0.03; w.shadow.radius = 3;
    this.stadium.setReflections(!!spec.reflect, renderer);
  }

  /** Four world-space corners of the video screen (TL, TR, BR, BL). */
  videoCorners() {
    this.videoScreen.updateWorldMatrix(true, false);
    const w = 9.6, h = 5.4;
    return [[-w, h], [w, h], [w, -h], [-w, -h]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(this.videoScreen.matrixWorld));
  }

  buildDJ() {
    const g = new THREE.Group();
    g.position.set(0, H, 6);
    g.scale.setScalar(BOOTH_SCALE);
    this.stage.add(g);
    this.djGroup = g;
    // booth: riser + table with LED front, two decks, mixer and laptop
    const riser = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 7), material('metal', '#1a1a20')); riser.position.set(0, 0.5, 0.5); g.add(riser);
    this.boothCv = canvasTexture(512, 96);
    const boothFront = new THREE.MeshStandardMaterial({ color: '#0b0b0e', emissive: '#ffffff', emissiveMap: this.boothCv.t, emissiveIntensity: 1, roughness: 0.4 });
    const dark = material('metal', '#141418');
    const table = new THREE.Mesh(new THREE.BoxGeometry(11, 3.6, 2.6), [dark, dark, dark, dark, boothFront, dark]);
    table.position.set(0, 1 + 1.8, 2.6); g.add(table);
    const topY = 1 + 3.6;
    const deckMat = new THREE.MeshStandardMaterial({ color: '#1d1d22', roughness: 0.4, metalness: 0.5 });
    const jogMat = new THREE.MeshStandardMaterial({ color: '#3a3a44', roughness: 0.25, metalness: 0.85 });
    this.jogs = [];
    for (const sx of [-1, 1]) {
      const cdj = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 1.7), deckMat); cdj.position.set(sx * 2.4, topY + 0.2, 2.6); g.add(cdj);
      const jog = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 32), jogMat); jog.position.set(sx * 2.4, topY + 0.44, 2.75); g.add(jog);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 6, 32), new THREE.MeshBasicMaterial({ color: '#00e5ff' })); ring.rotation.x = Math.PI / 2; ring.position.copy(jog.position); g.add(ring);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.4), new THREE.MeshBasicMaterial({ color: '#3a7bff' })); scr.rotation.x = -1.1; scr.position.set(sx * 2.4, topY + 0.46, 2.0); g.add(scr);
      this.jogs.push({ jog, ring });
    }
    const mixer = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.35, 1.6), deckMat); mixer.position.set(0, topY + 0.18, 2.6); g.add(mixer);
    const knobGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10), knobs = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) { const k = knobGeo.clone(); k.translate(-0.4 + c * 0.27, topY + 0.39, 2.0 + r * 0.25); knobs.push(k); }
    this.mixerKnobs = new THREE.Mesh(mergeGeometries(knobs), new THREE.MeshBasicMaterial({ color: '#ff3df2' })); g.add(this.mixerKnobs);
    const laptop = new THREE.Group(); laptop.position.set(4.8, topY, 2.2); laptop.rotation.y = -0.4;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.85), jogMat); base.position.y = 0.03; laptop.add(base);
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), new THREE.MeshBasicMaterial({ color: '#6f8cff' })); lid.position.set(0, 0.42, -0.4); lid.rotation.x = -0.25; laptop.add(lid);
    g.add(laptop);

    // NOVA: a human DJ (same rig as the fans, scaled up)
    this.dj = buildAvatar(DJ_LOOK);
    this.dj.scale.setScalar(DJ_SCALE);
    this.dj.position.set(0, 1, 0.2);
    g.add(this.dj);
    this.buildWalkPath();
  }

  /** World-space path from the booth, round the side of the decks, down the runway to the B-stage. */
  buildWalkPath() {
    this.stage.updateMatrixWorld(true);
    const booth = this.dj.getWorldPosition(new THREE.Vector3());
    const B = RUNWAY.B_Z, y = H;
    this.walkPath = [booth, new THREE.Vector3(2.6, y, booth.z + 0.05), new THREE.Vector3(2.6, y, booth.z + 2.7), new THREE.Vector3(0.6, y, booth.z + 7), new THREE.Vector3(0, y, -10.5), new THREE.Vector3(0, y, B - 2.5), new THREE.Vector3(0, y, B - 0.8)];
    // follow spot from the front-of-house tower, with a visible beam, for when the artist comes out
    this.spotTarget = new THREE.Object3D(); this.scene.add(this.spotTarget);
    this.followSpot = new THREE.SpotLight('#fff1dc', 0, 0, 0.07, 0.45, 0);
    this.followSpot.position.set(0, 30, 62); this.followSpot.target = this.spotTarget;
    this.scene.add(this.followSpot);
    const spotGeo = new THREE.ConeGeometry(1.6, 1, 24, 1, true); spotGeo.translate(0, -0.5, 0);
    this.spotBeam = new THREE.Mesh(spotGeo, beamMaterial()); this.spotBeam.visible = false;
    this.spotBeam.material.uniforms.color.value.set('#fff1dc');
    this.scene.add(this.spotBeam);
    this.walkLen = [0];
    for (let i = 1; i < this.walkPath.length; i++) this.walkLen.push(this.walkLen[i - 1] + this.walkPath[i].distanceTo(this.walkPath[i - 1]));
    this.events = [];
  }

  /** Point and heading at fraction s (0 = booth, 1 = B-stage) of the walk. */
  walkAt(s) {
    const L = this.walkLen, total = L[L.length - 1], d = Math.max(0, Math.min(1, s)) * total;
    let i = 1; while (i < L.length - 1 && L[i] < d) i++;
    const a = this.walkPath[i - 1], b = this.walkPath[i], f = (d - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1]);
    return { pos: a.clone().lerp(b, f), dir: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  /** Where the performer is in the show (same on every screen: driven by the show clock). */
  performerState(show) {
    const barPos = show.barPos ?? show.songT / 1.875, barSec = show.barSec || 1.875;
    const T = this.walkLen[this.walkLen.length - 1] / WALK_SPEED / barSec; // walk time in bars
    for (const w of WALKOUTS) {
      if (barPos >= w.arrive - T && barPos < w.arrive) return { phase: 'out', s: (barPos - (w.arrive - T)) / T };
      if (barPos >= w.arrive && barPos < w.back) return { phase: 'hype', s: 1, since: barPos - w.arrive };
      if (barPos >= w.back && barPos < w.back + T) return { phase: 'back', s: 1 - (barPos - w.back) / T };
    }
    return { phase: 'booth', s: 0 };
  }

  /** Performer: at the decks, walking the runway, or hyping the crowd on the B-stage. */
  updatePerformer(dt, show, cues, t, players = []) {
    const ps = this.performerState(show), u = this.dj.userData;
    if (ps.phase !== this.lastPhase) {
      if (ps.phase === 'hype') this.events.push('bstage');
      this.lastPhase = ps.phase;
    }
    this.performer = ps;
    // follow spot fades in while the artist is out
    const on = ps.phase !== 'booth';
    this.followSpot.intensity += ((on ? 5 : 0) - this.followSpot.intensity) * Math.min(1, dt * 3);
    this.spotBeam.visible = this.followSpot.intensity > 0.05;
    if (this.spotBeam.visible) {
      const head = this.dj.userData.head.getWorldPosition(new THREE.Vector3());
      this.spotTarget.position.copy(head).setY(head.y - 1);
      const from = this.followSpot.position, len = from.distanceTo(this.spotTarget.position);
      this.spotBeam.position.copy(from); this.spotBeam.scale.set(1, len, 1);
      this.spotBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), this.spotTarget.position.clone().sub(from).normalize());
      this.spotBeam.material.uniforms.opacity.value = 0.05 * (this.followSpot.intensity / 5);
    }
    if (ps.phase === 'booth') {
      this.dj.position.set(0, 1, 0.2); this.dj.rotation.y = 0;
      return this.animateDJ(dt, show, cues, t);
    }
    this.djGroup.position.y = H;
    const { pos, dir } = this.walkAt(ps.s);
    this.dj.position.copy(this.djGroup.worldToLocal(pos.clone()));
    const bar = Math.floor(show.beat / 4), beatIdx = Math.floor(show.beat);
    if (ps.phase === 'hype') {
      // face a fan who is close to the B-stage, otherwise work each side of the crowd in turn
      const djW = pos, near = players.filter(p => Math.hypot(p.x - djW.x, p.z - djW.z) < 11).sort((a, b) => Math.hypot(a.x - djW.x, a.z - djW.z) - Math.hypot(b.x - djW.x, b.z - djW.z))[0];
      const yaw = near ? Math.atan2(near.x - djW.x, near.z - djW.z) : [0, 1.3, -1.3, 0.6, -0.6, 0][bar % 6];
      let d = yaw - this.dj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.dj.rotation.y += d * Math.min(1, dt * 4);
      if (bar !== this.lastHypeBar) {
        this.lastHypeBar = bar;
        playEmote(this.dj, near && bar % 2 ? 'wave' : ['cheer', 'clap', 'dance', 'heart', 'thumbs', 'wave'][bar % 6]);
        if (bar % 4 === 0 && ps.since > 0.5) this.events.push('bstageSmall');
      }
      if (cues.dropAge < 1) playEmote(this.dj, 'cheer');
      animateAvatar(this.dj, dt, show.beat, false, 1.2);
    } else {
      // jog along the runway, waving to the crowd
      let d = (ps.phase === 'out' ? dir : dir + Math.PI) - this.dj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.dj.rotation.y += d * Math.min(1, dt * 8);
      u.emote = null;
      animateAvatar(this.dj, dt, show.beat, true, 1);
      if (beatIdx % 8 < 4) { u.armR.shoulder.rotation.z = 2.5; u.armR.elbow.rotation.z = Math.sin(t * 10) * 0.4; u.armR.shoulder.rotation.x = 0; }
    }
  }

  buildLasers() {
    this.lasers = [];
    const geo = new THREE.CylinderGeometry(0.05, 0.05, 90, 6, 1, true); geo.translate(0, 45, 0);
    for (let i = 0; i < 10; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-18 + i * 4, H + 0.3, -10.5);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ff3df2', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      pivot.add(m);
      this.scene.add(pivot);
      this.lasers.push({ pivot, m, i });
    }
  }

  buildFireworks() {
    this.fireworks = [];
    const N = 180;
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
    const origin = new THREE.Vector3((Math.random() - 0.5) * 70, 30 + Math.random() * 14, -36 + Math.random() * 15);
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

  buildHaze() {
    // low stage smoke: a few large, soft, slowly drifting sprites
    const { c, g, t } = canvasTexture(128, 128);
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); t.needsUpdate = true;
    this.haze = [];
    for (let i = 0; i < (this.opts.mobile ? 8 : 16); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, opacity: 0.12, depthWrite: false, color: '#9a8cff' }));
      s.scale.set(16, 6, 1);
      s.userData = { x: -20 + Math.random() * 40, z: -30 + Math.random() * 16, y: 3.5 + Math.random() * 2, ph: Math.random() * 6 };
      this.scene.add(s);
      this.haze.push(s);
    }
  }

  buildCrowd(count) {
    // Ambient NPC fans so the arena never feels empty (purely local).
    this.npcs = [];
    for (let i = 0; i < count; i++) {
      const a = buildAvatar(randomAvatar());
      do { const ang = Math.random() * Math.PI - Math.PI, r = 14 + Math.random() * 24; a.position.set(Math.cos(ang) * r * 1.3, 0, -4 + Math.random() * 30); }
      while ((Math.abs(a.position.x) < RUNWAY.W + 1 && a.position.z < RUNWAY.B_Z) || Math.hypot(a.position.x, a.position.z - RUNWAY.B_Z) < RUNWAY.B_R + 1);
      a.userData.baseYaw = Math.atan2(-a.position.x, -32 - a.position.z);
      a.rotation.y = Math.atan2(-a.position.x, -32 - a.position.z);
      a.userData.offset = Math.random() * 0.2;
      a.userData.hype = 0.6 + Math.random() * 0.6;
      this.scene.add(a);
      this.npcs.push(a);
    }
  }

  drawLED(show, cues, t) {
    const { g } = this.ledCv, W = 1024, H = 448;
    const A = '#' + this.colA.getHexString(), B = '#' + this.colB.getHexString();
    g.fillStyle = '#05030c'; g.fillRect(0, 0, W, H);
    const name = show.section.name;
    g.textAlign = 'center';
    if (show.section.intermission) {
      g.fillStyle = A; g.font = 'bold 52px system-ui'; g.fillText('NEXT SHOW IN', W / 2, 150);
      g.fillStyle = '#fff'; g.font = 'bold 150px system-ui'; g.fillText(`0:${String(Math.ceil(show.untilNextShow)).padStart(2, '0')}`, W / 2, 310);
    } else if (cues.level < 0.45 || ['Breakdown', 'Intro', 'Outro'].includes(name)) {
      for (let i = 0; i < 14; i++) {
        const r = ((t * 80 + i * 60) % 760);
        g.strokeStyle = i % 2 ? A : B; g.lineWidth = 6; g.globalAlpha = 1 - r / 760;
        g.beginPath(); g.ellipse(W / 2, H / 2, r, r * 0.45, 0, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
    } else {
      // spectrum-style bars driven by the analysed bands
      const bars = 48, bw = W / bars;
      for (let i = 0; i < bars; i++) {
        const band = i < 12 ? cues.kick : i < 30 ? cues.snare : cues.hat;
        const v = 0.15 + 0.55 * Math.abs(Math.sin(i * 0.7 + t * 3 + Math.sin(i + t))) * cues.level + band * 0.45;
        const h = Math.min(H, v * H);
        const grad = g.createLinearGradient(0, H, 0, H - h); grad.addColorStop(0, A); grad.addColorStop(1, B);
        g.fillStyle = grad; g.fillRect(i * bw + 3, H - h, bw - 6, h);
      }
    }
    // side panels carry the artist name; the centre is the video screen
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = 'bold 64px system-ui';
    g.fillText('NOVA', 150, 90); g.fillText('NOVA', W - 150, 90);
    if (this.nowPlaying) {
      g.fillStyle = 'rgba(5,3,12,0.8)'; g.fillRect(0, H - 52, W, 52);
      g.fillStyle = '#fff'; g.font = 'bold 32px system-ui'; g.textAlign = 'left';
      const txt = '♪  ' + this.nowPlaying, tw = g.measureText(txt).width + 120, x = W - ((t * 110) % (tw + W));
      g.fillText(txt, x, H - 16);
    }
    if (cues.kick > 0.05 && cues.level > 0.5) { g.fillStyle = `rgba(255,255,255,${(cues.kick * (REDUCED_MOTION ? 0.06 : 0.22)).toFixed(3)})`; g.fillRect(0, 0, W, H); }
    this.ledCv.t.needsUpdate = true;
  }

  drawFascia(t, cues) {
    const { g } = this.fascia, W = 1024;
    const A = this.colA.getStyle(), B = this.colB.getStyle();
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 32);
    // chase segments that jump on the kick
    const seg = 32, shift = Math.floor(t * 8 + cues.kick * 4) % 2;
    for (let i = 0; i < W / seg; i++) { g.fillStyle = (i + shift) % 2 ? A : B; g.globalAlpha = 0.35 + cues.kick * 0.65; g.fillRect(i * seg + 2, 4, seg - 4, 24); }
    g.globalAlpha = 1;
    this.fascia.t.needsUpdate = true;
  }

  drawBooth(t, cues) {
    const { g } = this.boothCv;
    g.fillStyle = '#05030c'; g.fillRect(0, 0, 512, 96);
    g.fillStyle = this.colB.getStyle(); g.globalAlpha = 0.5 + cues.kick * 0.5;
    g.font = 'bold 64px system-ui'; g.textAlign = 'center'; g.fillText('N O V A', 256, 72); g.globalAlpha = 1;
    this.boothCv.t.needsUpdate = true;
  }

  /** DJ performance: works the decks, cues in the headphones, hands up on drops. */
  animateDJ(dt, show, cues, t) {
    const u = this.dj.userData, sec = show.section;
    animateAvatar(this.dj, dt, show.beat, false, Math.max(0.6, cues.level));
    const { armL, armR } = u, bar = Math.floor(show.beat / 4);
    const side = (a, v) => { a.shoulder.rotation.z = a.side * v; };
    const onDecks = a => { a.shoulder.rotation.x = -0.95; side(a, 0.05); a.elbow.rotation.x = -0.75 + Math.sin(t * 3 + a.side) * 0.06; };
    const mode = sec.drop && bar - sec.from < 2 ? 'handsUp' : sec.drop || cues.level > 0.9 ? (bar % 2 ? 'pump' : 'decks') : bar % 4 === 3 ? 'cue' : 'decks';
    if (mode === 'decks') { onDecks(armL); onDecks(armR); }
    if (mode === 'cue') { onDecks(armR); armL.shoulder.rotation.x = -0.6; side(armL, 1.25); armL.elbow.rotation.x = -2.3; u.head.rotation.z = 0.18; }
    if (mode === 'pump') { onDecks(armL); armR.shoulder.rotation.x = -2.7 - cues.kick * 0.4; side(armR, 0.15); armR.elbow.rotation.x = -0.35 - cues.kick * 0.5; }
    if (mode === 'handsUp') for (const a of [armL, armR]) { a.shoulder.rotation.x = -2.8 + Math.sin(show.beat * Math.PI) * 0.2 * a.side; side(a, 0.45); a.elbow.rotation.x = -0.2; }
    u.head.rotation.x = Math.sin(show.beat * Math.PI * 2) * 0.22 * Math.min(1.2, cues.level + 0.3);
    u.pelvis.rotation.y = Math.sin(t * 0.5) * 0.12;
    this.djGroup.position.y = H + (sec.float ? 1.2 + Math.sin(t) * 0.6 : 0);
    for (const { jog } of this.jogs) jog.rotation.y -= dt * 3.5;
  }

  update(dt, show, energy, t, cuesIn) {
    const sec = show.section;
    const pal = PALETTES[sec.name] || PALETTES.Groove;
    const beatIdx = Math.floor(show.beat), bar = Math.floor(show.beat / 4), beatInBar = beatIdx % 4;
    // cues from the LightDirector (fall back to a beat-derived envelope)
    const ph = show.beat % 1;
    const cues = cuesIn || { kick: Math.pow(1 - ph, 4), snare: beatIdx % 2 ? Math.pow(1 - ph, 4) : 0, hat: Math.pow(1 - ((show.beat * 2) % 1), 6), level: sec.energy, build: sec.riser ? show.progress : 0, drop: false, dropAge: 99, downbeat: beatInBar === 0 && ph < 0.1, phrase: false };
    this.cues = cues;
    const hit = cues.kick;
    const swap = cues.level >= 0.9 && Math.floor(bar / 4) % 2 === 1;
    this.colA.lerp(new THREE.Color(pal[swap ? 1 : 0]), Math.min(1, dt * 4));
    this.colB.lerp(new THREE.Color(pal[swap ? 0 : 1]), Math.min(1, dt * 4));
    const pulse = hit * Math.min(1.3, cues.level);

    this.drawLED(show, cues, t);
    this.drawFascia(t, cues);
    if (beatIdx !== this.lastBoothBeat) { this.lastBoothBeat = beatIdx; this.drawBooth(t, cues); }

    this.deckEdge.material.color.copy(this.colB).multiplyScalar(0.6 + pulse);
    this.runwayGlow.color.copy(this.colB).multiplyScalar(0.6 + pulse);
    this.mixerKnobs.material.color.copy(this.colA);
    this.jogs.forEach(j => j.ring.material.color.copy(this.colB).multiplyScalar(0.5 + pulse));
    this.subCones.forEach(c => { c.scale.setScalar(1 + hit * 0.08); });
    this.hemi.color.copy(this.colA).multiplyScalar(0.45 + pulse * 0.4);
    this.ledLight.color.copy(this.colA).lerp(this.colB, 0.5);
    this.ledLight.intensity = sec.intermission ? 1.5 : 3 + hit * 5 * Math.min(1.2, cues.level);
    this.wash.color.copy(this.colB); this.wash.intensity = sec.intermission ? 0.2 : 0.5 + pulse * 1.3;
    this.stadium.update(dt, show, energy, t, this.colA, this.colB, this.nowPlaying, cues);
    this.stadium.ribbonMat.color.setScalar(0.55 + hit * 0.6 * Math.min(1, cues.level));

    // blinders: on detected kicks at bar starts while it's pumping, every kick right after a drop
    const dropStart = (sec.drop && show.bar - sec.from < 2) || cues.dropAge < 4;
    const blind = cues.level >= 0.85 && !sec.intermission && (beatInBar === 0 || dropStart) ? hit : 0;
    // strobe on snares/claps right after a drop, never faster than ~3 flashes per second (WCAG 2.3.1)
    if (cues.dropAge < 16 && cues.snare > 0.7 && t - (this.lastStrobe || 0) > 0.34 && !REDUCED_MOTION) { this.lastStrobe = t; this.strobe = 1; }
    this.strobe = (this.strobe || 0) * Math.exp(-dt / 0.04);
    this.blinderMat.color.setRGB(1, 0.82, 0.55).multiplyScalar(blind * (REDUCED_MOTION ? 0.35 : 1.6)).addScalar(this.strobe * 2);
    this.hemi.intensity = 0.9 + this.strobe * 2.5;

    this.updatePerformer(dt, show, cues, t, this.players);

    // lasers: formation changes every bar, brightness follows the hats and snares
    const lasersOn = cues.level >= 0.7 && !sec.intermission;
    this.lasers.forEach(({ pivot, m, i }) => {
      pivot.visible = lasersOn;
      if (!lasersOn) return;
      const spread = (i - 4.5) / 4.5, b = show.beat;
      let tilt = 1.05, sweep;
      switch (bar % 4) {
        case 0: sweep = spread * 0.9; break;
        case 1: sweep = Math.sin(b * Math.PI / 2 + i * 0.4) * 0.8; break;
        case 2: sweep = (i % 2 ? 1 : -1) * Math.sin(b * Math.PI / 2) * 0.9; break;
        default: sweep = spread * 0.5; tilt = 1.05 + (beatIdx % 2 ? 0.25 : -0.2);
      }
      pivot.rotation.set(tilt, 0, sweep);
      m.material.color.copy(i % 2 ? this.colA : this.colB);
      m.material.opacity = 0.15 + Math.max(hit, cues.snare * 0.8, cues.hat * 0.5) * 0.85;
    });

    // moving heads: new position on every beat (same on every screen), converge on the DJ in drops
    const hash = (a, c) => { const x = Math.sin(a * 127.1 + c * 311.7) * 43758.5453; return x - Math.floor(x); };
    this.beams.forEach(bm => {
      const { pivot, beam, lens, i } = bm;
      if (cues.level >= 0.75) {
        const step = sec.drop ? beatIdx : Math.floor(beatIdx / 2);
        if (sec.drop && beatIdx % 2) { bm.tx = 0.3; bm.tz = (4 - i) * 0.035; }
        else { bm.tx = 0.15 + hash(step, i) * 0.7; bm.tz = (hash(i, step) - 0.5) * 1.1; }
      } else { bm.tx = 0.45 + Math.sin(t * 0.7 + i) * 0.25; bm.tz = Math.sin(t * 0.5 + i * 0.8) * 0.45; }
      const k = Math.min(1, dt * (cues.level >= 0.75 ? 14 : 3));
      bm.rx += (bm.tx - bm.rx) * k; bm.rz += (bm.tz - bm.rz) * k;
      pivot.rotation.set(bm.rx, 0, bm.rz);
      const col = i % 2 ? this.colA : this.colB;
      beam.material.uniforms.color.value.copy(col);
      beam.material.uniforms.opacity.value = sec.intermission ? 0.05 : 0.12 + hit * 0.35 * Math.min(1.2, cues.level);
      lens.material.color.copy(col).multiplyScalar(0.6 + hit);
    });

    // haze drifts and glows with the wash
    for (const s of this.haze) {
      const d = s.userData;
      s.position.set(d.x + Math.sin(t * 0.1 + d.ph) * 3, d.y + Math.sin(t * 0.3 + d.ph) * 0.4, d.z);
      s.material.color.copy(this.colA).lerp(this.colB, 0.5 + Math.sin(t + d.ph) * 0.5).multiplyScalar(0.7 + hit * 0.6);
    }

    // fireworks on drops
    if (beatIdx !== this.lastBeat) {
      this.lastBeat = beatIdx;
      // fireworks now come from ShowFX (timed to downbeats)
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
    const out = this.performer && this.performer.phase !== 'booth', djW = out ? this.dj.getWorldPosition(new THREE.Vector3()) : null;
    for (const n of this.npcs) {
      const u = n.userData;
      const want = out ? Math.atan2(djW.x - n.position.x, djW.z - n.position.z) : u.baseYaw;
      let dy = want - n.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); n.rotation.y += dy * Math.min(1, dt * 2);
      if (out && this.performer.phase === 'hype' && !u.emote && Math.hypot(djW.x - n.position.x, djW.z - n.position.z) < 16 && Math.random() < dt * 0.5) playEmote(n, ['cheer', 'wave', 'heart'][Math.floor(Math.random() * 3)]);
      if (!u.emote && Math.random() < dt * 0.08 * cues.level) playEmote(n, ['dance', 'cheer', 'wave', 'spin', 'clap', 'laugh'][Math.floor(Math.random() * 6)]);
      animateAvatar(n, dt, show.beat + u.offset, false, cues.level * u.hype);
      n.position.y = sec.float ? 2 + Math.sin(t * 0.8 + u.offset * 30) * 1.2 : Math.max(0, n.position.y - dt * 6);
    }
  }
}
