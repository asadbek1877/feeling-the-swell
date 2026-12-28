import * as THREE from 'three';
import type { SkyUniforms } from '../world/sky';
import { SKY_GLSL } from '../world/sky';
import { SURFACE_DEFINES, TEXELS, createSurfaceUniforms, updateSurfaceUniforms, type SurfaceUniforms } from './oceanUniforms';
import type { OceanSimulation } from './oceanSimulation';
import { RIPPLE_TILES, type Ripples } from './ripples';
import fragment from './shaders/water.frag.glsl?raw';
import surface from './shaders/surface.glsl?raw';
import vertex from './shaders/water.vert.glsl?raw';

export interface OceanDetail {
  /** Cells across each level of the sea grid, a multiple of 4. */
  grid: number;
  /** Smallest cell, metres. */
  cell: number;
  /** Columns and rows of the mesh that every nearby wave gets. */
  columns: number;
  rows: number;
  /** Waves drawn with a mesh of their own, and how many of them with the two finest ones. */
  waves: number;
  fine: number;
}

const LEVELS = 10;
const MOST_PATCHES = 32;
/**
 * Meshes of the waves: from which height over distance a wave gets it, how many waves
 * may have it (times `fine`), and its share of the columns and rows.
 */
const MESHES = [
  { size: 0.12, most: 0.34, columns: 1, rows: 1 },
  { size: 0.035, most: 0.67, columns: 0.6, rows: 0.65 },
  { size: 0.011, most: 9, columns: 0.36, rows: 0.42 },
  { size: 0, most: 9, columns: 0.16, rows: 0.22 },
];

/** Nested square grids around the camera, each with cells twice the size of the one before. */
function gridGeometry(n: number): THREE.InstancedBufferGeometry {
  const position: number[] = [], index: number[] = [];
  for (let level = 0; level < LEVELS; level++) {
    const base = position.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) position.push(i - n / 2, j - n / 2, level);
    // The hole is a little smaller than the finer grid, which may sit off centre by a cell.
    const hole = level === 0 ? 0 : n / 4 - 1;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i - n / 2, z = j - n / 2;
        if (hole && x >= -hole && x < hole && z >= -hole && z < hole) continue;
        const a = base + j * (n + 1) + i, b = a + n + 1;
        if ((i + j) % 2) index.push(a, b, a + 1, a + 1, b, b + 1);
        else index.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.instanceCount = 1;
  return g;
}

/** One wave: rows follow the cross-section, columns gather in front of the camera. */
function patchGeometry(columns: number, rows: number): THREE.InstancedBufferGeometry {
  // Crest, lip and face carry nearly all the curvature.
  const density = (xi: number) => (xi > -1 && xi < 1.9 ? 1 : xi > -3 && xi < 2.7 ? 0.38 : 0.16);
  const from = -5.45, to = 3.42, steps = 2000;
  let total = 0;
  for (let i = 0; i < steps; i++) total += density(from + ((to - from) * i) / steps);
  const list = [from];
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    sum += density(from + ((to - from) * i) / steps);
    if (sum >= (total * list.length) / rows) list.push(from + ((to - from) * (i + 1)) / steps);
  }
  list[rows] = to;
  const position: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) position.push((i / columns) * 2 - 1, list[j], 0);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = j * (columns + 1) + i, b = a + columns + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.setAttribute('aWave', new THREE.InstancedBufferAttribute(new Float32Array(MOST_PATCHES), 1));
  g.instanceCount = 0;
  return g;
}

type WaterMesh = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

/** The visible sea: nested grids for the open water and a dense mesh for each large wave. */
export class OceanMesh {
  readonly group = new THREE.Group();
  readonly uniforms: SurfaceUniforms;
  /** Shared by both materials. */
  readonly shared: Record<string, THREE.IUniform>;
  private readonly grid: WaterMesh;
  /** One for each entry of `MESHES`. */
  private readonly patches: WaterMesh[];
  private detail: OceanDetail | null = null;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();

