/* =========================================================
   PARTICLE SYSTEM  (smoke, fire, sparks, spray, vapor, dust)
   One draw call for soft particles and one for glowing ones
   ========================================================= */
'use strict';

function createParticles(scene) {
  function pool(count, blending) {
    const pos = new Float32Array(count * 3), color = new Float32Array(count * 4), size = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(color, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 600 } }, transparent: true, depthWrite: false, blending,
      vertexShader: `
        attribute vec4 tint; attribute float size;
        uniform float scale;
        varying vec4 vTint;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(size * scale / max(-mv.z, 1.0), 300.0);
          vTint = tint;
          vTint.a *= smoothstep(3.0, 18.0, -mv.z);      // do not block the camera
        }`,
      fragmentShader: `
        varying vec4 vTint;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.1, length(c)) * (0.6 + 0.6 * n(gl_PointCoord * 5.0 + vTint.r * 7.0));
          gl_FragColor = vec4(vTint.rgb, vTint.a * a);
        }`
    });
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    points.renderOrder = 3;
    scene.add(points);
    const list = Array.from({ length: count }, () => ({ life: 0 }));
    let next = 0;
    return {
      material,
      emit(o) {
        const p = list[next];
        next = (next + 1) % count;
        Object.assign(p, { x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
          life: o.life, max: o.life, s0: o.size, s1: o.end === undefined ? o.size : o.end,
          c: o.color, a: o.alpha === undefined ? 1 : o.alpha, drag: o.drag || 0, grav: o.gravity || 0 });
      },
      update(dt) {
        list.forEach((p, i) => {
          if (p.life <= 0) { size[i] = 0; return; }
          p.life -= dt;
          const k = Math.exp(-p.drag * dt);
          p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          const t = Math.max(0, p.life / p.max);            // 1 = just born
          pos.set([p.x, p.y, p.z], i * 3);
          color.set([p.c[0], p.c[1], p.c[2], p.a * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 8 + 0.3)], i * 4);
          size[i] = p.s1 + (p.s0 - p.s1) * t;
        });
        geo.attributes.position.needsUpdate = geo.attributes.tint.needsUpdate = geo.attributes.size.needsUpdate = true;
      },
      clear() { list.forEach(p => { p.life = 0; }); this.update(0); }
    };
  }

  const soft = pool(1800, THREE.NormalBlending);
  const glow = pool(900, THREE.AdditiveBlending);
  const R = (a = 1) => (Math.random() - 0.5) * 2 * a;

  return {
    soft, glow, R,
    update(dt, viewHeight, fov) {
      const scale = viewHeight / (2 * Math.tan(fov * Math.PI / 360));
      soft.material.uniforms.scale.value = glow.material.uniforms.scale.value = scale;
      soft.update(dt); glow.update(dt);
    },
    clear() { soft.clear(); glow.clear(); },
    explosion(p) {
      for (let i = 0; i < 160; i++) glow.emit({ x: p.x, y: p.y, z: p.z, vx: R(35), vy: R(30) + 8, vz: R(35),
        life: 0.4 + Math.random(), size: 9, end: 2, drag: 1.8, color: [1, 0.35 + Math.random() * 0.45, 0.08] });
      for (let i = 0; i < 140; i++) { const g = 0.08 + Math.random() * 0.2;
        soft.emit({ x: p.x + R(4), y: p.y + R(3), z: p.z + R(4), vx: R(16), vy: 6 + R(10), vz: R(16),
          life: 2 + Math.random() * 3, size: 6, end: 30, drag: 1, gravity: -2, alpha: 0.75, color: [g, g, g] }); }
      for (let i = 0; i < 120; i++) glow.emit({ x: p.x, y: p.y, z: p.z, vx: R(80), vy: R(60) + 25, vz: R(80),
        life: 0.8 + Math.random() * 1.4, size: 1.2, end: 0.4, gravity: 35, color: [1, 0.8, 0.35] });
    },
    sparkle(p) {
      for (let i = 0; i < 70; i++) glow.emit({ x: p.x, y: p.y, z: p.z, vx: R(30), vy: R(30), vz: R(30) - 40,
        life: 0.5 + Math.random() * 0.6, size: 2.4, end: 0.3, drag: 2, color: [1, 0.82, 0.25] });
    }
  };
}
