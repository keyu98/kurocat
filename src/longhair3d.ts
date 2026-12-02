import * as THREE from 'three';
import type { CatSkinConfig } from './catSkins';
import { clamp, mergeStaticGeometries, smoothstep, TaperTube3D } from './keyboard3d';
import { preserveCarriedHeadSize } from './petPickup3d';
import { alignTudouMuzzle, attachTudouReference } from './tudouReference3d';
import type { HeadBounds } from './screenEdgePeek';

const HEAD_Y = 0.125;
const HEAD_Z = 0.055;
const HEAD_XR = 0.675;
const HEAD_YR = 0.53;
const TUDOU_CROWN_YR = 0.50;
const HEAD_ZR = 0.505;
const NOSE_Y = -0.102;
const HEAD_DROP = 0.025;
const HEAD_FORWARD = 0.025;
const HEAD_SCALE = new THREE.Vector3(0.79, 0.77, 0.94);
// Proportions taken from art-guide-v2: wide lower cheeks, a low crown and
// a chin nestled into the chest, rather than a sphere perched on an egg.
const TUDOU_HEAD_SCALE = new THREE.Vector3(0.83, 1.05, 1.20);
const TUDOU_HEAD_DROP = 0.15;
const TUDOU_HEAD_FORWARD = 0.09;
const TUDOU_RUFF_BASE = 0.93;
// The throat and nape join while the head still has volume; the side cheeks
// keep a lower, rounded edge instead of turning the whole neck into a cylinder.
const TUDOU_FACE_BASE = 1.33;
const TUDOU_CHEEK_BASE = 1.22;
const TUDOU_EYE = { x: 0.250, y: 0.165, rx: 0.165, ry: 0.135 };
const TUDOU_NOSE_Y = 0.025;
// Muzzle volume belongs to the continuous face. Separate pad spheres and an
// outline around them made the reference's soft white cheeks look layered.
const TUDOU_MUZZLE = { y: TUDOU_NOSE_Y - 0.048 };
const TORSO_HEIGHT = 1.46;
const RUFF_BASE = 1.045;
const FACE_BASE = 1.371;
const COAT_SIDES = 64;

function tuft(y: number, root: number, tip: number, softness = 0.11): number {
  return smoothstep(tip - softness, tip, y) * (1 - smoothstep(tip, root, y));
}

function cheekWidth(latitude: number, shorthair = false): number {
  if (shorthair) return 1
    + 0.085 * Math.exp(-(((latitude - 0.28) / 0.38) ** 2))
    + 0.25 * Math.exp(-(((latitude + 0.30) / 0.45) ** 2))
    + 0.30 * Math.exp(-(((latitude + 0.60) / 0.32) ** 2));
  const jowl = (latitude + 0.46) / 0.405;
  const lowerCheek = (latitude + 0.66) / 0.245;
  return 1
    + 0.205 * Math.exp(-jowl * jowl)
    + 0.275 * Math.exp(-lowerCheek * lowerCheek)
    + 0.067 * tuft(latitude, 0.13, -0.43, 0.19)
    + 0.058 * tuft(latitude, -0.22, -0.61, 0.17)
    + 0.048 * tuft(latitude, -0.46, -0.77, 0.15);
}

function faceRelief(x: number, y: number, depth: number, shorthair = false): number {
  const left = (x + 0.092) / (shorthair ? 0.14 : 0.108);
  const right = (x - 0.092) / (shorthair ? 0.14 : 0.108);
  const vertical = (y - (shorthair ? TUDOU_MUZZLE.y : -0.158)) / (shorthair ? 0.105 : 0.087);
  const muzzle = (shorthair ? 0.012 : 0.051) * (Math.exp(-left * left) + Math.exp(-right * right)) * Math.exp(-vertical * vertical);
  // Broader pads below the eyes give the developed jowls depth in profile.
  const cheekX = (Math.abs(x) - 0.47) / 0.183;
  const cheekY = (y + (shorthair ? 0.03 : 0.145)) / 0.151;
  const cheek = (shorthair ? 0.040 : 0.087) * Math.exp(-cheekX * cheekX - cheekY * cheekY);
  const bridgeX = x / 0.31;
  const bridgeY = (y - (shorthair ? TUDOU_NOSE_Y - 0.005 : -0.108)) / 0.167;
  const snout = (shorthair ? 0.004 : 0.027) * Math.exp(-bridgeX * bridgeX - bridgeY * bridgeY);
  const forehead = (shorthair ? 0.008 : 0.031) * smoothstep(-0.010, 0.32, y);
  // The British Shorthair chin follows the head envelope. A large independent
  // bulge here previously extended the entire lower face into a beak in profile.
  const chin = shorthair ? 0.035 * Math.exp(-(((y + 0.18) / 0.14) ** 2))
    * (1 - smoothstep(0.25, 0.60, Math.abs(x))) : 0;
  return (muzzle + cheek + snout + chin - forehead) * smoothstep(0.10, 0.55, depth);
}

function ruffSpread(y: number, shorthair = false): number {
  if (shorthair) return 0;
  // Give the white fur below the cheeks a continuous width into the chest.
  return 0.074 * smoothstep(-0.526, -0.335, y) * (1 - smoothstep(-0.290, -0.144, y));
}

function faceZ(x: number, y: number, shorthair = false): number {
  const v = (y - HEAD_Y) / (shorthair && y > HEAD_Y ? TUDOU_CROWN_YR : HEAD_YR);
  const ring = Math.sqrt(Math.max(0, 1 - v * v));
  const width = HEAD_XR * cheekWidth(v, shorthair) * ring + ruffSpread(y, shorthair) / HEAD_SCALE.x;
  const u = x / Math.max(0.001, width);
  const depth = ring * Math.sqrt(Math.max(0, 1 - u * u));
  return HEAD_Z + HEAD_ZR * depth + faceRelief(x, y, depth, shorthair);
}

