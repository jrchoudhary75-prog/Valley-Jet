/* =========================================================
   MODELS: helicopter, pine tree, hot air balloon
   mat() and tile() come from script.js
   ========================================================= */
'use strict';

function createHelicopter(color) {
  const g = new THREE.Group();
  const add = (geo, m, x = 0, y = 0, z = 0, parent = g) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const body = mat(color, TEX.paint, { metalness: 0.45 });
  const trim = mat(0xe8e8e8, TEX.paint, { metalness: 0.4 });
  const black = mat(0x1a1c1f, TEX.metal, { metalness: 0.6 });
  const glass = mat(0x223a52, null, { metalness: 0.95, roughness: 0.05 });
  const box = (w, h, d, m, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);

  add(new THREE.SphereGeometry(1, 32, 24), body).scale.set(2.3, 2.3, 4.3);
  const nose = add(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.42), glass, 0, 0.2, -0.25);
  nose.rotation.x = -Math.PI * 0.42;
  nose.scale.set(2.33, 4.18, 2.33);
  box(4.62, 0.35, 4.5, trim, 0, -0.35, 0.3);                                   // stripe
  add(new THREE.SphereGeometry(1, 24, 16), body, 0, 2, 0.9).scale.set(1.4, 0.95, 2.7);   // engine housing
  [-1, 1].forEach(k => {
    add(new THREE.CylinderGeometry(0.4, 0.5, 1.4, 16), black, k * 0.8, 2.3, 2.8).rotation.x = Math.PI / 2;
    box(0.12, 1.6, 1.8, glass, k * 2.22, 0.4, -0.3);                           // side window
    const skid = add(new THREE.CylinderGeometry(0.18, 0.18, 7, 12), black, k * 2.1, -3.2, -0.3);
    skid.rotation.x = Math.PI / 2;
    [-2, 1.6].forEach(z => { box(0.18, 1.9, 0.18, black, k * 1.75, -2.3, z).rotation.z = k * 0.35; });
  });
  add(new THREE.CylinderGeometry(0.35, 0.95, 9.5, 16), body, 0, 0.8, 7.8).rotation.x = Math.PI / 2;
  box(0.25, 3.6, 1.5, body, 0, 2.1, 12.4).rotation.x = 0.35;
  box(4.6, 0.18, 1.1, trim, 0, 0.8, 10.4);

  const tail = new THREE.Group();
  tail.position.set(0.55, 1.6, 12.5);
  box(0.08, 4.2, 0.3, black, 0, 0, 0, tail);
  box(0.08, 0.3, 4.2, black, 0, 0, 0, tail);
  g.add(tail);

  add(new THREE.CylinderGeometry(0.22, 0.28, 1.4, 12), black, 0, 3.2, 0.3);
  const rotor = new THREE.Group();
  rotor.position.set(0, 3.95, 0.3);
  add(new THREE.CylinderGeometry(0.6, 0.6, 0.4, 16), black, 0, 0, 0, rotor);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = i * Math.PI / 2;
    box(12.2, 0.09, 0.62, black, 6.4, 0, 0, arm).rotation.x = 0.08;
    box(0.9, 0.11, 0.64, mat(0xf2c318), 12.5, 0, 0, arm).rotation.x = 0.08;
    rotor.add(arm);
  }
  g.add(rotor);
  // Faint disc = motion blur of the spinning blades
  const disc = add(new THREE.CircleGeometry(13, 48), new THREE.MeshBasicMaterial(
    { color: 0x222222, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }), 0, 3.95, 0.3);
  disc.rotation.x = -Math.PI / 2;
  const beacon = add(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2222 }), 0, -2.4, 1);

  g.userData.update = t => {
    rotor.rotation.y = t * 23;
    tail.rotation.x = t * 31;
    beacon.visible = t % 1 < 0.18;
  };
  return g;
}

// Pine tree as two geometries (trunk and leaves) for instancing
function createTreeGeometries() {
  const trunk = new THREE.CylinderGeometry(0.5, 0.9, 7, 7);
  trunk.translate(0, -4.5, 0);
  const pos = [], nor = [], uv = [];
  [[5.6, 7, -1.5], [4.4, 6.5, 2], [3.1, 6, 5.2], [1.8, 4.5, 8]].forEach(([r, h, y], layer) => {
    const cone = new THREE.ConeGeometry(r, h, 11, 1, true);
    const p = cone.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < 0) {                                  // ragged lower edge
        const a = Math.round(Math.atan2(p.getZ(i), p.getX(i)) * 11 / (Math.PI * 2));
        const k = (a + layer) & 1 ? 1.18 : 0.72;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) + (k < 1 ? 0.9 : -0.3), p.getZ(i) * k);
      }
    }
    cone.translate(0, y, 0);
    cone.computeVertexNormals();
    const flat = cone.toNonIndexed();
    pos.push(...flat.attributes.position.array);
    nor.push(...flat.attributes.normal.array);
    const u = flat.attributes.uv.array;
    for (let i = 0; i < u.length; i += 2) uv.push(u[i] * 3, u[i + 1]);
  });
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { trunk, leaves };
}

function createBalloon(color) {
  const b = new THREE.Group();
  const profile = [[3, -18], [7, -14], [12.5, -8], [15.8, 0], [15, 7], [11, 13], [5, 16.5], [0.01, 17.5]]
    .map(p => new THREE.Vector2(p[0], p[1]));
  b.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 36),
    mat(color, TEX.fabric, { side: THREE.DoubleSide })));
  const basket = new THREE.Mesh(new THREE.BoxGeometry(6, 4.5, 6), mat(0xffffff, TEX.wicker));
  basket.position.y = -23;
  b.add(basket);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => {
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.6, 4), mat(0x2a2118));
    rope.position.set(x * 2.6, -19.4, z * 2.6);
    b.add(rope);
  });
  const fire = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.6, 8), new THREE.MeshBasicMaterial({ color: 0xffa733 }));
  fire.position.y = -18.5;
  b.add(fire);
  b.userData.fire = fire;
  return b;
}