  constructor(
    private readonly sea: OceanSimulation,
    sky: SkyUniforms,
    ripples: Ripples,
    foam: THREE.Texture,
    env: THREE.IUniform<THREE.Texture | null>,
  ) {
    this.uniforms = createSurfaceUniforms(sea);
    this.shared = {
      ...this.uniforms,
      ...sky,
      uEnv: env,
      uRipple: { value: ripples.textures },
      uFoam: { value: foam },
      uWind: { value: 1 },
      uEye: { value: new THREE.Vector3() },
      uCell: { value: 0.3 },
      uGrid: { value: 96 },
      uReach: { value: 60 },
      uCaster: { value: Array.from({ length: 4 }, () => new THREE.Vector3(0, -1e4, 0)) },
      uShadowMap: { value: null },
      uShadowMatrix: { value: new THREE.Matrix4() },
      uShadowSize: { value: 0 },
      uUnder: { value: null },
      uRockRing: { value: null },
      uRockPlace: { value: null },
      uUnderDepth: { value: null },
      uScreen: { value: new THREE.Vector2(1, 1) },
      uSubmerged: { value: 0 }, uGlitter: { value: 750 }, uLean: { value: 0 },
      uNearFar: { value: new THREE.Vector2(0.1, 12000) },
    };
    const make = (patch: boolean): WaterMesh => {
      const material = new THREE.ShaderMaterial({
        // Everything but the distance of the columns is the same for all three.
        uniforms: { ...this.shared, uColumn: { value: 0.1 } },
        defines: patch ? { PATCH: '' } : {},
        vertexShader: SURFACE_DEFINES + surface + vertex,
        // The scene is drawn in fewer pixels than the screen has: textures must stay as fine as the screen.
        fragmentShader: `#undef texture2D\n#define texture2D(map, uv) texture(map, uv, -0.6)\n${SURFACE_DEFINES}const vec3 TILES = vec3(${RIPPLE_TILES.join(', ')});\n${SKY_GLSL}${surface}${fragment}`,
        side: THREE.DoubleSide,
      });
      const mesh: WaterMesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), material);
      mesh.frustumCulled = false; // positions exist only on the GPU
      this.group.add(mesh);
      return mesh;
    };
    this.patches = MESHES.map(() => make(true));
    this.grid = make(false);
  }

  setDetail(d: OceanDetail): void {
    if (this.detail && JSON.stringify(d) === JSON.stringify(this.detail)) return;
    this.detail = { ...d };
    for (const m of [this.grid, ...this.patches]) m.geometry.dispose();
    this.grid.geometry = gridGeometry(d.grid);
    this.patches.forEach((m, k) => {
      const columns = Math.round(d.columns * MESHES[k].columns);
      m.geometry = patchGeometry(columns, Math.round(d.rows * MESHES[k].rows));
      m.material.uniforms.uColumn.value = 2 / columns;
    });
    this.shared.uCell.value = d.cell;
    this.shared.uGrid.value = d.grid;
  }

  set wireframe(on: boolean) {
    for (const m of [this.grid, ...this.patches]) m.material.wireframe = on;
  }

  /** Ends of the board and of the body, for their shadow on the water. */
  get casters(): THREE.Vector3[] {
    return this.shared.uCaster.value as THREE.Vector3[];
  }

  /** Call after `sea.setTime`. */
  update(camera: THREE.PerspectiveCamera): void {
    const eye = camera.position;
    updateSurfaceUniforms(this.uniforms, this.sea);
    (this.shared.uEye.value as THREE.Vector3).copy(eye);
    (this.shared.uNearFar.value as THREE.Vector2).set(camera.near, camera.far);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const box = new THREE.Box3();
    let highest = 0;
    const seen = this.sea.waves.states
      .map((s, i) => {
        const w = s.wave, along = Math.max(0, Math.abs((eye.x - s.x) * w.dirZ - (eye.z - s.z) * w.dirX) - w.halfWidth);
        const across = Math.max(0, Math.abs((eye.x - s.x) * w.dirX + (eye.z - s.z) * w.dirZ) - 3 * w.height);
        if (along + across < 300 && s.amp > highest) highest = s.amp;
        const ex = Math.abs(w.dirZ) * w.halfWidth + Math.abs(w.dirX) * 6 * w.height + 12, ez = Math.abs(w.dirX) * w.halfWidth + Math.abs(w.dirZ) * 6 * w.height + 12;
        box.min.set(s.x - ex, -4, s.z - ez);
        box.max.set(s.x + ex, w.height * 1.3 + 2, s.z + ez);
        return { i, size: s.amp / (Math.hypot(along, across) + 4), visible: s.amp > 0.04 && this.frustum.intersectsBox(box) };
      })
      .filter((s) => s.visible && s.size > 0.0012)
      .sort((a, b) => b.size - a.size)
      .slice(0, Math.min(MOST_PATCHES, this.detail!.waves));
    this.shared.uReach.value = 2.1 * highest + 5 + 3 * this.sea.rough;
    // The rank tells each fragment which mesh owns a place that several waves share.
    const table = this.uniforms.uWaves.value.image.data as unknown as Float32Array;
    seen.forEach((s, rank) => {
      table[s.i * TEXELS * 4 + 19] = rank + 1;
      table[s.i * TEXELS * 4 + 7] = Math.abs(table[s.i * TEXELS * 4 + 7]);
    });
    const fill = (mesh: WaterMesh, list: typeof seen) => {
      const a = mesh.geometry.getAttribute('aWave') as THREE.InstancedBufferAttribute;
      list.forEach((s, k) => (a.array[k] = s.i));
      a.needsUpdate = true;
      mesh.geometry.instanceCount = list.length;
      mesh.visible = list.length > 0;
    };
    // The largest come first: each level takes those that are large enough for it, up to its number.
    let from = 0;
    this.patches.forEach((mesh, k) => {
      const { size, most } = MESHES[k], end = from + Math.ceil(most * this.detail!.fine);
      let to = from;
      while (to < seen.length && to < end && seen[to].size >= size) to++;
      fill(mesh, seen.slice(from, to));
      from = to;
    });
  }
}

