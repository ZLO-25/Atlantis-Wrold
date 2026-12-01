import {
  type Vec3,
  cl,
  computeFrustumPlanes,
  crossv,
  hc,
  mk,
  nrmz,
  rr,
} from './math';
import {
  type GPUContext,
  type QualityTier,
  createShaderModuleChecked,
} from './gpuContext';
import type { TelemetryTracker } from './telemetry';
import { MANTAS, SCHOOLS } from '../world/landmarks';
import type { WorldData } from '../world/sceneBuilder';
import commonWgsl from '../shaders/common.wgsl?raw';
import boidsWgsl from '../shaders/boids.wgsl?raw';
import shadowWgsl from '../shaders/shadow.wgsl?raw';
import sceneWgsl from '../shaders/scene.wgsl?raw';
import postWgsl from '../shaders/post.wgsl?raw';

export interface TierConfig {
  readonly scale: number;
  readonly tuft: number;
  readonly fish: number;
  readonly snow: number;
  readonly bub: number;
  readonly rays: number;
  readonly bloom: number;
  readonly kelp: number;
}

export const TIERS: readonly [TierConfig, TierConfig, TierConfig] = [
  { scale: 0.5, tuft: 8000, fish: 800, snow: 3000, bub: 600, rays: 8, bloom: 3, kelp: 1200 },
  { scale: 0.65, tuft: 25000, fish: 2500, snow: 8000, bub: 1500, rays: 12, bloom: 4, kelp: 2200 },
  { scale: 0.85, tuft: 60000, fish: 6000, snow: 20000, bub: 4000, rays: 16, bloom: 5, kelp: 3200 },
];

export const MAX_BOIDS = 6000;
export const FOV_RAD = (60 * Math.PI) / 180;
export const NEAR_PLANE = 0.3;
export const FAR_PLANE = 1200;
export const TAN_HALF_FOV = Math.tan(FOV_RAD / 2);

const SHADOW_HW = 235;
const SHADOW_DEPTH_R = 300;
const TIMESTAMP_RING = 8;

export interface RenderFrameParams {
  timeSec: number;
  dtSec: number;
  rafDeltaMs: number;
  camPos: readonly [number, number, number];
  camFwd: readonly [number, number, number];
  camRight: readonly [number, number, number];
  camUp: readonly [number, number, number];
  spotlightIntensity: number;
  sonarOrigin: readonly [number, number, number];
  sonarRadius: number;
  astrolabeAwake: number;
  awakenedMask: number;
  rayK?: number;
  bloomK?: number;
  sunDir?: readonly [number, number, number];
  skipBoidsStep?: boolean;
}

export interface RendererOptions {
  gpu: GPUContext;
  world: WorldData;
  telemetry: TelemetryTracker;
  forcedScale?: number;
  scaleFixed?: boolean;
  onShaderError?: (msg: string) => void;
}

function createBufferWithData(
  device: GPUDevice,
  label: string,
  data: ArrayBufferView | ArrayBuffer,
  usage: GPUBufferUsageFlags,
): GPUBuffer {
  const byteLength = data.byteLength;
  const buf = device.createBuffer({
    label,
    size: Math.max(4, (byteLength + 3) & ~3),
    usage: usage | GPUBufferUsage.COPY_DST,
  });
  if (data instanceof ArrayBuffer) {
    device.queue.writeBuffer(buf, 0, data);
  } else if (data.buffer instanceof ArrayBuffer) {
    device.queue.writeBuffer(buf, 0, data.buffer, data.byteOffset, data.byteLength);
  } else {
    const copy = new Uint8Array(data.byteLength);
    copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    device.queue.writeBuffer(buf, 0, copy.buffer);
  }
  return buf;
}

function buildSeededBoidArray(): Float32Array {
  // Boid struct = 8 f32 (pos: vec4f, vel: vec4f) -> 32 bytes
  const data = new Float32Array(MAX_BOIDS * 8);
  for (let i = 0; i < MAX_BOIDS; i++) {
    const schoolIdx = i % SCHOOLS.length;
    const s = SCHOOLS[schoolIdx];
    const ang = rr(i, 11) * Math.PI * 2;
    const spread = s[7];
    const rx = (rr(i, 12) - 0.5) * 2 * spread;
    const ry = (rr(i, 13) - 0.5) * 0.9 * spread;
    const rz = (rr(i, 14) - 0.5) * 2 * spread;
    const cx = s[0] + Math.cos(ang) * s[3] + rx;
    const cy = s[1] + Math.sin(ang * 1.7 + s[5]) * s[3] * 0.12 + ry;
    const cz = s[2] + Math.sin(ang) * s[3] * 0.8 + rz;

    const dirSign = s[4] >= 0 ? 1 : -1;
    const tx = -Math.sin(ang) * dirSign;
    const tz = Math.cos(ang) * 0.8 * dirSign;
    const spd = 6.0 + rr(i, 15) * 4.5;
    const len = Math.hypot(tx, tz) || 1;

    const o = i * 8;
    data[o] = cx;
    data[o + 1] = cy;
    data[o + 2] = cz;
    data[o + 3] = schoolIdx;
    data[o + 4] = (tx / len) * spd;
    data[o + 5] = (rr(i, 16) - 0.5) * 0.8;
    data[o + 6] = (tz / len) * spd;
    data[o + 7] = 0;
  }
  return data;
}

export class AtlantisRenderer {
  private readonly gpu: GPUContext;
  private readonly world: WorldData;
  private readonly telemetry: TelemetryTracker;

  private readonly ubuf: GPUBuffer;
  private readonly simBuf: GPUBuffer;
  private readonly vbuf: GPUBuffer;
  private readonly ibuf: GPUBuffer;
  private readonly instBuf: GPUBuffer;
  private readonly lightBuf: GPUBuffer;
  private readonly boidBufs: [GPUBuffer, GPUBuffer];

  private readonly shadowTex: GPUTexture;
  private readonly shadowView: GPUTextureView;
  private readonly shadowSize: number;
  private readonly shadowTexelSize: number;
  private readonly gridTex: GPUTexture;
  private readonly cmpSampler: GPUSampler;
  private readonly linSampler: GPUSampler;

