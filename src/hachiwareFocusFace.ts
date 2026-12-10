import { CanvasTexture, SRGBColorSpace } from 'three';

export const HACHIWARE_FOCUS_EXPRESSIONS = { none: 0, tongueOut: 1, lickRight: 2 } as const;
export type HachiwareFocusExpression = typeof HACHIWARE_FOCUS_EXPRESSIONS[keyof typeof HACHIWARE_FOCUS_EXPRESSIONS];

type Contour = ReadonlyArray<readonly [number, number]>;

interface FocusFace {
  alignment: readonly [midX: number, midY: number, eyeSpacing: number, eyeAngle: number];
  cheeks: ReadonlyArray<readonly [x: number, y: number, rx: number, ry: number, angle: number]>;
  cheekMarks: ReadonlyArray<Contour>;
  faceMarks: ReadonlyArray<Contour>;
  mouth: Contour;
  tongue: Contour;
  eyes: ReadonlyArray<{ outline: Contour; catchlight: Contour; crescent: Contour }>;
}

// Measured in the two supplied frames. The eye line registers each contour to
// the coat's rest coordinates so it follows the head through a pose. The mouth
// contours include the measured correction for the seated mesh projection.
const frames: readonly FocusFace[] = [
  {
    // IMG_1726
    alignment: [461.77, 600.88, 279.84, -11.04],
    cheeks: [[213.4, 730.6, 60.9, 93.7, 74.8], [755.5, 616.0, 60.6, 94.1, 75.4]],
    cheekMarks: [
      [[167, 713], [159, 717], [153, 732], [150, 758], [155, 767], [159, 767], [165, 757]],
      [[213, 702], [204, 709], [199, 731], [199, 748], [206, 756], [212, 753], [216, 706]],
      [[260, 693], [252, 704], [248, 739], [257, 748], [263, 744], [267, 719], [266, 698]],
      [[709, 605], [702, 613], [696, 639], [697, 650], [702, 655], [709, 649], [714, 608]],
      [[755, 595], [747, 606], [745, 640], [750, 646], [760, 641], [761, 604]],
      [
        [808, 584], [801, 591], [796, 614], [796, 630], [801, 636], [808, 635],
        [811, 628], [813, 591],
      ],
    ],
    // Keep the traced brows below the desktop fringe.
    faceMarks: [
      [
        [288, 537], [290, 538], [301, 529], [306, 529], [319, 541], [333, 544],
        [339, 539], [341, 531], [324, 535], [304, 522], [292, 528],
      ],
      [[367, 529], [360, 542], [360, 546], [363, 547], [367, 543]],
      [
        [561, 488], [557, 484], [548, 483], [527, 499], [511, 496], [515, 505],
        [526, 508], [535, 504], [552, 489], [559, 491],
      ],
      [[425, 580], [426, 585], [439, 598], [440, 595], [434, 584]],
      [[469, 574], [464, 577], [462, 585], [466, 596], [470, 591]],
    ],
    mouth: [
      [425.8, 694.5], [422.8, 704.0], [427.9, 717.7], [438.1, 725.0], [450.4, 728.2], [464.7, 753.4],
      [477.0, 766.1], [504.6, 773.4], [516.9, 771.3], [529.2, 761.9], [532.2, 746.1], [523.0, 719.8],
      [537.3, 707.1], [539.4, 694.5], [534.3, 687.2], [528.1, 687.2], [516.9, 702.9], [500.5, 705.0],
      [487.2, 694.5], [478.0, 676.6], [471.9, 676.6], [468.8, 680.8], [469.8, 701.9], [463.7, 710.3],
      [457.5, 712.4], [442.2, 711.4], [430.9, 693.5],
    ],
    tongue: [
      [469.1, 729.1], [481.2, 722.0], [491.4, 734.3], [497.0, 736.1], [495.1, 725.5], [505.4, 724.7],
      [512.8, 734.3], [515.6, 750.2], [506.3, 757.2], [487.7, 755.5], [476.6, 747.5], [470.1, 736.1],
    ],
    eyes: [
      {
        outline: [
          [339, 576], [305, 578], [292, 585], [276, 605], [272, 616], [273, 643],
          [282, 662], [299, 675], [317, 679], [343, 676], [365, 665], [375, 651],
          [374, 609], [359, 587],
        ],
        catchlight: [
          [309, 595], [327, 592], [340, 597], [349, 611], [346, 625], [341, 630],
          [326, 635], [305, 632], [297, 622], [297, 611],
        ],
        crescent: [
          [361, 640], [354, 653], [335, 661], [316, 661], [302, 651], [303, 647],
          [317, 650], [337, 649], [356, 638],
        ],
      },
      {
        outline: [
          [567, 530], [553, 543], [545, 563], [546, 591], [553, 606], [570, 620],
          [598, 626], [621, 623], [639, 613], [649, 599], [654, 578], [652, 557],
          [639, 536], [626, 527], [605, 522], [585, 523],
        ],
        catchlight: [
          [570, 550], [584, 538], [610, 540], [622, 555], [621, 569], [615, 576],
          [604, 581], [578, 580], [567, 567], [566, 560],
        ],
        crescent: [
          [631, 587], [627, 599], [613, 609], [585, 609], [575, 601], [577, 598],
          [607, 598], [616, 595], [627, 585],
        ],
      },
    ],
  },
  {
    // IMG_1727
    alignment: [564.91, 785.45, 373.4, 0.39],
    cheeks: [[233.0, 888.6, 66.0, 100.9, 91.6], [955.4, 881.0, 72.3, 118.4, 88.5]],
    cheekMarks: [
      [[181, 860], [168, 871], [160, 886], [156, 905], [161, 911], [166, 908], [182, 872]],
      [[226, 858], [214, 867], [200, 894], [195, 911], [200, 922], [207, 920], [227, 868]],
      [[264, 863], [254, 871], [245, 892], [241, 920], [247, 925], [257, 911]],
      [[304, 873], [296, 878], [289, 896], [286, 919], [292, 925], [300, 917], [306, 882]],
      [[891, 852], [882, 858], [870, 880], [866, 896], [870, 908], [878, 903], [893, 864]],
      [[941, 847], [931, 854], [919, 883], [915, 909], [920, 914], [927, 912], [933, 896]],
      [[985, 850], [977, 855], [964, 890], [962, 909], [968, 916], [978, 910], [987, 862]],
      [[1032, 865], [1023, 873], [1016, 899], [1017, 910], [1021, 913], [1029, 906], [1034, 875]],
    ],
    // Keep the traced brows below the desktop fringe.
    faceMarks: [
      [[379, 655], [380, 664], [392, 675], [408, 680], [415, 678], [386, 656]],
      [[708, 660], [701, 659], [671, 683], [679, 685], [691, 680], [704, 670]],
      [
        [521, 685], [517, 690], [514, 711], [518, 722], [525, 726], [529, 724],
        [529, 719], [525, 710],
      ],
      [[558, 690], [554, 695], [553, 708], [556, 717], [561, 719], [563, 716], [562, 702]],
      [
        [486, 809], [487, 812], [504, 819], [512, 828], [516, 828], [514, 820],
        [504, 809], [497, 806], [490, 806],
      ],
      [[639, 806], [629, 807], [615, 818], [612, 824], [614, 835], [623, 822], [640, 808]],
      [
        [556, 978], [558, 982], [593, 988], [614, 1000], [619, 996], [613, 985],
        [589, 972], [573, 971],
      ],
    ],
    mouth: [
      [693.5, 910.1], [684.3, 887.1], [668.1, 876.7], [638.7, 877.7], [619.4, 887.1], [606.2, 901.7],
      [596.0, 929.9], [581.8, 919.5], [576.7, 899.6], [569.6, 892.3], [563.5, 892.3], [558.5, 896.5],
      [558.5, 917.4], [546.3, 927.9], [515.8, 925.8], [503.7, 915.3], [492.5, 898.6], [488.4, 899.6],
      [484.4, 907.0], [490.5, 929.9], [501.6, 941.4], [511.8, 946.7], [542.2, 950.9], [557.5, 947.7],
      [570.7, 940.4], [584.9, 949.8], [624.4, 960.3], [650.8, 958.2], [669.1, 948.8], [689.4, 925.8],
    ],
    tongue: [
      [672.5, 901.4], [673.5, 915.9], [661.5, 930.3], [646.6, 936.1], [644.6, 934.2], [650.6, 914.9],
      [649.6, 909.1], [645.6, 908.2], [641.6, 919.7], [627.7, 934.2], [609.8, 936.1], [606.8, 933.2],
      [607.8, 917.8], [624.7, 898.6], [640.6, 892.8], [658.5, 891.8], [666.5, 894.7],
    ],
    eyes: [
      {
        outline: [
          [322, 746], [313, 765], [312, 789], [323, 820], [307, 833], [309, 838],
          [331, 835], [356, 842], [391, 842], [447, 836], [435, 825], [447, 797],
          [442, 765], [417, 731], [387, 719], [358, 720], [341, 727],
        ],
        catchlight: [
          [347, 758], [364, 743], [388, 742], [399, 747], [410, 757], [414, 769],
          [413, 777], [409, 784], [397, 793], [364, 794], [355, 790], [346, 779],
        ],
        crescent: [
          [339, 802], [342, 801], [356, 810], [371, 813], [390, 813], [414, 805],
          [417, 808], [403, 824], [371, 827], [351, 822], [343, 814],
        ],
      },
      {
        outline: [
          [690, 748], [680, 782], [684, 807], [700, 829], [692, 841], [765, 848],
          [823, 839], [814, 831], [822, 807], [821, 776], [811, 755], [792, 735],
          [765, 722], [737, 720], [715, 726],
        ],
        catchlight: [
          [721, 754], [730, 746], [755, 743], [764, 746], [780, 761], [785, 782],
          [776, 793], [768, 797], [748, 799], [736, 796], [726, 789], [719, 777],
          [718, 760],
        ],
        crescent: [
          [793, 805], [792, 813], [784, 822], [756, 831], [733, 827], [717, 812],
          [718, 808], [736, 813], [757, 815],
        ],
      },
    ],
  },
];

