import * as THREE from 'three';
import { ease, lerp, unit, type FishingLoop } from './fishing';
import { TaperTube3D } from './keyboard3d';

const wood = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: .8 });
const trim = wood('#c38e57');
const rope = wood('#e8c896');

function tube(curve: THREE.Curve<THREE.Vector3>, radius: number, mat: THREE.Material, sections = 30): THREE.Mesh {
  return new THREE.Mesh(new THREE.TubeGeometry(curve, sections, radius, 7, curve instanceof THREE.CatmullRomCurve3 && curve.closed), mat);
}

function board(w: number, h: number, d: number, color: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), color);
  mesh.position.set(x, y, z);
  return mesh;
}

const sections = [[-9, 63, 21], [-4, 70, 28], [4, 76, 33], [13, 81, 37], [22, 85, 40], [25, 87, 41]];
const hullPoint = (theta: number, row: number[]): THREE.Vector3 => {
  const [y, width, depth] = row;
  const section = Math.cos(theta);
  return new THREE.Vector3(width * section, y + 12 * Math.abs(section) ** 3, depth * Math.sin(theta) * (.78 + .22 * Math.abs(Math.sin(theta))));
};

function shapeHull(): THREE.Group {
  const boat = new THREE.Group();
  const planks = ['#82553b', '#9c623f', '#b0774b', '#a16a48', '#cb9a61'].map(wood);
  for (let row = 0; row < sections.length - 1; row += 1) {
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= 64; i += 1) {
      const angle = i / 64 * Math.PI * 2;
      for (const ring of [sections[row], sections[row + 1]]) hullPoint(angle, ring).toArray(pos, pos.length);
      const n = 2 * i;
      if (i < 64) index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    planks[row].side = THREE.DoubleSide;
    boat.add(new THREE.Mesh(geometry, planks[row]));
    const rim = new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => hullPoint(i / 64 * Math.PI * 2, sections[row + 1])), true);
    boat.add(tube(rim, row === 4 ? 2.1 : .56, row === 4 ? trim : planks[0], 64));
  }
  for (let j = -2; j <= 2; j += 1) boat.add(board(144 - 10 * Math.abs(j), 3, 10, planks[(j + 4) % 3], 0, 9, j * 10.6));
  for (const x of [-34, 30]) boat.add(board(26, 3.5, 62, trim, x, 15, 0));
  const stud = new THREE.SphereGeometry(1.25, 7, 5);
  for (const x of [-39, -29, 25, 35]) {
    for (const z of [-26, 26]) {
      const mesh = new THREE.Mesh(stud, planks[0]);
      mesh.position.set(x, 17, z);
      boat.add(mesh);
    }
  }
  return boat;
}

function basketModel(): THREE.Group {
  const basket = new THREE.Group();
  const wicker = ['#a56c38', '#c08a4f', '#d6a76d', '#e4bb82'].map(wood);
  const center = new THREE.Mesh(new THREE.CylinderGeometry(17.1, 13.5, 23, 24, 1, true), wood('#725438'));
  (center.material as THREE.Material).side = THREE.DoubleSide;
  center.position.y = 11.5;
  basket.add(center, board(22, 2, 22, wicker[0], 0, 0, 0));
  for (let row = 0; row <= 10; row += 1) {
    const r = 13.6 + row * .41;
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => {
      const a = i / 64 * Math.PI * 2;
      const bend = row === 10 ? 0 : Math.sin(a * 16 + row * Math.PI) * .65;
      return new THREE.Vector3((r + bend) * Math.cos(a), row * 2.36, (r + bend) * Math.sin(a));
    }), true);
    basket.add(tube(curve, row === 10 ? 1.95 : 1.03, wicker[row % 4], 64));
  }
  for (let i = 0; i < 16; i += 1) {
    const a = i / 16 * Math.PI * 2;
    const curve = new THREE.LineCurve3(new THREE.Vector3(13.7 * Math.cos(a), 0, 13.7 * Math.sin(a)),
      new THREE.Vector3(17 * Math.cos(a), 23, 17 * Math.sin(a)));
    basket.add(tube(curve, .85, wicker[2], 2));
  }
  const handle = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-17, 18, 0), new THREE.Vector3(0, 56, 0), new THREE.Vector3(17, 18, 0));
  basket.add(tube(handle, 1.7, rope));
  basket.rotation.y = -.52;
  return basket;
}