  private readonly pBoids: GPUComputePipeline;
  private readonly pShadow: GPURenderPipeline;
  private readonly pPre: GPURenderPipeline;
  private readonly pStat: GPURenderPipeline;
  private readonly pVeg: GPURenderPipeline;
  private readonly pFish: GPURenderPipeline;
  private readonly pManta: GPURenderPipeline;
  private readonly pSky: GPURenderPipeline;
  private readonly pSnow: GPURenderPipeline;
  private readonly pBub: GPURenderPipeline;
  private readonly pRays: GPURenderPipeline;
  private readonly pDown0: GPURenderPipeline;
  private readonly pDown: GPURenderPipeline;
  private readonly pUp: GPURenderPipeline;
  private readonly pComp: GPURenderPipeline;

  private readonly bgShadow: GPUBindGroup;
  private readonly bgBoids: [GPUBindGroup, GPUBindGroup];
  private readonly bgScene: [GPUBindGroup, GPUBindGroup];

  private hdrTex: GPUTexture | null = null;
  private depTex: GPUTexture | null = null;
  private rayTex: GPUTexture | null = null;
  private blmTex: GPUTexture | null = null;
  private hdrView: GPUTextureView | null = null;
  private depView: GPUTextureView | null = null;
  private rayView: GPUTextureView | null = null;
  private blmViews: GPUTextureView[] = [];

  private bgRays: GPUBindGroup | null = null;
  private bgDown0: GPUBindGroup | null = null;
  private bgDown: Array<GPUBindGroup | null> = [];
  private bgUp: GPUBindGroup[] = [];
  private bgComp: GPUBindGroup | null = null;

  private pasPre!: GPURenderPassDescriptor;
  private pasFwd!: GPURenderPassDescriptor;
  private pasRays!: GPURenderPassDescriptor;
  private pasDown: GPURenderPassDescriptor[] = [];
  private pasUp: GPURenderPassDescriptor[] = [];
  private pasComp!: GPURenderPassDescriptor;
  private readonly pasShadow: GPURenderPassDescriptor;

  private readonly qs: GPUQuerySet | null;
  private readonly tsRes: GPUBuffer | null;
  private readonly tsBuf: GPUBuffer[] = [];
  private readonly tsPend = new Uint8Array(TIMESTAMP_RING);
  private tsSlot = 0;

  private readonly UF = new Float32Array(240); // 960 bytes
  private readonly simF = new Float32Array(4);
  private readonly planes = new Float32Array(20);
  private readonly visChunks: Int32Array;
  private readonly instScratch = new Float32Array(16);
  private readonly lightColScratch = new Float32Array(4);

  private tier: QualityTier;
  private rscale: number;
  private scaleFixed: boolean;
  private canvasW = 1280;
  private canvasH = 720;
  private renderW = 1280;
  private renderH = 720;

  private boidPing = 0;
  private frameNo = 0;
  private lastDrsFrame = 0;
  private minHoldCount = 0;
  private lastAwakenedMask = -1;

  private shadowAnchorX = Number.POSITIVE_INFINITY;
  private shadowAnchorY = Number.POSITIVE_INFINITY;
  private shadowAnchorZ = Number.POSITIVE_INFINITY;
  private shadowSun: Vec3 = nrmz([0.30, 0.88, 0.34]);
  private shadowDirty = true;

  private destroyed = false;

  private constructor(
    options: RendererOptions,
    resources: {
      ubuf: GPUBuffer;
      simBuf: GPUBuffer;
      vbuf: GPUBuffer;
      ibuf: GPUBuffer;
      instBuf: GPUBuffer;
      lightBuf: GPUBuffer;
      boidBufs: [GPUBuffer, GPUBuffer];
      shadowTex: GPUTexture;
      shadowView: GPUTextureView;
      shadowSize: number;
      gridTex: GPUTexture;
      gridView: GPUTextureView;
      cmpSampler: GPUSampler;
      linSampler: GPUSampler;
      pBoids: GPUComputePipeline;
      pShadow: GPURenderPipeline;
      pPre: GPURenderPipeline;
      pStat: GPURenderPipeline;
      pVeg: GPURenderPipeline;
      pFish: GPURenderPipeline;
      pManta: GPURenderPipeline;
      pSky: GPURenderPipeline;
      pSnow: GPURenderPipeline;
      pBub: GPURenderPipeline;
      pRays: GPURenderPipeline;
      pDown0: GPURenderPipeline;
      pDown: GPURenderPipeline;
      pUp: GPURenderPipeline;
      pComp: GPURenderPipeline;
      bgShadow: GPUBindGroup;
      bgBoids: [GPUBindGroup, GPUBindGroup];
      bgScene: [GPUBindGroup, GPUBindGroup];
      qs: GPUQuerySet | null;
      tsRes: GPUBuffer | null;
      tsBuf: GPUBuffer[];
    },
  ) {
    this.gpu = options.gpu;
    this.world = options.world;
    this.telemetry = options.telemetry;
    this.tier = options.gpu.tier;
    this.scaleFixed = options.scaleFixed ?? false;
    this.rscale = options.forcedScale !== undefined ? cl(options.forcedScale, 0.25, 1) : TIERS[this.tier].scale;

    this.ubuf = resources.ubuf;
    this.simBuf = resources.simBuf;
    this.vbuf = resources.vbuf;
    this.ibuf = resources.ibuf;
    this.instBuf = resources.instBuf;
    this.lightBuf = resources.lightBuf;
    this.boidBufs = resources.boidBufs;
    this.shadowTex = resources.shadowTex;
    this.shadowView = resources.shadowView;
    this.shadowSize = resources.shadowSize;
    this.shadowTexelSize = (2 * SHADOW_HW) / this.shadowSize;
    this.gridTex = resources.gridTex;
    this.cmpSampler = resources.cmpSampler;
    this.linSampler = resources.linSampler;

    this.pBoids = resources.pBoids;
    this.pShadow = resources.pShadow;
    this.pPre = resources.pPre;
    this.pStat = resources.pStat;
    this.pVeg = resources.pVeg;
    this.pFish = resources.pFish;
    this.pManta = resources.pManta;
    this.pSky = resources.pSky;
    this.pSnow = resources.pSnow;
    this.pBub = resources.pBub;
    this.pRays = resources.pRays;
    this.pDown0 = resources.pDown0;
    this.pDown = resources.pDown;
    this.pUp = resources.pUp;
    this.pComp = resources.pComp;

    this.bgShadow = resources.bgShadow;
    this.bgBoids = resources.bgBoids;
    this.bgScene = resources.bgScene;

    this.qs = resources.qs;
    this.tsRes = resources.tsRes;
    this.tsBuf = resources.tsBuf;

    this.visChunks = new Int32Array(this.world.stats.draws);

    this.pasShadow = {
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.shadowView,
        depthClearValue: 0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    };

    // Populate static uniform slots
    this.UF[48] = this.shadowSun[0];
    this.UF[49] = this.shadowSun[1];
    this.UF[50] = this.shadowSun[2];
    this.UF[51] = TIERS[this.tier].rays;
    this.UF[54] = NEAR_PLANE;
    this.UF[55] = FAR_PLANE;
    this.UF[63] = -1; // sonar inactive

    // sch[0..5] fish A, sch[6..11] fish B (starts at float 64)
    SCHOOLS.forEach((s, i) => {
      this.UF.set([s[0], s[1], s[2], s[3]], 64 + i * 4);
      this.UF.set([s[4], s[5], s[6], s[7]], 64 + (6 + i) * 4);
    });
    // sch[12..19] mantas A, sch[20..27] mantas B
    MANTAS.forEach((m, i) => {
      if (i >= 8) return;
      this.UF.set([m[0], m[1], m[2], m[3]], 64 + (12 + i) * 4);
      this.UF.set([m[4], m[5], m[6], m[7]], 64 + (20 + i) * 4);
    });
    // sch[28..43] 16 vents
    this.UF.set(this.world.vents.subarray(0, 64), 64 + 28 * 4);

    const canvas = this.gpu.context.canvas as HTMLCanvasElement;
    this.canvasW = Math.max(64, canvas.width || 1280);
    this.canvasH = Math.max(64, canvas.height || 720);
    this.makeTargets();
  }

