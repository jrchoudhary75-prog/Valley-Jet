/* =========================================================
   ATMOSPHERIC SCATTERING  (Rayleigh + Mie, single scattering)
   1) Sky dome   2) Aerial perspective (haze) on every object
   Must be loaded BEFORE any material is compiled
   ========================================================= */
'use strict';

const ATMOSPHERE_GLSL = `
  const vec3 BETA_R = vec3(5.8e-6, 13.5e-6, 33.1e-6);   // air molecules
  const float BETA_M = 12.0e-6;                         // dust and moisture

  // Relative length of the light path through the air (Kasten-Young)
  float airMass(float cosZ) {
    float c = clamp(cosZ, 0.0, 1.0);
    float deg = degrees(acos(c));
    return 1.0 / (c + 0.15 * pow(93.885 - deg, -1.253));
  }

  vec3 atmosphere(vec3 dir, vec3 sunDir) {
    float mu = dot(dir, sunDir);
    vec3 tauR = BETA_R * 8400.0;
    float tauM = BETA_M * 1200.0;
    float phaseR = 0.05968 * (1.0 + mu * mu);
    float g = 0.76;
    float phaseM = 0.07958 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
    vec3 sunLight = exp(-(tauR + tauM) * airMass(sunDir.y) * 0.8);
    vec3 viewExt = exp(-(tauR + tauM) * airMass(dir.y));
    vec3 scatter = (tauR * phaseR + tauM * phaseM) / (tauR + tauM);
    return 22.0 * sunLight * scatter * (1.0 - viewExt);
  }

  // ACES tone mapping + sRGB, so that sky and haze match exactly
  vec3 toDisplay(vec3 x) {
    x *= 0.9;
    x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    return pow(x, vec3(1.0 / 2.2));
  }
`;

// Replace Three.js fog with aerial perspective.
// scene.fog.color is used to carry the SUN DIRECTION into every shader.
THREE.ShaderChunk.fog_pars_vertex = `
  #ifdef USE_FOG
    varying vec3 vAirPos;
  #endif`;
THREE.ShaderChunk.fog_vertex = `
  #ifdef USE_FOG
    vec4 airPos = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      airPos = instanceMatrix * airPos;
    #endif
    vAirPos = (modelMatrix * airPos).xyz;
  #endif`;
THREE.ShaderChunk.fog_pars_fragment = `
  #ifdef USE_FOG
    uniform vec3 fogColor;   // = sun direction
    uniform float fogNear;
    uniform float fogFar;
    varying vec3 vAirPos;
    ${ATMOSPHERE_GLSL}
  #endif`;
THREE.ShaderChunk.fog_fragment = `
  #ifdef USE_FOG
    vec3 ray = vAirPos - cameraPosition;
    float dist = length(ray);
    vec3 dir = ray / max(dist, 0.001);
    // Haze is thicker near the valley floor
    float heightAvg = max(0.5 * (vAirPos.y + cameraPosition.y), 0.0);
    float amount = dist * (0.35 + 0.65 * exp(-heightAvg / 260.0));
    vec3 trans = exp(-amount * vec3(0.00012, 0.00020, 0.00036));
    trans *= 1.0 - smoothstep(2600.0, 3500.0, dist);     // hide the far edge of the world
    vec3 haze = atmosphere(normalize(vec3(dir.x, max(dir.y, 0.015), dir.z)), fogColor);
    gl_FragColor.rgb = mix(toDisplay(haze), gl_FragColor.rgb, trans);
  #endif`;

function createSky(sunDir) {
  const material = new THREE.ShaderMaterial({
    uniforms: Object.assign({ sunDir: { value: sunDir }, linearOutput: { value: 0 },
      cloudSteps: { value: 44 } }, CLOUDS.uniforms),
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `
      varying vec3 vDir;
      varying vec3 vWorld;
      void main() {
        vDir = position;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 sunDir;
      uniform float linearOutput;
      uniform int cloudSteps;
      varying vec3 vDir;
      varying vec3 vWorld;
      ${ATMOSPHERE_GLSL}
      ${CLOUDS.GLSL}
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = atmosphere(normalize(vec3(d.x, max(d.y, 0.015), d.z)), sunDir);
        vec3 sunTint = exp(-(BETA_R * 8400.0 + BETA_M * 1200.0) * airMass(sunDir.y));
        // Sun disc (left out of the reflection map to avoid sparkles)
        col += sunTint * smoothstep(0.99985, 0.99993, dot(d, sunDir)) * 30.0 * (1.0 - linearOutput);
        // The reflection sky has no camera, so it looks from 100 m height
        vec3 ro = linearOutput > 0.5 ? vec3(0.0, 100.0, 0.0) : cameraPosition;
        vec4 cl = marchClouds(ro, d, sunDir, sunTint, cloudSteps);
        col = col * cl.a + cl.rgb;
        // Below the horizon: ground bounce light for reflections
        col = mix(col, vec3(0.09, 0.10, 0.06), smoothstep(0.0, -0.15, d.y));
        // The reflection map needs Three.js's own HDR encoding
        if (linearOutput > 0.5) gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
        else gl_FragColor = vec4(toDisplay(col), 1.0);
      }`
  });
  return new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
}
