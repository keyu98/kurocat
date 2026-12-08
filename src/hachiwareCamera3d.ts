import * as THREE from 'three';
import { HACHIWARE } from './catSkins';
import { makeRoundedSlabGeo, mix } from './keyboard3d';

const ink = HACHIWARE.outlineColor ?? '#412521';
const ivory = '#fff8ed';

export class HachiwareCamera3D {
  readonly root = new THREE.Group();
  private readonly shutter: THREE.Mesh;
  private readonly flash = new THREE.Group();

  constructor() {
    this.root.name = 'Hachiware camera';
    this.root.visible = false;
    const parts = new THREE.Group();
    this.root.add(parts, this.flash);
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

    const strap = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-.443, .102, -.053),
      new THREE.Vector3(-.638, -.022, -.263),
      new THREE.Vector3(-.797, -.155, -.612),
      new THREE.Vector3(-.712, -.393, -1.079),
      new THREE.Vector3(0, -.397, -1.295),
      new THREE.Vector3(.712, -.393, -1.079),
      new THREE.Vector3(.797, -.155, -.612),
      new THREE.Vector3(.638, -.022, -.263),
      new THREE.Vector3(.443, .102, -.053),
    ]);
    for (const [radius, color] of [[.047, ink], [.034, HACHIWARE.earOuterColor ?? '#7ba6c4']] as const) {
      const geometry = new THREE.TubeGeometry(strap, 48, radius, 8);
      parts.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color })));
      // Raise the blue face above the dark strap so the rim stays readable.
      if (radius < .04) geometry.translate(0, .014, .024);
    }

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
    this.root.position.set(0, mix(.72, 1.21, lift) + press * .032, mix(.59, .80, lift) - press * .041);
    this.root.rotation.set(mix(-.20, -.05, lift) + press * .11, 0, -.018);
    this.root.scale.setScalar(mix(.78, 1, lift));
    this.root.updateMatrix();
    this.shutter.position.y = .290 - .025 * press;
    this.flash.visible = flash > 0;
    this.flash.scale.setScalar(flash * .18);
  }

  grip(side: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(side * .34, -.112, .222).applyMatrix4(this.root.matrix);
  }
}
