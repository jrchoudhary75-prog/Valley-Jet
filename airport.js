/* =========================================================
   AIRPORT: runway with markings and lights, control tower,
   terminal, hangars, fuel tanks and windsock
   Uses mat() and tile() from script.js
   ========================================================= */
'use strict';

const FIELD_Y = 7.5;                  // height of the airport ground
const RUNWAY_Y = FIELD_Y + 0.15;
const RUNWAY_HALF = 30;

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 8;
  return t;
}

function createAirport(start, length, x0, title) {
  const group = new THREE.Group(), tests = [];
  const z = s => -s;
  const add = (geo, m, x, y, s, ry = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x0 + x, y, z(s));
    mesh.rotation.y = ry;
    group.add(mesh);
    return mesh;
  };
  const solid = (x, y, s, w, h, d) => {
    const cx = x0 + x, cz = z(s);
    tests.push(p => Math.abs(p.x - cx) < w / 2 && Math.abs(p.y - y) < h / 2 && Math.abs(p.z - cz) < d / 2);
  };
  const box = (w, h, d, m, x, y, s, hit = true) => {
    const mesh = add(tile(new THREE.BoxGeometry(w, h, d), Math.max(w, d) / 12, Math.max(h, 6) / 12), m, x, y, s);
    if (hit) solid(x, y, s, w, h, d);
    return mesh;
  };
  const flat = (w, d, m, x, y, s) => {
    const mesh = add(new THREE.PlaneGeometry(w, d), m, x, y, s);
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const concrete = mat(0xd0d0d0, TEX.concrete), white = mat(0xf0f0f0, TEX.paint), red = mat(0xc0392b, TEX.paint);
  const metal = mat(0xaab4c0, TEX.metal, { metalness: 0.6, side: THREE.DoubleSide });
  const dark = mat(0x30343a, TEX.metal);

  /* ----- Runway ----- */
  const runwayTex = canvasTexture(256, 2048, (c, w, h) => {
    c.fillStyle = '#3a3b3f'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) {
      const g = 35 + Math.random() * 45;
      c.fillStyle = `rgb(${g},${g},${g + 3})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 3);
    }
    c.fillStyle = '#e8e8e0';
    c.fillRect(8, 0, 5, h); c.fillRect(w - 13, 0, 5, h);                       // edge lines
    for (let y = 230; y < h - 230; y += 80) c.fillRect(w / 2 - 3, y, 6, 44);   // centre line
    [20, h - 90].forEach(y => { for (let i = 0; i < 6; i++) { c.fillRect(26 + i * 17, y, 9, 70); c.fillRect(w - 35 - i * 17, y, 9, 70); } });
    [[330, 0], [h - 410, 0]].forEach(([y]) => { c.fillRect(60, y, 30, 80); c.fillRect(w - 90, y, 30, 80); });
    c.font = 'bold 70px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('09', w / 2, h - 150);
    c.save(); c.translate(w / 2, 150); c.rotate(Math.PI); c.fillText('27', 0, 0); c.restore();
    c.fillStyle = 'rgba(10,10,10,0.45)';                                        // tyre marks
    for (let i = 0; i < 90; i++) c.fillRect(w / 2 + (Math.random() - 0.5) * 60, h - 650 + Math.random() * 300, 3, 40 + Math.random() * 90);
  });
  const over = { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
  const runwayMat = new THREE.MeshStandardMaterial(Object.assign(
    { map: runwayTex, roughness: 0.85, normalMap: TEX.concrete.normalMap, normalScale: new THREE.Vector2(0.2, 0.2) }, over));
  flat(RUNWAY_HALF * 2, length, runwayMat, 0, RUNWAY_Y, start + length / 2);
  const apron = mat(0x77797c, TEX.concrete, over);
  flat(70, 330, apron, -80, RUNWAY_Y - 0.03, start + 230);
  flat(70, 330, apron, 80, RUNWAY_Y - 0.03, start + 230);
  [start + 120, start + 330].forEach(s => { flat(20, 18, apron, -38, RUNWAY_Y - 0.02, s); flat(20, 18, apron, 38, RUNWAY_Y - 0.02, s); });

  /* ----- Runway, approach and PAPI lights ----- */
  const lamps = [];
  for (let d = 0; d <= length; d += 50) lamps.push([-32, start + d, 0xfff2c0], [32, start + d, 0xfff2c0]);
  for (let i = -28; i <= 28; i += 7) lamps.push([i, start - 2, 0x30ff60], [i, start + length + 2, 0xff3030]);
  for (let d = 30; d <= 240; d += 30) lamps.push([0, start - d, 0xffffff], [-4, start - d, 0xffffff], [4, start - d, 0xffffff]);
  [0, 1, 2, 3].forEach(i => lamps.push([-38 - i * 4, start + 220, i < 2 ? 0xff2020 : 0xffffff]));
  const lampMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 8, 6),
    new THREE.MeshBasicMaterial(), lamps.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  lamps.forEach(([x, s, color], i) => {
    lampMesh.setMatrixAt(i, m4.makeTranslation(x0 + x, FIELD_Y + 0.7, z(s)));
    lampMesh.setColorAt(i, col.set(color));
  });
  lampMesh.frustumCulled = false;
  group.add(lampMesh);

  /* ----- Control tower ----- */
  const towerS = start + 230;
  add(new THREE.CylinderGeometry(5, 7, 34, 16), concrete, -105, FIELD_Y + 17, towerS);
  add(new THREE.CylinderGeometry(9.5, 7, 7, 8), mat(0x1d3b55, null, { metalness: 0.9, roughness: 0.05 }), -105, FIELD_Y + 37.5, towerS);
  add(new THREE.CylinderGeometry(10.5, 10.5, 1.4, 8), white, -105, FIELD_Y + 41.6, towerS);
  add(new THREE.CylinderGeometry(0.3, 0.3, 9, 6), dark, -105, FIELD_Y + 46.5, towerS);
  const beacon = add(new THREE.SphereGeometry(1.1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3030 }), -105, FIELD_Y + 51.5, towerS);
  solid(-105, FIELD_Y + 26, towerS, 18, 54, 18);

  /* ----- Terminal with lit windows and name board ----- */
  const windows = canvasTexture(512, 128, (c, w, h) => {
    c.fillStyle = '#c9ced4'; c.fillRect(0, 0, w, h);
    for (let x = 6; x < w; x += 32) for (const y of [20, 74]) {
      const g = c.createLinearGradient(x, y, x + 24, y + 34);
      g.addColorStop(0, '#8fc4e8'); g.addColorStop(1, '#14304a');
      c.fillStyle = g; c.fillRect(x, y, 24, 34);
    }
  });
  const glassWall = new THREE.MeshStandardMaterial({ map: windows, metalness: 0.5, roughness: 0.2 });
  add(new THREE.BoxGeometry(26, 14, 90), glassWall, -100, FIELD_Y + 7, start + 120);
  solid(-100, FIELD_Y + 7, start + 120, 26, 14, 90);
  box(30, 1.5, 96, dark, -100, FIELD_Y + 14.7, start + 120, false);
  const sign = canvasTexture(512, 96, (c, w, h) => {
    c.fillStyle = '#10233a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.font = 'bold 46px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(title, w / 2, h / 2);
  });
  add(new THREE.PlaneGeometry(48, 9), new THREE.MeshBasicMaterial({ map: sign }), -86.8, FIELD_Y + 20, start + 120, Math.PI / 2);
  [-20, 20].forEach(d => box(0.8, 5, 0.8, dark, -87, FIELD_Y + 17, start + 120 + d, false));

  /* ----- Hangars ----- */
  [80, 170, 260].forEach((d, i) => {
    const s = start + d;
    const roof = add(tile(new THREE.CylinderGeometry(17, 17, 44, 24, 1, true, 0, Math.PI), 12, 4), metal, 100, FIELD_Y, s);
    roof.rotation.z = Math.PI / 2;
    add(new THREE.CircleGeometry(17, 24, 0, Math.PI), i === 1 ? dark : metal, 78, FIELD_Y, s, -Math.PI / 2);
    add(new THREE.CircleGeometry(17, 24, 0, Math.PI), metal, 122, FIELD_Y, s, Math.PI / 2);
    add(new THREE.PlaneGeometry(20, 9), dark, 77.8, FIELD_Y + 4.5, s, -Math.PI / 2);
    solid(100, FIELD_Y + 8, s, 44, 16, 30);
  });

  /* ----- Fuel tanks and windsock ----- */
  [0, 1].forEach(i => {
    const s = start + 350 + i * 22;
    add(new THREE.CylinderGeometry(8, 8, 12, 24), white, 105, FIELD_Y + 6, s);
    add(new THREE.SphereGeometry(8, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), white, 105, FIELD_Y + 12, s).scale.y = 0.35;
    add(new THREE.CylinderGeometry(8.1, 8.1, 1.2, 24), red, 105, FIELD_Y + 8, s);
    solid(105, FIELD_Y + 7, s, 16, 15, 16);
  });
  add(new THREE.CylinderGeometry(0.2, 0.2, 11, 6), dark, -48, FIELD_Y + 5.5, start + 70);
  const sock = add(new THREE.CylinderGeometry(0.4, 1.3, 5.5, 12, 1, true), mat(0xff7a1a, TEX.fabric, { side: THREE.DoubleSide }),
    -45.3, FIELD_Y + 10.6, start + 70);
  sock.rotation.z = -Math.PI / 2;

  // Fuel truck and baggage carts give a sense of size
  [[-60, 180], [-62, 260], [62, 130]].forEach(([x, d]) => {
    box(3.2, 2.6, 6, mat(0xf2b01e, TEX.paint), x, FIELD_Y + 2, start + d);
    box(3, 1.8, 2, white, x, FIELD_Y + 2.2, start + d + 4.4, false);
    [-2.2, 0.8, 4.4].forEach(dz => [-1.6, 1.6].forEach(dx =>
      add(new THREE.CylinderGeometry(0.7, 0.7, 0.6, 10), dark, x + dx, FIELD_Y + 0.75, start + d + dz).rotation.z = Math.PI / 2));
  });

  return { group, tests, start, length, x: x0, update(t) { beacon.visible = t % 1.6 < 0.8; sock.rotation.x = Math.sin(t * 2.3) * 0.12; } };
}
