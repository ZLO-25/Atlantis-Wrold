import './styles/tokens.css';
import './styles/ui.css';

import { AbyssalSoundscape } from './audio/soundscape';
import { type GPUContext, GPUInitError, type QualityTier, initGPUContext } from './core/gpuContext';
import { cl, crossv, nrmz } from './core/math';
import { AtlantisRenderer, TIERS } from './core/renderer';
import { TelemetryTracker } from './core/telemetry';
import { CONDUIT_LORE, STELE_LORE } from './gameplay/loreData';
import {
  DiveController,
  findNearestManta,
  getTourCamera,
} from './gameplay/physics';
import { QuestStateMachine } from './gameplay/questState';
import {
  LOCALES,
  type Locale,
  type LocaleDict,
  getSavedLocale,
  saveLocale,
} from './i18n/locales';
import { FallbackAtlasView } from './ui/fallbackView';
import { VisorHUD } from './ui/hud';
import { ModalController } from './ui/modals';
import { PhotoModeController } from './ui/photoMode';
import { DISTRICTS, type DistrictId, TOUR_DURATION_SEC, TOUR_POSES } from './world/landmarks';
import { type BuildPhase, type WorldData, buildWorldData } from './world/sceneBuilder';
import type { WorldWorkerMessage } from './worker/world.worker';

type AppMode = 'title' | 'explore' | 'tour' | 'photo' | 'fallback';

interface AtlantisWindowBridge {
  getState: () => {
    mode: AppMode;
    locale: Locale;
    pos: [number, number, number];
    yaw: number;
    pitch: number;
    district: DistrictId | null;
    progress: ReturnType<QuestStateMachine['getProgress']>;
    telemetry: ReturnType<TelemetryTracker['snapshot']>;
    recoveryCount: number;
    stats: WorldData['stats'] | null;
  };
  captureFrameDataUrl: () => string | null;
}

declare global {
  interface Window {
    __atlantis?: AtlantisWindowBridge;
  }
}

interface ParsedUrlFlags {
  fly: boolean;
  forcedTier?: QualityTier;
  forcedPose?: number;
  forcedScale?: number;
  fixedTime?: number;
  maxFrames: number;
  hideHud: boolean;
  disableTimestamps: boolean;
  noWebGpu: boolean;
  lang?: Locale;
  forcedW?: number;
  forcedH?: number;
}

function parseUrlFlags(): ParsedUrlFlags {
  const sp = new URLSearchParams(window.location.search);
  const num = (key: string): number | undefined => {
    if (!sp.has(key)) return undefined;
    const v = Number(sp.get(key));
    return Number.isFinite(v) ? v : undefined;
  };

  const qRaw = num('q');
  const forcedTier =
    qRaw !== undefined ? (cl(Math.round(qRaw), 0, 2) as QualityTier) : undefined;

  const poseRaw = num('pose');
  const forcedPose =
    poseRaw !== undefined ? cl(Math.round(poseRaw), 0, TOUR_POSES.length - 1) : undefined;

  const scaleRaw = num('scale');
  const forcedScale = scaleRaw !== undefined ? cl(scaleRaw, 0.25, 1) : undefined;

  const langParam = sp.get('lang');
  const lang: Locale | undefined =
    langParam === 'zh-TW' || langParam === 'en' ? langParam : undefined;

  return {
    fly: sp.get('fly') === '1',
    forcedTier,
    forcedPose,
    forcedScale,
    fixedTime: num('t'),
    maxFrames: Math.max(0, Math.round(num('frames') ?? 0)),
    hideHud: sp.get('hud') === '0',
    disableTimestamps: sp.get('nots') === '1',
    noWebGpu: sp.get('nowebgpu') === '1',
    lang,
    forcedW: num('w'),
    forcedH: num('h'),
  };
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
}

