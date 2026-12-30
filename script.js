/* =========================================================
   VALLEY JET  -  Three.js flight game
   Units: metre, second, kilogram, newton
   ========================================================= */
'use strict';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------------- Aircraft constants ---------------- */
const P = {
  mass: 9000,          // kg
  wingArea: 30,        // m^2
  maxThrust: 70000,    // N
  boost: 40000,        // N, afterburner while Shift is held
  rho: 1.2,            // air density, kg/m^3
  g: 9.81,
  cd0: 0.06,           // parasite drag
  k: 0.08,             // induced drag factor
  stall: 0.30,         // stall angle (rad), about 17 degrees
  maxBank: 1.15,       // how far the jet tilts with Assist ON (rad)
  turnBoost: 0.35      // extra turning with Assist ON (rad/s), raise for sharper turns
};

/* ---------------- Renderer and scene ---------------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));

renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;

const scene = new THREE.Scene();
// fog.color carries the sun direction (see atmosphere.js)
scene.fog = new THREE.Fog(0x000000, 1, 2);

const camera = new THREE.PerspectiveCamera(70, 1, 1, 6000);
camera.layers.enable(1);                                 // water

const sunDir = V(0, 1, 0);
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
const ambient = new THREE.HemisphereLight(0xbfd8ff, 0x3d3a28, 0.25);
scene.add(sun, ambient);

/* ---------------- Sky + environment light from the sky ---------------- */
const sky = createSky(sunDir);
sky.scale.setScalar(4500);
sky.renderOrder = 1;
sky.frustumCulled = false;
scene.add(sky);

const envScene = new THREE.Scene();
const envSky = createSky(sunDir);
envSky.material.uniforms.linearOutput.value = 1;
envSky.scale.setScalar(10);
envSky.material.uniforms.cloudSteps = { value: 20 };
envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = null;

const TIMES = [
  { name: 'DIN (day)',     dir: [0.70, 0.62, -0.35] },
  { name: 'SHAAM (sunset)', dir: [0.22, 0.17, -0.96] },
  { name: 'SUBAH (morning)', dir: [-0.75, 0.32, -0.30] }
];
let timeIndex = 0;
function setTimeOfDay(i) {
  timeIndex = i;
  sunDir.set(...TIMES[i].dir).normalize();
  scene.fog.color.setRGB(sunDir.x, sunDir.y, sunDir.z);
  // Sunlight turns orange when it travels through more air
  const m = 1 / (sunDir.y + 0.05);
  sun.color.setRGB(Math.exp(-0.06 * m), Math.exp(-0.12 * m), Math.exp(-0.25 * m));
  sun.position.copy(sunDir);
  if (envTarget) envTarget.dispose();
  envTarget = pmrem.fromScene(envScene);
  scene.environment = envTarget.texture;
}
setTimeOfDay(0);

// Cloud quality (key G)
const QUALITY = [{ name: 'CLOUDS: HIGH', steps: 44 }, { name: 'CLOUDS: LOW', steps: 22 }, { name: 'CLOUDS: OFF', steps: 0 }];
let quality = 0;
function setQuality(i) {
  quality = i;
  sky.material.uniforms.cloudSteps.value = QUALITY[i].steps;
}

// Real-time shadows only around the jet (self shadowing)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 80 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun.target);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// PBR material; "set" is a texture set from textures.js. Cached so they are reused
const materials = new Map();
function mat(color, set = null, extra = {}) {
  const key = color + '|' + (set ? set.map.uuid : '') + '|' + JSON.stringify(extra);
  if (!materials.has(key)) {
    const m = new THREE.MeshStandardMaterial(Object.assign(
      { roughness: set ? 1 : 0.7, metalness: 0 }, set, extra));
    m.color.set(color).convertSRGBToLinear();
    materials.set(key, m);
  }
  return materials.get(key);
}
// Stretch UVs so that textures keep their real size on big objects
function tile(geo, u, v) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geo;
}

/* =========================================================
   TERRAIN  (s = distance travelled forward, s = -z)
   ========================================================= */
function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

// Airports. "course" is set only in competition mode
let course = null;
const LAND = 12000, LAND_LENGTH = 1600;
const zone = (s, a, b, blend) => smooth((s - a + blend) / blend) * smooth((b + blend - s) / blend);
const flatness = s => Math.max(zone(s, -450, 950, 300), course ? zone(s, LAND - 150, LAND + 1750, 450) : 0);

// Valley centre line and half width (the valley is straight near airports)
const curve = s => clamp((s - 900) / 1200, 0, 1) * (200 * Math.sin(s / 700) + 60 * Math.sin(s / 330));
function centerX(s) {
  const x = curve(s);
  if (!course) return x;
  return x + (curve(LAND) - x) * zone(s, LAND - 1300, LAND + 2000, 700);
}
const halfW = s => {
  const w = 210 - clamp(s * 0.006, 0, 60) + 20 * Math.sin(s / 490);
  return w + (240 - w) * flatness(s);
};

function rawHeight(x, s) {
  const d = Math.abs(x - centerX(s));
  const flat = flatness(s) * smooth((200 - d) / 50);
  if (flat >= 1) return FIELD_Y;
  let h = -6;                                              // river bed
  if (d >= 45) {
    const wall = clamp((d - halfW(s) * 0.65) / 280, 0, 1);
    const n = noise(x / 130, s / 130) * 0.7 + noise(x / 47, s / 47) * 0.3;
    const bank = smooth((d - 45) / 30);
    h = -6 + bank * (10 + n * 14) + Math.pow(wall, 1.2) * 300 + wall * n * 190;
  }
  return h + (FIELD_Y - h) * flat;
}

const CELL = 25, CHUNK = 500, XMIN = -1300, NX = 104, NS = CHUNK / CELL;

// Exactly the same triangles as the visible mesh, so collision matches what you see
function meshHeight(x, s) {
  const gx = (x - XMIN) / CELL, gs = s / CELL;
  const i = Math.floor(gx), j = Math.floor(gs);
  const fx = gx - i, fs = gs - j;
  const h = (a, b) => rawHeight(XMIN + a * CELL, b * CELL);
  const y = (fx + fs <= 1)
    ? h(i, j) + (h(i + 1, j) - h(i, j)) * fx + (h(i, j + 1) - h(i, j)) * fs
    : h(i + 1, j + 1) + (h(i, j + 1) - h(i + 1, j + 1)) * (1 - fx) + (h(i + 1, j) - h(i + 1, j + 1)) * (1 - fs);
  return y;
}
const groundAt = (x, s) => Math.max(meshHeight(x, s), WATER_LEVEL);

