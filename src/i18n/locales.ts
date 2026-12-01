export type Locale = 'zh-TW' | 'en';

export const DEFAULT_LOCALE: Locale = 'zh-TW';
export const LOCALE_STORAGE_KEY = 'atlantis_locale_v1';

export interface LocaleDict {
  appTitle: string;
  appSubtitle: string;
  appTagline: string;
  btnDiveIn: string;
  btnTour: string;
  btnSettings: string;
  langToggleShort: string;
  loadingTitle: string;
  phase_terrain: string;
  phase_architecture: string;
  phase_abyss_flora: string;
  phase_packing: string;
  depthLabel: string;
  controlsQuickHint: string;

  compassN: string;
  compassNE: string;
  compassE: string;
  compassSE: string;
  compassS: string;
  compassSW: string;
  compassW: string;
  compassNW: string;
  depthSurface: string;
  depthUnit: string;
  pressureUnit: string;
  districtPrefix: string;
  conduitsLabel: string;
  stelaeLabel: string;

  toolSpotlight: string;
  toolSonar: string;
  toolCodex: string;
  toolPhoto: string;
  toolMenu: string;
  onState: string;
  offState: string;

  promptConduitPulse: string;
  promptConduitDone: string;
  promptSteleDecode: string;
  promptSteleDone: string;
  promptMantaGlide: string;
  promptMantaGlideActive: string;
  promptPointerHint: string;

  toastConduitAwakened: string;
  toastSteleDecoded: string;
  toastAstrolabeAwakened: string;
  toastAstrolabeSub: string;
  toastProgressReset: string;
  toastPhotoSaved: string;

  telemetryTitle: string;
  telFps: string;
  telFrame: string;
  telGpu: string;
  telDraws: string;
  telGeo: string;
  telDrs: string;
  telCanvas: string;
  telTier: string;
  telBoids: string;
  telRecoveries: string;
  telAdapter: string;
  telGpuEst: string;

  tourTitle: string;
  tourPlay: string;
  tourPause: string;
  tourExit: string;
  poseNames: readonly [string, string, string, string, string, string, string, string];

  touchUp: string;
  touchDown: string;
  touchSonar: string;
  touchSpot: string;
  touchBoost: string;
  touchInteract: string;

  codexTitle: string;
  codexTabStelae: string;
  codexTabConduits: string;
  codexTabDistricts: string;
  codexDecoded: string;
  codexUndecoded: string;
  codexAwakened: string;
  codexDormant: string;
  codexClueLabel: string;
  codexWarpBtn: string;
  codexVisited: string;
  codexUnvisited: string;
  codexClose: string;

  settingsTitle: string;
  settingsResume: string;
  settingsTour: string;
  settingsReturnTitle: string;
  settingsLang: string;
  settingsTier: string;
  settingsTier0: string;
  settingsTier1: string;
  settingsTier2: string;
  settingsScale: string;
  settingsScaleAuto: string;
  settingsVolume: string;
  settingsMute: string;
  settingsUnmute: string;
  settingsSensitivity: string;
  settingsHeadBob: string;
  settingsReset: string;
  settingsResetConfirm: string;

  photoTitle: string;
  photoSunElevation: string;
  photoFreezeTime: string;
  photoGrid: string;
  photoCapture: string;
  photoExit: string;

  recoveryBanner: string;

  fallbackBadge: string;
  fallbackTitle: string;
  fallbackSubtitle: string;
  fallbackMapTitle: string;
  fallbackMapHint: string;
  fallbackAudioBtn: string;
  fallbackAudioPlaying: string;
  fallbackGuideToggle: string;
  fallbackGuideTitle: string;
  fallbackGuideSteps: readonly [string, string, string];
  fallbackDistrictsHeading: string;
  fallbackStelaeHeading: string;
  fallbackConduitsHeading: string;
  fallbackUnchartedLabel: string;
  fallbackConduitCoordLabel: string;
}

