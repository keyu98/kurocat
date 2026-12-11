import * as THREE from 'three';
import { material } from './hachiware3d';
import type { PeekPawStyle } from './hachiwareOutfits3d';

export type PeekPawSprites = [HTMLCanvasElement, HTMLCanvasElement];

export const PEEK_PAW_SPRITE = { size: 128, gripX: 64, gripY: 108 } as const;
const SIZE = PEEK_PAW_SPRITE.size;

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
  private readonly barePaws: THREE.Mesh[] = [];
  private readonly cuffs: THREE.Mesh[] = [];
  private readonly tips: THREE.Mesh[] = [];
  private cachedKey = '';
  private sprites: PeekPawSprites | null = null;

  constructor(palette: Record<string, THREE.IUniform>) {
    this.limbMaterial = material('LIMB', palette);
    this.outlineMaterial = material('OUTLINE', palette);
    this.camera.position.set(0, 1.05, 3.4);
    this.camera.lookAt(0, .26, 0);
    const bareGeometry = new THREE.SphereGeometry(1, 28, 18);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const bare = this.addPart(bareGeometry, this.limbMaterial, .175, .088, .135);
      bare.position.set(side * .025, .015, .02);
      const cuff = this.addPart(bareGeometry, this.limbMaterial, .185, .085, .115);
      cuff.position.set(side * .018, .125, -.055);
      const tip = this.addPart(bareGeometry, this.limbMaterial, .172, .086, .135);
      tip.position.set(side * .025, .015, .025);
      this.barePaws.push(bare);
      this.cuffs.push(cuff);
      this.tips.push(tip);
    }
  }

  private addPart(geometry: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, mat);
    const edge = new THREE.Mesh(geometry, this.outlineMaterial);
    edge.frustumCulled = false;
    mesh.add(edge);
    mesh.scale.set(sx, sy, sz);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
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
    const previousScissorTest = renderer.getScissorTest();
    this.camera.left = -.56;
    this.camera.right = .56;
    this.camera.top = .56;
    this.camera.bottom = -.56;
    this.camera.updateProjectionMatrix();
    const sleeved = options.mode === 'sleeved';
    const cuffMaterial = options.sleeveMaterial ?? this.limbMaterial;
    const tipMaterial = options.pawMaterial ?? this.limbMaterial;
    for (let index = 0; index < 2; index++) {
      this.barePaws[index].visible = !sleeved;
      this.cuffs[index].visible = sleeved;
      this.tips[index].visible = sleeved;
      this.cuffs[index].material = cuffMaterial;
      this.tips[index].material = tipMaterial;
    }
    this.scene.updateMatrixWorld(true);
    renderer.setClearColor(0x000000, 0);
    this.target.scissorTest = true;
    for (let index = 0; index < 2; index++) {
      this.barePaws[1 - index].visible = false;
      this.cuffs[1 - index].visible = false;
      this.tips[1 - index].visible = false;
      this.target.viewport.set(index * size, 0, size, size);
      this.target.scissor.set(index * size, 0, size, size);
      renderer.setRenderTarget(this.target);
      renderer.clear(true, true, false);
      renderer.render(this.scene, this.camera);
      this.barePaws[1 - index].visible = true;
      this.cuffs[1 - index].visible = true;
      this.tips[1 - index].visible = true;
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
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const image = ctx.createImageData(size, size);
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
    for (const mesh of [...this.barePaws, ...this.cuffs, ...this.tips]) mesh.geometry.dispose();
  }
}
