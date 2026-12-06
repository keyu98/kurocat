import * as THREE from 'three';
import { HACHIWARE, type CatSkinConfig } from './catSkins';
import { mix, smoothstep, TaperTube3D } from './keyboard3d';
import type { HeadBounds } from './screenEdgePeek';

const HEAD_PIVOT = 1.26;
const COAT_SIDES = 88;
const EAR_X = 0.50;
const EAR_Z = 0.06;
const PAW_REST = [0.732, 0.727, 0.32] as const;
// Continuous outline from the small pelvis to the widest part of the cheeks.
const coatProfile = [
  [0.13, 0, 0], [0.15, 0.23, 0.17], [0.22, 0.40, 0.27],
  [0.34, 0.535, 0.36], [0.52, 0.65, 0.45], [0.69, 0.69, 0.51],
  [0.79, 0.74, 0.55], [0.94, 0.86, 0.604], [1.11, 0.932, 0.638],
  [1.29, 0.95, 0.668], [1.48, 0.917, 0.653], [1.64, 0.816, 0.60],
  [1.80, 0.66, 0.51], [1.91, 0.514, 0.41], [1.985, 0.30, 0.265],
  [2.01, 0, 0],
] as const;

export function hachiwarePawRest(side: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * PAW_REST[0], PAW_REST[1], PAW_REST[2]);
}

const tailPoints = (points: [number, number, number][]) => points.map(([x, y, z]) => new THREE.Vector3(x, y, z));

export const HACHIWARE_TAIL = {
  rest: tailPoints([
    [0.19, 0.29, -0.15], [0.32, 0.255, -0.25], [0.45, 0.235, -0.30],
    [0.58, 0.223, -0.33], [0.72, 0.236, -0.35], [0.83, 0.273, -0.34],
  ]),
  sleep: tailPoints([
    [0.17, 0.23, -0.16], [0.36, 0.16, -0.42], [0.56, 0.12, -0.49],
    [0.66, 0.10, -0.37], [0.70, 0.10, -0.18], [0.63, 0.10, 0.01],
  ]),
  thump: tailPoints([
    [0.17, 0.26, -0.16], [0.37, 0.19, -0.42], [0.56, 0.13, -0.53],
    [0.74, 0.10, -0.53], [0.89, 0.09, -0.46], [1.00, 0.09, -0.36],
  ]),
};

