import { CanvasTexture } from 'three';

export const HACHIWARE_EXPRESSIONS = {
  neutral: 0,
  smile: 1,
  surprise: 2,
  tearful: 3,
  angry: 4,
  sleepy: 5,
  focused: 6,
  privacy: 7,
} as const;

export type HachiwareExpression = keyof typeof HACHIWARE_EXPRESSIONS;

const expression = HACHIWARE_EXPRESSIONS;

const focusMouthWidth = 64;
const focusMouthHeight = 56;
let focusMouthTexture: CanvasTexture | undefined;

export function getHachiwareFocusMouthTexture(): CanvasTexture {
  if (focusMouthTexture) return focusMouthTexture;

  const canvas = document.createElement('canvas');
  const resolution = 4;
  canvas.width = focusMouthWidth * resolution;
  canvas.height = focusMouthHeight * resolution;
  const context = canvas.getContext('2d')!;
  context.scale(resolution, resolution);

  // Trace the mouth on Hachiware at the computer, in pixels of the original panel.
  // Alpha carries the full silhouette; white marks the area to tint pink.
  context.fillStyle = '#000';
  context.fill(new Path2D(`
    M 53.3 16
    C 55.4 15.5 55.6 18.5 55 22 C 54.5 26 50.5 29 46.5 31
    C 47.2 35.5 46.7 40 45.2 43.5 C 43.2 48.8 37.8 51 31 51
    C 23.1 51.4 17 48.2 14.1 42 C 12 38 12.2 34.6 15.3 28.8
    C 10.7 27.4 6.5 24.2 6.7 20.7 C 6.5 17.7 7.6 15.5 10 16
    C 13.9 15.6 13.1 20.7 16.2 22.4 C 19.1 24 23.8 25.2 27.5 22
    C 29.6 20.2 29.8 16.6 30.8 14.7 C 31.2 13.5 29.1 12.4 29.3 11.1
    C 29.1 9.6 32.8 8.5 35.8 9.2 C 39.9 9.5 39.2 12.7 37 14.7
    C 37.9 17.5 35.6 19.6 37.6 22.2 C 40.3 25.9 45.2 26.5 48.4 23
    C 50.5 20.3 50.3 17.9 53.3 16 Z
  `));
  context.fillStyle = '#fff';
  context.fill(new Path2D(`
    M 21.6 31.3
    C 24.4 30.4 25.8 27.8 28.8 28.3 C 30.1 30.7 29.2 34.5 30.6 37
    C 31.2 38.3 33.6 38.4 34.4 36.9 C 35.5 34.8 35.3 31 36.5 29.9
    C 38.6 30.3 41.3 31.8 41.5 33.7 C 42.2 38.4 39 43.5 35.7 45
    C 31.6 46.9 25.2 45.5 22 42.3 C 19.1 39.1 19 34.7 21.6 31.3 Z
  `));

  focusMouthTexture = new CanvasTexture(canvas);
  return focusMouthTexture;
}

