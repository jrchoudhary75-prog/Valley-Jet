/* =========================================================
   PLANAR REFLECTION for the river
   The scene is rendered once more with a camera mirrored
   below the water, and the water shader samples that picture
   ========================================================= */
'use strict';

function createReflection(renderer, scene, camera, sky) {
  const size = new THREE.Vector2();
  const target = new THREE.WebGLRenderTarget(2, 2);
  target.texture.encoding = THREE.sRGBEncoding;        // same colours as on screen

  const mirror = new THREE.PerspectiveCamera();          // layer 0 only: water is not drawn
  const matrix = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(), skyPos = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  WATER.uniforms.reflectionMap.value = target.texture;
  WATER.uniforms.reflectionMatrix.value = matrix;

  return {
    enabled: true,
    render() {
      WATER.uniforms.reflectionPower.value = this.enabled ? 1 : 0;
      if (!this.enabled) return;
      renderer.getDrawingBufferSize(size);
      const w = Math.ceil(size.x / 2), h = Math.ceil(size.y / 2);      // half size is enough
      if (w !== target.width || h !== target.height) target.setSize(w, h);

      // Mirror the camera in the water surface
      camera.updateMatrixWorld();
      eye.setFromMatrixPosition(camera.matrixWorld);
      camera.getWorldDirection(look).add(eye);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(UP);
      mirror.position.set(eye.x, 2 * WATER_LEVEL - eye.y, eye.z);
      mirror.up.copy(up);
      mirror.lookAt(look.x, 2 * WATER_LEVEL - look.y, look.z);
      mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);

      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

      // Cut away everything under the water (oblique near plane)
      plane.set(UP, -WATER_LEVEL + 0.3).applyMatrix4(mirror.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = mirror.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;

      // Cheaper clouds and no new shadow map for the mirror picture
      const steps = sky.material.uniforms.cloudSteps, oldSteps = steps.value;
      steps.value = Math.min(oldSteps, 12);
      skyPos.copy(sky.position);
      sky.position.copy(mirror.position);
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, mirror);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
      sky.position.copy(skyPos);
      steps.value = oldSteps;
    }
  };
}
