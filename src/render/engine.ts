/** Puts the city on screen: scene assembly, sun shadow, culling, quality tiers and dynamic resolution. */
import * as THREE from 'three';
import { cl } from '../core/math';
import type { TelemetryTracker } from '../core/telemetry';
import { CITY_BOX, GLOW_RES, GROUND_RES, RIFT_BOX, type WorldBundle } from '../world/bake';
import { type RelicKind, hueColor } from '../world/layout';
import { clownfish, FISH_SCHOOLS } from '../world/schools';
import { type AssetLibrary, loadAssets } from './assets';
import { Catalog } from './catalog';
import { Bubbles, marineSnow, openWater, plasmaCore, seabed, waterSurface } from './environment';
import { Animal, type AnimalKind, FishSchools, type Threat, type V3 } from './fauna';
import { Beams, Halos } from './fx';
import { Batch, depthMaterial } from './instancer';
import { MaterialKit, type Uniforms } from './materials';
import { PostChain } from './post';

export type QualityTier = 0 | 1 | 2;

export const FOV_RAD = (60 * Math.PI) / 180;
export const NEAR_PLANE = 0.25;
export const FAR_PLANE = 1300;
const SHADOW_SPAN = 200;

interface TierConfig {
  /** Render size relative to the canvas: starting point, lower and upper bound. */
  scale: [number, number, number];
  tex: number;
  shadow: number;
  defines: Record<string, number>;
  lod: number;
  fish: number;
  snow: number;
  ground: [number, number];
}
export const TIERS: readonly [TierConfig, TierConfig, TierConfig] = [
  { scale: [0.5, 0.4, 1], tex: 512, shadow: 2048, defines: { HQ: 0, SHADOW_TAPS: 2, PLIGHTS: 4, AO_TAPS: 4, VOL_STEPS: 8 }, lod: 0.55, fish: 0.35, snow: 700, ground: [70, 96] },
  { scale: [0.6, 0.45, 1], tex: 1024, shadow: 2048, defines: { HQ: 1, SHADOW_TAPS: 4, PLIGHTS: 6, AO_TAPS: 6, VOL_STEPS: 12 }, lod: 0.8, fish: 0.65, snow: 1500, ground: [100, 144] },
  { scale: [0.67, 0.5, 1], tex: 1024, shadow: 4096, defines: { HQ: 2, SHADOW_TAPS: 5, PLIGHTS: 9, AO_TAPS: 8, VOL_STEPS: 16 }, lod: 1, fish: 1, snow: 2600, ground: [150, 208] },
];

export interface CreatureView {
  kind: AnimalKind;
  pos: V3;
  dir: V3;
  scale: number;
  phase: number;
  amp: number;
  turn: number;
  roll: number;
  tint: number;
}

/** Everything the game wants shown this frame. */
export interface GameView {
  creatures: ReadonlyArray<CreatureView>;
  /** 0 asleep .. 1 awake, for each of the four conduits. */
  conduits: ReadonlyArray<number>;
  mirrorYaw: ReadonlyArray<number>;
  beam: ReadonlyArray<V3>;
  notes: ReadonlyArray<number>;
  /** Next hoop to swim through, -1 while the race is not running. */
  hoop: number;
  relicTaken: ReadonlyArray<boolean>;
  /** 0 daylight .. 1 the rift, where the lamp matters. */
  dark: number;
  hurt: number;
  black: number;
  threats: ReadonlyArray<Threat>;
}

export interface RenderFrameParams {
  timeSec: number;
  dtSec: number;
  rafDeltaMs: number;
  camPos: Readonly<V3>;
  camFwd: Readonly<V3>;
  camRight: Readonly<V3>;
  camUp: Readonly<V3>;
  fovScale?: number;
  spotlightIntensity: number;
  sonarOrigin: Readonly<V3>;
  sonarRadius: number;
  astrolabeAwake: number;
  view: GameView;
  sunDir?: Readonly<V3>;
  /** Depth of field: focus distance in metres, aperture (0 keeps everything sharp). */
  focus?: number;
  aperture?: number;
  frozen?: boolean;
}

export interface EngineOptions {
  canvas: HTMLCanvasElement;
  world: WorldBundle;
  telemetry: TelemetryTracker;
  forcedTier?: QualityTier;
  forcedScale?: number;
  timestamps?: boolean;
  /** Everyone who will swim through, so their looks are ready before the first frame. */
  cast?: ReadonlyArray<Pick<CreatureView, 'kind' | 'tint'>>;
  onProgress?: (ratio: number) => void;
  onLost?: () => void;
  onRestored?: () => void;
}

export class EngineInitError extends Error {
  constructor(message: string, readonly detail: string) {
    super(message);
    this.name = 'EngineInitError';
  }
}

interface PLight {
  p: V3;
  r: number;
  c: [number, number, number];
}

