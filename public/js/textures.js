// Procedural PBR-style textures (colour + normal maps) generated on <canvas>.
// Everything is original, so there are no licensing concerns and nothing to download.
import * as THREE from 'three';

const cache = new Map();
let QUALITY = { size: 256, anisotropy: 4, floor: 512 };
let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function hexToRgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
const clamp = v => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Smooth value noise (tileable), returns Float32Array in 0..1 */
function valueNoise(size, cells, octaves = 3) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o, grid = new Float32Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const gx = (x / size) * n, gy = (y / size) * n, x0 = Math.floor(gx), y0 = Math.floor(gy);
      const fx = gx - x0, fy = gy - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const g = (a, b) => grid[((b % n) * n) + (a % n)];
      const top = g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx, bot = g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx;
      out[y * size + x] += (top * (1 - sy) + bot * sy) * amp;
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Soft fabric creases (mostly vertical, wavy), added to cloth height fields. */
function folds(size, h, amount) {
  const n = valueNoise(size, 3, 2);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size;
    const crease = Math.pow(Math.abs(Math.sin((u * 3 + n[i] * 0.9) * Math.PI)), 6);
    h[i] = h[i] * (1 - amount) + (h[i] * 0.6 + crease * 0.8) * amount;
  }
  return h;
}

/** Build a normal map from a height field (Sobel), tileable. */
function normalFromHeight(h, size, strength) {
  const c = canvas(size), g = c.getContext('2d'), img = g.createImageData(size, size), d = img.data;
  const H = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    let nx = -dx * strength, ny = -dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function toTexture(c, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = QUALITY.anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Paint a colour map from a height field: colour = base * (shade(h)) + per-pixel tint.
 * paint(x, y, h) may return [r,g,b] multipliers or overrides.
 */
function paintMap(size, h, base, shade, paint) {
  const c = canvas(size), g = c.getContext('2d'), img = g.createImageData(size, size), d = img.data;
  const [r, gg, b] = hexToRgb(base);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, k = 1 - shade + shade * 2 * h[i];
    let col = [r * k, gg * k, b * k];
    if (paint) col = paint(x, y, h[i], col) || col;
    d[i * 4] = clamp(col[0]); d[i * 4 + 1] = clamp(col[1]); d[i * 4 + 2] = clamp(col[2]); d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

const KINDS = {
  // fine jersey knit: tiny vertical "v" stitches + soft noise
  cotton(size, base) {
    const n = valueNoise(size, 8, 3), h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const st = Math.abs(Math.sin((x / size) * Math.PI * 96 + Math.sin((y / size) * Math.PI * 128) * 0.8));
      h[y * size + x] = 0.55 * st + 0.45 * n[y * size + x];
    }
    folds(size, h, 0.35);
    return { map: paintMap(size, h, base, 0.06), h, strength: 1.1, repeat: 6, roughness: 0.92 };
  },
  // 3/1 diagonal twill with white weft flecks and fading
  denim(size, base) {
    const n = valueNoise(size, 6, 4), h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const tw = ((x + y) % 6) / 6, fleck = rand() < 0.04 ? 1 : 0;
      h[y * size + x] = 0.6 * (tw > 0.5 ? 1 : 0.3) + 0.25 * n[y * size + x] + 0.15 * fleck;
    }
    const map = paintMap(size, h, base, 0.2, (x, y, v, col) => {
      const fade = 1 + Math.max(0, n[y * size + x] - 0.55) * 0.4;
      if (((x + y) % 6) === 0 && rand() < 0.35) return [col[0] * 1.25 + 18, col[1] * 1.25 + 18, col[2] * 1.2 + 18];
      return [col[0] * fade, col[1] * fade, col[2] * fade];
    });
    folds(size, h, 0.3);
    return { map, h, strength: 1.3, repeat: 5, roughness: 0.95 };
  },
  // brushed fleece / hoodie: soft clumps
  fleece(size, base) {
    const n = valueNoise(size, 16, 4), h = new Float32Array(size * size);
    for (let i = 0; i < h.length; i++) h[i] = n[i] * 0.8 + rand() * 0.2;
    return { map: paintMap(size, h, base, 0.08), h, strength: 0.8, repeat: 4, roughness: 1 };
  },
  // pebbled leather with creases
  leather(size, base) {
    const n = valueNoise(size, 24, 3), c2 = valueNoise(size, 4, 2), h = new Float32Array(size * size);
    for (let i = 0; i < h.length; i++) h[i] = Math.pow(n[i], 1.6) * 0.8 + Math.abs(c2[i] - 0.5) * 0.4;
    return { map: paintMap(size, h, base, 0.12), h, strength: 1.6, repeat: 3, roughness: 0.42 };
  },
  // flannel plaid: crossing coloured bands on twill
  flannel(size, base) {
    const n = valueNoise(size, 8, 2), h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = ((x + y) % 4) / 4 * 0.5 + n[y * size + x] * 0.5;
    const band = v => { const m = v % 64; return m < 18 ? 0.45 : m < 22 || (m > 40 && m < 44) ? 1.6 : 1; };
    const map = paintMap(size, h, base, 0.15, (x, y, v, col) => { const k = (band(x) + band(y)) / 2; return [col[0] * k, col[1] * k, col[2] * k]; });
    return { map, h, strength: 0.9, repeat: 3, roughness: 0.95 };
  },
  // skin: very fine pores and a gentle uneven tone (no blotches)
  skin(size, base) {
    const n = valueNoise(size, 3, 2), h = new Float32Array(size * size);
    for (let i = 0; i < h.length; i++) h[i] = n[i] * 0.5 + rand() * 0.5;
    const map = paintMap(size, h, base, 0.015, (x, y, v, col) => { const t = (n[y * size + x] - 0.5) * 0.06; return [col[0] * (1 + t), col[1], col[2] * (1 - t)]; });
    return { map, h, strength: 0.1, repeat: 1, roughness: 0.58 };
  },
  // hair: long strands with highlights
  hair(size, base) {
    const h = new Float32Array(size * size), col = new Float32Array(size);
    for (let x = 0; x < size; x++) col[x] = rand();
    const n = valueNoise(size, 4, 2);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = col[x] * 0.7 + n[y * size + x] * 0.3;
    return { map: paintMap(size, h, base, 0.22), h, strength: 1.4, repeat: 3, roughness: 0.5 };
  },
  // knit beanie: chunky rib
  knit(size, base) {
    const n = valueNoise(size, 8, 2), h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const rib = Math.abs(Math.sin((x / size) * Math.PI * 24)), row = Math.abs(Math.sin((y / size) * Math.PI * 40 + (x % 21 < 10 ? 0.6 : -0.6)));
      h[y * size + x] = rib * 0.6 + row * 0.25 + n[y * size + x] * 0.15;
    }
    return { map: paintMap(size, h, base, 0.3), h, strength: 2.5, repeat: 2, roughness: 1 };
  },
  // poured concrete with aggregate and stains
  concrete(size, base) {
    const n = valueNoise(size, 6, 5), h = new Float32Array(size * size);
    for (let i = 0; i < h.length; i++) h[i] = n[i] * 0.75 + (rand() < 0.03 ? 0.4 : rand() * 0.15);
    return { map: paintMap(size, h, base, 0.3), h, strength: 1.5, repeat: 8, roughness: 0.9 };
  },
  // rubber event flooring tiles (stadium turf protection)
  floor(size, base) {
    const n = valueNoise(size, 10, 3), h = new Float32Array(size * size), tile = size / 4;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const edge = (x % tile < 2 || y % tile < 2) ? 0 : 1;
      const dots = (Math.hypot((x % 16) - 8, (y % 16) - 8) < 3) ? 0.25 : 0;
      h[y * size + x] = edge * (0.6 + dots + n[y * size + x] * 0.15);
    }
    return { map: paintMap(size, h, base, 0.1), h, strength: 1.0, repeat: 22, roughness: 0.7 };
  },
  // brushed steel for truss and towers
  metal(size, base) {
    const h = new Float32Array(size * size), row = new Float32Array(size);
    for (let y = 0; y < size; y++) row[y] = rand();
    const n = valueNoise(size, 4, 2);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = row[y] * 0.5 + n[y * size + x] * 0.5;
    return { map: paintMap(size, h, base, 0.18), h, strength: 0.8, repeat: 2, roughness: 0.35, metalness: 0.85 };
  },
};