async function loadWorldInWorker(
  onProgress: (phase: BuildPhase, pct: number, depthMeters: number) => void,
): Promise<{ world: WorldData; buildMs: number }> {
  const t0 = performance.now();

  if (typeof Worker !== 'undefined') {
    try {
      const world = await new Promise<WorldData>((resolve, reject) => {
        const worker = new Worker(new URL('./worker/world.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onmessage = (ev: MessageEvent<WorldWorkerMessage>) => {
          const msg = ev.data;
          if (msg.type === 'progress') {
            onProgress(msg.phase, msg.pct, msg.depthMeters);
          } else if (msg.type === 'ready') {
            worker.terminate();
            resolve(msg.world);
          } else if (msg.type === 'error') {
            worker.terminate();
            reject(new Error(msg.message));
          }
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(err instanceof ErrorEvent ? new Error(err.message) : new Error('World worker error'));
        };
        worker.postMessage({ cmd: 'build' });
      });
      return { world, buildMs: performance.now() - t0 };
    } catch (err) {
      console.warn('Worker build failed, falling back to synchronous world build:', err);
    }
  }

  const world = buildWorldData(onProgress);
  return { world, buildMs: performance.now() - t0 };
}

async function bootstrap(): Promise<void> {
  const flags = parseUrlFlags();
  let locale: Locale = flags.lang ?? getSavedLocale();
  let dict: LocaleDict = LOCALES[locale];

  const canvas = getEl<HTMLCanvasElement>('c');
  const titleOverlay = getEl<HTMLElement>('title-overlay');
  const titleLangBtn = getEl<HTMLButtonElement>('title-lang-btn');
  const titleSub = getEl<HTMLElement>('title-sub');
  const titleHeading = getEl<HTMLElement>('title-heading');
  const titleTagline = getEl<HTMLElement>('title-tagline');
  const btnDiveIn = getEl<HTMLButtonElement>('btn-dive-in');
  const btnTour = getEl<HTMLButtonElement>('btn-tour');
  const btnTitleSettings = getEl<HTMLButtonElement>('btn-title-settings');
  const loadingPhaseEl = getEl<HTMLElement>('loading-phase');
  const loadingPctEl = getEl<HTMLElement>('loading-pct');
  const loadingFillEl = getEl<HTMLElement>('loading-fill');
  const titleFooterHint = getEl<HTMLElement>('title-footer-hint');

  const hudRoot = getEl<HTMLElement>('hud-root');
  const touchRoot = getEl<HTMLElement>('touch-controls');
  const toastStack = getEl<HTMLElement>('toast-stack');
  const modalBackdrop = getEl<HTMLElement>('modal-backdrop');
  const photoOverlay = getEl<HTMLElement>('photo-overlay');
  const recoveryBanner = getEl<HTMLElement>('recovery-banner');
  const fallbackRoot = getEl<HTMLElement>('fallback-view');

  const soundscape = new AbyssalSoundscape();
  const telemetry = new TelemetryTracker();

  let currentPhase: BuildPhase = 'terrain';
  let currentPct = 0;
  let currentDepthMeters = 0;
  let worldReady = false;

  const syncTitleTexts = (): void => {
    document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : 'en';
    titleSub.textContent = dict.appSubtitle;
    titleHeading.textContent = dict.appTitle;
    titleTagline.textContent = dict.appTagline;
    btnDiveIn.textContent = dict.btnDiveIn;
    btnTour.textContent = dict.btnTour;
    btnTitleSettings.textContent = dict.btnSettings;
    titleLangBtn.textContent = dict.langToggleShort;
    titleFooterHint.textContent = dict.controlsQuickHint;
    recoveryBanner.textContent = dict.recoveryBanner;

    const phaseKey = `phase_${currentPhase}` as keyof LocaleDict;
    loadingPhaseEl.textContent = worldReady
      ? `${dict[phaseKey]} · OK`
      : String(dict[phaseKey]);
    loadingPctEl.textContent = `${Math.round(currentPct)}% · ${currentDepthMeters}m`;
    loadingFillEl.style.width = `${cl(currentPct, 0, 100)}%`;
  };

  syncTitleTexts();

  const automatedView = flags.fly || flags.forcedPose !== undefined || flags.fixedTime !== undefined;
  if (automatedView) {
    titleOverlay.classList.add('is-hidden');
  }

  // Launch World Worker immediately
  const worldLoadPromise = loadWorldInWorker((phase, pct, depthMeters) => {
    currentPhase = phase;
    currentPct = pct;
    currentDepthMeters = depthMeters;
    syncTitleTexts();
  });

  // Check if fallback mode is forced or WebGPU is unavailable
  let gpu: GPUContext | null = null;
  let world: WorldData | null = null;
  let workerBuildMs = 0;
  let fallbackReason: string | undefined;

  const computeCanvasPixelSize = (): [number, number] => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = flags.forcedW ?? Math.min(Math.round(window.innerWidth * dpr), 3840);
    const h = flags.forcedH ?? Math.min(Math.round(window.innerHeight * dpr), 2160);
    return [Math.max(64, w & ~1), Math.max(64, h & ~1)];
  };

  const [initW, initH] = computeCanvasPixelSize();
  canvas.width = initW;
  canvas.height = initH;

  let recoveringGpu = false;
  let renderer: AtlantisRenderer | null = null;

  const recoverGpuPipeline = async (): Promise<void> => {
    if (recoveringGpu || !world) return;
    recoveringGpu = true;
    recoveryBanner.classList.remove('hidden');
    try {
      renderer?.destroy();
      gpu?.destroy();
      const [rw, rh] = computeCanvasPixelSize();
      canvas.width = rw;
      canvas.height = rh;

      gpu = await initGPUContext({
        canvas,
        forcedTier: flags.forcedTier,
        disableTimestamps: flags.disableTimestamps,
        onLost: () => {
          void recoverGpuPipeline();
        },
        onUncapturedError: (err) => {
          console.error('[WebGPU uncapturederror]', err.message);
        },
      });

      renderer = await AtlantisRenderer.create({
        gpu,
        world,
        telemetry,
        forcedScale: flags.forcedScale,
        scaleFixed: flags.forcedScale !== undefined || flags.forcedPose !== undefined || flags.fixedTime !== undefined,
      });

      telemetry.incrementRecoveryCount();
      telemetry.setStaticInfo({
        hasGpuTimestamps: gpu.hasTimestamps,
        totalChunks: world.stats.draws,
        verts: world.stats.verts,
        tris: world.stats.tris,
        tier: renderer.getTier(),
        adapterDescription: gpu.adapterDescription,
        activeBoidCount: TIERS[renderer.getTier()].fish,
        workerBuildMs,
      });
    } catch (err) {
      console.error('GPU recovery failed:', err);
    } finally {
      recoveryBanner.classList.add('hidden');
      recoveringGpu = false;
    }
  };

  try {
    const [loaded, gpuCtx] = await Promise.all([
      worldLoadPromise,
      flags.noWebGpu
        ? Promise.reject(new GPUInitError('WebGPU Disabled', 'Forced via ?nowebgpu=1'))
        : initGPUContext({
            canvas,
            forcedTier: flags.forcedTier,
            disableTimestamps: flags.disableTimestamps,
            onLost: () => {
              void recoverGpuPipeline();
            },
            onUncapturedError: (err) => {
              console.error('[WebGPU uncapturederror]', err.message);
            },
          }),
    ]);
    world = loaded.world;
    workerBuildMs = loaded.buildMs;
    gpu = gpuCtx;
  } catch (err) {
    const loaded = await worldLoadPromise.catch(() => null);
    if (loaded) {
      world = loaded.world;
      workerBuildMs = loaded.buildMs;
    }
    fallbackReason = err instanceof GPUInitError ? err.detail : String(err);
  }

  const mountFallbackAtlas = (reason?: string): void => {
    titleOverlay.classList.add('is-hidden');
    hudRoot.classList.add('is-hidden');
    let fallbackView: FallbackAtlasView | null = null;
    const setFallbackLocale = (next: Locale): void => {
      locale = next;
      dict = LOCALES[locale];
      saveLocale(locale);
      fallbackView?.applyLocale(locale, dict);
    };
    fallbackView = new FallbackAtlasView({
      root: fallbackRoot,
      soundscape,
      locale,
      dict,
      reasonDetail: reason,
      onChangeLocale: setFallbackLocale,
    });
    fallbackView.mount();

    window.__atlantis = {
      getState: () => ({
        mode: 'fallback',
        locale,
        pos: [0, 15, 118],
        yaw: 0,
        pitch: 0,
        district: 'plaza',
        progress: {
          awakenedBits: 0,
          discoveredStelae: [],
          visitedDistricts: [],
          astrolabeAwakened: false,
          astrolabeAwakeT: 0,
        },
        telemetry: telemetry.snapshot(),
        recoveryCount: telemetry.snapshot().recoveryCount,
        stats: world?.stats ?? null,
      }),
      captureFrameDataUrl: () => null,
    };
  };

  // Fallback Atlas Mode when WebGPU cannot start
  if (!gpu || !world) {
    mountFallbackAtlas(fallbackReason);
    return;
  }

  // Create WebGPU Renderer
  const fixedBenchmarkScale =
    flags.forcedScale !== undefined
      ? flags.forcedScale
      : flags.forcedPose !== undefined || flags.fixedTime !== undefined
        ? 1.0
        : undefined;

  try {
    renderer = await AtlantisRenderer.create({
      gpu,
      world,
      telemetry,
      forcedScale: fixedBenchmarkScale,
      scaleFixed: fixedBenchmarkScale !== undefined,
      onShaderError: (msg) => console.error(msg),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error('[AtlantisRenderer.create] WebGPU pipeline creation failed:', err);
    try {
      gpu.destroy();
    } catch (destroyErr) {
      console.warn('Error destroying GPUContext after pipeline failure:', destroyErr);
    }
    gpu = null;
    mountFallbackAtlas(detail);
    return;
  }

  worldReady = true;
  currentPhase = 'packing';
  currentPct = 100;
  currentDepthMeters = -95;
  syncTitleTexts();

  telemetry.setStaticInfo({
    hasGpuTimestamps: gpu.hasTimestamps,
    totalChunks: world.stats.draws,
    verts: world.stats.verts,
    tris: world.stats.tris,
    tier: renderer.getTier(),
    adapterDescription: gpu.adapterDescription,
    activeBoidCount: TIERS[renderer.getTier()].fish,
    workerBuildMs,
  });

  // Gameplay Controllers
  const diver = new DiveController(world.colliders, [0, 15, 118], 0, 0.08);
  if (flags.forcedPose !== undefined) {
    diver.snapToPose(flags.forcedPose);
  }

  const quest = new QuestStateMachine();

  let appMode: AppMode = flags.fly ? 'tour' : flags.forcedPose !== undefined ? 'explore' : 'title';
  let tourPlaying = true;
  let tourTimeSec = flags.fixedTime ?? 0;
  let simTimeSec = flags.fixedTime ?? 0;
  let mouseSensitivity = 1.0;
  let fixedScaleChoice: number | null = fixedBenchmarkScale ?? null;
  const touchEnabled =
    typeof window !== 'undefined' &&
    (('ontouchstart' in window) || navigator.maxTouchPoints > 0);

  // Input State
  const keys = new Set<string>();
  let touchJoyFwd = 0;
  let touchJoyStrafe = 0;
  let touchAscend = 0;
  let touchBoost = false;
  let pointerLocked = false;

  const releasePointerLock = (): void => {
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock();
    }
  };

  const requestPointerLockSafe = (): void => {
    if (touchEnabled || appMode !== 'explore' || modals.isOpen()) return;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      try {
        void canvas.requestPointerLock();
      } catch {
        // Ignore gesture rejection
      }
    }
  };

  let hud: VisorHUD;
  let modals: ModalController;
  let photoMode: PhotoModeController;

  const syncAllLocales = (next: Locale): void => {
    locale = next;
    dict = LOCALES[locale];
    saveLocale(locale);
    syncTitleTexts();
    hud.applyLocale(locale, dict);
    modals.applyLocale(locale, dict);
    photoMode.applyLocale(dict);
  };

  quest.setListeners({
    onConduitAwakened: (conduitId) => {
      soundscape.playConduitAwakened();
      const lore = CONDUIT_LORE[conduitId];
      hud.pushToast(dict.toastConduitAwakened, lore ? lore.name[locale] : '', true);
    },
    onSteleDecoded: (steleId) => {
      soundscape.playSteleDecoded();
      const lore = STELE_LORE[steleId];
      hud.pushToast(dict.toastSteleDecoded, lore ? lore.title[locale] : '', false);
    },
    onAstrolabeAwakened: () => {
      soundscape.playAstrolabeAwakened();
      hud.pushToast(dict.toastAstrolabeAwakened, dict.toastAstrolabeSub, true);
    },
    onDistrictEntered: (district) => {
      if (appMode === 'explore' || appMode === 'tour') {
        hud.showDistrictBanner(district);
      }
    },
  });

  const handleTriggerSonar = (): void => {
    void soundscape.resume();
    diver.triggerSonar();
    soundscape.playSonarPing();
    quest.triggerSonarResonance(diver.pos);
  };

  const handleToggleSpotlight = (): void => {
    void soundscape.resume();
    const on = diver.toggleSpotlight();
    soundscape.playSpotlightToggle(on);
  };

  const handleInteract = (): void => {
    void soundscape.resume();
    if (diver.mantaGlideIdx >= 0) {
      diver.detachManta(true);
      return;
    }
    const nearManta = findNearestManta(diver.pos, simTimeSec, 11);
    if (nearManta) {
      diver.attachManta(nearManta.idx);
      return;
    }
    const nearObj = quest.checkProximity(diver.pos);
    if (nearObj) {
      if (nearObj.kind === 'conduit' && !nearObj.alreadyDone) {
        diver.triggerSonar();
      }
      quest.interactWithNearest(diver.pos);
    }
  };

  const enterMode = (nextMode: AppMode): void => {
    appMode = nextMode;
    titleOverlay.classList.toggle('is-hidden', nextMode !== 'title');
    const showHud = !flags.hideHud && (nextMode === 'explore' || nextMode === 'tour');
    hud.setVisible(showHud);
    photoMode.setActive(nextMode === 'photo');
    if (nextMode !== 'explore') {
      releasePointerLock();
    }
  };

  const warpToDistrict = (districtId: DistrictId): void => {
    const d = DISTRICTS.find((entry) => entry.id === districtId);
    if (!d) return;
    diver.detachManta(false);
    diver.pos = [d.pose[0], d.pose[1], d.pose[2]];
    diver.vel = [0, 0, 0];
    diver.lookAt([d.pose[3], d.pose[4], d.pose[5]]);
    enterMode('explore');
  };

  hud = new VisorHUD(hudRoot, touchRoot, toastStack, locale, dict, {
    onToggleSpotlight: handleToggleSpotlight,
    onTriggerSonar: handleTriggerSonar,
    onOpenCodex: () => {
      releasePointerLock();
      modals.openCodex(quest.getProgress());
    },
    onEnterPhotoMode: () => {
      releasePointerLock();
      enterMode('photo');
    },
    onOpenSettings: () => {
      releasePointerLock();
      modals.openSettings({
        tier: renderer?.getTier() ?? 2,
        fixedScale: fixedScaleChoice,
        volume: soundscape.getMasterVolume(),
        muted: soundscape.isMuted(),
        sensitivity: mouseSensitivity,
        headBob: diver.bobEnabled,
      });
    },
    onToggleTourPlay: () => {
      tourPlaying = !tourPlaying;
    },
    onSeekTour: (sec) => {
      tourTimeSec = cl(sec, 0, TOUR_DURATION_SEC);
    },
    onSelectTourPose: (poseIdx) => {
      diver.snapToPose(poseIdx);
      enterMode('explore');
    },
    onExitTour: () => {
      const cam = getTourCamera(tourTimeSec);
      diver.pos = [cam.pos[0], cam.pos[1], cam.pos[2]];
      diver.vel = [0, 0, 0];
      diver.lookAt(cam.target);
      enterMode('explore');
    },
    onTouchAscend: (dir) => {
      touchAscend = dir;
    },
    onTouchBoost: (active) => {
      touchBoost = active;
    },
    onTouchInteract: handleInteract,
    onTouchJoystick: (fwd, strafe) => {
      touchJoyFwd = fwd;
      touchJoyStrafe = strafe;
    },
    onTouchLookDelta: (dx, dy) => {
      diver.addLookDelta(dx * 0.004 * mouseSensitivity, -dy * 0.004 * mouseSensitivity);
    },
  });

  modals = new ModalController(modalBackdrop, locale, dict, {
    onClose: () => {
      // keep current mode
    },
    onWarpDistrict: warpToDistrict,
    onSetLocale: syncAllLocales,
    onSetTier: (tier) => {
      renderer?.setTier(tier);
      telemetry.setStaticInfo({
        hasGpuTimestamps: gpu?.hasTimestamps ?? false,
        totalChunks: world?.stats.draws ?? 0,
        verts: world?.stats.verts ?? 0,
        tris: world?.stats.tris ?? 0,
        tier,
        adapterDescription: gpu?.adapterDescription ?? 'WebGPU',
        activeBoidCount: TIERS[tier].fish,
        workerBuildMs,
      });
    },
    onSetScale: (scale) => {
      fixedScaleChoice = scale;
      renderer?.setFixedScale(scale);
    },
    onSetVolume: (vol) => soundscape.setMasterVolume(vol),
    onToggleMute: () => soundscape.setMuted(!soundscape.isMuted()),
    onSetSensitivity: (sens) => {
      mouseSensitivity = sens;
    },
    onToggleHeadBob: (enabled) => {
      diver.bobEnabled = enabled;
    },
    onResetProgress: () => {
      quest.resetProgress();
      hud.pushToast(dict.toastProgressReset, '', false);
    },
    onEnterTour: () => {
      tourPlaying = true;
      enterMode('tour');
    },
    onReturnToTitle: () => {
      enterMode('title');
    },
  });

  photoMode = new PhotoModeController(photoOverlay, dict, {
    onExit: () => {
      enterMode('explore');
    },
    onCapture: () => {
      if (!renderer) return;
      const basis = diver.getCameraBasis(simTimeSec);
      const prog = quest.getProgress();
      void renderer
        .capturePngBlob({
          timeSec: simTimeSec,
          dtSec: 0.016,
          rafDeltaMs: 16.67,
          camPos: basis.pos,
          camFwd: basis.fwd,
          camRight: basis.right,
          camUp: basis.up,
          spotlightIntensity: diver.spotlightIntensity,
          sonarOrigin: diver.sonarOrigin,
          sonarRadius: diver.sonarRadius,
          astrolabeAwake: prog.astrolabeAwakeT,
          awakenedMask: prog.awakenedBits,
          sunDir: photoMode.getSunDirection(),
          skipBoidsStep: true,
        })
        .then((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `atlantis-abyssal-${Date.now()}.png`;
          a.click();
          URL.revokeObjectURL(url);
          hud.pushToast(dict.toastPhotoSaved, '', true);
        });
    },
  });

  // Enable title buttons now that world + GPU are ready
  btnDiveIn.disabled = false;
  btnTour.disabled = false;
  btnTitleSettings.disabled = false;

  titleLangBtn.addEventListener('click', () => {
    syncAllLocales(locale === 'zh-TW' ? 'en' : 'zh-TW');
  });
  btnDiveIn.addEventListener('click', () => {
    void soundscape.resume();
    enterMode('explore');
    requestPointerLockSafe();
  });
  btnTour.addEventListener('click', () => {
    void soundscape.resume();
    tourPlaying = true;
    enterMode('tour');
  });
  btnTitleSettings.addEventListener('click', () => {
    void soundscape.resume();
    modals.openSettings({
      tier: renderer?.getTier() ?? 2,
      fixedScale: fixedScaleChoice,
      volume: soundscape.getMasterVolume(),
      muted: soundscape.isMuted(),
      sensitivity: mouseSensitivity,
      headBob: diver.bobEnabled,
    });
  });

  // Initial HUD visibility for automated flags
  if (flags.hideHud) {
    hud.setVisible(false);
  } else if (appMode === 'explore' || appMode === 'tour') {
    hud.setVisible(true);
  }

  // Resize Handler
  window.addEventListener('resize', () => {
    if (!renderer || flags.forcedW !== undefined || flags.forcedH !== undefined) return;
    const [nw, nh] = computeCanvasPixelSize();
    renderer.resize(nw, nh);
  });

  // Pointer Lock & Mouse Look
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });

  canvas.addEventListener('click', () => {
    void soundscape.resume();
    if (appMode === 'explore' && !modals.isOpen()) {
      requestPointerLockSafe();
    }
  });

  document.addEventListener('mousemove', (e) => {
    if (!pointerLocked || appMode !== 'explore' || modals.isOpen()) return;
    diver.addLookDelta(
      e.movementX * 0.0022 * mouseSensitivity,
      -e.movementY * 0.0022 * mouseSensitivity,
    );
  });

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    keys.add(code);

    if (code === 'F3') {
      e.preventDefault();
      hud.toggleTelemetry();
      return;
    }

    if (code === 'Escape') {
      if (modals.isOpen()) {
        modals.close();
        return;
      }
      if (appMode === 'photo') {
        enterMode('explore');
        return;
      }
      if (appMode === 'explore' || appMode === 'tour') {
        releasePointerLock();
        modals.openSettings({
          tier: renderer?.getTier() ?? 2,
          fixedScale: fixedScaleChoice,
          volume: soundscape.getMasterVolume(),
          muted: soundscape.isMuted(),
          sensitivity: mouseSensitivity,
          headBob: diver.bobEnabled,
        });
      }
      return;
    }

    if (appMode === 'title' || modals.isOpen()) {
      if (code === 'KeyJ' && modals.getOpenKind() === 'codex') {
        modals.close();
      }
      return;
    }

    if (code === 'KeyJ') {
      if (appMode === 'photo') return;
      releasePointerLock();
      modals.openCodex(quest.getProgress());
    } else if (code === 'KeyP') {
      if (appMode === 'photo') {
        enterMode('explore');
      } else {
        releasePointerLock();
        enterMode('photo');
      }
    } else if (code === 'KeyL') {
      handleToggleSpotlight();
    } else if (code === 'KeyF') {
      handleTriggerSonar();
    } else if (code === 'KeyE') {
      // Only trigger interact when near an interactable or gliding, or let E also ascend smoothly
      const nearObj = quest.checkProximity(diver.pos);
      const nearManta = findNearestManta(diver.pos, simTimeSec, 11);
      if (diver.mantaGlideIdx >= 0 || nearObj || nearManta) {
        handleInteract();
      }
    } else if (code.startsWith('Digit') && appMode === 'tour') {
      const idx = Number(code.slice(5)) - 1;
      if (idx >= 0 && idx < TOUR_POSES.length) {
        diver.snapToPose(idx);
        enterMode('explore');
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Expose Inspection Bridge
  window.__atlantis = {
    getState: () => ({
      mode: appMode,
      locale,
      pos: [diver.pos[0], diver.pos[1], diver.pos[2]],
      yaw: diver.yaw,
      pitch: diver.pitch,
      district: quest.getCurrentDistrict(),
      progress: quest.getProgress(),
      telemetry: telemetry.snapshot(),
      recoveryCount: telemetry.snapshot().recoveryCount,
      stats: world.stats,
    }),
    captureFrameDataUrl: () => {
      if (!renderer || recoveringGpu) return null;
      let camPos: [number, number, number];
      let camFwd: [number, number, number];
      let camRight: [number, number, number];
      let camUp: [number, number, number];
      if (appMode === 'tour') {
        const tourCam = getTourCamera(tourTimeSec);
        camPos = tourCam.pos;
        camFwd = tourCam.fwd;
        camRight = tourCam.right;
        camUp = tourCam.up;
      } else if (appMode === 'title') {
        const orbitAng = simTimeSec * 0.06;
        const tPos: [number, number, number] = [Math.sin(orbitAng) * 112, 18, Math.cos(orbitAng) * 112];
        const tFwd = nrmz([-tPos[0], 22 - tPos[1], -tPos[2]]);
        const tRight = nrmz(crossv(tFwd, [0, 1, 0]));
        const tUp = nrmz(crossv(tRight, tFwd));
        camPos = tPos;
        camFwd = tFwd;
        camRight = tRight;
        camUp = tUp;
      } else {
        const basis = diver.getCameraBasis(simTimeSec);
        camPos = basis.pos;
        camFwd = basis.fwd;
        camRight = basis.right;
        camUp = basis.up;
      }
      const prog = quest.getProgress();
      return renderer.captureDataUrl({
        timeSec: simTimeSec,
        dtSec: 0.016,
        rafDeltaMs: 16.67,
        camPos,
        camFwd,
        camRight,
        camUp,
        spotlightIntensity: diver.spotlightIntensity,
        sonarOrigin: diver.sonarOrigin,
        sonarRadius: diver.sonarRadius,
        astrolabeAwake: prog.astrolabeAwakeT,
        awakenedMask: prog.awakenedBits,
        sunDir: appMode === 'photo' ? photoMode.getSunDirection() : undefined,
        skipBoidsStep: true,
      });
    },
  };

  // Main Animation Loop
  let prevNow = performance.now();
  let renderedFrames = 0;

  const frame = (now: number): void => {
    const rafDeltaMs = Math.max(0.1, now - prevNow);
    prevNow = now;
    const rawDt = cl(rafDeltaMs * 0.001, 0.001, 0.05);

    const freezeTime = flags.fixedTime !== undefined || photoMode.isTimeFrozen();
    const dt = freezeTime ? 0 : rawDt;
    if (!freezeTime) {
      simTimeSec += dt;
    }

    let camPos: [number, number, number];
    let camFwd: [number, number, number];
    let camRight: [number, number, number];
    let camUp: [number, number, number];
    let activeDistrict: DistrictId;

    if (appMode === 'tour') {
      if (tourPlaying && !freezeTime) {
        tourTimeSec = (tourTimeSec + dt) % TOUR_DURATION_SEC;
      }
      const tourCam = getTourCamera(tourTimeSec);
      camPos = tourCam.pos;
      camFwd = tourCam.fwd;
      camRight = tourCam.right;
      camUp = tourCam.up;
      activeDistrict = quest.update(dt, camPos);
    } else {
      const exploring = appMode === 'explore' && !modals.isOpen();
      const fwdIn =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) +
        touchJoyFwd;
      const strafeIn =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) +
        touchJoyStrafe;
      const ascendKey =
        (keys.has('Space') || keys.has('KeyE') ? 1 : 0) -
        (keys.has('KeyC') || keys.has('KeyQ') || keys.has('ControlLeft') ? 1 : 0) +
        touchAscend;

      const nearObj = quest.checkProximity(diver.pos);
      const nearManta = findNearestManta(diver.pos, simTimeSec, 11);
      const suppressEAscend = Boolean((nearObj || nearManta) && keys.has('KeyE'));

      diver.update(
        exploring ? rawDt : 0.0001,
        simTimeSec,
        exploring
          ? {
              forward: cl(fwdIn, -1, 1),
              strafe: cl(strafeIn, -1, 1),
              ascend: suppressEAscend ? 0 : cl(ascendKey, -1, 1),
              boost: keys.has('ShiftLeft') || keys.has('ShiftRight') || touchBoost,
            }
          : { forward: 0, strafe: 0, ascend: 0, boost: false },
      );

      if (appMode === 'title') {
        // Gentle idle camera drift looking at the Grand Astrolabe Plaza
        const orbitAng = simTimeSec * 0.06;
        const tPos: [number, number, number] = [Math.sin(orbitAng) * 112, 18, Math.cos(orbitAng) * 112];
        const tFwd = nrmz([-tPos[0], 22 - tPos[1], -tPos[2]]);
        const tRight = nrmz(crossv(tFwd, [0, 1, 0]));
        const tUp = nrmz(crossv(tRight, tFwd));
        camPos = tPos;
        camFwd = tFwd;
        camRight = tRight;
        camUp = tUp;
      } else {
        const basis = diver.getCameraBasis(simTimeSec);
        camPos = basis.pos;
        camFwd = basis.fwd;
        camRight = basis.right;
        camUp = basis.up;
      }
      activeDistrict = quest.update(dt, camPos);
    }

    const prog = quest.getProgress();
    const nearestOffset = quest.findNearestUnresolvedOffset(camPos, camRight, 35);
    soundscape.update(rawDt, camPos[1], appMode === 'explore' ? diver.getSpeed() : 4, nearestOffset);

    if (renderer && !recoveringGpu) {
      renderer.render({
        timeSec: simTimeSec,
        dtSec: Math.max(dt, 0.001),
        rafDeltaMs,
        camPos,
        camFwd,
        camRight,
        camUp,
        spotlightIntensity: diver.spotlightIntensity,
        sonarOrigin: diver.sonarOrigin,
        sonarRadius: diver.sonarRadius,
        astrolabeAwake: prog.astrolabeAwakeT,
        awakenedMask: prog.awakenedBits,
        sunDir: appMode === 'photo' ? photoMode.getSunDirection() : undefined,
        skipBoidsStep: freezeTime,
      });
    }

    if (!flags.hideHud && (appMode === 'explore' || appMode === 'tour')) {
      const nearInteractable = appMode === 'explore' ? quest.checkProximity(diver.pos) : null;
      const nearManta = appMode === 'explore' ? findNearestManta(diver.pos, simTimeSec, 11) : null;
      const yawApprox = appMode === 'tour' ? Math.atan2(camFwd[0], -camFwd[2]) : diver.yaw;

      hud.update({
        playerPos: camPos,
        playerYaw: yawApprox,
        district: activeDistrict,
        spotlightOn: diver.spotlightOn,
        mantaGliding: diver.mantaGlideIdx >= 0,
        pointerLocked,
        nearby: nearInteractable,
        progress: prog,
        telemetry: telemetry.snapshot(),
        tourActive: appMode === 'tour',
        tourPlaying,
        tourTimeSec,
        touchEnabled,
      });

      if (!nearInteractable && nearManta && diver.mantaGlideIdx < 0 && appMode === 'explore') {
        hud.setPromptOverride(dict.promptMantaGlide);
      }
    }

    renderedFrames++;
    if (renderedFrames === 3) {
      (window as unknown as { __ready?: boolean }).__ready = true;
    }
    if (flags.maxFrames > 0 && renderedFrames >= flags.maxFrames) {
      return;
    }
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

void bootstrap();
