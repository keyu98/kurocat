import * as THREE from 'three';
import type { FishKind } from './fishing';
import { finShapes, fishProfiles, type FinProfile, type FishProfile, type Point2 } from './fishingFishProfiles';
import { marineModels } from './fishingMarine3d';
import { mergeFishingGeometry } from './fishingRender3d';

type FishDetail = 'detailed' | 'school';
const defaultDorsal: FinProfile = { shape: 'dorsal', at: [.25, .66] };
const defaultAnal: FinProfile = { shape: 'anal', at: [-.08, -.63] };

const sphere = new THREE.SphereGeometry(1, 12, 8);
const schoolSphere = new THREE.SphereGeometry(1, 8, 6);
const pupil = new THREE.MeshBasicMaterial({ color: '#182a2b' });
const glint = new THREE.MeshBasicMaterial({ color: '#fffbe8' });

function bodyGeometry(p: FishProfile, detail: FishDetail): THREE.BufferGeometry {
  const shape = new THREE.SplineCurve(p.body.map((height, i) => new THREE.Vector2(i / (p.body.length - 1), height)));
  const rows = detail === 'school' ? 28 : 56;
  const sides = detail === 'school' ? 16 : 32;
  const points: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const belly = new THREE.Color(p.belly);
  const flank = new THREE.Color(p.flank);
  const back = new THREE.Color(p.back);
  const markings = p.markings?.map(({ color, opacity }) => ({ color: new THREE.Color(color), opacity })) ?? [];
  const color = new THREE.Color();
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const surface = shape.getPoint(t).y * Math.min(1, t * 56 * .28 + .04, (1 - t) * 56 * .24 + .035);
    const center = p.centerline?.(t) ?? -.046 * t;
    for (let j = 0; j < sides; j += 1) {
      const angle = j / sides * Math.PI * 2;
      const up = Math.cos(angle);
      const breadth = Math.sin(angle);
      points.push((t * 1.74 - .91) * p.length, p.height * up * surface + center,
        p.width * breadth * surface * (1 + .10 * t));
      color.copy(flank).lerp(up < 0 ? belly : back, Math.abs(up) ** 1.5);
      for (const marking of markings) color.lerp(marking.color, Math.min(1, marking.opacity(t, up, breadth)));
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

function fin(coords: readonly Point2[], material: THREE.Material, ray: THREE.Material, detail: FishDetail): THREE.Group {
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
  group.add(new THREE.Mesh(geometry, material), new THREE.Mesh(mergeFishingGeometry(rays), ray));
  return group;
}

export class FishModel3D {
  readonly root = new THREE.Group();
  private readonly animate: (beat: number, energy: number) => void;

  constructor(kind: FishKind, detail: FishDetail = 'detailed') {
    const school = detail === 'school';
    if (kind === 'reefOctopus' || kind === 'redKingCrab') {
      this.animate = marineModels[kind](this.root, school);
      return;
    }
    const p = fishProfiles[kind];
    const bodyLength = p.length;
    const finMaterial = new THREE.MeshStandardMaterial({ color: p.fin, roughness: .66 });
    const ray = new THREE.MeshStandardMaterial({ color: p.ray, roughness: .44 });
    const makeFin = (shape: keyof typeof finShapes, scale: Point2 = [1, 1]) => {
      const part = fin(finShapes[shape], finMaterial, ray, detail);
      part.scale.set(...scale, 1);
      return part;
    };
    this.root.add(new THREE.Mesh(bodyGeometry(p, detail), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .48, metalness: .14 })));
    const tail = new THREE.Group();
    tail.position.set(-.81 * bodyLength, -.025, 0);
    const spread = p.tail?.spread ?? 0;
    for (const angle of spread ? [-spread, spread] : [0]) {
      const lobe = makeFin(p.tail?.shape ?? 'fork', p.tail?.scale);
      lobe.rotation.y = angle;
      lobe.rotation.x = angle * .42;
      tail.add(lobe);
    }
    this.root.add(tail);
    for (const { shape, at: [x, y], scale } of [...(p.dorsals ?? [defaultDorsal]), p.anal ?? defaultAnal]) {
      const part = makeFin(shape, scale);
      part.position.set(x * bodyLength, y * p.height, 0);
      this.root.add(part);
    }
    const iris = new THREE.MeshStandardMaterial({ color: p.eye, roughness: .36 });
    const eyeSphere = school ? schoolSphere : sphere;
    const irises: THREE.BufferGeometry[] = [];
    const pupils: THREE.BufferGeometry[] = [];
    const glints: THREE.BufferGeometry[] = [];
    const pectorals: THREE.Group[] = [];
    const { at: [eyeX, eyeY, eyeZ], scale: eyeScale } = p.eyes ?? { at: [.59, .25, .60], scale: 1 };
    for (const side of [-1, 1]) {
      const eyePosition = new THREE.Vector3(eyeX * bodyLength, p.height * eyeY, side * p.width * eyeZ);
      const blackPosition = eyePosition.clone().add(new THREE.Vector3(.017, 0, side * .038).multiplyScalar(eyeScale));
      const lightPosition = blackPosition.clone().add(new THREE.Vector3(.013, .018, side * .012).multiplyScalar(eyeScale));
      irises.push(eyeSphere.clone().scale(.087 * eyeScale, .088 * eyeScale, .046 * eyeScale)
        .translate(eyePosition.x, eyePosition.y, eyePosition.z));
      pupils.push(eyeSphere.clone().scale(.047 * eyeScale, .051 * eyeScale, .015 * eyeScale)
        .translate(blackPosition.x, blackPosition.y, blackPosition.z));
      glints.push(eyeSphere.clone().scale(.014 * eyeScale, .014 * eyeScale, .006 * eyeScale)
        .translate(lightPosition.x, lightPosition.y, lightPosition.z));
      const pectoral = makeFin(p.pectoral?.shape ?? 'pectoral', p.pectoral?.scale);
      pectoral.position.set(.21 * bodyLength, -p.height * .32, side * p.width * .58);
      pectorals.push(pectoral);
      this.root.add(pectoral);
    }
    this.root.add(
      new THREE.Mesh(mergeFishingGeometry(irises), iris),
      new THREE.Mesh(mergeFishingGeometry(pupils), pupil),
      new THREE.Mesh(mergeFishingGeometry(glints), glint),
    );
    if (p.filaments) {
      const tubes: THREE.BufferGeometry[] = [];
      for (const { start, control, end, radius, tip } of p.filaments) {
        const sides = start[2] || control[2] || end[2] ? [-1, 1] : [1];
        for (const side of sides) {
          const [a, b, c] = [start, control, end].map(([x, y, z]) => new THREE.Vector3(x, y, z * side));
          const curve = new THREE.QuadraticBezierCurve3(a, b, c);
          tubes.push(new THREE.TubeGeometry(curve, school ? 4 : 8, radius, school ? 4 : 5));
          if (tip) {
            const bulb = new THREE.Mesh(eyeSphere.clone(), new THREE.MeshBasicMaterial({ color: tip.color }));
            bulb.position.copy(c);
            bulb.scale.setScalar(tip.radius);
            this.root.add(bulb);
          }
        }
      }
      this.root.add(new THREE.Mesh(mergeFishingGeometry(tubes), ray));
    }
    this.animate = (beat, energy) => {
      tail.rotation.y = Math.sin(beat) * (.36 + energy * .42);
      tail.rotation.z = Math.cos(beat * .5) * .075;
      for (const [i, fin] of pectorals.entries()) {
        fin.rotation.y = (i === 0 ? -1 : 1) * (.42 + Math.sin(beat + .4) * .25);
      }
    };
  }

  pose(beat: number, energy = 0): void {
    this.animate(beat, energy);
  }
}

interface FishPart { source: THREE.Mesh; instances: THREE.InstancedMesh }

/** Batch the articulated parts of each species so adding fish doesn't add draw calls. */
export class FishSchool3D {
  readonly root = new THREE.Group();
  private readonly models = new Map<FishKind, { model: FishModel3D; parts: FishPart[]; count: number; capacity: number }>();

  prepare(counts: ReadonlyMap<FishKind, number>): void {
    for (const [kind, count] of counts) {
      let batch = this.models.get(kind);
      if (!batch && count === 0) continue;
      if (!batch) {
        batch = { model: new FishModel3D(kind, 'school'), parts: [], count: 0, capacity: 0 };
        this.models.set(kind, batch);
      }
      batch.count = 0;
      if (count <= batch.capacity) continue;
      for (const { instances } of batch.parts) {
        this.root.remove(instances);
        instances.dispose();
      }
      batch.parts.length = 0;
      const capacity = Math.max(8, count, batch.capacity * 2);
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