/**
 * Returns { map, normalMap, roughness, metalness } for a material kind + colour.
 * Textures are cached, so many avatars share the same GPU memory.
 */
export function surface(kind, color, size = 256) {
  const key = `${kind}:${color}:${size}`;
  if (cache.has(key)) return cache.get(key);
  seed = 7 + kind.length * 101 + parseInt(color.slice(1), 16) % 997;
  const r = KINDS[kind](size, color);
  const out = {
    map: toTexture(r.map, r.repeat),
    normalMap: toTexture(normalFromHeight(r.h, size, r.strength), r.repeat, false),
    roughness: r.roughness ?? 0.8,
    metalness: r.metalness ?? 0,
  };
  cache.set(key, out);
  return out;
}

/** Set once at startup: bigger textures + max anisotropy on desktops, lighter on phones. */
export function setTextureQuality(q) { QUALITY = { ...QUALITY, ...q }; }
export const getTextureQuality = () => QUALITY;

/**
 * A MeshStandardMaterial for a texture kind. Pass { repeat } to get a private
 * copy of the (cached) textures with its own tiling, so other materials aren't affected.
 */
export function material(kind, color, extra = {}) {
  const { size = QUALITY.size, repeat, ...props } = extra;
  const s = surface(kind, color, size);
  let map = s.map, normalMap = s.normalMap;
  if (repeat) {
    const [rx, ry] = Array.isArray(repeat) ? repeat : [repeat, repeat];
    map = map.clone(); normalMap = normalMap.clone();
    map.repeat.set(rx, ry); normalMap.repeat.set(rx, ry);
    map.needsUpdate = normalMap.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({ map, normalMap, roughness: s.roughness, metalness: s.metalness, ...props });
}
