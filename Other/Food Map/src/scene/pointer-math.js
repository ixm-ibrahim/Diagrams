/* Pointer / screen math shared by scene interaction modules.
 *
 * picking.js and axis-drag.js both convert PointerEvent client coords
 * into Normalized Device Coordinates, and both project a world-space
 * point onto client pixel coordinates for DOM-overlay positioning.
 * Both operations are extracted here so the two callers stay aligned.
 */

import * as THREE from 'three';

/* Write the event's clientX/clientY → NDC into `outVec2` (a
 * THREE.Vector2). Returns the same vector for chaining. If `outVec2`
 * is omitted, allocates and returns a fresh one. */
export function pointerNDC(event, domElement, outVec2) {
  const rect = domElement.getBoundingClientRect();
  const out = outVec2 || new THREE.Vector2();
  out.x =  ((event.clientX - rect.left) / rect.width)  * 2 - 1;
  out.y = -((event.clientY - rect.top)  / rect.height) * 2 + 1;
  return out;
}

/* Project a world-space THREE.Vector3 to client-space pixel coords
 * (matching MouseEvent.clientX/clientY). Returns `{ x, y }`. The world
 * vector is not mutated. */
export function worldToClient(worldPos, camera, domElement) {
  const v = worldPos.clone().project(camera);
  const rect = domElement.getBoundingClientRect();
  return {
    x: rect.left + (v.x + 1) / 2 * rect.width,
    y: rect.top  + (1 - (v.y + 1) / 2) * rect.height,
  };
}

/* Same projection as worldToClient, for callers that project a whole
 * dataset in one go: the view-projection matrix and the canvas rectangle
 * are worked out once instead of once per point. Returns
 * `project(x, y, z, out)`, which writes client pixels into `out.x` /
 * `out.y` and returns false for a point the camera cannot show (behind it,
 * or outside the near/far planes), leaving `out` untouched.
 *
 * Like Raycaster.setFromCamera it reads the camera's matrices as they
 * stand; a caller that may run between a camera move and the next frame
 * calls camera.updateMatrixWorld() first. */
export function clientProjector(camera, domElement) {
  const rect = domElement.getBoundingClientRect();
  const m = new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .elements;
  return function project(x, y, z, out) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (!(w > 0)) return false;
    const depth = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    if (!(depth >= -1 && depth <= 1)) return false;
    const ndcX = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ndcY = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    out.x = rect.left + (ndcX + 1) / 2 * rect.width;
    out.y = rect.top  + (1 - (ndcY + 1) / 2) * rect.height;
    return true;
  };
}
