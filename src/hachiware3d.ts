import * as THREE from 'three';
import { HACHIWARE, type CatSkinConfig } from './catSkins';
import { HachiwareCamera3D } from './hachiwareCamera3d';
import { getHachiwareFocusFaceTexture, HACHIWARE_FOCUS_EXPRESSIONS, type HachiwareFocusExpression } from './hachiwareFocusFace';
import { HACHIWARE_EXPRESSIONS, hachiwareFaceShader, type HachiwareExpression } from './hachiwareFace';
import { installedOutfit } from './hachiwareOutfits';
import { hachiwareHeadWeight, loadOfficialOutfit, type LoadedHachiwareOutfit, type OutfitModelReader } from './hachiwareOutfits3d';
import { mix, smoothstep, TaperTube3D } from './keyboard3d';
import type { HeadBounds } from './screenEdgePeek';

const HEAD_PIVOT = 1.26;
const SEATED_HEAD_LIFT = .055;
const COAT_SIDES = 88;
const EAR_X = 0.50;
const EAR_Z = 0.06;
const ARM_SEGMENTS = 16;
const PAW_CAP = 3 / ARM_SEGMENTS;
const WAND_HANDLE = new THREE.Vector3(-.729, .745, .266);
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
  const seatedPositions: number[] = [];
  const indices: number[] = [];
  const earWeights: number[] = [];
  for (const [ring, point] of rings.entries()) {
    const width = Math.max(0, point.x);
    const depth = Math.max(0, point.z);
    const hip = 1 - smoothstep(.15, .64, point.y);
    const cheek = smoothstep(.54, .78, point.y) * (1 - smoothstep(1.02, 1.31, point.y));
    // Blend the lower face into an oval so the cheek keeps curving into the chin.
    const cheekHeight = (point.y - 1.25) / .84;
    const cheekWidth = .955 * Math.sqrt(Math.max(0, 1 - cheekHeight * cheekHeight));
    const seatedWidth = mix(width, cheekWidth, cheek) * (1 + .23 * hip);
    const seatedDepth = depth * (1 + .12 * hip + .045 * cheek);
    for (let side = 0; side < COAT_SIDES; side++) {
      const angle = 2 * Math.PI * side / COAT_SIDES;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      const x = width * sin;
      const z = depth * cos;
      // Raise the ear tips out of the crown itself, avoiding internal join lines.
      const earDistance = Math.hypot((Math.abs(x) - EAR_X) / .255, (z - EAR_Z) / .31);
      const ear = Math.max(0, 1 - earDistance) * smoothstep(1.65, 1.88, point.y);
      const y = point.y + .355 * ear;
      positions.push(x, y, z);
      seatedPositions.push(seatedWidth * sin, y - .115 * hip, seatedDepth * cos - .058 * hip);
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
  return { geometry, earWeights, seatedPositions: new THREE.Float32BufferAttribute(seatedPositions, 3) };
}

type Part = 'COAT' | 'COAT_OUTLINE' | 'LIMB' | 'TAIL' | 'OUTLINE';

function material(part: Part, palette: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const outline = part === 'OUTLINE' || part === 'COAT_OUTLINE';
  const coat = part === 'COAT' || part === 'COAT_OUTLINE';
  return new THREE.ShaderMaterial({
    defines: { [part]: 1, ...(outline ? { OUTLINE: 1 } : {}), ...(coat ? { SEATED_COAT: 1 } : {}) },
    uniforms: palette,
    side: outline ? THREE.BackSide : THREE.FrontSide,
    vertexShader: `
      #include <skinning_pars_vertex>
      attribute float along;
      #ifdef SEATED_COAT
        attribute vec3 seatedPosition, seatedNormal;
        uniform float uSeated;
      #endif
      varying vec3 vRest;
      varying float vAlong;
      void main() {
        vRest = position;
        vAlong = along;
        #include <skinbase_vertex>
        #include <begin_vertex>
        #ifdef SEATED_COAT
          transformed = mix(position, seatedPosition, uSeated);
        #endif
        #ifdef OUTLINE
          vec3 outlineNormal = normal;
          #ifdef SEATED_COAT
            outlineNormal = normalize(mix(normal, seatedNormal, uSeated));
          #endif
          #ifdef SEATED_COAT
            transformed += outlineNormal * 0.042;
          #else
            transformed += outlineNormal * 0.038;
          #endif
        #endif
        #include <skinning_vertex>
        #include <project_vertex>
        #if defined(OUTLINE) && defined(SEATED_COAT)
          // Keep the inflated hull behind the sharp ear joins without shrinking its silhouette.
          vec4 edgeDepth = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.075, 0.0));
          gl_Position.z = gl_Position.w * edgeDepth.z / edgeDepth.w;
        #endif
      }
    `,
    fragmentShader: `
      uniform vec3 uWhite, uBlue, uTailTip, uInk, uEye, uMouth, uBlush;
      uniform vec3 uFace;
      uniform int uExpression;
      uniform float uSeated;
      uniform int uFocusTongue;
      uniform sampler2D uFocusFace, uOutfitFace;
      uniform vec4 uOutfitOffset;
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
      #ifdef COAT
        ${hachiwareFaceShader}
      #endif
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
            // A tight tip opens into two shallow arcs that turn up at the ears.
            float front = smoothstep(-0.16, 0.18, vRest.z);
            float fringeX = abs(p.x + 0.026);
            float roundedTip = length(vec2(fringeX, 0.013)) - 0.013;
            float slope = clamp(roundedTip / 0.48, 0.0, 1.0);
            float fringe = 1.819 - 0.177 * (1.0 - pow(1.0 - slope, 2.4))
              + 0.088 * smoothstep(0.51, 0.80, fringeX);
            float nape = 1.652 + 0.077 * (1.0 - smoothstep(0.02, 0.49, x))
              + 0.068 * smoothstep(0.41, 0.83, x);
            float band = mix(nape, fringe, front);
            color = mix(color, uBlue, fill(band - p.y));
            color = mix(color, uInk, fill(abs(p.y - band) - 0.020));

            float face = fill(0.19 - vRest.z);
            bool idleSmile = uExpression == ${HACHIWARE_EXPRESSIONS.idleSmile};
            vec2 facePoint = p - uOutfitOffset.xy * vec2(0.003, -0.003);
            if (idleSmile) facePoint += vec2(0.044, facePoint.x * 0.027);
            float deskExpression = uExpression == ${HACHIWARE_EXPRESSIONS.focused} ? smoothstep(.22, .82, uSeated) : 0.0;
            if (uFocusTongue == 0 && uExpression != ${HACHIWARE_EXPRESSIONS.custom}) {
              float cheekX = idleSmile ? 0.475 : 0.515;
              float cheekY = idleSmile ? 1.333 : 1.268;
              vec2 cheek = vec2(facePoint.x - sign(facePoint.x) * cheekX, facePoint.y - cheekY);
              vec2 blush = vec2(abs(facePoint.x) - cheekX, cheek.y + (idleSmile ? cheek.x * 0.12 : 0.0));
              vec3 blushColor = idleSmile ? uBlush * vec3(0.94, 0.84, 0.89) : uBlush;
              float cheekMask = face * step(0.28, abs(facePoint.x));
              color = mix(color, blushColor, cheekMask * oval(blush, vec2(0.16, idleSmile ? 0.103 : 0.098)));
              // The comic hatch marks stay parallel on both cheeks, so they use
              // the signed x axis instead of the mirrored one.
              float marks = 0.0;
              for (int i = 0; i < 4; ++i) {
                float index = float(i);
                float offset = mix((index - 1.5) * .052, (index - 1.0) * .062, deskExpression);
                float opacity = i == 3 ? 1.0 - deskExpression : 1.0;
                vec2 q = cheek - vec2(offset, 0.0);
                if (idleSmile) {
                  q.y += index * 0.012 - 0.016;
                  q.x -= 6.5 * q.y * q.y;
                  float height = 0.041 - index * 0.004;
                  marks = max(marks, line(q, vec2(-0.025, -height), vec2(0.025, height), 0.012));
                } else {
                  marks = max(marks, opacity * line(q, vec2(-0.019, -0.040), vec2(0.019, 0.040), 0.012));
                }
              }
              color = mix(color, uInk, cheekMask * marks);
            }

            color = mix(color, paintHachiwareFace(color, facePoint, deskExpression), face);
          #endif
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function projectIntoBounds(point: THREE.Vector3, camera: THREE.Camera, bounds: HeadBounds): void {
  point.project(camera);
  const x = (point.x + 1) / 2;
  const y = (1 - point.y) / 2;
  bounds[0] = Math.min(bounds[0], x);
  bounds[1] = Math.min(bounds[1], y);
  bounds[2] = Math.max(bounds[2], x);
  bounds[3] = Math.max(bounds[3], y);
}

export class HachiwareModel3D {
  private screenshotCamera: HachiwareCamera3D | null = null;

  poseScreenshot(lift: number, press: number, flash: number): HachiwareCamera3D | null {
    if (lift > .005 && !this.screenshotCamera) {
      this.screenshotCamera = new HachiwareCamera3D();
      this.root.add(this.screenshotCamera.root);
    }
    this.screenshotCamera?.pose(lift, press, flash);
    return this.screenshotCamera;
  }

  readonly root = new THREE.Group();
  readonly head = new THREE.Bone();
  readonly coat: THREE.SkinnedMesh;
  private readonly outfitNeck = new THREE.Bone();
  readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48).scale(.34, .37, 1),
    new THREE.MeshBasicMaterial({ color: '#514337', opacity: .45, transparent: true, depthWrite: false }),
  );
  private outfitKey = 'classic';
  private mountedOutfitKey = 'classic';
  private activeOutfit?: LoadedHachiwareOutfit;
  private heldPropsHidden = false;
  private pawsBusy = false;
  private frontPawsVisible = true;
  private readonly outfitLoads = new Map<string, Promise<boolean>>();
  private readonly ears = [new THREE.Bone(), new THREE.Bone()];
  private readonly feet: THREE.Mesh[];
  private readonly arms: TaperTube3D[];
  private readonly limbMaterial: THREE.Material;
  private readonly tail: TaperTube3D;
  private readonly fromWorld = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly gestureArm = new THREE.QuadraticBezierCurve3();
  private readonly gripArm = new THREE.CubicBezierCurve3();
  private readonly gestureTail = new THREE.CatmullRomCurve3(HACHIWARE_TAIL.rest.map((p) => p.clone()));
  private readonly palette = {
    uWhite: { value: new THREE.Color() },
    uBlue: { value: new THREE.Color() },
    uTailTip: { value: new THREE.Color() },
    uInk: { value: new THREE.Color() },
    uEye: { value: new THREE.Color() },
    uMouth: { value: new THREE.Color() },
    uBlush: { value: new THREE.Color() },
    uFace: { value: new THREE.Vector3(1, 0, 0) },
    uExpression: { value: HACHIWARE_EXPRESSIONS.neutral as number },
    uSeated: { value: 0 },
    uFocusTongue: { value: HACHIWARE_FOCUS_EXPRESSIONS.none as number },
    uOutfitOffset: { value: new THREE.Vector4(0, 0, 0, 0) },
    uOutfitFace: { value: null as THREE.Texture | null },
    uFocusFace: { value: getHachiwareFocusFaceTexture() },
  };

  constructor(skin: CatSkinConfig, private readonly onOutfitReady?: () => void) {
    const outline = material('OUTLINE', this.palette);
    const { geometry: coat, earWeights, seatedPositions } = sculptCoat();
    const bones: number[] = [];
    const weights: number[] = [];
    const positions = coat.getAttribute('position');
    const seated = new THREE.BufferGeometry().setIndex(coat.index).setAttribute('position', seatedPositions);
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      const head = hachiwareHeadWeight(y);
      const ear = .78 * smoothstep(.025, .71, earWeights[i]);
      bones.push(0, 1, positions.getX(i) < 0 ? 2 : 3, 0);
      weights.push(1 - head, head - ear, ear, 0);
    }
    seated.computeVertexNormals();
    const seatedNormals = seated.getAttribute('normal');
    for (let i = 0; i < COAT_SIDES; i++) {
      seatedNormals.setXYZ(i, 0, -1, 0);
      seatedNormals.setXYZ(positions.count - 1 - i, 0, 1, 0);
    }
    coat.setAttribute('seatedPosition', seatedPositions);
    coat.setAttribute('seatedNormal', seatedNormals);
    coat.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
    coat.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));

    const base = new THREE.Bone();
    this.head.position.y = HEAD_PIVOT;
    base.add(this.head);
    for (const [i, ear] of this.ears.entries()) {
      ear.position.set((i === 0 ? -1 : 1) * EAR_X, 1.73 - HEAD_PIVOT, EAR_Z);
      this.head.add(ear);
    }
    this.head.add(this.outfitNeck);
    const skeleton = new THREE.Skeleton([base, this.head, ...this.ears, this.outfitNeck]);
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
    this.limbMaterial = parts;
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
      const arm = new TaperTube3D(ARM_SEGMENTS, 12, parts);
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

  get hasHeldProp(): boolean {
    return Boolean(this.activeOutfit?.heldProp);
  }

  get outfitPerformance() { return this.activeOutfit?.performance; }

  advanceOutfit(dt: number, ready: boolean): void {
    const performance = this.outfitPerformance;
    if (!performance?.cycles) return;
    const holding = this.activeOutfit?.standingPaws?.visible && this.activeOutfit.heldProp?.visible;
    performance.advance(dt, ready && (!performance.hasAction || !!holding));
  }

  setHeldPropsHidden(hidden: boolean): void {
    this.heldPropsHidden = hidden;
    this.syncHeldProp();
  }

  setPawsBusy(busy: boolean): void {
    if (busy === this.pawsBusy) return;
    this.pawsBusy = busy;
    this.syncHeldProp();
  }

  private syncHeldProp(): void {
    const heldProp = this.activeOutfit?.heldProp;
    const standingPaws = this.activeOutfit?.standingPaws;
    const emptyPaws = this.activeOutfit?.emptyPaws;
    const seated = this.palette.uSeated.value;
    if (heldProp) heldProp.visible = this.frontPawsVisible && !this.heldPropsHidden && !this.pawsBusy && seated < .99;
    // A pose is a complete pair of paws. Never draw it on top of the live arms.
    const pose = !this.pawsBusy && seated < .12 ? (heldProp?.visible ? standingPaws : emptyPaws) : undefined;
    if (standingPaws) standingPaws.visible = this.frontPawsVisible && pose === standingPaws;
    if (emptyPaws) emptyPaws.visible = this.frontPawsVisible && pose === emptyPaws;
    for (const arm of this.arms) arm.mesh.visible = this.frontPawsVisible && !pose;
    if (this.outfitPerformance?.active && !standingPaws?.visible) this.outfitPerformance.reset();
  }

  private mountOutfit(parts?: LoadedHachiwareOutfit): void {
    this.activeOutfit?.head?.removeFromParent();
    this.activeOutfit?.body?.removeFromParent();
    this.activeOutfit?.dispose?.();
    this.activeOutfit = parts;
    this.palette.uOutfitFace.value = parts?.faceAtlas ?? null;
    this.palette.uOutfitOffset.value.set(0, 0, 0, 0);
    if (parts?.head) this.head.add(parts.head);
    if (parts?.body) this.root.add(parts.body);
    for (const arm of this.arms) arm.mesh.material = parts?.sleeveMaterial ?? this.limbMaterial;
    for (const foot of this.feet) foot.material = parts?.bootMaterial ?? this.limbMaterial;
    this.applyOutfitSeat(this.palette.uSeated.value);
  }

  private applyOutfitSeat(amount: number): void {
    this.syncHeldProp();
    for (const { mesh, index } of this.activeOutfit?.seatMorphs ?? []) {
      mesh.morphTargetInfluences![index] = amount;
    }
  }

  setOutfit(selection?: string | null): boolean {
    const official = installedOutfit(selection);
    const key = official ? `${official.id}:${official.sha256}` : 'classic';
    if (key === this.outfitKey) return false;
    if (official) {
      void this.loadOutfit(selection).catch((error) => console.warn('无法穿戴装扮', error));
      return false;
    }
    this.outfitKey = this.mountedOutfitKey = key;
    this.mountOutfit();
    return true;
  }

  async loadOutfit(selection?: string | null, read?: OutfitModelReader): Promise<boolean> {
    const official = installedOutfit(selection);
    const key = official ? `${official.id}:${official.sha256}` : 'classic';
    this.outfitKey = key;
    if (key === this.mountedOutfitKey) return false;
    if (!official) {
      this.mountedOutfitKey = key;
      this.mountOutfit();
      return true;
    }
    const existing = this.outfitLoads.get(key);
    if (existing) return existing;
    const pending = loadOfficialOutfit(official, this.coat.skeleton, this.outfitNeck, read).then((parts) => {
      if (this.outfitKey !== key) {
        parts.dispose?.();
        return false;
      }
      this.mountOutfit(parts);
      this.mountedOutfitKey = key;
      this.onOutfitReady?.();
      return true;
    }).catch((error) => {
      if (this.outfitKey === key) this.outfitKey = this.mountedOutfitKey;
      throw error;
    }).finally(() => {
      this.outfitLoads.delete(key);
    });
    this.outfitLoads.set(key, pending);
    return pending;
  }

  poseHead(
    bend: { x: number; z: number; squash: number },
    rotation: { pitch: number; yaw: number; roll: number },
    sleep: number,
  ): void {
    this.head.position.set(bend.x * 0.63, HEAD_PIVOT + SEATED_HEAD_LIFT * this.palette.uSeated.value -
      sleep * 0.14 - bend.squash * 0.12, bend.z * 0.60);
    this.head.rotation.set(rotation.pitch, rotation.yaw, rotation.roll, 'YXZ');
  }

  poseFace(expression: HachiwareExpression, open: number, gazeX: number, gazeY: number, cross: number,
    earState: number, focusTongue: HachiwareFocusExpression = HACHIWARE_FOCUS_EXPRESSIONS.none): void {
    // Keep the outfit's face through actions. Eye closure still follows the
    // requested action, and the desk tongue texture must not replace the face.
    const cycle = this.outfitPerformance;
    const override = cycle?.cycles ? cycle.face : this.activeOutfit?.expression;
    const face = override ?? expression;
    const layout = override && cycle;
    this.palette.uOutfitOffset.value.set(layout?.offset[0] ?? 0, layout?.offset[1] ?? 0,
      layout?.eyeOffset[0] ?? 0, layout?.eyeOffset[1] ?? 0);
    this.palette.uExpression.value = HACHIWARE_EXPRESSIONS[face];
    this.palette.uFace.value.set(expression === 'privacy' || expression === 'sleepy' ? 0 : open, gazeX, gazeY);
    this.palette.uFocusTongue.value = face === 'focused' ? focusTongue : HACHIWARE_FOCUS_EXPRESSIONS.none;
    for (const [index, ear] of this.ears.entries()) {
      const side = index === 0 ? -1 : 1;
      ear.rotation.z = side * (earState * .22 - cross * .26);
    }
  }

  setSeatedPose(amount: number): void {
    this.palette.uSeated.value = amount;
    // The seated garment morph already places the neckline at its raised height.
    this.outfitNeck.position.y = -SEATED_HEAD_LIFT * amount;
    this.applyOutfitSeat(amount);
    this.shadow.material.opacity = .45 * (1 - amount);
  }

  cheekSupportWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.head.localToWorld(out.set(.78, -.24, .44));
  }

  projectHead(camera: THREE.Camera): HeadBounds {
    this.root.updateWorldMatrix(true, false);
    this.coat.updateMatrixWorld(true);
    const bounds: HeadBounds = [Infinity, Infinity, -Infinity, -Infinity];
    const positions = this.coat.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i += 3) {
      if (positions.getY(i) < .80) continue;
      this.coat.getVertexPosition(i, this.point).applyMatrix4(this.coat.matrixWorld);
      projectIntoBounds(this.point, camera, bounds);
    }
    return bounds;
  }

  // Edge peek crops and camera-fits the whole outfit silhouette (headwear plus
  // body-mounted props such as wands and wings), not just the head group.
  projectOutfitBounds(camera: THREE.Camera): HeadBounds | undefined {
    const outfit = this.activeOutfit;
    const propBounds = outfit?.heldProp?.visible ? outfit.heldPropBounds : undefined;
    if (!outfit || (!outfit.headBounds && !outfit.bodyBounds && !propBounds)) return;
    const bounds: HeadBounds = [Infinity, Infinity, -Infinity, -Infinity];
    const projectBox = (box: THREE.Box3, space: THREE.Object3D) => {
      if (box.isEmpty()) return;
      for (const x of [box.min.x, box.max.x]) {
        for (const y of [box.min.y, box.max.y]) {
          for (const z of [box.min.z, box.max.z]) {
            this.point.set(x, y, z).applyMatrix4(space.matrixWorld);
            projectIntoBounds(this.point, camera, bounds);
          }
        }
      }
    };
    if (outfit.headBounds) {
      this.head.updateWorldMatrix(true, false);
      projectBox(outfit.headBounds, this.head);
    }
    if (outfit.bodyBounds || propBounds) {
      this.root.updateWorldMatrix(true, false);
      if (outfit.bodyBounds) projectBox(outfit.bodyBounds, this.root);
      if (propBounds) projectBox(propBounds, this.root);
    }
    return bounds;
  }

  poseFeet(stride: number, gait: number, lift = 0): void {
    const seated = this.palette.uSeated.value;
    for (const [i, foot] of this.feet.entries()) {
      const side = i === 0 ? -1 : 1;
      const step = Math.sin(stride + i * Math.PI);
      foot.position.set(
        side * mix(.109, .17, seated),
        mix(.095, .08, seated) + .16 * gait * Math.max(0, step) + .06 * lift,
        mix(.107, .36, seated) + .19 * gait * Math.cos(stride + i * Math.PI) - .10 * lift,
      );
      foot.rotation.x = .46 * gait * step + .30 * lift - .43 * seated;
    }
  }

  get peekPawColor(): string | undefined {
    const sleeve = this.activeOutfit?.sleeveMaterial;
    return sleeve && `#${sleeve.color.getHexString()}`;
  }

  setFrontPawsVisible(visible: boolean): void {
    if (this.frontPawsVisible === visible) return;
    this.frontPawsVisible = visible;
    this.syncHeldProp();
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

  // A cubic keeps the elbow clear of the skirt while the wrist curls around the prop.
  private poseDressArm(index: number, grip?: THREE.Vector3, wand = false): void {
    const side = index ? 1 : -1;
    const { v0: shoulder, v1: elbow, v2: wrist, v3: tip } = this.gripArm;
    shoulder.set(side * .51, .79, .15);
    if (grip) {
      // Wrap the right paw around the plunger and support the barrel with the left.
      elbow.set(index ? .99 : -.785, .54, .615);
      wrist.set(index ? .062 : -.235, -.223, index ? .24 : .059);
      tip.copy(grip);
    } else if (wand) {
      // The original wands share a handle position and predate explicit grip points.
      elbow.set(-.428, .498, .566);
      wrist.set(.18, -.201, .161);
      tip.set(-.817, .814, .38);
    } else {
      elbow.set(side * .74, .754, .384);
      wrist.set(side * .665, .616, .55);
      tip.set(side * .515, .515, .663);
      return;
    }
    // Only the grip follows the rigid head transform. The shoulder stays on the dress.
    tip.y -= HEAD_PIVOT;
    tip.applyQuaternion(this.head.quaternion).add(this.head.position);
    wrist.add(tip);
  }

  updateArm(index: number, point: (u: number, out: THREE.Vector3) => void, worldSpace = true): void {
    if (worldSpace) this.fromWorld.copy(this.root.matrixWorld).invert();
    const outfit = this.activeOutfit;
    const sleeved = Boolean(outfit?.sleeveMaterial);
    const visible = outfit?.heldProp?.visible;
    const grip = visible ? outfit?.grips?.[index] : undefined;
    const bounds = outfit?.heldPropBounds;
    const wand = !outfit?.grips && bounds && bounds.max.x < 0 && bounds.containsPoint(WAND_HANDLE);
    const dress = sleeved && (wand || Boolean(outfit?.grips));
    // Blend the sleeve profile and path together. Typing and busy paws keep their original geometry.
    const weight = !this.pawsBusy && (dress || grip) ? 1 - smoothstep(0, .55, this.palette.uSeated.value) : 0;
    if (weight > 0) this.poseDressArm(index, grip, visible && wand && index === 0);
    this.arms[index].update((u, out) => {
      point(u, out);
      if (worldSpace) out.applyMatrix4(this.fromWorld);
      if (weight > 0) {
        // Sample the end cap by angle to keep the outline round at thumbnail scale.
        const t = u <= 1 - PAW_CAP ? u : 1 - PAW_CAP + PAW_CAP * Math.sin(pawCapAngle(u));
        out.lerp(this.gripArm.getPoint(t, this.point), weight);
      }
    }, (u) => {
      if (!sleeved) return .077 * roundedEnd(u, .71);
      const sleeve = mix(.15, .102, u) * roundedEnd(u, .83);
      return weight > 0 ? mix(sleeve, mix(.078, .07, u) * Math.cos(pawCapAngle(u)), weight) : sleeve;
    });
    this.arms[index].mesh.geometry.computeVertexNormals();
  }

  updateTail(point: (u: number, out: THREE.Vector3) => void, worldSpace = true): void {
    if (worldSpace) {
      this.root.updateWorldMatrix(true, false);
      this.fromWorld.copy(this.root.matrixWorld).invert();
    }
    this.tail.update((u, out) => {
      point(u, out);
      if (worldSpace) out.applyMatrix4(this.fromWorld);
    }, (u) => mix(.044, .073, smoothstep(.30, .81, u)) * roundedEnd(u, .85));
    this.tail.mesh.geometry.computeVertexNormals();
  }
}

function pawCapAngle(u: number): number {
  return Math.max(0, u - (1 - PAW_CAP)) / PAW_CAP * Math.PI / 2;
}

function roundedEnd(u: number, capStart: number): number {
  const cap = Math.max(0, (u - capStart) / (1 - capStart));
  return Math.sqrt(Math.max(0, 1 - cap * cap));
}