export const LOCALES: Record<Locale, LocaleDict> = {
  'zh-TW': {
    appTitle: '亞特蘭提斯：深淵紀元',
    appSubtitle: 'ATLANTIS · ABYSSAL EPOCH',
    appTagline:
      '潛入沉沒於碧藍洋流中的黃金水城——循著聲納回響喚醒四方山銅導管，破譯八座古碑，並下潛至負九十五公尺的深淵裂谷。',
    btnDiveIn: '潛入深海 · DIVE IN',
    btnTour: '電影巡禮 · CINEMATIC TOUR',
    btnSettings: '觀測設定 · SETTINGS',
    langToggleShort: '繁中 / EN',
    loadingTitle: '深潛減壓與海底地景構築中',
    phase_terrain: '塑形海底地形與裂谷斷層',
    phase_architecture: '構築黃金星盤、迴廊與聖殿',
    phase_abyss_flora: '播撒深淵熱泉、珊瑚與魚群',
    phase_packing: '封裝空間碰撞與光柵索引',
    depthLabel: '目標減壓深度',
    controlsQuickHint: 'WASD 推進 · 滑鼠環視 · Q/E 潛降與上浮 · F 聲納 · L 探照燈 · J 典籍',

    compassN: 'N',
    compassNE: 'NE',
    compassE: 'E',
    compassSE: 'SE',
    compassS: 'S',
    compassSW: 'SW',
    compassW: 'W',
    compassNW: 'NW',
    depthSurface: '海面 +75m',
    depthUnit: 'm',
    pressureUnit: 'ATM',
    districtPrefix: '海城區域',
    conduitsLabel: '導管共振',
    stelaeLabel: '古碑典籍',

    toolSpotlight: '[L] 探照燈',
    toolSonar: '[F] 聲納',
    toolCodex: '[J] 典籍',
    toolPhoto: '[P] 攝影',
    toolMenu: '[ESC] 選單',
    onState: '開啟',
    offState: '關閉',

    promptConduitPulse: '[F] 發射聲納 或 [E] 喚醒能量導管',
    promptConduitDone: '導管已處於共振狀態',
    promptSteleDecode: '[E] 或 [F] 破譯石碑銘文',
    promptSteleDone: '[J] 於典籍查閱此碑文',
    promptMantaGlide: '[E] 乘上鬼蝠魟氣流滑翔',
    promptMantaGlideActive: '滑翔中 — 移動方向鍵即可脫離',
    promptPointerHint: '點擊畫面鎖定視角滑翔 · ESC 釋放游標',

    toastConduitAwakened: '能量導管已喚醒',
    toastSteleDecoded: '古老石碑已破譯',
    toastAstrolabeAwakened: '大星盤完全甦醒',
    toastAstrolabeSub: '四條靈脈已同頻共振，中央聖壇重燃太陽金輝',
    toastProgressReset: '探索進度與碑文紀錄已重置',
    toastPhotoSaved: '深海影像已儲存',

    telemetryTitle: 'SRE 渲染遙測 [F3]',
    telFps: '幀率 FPS',
    telFrame: '影格耗時',
    telGpu: 'GPU 耗時',
    telDraws: '繪製區塊',
    telGeo: '頂點 / 三角',
    telDrs: '動態縮放',
    telCanvas: '畫布解析',
    telTier: '畫質層級',
    telBoids: '魚群 Boids',
    telRecoveries: 'GPU 重建',
    telAdapter: '圖形裝置',
    telGpuEst: '估算',

    tourTitle: '自動深海電影巡禮',
    tourPlay: '播放',
    tourPause: '暫停',
    tourExit: '離開巡禮',
    poseNames: [
      '星盤廣場',
      '內城迴廊',
      '波賽頓聖殿',
      '沉船殘骸',
      '珊瑚秘苑',
      '共鳴劇場',
      '深淵裂谷',
      '海面俯瞰',
    ],

    touchUp: '上浮',
    touchDown: '下潛',
    touchSonar: '聲納',
    touchSpot: '燈光',
    touchBoost: '推進',
    touchInteract: '互動',

    codexTitle: '亞特蘭提斯銘文典籍',
    codexTabStelae: '石碑典籍',
    codexTabConduits: '能量導管',
    codexTabDistricts: '海城區域',
    codexDecoded: '已破譯',
    codexUndecoded: '未破譯',
    codexAwakened: '已共振',
    codexDormant: '沉眠中',
    codexClueLabel: '聲納定位線索',
    codexWarpBtn: '前往地標視角',
    codexVisited: '已踏足',
    codexUnvisited: '未探索',
    codexClose: '關閉典籍',

    settingsTitle: '深潛儀表與系統設定',
    settingsResume: '返回深潛',
    settingsTour: '進入電影巡禮',
    settingsReturnTitle: '返回標題海面',
    settingsLang: '介面語言',
    settingsTier: 'WebGPU 畫質層級',
    settingsTier0: 'T0 節能',
    settingsTier1: 'T1 平衡',
    settingsTier2: 'T2 極致',
    settingsScale: '渲染解析比例',
    settingsScaleAuto: '自動 DRS',
    settingsVolume: '深海音場音量',
    settingsMute: '靜音',
    settingsUnmute: '取消靜音',
    settingsSensitivity: '滑鼠靈敏度',
    settingsHeadBob: '水體浮動體感',
    settingsReset: '重置探索紀錄',
    settingsResetConfirm: '再次點擊確認重置',

    photoTitle: '深海攝影模式',
    photoSunElevation: '太陽仰角',
    photoFreezeTime: '凍結時間',
    photoGrid: '三分構圖格線',
    photoCapture: '擷取 PNG 影像',
    photoExit: '離開攝影',

    recoveryBanner: '正在重建深淵 GPU 管線...',

    fallbackBadge: '互動式深海星圖模式 · CANVAS 2D FALLBACK',
    fallbackTitle: '亞特蘭提斯深淵星圖與典籍',
    fallbackSubtitle:
      '當前瀏覽器環境未啟用 WebGPU 硬體加速，已自動切換為即時光影水波星圖。您仍可點擊八大沉沒區域、閱讀完整碑文並啟動程序化海洋音景。',
    fallbackMapTitle: '沉沒水城八區航圖（點擊圖標檢視）',
    fallbackMapHint: '拖曳移動游標感受水波焦散 · 點選圓環區域或古碑節點',
    fallbackAudioBtn: '啟動深海程序化音景',
    fallbackAudioPlaying: '深海音景運行中（點擊靜音）',
    fallbackGuideToggle: '如何開啟 WebGPU 3D 實景模式？',
    fallbackGuideTitle: 'WebGPU 啟用指引',
    fallbackGuideSteps: [
      '使用最新版 Chrome 113+、Edge 113+ 或 Safari 18+ 桌面與行動瀏覽器。',
      '確認系統「硬體加速」已開啟（chrome://settings/system）。',
      '若為 Linux / 虛擬顯示環境，可嘗試於 chrome://flags 啟用 Unsafe WebGPU Support。',
    ],
    fallbackDistrictsHeading: '區域典籍概覽',
    fallbackStelaeHeading: '八座古碑紀年',
    fallbackConduitsHeading: '四大元素導管',
    fallbackUnchartedLabel: '深度標定',
    fallbackConduitCoordLabel: '空間座標',
  },
  en: {
    appTitle: 'ATLANTIS: ABYSSAL EPOCH',
    appSubtitle: '亞特蘭提斯 · 深淵紀元',
    appTagline:
      'Descend into the sunken golden citadel—send sonar pulses across fluted marble avenues, attune four elemental orichalcum conduits, and dive into the -95m Abyssal Rift.',
    btnDiveIn: 'DIVE IN · 潛入深海',
    btnTour: 'CINEMATIC TOUR',
    btnSettings: 'SETTINGS',
    langToggleShort: '繁中 / EN',
    loadingTitle: 'Decompressing & Forging the Seabed',
    phase_terrain: 'Sculpting seabed & abyssal rift',
    phase_architecture: 'Raising golden astrolabe & colonnades',
    phase_abyss_flora: 'Seeding thermal vents, corals & schools',
    phase_packing: 'Packing spatial colliders & light grid',
    depthLabel: 'Target Decompression',
    controlsQuickHint: 'WASD Thrust · Mouse Look · Q/E Descend/Ascend · F Sonar · L Spotlight · J Codex',

    compassN: 'N',
    compassNE: 'NE',
    compassE: 'E',
    compassSE: 'SE',
    compassS: 'S',
    compassSW: 'SW',
    compassW: 'W',
    compassNW: 'NW',
    depthSurface: 'Surface +75m',
    depthUnit: 'm',
    pressureUnit: 'ATM',
    districtPrefix: 'SECTOR',
    conduitsLabel: 'CONDUITS',
    stelaeLabel: 'STELAE',

    toolSpotlight: '[L] Spotlight',
    toolSonar: '[F] Sonar',
    toolCodex: '[J] Codex',
    toolPhoto: '[P] Photo',
    toolMenu: '[ESC] Menu',
    onState: 'ON',
    offState: 'OFF',

    promptConduitPulse: '[F] Sonar Pulse or [E] Attune Conduit',
    promptConduitDone: 'Conduit Harmonized',
    promptSteleDecode: '[E] or [F] Decode Ancient Stele',
    promptSteleDone: '[J] Inspect Chronicle in Codex',
    promptMantaGlide: '[E] Ride Manta Slipstream',
    promptMantaGlideActive: 'Gliding — Move to Detach',
    promptPointerHint: 'Click Viewport to Lock Look · ESC to Release',

    toastConduitAwakened: 'Elemental Conduit Attuned',
    toastSteleDecoded: 'Ancient Stele Decoded',
    toastAstrolabeAwakened: 'Grand Astrolabe Awakened',
    toastAstrolabeSub: 'All four ley conduits resonate in unison; solar fire crowns the central dome.',
    toastProgressReset: 'Expedition progress and decoded stelae cleared.',
    toastPhotoSaved: 'Abyssal capture saved.',

    telemetryTitle: 'SRE TELEMETRY [F3]',
    telFps: 'FPS',
    telFrame: 'FRAME',
    telGpu: 'GPU',
    telDraws: 'CHUNKS',
    telGeo: 'VERTS / TRIS',
    telDrs: 'DRS SCALE',
    telCanvas: 'CANVAS',
    telTier: 'QUALITY',
    telBoids: 'BOIDS',
    telRecoveries: 'RECOVERIES',
    telAdapter: 'ADAPTER',
    telGpuEst: 'est.',

    tourTitle: 'Cinematic Deep-Sea Tour',
    tourPlay: 'Play',
    tourPause: 'Pause',
    tourExit: 'Exit Tour',
    poseNames: [
      'Solar Plaza',
      'Colonnade',
      'Poseidon',
      'Wreck',
      'Coral Shelf',
      'Amphitheater',
      'Abyssal Rift',
      'Canopy View',
    ],

    touchUp: 'UP',
    touchDown: 'DOWN',
    touchSonar: 'SONAR',
    touchSpot: 'LIGHT',
    touchBoost: 'BOOST',
    touchInteract: 'USE',

    codexTitle: 'Archives of the Sunken City',
    codexTabStelae: 'Stelae',
    codexTabConduits: 'Conduits',
    codexTabDistricts: 'Districts',
    codexDecoded: 'Decoded',
    codexUndecoded: 'Undecoded',
    codexAwakened: 'Awakened',
    codexDormant: 'Dormant',
    codexClueLabel: 'Acoustic Bearing Clue',
    codexWarpBtn: 'Warp to Landmark',
    codexVisited: 'Charted',
    codexUnvisited: 'Uncharted',
    codexClose: 'Close Codex',

    settingsTitle: 'Submersible Systems & Settings',
    settingsResume: 'Resume Dive',
    settingsTour: 'Start Cinematic Tour',
    settingsReturnTitle: 'Return to Title',
    settingsLang: 'Language',
    settingsTier: 'WebGPU Quality Tier',
    settingsTier0: 'T0 Low',
    settingsTier1: 'T1 Balanced',
    settingsTier2: 'T2 High',
    settingsScale: 'Render Scale',
    settingsScaleAuto: 'Auto DRS',
    settingsVolume: 'Soundscape Volume',
    settingsMute: 'Mute Audio',
    settingsUnmute: 'Unmute Audio',
    settingsSensitivity: 'Look Sensitivity',
    settingsHeadBob: 'Hydrodynamic Head Bob',
    settingsReset: 'Reset Progress',
    settingsResetConfirm: 'Click Again to Confirm',

    photoTitle: 'Abyssal Photo Mode',
    photoSunElevation: 'Sun Elevation',
    photoFreezeTime: 'Freeze Time',
    photoGrid: 'Rule of Thirds',
    photoCapture: 'Capture PNG',
    photoExit: 'Exit Photo Mode',

    recoveryBanner: 'Rebuilding Abyssal GPU Pipeline...',

    fallbackBadge: 'INTERACTIVE ABYSSAL ATLAS · CANVAS 2D FALLBACK',
    fallbackTitle: 'Atlantis Abyssal Atlas & Codex',
    fallbackSubtitle:
      'WebGPU hardware acceleration is unavailable in this browser session. Explore the interactive 8-district radial map, read every bilingual chronicle, and listen to the procedural ocean soundscape.',
    fallbackMapTitle: 'Concentric Citadel Chart (Click Any Node)',
    fallbackMapHint: 'Move pointer for caustic ripples · Select districts or stelae nodes',
    fallbackAudioBtn: 'Enable Ocean Soundscape',
    fallbackAudioPlaying: 'Soundscape Active (Click to Mute)',
    fallbackGuideToggle: 'How to enable WebGPU 3D mode?',
    fallbackGuideTitle: 'Enabling WebGPU',
    fallbackGuideSteps: [
      'Use a recent desktop or mobile build of Chrome 113+, Edge 113+, or Safari 18+.',
      'Ensure hardware acceleration is enabled in browser system settings.',
      'On Linux or virtualized GPUs, check chrome://flags for Unsafe WebGPU Support.',
    ],
    fallbackDistrictsHeading: 'District Chronicle',
    fallbackStelaeHeading: 'Eight Stelae',
    fallbackConduitsHeading: 'Four Conduits',
    fallbackUnchartedLabel: 'Bathymetry',
    fallbackConduitCoordLabel: 'Coordinates',
  },
};

export function getSavedLocale(): Locale {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      const val = globalThis.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (val === 'zh-TW' || val === 'en') {
        return val;
      }
    }
  } catch {
    // ignore storage restriction
  }
  return DEFAULT_LOCALE;
}

export function saveLocale(locale: Locale): void {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      globalThis.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // ignore storage restriction
  }
}
