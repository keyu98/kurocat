import * as THREE from 'three';
import { material, roundedEnd } from './hachiware3d';
import type { PeekPawStyle } from './hachiwareOutfits3d';
import { mix, TaperTube3D } from './keyboard3d';

export type PeekPawSprites = [HTMLCanvasElement, HTMLCanvasElement];

export const PEEK_PAW_SPRITE = { size: 144, gripX: 72, gripY: 118 } as const;
const SIZE = PEEK_PAW_SPRITE.size;
const CUFF_U = 0.74;

export type PeekPawOptions = {
  key: string;
  mode: PeekPawStyle;
  sleeveMaterial?: THREE.Material;
  pawMaterial?: THREE.Material;
  pixelRatio: number;
};

export class HachiwarePeekPaws3D {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 20);
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  private readonly limbMaterial: THREE.ShaderMaterial;
  private readonly outlineMaterial: THREE.ShaderMaterial;
  private readonly bare: TaperTube3D[] = [];
  private readonly sleeves: TaperTube3D[] = [];
  private readonly tips: TaperTube3D[] = [];
  private readonly curve = new THREE.CubicBezierCurve3();
  private cachedKey = '';
  private sprites: PeekPawSprites | null = null;

  constructor(palette: Record<string, THREE.IUniform>) {
    this.limbMaterial = material('LIMB', palette);
    this.outlineMaterial = material('OUTLINE', palette);
    this.camera.position.set(0, 1.30, 3.2);
    this.camera.lookAt(0, .22, 0);
    this.curve.v0.set(.07, .58, -.05);
    this.curve.v1.set(.06, .36, -.02);
    this.curve.v2.set(.03, .16, .04);
    this.curve.v3.set(0, .02, .11);
    for (let index = 0; index < 2; index++) {
      const bare = new TaperTube3D(20, 14, this.limbMaterial);
      this.addOutline(bare);
      const sleeve = new TaperTube3D(20, 16, this.limbMaterial);
      this.addOutline(sleeve);
      const tip = new TaperTube3D(16, 14, this.limbMaterial);
      this.addOutline(tip);
      this.scene.add(bare.mesh, sleeve.mesh, tip.mesh);
      this.bare.push(bare);
      this.sleeves.push(sleeve);
      this.tips.push(tip);
    }
  }

  private addOutline(tube: TaperTube3D): void {
    const edge = new THREE.Mesh(tube.mesh.geometry, this.outlineMaterial);
    edge.frustumCulled = false;
    tube.mesh.add(edge);
  }

  private traceArm(side: number, u: number, out: THREE.Vector3): void {
    out.copy(this.curve.getPoint(u));
    out.x *= side;
  }

  private updateGeometry(mode: PeekPawStyle): void {
    const sleeved = mode === 'sleeved';
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const bare = this.bare[index];
      const sleeve = this.sleeves[index];
      const tip = this.tips[index];
      bare.mesh.visible = !sleeved;
      sleeve.mesh.visible = sleeved;
      tip.mesh.visible = sleeved;
      if (!sleeved) {
        bare.update((u, out) => this.traceArm(side, u, out), (u) =>
          mix(.072, .094, Math.sin(u * Math.PI * .62)) * roundedEnd(u, .70) *
          (u < .14 ? roundedEnd(1 - u, .86) / roundedEnd(.86, .86) : 1));
        bare.mesh.geometry.computeVertexNormals();
        continue;
      }
      sleeve.update((u, out) => this.traceArm(side, u * CUFF_U, out), (u) =>
        mix(.128, .104, u) * (u < .14 ? roundedEnd(1 - u, .86) / roundedEnd(.86, .86) : 1));
      sleeve.mesh.geometry.computeVertexNormals();
      tip.update((u, out) => this.traceArm(side, mix(.64, 1, u), out), (u) => .082 * roundedEnd(u, .50));
      tip.mesh.geometry.computeVertexNormals();
    }
  }

  render(renderer: THREE.WebGLRenderer, options: PeekPawOptions): PeekPawSprites | null {
    if (options.mode === 'hidden') return null;
    const key = `${options.key}:${options.mode}:${options.pixelRatio}`;
    if (this.sprites && key === this.cachedKey) return this.sprites;

    const ratio = Math.max(1, Math.min(2, options.pixelRatio));
    const size = Math.round(SIZE * ratio);
    if (this.target.width !== size * 2 || this.target.height !== size) this.target.setSize(size * 2, size);
    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new THREE.Color());
    const previousAlpha = renderer.getClearAlpha();
    this.camera.left = -.62;
    this.camera.right = .62;
    this.camera.top = .62;
    this.camera.bottom = -.62;
    this.camera.updateProjectionMatrix();
    this.sleeves[0].mesh.material = options.sleeveMaterial ?? this.limbMaterial;
    this.sleeves[1].mesh.material = options.sleeveMaterial ?? this.limbMaterial;
    const pawMaterial = options.pawMaterial ?? this.limbMaterial;
    for (const tip of this.tips) tip.mesh.material = pawMaterial;
    this.updateGeometry(options.mode);
    const previousScissorTest = renderer.getScissorTest();
    renderer.setClearColor(0x000000, 0);
    this.target.scissorTest = true;
    for (let index = 0; index < 2; index++) {
      this.bare[1 - index].mesh.visible = false;
      this.sleeves[1 - index].mesh.visible = false;
      this.tips[1 - index].mesh.visible = false;
      this.scene.updateMatrixWorld(true);
      this.target.viewport.set(index * size, 0, size, size);
      this.target.scissor.set(index * size, 0, size, size);
      renderer.setRenderTarget(this.target);
      renderer.clear(true, true, false);
      renderer.render(this.scene, this.camera);
      this.bare[1 - index].mesh.visible = true;
      this.sleeves[1 - index].mesh.visible = true;
      this.tips[1 - index].mesh.visible = true;
    }
    this.target.scissorTest = previousScissorTest;
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);

    const pixels = new Uint8Array(size * size * 4);
    const sprites = [0, 1].map((index) => {
      renderer.readRenderTargetPixels(this.target, index * size, 0, size, size, pixels);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      const image = ctx.createImageData(size, size);
      // WebGL rows run bottom-up; ImageData expects top-down.
      for (let y = 0; y < size; y++) {
        const src = (size - 1 - y) * size * 4;
        image.data.set(pixels.subarray(src, src + size * 4), y * size * 4);
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    }) as PeekPawSprites;
    this.sprites = sprites;
    this.cachedKey = key;
    return sprites;
  }

  dispose(): void {
    this.target.dispose();
    this.limbMaterial.dispose();
    this.outlineMaterial.dispose();
    for (const tube of [...this.bare, ...this.sleeves, ...this.tips]) tube.mesh.geometry.dispose();
  }
}
