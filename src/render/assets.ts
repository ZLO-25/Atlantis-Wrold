/** Loads the Blender packs and the baked textures, reporting byte progress. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LAYERS } from './glsl';

const PACKS: ReadonlyArray<readonly [string, number]> = [
  ['arch', 1061], ['city', 1243], ['hub', 1534], ['props', 396], ['colossus', 418], ['head', 368],
  ['coral', 1110], ['growth', 1409], ['fan', 241], ['bommie', 403], ['relic', 614], ['flora', 496], ['rock', 1167], ['crystal', 482], ['ship', 686], ['fauna', 1021], ['fish', 183],
];
const TEX_KB = 9071;

export interface Lods {
  name: string;
  geo: THREE.BufferGeometry[];
  center: THREE.Vector3;
  radius: number;
  box: THREE.Box3;
}

export interface AssetLibrary {
  models: Map<string, Lods>;
  albedo: THREE.DataArrayTexture;
  normal: THREE.DataArrayTexture;
  relief: THREE.DataArrayTexture;
  caustics: THREE.DataArrayTexture;
}

const base = (): string => `${import.meta.env.BASE_URL}assets/`;

async function fetchBytes(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  if (!res.body) {
    const b = await res.arrayBuffer();
    onBytes(b.byteLength);
    return b;
  }
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
    onBytes(value.byteLength);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out.buffer;
}

async function pixels(buf: ArrayBuffer, w: number, h: number, sx = 0, sy = 0, sw = 0, sh = 0): Promise<Uint8ClampedArray> {
  const bmp = await createImageBitmap(new Blob([buf]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = cv.getContext('2d', { willReadFrequently: true, alpha: false }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, sx, sy, sw || bmp.width, sh || bmp.height, 0, 0, w, h);
  bmp.close();
  return g.getImageData(0, 0, w, h).data;
}

function arrayTexture(data: Uint8Array, w: number, h: number, layers: number, o: { srgb?: boolean; red?: boolean; aniso?: number; clampV?: boolean }): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, w, h, layers);
  t.format = o.red ? THREE.RedFormat : THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = o.clampV ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = o.aniso ?? 1;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  t.onUpdate = () => {
    (t.image as { data: Uint8Array | null }).data = null; // the GPU owns it now
    t.onUpdate = null;
  };
  return t;
}

/** The compressor stores integer positions; bring them back to metres. */
function toMetres(mesh: THREE.Mesh): THREE.BufferGeometry {
  const g = mesh.geometry;
  mesh.updateWorldMatrix(true, false);
  const p = g.getAttribute('position');
  const out = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.BufferAttribute(out, 3));
  r.setAttribute('normal', g.getAttribute('normal'));
  const uv = g.getAttribute('uv');
  if (uv) r.setAttribute('uv', uv);
  r.setAttribute('aCol', g.getAttribute('color'));
  r.setIndex(g.getIndex());
  r.computeBoundingBox();
  r.computeBoundingSphere();
  return r;
}

async function loadPack(name: string, onBytes: (n: number) => void, into: Map<string, Lods>): Promise<void> {
  const buf = await fetchBytes(`${base()}models/${name}.glb`, onBytes);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(buf, '');
  gltf.scene.updateMatrixWorld(true);
  const found = new Map<string, THREE.BufferGeometry[]>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const hit = /^(.*)_L(\d)$/.exec(m.name);
    if (!hit) return;
    const list = found.get(hit[1]) ?? [];
    list[Number(hit[2])] = toMetres(m);
    found.set(hit[1], list);
  });
  for (const [k, geo] of found) {
    const s = geo[0].boundingSphere as THREE.Sphere;
    into.set(k, { name: k, geo, center: s.center.clone(), radius: s.radius, box: (geo[0].boundingBox as THREE.Box3).clone() });
  }
}

export async function loadAssets(texSize: number, aniso: number, onProgress: (ratio: number) => void): Promise<AssetLibrary> {
  const total = (PACKS.reduce((s, p) => s + p[1], 0) + TEX_KB) * 1000;
  let got = 0;
  const tick = (n: number): void => {
    got += n;
    onProgress(Math.min(1, got / total));
  };
  const tex = (n: string): Promise<ArrayBuffer> => fetchBytes(`${base()}tex/${n}.webp`, tick);
  const models = new Map<string, Lods>();
  const L = LAYERS.length;
  const S = texSize;
  const alb = new Uint8Array(S * S * 4 * L);
  const nor = new Uint8Array(S * S * 4 * L);
  const relief = new Uint8Array(2048 * 256 * 4 * 4);
  const caus = new Uint8Array(512 * 512 * 32);

  const jobs: Promise<void>[] = PACKS.map(([p]) => loadPack(p, tick, models));
  LAYERS.forEach((n, i) => {
    jobs.push(tex(`${n}_c`).then((b) => pixels(b, S, S)).then((d) => alb.set(d, S * S * 4 * i)));
    jobs.push(tex(`${n}_n`).then((b) => pixels(b, S, S)).then((d) => nor.set(d, S * S * 4 * i)));
  });
  jobs.push(tex('relief').then(async (b) => {
    for (let r = 0; r < 4; r++) {
      const d = await pixels(b, 2048, 256, 0, r * 256, 2048, 256);
      // image rows run downward, the carved bands are mapped upward
      for (let y = 0; y < 256; y++) relief.set(d.subarray((255 - y) * 8192, (256 - y) * 8192), (r * 256 + y) * 8192);
    }
  }));
  jobs.push(tex('caustics').then(async (b) => {
    const d = await pixels(b, 4096, 2048);
    for (let f = 0; f < 32; f++) {
      const ox = (f % 8) * 512;
      const oy = (f >> 3) * 512;
      for (let y = 0; y < 512; y++) {
        let s = ((oy + y) * 4096 + ox) * 4;
        let o = f * 262144 + y * 512;
        for (let x = 0; x < 512; x++, s += 4) caus[o++] = d[s];
      }
    }
  }));
  await Promise.all(jobs);
  return {
    models,
    albedo: arrayTexture(alb, S, S, L, { srgb: true, aniso }),
    normal: arrayTexture(nor, S, S, L, { aniso }),
    relief: arrayTexture(relief, 2048, 256, 4, { aniso, clampV: true }),
    caustics: arrayTexture(caus, 512, 512, 32, { red: true }),
  };
}
