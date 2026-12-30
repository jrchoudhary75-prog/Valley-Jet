/* =========================================================
   POST PROCESSING
   1) Motion blur (from depth + previous camera position)
   2) Colour grading (shadow -> highlight colour gradient)
   3) Edge smoothing and vignette
   ========================================================= */
'use strict';

function createPost(renderer, scene, camera) {
  const GRADES = [
    // shadows and highlights are tints; the gradient runs between them by brightness
    { name: 'CINEMATIC (teal-orange)', shadow: [0.82, 1.02, 1.16], high: [1.12, 1.01, 0.86], sat: 1.10, con: 1.10 },
    { name: 'VIVID',                   shadow: [0.98, 0.98, 1.06], high: [1.04, 1.03, 0.98], sat: 1.35, con: 1.12 },
    { name: 'GOLDEN (warm)',           shadow: [1.06, 0.95, 0.90], high: [1.14, 1.03, 0.82], sat: 1.08, con: 1.06 },
    { name: 'NATURAL',                 shadow: [1, 1, 1],          high: [1, 1, 1],          sat: 1.00, con: 1.00 }
  ];

  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const target = new THREE.WebGLRenderTarget(size.x, size.y);
  target.texture.encoding = THREE.sRGBEncoding;        // same colours as drawing to screen
  target.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);

  const uniforms = {
    colorTex: { value: target.texture }, depthTex: { value: target.depthTexture },
    texel: { value: new THREE.Vector2() },
    invViewProj: { value: new THREE.Matrix4() }, prevViewProj: { value: new THREE.Matrix4() },
    jetPos: { value: new THREE.Vector3() }, blur: { value: 0 },
    bots: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1e5, 0)) },
    shadowTint: { value: new THREE.Vector3() }, highTint: { value: new THREE.Vector3() },
    saturation: { value: 1 }, contrast: { value: 1 }
  };

  const material = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      uniform sampler2D colorTex, depthTex;
      uniform vec2 texel;
      uniform mat4 invViewProj, prevViewProj;
      uniform vec3 jetPos, shadowTint, highTint;
      uniform float blur, saturation, contrast;
      uniform vec3 bots[4];
      varying vec2 vUv;

      vec3 worldAt(vec2 uv) {
        vec4 p = invViewProj * vec4(vec3(uv, texture2D(depthTex, uv).x) * 2.0 - 1.0, 1.0);
        return p.xyz / p.w;
      }
      // 0 on the player's jet and bot jets (kept sharp), 1 on the scenery
      float scenery(vec3 p) {
        float d = distance(p, jetPos);
        for (int i = 0; i < 4; i++) d = min(d, distance(p, bots[i]));
        return smoothstep(11.0, 16.0, d);
      }
      float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

      // Light-weight anti-aliasing: average along high contrast edges
      vec3 smoothEdges(vec2 uv) {
        vec3 m = texture2D(colorTex, uv).rgb;
        vec3 n = texture2D(colorTex, uv + vec2(0.0, texel.y)).rgb, s = texture2D(colorTex, uv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(colorTex, uv + vec2(texel.x, 0.0)).rgb, w = texture2D(colorTex, uv - vec2(texel.x, 0.0)).rgb;
        float lm = luma(m), ln = luma(n), ls = luma(s), le = luma(e), lw = luma(w);
        float range = max(lm, max(max(ln, ls), max(le, lw))) - min(lm, min(min(ln, ls), min(le, lw)));
        return mix(m, (n + s + e + w) * 0.25, smoothstep(0.08, 0.35, range) * 0.6);
      }

      void main() {
        vec3 col = smoothEdges(vUv);
        vec3 world = worldAt(vUv);

        // ---- Motion blur: where was this point on screen last frame? ----
        float free = scenery(world);
        if (blur > 0.001 && free > 0.0) {
          vec4 prev = prevViewProj * vec4(world, 1.0);
          if (prev.w > 0.0) {
            vec2 vel = (vUv - (prev.xy / prev.w * 0.5 + 0.5)) * blur * free;
            float len = length(vel);
            if (len > 0.045) vel *= 0.045 / len;
            float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
            vec3 sum = col;
            float total = 1.0;
            for (int i = 0; i < 10; i++) {
              vec2 uv = clamp(vUv + vel * ((float(i) + 0.5 + jitter) / 10.0 - 0.5), 0.0, 1.0);
              // never smear the jet into the background
              float k = scenery(worldAt(uv));
              sum += texture2D(colorTex, uv).rgb * k;
              total += k;
            }
            col = sum / total;
          }
        }

        // ---- Colour grading ----
        float l = luma(col);
        col *= mix(shadowTint, highTint, smoothstep(0.1, 0.85, l));
        col = mix(vec3(luma(col)), col, saturation);
        // S-curve contrast that keeps pure black and white
        vec3 curve = col * col * (3.0 - 2.0 * col);
        col = mix(col, curve, (contrast - 1.0) * 2.5);
        // Vignette
        vec2 c = vUv - 0.5;
        col *= 1.0 - smoothstep(0.25, 0.75, dot(c, c) * 1.6) * 0.35;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }`
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewProj = new THREE.Matrix4(), lastPos = new THREE.Vector3();
  let grade = 0, blurOn = true, first = true;

  function setGrade(i) {
    grade = i % GRADES.length;
    const g = GRADES[grade];
    uniforms.shadowTint.value.set(...g.shadow);
    uniforms.highTint.value.set(...g.high);
    uniforms.saturation.value = g.sat;
    uniforms.contrast.value = g.con;
    return g.name;
  }
  setGrade(0);

  return {
    nextGrade: () => setGrade(grade + 1),
    setGrade,
    grades: () => GRADES.map(g => g.name),
    get grade() { return grade; },
    get blur() { return blurOn; },
    set blur(v) { blurOn = v; },
    toggleBlur() { blurOn = !blurOn; return 'MOTION BLUR: ' + (blurOn ? 'ON' : 'OFF'); },
    render(dt, jetPos, moving, others = []) {
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) target.setSize(size.x, size.y);
      uniforms.texel.value.set(1 / size.x, 1 / size.y);

      renderer.setRenderTarget(target);
      renderer.render(scene, camera);

      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      uniforms.invViewProj.value.copy(viewProj).invert();
      uniforms.jetPos.value.copy(jetPos);
      uniforms.bots.value.forEach((v, i) => (others[i] ? v.copy(others[i]) : v.set(0, -1e5, 0)));
      // Same blur length at any frame rate (like a 1/60 s camera shutter).
      // No blur after a sudden camera jump (restart, camera change).
      const jumped = first || lastPos.distanceTo(camera.position) > 40;
      uniforms.blur.value = blurOn && moving && !jumped && dt > 0 ? Math.min(1.5, 1 / (60 * dt)) : 0;

      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);

      uniforms.prevViewProj.value.copy(viewProj);
      lastPos.copy(camera.position);
      first = false;
    }
  };
}
