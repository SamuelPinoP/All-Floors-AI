import * as THREE from "three";

/** What the land around the water looks like upside down, drawn from below a flat plane. */
export class Mirror {
  readonly target: THREE.WebGLRenderTarget;
  /** From world metres to a spot in the picture. */
  readonly matrix = new THREE.Matrix4();
  private eye = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane();
  private corner = new THREE.Vector4();

  /** `scale` is the size of the picture next to the screen. */
  constructor(private scale: number) {
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, level: number, hidden: THREE.Object3D[]) {
    const { eye, plane, corner } = this, size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const wide = Math.max(64, Math.round(size.x * this.scale)), high = Math.max(64, Math.round(size.y * this.scale));
    if (this.target.width !== wide || this.target.height !== high) this.target.setSize(wide, high);
    camera.updateMatrixWorld();
    // The camera, turned over the plane.
    const at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), way = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    eye.position.set(at.x, 2 * level - at.y, at.z);
    eye.up.set(-up.x, up.y, -up.z);
    eye.lookAt(at.x + way.x, 2 * level - at.y - way.y, at.z + way.z);
    eye.near = camera.near;
    eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Leave out everything under the water: the near side of the view is bent onto the plane (Lengyel's oblique clipping).
    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, level - 0.05, 0)).applyMatrix4(eye.matrixWorldInverse);
    const e = eye.projectionMatrix.elements, clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    const shown = hidden.filter((object) => object.visible), before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    for (const object of shown) object.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = shadows;
    for (const object of shown) object.visible = true;
  }

  dispose() { this.target.dispose(); }
}