function pondModel(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uBobber: { value: new THREE.Vector2(-.64, .22) } },
    vertexShader: `varying vec2 vPoint;
      void main() { vPoint = (uv - 0.5) * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vPoint;
      uniform float uTime, uPulse;
      uniform vec2 uBobber;
      void main() {
        vec2 p = vPoint;
        float edge = length(p) + 0.015 * sin(p.x*18.0 + uTime*0.5) * cos(p.y*15.0);
        float shore = (1.0 - smoothstep(.78, 1.0, edge));
        float curl = sin(p.x*22.0 + p.y*30.0 + uTime*1.15 + sin(p.y*13.0-uTime*0.4)*1.0);
        float glimmer = smoothstep(.96, 1.0, curl) * smoothstep(.35, .97, sin(p.x*37.0-p.y*18.0-uTime*.6)) * .16;
        float around = length((p - uBobber)*vec2(1.0,.56));
        float ring = 0.0;
        for (int i = 0; i < 3; i++) {
          float age = fract(uTime*(0.39+uPulse*.92) + float(i)*.33);
          float crest = 1.0-smoothstep(.006,.018,abs(around - age*(.20+uPulse*.08)));
          ring += crest*sin(3.14159*age)*(.22+uPulse*.24);
        }
        float bow = length((p-vec2(.11,.1))*vec2(.9,1.1));
        float wake = (1.0-smoothstep(.004,.035,abs(bow-.52+sin(uTime*2.0)*.025)))*.12;
        vec3 color = mix(vec3(.044,.27,.29), vec3(.15,.49,.45), smoothstep(.04,.93,edge));
        color += (glimmer + ring + wake)*vec3(.40,.49,.44);
        float rim = (1.0-smoothstep(.008,.033,abs(edge-.915))) * .14;
        gl_FragColor = vec4(color + rim, shore*(.73 + ring*.21));
        #include <colorspace_fragment>
      }`,
  });
  const pond = new THREE.Mesh(new THREE.PlaneGeometry(382, 220).rotateX(-Math.PI / 2), material);
  pond.position.y = -2;
  // The alpha-edged pond lies below the opaque hull and the red float.
  pond.renderOrder = -1;
  return pond;
}

