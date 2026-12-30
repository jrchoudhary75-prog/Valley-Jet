/* =========================================================
   PROCEDURAL PBR TEXTURES  (albedo + normal + roughness)
   Everything is generated in code and tiles seamlessly
   ========================================================= */
'use strict';

const TEX = (() => {
  const rand = (x, y, s) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  // Tileable value noise: the lattice wraps every "f" cells
  function vnoise(u, v, f, s) {
    const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
    let xf = x - xi, yf = y - yi;
    xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf);
    const r = (i, j) => rand(i % f, j % f, s);
    const a = r(xi, yi), b = r(xi + 1, yi), c = r(xi, yi + 1), d = r(xi + 1, yi + 1);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
  }
  function fbm(u, v, f, s, octaves = 5) {
    let sum = 0, amp = 0.5, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += vnoise(u, v, f << o, s + o) * amp;
      total += amp; amp *= 0.55;
    }
    return sum / total;
  }

  function texture(data, size, srgb) {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.encoding = THREE.sRGBEncoding;
    t.needsUpdate = true;
    return t;
  }

  // fn(u, v) returns { h: height 0..1, c: [r, g, b], r: roughness 0..1 }
  function make(size, bump, fn) {
    const height = new Float32Array(size * size);
    const albedo = new Uint8Array(size * size * 4);
    const rough = new Uint8Array(size * size * 4);
    const normal = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x, p = fn(x / size, y / size);
        height[i] = p.h;
        albedo.set([p.c[0], p.c[1], p.c[2], p.r * 255], i * 4);   // alpha = roughness (used by terrain)
        rough.set([p.r * 255, p.r * 255, p.r * 255, 255], i * 4);
      }
    }
    const H = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (H(x - 1, y) - H(x + 1, y)) * bump, ny = (H(x, y - 1) - H(x, y + 1)) * bump;
        const l = Math.hypot(nx, ny, 1);
        normal.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
      }
    }
    return { map: texture(albedo, size, true), normalMap: texture(normal, size, false), roughnessMap: texture(rough, size, false) };
  }

  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, t)));
  const shade = (c, k) => c.map(v => Math.max(0, Math.min(255, v * k)));

  return {
    tools: { make, shade, mix, fbm, vnoise },
    grass: make(256, 4, (u, v) => {
      const big = fbm(u, v, 4, 1), fine = fbm(u, v, 32, 2, 3);
      return { h: fine, r: 0.92, c: shade(mix([48, 82, 30], [118, 128, 52], (big - 0.35) * 2.5), 0.6 + fine * 0.8) };
    }),
    rock: make(512, 9, (u, v) => {
      const n = fbm(u, v, 5, 3, 6);
      const crack = Math.pow(1 - Math.abs(fbm(u, v, 6, 9) * 2 - 1), 6);
      const strata = vnoise(u + n * 0.15, v + n * 0.25, 9, 5);
      return { h: n - crack * 0.25, r: 0.8, c: shade(mix([88, 80, 72], [152, 138, 120], strata), 0.5 + n * 0.9 - crack * 0.2) };
    }),
    snow: make(256, 2, (u, v) => {
      const n = fbm(u, v, 6, 11);
      return { h: n, r: 0.45 + fbm(u, v, 40, 12, 2) * 0.25, c: shade([236, 242, 250], 0.88 + n * 0.22) };
    }),
    sand: make(256, 3, (u, v) => {
      const n = fbm(u, v, 24, 13, 4);
      return { h: n, r: 0.85, c: shade([188, 165, 122], 0.65 + n * 0.7) };
    }),
    metal: make(256, 3, (u, v) => {
      const line = (u * 4 % 1 < 0.025 || v * 4 % 1 < 0.025) ? 1 : 0;
      const n = fbm(u, v, 8, 17);
      return { h: 0.5 - line * 0.3, r: 0.28 + n * 0.25 + line * 0.3, c: shade([255, 255, 255], 0.82 + n * 0.25 - line * 0.35) };
    }),
    concrete: make(256, 3, (u, v) => {
      const n = fbm(u, v, 8, 19), grain = vnoise(u, v, 128, 20);
      return { h: n + grain * 0.2, r: 0.85, c: shade([255, 255, 255], 0.6 + n * 0.4 + grain * 0.2) };
    }),
    water: make(256, 5, (u, v) => ({ h: fbm(u, v, 8, 23, 4), r: 0.1, c: [255, 255, 255] }))
  };
})();