/* Terrain: PBR triplanar shader that blends sand, grass, rock and snow */
const terrainMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
terrainMat.onBeforeCompile = shader => {
  ['sand', 'grass', 'rock', 'snow'].forEach(n => {
    shader.uniforms[n + 'Map'] = { value: TEX[n].map };
    shader.uniforms[n + 'Nor'] = { value: TEX[n].normalMap };
  });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vWN = normal;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vWN;
      uniform sampler2D sandMap, grassMap, rockMap, snowMap, sandNor, grassNor, rockNor, snowNor;

      vec4 triColor(sampler2D t, float scale, vec3 b) {
        vec4 x = texture2D(t, vW.zy * scale), y = texture2D(t, vW.xz * scale), z = texture2D(t, vW.xy * scale);
        x.rgb = pow(x.rgb, vec3(2.2)); y.rgb = pow(y.rgb, vec3(2.2)); z.rgb = pow(z.rgb, vec3(2.2));
        return x * b.x + y * b.y + z * b.z;
      }
      vec3 triNormal(sampler2D t, float scale, vec3 b, vec3 n) {
        vec2 x = texture2D(t, vW.zy * scale).xy * 2.0 - 1.0;
        vec2 y = texture2D(t, vW.xz * scale).xy * 2.0 - 1.0;
        vec2 z = texture2D(t, vW.xy * scale).xy * 2.0 - 1.0;
        return vec3(0.0, x.y, x.x) * b.x + vec3(y.x, 0.0, y.y) * b.y + vec3(z.x, z.y, 0.0) * b.z;
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        #define H(q) fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453)
        return mix(mix(H(i), H(i + vec2(1, 0)), f.x), mix(H(i + vec2(0, 1)), H(i + vec2(1, 1)), f.x), f.y);
      }`)
    .replace('#include <map_fragment>', `
      vec3 wn = normalize(vWN);
      vec3 bl = pow(abs(wn), vec3(4.0)); bl /= bl.x + bl.y + bl.z;
      float macro = vnoise(vW.xz / 90.0) * 0.65 + vnoise(vW.xz / 23.0) * 0.35;
      float hh = vW.y + (macro - 0.5) * 70.0;

      // Layer weights depend on height and slope
      float wSand = 1.0 - smoothstep(${(WATER_LEVEL + 1.5).toFixed(1)}, ${(WATER_LEVEL + 5).toFixed(1)}, vW.y + (macro - 0.5) * 4.0);
      float wRock = max(smoothstep(0.20, 0.42, 1.0 - wn.y + (macro - 0.5) * 0.25), smoothstep(150.0, 240.0, hh));
      float wSnow = smoothstep(285.0, 345.0, hh) * smoothstep(0.35, 0.7, wn.y);
      float kSand = wSand, kSnow = wSnow * (1.0 - kSand);
      float kRock = wRock * (1.0 - kSand - kSnow), kGrass = max(0.0, 1.0 - kSand - kSnow - kRock);

      vec4 surf = triColor(sandMap, 1.0 / 11.0, bl) * kSand + triColor(grassMap, 1.0 / 22.0, bl) * kGrass
                + triColor(rockMap, 1.0 / 60.0, bl) * kRock + triColor(snowMap, 1.0 / 35.0, bl) * kSnow;
      diffuseColor.rgb = surf.rgb * (0.7 + macro * 0.6);
    `)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surf.a;')
    .replace('#include <normal_fragment_maps>', `
      vec3 detail = triNormal(sandNor, 1.0 / 11.0, bl, wn) * kSand + triNormal(grassNor, 1.0 / 22.0, bl, wn) * kGrass
                  + triNormal(rockNor, 1.0 / 60.0, bl, wn) * kRock * 1.6 + triNormal(snowNor, 1.0 / 35.0, bl, wn) * kSnow;
      normal = normalize((viewMatrix * vec4(normalize(wn + detail), 0.0)).xyz);
    `);
};

const tree = createTreeGeometries();
const trunkMat = mat(0xffffff, TEX.bark);
const leafMat = mat(0xffffff, TEX.foliage, { side: THREE.DoubleSide });
const chunks = new Map();

function buildChunk(k) {
  const group = new THREE.Group();
  const pos = [], nor = [], idx = [];
  const n3 = V();

  for (let j = 0; j <= NS; j++) {
    for (let i = 0; i <= NX; i++) {
      const x = XMIN + i * CELL, s = k * CHUNK + j * CELL;
      pos.push(x, rawHeight(x, s), -s);
      // Smooth normals from the height function (no seams between chunks)
      n3.set(rawHeight(x - 12, s) - rawHeight(x + 12, s), 24,
             rawHeight(x, s + 12) - rawHeight(x, s - 12)).normalize();
      nor.push(n3.x, n3.y, n3.z);
    }
  }
  for (let j = 0; j < NS; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, d = a + NX + 1, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  group.add(new THREE.Mesh(geo, terrainMat));

  group.add(WATER.createChunk(k, CHUNK, centerX, meshHeight));

  const trunks = new THREE.InstancedMesh(tree.trunk, trunkMat, 220);
  const leaves = new THREE.InstancedMesh(tree.leaves, leafMat, 220);
  const m = new THREE.Matrix4(), size = new THREE.Vector3();
  let n = 0;
  for (let t = 0; t < 220; t++) {
    const s = k * CHUNK + hash(k, t) * CHUNK;
    const side = hash(t, k + 7) < 0.5 ? -1 : 1;
    const x = centerX(s) + side * (70 + hash(k + 3, t * 2) * 260);
    const h = groundAt(x, s);
    if (h > WATER_LEVEL + 2 && h < 180 && !(flatness(s) > 0.02 && Math.abs(x - centerX(s)) < 200)) {
      const k2 = 0.7 + hash(t, k) * 0.6;
      m.makeRotationY(hash(k, t + 5) * 7).scale(size.setScalar(k2)).setPosition(x, h + 7.5 * k2, -s);
      trunks.setMatrixAt(n, m); leaves.setMatrixAt(n, m); n++;
    }
  }
  [trunks, leaves].forEach(mesh => { mesh.count = n; mesh.frustumCulled = false; group.add(mesh); });

  scene.add(group);
  return group;
}

function updateChunks(s) {
  const now = Math.floor(s / CHUNK);
  for (let k = now - 1; k <= now + 7; k++) {
    if (!chunks.has(k)) chunks.set(k, buildChunk(k));
  }
  for (const [k, g] of chunks) {
    if (k < now - 1 || k > now + 7) {
      scene.remove(g);
      g.children.forEach(o => { if (o.geometry !== tree.trunk && o.geometry !== tree.leaves) o.geometry.dispose(); });
      chunks.delete(k);
    }
  }
}

/* =========================================================
   OBSTACLES  and  GOLDEN RINGS
   Each obstacle has a hit(point) function for collision
   ========================================================= */
const FIRST = 1600, GAP = 560;
const obstacles = new Map();
const rings = new Map();
let seed = 1;
const rnd = (i, n) => hash(i * 3.17 + seed, n * 7.93);

function addBox(o, w, h, d, x, y, z, color, set = TEX.concrete) {   // collision box = visible box
  const geo = tile(new THREE.BoxGeometry(w, h, d), Math.max(w, d) / 14, Math.max(h, 7) / 14);
  const mesh = new THREE.Mesh(geo, mat(color, set));
  mesh.position.set(x, y, z);
  o.group.add(mesh);
  o.tests.push(p => Math.abs(p.x - x) < w / 2 && Math.abs(p.y - y) < h / 2 && Math.abs(p.z - z) < d / 2);
}

function makeBridge(o, i, s) {
  const x = centerX(s), z = -s, H = WATER_LEVEL + 62 + rnd(i, 1) * 35, span = halfW(s) * 3;
  o.name = 'PUL (bridge): neeche se ya upar se niklo';
  addBox(o, span, 8, 18, x, H, z, 0xffffff, TEX.steel);
  const road = new THREE.Mesh(tile(new THREE.PlaneGeometry(span, 17), span / 40, 1), mat(0xffffff, TEX.asphalt));
  road.rotation.x = -Math.PI / 2;
  road.position.set(x, H + 4.1, z);
  o.group.add(road);
  [-70, 70].forEach(dx => {
    addBox(o, 11, H + 10, 14, x + dx, (H - 10) / 2, z, 0x8d8d8d);
    addBox(o, 7, 38, 7, x + dx, H + 22, z, 0xffffff, TEX.steel);
  });
  for (let dx = -span / 2; dx < span / 2; dx += 20) addBox(o, 2, 9, 18, x + dx, H + 7, z, 0xffffff, TEX.steel);
}

function makeSpires(o, i, s) {
  o.name = 'CHATTAAN (rock): beech ki jagah se niklo';
  const side = rnd(i, 2) < 0.5 ? -1 : 1;
  [[side * 45, 0, 190], [-side * 80, 130, 140]].forEach(([dx, ds, h], n) => {
    const x = centerX(s + ds) + dx, z = -(s + ds), r = 26 + rnd(i, 3 + n) * 8;
    const mesh = new THREE.Mesh(tile(new THREE.CylinderGeometry(r * 0.25, r, h, 14), 3, h / 50), mat(0xffffff, TEX.granite));
    mesh.position.set(x, h / 2 - 6 + WATER_LEVEL, z);
    o.group.add(mesh);
    o.tests.push(p => {
      const t = (p.y + 6 - WATER_LEVEL) / h;
      return t < 1 && Math.hypot(p.x - x, p.z - z) < r * (1 - 0.75 * t) * 0.97;
    });
  });
}

function makeBalloons(o, i, s) {
  o.name = 'GUBBARE (balloons): inse door raho';
  const colors = [0xff5252, 0xffc107, 0x8e44ad];
  for (let n = 0; n < 3; n++) {
    const ds = n * 85;
    const x = centerX(s + ds) + (n - 1) * 62 + (rnd(i, n + 4) - 0.5) * 30;
    const y0 = WATER_LEVEL + 50 + rnd(i, n + 9) * 80, z = -(s + ds);
    const b = createBalloon(colors[n]);
    b.position.set(x, y0, z);
    o.group.add(b);
    o.anim.push(t => {
      b.position.y = y0 + Math.sin(t * 0.8 + n * 2) * 9;
      b.userData.fire.scale.y = 0.7 + Math.abs(Math.sin(t * 7 + n));
    });
    o.tests.push(p => {
      const c = b.position;
      return p.distanceTo(c) < 16 ||
        (Math.abs(p.x - c.x) < 3.5 && Math.abs(p.y - c.y + 21) < 5 && Math.abs(p.z - c.z) < 3.5);
    });
  }
}

function makeArch(o, i, s) {
  const x = centerX(s), z = -s, R = 72 + rnd(i, 5) * 18, tube = 10;
  o.name = 'PATTHAR ARCH: andar se niklo';
  const mesh = new THREE.Mesh(tile(new THREE.TorusGeometry(R, tube, 12, 48, Math.PI), 8, 2), mat(0xffffff, TEX.sandstone));
  mesh.position.set(x, WATER_LEVEL, z);
  o.group.add(mesh);
  o.tests.push(p => p.y > WATER_LEVEL - 5 && Math.hypot(Math.hypot(p.x - x, p.y - WATER_LEVEL) - R, p.z - z) < tube);
}

function makeHelicopters(o, i, s) {
  o.name = 'HELICOPTER: rotor se door raho';
  [0, 170].forEach((ds, n) => {
    const heli = createHelicopter(n ? 0x1f6f8b : 0xd1491f);
    const base = centerX(s + ds), z = -(s + ds), y0 = WATER_LEVEL + 60 + rnd(i, 20 + n) * 65;
    const phase = rnd(i, 30 + n) * 6 + n * 3;
    heli.position.set(base, y0, z);
    o.group.add(heli);
    o.anim.push(t => {
      const a = t * 0.3 + phase;                         // patrols across the valley
      heli.position.set(base + Math.sin(a) * 75, y0 + Math.sin(t * 1.3 + phase) * 4, z);
      heli.rotation.set(0, Math.cos(a) > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      heli.userData.update(t + phase);
    });
    o.anim[o.anim.length - 1](time);
    const local = V(), inv = new THREE.Quaternion();
    o.tests.push(p => {
      local.copy(p).sub(heli.position).applyQuaternion(inv.copy(heli.quaternion).invert());
      const { x, y, z: lz } = local;
      return (x / 2.5) ** 2 + (y / 2.8) ** 2 + (lz / 4.5) ** 2 < 1 ||        // cabin
        (Math.abs(x) < 1.1 && y > -0.2 && y < 3.8 && lz > 3 && lz < 13.5) ||  // tail
        (Math.abs(y - 3.9) < 2 && Math.hypot(x, lz - 0.3) < 13) ||            // main rotor
        (Math.abs(x) < 2.4 && y < -2 && y > -3.6 && Math.abs(lz) < 3.8);      // skids
    });
  });
}

const MAKERS = [makeBridge, makeHelicopters, makeSpires, makeArch, makeBalloons];
const ringGeo = new THREE.TorusGeometry(22, 2.2, 8, 30);
const ringMat = new THREE.MeshStandardMaterial({
  color: new THREE.Color(0xffc21f).convertSRGBToLinear(), metalness: 1, roughness: 0.3,
  emissive: new THREE.Color(0xffa000).convertSRGBToLinear(), emissiveIntensity: 0.35,
  normalMap: TEX.metal.normalMap });

function disposeGroup(g) {
  scene.remove(g);
  g.traverse(o => { if (o.geometry && o.geometry !== ringGeo) o.geometry.dispose(); });
}

const obstacleType = i => (i < MAKERS.length ? i : Math.floor(rnd(i, 0) * MAKERS.length));

// Safe points past every obstacle of the race, used by the bot pilots
function botGates() {
  const list = [];
  for (let i = 0; FIRST + i * GAP <= LAND - 1400; i++) {
    const os = FIRST + i * GAP, make = MAKERS[obstacleType(i)];
    const g = { from: os - 80, to: os + 40, dx: 0, y: 34 };      // arch: through the middle
    if (make === makeBridge) g.y = 62 + rnd(i, 1) * 35 - 26;     // under the deck
    if (make === makeHelicopters) { g.y = 32; g.to = os + 200; }  // under the rotors
    if (make === makeSpires) { g.dx = rnd(i, 2) < 0.5 ? 20 : -20; g.y = 60; g.to = os + 170; }
    if (make === makeBalloons) { g.y = 178; g.to = os + 200; }    // over the balloons
    g.y += WATER_LEVEL;
    list.push(g);
  }
  return list;
}

function updateObstacles(s) {
  const now = Math.floor((s - FIRST) / GAP);
  for (let i = Math.max(0, now - 1); i <= Math.max(0, now) + 6; i++) {
    if (course && FIRST + i * GAP > LAND - 1400) break;      // keep the approach clear
    if (!obstacles.has(i)) {
      const os = FIRST + i * GAP;
      const o = { s: os, group: new THREE.Group(), tests: [], anim: [], passed: false };
      const type = obstacleType(i);
      MAKERS[type](o, i, os);
      scene.add(o.group);
      obstacles.set(i, o);

      // ring between two obstacles
      const rs = os - GAP * 0.45;
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(centerX(rs) + (rnd(i, 11) - 0.5) * 90, WATER_LEVEL + 55 + rnd(i, 12) * 60, -rs);
      scene.add(ring);
      rings.set(i, { mesh: ring, done: false });
    }
  }
  for (const [i, o] of obstacles) {
    if (i < now - 1) {
      disposeGroup(o.group); obstacles.delete(i);
      disposeGroup(rings.get(i).mesh); rings.delete(i);
    }
  }
}

/* =========================================================
   JET MODEL  (nose points to -Z)
   ========================================================= */
const jet = createJet();
scene.add(jet);

const shadow = new THREE.Mesh(new THREE.CircleGeometry(6, 16),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2;
scene.add(shadow);

const particles = createParticles(scene);
const rivals = createRivals(scene, jet);
let airports = [], gates = [];

function buildAirports() {
  airports.forEach(a => disposeGroup(a.group));
  gates.forEach(disposeGroup);
  gates = [];
  airports = [createAirport(-250, 1100, 0, 'VALLEY BASE')];
  if (course) {
    const x = centerX(LAND);
    airports.push(createAirport(LAND, LAND_LENGTH, x, 'SKY HARBOUR'));
    const green = new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.75 });
    [[1200, 100], [800, 70], [400, 40]].forEach(([before, y]) => {
      const g = new THREE.Mesh(new THREE.TorusGeometry(20, 0.9, 6, 36), green);
      g.position.set(x, y, -(LAND - before));
      scene.add(g);
      gates.push(g);
    });
  }
  airports.forEach(a => scene.add(a.group));
}
// Returns the airport whose runway is under this point
const runwayAt = p => airports.find(a =>
  Math.abs(p.x - a.x) < RUNWAY_HALF + 2 && -p.z > a.start - 5 && -p.z < a.start + a.length);

// Points on the aircraft that are checked for collision
const HULL = [
  [0, 0, -9], [0, 0, -4], [0, 0, 0], [0, 0, 6], [0, -1, 1], [1.8, 3.6, 6.5], [-1.8, 3.6, 6.5],
  [3.5, 0, 2], [-3.5, 0, 2], [6.5, 0, 3.6], [-6.5, 0, 3.6]
].map(a => V(...a));

/* =========================================================
   INPUT  (keyboard + touch)
   ========================================================= */
const keys = {};
const stick = { x: 0, y: 0 };
let state = 'menu';            // menu | play | pause | crashed
let assist = true, cockpit = false, muted = false;

window.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, select')) return;      // typing in a menu
  if ((e.code.startsWith('Arrow') || e.code === 'Space') && state === 'play') e.preventDefault();
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) togglePause(); return; }
  if (state !== 'play') return;
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyC') cockpit = !cockpit;
  if (e.code === 'KeyH') assist = !assist;
  if (e.code === 'KeyM') muted = !muted;
  if (e.code === 'KeyB') { message = post.toggleBlur(); messageTime = 1.5; }
  if (e.code === 'KeyV') { message = post.nextGrade(); messageTime = 1.5; }
  if (e.code === 'KeyG') toggleGear();
  if (e.code === 'KeyL') {
    reflection.enabled = !reflection.enabled;
    message = 'REFLECTION: ' + (reflection.enabled ? 'ON' : 'OFF'); messageTime = 1.5;
  }
  if (e.code === 'KeyK') {
    setQuality((quality + 1) % QUALITY.length);
    message = QUALITY[quality].name; messageTime = 1.5;
  }
  if (e.code === 'KeyT') {
    setTimeOfDay((timeIndex + 1) % TIMES.length);
    message = TIMES[timeIndex].name; messageTime = 1.5;
  }
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
const releaseKeys = () => Object.keys(keys).forEach(k => { keys[k] = false; });
window.addEventListener('blur', () => {
  releaseKeys();
  if (state === 'play' && !online) togglePause();             // an online race cannot be paused
});

const stickEl = $('stick'), knob = $('knob');
function moveStick(e) {
  const r = stickEl.getBoundingClientRect();
  let x = (e.clientX - r.left - r.width / 2) / 55, y = (e.clientY - r.top - r.height / 2) / 55;
  const len = Math.max(1, Math.hypot(x, y));
  stick.x = x / len; stick.y = y / len;
  knob.style.transform = `translate(${stick.x * 45}px, ${stick.y * 45}px)`;
}
function releaseStick() { stick.x = stick.y = 0; knob.style.transform = ''; }
stickEl.addEventListener('pointerdown', e => { stickEl.setPointerCapture(e.pointerId); moveStick(e); });
stickEl.addEventListener('pointermove', e => { if (stickEl.hasPointerCapture(e.pointerId)) moveStick(e); });
stickEl.addEventListener('pointerup', releaseStick);
stickEl.addEventListener('pointercancel', releaseStick);

document.querySelectorAll('#buttons button').forEach(b => {
  const set = v => { keys[b.dataset.key] = v; };
  b.addEventListener('pointerdown', () => set(true));
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => b.addEventListener(n, () => set(false)));
});
$('gearButton').addEventListener('click', () => { if (state === 'play') toggleGear(); });
const isTouch = window.matchMedia('(pointer: coarse)').matches;

/* =========================================================
   SOUND  (generated with WebAudio, no files needed)
   ========================================================= */
let audio = null;
function initAudio() {
  if (audio) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  osc.type = 'sawtooth';
  filter.type = 'lowpass';
  gain.gain.value = 0;
  osc.connect(filter).connect(gain).connect(ctx.destination);
  osc.start();
  audio = { ctx, osc, filter, gain };
}
function engineSound() {
  if (!audio) return;
  const on = state === 'play' && !muted;
  const t = audio.ctx.currentTime;
  audio.gain.gain.setTargetAtTime(on ? 0.03 + plane.throttle * 0.05 : 0, t, 0.1);
  audio.osc.frequency.setTargetAtTime(55 + plane.throttle * 90 + plane.speed * 0.15, t, 0.1);
  audio.filter.frequency.setTargetAtTime(250 + plane.speed * 3, t, 0.1);
}
function beep(freq, dur = 0.15, type = 'sine') {
  if (!audio || muted) return;
  const { ctx } = audio, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.2, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + dur);
}

/* =========================================================
   FLIGHT PHYSICS
   ========================================================= */
const plane = {
  pos: V(), vel: V(), q: new THREE.Quaternion(), w: V(),  // w = angular velocity (body axes)
  throttle: 0.45, speed: 160, g: 1, aoa: 0, ctrl: {},
  onGround: true, gear: true, heading: 0, pitch: 0, airborne: false, autoRetract: true, autoBrake: false
};

// Lift coefficient: linear until the stall angle, then lift drops
function liftCoef(a) {
  const x = Math.abs(a);
  if (x <= P.stall) return 0.1 + 4.5 * a;
  const sign = Math.sign(a);
  const peak = 0.1 * sign + 4.5 * P.stall;
  const after = Math.max(0.5 * peak, peak - (x - P.stall) * 3.5) * Math.max(0, Math.cos(x));
  return sign * after;
}

const GEAR_HEIGHT = 2.2;

function toggleGear() {
  if (plane.onGround) return;
  plane.gear = !plane.gear;
  plane.autoRetract = false;
  message = plane.gear ? 'GEAR DOWN' : 'GEAR UP'; messageTime = 1.2;
  beep(plane.gear ? 330 : 440, 0.25, 'square');
}

// Rolling on the runway: take-off and after landing
function groundPhysics(dt, pitch, steer) {
  let v = plane.speed;
  const qS = 0.5 * P.rho * v * v * P.wingArea;
  const cl = 0.1 + 4.5 * plane.pitch;
  const cd = 0.075 + P.k * cl * cl + (keys.Space ? 0.12 : 0);
  if (plane.autoBrake && plane.throttle > 0.3) plane.autoBrake = false;
  const friction = 0.2 + (keys.Space ? 7 : 0) + (plane.autoBrake ? 6 : 0);
  v = Math.max(0, v + (plane.throttle * P.maxThrust / P.mass - qS * cd / P.mass - friction) * dt);

  // Raise the nose once there is enough speed
  if (pitch > 0.05 && v > 50) plane.pitch += pitch * 0.2 * dt;
  else plane.pitch -= (pitch < -0.05 ? 0.3 : v < 60 ? 0.2 : 0.04) * dt;
  plane.pitch = clamp(plane.pitch, 0, 0.22);
  plane.heading -= clamp(steer, -1, 1) * 0.3 * Math.min(1, v / 15) * (1 - 0.75 * clamp(v / 110, 0, 1)) * dt;

  plane.q.setFromEuler(new THREE.Euler(plane.pitch, plane.heading, 0, 'YXZ'));
  plane.vel.set(-Math.sin(plane.heading) * v, 0, -Math.cos(plane.heading) * v);
  plane.pos.addScaledVector(plane.vel, dt);
  plane.pos.y = RUNWAY_Y + GEAR_HEIGHT;
  plane.speed = v;
  plane.g = 1;
  plane.aoa = plane.pitch;
  plane.w.set(0, 0, 0);

  // Lift off when wings and engine can carry the weight
  const up = 0.5 * P.rho * v * v * P.wingArea * (0.1 + 4.5 * plane.pitch) + plane.throttle * P.maxThrust * Math.sin(plane.pitch);
  if (plane.pitch > 0.04 && up > P.mass * P.g * 1.02) {
    plane.onGround = false;
    plane.airborne = true;
    plane.autoBrake = false;
    plane.vel.y = 1.5;
    plane.pos.y += 0.1;
  }
}

// Wheels meeting the ground. Returns a crash reason, or null
function checkLanding() {
  if (plane.onGround) {
    return runwayAt(plane.pos) ? null : 'Jet runway se bahar chala gaya!';
  }
  if (!plane.gear) return null;
  const wheels = plane.pos.y - GEAR_HEIGHT, runway = runwayAt(plane.pos);
  if (!runway) {
    return wheels <= groundAt(plane.pos.x, -plane.pos.z) ? 'Runway ke bahar utarne ki koshish!' : null;
  }
  if (wheels > RUNWAY_Y || plane.vel.y > 0.5) return null;
  const right = V(1, 0, 0).applyQuaternion(plane.q), up = V(0, 1, 0).applyQuaternion(plane.q);
  const fwd = V(0, 0, -1).applyQuaternion(plane.q);
  const sink = -plane.vel.y, speed = Math.hypot(plane.vel.x, plane.vel.z);
  if (sink > 11) return `Landing bahut zor se hui (${sink.toFixed(0)} m/s neeche)!`;
  if (speed > 125) return `Landing speed bahut zyada (${Math.round(speed * 3.6)} km/h)!`;
  if (Math.abs(Math.atan2(-right.y, up.y)) > 0.25) return 'Wing zameen se takra gaya!';
  if (fwd.y < -0.12) return 'Naak ke bal gire!';

  plane.onGround = true;
  plane.speed = speed;
  plane.heading = Math.atan2(-fwd.x, -fwd.z);
  plane.pitch = clamp(Math.asin(fwd.y), 0, 0.22);
  plane.pos.y = RUNWAY_Y + GEAR_HEIGHT;
  if (sink > 0.8) {
    touchdownEffects(sink);
    plane.autoBrake = true;
    plane.throttle = 0;
    const grade = sink < 3 ? 0 : sink < 6 ? 2 : 5;
    race.penalty = grade;
    message = ['MAKKHAN LANDING! 🧈', 'ACHHI LANDING 👍', 'HARD LANDING'][grade === 0 ? 0 : grade === 2 ? 1 : 2];
    messageTime = 2.5;
    score += 2000 - grade * 250;
  }
  return null;
}

function physics(dt) {
  const up = (keys.ArrowDown || keys.KeyS) ? 1 : 0, down = (keys.ArrowUp || keys.KeyW) ? 1 : 0;
  const left = (keys.ArrowLeft || keys.KeyA) ? 1 : 0, right = (keys.ArrowRight || keys.KeyD) ? 1 : 0;
  const pitch = clamp(up - down + stick.y, -1, 1);
  const roll = clamp(right - left + stick.x, -1, 1);
  const yaw = (keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0);

  if (keys.ShiftLeft || keys.ShiftRight) plane.throttle = clamp(plane.throttle + dt * 1.3, 0, 1);
  if (keys.KeyX || keys.ControlLeft) plane.throttle = clamp(plane.throttle - dt * 1.3, 0, 1);

  plane.ctrl = { pitch, roll, yaw, brake: keys.Space ? 1 : 0 };   // moves the control surfaces

  plane.ctrl.gear = plane.gear;
  if (plane.onGround) { groundPhysics(dt, pitch, roll + yaw); return; }

  // Velocity as seen from the aircraft
  const vb = plane.vel.clone().applyQuaternion(plane.q.clone().invert());
  const speed = Math.max(plane.vel.length(), 1);
  const forwardSpeed = -vb.z;
  const alpha = Math.atan2(-vb.y, forwardSpeed);          // angle of attack
  const beta = Math.atan2(vb.x, forwardSpeed);            // sideslip

  const qS = 0.5 * P.rho * speed * speed * P.wingArea;    // dynamic pressure x area
  const cl = liftCoef(alpha);
  const cd = P.cd0 + P.k * cl * cl + (keys.Space ? 0.24 : 0) + 0.07 * Math.max(0, 0.4 - plane.throttle) / 0.4 + (plane.gear ? 0.02 : 0) + 1.2 * Math.pow(Math.sin(alpha), 2);

  // Forces in the world frame
  const vDir = plane.vel.clone().divideScalar(speed);
  const rightW = V(1, 0, 0).applyQuaternion(plane.q);
  const upW = V(0, 1, 0).applyQuaternion(plane.q);
  const fwdW = V(0, 0, -1).applyQuaternion(plane.q);
  const liftDir = rightW.clone().cross(vDir).normalize();

  const aero = liftDir.multiplyScalar(qS * cl)
    .addScaledVector(vDir, -qS * cd)
    .addScaledVector(rightW, -qS * 1.5 * clamp(beta, -0.5, 0.5));
  const force = aero.clone().addScaledVector(fwdW, plane.throttle * P.maxThrust +
    (keys.ShiftLeft || keys.ShiftRight ? P.boost : 0));                // extra push while Shift is held

  plane.g = aero.dot(upW) / (P.mass * P.g);
  plane.aoa = alpha;

  force.y -= P.mass * P.g;
  plane.vel.addScaledVector(force, dt / P.mass);
  plane.pos.addScaledVector(plane.vel, dt);

  // ----- Rotation: control surfaces work better at high speed -----
  const authority = clamp(qS / 350000, 0.15, 1.15);
  const bank = Math.atan2(-rightW.y, upW.y);

  let trimAlpha = 0.025;
  let rollTarget = -roll * 2.6 * authority;
  if (assist) {
    // Fly-by-wire: hold height and level the wings when the stick is free
    const need = P.mass * P.g / (qS * Math.max(Math.cos(bank), 0.4));
    trimAlpha = clamp((need - 0.1) / 4.5 - plane.vel.y * 0.0012, -0.08, 0.2);
    // Left/right asks for a bank angle, so the jet never rolls over
    rollTarget = clamp((bank - roll * P.maxBank) * 4, -2.8, 2.8) * Math.max(authority, 0.5);
  }
  // Pitch rate at which the flight path itself is curving
  const pathRate = (plane.g - upW.y) * P.g / speed;
  const w = plane.w;
  if (assist) {
    // The stick asks for an angle of attack, limited to stay below stall and 6g
    const maxAlpha = clamp((6 * P.mass * P.g / qS - 0.1) / 4.5, 0.05, 0.26);
    let target = trimAlpha;
    if (pitch > 0) target += pitch * (maxAlpha - trimAlpha);
    if (pitch < 0) target += pitch * (trimAlpha + 0.07);
    w.x += ((target - alpha) * 16 * authority - (w.x - pathRate) * 6) * dt;
  } else {
    // Manual: pulling too hard can stall the wing
    w.x += (pitch * 3.2 * authority - (alpha - trimAlpha) * 9 * authority - (w.x - pathRate) * 3.5) * dt;
  }
  w.y += (-yaw * 1.1 * authority - beta * 7 * authority - w.y * 3) * dt;
  w.z += (rollTarget - w.z) * Math.min(1, 6 * dt);

  // In a stall the nose drops
  if (Math.abs(alpha) > P.stall) w.x -= Math.sign(alpha) * 1.5 * dt;

  const angle = w.length() * dt;
  if (angle > 1e-6) {
    const dq = new THREE.Quaternion().setFromAxisAngle(w.clone().normalize(), angle);
    plane.q.multiply(dq).normalize();
  }
  // Turn assist: a tilted jet swings its nose and flight path by itself
  if (assist && upW.y > 0) {
    const turn = -clamp(bank / P.maxBank, -1, 1) * P.turnBoost * dt;
    const spin = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), turn);
    plane.q.premultiply(spin);
    plane.vel.applyQuaternion(spin);
  }
  plane.speed = plane.vel.length();
}

/* =========================================================
   GAME LOGIC
   ========================================================= */
let score = 0, bonus = 0, best = 0, highTime = 0, time = 0, message = '', messageTime = 0;
try { best = Number(localStorage.getItem('valleyJetBest')) || 0; } catch (e) { /* storage blocked */ }

const debris = [];
const debrisGeo = new THREE.TetrahedronGeometry(0.7);
function explode(p) {
  particles.explosion(p);
  for (let i = 0; i < 45; i++) {
    const m = new THREE.Mesh(debrisGeo,
      new THREE.MeshBasicMaterial({ color: [0xff3b1f, 0xff9d1f, 0xffe14d, 0x444444][i % 4] }));
    m.position.copy(p);
    const v = V(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).multiplyScalar(90);
    scene.add(m);
    debris.push({ m, v });
  }
}

function clearWorld() {
  for (const o of obstacles.values()) disposeGroup(o.group);
  for (const r of rings.values()) disposeGroup(r.mesh);
  obstacles.clear(); rings.clear();
  debris.forEach(d => { scene.remove(d.m); d.m.material.dispose(); });
  debris.length = 0;
  particles.clear();
  for (const g of chunks.values()) {
    scene.remove(g);
    g.children.forEach(o => { if (o.geometry !== tree.trunk && o.geometry !== tree.leaves) o.geometry.dispose(); });
  }
  chunks.clear();
}

function resetPlane() {
  Object.assign(plane, { throttle: 0, speed: 0, onGround: true, gear: true, heading: 0, pitch: 0,
    airborne: false, autoRetract: true, autoBrake: false, g: 1, aoa: 0, ctrl: { gear: true } });
  plane.pos.set(0, RUNWAY_Y + GEAR_HEIGHT, 180);
  plane.vel.set(0, 0, 0);
  plane.q.identity();
  plane.w.set(0, 0, 0);
  camQ.identity();
}

let mode = 'free';
const race = { clock: 0, rings: 0, penalty: 0, bestTime: 0 };
try { race.bestTime = Number(localStorage.getItem('valleyJetRace')) || 0; } catch (e) { /* storage blocked */ }

let online = null;                  // { me, startAt, sent, down } while in a multiplayer race
let roster = [];                    // other pilots of this race
const collected = new Set();        // rings already taken (a respawn can bring them back)
const SOLO = ['COBRA', 'FALCON', 'TIGER', 'EAGLE'].map((name, i) => ({ name, bot: i, id: null, grid: i + 1 }));

function setupWorld(newMode, others = [], place = 0) {
  clearWorld();
  mode = newMode;
  course = mode === 'race' ? { land: LAND } : null;
  buildAirports();
  rivals.hide();
  resetPlane();
  plane.pos.x = rivals.gridPlace(place)[0];
  plane.pos.z = -rivals.gridPlace(place)[1];
  roster = others;
  if (course) {
    rivals.setRoster(others);
    rivals.prepare(LAND, RUNWAY_Y + GEAR_HEIGHT, botGates());
    rivals.update(0, 0, centerX, RUNWAY_Y + GEAR_HEIGHT, plane.pos, null);
  }
  updateChunks(-plane.pos.z);
  updateObstacles(-plane.pos.z);
}

// newMode: 'free' | 'race'. net: { seed, roster, you, countdown } for a multiplayer race
function startGame(newMode = 'free', net = null) {
  initAudio();
  if (audio) audio.ctx.resume();
  releaseKeys();
  releaseStick();
  seed = net ? net.seed : Math.random() * 100;
  let others = SOLO, place = 0;
  if (net) {
    place = net.roster.findIndex(p => p.id === net.you);
    others = net.roster.map((p, grid) => Object.assign({ grid, label: p.bot === null ? p.name : p.name + ' · BOT' }, p))
      .filter(p => p.id !== net.you);
  }
  online = net ? { me: net.you, startAt: performance.now() + net.countdown * 1000, sent: 0, down: 0 } : null;
  setupWorld(newMode, newMode === 'race' ? others : [], place);
  score = bonus = highTime = messageTime = acc = 0;
  collected.clear();
  Object.assign(race, { clock: course ? -(net ? net.countdown : 3) : 0, rings: 0, penalty: 0, total: null });
  jet.visible = true;
  state = 'play';
  UI.playing(true);
}

// Back to the menu: the jet waits on the runway behind the menu screens
function exitToMenu() {
  state = 'menu';
  online = null;
  setupWorld('free');
  jet.visible = true;
  UI.playing(false);
}

const raceTime = () => race.total !== null ? race.total : Math.max(0, race.clock) - race.rings * 2 + race.penalty;

// Everyone in the race with their time (null = still flying, or gone)
function standings() {
  const rows = rivals.list.map(r => {
    const time = r.id === null ? (race.clock >= r.finish ? r.finish : null) : r.finish || null;
    return { name: r.tag && r.id === null && online ? r.name + ' (BOT)' : r.name, time, left: !!r.left };
  });
  // In a solo race the bots' times are already known, so the table is final at once
  if (!online) rows.forEach((row, i) => { row.time = rivals.list[i].finish; });
  rows.push({ name: 'AAP (YOU)', time: race.total, me: true });
  return rows.sort((a, b) => (a.time === null) - (b.time === null) || a.time - b.time);
}

function finishRace() {
  race.total = raceTime();
  state = 'finished';
  if (!race.bestTime || race.total < race.bestTime) {
    race.bestTime = race.total;
    try { localStorage.setItem('valleyJetRace', race.total); } catch (e) { /* storage blocked */ }
  }
  if (online) NET.send({ t: 'finish', time: race.total });
  [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.3), i * 150));
  UI.results(`Udaan: ${race.clock.toFixed(1)} s   Rings: ${race.rings} (−${race.rings * 2} s)   Penalty: +${race.penalty} s\n` +
    `Aapka time: ${race.total.toFixed(1)} s   •   Best: ${race.bestTime.toFixed(1)} s`);
}

function togglePause() {
  if (state === 'pause' || (online && UI.current === 'pause')) {
    if (!online) state = 'play';
    UI.pause(false);
  } else if (state === 'play') {
    releaseKeys();
    if (!online) state = 'pause';                             // online: the race goes on behind the menu
    UI.pause(true, !!online);
  }
}

function crash(reason) {
  state = 'crashed';
  explode(plane.pos);
  jet.visible = shadow.visible = false;
  beep(70, 1, 'sawtooth');
  const final = Math.floor(score);
  if (mode === 'free' && final > best) {
    best = final;
    try { localStorage.setItem('valleyJetBest', best); } catch (e) { /* storage blocked */ }
  }
  if (online) {                                  // online race: back in the air after 3 seconds
    online.down = performance.now() + 3000;
    message = reason; messageTime = 3;
    UI.pause(false);
    return;
  }
  const flight = crash.count = (crash.count || 0) + 1;
  setTimeout(() => {
    if (state !== 'crashed' || flight !== crash.count) return;
    UI.crash(mode === 'free'
      ? `${reason}\nScore: ${final}   •   Best: ${best}\nDistance: ${(-plane.pos.z / 1000).toFixed(2)} km`
      : `${reason}\nRace poori nahi hui. ${((LAND + plane.pos.z) / 1000).toFixed(1)} km baaki the.`);
  }, 1400);
}

// Put the jet back in clear air, a little behind where it crashed
function respawn() {
  const at = -plane.pos.z, k = Math.floor((at - FIRST - 320) / GAP);
  let s = k < 0 ? 500 : FIRST + k * GAP + 320;
  if (at > LAND - 1100) s = LAND - 1100;
  resetPlane();
  const yaw = Math.atan2(-(centerX(s + 100) - centerX(s)), 100);
  plane.q.setFromAxisAngle(V(0, 1, 0), yaw);
  plane.vel.set(0, 0, -130).applyQuaternion(plane.q);
  plane.pos.set(centerX(s), WATER_LEVEL + 95, -s);
  Object.assign(plane, { onGround: false, airborne: true, gear: false, autoRetract: false, throttle: 0.75, speed: 130 });
  camQ.copy(plane.q);
  highTime = 0;
  state = 'play';
  message = 'WAPAS UDAAN!'; messageTime = 1.5;
  updateChunks(s);
  updateObstacles(s);
}

// Tell the other players where we are, 15 times a second
function sendState(now) {
  if (now - online.sent < 66) return;
  online.sent = now;
  const round = v => Math.round(v * 1000) / 1000;
  NET.send({ t: 'state', p: plane.pos.toArray().map(round), q: plane.q.toArray().map(round),
    c: round(race.clock), v: round(plane.speed), g: plane.gear, down: state === 'crashed' });
}

const tmp = V();
function checkCollision() {
  const s = -plane.pos.z;
  const landing = checkLanding();
  if (landing) return landing;
  for (const h of HULL) {
    tmp.copy(h).applyQuaternion(plane.q).add(plane.pos);
    if (tmp.y <= groundAt(tmp.x, -tmp.z)) {
      if (runwayAt(tmp)) return plane.gear ? 'Runway se zor ki takkar!' : 'Gear upar tha, pet ke bal gire! (G dabao)';
      return tmp.y <= WATER_LEVEL + 1 ? 'Jet nadi mein gir gaya!' : 'Zameen / pahaad se takkar ho gayi!';
    }
    for (const a of airports) {
      if (a.tests.some(test => test(tmp))) return 'Airport ki building se takkar!';
    }
    for (const o of obstacles.values()) {
      if (Math.abs(o.s - s) < 320 && o.tests.some(test => test(tmp))) {
        return 'Takkar! ' + o.name.split(':')[0] + ' se bach nahi paaye.';
      }
    }
  }
  return null;
}

function gameRules(dt) {
  const s = -plane.pos.z;
  const altitude = plane.pos.y - groundAt(plane.pos.x, s);

  score += Math.max(0, -plane.vel.z) * dt * 0.1 * (altitude < 40 ? 3 : 1);   // low flying = 3x

  for (const [i, r] of rings) {
    const p = r.mesh.position;
    if (!r.done && plane.pos.z <= p.z) {
      r.done = true;
      if (!collected.has(i) && Math.hypot(plane.pos.x - p.x, plane.pos.y - p.y) < 22) {
        score += 500; r.mesh.visible = false;
        race.rings++;
        collected.add(i);
        particles.sparkle(p);
        message = course ? '+500 RING!  -2 sec' : '+500 RING!'; messageTime = 1.2;
        beep(880); setTimeout(() => beep(1320), 100);
      }
    }
  }
  for (const o of obstacles.values()) {
    if (!o.passed && s > o.s + 200) { o.passed = true; score += 200; }
  }

  if (plane.autoRetract && plane.gear && !plane.onGround && altitude > 30 && assist) {
    plane.gear = false;
    plane.autoRetract = false;
    message = 'GEAR UP'; messageTime = 1.2;
  }
  if (course) {
    const stopped = plane.onGround && plane.airborne && plane.speed < 4;
    if (stopped && s > LAND - 50) finishRace();
    if (!plane.onGround && s > LAND + 1700) crash('Landing runway chhoot gaya! Speed kam karke utro.');
  }

  // Do not fly over the mountains or leave the valley
  const tooHigh = plane.pos.y > 420;
  const offRoute = Math.abs(plane.pos.x - centerX(s)) > 520 || plane.vel.z > 20;
  highTime = (tooHigh || offRoute) ? highTime + dt : 0;
  if (highTime > 6) crash('Ghaati chhodne par radar missile ne gira diya!');
}

/* =========================================================
   HUD, CAMERA, MAIN LOOP
   ========================================================= */
function updateHUD(dt) {
  messageTime -= dt;
  const s = -plane.pos.z, ground = groundAt(plane.pos.x, s);
  $('spd').textContent = Math.round(plane.speed * 3.6);
  $('alt').textContent = Math.max(0, Math.round(plane.pos.y - ground));
  $('thr').textContent = Math.round(plane.throttle * 100);
  $('gf').textContent = plane.g.toFixed(1);
  $('aoa').textContent = Math.round(plane.aoa * 180 / Math.PI);
  $('score').textContent = Math.floor(score);
  $('dist').textContent = (s / 1000).toFixed(1);
  $('best').textContent = best;
  $('assist').textContent = assist ? 'ON' : 'OFF';

  let next = null;
  for (const o of obstacles.values()) if (o.s > s && (!next || o.s < next.s)) next = o;
  let info = next ? `${Math.round(next.s - s)} m  •  ${next.name}` : '';
  if (course && s > LAND - 2600) {
    const kmh = Math.round(plane.speed * 3.6);
    info = plane.onGround ? 'Space = brake' :
      `RUNWAY ${Math.max(0, Math.round(LAND - s))} m  •  speed ${kmh}/450  •  gear ${plane.gear ? 'DOWN ✔' : 'UP ✖ (G)'}`;
  } else if (plane.onGround && !plane.airborne) info = 'TAKE OFF  •  Shift = power,  270 km/h par ↓';
  $('next').textContent = info;

  if (course) {
    const ahead = rivals.list.filter(r => rivals.distance(r, race.clock) > s).length;
    $('rtime').textContent = raceTime().toFixed(1);
    $('rpos').textContent = `${ahead + 1} / ${rivals.list.length + 1}`;
    $('rleft').textContent = Math.max(0, (LAND - s) / 1000).toFixed(1);
    // Live standings: who is ahead, by how many metres
    const order = rivals.list.map(r => [r.name, rivals.distance(r, race.clock), r.color])
      .concat([['AAP', s, '#ffffff']]).filter(row => Number.isFinite(row[1])).sort((a, b) => b[1] - a[1]);
    $('board').innerHTML = order.map(([name, d, color], i) => {
      const gap = Math.round(d - s);
      return `<div class="${name === 'AAP' ? 'me' : ''}"><span style="color:${color}">${i + 1}. ${name}</span>` +
        `<small>${name === 'AAP' ? '' : (gap > 0 ? '+' : '') + gap + ' m'}</small></div>`;
    }).join('');
  }

  // Look 2.5 seconds ahead for terrain
  let danger = false;
  const approaching = plane.gear && airports.some(a => Math.abs(plane.pos.x - a.x) < 60 && s > a.start - 900 && s < a.start + a.length);
  for (let t = 0.5; t <= 2.5 && !plane.onGround && !approaching; t += 0.25) {
    const y = plane.pos.y + plane.vel.y * t;
    if (y < groundAt(plane.pos.x + plane.vel.x * t, s - plane.vel.z * t) + 6) danger = true;
  }
  let text = '', red = false;
  if (highTime > 0) { text = `⚠ GHAATI MEIN WAPAS AAO ${Math.ceil(6 - highTime)}`; red = true; }
  else if (!plane.onGround && (Math.abs(plane.aoa) > P.stall * 0.9 || plane.speed < 65)) { text = 'STALL! Naak neeche, power badhao'; red = true; }
  else if (danger) { text = 'PULL UP! ZAMEEN / PAHAAD'; red = true; }
  else if (messageTime > 0) text = message;
  else if (plane.onGround && !plane.airborne && plane.speed > 72) text = '↓ DABAO — UDO!';
  else if (course && s > LAND - 2600 && !plane.onGround && (!plane.gear || plane.speed > 125))
    text = plane.speed > 125 ? 'SPEED KAM KARO: X aur Space' : 'G DABAO — GEAR NEECHE';
  if (course && race.clock < 1) text = race.clock < 0 ? String(Math.ceil(-race.clock)) : 'GO!';
  $('warn').textContent = text;
  $('warn').className = red ? 'danger' : '';

  // Marker showing where the nose is pointing
  const aim = V(0, 0, -250).applyQuaternion(plane.q).add(plane.pos).project(camera);
  const c = $('crosshair');
  c.style.left = `${(aim.x + 1) * 50}%`;
  c.style.top = `${(1 - aim.y) * 50}%`;
}

const camQ = new THREE.Quaternion();
function updateCamera(dt) {
  if (state === 'menu') {                                   // slow circle around the parked jet
    const a = time * 0.12 + 2.3, wide = window.innerWidth > 700;
    camera.up.set(0, 1, 0);
    camera.position.set(Math.sin(a) * 25, 6, Math.cos(a) * 25).add(plane.pos);
    camera.lookAt(plane.pos.x, plane.pos.y + 1, plane.pos.z);
    if (wide) camera.rotateY(0.22);                          // leave room for the menu on the left
    return;
  }
  if (state === 'crashed') { camera.lookAt(plane.pos); return; }
  camQ.slerp(plane.q, 1 - Math.exp(-6 * dt));
  if (cockpit) {
    camera.position.copy(V(0, 1.8, -5).applyQuaternion(plane.q).add(plane.pos));
    camera.quaternion.copy(plane.q);
    return;
  }
  camera.position.copy(V(0, 6.5, 24).applyQuaternion(camQ).add(plane.pos));
  const floor = groundAt(camera.position.x, -camera.position.z) + 3;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.up.copy(V(0, 1, 0).applyQuaternion(camQ).lerp(V(0, 1, 0), 0.45).normalize());
  camera.lookAt(V(0, 1, -40).applyQuaternion(camQ).add(plane.pos));
}

const lastTips = [V(), V()];
function emitTrails() {
  if (state !== 'play') return;
  const R = particles.R, pos = plane.pos, v = plane.vel;
  const point = (x, y, z) => V(x, y, z).applyQuaternion(plane.q).add(pos);

  // Engine exhaust smoke
  if (plane.throttle > 0.55) [-0.78, 0.78].forEach(x => {
    const p = point(x, 0, 8.5 + plane.throttle * 3);
    particles.soft.emit({ x: p.x, y: p.y, z: p.z, vx: v.x * 0.25 + R(2), vy: R(2), vz: v.z * 0.25 + R(2),
      life: 0.7, size: 0.8, end: 4.5, alpha: 0.14 * plane.throttle, color: [0.55, 0.55, 0.57], drag: 1.5 });
  });
  // White vapor from the wing tips in hard turns
  [-6.5, 6.5].forEach((x, i) => {
    const tip = point(x, 0, 3.8);
    if (!plane.onGround && plane.g > 2.2 && lastTips[i].distanceTo(tip) < 30) {
      for (let k = 0; k < 4; k++) {
        const p = lastTips[i].clone().lerp(tip, k / 4);
        particles.soft.emit({ x: p.x, y: p.y, z: p.z, life: 0.55, size: 0.7, end: 2.2,
          alpha: clamp((plane.g - 2.2) / 3, 0.15, 0.7), color: [0.95, 0.97, 1] });
      }
    }
    lastTips[i].copy(tip);
  });
  // Water spray when skimming the river
  if (pos.y < WATER_LEVEL + 18 && meshHeight(pos.x, -pos.z) < WATER_LEVEL) {
    for (let k = 0; k < 6; k++) particles.soft.emit({ x: pos.x + R(6), y: WATER_LEVEL + 0.8, z: pos.z + 9 + R(4),
      vx: v.x * 0.35 + R(14), vy: 6 + Math.random() * 14 * (1 - (pos.y - WATER_LEVEL) / 22), vz: v.z * 0.35 + R(8),
      life: 0.9, size: 1.5, end: 6, gravity: 22, alpha: 0.55, color: [0.85, 0.93, 0.96] });
  }
  // Dust blown back on the runway
  if (plane.onGround && plane.throttle > 0.4) {
    const p = point(R(2), -1.6, 10);
    particles.soft.emit({ x: p.x, y: p.y, z: p.z, vx: R(6), vy: 2 + R(2), vz: 14 + R(6),
      life: 1.4, size: 2, end: 9, alpha: 0.28 * plane.throttle, color: [0.66, 0.62, 0.55], drag: 1 });
  }
}
function touchdownEffects(sink) {
  const R = particles.R;
  [-1.7, 1.7].forEach(x => {
    for (let k = 0; k < 40; k++) particles.soft.emit({ x: plane.pos.x + x + R(0.6), y: RUNWAY_Y + 0.5, z: plane.pos.z + 1.6 + R(2),
      vx: R(6), vy: 1 + Math.random() * 4, vz: plane.vel.z * 0.3 + R(8), life: 1.6, size: 1.5, end: 7,
      alpha: clamp(sink / 6, 0.3, 0.8), color: [0.8, 0.8, 0.8], drag: 1.5 });
  });
  beep(120, 0.3, 'square');
}

function updateVisuals(dt) {
  time += dt;
  jet.position.copy(plane.pos);
  jet.quaternion.copy(plane.q);
  jet.visible = state !== 'crashed' && !(cockpit && state !== 'menu');

  jet.userData.update(dt, plane.ctrl, plane.throttle, time);
  sun.target.position.copy(plane.pos);
  sun.position.copy(plane.pos).addScaledVector(sunDir, 40);
  CLOUDS.uniforms.cloudTime.value = time;
  WATER.update(time, plane, meshHeight(plane.pos.x, -plane.pos.z) < WATER_LEVEL, state === 'play');

  const gy = groundAt(plane.pos.x, -plane.pos.z);
  shadow.position.set(plane.pos.x, gy + 0.6, plane.pos.z);
  shadow.visible = state !== 'crashed' && plane.pos.y - gy < 150;

  for (const o of obstacles.values()) o.anim.forEach(a => a(course ? Math.max(0, race.clock) : time));
  airports.forEach(a => a.update(time));
  emitTrails();
  particles.update(dt, renderer.getDrawingBufferSize(bufferSize).y, camera.fov);
  if (course && state !== 'menu') {
    rivals.update(Math.max(0, race.clock), dt, centerX, RUNWAY_Y + GEAR_HEIGHT, plane.pos, particles);
  }
  debris.forEach(d => {
    d.v.y -= 30 * dt;
    d.m.position.addScaledVector(d.v, dt);
    d.m.rotation.x += dt * 5;
  });
}

const post = createPost(renderer, scene, camera);
const reflection = createReflection(renderer, scene, camera, sky);
const bufferSize = new THREE.Vector2();
let last = performance.now(), acc = 0;
const fps = { time: 0, frames: 0 };
const STEP = 1 / 120;       // fixed physics step

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  // Online races run on the shared clock, even while this jet is down or done
  if (online) {
    race.clock = (now - online.startAt) / 1000;
    if (state === 'crashed' && now >= online.down) respawn();
  } else if (state === 'finished' || (state === 'crashed' && course)) race.clock += dt;

  if (state === 'play') {
    fps.time += dt; fps.frames++;
    if (fps.time > 4) {
      if (fps.frames / fps.time < 35) {
        if (quality < 2) setQuality(quality + 1);
        else reflection.enabled = false;
      }
      fps.time = fps.frames = 0;
    }
    acc += dt;
    while (acc >= STEP && state === 'play') {
      acc -= STEP;
      if (!online) race.clock += STEP;
      if (course && race.clock < 0) continue;            // countdown
      physics(STEP);
      const hit = checkCollision();
      if (hit) crash(hit); else gameRules(STEP);
    }
    updateChunks(-plane.pos.z);
    updateObstacles(-plane.pos.z);
  }
  if (online) sendState(now);
  if (state !== 'pause') updateVisuals(dt);
  updateCamera(dt);
  sky.position.copy(camera.position);
  if (state === 'play') updateHUD(dt);
  engineSound();
  reflection.render();
  post.render(dt, jet.position, state === 'play', course ? rivals.list.map(r => r.mesh.position) : []);
}

setupWorld('free');
state = 'menu';
requestAnimationFrame(loop);