  static async create(options: RendererOptions): Promise<AtlantisRenderer> {
    const { gpu, world, onShaderError } = options;
    const { device, format, hasTimestamps } = gpu;

    const ubuf = device.createBuffer({
      label: 'GlobalUniforms',
      size: 960,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const simBuf = device.createBuffer({
      label: 'BoidSimUniforms',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const vbuf = createBufferWithData(device, 'VertexBuffer', world.vAB, GPUBufferUsage.VERTEX);
    const ibuf = createBufferWithData(device, 'IndexBuffer', world.idxA, GPUBufferUsage.INDEX);
    const instBuf = createBufferWithData(device, 'InstanceBuffer', world.instData, GPUBufferUsage.VERTEX);
    const lightBuf = createBufferWithData(device, 'LightBuffer', world.ld, GPUBufferUsage.STORAGE);

    const seedBoids = buildSeededBoidArray();
    const boidBuf0 = createBufferWithData(device, 'BoidsPing', seedBoids, GPUBufferUsage.STORAGE);
    const boidBuf1 = createBufferWithData(device, 'BoidsPong', seedBoids, GPUBufferUsage.STORAGE);
    const boidBufs: [GPUBuffer, GPUBuffer] = [boidBuf0, boidBuf1];

    const shadowSize = gpu.isFallback ? 1024 : 2048;
    const shadowTex = device.createTexture({
      label: 'ShadowDepth',
      size: [shadowSize, shadowSize],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const shadowView = shadowTex.createView();

    const gridTex = device.createTexture({
      label: 'LightGrid',
      size: [32, 32],
      format: 'rgba8uint',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const gridData = world.grid.buffer instanceof ArrayBuffer
      ? (world.grid as Uint8Array<ArrayBuffer>)
      : new Uint8Array(world.grid);
    device.queue.writeTexture({ texture: gridTex }, gridData, { bytesPerRow: 128 }, [32, 32]);
    const gridView = gridTex.createView();

    const cmpSampler = device.createSampler({
      compare: 'greater-equal',
      magFilter: 'linear',
      minFilter: 'linear',
    });
    const linSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    const [modBoids, modShadow, modScene, modPost] = await Promise.all([
      createShaderModuleChecked(device, 'boids', `${commonWgsl}\n${boidsWgsl}`, onShaderError),
      createShaderModuleChecked(device, 'shadow', `${commonWgsl}\n${shadowWgsl}`, onShaderError),
      createShaderModuleChecked(device, 'scene', `${commonWgsl}\n${sceneWgsl}`, onShaderError),
      createShaderModuleChecked(device, 'post', `${commonWgsl}\n${postWgsl}`, onShaderError),
    ]);

    const FV = GPUShaderStage.VERTEX;
    const FF = GPUShaderStage.FRAGMENT;
    const FC = GPUShaderStage.COMPUTE;

    const bglU = device.createBindGroupLayout({
      label: 'ShadowBGL',
      entries: [{ binding: 0, visibility: FV, buffer: { type: 'uniform' } }],
    });

    const bglBoids = device.createBindGroupLayout({
      label: 'BoidsComputeBGL',
      entries: [
        { binding: 0, visibility: FC, buffer: { type: 'uniform' } },
        { binding: 1, visibility: FC, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: FC, buffer: { type: 'storage' } },
        { binding: 3, visibility: FC, buffer: { type: 'uniform' } },
      ],
    });

    const bglScene = device.createBindGroupLayout({
      label: 'SceneBGL',
      entries: [
        { binding: 0, visibility: FV | FF, buffer: { type: 'uniform' } },
        { binding: 1, visibility: FF, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: FF, sampler: { type: 'comparison' } },
        { binding: 3, visibility: FF, texture: { sampleType: 'uint' } },
        { binding: 4, visibility: FF, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: FV, buffer: { type: 'read-only-storage' } },
      ],
    });

    const plU = device.createPipelineLayout({ bindGroupLayouts: [bglU] });
    const plBoids = device.createPipelineLayout({ bindGroupLayouts: [bglBoids] });
    const plScene = device.createPipelineLayout({ bindGroupLayouts: [bglScene] });

    const bgShadow = device.createBindGroup({
      layout: bglU,
      entries: [{ binding: 0, resource: { buffer: ubuf } }],
    });

    const bgBoids: [GPUBindGroup, GPUBindGroup] = [
      device.createBindGroup({
        layout: bglBoids,
        entries: [
          { binding: 0, resource: { buffer: ubuf } },
          { binding: 1, resource: { buffer: boidBuf0 } },
          { binding: 2, resource: { buffer: boidBuf1 } },
          { binding: 3, resource: { buffer: simBuf } },
        ],
      }),
      device.createBindGroup({
        layout: bglBoids,
        entries: [
          { binding: 0, resource: { buffer: ubuf } },
          { binding: 1, resource: { buffer: boidBuf1 } },
          { binding: 2, resource: { buffer: boidBuf0 } },
          { binding: 3, resource: { buffer: simBuf } },
        ],
      }),
    ];

    const bgScene: [GPUBindGroup, GPUBindGroup] = [
      device.createBindGroup({
        layout: bglScene,
        entries: [
          { binding: 0, resource: { buffer: ubuf } },
          { binding: 1, resource: shadowView },
          { binding: 2, resource: cmpSampler },
          { binding: 3, resource: gridView },
          { binding: 4, resource: { buffer: lightBuf } },
          { binding: 5, resource: { buffer: boidBuf0 } },
        ],
      }),
      device.createBindGroup({
        layout: bglScene,
        entries: [
          { binding: 0, resource: { buffer: ubuf } },
          { binding: 1, resource: shadowView },
          { binding: 2, resource: cmpSampler },
          { binding: 3, resource: gridView },
          { binding: 4, resource: { buffer: lightBuf } },
          { binding: 5, resource: { buffer: boidBuf1 } },
        ],
      }),
    ];

    const VL: GPUVertexBufferLayout = {
      arrayStride: 20,
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'snorm8x4' },
        { shaderLocation: 2, offset: 16, format: 'unorm8x4' },
      ],
    };

    const IL: GPUVertexBufferLayout = {
      arrayStride: 64,
      stepMode: 'instance',
      attributes: [3, 4, 5, 6].map((loc, idx) => ({
        shaderLocation: loc,
        offset: idx * 16,
        format: 'float32x4' as GPUVertexFormat,
      })),
    };

    const HDR: GPUTextureFormat = 'rgba16float';
    const DF: GPUTextureFormat = 'depth32float';
    const addBlend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };
    const ds = (depthCompare: GPUCompareFunction, depthWriteEnabled: boolean): GPUDepthStencilState => ({
      format: DF,
      depthCompare,
      depthWriteEnabled,
    });

    const [
      pBoids,
      pShadow,
      pPre,
      pStat,
      pVeg,
      pFish,
      pManta,
      pSky,
      pSnow,
      pBub,
      pRays,
      pDown0,
      pDown,
      pUp,
      pComp,
    ] = await Promise.all([
      device.createComputePipelineAsync({
        label: 'ComputeBoids',
        layout: plBoids,
        compute: { module: modBoids, entryPoint: 'computeBoids' },
      }),
      device.createRenderPipelineAsync({
        label: 'ShadowPass',
        layout: plU,
        vertex: { module: modShadow, entryPoint: 'vsSh', buffers: [VL, IL] },
        primitive: { topology: 'triangle-list', cullMode: 'back' },
        depthStencil: ds('greater', true),
      }),
      device.createRenderPipelineAsync({
        label: 'DepthPrepass',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsP', buffers: [VL, IL] },
        primitive: { topology: 'triangle-list', cullMode: 'back' },
        depthStencil: ds('greater', true),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneStatic',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsS', buffers: [VL, IL] },
        fragment: { module: modScene, entryPoint: 'fsM', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list', cullMode: 'back' },
        depthStencil: ds('greater-equal', false),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneVegetation',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsV', buffers: [VL, IL] },
        fragment: { module: modScene, entryPoint: 'fsM', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: ds('greater', true),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneFish',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsF', buffers: [VL] },
        fragment: { module: modScene, entryPoint: 'fsM', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: ds('greater', true),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneManta',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsM', buffers: [VL] },
        fragment: { module: modScene, entryPoint: 'fsM', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: ds('greater', true),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneSky',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsFull' },
        fragment: { module: modScene, entryPoint: 'fsSky', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: ds('greater-equal', false),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneSnow',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsSnow' },
        fragment: { module: modScene, entryPoint: 'fsSnow', targets: [{ format: HDR, blend: addBlend }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: ds('greater', false),
      }),
      device.createRenderPipelineAsync({
        label: 'SceneBubbles',
        layout: plScene,
        vertex: { module: modScene, entryPoint: 'vsBub' },
        fragment: { module: modScene, entryPoint: 'fsBub', targets: [{ format: HDR, blend: addBlend }] },
        primitive: { topology: 'triangle-list' },
        depthStencil: ds('greater', false),
      }),
      device.createRenderPipelineAsync({
        label: 'PostRays',
        layout: 'auto',
        vertex: { module: modPost, entryPoint: 'vsFull' },
        fragment: { module: modPost, entryPoint: 'fsRays', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list' },
      }),
      device.createRenderPipelineAsync({
        label: 'PostDown0',
        layout: 'auto',
        vertex: { module: modPost, entryPoint: 'vsFull' },
        fragment: { module: modPost, entryPoint: 'fsDown0', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list' },
      }),
      device.createRenderPipelineAsync({
        label: 'PostDown',
        layout: 'auto',
        vertex: { module: modPost, entryPoint: 'vsFull' },
        fragment: { module: modPost, entryPoint: 'fsDown', targets: [{ format: HDR }] },
        primitive: { topology: 'triangle-list' },
      }),
      device.createRenderPipelineAsync({
        label: 'PostUp',
        layout: 'auto',
        vertex: { module: modPost, entryPoint: 'vsFull' },
        fragment: { module: modPost, entryPoint: 'fsUp', targets: [{ format: HDR, blend: addBlend }] },
        primitive: { topology: 'triangle-list' },
      }),
      device.createRenderPipelineAsync({
        label: 'PostComp',
        layout: 'auto',
        vertex: { module: modPost, entryPoint: 'vsFull' },
        fragment: { module: modPost, entryPoint: 'fsComp', targets: [{ format: format }] },
        primitive: { topology: 'triangle-list' },
      }),
    ]);

    const qs = hasTimestamps ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null;
    const tsRes = qs
      ? device.createBuffer({
          label: 'TimestampResolve',
          size: 16,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        })
      : null;
    const tsBuf: GPUBuffer[] = [];
    if (qs) {
      for (let i = 0; i < TIMESTAMP_RING; i++) {
        tsBuf.push(
          device.createBuffer({
            label: `TimestampRead_${i}`,
            size: 16,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
          }),
        );
      }
    }

    return new AtlantisRenderer(options, {
      ubuf,
      simBuf,
      vbuf,
      ibuf,
      instBuf,
      lightBuf,
      boidBufs,
      shadowTex,
      shadowView,
      shadowSize,
      gridTex,
      gridView,
      cmpSampler,
      linSampler,
      pBoids,
      pShadow,
      pPre,
      pStat,
      pVeg,
      pFish,
      pManta,
      pSky,
      pSnow,
      pBub,
      pRays,
      pDown0,
      pDown,
      pUp,
      pComp,
      bgShadow,
      bgBoids,
      bgScene,
      qs,
      tsRes,
      tsBuf,
    });
  }

  private makeTargets(): void {
    this.hdrTex?.destroy();
    this.depTex?.destroy();
    this.rayTex?.destroy();
    this.blmTex?.destroy();

    const { device } = this.gpu;
    const W = this.canvasW;
    const H = this.canvasH;
    const hw = Math.max(1, W >> 1);
    const hh = Math.max(1, H >> 1);
    const RA = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;

    this.hdrTex = device.createTexture({ label: 'HdrTarget', size: [W, H], format: 'rgba16float', usage: RA });
    this.depTex = device.createTexture({ label: 'DepthTarget', size: [W, H], format: 'depth32float', usage: RA });
    this.rayTex = device.createTexture({ label: 'RaysTarget', size: [hw, hh], format: 'rgba16float', usage: RA });
    this.blmTex = device.createTexture({
      label: 'BloomTarget',
      size: [hw, hh],
      format: 'rgba16float',
      usage: RA,
      mipLevelCount: 5,
    });

    this.hdrView = this.hdrTex.createView();
    this.depView = this.depTex.createView();
    this.rayView = this.rayTex.createView();
    this.blmViews = [];
    for (let i = 0; i < 5; i++) {
      this.blmViews.push(this.blmTex.createView({ baseMipLevel: i, mipLevelCount: 1 }));
    }

    this.pasPre = {
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.depView,
        depthClearValue: 0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    };
    if (this.qs) {
      this.pasPre.timestampWrites = { querySet: this.qs, beginningOfPassWriteIndex: 0 };
    }

    this.pasFwd = {
      colorAttachments: [
        {
          view: this.hdrView,
          clearValue: { r: 0.01, g: 0.06, b: 0.12, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: this.depView,
        depthLoadOp: 'load',
        depthStoreOp: 'store',
      },
    };

    this.pasRays = {
      colorAttachments: [
        {
          view: this.rayView,
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    };

    this.pasDown = [];
    this.pasUp = [];
    for (let i = 0; i < 5; i++) {
      this.pasDown.push({
        colorAttachments: [
          {
            view: this.blmViews[i],
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      this.pasUp.push({
        colorAttachments: [
          {
            view: this.blmViews[i],
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
      });
    }

    this.pasComp = {
      colorAttachments: [
        {
          view: this.hdrView, // overridden each frame with current swapchain view
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    };
    if (this.qs) {
      this.pasComp.timestampWrites = { querySet: this.qs, endOfPassWriteIndex: 1 };
    }

    const U: GPUBindGroupEntry = { binding: 0, resource: { buffer: this.ubuf } };
    const S5: GPUBindGroupEntry = { binding: 5, resource: this.linSampler };

    this.bgRays = device.createBindGroup({
      layout: this.pRays.getBindGroupLayout(0),
      entries: [
        U,
        { binding: 2, resource: this.depView },
        { binding: 3, resource: this.shadowView },
        { binding: 4, resource: this.cmpSampler },
      ],
    });
    this.bgDown0 = device.createBindGroup({
      layout: this.pDown0.getBindGroupLayout(0),
      entries: [U, { binding: 1, resource: this.hdrView }, S5],
    });
    this.bgDown = [null];
    for (let i = 1; i < 5; i++) {
      this.bgDown.push(
        device.createBindGroup({
          layout: this.pDown.getBindGroupLayout(0),
          entries: [{ binding: 6, resource: this.blmViews[i - 1] }, S5],
        }),
      );
    }
    this.bgUp = [];
    for (let i = 0; i < 4; i++) {
      this.bgUp.push(
        device.createBindGroup({
          layout: this.pUp.getBindGroupLayout(0),
          entries: [{ binding: 6, resource: this.blmViews[i + 1] }, S5],
        }),
      );
    }
    this.bgComp = device.createBindGroup({
      layout: this.pComp.getBindGroupLayout(0),
      entries: [
        U,
        { binding: 1, resource: this.hdrView },
        { binding: 7, resource: this.rayView },
        { binding: 8, resource: this.blmViews[0] },
        S5,
      ],
    });
  }

  resize(width: number, height: number): void {
    if (this.destroyed) return;
    const lim = this.gpu.maxTextureDimension2D;
    const nw = cl(width & ~1, 64, lim);
    const nh = cl(height & ~1, 64, lim);
    if (nw === this.canvasW && nh === this.canvasH) return;
    this.canvasW = nw;
    this.canvasH = nh;
    const canvas = this.gpu.context.canvas as HTMLCanvasElement;
    canvas.width = nw;
    canvas.height = nh;
    this.makeTargets();
  }

  getTier(): QualityTier {
    return this.tier;
  }

  setTier(tier: QualityTier): void {
    this.tier = tier;
    this.UF[51] = TIERS[tier].rays;
  }

  setFixedScale(scale: number | null): void {
    if (scale === null) {
      this.scaleFixed = false;
      this.rscale = TIERS[this.tier].scale;
    } else {
      this.scaleFixed = true;
      this.rscale = cl(scale, 0.25, 1);
    }
  }

  getScale(): number {
    return this.rscale;
  }

  private updateShadowMatrixIfNeeded(camPos: readonly [number, number, number], sunDir?: readonly [number, number, number]): void {
    let sunChanged = false;
    if (sunDir) {
      const nextSun = nrmz(sunDir);
      if (
        Math.abs(nextSun[0] - this.shadowSun[0]) > 1e-4 ||
        Math.abs(nextSun[1] - this.shadowSun[1]) > 1e-4 ||
        Math.abs(nextSun[2] - this.shadowSun[2]) > 1e-4
      ) {
        this.shadowSun = nextSun;
        sunChanged = true;
      }
    }

    const distXZ = Math.hypot(camPos[0] - this.shadowAnchorX, camPos[2] - this.shadowAnchorZ);
    const distY = Math.abs(camPos[1] - this.shadowAnchorY);
    if (!this.shadowDirty && !sunChanged && distXZ <= 12 && distY <= 18) {
      return;
    }

    this.shadowAnchorX = camPos[0];
    this.shadowAnchorY = camPos[1];
    this.shadowAnchorZ = camPos[2];
    this.shadowDirty = true;

    const S = this.shadowSun;
    this.UF[48] = S[0];
    this.UF[49] = S[1];
    this.UF[50] = S[2];

    const right = nrmz(crossv([0, 1, 0], S));
    const up = crossv(S, right);

    const anchorY = cl(camPos[1] + 18, -70, 30);
    const rawPr = camPos[0] * right[0] + anchorY * right[1] + camPos[2] * right[2];
    const rawPu = camPos[0] * up[0] + anchorY * up[1] + camPos[2] * up[2];
    const rawPs = camPos[0] * S[0] + anchorY * S[1] + camPos[2] * S[2];

    const snappedPr = Math.round(rawPr / this.shadowTexelSize) * this.shadowTexelSize;
    const snappedPu = Math.round(rawPu / this.shadowTexelSize) * this.shadowTexelSize;

    const c0: Vec3 = [
      right[0] * snappedPr + up[0] * snappedPu + S[0] * rawPs,
      right[1] * snappedPr + up[1] * snappedPu + S[1] * rawPs,
      right[2] * snappedPr + up[2] * snappedPu + S[2] * rawPs,
    ];

    const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const rows: readonly [number[], number[], number[], number[]] = [
      [right[0] / SHADOW_HW, right[1] / SHADOW_HW, right[2] / SHADOW_HW, -dot3(right, c0) / SHADOW_HW],
      [up[0] / SHADOW_HW, up[1] / SHADOW_HW, up[2] / SHADOW_HW, -dot3(up, c0) / SHADOW_HW],
      [S[0] / (2 * SHADOW_DEPTH_R), S[1] / (2 * SHADOW_DEPTH_R), S[2] / (2 * SHADOW_DEPTH_R), 0.5 - dot3(S, c0) / (2 * SHADOW_DEPTH_R)],
      [0, 0, 0, 1],
    ];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        this.UF[16 + j * 4 + i] = rows[i][j];
      }
    }
  }

  private updateDynamicInstances(timeSec: number, astrolabeAwake: number, awakenedMask: number): void {
    const { device } = this.gpu;
    const { torusMeta, conduitMeta } = this.world;

    // 4 Grand Astrolabe golden rings
    const speedMult = 1 + 4.5 * astrolabeAwake;
    for (let i = 0; i < torusMeta.length; i++) {
      const m = torusMeta[i];
      const yaw = m.yaw + timeSec * (0.28 + i * 0.14) * speedMult;
      const pitch = m.pitch + Math.sin(timeSec * 0.65 + i * 1.1) * (0.18 + 0.14 * astrolabeAwake);
      const roll = m.roll + timeSec * (0.19 - i * 0.08) * speedMult;
      const mat = mk(m.x, m.y, m.z, yaw, pitch, roll, m.scale, m.scale, m.scale);
      this.instScratch.set(mat, 0);
      this.instScratch[12] = 1;
      this.instScratch[13] = 0;
      this.instScratch[14] = astrolabeAwake * 0.8;
      this.instScratch[15] = 0;
      device.queue.writeBuffer(this.instBuf, m.instIdx * 64, this.instScratch);
    }

    // 4 Elemental Conduit crystals
    const maskChanged = awakenedMask !== this.lastAwakenedMask;
    this.lastAwakenedMask = awakenedMask;

    for (let i = 0; i < conduitMeta.length; i++) {
      const c = conduitMeta[i];
      if (c.instIdx < 0) continue;
      const awake = (awakenedMask & c.bit) !== 0;
      const bobY = c.y + 3.8 + Math.sin(timeSec * (awake ? 3.2 : 1.5) + c.id * 1.4) * (awake ? 0.55 : 0.22);
      const yaw = timeSec * (awake ? 2.4 : 0.55) + c.id;
      const glow = awake ? 5.2 + 1.2 * Math.sin(timeSec * 4.0 + c.id) : 2.2;
      const scaleMult = awake ? 1.25 : 1.0;

      const mat = mk(c.x, bobY, c.z, yaw, 0, 0, 1.15 * scaleMult, 2.8 * scaleMult, 1.15 * scaleMult);
      this.instScratch.set(mat, 0);
      this.instScratch[12] = 2;
      this.instScratch[13] = c.hue;
      this.instScratch[14] = glow;
      this.instScratch[15] = 0;
      device.queue.writeBuffer(this.instBuf, c.instIdx * 64, this.instScratch);

      if (maskChanged && c.lightIdx >= 0 && c.lightIdx < this.world.lightCount) {
        const lc = hc(c.hue);
        const boost = awake ? 3.4 : 1.2;
        this.lightColScratch[0] = lc[0] * boost;
        this.lightColScratch[1] = lc[1] * boost;
        this.lightColScratch[2] = lc[2] * boost;
        this.lightColScratch[3] = 0;
        device.queue.writeBuffer(this.lightBuf, c.lightIdx * 32 + 16, this.lightColScratch);
      }
    }
  }

  private computeVP(
    camPos: readonly [number, number, number],
    camFwd: readonly [number, number, number],
    camRight: readonly [number, number, number],
    camUp: readonly [number, number, number],
  ): void {
    const tx = 1 / ((TAN_HALF_FOV * this.canvasW) / this.canvasH);
    const ty = 1 / TAN_HALF_FOV;
    const a = NEAR_PLANE / (FAR_PLANE - NEAR_PLANE);
    const b = (NEAR_PLANE * FAR_PLANE) / (FAR_PLANE - NEAR_PLANE);

    const dr = camRight[0] * camPos[0] + camRight[1] * camPos[1] + camRight[2] * camPos[2];
    const du = camUp[0] * camPos[0] + camUp[1] * camPos[1] + camUp[2] * camPos[2];
    const df = camFwd[0] * camPos[0] + camFwd[1] * camPos[1] + camFwd[2] * camPos[2];

    for (let k = 0; k < 3; k++) {
      this.UF[k * 4] = camRight[k] * tx;
      this.UF[k * 4 + 1] = camUp[k] * ty;
      this.UF[k * 4 + 2] = -a * camFwd[k];
      this.UF[k * 4 + 3] = camFwd[k];
    }
    this.UF[12] = -dr * tx;
    this.UF[13] = -du * ty;
    this.UF[14] = a * df + b;
    this.UF[15] = -df;
  }

  private cullChunks(camPos: readonly [number, number, number]): number {
    computeFrustumPlanes(this.UF, this.planes);
    const { cInfo, stats } = this.world;
    const nCh = stats.draws;
    let visCount = 0;

    for (let c = 0; c < nCh; c++) {
      const o = c * 4;
      const x = cInfo[o];
      const y = cInfo[o + 1];
      const z = cInfo[o + 2];
      const r = cInfo[o + 3];

      let ok = true;
      for (let p = 0; p < 5; p++) {
        const q = p * 4;
        if (this.planes[q] * x + this.planes[q + 1] * y + this.planes[q + 2] * z + this.planes[q + 3] < -r) {
          ok = false;
          break;
        }
      }
      if (ok && r < 5e4) {
        const dx = x - camPos[0];
        const dy = y - camPos[1];
        const dz = z - camPos[2];
        if (Math.hypot(dx, dy, dz) - r > 380) {
          ok = false;
        }
      }
      if (ok) {
        this.visChunks[visCount++] = c;
      }
    }
    return visCount;
  }

  private updateDrs(rafDeltaMs: number): void {
    if (this.scaleFixed || this.frameNo <= 10) return;
    if (this.frameNo - this.lastDrsFrame < 20) return;

    this.lastDrsFrame = this.frameNo;
    const ema = this.telemetry.hasRealGpuTimestamps() ? this.telemetry.getEmaMs() : rafDeltaMs;

    if (ema > 10) {
      this.rscale = Math.max(0.5, this.rscale * 0.95);
    } else if (ema < 8) {
      this.rscale = Math.min(1, this.rscale * 1.025);
    }

    if (this.rscale <= 0.5 && ema > 10) {
      this.minHoldCount++;
      if (this.minHoldCount > 6 && this.tier > 0) {
        this.setTier((this.tier - 1) as QualityTier);
        this.minHoldCount = 0;
      }
    } else {
      this.minHoldCount = 0;
    }
  }

  render(params: RenderFrameParams): void {
    if (this.destroyed) return;
    const { device, context } = this.gpu;
    const T = TIERS[this.tier];
    const tWrap = params.timeSec % 3600;

    this.renderW = Math.max(2, Math.round(this.canvasW * this.rscale) & ~1);
    this.renderH = Math.max(2, Math.round(this.canvasH * this.rscale) & ~1);

    const aspect = this.canvasW / this.canvasH;
    this.UF[32] = params.camPos[0];
    this.UF[33] = params.camPos[1];
    this.UF[34] = params.camPos[2];
    this.UF[35] = tWrap;

    this.UF[36] = params.camFwd[0];
    this.UF[37] = params.camFwd[1];
    this.UF[38] = params.camFwd[2];
    this.UF[39] = cl(params.spotlightIntensity, 0, 1);

    this.UF[40] = params.camRight[0] * TAN_HALF_FOV * aspect;
    this.UF[41] = params.camRight[1] * TAN_HALF_FOV * aspect;
    this.UF[42] = params.camRight[2] * TAN_HALF_FOV * aspect;
    this.UF[43] = 0;

    this.UF[44] = params.camUp[0] * TAN_HALF_FOV;
    this.UF[45] = params.camUp[1] * TAN_HALF_FOV;
    this.UF[46] = params.camUp[2] * TAN_HALF_FOV;
    this.UF[47] = 0;

    this.UF[51] = T.rays;
    this.UF[52] = this.renderW / this.canvasW;
    this.UF[53] = this.renderH / this.canvasH;

    this.UF[56] = params.rayK ?? 1.0;
    this.UF[57] = params.bloomK ?? 1.0;
    this.UF[58] = cl(params.astrolabeAwake, 0, 1);
    this.UF[59] = params.awakenedMask;

    this.UF[60] = params.sonarOrigin[0];
    this.UF[61] = params.sonarOrigin[1];
    this.UF[62] = params.sonarOrigin[2];
    this.UF[63] = params.sonarRadius;

    this.updateShadowMatrixIfNeeded(params.camPos, params.sunDir);
    this.computeVP(params.camPos, params.camFwd, params.camRight, params.camUp);
    const nv = this.cullChunks(params.camPos);

    this.updateDynamicInstances(params.timeSec, params.astrolabeAwake, params.awakenedMask);
    device.queue.writeBuffer(this.ubuf, 0, this.UF);

    const activeFish = Math.min(T.fish, MAX_BOIDS);
    if (!params.skipBoidsStep) {
      this.simF[0] = cl(params.dtSec, 0.001, 0.05);
      this.simF[1] = activeFish;
      this.simF[2] = params.timeSec;
      this.simF[3] = params.sonarRadius >= 0 ? 1 : 0;
      device.queue.writeBuffer(this.simBuf, 0, this.simF);
    }

    const enc = device.createCommandEncoder({ label: 'FrameEncoder' });

    // 1. Compute Boids pass
    let sceneBindIdx = this.boidPing;
    if (!params.skipBoidsStep) {
      const cpass = enc.beginComputePass({ label: 'ComputeBoidsPass' });
      cpass.setPipeline(this.pBoids);
      cpass.setBindGroup(0, this.bgBoids[this.boidPing]);
      cpass.dispatchWorkgroups(Math.ceil(activeFish / 64));
      cpass.end();
      sceneBindIdx = 1 - this.boidPing;
      this.boidPing = sceneBindIdx;
    }

    const { cDraw, meshDefs, stats } = this.world;
    const nCh = stats.draws;

    // 2. Sliding Directional Shadow Map (only when anchor moved >12m or sun changed)
    if (this.shadowDirty) {
      this.shadowDirty = false;
      const shPass = enc.beginRenderPass(this.pasShadow);
      shPass.setPipeline(this.pShadow);
      shPass.setBindGroup(0, this.bgShadow);
      shPass.setVertexBuffer(0, this.vbuf);
      shPass.setVertexBuffer(1, this.instBuf);
      shPass.setIndexBuffer(this.ibuf, 'uint32');
      for (let c = 0; c < nCh; c++) {
        const o = c * 4;
        shPass.drawIndexed(cDraw[o + 1], cDraw[o + 2], cDraw[o], 0, cDraw[o + 3]);
      }
      shPass.end();
    }

    // 3. Depth Prepass
    {
      const prePass = enc.beginRenderPass(this.pasPre);
      prePass.setViewport(0, 0, this.renderW, this.renderH, 0, 1);
      prePass.setScissorRect(0, 0, this.renderW, this.renderH);
      prePass.setPipeline(this.pPre);
      prePass.setBindGroup(0, this.bgScene[sceneBindIdx]);
      prePass.setVertexBuffer(0, this.vbuf);
      prePass.setVertexBuffer(1, this.instBuf);
      prePass.setIndexBuffer(this.ibuf, 'uint32');
      for (let k = 0; k < nv; k++) {
        const o = this.visChunks[k] * 4;
        prePass.drawIndexed(cDraw[o + 1], cDraw[o + 2], cDraw[o], 0, cDraw[o + 3]);
      }
      prePass.end();
    }

    // 4. Main HDR Forward Pass
    {
      const fwdPass = enc.beginRenderPass(this.pasFwd);
      fwdPass.setViewport(0, 0, this.renderW, this.renderH, 0, 1);
      fwdPass.setScissorRect(0, 0, this.renderW, this.renderH);
      fwdPass.setBindGroup(0, this.bgScene[sceneBindIdx]);
      fwdPass.setVertexBuffer(0, this.vbuf);
      fwdPass.setVertexBuffer(1, this.instBuf);
      fwdPass.setIndexBuffer(this.ibuf, 'uint32');

      fwdPass.setPipeline(this.pStat);
      for (let k = 0; k < nv; k++) {
        const o = this.visChunks[k] * 4;
        fwdPass.drawIndexed(cDraw[o + 1], cDraw[o + 2], cDraw[o], 0, cDraw[o + 3]);
      }

      const mKelp = meshDefs.kelp;
      const mTuft = meshDefs.tuft;
      const mFish = meshDefs.fish;
      const mManta = meshDefs.manta;

      fwdPass.setPipeline(this.pVeg);
      fwdPass.drawIndexed(mKelp.n, T.kelp, mKelp.fi, 0, stats.kelpStart);
      fwdPass.drawIndexed(mTuft.n, T.tuft, mTuft.fi, 0, stats.tuftStart);

      fwdPass.setPipeline(this.pFish);
      fwdPass.drawIndexed(mFish.n, activeFish, mFish.fi, 0, 0);

      fwdPass.setPipeline(this.pManta);
      fwdPass.drawIndexed(mManta.n, Math.min(8, MANTAS.length), mManta.fi, 0, 0);

      fwdPass.setPipeline(this.pSky);
      fwdPass.draw(3);

      fwdPass.setPipeline(this.pSnow);
      fwdPass.draw(6, T.snow);

      fwdPass.setPipeline(this.pBub);
      fwdPass.draw(6, T.bub);

      fwdPass.end();
    }

    // 5. Volumetric God-Rays + Spotlight Scatter
    if (this.bgRays) {
      const rPass = enc.beginRenderPass(this.pasRays);
      rPass.setPipeline(this.pRays);
      rPass.setBindGroup(0, this.bgRays);
      rPass.draw(3);
      rPass.end();
    }

    // 6. 5-Mip Bloom Downsample & Upsample
    if (this.bgDown0 && this.bgComp) {
      const d0 = enc.beginRenderPass(this.pasDown[0]);
      d0.setPipeline(this.pDown0);
      d0.setBindGroup(0, this.bgDown0);
      d0.draw(3);
      d0.end();

      for (let i = 1; i < T.bloom; i++) {
        const bg = this.bgDown[i];
        if (!bg) continue;
        const dp = enc.beginRenderPass(this.pasDown[i]);
        dp.setPipeline(this.pDown);
        dp.setBindGroup(0, bg);
        dp.draw(3);
        dp.end();
      }

      for (let i = T.bloom - 2; i >= 0; i--) {
        const bg = this.bgUp[i];
        if (!bg) continue;
        const up = enc.beginRenderPass(this.pasUp[i]);
        up.setPipeline(this.pUp);
        up.setBindGroup(0, bg);
        up.draw(3);
        up.end();
      }
    }

    // 7. Composite to Swapchain
    const colorAttach = (this.pasComp.colorAttachments as GPURenderPassColorAttachment[])[0];
    colorAttach.view = context.getCurrentTexture().createView();
    if (this.bgComp) {
      const cPass = enc.beginRenderPass(this.pasComp);
      cPass.setPipeline(this.pComp);
      cPass.setBindGroup(0, this.bgComp);
      cPass.draw(3);
      cPass.end();
    }

    // 8. GPU Timestamp Readback Ring
    let usedSlot = -1;
    if (this.qs && this.tsRes && (this.frameNo & 15) === 0) {
      const s = this.tsSlot;
      if (this.tsPend[s] === 0) {
        enc.resolveQuerySet(this.qs, 0, 2, this.tsRes, 0);
        enc.copyBufferToBuffer(this.tsRes, 0, this.tsBuf[s], 0, 16);
        usedSlot = s;
        this.tsSlot = (s + 1) % TIMESTAMP_RING;
      }
    }

    device.queue.submit([enc.finish()]);

    if (usedSlot >= 0) {
      const slot = usedSlot;
      const buf = this.tsBuf[slot];
      this.tsPend[slot] = 1;
      void buf
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          if (this.destroyed) return;
          const range = new BigUint64Array(buf.getMappedRange());
          const ms = Number(range[1] - range[0]) / 1e6;
          buf.unmap();
          this.tsPend[slot] = 0;
          this.telemetry.recordGpuTimestamp(ms);
        })
        .catch(() => {
          this.tsPend[slot] = 0;
        });
    }

    this.frameNo++;
    this.telemetry.recordFrame({
      rafDeltaMs: params.rafDeltaMs,
      drawCalls: nv,
      drsScale: this.rscale,
      renderWidth: this.renderW,
      renderHeight: this.renderH,
      canvasWidth: this.canvasW,
      canvasHeight: this.canvasH,
      tier: this.tier,
      activeBoidCount: activeFish,
    });
    this.updateDrs(params.rafDeltaMs);
  }

  captureDataUrl(params: RenderFrameParams): string | null {
    if (this.destroyed) return null;
    this.render({ ...params, skipBoidsStep: true });
    return (this.gpu.context.canvas as HTMLCanvasElement).toDataURL('image/png');
  }

  capturePngBlob(params: RenderFrameParams): Promise<Blob | null> {
    if (this.destroyed) return Promise.resolve(null);
    this.render({ ...params, skipBoidsStep: true });
    const canvas = this.gpu.context.canvas as HTMLCanvasElement;
    return new Promise((resolve) => {
      try {
        canvas.toBlob((blob) => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hdrTex?.destroy();
    this.depTex?.destroy();
    this.rayTex?.destroy();
    this.blmTex?.destroy();
    this.shadowTex.destroy();
    this.gridTex.destroy();
    this.ubuf.destroy();
    this.simBuf.destroy();
    this.vbuf.destroy();
    this.ibuf.destroy();
    this.instBuf.destroy();
    this.lightBuf.destroy();
    this.boidBufs[0].destroy();
    this.boidBufs[1].destroy();
    this.qs?.destroy();
    this.tsRes?.destroy();
    for (const b of this.tsBuf) {
      b.destroy();
    }
  }
}