function guessTier(gl: WebGL2RenderingContext): { tier: QualityTier; name: string } {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.userAgent));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return { tier: 0, name };
  if (mobile) return { tier: /Adreno \(TM\) [78]\d\d|Apple/i.test(name) ? 1 : 0, name };
  if (/Intel(?!.*Arc)|UHD|Iris|Radeon\(TM\) Graphics|Vega \d\b/i.test(name)) return { tier: 0, name };
  if (/RTX|RX [679]\d{3}|Apple M\d (Pro|Max|Ultra)|Arc\(TM\) [AB]\d{3}|GTX 1080|GTX 16[67]0/i.test(name)) return { tier: 2, name };
  return { tier: 1, name };
}

const RINGS: ReadonlyArray<readonly [string, number, number, number, number]> = [
  ['ring_a', 8.2, 0, 0, 0.11], ['ring_b', 9.0, 1.2, 0.3, -0.08], ['ring_a', 10.0, 0, 1.1, 0.06], ['ring_b', 7.2, 0.5, 0.9, -0.14],
];
const RELICS: readonly RelicKind[] = ['amphora', 'mask', 'medallion'];
const RELIC_HUE: Record<RelicKind, number> = { amphora: 0.02, mask: 0.8, medallion: 0.42 };
const RELIC_SIZE: Record<RelicKind, number> = { amphora: 0.62, mask: 0.95, medallion: 1.15 };

const NUDGE = new THREE.Matrix4();

