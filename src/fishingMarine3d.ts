import * as THREE from 'three';
import { mergeFishingGeometry } from './fishingRender3d';

export type MarineKind = 'reefOctopus' | 'redKingCrab';
type Pose = (beat: number, energy: number) => void;

const vector = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function material(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: .64 });
}

function taperedTube(curve: THREE.Curve<THREE.Vector3>, radius: number, lengthSteps: number, sides: number,
  endScale = .12): THREE.BufferGeometry {
  const tube = new THREE.TubeGeometry(curve, lengthSteps, radius, sides);
  const positions = tube.attributes.position;
  for (let ring = 0; ring <= lengthSteps; ring += 1) {
    const t = ring / lengthSteps;
    const center = curve.getPointAt(t);
    const scale = THREE.MathUtils.lerp(1, endScale, t);
    for (let side = 0; side <= sides; side += 1) {
      const index = ring * (sides + 1) + side;
      positions.setXYZ(index, center.x + (positions.getX(index) - center.x) * scale,
        center.y + (positions.getY(index) - center.y) * scale,
        center.z + (positions.getZ(index) - center.z) * scale);
    }
  }
  tube.computeVertexNormals();
  return tube;
}

function reefOctopus(root: THREE.Group, school: boolean): Pose {
  const body = new THREE.Group();
  body.rotation.y = .32;
  root.add(body);
  const ball = new THREE.SphereGeometry(1, school ? 8 : 16, school ? 6 : 10);
  const skin = material('#e27655');
  const underside = material('#eeae86');
  const arms = material('#c9504f');
  const eye = material('#ffcc82');
  const pupil = new THREE.MeshBasicMaterial({ color: '#38232c' });
  const ellipsoid = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    ball.clone().scale(w, h, d).translate(x, y, z);

  body.add(new THREE.Mesh(mergeFishingGeometry([
    ellipsoid(-.10, .24, -.075, .45, .40, .36),
    ellipsoid(.04, .04, .07, .37, .28, .33),
  ]), skin));
  body.add(new THREE.Mesh(mergeFishingGeometry([-1, 1].map((side) =>
    ellipsoid(side * .192 + .03, .145, .337, .103, .087, .067))), eye));
  body.add(new THREE.Mesh(mergeFishingGeometry([-1, 1].map((side) =>
    ellipsoid(side * .192 + .045, .145, .397, .057, .026, .017))), pupil));

  if (!school) {
    body.add(new THREE.Mesh(mergeFishingGeometry([
      ellipsoid(-.27, .38, .221, .045, .027, .017),
      ellipsoid(-.16, .46, .212, .034, .021, .012),
      ellipsoid(-.12, .35, .276, .048, .032, .012),
      ellipsoid(-.03, .42, .244, .026, .017, .015),
    ]), underside));
  }

  const tentacles: THREE.Group[] = [];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i + .18) * (Math.PI / 4);
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    const spread = .80 + .14 * Math.cos(i * 2.3);
    const arm = new THREE.Group();
    arm.position.set(x * .20, -.11, z * .16);
    const curve = new THREE.CatmullRomCurve3([
      vector(0, 0, 0), vector(x * .19, -.27, z * .18),
      vector(x * spread * .53, -.50, z * .36),
      vector(x * spread, -.44 + .12 * z, z * .48),
      vector(x * spread * .88 - z * .09, -.26 + .12 * z, z * .48 + x * .09),
    ]);
    arm.add(new THREE.Mesh(taperedTube(curve, .096, school ? 6 : 16, school ? 4 : 8), i % 2 ? skin : arms));
    if (!school) {
      const suckers = Array.from({ length: 5 }, (_, index) => {
        const t = .26 + index * .122;
        const center = curve.getPointAt(t);
        const radius = .045 * (1 - t * .79);
        return ellipsoid(center.x, center.y - radius * 1.25, center.z + radius * .76,
          radius, radius * .58, radius * .92);
      });
      arm.add(new THREE.Mesh(mergeFishingGeometry(suckers), underside));
    }
    body.add(arm);
    tentacles.push(arm);
  }
  ball.dispose();
  return (beat, energy) => {
    for (const [i, arm] of tentacles.entries()) {
      const wave = Math.sin(beat * .63 + i * .72) * (.12 + energy * .13);
      arm.rotation.set(wave, 0, Math.cos(i * Math.PI / 4) * wave);
    }
  };
}

