// Rendering pipeline + quality tiers.
//
// Principle: stay sharp. Auto mode removes expensive *effects* first and only
// lowers resolution in "Battery" mode, so the image never goes blurry.
//
//   tier     resolution        MSAA  bloom  shadows  LED area light  reflections  AO   grade
//   ultra    native (max 2x)   4x    full   2048     yes             floor mirror GTAO yes
//   high     native (max 2x)   4x    full   1024     yes             -            -    yes
//   medium   native (max 1.5x) 2x    half   -        yes             -            -    yes
//   battery  1x                -     half   -        -               -            -    -
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

export const TIERS = ['battery', 'medium', 'high', 'ultra'];
export const TIER_INFO = {
  ultra: { label: 'Ultra', desc: 'Reflections, ambient occlusion, sharp shadows' },
  high: { label: 'High', desc: 'Shadows, full glow, 4× anti-aliasing' },
  medium: { label: 'Medium', desc: 'Lighter effects, still full resolution' },
  battery: { label: 'Battery saver', desc: 'Lowest power, may look softer' },
};
const SPEC = {
  ultra: { maxRatio: 2, imag: 1,  samples: 4, bloomScale: 1, shadows: 2048, area: true, reflect: true, ao: true, grade: true },
  high: { maxRatio: 2, imag: 2,  samples: 4, bloomScale: 1, shadows: 1024, area: true, reflect: false, ao: false, grade: true },
  medium: { maxRatio: 1.5, imag: 3,  samples: 2, bloomScale: 0.5, shadows: 0, area: true, reflect: false, ao: false, grade: true },
  battery: { maxRatio: 1, imag: 0,  samples: 0, bloomScale: 0.5, shadows: 0, area: false, reflect: false, ao: false, grade: false },
};

/** Cinematic finish: gentle contrast/saturation, vignette and fine film grain (display space). */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, contrast: { value: 1.08 }, saturation: { value: 1.12 }, vignette: { value: 0.32 }, grain: { value: 0.025 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, contrast, saturation, vignette, grain; varying vec2 vUv;
    float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = (c.rgb - 0.5) * contrast + 0.5;
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - vignette * smoothstep(0.35, 0.85, d);
      c.rgb += (rand(vUv * 1000.0 + time) - 0.5) * grain;
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), c.a);
    }`,
};

/** Replaces NaN/Inf pixels with black before bloom, so one bad pixel can't be blurred across the screen. */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(min(c.rgb, vec3(64.0)), c.a); }`,
};

export class Graphics {
  constructor(renderer, scene, camera, { mobile, onTier } = {}) {
    Object.assign(this, { renderer, scene, camera, mobile, onTier });
    this.mode = 'auto';
    this.tier = mobile ? 'medium' : 'high';
    this.ceiling = mobile ? 'high' : 'ultra'; // auto never goes above this
    this.perf = { frames: 0, since: performance.now(), good: 0, bad: 0 };
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  get spec() { return SPEC[this.tier]; }

  /** mode: 'auto' | tier name */
  setMode(mode) {
    this.mode = mode;
    this.apply(mode === 'auto' ? this.tier : mode);
  }

  apply(tier) {
    const prev = this.tier;
    this.tier = tier;
    const s = SPEC[tier], r = this.renderer;
    const ratio = Math.min(devicePixelRatio || 1, s.maxRatio);
    if (ratio !== this.ratio) { this.ratio = ratio; r.setPixelRatio(ratio); r.setSize(innerWidth, innerHeight, false); }
    if (r.shadowMap.enabled !== !!s.shadows) {
      r.shadowMap.enabled = !!s.shadows;
      this.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
    }
    this.buildComposer();
    this.onTier?.(tier, s, prev);
  }

  buildComposer() {
    const s = this.spec, w = innerWidth, h = innerHeight;
    this.composer?.dispose?.();
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: s.samples });
    const c = this.composer = new EffectComposer(this.renderer, rt);
    c.setPixelRatio(this.ratio);
    c.addPass(new RenderPass(this.scene, this.camera));
    c.addPass(new ShaderPass(SanitizeShader));
    if (s.ao) {
      this.ao = new GTAOPass(this.scene, this.camera, w, h);
      this.ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1 });
      this.ao.blendIntensity = 0.85;
      c.addPass(this.ao);
    } else this.ao = null;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w * s.bloomScale, h * s.bloomScale), 0.55, 0.5, 0.55);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
    this.grade = s.grade ? new ShaderPass(GradeShader) : null;
    if (this.grade) c.addPass(this.grade);
    c.setSize(w, h);
    if (s.bloomScale < 1) this.bloom.setSize(w * s.bloomScale, h * s.bloomScale);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    if (this.spec.bloomScale < 1) this.bloom.setSize(w * this.spec.bloomScale, h * this.spec.bloomScale);
  }

  render(t, bloomStrength) {
    this.bloom.strength = bloomStrength;
    if (this.grade) this.grade.uniforms.time.value = t % 100;
    this.composer.render();
    this.adapt();
  }

  /** Auto mode: step effects down when slow, back up when there is headroom. Resolution is never reduced. */
  adapt() {
    const p = this.perf, now = performance.now();
    p.frames++;
    if (now - p.since < 3000) return;
    this.fps = (p.frames * 1000) / (now - p.since);
    p.frames = 0; p.since = now;
    if (this.mode !== 'auto') return;
    const i = TIERS.indexOf(this.tier), ceil = TIERS.indexOf(this.ceiling);
    // Each switch rebuilds render targets, so avoid flip-flopping: step down only after two slow
    // readings in a row, and never step back up after having stepped down this session.
    if (this.fps < 26 && i > 1) { if (++p.bad >= 2) { p.bad = 0; p.good = 0; this.steppedDown = true; this.apply(TIERS[i - 1]); } }
    else { p.bad = 0; if (!this.steppedDown && this.fps > 57 && i < ceil) { if (++p.good >= 4) { p.good = 0; this.apply(TIERS[i + 1]); } } else p.good = 0; }
  }
}
