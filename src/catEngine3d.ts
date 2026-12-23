import type { OutfitModelReader } from './hachiwareOutfits3d';
import * as THREE from 'three';
import { HACHIWARE, ORANGE_WHITE_LONGHAIR, TUDOU, pawHandoffPartner, supportsHeadPatSwat, usesLonghairRig, type CatSkinConfig } from './catSkins';
import { LonghairModel3D } from './longhair3d';
import { HACHIWARE_TAIL, hachiwarePawRest, HachiwareModel3D } from './hachiware3d';
import { HACHIWARE_FOCUS_EXPRESSIONS, type HachiwareFocusExpression } from './hachiwareFocusFace';
import { HACHIWARE_CARTON_HEIGHT, HachiwareCarton3D } from './hachiwareCarton3d';
import { MAX_PAW_HANDOFF_FRAME_SECONDS, PawHandoff3D } from './pawHandoff3d';
import { DuoCooperation3D } from './duoCooperation3d';
import {
  BODY_H, HEAD_CY, LONGHAIR_TAIL_REST, SHORTHAIR_TAIL_REST, Z_SCALE,
  createCatBodyProfile, createCatEarGeometry, createCleanLimb, makePlushPawGeo,
  sampleCatBodyRadius, type SimpleLimb3D,
} from './sculptedCatRig3d';
import { DRAG_DIZZY_SECONDS, makeDizzyStars, positionDizzyStars } from './dizzyStars3d';
import { hangingFrontPaw, orientPickupFoot, PetPickup3D, placePickedUpCat, poseCarriedHindPaws } from './petPickup3d';
import type { KeyboardLayoutId } from './keyboardLayout';
import type { KeyboardOrientation, TailKeyMode } from './catEngine';
import { DEFAULT_TAIL_KEY_IDS } from './catEngine';
import { catAudio } from './audio';
import { HeadPatSwat, normalizeSwatChance } from './headPatSwat';
import { ScreenClawScratches3D } from './screenClawScratches3d';
import { normalizeFacingAngle } from './facingAngle';
import { DEFAULT_MOUSE_REST_SECONDS, MOUSE_IDLE_REST_SECONDS, MOUSE_REST_NEVER_SECONDS, normalizeMouseRestSeconds } from './mouseRest';
import { fitBoundsToViewport, type HeadBounds } from './screenEdgePeek';
import {
  FurShaderSystem,
  resolveFurPalette3D,
  type FurPalette3D,
  type RenderStyle3D,
} from './furShader3d';
import {
  KeyboardAndMouse3D,
  Spring1D,
  Spring3D,
  TaperTube3D,
  approach,
  clamp,
  mergeStaticGeometries,
  mix,
  smoothstep,
} from './keyboard3d';

import type { CollarColorId } from './catCollar';
import type { SpeechAnchor, SpeechRequestVars, SpeechSceneHandler } from './speechLines';

const COLLAR_COLORS: Record<Exclude<CollarColorId, 'none'>, string> = {
  red: '#d9483b',
  blue: '#3d7cc9',
  pink: '#e57b98',
  green: '#4fa368',
  brown: '#684b36',
};

const EYE_MAX_RX = 0.175;
const EYE_MAX_RY = 0.160;
const SOLO_CAT_SCALE = 0.90;
const HACHIWARE_SEAT_DROP = .59;
const CURSOR_LOOK_SECONDS = 2.5;
const HACHIWARE_FOCUS_TONGUE_CHANCE = 0.5;
const collarRadius = (t: number) => 0.032 * (0.28 + 0.72 * smoothstep(0, 0.22, Math.min(t, 1 - t)));

const SHORTHAIR_TAIL_SLEEP = [
  new THREE.Vector3(0.46, 0.14, -0.25),
  new THREE.Vector3(0.72, 0.12, -0.18),
  new THREE.Vector3(0.94, 0.10, -0.02),
  new THREE.Vector3(1.00, 0.10, 0.20),
  new THREE.Vector3(0.88, 0.10, 0.34),
  new THREE.Vector3(0.72, 0.10, 0.38),
];

const SHORTHAIR_TAIL_THUMP = [
  new THREE.Vector3(0.46, 0.24, -0.25),
  new THREE.Vector3(0.65, 0.15, -0.23),
  new THREE.Vector3(0.81, 0.10, -0.17),
  new THREE.Vector3(0.94, 0.09, -0.09),
  new THREE.Vector3(1.03, 0.09, -0.02),
  new THREE.Vector3(1.08, 0.10, 0.03),
];

interface PawTrack3D {
  side: -1 | 1;
  pos: THREE.Vector3;
  from: THREE.Vector3;
  last: THREE.Vector3;
  spring: Spring3D;
  keyId: string | null;
  t0: number;
  dur: number;
  down: boolean;
  upAt: number;
  capPressed: boolean;
  lastActive: number;
  tuckWeight: number;
}

interface Popup3D {
  keyId: string;
  sprite: THREE.Sprite;
  baseW: number;
  baseH: number;
  t0: number;
  upAt: number | null;
  side: -1 | 1;
}

interface Fx3D {
  sprite: THREE.Sprite;
  kind: 'bang' | 'dust' | 'z';
  vel: THREE.Vector3;
  t0: number;
  dur: number;
  size: number;
  baseX: number;
}

interface IdleAct3D {
  kind: 'tilt' | 'ear' | 'slowBlink' | 'look' | 'tail' | 'idleSmile';
  t0: number;
  dur: number;
  side: -1 | 1;
}

function withTowardEye(mat: THREE.Material, lift: number): THREE.Material {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      mvPosition = modelViewMatrix * mvPosition;
      mvPosition.xyz -= normalize(mvPosition.xyz) * ${lift.toFixed(4)};
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  return mat;
}

const spriteTexCache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>();

function getPopupTexture(text: string, comic: boolean): { tex: THREE.CanvasTexture; aspect: number } {
  const key = `pop:${comic}:${text}`;
  const hit = spriteTexCache.get(key);
  if (hit) return hit;

  const h = 110;
  const font = '700 48px "Segoe UI", system-ui, sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.max(114, Math.ceil(probe.measureText(text).width) + 52);

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const r = 24;
  const ink = HACHIWARE.outlineColor ?? '#412521';
  g.fillStyle = comic ? '#e4f4fb' : '#fbfaf3';
  g.strokeStyle = comic ? ink : '#24262e';
  g.lineWidth = comic ? 8 : 6;
  g.beginPath();
  g.moveTo(r + 4, 5);
  g.lineTo(w - r - 4, 5);
  g.quadraticCurveTo(w - 4, 5, w - 4, r + 5);
  g.lineTo(w - 4, h - r - 5);
  g.quadraticCurveTo(w - 4, h - 5, w - r - 4, h - 5);
  g.lineTo(r + 4, h - 5);
  g.quadraticCurveTo(4, h - 5, 4, h - r - 5);
  g.lineTo(4, r + 5);
  g.quadraticCurveTo(4, 5, r + 4, 5);
  g.closePath();
  g.fill();
  g.stroke();

  g.fillStyle = comic ? ink : '#181a20';
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const entry = { tex, aspect: w / h };
  spriteTexCache.set(key, entry);
  return entry;
}

function getFxTexture(kind: 'z' | 'anger' | 'bang' | 'dust' | 'dizzy-star'): THREE.CanvasTexture {
  const key = `fx:${kind}`;
  const hit = spriteTexCache.get(key);
  if (hit) return hit.tex;

  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  if (kind === 'z') {
    g.font = '800 84px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 14;
    g.strokeStyle = '#15161c';
    g.strokeText('Z', 64, 68);
    g.fillStyle = '#f8f8f2';
    g.fillText('Z', 64, 68);
  } else if (kind === 'anger') {
    g.lineCap = 'round';
    const drawArcs = () => {
      for (const [cx, cy, a0, a1] of [
        [24, 24, 0.1, 1.45],
        [104, 24, 1.7, 3.05],
        [104, 104, 3.25, 4.6],
        [24, 104, 4.82, 6.18],
      ]) {
        g.beginPath();
        g.arc(cx, cy, 31, a0, a1);
        g.stroke();
      }
    };
    g.strokeStyle = '#14151a';
    g.lineWidth = 28;
    drawArcs();
    g.stroke();
    g.strokeStyle = '#e5483d';
    g.lineWidth = 14;
    drawArcs();
    g.stroke();
  } else if (kind === 'bang') {
    g.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const r = i % 2 ? 26 : 58;
      if (i === 0) g.moveTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      else g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = '#fbfaf3';
    g.fill();
    g.strokeStyle = '#1d1d1b';
    g.lineWidth = 7;
    g.stroke();
  } else if (kind === 'dizzy-star') {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      const radius = i % 2 ? 25 : 54;
      const x = 64 + Math.cos(angle) * radius;
      const y = 64 + Math.sin(angle) * radius;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 8;
    g.strokeStyle = '#825320';
    g.fillStyle = '#ffe879';
    g.stroke();
    g.fill();
  } else {
    g.beginPath();
    g.arc(64, 64, 44, 0, Math.PI * 2);
    g.fillStyle = '#f4f1e6';
    g.fill();
    g.strokeStyle = '#b9b4a4';
    g.lineWidth = 8;
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  spriteTexCache.set(key, { tex, aspect: 1 });
  return tex;
}

function makeSoftShadowTex(): THREE.CanvasTexture {
  const key = 'shadow:cat';
  const hit = spriteTexCache.get(key);
  if (hit) return hit.tex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 28, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.50)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  spriteTexCache.set(key, { tex, aspect: 1 });
  return tex;
}

