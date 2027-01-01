import './styles/tokens.css';
import './styles/ui.css';

import { AbyssalSoundscape } from './audio/soundscape';
import { type Vec3, cl, crossv, nrmz, ss } from './core/math';
import { TelemetryTracker } from './core/telemetry';
import { BESTIARY } from './gameplay/bestiary';
import { Expedition, type GameEvent, type GameMode, type Prompt, SAVE_KEY, SPECIES_IDS, type SpeciesId } from './gameplay/expedition';
import { CONDUIT_LORE, STELE_LORE } from './gameplay/loreData';
import { getTourCamera, type Live, TOUR_DURATION_SEC } from './gameplay/tour';
import { DiveController, SpatialColliderGrid, findNearestManta } from './gameplay/physics';
import { QUEST_STORAGE_KEY, QuestStateMachine } from './gameplay/questState';
import { Wildlife } from './gameplay/wildlife';
import { GAME_TEXT, type GameText, forTouch } from './i18n/gameText';
import { LOCALES, type Locale, type LocaleDict, getSavedLocale, saveLocale } from './i18n/locales';
import { AtlantisEngine, EngineInitError, FOV_RAD, type GameView, type QualityTier, type RenderFrameParams } from './render/engine';
import { Bench } from './ui/bench';
import { FallbackAtlasView } from './ui/fallbackView';
import { type CameraFrame, GameHud } from './ui/gameHud';
import { VisorHUD } from './ui/hud';
import { type CodexTab, type CollectionSnapshot, ModalController, type SettingsSnapshot } from './ui/modals';
import { PhotoModeController } from './ui/photoMode';
import { type WorldBundle, bakeWorld } from './world/bake';
import type { LayoutPhase } from './world/layout';
import { DISTRICTS, type DistrictId, TOUR_POSES } from './world/landmarks';
import type { WorldWorkerMessage } from './worker/world.worker';

type AppMode = 'title' | 'explore' | 'tour' | 'photo' | 'fallback';

interface AtlantisBridge {
  getState: () => Record<string, unknown>;
  captureFrameDataUrl: () => string | null;
  /** Test hooks: move the diver, step the clock. */
  teleport: (pos: Vec3, look: Vec3) => void;
  game: Expedition | null;
}
declare global {
  interface Window {
    __atlantis?: AtlantisBridge;
    __ready?: boolean;
    __bench?: ReturnType<Bench['report']>;
  }
}

interface Flags {
  fly: boolean;
  bench: boolean;
  tier?: QualityTier;
  pose?: number;
  scale?: number;
  time?: number;
  frames: number;
  hideHud: boolean;
  noTimer: boolean;
  noGpu: boolean;
  lang?: Locale;
  w?: number;
  h?: number;
}

function parseFlags(): Flags {
  const sp = new URLSearchParams(window.location.search);
  const num = (key: string): number | undefined => {
    if (!sp.has(key)) return undefined;
    const v = Number(sp.get(key));
    return Number.isFinite(v) ? v : undefined;
  };
  const q = num('q');
  const pose = num('pose');
  const scale = num('scale');
  const lang = sp.get('lang');
  return {
    fly: sp.get('fly') === '1' || sp.get('bench') === '1',
    bench: sp.get('bench') === '1',
    tier: q !== undefined ? (cl(Math.round(q), 0, 2) as QualityTier) : undefined,
    pose: pose !== undefined ? cl(Math.round(pose), 0, TOUR_POSES.length - 1) : undefined,
    scale: scale !== undefined ? cl(scale, 0.25, 1) : undefined,
    time: num('t'),
    frames: Math.max(0, Math.round(num('frames') ?? 0)),
    hideHud: sp.get('hud') === '0',
    noTimer: sp.get('nots') === '1',
    noGpu: sp.get('nogpu') === '1' || sp.get('nowebgpu') === '1',
    lang: lang === 'zh-TW' || lang === 'en' ? lang : undefined,
    w: num('w'),
    h: num('h'),
  };
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required DOM element #${id}`);
  return el as T;
}