// Ink and flat fills in the coat's rest coordinates. The face deforms with the
// same skin weights as the mesh, including when seen obliquely or at the bezel.
export const hachiwareFaceShader = `
  float omega(vec2 p, float width, float depth) {
    return lowerArc(vec2(abs(p.x) - width, p.y), vec2(width - 0.002, depth), 0.014);
  }

  float roundedMouth(vec2 p, vec2 halfSize, float radius) {
    vec2 edge = abs(p) - halfSize + radius;
    return fill(length(max(edge, 0.0)) + min(max(edge.x, edge.y), 0.0) - radius);
  }

  vec3 paintHachiwareFace(vec3 base, vec2 p, float deskExpression) {
    float side = sign(p.x);
    vec2 mirrored = vec2(abs(p.x), p.y);
    vec2 eye = p - vec2(side * 0.276 + uFace.y * 0.020, 1.443 + uFace.z * 0.012);
    vec2 brow = mirrored - vec2(0.228, 1.600);
    vec2 lip = p - vec2(0.0, 1.264);
    vec2 eyeSize = vec2(0.103, 0.094);
    float browInk = line(brow, vec2(-0.013, 0.003), vec2(0.013, -0.003), 0.010);
    float mouthInk = max(omega(lip, 0.063, 0.046),
      line(vec2(mirrored.x, lip.y + 0.106), vec2(0.0), vec2(0.028, 0.011), 0.009));
    float mouthPink = 0.0;
    float tearInk = 0.0;
    float tearWater = 0.0;

    if (uExpression == ${expression.neutral}) {
      vec2 bean = mirrored - vec2(0.238 - side * 0.009, 1.626);
      bean.y += bean.x * 0.19;
      browInk = oval(bean, vec2(0.0205 - side * 0.0025, 0.012));
    } else if (uExpression == ${expression.smile}) {
      browInk = line(brow, vec2(-0.016, -0.004), vec2(0.014, 0.003), 0.010);
      mouthInk = max(omega(lip - vec2(0.0, 0.014), 0.053, 0.044),
        oval(lip + vec2(0.0, 0.034), vec2(0.061, 0.079)));
      mouthPink = oval(lip + vec2(0.0, 0.052), vec2(0.029, 0.040));
      mouthInk = max(mouthInk, line(vec2(mirrored.x, lip.y + 0.142), vec2(0.0), vec2(0.021, 0.007), 0.009));
    } else if (uExpression == ${expression.surprise}) {
      eye.y += 0.019;
      eyeSize = vec2(0.105, 0.107);
      browInk = line(brow - vec2(0.022, 0.015), vec2(-0.016, 0.006), vec2(0.017, -0.004), 0.011);
      vec2 openMouth = lip + vec2(0.0, 0.014);
      mouthInk = max(omega(openMouth, 0.052, 0.034),
        roundedMouth(openMouth + vec2(0.0, 0.054), vec2(0.057, 0.050), 0.028));
      float tongueLine = line(openMouth, vec2(-0.005, 0.038), vec2(0.010, -0.067), 0.014);
      mouthInk = max(mouthInk, tongueLine);
      mouthPink = roundedMouth(openMouth + vec2(0.0, 0.063), vec2(0.034, 0.023), 0.012) * (1.0 - tongueLine);
      mouthInk = max(mouthInk, line(openMouth, vec2(-0.016, -0.138), vec2(0.016, -0.138), 0.008));
    } else if (uExpression == ${expression.tearful}) {
      eyeSize = vec2(0.104, 0.096);
      mouthInk = max(omega(lip, 0.044, 0.026), oval(lip + vec2(0.0, 0.084), vec2(0.013, 0.010)));
      vec2 drop = vec2(side * eye.x - 0.010, eye.y + 0.109);
      tearInk = lowerArc(drop, vec2(0.038, 0.041), 0.012);
      tearWater = oval(drop + vec2(0.0, 0.014), vec2(0.025, 0.023));
    } else if (uExpression == ${expression.angry}) {
      eyeSize = vec2(0.098, 0.085);
      browInk = max(line(brow, vec2(-0.047, 0.006), vec2(-0.011, -0.014), 0.014),
        max(line(brow, vec2(-0.011, -0.014), vec2(0.028, 0.027), 0.014),
          line(brow, vec2(0.028, 0.027), vec2(0.069, 0.027), 0.014)));
      vec2 crease = mirrored - vec2(0.041, 1.592);
      browInk = max(browInk, line(crease, vec2(0.0, -0.012), vec2(0.0, 0.010), 0.009));
      mouthInk = max(omega(lip, 0.043, 0.028), oval(vec2(mirrored.x, lip.y) - vec2(0.023, -0.072), vec2(0.009)));
    } else if (uExpression == ${expression.sleepy}) {
      browInk = line(brow, vec2(-0.010, 0.0), vec2(0.011, -0.003), 0.009);
      mouthInk = omega(lip + vec2(0.0, 0.014), 0.032, 0.018);
    } else if (uExpression == ${expression.focused}) {
      eye.y += 0.016;
      eyeSize = mix(vec2(0.108, 0.100), vec2(0.107, 0.106), deskExpression);
      browInk = oval(brow - vec2(0.013, 0.007), vec2(0.015, 0.011));
      vec2 closedMouth = lip + vec2(0.0, 0.015);
      mouthInk = max(omega(closedMouth, 0.046, 0.037),
        line(closedMouth, vec2(-0.006, 0.027), vec2(0.0, -0.013), 0.012));
      mouthInk = max(mouthInk, oval(closedMouth + vec2(0.0, 0.080), vec2(0.014, 0.010)));
      if (uShowFocusTongue) {
        // Align by pupil spacing, allowing for the seated coat's projected scale.
        vec2 pixelsPerUnit = (111.3 / 0.552) / vec2(1.024, 1.050);
        vec2 panel = vec2(p.x, 1.427 - p.y) * pixelsPerUnit + vec2(31.8, -24.2);
        vec2 uv = vec2(panel.x / ${focusMouthWidth.toFixed(1)}, 1.0 - panel.y / ${focusMouthHeight.toFixed(1)});
        vec4 mouth = texture2D(uFocusMouth, uv);
        mouthInk = mouth.a;
        mouthPink = mouth.r;
      }
    }

    vec2 pupil = eyeSize * vec2(1.0, max(0.18, uFace.x));
    vec2 glint = eye / pupil;
    float eyeInk = oval(eye, pupil);
    float eyeWhite = max(oval(glint - vec2(-side * 0.14, 0.34), vec2(0.43, 0.28)),
      oval(glint - vec2(-side * 0.04, -0.37), vec2(0.30, 0.095)));
    if (uExpression == ${expression.surprise}) {
      float topGlint = oval(glint - vec2(-side * 0.08, 0.32), vec2(0.39, 0.31));
      float bottomGlint = oval(glint - vec2(0.0, -0.37), vec2(0.48, 0.32));
      eyeWhite = max(topGlint, bottomGlint * fill(glint.y + 0.34 - 0.19 * glint.x * glint.x));
    } else if (uExpression == ${expression.focused}) {
      vec2 upperLight = mix(vec2(0.0, 0.33), vec2(-0.14, 0.28), deskExpression);
      vec2 upperSize = mix(vec2(0.44, 0.20), vec2(0.49, 0.38), deskExpression);
      vec2 lowerSize = mix(vec2(0.37, 0.15), vec2(0.42, 0.12), deskExpression);
      eyeWhite = max(oval(glint - upperLight, upperSize),
        oval(glint - vec2(0.0, -0.31), lowerSize));
    } else if (uExpression == ${expression.tearful}) {
      eyeWhite = max(oval(glint - vec2(0.04, 0.23), vec2(0.54, 0.40)),
        oval(glint - vec2(-side * 0.15, -0.41), vec2(0.31, 0.11)));
    }
    if (uExpression == ${expression.smile}) {
      eyeInk = lowerArc(vec2(eye.x, -eye.y + 0.006), vec2(0.077, 0.036), 0.014);
      eyeWhite = 0.0;
    } else if (uExpression == ${expression.sleepy}) {
      eyeInk = line(eye, vec2(-0.076, -0.020), vec2(0.072, -0.027), 0.012);
      eyeWhite = 0.0;
    } else {
      float open = smoothstep(0.12, 0.43, uFace.x);
      eyeInk = mix(lowerArc(eye, vec2(0.082, 0.026), 0.013), eyeInk, open);
      eyeWhite *= eyeInk * smoothstep(0.24, 0.72, uFace.x);
    }

    vec3 color = mix(base, uEye, eyeInk);
    color = mix(color, uWhite, eyeWhite);
    color = mix(color, uInk, browInk);
    color = mix(color, uMouth, mouthInk);
    color = mix(color, uBlush, mouthPink * mouthInk);
    color = mix(color, uInk, tearInk);
    color = mix(color, uWhite, tearWater);
    return color;
  }
`;
