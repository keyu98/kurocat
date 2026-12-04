import { ease, unit, type FishKind } from './fishing';
import type { MarineKind } from './fishingMarine3d';

export type Point2 = readonly [number, number];
type Point3 = readonly [number, number, number];

// Fish face +X. Each outline is relative to its pivot and also guides the fin rays.
export const finShapes = {
  fork: [[0, 0], [-.52, .29], [-.47, .11], [-.32, .008], [-.49, -.19], [-.55, -.28], [-.08, -.05]],
  crescent: [[0, 0], [-.27, .15], [-.68, .33], [-.46, .05], [-.42, -.03], [-.64, -.30], [-.25, -.13]],
  paddle: [[0, 0], [-.27, .22], [-.47, .21], [-.53, .12], [-.55, -.06], [-.46, -.20], [-.30, -.23], [-.08, -.06]],
  butterfly: [[0, 0], [-.23, .28], [-.62, .39], [-.78, .23], [-.74, .02], [-.59, -.11], [-.72, -.31], [-.58, -.42], [-.36, -.34], [-.09, -.08]],
  fan: [[0, 0], [-.27, .34], [-.61, .49], [-.79, .37], [-.89, .14], [-.90, -.12], [-.80, -.34], [-.55, -.42], [-.23, -.31]],
  taper: [[0, 0], [-.21, .13], [-.47, .07], [-.60, -.025], [-.40, -.11], [-.15, -.09]],
  dorsal: [[0, 0], [-.12, .27], [-.28, .23], [-.49, .04], [-.52, 0]],
  spines: [[0, 0], [-.09, .31], [-.19, .25], [-.27, .28], [-.35, .20], [-.43, .21], [-.55, .10], [-.61, .02], [-.60, -.04]],
  sail: [[0, 0], [-.16, .31], [-.37, .38], [-.59, .35], [-.82, .17], [-.94, -.045], [-.41, -.07]],
  ridge: [[0, 0], [-.18, .09], [-.39, .12], [-.67, .13], [-.95, .14], [-1.23, .10], [-1.62, -.03], [-.68, -.07]],
  anal: [[0, 0], [-.16, -.12], [-.33, -.03], [-.37, .012]],
  skirt: [[0, 0], [-.19, -.16], [-.43, -.25], [-.72, -.32], [-1.03, -.35], [-.96, -.13], [-.81, .02], [-.44, .07]],
  lowerRidge: [[0, 0], [-.26, -.10], [-.54, -.12], [-.94, -.09], [-1.37, -.01], [-.78, .06], [-.31, .07]],
  pectoral: [[0, 0], [-.14, -.17], [-.32, -.14], [-.35, -.071], [-.16, .015]],
  roundPectoral: [[0, 0], [-.06, -.18], [-.20, -.25], [-.32, -.20], [-.38, -.095], [-.26, .012], [-.11, .039]],
  pointedPectoral: [[0, 0], [-.10, -.12], [-.42, -.26], [-.31, -.10], [-.17, .025]],
  notchedTail: [[0, 0], [-.28, .23], [-.50, .26], [-.58, .14], [-.45, .03], [-.57, -.13], [-.49, -.24], [-.28, -.21]],
  steepSpines: [[0, 0], [-.06, .30], [-.17, .24], [-.23, .35], [-.35, .26], [-.40, .31], [-.56, .18], [-.63, .20], [-.77, .05]],
  triggerSpine: [[0, 0], [-.05, .44], [-.13, .37], [-.19, .09], [-.36, .12], [-.46, 0]],
  lionSpines: [[0, 0], [-.10, .48], [-.16, .10], [-.28, .53], [-.31, .15], [-.45, .50], [-.49, .13],
    [-.61, .40], [-.64, .09], [-.76, .26], [-.81, .02], [-.93, .18], [-.97, 0]],
  wing: [[0, 0], [-.05, -.17], [-.11, -.32], [-.23, -.41], [-.36, -.42], [-.49, -.36], [-.57, -.25], [-.64, -.10], [-.51, .04]],
  swept: [[0, 0], [-.10, .30], [-.30, .60], [-.34, .58], [-.40, .34], [-.64, .045], [-.67, -.06]],
  sweptAnal: [[0, 0], [-.12, -.31], [-.29, -.58], [-.35, -.55], [-.41, -.31], [-.63, -.04], [-.67, .06]],
  clavus: [[0, .22], [-.18, .29], [-.35, .28], [-.44, .20], [-.47, .09], [-.45, .02], [-.47, -.08], [-.42, -.21],
    [-.30, -.29], [-.14, -.28], [0, -.20], [.1, 0]],
} as const satisfies Record<string, readonly Point2[]>;

