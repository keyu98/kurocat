import * as THREE from 'three';
import type { FeatherWand } from './featherWand';

const Z = 600;
const LOCAL_Y = new THREE.Vector3(0, 1, 0);

export class WandToy3D {
  readonly root = new THREE.Group();
  private readonly handle = new THREE.Group();
  private readonly feathers = new THREE.Group();
  private readonly cord: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly paths: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>[] = [];
  private readonly curve = new THREE.CubicBezierCurve3();
  private readonly vector = new THREE.Vector3();

  constructor() {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.20, 2.55, 1, 10),
      new THREE.MeshLambertMaterial({ color: '#52817a' }));
    this.handle.add(shaft);
    const band = new THREE.CylinderGeometry(2.60, 2.67, .020, 10);
    const thread = new THREE.MeshLambertMaterial({ color: '#b8d6bf' });
    for (const at of [-.42, -.35, -.28, -.21]) {
      const wrap = new THREE.Mesh(band, thread);
      wrap.position.y = at;
      this.handle.add(wrap);
    }
    for (const [drift, color, length, width, twist] of [
      [-.53, '#eaa070', 24, 5.9, .21],
      [.43, '#f0c491', 23, 4.6, -.26],
      [-.02, '#dd7459', 32, 6.0, .05],
    ] as const) {
      const contour = new THREE.Shape();
      contour.moveTo(0, -2);
      contour.bezierCurveTo(-width, -length * .46, -width, -length * .86, 1, -length);
      contour.bezierCurveTo(width, -length * .70, width * .55, -length * .30, 0, -2);
      const surface = new THREE.ShapeGeometry(contour, 20);
      const vertices = surface.getAttribute('position');
      for (let i = 0; i < vertices.count; i += 1) {
        const bend = Math.max(0, -vertices.getY(i) / length);
        vertices.setZ(i, 4.2 * bend ** 2 - .23 * Math.abs(vertices.getX(i)));
      }
      surface.computeVertexNormals();
      const feather = new THREE.Mesh(surface, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
      feather.rotation.set(twist, -twist * .76, -drift);
      feather.position.z = this.feathers.children.length * 1.3;
      this.feathers.add(feather);
    }
    this.feathers.add(new THREE.Mesh(new THREE.SphereGeometry(2.7, 10, 8),
      new THREE.MeshLambertMaterial({ color: '#ffe4a4' })));
    this.cord = this.makeLine(30, '#ebdec6');
    for (let i = 0; i < 2; i += 1) this.paths.push(this.makeLine(2, '#ffd39f'));
    this.root.add(this.handle, this.feathers, this.cord, ...this.paths);
  }

  pose(game: FeatherWand): void {
    this.root.visible = game.hasToy;
    if (!game.hasToy) return;
    const { feather, pointer, tip, height } = game;
    const direction = Math.tanh(feather.vx / 360);
    this.handle.position.set((pointer.x + tip.x) / 2, height - (pointer.y + tip.y) / 2, Z);
    this.vector.set(tip.x - pointer.x, pointer.y - tip.y, 0);
    this.handle.scale.y = Math.max(1, this.vector.length());
    this.handle.quaternion.setFromUnitVectors(LOCAL_Y, this.vector.normalize());
    this.feathers.position.set(feather.x, height - feather.y, Z);
    this.feathers.rotation.set(.17 * Math.sin(game.time * 14), .22 * Math.sin(game.time * 18), -feather.angle);

    const behind = Z - 1;
    this.curve.v0.set(tip.x, height - tip.y, behind);
    this.curve.v1.set(tip.x + direction * 14, height - tip.y - 41, behind);
    this.curve.v2.set(feather.x - direction * 39, height - feather.y + 18, behind);
    this.curve.v3.set(feather.x, height - feather.y, behind);
    const points = this.cord.geometry.getAttribute('position');
    for (let i = 0; i < points.count; i += 1) {
      this.curve.getPoint(i / (points.count - 1), this.vector);
      points.setXYZ(i, this.vector.x, this.vector.y, this.vector.z);
    }
    points.needsUpdate = true;

    for (const [i, trail] of this.paths.entries()) {
      trail.visible = feather.trail > 0 && Math.abs(feather.vx) > 85;
      if (!trail.visible) continue;
      const line = trail.geometry.getAttribute('position');
      const spread = 22 + 8 * i;
      line.setXYZ(0, feather.x - feather.vx / spread, height - feather.y + feather.vy / spread - 7 - i * 7, behind);
      line.setXYZ(1, feather.x - direction * (14 - i * 5), height - feather.y - 3 - i * 6, behind);
      line.needsUpdate = true;
      trail.material.opacity = Math.min(.4, feather.trail * (1.7 - .25 * i));
    }
  }

  private makeLine(count: number, color: string): THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false }));
    line.frustumCulled = false;
    return line;
  }
}
