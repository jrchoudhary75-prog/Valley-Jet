/* =========================================================
   COMPETITION MODE: up to 4 other jets on the grid.
   A seat is flown by a bot (planned flight: dodges every
   obstacle and lands) or by an online player (positions
   arrive over the network)
   ========================================================= */
'use strict';

function createRivals(scene, jetModel) {
  // cruise = top speed (m/s), dx/dy = personal flying line
  const BOTS = [
    { name: 'COBRA',  cruise: 195, color: '#ff5a4d', dx: 9,  dy: 4 },
    { name: 'FALCON', cruise: 162, color: '#49b6ff', dx: -9, dy: -3 },
    { name: 'TIGER',  cruise: 136, color: '#ffc82e', dx: 16, dy: -6 },
    { name: 'EAGLE',  cruise: 118, color: '#52e07a', dx: -16, dy: 7 }
  ];
  // Start places [sideways, s]. Place 0 is where the solo player stands
  const GRID = [[0, -180], [-12, -135], [12, -135], [21, -180], [-21, -180]];
  const DELAY = 0.15;                       // online jets are drawn slightly in the past
  const STEP = 1 / 20;
  const smoothStep = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

  function nameTag(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.font = 'bold 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(text, 128, 32);
    g.fillStyle = color; g.fillText(text, 128, 32);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial(
      { map: new THREE.CanvasTexture(c), sizeAttenuation: false, depthWrite: false, fog: false, toneMapped: false }));
    sprite.scale.set(0.11, 0.028, 1);
    sprite.position.set(0, 7, 0);
    return sprite;
  }

  const rivals = BOTS.map(bot => {
    const mesh = jetModel.clone();
    const tint = new THREE.Color(bot.color).convertSRGBToLinear();
    const painted = new Map(), flames = [];
    mesh.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = false;
      if (o.material.isShaderMaterial) flames.push(o);
      else if (o.material.isMeshStandardMaterial && o.material.map) {      // painted skin gets the team colour
        if (!painted.has(o.material)) {
          const m = o.material.clone();
          m.color.lerp(tint, 0.8);
          painted.set(o.material, m);
        }
        o.material = painted.get(o.material);
      }
    });
    mesh.visible = false;
    scene.add(mesh);
    return Object.assign({ mesh, flames, path: [], keys: [], finish: 0, s: -180, grid: [0, -180],
      push: new THREE.Vector3(), tag: null, on: false, id: null, buffer: [] }, bot, { botName: bot.name });
  });
  let active = [];

  function setTag(r, text) {
    if (r.tag) { r.mesh.remove(r.tag); r.tag.material.map.dispose(); r.tag.material.dispose(); }
    r.tag = nameTag(text, r.color);
    r.mesh.add(r.tag);
  }

  // others: [{ name, bot: 0..3 or null, id, grid: 0..4, label }]
  function setRoster(others) {
    rivals.forEach(r => { r.on = false; r.mesh.visible = false; });
    const humanSeats = rivals.filter((r, i) => !others.some(o => o.bot === i));
    others.forEach(o => {
      const r = o.bot === null ? humanSeats.shift() : rivals[o.bot];
      Object.assign(r, { on: true, id: o.bot === null ? o.id : null, name: o.name, grid: GRID[o.grid],
        buffer: [], finish: 0, s: GRID[o.grid][1], left: false, down: false });
      r.push.set(0, 0, 0);
      setTag(r, o.label || o.name);
    });
    active = rivals.filter(r => r.on);
  }

  // Where a bot is (sideways offset from the valley centre, height) at distance s
  function lineAt(r, s) {
    const k = r.keys;
    let i = 0;
    while (i < k.length - 2 && s > k[i + 1][0]) i++;
    const a = k[i], b = k[i + 1], t = smoothStep((s - a[0]) / (b[0] - a[0]));
    return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  function position(r, t, centerX) {
    const i = Math.max(0, Math.min(r.path.length - 1, t / STEP)), a = Math.floor(i);
    const s = r.path[a] + ((r.path[a + 1] === undefined ? r.path[a] : r.path[a + 1]) - r.path[a]) * (i - a);
    const [dx, y] = lineAt(r, s);
    return new THREE.Vector3(centerX(s) + dx, y, -s);
  }

  const Q = new THREE.Quaternion();
  // Online jet: blend between the two messages around the time being drawn
  function updateRemote(r, t, groundY, player, particles) {
    const b = r.buffer, at = t - DELAY;
    r.mesh.visible = !r.left && !r.down;
    if (!b.length) {
      r.mesh.position.set(r.grid[0], groundY, -r.grid[1]);
      r.mesh.quaternion.identity();
    } else {
      while (b.length > 2 && b[1].c <= at) b.shift();
      const a = b[0], n = b[1] || b[0];
      const span = n.c - a.c;
      // A little guessing ahead if messages are late, but never far
      const k = span > 0.001 ? Math.max(0, Math.min(1 + 0.4 / span, (at - a.c) / span)) : 1;
      r.mesh.position.set(...a.p).lerp(new THREE.Vector3(...n.p), k);
      r.mesh.quaternion.set(...a.q).slerp(Q.set(...n.q), Math.min(1, k));
    }
    r.s = -r.mesh.position.z;
    const last = b[b.length - 1], low = r.mesh.position.y < groundY + 14, moving = last && last.v > 2;
    r.mesh.children.forEach(c => { if (c.userData.gear) c.visible = last ? last.g : true; });
    r.flames.forEach(f => f.scale.set(1, 1, moving ? 3 + Math.random() : 0.4));
    if (moving && !low && r.mesh.visible && particles && r.mesh.position.distanceTo(player) < 500) trail(r, particles);
  }
  function trail(r, particles) {
    const tail = new THREE.Vector3(0, 0, 11).applyQuaternion(r.mesh.quaternion).add(r.mesh.position);
    const c = new THREE.Color(r.color);
    particles.soft.emit({ x: tail.x, y: tail.y, z: tail.z, life: 0.8, size: 1.4, end: 4,
      alpha: 0.22, color: [0.5 + c.r * 0.5, 0.5 + c.g * 0.5, 0.5 + c.b * 0.5] });
  }

  return {
    get list() { return active; },
    position,
    setRoster,
    gridPlace: i => GRID[i],
    byId: id => active.find(r => r.id === id),
    // Plan each flight in advance. "gates" are safe points past the obstacles
    prepare(land, groundY, gates) {
      active.forEach((r, n) => {
        if (r.id !== null) return;                                // flown by a person
        const stop = land + 1150 - n * 90;                        // separate parking spots
        let s = r.grid[1], v = 0;
        r.path = [s];
        while (s < stop - 0.5 && r.path.length < 8000) {
          const braking = v * v / (2 * 4.5) >= stop - s;
          v = braking ? Math.max(6, v - 4.5 * STEP) : Math.min(r.cruise, v + 9 * STEP);
          s += v * STEP;
          r.path.push(s);
        }
        r.finish = (r.path.length - 1) * STEP;
        const lane = r.grid[0];
        r.keys = [[-1000, lane, groundY], [220, lane, groundY]];
        gates.forEach(g => {
          const x = g.dx + r.dx, y = g.y + r.dy;
          r.keys.push([g.from, x, y], [g.to, x, y]);
        });
        r.keys.push([land - 1100, r.dx * 1.5, 90 + r.dy], [land + 120, r.dx * 0.8, groundY],
          [land + 5000, r.dx * 0.8, groundY]);
      });
    },
    distance(r, t) {
      if (r.id !== null) return r.s;
      return r.path[Math.min(r.path.length - 1, Math.max(0, Math.floor(t / STEP)))];
    },
    update(t, dt, centerX, groundY, player, particles) {
      active.forEach(r => {
        if (r.id !== null) { updateRemote(r, t, groundY, player, particles); return; }
        const now = position(r, t, centerX), next = position(r, t + 0.5, centerX);
        const later = position(r, t + 1, centerX);
        r.s = -now.z;

        // Move aside if too close to the player
        const away = now.clone().add(r.push).sub(player);
        const dist = away.length();
        if (dist < 17) {
          away.y = Math.max(0, away.y);
          if (away.lengthSq() < 0.1) away.set(r.grid[0] < 0 ? -1 : 1, 0, 0);
          r.push.addScaledVector(away.normalize(), (17 - dist) * Math.min(1, dt * 6));
        }
        r.push.multiplyScalar(Math.exp(-dt * 0.5));

        r.mesh.position.copy(now).add(r.push);
        r.mesh.position.y = Math.max(groundY, r.mesh.position.y);
        const moving = next.distanceTo(now) > 1;
        if (moving) {
          r.mesh.lookAt(r.mesh.position.clone().add(now).sub(next));   // +Z looks back, so the nose looks forward
          // Bank into turns
          const turn = Math.atan2(later.x - next.x, next.z - later.z) - Math.atan2(next.x - now.x, now.z - next.z);
          if (now.y > groundY + 8) r.mesh.rotateZ(-Math.max(-1, Math.min(1, turn * 7)));
        } else r.mesh.quaternion.identity();
        r.mesh.visible = true;

        const low = now.y < groundY + 14;                  // wheels out only near the ground
        r.mesh.children.forEach(c => { if (c.userData.gear) c.visible = low; });
        r.flames.forEach(f => f.scale.set(1, 1, moving ? 3 + Math.random() : 0.4));

        if (moving && particles && r.mesh.position.distanceTo(player) < 500) trail(r, particles);
      });
    },
    hide() { rivals.forEach(r => { r.mesh.visible = false; r.on = false; r.push.set(0, 0, 0); }); active = []; }
  };
}