export interface FinProfile {
  shape: keyof typeof finShapes;
  at: Point2;
  scale?: Point2;
}

export interface Filament {
  start: Point3;
  control: Point3;
  end: Point3;
  radius: number;
  tip?: { radius: number; color: string };
}

type Marking = { color: string; opacity: (t: number, up: number, side: number) => number };

export interface FishProfile {
  body: readonly [number, number, number, number, number, number];
  width: number;
  height: number;
  length: number;
  belly: string;
  flank: string;
  back: string;
  fin: string;
  ray: string;
  eye: string;
  centerline?: (t: number) => number;
  tail?: { shape: keyof typeof finShapes; scale?: Point2; spread?: number };
  dorsals?: readonly FinProfile[];
  anal?: FinProfile;
  pectoral?: { shape: keyof typeof finShapes; scale: Point2 };
  eyes?: { at: Point3; scale: number };
  markings?: readonly Marking[];
  filaments?: readonly Filament[];
}

function patch(t: number, up: number, x: number, y: number, width: number, height: number): number {
  const distance = ((t - x) / width) ** 2 + ((up - y) / height) ** 2;
  return 1 - ease((distance - .55) / .45);
}

function line(up: number, center: number, width: number): number {
  return Math.max(0, 1 - Math.abs(up - center) / width);
}

function spots(t: number, up: number, columns: number, rows: number, radius: number): number {
  const row = up * rows;
  const column = t * columns + Math.round(row) * .5;
  const distance = Math.hypot(row - Math.round(row), column - Math.round(column));
  return 1 - ease((distance - radius) / .20);
}

function clownBands(t: number, up: number): number {
  return Math.min(Math.abs(t - .21), Math.abs(t - .48 - .095 * up ** 2), Math.abs(t - .79 - .045 * up));
}