function makeCoatGeometry(
  radiusAtHeight: (height: number) => number,
  depthRatio: number,
  headCenter: number,
  shorthair = false,
): THREE.BufferGeometry {
  const headScale = shorthair ? TUDOU_HEAD_SCALE : HEAD_SCALE;
  const headForward = shorthair ? TUDOU_HEAD_FORWARD : HEAD_FORWARD;
  const ruffBase = shorthair ? TUDOU_RUFF_BASE : RUFF_BASE;
  const faceBase = shorthair ? TUDOU_FACE_BASE : FACE_BASE;
  // The guide has a seated pear with low hips and a broad, nearly level base.
  if (shorthair) radiusAtHeight = (height) => 0.88
    * Math.sqrt(Math.max(0, 1 - ((height - 0.52) / 0.80) ** 2))
    * smoothstep(0, 0.075, height);
  const rings = 86;
  const sides = COAT_SIDES;
  const crown = headCenter + headScale.y * (HEAD_Y + (shorthair ? TUDOU_CROWN_YR : HEAD_YR));
  const position: number[] = [];
  const coatPosition: number[] = [];
  const facePosition: number[] = [];
  const neckDepth: number[] = [];
  const indices: number[] = [];
  const derivativeStep = 0.008;

  const torsoRing = (height: number, aroundX: number, aroundZ: number, radius: number) => {
    const y = clamp(2 * height / TORSO_HEIGHT - 1, -1, 1);
    const ring = Math.sqrt(1 - y * y);
    const x = aroundX * ring;
    const z = aroundZ * ring;
    const spread = Math.abs(Math.atan2(aroundX, aroundZ));
    const tip = 0.15 + 0.27 * Math.sin(spread) + 0.10 * Math.cos(spread * 9.0 - 0.65);
    const ruff = shorthair ? 0 : tuft(y, 0.88, tip, 0.18) * smoothstep(-0.46, 0.42, z);
    const flank = shorthair ? 0 : tuft(y, 0.38, -0.14 + 0.075 * Math.cos(spread * 12.0), 0.14)
      * smoothstep(0.42, 0.9, Math.abs(x));
    const hipWidth = shorthair ? 1 : 0.965 + 0.035 * smoothstep(0.43, RUFF_BASE, height);
    const sideDepth = (shorthair ? 0.88 : depthRatio) * (1 - 0.068 * smoothstep(0.10, 0.90, -aroundZ));
    const chestX = Math.abs(aroundX * radius);
    const chestRidge = shorthair ? 0.045
      * Math.exp(-(((chestX - (0.17 + 0.10 * smoothstep(0.2, 1.1, height))) / 0.105) ** 2))
      * smoothstep(0.10, 0.36, height) * (1 - smoothstep(0.9, 1.18, height))
      * smoothstep(0.2, 0.95, aroundZ) : 0;
    return {
      x: aroundX * radius * hipWidth * (1 + 0.12 * ruff + 0.04 * flank),
      z: aroundZ * radius * sideDepth + 0.075 * ruff - 0.035 + chestRidge,
      coatX: x * (1.045 - 0.13 * y + 0.24 * ruff + 0.070 * flank),
      coatY: y,
      coatZ: z * (1 - 0.07 * y) + 0.21 * ruff,
    };
  };

  const faceRing = (height: number, aroundX: number, aroundZ: number) => {
    const y = (height - headCenter) / headScale.y;
    const latitude = clamp((y - HEAD_Y) / (shorthair && y > HEAD_Y ? TUDOU_CROWN_YR : HEAD_YR), -1, 1);
    const ring = Math.sqrt(1 - latitude * latitude);
    const x = aroundX * ring * HEAD_XR * cheekWidth(latitude, shorthair);
    const surfaceX = x + aroundX * ruffSpread(y, shorthair) / headScale.x;
    const depth = aroundZ * ring;
    const nape = (shorthair ? 0.35 : 1) * ring * smoothstep(0.10, 0.96, -aroundZ)
      * (0.040 + 0.084 * (1 - smoothstep(1.42, 1.75, height)));
    return {
      x: x * headScale.x,
      z: headForward + (HEAD_Z + depth * HEAD_ZR + faceRelief(surfaceX, y, depth, shorthair)) * headScale.z - nape,
    };
  };

  const ruffRadius = radiusAtHeight(ruffBase);
  const priorRadius = radiusAtHeight(ruffBase - derivativeStep);
  const directions = Array.from({ length: sides }, (_, side) => {
    const angle = 2 * Math.PI * side / sides;
    const x = Math.sin(angle);
    const z = Math.cos(angle);
    const join = shorthair ? TUDOU_CHEEK_BASE + (faceBase - TUDOU_CHEEK_BASE)
      * smoothstep(0, 0.65, Math.abs(z)) : faceBase;
    const jointLength = join - ruffBase;
    const a = torsoRing(ruffBase, x, z, ruffRadius);
    const prior = torsoRing(ruffBase - derivativeStep, x, z, priorRadius);
    const d = faceRing(join, x, z);
    const after = faceRing(join + derivativeStep, x, z);
    const tangentScale = jointLength / (3 * derivativeStep);
    return {
      x, z, a, d, join,
      b: { x: a.x + (a.x - prior.x) * tangentScale, z: a.z + (a.z - prior.z) * tangentScale },
      c: { x: d.x - (after.x - d.x) * tangentScale, z: d.z - (after.z - d.z) * tangentScale },
    };
  });

  // Sample open rings from the seated tabby profile into the longhair cheeks.
  // Every ring shares its vertices with the next, including the two end caps.
  for (let row = 0; row <= rings; row++) {
    const height = crown * (1 - Math.cos(Math.PI * row / rings)) * 0.5;
    const torsoRadius = radiusAtHeight(Math.min(height, TORSO_HEIGHT));
    const headY = (height - headCenter) / headScale.y;
    const throatFade = Math.pow(1 - smoothstep(1.267, 1.409, height), 0.55);
    const throat = 0.139 * smoothstep(1.0, 1.245, height) * throatFade;
    const nape = 0.085 * smoothstep(1.126, 1.314, height) * (1 - smoothstep(1.327, 1.475, height));
    const pole = row === 0 || row === rings;
    for (let side = 0; side < (pole ? 1 : sides); side++) {
      const direction = directions[side];
      const t = clamp((height - ruffBase) / (direction.join - ruffBase), 0, 1);
      const s = 1 - t;
      const torso = torsoRing(height, direction.x, direction.z, torsoRadius);
      let p: { x: number; z: number };
      if (height <= ruffBase) {
        p = torso;
      } else if (height >= direction.join) {
        p = faceRing(height, direction.x, direction.z);
      } else {
        // The cubic matches the flank and cheek tangents instead of folding at the join.
        const { a, b, c, d } = direction;
        const ruff = (shorthair ? 0 : 0.043) * 28 * t * t * t * s * s;
        p = {
          x: s * s * s * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t * t * t * d.x
            + ruff * direction.x,
          z: s * s * s * a.z + 3 * s * s * t * b.z + 3 * s * t * t * c.z + t * t * t * d.z,
        };
      }
      const x = p.x + direction.x * ruffSpread(headY, shorthair);
      position.push(x, height, p.z);
      coatPosition.push(torso.coatX, torso.coatY, torso.coatZ);
      facePosition.push(x / headScale.x, headY, (p.z - headForward) / headScale.z);
      const front = Math.max(0, direction.z);
      const back = Math.max(0, -direction.z);
      neckDepth.push(front * front * throat - back * back * nape);
    }
  }

  const crownIndex = position.length / 3 - 1;
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    indices.push(0, 1 + next, 1 + side);
    for (let row = 0; row < rings - 2; row++) {
      const lower = 1 + row * sides;
      const upper = lower + sides;
      indices.push(lower + side, lower + next, upper + side, lower + next, upper + next, upper + side);
    }
    indices.push(crownIndex - sides + side, crownIndex - sides + next, crownIndex);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('coatPosition', new THREE.Float32BufferAttribute(coatPosition, 3));
  geometry.setAttribute('facePosition', new THREE.Float32BufferAttribute(facePosition, 3));
  geometry.setAttribute('neckDepth', new THREE.Float32BufferAttribute(neckDepth, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function sculptMaterial(part: 'COAT' | 'EAR' | 'LIMB' | 'SOLID', shorthair = false, wandRig = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: { [part]: 1, ...(shorthair ? { TUDOU: 1 } : {}), ...(wandRig ? { WAND_RIG: 1 } : {}) },
    uniforms: {
      uCream: { value: new THREE.Color() },
      uGinger: { value: new THREE.Color() },
      uMark: { value: new THREE.Color() },
      uRuff: { value: new THREE.Color() },
      ...(wandRig ? { uWandSpine: { value: new THREE.Vector3() } } : {}),
      ...(part === 'COAT' ? {
        uFlank: { value: new THREE.Color() },
        uOrange: { value: new THREE.Color() },
        uTail: { value: new THREE.Color() },
        uTorsoPose: { value: new THREE.Matrix4() },
        uHeadPose: { value: new THREE.Matrix4() },
        uSquash: { value: 0 },
        uNeckBase: { value: RUFF_BASE },
        uNeckFill: { value: 0.12 },
      } : {}),
    },
    vertexShader: `
      #ifdef COAT
        attribute vec3 coatPosition;
        attribute vec3 facePosition;
        attribute float neckDepth;
        uniform mat4 uTorsoPose, uHeadPose;
        uniform float uSquash, uNeckBase, uNeckFill;
        #ifdef WAND_RIG
          uniform vec3 uWandSpine;
        #endif
        varying vec3 vFace;
        varying float vHeadMix;
        #ifdef TUDOU
          varying vec3 vRestPosition, vRestNormal;
        #endif
      #endif
      #if defined(LIMB) && defined(TUDOU)
        attribute vec3 referencePosition;
        attribute float referenceWeight;
        varying vec3 vRestPosition;
        varying float vReferenceWeight;
      #endif
      varying vec3 vLocation, vNormal, vView;
      varying vec2 vWorldXY;
      void main() {
        vec4 posed = vec4(position, 1.0);
        vec3 posedNormal = normal;
        #if defined(LIMB) && defined(TUDOU)
          vRestPosition = referencePosition;
          vReferenceWeight = referenceWeight;
        #endif
        #ifdef COAT
          #ifdef TUDOU
            vRestPosition = position;
            vRestNormal = normal;
          #endif
          vLocation = coatPosition;
          vFace = facePosition;
          vHeadMix = smoothstep(${shorthair ? '1.08, 1.22' : '1.285, 1.403'}, position.y);
          float bend = smoothstep(uNeckBase, ${shorthair ? TUDOU_FACE_BASE : FACE_BASE}, position.y);
          vec4 torso = uTorsoPose * posed;
          torso.y *= 1.0 - uSquash * smoothstep(0.18, 1.98, position.y);
          #ifdef WAND_RIG
            // Reorient the cross-sections of the seated coat along the quadruped spine.
            // Leave the face on its own rig so its shape does not follow the trunk.
            float along = clamp(position.y / 1.25, 0.0, 1.0);
            float width = mix(0.96, 0.83, smoothstep(0.15, 0.66, along));
            float depth = 1.11 + uWandSpine.z;
            vec3 standing = vec3(position.x * width,
              0.54 + 0.11 * along - position.z * 0.69 + uWandSpine.y * sin(3.14159 * along),
              (position.y - 0.64) * depth);
            torso.xyz = mix(torso.xyz, standing, uWandSpine.x);
            vec3 standingNormal = vec3(normal.x / width, -normal.z / 0.69,
              (normal.y + 0.13 * normal.z) / depth);
            posedNormal = mix(posedNormal, standingNormal, uWandSpine.x);
            bend = mix(bend, smoothstep(${shorthair ? '0.96' : '1.02'},
              ${shorthair ? '1.33' : '1.37'}, position.y), uWandSpine.x);
          #endif
          posed = mix(torso, uHeadPose * posed, bend);
          posed.z += neckDepth * uNeckFill;
          posedNormal = mix(mat3(uTorsoPose) * posedNormal, mat3(uHeadPose) * normal, bend);
        #else
          vLocation = position;
        #endif
        vWorldXY = (modelMatrix * posed).xy;
        vNormal = normalMatrix * posedNormal;
        vec4 mv = modelViewMatrix * posed;
        vView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uCream, uGinger, uMark, uRuff;
      #ifdef COAT
        uniform vec3 uFlank, uOrange, uTail;
        varying vec3 vFace;
        varying float vHeadMix;
        #ifdef TUDOU
          uniform sampler2D uReferenceTexture;
          uniform mat4 uReferenceFront, uReferenceQuarter;
          uniform vec4 uReferenceFrontUv, uReferenceQuarterUv;
          uniform vec2 uReferenceMuzzleFrontOffset, uReferenceMuzzleQuarterOffset;
          uniform float uReferenceReady;
          varying vec3 vRestPosition, vRestNormal;
        #endif
      #endif
      #if defined(LIMB) && defined(TUDOU)
        uniform sampler2D uReferenceTexture;
        uniform mat4 uReferenceFront, uReferenceQuarter;
        uniform vec4 uReferenceFrontUv, uReferenceQuarterUv;
        uniform float uReferenceReady;
        varying vec3 vRestPosition;
        varying float vReferenceWeight;
      #endif
      varying vec3 vLocation, vNormal, vView;
      varying vec2 vWorldXY;

      float oval(vec2 p, vec2 center, vec2 size) {
        return 1.0 - smoothstep(0.89, 1.05, length((p - center) / size));
      }

      float furLock(vec2 p, vec2 root, vec2 tip, float bend, float softWidth) {
        float t = clamp((p.y - root.y) / (tip.y - root.y), 0.0, 1.0);
        float sweep = mix(root.x, tip.x, t) + bend * sin(3.14159 * t);
        float taper = sin(3.14159 * t);
        return taper * (1.0 - smoothstep(0.0, softWidth * (0.2 + 0.8 * taper), abs(p.x - sweep)));
      }

      float falloff(float delta, float width) {
        float t = delta / width;
        return exp(-t * t);
      }

      #if (defined(COAT) || defined(LIMB)) && defined(TUDOU)
      vec4 referenceSample(mat4 projector, vec4 mapping, vec2 range) {
        vec4 projected = projector * vec4(vRestPosition, 1.0);
        vec2 uv = projected.xy / projected.w * mapping.xy + mapping.zw;
        #ifdef COAT
          float muzzleRegion = oval(vFace.xy, vec2(0.0, ${TUDOU_NOSE_Y}), vec2(0.24, 0.19));
          uv += (range.x < 0.5 ? uReferenceMuzzleFrontOffset : uReferenceMuzzleQuarterOffset) * muzzleRegion;
        #endif
        vec4 color = texture2D(uReferenceTexture, uv);
        #ifdef COAT
          // Retain the original muzzle's ivory gradients and single soft edge.
          // The reference's mouth stays on this same face surface. Remove only
          // the baked nose, which has one small physical button in front.
          bool frontView = range.x < 0.5;
          vec2 sourcePixel = uv * vec2(1774.0, 887.0);
          sourcePixel.y = 887.0 - sourcePixel.y;
          vec2 inkCenter = frontView ? vec2(425.0, 358.0) : vec2(1080.0, 346.0);
          vec2 inkSize = frontView ? vec2(21.0, 11.0) : vec2(18.0, 11.0);
          float ink = oval(sourcePixel, inkCenter, inkSize);
          vec2 cleanPixel = frontView ? vec2(400.0, 363.0) : vec2(1105.0, 358.0);
          vec3 ivory = texture2D(uReferenceTexture, vec2(cleanPixel.x / 1774.0, 1.0 - cleanPixel.y / 887.0)).rgb;
          color.rgb = mix(color.rgb, ivory, ink);
        #endif
        color.a *= step(range.x, uv.x) * step(uv.x, range.y)
                 * step(0.05, uv.y) * step(uv.y, 0.95);
        return color;
      }
      #endif

      void main() {
        vec3 color = uCream;
        #ifdef COAT
          vec3 p = vFace;
          // The orange cheeks sweep down outside each eye, leaving ivory beneath the lower lids.
          float x = abs(p.x + 0.008 * sin(13.0 * p.y));
          float front = smoothstep(0.11, 0.30, p.z);
          #ifdef TUDOU
          // The guide's white lower third wraps around both cheeks into the
          // chin. It is a coat boundary, not a little oval stuck on the nose.
          float cheekFront = smoothstep(-0.20, 0.24, p.z);
          // The white muzzle wraps under the chin, not around the occiput.
          // Keep the rear head blue-gray so it flows into the nape and back.
          float cheekEdge = mix(-0.42, 0.100 + 0.014 * cos(13.0 * p.x) + 0.003 * sin(35.0 * p.x)
                                      - 0.090 * smoothstep(0.30, 0.65, abs(p.x)), cheekFront);
          float muzzle = 1.0 - smoothstep(cheekEdge - 0.034, cheekEdge + 0.034, p.y);
          float bridge = oval(p.xy, vec2(-0.048, 0.120), vec2(0.044, 0.130)) * front;
          float jaw = max(muzzle, bridge);
          float eyeL = length((p.xy - vec2(-${TUDOU_EYE.x}, ${TUDOU_EYE.y})) / vec2(${TUDOU_EYE.rx}, ${TUDOU_EYE.ry}));
          float eyeR = length((p.xy - vec2(${TUDOU_EYE.x}, ${TUDOU_EYE.y})) / vec2(${TUDOU_EYE.rx}, ${TUDOU_EYE.ry}));
          // The baked eyes are masked out for the animated eyes. Continue the
          // blue-gray coat beneath that mask; white jaw paint here used to
          // reveal a separate pale crescent below each lower lid.
          float eyeBacking = 1.0 - smoothstep(1.05, 1.45, min(eyeL, eyeR));
          jaw *= 1.0 - eyeBacking;
          color = mix(uGinger, uRuff, jaw);
          vec2 fleck = vec2(p.x + 0.007 * sin(43.0 * p.y), p.y);
          float diamond = abs((fleck.x - 0.003) / 0.055) + abs((fleck.y - 0.535) / 0.085);
          float forehead = (1.0 - smoothstep(0.77, 1.08, diamond)) * front;
          color = mix(color, uOrange, forehead);
          // The iris supplies its own rim. Extra contact rings on the coat
          // would turn the removed white crescent into another visible outline.
          vec2 sweep = vec2(abs(p.x), p.y);
          float cheekFlow = furLock(sweep, vec2(0.44, 0.39), vec2(0.47, 0.14), -0.055, 0.10);
          color *= 1.0 - 0.035 * cheekFlow * (1.0 - jaw) * front;
          vec3 faceColor = color;
          p = vLocation;
          // Blue-gray saddle, rump and flanks surround a broad white chest.
          float sideBack = smoothstep(0.08, 0.30, -p.z + 1.05 * abs(p.x));
          float saddle = sideBack * smoothstep(-0.95, -0.68, p.y);
          color = mix(uCream, uFlank, saddle);
          vec2 patchUv = vec2(p.x + 0.045 * sin(11.0 * p.y), p.y + 0.04 * sin(13.0 * p.x));
          float orange = oval(patchUv, vec2(-0.77, 0.40), vec2(0.28, 0.27));
          orange = max(orange, oval(patchUv, vec2(0.86, -0.30), vec2(0.34, 0.37)));
          orange = max(orange, oval(patchUv, vec2(0.20, -0.30), vec2(0.30, 0.22)));
          orange = max(orange, oval(patchUv, vec2(-0.43, -0.62), vec2(0.23, 0.17)));
          orange = max(orange, oval(patchUv, vec2(0.38, 0.58), vec2(0.22, 0.20)));
          color = mix(color, uOrange, orange * saddle);
          float bib = smoothstep(0.20, 0.65, p.z) * (1.0 - smoothstep(0.50, 0.88, abs(p.x)));
          color = mix(color, uRuff, bib);
          float folds = furLock(vec2(abs(p.x), p.y), vec2(0.17, 0.59), vec2(0.26, -0.56), -0.073, 0.058);
          color *= 1.0 - 0.085 * folds * smoothstep(0.45, 0.82, p.z);
          color = mix(color, faceColor, vHeadMix);
          #else
          float faceEdge = -0.054 + 0.063 * falloff(x - 0.28, 0.160)
                                 - 0.048 * falloff(x - 0.640, 0.140);
          faceEdge += 0.009 * (sin(48.0 * p.x) + 0.48 * sin(89.0 * p.x));
          float napeEdge = -0.24 - 0.071 * falloff(p.x + 0.050, 0.21) + 0.058 * sin(10.0 * p.x);
          float gingerEdge = mix(napeEdge, faceEdge, smoothstep(-0.16, 0.23, p.z));
          float cap = smoothstep(-0.029, 0.023, p.y - gingerEdge);
          float bridgeX = p.x + 0.010 + 0.014 * sin(11.0 * p.y + 0.7);
          float bridgeWidth = mix(0.164, 0.084, smoothstep(-0.25, 0.016, p.y));
          bridgeWidth *= mix(1.0, 0.78, smoothstep(0.04, 0.24, p.y));
          float blazeTop = 0.165 + 0.071 * falloff(bridgeX + 0.032, 0.021)
                                 + 0.043 * falloff(bridgeX - 0.037, 0.022);
          float blaze = (1.0 - smoothstep(bridgeWidth - 0.012, bridgeWidth + 0.013, abs(bridgeX)))
                       * (1.0 - smoothstep(blazeTop - 0.019, blazeTop + 0.016, p.y)) * front;
          float ginger = cap * (1.0 - blaze);
          float jaw = (1.0 - ginger) * (1.0 - smoothstep(-0.25, -0.043, p.y));
          color = mix(mix(uRuff, uCream, 0.12 * (1.0 - jaw)), uGinger, ginger);
          float cheekGlow = falloff(x - 0.525, 0.185) * falloff(p.y + 0.082, 0.102);
          color += vec3(0.052, 0.031, 0.014) * cheekGlow * ginger * front;

          // Broken tabby strokes follow the forehead and curve out from the eye corners.
          vec2 sweep = vec2(x, p.y);
          float mHeight = 0.355 - 0.74 * abs(x - 0.108) - 0.26 * x * x + 0.009 * sin(29.0 * x);
          float brow = (1.0 - smoothstep(0.007, 0.036, abs(p.y - mHeight)))
                       * (1.0 - smoothstep(0.18, 0.245, x));
          float forelock = furLock(sweep, vec2(0.14, 0.370), vec2(0.116, 0.151), 0.032, 0.049);
          float temple = furLock(sweep, vec2(0.564, 0.233), vec2(0.429, 0.014), 0.033, 0.054);
          float cheek = furLock(sweep, vec2(0.616, 0.108), vec2(0.463, -0.145), 0.038, 0.053);
          float stripe = max(max(brow * 0.57, forelock * 0.62), max(temple * 0.56, cheek * 0.63));
          color = mix(color, uMark, stripe * ginger * front);

          // A small irregular orange patch sits beside the cat's left nostril.
          vec2 pad = vec2(p.x, p.y - 0.16 * (p.x - 0.111) + 0.008 * sin(95.0 * p.x));
          float spot = max(oval(pad, vec2(0.105, -0.134), vec2(0.051, 0.040)),
                           oval(pad, vec2(0.150, -0.149), vec2(0.044, 0.024)));
          spot = max(spot, oval(pad, vec2(0.141, -0.105), vec2(0.035, 0.016)));
          vec3 spotColor = mix(uGinger, uMark, 0.50 + 0.30 * falloff(pad.x - 0.09, 0.055));
          color = mix(color, spotColor, spot * front * 0.93);

          float wisps = max(furLock(sweep, vec2(0.12, 0.52), vec2(0.244, 0.347), -0.035, 0.039),
                            furLock(sweep, vec2(0.264, 0.48), vec2(0.380, 0.331), 0.028, 0.036));
          color += vec3(0.080, 0.041, 0.018) * wisps * ginger * front;
          vec3 faceColor = color;
          p = vLocation;
          color = uCream;

          // Measure around the back in half-turns, and up from the base as a fraction of torso height.
          float rearward = -p.z / max(length(p.xz), 0.0001);
          float arc = acos(clamp(rearward, -1.0, 1.0)) / 3.14159265;
          arc *= p.x > 0.0 ? -1.0 : 1.0;
          float coatHeight = 0.5 * (p.y + 1.0);
          // A rounded shoulder patch crosses the spine and drops around the flank opposite the tail.
          float shoulderWrap = smoothstep(0.35, 0.78, arc);
          float shoulderHeight = 0.64 - 0.135 * arc + 0.016 * cos(11.0 * arc) - 0.055 * shoulderWrap;
          float shoulderPatch = oval(vec2(arc, coatHeight - shoulderHeight),
                                     vec2(0.24, 0.0), vec2(0.56, 0.225 + 0.075 * shoulderWrap));
          // The low patch carries the tail color onto the hip, leaving the waist ivory.
          float rumpHeight = 0.075 + 0.10 * falloff(arc + 0.44, 0.36);
          float rumpPatch = oval(vec2(arc, coatHeight - rumpHeight),
                                 vec2(-0.33, 0.0), vec2(0.49, 0.205));
          color = mix(color, uFlank, shoulderPatch);
          color = mix(color, uTail, rumpPatch);

          // The broad ivory bib ends in a few rounded, downward locks.
          float bibEdge = -0.26 + 0.84 * abs(p.x) + 0.051 * cos(p.x * 23.0);
          float bib = smoothstep(bibEdge - 0.060, bibEdge + 0.08, p.y)
                    * smoothstep(0.33, 0.91, p.z);
          float underChin = smoothstep(0.37, 0.70, p.y) * smoothstep(-0.08, 0.39, p.z)
                           * (1.0 - smoothstep(0.47, 0.84, abs(p.x)));
          float throat = smoothstep(0.53, 0.81, p.y) * smoothstep(-0.15, 0.14, vFace.z);
          color = mix(color, uRuff, max(bib * 0.82, max(underChin, throat * 0.96)));
          vec2 lock = vec2(abs(p.x), p.y);
          float folds = max(furLock(lock, vec2(0.105, 0.54), vec2(0.252, -0.13), -0.073, 0.062),
                            furLock(lock, vec2(0.287, 0.61), vec2(0.480, 0.05), -0.043, 0.053));
          color *= 1.0 - 0.080 * folds * smoothstep(0.46, 0.87, p.z);
          color = mix(color, faceColor, vHeadMix);
          #endif
        #elif defined(EAR)
          vec3 p = vLocation;
          float opening = max(0.013, 0.146 - 0.48 * (p.y - 0.065));
          float inner = (1.0 - smoothstep(opening - 0.009, opening + 0.012, abs(p.x)))
                        * smoothstep(0.027, 0.072, p.y)
                        * (1.0 - smoothstep(0.258, 0.30, p.y))
                        * smoothstep(0.025, 0.078, p.z);
          color = mix(color, uGinger, inner * 0.95);
          #ifdef TUDOU
            color = mix(color, uRuff, inner * (1.0 - smoothstep(0.06, 0.13, p.y)) * 0.35);
          #else
            float tuftEdge = 0.125 + 0.012 * sin(90.0 * p.x);
            color = mix(color, uRuff, inner * (1.0 - smoothstep(tuftEdge - 0.013, tuftEdge + 0.010, p.y)) * 0.83);
          #endif
        #endif

        // Broad studio key, warm bounce and a soft edge give the matte sculpt volume.
        vec3 normal = normalize(vNormal);
        float light = dot(normal, normalize(vec3(-0.56, 0.48, 0.55))) * 0.5 + 0.5;
        float edge = pow(1.0 - max(0.0, dot(normal, normalize(vView))), 2.0);
        float height = smoothstep(0.02, 0.82, vWorldXY.y);
        vec3 torsoLight = mix(vec3(0.94, 0.90, 0.85), vec3(1.0), height) * mix(0.974, 1.015, light);
        vec3 sculptLight = mix(vec3(0.67, 0.57, 0.49), vec3(1.065, 1.025, 0.985), light);
        vec3 rim = vec3(0.036, 0.026, 0.019) * edge * light;
        #ifdef TUDOU
          // Light the entire sculpt, including white fur. Broad directional
          // gradients make the round cranium, chin and belly readable at 1x.
          float key = max(0.0, dot(normal, normalize(vec3(-0.65, 0.65, 0.55))));
          float fill = max(0.0, dot(normal, normalize(vec3(0.70, 0.15, 0.50))));
          float pale = smoothstep(0.50, 0.80, dot(color, vec3(0.299, 0.587, 0.114)));
          vec3 matteLight = mix(vec3(0.56, 0.53, 0.53), vec3(0.86, 0.84, 0.83), pale)
                         + mix(vec3(0.47, 0.45, 0.43), vec3(0.22, 0.21, 0.20), pale) * key
                         + vec3(0.035) * fill;
          #ifdef COAT
            matteLight += vec3(0.12) * jaw * vHeadMix;
            // Match the painted face's soft gray where the rear hemisphere
            // leaves the reference projections, without a dark shell boundary.
            float rearHead = (1.0 - smoothstep(-0.18, 0.20, vFace.z)) * vHeadMix * (1.0 - jaw);
            matteLight = mix(matteLight, vec3(0.76, 0.74, 0.75) + vec3(0.20) * key, rearHead);
          #endif
          matteLight = min(matteLight, vec3(1.025));
          #ifdef TUDOU_TAIL
            matteLight = vec3(0.78, 0.76, 0.77) + vec3(0.24) * key;
          #endif
          #ifdef TUDOU_NOSE
            matteLight = vec3(0.95 + 0.07 * key);
          #endif
          color = color * matteLight + vec3(0.008) * edge * key;
        #elif defined(COAT)
          // The folded chin and ruff share lighting as well as geometry.
          float sculpt = vHeadMix * (1.0 - jaw * 0.98);
          color = color * mix(torsoLight, sculptLight, sculpt) + rim * sculpt;
        #elif defined(LIMB)
          float shoulder = smoothstep(0.23, 0.63, vWorldXY.y)
                           * (1.0 - smoothstep(0.18, 0.46, abs(vWorldXY.x)));
          color = mix(color, uRuff, shoulder * 0.82) * torsoLight * (1.0 - edge * 0.032);
        #else
          color = color * sculptLight + rim;
        #endif
        #if defined(COAT) && defined(TUDOU)
        if (uReferenceReady > 0.5) {
          vec4 frontPaint = referenceSample(uReferenceFront, uReferenceFrontUv, vec2(0.065, 0.505));
          vec4 sidePaint = referenceSample(uReferenceQuarter, uReferenceQuarterUv, vec2(0.53, 0.995));
          float side = smoothstep(0.15, 0.8, vRestNormal.x) * (1.0 - smoothstep(0.25, 0.85, vRestNormal.z));
          float fw = (1.0 - side) * frontPaint.a * smoothstep(-0.05, 0.4, vRestNormal.z);
          float sw = side * sidePaint.a * smoothstep(0.0, 0.3, vRestNormal.x * 0.5 + vRestNormal.z * 0.866);
          vec3 paint = (frontPaint.rgb * fw + sidePaint.rgb * sw) / max(0.0001, fw + sw);
          // Eyes and moving legs remain separate geometry. The muzzle itself
          // shares this coat surface and keeps the reference's soft paint.
          float eyeCut = 1.0 - smoothstep(1.05, 1.45, min(eyeL, eyeR));
          float faceCut = eyeCut * vHeadMix * smoothstep(0.12, 0.35, vFace.z);
          float earCut = smoothstep(0.28, 0.42, abs(vFace.x)) * smoothstep(0.40, 0.52, vFace.y) * vHeadMix;
          float legCut = (1.0 - smoothstep(0.36, 0.52, abs(vRestPosition.x)))
                       * (1.0 - smoothstep(0.85, 1.12, vRestPosition.y))
                       * smoothstep(0.2, 0.6, vRestPosition.z);
          // Fade the face's projected paint before its cutout edge reaches the
          // rear hemisphere. Both halves share the same uninterrupted mesh.
          float headPaint = mix(1.0, smoothstep(-0.18, 0.20, vFace.z), vHeadMix);
          color = mix(color, paint, clamp(fw + sw, 0.0, 1.0) * headPaint * (1.0 - max(max(faceCut, legCut), earCut)));
        }
        #endif
        #if defined(LIMB) && defined(TUDOU)
        if (uReferenceReady > 0.5 && vReferenceWeight > 0.5) {
          vec4 paint = referenceSample(uReferenceFront, uReferenceFrontUv, vec2(0.065, 0.505));
          color = mix(color, paint.rgb, paint.a);
        }
        #endif
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function setCoatColors(mat: THREE.ShaderMaterial, cream: string, ginger = cream, mark = ginger, ruff = cream): void {
  mat.uniforms.uCream.value.set(cream);
  mat.uniforms.uGinger.value.set(ginger);
  mat.uniforms.uMark.value.set(mark);
  mat.uniforms.uRuff.value.set(ruff);
}

function makeFacePatch(cx: number, cy: number, rx: number, ry: number, tilt: number, shorthair = false): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(2, 2, 20, 20);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * rx;
    const v = pos.getY(i) * ry;
    const x = cx + u * Math.cos(tilt) - v * Math.sin(tilt);
    const y = cy + u * Math.sin(tilt) + v * Math.cos(tilt);
    pos.setXYZ(i, x, y, faceZ(x, y, shorthair) + 0.009);
  }
  return geometry;
}

function eyeMaterial(shorthair = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uOpen: { value: 1 },
      uAnger: { value: 0 },
      uSide: { value: 1 },
      uGaze: { value: new THREE.Vector2() },
      uDizzy: { value: 0 },
      uDizzyPhase: { value: 0 },
      uTop: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uPupil: { value: new THREE.Color() },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpen;
      uniform float uAnger, uSide;
      uniform float uDizzy, uDizzyPhase;
      uniform vec2 uGaze;
      uniform vec3 uTop, uBottom, uPupil;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv * 2.0 - 1.0;
        vec3 color;
        float alpha;
        float open = max(0.22, uOpen);
        if (uOpen < 0.22) {
          float end = abs(uv.x) / 0.80;
          float arc = 1.0 - min(1.0, end * end);
          float edge = abs(uv.y + 0.17 * arc) - 0.061 * sqrt(arc);
          alpha = (1.0 - smoothstep(-0.017, 0.017, edge)) * (1.0 - smoothstep(0.96, 1.0, end));
          color = mix(uTop, uPupil, 0.70);
        } else {
          vec2 p = vec2(uv.x, uv.y / open);
          float r = length(p);
          float aa = max(0.012, fwidth(r) * 0.65);
          alpha = 1.0 - smoothstep(0.97 - aa, 0.97 + aa, r);
          vec3 amber = mix(uTop, uBottom, clamp(0.5 - p.y * 0.5, 0.0, 1.0));
          float lowerGlow = smoothstep(0.05, 0.82, -p.y) * (1.0 - smoothstep(0.65, 0.94, r));
          amber = mix(amber, min(amber * 1.20 + 0.04, vec3(1.0)), lowerGlow * 0.45);
          vec3 iris = mix(amber, amber * 0.53, smoothstep(0.83, 0.98, r) * 0.55);
          float pupilR = length((p - uGaze) / vec2(mix(${shorthair ? '0.62' : '0.55'}, 0.28, uAnger), 0.67));
          float pupilAA = max(0.023, fwidth(pupilR) * 0.58);
          float pupil = (1.0 - smoothstep(1.0 - pupilAA, 1.0 + pupilAA, pupilR))
                        * (1.0 - smoothstep(0.90, 0.97, r));
          color = mix(iris, uPupil, pupil);
          float glint = 1.0 - smoothstep(0.145, 0.190, length(p - vec2(-0.28, 0.32) - uGaze * 0.44));
          float reflection = 1.0 - smoothstep(0.058, 0.090, length(p - vec2(0.27, -0.30) - uGaze * 0.34));
          color = mix(color, vec3(1.0, 0.97, 0.87), max(glint, reflection * 0.94));
          if (uDizzy > 0.0) {
            // Each revolution adds one radial step. The mirrored angle gives the two eyes opposite spins.
            float spacing = 0.32;
            float angle = r > 0.001 ? atan(p.y, p.x * uSide) : 0.0;
            float winding = r / spacing - (angle - uDizzyPhase) / 6.2831853;
            float distanceToCoil = abs(fract(winding + 0.5) - 0.5) * spacing;
            float coil = 1.0 - smoothstep(0.052 - aa * 0.5, 0.052 + aa * 0.5, distanceToCoil);
            coil = mix(1.0, coil, smoothstep(0.035, 0.12, r));
            coil *= 1.0 - smoothstep(0.79, 0.88, r);
            vec3 brightIris = mix(amber, vec3(1.0, 0.71, 0.37), 0.56);
            vec3 spiralIris = mix(iris, brightIris, 1.0 - smoothstep(0.80, 0.97, r));
            color = mix(color, mix(spiralIris, uPupil, coil), uDizzy);
          }
          // Slanted upper lids descend toward the nose. Fur shows through
          // above the lid, while a dark rim makes the scowl readable at pet size.
          float lid = mix(1.18, 0.16, uAnger) + uSide * p.x * 0.38 * uAnger;
          float lidDist = p.y - lid;
          alpha *= 1.0 - smoothstep(-aa, aa, lidDist);
          color = mix(color, uPupil, smoothstep(-0.10, -0.02, lidDist) * uAnger * 0.82);
        }
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Keep the interaction paw in the character's material system: ivory foreleg
// shading, low relief pads and small matte claw tips, without accessory gloss.
class LonghairSwatPaw3D {
  public readonly root = new THREE.Group();
  public readonly toes: THREE.Group[] = [];
  public readonly claws: THREE.Mesh[] = [];
  public readonly padMaterial = sculptMaterial('SOLID');
  private readonly clawMaterial = sculptMaterial('SOLID');

  constructor(public readonly furMaterial: THREE.ShaderMaterial) {
    const sphere = new THREE.SphereGeometry(1, 24, 16);
    const part = (material: THREE.Material, pos: number[], size: number[]) => {
      const mesh = new THREE.Mesh(sphere, material);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(size[0], size[1], size[2]);
      return mesh;
    };
    this.root.add(part(furMaterial, [0, -0.025, 0], [0.127, 0.118, 0.080]));

    // A shallow, three-lobed metacarpal pad follows the palm's curvature.
    const pad = new THREE.Shape();
    pad.moveTo(0, 0.028);
    pad.bezierCurveTo(-0.019, 0.044, -0.032, 0.019, -0.049, -0.003);
    pad.bezierCurveTo(-0.067, -0.030, -0.042, -0.046, -0.021, -0.034);
    pad.quadraticCurveTo(0, -0.044, 0.021, -0.034);
    pad.bezierCurveTo(0.042, -0.046, 0.067, -0.030, 0.049, -0.003);
    pad.bezierCurveTo(0.032, 0.019, 0.019, 0.044, 0, 0.028);
    const padGeo = new THREE.ExtrudeGeometry(pad, {
      depth: 0.002, bevelEnabled: true, bevelThickness: 0.003,
      bevelSize: 0.004, bevelSegments: 3, curveSegments: 10,
    });
    const pos = padGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i) - 0.016;
      pos.setZ(i, pos.getZ(i) - 0.03 * ((x / 0.127) ** 2 + (y / 0.118) ** 2));
    }
    padGeo.computeVertexNormals();
    const palmPad = new THREE.Mesh(padGeo, this.padMaterial);
    palmPad.position.set(0, -0.041, 0.079);
    this.root.add(palmPad);

    const clawCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.058, 0.075),
      new THREE.Vector3(0, 0.030, 0.154),
      new THREE.Vector3(0, -0.009, 0.128),
    );
    const claw = new TaperTube3D(10, 6, this.clawMaterial);
    claw.update((t, out) => clawCurve.getPoint(t, out), (t) => 0.0055 * (1 - t) + 0.0004);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.055;
      const edge = i === 0 || i === 3;
      const toe = new THREE.Group();
      toe.position.set(x, edge ? 0.041 : 0.054, 0.020);
      toe.add(
        part(furMaterial, [0, 0.035, 0.010], [0.041, 0.064, 0.046]),
        part(this.padMaterial, [0, 0.049, 0.053], [0.023, 0.026, 0.005]),
      );
      this.toes.push(toe);
      this.root.add(toe);
      const tip = new THREE.Mesh(claw.mesh.geometry, this.clawMaterial);
      tip.position.set(x, edge ? -0.011 : 0, 0);
      tip.visible = false;
      this.claws.push(tip);
      this.root.add(tip);
    }
    this.root.visible = false;
  }

  public setSkin(skin: CatSkinConfig, shorthair = false): void {
    const pad = new THREE.Color(shorthair ? '#bc9497' : skin.noseColor ?? '#e9999b')
      .lerp(new THREE.Color(skin.pawOutlineColor ?? '#b59b82'), 0.22);
    setCoatColors(this.padMaterial, `#${pad.getHexString()}`);
    setCoatColors(this.clawMaterial, skin.earTuftColor ?? '#fff4df');
  }

  public pose(grip: number, claws: number): void {
    for (const toe of this.toes) toe.rotation.x = 0.65 + grip * 1.45;
    for (const claw of this.claws) {
      claw.visible = claws > 0.01;
      claw.scale.setScalar(claws);
    }
  }

  public contactPoint(out: THREE.Vector3): THREE.Vector3 {
    // Mean of the four curved claw tips at full extension.
    return this.root.localToWorld(out.set(0, -0.0145, 0.128));
  }
}

function createCollarBuckle(): THREE.Group {
  const frame = new THREE.Shape();
  frame.moveTo(-0.089, -0.032);
  frame.lineTo(-0.089, 0.032);
  frame.lineTo(-0.032, 0.032);
  frame.lineTo(-0.015, 0.021);
  frame.lineTo(-0.015, -0.021);
  frame.lineTo(-0.032, -0.032);
  frame.closePath();
  const opening = new THREE.Path();
  opening.moveTo(-0.073, -0.017);
  opening.lineTo(-0.038, -0.017);
  opening.lineTo(-0.038, 0.017);
  opening.lineTo(-0.073, 0.017);
  opening.closePath();
  frame.holes.push(opening);

  const clasp = new THREE.Shape();
  clasp.moveTo(-0.010, -0.024);
  clasp.lineTo(-0.010, 0.024);
  clasp.lineTo(0.060, 0.031);
  clasp.quadraticCurveTo(0.087, 0.032, 0.087, 0.014);
  clasp.lineTo(0.087, -0.014);
  clasp.quadraticCurveTo(0.087, -0.032, 0.060, -0.031);
  clasp.closePath();

  const buckle = new THREE.Group();
  const edge = new THREE.MeshBasicMaterial({ color: '#765b42' });
  const extrusion = { depth: 0.012, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 6 };
  buckle.add(
    new THREE.Mesh(new THREE.ExtrudeGeometry(frame, extrusion), [
      new THREE.MeshBasicMaterial({ color: '#927456' }), edge,
    ]),
    new THREE.Mesh(new THREE.ExtrudeGeometry(clasp, extrusion), [
      new THREE.MeshBasicMaterial({ color: '#a08765' }), edge,
    ]),
  );
  return buckle;
}

export class LonghairModel3D {
  private readonly peekVertex = new THREE.Vector3();
  public readonly body: THREE.Mesh;
  public readonly head = new THREE.Group();
  public readonly ears: THREE.Group[] = [];
  public readonly hitMeshes: THREE.Mesh[];
  public readonly toeCaps: THREE.Mesh[] = [];
  public readonly tailMaterial = sculptMaterial('SOLID');
  public readonly limbMaterial = sculptMaterial('LIMB');
  public readonly swatPaw = new LonghairSwatPaw3D(this.limbMaterial);
  public readonly forelegs = [
    new TaperTube3D(28, 14, this.limbMaterial),
    new TaperTube3D(28, 14, this.limbMaterial),
  ];

  private readonly coat: THREE.ShaderMaterial;
  private readonly headRestInverse: THREE.Matrix4;
  private readonly earCoat = sculptMaterial('EAR');
  private readonly eyes: THREE.ShaderMaterial[] = [];
  private readonly noseCoat = sculptMaterial('SOLID');
  private readonly mouthMat = new THREE.MeshBasicMaterial({ color: '#986347' });
  private readonly whiskerMat = new THREE.MeshBasicMaterial({ color: '#fff4df' });

  constructor(
    radiusAtHeight: (height: number) => number,
    depthRatio: number,
    headPivot: number,
    earGeometry: THREE.BufferGeometry,
    public readonly shorthair = false,
    wandRig = false,
  ) {
    this.coat = sculptMaterial('COAT', shorthair, wandRig);
    if (shorthair) attachTudouReference(this.coat);
    const surfaceZ = (x: number, y: number) => faceZ(x, y, shorthair);
    const noseY = shorthair ? TUDOU_NOSE_Y : NOSE_Y;
    const headScale = shorthair ? TUDOU_HEAD_SCALE : HEAD_SCALE;
    const headCenter = headPivot - (shorthair ? TUDOU_HEAD_DROP : HEAD_DROP);
    const headForward = shorthair ? TUDOU_HEAD_FORWARD : HEAD_FORWARD;
    this.headRestInverse = new THREE.Matrix4()
      .makeScale(headScale.x, headScale.y, headScale.z)
      .setPosition(0, headCenter, headForward)
      .invert();
    this.body = new THREE.Mesh(makeCoatGeometry(radiusAtHeight, depthRatio, headCenter, shorthair), this.coat);
    this.body.frustumCulled = false;

    // A small head-local mesh follows the visible face for pointer tests.
    const hitGeometry = new THREE.SphereGeometry(1, 20, 16);
    const hitPosition = hitGeometry.attributes.position;
    for (let i = 0; i < hitPosition.count; i++) {
      const latitude = hitPosition.getY(i);
      const y = HEAD_Y + latitude * (shorthair && latitude > 0 ? TUDOU_CROWN_YR : HEAD_YR);
      const ring = Math.sqrt(Math.max(0.0001, 1 - latitude * latitude));
      const width = HEAD_XR * cheekWidth(latitude, shorthair) + ruffSpread(y, shorthair) / (HEAD_SCALE.x * ring);
      const x = hitPosition.getX(i) * width;
      const depth = hitPosition.getZ(i);
      hitPosition.setXYZ(i, x, y, HEAD_Z + depth * HEAD_ZR + faceRelief(x, y, depth, shorthair));
    }
    const headHit = new THREE.Mesh(hitGeometry);
    headHit.visible = false;
    this.head.add(headHit);
    this.hitMeshes = [headHit];

    const noseShape = new THREE.Shape();
    noseShape.moveTo(-0.040, 0.012);
    noseShape.quadraticCurveTo(0, 0.025, 0.040, 0.012);
    noseShape.quadraticCurveTo(0.046, 0.003, 0.012, -0.023);
    noseShape.quadraticCurveTo(0, -0.031, -0.012, -0.023);
    noseShape.quadraticCurveTo(-0.046, 0.003, -0.040, 0.012);
    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3,
      curveSegments: 8, steps: 1,
    });
    if (shorthair) noseGeo.scale(1.05, 0.87, 1);
    const nose = new THREE.Mesh(noseGeo, this.noseCoat);
    nose.position.set(0, noseY, surfaceZ(0, noseY) + 0.008);
    if (shorthair) alignTudouMuzzle(this.coat, nose.position.clone().applyMatrix4(this.headRestInverse.clone().invert()));
    this.head.add(nose);

    const { mouthMat, whiskerMat } = this;
    const mouthGeos: { geo: THREE.BufferGeometry }[] = [];
    const whiskerGeos: { geo: THREE.BufferGeometry }[] = [];
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Group();
      // Share the tabby's tapered ear shell, with Facai's own pink and ivory coat.
      // Shorten and round the tip without changing Facai's shared ear geometry.
      const shellGeometry = shorthair ? earGeometry.clone() : earGeometry;
      if (shorthair) {
        const positions = shellGeometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          const y = positions.getY(i);
          positions.setY(i, y - 0.055 * smoothstep(0.20, 0.34, y));
        }
        shellGeometry.computeVertexNormals();
      }
      const shell = new THREE.Mesh(shellGeometry, this.earCoat);
      shell.scale.set(shorthair ? 0.84 : 1, shorthair ? 0.86 : 1.09, 0.64);
      ear.rotation.y = side * 0.10;
      ear.add(shell);
      this.ears.push(ear);
      this.hitMeshes.push(shell);

      const eyeMat = eyeMaterial(shorthair);
      const eye = new THREE.Mesh(makeFacePatch(side * (shorthair ? TUDOU_EYE.x : 0.252), shorthair ? TUDOU_EYE.y : 0.101,
        shorthair ? TUDOU_EYE.rx : 0.169, shorthair ? TUDOU_EYE.ry : 0.192,
        shorthair ? 0 : side * 0.045, shorthair), eyeMat);
      this.eyes.push(eyeMat);
      this.head.add(eye);

      if (!shorthair) {
        const mouth = new TaperTube3D(12, 5, mouthMat);
        mouth.update((t, out) => {
          const x = side * t * 0.065;
          const y = noseY - 0.031 - t * 0.014 - Math.sin(Math.PI * t) * 0.024;
          out.set(x, y, surfaceZ(x, y) + 0.005);
        }, (t) => 0.0048 - t * 0.0018);
        mouthGeos.push({ geo: mouth.mesh.geometry });
      }

      for (let i = 0; i < (shorthair ? 0 : 3); i++) {
        const x0 = side * (0.215 + i * 0.019);
        const y0 = noseY - (shorthair ? 0.130 : 0.037) - i * 0.032;
        const z0 = surfaceZ(x0, y0) + 0.008;
        const path = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(x0, y0, z0),
          new THREE.Vector3(side * 0.44, y0 + 0.035 - i * 0.013, z0 - 0.051),
          new THREE.Vector3(side * (0.677 - i * 0.018), y0 + 0.022 - i * 0.031, 0.27),
        );
        const whisker = new TaperTube3D(16, 5, whiskerMat);
        whisker.update((t, out) => {
          path.getPoint(t, out);
          out.z = Math.max(out.z, surfaceZ(out.x, out.y) + 0.009);
        }, (t) => (shorthair ? 0.0028 : 0.0062) * (1 - t * 0.81));
        whiskerGeos.push({ geo: whisker.mesh.geometry });
      }
    }

    if (mouthGeos.length) this.head.add(new THREE.Mesh(mergeStaticGeometries(mouthGeos), mouthMat));
    if (whiskerGeos.length) this.head.add(new THREE.Mesh(mergeStaticGeometries(whiskerGeos), whiskerMat));
    for (const { geo } of [...mouthGeos, ...whiskerGeos]) geo.dispose();
    if (shorthair) {
      attachTudouReference(this.limbMaterial);
      Object.assign(this.limbMaterial.defaultAttributeValues, { referencePosition: [0, 0, 0], referenceWeight: [0] });
      const toeGeometry = new THREE.SphereGeometry(1, 24, 16);
      this.toeCaps.push(new THREE.Mesh(toeGeometry, this.limbMaterial), new THREE.Mesh(toeGeometry.clone(), this.limbMaterial));
      for (const mat of [this.limbMaterial, this.tailMaterial, this.earCoat, this.noseCoat,
        this.swatPaw.padMaterial]) {
        mat.defines.TUDOU = 1;
      }
      this.tailMaterial.defines.TUDOU_TAIL = 1;
      this.noseCoat.defines.TUDOU_NOSE = 1;
    }
  }

  public setSkin(skin: CatSkinConfig): void {
    const ginger = skin.maskColor ?? '#d99150';
    const mark = skin.stripeColor ?? '#ae6336';
    const ruff = skin.bellyBibColor ?? '#fffaf0';
    const tail = skin.tailColor ?? ginger;
    setCoatColors(this.coat, skin.furColor, ginger, mark, ruff);
    this.coat.uniforms.uFlank.value.set(skin.flankColor ?? ginger);
    this.coat.uniforms.uOrange.value.set(skin.foreheadBridgeColor ?? skin.calicoPatchColor ?? ginger);
    this.coat.uniforms.uTail.value.set(tail);
    setCoatColors(this.limbMaterial, this.shorthair ? ruff : skin.furColor);
    this.limbMaterial.uniforms.uRuff.value.set(ruff);
    this.swatPaw.setSkin(skin, this.shorthair);
    this.mouthMat.color.set(skin.mouthColor ?? '#986347');
    this.whiskerMat.color.set(skin.whiskerColor ?? '#fff4df');
    const innerEar = skin.earInnerColor ?? '#edb19d';
    setCoatColors(this.earCoat, skin.earOuterColor ?? ginger, innerEar, innerEar, skin.earTuftColor ?? skin.furColor);
    setCoatColors(this.noseCoat, skin.noseColor ?? '#df8781');
    setCoatColors(this.tailMaterial, tail);
    for (const eye of this.eyes) {
      eye.uniforms.uTop.value.set(skin.eyeColorTop);
      eye.uniforms.uBottom.value.set(skin.eyeColorBottom ?? '#eec268');
      eye.uniforms.uPupil.value.set(skin.pupilColor ?? '#241910');
    }
  }

  public createTudouCollar(): { mesh: THREE.Mesh; update(): void } {
    const { position, neckDepth } = this.body.geometry.attributes;
    const scratch = new THREE.Vector3();
    // Fit both edges to the same coat rings used by the neck, all the way around.
    const sampleEdge = (height: number) => {
      let lowerRing = 1;
      while (position.getY(lowerRing + COAT_SIDES) < height) lowerRing += COAT_SIDES;
      const upperRing = lowerRing + COAT_SIDES;
      const blend = (height - position.getY(lowerRing)) /
        (position.getY(upperRing) - position.getY(lowerRing));
      return Array.from({ length: COAT_SIDES }, (_, side) => {
        const lower = lowerRing + side;
        const upper = upperRing + side;
        const angle = 2 * Math.PI * side / COAT_SIDES;
        const point = new THREE.Vector3().fromBufferAttribute(position, lower)
          .lerp(scratch.fromBufferAttribute(position, upper), blend);
        const clearance = 0.016;
        point.x += Math.sin(angle) * clearance;
        point.z += Math.cos(angle) * clearance;
        const depth = THREE.MathUtils.lerp(neckDepth.getX(lower), neckDepth.getX(upper), blend);
        return { point, depth };
      });
    };
    const samples = [...sampleEdge(1.144), ...sampleEdge(1.096)];
    const indices: number[] = [];
    const colors: number[] = [];
    const edgeColors = [new THREE.Color('#77583e'), new THREE.Color('#58412f')];
    for (let side = 0; side < COAT_SIDES; side++) {
      const next = (side + 1) % COAT_SIDES;
      indices.push(COAT_SIDES + side, COAT_SIDES + next, side, COAT_SIDES + next, next, side);
    }
    for (const edgeColor of edgeColors) {
      for (let side = 0; side < COAT_SIDES; side++) {
        colors.push(edgeColor.r, edgeColor.g, edgeColor.b);
      }
    }

    const geometry = new THREE.BufferGeometry();
    const posed = new THREE.BufferAttribute(new Float32Array(samples.length * 3), 3);
    posed.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', posed);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
    mesh.visible = false;
    mesh.frustumCulled = false;
    const buckle = createCollarBuckle();
    mesh.add(buckle);
    const uniforms = this.coat.uniforms;
    const result = new THREE.Vector3();
    const across = new THREE.Vector3();
    const upward = new THREE.Vector3();
    const outward = new THREE.Vector3();
    const buckleBasis = new THREE.Matrix4();
    const buckleSide = 1;
    return {
      mesh,
      update() {
        for (const [i, { point, depth }] of samples.entries()) {
          // Follow the same deformation as the coat's vertex shader.
          const blend = smoothstep(uniforms.uNeckBase.value, TUDOU_FACE_BASE, point.y);
          scratch.copy(point).applyMatrix4(uniforms.uTorsoPose.value);
          scratch.y *= 1 - uniforms.uSquash.value * smoothstep(0.18, 1.98, point.y);
          result.copy(point).applyMatrix4(uniforms.uHeadPose.value).lerp(scratch, 1 - blend);
          posed.setXYZ(i, result.x, result.y, result.z + depth * uniforms.uNeckFill.value);
        }
        posed.needsUpdate = true;
        // Keep the clasp flush with the posed band, including during a nod.
        const top = result.fromBufferAttribute(posed, buckleSide);
        const bottom = scratch.fromBufferAttribute(posed, COAT_SIDES + buckleSide);
        buckle.position.copy(top).lerp(bottom, 0.5);
        upward.subVectors(top, bottom);
        across.fromBufferAttribute(posed, buckleSide + 1)
          .sub(scratch.fromBufferAttribute(posed, buckleSide - 1)).normalize();
        outward.crossVectors(across, upward).normalize();
        upward.crossVectors(outward, across).normalize();
        buckle.position.addScaledVector(outward, 0.006);
        buckle.quaternion.setFromRotationMatrix(buckleBasis.makeBasis(across, upward, outward));
      },
    };
  }

  public projectHead(camera: THREE.Camera): HeadBounds {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const [index, mesh] of this.hitMeshes.entries()) {
      mesh.updateWorldMatrix(true, false);
      const points = mesh.geometry.attributes.position;
      for (let i = 0; i < points.count; i++) {
        const p = this.peekVertex.fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld).project(camera);
        const x = (p.x + 1) / 2;
        const y = (1 - p.y) / 2;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        // The face proxy defines the chin. Ear geometry only expands the upper silhouette.
        if (index === 0) bottom = Math.max(bottom, y);
      }
    }
    return [left, top, right, bottom];
  }

  public deform(
    headMount: THREE.Group,
    bend: { x: number; z: number; squash: number; bellySwell: number },
    sleep: number,
    pickupRelax = 0,
  ): void {
    headMount.position.y -= this.shorthair ? TUDOU_HEAD_DROP : HEAD_DROP;
    headMount.position.z += (this.shorthair ? TUDOU_HEAD_FORWARD : HEAD_FORWARD) + sleep * 0.024;
    headMount.scale.copy(this.shorthair ? TUDOU_HEAD_SCALE : HEAD_SCALE);
    preserveCarriedHeadSize(headMount, pickupRelax);
    headMount.updateMatrix();

    const torso = this.coat.uniforms.uTorsoPose.value as THREE.Matrix4;
    torso.makeScale(1 + bend.bellySwell * 0.45, 1, 1);
    torso.setPosition(bend.x * 0.20, 0, bend.z * 0.20);
    const head = this.coat.uniforms.uHeadPose.value as THREE.Matrix4;
    head.multiplyMatrices(headMount.matrix, this.headRestInverse);
    this.coat.uniforms.uSquash.value = bend.squash;
    // Distribute a deep nod down the upper body so the throat and nape do not fold.
    const nod = smoothstep(0.035, 0.16, Math.abs(headMount.rotation.x));
    this.coat.uniforms.uNeckBase.value = (this.shorthair ? TUDOU_RUFF_BASE : RUFF_BASE) - 0.31 * Math.max(sleep, nod * 0.78);
    this.coat.uniforms.uNeckFill.value = 0.12 + 0.88 * Math.max(sleep, nod * 0.36);
  }

  public pose(open: number, gazeX: number, gazeY: number, anger = 0, dizziness?: { weight: number; phase: number }): void {
    for (const [index, eye] of this.eyes.entries()) {
      eye.uniforms.uOpen.value = open;
      eye.uniforms.uAnger.value = anger;
      eye.uniforms.uSide.value = index === 0 ? -1 : 1;
      eye.uniforms.uGaze.value.set(gazeX * 0.14, gazeY * 0.12);
      eye.uniforms.uDizzy.value = dizziness?.weight ?? 0;
      eye.uniforms.uDizzyPhase.value = dizziness?.phase ?? 0;
    }
  }

  public setWandSpine(stance: number, arch: number, extension: number): void {
    this.coat.uniforms.uWandSpine.value.set(stance, arch, extension);
  }
}