export class AtlantisEngine {
  readonly gl: THREE.WebGLRenderer;
  readonly adapter: string;
  private tier: QualityTier;
  private readonly forcedTier: boolean;
  private fixedScale: number | null;
  private scale: number;
  private canvasW = 1;
  private canvasH = 1;
  private rw = 1;
  private rh = 1;

  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(60, 1, NEAR_PLANE, FAR_PLANE);
  private readonly camPos = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly planes: THREE.Plane[];
  private readonly shared: Uniforms;
  private readonly kit: MaterialKit;
  private readonly invVP: THREE.IUniform<THREE.Matrix4> = { value: new THREE.Matrix4() };
  private readonly prevVP: THREE.IUniform<THREE.Matrix4> = { value: new THREE.Matrix4() };
  private readonly nowVP = new THREE.Matrix4();
  private readonly lastPos = new THREE.Vector3(1e9, 0, 0);
  private readonly jitter = new THREE.Vector2();
  private readonly axes = { uRight: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) } };
  private readonly view: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2() };
  private readonly lightVP: THREE.IUniform<THREE.Matrix4> = { value: new THREE.Matrix4() };
  private shadowRT!: THREE.WebGLRenderTarget;
  private readonly shadowScene = new THREE.Scene();
  private readonly sunDir = new THREE.Vector3(0.34, 0.87, 0.36).normalize();
  private shadowDirty = true;

  private readonly post: PostChain;
  private readonly statics: Batch[] = [];
  private readonly dyn = new Map<string, Batch>();
  private readonly fish: FishSchools;
  private readonly animals: Animal[] = [];
  private readonly bubbles: Bubbles;
  private readonly halos: Halos;
  private readonly beams: Beams;
  private readonly ringGlow: Beams;
  /** Plaza lamps; every ley line that wakes lights one quarter of them. */
  private readonly lamps: { p: V3; q: number }[];
  private ground!: THREE.Mesh;
  private snow!: THREE.Points;
  private simTime = 0;
  private expo = 1.18;
  private jumped = true;
  private nextBreath = 2;

  private readonly timer: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }; free: WebGLQuery[]; busy: WebGLQuery[]; open: WebGLQuery | null } | null;
  private budgetMs = 11;
  private emaMs = 0;
  private lastScaleAt = 0;
  private floorSince = -1;
  private frames = 0;

  static async create(o: EngineOptions): Promise<AtlantisEngine> {
    const probe = o.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!probe) throw new EngineInitError('WebGL2 unavailable', 'This browser or device does not offer WebGL2.');
    if (!probe.getExtension('EXT_color_buffer_float') && !probe.getExtension('EXT_color_buffer_half_float')) throw new EngineInitError('HDR targets unavailable', 'The GPU cannot render to half-float textures.');
    probe.getExtension('OES_texture_float_linear');
    const guess = guessTier(probe);
    const tier = o.forcedTier ?? guess.tier;
    const gl = new THREE.WebGLRenderer({ canvas: o.canvas, context: probe, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    const lib = await loadAssets(TIERS[tier].tex, Math.min(tier === 0 ? 2 : 8, gl.capabilities.getMaxAnisotropy()), (r) => o.onProgress?.(r * 0.9));
    const e = new AtlantisEngine(o, gl, lib, tier, guess.name);
    e.resize(o.canvas.width, o.canvas.height);
    await e.warm();
    o.onProgress?.(1);
    return e;
  }

  private constructor(private readonly o: EngineOptions, gl: THREE.WebGLRenderer, lib: AssetLibrary, tier: QualityTier, adapter: string) {
    this.gl = gl;
    this.adapter = adapter;
    this.tier = tier;
    this.forcedTier = o.forcedTier !== undefined;
    this.fixedScale = o.forcedScale ?? null;
    this.scale = this.fixedScale ?? TIERS[tier].scale[0];
    gl.autoClear = false;
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.info.autoReset = false;
    gl.debug.checkShaderErrors = true;
    this.scene.matrixWorldAutoUpdate = false;
    this.planes = this.frustum.planes;

    const ground = new THREE.DataTexture(o.world.ground as Uint16Array<ArrayBuffer>, GROUND_RES, GROUND_RES, THREE.RGBAFormat, THREE.HalfFloatType);
    ground.minFilter = ground.magFilter = THREE.LinearFilter;
    ground.needsUpdate = true;
    const ny = GLOW_RES.city + GLOW_RES.rift;
    const glow = new THREE.Data3DTexture(o.world.glow as Uint16Array<ArrayBuffer>, GLOW_RES.x, ny, GLOW_RES.z);
    glow.format = THREE.RGBAFormat;
    glow.type = THREE.HalfFloatType;
    glow.minFilter = glow.magFilter = THREE.LinearFilter;
    glow.needsUpdate = true;
    const v3 = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
    const inv = (a: readonly number[]): THREE.Vector3 => new THREE.Vector3(1 / a[0], 1 / a[1], 1 / a[2]);

    this.shared = {
      uTime: { value: 0 }, uCam: { value: this.camPos }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uVP: { value: new THREE.Matrix4() },
      uSun: { value: this.sunDir }, uSunCol: { value: new THREE.Vector3(4.7, 4.0, 3.05) },
      uShadowM: this.lightVP, uShadow: { value: null }, uShadowTexel: { value: 1 / 2048 }, uCaustics: { value: lib.caustics },
      uGlow: { value: glow }, uGlowMin: { value: v3(CITY_BOX.min) }, uGlowInv: { value: inv(CITY_BOX.size) }, uRiftMin: { value: v3(RIFT_BOX.min) }, uRiftInv: { value: inv(RIFT_BOX.size) },
      uGround: { value: ground }, uPL: { value: Array.from({ length: 20 }, () => new THREE.Vector4()) },
      uLamp: { value: new THREE.Vector4() }, uSonar: { value: new THREE.Vector4(0, 0, 0, -1) }, uAwake: { value: 0 }, uDark: { value: 0 },
      uAlb: { value: lib.albedo }, uNor: { value: lib.normal }, uRelief: { value: lib.relief }, uDiver: { value: this.camPos }, uPrevVP: this.prevVP, uDt: { value: 0 }, uFrame: { value: 0 },
    };
    this.kit = new MaterialKit(this.shared, () => TIERS[this.tier].defines);
    const cat = new Catalog(this.kit);

    /* city, reefs, rocks */
    const by = new Map<string, WorldBundle['layout']['items']>();
    for (const it of o.world.layout.items) {
      const list = by.get(it.asset);
      if (list) list.push(it);
      else by.set(it.asset, [it]);
    }
    const depth = depthMaterial(this.lightVP);
    const prepass = this.kit.prepass();
    for (const [asset, list] of by) {
      const lods = lib.models.get(asset);
      if (!lods) throw new Error(`missing model ${asset}`);
      const b = new Batch(lods, list, cat.material(asset), this.scene, { ...cat.options(asset), prepass: cat.isSolid(asset) ? prepass : undefined });
      this.statics.push(b);
      if (b.opt.shadow) this.shadowScene.add(b.depthMesh(depth));
    }

    /* things the game moves */
    const L = o.world.layout;
    const own = (key: string, asset: string, list: { x: number; y: number; z: number; yaw?: number; s?: number; hue?: number; glow?: number; grow?: number; pitch?: number; seed?: number }[]): void => {
      const lods = lib.models.get(asset);
      if (!lods) throw new Error(`missing model ${asset}`);
      this.dyn.set(key, new Batch(lods, list.map((p) => ({ asset, grow: 0, ...p })), cat.material(asset), this.scene, { far: 420, detail: 1.5 }));
    };
    RINGS.forEach((r, i) => own(`ring${i}`, r[0], [{ x: 0, y: 14.2, z: 0, s: r[1], hue: 0.8, glow: 1.4 }]));
    own('heart', 'crystal_b', L.conduits.map((c) => ({ x: c.x, y: c.y - 1.0, z: c.z, s: 1.15, hue: c.hue, glow: 0.4, seed: c.id * 0.23 })));
    own('mirror', 'mirror_disc', L.trials.mirrors.map((m) => ({ x: m.x, y: m.y, z: m.z, yaw: 0, hue: 0.8, glow: 1 })));
    own('hoop', 'hoop', L.trials.hoops.map((h) => ({ x: h.x, y: h.y, z: h.z, yaw: h.yaw, pitch: h.pitch, hue: 0.8, glow: 0.4 })));
    own('note', 'crystal_a', L.trials.notes.map((n) => ({ x: n.x, y: n.y - 1.7, z: n.z, s: 1.25, hue: n.hue, glow: 0.5, seed: 0.5 })));
    for (const k of RELICS) own(`relic_${k}`, k, L.relics.filter((r) => r.kind === k).map((r) => ({ x: r.x, y: r.y, z: r.z, s: RELIC_SIZE[k], hue: RELIC_HUE[k], glow: 1.6, seed: r.id * 0.137 })));

    this.scene.add(openWater(this.kit), waterSurface(this.kit), plasmaCore(this.kit, 0, 14.2, 0, 5));
    for (const m of this.kit.made) if (m.fragmentShader.includes('uInvVP') && !m.uniforms.uInvVP) m.uniforms.uInvVP = this.invVP;
    this.buildTierMeshes();
    this.bubbles = new Bubbles(this.kit, L.vents, this.axes);
    this.scene.add(this.bubbles.mesh);
    this.halos = new Halos(this.kit, this.scene, this.axes);
    this.beams = new Beams(this.kit, this.scene);
    this.ringGlow = new Beams(this.kit, this.scene, 40, [1.5, 0.78, 0.16]);
    const bowl = lib.models.get('lamp')?.geo[0];
    bowl?.computeBoundingBox();
    const top = bowl?.boundingBox?.max.y ?? 2;
    this.lamps = L.items.filter((i) => i.asset === 'lamp').map((i) => ({ p: [i.x, i.y + top * i.s, i.z], q: ((Math.atan2(i.z, i.x) / 1.5708 + 4) | 0) % 4 }));
    this.fish = new FishSchools(lib, this.kit, this.scene, [...FISH_SCHOOLS, ...clownfish(L.items.filter((i) => i.asset === 'anemone'))]);
    this.lib = lib;
    this.post = new PostChain(gl, this.kit, this.invVP, this.prevVP);
    this.buildShadowTarget();

    const raw = gl.getContext() as WebGL2RenderingContext;
    const ext = o.timestamps === false ? null : raw.getExtension('EXT_disjoint_timer_query_webgl2');
    this.timer = ext ? { ext: ext as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }, free: [], busy: [], open: null } : null;
    o.canvas.addEventListener('webglcontextlost', this.onLost);
    o.canvas.addEventListener('webglcontextrestored', this.onRestored);
  }
  private readonly lib: AssetLibrary;

  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.o.onLost?.();
  };
  private readonly onRestored = (): void => this.o.onRestored?.();

  private buildTierMeshes(): void {
    const t = TIERS[this.tier];
    if (this.ground) {
      this.scene.remove(this.ground, this.snow);
      this.ground.geometry.dispose();
      this.snow.geometry.dispose();
    }
    this.ground = seabed(this.kit, t.ground[0], t.ground[1]);
    this.snow = marineSnow(this.kit, t.snow, this.view);
    this.scene.add(this.ground, this.snow);
  }

  private buildShadowTarget(): void {
    const n = Math.min(TIERS[this.tier].shadow, this.gl.capabilities.maxTextureSize);
    if (this.shadowRT) {
      this.shadowRT.depthTexture?.dispose();
      this.shadowRT.dispose();
    }
    const d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType);
    d.compareFunction = THREE.LessEqualCompare;
    d.minFilter = d.magFilter = THREE.LinearFilter;
    this.shadowRT = new THREE.WebGLRenderTarget(n, n, { depthTexture: d, depthBuffer: true, generateMipmaps: false });
    this.shared.uShadow.value = d;
    this.shared.uShadowTexel.value = 1 / n;
    this.shadowDirty = true;
  }

  private drawShadow(): void {
    this.shadowDirty = false;
    const c = new THREE.OrthographicCamera(-SHADOW_SPAN, SHADOW_SPAN, SHADOW_SPAN, -SHADOW_SPAN, 1, 620);
    c.position.copy(this.sunDir).multiplyScalar(330);
    c.up.set(0, 0, -1);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld(true);
    this.lightVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.gl.setRenderTarget(this.shadowRT);
    this.gl.clear(true, true, false);
    this.gl.render(this.shadowScene, c);
  }

  /** Compile every program and upload every model before the first frame, so nothing stalls when it first comes into view. */
  private async warm(): Promise<void> {
    this.enlist(this.o.cast ?? []);
    this.post.resize(this.rw, this.rh, this.canvasW, this.canvasH);
    this.drawShadow();
    this.gl.setRenderTarget(this.post.hdr);
    const undo: (() => void)[] = [];
    this.scene.traverse((c) => {
      if (!c.visible) {
        c.visible = true;
        undo.push(() => (c.visible = false));
      }
      const g = (c as THREE.Mesh).geometry;
      if (g instanceof THREE.InstancedBufferGeometry && g.instanceCount === 0) {
        // one collapsed instance: drivers finish a program only when something is drawn with it
        g.instanceCount = 1;
        undo.push(() => (g.instanceCount = 0));
      }
    });
    const lens = this.post.u.uLens.value as THREE.Vector2;
    try {
      await this.gl.compileAsync(this.scene, this.cam);
      this.gl.setRenderTarget(this.post.hdr);
      this.gl.clear(true, true, false);
      this.gl.render(this.scene, this.cam);
      lens.set(10, 0.01);
      this.post.u.uBlack.value = 1;
      this.post.run(NEAR_PLANE, FAR_PLANE, null);
    } finally {
      for (const f of undo) f();
      lens.set(10, 0);
      this.post.cut();
      this.gl.setRenderTarget(null);
    }
  }

  getTier(): QualityTier {
    return this.tier;
  }
  getScale(): number {
    return this.scale;
  }
  hasTimer(): boolean {
    return this.timer !== null;
  }
  stats(): { objects: number; fish: number; drawn: number; calls: number; tris: number } {
    return { objects: this.statics.reduce((s, b) => s + b.count, 0), fish: this.fish.total, drawn: this.statics.reduce((s, b) => s + b.drawn, 0), calls: this.gl.info.render.calls, tris: this.gl.info.render.triangles };
  }

  setTier(t: QualityTier): void {
    if (t === this.tier) return;
    this.tier = t;
    this.kit.requalify();
    this.buildTierMeshes();
    this.buildShadowTarget();
    if (this.fixedScale === null) this.scale = TIERS[t].scale[0];
    this.applyScale();
  }
  setFixedScale(s: number | null): void {
    this.fixedScale = s;
    this.scale = s ?? TIERS[this.tier].scale[0];
    this.applyScale();
  }
  resize(w: number, h: number): void {
    this.canvasW = w;
    this.canvasH = h;
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.applyScale();
  }
  private applyScale(): void {
    this.rw = Math.max(32, Math.round((this.canvasW * this.scale) / 2) * 2);
    this.rh = Math.max(32, Math.round((this.canvasH * this.scale) / 2) * 2);
    this.view.value.set(this.rw, this.rh);
    this.post.resize(this.rw, this.rh, this.canvasW, this.canvasH);
  }

  /** Steer resolution toward the frame budget, and drop a tier when that is not enough. */
  private govern(ms: number, now: number): void {
    this.emaMs = this.emaMs ? this.emaMs + (ms - this.emaMs) * 0.08 : ms;
    if (this.fixedScale !== null || this.frames < 60 || now - this.lastScaleAt < 0.9) return;
    const [, lo, hi] = TIERS[this.tier].scale;
    const load = this.emaMs / this.budgetMs;
    if (load > 1.08 || load < 0.72) {
      const want = cl(this.scale * Math.sqrt(1 / load) * (load > 1 ? 0.99 : 1), lo, hi);
      const next = Math.round((this.scale + cl(want - this.scale, -0.12, 0.05)) * 40) / 40;
      if (next !== this.scale) {
        this.scale = cl(next, lo, hi);
        this.lastScaleAt = now;
        this.applyScale();
      }
    }
    if (this.scale <= lo + 0.001 && load > 1.35) {
      if (this.floorSince < 0) this.floorSince = now;
      if (now - this.floorSince > 2.5 && this.tier > 0 && !this.forcedTier) {
        this.floorSince = -1;
        this.emaMs = 0;
        this.setTier((this.tier - 1) as QualityTier);
      }
    } else this.floorSince = -1;
  }

  private beginTimer(): void {
    const t = this.timer;
    if (!t || t.busy.length > 4) return;
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    const q = t.free.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(t.ext.TIME_ELAPSED_EXT, q);
    t.open = q;
  }
  private endTimer(now: number): void {
    const t = this.timer;
    if (!t) return;
    const gl = this.gl.getContext() as WebGL2RenderingContext;
    if (t.open) {
      gl.endQuery(t.ext.TIME_ELAPSED_EXT);
      // without this the closing timestamp waits for the next frame, and the reading is the frame interval
      gl.flush();
      t.busy.push(t.open);
      t.open = null;
    }
    while (t.busy.length && gl.getQueryParameter(t.busy[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = t.busy.shift() as WebGLQuery;
      if (!gl.getParameter(t.ext.GPU_DISJOINT_EXT)) {
        const ms = Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) / 1e6;
        this.o.telemetry.recordGpuTimestamp(ms);
        if (ms > 0 && ms < 500) this.govern(ms, now);
      }
      t.free.push(q);
    }
  }

  private lights(v: GameView, awake: number, t: number): void {
    const list: PLight[] = [];
    const L = this.o.world.layout;
    const beat = 0.85 + 0.15 * Math.sin(t * (0.8 + 1.6 * awake));
    const w = 0.8 * awake;
    list.push({ p: [0, 14.2, 0], r: 62, c: [(44 - 14 * awake) * beat * (1 - w * 0.6), (16.5 + 0.5 * awake) * beat, (3.2 + 15 * awake) * beat] });
    L.conduits.forEach((c, i) => {
      const a = v.conduits[i] ?? 0;
      const h = hueColor(c.hue);
      const k = (0.5 + 3.4 * a) * (0.85 + 0.15 * Math.sin(t * 1.7 + i));
      list.push({ p: [c.x, c.y + 0.5, c.z], r: 18 + 22 * a, c: [h[0] * k, h[1] * k, h[2] * k] });
    });
    L.trials.notes.forEach((n, i) => {
      const k = 0.35 + 3.2 * (v.notes[i] ?? 0);
      const h = hueColor(n.hue);
      list.push({ p: [n.x, n.y + 0.6, n.z], r: 13, c: [h[0] * k, h[1] * k, h[2] * k] });
    });
    for (const l of this.lamps) {
      const k = v.conduits[l.q] ?? 0;
      if (k > 0.01) list.push({ p: [l.p[0], l.p[1] + 0.8, l.p[2]], r: 15, c: [2.9 * k, 1.5 * k, 0.45 * k] });
    }
    if (v.beam.length > 1) for (const p of v.beam.slice(1)) list.push({ p: [p[0], p[1], p[2]], r: 14, c: [2.4, 2.0, 1.2] });
    if (v.hoop >= 0 && L.trials.hoops[v.hoop]) {
      const h = L.trials.hoops[v.hoop];
      list.push({ p: [h.x, h.y, h.z], r: 20, c: [2.6, 1.7, 0.5] });
    }
    for (const r of L.relics) if (!v.relicTaken[r.id]) {
      const h = hueColor(RELIC_HUE[r.kind]);
      list.push({ p: [r.x, r.y + 0.4, r.z], r: 8, c: [h[0] * 1.1, h[1] * 1.1, h[2] * 1.1] });
    }
    const c = this.camPos;
    const key = (l: PLight): number => Math.hypot(l.p[0] - c.x, l.p[1] - c.y, l.p[2] - c.z) - l.r * 1.4;
    list.sort((a, b) => key(a) - key(b));
    const out = this.shared.uPL.value as THREE.Vector4[];
    for (let i = 0; i < 10; i++) {
      const l = list[i];
      if (l && i < TIERS[this.tier].defines.PLIGHTS) {
        out[i * 2].set(l.p[0], l.p[1], l.p[2], l.r);
        out[i * 2 + 1].set(l.c[0], l.c[1], l.c[2], 0);
      } else out[i * 2].w = 0;
    }
  }

  /** Forget accumulated frames before a cut. */
  cut(): void {
    this.lastPos.x = 1e9;
  }

  private animate(v: GameView, awake: number, t: number): void {
    const L = this.o.world.layout;
    RINGS.forEach((r, i) => {
      const spin = this.simTime * r[4] * (1 + 3 * awake);
      this.dyn.get(`ring${i}`)?.set(0, { asset: r[0], x: 0, y: 14.2, z: 0, s: r[1], pitch: r[2] + spin * 1.3, yaw: spin * 0.7, roll: r[3] + spin, hue: 0.8, grow: 0, glow: 1.2 + 1.5 * awake });
    });
    this.halos.begin();
    this.halos.add(0, 14.2, 0, 26, [1 - 0.5 * awake, 0.50 + 0.3 * awake, 0.16 + 0.82 * awake], (0.42 + 0.1 * awake) * (0.85 + 0.15 * Math.sin(t * (0.8 + 1.6 * awake))));
    const heart = this.dyn.get('heart');
    L.conduits.forEach((c, i) => {
      const a = v.conduits[i] ?? 0;
      heart?.set(i, { asset: 'crystal_b', x: c.x, y: c.y - 1 + 0.35 * Math.sin(t * 0.8 + i), z: c.z, yaw: t * (0.15 + a * 0.9), s: 1.15, hue: c.hue, glow: 0.45 + 2.2 * a, grow: 0, seed: 0.23 * i });
      this.halos.add(c.x, c.y + 0.2, c.z, 5 + 7 * a, hueColor(c.hue), 0.12 + 0.55 * a, i);
    });
    this.lamps.forEach((l, i) => {
      const k = v.conduits[l.q] ?? 0;
      const f = k * (0.8 + 0.14 * Math.sin(t * 7 + i * 2.1) + 0.08 * Math.sin(t * 17 + i));
      this.halos.add(l.p[0], l.p[1] + 0.35, l.p[2], 3.4 + 0.5 * f, [1.25, 0.62, 0.18], 0.85 * f, i);
    });
    const mir = this.dyn.get('mirror');
    L.trials.mirrors.forEach((m, i) => mir?.set(i, { asset: 'mirror_disc', x: m.x, y: m.y, z: m.z, yaw: v.mirrorYaw[i] ?? 0, hue: 0.8, glow: 1.4, grow: 0 }));
    const hoop = this.dyn.get('hoop');
    L.trials.hoops.forEach((h, i) => {
      const next = v.hoop >= 0 && i === v.hoop;
      const gone = v.hoop > i;
      hoop?.set(i, { asset: 'hoop', x: h.x, y: h.y, z: h.z, yaw: h.yaw, pitch: h.pitch, roll: t * (next ? 0.5 : 0.08), s: gone ? 0 : 1, hue: next ? 0 : 0.8, glow: next ? 5 : v.hoop >= 0 ? 1.6 : 0.5, grow: 0 });
      if (next) this.halos.add(h.x, h.y, h.z, 9, [1, 0.7, 0.25], 0.55);
    });
    const note = this.dyn.get('note');
    L.trials.notes.forEach((n, i) => {
      const k = v.notes[i] ?? 0;
      note?.set(i, { asset: 'crystal_a', x: n.x, y: n.y - 1.7, z: n.z, yaw: i, s: 1.25 + 0.12 * k, hue: n.hue, glow: 0.55 + 4 * k, grow: 0, seed: 0.5 });
      this.halos.add(n.x, n.y + 0.6, n.z, 3.2 + 3 * k, hueColor(n.hue), 0.10 + 0.9 * k, i);
    });
    for (const k of RELICS) {
      const b = this.dyn.get(`relic_${k}`);
      let j = 0;
      for (const r of L.relics) if (r.kind === k) {
        const y = r.y + 0.16 * Math.sin(t * 1.1 + r.id);
        b?.set(j++, { asset: k, x: r.x, y, z: r.z, yaw: t * 0.6 + r.id, pitch: 0.12, s: v.relicTaken[r.id] ? 0 : RELIC_SIZE[k], hue: RELIC_HUE[k], glow: 1.8, grow: 0, seed: r.id * 0.137 });
        if (!v.relicTaken[r.id]) this.halos.add(r.x, y + 0.5, r.z, 2.4, hueColor(RELIC_HUE[k]), 0.42 + 0.12 * Math.sin(t * 2 + r.id), r.id);
      }
    }
    this.halos.end();
    this.beams.set(v.beam, 0.5, 0.9);
    // the hoop to aim for wears a ring of light, readable from any side
    const nh = v.hoop >= 0 ? L.trials.hoops[v.hoop] : undefined;
    const ring: V3[] = [];
    if (nh) {
      const [cy, sy, cp, sp] = [Math.cos(nh.yaw), Math.sin(nh.yaw), Math.cos(nh.pitch), Math.sin(nh.pitch)];
      for (let i = 0; i <= 36; i++) {
        const a = (i / 36) * 6.28319;
        const u = Math.cos(a) * 4.15;
        const w = Math.sin(a) * 4.15;
        ring.push([nh.x + u * cy + w * sp * sy, nh.y + w * cp, nh.z - u * sy + w * sp * cy]);
      }
    }
    this.ringGlow.set(ring, 0.42, 0.75 + 0.25 * Math.sin(t * 4));
    this.enlist(v.creatures);
    v.creatures.forEach((c, i) => {
      const a = this.animals[i];
      a.pos.set(...c.pos);
      a.dir.set(...c.dir);
      a.scale = c.scale;
      a.phase = c.phase;
      a.amp = c.amp;
      a.turn = c.turn;
      a.roll = c.roll;
    });
  }

  private enlist(cast: ReadonlyArray<Pick<CreatureView, 'kind' | 'tint'>>): void {
    while (this.animals.length < cast.length) {
      const c = cast[this.animals.length];
      this.animals.push(new Animal(this.lib, this.kit, this.scene, c.kind, c.tint));
    }
  }

  puff(p: Readonly<V3>, count: number, spread = 0.3, size = 0.05, rise = 14): void {
    this.bubbles.puff(p[0], p[1], p[2], this.simTime, count, spread, size, rise);
  }
  nearestFish(p: Readonly<V3>, f: Readonly<V3>, range: number): ReturnType<FishSchools['nearest']> {
    return this.fish.nearest(p, f, range);
  }

  render(q: RenderFrameParams): void {
    this.frames++;
    this.gl.info.reset();
    if (!q.frozen) this.simTime = q.timeSec;
    const s = this.shared;
    const v = q.view;
    s.uTime.value = q.timeSec;
    this.camPos.set(q.camPos[0], q.camPos[1], q.camPos[2]);
    (s.uFwd.value as THREE.Vector3).set(...(q.camFwd as V3));
    this.axes.uRight.value.set(...(q.camRight as V3));
    this.axes.uUp.value.set(...(q.camUp as V3));
    s.uAwake.value = q.astrolabeAwake;
    s.uDark.value = v.dark;
    const lamp = q.spotlightIntensity;
    s.uLamp.value.set(5.4 * lamp, 5.1 * lamp, 4.5 * lamp, lamp > 0.004 ? 1 : 0);
    s.uSonar.value.set(q.sonarOrigin[0], q.sonarOrigin[1], q.sonarOrigin[2], q.sonarRadius);
    if (q.sunDir) {
      const d = new THREE.Vector3(...(q.sunDir as V3)).normalize();
      if (d.distanceTo(this.sunDir) > 0.004) {
        this.sunDir.copy(d);
        this.shadowDirty = true;
      }
    }

    const cam = this.cam;
    cam.fov = ((2 * Math.atan(Math.tan(FOV_RAD / 2) * (q.fovScale ?? 1))) * 180) / Math.PI;
    cam.aspect = this.canvasW / this.canvasH;
    cam.updateProjectionMatrix();
    const e = cam.matrixWorld.elements;
    e.splice(0, 16, ...q.camRight, 0, ...q.camUp, 0, -q.camFwd[0], -q.camFwd[1], -q.camFwd[2], 0, ...q.camPos, 1);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.matrixAutoUpdate = false;
    cam.matrixWorldAutoUpdate = false;
    const vp = s.uVP.value as THREE.Matrix4;
    vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(vp);
    // a jump of the camera makes the earlier frames worthless
    this.jumped = this.camPos.distanceTo(this.lastPos) > 2.5;
    if (this.jumped) {
      this.post.cut();
      this.nowVP.copy(vp);
    }
    this.lastPos.copy(this.camPos);
    this.prevVP.value.copy(this.nowVP);
    this.nowVP.copy(vp);
    this.post.nudge(this.jitter);
    vp.premultiply(NUDGE.makeTranslation(this.jitter.x, this.jitter.y, 0));
    this.invVP.value.copy(vp).invert();
    s.uDt.value = q.frozen ? 0 : q.dtSec;
    s.uFrame.value = this.frames % 64;
    const focal = cam.projectionMatrix.elements[5];

    if (!q.frozen) this.fish.update(Math.min(q.dtSec, 0.05), q.timeSec, v.threats);
    this.animate(v, q.astrolabeAwake, q.timeSec);
    this.lights(v, q.astrolabeAwake, q.timeSec);
    const t = TIERS[this.tier];
    for (const b of this.statics) b.cull(this.camPos, this.planes, focal, t.lod);
    for (const b of this.dyn.values()) b.cull(this.camPos, this.planes, focal, t.lod);
    this.fish.cull(this.camPos, this.planes, t.fish);
    for (const a of this.animals) a.sync(this.camPos, this.planes, focal);
    if (q.timeSec > this.nextBreath && !q.frozen && q.timeSec > 0.5) {
      this.nextBreath = q.timeSec + 4.2;
      const p = q.camPos;
      this.puff([p[0] + q.camFwd[0] * 0.5 + q.camRight[0] * 0.3, p[1] - 0.45, p[2] + q.camFwd[2] * 0.5 + q.camRight[2] * 0.3], 9, 0.10, 0.03, 9);
    }

    if (this.shadowDirty) this.drawShadow();
    this.beginTimer();
    this.gl.setRenderTarget(this.post.hdr);
    this.gl.clear(false, true, false);
    this.gl.render(this.scene, cam);
    const u = this.post.u;
    u.uHurt.value = v.hurt;
    u.uBlack.value = v.black;
    // the eye narrows when it looks into the sun, and takes a moment to open again
    const glare = cl((q.camFwd[0] * this.sunDir.x + q.camFwd[1] * this.sunDir.y + q.camFwd[2] * this.sunDir.z - 0.45) / 0.5, 0, 1);
    const want = (1.18 + 0.7 * v.dark) * (1 - 0.42 * glare * glare * (3 - 2 * glare) * (1 - v.dark));
    this.expo = q.frozen || this.jumped ? want : this.expo + (want - this.expo) * (1 - Math.exp(-q.dtSec * 2.2));
    u.uExpo.value = this.expo;
    u.uLens.value.set(q.focus ?? 10, q.aperture ?? 0);
    this.post.run(NEAR_PLANE, FAR_PLANE, null);
    this.endTimer(performance.now() / 1000);
    if (!this.timer) this.govern(Math.min(q.rafDeltaMs, 120) * 0.68, performance.now() / 1000);
    this.o.telemetry.recordFrame({
      rafDeltaMs: q.rafDeltaMs, drawCalls: this.gl.info.render.calls, drsScale: this.scale, renderWidth: this.rw, renderHeight: this.rh,
      canvasWidth: this.canvasW, canvasHeight: this.canvasH, tier: this.tier, activeBoidCount: this.fish.drawn,
    });
  }

  captureDataUrl(q: RenderFrameParams): string {
    this.render(q);
    return this.o.canvas.toDataURL('image/jpeg', 0.92);
  }
  capturePngBlob(q: RenderFrameParams): Promise<Blob | null> {
    this.render(q);
    return new Promise((ok) => this.o.canvas.toBlob(ok, 'image/png'));
  }

  destroy(): void {
    this.o.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.o.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.dispose();
  }
}
