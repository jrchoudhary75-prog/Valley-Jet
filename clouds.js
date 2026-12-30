/* =========================================================
   VOLUMETRIC CLOUDS  (ray marching + noise erosion)
   Shape  : Perlin-Worley 3D noise
   Erosion: high frequency Worley noise eats away the edges
   ========================================================= */
'use strict';

const CLOUDS = (() => {
  const hash = (x, y, z, s) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.19) * 43758.5453;
    return n - Math.floor(n);
  };
  const wrap = (i, f) => ((i % f) + f) % f;

  // Tileable Worley (cellular) noise: 1 at cell centres, 0 far away
  function worleyGrid(f, s) {
    const pts = [];
    for (let z = 0; z < f; z++) for (let y = 0; y < f; y++) for (let x = 0; x < f; x++)
      pts.push([hash(x, y, z, s), hash(x, y, z, s + 1), hash(x, y, z, s + 2)]);
    return (u, v, w) => {
      const x = u * f, y = v * f, z = w * f, xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
      let best = 1;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cx = xi + dx, cy = yi + dy, cz = zi + dz;
        const p = pts[(wrap(cz, f) * f + wrap(cy, f)) * f + wrap(cx, f)];
        const a = cx + p[0] - x, b = cy + p[1] - y, c = cz + p[2] - z;
        const d = a * a + b * b + c * c;
        if (d < best) best = d;
      }
      return 1 - Math.sqrt(best);
    };
  }
  function valueNoise(u, v, w, f) {
    const x = u * f, y = v * f, z = w * f, xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const s = t => t * t * (3 - 2 * t), a = s(x - xi), b = s(y - yi), c = s(z - zi);
    const h = (i, j, k) => hash(wrap(xi + i, f), wrap(yi + j, f), wrap(zi + k, f), 7);
    const l = (p, q, t) => p + (q - p) * t;
    return l(l(l(h(0,0,0), h(1,0,0), a), l(h(0,1,0), h(1,1,0), a), b),
             l(l(h(0,0,1), h(1,0,1), a), l(h(0,1,1), h(1,1,1), a), b), c);
  }
  function volume(size, fn) {
    const data = new Uint8Array(size * size * size);
    let i = 0;
    for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      data[i++] = Math.max(0, Math.min(255, fn(x / size, y / size, z / size) * 255));
    const t = new THREE.DataTexture3D(data, size, size, size);
    t.format = THREE.RedFormat;
    t.type = THREE.UnsignedByteType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }

  const w4 = worleyGrid(4, 1), w8 = worleyGrid(8, 2), w12 = worleyGrid(12, 3);
  const base = volume(64, (u, v, w) => {
    const perlin = valueNoise(u, v, w, 4) * 0.55 + valueNoise(u, v, w, 8) * 0.3 + valueNoise(u, v, w, 16) * 0.15;
    const worley = w4(u, v, w) * 0.625 + w8(u, v, w) * 0.25 + w12(u, v, w) * 0.125;
    return (perlin - (worley - 1)) / (2 - worley);              // remap: Perlin-Worley
  });
  const d4 = worleyGrid(4, 11), d8 = worleyGrid(8, 12), d16 = worleyGrid(16, 13);
  const detail = volume(32, (u, v, w) => d4(u, v, w) * 0.625 + d8(u, v, w) * 0.25 + d16(u, v, w) * 0.125);

  const uniforms = { baseNoise: { value: base }, detailNoise: { value: detail }, cloudTime: { value: 0 } };

  const GLSL = `
    precision highp sampler3D;
    uniform sampler3D baseNoise, detailNoise;
    uniform float cloudTime;
    const float CLOUD_LOW = 620.0, CLOUD_HIGH = 1150.0;    // above the mountain tops

    float remap(float v, float a, float b, float c, float d) {
      return c + (clamp(v, a, b) - a) / (b - a) * (d - c);
    }

    float cloudDensity(vec3 p, bool erode) {
      float h = (p.y - CLOUD_LOW) / (CLOUD_HIGH - CLOUD_LOW);
      if (h <= 0.0 || h >= 1.0) return 0.0;
      vec3 q = p + vec3(cloudTime * 12.0, 0.0, cloudTime * 4.0);     // wind
      float weather = texture(baseNoise, vec3(q.xz / 9000.0, 0.37).xzy).r;
      float coverage = clamp((weather - 0.45) * 2.2, 0.0, 0.75);
      float shape = texture(baseNoise, q / 1900.0).r;
      shape *= smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.45, h);   // flat base, round top
      float d = remap(shape, 1.0 - coverage, 1.0, 0.0, 1.0);
      if (d <= 0.0 || !erode) return d;
      // Noise erosion: wispy at the bottom, billowy at the top
      float n = texture(detailNoise, q / 330.0).r;
      n = mix(n, 1.0 - n, clamp(h * 3.0, 0.0, 1.0));
      return remap(d, n * 0.45, 1.0, 0.0, 1.0);
    }

    float hg(float mu, float g) {
      return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
    }

    // Returns colour in rgb and how much sky is still visible in a
    vec4 marchClouds(vec3 ro, vec3 rd, vec3 sunDir, vec3 sunTint, int steps) {
      if (steps < 1 || rd.y < 0.025) return vec4(0.0, 0.0, 0.0, 1.0);
      float t0 = (CLOUD_LOW - ro.y) / rd.y;
      float t1 = min((CLOUD_HIGH - ro.y) / rd.y, t0 + 3200.0);
      if (t0 > 14000.0) return vec4(0.0, 0.0, 0.0, 1.0);
      float dt = (t1 - t0) / float(steps);
      float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      float t = t0 + dt * jitter;
      float mu = dot(rd, sunDir);
      float phase = mix(hg(mu, 0.65), hg(mu, -0.2), 0.35);
      vec3 sum = vec3(0.0);
      float trans = 1.0;
      for (int i = 0; i < 64; i++) {
        if (i >= steps || trans < 0.03) break;
        vec3 p = ro + rd * t;
        float d = cloudDensity(p, true);
        if (d > 0.002) {
          float shadow = 0.0;                      // march towards the sun
          for (int j = 1; j <= 4; j++) shadow += cloudDensity(p + sunDir * float(j * j) * 18.0, j < 3) * float(j) * 36.0;
          float light = max(exp(-shadow * 0.022), exp(-shadow * 0.005) * 0.3);
          float h = (p.y - CLOUD_LOW) / (CLOUD_HIGH - CLOUD_LOW);
          vec3 ambient = mix(vec3(0.22, 0.27, 0.36), vec3(0.55, 0.68, 0.9), h);
          vec3 col = sunTint * light * phase * 16.0 + ambient * (0.35 + 0.45 * clamp(sunDir.y * 2.0, 0.0, 1.0));
          float a = 1.0 - exp(-d * dt * 0.02);
          sum += trans * a * col;
          trans *= 1.0 - a;
        }
        t += dt;
      }
      // Far clouds melt into the horizon
      float fade = exp(-max(t0 - 1500.0, 0.0) * 0.00018) * smoothstep(0.025, 0.09, rd.y);
      return vec4(sum * fade, mix(1.0, trans, fade));
    }
  `;
  return { uniforms, GLSL };
})();
