import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FISH_KINDS, type FishKind } from './fishing';

type FishDetail = 'detailed' | 'school';

const profiles = {
  crucian: { body: [.24, .42, .91, .95, .65, .35], width: .24, height: .48, length: 1,
    belly: '#f2e6ca', flank: '#c9caa3', back: '#56776b', fin: '#ab8267', ray: '#f5c694', eye: '#ceb57a' },
  topmouth: { body: [.15, .32, .64, .77, .69, .29], width: .17, height: .34, length: 1.04,
    belly: '#fff3d0', flank: '#e9bb66', back: '#88603a', fin: '#c48156', ray: '#ffe1a4', eye: '#ffd797' },
  blueLoach: { body: [.31, .48, .57, .63, .64, .44], width: .19, height: .34, length: 1.13,
    belly: '#c8eee0', flank: '#70d3df', back: '#286888', fin: '#4d9eb5', ray: '#a2f4e7', eye: '#bae7bf' },
} satisfies Record<FishKind, { body: number[]; width: number; height: number; length: number; belly: string; flank: string; back: string; fin: string; ray: string; eye: string }>;

const sphere = new THREE.SphereGeometry(1, 12, 8);
const schoolSphere = new THREE.SphereGeometry(1, 8, 6);
const pupil = new THREE.MeshBasicMaterial({ color: '#182a2b' });
const glint = new THREE.MeshBasicMaterial({ color: '#fffbe8' });

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

function bodyGeometry(kind: FishKind, detail: FishDetail): THREE.BufferGeometry {
  const p = profiles[kind];
  const shape = new THREE.SplineCurve(p.body.map((height, i) => new THREE.Vector2(i / 5, height)));
  const rows = detail === 'school' ? 28 : 56;
  const sides = detail === 'school' ? 16 : 32;
  const points: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const belly = new THREE.Color(p.belly);
  const flank = new THREE.Color(p.flank);
  const back = new THREE.Color(p.back);
  const stripe = new THREE.Color(kind === 'blueLoach' ? '#285581' : '#815c41');
  const color = new THREE.Color();
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const surface = shape.getPoint(t).y * Math.min(1, t * 56 * .28 + .04, (1 - t) * 56 * .24 + .035);
    for (let j = 0; j < sides; j += 1) {
      const angle = j / sides * Math.PI * 2;
      const up = Math.cos(angle);
      const breadth = Math.sin(angle);
      points.push((t * 1.74 - .91) * p.length, p.height * up * surface - .046 * t,
        p.width * breadth * surface * (1 + .10 * t));
      color.copy(flank).lerp(up < 0 ? belly : back, Math.abs(up) ** 1.5);
      const pattern = Math.cos(t * 50 + 6 * up ** 2);
      if (kind === 'blueLoach' && t > .12 && t < .86) color.lerp(stripe, Math.max(0, pattern) ** 2 * .84 * (up + 1) / 2);
      if (kind === 'topmouth') color.lerp(stripe, Math.max(0, 1 - Math.abs(up - .12) * 8) * Math.sin(t * Math.PI) * .63);
      color.multiplyScalar(1 + .07 * Math.sin(i * 2.11 + j * 1.76));
      colors.push(color.r, color.g, color.b);
      if (i < rows) {
        const a = i * sides + j;
        const b = i * sides + (j + 1) % sides;
        indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function fin(coords: [number, number][], material: THREE.Material, ray: THREE.Material, detail: FishDetail): THREE.Group {
  const shape = new THREE.Shape(coords.map(([x, y]) => new THREE.Vector2(x, y)));
  const group = new THREE.Group();
  const school = detail === 'school';
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: .013, bevelEnabled: !school,
    bevelSize: .013, bevelThickness: .009, steps: 1, bevelSegments: school ? 0 : 2, curveSegments: 1 });
  const rays: THREE.BufferGeometry[] = [];
  for (const [x, y] of coords.slice(1, -1)) {
    const end = new THREE.Vector3(x * .82, y * .82, .025);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, .022), end.clone().multiplyScalar(.46), end);
    rays.push(new THREE.TubeGeometry(curve, school ? 2 : 4, .009, school ? 3 : 4));
  }
  group.add(new THREE.Mesh(geometry, material), new THREE.Mesh(mergeParts(rays), ray));
  return group;
}

export class FishModel3D {
  readonly root = new THREE.Group();
  private readonly tail: THREE.Group;
  private readonly pectorals: THREE.Group[] = [];

