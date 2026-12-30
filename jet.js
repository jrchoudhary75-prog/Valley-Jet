/* =========================================================
   DETAILED FIGHTER JET  (nose points to -Z, units in metres)
   Lofted fuselage, airfoil wings, moving control surfaces,
   painted PBR skin, glass canopy, afterburner
   ========================================================= */
'use strict';

function createJet() {
  const jet = new THREE.Group();
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const linear = c => new THREE.Color(c).convertSRGBToLinear();

  /* ---------- Painted textures (colour, bumps, roughness) ---------- */
  function paint(size, draw) {
    const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
    const color = make(), height = make(), rough = make();
    const C = color.getContext('2d'), H = height.getContext('2d'), R = rough.getContext('2d');
    C.fillStyle = '#8b96a3'; C.fillRect(0, 0, size, size);
    H.fillStyle = '#808080'; H.fillRect(0, 0, size, size);
    R.fillStyle = '#737373'; R.fillRect(0, 0, size, size);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    // Two-tone camouflage and weathering
    for (let i = 0; i < 26; i++) {
      C.fillStyle = 'rgba(78,90,106,0.35)';
      C.beginPath(); C.ellipse(rnd() * size, rnd() * size, 30 + rnd() * 110, 20 + rnd() * 70, rnd() * 3, 0, 7); C.fill();
    }
    for (let i = 0; i < 2600; i++) {
      C.fillStyle = `rgba(${rnd() < 0.6 ? '30,32,36' : '225,230,235'},${rnd() * 0.12})`;
      C.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 3, 2 + rnd() * 22);
    }
    // Panel lines with rivets
    function panel(x, y, w, h) {
      C.strokeStyle = 'rgba(25,30,38,0.75)'; C.lineWidth = 2; C.strokeRect(x, y, w, h);
      H.strokeStyle = '#202020'; H.lineWidth = 3; H.strokeRect(x, y, w, h);
      R.strokeStyle = '#d0d0d0'; R.lineWidth = 3; R.strokeRect(x, y, w, h);
      const dot = (px, py) => {
        C.fillStyle = 'rgba(40,45,52,0.6)'; C.fillRect(px - 1, py - 1, 2.5, 2.5);
        H.fillStyle = '#d8d8d8'; H.fillRect(px - 1.5, py - 1.5, 3, 3);
      };
      for (let i = 8; i < w - 4; i += 13) { dot(x + i, y + 6); dot(x + i, y + h - 6); }
      for (let j = 18; j < h - 10; j += 13) { dot(x + 6, y + j); dot(x + w - 6, y + j); }
    }
    for (let y = 0; y < size; y += size / 6)
      for (let x = 0; x < size; x += size / 5) panel(x + 3, y + 3 + rnd() * 20, size / 5 - 6 - rnd() * 30, size / 6 - 6 - rnd() * 25);
    for (let i = 0; i < 22; i++) panel(rnd() * size, rnd() * size, 30 + rnd() * 60, 20 + rnd() * 50);

    draw(C, size);

    // Turn the height picture into a normal map
    const src = H.getImageData(0, 0, size, size).data, out = H.createImageData(size, size);
    const h = (x, y) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * 2.2, ny = (h(x, y + 1) - h(x, y - 1)) * 2.2, l = Math.hypot(nx, ny, 1);
      out.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
    }
    H.putImageData(out, 0, 0);
    const tex = canvas => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      return t;
    };
    const map = tex(color); map.encoding = THREE.sRGBEncoding;
    return new THREE.MeshStandardMaterial({
      map, normalMap: tex(height), roughnessMap: tex(rough),
      roughness: 0.95, metalness: 0.55, envMapIntensity: 0.85
    });
  }

  function label(C, text, x, y, angle, font, color = '#1c232d') {
    C.save(); C.translate(x, y); C.rotate(angle);
    C.font = font; C.textAlign = 'center'; C.textBaseline = 'middle'; C.fillStyle = color;
    C.fillText(text, 0, 0); C.restore();
  }
  function emblem(C, x, y, r) {
    [['#ff9d2e', 1], ['#f4f4f4', 0.68], ['#17324f', 0.4]].forEach(([c, k]) => {
      C.fillStyle = c; C.beginPath(); C.arc(x, y, r * k, 0, 7); C.fill();
    });
  }

  // Fuselage: u goes around (0 = belly, 0.5 = top), v goes nose to tail
  const bodyMat = paint(1024, (C, S) => {
    C.fillStyle = '#4a525d'; C.fillRect(0, S * 0.87, S, S * 0.13);              // radome
    C.fillStyle = '#d9a514'; C.fillRect(0, S * 0.865, S, 6);
    C.fillStyle = 'rgba(20,22,26,0.85)'; C.fillRect(S * 0.46, S * 0.66, S * 0.08, S * 0.2); // anti-glare
    [[0.27, Math.PI / 2], [0.73, -Math.PI / 2]].forEach(([u, a]) => {
      label(C, 'VJ-07', u * S, S * 0.34, a, 'bold 62px Arial');
      label(C, 'DANGER  EJECTION SEAT', u * S + (u < 0.5 ? 50 : -50), S * 0.66, a, 'bold 17px Arial', '#b3201a');
      label(C, 'RESCUE ▶', u * S - (u < 0.5 ? 40 : -40), S * 0.7, a, 'bold 20px Arial', '#e8b714');
      emblem(C, u * S, S * 0.52, 34);
    });
    const soot = C.createLinearGradient(0, 0, 0, S * 0.16);
    soot.addColorStop(0, 'rgba(15,12,10,0.8)'); soot.addColorStop(1, 'rgba(15,12,10,0)');
    C.fillStyle = soot; C.fillRect(0, 0, S, S * 0.16);
  });

  // Wings: u = root to tip, v = leading to trailing edge
  const wingMat = paint(1024, (C, S) => {
    emblem(C, S * 0.62, S * 0.5, 75);
    label(C, 'NO STEP', S * 0.25, S * 0.72, 0, 'bold 30px Arial', '#b3201a');
    C.setLineDash([18, 12]); C.strokeStyle = '#222a33'; C.lineWidth = 5;
    C.strokeRect(S * 0.08, S * 0.2, S * 0.3, S * 0.6); C.setLineDash([]);
    C.fillStyle = '#d9a514'; C.fillRect(S * 0.9, 0, S * 0.025, S);
  });
  const finMat = paint(512, (C, S) => {
    C.fillStyle = '#b8322a'; C.fillRect(S * 0.72, 0, S * 0.28, S);
    C.fillStyle = '#f2f2f2'; C.fillRect(S * 0.68, 0, S * 0.04, S);
    label(C, '07', S * 0.4, S * 0.55, -Math.PI / 2, 'bold 110px Arial');
  });
  finMat.side = wingMat.side = THREE.FrontSide;

  const std = (color, metalness, roughness, extra) =>
    new THREE.MeshStandardMaterial(Object.assign({ color: linear(color), metalness, roughness }, extra));
  const dark = std(0x15171a, 0.6, 0.55);
  const rubber = std(0x101010, 0, 0.9);
  const white = std(0xd9dde0, 0.3, 0.35, { normalMap: TEX.metal.normalMap });
  const red = std(0xb8322a, 0.3, 0.4);
  // Heat-tinted exhaust metal
  const heat = document.createElement('canvas'); heat.width = heat.height = 128;
  const hc = heat.getContext('2d'), grad = hc.createLinearGradient(0, 0, 0, 128);
  ['#6a5a4a', '#4a5d8a', '#8a6a9a', '#b08a58', '#7d7f82'].forEach((c, i) => grad.addColorStop(i / 4, c));
  hc.fillStyle = grad; hc.fillRect(0, 0, 128, 128);
  const heatMap = new THREE.CanvasTexture(heat); heatMap.encoding = THREE.sRGBEncoding;
  const nozzleMat = new THREE.MeshStandardMaterial({
    map: heatMap, metalness: 1, roughness: 0.35, side: THREE.DoubleSide, normalMap: TEX.metal.normalMap });

  const add = (geo, material, x = 0, y = 0, z = 0, parent = jet) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  /* ---------- Lofted fuselage ---------- */
  function loft(stations, seg, power) {
    const pos = [], uv = [], idx = [];
    const z0 = stations[0][0], len = stations[stations.length - 1][0] - z0;
    const se = c => Math.sign(c) * Math.pow(Math.abs(c), power);
    stations.forEach(([z, w, h, y]) => {
      for (let i = 0; i <= seg; i++) {
        const a = i / seg * Math.PI * 2;
        pos.push(se(Math.sin(a)) * w, y - se(Math.cos(a)) * h, z);
        uv.push(i / seg, (z - z0) / len);
      }
    });
    for (let j = 0; j < stations.length - 1; j++) for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }
  add(loft([[-9.2, 0.01, 0.01, -0.05], [-8.6, 0.2, 0.19, -0.04], [-7.6, 0.45, 0.42, -0.02], [-6.4, 0.68, 0.64, 0],
    [-5, 0.86, 0.82, 0.02], [-3.4, 1.02, 0.95, 0.05], [-2, 1.35, 0.98, 0.02], [-0.6, 1.72, 0.95, 0],
    [1.4, 1.86, 0.9, 0], [3.2, 1.82, 0.85, 0], [4.8, 1.68, 0.78, 0], [6, 1.52, 0.68, 0]], 48, 0.82), bodyMat);
  add(new THREE.CircleGeometry(1, 32), dark, 0, 0, 5.99).scale.set(1.5, 0.66, 1);
  add(new THREE.CylinderGeometry(0.02, 0.05, 1.5, 8), dark, 0, -0.05, -9.8).rotation.x = Math.PI / 2;  // pitot

  // Dorsal spine behind the canopy
  add(loft([[-2.4, 0.5, 0.35, 0.9], [-0.5, 0.55, 0.45, 0.85], [2, 0.45, 0.32, 0.82], [5.5, 0.15, 0.1, 0.62]], 20, 0.9), bodyMat);

  // Air intakes
  [-1, 1].forEach(k => {
    const intake = add(loft([[-2.2, 0.48, 0.55, -0.15], [-1, 0.6, 0.62, -0.15], [2, 0.45, 0.5, -0.1]], 24, 0.55), bodyMat, k * 1.45);
    intake.rotation.y = k * 0.02;
    add(new THREE.CircleGeometry(1, 24), rubber, k * 1.45, -0.15, -2.19).rotation.y = Math.PI;
    jet.children[jet.children.length - 1].scale.set(0.42, 0.49, 1);
    const lip = add(new THREE.TorusGeometry(1, 0.07, 8, 32), white, k * 1.45, -0.15, -2.2);
    lip.scale.set(0.46, 0.53, 1);
  });

  /* ---------- Cockpit: seat, pilot and glass canopy ---------- */
  add(new THREE.BoxGeometry(0.7, 0.9, 0.3), dark, 0, 0.95, -2.9);
  add(new THREE.SphereGeometry(0.3, 20, 16), white, 0, 1.38, -3.3);
  add(new THREE.SphereGeometry(0.22, 16, 12), std(0xc08a20, 1, 0.1), 0, 1.38, -3.45);
  add(new THREE.BoxGeometry(0.75, 0.35, 0.4), dark, 0, 0.98, -4.2);
  const glass = new THREE.MeshPhysicalMaterial({
    color: linear(0xc9a35a), metalness: 0.95, roughness: 0.03, transparent: true, opacity: 0.62,
    clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, depthWrite: false });
  const canopy = add(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 0.74, -3.3);
  canopy.scale.set(0.68, 1.05, 2.2);
  canopy.castShadow = false;
  const frame = add(new THREE.TorusGeometry(1, 0.035, 6, 40, Math.PI), dark, 0, 0.74, -3.9);
  frame.scale.set(0.66, 1.02, 1);

  /* ---------- Airfoil surfaces (wings, tail, fins) ---------- */
  function surface(rootLE, rootChord, tipLE, tipChord, thick, material) {
    const N = 14, pos = [], uv = [], idx = [];
    const n = V3(...tipLE).sub(V3(...rootLE)).cross(V3(0, 0, 1)).normalize();
    const ring = 2 * N;
    [[rootLE, rootChord, 0], [tipLE, tipChord, 1]].forEach(([le, chord, u]) => {
      for (let i = 0; i <= ring; i++) {
        const upper = i <= N;
        const c = upper ? i / N : (ring - i) / N;       // 0 = leading edge, 1 = trailing edge
        const t = 5 * thick * chord * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
        const o = upper ? t : -t;
        pos.push(le[0] + n.x * o, le[1] + n.y * o, le[2] + c * chord + n.z * o);
        uv.push(u, 1 - c);
      }
    });
    for (let i = 0; i < ring; i++) {
      const a = i, b = i + 1, c = i + ring + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    for (let i = 1; i < N; i++) {                        // close the tip
      const a = ring + 1 + i, b = ring + 1 + ring - i;
      idx.push(a, b, a + 1, a + 1, b, b - 1);
    }
    // Make sure the faces point outwards (mirrored parts flip them)
    let volume = 0;
    const mid = V3(...rootLE).add(V3(...tipLE)).multiplyScalar(0.5).add(V3(0, 0, (rootChord + tipChord) / 4));
    const P = i => V3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(mid);
    for (let i = 0; i < idx.length; i += 3) volume += P(idx[i]).dot(P(idx[i + 1]).cross(P(idx[i + 2])));
    if (volume < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return add(geo, material);
  }
  // Put a surface on a hinge so it can rotate
  function hinge(mesh, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    mesh.position.set(-x, -y, -z);
    g.add(mesh);
    jet.add(g);
    return g;
  }

  const ctrl = { ailerons: [], elevators: [], rudders: [] };
  [-1, 1].forEach(k => {
    surface([k * 1.5, -0.05, -2.4], 6.1, [k * 6.4, -0.05, 2.6], 1.5, 0.05, wingMat);          // wing
    surface([k * 0.85, 0.12, -5.6], 3.4, [k * 1.75, 0.0, -1.6], 0.5, 0.03, wingMat);          // leading edge extension
    ctrl.ailerons.push({ k, g: hinge(surface([k * 3.4, -0.05, 3.75], 0.95, [k * 6.3, -0.05, 4.15], 0.55, 0.06, finMat), k * 4.8, -0.05, 3.9) });
    ctrl.elevators.push(hinge(surface([k * 1.4, -0.15, 4.4], 2.7, [k * 4.1, -0.15, 6.7], 1.0, 0.04, wingMat), k * 1.4, -0.15, 6));
    surface([k * 1.05, 0.55, 2.6], 3.2, [k * 2.1, 3.7, 5.6], 1.25, 0.05, finMat);              // canted fin
    const rudder = surface([k * 1.07, 0.62, 5.75], 0.8, [k * 2.02, 3.45, 6.75], 0.45, 0.07, finMat);
    const base = V3(k * 1.07, 0.62, 5.75), g = hinge(rudder, base.x, base.y, base.z);
    ctrl.rudders.push({ g, axis: V3(k * 0.95, 2.83, 1).normalize() });
    surface([k * 1.0, -0.6, 3.6], 1.8, [k * 1.45, -1.35, 4.7], 0.7, 0.04, wingMat);            // ventral fin

    // Wingtip rail and missile, plus one missile under the wing
    function missile(x, y, z) {
      add(new THREE.CylinderGeometry(0.14, 0.14, 2.8, 16), white, x, y, z).rotation.x = Math.PI / 2;
      add(new THREE.ConeGeometry(0.14, 0.55, 16), dark, x, y, z - 1.67).rotation.x = -Math.PI / 2;
      add(new THREE.CylinderGeometry(0.145, 0.145, 0.12, 16), red, x, y, z - 0.9).rotation.x = Math.PI / 2;
      [[0.75, 0.035], [0.035, 0.75]].forEach(([w, h]) => {
        add(new THREE.BoxGeometry(w, h, 0.4), white, x, y, z + 1.15);
        add(new THREE.BoxGeometry(w * 0.7, h * 0.7, 0.25), dark, x, y, z - 1);
      });
    }
    add(new THREE.BoxGeometry(0.14, 0.16, 2.2), dark, k * 6.48, -0.05, 3.3);
    missile(k * 6.68, -0.05, 3.2);
    add(new THREE.BoxGeometry(0.1, 0.45, 1.5), dark, k * 3.6, -0.4, 1.9);
    missile(k * 3.6, -0.72, 1.7);

    // Engine nozzles with separate petals
    add(new THREE.CylinderGeometry(0.74, 0.8, 0.7, 32, 1, true), nozzleMat, k * 0.78, 0, 6.2).rotation.x = Math.PI / 2;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      const petal = add(new THREE.BoxGeometry(0.25, 0.05, 0.85), nozzleMat, k * 0.78 + Math.sin(a) * 0.66, Math.cos(a) * 0.66, 6.85);
      petal.rotation.order = 'ZXY';
      petal.rotation.set(Math.cos(0) * 0.15, 0, -a);
    }
    add(new THREE.CircleGeometry(0.6, 32), new THREE.MeshBasicMaterial({ color: 0xb8481a }), k * 0.78, 0, 6.45);
  });

  // Air brake on the back
  const brakePanel = new THREE.BoxGeometry(1.2, 0.08, 1.6);
  brakePanel.translate(0, 0, 0.8);
  const airbrake = add(brakePanel, bodyMat, 0, 0.93, 2.2);

  /* ---------- Lights ---------- */
  const lamp = (color, x, y, z) => add(new THREE.SphereGeometry(0.1, 8, 8), new THREE.MeshBasicMaterial({ color }), x, y, z);
  lamp(0xff2020, -6.55, 0.05, 2.7);
  lamp(0x20ff40, 6.55, 0.05, 2.7);
  const strobe = lamp(0xffffff, 0, -0.95, 1);

  /* ---------- Afterburner with shock diamonds ---------- */
  const burnUniforms = { time: { value: 0 }, power: { value: 0.5 } };
  const burnMat = new THREE.ShaderMaterial({
    uniforms: burnUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv; varying float vRim;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vRim = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float time, power;
      varying vec2 vUv; varying float vRim;
      void main() {
        float along = vUv.y;                            // 0 at the nozzle
        float diamonds = pow(0.5 + 0.5 * cos(along * 38.0 - time * 3.0), 6.0) * (1.0 - along);
        float flicker = 0.9 + 0.1 * sin(time * 47.0 + along * 25.0);
        vec3 col = mix(vec3(0.35, 0.55, 1.0), vec3(1.0, 0.45, 0.1), smoothstep(0.05, 0.6, along));
        col += diamonds * vec3(1.0, 0.85, 0.7);
        float a = pow(1.0 - along, 1.5) * (0.25 + vRim * 0.75) * flicker * (0.25 + power);
        gl_FragColor = vec4(col, a);
      }`
  });
  const flames = [-0.78, 0.78].map(x => {
    const geo = new THREE.CylinderGeometry(0.06, 0.58, 1, 24, 1, true);
    geo.rotateX(Math.PI / 2);                           // narrow end points back
    geo.translate(0, 0, 0.5);
    const m = new THREE.Mesh(geo, burnMat);
    m.position.set(x, 0, 6.6);
    jet.add(m);
    return m;
  });

  /* ---------- Landing gear (wheels touch at y = -2.2) ---------- */
  const gear = [];
  const tyre = std(0x121212, 0, 0.85), chrome = std(0xc8ced6, 0.95, 0.2);
  [[0, -5.2, 0.32], [-1.7, 1.6, 0.45], [1.7, 1.6, 0.45]].forEach(([x, gz, r]) => {
    const leg = new THREE.Group();
    leg.position.set(x, -0.75, gz);
    leg.userData.gear = true;
    jet.add(leg);
    const len = 1.45 - r;
    add(new THREE.CylinderGeometry(0.11, 0.11, len, 10), chrome, 0, -len / 2, 0, leg);
    add(new THREE.BoxGeometry(0.06, len, 0.5), white, x < 0 ? -0.35 : 0.35, -len * 0.4, 0, leg);   // gear door
    (x === 0 ? [-0.2, 0.2] : [0]).forEach(dx => {
      add(new THREE.CylinderGeometry(r, r, 0.26, 20), tyre, dx, -1.45 + r, 0, leg).rotation.z = Math.PI / 2;
      add(new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.28, 12), chrome, dx, -1.45 + r, 0, leg).rotation.z = Math.PI / 2;
    });
    gear.push(leg);
  });
  let gearOut = 1;

  const smoothed = { pitch: 0, roll: 0, yaw: 0, brake: 0 };
  const q = new THREE.Quaternion();
  jet.userData.update = (dt, input, throttle, time) => {
    for (const key in smoothed) smoothed[key] += ((input[key] || 0) - smoothed[key]) * Math.min(1, dt * 10);
    ctrl.ailerons.forEach(a => { a.g.rotation.x = a.k * smoothed.roll * 0.45; });
    ctrl.elevators.forEach(g => { g.rotation.x = smoothed.pitch * 0.3; });
    ctrl.rudders.forEach(r => r.g.quaternion.copy(q.setFromAxisAngle(r.axis, smoothed.yaw * 0.4)));
    airbrake.rotation.x = -smoothed.brake * 0.8;
    burnUniforms.time.value = time;
    burnUniforms.power.value = throttle;
    flames.forEach(f => f.scale.set(0.75 + throttle * 0.35, 0.75 + throttle * 0.35, 0.8 + throttle * 5 + Math.random() * 0.25));
    strobe.visible = time % 1.2 < 0.08;
    gearOut += ((input.gear ? 1 : 0) - gearOut) * Math.min(1, dt * 3);
    gear.forEach(g => { g.visible = gearOut > 0.05; g.scale.y = Math.max(0.05, gearOut); });
  };
  return jet;
}
