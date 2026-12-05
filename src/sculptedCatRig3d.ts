import * as THREE from 'three';
import { TaperTube3D, clamp, mix } from './keyboard3d';
import type { HandoffTail3D } from './pawHandoff3d';

export const Z_SCALE = 0.82;
export const BODY_H = 1.98;
export const HEAD_CY = 1.56;

export const LONGHAIR_TAIL_REST = [
  new THREE.Vector3(0.46, 0.28, -0.25),
  new THREE.Vector3(0.87, 0.23, -0.34),
  new THREE.Vector3(1.14, 0.33, -0.47),
  new THREE.Vector3(1.26, 0.52, -0.55),
  new THREE.Vector3(1.15, 0.71, -0.54),
  new THREE.Vector3(0.88, 0.75, -0.48),
];

export const SHORTHAIR_TAIL_REST = [
  // Reconstructed from corresponding centerline points in both approved views.
  new THREE.Vector3(0.55, 0.100, -0.280),
  new THREE.Vector3(0.925, 0.159, -0.135),
  new THREE.Vector3(1.113, 0.352, -0.165),
  new THREE.Vector3(1.083, 0.614, -0.184),
  new THREE.Vector3(0.990, 0.788, -0.162),
  new THREE.Vector3(0.898, 0.881, -0.114),
];

export interface SimpleLimb3D extends HandoffTail3D {
  setVisible(visible: boolean): void;
}

const CAP_GEO = new THREE.SphereGeometry(1, 10, 8);

export function createCleanLimb(
  parent: THREE.Object3D,
  opts: {
    segments: number;
    radial: number;
    fill: THREE.Material;
    order?: number;
    capStart?: boolean;
    capEnd?: boolean;
    capEndFill?: THREE.Material;
    surfaceNormals?: boolean;
  },
): SimpleLimb3D {
  const order = opts.order ?? 0;
  const fill = new TaperTube3D(opts.segments, opts.radial, opts.fill, order);
  parent.add(fill.mesh);

  const caps: THREE.Mesh[] = [];
  const capTs: number[] = [];
  if (opts.capStart !== false) capTs.push(0);
  if (opts.capEnd !== false) capTs.push(1);
  for (let i = 0; i < capTs.length; i++) {
    const geometry = opts.surfaceNormals ? new THREE.SphereGeometry(1, 24, 16) : CAP_GEO;
    const material = capTs[i] === 1 ? opts.capEndFill ?? opts.fill : opts.fill;
    const cap = new THREE.Mesh(geometry, material);
    cap.renderOrder = order;
    parent.add(cap);
    caps.push(cap);
  }
  const tmp = new THREE.Vector3();

  return {
    objects: [fill.mesh, ...caps],
    setVisible(visible) {
      fill.mesh.visible = visible;
      for (const cap of caps) cap.visible = visible;
    },
    update(point, radius) {
      fill.update(point, radius);
      if (opts.surfaceNormals) fill.mesh.geometry.computeVertexNormals();
      capTs.forEach((t, idx) => {
        point(t, tmp);
        const r = Math.max(0.002, radius(t));
        caps[idx].position.copy(tmp);
        caps[idx].scale.setScalar(r);
      });
    },
  };
}

export function createCatBodyProfile(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(
    [
      [0.0, 0.0],
      [0.46, 0.006],
      [0.60, 0.06],
      [0.74, 0.19],
      [0.80, 0.43], // widest soft thighs!
      [0.76, 0.67], // plump belly
      [0.68, 0.91], // mid chest
      [0.60, 1.12], // upper chest
      [0.57, 1.32], // gentle plush neck (NO skinny KeyCat neck!)
      [0.65, 1.50], // chubby cheeks widest
      [0.61, 1.69], // eye line
      [0.52, 1.87], // forehead
      [0.34, 1.948], // crown shoulder
      [0.0, BODY_H], // smooth rounded crown peak
    ].map(([r, y]) => new THREE.Vector3(r, y, 0)),
    false,
    'centripetal',
  );
}

export function sampleCatBodyRadius(pts: readonly THREE.Vector3[], y: number): number {
  const cy = clamp(y, 0, BODY_H);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if ((cy >= a.y && cy <= b.y) || (cy <= a.y && cy >= b.y)) {
      const span = b.y - a.y;
      const t = Math.abs(span) > 1e-6 ? clamp((cy - a.y) / span, 0, 1) : 0;
      return mix(a.x, b.x, t);
    }
  }
  return pts[pts.length - 1].x;
}

export function makePlushPawGeo(): THREE.SphereGeometry {
  const g = new THREE.SphereGeometry(1, 18, 12);
  const q = g.attributes.position;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i);
    const y = q.getY(i);
    const z = q.getZ(i);
    q.setXYZ(i, x * (1 + 0.10 * z), y < 0 ? y * 0.48 : y, z);
  }
  g.computeVertexNormals();
  return g;
}
export function createCatEarGeometry(): THREE.LatheGeometry {
  const earPts: Array<[number, number]> = [
    [0.23, -0.05],
    [0.21, 0.03],
    [0.18, 0.12],
    [0.135, 0.21],
    [0.082, 0.28],
    [0.036, 0.322],
    [0.012, 0.336],
    [0.0, 0.340],
  ];
  const earSplinePts = [
    new THREE.Vector2(0, -0.05),
    ...earPts.map(([r, y]) => new THREE.Vector2(r, y)),
  ];
  const earGeo = new THREE.LatheGeometry(new THREE.SplineCurve(earSplinePts).getSpacedPoints(20), 26);
  earGeo.setAttribute('rest', earGeo.attributes.position.clone());
  return earGeo;
}