function sculptCoat() {
  const curve = new THREE.CatmullRomCurve3(coatProfile.map(([y, x, z]) => new THREE.Vector3(x, y, z)));
  const rings = curve.getSpacedPoints(96);
  const positions: number[] = [];
  const indices: number[] = [];
  const earWeights: number[] = [];
  for (const [ring, point] of rings.entries()) {
    for (let side = 0; side < COAT_SIDES; side++) {
      const angle = 2 * Math.PI * side / COAT_SIDES;
      const x = Math.max(0, point.x) * Math.sin(angle);
      const z = Math.max(0, point.z) * Math.cos(angle);
      // Raise the ear tips out of the crown itself, avoiding internal join lines.
      const earDistance = Math.hypot((Math.abs(x) - EAR_X) / .255, (z - EAR_Z) / .31);
      const ear = Math.max(0, 1 - earDistance) * smoothstep(1.65, 1.88, point.y);
      positions.push(x, point.y + .355 * ear, z);
      earWeights.push(ear);
      if (ring === rings.length - 1) continue;
      const a = ring * COAT_SIDES + side;
      const b = ring * COAT_SIDES + (side + 1) % COAT_SIDES;
      indices.push(a, b, a + COAT_SIDES, b, b + COAT_SIDES, a + COAT_SIDES);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  for (let side = 0; side < COAT_SIDES; side++) {
    normals.setXYZ(side, 0, -1, 0);
    normals.setXYZ((rings.length - 1) * COAT_SIDES + side, 0, 1, 0);
  }
  return { geometry, earWeights };
}

type Part = 'COAT' | 'COAT_OUTLINE' | 'LIMB' | 'TAIL' | 'OUTLINE';

function material(part: Part, palette: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const outline = part === 'OUTLINE' || part === 'COAT_OUTLINE';
  const coat = part === 'COAT' || part === 'COAT_OUTLINE';
  return new THREE.ShaderMaterial({
    defines: { [part]: 1, ...(outline ? { OUTLINE: 1 } : {}), ...(coat ? { TUCK: 1 } : {}) },
    uniforms: palette,
    side: outline ? THREE.BackSide : THREE.FrontSide,
    vertexShader: `
      #include <skinning_pars_vertex>
      attribute float along;
      #ifdef TUCK
        attribute vec3 tuckedPosition, tuckedNormal;
        uniform float uTypingTuck;
      #endif
      varying vec3 vRest;
      varying float vAlong;
      void main() {
        vRest = position;
        vAlong = along;
        #include <skinbase_vertex>
        #include <begin_vertex>
        #ifdef TUCK
          transformed = mix(position, tuckedPosition, uTypingTuck);
        #endif
        #ifdef OUTLINE
          vec3 outlineNormal = normal;
          #ifdef TUCK
            outlineNormal = normalize(mix(normal, tuckedNormal, uTypingTuck));
          #endif
          transformed += outlineNormal * 0.030;
        #endif
        #include <skinning_vertex>
        #include <project_vertex>
        #if defined(OUTLINE) && defined(TUCK)
          // Keep the inflated hull behind the sharp ear joins without shrinking its silhouette.
          vec4 edgeDepth = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.055, 0.0));
          gl_Position.z = gl_Position.w * edgeDepth.z / edgeDepth.w;
        #endif
      }
    `,
    fragmentShader: `
      uniform vec3 uWhite, uBlue, uTailTip, uInk, uEye, uMouth, uBlush;
      uniform vec4 uFace;
      varying vec3 vRest;
      varying float vAlong;

      float fill(float d) {
        float edge = max(fwidth(d) * 0.70, 0.0008);
        return 1.0 - smoothstep(-edge, edge, d);
      }
      float oval(vec2 p, vec2 radii) {
        return fill(length(p / radii) - 1.0);
      }
      float line(vec2 p, vec2 a, vec2 b, float width) {
        vec2 ab = b - a;
        float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
        return fill(length(p - a - t * ab) - width);
      }
      float lowerArc(vec2 p, vec2 radii, float width) {
        float ellipse = (length(p / radii) - 1.0) * radii.y;
        float ends = fill(length(vec2(abs(p.x) - radii.x, p.y)) - width);
        return max(ends, fill(abs(ellipse) - width) * fill(p.y));
      }
      void main() {
        vec3 color = uWhite;
        #ifdef OUTLINE
          color = uInk;
        #else
          #ifdef TAIL
            color = mix(uWhite, uTailTip, fill(0.50 - vAlong));
          #endif
          #ifdef COAT
            vec2 p = vRest.xy;
            float x = abs(p.x);
            // A sharp central V, two rounded lobes and a shallower lift at the nape.
            float front = smoothstep(-0.10, 0.31, vRest.z);
            float peak = 0.20 * pow(max(0.0, 1.0 - x / 0.56), 1.85);
            float fringe = 1.685 + peak + 0.09 * smoothstep(0.44, 0.76, x);
            float nape = 1.645 + 0.08 * pow(max(0.0, 1.0 - x / 0.48), 1.85)
              + 0.067 * smoothstep(0.44, 0.79, x);
            float band = mix(nape, fringe, front);
            color = mix(color, uBlue, fill(band - p.y));
            color = mix(color, uInk, fill(abs(p.y - band) - 0.016));

            float face = fill(0.19 - vRest.z);
            vec2 cheek = vec2(x - 0.515, p.y - 1.268);
            color = mix(color, uBlush, face * oval(cheek, vec2(0.16, 0.098)));
            // The comic hatch marks stay parallel on both cheeks, so they use
            // the signed x axis instead of the mirrored one.
            vec2 cheekSigned = vec2(p.x - sign(p.x) * 0.515, cheek.y);
            float marks = 0.0;
            for (int i = 0; i < 4; ++i) {
              vec2 q = cheekSigned - vec2((float(i) - 1.5) * 0.052, 0.0);
              marks = max(marks, line(q, vec2(-0.019, -0.040), vec2(0.019, 0.040), 0.012));
            }
            color = mix(color, uInk, face * marks);

            float eyeSide = sign(p.x);
            vec2 eye = p - vec2(eyeSide * 0.276 + uFace.y * 0.020, 1.443 + uFace.z * 0.012);
            vec2 eyeSize = vec2(0.103, 0.094 * max(0.18, uFace.x));
            float open = oval(eye, eyeSize);
            float closed = lowerArc(eye, vec2(0.085, 0.030), 0.014);
            color = mix(color, uEye, face * mix(closed, open, smoothstep(0.12, 0.36, uFace.x)));
            vec2 shine = eye / eyeSize;
            float glint = max(oval(shine - vec2(eyeSide * -0.14, 0.34), vec2(0.43, 0.28)),
              oval(shine - vec2(eyeSide * -0.04, -0.37), vec2(0.30, 0.095)));
            color = mix(color, uWhite, face * open * glint * smoothstep(0.24, 0.72, uFace.x));
            vec2 brow = vec2(x, p.y) - vec2(0.228, 1.600 - uFace.w * 0.025);
            color = mix(color, uInk, face * line(brow, vec2(-0.013, 0.003), vec2(0.013, -0.003), 0.010));

            vec2 lip = vec2(x, p.y);
            float smile = lowerArc(lip - vec2(0.063, 1.264), vec2(0.061, 0.046), 0.014);
            vec2 chin = vec2(x, p.y - 1.158);
            smile = max(smile, line(chin, vec2(0.0, 0.0), vec2(0.028, 0.011), 0.009));
            color = mix(color, uMouth, face * smile);
          #endif
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

export class HachiwareModel3D {
  readonly root = new THREE.Group();
  readonly head = new THREE.Bone();
  readonly coat: THREE.SkinnedMesh;
  readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48).scale(.34, .37, 1),
    new THREE.MeshBasicMaterial({ color: '#514337', opacity: .45, transparent: true, depthWrite: false }),
  );
  private readonly ears = [new THREE.Bone(), new THREE.Bone()];
  private readonly feet: THREE.Mesh[];
  private readonly arms: TaperTube3D[];
  private readonly tail: TaperTube3D;
  private readonly fromWorld = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly gestureArm = new THREE.QuadraticBezierCurve3();
  private readonly gestureTail = new THREE.CatmullRomCurve3(HACHIWARE_TAIL.rest.map((p) => p.clone()));
  private readonly tailBase = new THREE.Vector3();
  private typingTuck = 0;
  private readonly palette = {
    uWhite: { value: new THREE.Color() },
    uBlue: { value: new THREE.Color() },
    uTailTip: { value: new THREE.Color() },
    uInk: { value: new THREE.Color() },
    uEye: { value: new THREE.Color() },
    uMouth: { value: new THREE.Color() },
    uBlush: { value: new THREE.Color() },
    uFace: { value: new THREE.Vector4(1, 0, 0, 0) },
    uTypingTuck: { value: 0 },
  };

  constructor(skin: CatSkinConfig) {
    const outline = material('OUTLINE', this.palette);
    const { geometry: coat, earWeights } = sculptCoat();
    const bones: number[] = [];
    const weights: number[] = [];
    const positions = coat.getAttribute('position');
    const tuckedPositions = positions.clone();
    const tucked = new THREE.BufferGeometry().setIndex(coat.index).setAttribute('position', tuckedPositions);
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      const head = smoothstep(0.62, 0.94, y);
      const ear = .78 * smoothstep(.025, .71, earWeights[i]);
      bones.push(0, 1, positions.getX(i) < 0 ? 2 : 3, 0);
      weights.push(1 - head, head - ear, ear, 0);
      // Keep a closed silhouette from the side, with the lower rings folded into the chest.
      if (y < .83) {
        const u = (y - .13) / .70;
        const width = mix(.55, 1, smoothstep(.13, .83, y));
        tuckedPositions.setXYZ(i, positions.getX(i) * width, .62 + .21 * (.1 * u + .9 * u ** 3), positions.getZ(i) * width);
      }
    }
    tucked.computeVertexNormals();
    const tuckedNormals = tucked.getAttribute('normal');
    for (let i = 0; i < COAT_SIDES; i++) {
      tuckedNormals.setXYZ(i, 0, -1, 0);
      tuckedNormals.setXYZ(positions.count - 1 - i, 0, 1, 0);
    }
    coat.setAttribute('tuckedPosition', tuckedPositions);
    coat.setAttribute('tuckedNormal', tuckedNormals);
    coat.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    coat.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));

    const base = new THREE.Bone();
    this.head.position.y = HEAD_PIVOT;
    base.add(this.head);
    for (const [i, ear] of this.ears.entries()) {
      ear.position.set((i === 0 ? -1 : 1) * EAR_X, 1.73 - HEAD_PIVOT, EAR_Z);
      this.head.add(ear);
    }
    const skeleton = new THREE.Skeleton([base, this.head, ...this.ears]);
    this.coat = new THREE.SkinnedMesh(coat, material('COAT', this.palette));
    this.coat.add(base);
    this.coat.frustumCulled = false;
    this.coat.bind(skeleton);
    const coatOutline = new THREE.SkinnedMesh(coat, material('COAT_OUTLINE', this.palette));
    coatOutline.frustumCulled = false;
    coatOutline.bind(skeleton, this.coat.bindMatrix);
    this.root.add(this.coat, coatOutline);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(0, .006, .09);
    this.root.add(this.shadow);

    const parts = material('LIMB', this.palette);
    const footGeometry = new THREE.SphereGeometry(1, 24, 16).scale(.064, .090, .112);
    const addOutline = (mesh: THREE.Mesh) => {
      const edge = new THREE.Mesh(mesh.geometry, outline);
      edge.frustumCulled = false;
      mesh.add(edge);
    };
    this.feet = [-1, 1].map((side) => {
      const foot = new THREE.Mesh(footGeometry, parts);
      foot.position.set(side * .109, .095, .107);
      foot.rotation.z = side * 0.13;
      addOutline(foot);
      this.root.add(foot);
      return foot;
    });
    this.arms = [-1, 1].map(() => {
      const arm = new TaperTube3D(16, 12, parts);
      addOutline(arm.mesh);
      this.root.add(arm.mesh);
      return arm;
    });
    this.tail = new TaperTube3D(24, 14, material('TAIL', this.palette));
    addOutline(this.tail.mesh);
    this.root.add(this.tail.mesh);
    this.setSkin(skin);
  }

  setSkin(skin: CatSkinConfig): void {
    this.palette.uWhite.value.set(skin.furColor || HACHIWARE.furColor);
    this.palette.uBlue.value.set(skin.earOuterColor || HACHIWARE.earOuterColor || '#7ba6c4');
    this.palette.uTailTip.value.set(skin.tailTipColor || skin.earOuterColor || HACHIWARE.tailTipColor || '#7ba6c4');
    this.palette.uInk.value.set(skin.outlineColor || '#412521');
    this.palette.uEye.value.set(skin.pupilColor || '#412521');
    this.palette.uMouth.value.set(skin.mouthColor || '#412521');
    this.palette.uBlush.value.set(skin.blushColor || '#ffc2ca');
  }

  poseHead(
    bend: { x: number; z: number; squash: number },
    rotation: { pitch: number; yaw: number; roll: number },
    sleep: number,
  ): void {
    this.head.position.set(bend.x * 0.63, HEAD_PIVOT - sleep * 0.14 - bend.squash * 0.12,
      bend.z * 0.60 - .096 * this.palette.uTypingTuck.value);
    this.head.rotation.set(rotation.pitch, rotation.yaw, rotation.roll, 'YXZ');
  }

  poseFace(open: number, gazeX: number, gazeY: number, cross: number, earState: number): void {
    this.palette.uFace.value.set(open, gazeX, gazeY, cross);
    for (const [index, ear] of this.ears.entries()) {
      const side = index === 0 ? -1 : 1;
      ear.rotation.z = side * (earState * .22 - cross * .26);
    }
  }

  setTypingPose(amount: number): void {
    this.palette.uTypingTuck.value = amount;
    this.typingTuck = smoothstep(.04, .70, amount);
    for (const foot of this.feet) {
      foot.visible = this.typingTuck < 1;
      foot.scale.setScalar(1 - this.typingTuck);
    }
    this.tail.mesh.visible = this.shadow.visible = this.typingTuck < 1;
  }

  projectHead(camera: THREE.Camera): HeadBounds {
    this.root.updateWorldMatrix(true, false);
    this.coat.updateMatrixWorld(true);
    const bounds: HeadBounds = [Infinity, Infinity, -Infinity, -Infinity];
    const positions = this.coat.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i += 3) {
      if (positions.getY(i) < .80) continue;
      this.coat.getVertexPosition(i, this.point).applyMatrix4(this.coat.matrixWorld).project(camera);
      const x = (this.point.x + 1) / 2;
      const y = (1 - this.point.y) / 2;
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
    return bounds;
  }

  poseFeet(stride: number, gait: number, lift = 0): void {
    for (const [i, foot] of this.feet.entries()) {
      const step = Math.sin(stride + i * Math.PI);
      foot.position.y = .095 + .16 * gait * Math.max(0, step) + .06 * lift;
      foot.position.z = .107 + .19 * gait * Math.cos(stride + i * Math.PI) - .10 * lift;
      foot.rotation.x = .46 * gait * step + .30 * lift;
    }
  }

  reachArm(index: number, wrist: THREE.Vector3, elbowLift: number): void {
    const side = index === 0 ? -1 : 1;
    const curve = this.gestureArm;
    curve.v0.set(side * .51, .71, .16);
    curve.v2.copy(wrist);
    curve.v1.copy(curve.v0).lerp(wrist, .62);
    curve.v1.y += elbowLift;
    this.updateArm(index, (u, out) => curve.getPoint(u, out), false);
  }

  wagTail(time: number, energy: number, curl: number): void {
    for (const [i, point] of this.gestureTail.points.entries()) {
      const u = i / (HACHIWARE_TAIL.rest.length - 1);
      point.copy(HACHIWARE_TAIL.rest[i]);
      point.x -= .32 * curl * u;
      point.y += (.09 * curl + .12 * energy * Math.sin(time * 11 - u * 2)) * u;
      point.z -= .16 * curl * u + .11 * energy * Math.cos(time * 11 - u * 2) * u;
    }
    this.updateTail((u, out) => this.gestureTail.getPoint(u, out), false);
  }

  updateArm(index: number, point: (u: number, out: THREE.Vector3) => void, worldSpace = true): void {
    if (worldSpace) this.fromWorld.copy(this.root.matrixWorld).invert();
    this.arms[index].update((u, out) => {
      point(u, out);
      if (worldSpace) out.applyMatrix4(this.fromWorld);
    }, (u) => .077 * roundedEnd(u, .71));
    this.arms[index].mesh.geometry.computeVertexNormals();
  }

  updateTail(point: (u: number, out: THREE.Vector3) => void, worldSpace = true): void {
    if (!this.tail.mesh.visible) return;
    if (worldSpace) {
      this.root.updateWorldMatrix(true, false);
      this.fromWorld.copy(this.root.matrixWorld).invert();
    }
    if (this.typingTuck > 0) point(0, this.tailBase);
    this.tail.update((u, out) => {
      point(u, out);
      out.lerp(this.tailBase, this.typingTuck);
      if (worldSpace) out.applyMatrix4(this.fromWorld);
    }, (u) => mix(.044, .073, smoothstep(.30, .81, u)) * roundedEnd(u, .85) * (1 - this.typingTuck));
    this.tail.mesh.geometry.computeVertexNormals();
  }
}

function roundedEnd(u: number, capStart: number): number {
  const cap = Math.max(0, (u - capStart) / (1 - capStart));
  return Math.sqrt(Math.max(0, 1 - cap * cap));
}