async function loadWorld(): Promise<WorldBundle> {
  if (typeof Worker !== 'undefined') {
    try {
      return await new Promise<WorldBundle>((resolve, reject) => {
        const worker = new Worker(new URL('./worker/world.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (ev: MessageEvent<WorldWorkerMessage>) => {
          worker.terminate();
          if (ev.data.type === 'ready') resolve(ev.data.bundle);
          else reject(new Error(ev.data.message));
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(new Error(err.message || 'World worker error'));
        };
        worker.postMessage(0);
      });
    } catch (err) {
      console.warn('World worker failed, building on the main thread instead:', err);
    }
  }
  return bakeWorld();
}

/** Title camera: a slow orbit above the rooftops. */
function titleCamera(t: number, wide: boolean): { pos: Vec3; fwd: Vec3; right: Vec3; up: Vec3 } {
  const a = t * 0.03 + 0.2;
  const pos: Vec3 = [Math.sin(a) * 88, 24 + Math.sin(t * 0.08) * 3, Math.cos(a) * 88];
  // the words sit on the left, so the dome goes to the right of the picture
  const b = Math.atan2(-pos[0], -pos[2]) + (wide ? 0.3 : 0);
  const fwd = nrmz([Math.sin(b), wide ? 0.0 : 0.12, Math.cos(b)]);
  const right = nrmz(crossv(fwd, [0, 1, 0]));
  return { pos, fwd, right, up: nrmz(crossv(right, fwd)) };
}

/** Reach and apparent half width used when the scanner looks for an animal. */
const SCAN_REACH: Partial<Record<SpeciesId, [number, number]>> = { whale: [110, 7], manta: [46, 3], reef_shark: [48, 2.2], giant_shark: [44, 4], turtle: [30, 1.4], jelly: [32, 1.6], nettle: [34, 1.6] };

function promptText(p: Prompt, T: GameText): string {
  if (!p) return '';
  const v = p.value ?? 0;
  switch (p.kind) {
    case 'mirror': return T.mirror(v);
    case 'melodyStart': return T.melodyStart;
    case 'melodyListen': return T.melodyListen(v);
    case 'melodyPlay': return v >= 0 ? T.melodyPlay : T.melodyAim;
    case 'altar': return T.altar;
    case 'altarHold': return T.altarHold;
    case 'core': return T.core;
    case 'coreLocked': return T.coreLocked(v);
    case 'raceStart': return T.raceStart;
    case 'race': return '';
    case 'trialHint': return T.trialHint[v] ?? '';
  }
}

async function bootstrap(): Promise<void> {
  const flags = parseFlags();
  let locale: Locale = flags.lang ?? getSavedLocale();
  let dict: LocaleDict = LOCALES[locale];

  // a laptop with a touch screen still gets the mouse layout
  const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  document.body.classList.toggle('is-touch', touch);
  const canvas = getEl<HTMLCanvasElement>('c');
  const titleOverlay = getEl('title-overlay');
  const titleLangBtn = getEl<HTMLButtonElement>('title-lang-btn');
  const btnDive = getEl<HTMLButtonElement>('btn-dive-in');
  const btnRelax = getEl<HTMLButtonElement>('btn-relax');
  const btnTour = getEl<HTMLButtonElement>('btn-tour');
  const btnSettings = getEl<HTMLButtonElement>('btn-title-settings');
  const loadingBox = getEl('title-loading-box');
  const recoveryBanner = getEl('recovery-banner');
  const hudRoot = getEl('hud-root');

  const sound = new AbyssalSoundscape();
  const telemetry = new TelemetryTracker();

  let phase: LayoutPhase = 'terrain';
  let pct = 0;
  let ready = false;

  const syncTitle = (): void => {
    const T = GAME_TEXT[locale];
    document.documentElement.lang = locale === 'zh-TW' ? 'zh-Hant' : 'en';
    getEl('title-sub').textContent = dict.appSubtitle;
    getEl('title-heading').textContent = dict.appTitle;
    getEl('title-tagline').textContent = dict.appTagline;
    getEl('title-mode-note').textContent = T.modeNote;
    btnDive.textContent = T.startExpedition;
    btnRelax.textContent = T.startRelax;
    btnTour.textContent = dict.btnTour;
    btnSettings.textContent = dict.btnSettings;
    titleLangBtn.textContent = dict.langToggleShort;
    getEl('title-footer-hint').textContent = touch ? T.touchHint : dict.controlsQuickHint;
    recoveryBanner.textContent = dict.recoveryBanner;
    getEl('loading-phase').textContent = dict[`phase_${phase}`];
    getEl('loading-pct').textContent = `${Math.round(pct)}%`;
    getEl('loading-fill').style.width = `${cl(pct, 0, 100)}%`;
    loadingBox.classList.toggle('hidden', ready);
  };
  const progress = (r: number): void => {
    pct = r * 100;
    phase = r < 0.08 ? 'terrain' : r < 0.5 ? 'architecture' : r < 0.92 ? 'abyss_flora' : 'packing';
    syncTitle();
  };
  syncTitle();
  if (flags.fly || flags.pose !== undefined || flags.time !== undefined) titleOverlay.classList.add('is-hidden');

  const canvasSize = (): [number, number] => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = flags.w ?? Math.min(Math.round(window.innerWidth * dpr), 3840);
    const h = flags.h ?? Math.min(Math.round(window.innerHeight * dpr), 2160);
    return [Math.max(64, w & ~1), Math.max(64, h & ~1)];
  };
  [canvas.width, canvas.height] = canvasSize();

  const mountFallback = (reason: string): void => {
    titleOverlay.classList.add('is-hidden');
    hudRoot.classList.add('is-hidden');
    const view: FallbackAtlasView = new FallbackAtlasView({
      root: getEl('fallback-view'), soundscape: sound, locale, dict, reasonDetail: reason,
      onChangeLocale: (next) => {
        locale = next;
        dict = LOCALES[locale];
        saveLocale(locale);
        view.applyLocale(locale, dict);
      },
    });
    view.mount();
    window.__atlantis = { getState: () => ({ mode: 'fallback', locale, reason }), captureFrameDataUrl: () => null, teleport: () => undefined, game: null };
  };

  /* ---------------------------------------------------------------- world and engine */
  let engine: AtlantisEngine | null = null;
  let world: WorldBundle;
  let wild: Wildlife;
  let rebuilding = false;
  const t0 = performance.now();
  const fixedScale = flags.scale ?? (flags.pose !== undefined || flags.time !== undefined ? 1 : undefined);

  const createEngine = (onProgress?: (r: number) => void): Promise<AtlantisEngine> =>
    AtlantisEngine.create({
      canvas, world, telemetry, forcedTier: flags.tier, forcedScale: fixedScale, timestamps: !flags.noTimer, cast: wild.creatures, onProgress,
      onLost: () => {
        rebuilding = true;
        recoveryBanner.classList.remove('hidden');
      },
      onRestored: () => {
        engine?.destroy();
        engine = null;
        void createEngine()
          .then((e) => {
            engine = e;
            telemetry.incrementRecoveryCount();
            rebuilding = false;
            recoveryBanner.classList.add('hidden');
          })
          .catch((err) => mountFallback(String(err)));
      },
    });

  try {
    if (flags.noGpu) throw new EngineInitError('3D disabled', 'Switched off with ?nogpu=1');
    world = await loadWorld();
    wild = new Wildlife(new SpatialColliderGrid(world.layout.colliders));
    progress(0.08);
    engine = await createEngine((r) => progress(0.08 + r * 0.92));
  } catch (err) {
    console.error('3D view could not start:', err);
    mountFallback(err instanceof EngineInitError ? err.detail : err instanceof Error ? err.message : String(err));
    return;
  }
  const buildMs = performance.now() - t0;
  ready = true;
  syncTitle();

  const refreshStatic = (): void => {
    if (!engine) return;
    const s = engine.stats();
    telemetry.setStaticInfo({ hasGpuTimestamps: engine.hasTimer(), totalChunks: s.objects, verts: 0, tris: s.tris, tier: engine.getTier(), adapterDescription: engine.adapter, activeBoidCount: s.fish, workerBuildMs: buildMs });
  };
  refreshStatic();

  /* ---------------------------------------------------------------- game */
  const L = world.layout;
  const diver = new DiveController(L.colliders, [0, 6.5, 113], 0, 0.06);
  if (flags.pose !== undefined) diver.snapToPose(flags.pose);
  const quest = new QuestStateMachine();
  const game = new Expedition(L, quest, wild);
  const bench = flags.bench ? new Bench() : null;

  let appMode: AppMode = flags.fly ? 'tour' : flags.pose !== undefined || flags.time !== undefined ? 'explore' : 'title';
  let tourPlaying = true;
  let tourTime = flags.time ?? 0;
  let simTime = flags.time ?? 0;
  let sensitivity = 1;
  let scaleChoice: number | null = fixedScale ?? null;
  let sonarReady = 0;
  let relicPing = 0;
  let shake = 0;
  let speciesInView: SpeciesId | null = null;
  let frameNo = 0;

  const keys = new Set<string>();
  const joy = { fwd: 0, strafe: 0, ascend: 0, boost: false, use: false, scan: false };
  let pointerLocked = false;

  let hud: VisorHUD;
  let gameHud: GameHud;
  let modals: ModalController;
  let photo: PhotoModeController;

  const releasePointer = (): void => {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };
  const lockPointer = (): void => {
    if (touch || appMode !== 'explore' || modals.isOpen() || document.pointerLockElement === canvas || !canvas.requestPointerLock) return;
    // newer browsers return a promise that rejects when the click came too soon after Esc
    void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
  };
  const settings = (): SettingsSnapshot => ({ tier: engine?.getTier() ?? 1, fixedScale: scaleChoice, volume: sound.getMasterVolume(), muted: sound.isMuted(), sensitivity, headBob: diver.bobEnabled, mode: game.mode });
  const collection = (): CollectionSnapshot => ({ relics: game.relics.size, scans: game.scans, bestRace: game.bestRace });
  const openSettings = (): void => {
    releasePointer();
    modals.openSettings(settings());
  };
  const openCodex = (tab?: CodexTab): void => {
    releasePointer();
    modals.openCodex(quest.getProgress(), collection(), tab);
  };
  const setLocale = (next: Locale): void => {
    locale = next;
    dict = LOCALES[locale];
    saveLocale(locale);
    syncTitle();
    hud.applyLocale(locale, dict);
    gameHud.applyLocale(locale);
    modals.applyLocale(locale, dict);
    photo.applyLocale(dict);
  };
  const enterMode = (next: AppMode): void => {
    appMode = next;
    titleOverlay.classList.toggle('is-hidden', next !== 'title');
    hud.setVisible(!flags.hideHud && (next === 'explore' || next === 'tour'));
    photo.setActive(next === 'photo');
    if (next !== 'explore') releasePointer();
  };
  const setMode = (m: GameMode): void => {
    game.mode = m;
    game.save();
  };
  const startDive = (m: GameMode): void => {
    void sound.resume();
    setMode(m);
    enterMode('explore');
    gameHud.showControls(18);
    lockPointer();
  };

  quest.setListeners({
    onConduitAwakened: (id) => {
      sound.playConduitAwakened();
      const c = L.conduits[id];
      engine?.puff([c.x, c.y, c.z], 60, 2.4, 0.12, 26);
      hud.pushToast(dict.toastConduitAwakened, CONDUIT_LORE[id]?.name[locale] ?? '', true);
    },
    onSteleDecoded: (id) => {
      sound.playSteleDecoded();
      hud.pushToast(dict.toastSteleDecoded, STELE_LORE[id]?.title[locale] ?? '', false);
    },
    onAstrolabeAwakened: () => sound.playAstrolabeAwakened(),
    onDistrictEntered: (d) => {
      if (appMode === 'explore' || appMode === 'tour') hud.showDistrictBanner(d);
    },
  });

  const onEvent = (e: GameEvent): void => {
    const T = GAME_TEXT[locale].toast;
    const say = (t: readonly [string, string], gold = false): void => hud.pushToast(t[0], touch ? forTouch(t[1], locale) : t[1], gold);
    switch (e.type) {
      case 'mirror': sound.playMirror(e.aligned); break;
      case 'note': sound.playNote(e.id, e.ok); break;
      case 'melody':
        if (e.state === 'round') say(T.melodyRound(e.round + 1));
        else if (e.state === 'wrong') say(T.melodyWrong);
        break;
      case 'race':
        if (e.state === 'start') {
          sound.playHoop(0);
          say(T.raceStart, true);
        } else if (e.state === 'hoop') sound.playHoop(e.hoop - 1);
        else if (e.state === 'late') {
          sound.playFail();
          say(T.raceLate);
        } else say(T.raceDone(e.seconds.toFixed(1)), true);
        break;
      case 'altar': if (e.state === 'broken') say(T.altarBroken); break;
      case 'relic':
        sound.playRelic();
        engine?.puff(diver.pos, 14, 0.8, 0.05, 10);
        say(T.relic(e.count));
        break;
      case 'upgrade': {
        sound.playUpgrade();
        diver.boostScale = game.boost;
        say(T.upgrades[e.level - 1], true);
        break;
      }
      case 'scan':
        sound.playScan();
        say(T.scan(BESTIARY[e.species].name[locale], e.count));
        if (e.count === SPECIES_IDS.length) say(T.allDone, true);
        break;
      case 'bite':
        shake = 1;
        sound.playHit();
        engine?.puff(diver.pos, 30, 1, 0.08, 12);
        say(T.bite(e.giant));
        break;
      case 'air':
        if (e.state === 'low') {
          sound.playAirWarning();
          say(T.airLow);
        } else if (e.state === 'refill') sound.playBubbles(24, 0.04);
        else if (e.state === 'back') say(T.airBack);
        break;
      case 'finale':
        say(T.finale, true);
        sound.playWhaleSong();
        engine?.puff([0, 14, 0], 120, 9, 0.16, 40);
        break;
    }
  };

  const useSonar = (): void => {
    void sound.resume();
    if (sonarReady > 0) return;
    sonarReady = 2.4;
    diver.triggerSonar();
    sound.playSonarPing();
    quest.sonarDecode(diver.pos);
    relicPing = 7;
    if (wild.sonar(diver.pos, game.sonarRange) > 0) hud.pushToast(...GAME_TEXT[locale].toast.sharkFled, false);
  };
  const toggleLamp = (): void => {
    void sound.resume();
    sound.playSpotlightToggle(diver.toggleSpotlight());
  };
  const interact = (): boolean => {
    void sound.resume();
    if (diver.mantaGlideIdx >= 0) {
      diver.detachManta(true);
      return true;
    }
    const near = quest.checkProximity(diver.pos);
    if (near?.kind === 'stele' && !near.alreadyDone) return quest.readStele(diver.pos) !== null;
    if (game.interact(diver.pos, diver.fwd, simTime)) return true;
    const m = findNearestManta(diver.pos, simTime, 11);
    if (m) return diver.attachManta(m.idx);
    if (near?.kind === 'stele') openCodex('stelae');
    return near?.kind === 'stele';
  };
  /** Something in reach answers to E, so the key should not also lift the diver. */
  const canInteract = (): boolean => diver.mantaGlideIdx >= 0 || quest.checkProximity(diver.pos)?.kind === 'stele' || findNearestManta(diver.pos, simTime, 11) !== null || ['mirror', 'melodyStart', 'melodyPlay', 'melodyListen', 'altar', 'altarHold', 'core'].includes(game.prompt(diver.pos, diver.fwd)?.kind ?? '');

  hud = new VisorHUD(hudRoot, getEl('touch-controls'), getEl('toast-stack'), locale, dict, {
    onToggleSpotlight: toggleLamp,
    onTriggerSonar: useSonar,
    onOpenCodex: () => openCodex(),
    onEnterPhotoMode: () => enterMode('photo'),
    onOpenSettings: openSettings,
    onToggleTourPlay: () => {
      tourPlaying = !tourPlaying;
    },
    onSeekTour: (sec) => {
      tourTime = cl(sec, 0, TOUR_DURATION_SEC);
    },
    onSelectTourPose: (i) => {
      diver.snapToPose(i);
      enterMode('explore');
    },
    onExitTour: () => {
      const c = tourCam();
      diver.pos = [c.pos[0], c.pos[1], c.pos[2]];
      diver.vel = [0, 0, 0];
      diver.lookAt(c.target);
      enterMode('explore');
    },
    onTouchAscend: (dir) => {
      joy.ascend = dir;
    },
    onTouchBoost: (on) => {
      joy.boost = on;
    },
    onTouchInteract: (held) => {
      if (held && !joy.use) interact();
      joy.use = held;
    },
    onTouchScan: (held) => {
      joy.scan = held;
    },
    onTouchJoystick: (f, s) => {
      joy.fwd = f;
      joy.strafe = s;
    },
    onTouchLookDelta: (dx, dy) => diver.addLookDelta(dx * 0.004 * sensitivity, -dy * 0.004 * sensitivity),
  });
  gameHud = new GameHud(hudRoot, locale, touch, () => void game.nextObjective(diver.pos));

  modals = new ModalController(getEl('modal-backdrop'), locale, dict, {
    onClose: () => undefined,
    onWarpDistrict: (id) => {
      const d = DISTRICTS.find((q) => q.id === id);
      if (!d) return;
      diver.detachManta(false);
      diver.pos = [d.pose[0], d.pose[1], d.pose[2]];
      diver.vel = [0, 0, 0];
      diver.lookAt([d.pose[3], d.pose[4], d.pose[5]]);
      enterMode('explore');
    },
    onSetLocale: setLocale,
    onSetTier: (tier) => {
      engine?.setTier(tier);
      refreshStatic();
    },
    onSetScale: (s) => {
      scaleChoice = s;
      engine?.setFixedScale(s);
    },
    onSetVolume: (v) => sound.setMasterVolume(v),
    onToggleMute: () => sound.setMuted(!sound.isMuted()),
    onSetSensitivity: (s) => {
      sensitivity = s;
    },
    onToggleHeadBob: (on) => {
      diver.bobEnabled = on;
    },
    onSetMode: setMode,
    onResetProgress: () => {
      quest.resetProgress();
      game.reset();
      diver.boostScale = game.boost;
      hud.pushToast(dict.toastProgressReset, '', false);
    },
    onEnterTour: () => {
      tourPlaying = true;
      enterMode('tour');
    },
    onReturnToTitle: () => enterMode('title'),
  });

  /* ---------------------------------------------------------------- frame */
  interface Cam { pos: Vec3; fwd: Vec3; right: Vec3; up: Vec3; fovScale: number; focus?: number; aperture?: number }
  const live: Live = (kind, i) => wild.creatures.filter((c) => c.kind === kind)[i];
  const tourCam = (): ReturnType<typeof getTourCamera> => getTourCamera(tourTime, live);
  const camera = (): Cam => {
    if (appMode === 'tour') return tourCam();
    if (appMode === 'title') return { ...titleCamera(simTime, canvas.width > canvas.height), fovScale: 1 };
    const b = diver.getCameraBasis(simTime);
    if (shake > 0) {
      const k = shake * shake * 0.35;
      b.pos[0] += Math.sin(simTime * 61) * k;
      b.pos[1] += Math.sin(simTime * 53 + 1) * k;
    }
    return b;
  };
  const view = (cam: Cam): GameView => {
    const p = quest.getProgress();
    return {
      creatures: wild.creatures,
      conduits: [0, 1, 2, 3].map((i) => (quest.isConduitAwakened(i) ? 1 : i === 3 ? (game.altarHeld / 4) * 0.8 : 0)),
      mirrorYaw: game.mirrorYaw,
      beam: Math.hypot(cam.pos[0] - 74, cam.pos[2] + 98) < 170 ? game.beam : [],
      notes: game.notes,
      hoop: game.hoop >= 0 || quest.isConduitAwakened(2) ? game.hoop : 0,
      relicTaken: L.relics.map((r) => game.relics.has(r.id)),
      dark: ss(-16, -58, cam.pos[1]) * (1 - 0.35 * p.astrolabeAwakeT),
      hurt: appMode === 'explore' ? game.hurt : 0,
      black: appMode === 'explore' ? game.black : 0,
      threats: [{ p: cam.pos, r: appMode === 'title' ? 0.1 : 4.2 }, ...wild.sharks.map((s) => ({ p: s.c.pos, r: s.def.giant ? 13 : 9 }))],
    };
  };
  const frameParams = (cam: Cam, dt: number, rafMs: number, frozen: boolean): RenderFrameParams => ({
    timeSec: simTime, dtSec: dt, rafDeltaMs: rafMs, camPos: cam.pos, camFwd: cam.fwd, camRight: cam.right, camUp: cam.up, fovScale: cam.fovScale,
    spotlightIntensity: appMode === 'explore' || appMode === 'photo' ? diver.spotlightIntensity : cam.pos[1] < -45 ? 0.8 : 0,
    sonarOrigin: diver.sonarOrigin, sonarRadius: diver.sonarRadius, astrolabeAwake: quest.getProgress().astrolabeAwakeT, view: view(cam), focus: cam.focus, aperture: cam.aperture,
    sunDir: appMode === 'photo' ? photo.getSunDirection() : undefined, frozen,
  });

  photo = new PhotoModeController(getEl('photo-overlay'), dict, {
    onExit: () => enterMode('explore'),
    onCapture: () => {
      void engine?.capturePngBlob(frameParams(camera(), 0, 16.7, true)).then((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `atlantis-${Date.now()}.png`;
        a.click();
        URL.revokeObjectURL(url);
        hud.pushToast(dict.toastPhotoSaved, '', true);
      });
    },
  });

  /** What the reticle rests on: big animals first, then the nearest fish. */
  const lookForSpecies = (cam: Cam): SpeciesId | null => {
    let best: SpeciesId | null = null;
    let bd = 1e9;
    for (const c of wild.creatures) {
      const id = c.species as SpeciesId;
      const [reach, half] = SCAN_REACH[id] ?? [30, 1];
      const v = [c.pos[0] - cam.pos[0], c.pos[1] - cam.pos[1], c.pos[2] - cam.pos[2]];
      const d = Math.hypot(v[0], v[1], v[2]) || 1;
      if (d > reach || d > bd) continue;
      const cos = (v[0] * cam.fwd[0] + v[1] * cam.fwd[1] + v[2] * cam.fwd[2]) / d;
      if (cos > Math.cos(Math.atan((half * c.scale) / d) + 0.05)) {
        best = id;
        bd = d;
      }
    }
    const f = engine?.nearestFish(cam.pos, cam.fwd, Math.min(24, bd));
    return f ? (f.species.replace('fish_', '') as SpeciesId) : best;
  };

  let prev = performance.now();
  let benchEnd = false;
  const frame = (now: number): void => {
    const rafMs = Math.max(0.1, now - prev);
    prev = now;
    const rawDt = cl(rafMs * 0.001, 0.001, 0.05);
    const frozen = flags.time !== undefined || photo.isTimeFrozen();
    const paused = modals.isOpen() && appMode === 'explore';
    const dt = frozen || paused ? 0 : rawDt;
    simTime += dt;
    sonarReady = Math.max(0, sonarReady - rawDt);
    relicPing = Math.max(0, relicPing - rawDt);
    shake = Math.max(0, shake - rawDt * 1.8);

    if (appMode === 'tour' && tourPlaying && !frozen) {
      const next = tourTime + rawDt;
      if (bench && next >= TOUR_DURATION_SEC) benchEnd = true;
      tourTime = next % TOUR_DURATION_SEC;
    }

    const exploring = appMode === 'explore' && !paused;
    const using = keys.has('KeyE') || joy.use;
    const reachable = exploring && canInteract();
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || joy.boost;
    if (exploring) {
      const on = (...k: string[]): number => (k.some((q) => keys.has(q)) ? 1 : 0);
      const input = game.black > 0.5
        ? { forward: 0, strafe: 0, ascend: 0, boost: false }
        : {
            forward: cl(on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + joy.fwd, -1, 1),
            strafe: cl(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + joy.strafe, -1, 1),
            ascend: cl((keys.has('Space') || (keys.has('KeyE') && !reachable) ? 1 : 0) - on('KeyC', 'KeyQ', 'ControlLeft') + joy.ascend, -1, 1),
            boost,
          };
      diver.update(rawDt, simTime, input);
    } else if (appMode === 'photo') diver.update(0.0001, simTime, { forward: 0, strafe: 0, ascend: 0, boost: false });

    if (exploring) {
      if (frameNo % 4 === 0) speciesInView = lookForSpecies(camera());
      const back = game.update({ dt, t: simTime, pos: diver.pos, vel: diver.vel, fwd: diver.fwd, boosting: boost && diver.getSpeed() > 6, lampOn: diver.spotlightOn, holding: using, scanTarget: keys.has('KeyR') || joy.scan ? speciesInView : null });
      if (back) {
        diver.detachManta(false);
        diver.pos = back;
        diver.vel = [0, 0, 0];
      }
    } else if (dt > 0) wild.update(dt, simTime, null);
    for (const e of game.drain()) onEvent(e);

    const cam = camera();
    const district = quest.update(dt, appMode === 'title' ? [0, 27, 84] : cam.pos);
    const prog = quest.getProgress();
    sound.update(rawDt, cam.pos[1], exploring ? diver.getSpeed() : 3, quest.findNearestUnresolvedOffset(cam.pos, cam.right, 35));
    sound.updateMusic(rawDt, quest.getAwakenedCount(), exploring ? wild.danger : 0, exploring && game.mode === 'expedition' && game.air < 0.25);

    if (engine && !rebuilding) {
      engine.render(frameParams(cam, dt, rafMs, frozen || paused));
      if (bench && !benchEnd) {
        const s = telemetry.snapshot();
        bench.add(rafMs, s.hasGpuTimestamps ? s.gpuMs : 0);
      }
    }

    if (!flags.hideHud && (appMode === 'explore' || appMode === 'tour')) {
      const T = GAME_TEXT[locale];
      let prompt = '';
      if (appMode === 'explore') {
        const near = quest.checkProximity(diver.pos);
        const p = game.prompt(diver.pos, diver.fwd);
        if (diver.mantaGlideIdx >= 0) prompt = dict.promptMantaGlideActive;
        else if (near?.kind === 'stele' && !near.alreadyDone) prompt = dict.promptSteleDecode;
        else if (p) prompt = promptText(p, T);
        else if (findNearestManta(diver.pos, simTime, 11)) prompt = dict.promptMantaGlide;
        else if (near?.kind === 'stele') prompt = dict.promptSteleDone;
        if (p?.kind === 'race') gameHud.setTimer((p.value ?? 0).toFixed(1));
      }
      hud.update({
        playerPos: cam.pos, playerYaw: appMode === 'tour' ? Math.atan2(cam.fwd[0], -cam.fwd[2]) : diver.yaw, district, spotlightOn: diver.spotlightOn, pointerLocked, prompt: touch ? forTouch(prompt, locale) : prompt,
        progress: prog, telemetry: telemetry.snapshot(), tourActive: appMode === 'tour', tourPlaying, tourTimeSec: tourTime, touchEnabled: touch,
      });
      gameHud.setVisible(appMode === 'explore');
      if (appMode === 'explore') {
        const frameCam: CameraFrame = { ...cam, tanHalfFov: Math.tan(FOV_RAD / 2) * cam.fovScale };
        gameHud.update({ dt: rawDt, game, goal: game.current(diver.pos), cam: frameCam, speciesInView, ping: relicPing });
      }
    }

    frameNo++;
    if (frameNo === 3) window.__ready = true;
    if (benchEnd && bench && !window.__bench) {
      const s = telemetry.snapshot();
      window.__bench = bench.report(`${s.adapterDescription}\n${s.canvasWidth}×${s.canvasHeight}  T${s.tier}  scale ${Math.round(s.drsScale * 100)}%`);
      return;
    }
    if (flags.frames > 0 && frameNo >= flags.frames) return;
    requestAnimationFrame(frame);
  };

  /* ---------------------------------------------------------------- input */
  for (const b of [btnDive, btnRelax, btnTour, btnSettings]) b.disabled = false;
  titleLangBtn.addEventListener('click', () => setLocale(locale === 'zh-TW' ? 'en' : 'zh-TW'));
  btnDive.addEventListener('click', () => startDive('expedition'));
  btnRelax.addEventListener('click', () => startDive('relax'));
  btnTour.addEventListener('click', () => {
    void sound.resume();
    tourPlaying = true;
    enterMode('tour');
  });
  btnSettings.addEventListener('click', openSettings);
  if (flags.hideHud) hud.setVisible(false);
  else if (appMode === 'explore' || appMode === 'tour') hud.setVisible(true);

  window.addEventListener('resize', () => {
    if (flags.w === undefined && flags.h === undefined) engine?.resize(...canvasSize());
  });
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });
  canvas.addEventListener('click', () => {
    void sound.resume();
    if (pointerLocked && appMode === 'explore') interact();
    else lockPointer();
  });
  document.addEventListener('mousemove', (e) => {
    if (pointerLocked && appMode === 'explore' && !modals.isOpen()) diver.addLookDelta(e.movementX * 0.0022 * sensitivity, -e.movementY * 0.0022 * sensitivity);
  });
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (e.repeat) return;
    keys.add(code);
    if (code === 'F3') {
      e.preventDefault();
      hud.toggleTelemetry();
      return;
    }
    if (code === 'Escape') {
      if (modals.isOpen()) modals.close();
      else if (appMode === 'photo') enterMode('explore');
      else if (appMode === 'explore' || appMode === 'tour') openSettings();
      return;
    }
    if (appMode === 'title' || modals.isOpen()) {
      if (code === 'KeyJ' && modals.getOpenKind() === 'codex') modals.close();
      return;
    }
    if (code === 'KeyP') {
      enterMode(appMode === 'photo' ? 'explore' : 'photo');
      return;
    }
    if (appMode === 'photo') return;
    if (code === 'KeyJ') openCodex();
    else if (appMode === 'tour') {
      const i = code.startsWith('Digit') ? Number(code.slice(5)) - 1 : -1;
      if (i >= 0 && i < TOUR_POSES.length) {
        diver.snapToPose(i);
        enterMode('explore');
      }
    } else if (code === 'KeyL') toggleLamp();
    else if (code === 'KeyF') useSonar();
    else if (code === 'KeyT') game.nextObjective(diver.pos);
    else if (code === 'KeyH') gameHud.showControls(12);
    else if (code === 'KeyE' && canInteract()) interact();
  });

  window.__atlantis = {
    getState: () => ({
      mode: appMode, locale, pos: [...diver.pos], yaw: diver.yaw, pitch: diver.pitch, district: quest.getCurrentDistrict() as DistrictId, progress: quest.getProgress(),
      telemetry: telemetry.snapshot(), stats: engine?.stats() ?? null, air: game.air, gameMode: game.mode, relics: game.relics.size, scans: [...game.scans], hoop: game.hoop,
      sharks: wild.sharks.map((s) => s.mode), saves: [QUEST_STORAGE_KEY, SAVE_KEY],
    }),
    captureFrameDataUrl: () => (engine && !rebuilding ? engine.captureDataUrl(frameParams(camera(), 0, 16.7, true)) : null),
    teleport: (p, look) => {
      diver.pos = [...p];
      diver.vel = [0, 0, 0];
      diver.lookAt(look);
    },
    game,
  };
  diver.boostScale = game.boost;
  requestAnimationFrame(frame);
}

void bootstrap();