function makeBlushTexture(): THREE.CanvasTexture {
  const key = 'blush:soft';
  const hit = spriteTexCache.get(key);
  if (hit) return hit.tex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(244, 136, 158, 1)');
  grad.addColorStop(0.55, 'rgba(244, 136, 158, 0.52)');
  grad.addColorStop(1, 'rgba(244, 136, 158, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  spriteTexCache.set(key, { tex, aspect: 1 });
  return tex;
}

/**
 * Analytical anti-aliased GLSL eye shader reproducing original KuroCat's signature eyes:
 * - Luminous lemon-chartreuse almond-oval with subtle cheeky outward tilt (±0.10 rad)
 * - Clean calm Black Cat stare (no distracting permanent dots), popping starlight catchlights in Curious mode
 * - Zero-seam slanted grumpy upper eyelid clip revealing real 3D shaded fur/mask underneath
 * - Strict inside-iris pupil clipping & real 3D depthTest occlusion when orbiting behind the cat
 */
function createEyeShaderMaterial(side: -1 | 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSide: { value: side },
      uScale: { value: new THREE.Vector2(0.156 / EYE_MAX_RX, 0.136 / EYE_MAX_RY) },
      uTilt: { value: side * -0.09 },
      uEyeTop: { value: new THREE.Color('#d7f346') },
      uEyeBottom: { value: new THREE.Color('#bde62c') },
      uPupilCol: { value: new THREE.Color('#0c0d0f') },
      uLashCol: { value: new THREE.Color('#0b0c10') },
      uPupilCenter: { value: new THREE.Vector2(0, 0) },
      uPupilRad: { value: new THREE.Vector2(0.43, 0.67) },
      uCross: { value: 0 },
      uCurious: { value: 0 },
      uShineAmt: { value: 0 },
      uIs3D: { value: 1 },
      uLimbalAmt: { value: 0.28 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
    vertexShader: `
      varying vec2 vEye;
      void main() {
        vEye = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uSide;
      uniform vec2 uScale;
      uniform float uTilt;
      uniform vec3 uEyeTop;
      uniform vec3 uEyeBottom;
      uniform vec3 uPupilCol;
      uniform vec3 uLashCol;
      uniform vec2 uPupilCenter;
      uniform vec2 uPupilRad;
      uniform float uCross;
      uniform float uCurious;
      uniform float uShineAmt;
      uniform float uIs3D;
      uniform float uLimbalAmt;
      varying vec2 vEye;

      void main() {
        // Apply KuroCat's subtle cheeky outward eye tilt
        float ct = cos(uTilt);
        float st = sin(uTilt);
        vec2 rotEye = vec2(vEye.x * ct - vEye.y * st, vEye.x * st + vEye.y * ct);
        vec2 p = rotEye / max(uScale, vec2(0.05));

        float r = length(p);
        float aa = max(fwidth(r), 0.016);
        float outerMask = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
        if (outerMask < 0.004) discard;

        // Zero-seam grumpy slanted upper eyelid: discards above angled brow so real 3D fur shows cleanly
        float lidAlpha = 1.0;
        float lashMask = 0.0;
        float lidShadow = 0.0;
        if (uCross > 0.01) {
          float lidY = mix(1.18, 0.22, uCross) + uSide * p.x * 0.34 * uCross;
          float lashH = 0.105 * smoothstep(0.05, 0.35, uCross);
          float lidDist = p.y - lidY;
          if (lidDist > lashH + aa) discard;
          lidAlpha = 1.0 - smoothstep(lashH - aa, lashH + aa, lidDist);
          lashMask = smoothstep(-aa, aa, lidDist);
          lidShadow = smoothstep(-0.24, 0.0, lidDist) * 0.25 * uCross;
        }

        // Luminous glass-cabochon iris gradient
        float ty = clamp(0.5 - p.y * 0.5, 0.0, 1.0);
        vec3 col = mix(uEyeTop, uEyeBottom, ty);
        if (uIs3D > 0.5) {
          col *= mix(1.0, 0.88, smoothstep(0.26, 0.94, p.y));
          float crescent = smoothstep(0.08, 0.85, -p.y) * (1.0 - smoothstep(0.68, 0.94, r));
          col = mix(col, min(col * 1.18 + vec3(0.04), vec3(1.0)), crescent * 0.36);
        }
        float limbal = smoothstep(0.84, 0.98, r);
        col = mix(col, col * 0.50 + vec3(0.01), limbal * uLimbalAmt);

        // Crisp elliptical pupil strictly clipped inside iris boundary
        vec2 pd = (p - uPupilCenter) / max(uPupilRad, vec2(0.05));
        float pr = length(pd);
        float paa = max(fwidth(pr), 0.032);
        float pupilMask = (1.0 - smoothstep(1.0 - paa, 1.0 + paa, pr)) * (1.0 - smoothstep(0.90, 0.96, r));
        col = mix(col, uPupilCol, pupilMask);

        col *= (1.0 - lidShadow);

        // Specular catchlights (off on calm Black Cat for iconic KuroCat gaze; sparkles in Curious & light breeds!)
        if (uShineAmt > 0.02) {
          float sAmt = clamp(uShineAmt, 0.0, 1.35);
          vec2 d1 = p - (uPupilCenter * 0.42 + vec2(-0.28, 0.32));
          float r1 = 0.205 * sAmt;
          float h1 = 1.0 - smoothstep(r1 - 0.026, r1 + 0.020, length(d1));

          vec2 d2 = p - (uPupilCenter * 0.34 + vec2(0.29, -0.30));
          float r2 = 0.10 * sAmt;
          float h2 = 1.0 - smoothstep(r2 - 0.022, r2 + 0.018, length(d2));

          float h3 = 0.0;
          if (uCurious > 0.15) {
            vec2 d3 = p - (uPupilCenter * 0.30 + vec2(-0.36, -0.17));
            float r3 = 0.085 * uCurious;
            h3 = 1.0 - smoothstep(r3 - 0.020, r3 + 0.016, length(d3));
          }
          float hi = clamp(max(h1, max(h2, h3)), 0.0, 1.0) * (1.0 - smoothstep(0.90, 0.97, r));
          col = mix(col, vec3(1.0), hi * min(1.0, uShineAmt * 1.15));
        }

        col = mix(col, uLashCol, lashMask);

        float alpha = outerMask * lidAlpha;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Lightweight studio-lit plastic / plush / brushed-metal shader for 3D gaming headphones.
 * Matches KuroCat's volumetric fur key light in `3d` mode and switches cleanly to flat cel colors in `3d-flat`.
 */
function createHeadsetMaterial(
  hexColor: string,
  specStrength = 0.22,
  rimStrength = 0.24,
  rimHex = '#8ea2c4',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(hexColor) },
      uRim: { value: new THREE.Color(rimHex) },
      uSpec: { value: specStrength },
      uRimAmt: { value: rimStrength },
      uIs3D: { value: 1 },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBase;
      uniform vec3 uRim;
      uniform float uSpec;
      uniform float uRimAmt;
      uniform float uIs3D;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec3 col = uBase;
        if (uIs3D > 0.5) {
          vec3 N = normalize(vNormalV);
          vec3 V = normalize(vViewPos);
          vec3 L = normalize(vec3(-0.35, 0.72, 0.60));
          float ndl = dot(N, L);
          float wrap = clamp(ndl * 0.52 + 0.58, 0.22, 1.15);
          col = uBase * mix(0.62, 1.18, wrap);
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 26.0) * uSpec;
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4) * uRimAmt;
          col += vec3(spec) + uRim * fres;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Skin-aware paint job for the shared 3D gaming headset.
 * `GAMING_HEADSET_PALETTE` preserves the original charcoal / titanium / RGB-LED look;
 * `mangaHeadsetPalette` re-derives every color from a Chiikawa-style skin so the
 * headphones read as part of the flat comic character instead of a realistic prop.
 */
interface HeadsetPartStyle {
  base: string;
  spec: number;
  rim: string;
  rimAmt: number;
}

interface HeadsetPalette {
  shell: HeadsetPartStyle;
  pad: HeadsetPartStyle;
  metal: HeadsetPartStyle;
  boom: HeadsetPartStyle;
  ledA: THREE.Color;
  ledB: THREE.Color;
  micLed: THREE.Color;
  /** Gaming look only — the manga headset keeps LEDs switched off for a clean silhouette. */
  showLed: boolean;
  /** Manga look only — show the 小八挎包小鱼 earcup decal. */
  showDecal: boolean;
  /** Manga look only — chunky inverted-hull comic outline around every headset part. */
  showOutline: boolean;
}

const GAMING_HEADSET_PALETTE: HeadsetPalette = {
  shell: { base: '#242934', spec: 0.28, rim: '#8da4c9', rimAmt: 0.28 },
  pad: { base: '#384050', spec: 0.12, rim: '#7f8da6', rimAmt: 0.16 },
  metal: { base: '#a2afc4', spec: 0.58, rim: '#e6f0ff', rimAmt: 0.34 },
  boom: { base: '#202530', spec: 0.20, rim: '#7889a6', rimAmt: 0.20 },
  // Raw working-space floats keep the original lime ↔ cyan breathing exactly as tuned.
  ledA: new THREE.Color().setRGB(0.83, 0.96, 0.24),
  ledB: new THREE.Color().setRGB(0.24, 0.95, 0.92),
  micLed: new THREE.Color().setRGB(0.22, 0.97, 0.82),
  showLed: true,
  showDecal: false,
  showOutline: false,
};

function scaleHexColor(hex: string, factor: number): string {
  return `#${new THREE.Color(hex).multiplyScalar(factor).getHexString()}`;
}

function shiftHexColor(hex: string, h: number, s: number, l: number): string {
  return `#${new THREE.Color(hex).offsetHSL(h, s, l).getHexString()}`;
}

let fishTextureCache: THREE.CanvasTexture | null = null;

/**
 * The little blue fish from 小八's crossbody bag, traced 1:1 from the owner's reference
 * (issue DEV-168 attachment): plump body facing left, crescent tail, single dot eye,
 * flat comic fill with a chunky dark outline.
 */
function getFishTexture(): THREE.CanvasTexture {
  if (fishTextureCache) return fishTextureCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // Body + tail as one chunky outline stroke, drawn on a 128px canvas.
  g.beginPath();
  g.moveTo(12, 70); // mouth (front, left)
  g.quadraticCurveTo(2, 50, 19, 34); // rounded head
  g.quadraticCurveTo(46, 14, 78, 24); // back dome
  g.quadraticCurveTo(92, 28, 98, 39); // shoulder into tail
  g.lineTo(122, 22); // tail top edge
  g.quadraticCurveTo(110, 58, 122, 92); // concave trailing edge
  g.lineTo(98, 81); // tail bottom edge back to body
  g.quadraticCurveTo(82, 100, 52, 97); // belly
  g.quadraticCurveTo(24, 95, 12, 70); // belly front to mouth
  g.closePath();
  g.fillStyle = '#b0d0e8';
  g.fill();
  g.strokeStyle = '#33363f';
  g.lineWidth = 6.5;
  g.stroke();

  // Dot eye near the front-top, like the reference.
  g.fillStyle = '#33363f';
  g.beginPath();
  g.arc(31, 46, 5.2, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  fishTextureCache = tex;
  return tex;
}

function mangaHeadsetPalette(skin: CatSkinConfig): HeadsetPalette {
  const outline = skin.outlineColor ?? '#412521';
  // 小八's headphones are a sky-blue comic prop with chunky black outline: every trim
  // part melts into the shell blue, the glowing LED ring stays switched off, and each
  // earcup carries the little blue fish from the crossbody bag (see getFishTexture).
  const sky = skin.accentColor ?? '#7fb3e0';
  return {
    // Sky-blue plush shells with a dark comic rim instead of glossy charcoal.
    shell: { base: sky, spec: 0.06, rim: outline, rimAmt: 0.22 },
    pad: { base: scaleHexColor(sky, 0.90), spec: 0.05, rim: outline, rimAmt: 0.12 },
    // Rims, caps, yokes and sliders share the shell sky blue for a minimal two-tone look.
    metal: { base: sky, spec: 0.08, rim: outline, rimAmt: 0.12 },
    boom: { base: outline, spec: 0.10, rim: outline, rimAmt: 0.14 },
    ledA: new THREE.Color(sky),
    ledB: new THREE.Color(sky),
    micLed: new THREE.Color(sky),
    showLed: false,
    showDecal: true,
    showOutline: true,
  };
}

/**
 * Original KuroCat 3D Engine:
 * Sculpted directly from KuroCat's iconic continuous BODY_SLICES mochi-pear silhouette
 * (NO KeyCat white sticker rim, NO bobblehead neck seam, NO tall KeyCat ears, NO wired mouse).
 */
export class KuroCatEngine3D {
  private edgePeek: {
    render(heads: HeadBounds[], mirrored: boolean, headwear?: HeadBounds, pawColor?: string): void;
    cursorAt(index: number, relX: number, relY: number): [number, number] | undefined;
  } | null = null;
  private edgePeekAt = -Infinity;
  private readonly headPatSwat = new HeadPatSwat();
  private readonly pickup = new PetPickup3D();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private dizzyAt = -Infinity;
  private dizzyReducedMotion = false;
  private pawHandoff: PawHandoff3D | null = null;
  private cooperation: DuoCooperation3D | null = null;
  private cooperationReducedMotion = false;
  private pendingDuoExit: CatSkinConfig | null = null;
  private pendingHandoffSkin: CatSkinConfig | null = null;
  private tailPickerActive = false;

  public setTailPickerActive(active: boolean): void {
    this.tailPickerActive = active;
    if (active) {
      this.pickup.end();
      this.finishPawHandoff();
      this.settleDuoTransition();
      this.cancelHeadPatSwat();
      this.clearDragDizzy();
      if (this.cooperation) {
        this.cooperation.releaseAll();
        this.clearKeyPopups();
      }
    }
  }

  private cancelHeadPatSwat(): void {
    this.headPatSwat.cancel();
    if (this.longhairModel) this.longhairModel.swatPaw.root.visible = false;
    this.clawScratches.clear();
  }

  public playDragDizzy(): void {
    if ((!this.cooperation && !this.hachiware?.root.visible && !usesLonghairRig(this.currentSkin?.id)) || this.privacyMode || this.tailPickerActive) return;
    this.finishPawHandoff();
    this.cancelHeadPatSwat();
    this.cooperation?.shake(this.elapsed);
    this.petting = false;
    this.squintAmt = 0;
    this.idleAct = null;
    this.curiousUntil = -100;
    this.pointerSamples.length = 0;
    catAudio.setPurrIntensity(0);
    this.dizzyAt = this.elapsed;
    this.dizzyReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.cooperation) this.cooperationReducedMotion = this.dizzyReducedMotion;
    this.wake();
  }

  public beginPetDrag(): void {
    this.pickup.begin();
  }

  public movePetDrag(dx: number, dy: number): void {
    if (this.pickup.move(this.mirrored ? -dx : dx, dy)) {
      this.finishPawHandoff();
      this.cancelHeadPatSwat();
      this.cooperation?.shake(this.elapsed);
      this.petting = false;
      this.squintAmt = 0;
      catAudio.setPurrIntensity(0);
      this.wake();
    }
    if (this.pickup.moving) this.wakeRendering();
  }

  public endPetDrag(): void {
    this.pickup.end();
    if (this.pickup.moving) this.wakeRendering();
  }

  public setEdgePeek(peek: KuroCatEngine3D['edgePeek']): void {
    this.edgePeek = peek;
    this.edgePeekAt = this.elapsed;
    this.cursorActiveAt = -Infinity;
    this.lastCamKey = '';
    if (peek) {
      this.finishPawHandoff();
      this.settleDuoTransition();
      this.cancelHeadPatSwat();
      this.clearDragDizzy();
      this.clearKeyPopups();
    }
    this.wakeRendering();
  }

  private clearDragDizzy(): void {
    this.dizzyAt = -Infinity;
    for (const star of this.dizzyStars) star.visible = false;
  }

  private updateDizzyStars(age: number, weight: number): void {
    const center = weight > 0.005 ? this.headMount.localToWorld(this.tmpFxPos.set(0, 0.64, 0.12)) : this.tmpFxPos;
    positionDizzyStars(this.dizzyStars, center, this.camera, this.dizzyReducedMotion ? 0 : age * 6.5, weight);
  }

  public hitTestKeyAtClientPoint(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    if (!this.desk.deskGroup.visible || rect.width < 2 || rect.height < 2) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(
      this.sceneX((clientX - rect.left) / rect.width) * 2 - 1,
      1 - (clientY - rect.top) / rect.height * 2,
    ), this.camera);
    return this.desk.hitTestKey(this.raycaster);
  }

  public getKeyboardClientBounds(): DOMRect {
    const rect = this.canvas.getBoundingClientRect();
    const box = new THREE.Box3().setFromObject(this.desk.boardGroup);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const p = new THREE.Vector3(x, y, z).project(this.camera);
      const cx = rect.left + this.sceneX((p.x + 1) / 2) * rect.width;
      const cy = rect.top + (1 - p.y) * rect.height / 2;
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
    }
    return new DOMRect(x0, y0, x1 - x0, y1 - y0);
  }

  private desktopHeads(): HeadBounds[] {
    if (this.cooperation) return this.cooperation.projectHeads(this.camera);
    if (this.hachiware?.root.visible) return [this.hachiware.projectHead(this.camera)];
    return this.longhairActive && this.longhairModel ? [this.longhairModel.projectHead(this.camera)] : [];
  }

  public desktopHeadFractions(): number[] {
    return this.desktopHeads().map(([, top, , bottom]) => bottom - top);
  }

  public featherWandHeadFraction(): number | null {
    const heights = this.desktopHeadFractions().filter((height) => Number.isFinite(height) && height > .02 && height < .85);
    return heights.length ? heights.reduce((sum, height) => sum + height, 0) / heights.length : null;
  }

  public setHeadPatSwatChance(chance: number | undefined): void {
    this.headPatSwat.chance = normalizeSwatChance(chance);
    this.cooperation?.setSwatChance(this.headPatSwat.chance);
  }

  public setMouseRestSeconds(seconds: number | undefined): void {
    this.mouseRestSeconds = normalizeMouseRestSeconds(seconds);
  }

  private isCursorOverHead(): boolean {
    this.raycaster.setFromCamera(this.cursorNdc, this.camera);
    const hachiware = this.hachiware?.root.visible ? this.hachiware : null;
    if (hachiware) {
      const hits = this.raycaster.intersectObject(hachiware.coat, false);
      const headBase = this.headMount.getWorldPosition(this.tmpV1).y - .32;
      return hits.some((hit) => hit.point.y >= headBase);
    }
    const targets = this.longhairActive && this.longhairModel ? this.longhairModel.hitMeshes : this.petMeshes;
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits.length > 0 && hits[0].point.y >= 1.15;
  }

  private isCursorNearCat(nx: number, ny: number): boolean {
    const is108 = this.desk.getLayoutId() === '108';
    const dx = (nx - (is108 ? 0.51 : 0.48)) / (is108 ? 0.21 : 0.25);
    const dy = (ny - 0.49) / 0.27;
    return dx * dx + dy * dy <= 1;
  }

  private moveHeadPat(nx: number, ny: number, overCat: boolean, overHead: boolean): void {
    const eligible = !this.pawHandoff && supportsHeadPatSwat(this.currentSkin?.id) &&
      this.elapsed - this.dizzyAt >= DRAG_DIZZY_SECONDS &&
      !this.tailPickerActive && !this.privacyMode && !this.leftMouseDown && !this.rightMouseDown &&
      !this.paws.L.down && !this.paws.R.down;
    const now = this.elapsed * 1000;
    const approached = this.currentSkin?.id === ORANGE_WHITE_LONGHAIR.id &&
      this.headPatSwat.approach(now, eligible && overCat);
    const rubbed = this.headPatSwat.move(nx * 420, ny * 440, now, eligible && overHead);
    if (approached || rubbed) {
      this.petting = false;
      this.squintAmt = 0;
      this.curiousUntil = -100;
      this.idleAct = null;
      this.crossHuffDir = this.cursorNdc.x >= 0 ? -1 : 1;
      catAudio.setPurrIntensity(0);
      this.wake();
    }
  }

  private sootheTudou(): void {
    if (this.currentSkin?.id !== TUDOU.id) return;
    this.isCross = false;
    this.annoy = 0;
    this.sCross.set(0);
  }

  private petHead(x: number, duration: number): void {
    if (this.pawHandoff || this.elapsed - this.dizzyAt < DRAG_DIZZY_SECONDS) return;
    const startingPet = !this.petting;
    this.sootheTudou();
    this.petting = true;
    this.petUntil = this.elapsed + duration;
    this.petX = clamp(x, -1, 1);
    this.wake();
    if (startingPet) this.triggerSpeechScene('pat');
  }
  public showKeyBubbles = true;
  public privacyMode = false;
  /** 台词气泡事件出口：由 main.ts 注入调度器回调（入睡、睡醒、摸头、互动动作等场景）。 */
  public onSpeechScene: SpeechSceneHandler | null = null;

  /** 手动触发一个台词场景（入睡、钓鱼收获等内部事件也会调用）。 */
  public triggerSpeechScene(scene: string, vars?: SpeechRequestVars): void {
    this.onSpeechScene?.(scene, vars);
  }

  /**
   * 台词气泡锚点：角色头顶上方的窗口像素坐标（已处理 3D 投影与镜像
   * 翻转），供 DOM 气泡层跟随。返回 false 表示当前不适合展示。
   */
  public getSpeechAnchor(out: SpeechAnchor): boolean {
    if (this.privacyMode || this.edgePeek) return false;
    const head = this.headMount.getWorldPosition(this.tmpV1);
    head.y += 0.78;
    head.project(this.camera);
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    let x = (head.x + 1) / 2 * w;
    const y = (1 - head.y) / 2 * h;
    if (this.mirrored) x = w - x;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    out.x = x;
    out.y = y;
    out.flip = x > w * 0.72;
    return true;
  }

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly defaultLimbs = new THREE.Group();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly desk: KeyboardAndMouse3D;
  private readonly furSystem = new FurShaderSystem();

  private readonly catRoot = new THREE.Group();
  private readonly catShadow: THREE.Mesh;
  private readonly homePos = new THREE.Vector3(0.02, 0, -0.02);
  private readonly bodyGeo: THREE.LatheGeometry;
  private readonly bodyMesh: THREE.Mesh;
  private readonly outlineSamplePts: THREE.Vector3[];
  private longhairModel: LonghairModel3D | null = null;
  private longhairActive = false;
  private readonly sculptedModels = new Map<string, { model: LonghairModel3D; tail: SimpleLimb3D }>();

  // Head mount tracks exact head pivot inside the continuous one-piece body mesh
  private readonly headMount = new THREE.Group();
  private hachiware: HachiwareModel3D | null = null;
  private hachiwareOutfit?: string | null;
  private hachiwareHeldPropsHidden = false;
  private hachiwareCarton: HachiwareCarton3D | null = null;
  private readonly headsetGroup = new THREE.Group();
  private readonly headsetShaderMats: THREE.ShaderMaterial[] = [];
  private readonly headsetMats: {
    shell?: THREE.ShaderMaterial;
    pad?: THREE.ShaderMaterial;
    metal?: THREE.ShaderMaterial;
    boom?: THREE.ShaderMaterial;
  } = {};
  private readonly headsetLedA = new THREE.Color().setRGB(0.83, 0.96, 0.24);
  private readonly headsetLedB = new THREE.Color().setRGB(0.24, 0.95, 0.92);
  private readonly headsetMicLedColor = new THREE.Color().setRGB(0.22, 0.97, 0.82);
  private headsetLedMesh: THREE.Mesh | null = null;
  private headsetMicLedMesh: THREE.Mesh | null = null;
  private headsetLedOn = true;
  private readonly headsetDecalMeshes: THREE.Mesh[] = [];
  private readonly headsetOutlineMeshes: THREE.Mesh[] = [];
  private readonly headsetLedMat = new THREE.MeshBasicMaterial({ color: '#d4f53d' });
  private readonly headsetMicLedMat = new THREE.MeshBasicMaterial({ color: '#52f7d4' });
  private readonly sHeadset = new Spring1D(0, 5.4, 0.70);
  private headsetOn = false;
  private readonly collarGroup = new THREE.Group();
  private readonly collarMat: THREE.MeshBasicMaterial;
  private tudouCollar: ReturnType<LonghairModel3D['createTudouCollar']> | null = null;
  private readonly bellGroup = new THREE.Group();
  private readonly collarY = 1.32;
  private readonly collarR: number;

  private readonly ears: Array<{ group: THREE.Group; mesh: THREE.Mesh; s: -1 | 1; tilt: number }> = [];
  private readonly eyes: Array<{
    s: -1 | 1;
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    closedArc: THREE.Mesh;
    squintSlit: THREE.Mesh;
    blush: THREE.Mesh;
  }> = [];
  private readonly faceGroup = new THREE.Group();
  private readonly whiskers: THREE.Mesh;

  // Shared materials updated on skin switch
  private readonly pawMat: THREE.ShaderMaterial;
  private readonly clawScratches: ScreenClawScratches3D;
  private readonly hindPaws: THREE.Mesh[] = [];
  private readonly carriedFrontFeet: THREE.Mesh[] = [];
  private readonly toeMat = new THREE.MeshBasicMaterial({ color: '#343640', depthTest: true });
  private readonly lidArcMat = new THREE.MeshBasicMaterial({
    color: '#d4f044',
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly squintMat = new THREE.MeshBasicMaterial({
    color: '#d4f044',
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly whiskerMat = new THREE.MeshBasicMaterial({
    color: '#d4d8e0',
    transparent: true,
    opacity: 0.62,
    depthTest: true,
    depthWrite: false,
  });
  private readonly noseMat = new THREE.MeshBasicMaterial({
    color: '#ee8e9e',
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly mouthMat = new THREE.MeshBasicMaterial({
    color: '#5c524c',
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly blushMat = new THREE.MeshBasicMaterial({
    map: makeBlushTexture(),
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  private readonly tuckLineMat = new THREE.MeshBasicMaterial({
    color: '#aeb4c0',
    transparent: true,
    opacity: 0.36,
    depthTest: true,
    depthWrite: false,
  });

  // Articulated sleek arms & graceful tail
  private readonly arms: Array<{
    s: -1 | 1;
    limb: SimpleLimb3D;
    paw: THREE.Mesh;
    tuckArc: THREE.Mesh;
    shoulderLocal: THREE.Vector3;
    shoulder: THREE.Vector3;
    c1: THREE.Vector3;
    c2: THREE.Vector3;
    hand: THREE.Vector3;
  }> = [];
  private readonly tailLimb: SimpleLimb3D;
  private readonly tailCurve: THREE.CatmullRomCurve3;
  private longhairTail: SimpleLimb3D | null = null;
  // Sleek graceful KuroCat tail curving smoothly out to the right & gently curling up at tip
  private readonly tailRestPts = [
    new THREE.Vector3(0.56, 0.24, -0.14),
    new THREE.Vector3(0.84, 0.16, -0.18),
    new THREE.Vector3(1.10, 0.24, -0.20),
    new THREE.Vector3(1.26, 0.42, -0.18),
    new THREE.Vector3(1.36, 0.56, -0.16),
    new THREE.Vector3(1.48, 0.62, -0.14),
  ];
  private readonly tailSleepPts = [
    new THREE.Vector3(0.56, 0.12, -0.14),
    new THREE.Vector3(0.96, 0.10, 0.02),
    new THREE.Vector3(1.14, 0.10, 0.30),
    new THREE.Vector3(1.04, 0.10, 0.58),
    new THREE.Vector3(0.82, 0.10, 0.72),
    new THREE.Vector3(0.56, 0.10, 0.76),
  ];
  private readonly tailThumpPts = [
    new THREE.Vector3(0.56, 0.24, -0.14),
    new THREE.Vector3(0.84, 0.12, -0.12),
    new THREE.Vector3(1.08, 0.06, -0.02),
    new THREE.Vector3(1.26, 0.05, 0.10),
    new THREE.Vector3(1.42, 0.05, 0.18),
    new THREE.Vector3(1.56, 0.06, 0.22),
  ];

  private readonly angerSprite: THREE.Sprite;
  private readonly dizzyStars: THREE.Sprite[];
  private readonly popups: Popup3D[] = [];
  private readonly fxList: Fx3D[] = [];
  private readonly petMeshes: THREE.Object3D[] = [];
  private readonly raycaster = new THREE.Raycaster();

  // 240Hz Springs
  private readonly sShift = new Spring1D(0, 1.85, 0.72);
  private readonly sHunch = new Spring1D(0, 1.75, 0.78);
  private readonly sSquash = new Spring1D(0, 2.3, 0.54);
  private readonly sYaw = new Spring1D(0, 2.8, 0.72);
  private readonly sPitch = new Spring1D(-0.04, 2.6, 0.70);
  private readonly sRoll = new Spring1D(0, 2.4, 0.62);
  private readonly sGazeX = new Spring1D(0, 9.2, 0.94);
  private readonly sGazeY = new Spring1D(0, 9.2, 0.94);
  private readonly sEars = new Spring1D(0, 5.2, 0.36);
  private readonly sCross = new Spring1D(0, 1.8, 0.88);
  private readonly sCurious = new Spring1D(0, 3.6, 0.74);
  private readonly sDeskHop = new Spring1D(0, 9.2, 0.34);

  // Turntable 360° orbit camera springs (0 = iconic KuroCat elevated front angle)
  private orbitAzimuthTarget = 0;
  private orbitElevTarget = 24.5;
  private readonly sOrbitAz = new Spring1D(0, 4.2, 0.86);
  private readonly sOrbitEl = new Spring1D(24.5, 4.2, 0.86);
  private readonly camAnchor = new THREE.Vector3(0.06, 0.82, 0.36);

  // State machine
  private currentSkin: CatSkinConfig | null = null;
  private currentPalette: FurPalette3D | null = null;
  private renderStyle: RenderStyle3D = '3d';
  private collarId: CollarColorId = 'none';
  private embedded = false;
  private renderScale = 1.0;
  private tailKeyMode: TailKeyMode = 'smart';
  private tailKeyIdSet = new Set<string>(DEFAULT_TAIL_KEY_IDS);
  private bend = { x: 0, z: 0, squash: 0, bellySwell: 0 };
  private headRot = { pitch: -0.04, yaw: 0, roll: 0 };
  private readonly sHachiwareStepX = new Spring1D(0, 7, .91);
  private readonly sHachiwareStepZ = new Spring1D(0, 7, .91);
  private readonly sHachiwareSeat = new Spring1D(0, 2.45, 1);
  private hachiwareCheekSupport = 0;
  private screenshotSelecting = false;
  private screenshotShutterAt = -Infinity;
  private screenshotLift = 0;
  private nextHachiwarePaw: 'L' | 'R' = 'L';
  private keyboardHidden = false;
  private hachiwareDeskPropsHidden = false;
  private mirrored = false;

  private paws: { L: PawTrack3D; R: PawTrack3D };
  private tailTap = {
    keyId: null as string | null,
    t0: -100,
    dur: 0.17,
    from: 0,
    down: false,
    landAt: -100,
    reach: 0,
    hover: 0.12,
    tip: new THREE.Vector3(),
  };

  private rafId: number | null = null;
  private idleTimer: number | null = null;
  private isIdlePacing = false;
  private lastFrameMs = 0;
  private directRafPrevMs = 0;
  private vsyncMs = 16.67;
  private vsyncSamples = 0;
  private gameActive = false;
  private lastCamKey = '';
  private elapsed = 0;
  private lastInput = 0;
  private lastKey = -100;
  private lastMouse = -100;
  private mouseRestSeconds = DEFAULT_MOUSE_REST_SECONDS;
  private hachiwareFocusTongue: HachiwareFocusExpression | null = null;
  private hachiwareIdleRest = 0;
  private hachiwareDeskSleep = false;
  private lastMouseNX = 0.5;
  private lastMouseNY = 0.5;
  private lastCursorRelX = 0.5;
  private lastCursorRelY = 0.5;
  private leftMouseDown = false;
  private rightMouseDown = false;
  private cursorNdc = new THREE.Vector2(0, 0);
  private readonly edgeCursorNdc = [new THREE.Vector2(), new THREE.Vector2()];
  private cursorActiveAt = -100;
  private pointerSamples: Array<{ t: number; dist: number }> = [];
  private lastSampleX: number | null = null;
  private lastSampleY: number | null = null;
  private lastSampleT = -100;

  private petting = false;
  private petUntil = -100;
  private petX = 0;
  private rub = 0;
  private squintAmt = 0;
  private asleep = false;
  private sleepAmt = 0;
  private wakeAt = -100;
  private nextBlink = 2.8;
  private nextZ = 0;
  private privacyClose = 0;

  private strokes: number[] = [];
  private excite = 0;
  private tailPhase = 0;
  private annoy = 0;
  private lastPoke = -100;
  private isCross = false;
  private crossSince = -100;
  private crossHuffDir: -1 | 1 = -1;
  private thumpPhase = 0;
  private thumpLift = 0;
  private thumpLash = 0;
  private lastSlam = -100;
  private curiousUntil = -100;
  private idleAct: IdleAct3D | null = null;
  private nextIdleAct = 4.5;

  private readonly tmpV1 = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpV3 = new THREE.Vector3();
  private readonly tmpTailAttached = new THREE.Vector3();
  private readonly tmpTailLoose = new THREE.Vector3();
  private readonly tmpTailScratch = new THREE.Vector3();
  private readonly tmpTailPath = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private readonly tmpPawLocal = new THREE.Vector3();
  private readonly tmpArmOff = new THREE.Vector3();
  private readonly tmpFxPos = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, options?: { embedded?: boolean }) {
    this.canvas = canvas;
    this.embedded = Boolean(options?.embedded);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'low-power',
    });
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(22, 1.35, 0.1, 100);
    this.scene.add(this.camera);
    this.clawScratches = new ScreenClawScratches3D(this.camera);
    this.desk = new KeyboardAndMouse3D(this.scene);
    this.pawMat = this.furSystem.createMaterial('PAW');

    // 1) Original KuroCat Continuous One-Piece Mochi-Pear Silhouette (exact BODY_SLICES proportions!)
    this.catRoot.position.copy(this.homePos);
    this.catRoot.scale.setScalar(SOLO_CAT_SCALE);
    this.scene.add(this.catRoot);

    // Soft studio contact shadow underneath the plush sitting body
    this.catShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 1.75),
      new THREE.MeshBasicMaterial({
        map: makeSoftShadowTex(),
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
      }),
    );
    this.catShadow.rotation.x = -Math.PI / 2;
    this.catShadow.position.set(0, 0.003, 0.02);
    this.catRoot.add(this.catShadow);

    // Exact measured KuroCat BODY_SLICES (forehead 49 -> cheeks 60 -> plush neck 52 -> chest 62 -> belly 70 -> thighs 73 -> base 46)
    const bodyCurve = createCatBodyProfile();
    this.outlineSamplePts = bodyCurve.getSpacedPoints(360);
    const profile = bodyCurve
      .getSpacedPoints(48)
      .map((q) => new THREE.Vector2(Math.max(0, q.x), q.y));
    profile[0].x = 0;
    profile[profile.length - 1].x = 0;

    this.bodyGeo = new THREE.LatheGeometry(profile, 56);
    // Bake Z_SCALE directly into geometry so 3D head-tilt vertex rotation has ZERO ellipse distortion!
    const bPos = this.bodyGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      bPos.setZ(i, bPos.getZ(i) * Z_SCALE);
    }
    this.bodyGeo.computeVertexNormals();
    this.bodyGeo.setAttribute('rest', this.bodyGeo.attributes.position.clone());

    this.bodyMesh = new THREE.Mesh(this.bodyGeo, this.furSystem.createMaterial('CAT_BODY'));
    this.bodyMesh.frustumCulled = false;
    this.catRoot.add(this.bodyMesh);
    this.petMeshes.push(this.bodyMesh);

    // 2) Subtle Grounded Side Hind Paws tucked cleanly beside lower thighs (zero white KeyCat outline!)
    const pawGeo = makePlushPawGeo();
    for (const s of [-1, 1] as const) {
      const hp = new THREE.Mesh(pawGeo, this.pawMat);
      hp.scale.set(0.185, 0.11, 0.165);
      hp.position.set(s * 0.56, 0.065, 0.34);
      hp.rotation.y = s * 0.24;
      this.catRoot.add(hp);
      this.hindPaws.push(hp);
      const carriedFoot = new THREE.Mesh(pawGeo, this.pawMat);
      carriedFoot.visible = false;
      this.catRoot.add(carriedFoot);
      this.carriedFrontFeet.push(carriedFoot);
    }

    // 3) Optional 3D Collar + Swinging Gold Bell (off by default to stay 100% pure original KuroCat!)
    this.collarR = this.radiusAtY(this.collarY);
    const COLLAR_LIFT = 0.055;
    this.collarMat = withTowardEye(
      new THREE.MeshBasicMaterial({ color: '#d9483b' }),
      COLLAR_LIFT,
    ) as THREE.MeshBasicMaterial;
    const bellMat = withTowardEye(new THREE.MeshBasicMaterial({ color: '#edb938' }), COLLAR_LIFT);
    const band = createCleanLimb(this.collarGroup, {
      segments: 38,
      radial: 8,
      fill: this.collarMat,
      order: 2,
    });
    const bandRadius = this.collarR + 0.012;
    band.update((t, out) => {
      const angle = mix(-1.35, 1.35, t);
      out.set(Math.sin(angle) * bandRadius, 0.012 * (1 - Math.cos(angle)), Math.cos(angle) * bandRadius * Z_SCALE);
    }, collarRadius);
    this.bellGroup.position.set(0, -0.012, (this.collarR + 0.044) * Z_SCALE);
    {
      const RB = 0.068;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(RB, 20, 14), bellMat);
      const makeDecal = (color: string) =>
        withTowardEye(new THREE.MeshBasicMaterial({ color, depthTest: false }), COLLAR_LIFT + 0.01);
      const slit = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.012), makeDecal('#1d1d1b'));
      slit.position.set(0, -0.020, Math.sqrt(RB * RB - 0.02 * 0.02) + 0.002);
      slit.rotation.x = -0.33;
      const glint = new THREE.Mesh(new THREE.CircleGeometry(0.014, 12), makeDecal('#fff6d8'));
      glint.position.set(-0.020, 0.022, Math.sqrt(RB * RB - 0.02 * 0.02 - 0.022 * 0.022) + 0.002);
      glint.rotation.set(-0.35, -0.35, 0);
      const loop = new THREE.Mesh(
        new THREE.TorusGeometry(0.019, 0.006, 8, 16),
        withTowardEye(new THREE.MeshBasicMaterial({ color: '#1d1d1b' }), COLLAR_LIFT),
      );
      loop.position.y = RB + 0.009;
      const hang = new THREE.Group();
      hang.position.y = -(RB + 0.016);
      hang.add(ball, slit, glint, loop);
      this.bellGroup.add(hang);
    }
    this.collarGroup.add(this.bellGroup);
    this.collarGroup.visible = false;
    this.catRoot.add(this.collarGroup);

    // 4) Head Mount (tracks exact head center y=HEAD_CY inside continuous body mesh!)
    this.headMount.position.set(0, HEAD_CY, 0);
    this.catRoot.add(this.headMount);

    // 5) Compact Rounded KuroCat 3D Ears (snug, slightly upright triangular cat tips matching Panel 1!)
    const earGeo = createCatEarGeometry();
    for (const s of [-1, 1] as const) {
      const g = new THREE.Group();
      g.position.set(s * 0.295, 0.255, -0.015);
      g.rotation.set(-0.06, 0, -s * 0.06);
      g.scale.set(1.0, 1.04, 1.0);
      const mesh = new THREE.Mesh(earGeo, this.furSystem.createMaterial('EAR', s));
      mesh.scale.set(1, 1, 0.56);
      g.add(mesh);
      this.headMount.add(g);
      this.ears.push({ group: g, mesh, s, tilt: 0.06 });
      this.petMeshes.push(mesh);
    }

    // 6) Curved Surface-Conforming KuroCat Eyes + Petting Lazy Slits + Closed Sleep Arcs + Soft Blush
    for (const s of [-1, 1] as const) {
      const lx = s * 0.232;
      const ly = 0.105; // headMount local -> world y = 1.665 (exact KuroCat eye line!)

      const eyeGeo = this.makeCurvedFacePatchGeo(lx, ly, EYE_MAX_RX, EYE_MAX_RY, 0.024, 20);
      const eyeMat = createEyeShaderMaterial(s);
      const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
      eyeMesh.renderOrder = 10;

      // Gentle U-shaped closed arc for sleep / password privacy / blink
      const closedArc = new TaperTube3D(18, 6, this.lidArcMat, 14);
      closedArc.update(
        (t, out) => {
          const x = lx + mix(-0.132, 0.132, t);
          const y = ly - 0.042 * Math.sin(t * Math.PI);
          out.set(x, y, this.surfaceZ(x, y) + 0.028);
        },
        (t) => 0.012 + 0.005 * Math.sin(t * Math.PI),
      );
      closedArc.mesh.visible = false;

      // Original KuroCat sleek thin lazy-slanted horizontal squint slits when petting!
      const squintSlit = new TaperTube3D(18, 6, this.squintMat, 14);
      squintSlit.update(
        (t, out) => {
          const x = lx + mix(-0.132, 0.132, t);
          const y = ly - 0.012 * Math.sin(t * Math.PI) - s * (t - 0.5) * 0.016;
          out.set(x, y, this.surfaceZ(x, y) + 0.028);
        },
        (t) => 0.011 + 0.004 * Math.sin(t * Math.PI),
      );
      squintSlit.mesh.visible = false;

      const blushGeo = this.makeCurvedFacePatchGeo(lx + s * 0.06, ly - 0.155, 0.10, 0.056, 0.016, 8);
      const blush = new THREE.Mesh(blushGeo, this.blushMat);
      blush.renderOrder = 9;
      blush.visible = false;

      this.headMount.add(blush, eyeMesh, closedArc.mesh, squintSlit.mesh);
      this.eyes.push({
        s,
        mesh: eyeMesh,
        mat: eyeMat,
        closedArc: closedArc.mesh,
        squintSlit: squintSlit.mesh,
        blush,
      });
    }

    // 7) Dainty Short KuroCat Cheek Whiskers merged into 1 single static draw call (was 6 draw calls!)
    {
      const whiskerGeos: Array<{ geo: THREE.BufferGeometry }> = [];
      for (const s of [-1, 1] as const) {
        for (let i = 0; i < 3; i++) {
          const tube = new TaperTube3D(8, 4, this.whiskerMat, 12);
          const y0 = -0.085 - i * 0.048;
          const x0 = s * 0.38;
          const z0 = this.surfaceZ(x0, y0) + 0.012;
          const a = new THREE.Vector3(x0, y0, z0);
          const c = new THREE.Vector3(s * 0.48, y0 - 0.008 - i * 0.006, z0 - 0.03);
          const b = new THREE.Vector3(s * 0.58, y0 - 0.022 - i * 0.016, z0 - 0.09);
          tube.update(
            (t, out) => {
              const u = 1 - t;
              out.set(
                u * u * a.x + 2 * u * t * c.x + t * t * b.x,
                u * u * a.y + 2 * u * t * c.y + t * t * b.y,
                u * u * a.z + 2 * u * t * c.z + t * t * b.z,
              );
            },
            (t) => 0.0042 * (1 - 0.35 * t),
          );
          whiskerGeos.push({ geo: tube.mesh.geometry });
        }
      }
      const mergedWhiskers = mergeStaticGeometries(whiskerGeos);
      for (const w of whiskerGeos) w.geo.dispose();
      this.whiskers = new THREE.Mesh(mergedWhiskers, this.whiskerMat);
      this.whiskers.renderOrder = 12;
      this.headMount.add(this.whiskers);
    }

    // 8) Delicate 3D Nose & "ω" Mouth (shown on Ragdoll / Tabby / Calico / Tuxedo / Siamese; hidden on pure Black Cat!)
    {
      const NY = -0.042;
      const noseShape = new THREE.Shape();
      noseShape.moveTo(-0.040, 0.011);
      noseShape.quadraticCurveTo(0, 0.023, 0.040, 0.011);
      noseShape.quadraticCurveTo(0.044, 0.003, 0.011, -0.022);
      noseShape.quadraticCurveTo(0, -0.028, -0.011, -0.022);
      noseShape.quadraticCurveTo(-0.044, 0.003, -0.040, 0.011);
      const noseMesh = new THREE.Mesh(new THREE.ShapeGeometry(noseShape, 10), this.noseMat);
      noseMesh.position.set(0, NY, this.surfaceZ(0, NY) + 0.024);
      noseMesh.renderOrder = 12;

      const mouth = new TaperTube3D(24, 4, this.mouthMat, 12);
      mouth.update(
        (t, out) => {
          const x = mix(-0.064, 0.064, t);
          const y = NY - 0.032 - 0.020 * Math.sin((Math.abs(x) / 0.064) * Math.PI);
          out.set(x, y, this.surfaceZ(x, y) + 0.024);
        },
        () => 0.0050,
      );
      this.faceGroup.add(noseMesh, mouth.mesh);
      this.headMount.add(this.faceGroup);
    }

    // 8b) Sculpted 3D Gaming Headset (auto-equipped on PC game detection or manual toggle!)
    this.buildGamingHeadset();

    // 9) Graceful Tapered 3D KuroCat Tail (ZERO white border!)
    this.tailCurve = new THREE.CatmullRomCurve3(
      this.tailRestPts.map((q) => q.clone()),
      false,
      'catmullrom',
      0.5,
    );
    this.scene.add(this.defaultLimbs);
    this.tailLimb = createCleanLimb(this.defaultLimbs, {
      segments: 22,
      radial: 10,
      fill: this.furSystem.createMaterial('TAIL'),
      capStart: false,
    });

    // 10) Sleek Unified KuroCat Arms + Soft Sculpted Plush Paws (tuck neatly onto front belly when idle!)
    const singleToeGeo = new THREE.PlaneGeometry(0.024, 0.28);
    singleToeGeo.rotateX(-Math.PI / 2);
    const mergedToesGeo = mergeStaticGeometries([
      { geo: singleToeGeo, matrix: new THREE.Matrix4().makeTranslation(-0.28, 0.68, 0.70) },
      { geo: singleToeGeo, matrix: new THREE.Matrix4().makeTranslation(0.28, 0.68, 0.70) },
    ]);
    singleToeGeo.dispose();

    for (const s of [-1, 1] as const) {
      const limb = createCleanLimb(this.defaultLimbs, {
        segments: 16,
        radial: 10,
        fill: this.furSystem.createMaterial('ARM', s),
        order: 18,
      });
      const paw = new THREE.Mesh(pawGeo, this.pawMat);
      paw.renderOrder = 20;
      const toes = new THREE.Mesh(mergedToesGeo, this.toeMat);
      toes.renderOrder = 21;
      paw.add(toes);

      const tuckArc = new THREE.Mesh();
      tuckArc.visible = false;
      this.defaultLimbs.add(paw);
      this.arms.push({
        s,
        limb,
        paw,
        tuckArc,
        // Cozy mid-lower plush flank shoulder (matches approved 2D 0.65/±43 proportions — shorter, cuter arms!)
        shoulderLocal: new THREE.Vector3(s * 0.54, 0.78, 0.22),
        shoulder: new THREE.Vector3(),
        c1: new THREE.Vector3(),
        c2: new THREE.Vector3(),
        hand: new THREE.Vector3(),
      });
    }

    const mkTrack = (side: -1 | 1): PawTrack3D => {
      const pos = new THREE.Vector3(side * 0.28, 0.34, 0.62);
      return {
        side,
        pos,
        from: pos.clone(),
        last: pos.clone(),
        spring: new Spring3D(pos, 3.6, 0.78),
        keyId: null,
        t0: -100,
        dur: 0.08,
        down: false,
        upAt: -100,
        capPressed: false,
        lastActive: -100,
        tuckWeight: 1,
      };
    };
    this.paws = { L: mkTrack(-1), R: mkTrack(1) };

    // 11) Comic anger mark 💢 sprite
    this.angerSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getFxTexture('anger'), depthTest: false, transparent: true }),
    );
    this.angerSprite.renderOrder = 45;
    this.angerSprite.visible = false;
    this.scene.add(this.angerSprite);

    this.dizzyStars = makeDizzyStars(this.scene, getFxTexture('dizzy-star'));

    this.resize();
  }

  /**
   * Builds sculpted over-ear gaming headphones on `headMount`:
   * - Arched padded headband curves cleanly behind the cat's ears (zero ear clipping!)
   * - Plush memory-foam cushions hug the chubby cheeks with brushed-titanium yokes
   * - Luminous KuroCat-lime / cyan-RGB breathing LED rings + curved boom microphone
   * Colors start as the classic gaming look; `setCatSkin` re-paints them per skin
   * (漫画风 manga palette for 小八, unchanged for 土豆/发财).
   */
  private buildGamingHeadset(): void {
    const shellMat = createHeadsetMaterial('#242934', 0.28, 0.28, '#8da4c9');
    const padMat = createHeadsetMaterial('#384050', 0.12, 0.16, '#7f8da6');
    const metalMat = createHeadsetMaterial('#a2afc4', 0.58, 0.34, '#e6f0ff');
    const boomMat = createHeadsetMaterial('#202530', 0.20, 0.20, '#7889a6');
    this.headsetShaderMats.push(shellMat, padMat, metalMat, boomMat);
    this.headsetMats.shell = shellMat;
    this.headsetMats.pad = padMat;
    this.headsetMats.metal = metalMat;
    this.headsetMats.boom = boomMat;

    // Collect static headset meshes by material and merge into 6 single draw calls (was 23 draw calls / 10.2k tris!)
    const shellParts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
    const padParts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
    const metalParts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
    const ledParts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }> = [];
    const disposeLater: THREE.BufferGeometry[] = [];

    const makeLocalMat = (
      pos: [number, number, number],
      rot: [number, number, number],
      scl: [number, number, number],
    ) => {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
      m.compose(new THREE.Vector3(...pos), q, new THREE.Vector3(...scl));
      return m;
    };

    // 1) Main outer headband arch curving smoothly behind the upright cat ears!
    const archCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-0.675, 0.09, -0.015),
        new THREE.Vector3(-0.635, 0.33, -0.068),
        new THREE.Vector3(-0.36, 0.495, -0.106),
        new THREE.Vector3(0.0, 0.535, -0.114),
        new THREE.Vector3(0.36, 0.495, -0.106),
        new THREE.Vector3(0.635, 0.33, -0.068),
        new THREE.Vector3(0.675, 0.09, -0.015),
      ],
      false,
      'centripetal',
    );
    const bandGeo = new THREE.TubeGeometry(archCurve, 28, 0.046, 10, false);
    const bPos = bandGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      const z = bPos.getZ(i);
      const y = bPos.getY(i);
      const crownW = smoothstep(0.18, 0.52, y);
      bPos.setZ(i, z - crownW * 0.012);
    }
    bandGeo.computeVertexNormals();
    shellParts.push({ geo: bandGeo });
    disposeLater.push(bandGeo);

    // Soft plush inner headband cushion under the crown
    const padPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = mix(0.24, 0.76, i / 12);
      const p = archCurve.getPoint(u);
      padPts.push(new THREE.Vector3(p.x * 0.96, p.y - 0.036, p.z + 0.012));
    }
    const innerPadGeo = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(padPts, false, 'centripetal'),
      16,
      0.032,
      8,
      false,
    );
    padParts.push({ geo: innerPadGeo });
    disposeLater.push(innerPadGeo);

    // Brushed-titanium headband slider arms
    for (const s of [-1, 1] as const) {
      const sliderPts = [
        archCurve.getPoint(s < 0 ? 0.02 : 0.98),
        archCurve.getPoint(s < 0 ? 0.09 : 0.91),
        archCurve.getPoint(s < 0 ? 0.16 : 0.84),
      ];
      const sliderGeo = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(sliderPts),
        8,
        0.052,
        8,
        false,
      );
      metalParts.push({ geo: sliderGeo });
      disposeLater.push(sliderGeo);
    }

    // 2) Sculpted Over-Ear Plush Earcups (Left -1 & Right +1)
    const cushionGeo = new THREE.TorusGeometry(0.145, 0.058, 12, 20);
    cushionGeo.rotateY(Math.PI / 2);

    const shellGeo = new THREE.SphereGeometry(0.185, 16, 12);
    const rimGeo = new THREE.TorusGeometry(0.155, 0.022, 10, 20);
    rimGeo.rotateY(Math.PI / 2);

    const ledRingGeo = new THREE.TorusGeometry(0.112, 0.015, 8, 22);
    ledRingGeo.rotateY(Math.PI / 2);

    const centerCapGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.032, 14);
    centerCapGeo.rotateZ(Math.PI / 2);

    const dotGeo = new THREE.SphereGeometry(0.024, 10, 8);
    const yokeGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.09, 10);
    disposeLater.push(cushionGeo, shellGeo, rimGeo, ledRingGeo, centerCapGeo, dotGeo, yokeGeo);

    for (const s of [-1, 1] as const) {
      const cupMat = makeLocalMat([s * 0.652, 0.045, 0.012], [0, s * 0.08, -s * 0.10], [1, 1, 1]);
      const pushCup = (
        arr: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4 }>,
        geo: THREE.BufferGeometry,
        pos: [number, number, number],
        rot: [number, number, number],
        scl: [number, number, number],
      ) => {
        arr.push({ geo, matrix: cupMat.clone().multiply(makeLocalMat(pos, rot, scl)) });
      };

      pushCup(padParts, cushionGeo, [0, 0, 0], [0, 0, 0], [0.95, 1.18, 0.94]);
      pushCup(shellParts, shellGeo, [s * 0.048, 0, 0], [0, 0, 0], [0.56, 1.12, 0.90]);
      pushCup(metalParts, rimGeo, [s * 0.068, 0, 0], [0, 0, 0], [0.85, 1.12, 0.91]);
      pushCup(metalParts, centerCapGeo, [s * 0.132, 0, 0], [0, 0, 0], [1.0, 1.08, 0.92]);
      pushCup(ledParts, ledRingGeo, [s * 0.138, 0, 0], [0, 0, 0], [1.0, 1.10, 0.92]);
      pushCup(ledParts, dotGeo, [s * 0.150, 0, 0], [0, 0, 0], [0.45, 1.0, 1.0]);
      pushCup(metalParts, yokeGeo, [s * 0.032, 0.195, -0.025], [0, 0, s * 0.16], [1, 1, 1]);
    }

    // 3) Sleek Curved Gaming Boom Microphone extending from the left earcup (-X)
    const micCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.64, -0.065, 0.075),
      new THREE.Vector3(-0.585, -0.148, 0.31),
      new THREE.Vector3(-0.415, -0.168, 0.495),
      new THREE.Vector3(-0.235, -0.132, 0.562),
    ]);
    const micArm = new THREE.Mesh(new THREE.TubeGeometry(micCurve, 16, 0.017, 8, false), boomMat);
    this.headsetGroup.add(micArm);

    const micJointGeo = new THREE.SphereGeometry(0.032, 10, 8);
    metalParts.push({
      geo: micJointGeo,
      matrix: makeLocalMat([-0.645, -0.062, 0.072], [0, 0, 0], [1, 1, 1]),
    });
    disposeLater.push(micJointGeo);

    const micTipGeo = new THREE.SphereGeometry(0.044, 12, 10);
    padParts.push({
      geo: micTipGeo,
      matrix: makeLocalMat([-0.222, -0.128, 0.568], [0, -0.35, 0.22], [1.32, 0.88, 0.88]),
    });
    disposeLater.push(micTipGeo);

    this.headsetLedMesh = new THREE.Mesh(mergeStaticGeometries(ledParts), this.headsetLedMat);
    const shellMesh = new THREE.Mesh(mergeStaticGeometries(shellParts), shellMat);
    const padMesh = new THREE.Mesh(mergeStaticGeometries(padParts), padMat);
    const metalMesh = new THREE.Mesh(mergeStaticGeometries(metalParts), metalMat);
    this.headsetGroup.add(shellMesh, padMesh, metalMesh, this.headsetLedMesh);
    for (const g of disposeLater) g.dispose();

    // Chunky comic outline: BackSide hull clones slightly larger than the source
    // meshes, shown only for the manga palette (inverted-hull toon outline).
    const outlineMat = new THREE.MeshBasicMaterial({ color: '#26211f', side: THREE.BackSide });
    const addOutline = (source: THREE.Mesh, k: number) => {
      const hull = new THREE.Mesh(source.geometry, outlineMat);
      hull.scale.setScalar(k);
      hull.visible = false;
      this.headsetOutlineMeshes.push(hull);
      this.headsetGroup.add(hull);
    };
    addOutline(shellMesh, 1.045);
    addOutline(padMesh, 1.06);
    addOutline(metalMesh, 1.045);
    // The boom stays a single slim dark rod — no outline hull, so it reads as one line.

    const micLed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), this.headsetMicLedMat);
    micLed.position.set(-0.172, -0.118, 0.588);
    this.headsetMicLedMesh = micLed;
    this.headsetGroup.add(micLed);

    // Earcup decals: the crossbody-bag fish sits on the flat center-cap face of each
    // cup (hidden for gaming, whose titanium cap stays bare).
    const fishTex = getFishTexture();
    for (const s of [-1, 1] as const) {
      const decal = new THREE.Mesh(
        new THREE.CircleGeometry(0.08, 24),
        new THREE.MeshBasicMaterial({ map: fishTex, transparent: true, depthWrite: false }),
      );
      decal.position.set(s * 0.851, 0.045, 0.012);
      decal.rotation.y = s * Math.PI / 2;
      decal.renderOrder = 4;
      this.headsetDecalMeshes.push(decal);
      this.headsetGroup.add(decal);
    }

    this.headsetGroup.visible = false;
    this.headMount.add(this.headsetGroup);
  }

  /** Re-paints the shared headset for the active skin (manga palette for 小八). */
  private applyHeadsetPalette(palette: HeadsetPalette): void {
    const parts: Array<['shell' | 'pad' | 'metal' | 'boom', HeadsetPartStyle]> = [
      ['shell', palette.shell],
      ['pad', palette.pad],
      ['metal', palette.metal],
      ['boom', palette.boom],
    ];
    for (const [role, style] of parts) {
      const mat = this.headsetMats[role];
      if (!mat) continue;
      (mat.uniforms.uBase.value as THREE.Color).set(style.base);
      mat.uniforms.uSpec.value = style.spec;
      (mat.uniforms.uRim.value as THREE.Color).set(style.rim);
      mat.uniforms.uRimAmt.value = style.rimAmt;
    }
    this.headsetLedA.copy(palette.ledA);
    this.headsetLedB.copy(palette.ledB);
    this.headsetMicLedColor.copy(palette.micLed);
    this.headsetLedOn = palette.showLed;
    if (this.headsetLedMesh) this.headsetLedMesh.visible = palette.showLed;
    if (this.headsetMicLedMesh) this.headsetMicLedMesh.visible = palette.showLed;
    for (const decal of this.headsetDecalMeshes) decal.visible = palette.showDecal;
    for (const hull of this.headsetOutlineMeshes) hull.visible = palette.showOutline;
  }

  private radiusAtY(y: number): number {
    return sampleCatBodyRadius(this.outlineSamplePts, y);
  }

  /** Mathematically exact Z depth on the front face of our Lathe body at headMount-local (x, y). */
  private surfaceZ(x: number, y: number): number {
    const ly = HEAD_CY + y;
    const R = Math.max(0.05, this.radiusAtY(ly));
    const ux = clamp(x / R, -0.985, 0.985);
    return R * Z_SCALE * Math.sqrt(Math.max(0, 1 - ux * ux));
  }

  private makeCurvedFacePatchGeo(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    zOffset: number,
    segs = 16,
  ): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(2, 2, segs, segs);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i);
      const v = pos.getY(i);
      const x = cx + u * rx;
      const y = cy + v * ry;
      pos.setXYZ(i, x, y, this.surfaceZ(x, y) + zOffset);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  private spineWeight(y: number): number {
    return smoothstep(0.14, 1.75, y) ** 1.45;
  }

  private sinkWeight(y: number): number {
    return smoothstep(0.18, BODY_H, y);
  }

  private attachLocal(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const w = this.spineWeight(local.y);
    const swell =
      1 +
      this.bend.bellySwell * smoothstep(1.30, 0.65, local.y) * smoothstep(0.0, 0.25, local.y);
    return out
      .set(
        local.x * swell + this.bend.x * w,
        local.y * (1 - this.bend.squash * this.sinkWeight(local.y)),
        local.z * swell + this.bend.z * w,
      )
      .applyMatrix4(this.catRoot.matrixWorld);
  }

  /**
   * Pushes spine bend + rigid head rotation to the GPU CAT_BODY vertex shader (zero CPU loop,
   * zero computeVertexNormals, zero per-frame PCIe vertex upload!).
   */
  private deformCatBody(): void {
    this.furSystem.setBodyDeform(
      this.bend.x,
      this.bend.z,
      this.bend.squash,
      this.bend.bellySwell,
      this.headRot.pitch,
      this.headRot.yaw,
      this.headRot.roll,
    );
  }

  private placeHead(): void {
    const wHead = this.spineWeight(HEAD_CY);
    const sHead = this.sinkWeight(HEAD_CY);
    this.headMount.position.set(
      this.bend.x * wHead,
      HEAD_CY * (1 - this.bend.squash * sHead),
      this.bend.z * wHead,
    );
    this.headMount.rotation.set(this.headRot.pitch, this.headRot.yaw, this.headRot.roll, 'YXZ');
  }

  private placeCollar(): void {
    const wearingCollar = this.collarId !== 'none' && !this.hachiware?.root.visible;
    const tudou = this.longhairActive && this.longhairModel?.shorthair;
    if (this.tudouCollar) {
      this.tudouCollar.mesh.visible = wearingCollar && Boolean(tudou);
      if (this.tudouCollar.mesh.visible) this.tudouCollar.update();
    }
    this.collarGroup.visible = wearingCollar && !tudou;
    if (!this.collarGroup.visible) return;
    const collarBase = this.longhairActive ? 1.16 - this.sleepAmt * 0.13 : this.collarY;
    const y = collarBase - 0.18 * clamp(this.headRot.pitch + 0.06, 0, 0.45);
    const s = this.longhairActive ? 0.86 : this.radiusAtY(y) / Math.max(0.05, this.collarR);
    this.collarGroup.scale.set(s, 1, s);
    const w = this.spineWeight(y);
    const dw = (this.spineWeight(y + 0.01) - this.spineWeight(y - 0.01)) / 0.02;
    this.collarGroup.position.set(
      this.bend.x * w,
      y * (1 - this.bend.squash * this.sinkWeight(y)),
      this.bend.z * w + (this.longhairActive ? 0.065 + this.sleepAmt * 0.038 : 0),
    );
    const tx = clamp(Math.atan(this.bend.z * dw) * 0.45, -0.16, 0.16);
    const tz = clamp(-Math.atan(this.bend.x * dw) * 0.45, -0.16, 0.16);
    this.collarGroup.rotation.set(tx, 0, tz);
    this.bellGroup.rotation.set(-tx, 0, -tz);
  }

  private updateHeadset(dt: number, t: number, sculpted: boolean): void {
    const hsVal = clamp(this.sHeadset.step(this.headsetOn ? 1 : 0, dt), 0, 1.18);
    this.headsetGroup.visible = hsVal > 0.015;
    if (!this.headsetGroup.visible) return;
    const settled = Math.min(1, hsVal);
    const dropOffset = (1 - settled) * 0.42;
    const sc = mix(0.84, 1.0, settled) + Math.max(0, hsVal - 1) * 0.14;
    this.headsetGroup.position.set(0, dropOffset, 0);
    if (this.hachiware?.root.visible && !this.cooperation) {
      // Fitted but readable: the headset wraps 小八's chibi head closely while the
      // band and cups still silhouette clearly. The x-scale must stay ~1.5 so the
      // earcup cushions graze the cheeks instead of sinking into them (穿模).
      this.headsetGroup.position.y += 0.12;
      this.headsetGroup.scale.set(sc * 1.48, sc * 1.20, sc * 1.10);
    } else {
      this.headsetGroup.scale.set(sc * (sculpted ? 1.16 : 1), sc * (sculpted ? 1.20 : 1), sc);
    }
    if (!this.headsetLedOn) return;
    const rgbMix = 0.5 + 0.5 * Math.sin(t * 2.3 + this.excite * 2.0);
    const pulse = 0.88 + 0.12 * Math.sin(t * 5.2) + this.excite * 0.16;
    const mixv = rgbMix * 0.58;
    const r = clamp(mix(this.headsetLedA.r, this.headsetLedB.r, mixv) * pulse, 0, 1);
    const g = clamp(mix(this.headsetLedA.g, this.headsetLedB.g, mixv) * pulse, 0, 1);
    const b = clamp(mix(this.headsetLedA.b, this.headsetLedB.b, mixv) * pulse, 0, 1);
    this.headsetLedMat.color.setRGB(r, g, b);
    const micPulse = 0.78 + 0.22 * Math.sin(t * 3.8);
    this.headsetMicLedMat.color.setRGB(
      clamp(this.headsetMicLedColor.r * micPulse, 0, 1),
      clamp(this.headsetMicLedColor.g * micPulse, 0, 1),
      clamp(this.headsetMicLedColor.b * micPulse, 0, 1),
    );
  }

  // ---- Public API ----

  public resize(): void {
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent ? parent.clientWidth : this.canvas.clientWidth || 640);
    const h = Math.max(1, parent ? parent.clientHeight : this.canvas.clientHeight || 420);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.lastCamKey = '';
  }

  public start(): void {
    if (this.rafId !== null || this.idleTimer !== null) return;
    this.lastFrameMs = performance.now();
    this.directRafPrevMs = 0;
    this.isIdlePacing = false;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  public stop(): void {
    this.pickup.end();
    this.finishPawHandoff();
    this.setDuoCooperation(null);
    this.cancelHeadPatSwat();
    this.clearDragDizzy();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.isIdlePacing = false;
  }

  public setGameActive(active: boolean): void {
    this.gameActive = Boolean(active);
  }

  private readonly renderFrame = (nowMs: number): void => {
    const frameId = this.rafId;
    const workStart = performance.now();

    // Auto-detect native display VSync period during the first few direct rAF frames
    if (this.directRafPrevMs > 0 && this.vsyncSamples < 8) {
      const gap = nowMs - this.directRafPrevMs;
      if (gap >= 3.2 && gap <= 25) {
        this.vsyncMs = this.vsyncSamples === 0 ? gap : Math.min(this.vsyncMs, gap);
        this.vsyncSamples += 1;
      }
    }

    const frameSeconds = Math.max(0.001, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;
    this.update(Math.min(0.05, frameSeconds), frameSeconds);
    this.renderer.render(this.scene, this.camera);
    // Copy the current WebGL frame before the browser clears its drawing buffer.
    if (this.edgePeek) {
      const hachiware = !this.cooperation && this.hachiware?.root.visible ? this.hachiware : undefined;
      this.edgePeek.render(this.desktopHeads(), this.mirrored, hachiware?.projectOutfitBounds(this.camera), hachiware?.peekPawColor);
    }

    if (this.rafId !== frameId) return;

    const headsetSettling =
      Math.abs(this.sHeadset.v) > 0.02 ||
      Math.abs(this.sHeadset.x - (this.headsetOn ? 1 : 0)) > 0.01;

    // Sleep particles continue drawing at the idle rate.
    const busy =
      (this.hachiware?.root.visible && this.hachiware.outfitPerformance?.active) ||
      this.pawHandoff !== null ||
      Math.abs(this.screenshotLift - Number(this.screenshotSelecting)) > .01 ||
      this.elapsed - this.screenshotShutterAt < .42 ||
      this.pickup.moving ||
      this.cooperation?.isTransitioning ||
      this.elapsed - this.dizzyAt < DRAG_DIZZY_SECONDS ||
      this.elapsed - this.lastInput < 3.0 ||
      this.elapsed - this.cursorActiveAt < 2.4 ||
      this.isCross ||
      this.headPatSwat.isActive(this.elapsed * 1000) ||
      this.clawScratches.sprite.visible ||
      this.petting ||
      this.elapsed < this.curiousUntil ||
      this.popups.length > 0 ||
      this.fxList.some((fx) => fx.kind !== 'z') ||
      (this.sleepAmt > 0.02 && this.sleepAmt < 0.98) ||
      headsetSettling ||
      Math.abs(this.sOrbitAz.v) > 0.05 ||
      Math.abs(this.sOrbitEl.v) > 0.05;

    // Smart adaptive frame pacing:
    // - Calibrate VSync over first 8 active frames
    // - On 60Hz monitors in normal mode: native direct rAF (0 timer jitter)
    // - On 120-240Hz monitors in normal mode: cap cleanly at 60 FPS (cuts 240Hz GPU/CPU by 4x!)
    // - In Game Eco Mode (foreground PC game detected): cap at 30 FPS (cuts 240Hz GPU/CPU by 8x!)
    // - Idle awake: ~18 FPS (55ms); Deep sleep: ~12 FPS (85ms)
    if (busy && (this.vsyncSamples < 8 || (!this.gameActive && this.vsyncMs >= 13.5))) {
      this.isIdlePacing = false;
      this.directRafPrevMs = nowMs;
      this.rafId = requestAnimationFrame(this.renderFrame);
      return;
    }

    this.directRafPrevMs = 0;
    const workMs = performance.now() - workStart;
    const targetMs = busy
      ? this.gameActive
        ? 33.33
        : 16.67
      : (this.cooperation?.isAsleep ?? this.sleepAmt > 0.95)
        ? 85
        : 55;
    const sleepMs = Math.max(4, Math.round(targetMs - workMs - this.vsyncMs * 0.35));

    this.rafId = null;
    this.isIdlePacing = !busy;
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      this.isIdlePacing = false;
      this.rafId = requestAnimationFrame(this.renderFrame);
    }, sleepMs);
  };

  private sculptedModelFor(skin: CatSkinConfig): { model: LonghairModel3D; tail: SimpleLimb3D } {
    const cached = this.sculptedModels.get(skin.id);
    if (cached) return cached;

    const model = new LonghairModel3D((height) => this.radiusAtY(height), Z_SCALE, HEAD_CY,
      this.ears[0].mesh.geometry, skin.id === TUDOU.id);
    if (model.shorthair) {
      this.tudouCollar = model.createTudouCollar();
      this.catRoot.add(this.tudouCollar.mesh);
    }
    this.catRoot.add(model.body);
    this.headMount.add(model.head);
    this.ears.forEach((ear, i) => ear.group.add(model.ears[i]));
    const limbs = model.forelegs.map((foreleg) => foreleg.mesh);
    this.scene.add(...limbs, ...model.toeCaps, model.swatPaw.root);
    const tail = createCleanLimb(this.scene, {
      segments: 38,
      radial: 16,
      fill: model.tailMaterial,
      capStart: false,
      surfaceNormals: model.shorthair,
    });
    for (const node of [model.body, model.head, ...model.ears, ...limbs, ...model.toeCaps]) node.visible = false;
    tail.setVisible(false);
    const created = { model, tail };
    this.sculptedModels.set(skin.id, created);
    return created;
  }

  public playPawHandoff(from: CatSkinConfig, to: CatSkinConfig): void {
    if (pawHandoffPartner(from.id) !== to.id || this.currentSkin?.id !== to.id ||
      this.cooperation || this.privacyMode || this.tailPickerActive || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    this.finishPawHandoff();
    this.cancelHeadPatSwat();
    this.clearDragDizzy();
    this.petting = false;
    this.squintAmt = 0;
    this.idleAct = null;
    this.curiousUntil = -100;
    catAudio.setPurrIntensity(0);
    const outgoing = this.sculptedModelFor(from);
    const incoming = this.sculptedModelFor(to);
    outgoing.model.setSkin(from);
    this.pawHandoff = new PawHandoff3D(
      { ...outgoing, tailRest: outgoing.model.shorthair ? SHORTHAIR_TAIL_REST : LONGHAIR_TAIL_REST },
      { ...incoming, tailRest: incoming.model.shorthair ? SHORTHAIR_TAIL_REST : LONGHAIR_TAIL_REST },
      HEAD_CY, this.catShadow, this.hindPaws, getFxTexture('bang'),
    );
    this.catRoot.visible = false;
    this.scene.add(this.pawHandoff.root);
    this.wake();
  }

  private finishPawHandoff(): void {
    if (!this.pawHandoff) return;
    this.pawHandoff.finish();
    this.pawHandoff = null;
    this.catRoot.visible = true;
    const pendingSkin = this.pendingHandoffSkin;
    this.pendingHandoffSkin = null;
    if (pendingSkin) this.setCatSkin(pendingSkin);
  }

  public get isDuoCooperationActive(): boolean {
    return this.cooperation !== null;
  }

  private settleDuoTransition(): void {
    if (this.pendingDuoExit) this.setCatSkin(this.pendingDuoExit);
    else this.cooperation?.settleTransition();
  }

  public setDuoCooperation(skins: readonly [CatSkinConfig, CatSkinConfig] | null, animate = false): void {
    if (!skins) {
      if (this.cooperation) {
        this.cooperation.finish();
        this.cooperation = null;
        this.pendingDuoExit = null;
        this.catRoot.visible = true;
        this.defaultLimbs.visible = !this.longhairActive && !this.hachiware?.root.visible;
        this.clearKeyPopups();
        this.clearDragDizzy();
        this.clawScratches.clear();
        catAudio.setPurrIntensity(0);
        this.wakeRendering();
      }
      return;
    }
    const [tudou, facai] = skins;
    this.cooperationReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fromSide = this.currentSkin?.id === facai.id ? 1 : -1;
    const shouldAnimate = animate && !this.cooperationReducedMotion && !this.privacyMode && !this.tailPickerActive;
    if (this.cooperation && this.pendingDuoExit) {
      this.pendingDuoExit = null;
      if (shouldAnimate) this.cooperation.transitionTo('enter', fromSide, this.elapsed);
      else this.cooperation.settleTransition();
    }
    if (!this.cooperation) {
      this.finishPawHandoff();
      this.cancelHeadPatSwat();
      this.clearDragDizzy();
      this.clearKeyPopups();
      this.desk.releaseAllKeys();
      this.desk.setComicKeyboard(false);
      this.hachiwareCarton?.hide();
      this.sHachiwareSeat.set(0);
      this.hachiwareFocusTongue = null;
      for (const paw of [this.paws.L, this.paws.R]) {
        paw.keyId = null;
        paw.down = false;
        paw.capPressed = false;
      }
      this.tailTap.keyId = null;
      this.tailTap.down = false;
      this.tailTap.reach = 0;
      this.petting = false;
      this.squintAmt = 0;
      this.angerSprite.visible = false;
      for (const fx of this.fxList.splice(0)) {
        fx.sprite.removeFromParent();
        fx.sprite.material.dispose();
      }
      catAudio.setPurrIntensity(0);
      this.cooperation = new DuoCooperation3D(this.desk,
        { ...this.sculptedModelFor(tudou), tailRest: SHORTHAIR_TAIL_REST },
        { ...this.sculptedModelFor(facai), tailRest: LONGHAIR_TAIL_REST },
        HEAD_CY, this.catShadow, this.hindPaws, {
          star: getFxTexture('dizzy-star'), sleep: getFxTexture('z'), anger: getFxTexture('anger'), contact: getFxTexture('bang'),
          headset: this.headsetGroup, plainCollar: this.tudouCollar, bellCollar: this.collarGroup,
        }, this.elapsed);
      this.cooperation.setSwatChance(this.headPatSwat.chance);
      this.catRoot.visible = false;
      this.defaultLimbs.visible = false;
      this.scene.add(this.cooperation.root);
      if (shouldAnimate && usesLonghairRig(this.currentSkin?.id)) this.cooperation.transitionTo('enter', fromSide, this.elapsed, true);
      this.wake();
    }
    this.cooperation.setSkins(tudou, facai);
  }

  public setCatSkin(skin: CatSkinConfig, animateHandoff = false): void {
    // Native catalog refreshes can send a fresh object for the cat already taking over.
    if (this.pawHandoff && this.currentSkin?.id === skin.id) {
      this.pendingHandoffSkin = this.currentSkin === skin ? null : skin;
      return;
    }
    const leavingDuo = this.cooperation !== null;
    if (this.cooperation && animateHandoff && usesLonghairRig(skin.id) &&
      !this.privacyMode && !this.tailPickerActive && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.pendingDuoExit = skin;
      this.cooperation.transitionTo('exit', skin.id === TUDOU.id ? -1 : 1, this.elapsed);
      this.wake();
      return;
    }
    this.finishPawHandoff();
    this.setDuoCooperation(null);
    const previousSkin = this.currentSkin;
    if (previousSkin?.id !== skin.id) {
      this.cancelHeadPatSwat();
      this.clearDragDizzy();
      this.sHachiwareStepX.set(0);
      this.sHachiwareStepZ.set(0);
      this.sHachiwareSeat.set(0);
      this.hachiwareCarton?.hide();
      this.hachiwareCheekSupport = 0;
      this.hachiwareFocusTongue = null;
      if (previousSkin?.id === HACHIWARE.id) {
        this.clearHachiwarePaws();
        this.screenshotSelecting = false;
        this.screenshotShutterAt = -Infinity;
        this.screenshotLift = 0;
        this.hachiware?.poseScreenshot(0, 0, 0);
      }
      if (previousSkin?.id === HACHIWARE.id || skin.id === HACHIWARE.id) {
        this.clearKeyPopups();
        this.petting = false;
        this.squintAmt = 0;
        catAudio.setPurrIntensity(0);
      }
    }
    this.currentSkin = skin;
    this.sootheTudou();
    const p = resolveFurPalette3D(skin, this.renderStyle);
    this.longhairActive = usesLonghairRig(skin.id);
    if (this.longhairActive) {
      const cached = this.sculptedModelFor(skin);
      this.longhairModel = cached.model;
      this.longhairTail = cached.tail;
      this.longhairModel.setSkin(skin);
      p.accentRight = p.accent;
    }
    for (const [id, { model, tail }] of this.sculptedModels) {
      const active = this.longhairActive && id === skin.id;
      model.body.visible = active;
      model.head.visible = active;
      for (const ear of model.ears) ear.visible = active;
      for (const foreleg of model.forelegs) foreleg.mesh.visible = active;
      for (const cap of model.toeCaps) cap.visible = active;
      if (!active) model.swatPaw.root.visible = false;
      tail.setVisible(active);
    }
    const sculptedHachiware = skin.id === HACHIWARE.id;
    if (sculptedHachiware) {
      if (!this.hachiware) {
        this.hachiware = new HachiwareModel3D(skin, () => {
          if (this.hachiware?.root.visible) this.wakeRendering();
        });
        this.hachiware.setHeldPropsHidden(this.hachiwareHeldPropsHidden);
        this.hachiware.setOutfit(this.hachiwareOutfit);
        this.catRoot.add(this.hachiware.root);
        this.hachiwareCarton = new HachiwareCarton3D();
        this.placeHachiwareCarton();
        this.hachiwareCarton.props.setHidden(this.hachiwareDeskPropsHidden);
        this.scene.add(this.hachiwareCarton.root, this.hachiwareCarton.props.root);
      } else this.hachiware.setSkin(skin);
    }
    if (this.hachiware) this.hachiware.root.visible = sculptedHachiware;
    this.applyKeyboardVisibility();
    this.desk.setComicKeyboard(sculptedHachiware);
    this.catShadow.visible = !sculptedHachiware;
    const showGeneric = !this.longhairActive && !sculptedHachiware;
    this.defaultLimbs.visible = showGeneric;
    for (const foot of this.carriedFrontFeet) foot.visible = false;
    this.bodyMesh.visible = showGeneric;
    this.whiskers.visible = showGeneric;
    if (!this.longhairActive) this.headMount.scale.setScalar(1);
    for (const ear of this.ears) ear.mesh.visible = showGeneric;
    for (const paw of this.hindPaws) {
      paw.visible = !sculptedHachiware;
      paw.material = this.longhairActive && this.longhairModel ? this.longhairModel.limbMaterial : this.pawMat;
      const shortCoat = this.longhairActive && this.longhairModel?.shorthair;
      const side = Math.sign(paw.position.x);
      paw.position.set(side * (shortCoat ? 0.54 : 0.56), shortCoat ? 0.10 : 0.065, shortCoat ? 0.37 : 0.34);
      paw.scale.set(shortCoat ? 0.19 : 0.185, shortCoat ? 0.13 : 0.11, shortCoat ? 0.19 : 0.165);
    }
    this.longhairTail?.setVisible(this.longhairActive);
    this.currentPalette = p;
    this.furSystem.applyPalette(p, skin.spots);
    this.desk.setAccentColors(p.accent, p.accentRight);
    this.desk.setStyle(this.renderStyle);

    this.toeMat.color.set(p.toe);
    this.applyHeadsetPalette(skin.id === HACHIWARE.id ? mangaHeadsetPalette(skin) : GAMING_HEADSET_PALETTE);
    this.whiskerMat.color.set(p.whisker);
    this.whiskerMat.opacity = p.whiskerOpacity;
    this.lidArcMat.color.set(p.lid);
    this.squintMat.color.set(p.squintLine);
    this.tuckLineMat.color.set(p.isDarkFur ? '#b2b8c4' : '#7b6e64');
    this.tuckLineMat.opacity = p.isDarkFur ? 0.36 : 0.24;

    this.faceGroup.visible = showGeneric && Boolean(p.nose);
    if (p.nose) this.noseMat.color.set(p.nose);
    if (p.mouth) this.mouthMat.color.set(p.mouth);

    const lashCol = p.isDarkFur ? '#0b0c10' : p.lid;
    for (const e of this.eyes) {
      (e.mat.uniforms.uEyeTop.value as THREE.Color).set(p.eyeTop);
      (e.mat.uniforms.uEyeBottom.value as THREE.Color).set(p.eyeBottom);
      (e.mat.uniforms.uPupilCol.value as THREE.Color).set(p.pupil);
      (e.mat.uniforms.uLashCol.value as THREE.Color).set(lashCol);
      e.mat.uniforms.uIs3D.value = this.renderStyle === '3d' ? 1.0 : 0.0;
      e.mat.uniforms.uLimbalAmt.value = p.isDarkFur ? 0.22 : 0.56;
    }
    if (animateHandoff && !leavingDuo && previousSkin && previousSkin.id !== skin.id) this.playPawHandoff(previousSkin, skin);
    this.wakeRendering();
  }

  public setRenderStyle(style: RenderStyle3D): void {
    if (style === this.renderStyle) return;
    this.finishPawHandoff();
    this.renderStyle = style;
    const is3d = style === '3d' ? 1 : 0;
    for (const m of this.headsetShaderMats) {
      m.uniforms.uIs3D.value = is3d;
    }
    if (this.currentSkin) {
      this.setCatSkin(this.currentSkin);
    }
  }

  public setCollar(id: CollarColorId): void {
    if (this.collarId === id) return;
    this.collarId = id;
    if (id !== 'none') this.collarMat.color.set(COLLAR_COLORS[id]);
    this.wakeRendering();
  }

  public setHeadphones(active: boolean): void {
    const next = Boolean(active);
    if (next !== this.headsetOn) {
      this.headsetOn = next;
      if (next) {
        this.sHeadset.kick(1.8);
      }
      this.wakeRendering();
    }
  }

  public setKeyboardConfig(layout: KeyboardLayoutId, orient: KeyboardOrientation): void {
    if (this.cooperation && (this.desk.getLayoutId() !== layout || this.desk.getOrientation() !== orient)) {
      this.cooperation.releaseAll();
      this.clearKeyPopups();
    }
    this.desk.rebuildBoard(layout, orient);
    this.placeHachiwareCarton();
    this.lastCamKey = '';
    this.paws.L.keyId = null;
    this.paws.R.keyId = null;
    this.tailTap.keyId = null;
  }

  private isKeyboardHiddenNow(): boolean {
    return this.keyboardHidden && this.hachiware?.root.visible === true;
  }

  private applyKeyboardVisibility(): void {
    const visible = !this.isKeyboardHiddenNow();
    if (this.desk.deskGroup.visible !== visible) {
      this.desk.deskGroup.visible = visible;
      this.wakeRendering();
    }
  }

  public setKeyboardHidden(hidden: boolean): void {
    const next = Boolean(hidden);
    if (next === this.keyboardHidden) return;
    this.keyboardHidden = next;
    if (this.isKeyboardHiddenNow()) {
      this.clearHachiwarePaws();
      this.tailTap.down = false;
      this.tailTap.keyId = null;
    }
    this.applyKeyboardVisibility();
  }

  public setHachiwareOutfit(outfit?: string | null): void {
    this.hachiwareOutfit = outfit;
    if (this.hachiware?.setOutfit(outfit) && this.hachiware.root.visible) this.wakeRendering();
  }

  public async loadHachiwareOutfit(outfit?: string | null, read?: OutfitModelReader): Promise<void> {
    this.hachiwareOutfit = outfit;
    if (!this.hachiware) return;
    const changed = await this.hachiware.loadOutfit(outfit, read);
    if (changed && this.hachiware.root.visible) this.wakeRendering();
  }

  public get hasHachiwareOutfitAction(): boolean {
    return this.hachiware?.outfitPerformance?.hasAction ?? false;
  }

  public playHachiwareOutfitAction(): void {
    if (!this.hasHachiwareOutfitAction || this.hachiwareHeldPropsHidden || this.edgePeek || this.privacyMode) return;
    this.wake();
    this.hachiware?.outfitPerformance?.replay();
  }

  public get hasHachiwareHeldProp(): boolean {
    return this.hachiware?.hasHeldProp ?? false;
  }

  public setHachiwareHeldPropsHidden(hidden: boolean): void {
    if (hidden === this.hachiwareHeldPropsHidden) return;
    this.hachiwareHeldPropsHidden = hidden;
    this.hachiware?.setHeldPropsHidden(hidden);
    this.wakeRendering();
  }

  public setHachiwareDeskPropsHidden(hidden: boolean): void {
    if (hidden === this.hachiwareDeskPropsHidden) return;
    this.hachiwareDeskPropsHidden = hidden;
    this.hachiwareCarton?.props.setHidden(hidden);
    this.wakeRendering();
  }

  public setMirrored(mirrored: boolean): void {
    if (mirrored === this.mirrored) return;
    this.mirrored = mirrored;
    this.canvas.classList.toggle('pet-mirrored', mirrored);
    this.cursorNdc.x *= -1;
    this.desk.setMouseNormalized(this.sceneX(this.lastMouseNX), this.lastMouseNY);
    this.wakeRendering();
  }

  // A normalized horizontal position maps the same way in either direction.
  private sceneX(x: number): number {
    return this.mirrored ? 1 - x : x;
  }

  public setTailKeyConfig(mode: TailKeyMode, keyIds: readonly string[]): void {
    this.tailKeyMode =
      mode === 'custom' || mode === 'edge' || mode === 'off' ? mode : 'smart';
    this.tailKeyIdSet = new Set(
      (Array.isArray(keyIds) ? keyIds : []).map((id) => String(id).trim().toLowerCase()).filter(Boolean),
    );
    if (this.tailKeyMode === 'off') {
      this.tailTap.down = false;
      this.tailTap.keyId = null;
    }
  }

  public setRenderScale(scale: number): void {
    this.renderScale = clamp(scale, 0.2, 2.0);
  }

  public onPrivacyTyping(): void {
    if (this.privacyMode) {
      this.sSquash.kick(0.22);
      this.wakeRendering();
    }
  }

  public getSleepStatus(): { asleep: boolean; sleepAmt: number; idleSec: number; sleepAfterSec: number } {
    return {
      asleep: this.asleep,
      sleepAmt: this.sleepAmt,
      idleSec: Math.max(0, this.elapsed - this.lastInput),
      sleepAfterSec: this.embedded ? 18 : 28,
    };
  }

  public setPrivacyMode(active: boolean): void {
    if (active) {
      this.pickup.end();
      this.finishPawHandoff();
      this.settleDuoTransition();
      this.cancelHeadPatSwat();
      this.clearDragDizzy();
    }
    this.privacyMode = active;
    if (active) {
      this.desk.releaseAllKeys();
      if (this.cooperation) {
        this.cooperation.releaseAll();
        this.clearKeyPopups();
      }
      this.paws.L.down = false;
      this.paws.R.down = false;
      if (this.hachiware?.root.visible) {
        this.clearHachiwarePaws();
        this.clearKeyPopups();
        this.sHachiwareSeat.set(0);
        this.hachiwareCheekSupport = 0;
        this.lastKey = -Infinity;
      }
      this.tailTap.down = false;
      this.isCross = false;
      this.curiousUntil = -100;
    }
  }

  public addOrbitDelta(dAzDeg: number, dElDeg: number): void {
    this.orbitAzimuthTarget = clamp(this.orbitAzimuthTarget + dAzDeg, -165, 165);
    this.orbitElevTarget = clamp(this.orbitElevTarget + dElDeg, 6, 58);
    this.wakeRendering();
  }

  public setFacingAngle(degrees: number | undefined): void {
    // Orbit opposite the turn so positive angles show the pet facing screen-right.
    const angle = normalizeFacingAngle(degrees);
    const azimuth = angle === 0 ? 0 : -angle;
    if (azimuth === this.orbitAzimuthTarget) return;
    this.orbitAzimuthTarget = azimuth;
    this.wakeRendering();
  }

  public resetOrbit(): void {
    this.orbitAzimuthTarget = 0;
    this.orbitElevTarget = 24.5;
    this.wakeRendering();
  }

  public triggerCuriousDemo(durSec = 3.6): void {
    this.wake();
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = this.elapsed + durSec;
    this.sCurious.kick(2.4);
    this.sEars.kick(2.2);
  }

  public triggerCrossDemo(): void {
    this.wake();
    this.curiousUntil = -100;
    this.annoy = 0.96;
    this.lastPoke = this.elapsed;
    this.isCross = true;
    this.crossSince = this.elapsed;
    this.crossHuffDir = this.cursorNdc.x >= 0 ? -1 : 1;
    this.thumpPhase = 0;
  }

  public triggerSleepDemo(): void {
    this.isCross = false;
    this.annoy = 0;
    this.curiousUntil = -100;
    this.idleAct = null;
    this.asleep = true;
    this.lastInput = this.elapsed - 90;
    this.nextZ = this.elapsed + 0.45;
  }

  public triggerTailPatDemo(): void {
    this.wake();
    this.isCross = false;
    const targetId = this.desk.getKeyById('enter') ? 'enter' : 'space';
    this.triggerTailKey(targetId, targetId === 'enter' ? 'Enter' : 'Space');
    window.setTimeout(() => {
      if (this.tailTap.keyId === targetId) this.tailTap.down = false;
    }, 180);
  }

  public setScreenshotPose(phase: 'selecting' | 'saved' | 'cancelled'): void {
    if (!this.hachiware?.root.visible) return;
    this.screenshotSelecting = phase === 'selecting';
    this.screenshotShutterAt = phase === 'saved' ? this.elapsed : -Infinity;
    this.clearHachiwarePaws();
    this.wake();
  }

  public onKeyDown(vk: number, repeat = false): void {
    if (this.screenshotSelecting) return;
    if (this.privacyMode) {
      if (!repeat) {
        this.sSquash.kick(0.25);
        this.wakeRendering();
      }
      return;
    }
    const hachiware = !this.cooperation && this.hachiware?.root.visible;
    const k = this.desk.resolveKey(vk);
    if (!k && !hachiware) return;
    this.wake();
    // 隐藏键盘时不响应打字交互：不伸手触键、不用尾巴拍键、不弹气泡，保持纯站立姿势
    if (this.isKeyboardHiddenNow()) return;
    if (hachiware && !this.tailPickerActive) this.lastKey = this.elapsed;
    if (!k || repeat) return;

    if (this.cooperation) {
      if (!this.tailPickerActive) {
        const id = k.spec.id;
        const useTail = this.tailKeyMode === 'custom' ? this.tailKeyIdSet.has(id)
          : this.tailKeyMode !== 'off' && id !== 'space' &&
            (this.desk.isRightEdgeTailKey(id) || (this.tailKeyMode === 'smart' && id === 'enter'));
        const side = this.cooperation.press(vk, id, k.x, this.elapsed, useTail);
        if (side && this.showKeyBubbles) this.spawnKeyPopup(k.spec.id, k.spec.bubble || k.spec.label || k.spec.id, side);
      }
      return;
    }

    if (!hachiware) this.lastKey = this.elapsed;
    this.strokes.push(this.elapsed);
    const burst = this.strokes.filter((s) => this.elapsed - s < 0.18).length;
    if (burst >= 4) {
      this.pokeAnnoy(0.32);
    }

    const useTail =
      this.tailKeyMode === 'custom'
        ? this.tailKeyIdSet.has(k.spec.id)
        : !this.isCross &&
          this.tailKeyMode !== 'off' &&
          (this.desk.isRightEdgeTailKey(k.spec.id) ||
            (this.tailKeyMode === 'smart' && (k.spec.id === 'space' || k.spec.id === 'enter')));
    if (useTail) {
      this.triggerTailKey(k.spec.id, k.spec.bubble || k.spec.label || k.spec.id);
      return;
    }

    const mousingNow = this.isMousing() && (!hachiware || this.leftMouseDown || this.rightMouseDown);
    const keyWorld = this.desk.keyTopWorld(k.spec.id, this.tmpV1);
    const offset = hachiware ? keyWorld.x - this.homePos.x : k.x - .05;
    const central = hachiware && !mousingNow && Math.abs(offset) < .16;
    const pawKey = central ? this.nextHachiwarePaw : mousingNow ? 'R' : offset < 0 ? 'L' : 'R';
    if (hachiware) this.nextHachiwarePaw = pawKey === 'L' ? 'R' : 'L';
    const paw = this.paws[pawKey];
    if (hachiware) {
      this.setHachiwareCap(paw, false);
      const other = this.paws[pawKey === 'L' ? 'R' : 'L'];
      if (other.keyId === k.spec.id) this.clearHachiwarePaw(other);
    }
    paw.from.copy(paw.pos);
    paw.keyId = k.spec.id;
    paw.t0 = this.elapsed;
    paw.lastActive = this.elapsed;
    const distance = paw.pos.distanceTo(keyWorld);
    paw.dur = hachiware ? clamp(.078 + distance * .045, .092, .145) +
        .15 * (1 - clamp(this.sHachiwareSeat.x, 0, 1))
      : clamp(distance * .085, .048, .095);
    paw.down = true;
    paw.upAt = -100;
    if (!hachiware) this.desk.setKeyDown(k.spec.id, true);

    this.sSquash.kick(hachiware ? .17 : .32);
    this.sPitch.kick(hachiware ? .32 : .75);
    if (this.showKeyBubbles) {
      this.spawnKeyPopup(k.spec.id, k.spec.bubble || k.spec.label || k.spec.id, paw.side);
    }
  }

  public onKeyUp(vk: number): void {
    const k = this.desk.resolveKey(vk);
    if (!k) return;
    if (this.cooperation) {
      this.cooperation.release(vk, this.elapsed);
    } else {
      if (this.tailTap.keyId === k.spec.id) {
        if (this.tailTap.down && this.hachiware?.root.visible) this.lastKey = this.elapsed;
        this.tailTap.down = false;
      }
      let pendingHachiwareTap = false;
      for (const paw of [this.paws.L, this.paws.R]) {
        if (paw.keyId !== k.spec.id || !paw.down) continue;
        paw.down = false;
        paw.upAt = this.elapsed;
        pendingHachiwareTap = Boolean(this.hachiware?.root.visible);
      }
      if (pendingHachiwareTap) this.lastKey = this.elapsed;
      else this.desk.setKeyDown(k.spec.id, false);
    }
    for (const p of this.popups) {
      if (p.keyId === k.spec.id && p.upAt === null) p.upAt = this.elapsed;
    }
  }

  public onGlobalMouseMove(nx: number, ny: number): void {
    const moveDelta = Math.hypot(nx - this.lastMouseNX, ny - this.lastMouseNY);
    // Ignore 0px synthetic repeats & tiny optical-sensor desk vibration so sleep countdown never falsely resets!
    const jitterThreshold = this.asleep || this.sleepAmt > 0.35 ? 0.006 : 0.0028;
    if (moveDelta < jitterThreshold) {
      return;
    }

    this.lastMouseNX = nx;
    this.lastMouseNY = ny;

    const typingNow = this.elapsed - this.lastKey < 0.5 || this.paws.L.down || this.paws.R.down;
    if (typingNow && moveDelta < 0.015 && !this.hachiware?.root.visible) {
      return;
    }

    this.wake();
    const gap = this.elapsed - this.lastSampleT;
    if (this.lastSampleX !== null && this.lastSampleY !== null && gap > 0 && gap <= 0.14) {
      const dist = Math.hypot(nx - this.lastSampleX, ny - this.lastSampleY);
      if (dist > 0.0015 && dist < 0.45) {
        this.pointerSamples.push({ t: this.elapsed, dist });
      }
    }
    this.lastSampleX = nx;
    this.lastSampleY = ny;
    this.lastSampleT = this.elapsed;

    this.desk.setMouseNormalized(this.sceneX(clamp(nx, 0, 1)), clamp(ny, 0, 1));
    this.lastMouse = this.elapsed;
    this.paws.L.lastActive = this.elapsed;
  }

  public onWindowCursor(relX: number, relY: number, overCat: boolean): void {
    const delta = Math.hypot(relX - this.lastCursorRelX, relY - this.lastCursorRelY);
    this.lastCursorRelX = relX;
    this.lastCursorRelY = relY;
    const x = this.sceneX(relX);
    if (delta > 0.0015) {
      this.cursorNdc.set(clamp(x * 2 - 1, -1.6, 1.6), clamp(1 - relY * 2, -1.4, 1.4));
      this.cursorActiveAt = this.elapsed;
      if (this.edgePeek && !this.privacyMode) this.wake();
      else this.wakeRendering();
    }
    if (this.edgePeek) return;
    if (this.cooperation) {
      this.raycaster.setFromCamera(this.cursorNdc, this.camera);
      const enabled = overCat && !this.pickup.moving && !this.privacyMode && !this.tailPickerActive && !this.leftMouseDown && !this.rightMouseDown &&
        this.elapsed - this.dizzyAt >= DRAG_DIZZY_SECONDS;
      if (this.cooperation.moveCursor(this.raycaster, relX, relY, this.elapsed, enabled, delta > 0.006)) this.wake();
      return;
    }
    const canPet = overCat && !this.pickup.moving;
    const overHead = canPet && this.isCursorOverHead();
    this.moveHeadPat(x, relY, canPet, overHead);
    if (overHead && !this.privacyMode && !this.headPatSwat.isActive(this.elapsed * 1000) &&
      !this.leftMouseDown && !this.rightMouseDown && delta > 0.006) {
      this.petHead(this.cursorNdc.x * 2.0, 0.36);
    }
  }

  public onMouseDown(btn: string): void {
    this.wake();
    this.lastMouse = this.elapsed;
    this.paws.L.lastActive = this.elapsed;
    if (btn === 'left') this.leftMouseDown = true;
    if (btn === 'right') this.rightMouseDown = true;
    if (btn === 'middle') this.desk.pulseScrollWheel();
    this.sSquash.kick(0.24);
  }

  public onMouseUp(btn: string): void {
    if (btn === 'left') {
      this.leftMouseDown = false;
      this.endPetDrag();
    }
    if (btn === 'right') this.rightMouseDown = false;
  }

  public onMouseWheel(): void {
    this.wake();
    this.lastMouse = this.elapsed;
    this.paws.L.lastActive = this.elapsed;
    this.desk.pulseScrollWheel();
  }

  public onPointerMove(
    clientX: number,
    clientY: number,
    insideCanvas: boolean,
    allowPetting: boolean,
  ): boolean {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;

    const nx = this.sceneX((clientX - rect.left) / rect.width);
    const ny = (clientY - rect.top) / rect.height;
    this.cursorNdc.set(nx * 2 - 1, -(ny * 2 - 1));
    this.cursorActiveAt = this.elapsed;
    this.wakeRendering();

    const sx = clientX / 1440;
    const sy = clientY / 1440;
    const gap = this.elapsed - this.lastSampleT;
    if (this.lastSampleX !== null && this.lastSampleY !== null && gap > 0 && gap <= 0.14) {
      const dist = Math.hypot(sx - this.lastSampleX, sy - this.lastSampleY);
      if (dist > 0.0015 && dist < 0.45) {
        this.pointerSamples.push({ t: this.elapsed, dist });
      }
    }
    this.lastSampleX = sx;
    this.lastSampleY = sy;
    this.lastSampleT = this.elapsed;

    if (insideCanvas) {
      this.desk.setMouseNormalized(clamp(nx, 0, 1), clamp(ny, 0, 1));
      if (this.elapsed - this.lastKey > 0.45) {
        this.lastMouse = this.elapsed;
        this.paws.L.lastActive = this.elapsed;
      }
    }

    const overCat = insideCanvas && allowPetting && !this.leftMouseDown && !this.rightMouseDown &&
      this.isCursorNearCat(nx, ny);
    const overHead = overCat && this.isCursorOverHead();
    this.moveHeadPat(nx, ny, overCat, overHead);
    if (overHead && !this.privacyMode && !this.headPatSwat.isActive(this.elapsed * 1000)) {
      this.petHead(this.cursorNdc.x * 2.5, 0.30);
    }
    return overHead;
  }

  public getStateSummary(): {
    mood: string;
    orbitAz: number;
    orbitEl: number;
    collar: CollarColorId;
    style: RenderStyle3D;
  } {
    const mood = this.privacyMode
      ? '隐私防偷窥'
      : this.sleepAmt > 0.5
        ? '打瞌睡 Zzz'
        : this.isCross
          ? '生气飞机耳 💢'
          : this.elapsed < this.curiousUntil
            ? '好奇大圆瞳 ✨'
            : this.petting
              ? this.hachiware?.root.visible ? '被摸头时微笑 💛' : '被摸头呼噜中 💛'
              : '原版黑猫 3D 态';
    return {
      mood,
      orbitAz: Math.round(this.orbitAzimuthTarget),
      orbitEl: Math.round(this.orbitElevTarget),
      collar: this.collarId,
      style: this.renderStyle,
    };
  }

  // ---- Internal helpers ----

  private gazeCursor(index: number): THREE.Vector2 | null {
    if (!this.edgePeek) return this.cursorNdc;
    const point = this.edgePeek.cursorAt(index, this.lastCursorRelX, this.lastCursorRelY);
    return point ? this.edgeCursorNdc[index].set(this.mirrored ? -point[0] : point[0], point[1]) : null;
  }

  private wakeRendering(): void {
    // Only interrupt idle/sleep timers so active 60 FPS / 30 FPS pacing is never defeated by high-Hz mouse storms!
    if (this.idleTimer === null || !this.isIdlePacing) return;
    window.clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.isIdlePacing = false;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  private wake(): void {
    this.lastInput = this.elapsed;
    this.wakeRendering();
    if (this.asleep) {
      this.asleep = false;
      this.wakeAt = this.elapsed;
      this.sSquash.kick(-1.1);
      this.triggerSpeechScene('wake');
    }
  }

  private isMousing(): boolean {
    return (
      !this.privacyMode &&
      !this.asleep &&
      (this.leftMouseDown || this.rightMouseDown ||
        (this.lastMouse > -50 && (this.mouseRestSeconds === MOUSE_REST_NEVER_SECONDS || this.elapsed - this.lastMouse < this.mouseRestSeconds)))
    );
  }

  private pokeAnnoy(amount: number): void {
    this.annoy = Math.min(1, this.annoy + amount);
    this.lastPoke = this.elapsed;
  }

  private triggerTailKey(keyId: string, bubbleLabel: string): void {
    this.tailTap.keyId = keyId;
    this.tailTap.from = this.tailTap.reach;
    this.tailTap.t0 = this.elapsed;
    this.tailTap.dur = 0.135;
    this.tailTap.down = true;
    this.tailTap.landAt = this.elapsed;
    this.desk.setKeyDown(keyId, true);
    this.sSquash.kick(0.24);
    if (this.showKeyBubbles) {
      this.spawnKeyPopup(keyId, bubbleLabel, 1);
    }
    window.setTimeout(() => {
      if (!this.cooperation && !this.tailTap.down) this.desk.setKeyDown(keyId, false);
    }, 170);
  }

  private spawnKeyPopup(keyId: string, label: string, side: -1 | 1): void {
    if (this.edgePeek || this.isKeyboardHiddenNow()) return;
    const clean = label.length > 6 ? label.slice(0, 6) : label;
    const { tex, aspect } = getPopupTexture(clean, !this.cooperation && Boolean(this.hachiware?.root.visible));
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    const baseH = 0.25;
    const baseW = baseH * aspect;
    sprite.scale.set(baseW, baseH, 1);
    sprite.renderOrder = 40;
    const kp = this.desk.keyTopWorld(keyId, this.tmpV2);
    sprite.position.set(kp.x, kp.y + 0.14, kp.z);
    this.scene.add(sprite);
    this.popups.push({
      keyId,
      sprite,
      baseW,
      baseH,
      t0: this.elapsed,
      upAt: null,
      side,
    });
    if (this.popups.length > 5) {
      const old = this.popups.shift()!;
      this.scene.remove(old.sprite);
      old.sprite.material.dispose();
    }
  }

  private clearKeyPopups(): void {
    for (const popup of this.popups.splice(0)) {
      popup.sprite.removeFromParent();
      popup.sprite.material.dispose();
    }
  }

  private updateKeyPopups(dt: number): void {
    const seated = !this.cooperation && this.hachiware?.root.visible
      ? smoothstep(.12, .64, this.sHachiwareSeat.x) : 0;
    const crown = seated > 0 ? this.headMount.getWorldPosition(this.tmpV1).y + .94 : 0;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      const age = this.elapsed - p.t0;
      const tailAge = p.upAt !== null ? this.elapsed - p.upAt : 0;
      if (age > 1.2 || tailAge > 0.55) {
        p.sprite.removeFromParent();
        p.sprite.material.dispose();
        this.popups.splice(i, 1);
        continue;
      }
      const pop = smoothstep(0, 0.12, age);
      const fade = p.upAt !== null ? 1 - smoothstep(0.18, 0.55, tailAge) : 1;
      if (seated > 0) {
        const keyY = this.desk.keyTopWorld(p.keyId, this.tmpV2).y;
        // Lift the bubbles past the face as the cat sits.
        p.sprite.position.y = mix(keyY + .14, crown, seated) + age * .20;
      } else p.sprite.position.y += dt * .20;
      const s = 0.72 + 0.28 * pop;
      p.sprite.scale.set(p.baseW * s, p.baseH * s, 1);
      p.sprite.material.opacity = fade;
    }
  }

  private spawnFx(kind: 'bang' | 'dust' | 'z', pos: THREE.Vector3, vel: THREE.Vector3, size: number, dur: number): void {
    const mat = new THREE.SpriteMaterial({
      map: getFxTexture(kind),
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(size, size, 1);
    sprite.renderOrder = 44;
    this.scene.add(sprite);
    this.fxList.push({ sprite, kind, vel, t0: this.elapsed, dur, size, baseX: pos.x });
  }

  private spawnSlamFx(): void {
    this.lastSlam = this.elapsed;
    this.sDeskHop.kick(0.70);
    this.sSquash.kick(0.32);
    const impact = this.tailCurve.points[this.tailCurve.points.length - 1];
    this.spawnFx('bang', new THREE.Vector3(impact.x, impact.y + 0.08, impact.z + 0.04), new THREE.Vector3(0, 0.08, 0), 0.34, 0.22);
    for (const side of [-1, 1] as const) {
      this.spawnFx(
        'dust',
        new THREE.Vector3(impact.x + side * 0.07, impact.y + 0.05, impact.z + 0.06),
        new THREE.Vector3(side * 0.45, 0.36, 0.16),
        0.13,
        0.38,
      );
    }
  }

  private setHachiwareCap(paw: PawTrack3D, pressed: boolean): void {
    if (paw.capPressed === pressed) return;
    paw.capPressed = pressed;
    if (paw.keyId) this.desk.setKeyDown(paw.keyId, pressed);
  }

  private clearHachiwarePaw(paw: PawTrack3D): void {
    this.setHachiwareCap(paw, false);
    paw.keyId = null;
    paw.down = false;
    paw.t0 = -100;
  }

  private clearHachiwarePaws(): void {
    this.clearHachiwarePaw(this.paws.L);
    this.clearHachiwarePaw(this.paws.R);
  }

  private hachiwarePawReturn(paw: PawTrack3D): number {
    if (!paw.keyId || this.privacyMode || this.asleep || this.edgePeek || this.tailPickerActive) return 1;
    const liftAt = Math.max(paw.upAt + .028, paw.t0 + paw.dur + .027);
    return paw.down ? 0 : smoothstep(0, .19, this.elapsed - liftAt);
  }

  private hachiwareMouseSeatOffset(): number {
    return this.desk.getLayoutId() === '108' ? -.64 : -.44;
  }

  private placeHachiwareCarton(): void {
    // The midpoint is lateral. Set the lid under the seated pelvis, and
    // keep its front edge between the keyboard reach and the rear feet
    // in either keyboard orientation.
    const { x, y, z } = this.homePos;
    this.hachiwareCarton?.setAnchor(x + this.hachiwareMouseSeatOffset() / 2,
      y - HACHIWARE_SEAT_DROP + .015 - HACHIWARE_CARTON_HEIGHT, z - .034);
  }

  private stepHachiwareAtDesk(dt: number, canUseDesk: boolean, useMouse: boolean, deskRest = false, idleRest = 0) {
    const sideStep = (keyX: number) => {
      const offset = keyX - this.homePos.x;
      return Math.sign(offset) * clamp((Math.abs(offset) - .32) * .71, 0, .42);
    };
    const lead = this.paws.L.t0 >= this.paws.R.t0 ? this.paws.L : this.paws.R;
    const other = lead === this.paws.L ? this.paws.R : this.paws.L;
    const reach = canUseDesk ? 1 - this.hachiwarePawReturn(lead) : 0;
    const assist = canUseDesk ? (1 - this.hachiwarePawReturn(other)) * (reach > 0 ? .45 : 1) : 0;
    const atKeyboard = canUseDesk &&
      (reach + assist > 0 || this.tailTap.down || deskRest);
    const seated = clamp(this.sHachiwareSeat.step(
      atKeyboard || useMouse || this.hachiwareDeskSleep ? 1 : 0, dt), 0, 1);
    let x = 0;
    let z = 0;
    if (lead.keyId && reach > 0) {
      const key = this.desk.keyTopWorld(lead.keyId, this.tmpV1);
      x = sideStep(key.x) * reach;
      z = clamp(key.z - 1.10, 0, .16) * reach;
    }
    if (other.keyId && assist > 0) {
      const key = this.desk.keyTopWorld(other.keyId, this.tmpV1);
      x = mix(x, sideStep(key.x), assist);
      z = Math.max(z, clamp(key.z - 1.10, 0, .16) * assist);
    }
    if (useMouse && reach + assist === 0) {
      const mouse = this.desk.mouseTopWorld(this.tmpV1);
      // Keep Hachiware's wide face inside the compact layout at the normal camera distance.
      x = clamp(mouse.x + .48, this.hachiwareMouseSeatOffset(), 0);
      z = clamp(mouse.z - .94, -.11, .14);
      if (idleRest > 0) {
        // Bored of the mouse: slide to the keyboard middle and chin-rest there.
        const space = this.desk.keyTopWorld('space', this.tmpV1);
        x = mix(x, sideStep(space.x), idleRest);
        z = mix(z, clamp(space.z - 1.10, 0, .16), idleRest);
      }
    }
    // Rock back to transfer weight, then lean a little toward the keys.
    const rock = 4 * seated * (1 - seated);
    this.catRoot.position.x += this.sHachiwareStepX.step(x * seated, dt);
    this.catRoot.position.y -= HACHIWARE_SEAT_DROP * seated;
    this.catRoot.position.z += this.sHachiwareStepZ.step(z * seated, dt) - .16 * seated - .10 * rock;
    this.catRoot.scale.y *= 1 - .035 * seated;
    this.catRoot.rotateX(.045 * seated - .10 * rock);
    return { seated, atKeyboard };
  }

  private update(dt: number, handoffDt = dt): void {
    this.elapsed += dt;
    const t = this.elapsed;
    const pickup = this.pickup.step(dt, this.reducedMotion.matches);
    // Preserve the contact pose when a WebView stalls or resumes after being occluded.
    if (this.pawHandoff && !this.pawHandoff.advance(Math.min(handoffDt, MAX_PAW_HANDOFF_FRAME_SECONDS))) {
      this.finishPawHandoff();
    }
    if (this.pendingDuoExit && this.cooperation?.exitFinished(t)) this.setCatSkin(this.pendingDuoExit);
    const longhair = this.longhairActive ? this.longhairModel : null;
    const hachiware = !this.cooperation && this.hachiware?.root.visible ? this.hachiware : null;
    const shutterAge = t - this.screenshotShutterAt;
    const takingPhoto = Boolean(hachiware) && !this.privacyMode &&
      (this.screenshotSelecting || shutterAge < .42);
    this.screenshotLift = this.reducedMotion.matches
      ? Number(takingPhoto)
      : mix(this.screenshotLift, Number(takingPhoto), approach(takingPhoto ? 19 : 14, dt));
    if (!takingPhoto && this.screenshotLift < .005) this.screenshotLift = 0;
    const press = !this.reducedMotion.matches && shutterAge < .18
      ? (1 - smoothstep(.035, .18, shutterAge)) : 0;
    const cameraProp = hachiware?.poseScreenshot(this.screenshotLift, press,
      this.reducedMotion.matches ? 0 : 1 - smoothstep(.03, .19, shutterAge));
    const swatPose = this.headPatSwat.pose(t * 1000);
    const dizzyAge = t - this.dizzyAt;
    const dizzy = smoothstep(0, 0.15, dizzyAge) * (1 - smoothstep(1.2, DRAG_DIZZY_SECONDS, dizzyAge));
    const dizzySway = dizzy > 0 && !this.dizzyReducedMotion ? Math.sin(dizzyAge * 13) * dizzy : 0;

    // 1) Camera smooth 360° turntable framing (skip redundant lookAt matrix rebuild when static)
    const progress = this.pawHandoff?.progress ?? 0;
    const staging = smoothstep(0, 0.26, progress) * (1 - smoothstep(0.69, 1, progress));
    const az = (this.sOrbitAz.step(this.orbitAzimuthTarget, dt) * (1 - staging) * Math.PI) / 180;
    const orbitEl = this.sOrbitEl.step(this.orbitElevTarget, dt);
    const shortHair = this.pendingDuoExit ? this.pendingDuoExit.id === TUDOU.id : longhair?.shorthair;
    const regularEl = hachiware ? clamp(orbitEl - 14.5, 6, 58)
      : shortHair ? clamp(orbitEl - 10.5, 8, 60) : orbitEl;
    const duoAmount = this.cooperation?.cameraAmount(t) ?? 0;
    const el = (mix(mix(regularEl, 19, staging), 20, duoAmount) * Math.PI) / 180;
    const is108 = this.desk.getLayoutId() === '108';
    const showDesk = this.desk.deskGroup.visible;
    const carryFraming = pickup.amount * (1 - duoAmount);
    const cameraRise = pickup.height * (1 - duoAmount) * 0.72;
    const fitHachiwareDesk = Boolean(hachiware);
    // Ease the desk-fit projection in and out with the pickup spring: a hard
    // on/off here makes the whole scene snap in size the moment a drag ends.
    const deskFit = fitHachiwareDesk ? 1 - smoothstep(0, .18, pickup.amount) : 0;
    const camKey = `${az.toFixed(4)}|${el.toFixed(4)}|${is108 ? 1 : 0}|${this.camera.aspect.toFixed(4)}|${this.renderScale.toFixed(3)}|${staging.toFixed(3)}|${duoAmount.toFixed(3)}|${carryFraming.toFixed(3)}|${cameraRise.toFixed(3)}|${showDesk ? 1 : 0}|${deskFit.toFixed(3)}`;
    if (camKey !== this.lastCamKey) {
      this.lastCamKey = camKey;
      const baseDist = is108 ? 9.7 : 8.1;
      const reqHalfW = is108 ? 1.98 : mix(1.56, 1.98, duoAmount);
      const tanHalfFov = Math.tan((this.camera.fov * Math.PI) / 360);
      const aspectFitDist = reqHalfW / (tanHalfFov * Math.max(0.55, this.camera.aspect));
      // The near end of the keyboard needs extra room as the scene turns.
      const deskFraming = showDesk ? 1 + mix(0.40, 0.16, duoAmount) * Math.sin(az) ** 2 : 1;
      const regularDist = Math.max(baseDist, aspectFitDist) * deskFraming / Math.max(0.25, this.renderScale);
      const handoffDist = 2.04 / (tanHalfFov * Math.max(0.55, this.camera.aspect));
      const dist = mix(regularDist, Math.max(regularDist, handoffDist), staging) * (1 + carryFraming * 0.12);
      this.camera.position.set(
        this.camAnchor.x + Math.sin(az) * Math.cos(el) * dist,
        this.camAnchor.y + cameraRise + Math.sin(el) * dist,
        this.camAnchor.z + Math.cos(az) * Math.cos(el) * dist,
      );
      this.camera.lookAt(this.camAnchor.x, this.camAnchor.y + cameraRise, this.camAnchor.z);
      this.camera.updateProjectionMatrix();
      if (deskFit > 0 && this.hachiwareCarton) {
        this.hachiwareCarton.props.frame(this.camera, this.desk.boardGroup, this.camAnchor,
          this.hachiwareCarton.seatedBounds, is108, this.canvas.clientWidth, this.canvas.clientHeight, deskFit);
      }
    }

    if (this.pawHandoff) {
      this.desk.update(dt, this.leftMouseDown, this.rightMouseDown, this.sDeskHop.step(0, dt), this.privacyClose);
      return;
    }
    if (this.cooperation) {
      this.privacyClose += ((this.privacyMode ? 1 : 0) - this.privacyClose) * approach(14, dt);
      this.updateHeadset(dt, t, true);
      const canTrackCursor = !this.privacyMode && !this.tailPickerActive && !this.cooperation.isTransitioning &&
        !dizzy && !this.pickup.moving && pickup.amount < 0.03 && t - this.cursorActiveAt < CURSOR_LOOK_SECONDS;
      const cursors = canTrackCursor ? [this.gazeCursor(0), this.gazeCursor(1)] : null;
      catAudio.setPurrIntensity(this.cooperation.update({ now: t, dt, camera: this.camera, eyesClosed: this.privacyMode,
        reducedMotion: this.cooperationReducedMotion, dizzy, dizzyAge, mouseActive: this.isMousing(), cursors,
        collarsOn: this.collarId !== 'none', pickup }));
      const strike = this.cooperation.takeImpact(this.tmpFxPos);
      if (strike) this.clawScratches.strike(this.tmpFxPos, this.camera, t, strike);
      this.clawScratches.update(t, this.camera);
      this.desk.update(dt, this.leftMouseDown, this.rightMouseDown, this.sDeskHop.step(0, dt), this.privacyClose);
      this.updateKeyPopups(dt);
      return;
    }

    this.catRoot.position.copy(this.homePos);
    this.catRoot.rotation.set(pickup.pitch, 0, pickup.roll, 'YXZ');
    this.catRoot.scale.setScalar(SOLO_CAT_SCALE);
    placePickedUpCat(this.catRoot, hachiware?.shadow ?? this.catShadow, pickup);
    const keyboardHidden = this.isKeyboardHiddenNow();
    const mouseActive = this.isMousing();
    const canUseHachiwareDesk = Boolean(hachiware) && !takingPhoto && !keyboardHidden && !this.privacyMode && !this.edgePeek &&
      !this.tailPickerActive && !this.asleep && !this.pickup.moving && pickup.amount < .01 && !swatPose;
    const lastDeskActivity = Math.max(this.lastKey, this.lastMouse);
    const hachiwareDeskRest = canUseHachiwareDesk &&
      (this.leftMouseDown || this.rightMouseDown ||
        (lastDeskActivity > -50 && (this.mouseRestSeconds === MOUSE_REST_NEVER_SECONDS ||
          t - lastDeskActivity < this.mouseRestSeconds)));
    const hachiwareUsingMouse = hachiwareDeskRest &&
      (this.leftMouseDown || this.rightMouseDown || this.lastMouse >= this.lastKey);
    // With "never stand" enabled, a long keyboard/mouse idle slides Hachiware to
    // the keyboard middle for a chin-rest instead of holding the mouse forever.
    const idleRestNow = hachiwareDeskRest && this.mouseRestSeconds === MOUSE_REST_NEVER_SECONDS &&
      !this.leftMouseDown && !this.rightMouseDown &&
      t - this.lastMouse >= MOUSE_IDLE_REST_SECONDS && t - this.lastKey >= MOUSE_IDLE_REST_SECONDS;
    this.hachiwareIdleRest = clamp(
      this.hachiwareIdleRest + (idleRestNow ? dt : -dt) / .9, 0, 1);
    const hachiwareDesk = hachiware
      ? this.stepHachiwareAtDesk(dt, canUseHachiwareDesk, hachiwareUsingMouse, hachiwareDeskRest, this.hachiwareIdleRest)
      : null;
    const hachiwareSeated = hachiwareDesk?.seated ?? 0;
    const hachiwareDeskReach = smoothstep(.27, .90, hachiwareSeated);
    if (hachiware) {
      hachiware.setPawsBusy(this.screenshotLift > .005 || pickup.amount > .01 || Boolean(swatPose));
      hachiware.setSeatedPose(hachiwareSeated);
      this.hachiwareCarton?.setSeatedPose(hachiwareSeated, dt, this.reducedMotion.matches);
      // The edge overlay draws both gripping paws.
      hachiware.setFrontPawsVisible(!this.edgePeek);
    }
    poseCarriedHindPaws(this.hindPaws, Boolean(longhair?.shorthair), pickup.relax);

    // 2) Emotional state machine
    this.strokes = this.strokes.filter((s) => t - s < 1.0);
    const cps = this.strokes.length;
    this.excite += (Math.min(1, cps / 7.5) - this.excite) * approach(7.5, dt);

    const sleepAfterSec = this.embedded ? 18 : 28;
    const idleSec = t - this.lastInput;
    // Falling asleep while parked at the desk keeps Hachiware seated: it
    // dozes off in place and only stands after waking away from the desk.
    const deskEngaged = Boolean(hachiware) && (hachiwareDeskRest || this.hachiwareIdleRest > .5);
    if (!this.asleep && !takingPhoto && !this.privacyMode && !this.petting && idleSec > sleepAfterSec) {
      this.asleep = true;
      if (deskEngaged) this.hachiwareDeskSleep = true;
      this.isCross = false;
      this.idleAct = null;
      this.nextZ = t + 0.9;
      this.triggerSpeechScene('sleep');
    }
    if (!this.asleep) this.hachiwareDeskSleep = false;
    const wantSleep = this.asleep && !this.privacyMode ? 1 : 0;
    this.sleepAmt += (wantSleep - this.sleepAmt) * approach(wantSleep ? 1.5 : 6.5, dt);
    if (this.sleepAmt < 0.002 && !wantSleep) this.sleepAmt = 0;

    this.privacyClose += ((this.privacyMode ? 1 : 0) - this.privacyClose) * approach(14, dt);

    if (this.petting && t > this.petUntil) {
      this.petting = false;
    }
    const petActive = this.petting && !this.privacyMode && !this.isCross &&
      !this.headPatSwat.isActive(t * 1000);
    this.squintAmt += ((petActive ? 1 : 0) - this.squintAmt) * approach(12, dt);

    // Curious trigger from swift cursor sweep
    this.pointerSamples = this.pointerSamples.filter((s) => t - s.t <= 0.22);
    const pointerSpeed = this.pointerSamples.reduce((a, s) => a + s.dist, 0) / 0.22;
    const canCurious = !this.asleep && !this.privacyMode && !this.isCross && !swatPose && dizzy === 0 && t - this.lastKey > 0.9;
    if (canCurious && this.pointerSamples.length >= 4 && pointerSpeed > 0.92) {
      this.curiousUntil = Math.max(this.curiousUntil, t + 2.2);
    }
    const curiousNow = !this.asleep && !this.privacyMode && !this.isCross && !swatPose && dizzy === 0 && t < this.curiousUntil;
    const curious = clamp(this.sCurious.step(curiousNow ? 1 : 0, dt), 0, 1);

    // Grumpy annoyance state; Tudou stays soothed throughout a head rub.
    if (!this.privacyMode && !this.asleep && !(petActive && this.currentSkin?.id === TUDOU.id)) {
      if (cps > 8.5) {
        this.pokeAnnoy((cps - 8.5) * 0.055 * dt);
      } else if (this.isCross && t - this.lastKey < 0.9 && cps >= 4) {
        this.lastPoke = t;
      }
      if (t - this.lastPoke > 2.2) {
        this.annoy = Math.max(0, this.annoy - 0.15 * dt);
      }
      if (!this.isCross && this.annoy >= 0.62) {
        this.isCross = true;
        this.crossSince = t;
        this.crossHuffDir = this.cursorNdc.x >= 0 ? -1 : 1;
        this.thumpPhase = 0;
        this.curiousUntil = -100;
        this.idleAct = null;
        this.triggerSpeechScene('cross');
      } else if (this.isCross && this.annoy < 0.26 && t - this.crossSince > 3.2) {
        this.isCross = false;
      }
    } else {
      this.isCross = false;
      this.annoy = Math.max(0, this.annoy - 0.35 * dt);
    }
    // The swat's expression follows its own short envelope; it must not leave
    // the long-lived typing-annoyance mood set after the paw returns home.
    const cross = Math.max(clamp(this.sCross.step(this.isCross ? 1 : 0, dt), 0, 1), swatPose?.anger ?? 0) * (1 - dizzy);

    // Calm idle fidgets
    const canIdleFidget =
      idleSec > 2.6 &&
      !this.asleep &&
      !this.privacyMode &&
      !petActive &&
      !swatPose &&
      dizzy === 0 &&
      !this.isCross &&
      !curiousNow;
    const canHoldIdleSmile = hachiware && !this.asleep && !this.privacyMode &&
      !petActive && !swatPose && dizzy === 0 && !this.isCross &&
      !this.edgePeek && !this.tailPickerActive && !takingPhoto && !this.pickup.moving &&
      pickup.amount < .01 && this.sleepAmt < .45 && this.privacyClose < .45;
    const canIdleSmile = canHoldIdleSmile && canIdleFidget && hachiwareSeated < .02 && !hachiwareUsingMouse &&
      curious < .25 && cross < .1;
    if (this.idleAct && (t > this.idleAct.t0 + this.idleAct.dur ||
      (this.idleAct.kind === 'idleSmile' && !canHoldIdleSmile))) this.idleAct = null;
    if (!this.idleAct && t >= this.nextIdleAct && canIdleFidget) {
      const kinds: IdleAct3D['kind'][] = ['tilt', 'tilt', 'ear', 'slowBlink', 'look', 'tail'];
      const kind = canIdleSmile && Math.random() < .25 ? 'idleSmile' : kinds[Math.floor(Math.random() * kinds.length)];
      const durMap: Record<IdleAct3D['kind'], number> = {
        tilt: 1.9,
        ear: 0.46,
        slowBlink: 1.45,
        look: 2.1,
        tail: 1.1,
        idleSmile: 2.8,
      };
      this.idleAct = { kind, t0: t, dur: durMap[kind], side: Math.random() < 0.5 ? -1 : 1 };
      this.nextIdleAct = t + 3.8 + Math.random() * 4.5;
    }
    const act = this.idleAct;
    const actU = act ? clamp((t - act.t0) / act.dur, 0, 1) : 0;
    const actEnv = act ? smoothstep(0, 0.25, actU) * (1 - smoothstep(0.7, 1, actU)) : 0;

    // 3) Keyboard & cordless mouse update
    const deskHopY = this.sDeskHop.step(0, dt);
    this.desk.update(dt, this.leftMouseDown, this.rightMouseDown, deskHopY, this.privacyClose);

    // 4) Spine lean, hunch, squash & breathing on continuous one-piece body
    // Gate the desk pose while letting mouse movement continue to wake the cat.
    const mousing = hachiware ? hachiwareUsingMouse : mouseActive;
    const idleRest = this.hachiwareIdleRest;
    const supportCheek = (hachiwareUsingMouse || idleRest > .5) && !petActive &&
      this.hachiwarePawReturn(this.paws.L) === 1 && this.hachiwarePawReturn(this.paws.R) === 1;
    this.hachiwareCheekSupport = mix(this.hachiwareCheekSupport,
      supportCheek ? hachiwareDeskReach : 0, approach(20, dt));
    const cheekSupport = hachiware ? this.hachiwareCheekSupport : 0;
    // The desk mouse keeps moving by itself; Facai's paws stay off it while
    // preparing and delivering a swat, without rerouting the tail to the mouse.
    const swatFreesMousePaw = Boolean(swatPose && mousing &&
      this.currentSkin?.id === ORANGE_WHITE_LONGHAIR.id);
    const typingActive = !keyboardHidden && (t - this.lastKey < 0.65 || this.paws.L.down || this.paws.R.down);
    const striking =
      this.paws.L.down && (!this.paws.R.down || this.paws.L.t0 >= this.paws.R.t0)
        ? this.paws.L
        : this.paws.R.down
          ? this.paws.R
          : null;

    const crouch = swatPose?.crouch ?? 0;
    let targetShift = 0;
    if (swatPose) targetShift = clamp(this.cursorNdc.x * 0.12, -0.14, 0.14);
    else if (mousing) targetShift = -0.24;
    else if (striking && striking.keyId) {
      const kt = this.desk.keyTopWorld(striking.keyId, this.tmpV1);
      targetShift = clamp((kt.x - 0.14) * 0.15, -0.22, 0.22);
    } else if (!keyboardHidden && this.tailTap.reach > 0.1) {
      targetShift = 0.08 * this.tailTap.reach;
    }

    const targetHunch = crouch > 0
      ? 0.16 * crouch
      : typingActive
        ? 0.09 + 0.08 * this.excite
        : curious * 0.07 + (petActive ? -0.05 : 0);
    const targetSquash =
      this.sleepAmt * 0.20 +
      (petActive ? 0.06 : 0) +
      crouch * 0.075 -
      curious * 0.04 +
      Math.sin(t * 2.0) * 0.014;

    this.bend.x = this.sShift.step(targetShift, dt) + 0.16 * dizzySway;
    this.bend.z = this.sHunch.step(targetHunch, dt);
    this.bend.squash = this.sSquash.step(targetSquash, dt);
    this.bend.bellySwell = this.sleepAmt * 0.095 + (typingActive ? 0.035 : 0);

    // 5) Head pose & silky eye tracking
    const lookCursor = t - this.cursorActiveAt < CURSOR_LOOK_SECONDS;
    const edgeCursor = this.edgePeek && lookCursor ? this.gazeCursor(0) : null;
    let cursorX = this.cursorNdc.x;
    let cursorY = this.cursorNdc.y;
    if (edgeCursor) {
      this.camera.updateWorldMatrix(true, false);
      const head = (hachiware ? this.headMount.getWorldPosition(this.tmpV1)
        : this.catRoot.localToWorld(this.tmpV1.set(0, HEAD_CY, 0))).project(this.camera);
      cursorX = edgeCursor.x - head.x;
      cursorY = edgeCursor.y - head.y;
    }
    const gx = Math.tanh(cursorX * 1.45);
    const gy = Math.tanh(cursorY * 1.35);

    let targetYaw = 0;
    let targetPitch = -0.03;
    let targetRoll = 0;
    let targetGazeX = 0;
    let targetGazeY = 0;

    if (this.asleep || this.privacyMode) {
      targetPitch = 0.16;
      targetRoll = 0.08;
    } else if (swatPose) {
      // Windup and strike both keep the head and pupils locked onto the live cursor.
      targetYaw = gx * 0.30;
      targetPitch = -0.05 - gy * 0.18;
      targetRoll = gx * 0.055;
      targetGazeX = gx;
      targetGazeY = gy;
    } else if (petActive) {
      this.rub += dt * 4.5;
      targetYaw = this.petX * 0.16;
      targetPitch = -0.10;
      targetRoll = Math.sin(this.rub) * 0.14;
    } else if (lookCursor && (!this.edgePeek || edgeCursor) && (keyboardHidden || curiousNow || t - this.lastKey > 0.65)) {
      // The standing head turns gently around its centered pivot and stays level.
      targetYaw = gx * (keyboardHidden ? 0.14 : 0.20 + curious * 0.14);
      targetPitch = -0.04 - gy * (keyboardHidden ? 0.085 : 0.14);
      if (!keyboardHidden) targetRoll = gx * (0.05 + curious * 0.13);
      targetGazeX = gx;
      targetGazeY = gy;
    } else if (striking && striking.keyId) {
      const kt = this.desk.keyTopWorld(striking.keyId, this.tmpV1);
      const bias = clamp((kt.x - 0.12) * 0.42, -1, 1);
      targetYaw = bias * 0.18;
      targetPitch = 0.04;
      targetRoll = bias * 0.07;
      targetGazeX = bias * 0.68;
      targetGazeY = -0.52;
    }
    const hachiwareTap = hachiware && striking && !this.privacyMode && !this.edgePeek
      ? Math.sin(Math.PI * smoothstep(0, striking.dur + .055, t - striking.t0)) : 0;
    if (striking && hachiwareTap > 0) {
      targetPitch += .085 * hachiwareTap;
      targetRoll -= striking.side * .06 * hachiwareTap;
    }
    if (hachiware && this.edgePeek && !this.privacyMode) {
      const peek = 1 - smoothstep(0, .58, t - this.edgePeekAt);
      targetPitch -= .10 + .14 * peek;
      targetRoll += .075 + .12 * peek;
    }

    if (act && !keyboardHidden) {
      if (act.kind === 'tilt') targetRoll += act.side * 0.19 * actEnv;
      if (act.kind === 'look') {
        targetYaw += act.side * 0.22 * actEnv;
        targetGazeX = mix(targetGazeX, act.side * 0.85, actEnv);
      }
      if (act.kind === 'idleSmile' && (!this.edgePeek || edgeCursor)) {
        targetYaw = mix(targetYaw, gx * 0.22, 0.75);
        targetPitch = mix(targetPitch, -0.04 - gy * 0.14, 0.75);
        targetRoll = mix(targetRoll, gx * 0.06, 0.75);
        targetGazeX = gx;
        targetGazeY = gy;
      }
    }
    if (cross > 0.05 && !swatPose && !keyboardHidden) {
      targetYaw = mix(targetYaw, this.crossHuffDir * 0.20, cross * 0.65);
      targetGazeX = mix(targetGazeX, this.crossHuffDir * 0.72, cross * 0.65);
    }

    if (takingPhoto) {
      targetYaw = mix(targetYaw, 0, this.screenshotLift);
      targetPitch = mix(targetPitch, .055, this.screenshotLift);
      targetRoll *= 1 - this.screenshotLift;
      targetGazeX *= 1 - this.screenshotLift;
      targetGazeY = mix(targetGazeY, -.36, this.screenshotLift);
    }
    targetRoll -= .09 * cheekSupport;
    if (idleRest > 0) {
      // Chin sinks onto the supporting paw while bored at the keyboard middle.
      targetPitch += .14 * idleRest;
      targetYaw = mix(targetYaw, 0, idleRest);
      targetGazeY = mix(targetGazeY, -.5, idleRest);
    }
    const wakeEl = t - this.wakeAt;
    const wakeShake = !keyboardHidden && wakeEl >= 0 && wakeEl < 0.55
      ? Math.sin(wakeEl * 36) * 0.20 * (1 - wakeEl / 0.55) : 0;

    this.headRot.pitch = this.sPitch.step(mix(targetPitch, 0.11, pickup.relax * 0.75), dt);
    this.headRot.yaw = this.sYaw.step(targetYaw, dt);
    this.headRot.roll = this.sRoll.step(targetRoll * (1 - dizzy), dt) + wakeShake * (1 - dizzy) + 0.23 * dizzySway;

    // Deform the one-piece body and synchronize the head mount.
    if (hachiware) {
      hachiware.poseHead(this.bend, this.headRot, this.sleepAmt);
      this.headMount.position.copy(hachiware.head.position);
      this.headMount.rotation.copy(hachiware.head.rotation);
    } else {
      this.placeHead();
      if (longhair) longhair.deform(this.headMount, this.bend, this.sleepAmt, pickup.relax);
      else this.deformCatBody();
    }
    this.placeCollar();

    // 5b) Smooth drop-on gaming headset animation + reactive KuroCat-lime/cyan RGB earcup glow!
    this.updateHeadset(dt, t, Boolean(longhair));

    const gazeX = this.sGazeX.step(targetGazeX * (1 - dizzy), dt);
    const gazeY = this.sGazeY.step(mix(targetGazeY, -0.32, dizzy), dt);

    // 6) Compact ears: perk when curious, fold flat sideways into airplane ears when cross
    const earTarget =
      0.12 * this.excite * (1 - cross) +
      0.16 * curious -
      (petActive ? 0.15 : 0) -
      0.56 * cross -
      0.10 * this.sleepAmt;
    const earState = this.sEars.step(earTarget, dt);
    const earFlick = act && act.kind === 'ear' ? Math.sin(actU * Math.PI * 2) * 0.22 : 0;
    for (const e of this.ears) {
      const flick = act && act.kind === 'ear' && act.side === e.s ? earFlick : 0;
      const airplaneFold = cross * 0.56;
      e.group.rotation.z = -e.s * (e.tilt + airplaneFold - earState * 0.28 + flick);
      e.group.rotation.x = -0.06 - cross * 0.14 + curious * 0.10;
      e.group.position.set(
        e.s * ((longhair ? 0.365 : 0.295) + cross * 0.06),
        (longhair ? (longhair.shorthair ? 0.47 : 0.38) : 0.255) - cross * 0.045,
        longhair ? -0.065 : -0.015,
      );
    }

    // 7) Iconic KuroCat Eyes: open / curious / grumpy zero-seam / petting lazy slits / sleep arcs
    if (curiousNow && t > this.nextBlink - 0.25) this.nextBlink = t + 0.65;
    let blinkClose = 0;
    if (t >= this.nextBlink) {
      const bt = t - this.nextBlink;
      if (bt < 0.14) blinkClose = Math.sin((bt / 0.14) * Math.PI);
      else this.nextBlink = t + 2.8 + Math.random() * 3.8;
    }
    if (act && act.kind === 'slowBlink') {
      blinkClose = Math.max(blinkClose, Math.sin(actU * Math.PI));
    }
    if (swatPose) blinkClose = 0;
    blinkClose *= 1 - dizzy;

    const isSleepOrPrivacy = this.sleepAmt > 0.45 || this.privacyClose > 0.45;
    const isPetSquint = !isSleepOrPrivacy && this.squintAmt > 0.38 && blinkClose < 0.3;
    const isBlinkClosed = !isSleepOrPrivacy && !isPetSquint && blinkClose > 0.58;
    const showOpenEye = !isSleepOrPrivacy && !isPetSquint && !isBlinkClosed;

    this.blushMat.opacity += ((petActive ? 0.46 : 0) - this.blushMat.opacity) * approach(8, dt);
    if (this.blushMat.opacity < 0.004 && !petActive) this.blushMat.opacity = 0;
    const pal = this.currentPalette;
    const showBlush = this.blushMat.opacity > 0.004;
    catAudio.setPurrIntensity(petActive && !hachiware ? 0.85 : 0);

    // Match original KuroCat 2D: Black Cat shows NO permanent catchlights when calm, sparkling catchlights when Curious!
    const shineAmt = pal?.eyeCatchlight ? 1.0 + curious * 0.20 : Math.min(1.16, curious * 1.25);

    longhair?.pose(
      isSleepOrPrivacy || isBlinkClosed ? 0 : mix(isPetSquint ? 0.10 : 1 - blinkClose, 0.92, dizzy),
      gazeX,
      gazeY,
      cross,
      dizzy > 0 ? { weight: dizzy, phase: this.dizzyReducedMotion ? 0 : dizzyAge * 4.0 } : undefined,
    );
    if (hachiware) {
      const expression = this.privacyMode || this.privacyClose > .45 ? 'privacy'
        : takingPhoto ? shutterAge < .16 ? 'smile' : 'neutral'
        : this.asleep || this.sleepAmt > .45 ? 'sleepy'
        : dizzy > .25 ? 'tearful'
        : cross > .34 ? 'angry'
        : petActive && this.squintAmt > .34 ? 'smile'
        : act?.kind === 'idleSmile' ? 'idleSmile'
        : hachiwareSeated > .22 ? 'focused'
        : curious > .50 || (this.edgePeek && t - this.edgePeekAt < .72) ? 'surprise'
        : 'neutral';
      const focusedAtDesk = expression === 'focused' && (hachiwareDesk?.atKeyboard || (hachiwareUsingMouse && !idleRestNow));
      // Roll once per stretch of focus, independent of input rate and frame rate.
      if (!focusedAtDesk) {
        this.hachiwareFocusTongue = null;
      } else if (this.hachiwareFocusTongue === null) {
        const roll = Math.random();
        this.hachiwareFocusTongue = HACHIWARE_FOCUS_EXPRESSIONS.none;
        if (roll < HACHIWARE_FOCUS_TONGUE_CHANCE) {
          this.hachiwareFocusTongue = roll < HACHIWARE_FOCUS_TONGUE_CHANCE / 2
            ? HACHIWARE_FOCUS_EXPRESSIONS.tongueOut
            : HACHIWARE_FOCUS_EXPRESSIONS.lickRight;
        }
      }
      const outfitActionWasActive = hachiware.outfitPerformance?.active ?? false;
      hachiware.advanceOutfit(dt, !!canHoldIdleSmile && !hachiwareDeskRest && hachiwareSeated < .01 &&
        !this.reducedMotion.matches);
      if (!outfitActionWasActive && hachiware.outfitPerformance?.active) this.triggerSpeechScene('outfitAction');
      hachiware.poseFace(expression, showOpenEye ? 1 - blinkClose : 0, gazeX, gazeY, cross,
        earState + .32 * hachiwareTap, this.hachiwareFocusTongue ?? HACHIWARE_FOCUS_EXPRESSIONS.none);
      const shuffle = clamp(Math.hypot(this.sHachiwareStepX.v, this.sHachiwareStepZ.v) * .20, 0, .55);
      hachiware.poseFeet(t * 39, shuffle * (1 - Math.max(pickup.amount, hachiwareSeated)), pickup.relax);
    }
    const genericFace = !longhair && !hachiware;
    for (const e of this.eyes) {
      e.blush.visible = genericFace && showBlush;
      e.mesh.visible = genericFace && showOpenEye;
      e.closedArc.visible = genericFace && (isSleepOrPrivacy || isBlinkClosed);
      e.squintSlit.visible = genericFace && isPetSquint;

      if (e.mesh.visible) {
        const irisRx = 0.156 * (1 + curious * 0.06);
        const irisRy = Math.max(0.02, 0.136 * (1 + curious * 0.09) * (1 - blinkClose * 0.8));

        const pRx = clamp(
          (0.064 + curious * 0.048 + this.excite * 0.008) * (1 - cross * 0.32),
          0.036,
          irisRx - 0.018,
        );
        const pRy = clamp((0.094 + curious * 0.020) * (1 - cross * 0.08), 0.052, irisRy - 0.010);

        const maxTx = Math.max(0.024, irisRx - pRx - 0.012);
        const maxTy = Math.max(0.020, irisRy - pRy - 0.010);
        const px = clamp(gazeX * maxTx, -maxTx, maxTx);
        const py = clamp(gazeY * maxTy, -maxTy, maxTy);

        (e.mat.uniforms.uScale.value as THREE.Vector2).set(irisRx / EYE_MAX_RX, irisRy / EYE_MAX_RY);
        e.mat.uniforms.uTilt.value = e.s * -(0.06 + 0.06 * (typingActive ? 1 : 0));
        (e.mat.uniforms.uPupilCenter.value as THREE.Vector2).set(px / irisRx, py / irisRy);
        (e.mat.uniforms.uPupilRad.value as THREE.Vector2).set(pRx / irisRx, pRy / irisRy);
        e.mat.uniforms.uCross.value = cross;
        e.mat.uniforms.uCurious.value = curious;
        e.mat.uniforms.uShineAmt.value = shineAmt;
      }
    }

    // 8) Graceful 3D KuroCat Tail (sway, sleep curl, tail key patting, 3-beat grumpy desk-thump)
    let targetThumpLift = 0;
    let targetThumpLash = 0;
    if (cross > 0.08 && this.tailTap.reach < 0.25) {
      const prev = this.thumpPhase;
      this.thumpPhase += dt * 2.55;
      const beat = Math.floor(this.thumpPhase);
      const u = this.thumpPhase - beat;
      const restBeat = beat % 4 === 3;
      if (!restBeat) {
        targetThumpLift = u < 0.58 ? smoothstep(0, 0.58, u) : u < 0.72 ? 1 - ((u - 0.58) / 0.14) ** 2 : 0;
      }
      targetThumpLash = Math.sin(this.thumpPhase * Math.PI * 0.5);
      const slamAt = beat + 0.72;
      if (!restBeat && this.isCross && prev < slamAt && this.thumpPhase >= slamAt) {
        this.spawnSlamFx();
      }
    }
    this.thumpLift += (targetThumpLift - this.thumpLift) * approach(38, dt);
    this.thumpLash += (targetThumpLash - this.thumpLash) * approach(18, dt);

    const swayRate = mix(1.0, 2.5, this.excite) * (1 - 0.75 * this.sleepAmt);
    this.tailPhase += dt * swayRate;
    const tailSway = (1 - 0.7 * this.sleepAmt) * (1 + 0.42 * curious) + (act && act.kind === 'tail' ? 1.35 * actEnv : 0);

    const attached = this.tmpTailAttached;
    const loose = this.tmpTailLoose;
    const tmpTail = this.tmpTailScratch;
    this.catRoot.updateMatrixWorld(false);
    const tailRest = hachiware ? HACHIWARE_TAIL.rest
      : longhair ? (longhair.shorthair ? SHORTHAIR_TAIL_REST : LONGHAIR_TAIL_REST) : this.tailRestPts;
    const tailSleep = hachiware ? HACHIWARE_TAIL.sleep : longhair?.shorthair ? SHORTHAIR_TAIL_SLEEP : this.tailSleepPts;
    const tailThump = hachiware ? HACHIWARE_TAIL.thump : longhair?.shorthair ? SHORTHAIR_TAIL_THUMP : this.tailThumpPts;
    for (let i = 0; i < tailRest.length; i++) {
      const w = i / (tailRest.length - 1);
      const pt = this.tailCurve.points[i].lerpVectors(tailRest[i], tailSleep[i], this.sleepAmt);
      if (cross > 0.01) {
        tmpTail.copy(tailThump[i]);
        tmpTail.y += this.thumpLift * 1.02 * w ** 1.4;
        tmpTail.x -= this.thumpLift * 0.18 * w ** 2;
        tmpTail.z += this.thumpLash * 0.34 * w ** 1.5;
        pt.lerp(tmpTail, cross);
      }
      pt.x += Math.sin(this.tailPhase * 1.5 + i * 0.68) * 0.045 * w * tailSway;
      pt.y += Math.sin(this.tailPhase * 1.25 + i * 0.85) * 0.05 * w * w * tailSway;
      if (hachiware) pt.y += .095 * w * w * hachiwareTap - .055 * hachiwareSeated;
      pt.x = mix(pt.x, tailRest[0].x + 0.22 * w + pickup.roll * w * 0.72, pickup.amount * w);
      pt.y = mix(pt.y, tailRest[0].y - 0.46 * w, pickup.amount * w);
      this.attachLocal(pt, attached);
      loose.copy(pt).add(this.homePos);
      if (hachiware) pt.copy(attached);
      else pt.lerpVectors(attached, loose, smoothstep(0.1, 0.7, w) * (1 - pickup.amount));
    }

    if (this.tailTap.reach > 0.01 && this.tailTap.keyId) {
      const tipWorld = this.desk.keyTopWorld(this.tailTap.keyId, this.tailTap.tip);
      tipWorld.y += this.tailTap.hover + 0.045;
      const root = this.tailCurve.points[0];
      this.tmpTailPath[0].set(root.x + 0.36, 0.28, root.z + 0.22);
      this.tmpTailPath[1].set(tipWorld.x + 0.36, 0.30, mix(root.z, tipWorld.z, 0.52));
      this.tmpTailPath[2].set(tipWorld.x + 0.26, 0.32, tipWorld.z - 0.06);
      this.tmpTailPath[3].set(tipWorld.x + 0.12, mix(0.32, tipWorld.y + 0.02, 0.5), tipWorld.z + 0.02);
      const tailReach = this.tailTap.reach * (hachiware ? hachiwareDeskReach : 1) * (1 - pickup.amount);
      for (let i = 1; i < this.tailCurve.points.length; i++) {
        const dst = i - 1 < 4 ? this.tmpTailPath[i - 1] : tipWorld;
        this.tailCurve.points[i].lerp(dst, tailReach);
      }
    }

    const tailActive = this.tailTap.down || t - this.tailTap.landAt < 0.28;
    this.tailTap.reach += ((tailActive ? 1 : 0) - this.tailTap.reach) * approach(tailActive ? 24 : 9, dt);
    const tailHoverTarget = this.tailTap.down ? 0 : 0.095;
    this.tailTap.hover += (tailHoverTarget - this.tailTap.hover) * approach(34, dt);

    const tailPath = (u: number, out: THREE.Vector3) => this.tailCurve.getPoint(u, out);
    const slender = (u: number) => mix(0.068, 0.044, u) * (1 - 0.12 * Math.sin(u * Math.PI));
    if (hachiware) hachiware.updateTail(tailPath);
    else if (longhair && this.longhairTail) {
      this.longhairTail.update(tailPath, (u) => {
        const wave = 1 + 0.027 * Math.sin(34 * u) * Math.sin(Math.PI * u);
        const plume = longhair.shorthair
          ? (0.125 + 0.065 * Math.sin(Math.PI * u) ** 2)
          : 0.106 + 0.086 * Math.sin(Math.PI * u) ** 1.45;
        return mix(plume * wave, slender(u), this.tailTap.reach * smoothstep(0.46, 1, u));
      });
    } else {
      this.tailLimb.update(tailPath, slender);
    }

    // 9) Sleek Unified KuroCat Arms + Cozy Tucked Idle Belly Paws!
    const updatePaw = (paw: PawTrack3D, isLeft: boolean) => {
      if (pickup.amount > 0.01) {
        paw.tuckWeight = mix(paw.tuckWeight, 0.06, approach(16, dt));
        if (hachiware) {
          this.setHachiwareCap(paw, false);
          hachiwarePawRest(paw.side, this.tmpPawLocal)
            .lerp(this.tmpV2.set(paw.side * 0.54, 0.31, 0.22), pickup.relax);
        } else {
          this.tmpPawLocal.set(paw.side * 0.19, 0.13, 0.70)
            .lerp(hangingFrontPaw(this.tmpV2, paw.side, pickup), pickup.relax);
        }
        const target = this.attachLocal(this.tmpPawLocal, this.tmpV3);
        paw.pos.copy(paw.spring.step(target, dt));
        paw.last.copy(paw.pos);
        return;
      }
      const swat = swatPose?.side === paw.side ? swatPose : null;
      if (swat) {
        if (hachiware) this.setHachiwareCap(paw, false);
        paw.tuckWeight = 1 - swat.weight;
        const aimX = clamp(this.cursorNdc.x, -1, 1) * 0.32 * swat.reach;
        const aimY = clamp(this.cursorNdc.y, -1, 1) * 0.18 * swat.reach;
        this.tmpPawLocal.set((swat.x + aimX) * 0.65, 0.14 + (swat.lift + aimY) * 1.70,
          (longhair ? 0.725 : 0.54) + swat.reach * 0.65);
        this.attachLocal(this.tmpPawLocal, paw.pos);
        paw.spring.x.copy(paw.pos);
        paw.spring.v.set(0, 0, 0);
        paw.last.copy(paw.pos);
        return;
      }
      const activeForMouse = isLeft && mousing && idleRest < .5 && !swatFreesMousePaw;
      const release = hachiware ? this.hachiwarePawReturn(paw) : 1;
      const activeForKey = hachiware ? release < 1
        : Boolean(paw.keyId && (paw.down || t - paw.t0 < 0.52)) && !this.asleep && !this.privacyMode;
      if (hachiware) this.setHachiwareCap(paw, activeForKey && t - paw.t0 >= paw.dur * .86 && release < .13);
      const wantTuck = !activeForMouse && !activeForKey ? 1 : 0;
      paw.tuckWeight += (wantTuck - paw.tuckWeight) * approach(wantTuck ? 6.5 : 22, dt);

      if (hachiware) {
        hachiwarePawRest(paw.side, this.tmpPawLocal);
        this.tmpPawLocal.y -= this.sleepAmt * .06;
        this.tmpPawLocal.z += this.sleepAmt * .09;
      } else if (longhair) {
        this.tmpPawLocal.set(paw.side * (longhair.shorthair ? 0.145 : 0.18),
          (longhair.shorthair ? 0.01 : 0.14) - this.sleepAmt * 0.04, 0.725);
      } else {
        this.tmpPawLocal.set(paw.side * 0.24, 0.16 - this.sleepAmt * 0.06, 0.54);
      }
      const tuckHome = this.attachLocal(this.tmpPawLocal, this.tmpV3);
      if (hachiwareDeskReach > 0) {
        const rest = this.desk.typingPawRestWorld(paw.side * .37 - .16 + this.sHachiwareStepX.x * .76, this.tmpV2);
        tuckHome.lerp(rest, hachiwareDeskReach);
      }
      if (hachiware && !isLeft && cheekSupport > .001) {
        tuckHome.lerp(hachiware.cheekSupportWorld(this.tmpV2), cheekSupport);
      }

      if (activeForMouse && !(hachiware && activeForKey)) {
        const mt = this.desk.mouseTopWorld(this.tmpV1);
        if (hachiware) mt.lerp(tuckHome, 1 - hachiwareDeskReach);
        paw.pos.copy(paw.spring.step(mt, dt));
        paw.last.copy(paw.pos);
        return;
      }
      if (activeForKey && paw.keyId) {
        const kt = this.desk.keyTopWorld(paw.keyId, this.tmpV1);
        if (hachiware) {
          // Lift the short paw, touch the moving cap and curl back immediately after release.
          const u = clamp((t - paw.t0) / paw.dur, 0, 1);
          kt.y += .013;
          paw.pos.lerpVectors(paw.from, kt, smoothstep(.06, 1, u)).lerp(tuckHome, release);
          paw.pos.y += Math.sin(Math.PI * u) * mix(.10, .063, hachiwareSeated) +
            Math.sin(Math.PI * release) * mix(.12, .072, hachiwareSeated);
          paw.spring.x.copy(paw.pos);
          paw.spring.v.set(0, 0, 0);
        } else if (paw.down) {
          const u = clamp((t - paw.t0) / paw.dur, 0, 1);
          paw.pos.lerpVectors(paw.from, kt, smoothstep(0, 1, u));
          paw.pos.y += Math.sin(u * Math.PI) * 0.22;
          paw.spring.x.copy(paw.pos);
          paw.spring.v.set(0, 0, 0);
        } else {
          const hover = this.tmpV2.set(kt.x, kt.y + 0.14, kt.z - 0.05);
          paw.pos.copy(paw.spring.step(hover, dt));
        }
        paw.last.copy(paw.pos);
        return;
      }

      // Smoothly tuck sleek paws onto front tummy above the keyboard when calm/idle!
      paw.pos.copy(paw.spring.step(tuckHome, dt));
      paw.last.copy(paw.pos);
    };
    updatePaw(this.paws.L, true);
    updatePaw(this.paws.R, false);

    for (const arm of this.arms) {
      const pawTrack = arm.s < 0 ? this.paws.L : this.paws.R;
      const tuck = pawTrack.tuckWeight;
      const acrossChest = hachiwareSeated * (1 - smoothstep(-.12, .16,
        arm.s * (pawTrack.pos.x - this.catRoot.position.x)));
      const shoulderLocal = hachiware ? this.tmpV1.set(
        arm.s * (mix(mix(.38, .50, tuck), .43, hachiwareSeated) - .14 * acrossChest),
        mix(mix(.52, .71, tuck), .74, hachiwareSeated),
        mix(mix(.32, .15, tuck), .52, hachiwareSeated)) : longhair
        ? this.tmpV1.set(arm.s * mix(0.37, 0.22, tuck), mix(0.78, 0.74, tuck), mix(0.29, 0.48, tuck))
        : arm.shoulderLocal;
      if (longhair?.shorthair) {
        shoulderLocal.y = mix(0.88, 1.16, tuck);
        shoulderLocal.z = mix(0.18, 0.32, tuck);
      }
      this.attachLocal(shoulderLocal, arm.shoulder);
      arm.hand.copy(pawTrack.pos);

      const onMouse = arm.s < 0 && mousing && idleRest < .5 && !swatFreesMousePaw && swatPose?.side !== arm.s;
      const reach = arm.shoulder.distanceTo(arm.hand);
      const lift = mix(0.24, 0.06, clamp((reach - 0.85) / 0.85, 0, 1)) * (1 - tuck * 0.65);

      this.tmpArmOff.set(
        arm.s * (onMouse ? 0.09 : 0.14 * (1 - tuck * 0.85)),
        -0.06 + lift * 0.32,
        mix(0.18, longhair?.shorthair ? 0.20 : 0.02, tuck),
      );
      arm.c1.copy(arm.shoulder).lerp(arm.hand, 0.36).addScaledVector(this.tmpArmOff, 1 - pickup.relax);

      this.tmpArmOff.set(
        arm.s * (onMouse ? 0.05 : 0.05 * (1 - tuck)),
        lift * 0.85,
        mix(0.12, 0.02, tuck),
      );
      arm.c2.copy(arm.shoulder).lerp(arm.hand, 0.72).addScaledVector(this.tmpArmOff, 1 - pickup.relax);
      if (hachiware) {
        const straighten = Math.max(tuck, hachiwareSeated);
        arm.c1.lerp(this.tmpV2.copy(arm.shoulder).lerp(arm.hand, 0.36), straighten);
        arm.c2.lerp(this.tmpV2.copy(arm.shoulder).lerp(arm.hand, 0.72), straighten);
        if (arm.s > 0 && cheekSupport > .001) {
          const elbow = this.attachLocal(this.tmpV1.set(.89, .70, .49), this.tmpV2);
          arm.c1.lerp(elbow, cheekSupport);
          arm.c2.lerp(elbow.lerp(arm.hand, .6), cheekSupport);
        }
      }

      const traceArm = (u: number, out: THREE.Vector3) => {
        const m = 1 - u;
        const m2 = m * m;
        const u2 = u * u;
        out.set(
          m2 * m * arm.shoulder.x + 3 * m2 * u * arm.c1.x + 3 * m * u2 * arm.c2.x + u2 * u * arm.hand.x,
          m2 * m * arm.shoulder.y + 3 * m2 * u * arm.c1.y + 3 * m * u2 * arm.c2.y + u2 * u * arm.hand.y,
          m2 * m * arm.shoulder.z + 3 * m2 * u * arm.c1.z + 3 * m * u2 * arm.c2.z + u2 * u * arm.hand.z,
        );
      };
      if (hachiware) {
        if (cameraProp && this.screenshotLift > 0) {
          const grip = this.attachLocal(cameraProp.grip(arm.s, this.tmpPawLocal), this.tmpV1);
          arm.hand.lerp(grip, this.screenshotLift);
          // Bend around the bottom corners so the paws overlap the front of the camera.
          const elbow = cameraProp.cameraToModel(this.tmpPawLocal.set(arm.s * .67, -.49, .022));
          arm.c1.lerp(this.attachLocal(elbow, this.tmpV2), this.screenshotLift);
          const wrist = cameraProp.cameraToModel(this.tmpPawLocal.set(arm.s * .51, -.29, .29));
          arm.c2.lerp(this.attachLocal(wrist, this.tmpV2), this.screenshotLift);
        }
        hachiware.updateArm(arm.s < 0 ? 0 : 1, traceArm);
        continue;
      }
      if (longhair) {
        const foreleg = longhair.forelegs[arm.s < 0 ? 0 : 1];
        this.tmpArmOff.subVectors(arm.hand, arm.c2).setY(0).normalize();
        const reachPad = (onMouse ? 0.045 : 0.083) * (1 - tuck);
        const swatWrist = (swatPose?.side === arm.s ? 1 - swatPose.weight : 1) * (1 - pickup.relax);
        foreleg.update((u, out) => {
          traceArm(u, out);
          out.y += (0.052 + 0.021 * (1 - tuck)) * smoothstep(0.46, 0.94, u) * swatWrist;
          out.addScaledVector(this.tmpArmOff, reachPad * smoothstep(0.74, 1, u) * swatWrist);
        }, (u) => {
          const width = longhair.shorthair
            ? mix(0.17, 0.145, smoothstep(0.12, 0.70, u)) * mix(1, 0.95, tuck)
            : mix(0.169, 0.108, smoothstep(0.14, 0.65, u)) * mix(1.0, 0.69, tuck);
          const tipWidth = longhair.shorthair ? mix(0.15, 0.14, tuck) : mix(0.116, 0.095, tuck);
          const pad = mix(width, tipWidth, smoothstep(0.60, 0.79, u));
          const padStart = mix(0.76, 0.83, tuck);
          const roundEnd = Math.max(0, (u - padStart) / (1 - padStart));
          const shoulderRound = longhair.shorthair ? smoothstep(0, 0.12, u) : 1;
          return pad * Math.sqrt(Math.max(0.0001, 1 - roundEnd * roundEnd)) * shoulderRound;
        });
        if (longhair.shorthair) foreleg.mesh.geometry.computeVertexNormals();
        if (longhair.shorthair && tuck > 0.999 && !this.asleep
          && !foreleg.mesh.geometry.hasAttribute('referencePosition')) {
          const rest = foreleg.mesh.geometry.attributes.position.clone();
          this.catRoot.updateMatrixWorld(true);
          const inverseRoot = this.catRoot.matrixWorld.clone().invert();
          const point = new THREE.Vector3();
          for (let i = 0; i < rest.count; i++) {
            point.fromBufferAttribute(rest, i).applyMatrix4(inverseRoot);
            rest.setXYZ(i, point.x, point.y, point.z);
          }
          foreleg.mesh.geometry.setAttribute('referencePosition', rest);
          foreleg.mesh.geometry.setAttribute('referenceWeight',
            new THREE.Float32BufferAttribute(new Float32Array(rest.count).fill(1), 1));
        }
        const footIndex = arm.s < 0 ? 0 : 1;
        const toeCap = longhair.toeCaps[footIndex];
        const carriedFoot = this.carriedFrontFeet[footIndex];
        carriedFoot.visible = !toeCap && pickup.relax > 0.025;
        if (toeCap) {
          toeCap.visible = !(swatPose?.side === arm.s && swatPose.lift > 0.12);
          toeCap.position.copy(arm.hand);
          toeCap.position.y += mix(0.155, 0.16, tuck);
          toeCap.position.z += 0.018;
          const legDirection = this.tmpV3.subVectors(arm.hand, arm.c2).normalize();
          toeCap.position.lerp(this.tmpV2.copy(arm.hand).addScaledVector(legDirection, 0.036), pickup.relax);
          toeCap.scale.set(mix(0.14, 0.110, pickup.relax), mix(mix(0.085, 0.115, tuck), 0.087, pickup.relax), mix(0.15, 0.16, pickup.relax));
          orientPickupFoot(toeCap, legDirection, pickup.relax);
          if (tuck > 0.999 && !this.asleep && !toeCap.geometry.hasAttribute('referencePosition')) {
            toeCap.updateMatrixWorld(true);
            const rest = toeCap.geometry.attributes.position.clone();
            const toRoot = this.catRoot.matrixWorld.clone().invert().multiply(toeCap.matrixWorld);
            const point = new THREE.Vector3();
            for (let i = 0; i < rest.count; i++) {
              point.fromBufferAttribute(rest, i).applyMatrix4(toRoot);
              rest.setXYZ(i, point.x, point.y, point.z);
            }
            toeCap.geometry.setAttribute('referencePosition', rest);
            toeCap.geometry.setAttribute('referenceWeight',
              new THREE.Float32BufferAttribute(new Float32Array(rest.count).fill(1), 1));
          }
        } else if (carriedFoot.visible) {
          carriedFoot.material = longhair.limbMaterial;
          this.catRoot.worldToLocal(carriedFoot.position.copy(arm.hand));
          const lowerLeg = this.tmpV3.copy(carriedFoot.position)
            .sub(this.catRoot.worldToLocal(this.tmpV2.copy(arm.c2))).normalize();
          carriedFoot.position.addScaledVector(lowerLeg, 0.018 * pickup.relax);
          carriedFoot.scale.set(0.103, 0.082, mix(0.080, 0.149, pickup.relax));
          orientPickupFoot(carriedFoot, lowerLeg, pickup.relax);
        }
        continue;
      }

      arm.limb.update(
        traceArm,
        // Cute chubby plush kitten arms (matches approved 2D arm optimization — shorter & fuller!)
        (u) => mix(0.118, 0.082, smoothstep(0.0, 0.88, u)) * mix(1.0, 0.76, tuck * (1 - u * 0.4)),
      );

      // Soft sculpted plush paw resting cleanly right behind top edge of keyboard when calm
      const pawScale = mix(1.0, 0.94, tuck);
      arm.paw.position.set(arm.hand.x, arm.hand.y - 0.010, arm.hand.z + 0.014);
      arm.paw.scale.set(0.126 * pawScale, 0.080 * pawScale, 0.118 * pawScale);
      arm.paw.rotation.y = Math.atan2(arm.hand.x - arm.c2.x, Math.max(0.1, arm.hand.z - arm.c2.z)) * 0.42;
    }

    const swatPaw = longhair?.swatPaw;
    if (swatPaw) swatPaw.root.visible = Boolean(swatPose && swatPose.lift > 0.12 && !this.privacyMode);
    if (swatPaw?.root.visible && swatPose) {
      swatPaw.root.position.copy(swatPose.side < 0 ? this.paws.L.pos : this.paws.R.pos);
      // Show the underside on the windup; curl the toes into rounded knuckles
      // and tip the fist forward at contact. The central pad stays visible.
      swatPaw.root.quaternion.copy(this.camera.quaternion);
      swatPaw.root.rotateZ(swatPose.side * (-0.20 + Math.abs(swatPose.x) * 0.15));
      swatPaw.root.rotateY(swatPose.side * -0.28);
      swatPaw.root.rotateX(-0.18 * swatPose.grip);
      const size = swatPose.weight * (1 + swatPose.reach * 0.08);
      swatPaw.root.scale.set(swatPose.side * size, size, size);
      swatPaw.pose(swatPose.grip, swatPose.claws);
    }
    if (this.headPatSwat.takeImpact(t * 1000) && swatPose) {
      let contact = swatPose.side < 0 ? this.paws.L.pos : this.paws.R.pos;
      if (swatPaw) {
        contact = swatPaw.contactPoint(this.tmpFxPos);
      }
      this.clawScratches.strike(contact, this.camera, t, swatPose.side);
    }
    this.clawScratches.update(t, this.camera);
    this.updateDizzyStars(dizzyAge, dizzy);

    // 10) Floating Key Bubbles, Anger Mark 💢 & Sleep Zzz FX
    this.updateKeyPopups(dt);

    if (cross > 0.25) {
      this.angerSprite.visible = true;
      const pulse = 1 + 0.10 * Math.sin(t * 14) + (t - this.lastSlam < 0.22 ? 0.16 : 0);
      this.headMount.updateMatrixWorld(false);
      this.tmpFxPos.set(-0.52, 0.44, 0.18).applyMatrix4(this.headMount.matrixWorld);
      this.angerSprite.position.copy(this.tmpFxPos);
      this.angerSprite.scale.setScalar(0.30 * pulse * smoothstep(0.25, 0.65, cross));
    } else {
      this.angerSprite.visible = false;
    }

    if (this.sleepAmt > 0.65 && t >= this.nextZ) {
      this.nextZ = t + 1.35;
      this.headMount.updateMatrixWorld(false);
      const zPos = this.tmpFxPos.set(0.46, 0.42, 0.16).applyMatrix4(this.headMount.matrixWorld);
      this.spawnFx('z', zPos, new THREE.Vector3(0.08, 0.36, 0), 0.22, 2.3);
    }

    for (let i = this.fxList.length - 1; i >= 0; i--) {
      const fx = this.fxList[i];
      const u = (t - fx.t0) / fx.dur;
      if (u >= 1) {
        this.scene.remove(fx.sprite);
        fx.sprite.material.dispose();
        this.fxList.splice(i, 1);
        continue;
      }
      fx.sprite.position.addScaledVector(fx.vel, dt);
      if (fx.kind === 'z') {
        fx.sprite.position.x = fx.baseX + Math.sin(u * Math.PI * 2.2) * 0.08 + u * 0.14;
        const sc = fx.size * (0.65 + 0.65 * u);
        fx.sprite.scale.set(sc, sc, 1);
        fx.sprite.material.opacity = smoothstep(0, 0.18, u) * (1 - smoothstep(0.62, 1, u));
      } else if (fx.kind === 'bang') {
        const sc = fx.size * (0.55 + 0.65 * smoothstep(0, 0.4, u));
        fx.sprite.scale.set(sc, sc, 1);
        fx.sprite.material.opacity = 1 - smoothstep(0.35, 1, u);
      } else {
        fx.vel.multiplyScalar(1 - approach(3.2, dt));
        const sc = fx.size * (0.8 + 0.9 * u);
        fx.sprite.scale.set(sc, sc, 1);
        fx.sprite.material.opacity = (1 - u) * 0.85;
      }
    }

    if (this.edgePeek && hachiware && !this.privacyMode) {
      this.fitEdgePeekCamera(hachiware);
    }
  }

  private fitEdgePeekCamera(hachiware: HachiwareModel3D): void {
    const headwear = hachiware.projectOutfitBounds(this.camera);
    if (!headwear) return;
    const width = Math.max(1, this.canvas.clientWidth);
    const height = Math.max(1, this.canvas.clientHeight);
    const padX = 2 * Math.min(10, width * 0.04) / width;
    const padY = 2 * Math.min(10, height * 0.04) / height;
    this.camera.updateMatrixWorld();
    const head = hachiware.projectHead(this.camera);
    const fit = fitBoundsToViewport([
      Math.min(head[0], headwear[0]), Math.min(head[1], headwear[1]),
      Math.max(head[2], headwear[2]), Math.max(head[3], headwear[3]),
    ], padX, padY);
    if (!fit || (fit.zoom === 1 && fit.x === 0 && fit.y === 0)) return;
    const matrix = this.camera.projectionMatrix;
    matrix.elements[0] *= fit.zoom;
    matrix.elements[5] *= fit.zoom;
    matrix.elements[8] -= fit.x;
    matrix.elements[9] -= fit.y;
    this.camera.projectionMatrixInverse.copy(matrix).invert();
  }
}
