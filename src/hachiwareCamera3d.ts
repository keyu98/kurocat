import * as THREE from 'three';
import { HACHIWARE } from './catSkins';
import { makeRoundedSlabGeo, mix } from './keyboard3d';

const ink = HACHIWARE.outlineColor ?? '#412521';
const ivory = '#fff8ed';
const strapSegments = 40;
const strapCrossSection = [
  [-.043, .009], [-.032, .009], [.032, .009], [.043, .009],
  [.043, -.009], [.032, -.009], [-.032, -.009], [-.043, -.009],
] as const;

function makeStrapGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const corners = strapCrossSection.length;
  geometry.setAttribute('position', new THREE.BufferAttribute(
    new Float32Array((strapSegments + 1) * corners * 3), 3,
  ).setUsage(THREE.DynamicDrawUsage));
  const indices: number[] = [];
  // The middle of each broad face is blue, with an ink edge around it.
  for (const [material, faces] of [[1, 5], [0, 2, 3, 4, 6, 7]].entries()) {
    const start = indices.length;
    for (const face of faces) {
      const nextFace = (face + 1) % corners;
      for (let segment = 0; segment < strapSegments; segment++) {
        const a = segment * corners;
        const b = a + corners;
        indices.push(a + face, a + nextFace, b + face, a + nextFace, b + nextFace, b + face);
      }
    }
    geometry.addGroup(start, indices.length - start, material);
  }
  geometry.setIndex(indices);
  return geometry;
}

