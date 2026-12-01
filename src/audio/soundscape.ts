import { cl, mix } from '../core/math';

export interface NearestInteractableOffset {
  dist: number;
  pan: number;
}

export class AbyssalSoundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;

  private depthLowpassA: BiquadFilterNode | null = null;
  private depthLowpassB: BiquadFilterNode | null = null;
  private hydroNoiseGain: GainNode | null = null;
  private thrusterFilter: BiquadFilterNode | null = null;
  private thrusterGain: GainNode | null = null;

  private subOscA: OscillatorNode | null = null;
  private subOscB: OscillatorNode | null = null;
  private subGain: GainNode | null = null;

  private proxOscA: OscillatorNode | null = null;
  private proxOscB: OscillatorNode | null = null;
  private proxPanner: StereoPannerNode | null = null;
  private proxGain: GainNode | null = null;

  private masterVolume = 0.7;
  private muted = false;
  private initialized = false;
  private leviathanCooldown = 26;

  isInitialized(): boolean {
    return this.initialized;
  }

  isMuted(): boolean {
    return this.muted;
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = cl(vol, 0, 1);
    this.syncMasterGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  async resume(): Promise<void> {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore gesture race
      }
    }
    this.syncMasterGain();
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.masterVolume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
  }

  private createPinkBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let brown = 0;
      let seed = 1337 + ch * 9719;
      const rand = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 4294967296) * 2 - 1;
      };
      for (let i = 0; i < length; i++) {
        const white = rand();
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        const pink = (b0 + b1 + b2 + white * 0.1848) * 0.11;
        brown = (brown + white * 0.025) * 0.985;
        data[i] = cl(pink * 0.55 + brown * 0.75, -1, 1);
      }
      // Crossfade loop ends for seamless playback
      const fadeLen = Math.min(2048, length >> 4);
      for (let i = 0; i < fadeLen; i++) {
        const t = i / fadeLen;
        data[i] = mix(data[length - fadeLen + i], data[i], t);
      }
    }
    return buffer;
  }

  private createUnderwaterImpulse(ctx: AudioContext, durationSec = 2.4): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      let seed = 4099 + ch * 7919;
      const rand = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 4294967296) * 2 - 1;
      };
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.35) * (1 - Math.exp(-t * 60));
        const raw = rand() * env;
        lp = mix(lp, raw, 0.18);
        data[i] = lp * 0.65;
      }
    }
    return impulse;
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.25;

    const dry = ctx.createGain();
    dry.gain.value = 0.85;

    const wet = ctx.createGain();
    wet.gain.value = 0.42;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createUnderwaterImpulse(ctx, 2.4);

    dry.connect(compressor);
    convolver.connect(wet);
    wet.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    // 1. Hydrophone Ambient Bed (Noise -> Dual-stage depth lowpass)
    const noiseBuf = this.createPinkBrownNoiseBuffer(ctx, 6);
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const lpA = ctx.createBiquadFilter();
    lpA.type = 'lowpass';
    lpA.frequency.value = 420;
    lpA.Q.value = 0.7;

    const lpB = ctx.createBiquadFilter();
    lpB.type = 'lowpass';
    lpB.frequency.value = 420;
    lpB.Q.value = 0.7;

    const hydroGain = ctx.createGain();
    hydroGain.gain.value = 0.22;

    noiseSrc.connect(lpA);
    lpA.connect(lpB);
    lpB.connect(hydroGain);
    hydroGain.connect(dry);
    hydroGain.connect(convolver);
    noiseSrc.start();

    // 2. Thruster cavitation hiss (Noise -> Bandpass/Lowpass proportional to speed)
    const thrustSrc = ctx.createBufferSource();
    thrustSrc.buffer = noiseBuf;
    thrustSrc.loop = true;

    const thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = 'bandpass';
    thrustFilter.frequency.value = 190;
    thrustFilter.Q.value = 0.85;

    const thrustGain = ctx.createGain();
    thrustGain.gain.value = 0.0;

    thrustSrc.connect(thrustFilter);
    thrustFilter.connect(thrustGain);
    thrustGain.connect(dry);
    thrustGain.connect(convolver);
    thrustSrc.start();

    // 3. Pressure Sub-Bass Drone (46Hz sine + 69Hz soft triangle)
    const subA = ctx.createOscillator();
    subA.type = 'sine';
    subA.frequency.value = 46;

    const subB = ctx.createOscillator();
    subB.type = 'triangle';
    subB.frequency.value = 69;

    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 115;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.06;

    subA.connect(subFilter);
    subB.connect(subFilter);
    subFilter.connect(subGain);
    subGain.connect(dry);
    subA.start();
    subB.start();

    // 4. Proximity Harmonic Resonance (spatialized pentatonic hum)
    const proxA = ctx.createOscillator();
    proxA.type = 'sine';
    proxA.frequency.value = 261.63; // C4

    const proxB = ctx.createOscillator();
    proxB.type = 'sine';
    proxB.frequency.value = 392.0; // G4

    const proxGain = ctx.createGain();
    proxGain.gain.value = 0;

    const proxPan = ctx.createStereoPanner();
    proxPan.pan.value = 0;

    proxA.connect(proxGain);
    proxB.connect(proxGain);
    proxGain.connect(proxPan);
    proxPan.connect(dry);
    proxPan.connect(convolver);
    proxA.start();
    proxB.start();

    this.masterGain = master;
    this.dryGain = dry;
    this.wetGain = wet;
    this.convolver = convolver;
    this.depthLowpassA = lpA;
    this.depthLowpassB = lpB;
    this.hydroNoiseGain = hydroGain;
    this.thrusterFilter = thrustFilter;
    this.thrusterGain = thrustGain;
    this.subOscA = subA;
    this.subOscB = subB;
    this.subGain = subGain;
    this.proxOscA = proxA;
    this.proxOscB = proxB;
    this.proxPanner = proxPan;
    this.proxGain = proxGain;
    this.initialized = true;
  }

  update(
    dt: number,
    depthY: number,
    speed: number,
    nearestInteractableOffset: NearestInteractableOffset | null,
  ): void {
    if (!this.ctx || !this.initialized) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;

    // Depth-dependent lowpass cutoff: +60m -> 640Hz, -95m -> 110Hz
    const depthNorm = cl((depthY - -95) / (60 - -95), 0, 1);
    const cutoff = mix(110, 640, depthNorm);
    this.depthLowpassA?.frequency.setTargetAtTime(cutoff, now, 0.15);
    this.depthLowpassB?.frequency.setTargetAtTime(cutoff * 1.12, now, 0.15);

    // Deeper abyss enhances pressure sub-bass slightly
    const abyssRatio = cl((-depthY) / 95, 0, 1);
    this.subGain?.gain.setTargetAtTime(mix(0.045, 0.11, abyssRatio), now, 0.2);
    this.hydroNoiseGain?.gain.setTargetAtTime(mix(0.16, 0.24, depthNorm), now, 0.2);

    // Thruster cavitation hiss proportional to diver speed
    const spdNorm = cl(speed / 28, 0, 1);
    this.thrusterGain?.gain.setTargetAtTime(spdNorm * spdNorm * 0.14, now, 0.08);
    this.thrusterFilter?.frequency.setTargetAtTime(mix(140, 440, spdNorm), now, 0.08);

    // Spatial proximity crystal/conduit harmonic hum within 35m
    if (nearestInteractableOffset && nearestInteractableOffset.dist < 35) {
      const proxStrength = Math.pow(cl(1 - nearestInteractableOffset.dist / 35, 0, 1), 1.6);
      this.proxGain?.gain.setTargetAtTime(proxStrength * 0.055, now, 0.12);
      this.proxPanner?.pan.setTargetAtTime(cl(nearestInteractableOffset.pan, -1, 1), now, 0.1);
    } else {
      this.proxGain?.gain.setTargetAtTime(0, now, 0.18);
    }

    // Periodic Leviathan call when deeper than -20m
    if (depthY < -20) {
      this.leviathanCooldown -= dt;
      if (this.leviathanCooldown <= 0) {
        this.playLeviathanCall();
        this.leviathanCooldown = 28 + Math.random() * 17;
      }
    }
  }

  playSonarPing(): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;

    const oscMain = this.ctx.createOscillator();
    const oscFifth = this.ctx.createOscillator();
    const gainMain = this.ctx.createGain();
    const gainFifth = this.ctx.createGain();

    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(1320, now);
    oscMain.frequency.exponentialRampToValueAtTime(880, now + 0.55);

    oscFifth.type = 'sine';
    oscFifth.frequency.setValueAtTime(1980, now);
    oscFifth.frequency.exponentialRampToValueAtTime(1320, now + 0.55);

    gainMain.gain.setValueAtTime(0.0001, now);
    gainMain.gain.exponentialRampToValueAtTime(0.2, now + 0.014);
    gainMain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

    gainFifth.gain.setValueAtTime(0.0001, now);
    gainFifth.gain.exponentialRampToValueAtTime(0.07, now + 0.018);
    gainFifth.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    oscMain.connect(gainMain);
    oscFifth.connect(gainFifth);
    gainMain.connect(this.dryGain);
    gainMain.connect(this.convolver);
    gainFifth.connect(this.convolver);

    oscMain.start(now);
    oscFifth.start(now);
    oscMain.stop(now + 1.5);
    oscFifth.stop(now + 1.25);
  }

  playSpotlightToggle(on: boolean): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 420 : 310, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 780 : 170, now + 0.045);

    filter.type = 'bandpass';
    filter.frequency.value = on ? 950 : 620;
    filter.Q.value = 2.2;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.13, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.dryGain);
    gain.connect(this.convolver);

    osc.start(now);
    osc.stop(now + 0.09);
  }

  playSteleDecoded(): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;
    // Ascending Atlantean Lydian/Pentatonic chime (C5, D5, F#5, G5, B5)
    const notes = [523.25, 587.33, 739.99, 783.99, 987.77];

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.dryGain || !this.convolver) return;
      const t0 = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.15);

      osc.connect(gain);
      gain.connect(this.dryGain);
      gain.connect(this.convolver);
      osc.start(t0);
      osc.stop(t0 + 1.25);
    });
  }

  playConduitAwakened(): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;

    // Deep bronze bell strike + rising harmonic shimmer
    const bellPartials = [130.81, 196.0, 293.66, 392.0, 587.33];
    bellPartials.forEach((freq, idx) => {
      if (!this.ctx || !this.dryGain || !this.convolver) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.006, now + 2.4);

      const peak = 0.14 / (idx + 1);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);

      osc.connect(gain);
      gain.connect(this.dryGain);
      gain.connect(this.convolver);
      osc.start(now);
      osc.stop(now + 2.7);
    });
  }

  playAstrolabeAwakened(): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;
    // Majestic multi-voice orichalcum swell: C2 - G2 - D3 - E3 - B3 - F#4
    const chord = [65.41, 98.0, 146.83, 164.81, 246.94, 369.99];

    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.dryGain || !this.convolver) return;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = idx < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq * 0.994, now);
      osc.frequency.linearRampToValueAtTime(freq, now + 1.2);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(1600, now + 1.6);
      filter.frequency.exponentialRampToValueAtTime(480, now + 4.8);

      const amp = idx < 2 ? 0.09 : 0.065;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(amp, now + 0.75 + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.2);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.dryGain);
      gain.connect(this.convolver);

      osc.start(now);
      osc.stop(now + 5.4);
    });
  }

  playLeviathanCall(): void {
    if (!this.ctx || !this.dryGain || !this.convolver || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const panner = this.ctx.createStereoPanner();
    const gain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 1.7);
    osc.frequency.exponentialRampToValueAtTime(72, now + 3.4);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(190, now);
    overtone.frequency.exponentialRampToValueAtTime(116, now + 1.7);
    overtone.frequency.exponentialRampToValueAtTime(144, now + 3.4);

    lp.type = 'lowpass';
    lp.frequency.value = 260;

    panner.pan.value = (Math.random() - 0.5) * 0.85;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);

    osc.connect(lp);
    overtone.connect(lp);
    lp.connect(gain);
    gain.connect(panner);
    panner.connect(this.dryGain);
    panner.connect(this.convolver);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 4.0);
    overtone.stop(now + 4.0);
  }

  dispose(): void {
    const nodes: Array<AudioNode | null> = [
      this.subOscA,
      this.subOscB,
      this.proxOscA,
      this.proxOscB,
      this.depthLowpassA,
      this.depthLowpassB,
      this.hydroNoiseGain,
      this.thrusterFilter,
      this.thrusterGain,
      this.subGain,
      this.proxPanner,
      this.proxGain,
      this.convolver,
      this.dryGain,
      this.wetGain,
      this.masterGain,
    ];
    try {
      this.subOscA?.stop();
      this.subOscB?.stop();
      this.proxOscA?.stop();
      this.proxOscB?.stop();
    } catch {
      // already stopped
    }
    for (const n of nodes) {
      try {
        n?.disconnect();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.initialized = false;
  }
}