  constructor(kind: FishKind, detail: FishDetail = 'detailed') {
    const p = profiles[kind];
    const school = detail === 'school';
    const bodyLength = p.length;
    const finMaterial = new THREE.MeshStandardMaterial({ color: p.fin, roughness: .66 });
    const ray = new THREE.MeshStandardMaterial({ color: p.ray, roughness: .44 });
    this.root.add(new THREE.Mesh(bodyGeometry(kind, detail), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .48, metalness: .14 })));
    this.tail = fin([[0, 0], [-.52, .29], [-.47, .11], [-.32, .008], [-.49, -.19], [-.55, -.28], [-.08, -.05]], finMaterial, ray, detail);
    if (kind === 'blueLoach') this.tail.scale.set(.81, .8, 1);
    this.tail.position.set(-.81 * bodyLength, -.025, 0);
    const dorsal = fin([[0, 0], [-.12, .27], [-.28, .23], [-.49, .04], [-.52, 0]], finMaterial, ray, detail);
    dorsal.position.set(.25 * bodyLength, p.height * .66, 0);
    const anal = fin([[0, 0], [-.16, -.12], [-.33, -.03], [-.37, .012]], finMaterial, ray, detail);
    anal.position.set(-.08 * bodyLength, -p.height * .63, 0);
    this.root.add(this.tail, dorsal, anal);
    const iris = new THREE.MeshStandardMaterial({ color: p.eye, roughness: .36 });
    const eyeSphere = school ? schoolSphere : sphere;
    const irises: THREE.BufferGeometry[] = [];
    const pupils: THREE.BufferGeometry[] = [];
    const glints: THREE.BufferGeometry[] = [];
    const barbels: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const eyePosition = new THREE.Vector3(.59 * bodyLength, p.height * .25, side * p.width * .60);
      const blackPosition = eyePosition.clone().add(new THREE.Vector3(.017, 0, side * .038));
      const lightPosition = blackPosition.clone().add(new THREE.Vector3(.013, .018, side * .012));
      irises.push(eyeSphere.clone().scale(.087, .088, .046).translate(eyePosition.x, eyePosition.y, eyePosition.z));
      pupils.push(eyeSphere.clone().scale(.047, .051, .015).translate(blackPosition.x, blackPosition.y, blackPosition.z));
      glints.push(eyeSphere.clone().scale(.014, .014, .006).translate(lightPosition.x, lightPosition.y, lightPosition.z));
      const pectoral = fin([[0, 0], [-.14, -.17], [-.32, -.14], [-.35, -.071], [-.16, .015]], finMaterial, ray, detail);
      pectoral.position.set(.21 * bodyLength, -p.height * .32, side * p.width * .58);
      this.pectorals.push(pectoral);
      this.root.add(pectoral);
      if (kind === 'blueLoach') {
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(.68, -.12, side * .055),
          new THREE.Vector3(.87, -.26, side * .22), new THREE.Vector3(1.03, -.20, side * .28));
        barbels.push(new THREE.TubeGeometry(curve, school ? 4 : 8, .014, school ? 4 : 5));
      }
    }
    this.root.add(
      new THREE.Mesh(mergeParts(irises), iris),
      new THREE.Mesh(mergeParts(pupils), pupil),
      new THREE.Mesh(mergeParts(glints), glint),
    );
    if (barbels.length) this.root.add(new THREE.Mesh(mergeParts(barbels), ray));
  }

  pose(beat: number, energy = 0): void {
    this.tail.rotation.y = Math.sin(beat) * (.36 + energy * .42);
    this.tail.rotation.z = Math.cos(beat * .5) * .075;
    for (const [i, fin] of this.pectorals.entries()) {
      fin.rotation.y = (i === 0 ? -1 : 1) * (.42 + Math.sin(beat + .4) * .25);
    }
  }
}

interface FishPart { source: THREE.Mesh; instances: THREE.InstancedMesh }

/** Batch the articulated parts of each species so adding fish doesn't add draw calls. */
export class FishSchool3D {
  readonly root = new THREE.Group();
  private readonly models = new Map<FishKind, { model: FishModel3D; parts: FishPart[]; count: number; capacity: number }>();

  prepare(counts: Record<FishKind, number>): void {
    for (const kind of FISH_KINDS) {
      let batch = this.models.get(kind);
      if (!batch && counts[kind] === 0) continue;
      if (!batch) {
        batch = { model: new FishModel3D(kind, 'school'), parts: [], count: 0, capacity: 0 };
        this.models.set(kind, batch);
      }
      batch.count = 0;
      if (counts[kind] <= batch.capacity) continue;
      for (const { instances } of batch.parts) {
        this.root.remove(instances);
        instances.dispose();
      }
      batch.parts.length = 0;
      const capacity = Math.max(8, counts[kind], batch.capacity * 2);
      batch.capacity = capacity;
      const parts = batch.parts;
      batch.model.root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const instances = new THREE.InstancedMesh(object.geometry, object.material, capacity);
        instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        instances.frustumCulled = false;
        parts.push({ source: object, instances });
        this.root.add(instances);
      });
    }
  }

  write(kind: FishKind, x: number, y: number, z: number, pitch: number, yaw: number, roll: number,
    scale: number, beat: number, energy: number): void {
    const batch = this.models.get(kind)!;
    const { model } = batch;
    model.root.position.set(x, y, z);
    model.root.rotation.set(pitch, yaw, roll, 'ZYX');
    model.root.scale.setScalar(scale);
    model.pose(beat, energy);
    model.root.updateMatrixWorld(true);
    for (const { source, instances } of batch.parts) instances.setMatrixAt(batch.count, source.matrixWorld);
    batch.count += 1;
  }

  finish(): void {
    for (const { count, parts } of this.models.values()) {
      for (const { instances } of parts) {
        instances.count = count;
        instances.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const { model, parts } of this.models.values()) {
      for (const { instances } of parts) instances.dispose();
      disposeFishingMeshes(model.root);
    }
  }
}

export function disposeFishingMeshes(root: THREE.Object3D): void {
  const geometry = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
    geometry.add(object.geometry);
    for (const material of [object.material].flat()) materials.add(material);
  });
  for (const item of geometry) item.dispose();
  for (const item of materials) item.dispose();
}
