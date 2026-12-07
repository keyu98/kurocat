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

// Ink and flat fills in the coat's rest coordinates. The face deforms with the
// same skin weights as the mesh, including when seen obliquely or at the bezel.
export const hachiwareFaceShader = `
  float omega(vec2 p, float width, float depth) {
    return lowerArc(vec2(abs(p.x) - width, p.y), vec2(width - 0.002, depth), 0.014);
  }

  vec3 paintHachiwareFace(vec3 base, vec2 p) {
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

    if (uExpression == ${expression.smile}) {
      browInk = line(brow, vec2(-0.016, -0.004), vec2(0.014, 0.003), 0.010);
      mouthInk = max(omega(lip - vec2(0.0, 0.014), 0.053, 0.044),
        oval(lip + vec2(0.0, 0.034), vec2(0.061, 0.079)));
      mouthPink = oval(lip + vec2(0.0, 0.052), vec2(0.029, 0.040));
      mouthInk = max(mouthInk, line(vec2(mirrored.x, lip.y + 0.142), vec2(0.0), vec2(0.021, 0.007), 0.009));
    } else if (uExpression == ${expression.surprise}) {
      eyeSize = vec2(0.073, 0.088);
      browInk = line(brow - vec2(0.022, 0.015), vec2(-0.016, 0.006), vec2(0.017, -0.004), 0.011);
      mouthInk = max(omega(lip + vec2(0.0, 0.011), 0.041, 0.029),
        oval(lip + vec2(0.0, 0.046), vec2(0.051, 0.060)));
      mouthPink = oval(lip + vec2(0.0, 0.061), vec2(0.022, 0.024));
      mouthInk = max(mouthInk, line(lip, vec2(-0.016, -0.132), vec2(0.016, -0.132), 0.008));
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
      eye.y += 0.028;
      eyeSize = vec2(0.078, 0.084);
      browInk = line(brow + vec2(0.0, 0.019), vec2(-0.018, 0.0), vec2(0.014, 0.011), 0.010);
      mouthInk = omega(lip + vec2(0.0, 0.013), 0.047, 0.033);
    }

    vec2 pupil = eyeSize * vec2(1.0, max(0.18, uFace.x));
    vec2 glint = eye / pupil;
    float eyeInk = oval(eye, pupil);
    float eyeWhite = max(oval(glint - vec2(-side * 0.14, 0.34), vec2(0.43, 0.28)),
      oval(glint - vec2(-side * 0.04, -0.37), vec2(0.30, 0.095)));
    if (uExpression == ${expression.tearful}) {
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