const tileWidth = 512;
const tileHeight = 256;
const eyeCenterY = 110;
const eyeSpacing = 160;
const eyeHeight = 1.427;

let focusFaceTexture: CanvasTexture | undefined;

function fillContour(context: CanvasRenderingContext2D, points: Contour): void {
  context.beginPath();
  context.moveTo(...points[0]);
  const count = points.length;
  const tension = 0.13;
  for (let i = 0; i < count; i++) {
    const [previousX, previousY] = points[(i + count - 1) % count];
    const [x, y] = points[i];
    const [nextX, nextY] = points[(i + 1) % count];
    const [afterX, afterY] = points[(i + 2) % count];
    context.bezierCurveTo(
      x + (nextX - previousX) * tension, y + (nextY - previousY) * tension,
      nextX - (afterX - x) * tension, nextY - (afterY - y) * tension, nextX, nextY,
    );
  }
  context.closePath();
  context.fill();
}

function paintBlush(
  context: CanvasRenderingContext2D,
  [x, y, rx, ry, angle]: FocusFace['cheeks'][number],
): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle * Math.PI / 180);
  context.scale(rx, ry);
  const tint = context.createRadialGradient(0, 0, 0, 0, 0, 1);
  tint.addColorStop(0, '#efb1bf');
  tint.addColorStop(.77, '#f3bcc8');
  tint.addColorStop(.92, '#f5c5cf');
  tint.addColorStop(1, 'rgba(245, 197, 207, 0)');
  context.fillStyle = tint;
  context.beginPath();
  context.arc(0, 0, 1, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

export function getHachiwareFocusFaceTexture(): CanvasTexture {
  if (focusFaceTexture) return focusFaceTexture;

  const canvas = document.createElement('canvas');
  const resolution = 2;
  canvas.width = tileWidth * frames.length * resolution;
  canvas.height = tileHeight * 2 * resolution;
  const context = canvas.getContext('2d')!;
  context.scale(resolution, resolution);

  // Face ink in the top row, movable and blinkable eyes in the bottom row.
  for (const [column, frame] of frames.entries()) {
    const [midX, midY, spacing, angle] = frame.alignment;
    const scale = eyeSpacing / spacing;
    context.save();
    context.translate((column + .5) * tileWidth, eyeCenterY);
    context.scale(scale, scale);
    context.rotate(-angle * Math.PI / 180);
    context.translate(-midX, -midY);
    for (const cheek of frame.cheeks) paintBlush(context, cheek);
    context.fillStyle = '#493237';
    for (const marks of frame.cheekMarks) fillContour(context, marks);
    context.fillStyle = '#665f65';
    for (const marks of frame.faceMarks) fillContour(context, marks);
    context.fillStyle = '#51424a';
    fillContour(context, frame.mouth);
    context.fillStyle = '#e4bccc';
    fillContour(context, frame.tongue);
    const transform = context.getTransform();
    transform.f += tileHeight * resolution;
    context.setTransform(transform);
    for (const eye of frame.eyes) {
      context.fillStyle = '#463b42';
      fillContour(context, eye.outline);
      context.fillStyle = '#f5eff4';
      fillContour(context, eye.catchlight);
      context.fillStyle = '#e5dce3';
      fillContour(context, eye.crescent);
    }
    context.restore();
  }

  focusFaceTexture = new CanvasTexture(canvas);
  focusFaceTexture.colorSpace = SRGBColorSpace;
  return focusFaceTexture;
}

export const hachiwareFocusFaceShader = `
  vec4 sampleFocusFace(vec2 uv, float row) {
    const vec2 edge = 0.5 / vec2(${tileWidth.toFixed(1)}, ${tileHeight.toFixed(1)});
    vec2 tile = vec2(float(uFocusTongue - 1), row);
    return texture2D(uFocusFace, (clamp(uv, edge, 1.0 - edge) + tile) * 0.5);
  }

  vec3 paintFocusFace(vec3 base, vec2 p) {
    const float eyeY = ${eyeHeight};
    const float eyeRow = 1.0 - ${eyeCenterY.toFixed(1)} / ${tileHeight.toFixed(1)};
    // Keep the proportions at the pupil spacing of the seated desktop pose.
    vec2 unitsToTile = ${eyeSpacing.toFixed(1)} /
      (vec2(${tileWidth.toFixed(1)}, ${tileHeight.toFixed(1)}) * 0.552 * vec2(1.024, 1.050));
    vec2 uv = vec2(0.5, eyeRow) + (p - vec2(0.0, eyeY)) * unitsToTile;
    vec4 face = sampleFocusFace(uv, 1.0);
    vec3 color = mix(base, face.rgb, face.a);
    vec2 gaze = uFace.yz * vec2(0.020, 0.012);
    vec2 eyeUV = uv - gaze * unitsToTile;
    eyeUV.y = eyeRow + (eyeUV.y - eyeRow) / max(0.18, uFace.x);
    vec4 eyes = sampleFocusFace(eyeUV, 0.0);
    vec2 lid = p - gaze - vec2(sign(p.x) * 0.276, eyeY);
    float lidInk = lowerArc(lid, vec2(0.082, 0.026), 0.013);
    vec3 closed = mix(color, uEye, lidInk);
    vec3 open = mix(color, eyes.rgb, eyes.a);
    return mix(closed, open, smoothstep(0.12, 0.43, uFace.x));
  }
`;