function redKingCrab(root: THREE.Group, school: boolean): Pose {
  const body = new THREE.Group();
  body.rotation.y = .26;
  root.add(body);
  const shell = material('#c64d37');
  const claws = material('#e77451');
  const joints = material('#8d3940');
  const spikes = material('#ee9b61');
  const pupil = new THREE.MeshBasicMaterial({ color: '#311f29' });
  const ball = new THREE.SphereGeometry(1, school ? 8 : 14, school ? 6 : 9);
  const ellipsoid = (x: number, y: number, z: number, w: number, h: number, d: number) =>
    ball.clone().scale(w, h, d).translate(x, y, z);
  body.add(new THREE.Mesh(ellipsoid(0, .04, 0, .55, .27, .41), shell));
  body.add(new THREE.Mesh(ellipsoid(0, -.08, .025, .42, .155, .33), joints));
  const crown = [[0, .272, .04], [-.22, .241, .076], [.22, .241, .076], [0, .24, -.20],
    [-.35, .184, -.15], [.35, .184, -.15], [-.45, .142, .063], [.45, .142, .063]];
  body.add(new THREE.Mesh(mergeFishingGeometry(crown.map(([x, y, z], i) =>
    new THREE.ConeGeometry(i < 4 ? .061 : .046, i < 4 ? .184 : .139, school ? 4 : 6)
      .rotateZ(-x * .88).translate(x, y + .05, z))), spikes));
  body.add(new THREE.Mesh(mergeFishingGeometry([-1, 1].map((side) =>
    ellipsoid(side * .155, .145, .402, .053, .075, .064))), claws));
  body.add(new THREE.Mesh(mergeFishingGeometry([-1, 1].map((side) =>
    ellipsoid(side * .160, .167, .453, .038, .037, .022))), pupil));

  const walk: THREE.Group[] = [];
  const pinch: THREE.Group[] = [];
  const limbSteps = school ? 4 : 10;
  const limbSides = school ? 5 : 8;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const leg = new THREE.Group();
      leg.position.set(side * .37, -.025, .14 - i * .19);
      const reach = .67 + .12 * Math.sin(i * 1.45);
      const upper = vector(side * .25, .107 - i * .037, -.075 * i);
      const knee = vector(side * (reach - .18), .01 - i * .095, -.12 * i);
      const toe = vector(side * reach, -.41 - i * .044, .18 - i * .22);
      const curve = new THREE.CatmullRomCurve3([vector(0, 0, 0), upper, knee, toe], false, 'catmullrom', .13);
      leg.add(new THREE.Mesh(taperedTube(curve, .069, limbSteps, limbSides), shell));
      if (!school) {
        leg.add(new THREE.Mesh(ellipsoid(knee.x, knee.y, knee.z, .047, .049, .050), claws));
      }
      body.add(leg);
      walk.push(leg);
    }

    const claw = new THREE.Group();
    claw.position.set(side * .30, -.055, .24);
    claw.scale.set(side === 1 ? 1.07 : .85, side === 1 ? 1.07 : .85, 1);
    const wrist = new THREE.QuadraticBezierCurve3(vector(0, 0, 0), vector(side * .35, -.22, .28),
      vector(side * .44, .08, .29));
    const upperFinger = new THREE.QuadraticBezierCurve3(vector(side * .45, .075, .30),
      vector(side * .67, .23, .28), vector(side * .61, .43, .27));
    const lowerFinger = new THREE.QuadraticBezierCurve3(vector(side * .40, .091, .33),
      vector(side * .34, .29, .35), vector(side * .48, .36, .32));
    claw.add(new THREE.Mesh(taperedTube(wrist, .083, limbSteps, limbSides, .68), joints));
    claw.add(new THREE.Mesh(mergeFishingGeometry([
      ellipsoid(side * .43, .078, .30, .14, .113, .112),
      taperedTube(upperFinger, .095, limbSteps, limbSides),
      taperedTube(lowerFinger, .077, limbSteps, limbSides),
    ]), claws));
    body.add(claw);
    pinch.push(claw);
  }
  ball.dispose();
  return (beat, energy) => {
    for (const [i, leg] of walk.entries()) {
      leg.rotation.z = Math.sin(beat * .83 + i * 2.2) * (.09 + .12 * energy);
      leg.rotation.y = Math.cos(beat * .83 + i * 2.2) * .13;
    }
    for (const [i, claw] of pinch.entries()) claw.rotation.z = Math.sin(beat * .57 + i * 2) * .14;
  };
}

export const marineModels: Record<MarineKind, (root: THREE.Group, school: boolean) => Pose> = {
  reefOctopus,
  redKingCrab,
};
