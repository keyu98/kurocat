import { hachiwareFocusFaceShader } from './hachiwareFocusFace';

export const HACHIWARE_EXPRESSIONS = {
  neutral: 0,
  smile: 1,
  surprise: 2,
  tearful: 3,
  angry: 4,
  sleepy: 5,
  focused: 6,
  privacy: 7,
  idleSmile: 8,
  halloween: 9,
  custom: 10,
} as const;

export type HachiwareExpression = keyof typeof HACHIWARE_EXPRESSIONS;

const expression = HACHIWARE_EXPRESSIONS;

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

  ${hachiwareFocusFaceShader}

  // GLTFLoader uses a top-left origin. Each half is a 512 x 256 design
  // space, with the pupil centres at (164,96) and (348,96).
  vec4 outfitLayer(vec2 point, float row) {
    vec2 uv = (point + vec2(0.0, row * 256.0)) / 512.0;
    if (any(lessThan(point, vec2(1.0))) || any(greaterThan(point, vec2(511.0, 255.0)))) return vec4(0.0);
    return texture2D(uOutfitFace, uv);
  }

  vec3 paintOutfitFace(vec3 base, vec2 p) {
    vec2 scale = vec2(1.0, -1.0) / 0.003;
    vec2 center = vec2(256.0, 96.0);
    vec2 offset = p - vec2(0.0, 1.443);
    vec4 fixedInk = outfitLayer(center + offset * scale, 0.0);
    vec3 color = mix(base, fixedInk.rgb, fixedInk.a);
    vec2 eye = offset - uOutfitOffset.zw / scale - uFace.yz * vec2(0.020, 0.012);
    vec4 eyes = outfitLayer(center + eye * scale / vec2(1.0, max(0.18, uFace.x)), 1.0);
    float lid = lowerArc(vec2(abs(eye.x) - 0.276, eye.y), vec2(0.082, 0.026), 0.013);
    return mix(mix(color, uEye, lid), mix(color, eyes.rgb, eyes.a), smoothstep(0.12, 0.43, uFace.x));
  }

  vec3 paintHachiwareFace(vec3 base, vec2 p, float deskExpression) {
    if (uExpression == ${expression.custom}) return paintOutfitFace(base, p);
    if (uFocusTongue != 0) return paintFocusFace(base, p);
    // At x == 0 the eye must still have a side, or it is drawn on the centerline.
    float side = p.x < 0.0 ? -1.0 : 1.0;
    vec2 mirrored = vec2(abs(p.x), p.y);
    bool idleSmile = uExpression == ${expression.idleSmile};
    vec2 gazeOffset = idleSmile ? vec2(uFace.y * 0.040, uFace.z * 0.026) : vec2(uFace.y * 0.020, uFace.z * 0.012);
    vec2 eye = p - vec2(side * 0.276, 1.443) - gazeOffset - uOutfitOffset.zw * vec2(0.003, -0.003);
    vec2 brow = mirrored - vec2(0.228, 1.600);
    vec2 lip = p - vec2(0.0, 1.264);
    vec2 eyeSize = vec2(0.103, 0.094);
    float browInk = line(brow, vec2(-0.013, 0.003), vec2(0.013, -0.003), 0.010);
    float mouthInk = max(omega(lip, 0.063, 0.046),
      line(vec2(mirrored.x, lip.y + 0.106), vec2(0.0), vec2(0.028, 0.011), 0.009));
    float mouthPink = 0.0;
    float tearInk = 0.0;
    float tearWater = 0.0;

    bool halloween = uExpression == ${expression.halloween};
    if (halloween) {
      // Keep the two tired creases attached to each eye as the gaze moves.
      eye.x -= side * 0.006;
      eyeSize = vec2(0.114, 0.111);
      vec2 lid = eye + vec2(0.0, 0.114);
      lid.y -= 1.65 * lid.x * lid.x;
      tearInk = max(line(lid, vec2(-0.062, -0.017), vec2(0.062, -0.017), 0.010),
        line(lid, vec2(-0.039, -0.048), vec2(0.039, -0.048), 0.009));
      browInk = oval(mirrored - vec2(0.248, 1.622), vec2(0.024, 0.014));
      mouthInk = max(omega(lip, 0.050, 0.034),
        line(lip, vec2(0.0, 0.031), vec2(0.0, -0.006), 0.014));
      vec2 chin = lip + vec2(0.0, 0.111);
      chin.y -= 5.5 * chin.x * chin.x;
      mouthInk = max(mouthInk, line(chin, vec2(-0.025, 0.0), vec2(0.025, 0.0), 0.011));
    } else if (uExpression == ${expression.neutral} || idleSmile) {
      vec2 bean = mirrored - vec2(0.238 - side * 0.009, idleSmile ? 1.613 : 1.626);
      bean.y += bean.x * 0.19;
      browInk = oval(bean, vec2(0.0205 - side * 0.0025, 0.012));
      if (idleSmile) {
        eye -= vec2(side * 0.006, 0.037);
        eyeSize = vec2(0.108, 0.081);
        vec2 smileLip = lip - vec2(0.0, 0.047);
        vec2 chin = smileLip + vec2(0.0, 0.112);
        chin.y -= 5.2 * chin.x * chin.x;
        mouthInk = max(omega(smileLip, 0.071, 0.043),
          line(chin, vec2(-0.043, 0.0), vec2(0.043, 0.0), 0.009));
      }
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
    }

    vec2 pupil = eyeSize * vec2(1.0, max(0.18, uFace.x));
    vec2 glint = eye / pupil;
    float eyeInk = oval(eye, pupil);
    float eyeWhite = max(oval(glint - vec2(-side * 0.14, 0.34), vec2(0.43, 0.28)),
      oval(glint - vec2(-side * 0.04, -0.37), vec2(0.30, 0.095)));
    if (halloween) {
      eyeWhite = max(oval(glint - vec2(0.0, 0.235), vec2(0.54, 0.435)),
        oval(glint - vec2(0.0, -0.48 + 0.37 * glint.x * glint.x), vec2(0.39, 0.113)));
    } else if (idleSmile) {
      // The raised lower lids leave a dark outline and a thin crescent reflection.
      float lowerLid = -0.76 - 0.13 * glint.x * glint.x;
      eyeInk *= fill(lowerLid - glint.y);
      vec2 eyeCorner = vec2(abs(eye.x), glint.y * eyeSize.y);
      eyeInk = max(eyeInk, line(eyeCorner, vec2(0.081, -0.046), vec2(0.097, -0.056), 0.010));
      float glintCurve = 0.65 * glint.x * glint.x;
      eyeWhite = max(oval(glint - vec2(-side * 0.09, 0.33), vec2(0.43, 0.29)),
        oval(glint - vec2(0.0, -0.43 + glintCurve), vec2(0.43, 0.082)));
    } else if (uExpression == ${expression.surprise}) {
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
    if (halloween) {
      // Narrow sauce trail and a separate drop just below the left lip.
      float trail = line(lip, vec2(-0.079, -0.030), vec2(-0.086, -0.199), 0.014);
      float drop = oval(lip + vec2(0.086, 0.260), vec2(0.022, 0.024));
      color = mix(color, vec3(0.445, 0.049, 0.041), max(trail, drop));
    }
    color = mix(color, uMouth, mouthInk);
    color = mix(color, uBlush, mouthPink * mouthInk);
    color = mix(color, uInk, tearInk);
    color = mix(color, uWhite, tearWater);
    return color;
  }
`;