export class FishingBoat3D {
  readonly root = new THREE.Group();
  readonly deck = new THREE.Group();
  readonly basket = basketModel();
  readonly floatAt = new THREE.Vector3(-121, 0, 27);
  readonly landing = new THREE.Vector3();
  private readonly pond = pondModel();
  private readonly bobber = new THREE.Group();
  private readonly rod = new TaperTube3D(28, 9, wood('#bca077'));
  private readonly grip = new TaperTube3D(12, 9, wood('#70503b'));
  private readonly rodCurve = new THREE.QuadraticBezierCurve3();
  private readonly castPoint = new THREE.Vector3();
  private readonly rodTip = new THREE.Vector3();
  private readonly lineGeometry = new THREE.BufferGeometry();
  private readonly line = new THREE.Line(this.lineGeometry, new THREE.LineBasicMaterial({ color: '#dae4c7', transparent: true, opacity: .75 }));
  private readonly lineCurve = new THREE.QuadraticBezierCurve3();
  private readonly linePoint = new THREE.Vector3();
  private readonly droplets = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5),
    new THREE.MeshStandardMaterial({ color: '#99ddd0', roughness: .28 }), 12);
  private readonly droplet = new THREE.Object3D();

  constructor() {
    const hull = shapeHull();
    const red = new THREE.MeshStandardMaterial({ color: '#ea5a45', roughness: .4 });
    const cream = new THREE.MeshStandardMaterial({ color: '#fff1c9', roughness: .48 });
    const float = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), cream);
    float.scale.set(4.35, 6.3, 4.35);
    float.position.y = 4;
    const top = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red);
    top.scale.copy(float.scale).multiplyScalar(1.012);
    top.position.y = 5.2;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.55, .7, 5, 8), red);
    stem.position.y = 12;
    this.bobber.add(float, top, stem);
    this.basket.position.set(107, 6, 52);
    const tether = new THREE.CubicBezierCurve3(new THREE.Vector3(73, 23, 23), new THREE.Vector3(94, 9, 23),
      new THREE.Vector3(105, 12, 39), new THREE.Vector3(108, 22, 43));
    this.deck.add(hull, this.basket, tube(tether, 1.12, rope));
    this.lineGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 3), 3));
    this.line.frustumCulled = false;
    this.droplets.frustumCulled = false;
    this.root.add(this.pond, this.deck, this.bobber, this.rod.mesh, this.grip.mesh, this.line, this.droplets);
  }

  prepare(loop: FishingLoop): void {
    const { time, phase, age, pressure } = loop;
    this.deck.position.y = .4 + Math.sin(time * 1.65) * 1.5;
    this.deck.rotation.set(Math.cos(time * 1.15) * .025, -.084, Math.sin(time * 1.42) * .014);
    this.deck.updateMatrix();
    this.landing.set(107, 30, 52).applyMatrix4(this.deck.matrix);
    this.pond.material.uniforms.uTime.value = time;
    this.pond.material.uniforms.uPulse.value = phase === 'bite' ? 1 : pressure * .7;
    const wave = Math.sin(time * (5 + pressure * 6)) * (.85 + pressure * 2.4);
    this.floatAt.set(-121 + Math.sin(time * 1.9) * 2, wave, 27);
    this.bobber.position.copy(this.floatAt);
    this.bobber.rotation.z = .12 * Math.sin(time * 4.3);
    if (phase === 'bite') this.bobber.position.y -= 20 * ease(age / .54);
    this.pond.material.uniforms.uBobber.value.set(this.floatAt.x / 191, this.floatAt.z / 110);
  }

  tackle(loop: FishingLoop, paw: THREE.Vector3, gripAtPaw = false): void {
    const { phase, age, time } = loop;
    const cast = phase === 'cast' ? ease((age - .46) / .66) : 1;
    const pull = phase === 'reel' ? Math.sin(Math.PI * unit(age / 1.53) / 2) * (1 - ease((age - 1.56) / .42)) : 0;
    const windup = phase === 'cast' ? Math.sin(Math.PI * unit(age / .78)) : 0;
    this.rodTip.copy(paw).add(new THREE.Vector3(-114 * (.42 + cast * .58) + 107 * pull + 32 * windup,
      25 + 100 * pull + 56 * windup - (phase === 'bite' ? 13 * ease(age / .72) : 0), 16 - 19 * pull));
    if (phase === 'rest') this.rodTip.copy(paw).add(new THREE.Vector3(-101, -4, 5));
    this.rodCurve.v0.copy(paw);
    if (!gripAtPaw) this.rodCurve.v0.add(new THREE.Vector3(11, -3, 0));
    this.rodCurve.v2.copy(this.rodTip);
    this.rodCurve.v1.copy(paw).lerp(this.rodTip, .52);
    this.rodCurve.v1.y += phase === 'bite' ? 21 : 15 + 8 * pull;
    this.rod.update((t, out) => this.rodCurve.getPoint(t, out), (t) => lerp(2.0, .52, t));
    this.grip.update((t, out) => this.rodCurve.getPoint(t * .16, out), () => 2.65);

    this.bobber.visible = phase === 'cast' || phase === 'wait' || phase === 'bite';
    this.line.visible = this.bobber.visible || (phase === 'reel' && age < .30);
    if (phase === 'cast' && cast < 1) {
      this.castPoint.copy(this.rodTip).lerp(this.floatAt, cast);
      this.castPoint.y += Math.sin(cast * Math.PI) * 41;
      this.bobber.position.copy(this.castPoint);
    }
    const points = this.lineGeometry.attributes.position;
    this.lineCurve.v0.copy(this.rodTip);
    this.lineCurve.v2.copy(phase === 'reel' ? this.floatAt : this.bobber.position);
    this.lineCurve.v2.y += 13;
    this.lineCurve.v1.copy(this.lineCurve.v0).lerp(this.lineCurve.v2, .56);
    this.lineCurve.v1.y -= phase === 'bite' ? 4 : 18 + Math.sin(time * 2.7) * 3;
    for (let i = 0; i <= 16; i += 1) {
      this.lineCurve.getPoint(i / 16, this.linePoint);
      points.setXYZ(i, this.linePoint.x, this.linePoint.y, this.linePoint.z);
    }
    points.needsUpdate = this.line.visible;
    const splash = phase === 'bite' ? age : phase === 'rest' ? age : phase === 'cast' ? age - 1.14 : 2;
    this.splash(phase === 'rest' ? this.landing : this.floatAt, splash);
  }

  private splash(at: THREE.Vector3, age: number): void {
    this.droplets.visible = age >= 0 && age < .58;
    if (!this.droplets.visible) return;
    for (let i = 0; i < 12; i += 1) {
      const a = i * 2.4;
      const r = (12 + i % 4 * 8) * age;
      this.droplet.position.set(at.x + Math.cos(a) * r, at.y + Math.sin(age / .58 * Math.PI) * (8 + i % 4 * 4), at.z + Math.sin(a) * r);
      this.droplet.scale.setScalar((1 - age / .58) * (1 + i % 3 * .48));
      this.droplet.updateMatrix();
      this.droplets.setMatrixAt(i, this.droplet.matrix);
    }
    this.droplets.instanceMatrix.needsUpdate = true;
  }
}