export class HachiwareCamera3D {
  readonly root = new THREE.Group();
  private readonly camera = new THREE.Group();
  private readonly shutter: THREE.Mesh;
  private readonly flash = new THREE.Group();
  private readonly strap = new THREE.Mesh(makeStrapGeometry(), [
    new THREE.MeshBasicMaterial({ color: HACHIWARE.earOuterColor ?? '#7ba6c4', side: THREE.DoubleSide }),
    new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide }),
  ]);
  // Wrap around the torso in model space. Only the ends follow the moving camera.
  private readonly strapPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(),
    new THREE.Vector3(-.64, .92, .64),
    new THREE.Vector3(-.80, .83, .37),
    new THREE.Vector3(-.86, .78, .04),
    new THREE.Vector3(-.67, .76, -.44),
    new THREE.Vector3(0, .76, -.61),
    new THREE.Vector3(.67, .76, -.44),
    new THREE.Vector3(.86, .78, .04),
    new THREE.Vector3(.80, .83, .37),
    new THREE.Vector3(.64, .92, .64),
    new THREE.Vector3(),
  ]);
  private readonly strapUp = new THREE.Vector3(0, 1, 0);
  private readonly strapPrevious = new THREE.Vector3();
  private readonly strapCenter = new THREE.Vector3();
  private readonly strapNext = new THREE.Vector3();
  private readonly strapTangent = new THREE.Vector3();
  private readonly strapNormal = new THREE.Vector3();
  private readonly strapWidth = new THREE.Vector3();

  constructor() {
    this.root.name = 'Hachiware camera';
    this.root.visible = false;
    const parts = new THREE.Group();
    this.strap.name = 'Hachiware camera strap';
    this.strap.frustumCulled = false;
    this.root.add(this.camera, this.strap);
    this.camera.add(parts, this.flash);
    const slab = (width: number, height: number, depth: number, radius: number, color: string) => {
      const geometry = makeRoundedSlabGeo(width, height, depth, radius, -depth / 2);
      geometry.rotateX(Math.PI / 2);
      return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
    };

    // The camera from 「最初の一枚」 has a bright top plate, dark body and an offset lens.
    const housing = slab(.91, .53, .23, .045, ink);
    const body = slab(.86, .417, .232, .025, '#514e55');
    body.position.y = -.039;
    const top = slab(.858, .104, .234, .022, ivory);
    top.position.y = .189;
    const gripLine = slab(.022, .253, .012, .008, '#322d35');
    gripLine.position.set(-.247, -.047, .116);
    const finder = slab(.089, .060, .014, .014, ink);
    finder.position.set(-.047, .062, .119);
    const finderGlass = slab(.049, .028, .014, .008, '#e1ebee');
    finderGlass.position.set(-.047, .062, .123);
    const back = slab(.52, .29, .012, .027, '#3e4049');
    back.position.set(-.075, -.024, -.117);
    parts.add(housing, body, top, gripLine, finder, finderGlass, back);

    const lens = (radius: number, depth: number, z: number, color: string) => {
      const geometry = new THREE.CylinderGeometry(radius, radius, depth, 32);
      geometry.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(.181, -.044, z);
      parts.add(mesh);
    };
    lens(.164, .070, .137, ink);
    lens(.129, .022, .178, ivory);
    lens(.085, .019, .191, '#2c303c');
    lens(.052, .011, .204, '#758ea5');

    const shutterBase = slab(.15, .072, .12, .019, ink);
    shutterBase.position.set(-.278, .264, .006);
    this.shutter = slab(.112, .047, .092, .013, ivory);
    this.shutter.position.set(-.278, .290, .006);
    parts.add(shutterBase, this.shutter);

    const spark = new THREE.Shape([
      [0, 1], [.18, .18], [.73, 0], [.18, -.18],
      [0, -1], [-.18, -.18], [-.73, 0], [-.18, .18],
    ].map(([x, y]) => new THREE.Vector2(x, y)));
    const flash = new THREE.Mesh(new THREE.ShapeGeometry(spark), new THREE.MeshBasicMaterial({
      color: '#fff0ad', side: THREE.DoubleSide,
    }));
    this.flash.position.set(.52, .29, .20);
    this.flash.add(flash);
  }

  pose(lift: number, press: number, flash: number): void {
    this.root.visible = lift > .005;
    if (!this.root.visible) return;
    this.camera.position.set(0, mix(.72, 1.21, lift) + press * .032, mix(.59, .80, lift) - press * .041);
    this.camera.rotation.set(mix(-.20, -.05, lift) + press * .11, 0, -.018);
    this.camera.scale.setScalar(mix(.78, 1, lift));
    this.camera.updateMatrix();
    this.updateStrap();
    this.shutter.position.y = .290 - .025 * press;
    this.flash.visible = flash > 0;
    this.flash.scale.setScalar(flash * .18);
  }

  private updateStrap(): void {
    const path = this.strapPath;
    const points = path.points;
    this.cameraToModel(points[0].set(-.435, .065, -.058));
    this.cameraToModel(points[points.length - 1].set(.435, .065, -.058));

    const position = this.strap.geometry.attributes.position;
    const previous = this.strapPrevious;
    const center = this.strapCenter;
    const next = this.strapNext;
    path.getPoint(0, center);
    previous.copy(center);
    for (let segment = 0; segment <= strapSegments; segment++) {
      path.getPoint(Math.min(segment + 1, strapSegments) / strapSegments, next);
      const tangent = this.strapTangent.subVectors(next, previous).normalize();
      const normal = this.strapNormal.crossVectors(tangent, this.strapUp).normalize();
      const width = this.strapWidth.crossVectors(normal, tangent);
      for (const [corner, [u, v]] of strapCrossSection.entries()) {
        position.setXYZ(
          segment * strapCrossSection.length + corner,
          center.x + width.x * u + normal.x * v,
          center.y + width.y * u + normal.y * v,
          center.z + width.z * u + normal.z * v,
        );
      }
      previous.copy(center);
      center.copy(next);
    }
    position.needsUpdate = true;
  }

  cameraToModel(point: THREE.Vector3): THREE.Vector3 {
    return point.applyMatrix4(this.camera.matrix);
  }

  grip(side: number, out: THREE.Vector3): THREE.Vector3 {
    return this.cameraToModel(out.set(side * .34, -.112, .222));
  }
}
