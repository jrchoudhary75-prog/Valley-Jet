/* =========================================================
   WAVE SHADER for the river
   - 6 sharp-crested waves (the vertex shader moves the surface,
     the fragment shader computes exact normals)
   - fine ripples, foam on crests and shores, jet wake
   ========================================================= */
'use strict';

const WATER_LEVEL = 3.5;             // height of the river surface (m)

const WATER = (() => {
  const uniforms = {
    waveTime: { value: 0 },
    rippleMap: { value: TEX.water.normalMap },
    wakePos: { value: new THREE.Vector2() },     // jet position (x, z)
    wakeDir: { value: new THREE.Vector2(0, -1) },
    wakePower: { value: 0 },                     // 0 = jet is high up
    reflectionMap: { value: null },              // filled by reflection.js
    reflectionMatrix: { value: new THREE.Matrix4() },
    reflectionPower: { value: 0 }
  };

  const COMMON = `
    uniform float waveTime, wakePower;
    uniform vec2 wakePos, wakeDir;
    varying vec3 vSea;
    varying float vDepth;

    // One wave: adds height and slope (derivative in x and z)
    void wave(vec2 p, vec2 dir, float len, float amp, float speed, inout float h, inout vec2 slope) {
      vec2 d = normalize(dir);
      float k = 6.2831853 / len;
      float a = dot(d, p) * k - waveTime * speed * k;
      float s = 0.5 + 0.5 * sin(a);
      h += amp * (2.0 * s * s - 0.75);
      slope += d * (amp * 2.0 * s * cos(a) * k);
    }
    // Waves move downstream (+z, towards the jet) with some cross waves
    void bigWaves(vec2 p, inout float h, inout vec2 sl) {
      wave(p, vec2( 0.2, 1.0), 37.0, 0.42, 7.0, h, sl);
      wave(p, vec2(-0.6, 0.8), 23.0, 0.25, 5.5, h, sl);
      wave(p, vec2( 0.9, 0.4), 17.0, 0.16, 4.6, h, sl);
    }
    void smallWaves(vec2 p, inout float h, inout vec2 sl) {
      wave(p, vec2(-0.3,  1.0), 9.0, 0.08, 3.6, h, sl);
      wave(p, vec2( 1.0, -0.2), 6.0, 0.05, 2.9, h, sl);
      wave(p, vec2(-0.8, -0.5), 4.0, 0.03, 2.3, h, sl);
    }
    // V shaped wake behind a low flying jet
    float wake(vec2 p) {
      if (wakePower <= 0.0) return 0.0;
      vec2 rel = p - wakePos;
      float back = -dot(rel, wakeDir);
      if (back < 0.0 || back > 320.0) return 0.0;
      float side = abs(dot(rel, vec2(-wakeDir.y, wakeDir.x)));
      float arm = exp(-pow((side - 4.0 - back * 0.22) / (2.0 + back * 0.02), 2.0));
      float churn = exp(-side * side / 30.0) * exp(-back / 70.0);
      return wakePower * (arm * exp(-back / 150.0) + churn) * smoothstep(0.0, 8.0, back);
    }
  `;

  const material = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.1, envMapIntensity: 0.8 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + COMMON + '\nattribute float depth;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float h = 0.0; vec2 sl = vec2(0.0);
        bigWaves(position.xz, h, sl);
        float calm = clamp(depth / 4.0, 0.0, 1.0);       // waves die out in shallow water
        transformed.y += h * calm + wake(position.xz) * 1.2;
        vSea = transformed;
        vDepth = depth;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + `
        uniform sampler2D rippleMap, reflectionMap;
        uniform mat4 reflectionMatrix;
        uniform float reflectionPower;
        float foamNoise(vec2 p) {
          return texture2D(rippleMap, p / 14.0).x * texture2D(rippleMap, p / 5.3 + vec2(0.0, -waveTime * 0.12)).y * 4.0;
        }`)
      .replace('#include <map_fragment>', `
        float h = 0.0; vec2 sl = vec2(0.0);
        bigWaves(vSea.xz, h, sl);
        smallWaves(vSea.xz, h, sl);
        float calm = clamp(vDepth / 4.0, 0.15, 1.0);
        float noise = foamNoise(vSea.xz);
        float crest = smoothstep(0.55, 1.05, h * calm + (noise - 1.0) * 0.5);
        float shore = (1.0 - smoothstep(0.0, 2.2, vDepth))
                    * smoothstep(0.35, 0.9, 0.5 + 0.5 * sin(vDepth * 5.0 - waveTime * 2.5) + (noise - 1.0));
        float trail = clamp(wake(vSea.xz) * (0.5 + noise), 0.0, 1.0);
        float foam = clamp(crest * 0.7 + shore * 0.8 + trail, 0.0, 1.0);
        // Deep water is dark blue-green, shallow water is turquoise (linear colours)
        vec3 water = mix(vec3(0.045, 0.21, 0.17), vec3(0.004, 0.040, 0.070), smoothstep(0.0, 5.5, vDepth));
        water += vec3(0.0, 0.05, 0.04) * clamp(h, 0.0, 1.0);          // light through the crests
        diffuseColor.rgb = mix(water, vec3(0.75, 0.82, 0.85), foam);`)
      .replace('#include <fog_fragment>', `
        // Mirror picture, bent by the waves; strongest when looking along the water
        vec4 rp = reflectionMatrix * vec4(vSea.x, ${WATER_LEVEL.toFixed(2)}, vSea.z, 1.0);
        if (rp.w > 0.0 && reflectionPower > 0.0) {
          vec2 ruv = clamp(rp.xy / rp.w + bend * vec2(0.045, 0.07), 0.001, 0.999);
          float facing = clamp(normalize(cameraPosition - vSea).y, 0.0, 1.0);
          float fresnel = 0.12 + 0.78 * pow(1.0 - facing, 3.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, texture2D(reflectionMap, ruv).rgb, fresnel * (1.0 - foam) * reflectionPower);
        }
        #include <fog_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.75, foam);')
      .replace('#include <normal_fragment_maps>', `
        vec2 ripA = texture2D(rippleMap, vSea.xz / 19.0 + vec2(0.02, -0.11) * waveTime).xy * 2.0 - 1.0;
        vec2 ripB = texture2D(rippleMap, vSea.xz / 7.0 + vec2(-0.09, -0.17) * waveTime).xy * 2.0 - 1.0;
        vec2 bend = sl * calm + (ripA + ripB) * 0.14;
        // extra slope from the wake
        float wx = wake(vSea.xz + vec2(0.7, 0.0)) - wake(vSea.xz - vec2(0.7, 0.0));
        float wz = wake(vSea.xz + vec2(0.0, 0.7)) - wake(vSea.xz - vec2(0.0, 0.7));
        bend += vec2(wx, wz) * 0.8;
        normal = normalize((viewMatrix * vec4(normalize(vec3(-bend.x, 1.0, -bend.y)), 0.0)).xyz);`);
  };

  // A finely divided strip that follows the river inside one terrain chunk
  function createChunk(k, length, centerX, meshHeight) {
    const HALF = 90, NX = 45, STEP = 4, NS = Math.round(length / STEP);
    const pos = [], depth = [], idx = [];
    for (let j = 0; j <= NS; j++) {
      const s = k * length + j * STEP, cx = centerX(s);
      for (let i = 0; i <= NX; i++) {
        const x = cx - HALF + i * (2 * HALF / NX);
        pos.push(x, WATER_LEVEL, -s);
        depth.push(WATER_LEVEL - meshHeight(x, s));
      }
    }
    for (let j = 0; j < NS; j++) for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.layers.set(1);                       // hidden from the mirror camera
    return mesh;
  }

  // Called every frame
  const forward = new THREE.Vector3();
  function update(time, plane, overWater, flying) {
    uniforms.waveTime.value = time;
    forward.set(0, 0, -1).applyQuaternion(plane.q);
    uniforms.wakeDir.value.set(forward.x, forward.z).normalize();
    uniforms.wakePos.value.set(plane.pos.x, plane.pos.z);
    uniforms.wakePower.value = flying && overWater ? Math.max(0, 1 - (plane.pos.y - WATER_LEVEL) / 40) : 0;
  }

  return { createChunk, update, uniforms };
})();
