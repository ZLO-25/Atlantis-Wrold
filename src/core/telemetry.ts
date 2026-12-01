import type { QualityTier } from './gpuContext';

export interface TelemetrySnapshot {
  fps: number;
  rafMs: number;
  gpuMs: number;
  gpuMsEma: number;
  hasGpuTimestamps: boolean;
  drawCalls: number;
  totalChunks: number;
  verts: number;
  tris: number;
  drsScale: number;
  renderWidth: number;
  renderHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  tier: QualityTier;
  recoveryCount: number;
  adapterDescription: string;
  activeBoidCount: number;
  workerBuildMs: number;
}

export class TelemetryTracker {
  private readonly rafRing = new Float32Array(32);
  private rafIdx = 0;
  private rafFilled = 0;

  private fps = 60;
  private rafMs = 16.67;
  private gpuMs = 0;
  private gpuMsEma = 8;
  private gpuSampleReceived = false;

  private hasGpuTimestamps = false;
  private drawCalls = 0;
  private totalChunks = 0;
  private verts = 0;
  private tris = 0;
  private drsScale = 1;
  private renderWidth = 0;
  private renderHeight = 0;
  private canvasWidth = 0;
  private canvasHeight = 0;
  private tier: QualityTier = 2;
  private recoveryCount = 0;
  private adapterDescription = 'WebGPU Adapter';
  private activeBoidCount = 0;
  private workerBuildMs = 0;

  setStaticInfo(info: {
    hasGpuTimestamps: boolean;
    totalChunks: number;
    verts: number;
    tris: number;
    tier: QualityTier;
    adapterDescription: string;
    activeBoidCount: number;
    workerBuildMs: number;
  }): void {
    this.hasGpuTimestamps = info.hasGpuTimestamps;
    this.totalChunks = info.totalChunks;
    this.verts = info.verts;
    this.tris = info.tris;
    this.tier = info.tier;
    this.adapterDescription = info.adapterDescription;
    this.activeBoidCount = info.activeBoidCount;
    this.workerBuildMs = info.workerBuildMs;
  }

  recordFrame(params: {
    rafDeltaMs: number;
    drawCalls: number;
    drsScale: number;
    renderWidth: number;
    renderHeight: number;
    canvasWidth: number;
    canvasHeight: number;
    tier: QualityTier;
    activeBoidCount: number;
  }): void {
    const dtMs = Math.max(0.1, Math.min(params.rafDeltaMs, 250));
    this.rafRing[this.rafIdx] = dtMs;
    this.rafIdx = (this.rafIdx + 1) & 31;
    if (this.rafFilled < 32) {
      this.rafFilled++;
    }

    let sum = 0;
    for (let i = 0; i < this.rafFilled; i++) {
      sum += this.rafRing[i];
    }
    const avgMs = sum / this.rafFilled;
    this.rafMs = dtMs;
    this.fps = 1000 / Math.max(avgMs, 0.1);

    if (!this.gpuSampleReceived) {
      this.gpuMsEma += (dtMs - this.gpuMsEma) * 0.1;
    }

    this.drawCalls = params.drawCalls;
    this.drsScale = params.drsScale;
    this.renderWidth = params.renderWidth;
    this.renderHeight = params.renderHeight;
    this.canvasWidth = params.canvasWidth;
    this.canvasHeight = params.canvasHeight;
    this.tier = params.tier;
    this.activeBoidCount = params.activeBoidCount;
  }

  recordGpuTimestamp(ms: number): void {
    if (!(ms > 0 && ms < 1000)) return;
    this.gpuMs = ms;
    if (!this.gpuSampleReceived) {
      this.gpuMsEma = ms;
      this.gpuSampleReceived = true;
    } else {
      this.gpuMsEma += (ms - this.gpuMsEma) * 0.1;
    }
  }

  incrementRecoveryCount(): void {
    this.recoveryCount++;
  }

  setRecoveryCount(count: number): void {
    this.recoveryCount = count;
  }

  getEmaMs(): number {
    return this.gpuMsEma;
  }

  hasRealGpuTimestamps(): boolean {
    return this.gpuSampleReceived;
  }

  snapshot(): TelemetrySnapshot {
    return {
      fps: this.fps,
      rafMs: this.rafMs,
      gpuMs: this.gpuMs,
      gpuMsEma: this.gpuMsEma,
      hasGpuTimestamps: this.hasGpuTimestamps,
      drawCalls: this.drawCalls,
      totalChunks: this.totalChunks,
      verts: this.verts,
      tris: this.tris,
      drsScale: this.drsScale,
      renderWidth: this.renderWidth,
      renderHeight: this.renderHeight,
      canvasWidth: this.canvasWidth,
      canvasHeight: this.canvasHeight,
      tier: this.tier,
      recoveryCount: this.recoveryCount,
      adapterDescription: this.adapterDescription,
      activeBoidCount: this.activeBoidCount,
      workerBuildMs: this.workerBuildMs,
    };
  }
}
