export type QualityTier = 0 | 1 | 2;

export interface GPUContext {
  adapter: GPUAdapter;
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  hasTimestamps: boolean;
  isFallback: boolean;
  tier: QualityTier;
  adapterDescription: string;
  maxTextureDimension2D: number;
  destroy(): void;
}

export interface GPUInitOptions {
  canvas: HTMLCanvasElement;
  forcedTier?: QualityTier;
  disableTimestamps?: boolean;
  onLost?: (info: GPUDeviceLostInfo) => void;
  onUncapturedError?: (error: GPUError) => void;
}

export class GPUInitError extends Error {
  readonly title: string;
  readonly detail: string;

  constructor(title: string, detail: string) {
    super(`${title}: ${detail}`);
    this.name = 'GPUInitError';
    this.title = title;
    this.detail = detail;
  }
}

function describeAdapter(adapter: GPUAdapter): { desc: string; isFallback: boolean } {
  const info = adapter.info ?? ({} as GPUAdapterInfo);
  const parts = [info.vendor, info.architecture, info.device, info.description]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  const desc = parts.join(' ').trim() || 'WebGPU Adapter';
  const legacyFallback = Boolean((adapter as unknown as { isFallbackAdapter?: boolean }).isFallbackAdapter);
  const isFallback = legacyFallback || /swiftshader|llvmpipe|software|basic render/i.test(desc);
  return { desc, isFallback };
}

function classifyTier(desc: string, isFallback: boolean): QualityTier {
  const lower = desc.toLowerCase();
  const isMobile = /android|iphone|ipad|mobile/i.test(navigator.userAgent);
  if (isMobile || isFallback || /swiftshader|llvmpipe|software|basic render/.test(lower)) {
    return 0;
  }
  if (/intel|uhd|iris|adreno|mali/.test(lower) && !/arc/.test(lower)) {
    return 1;
  }
  return 2;
}

async function acquireAdapter(): Promise<GPUAdapter | null> {
  if (!navigator.gpu) {
    return null;
  }
  const attempts: Array<GPURequestAdapterOptions | undefined> = [
    { powerPreference: 'high-performance' },
    undefined,
    { forceFallbackAdapter: true },
  ];
  for (const opts of attempts) {
    try {
      const adapter = await navigator.gpu.requestAdapter(opts);
      if (adapter) {
        return adapter;
      }
    } catch {
      // Continue through fallback sequence
    }
  }
  return null;
}

export async function initGPUContext(options: GPUInitOptions): Promise<GPUContext> {
  if (!('gpu' in navigator) || !navigator.gpu) {
    throw new GPUInitError(
      'WebGPU Unavailable',
      'This browser or runtime does not expose navigator.gpu. Use a modern WebGPU-enabled Chromium, Edge, or Safari browser.',
    );
  }

  const adapter = await acquireAdapter();
  if (!adapter) {
    throw new GPUInitError(
      'No GPU Adapter Found',
      'WebGPU is present, but no hardware or software graphics adapter could be acquired.',
    );
  }

  const { desc, isFallback } = describeAdapter(adapter);
  const hasTimestamps = !isFallback && !options.disableTimestamps && adapter.features.has('timestamp-query');
  let device: GPUDevice;
  try {
    device = await adapter.requestDevice({
      requiredFeatures: hasTimestamps ? ['timestamp-query'] : [],
    });
  } catch (err) {
    throw new GPUInitError(
      'Could Not Start GPU Device',
      err instanceof Error ? err.message : String(err),
    );
  }

  let disposed = false;

  const onUncaptured = (event: Event): void => {
    const gpuEvent = event as GPUUncapturedErrorEvent;
    if (gpuEvent.error) {
      options.onUncapturedError?.(gpuEvent.error);
    }
  };
  device.addEventListener('uncapturederror', onUncaptured);

  void device.lost.then((info) => {
    if (!disposed && info.reason !== 'destroyed') {
      options.onLost?.(info);
    }
  });

  const context = options.canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    throw new GPUInitError(
      'Canvas Context Unavailable',
      'Failed to acquire a WebGPU rendering context from the target canvas.',
    );
  }

  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({
    device,
    format,
    alphaMode: 'opaque',
  });

  const tier = options.forcedTier ?? classifyTier(desc, isFallback);

  return {
    adapter,
    device,
    context,
    format,
    hasTimestamps,
    isFallback,
    tier,
    adapterDescription: desc,
    maxTextureDimension2D: device.limits.maxTextureDimension2D,
    destroy(): void {
      if (disposed) return;
      disposed = true;
      device.removeEventListener('uncapturederror', onUncaptured);
      try {
        context.unconfigure();
      } catch {
        // Ignore unconfigure failures on already-lost contexts
      }
      device.destroy();
    },
  };
}

export async function createShaderModuleChecked(
  device: GPUDevice,
  label: string,
  code: string,
  onError?: (formatted: string) => void,
): Promise<GPUShaderModule> {
  const mod = device.createShaderModule({ label, code });
  const info = await mod.getCompilationInfo();
  const errors: string[] = [];

  for (const msg of info.messages) {
    const loc = `${msg.lineNum}:${msg.linePos}`;
    const line = `[WGSL:${label}] ${msg.type.toUpperCase()} ${loc} ${msg.message}`;
    if (msg.type === 'error') {
      errors.push(line);
      console.error(line);
    } else if (msg.type === 'warning') {
      console.warn(line);
    }
  }

  if (errors.length > 0) {
    const formatted = errors.join('\n');
    onError?.(formatted);
    throw new Error(`Shader compilation failed for "${label}":\n${formatted}`);
  }

  return mod;
}
