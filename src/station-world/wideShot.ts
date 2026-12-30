import {
  CubicBezierCurve3, Mesh, PerspectiveCamera, Quaternion, Vector3,
  type Object3D,
} from 'three';

export function createPullback(start: Vector3, startRotation: Quaternion) {
  const aim = new PerspectiveCamera();
  const paths = [
    {
      curve: new CubicBezierCurve3(start, new Vector3(18.3, 2.7, 15.5), new Vector3(19.3, 3.1, 21.2), new Vector3(19.6, 3.3, 24)),
      target: new Vector3(.5, .8, 2.8),
      fov: 40,
      aspect: 1.6,
    },
    {
      curve: new CubicBezierCurve3(start, new Vector3(18.8, 4.1, 14.9), new Vector3(21.2, 7.4, 18.4), new Vector3(22.2, 8.9, 20)),
      target: new Vector3(8, -4, 5.62),
      fov: 94,
      aspect: 390 / 844,
    },
  ].map((path) => {
    aim.position.copy(path.curve.v3);
    aim.lookAt(path.target);
    return { ...path, rotation: aim.quaternion.clone() };
  });

  return (camera: PerspectiveCamera, travel: number, portrait: boolean) => {
    const path = paths[portrait ? 1 : 0];
    path.curve.getPoint(travel, camera.position);
    camera.quaternion.slerpQuaternions(startRotation, path.rotation, travel);
    const halfHeight = Math.tan(path.fov * Math.PI / 360);
    const aspectScale = path.aspect / camera.aspect;
    const endFov = 2 * Math.atan(halfHeight * Math.max(portrait ? .83 : 1, aspectScale)) * 180 / Math.PI;
    const startFov = portrait ? 60 : 47;
    camera.fov = startFov + (endFov - startFov) * travel;
  };
}

export function stationPixelRatio(width: number, height: number, compact: boolean, settled: boolean, rasterLimited: boolean) {
  const zoom = Math.max(1, window.visualViewport?.scale ?? 1);
  const zoomed = zoom > 1.01;
  const desired = devicePixelRatio * zoom;
  const ceiling = compact
    ? settled ? (zoomed ? 2.55 : 2.15) : rasterLimited ? 1.4 : 1.7
    : settled ? 1.45 : rasterLimited ? 1 : 1.2;
  const budget = compact
    ? settled ? (zoomed ? 2_080_000 : 1_620_000) : 950_000
    : settled ? 2_700_000 : 1_500_000;
  return Math.min(desired, ceiling, Math.sqrt(budget / (width * height)));
}

// GLB UV islands can split normals at otherwise coincident vertices. Average
// those normals on curved panels and wheel barrels while retaining hard creases.
export function smoothCarNormals(model: Object3D) {
  model.traverse((object) => {
    if (!(object instanceof Mesh) || !/^Sourced_car_(Body|Wheel_)/.test(object.name)) return;
    const geometry = object.geometry;
    const position = geometry.getAttribute('position');
    const source = geometry.getAttribute('normal');
    if (!position || !source) return;
    const groups = new Map<string, number[]>();
    const original = new Float32Array(source.count * 3);
    for (let i = 0; i < position.count; i++) {
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map((coord) => Math.round(coord * 20)).join(',');
      const group = groups.get(key);
      if (group) group.push(i);
      else groups.set(key, [i]);
      original.set([source.getX(i), source.getY(i), source.getZ(i)], i * 3);
    }
    const detail = original.slice();
    const normal = new Vector3();
    const neighbor = new Vector3();
    const sum = new Vector3();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      for (const i of group) {
        normal.fromBufferAttribute(source, i);
        sum.copy(normal);
        for (const j of group) {
          if (j === i) continue;
          neighbor.fromBufferAttribute(source, j);
          if (normal.dot(neighbor) > .84) sum.add(neighbor);
        }
        sum.normalize();
        sum.toArray(detail, i * 3);
      }
    }
    for (let i = 0; i < source.count; i++) {
      const offset = i * 3;
      source.setXYZ(i, detail[offset], detail[offset + 1], detail[offset + 2]);
    }
    source.needsUpdate = true;
  });
}