/* ---------- Extra materials: one set for each kind of object ---------- */
(() => {
  const { make, shade, mix, fbm, vnoise } = TEX.tools;
  const add = (name, size, bump, fn) => { TEX[name] = make(size, bump, fn); };

  add('granite', 256, 8, (u, v) => {
    const n = fbm(u, v, 5, 31, 6), speck = vnoise(u, v, 96, 32);
    const crack = Math.pow(1 - Math.abs(fbm(u, v, 4, 33) * 2 - 1), 8);
    return { h: n - crack * 0.4, r: 0.75 - speck * 0.2, c: shade([140, 124, 112], 0.45 + n * 0.8 + (speck - 0.5) * 0.5 - crack * 0.3) };
  });
  add('sandstone', 256, 6, (u, v) => {
    const n = fbm(u, v, 6, 35), layer = vnoise(n * 0.2, v + n * 0.12, 12, 36);
    return { h: layer * 0.6 + n * 0.4, r: 0.88, c: shade(mix([150, 84, 50], [222, 168, 112], layer), 0.65 + n * 0.7) };
  });
  add('asphalt', 256, 3, (u, v) => {
    const g = vnoise(u, v, 128, 41), n = fbm(u, v, 6, 42);
    const lane = Math.abs(v - 0.5) < 0.018 && u % 0.25 < 0.14, edge = Math.abs(v - 0.5) > 0.42 && Math.abs(v - 0.5) < 0.45;
    const c = lane ? [225, 190, 60] : edge ? [215, 215, 205] : shade([62, 62, 66], 0.6 + g * 0.6 + n * 0.3);
    return { h: g * 0.5, r: lane || edge ? 0.5 : 0.92, c };
  });
  add('steel', 256, 5, (u, v) => {
    const rust = Math.max(0, fbm(u, v, 5, 44) - 0.56) * 5;
    const rivet = Math.hypot(u * 8 % 1 - 0.5, v * 8 % 1 - 0.5) < 0.13 && (u * 2 % 1 < 0.13 || v * 2 % 1 < 0.13);
    return { h: (rivet ? 0.9 : 0.4) - rust * 0.1, r: 0.4 + rust * 0.45, c: mix([176, 62, 44], [96, 52, 28], rust) };
  });
  add('bark', 128, 7, (u, v) => {
    const n = fbm(u, v, 4, 51), ridge = vnoise(u + n * 0.2, n * 0.3, 16, 52);
    return { h: ridge, r: 0.95, c: shade([104, 74, 50], 0.45 + ridge * 0.9) };
  });
  add('foliage', 256, 7, (u, v) => {
    const clump = fbm(u, v, 10, 53, 4), needle = vnoise(u + clump * 0.1, v * 0.25, 80, 54);
    return { h: clump * 0.7 + needle * 0.3, r: 0.85, c: shade([52, 96, 46], 0.3 + clump * 0.9 + needle * 0.5) };
  });
  add('fabric', 256, 3, (u, v) => {
    const weave = ((Math.floor(u * 128) + Math.floor(v * 128)) % 2) * 0.12;
    const seam = u * 12 % 1 < 0.04 || v * 5 % 1 < 0.02;
    const stripe = Math.floor(u * 12) % 2 ? 1 : 0.72;
    return { h: seam ? 0.2 : 0.5 + weave, r: 0.55, c: shade([255, 255, 255], (seam ? 0.45 : stripe) - weave * 0.5) };
  });
  add('wicker', 128, 6, (u, v) => {
    const row = Math.floor(v * 16), a = Math.abs(Math.sin((u * 16 + (row % 2) * 0.5) * Math.PI));
    const b = Math.sin(v * 16 % 1 * Math.PI);
    return { h: a * b, r: 0.8, c: shade([168, 118, 62], 0.35 + a * b * 0.8) };
  });
  add('paint', 256, 4, (u, v) => {
    const line = (u * 3 % 1 < 0.02 || v * 3 % 1 < 0.02) ? 1 : 0;
    const rivet = Math.hypot(u * 24 % 1 - 0.5, v * 24 % 1 - 0.5) < 0.15 && (u * 3 % 1 < 0.09 || v * 3 % 1 < 0.09);
    const dirt = fbm(u, v, 6, 61);
    return { h: 0.5 - line * 0.3 + (rivet ? 0.25 : 0), r: 0.3 + dirt * 0.3, c: shade([255, 255, 255], 0.75 + dirt * 0.4 - line * 0.3) };
  });
})();