export const fishProfiles: Record<Exclude<FishKind, MarineKind>, FishProfile> = {
  crucian: {
    body: [.24, .42, .91, .95, .65, .35], width: .24, height: .48, length: 1,
    belly: '#f2e6ca', flank: '#c9caa3', back: '#56776b', fin: '#ab8267', ray: '#f5c694', eye: '#ceb57a',
  },
  topmouth: {
    body: [.15, .32, .64, .77, .69, .29], width: .17, height: .34, length: 1.04,
    belly: '#fff3d0', flank: '#e9bb66', back: '#88603a', fin: '#c48156', ray: '#ffe1a4', eye: '#ffd797',
    markings: [{ color: '#815c41', opacity: (t, up) => line(up, .12, .125) * Math.sin(t * Math.PI) * .63 }],
  },
  blueLoach: {
    body: [.31, .48, .57, .63, .64, .44], width: .19, height: .34, length: 1.13,
    belly: '#c8eee0', flank: '#70d3df', back: '#286888', fin: '#4d9eb5', ray: '#a2f4e7', eye: '#bae7bf',
    tail: { shape: 'fork', scale: [.81, .8] },
    markings: [{ color: '#285581', opacity: (t, up) =>
      t > .12 && t < .86 ? Math.max(0, Math.cos(t * 50 + 6 * up ** 2)) ** 2 * .84 * (up + 1) / 2 : 0 }],
    filaments: [{ start: [.68, -.12, .055], control: [.87, -.26, .22], end: [1.03, -.20, .28], radius: .014 }],
  },
  goldenWhiteCloud: {
    body: [.23, .36, .68, .77, .61, .25], width: .17, height: .30, length: 1.02,
    belly: '#f6e5ad', flank: '#a8a456', back: '#3c603d', fin: '#c14941', ray: '#ffd69b', eye: '#f5cd78',
    tail: { shape: 'crescent', scale: [.80, .78] },
    dorsals: [{ shape: 'dorsal', at: [-.12, .48], scale: [.67, .54] }],
    anal: { shape: 'anal', at: [-.30, -.48], scale: [.85, .92] },
    markings: [
      { color: '#303e36', opacity: (t, up) => line(up, -.05, .31) * Math.sin(Math.PI * t) * .94 },
      { color: '#fff19b', opacity: (t, up) => line(up, .07, .13) * Math.sin(Math.PI * t) * 1.25 },
      { color: '#2d3132', opacity: (t, up) => patch(t, up, .13, -.03, .075, .59) },
    ],
  },
  rosyBitterling: {
    body: [.21, .51, 1, .89, .54, .22], width: .18, height: .50, length: .92,
    belly: '#f6d5d2', flank: '#cfa2bc', back: '#5d5986', fin: '#ad6281', ray: '#f4a5b6', eye: '#f5cb98',
    tail: { shape: 'fork', scale: [.80, .77] },
    dorsals: [{ shape: 'sail', at: [.17, .69], scale: [.58, .73] }],
    anal: { shape: 'skirt', at: [.13, -.76], scale: [.55, .49] },
    markings: [
      { color: '#d34d81', opacity: (t, up) => patch(t, up, .57, -.47, .34, .53) * .92 },
      { color: '#4869a1', opacity: (t, up) => patch(t, up, .25, .10, .23, .25) * .92 },
    ],
  },
  silverHalfbeak: {
    body: [.31, .50, .67, .68, .58, .33], width: .13, height: .23, length: 1.25,
    belly: '#e8f1e3', flank: '#a7cbd0', back: '#497783', fin: '#5d9a98', ray: '#d9eee0', eye: '#eddda8',
    tail: { shape: 'crescent', scale: [.74, .60] },
    dorsals: [{ shape: 'dorsal', at: [-.38, .40], scale: [.71, .42] }],
    anal: { shape: 'anal', at: [-.36, -.65], scale: [.90, .65] },
    eyes: { at: [.66, .13, .60], scale: .80 },
    markings: [{ color: '#d3e4ee', opacity: (t, up) => line(up, .05, .26) * Math.sin(Math.PI * t) }],
    filaments: [{ start: [.91, -.075, 0], control: [1.14, -.063, 0], end: [1.38, -.063, 0], radius: .024 }],
  },
  tigerBarb: {
    body: [.29, .49, .94, 1, .66, .30], width: .23, height: .50, length: .90,
    belly: '#fbe094', flank: '#e7a344', back: '#ba643b', fin: '#c84c36', ray: '#ffa24c', eye: '#ffd177',
    tail: { shape: 'fork', scale: [.81, .90] },
    dorsals: [{ shape: 'spines', at: [.21, .73], scale: [.90, .87] }],
    markings: [{ color: '#2d3235', opacity: (t, up) => {
      const band = (t + .042 * up ** 2 - .035 * up - .105) / .25;
      return (1 - ease((Math.abs(band - Math.round(band)) - .09) / .10)) * (.86 + up * .13);
    } }],
  },
  calicoKoi: {
    body: [.36, .49, .77, .94, .79, .46], width: .28, height: .41, length: 1.14,
    belly: '#fff1da', flank: '#fff5df', back: '#e4d9cf', fin: '#dfb59c', ray: '#ffebd3', eye: '#d7a073',
    tail: { shape: 'fork', scale: [1.05, .97] },
    dorsals: [{ shape: 'sail', at: [.27, .58], scale: [.94, .64] }],
    pectoral: { shape: 'roundPectoral', scale: [1, .94] },
    markings: [
      { color: '#d44b2d', opacity: (t, up, side) => Math.max(
        patch(t, up, .83 + side * .025, .61, .14, .78),
        patch(t, up, .48 + side * .055, .23, .14, .95),
        patch(t, up, .21 - side * .055, .69, .10, .69),
      ) },
      { color: '#293849', opacity: (t, up, side) => Math.max(
        patch(t, up, .66 - side * .05, .58, .11, .60),
        patch(t, up, .39 + side * .09, -.14, .09, .46),
        patch(t, up, .16 + side * .04, .51, .082, .54),
      ) },
    ],
    filaments: [
      { start: [.85, -.105, .065], control: [.95, -.16, .13], end: [.87, -.19, .19], radius: .015 },
      { start: [.77, -.12, .11], control: [.88, -.17, .18], end: [.76, -.24, .25], radius: .014 },
    ],
  },
  jadeGoby: {
    body: [.29, .42, .57, .69, .92, .68], width: .31, height: .32, length: 1,
    belly: '#e1df9b', flank: '#79bd83', back: '#386651', fin: '#32896e', ray: '#a9e5a3', eye: '#efd57d',
    tail: { shape: 'paddle', scale: [.84, .83] },
    dorsals: [
      { shape: 'spines', at: [.42, .56], scale: [.55, .90] },
      { shape: 'dorsal', at: [-.03, .37], scale: [.75, .78] },
    ],
    pectoral: { shape: 'roundPectoral', scale: [1.2, 1.08] },
    eyes: { at: [.61, .47, .62], scale: 1.04 },
    markings: [{ color: '#2b685a', opacity: (t, up) => {
      const diamond = Math.abs(Math.sin((t + .037 * up) * Math.PI * 6));
      return Math.max(0, 1 - diamond - Math.abs(up - .10) * 1.15) * .98;
    } }],
  },
  pearlGourami: {
    body: [.22, .47, .86, .93, .62, .39], width: .19, height: .44, length: 1.02,
    belly: '#e9c5ad', flank: '#a492a0', back: '#585e7f', fin: '#8e778a', ray: '#f2d7bf', eye: '#ffdcad',
    tail: { shape: 'paddle', scale: [.92, .91] },
    dorsals: [{ shape: 'sail', at: [.03, .65], scale: [.72, .53] }],
    anal: { shape: 'skirt', at: [.24, -.69], scale: [.87, .70] },
    markings: [
      { color: '#bd6d61', opacity: (t, up) => patch(t, up, .72, -.58, .28, .56) * .92 },
      { color: '#3a455d', opacity: (t, up) => line(up, .04, .16) * Math.sin(Math.PI * t) * .94 },
      { color: '#f9eccf', opacity: (t, up) => {
        const row = up * 3.5;
        const column = t * 12 + Math.round(row) * .5;
        const distance = Math.hypot(row - Math.round(row), column - Math.round(column));
        return (1 - ease((distance - .11) / .25)) * Math.sin(Math.PI * t);
      } },
    ],
    filaments: [{ start: [.34, -.25, .060], control: [.19, -.57, .18], end: [-.29, -.65, .22], radius: .014 }],
  },
  cloudedCatfish: {
    body: [.24, .38, .52, .73, 1, .65], width: .34, height: .30, length: 1.14,
    belly: '#dbe4dc', flank: '#768a9e', back: '#35475d', fin: '#64768d', ray: '#edefdb', eye: '#b8d8cf',
    tail: { shape: 'fork', scale: [.90, .84] },
    dorsals: [{ shape: 'dorsal', at: [.32, .74], scale: [.65, .53] }],
    anal: { shape: 'skirt', at: [.23, -.63], scale: [.94, .57] },
    pectoral: { shape: 'pointedPectoral', scale: [1.15, .93] },
    eyes: { at: [.63, .28, .73], scale: .72 },
    markings: [{ color: '#485f75', opacity: (t, up) =>
      patch(t, up, .53, .46, .39, .71) * (.47 + Math.cos(t * 42 + up * 7) * .25) }],
    filaments: [
      { start: [.86, -.082, .085], control: [1.11, -.17, .25], end: [1.20, -.42, .48], radius: .020 },
      { start: [.76, -.16, .10], control: [.93, -.34, .19], end: [.72, -.50, .42], radius: .016 },
      { start: [.74, -.15, .14], control: [.82, -.42, .24], end: [.43, -.45, .36], radius: .014 },
    ],
  },
  telescopeGoldfish: {
    body: [.28, .58, .99, 1, .86, .44], width: .35, height: .51, length: .85,
    belly: '#ae694f', flank: '#524251', back: '#302937', fin: '#594259', ray: '#bd8a79', eye: '#e2a269',
    tail: { shape: 'butterfly', scale: [.91, .91], spread: .54 },
    dorsals: [{ shape: 'sail', at: [.24, .75], scale: [.68, .67] }],
    pectoral: { shape: 'roundPectoral', scale: [.91, 1.02] },
    eyes: { at: [.55, .30, .93], scale: 1.62 },
    markings: [{ color: '#ba7752', opacity: (t, up) => patch(t, up, .62, -.39, .24, .46) * .82 }],
  },
  emeraldBetta: {
    body: [.25, .49, .79, .88, .61, .34], width: .19, height: .30, length: .92,
    belly: '#799689', flank: '#369d93', back: '#20415e', fin: '#348584', ray: '#a3e3bd', eye: '#f0c681',
    tail: { shape: 'fan' },
    dorsals: [{ shape: 'sail', at: [.01, .55], scale: [.83, .74] }],
    anal: { shape: 'skirt', at: [.32, -.64], scale: [.97, 1.04] },
    pectoral: { shape: 'pointedPectoral', scale: [.78, 1.14] },
    markings: [{ color: '#81dbbe', opacity: (t, up) => {
      const shimmer = Math.cos(t * 87 + Math.cos(up * 20) * 1.2);
      return patch(t, up, .54, .11, .42, .87) * Math.max(0, shimmer) * .78;
    } }],
  },
  checkerPuffer: {
    body: [.26, .42, .97, 1.02, .86, .63], width: .38, height: .46, length: .82,
    belly: '#fff0cb', flank: '#c2bd6e', back: '#778b4d', fin: '#9d9f62', ray: '#e5da9d', eye: '#e8bf69',
    tail: { shape: 'paddle', scale: [.67, .66] },
    dorsals: [{ shape: 'dorsal', at: [-.26, .48], scale: [.56, .55] }],
    anal: { shape: 'anal', at: [-.21, -.59], scale: [.71, .64] },
    pectoral: { shape: 'roundPectoral', scale: [.69, .59] },
    eyes: { at: [.51, .47, .76], scale: 1.25 },
    markings: [{ color: '#365442', opacity: (t, up) => {
      const row = up * 3;
      const column = t * 8 + Math.round(row) * .5;
      const distance = Math.hypot(row - Math.round(row), column - Math.round(column));
      return (1 - ease((distance - .21) / .20)) * ease((up + .26) / .40) * .94;
    } }],
  },
  flowerEel: {
    body: [.13, .34, .72, .85, .83, .55], width: .15, height: .24, length: 1.48,
    belly: '#e6c58a', flank: '#9c8058', back: '#503f36', fin: '#8a6848', ray: '#c3a074', eye: '#f5c877',
    tail: { shape: 'taper', scale: [.76, .72] },
    dorsals: [{ shape: 'ridge', at: [.33, .49], scale: [.98, 1] }],
    anal: { shape: 'lowerRidge', at: [.06, -.49], scale: [.94, 1] },
    pectoral: { shape: 'roundPectoral', scale: [.61, .63] },
    eyes: { at: [.66, .26, .71], scale: .76 },
    markings: [{ color: '#e4b766', opacity: (t, up) => {
      const row = up * 2.7 + Math.sin(37 * t) * .28;
      const column = t * 13 + Math.round(row) * .48;
      const distance = Math.hypot(row - Math.round(row), column - Math.round(column));
      return (1 - ease((distance - .15) / .30)) * unit((up + .70) * 1.6) * .82;
    } }],
  },
  speckledSeaBass: {
    body: [.18, .39, .68, .88, .84, .47], width: .23, height: .35, length: 1.19,
    belly: '#e7edce', flank: '#8aa9aa', back: '#365457', fin: '#48736b', ray: '#a1beab', eye: '#e1c275',
    tail: { shape: 'notchedTail', scale: [.98, .92] },
    dorsals: [
      { shape: 'steepSpines', at: [.40, .62], scale: [.65, .83] },
      { shape: 'dorsal', at: [-.12, .51], scale: [.86, .59] },
    ],
    pectoral: { shape: 'pointedPectoral', scale: [1.10, .91] },
    markings: [
      { color: '#d2e2c5', opacity: (t, up) => line(up, -.13 + .14 * t, .19) * Math.sin(t * Math.PI) * .76 },
      { color: '#27444b', opacity: (t, up, side) => spots(t + side * .016, up + .13 * Math.sin(t * 16), 10, 3, .14) *
        ease((up + .14) / .46) * ease((t - .07) / .17) * ease((.9 - t) / .11) },
    ],
  },
  redSeaBream: {
    body: [.20, .46, .82, 1, .87, .42], width: .22, height: .47, length: 1.08,
    belly: '#ffddd3', flank: '#ec877a', back: '#a1394b', fin: '#b64b5a', ray: '#ffc7a2', eye: '#e9ae75',
    tail: { shape: 'fork', scale: [1.08, 1.25] },
    dorsals: [{ shape: 'steepSpines', at: [.43, .59], scale: [1.31, 1.16] }],
    anal: { shape: 'anal', at: [-.08, -.76], scale: [1.06, 1.32] },
    pectoral: { shape: 'pointedPectoral', scale: [1.30, 1.33] },
    markings: [{ color: '#8cd5fa', opacity: (t, up) =>
      spots(t, up + .05, 12, 4.2, .12) * patch(t, up, .49, .35, .40, .65) * .96 }],
  },
  clownfish: {
    body: [.22, .48, .85, .99, .76, .47], width: .23, height: .39, length: .87,
    belly: '#ffb260', flank: '#f76a22', back: '#b8432a', fin: '#883e31', ray: '#ffa662', eye: '#ffcc88',
    tail: { shape: 'paddle', scale: [.76, .95] },
    dorsals: [
      { shape: 'dorsal', at: [.30, .67], scale: [.97, .74] },
      { shape: 'dorsal', at: [-.24, .55], scale: [.58, .53] },
    ],
    pectoral: { shape: 'roundPectoral', scale: [.97, .96] },
    markings: [
      { color: '#3e292e', opacity: (t, up) => 1 - ease((clownBands(t, up) - .044) / .025) },
      { color: '#fff3d9', opacity: (t, up) => 1 - ease((clownBands(t, up) - .033) / .011) },
    ],
  },
  reefTriggerfish: {
    body: [.17, .59, .98, .92, .49, .28], width: .205, height: .45, length: .99,
    belly: '#fff0cf', flank: '#dbb875', back: '#639f8c', fin: '#4f8b86', ray: '#e0dab0', eye: '#f7d18c',
    tail: { shape: 'notchedTail', scale: [.80, .82] },
    dorsals: [
      { shape: 'triggerSpine', at: [.23, .73], scale: [.78, 1.06] },
      { shape: 'sail', at: [-.15, .74], scale: [.66, .74] },
    ],
    anal: { shape: 'skirt', at: [-.14, -.80], scale: [.56, .64] },
    eyes: { at: [.39, .38, .72], scale: .92 },
    markings: [
      { color: '#293d55', opacity: (t, up) =>
        patch(t, up, .25 + .20 * up, -.10, .18, .88) },
      { color: '#70c8d4', opacity: (t, up) => line(t, .41 + .17 * up, .047) * ease((.90 - Math.abs(up)) / .16) },
      { color: '#e58144', opacity: (t, up) => patch(t, up, .91, -.07, .12, .42) },
    ],
  },
  lionfish: {
    body: [.21, .33, .67, .88, .99, .52], width: .25, height: .32, length: .93,
    belly: '#ffe0bf', flank: '#ecb88d', back: '#ba664c', fin: '#a54647', ray: '#ffd3aa', eye: '#e8bc74',
    tail: { shape: 'paddle', scale: [.87, .87] },
    dorsals: [{ shape: 'lionSpines', at: [.50, .59], scale: [1.15, 1.02] }],
    pectoral: { shape: 'wing', scale: [1.63, 1.27] },
    eyes: { at: [.60, .41, .75], scale: 1.17 },
    markings: [{ color: '#883d3c', opacity: (t, up) => {
      const band = Math.sin((t + .04 * up ** 2 - .06 * up) * Math.PI * 13);
      return ease((band - .02) / .61) * .96;
    } }],
  },
  oceanSunfish: {
    body: [.56, .82, 1, 1, .82, .50], width: .26, height: .47, length: .60,
    belly: '#c8e1df', flank: '#91aebf', back: '#596982', fin: '#687b98', ray: '#bed2df', eye: '#cedcaa',
    tail: { shape: 'clavus', scale: [.67, 1.08] },
    dorsals: [{ shape: 'swept', at: [.07, .75], scale: [.76, .84] }],
    anal: { shape: 'sweptAnal', at: [.02, -.82], scale: [.73, .78] },
    pectoral: { shape: 'roundPectoral', scale: [.53, .69] },
    eyes: { at: [.46, .32, .64], scale: .94 },
    markings: [{ color: '#dee9e0', opacity: (t, up, side) =>
      spots(t + side * .023, up + .12 * Math.cos(t * 22), 9, 4, .17) * patch(t, up, .42, .15, .52, .86) * .48 }],
  },
  blueMarlin: {
    body: [.12, .35, .69, 1, .81, .27], width: .22, height: .29, length: 1.28,
    belly: '#cceeff', flank: '#578fbc', back: '#193761', fin: '#2f4676', ray: '#91c6ea', eye: '#c7edf4',
    tail: { shape: 'crescent', scale: [1.14, 1.60] },
    dorsals: [
      { shape: 'swept', at: [.39, .65], scale: [1.08, .76] },
      { shape: 'dorsal', at: [-.43, .29], scale: [.38, .34] },
    ],
    anal: { shape: 'anal', at: [-.31, -.48], scale: [.72, 1.14] },
    pectoral: { shape: 'pointedPectoral', scale: [1.37, .88] },
    eyes: { at: [.64, .37, .66], scale: .87 },
    markings: [{ color: '#67dcfa', opacity: (t, up) =>
      ease((Math.cos((t + up * .031) * 63) - .48) / .46) * patch(t, up, .53, .31, .44, .66) * .89 }],
    filaments: [{ start: [.94, -.021, 0], control: [1.20, .012, 0], end: [1.55, .045, 0], radius: .033 }],
  },
  lanternAnglerfish: {
    body: [.16, .38, .64, .95, 1.05, .99], width: .34, height: .44, length: .84,
    belly: '#a98d9f', flank: '#625774', back: '#382c52', fin: '#704c69', ray: '#d694c2', eye: '#ffcf9b',
    centerline: (t) => -.05 - .12 * t ** 4,
    tail: { shape: 'paddle', scale: [.55, .91] },
    dorsals: [{ shape: 'spines', at: [-.02, .45], scale: [.56, .58] }],
    pectoral: { shape: 'roundPectoral', scale: [.84, .94] },
    eyes: { at: [.46, .36, .83], scale: 1.16 },
    markings: [
      { color: '#dbb0c7', opacity: (t, up) => spots(t, up, 8, 3.3, .12) * patch(t, up, .49, .09, .36, .71) * .71 },
      { color: '#271e34', opacity: (t, up) => line(up, -.49 + (t - .76) * 2.8, .19) * ease((t - .66) / .12) },
    ],
    filaments: [{ start: [.31, .24, 0], control: [.52, 1.04, 0], end: [.83, .45, 0], radius: .025,
      tip: { radius: .078, color: '#d4ff9c' } }],
  },
};
