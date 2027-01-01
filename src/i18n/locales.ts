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
      '沉睡海底的黃金之城在等一位潛水員。通過四場試煉、喚醒四條靈脈，讓城市中央的大星盤重新發光。',
    btnDiveIn: '開始遠征',
    btnTour: '電影巡禮',
    btnSettings: '設定',
    langToggleShort: '繁中 / EN',
    loadingTitle: '深潛減壓與海底地景構築中',
    phase_terrain: '計算海底地形',
    phase_architecture: '載入神殿與雕像',
    phase_abyss_flora: '載入珊瑚、沉船與魚群',
    phase_packing: '準備光影',
    depthLabel: '目標減壓深度',
    controlsQuickHint: 'WASD 游動 · 滑鼠轉頭 · Q/E 下潛與上浮 · Shift 加速 · E 互動 · F 聲納 · R 掃描',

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
    conduitsLabel: '靈脈',
    stelaeLabel: '古碑典籍',

    toolSpotlight: '[L] 探照燈',
    toolSonar: '[F] 聲納',
    toolCodex: '[J] 典籍',
    toolPhoto: '[P] 攝影',
    toolMenu: '[ESC] 選單',
    onState: '開啟',
    offState: '關閉',

    promptSteleDecode: '[E] 或 [F] 破譯石碑銘文',
    promptSteleDone: '[J] 於典籍查閱此碑文',
    promptMantaGlide: '[E] 乘上鬼蝠魟氣流滑翔',
    promptMantaGlideActive: '滑翔中 — 移動方向鍵即可脫離',
    promptPointerHint: '點擊畫面鎖定視角滑翔 · ESC 釋放游標',

    toastConduitAwakened: '靈脈甦醒',
    toastSteleDecoded: '古老石碑已破譯',
    toastAstrolabeAwakened: '大星盤完全甦醒',
    toastAstrolabeSub: '四條靈脈同時共鳴，城市重新亮了起來',
    toastProgressReset: '探索進度與碑文紀錄已重置',
    toastPhotoSaved: '深海影像已儲存',

    telemetryTitle: '效能資訊 [F3]',
    telFps: '幀率 FPS',
    telFrame: '影格耗時',
    telGpu: 'GPU 耗時',
    telDraws: '繪製次數',
    telGeo: '頂點 / 三角',
    telDrs: '動態縮放',
    telCanvas: '畫布解析',
    telTier: '畫質層級',
    telBoids: '畫面中的魚',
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
    codexTabConduits: '四大靈脈',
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
    settingsTier: '畫質',
    settingsTier0: 'T0 節能',
    settingsTier1: 'T1 平衡',
    settingsTier2: 'T2 極致',
    settingsScale: '渲染解析比例',
    settingsScaleAuto: '自動',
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

    recoveryBanner: '顯示卡重新連線中…',

    fallbackBadge: '互動式深海星圖模式 · CANVAS 2D FALLBACK',
    fallbackTitle: '亞特蘭提斯深淵星圖與典籍',
    fallbackSubtitle:
      '這個瀏覽器沒有開啟 3D 硬體加速，所以改用平面星圖。您仍然可以點選八個區域、閱讀完整碑文，並開啟海洋音效。',
    fallbackMapTitle: '沉沒水城八區航圖（點擊圖標檢視）',
    fallbackMapHint: '拖曳移動游標感受水波焦散 · 點選圓環區域或古碑節點',
    fallbackAudioBtn: '啟動深海程序化音景',
    fallbackAudioPlaying: '深海音景運行中（點擊靜音）',
    fallbackGuideToggle: '如何開啟 3D 模式？',
    fallbackGuideTitle: '開啟 3D 的方法',
    fallbackGuideSteps: [
      '使用近兩三年內的 Chrome、Edge、Firefox 或 Safari（需要支援 WebGL 2）。',
      '確認系統「硬體加速」已開啟（chrome://settings/system）。',
      '更新顯示卡驅動程式，然後重新啟動瀏覽器。',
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
      'A golden city sleeps on the sea floor, waiting for a diver. Pass four trials, wake four ley lines, and set the great astrolabe alight again.',
    btnDiveIn: 'Start expedition',
    btnTour: 'Cinematic tour',
    btnSettings: 'Settings',
    langToggleShort: '繁中 / EN',
    loadingTitle: 'Decompressing & Forging the Seabed',
    phase_terrain: 'Shaping the seabed',
    phase_architecture: 'Loading temples and statues',
    phase_abyss_flora: 'Loading corals, the wreck and fish',
    phase_packing: 'Preparing the light',
    depthLabel: 'Target Decompression',
    controlsQuickHint: 'WASD swim · Mouse look · Q/E down/up · Shift sprint · E interact · F sonar · R scan',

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
    conduitsLabel: 'LEY LINES',
    stelaeLabel: 'STELAE',

    toolSpotlight: '[L] Spotlight',
    toolSonar: '[F] Sonar',
    toolCodex: '[J] Codex',
    toolPhoto: '[P] Photo',
    toolMenu: '[ESC] Menu',
    onState: 'ON',
    offState: 'OFF',

    promptSteleDecode: '[E] or [F] Decode Ancient Stele',
    promptSteleDone: '[J] Inspect Chronicle in Codex',
    promptMantaGlide: '[E] Ride Manta Slipstream',
    promptMantaGlideActive: 'Gliding — Move to Detach',
    promptPointerHint: 'Click Viewport to Lock Look · ESC to Release',

    toastConduitAwakened: 'A ley line wakes',
    toastSteleDecoded: 'Ancient Stele Decoded',
    toastAstrolabeAwakened: 'Grand Astrolabe Awakened',
    toastAstrolabeSub: 'All four ley lines sing together and the city lights up.',
    toastProgressReset: 'Expedition progress and decoded stelae cleared.',
    toastPhotoSaved: 'Abyssal capture saved.',

    telemetryTitle: 'PERFORMANCE [F3]',
    telFps: 'FPS',
    telFrame: 'FRAME',
    telGpu: 'GPU',
    telDraws: 'DRAWS',
    telGeo: 'VERTS / TRIS',
    telDrs: 'DRS SCALE',
    telCanvas: 'CANVAS',
    telTier: 'QUALITY',
    telBoids: 'FISH DRAWN',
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
    codexTabConduits: 'Ley lines',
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
    settingsTier: 'Quality',
    settingsTier0: 'T0 Low',
    settingsTier1: 'T1 Balanced',
    settingsTier2: 'T2 High',
    settingsScale: 'Render Scale',
    settingsScaleAuto: 'Auto',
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

    recoveryBanner: 'Reconnecting to the graphics card…',

    fallbackBadge: 'INTERACTIVE ABYSSAL ATLAS · CANVAS 2D FALLBACK',
    fallbackTitle: 'Atlantis Abyssal Atlas & Codex',
    fallbackSubtitle:
      '3D hardware acceleration is off in this browser, so here is a flat chart instead. You can still open all eight districts, read every chronicle and listen to the ocean.',
    fallbackMapTitle: 'Concentric Citadel Chart (Click Any Node)',
    fallbackMapHint: 'Move pointer for caustic ripples · Select districts or stelae nodes',
    fallbackAudioBtn: 'Enable Ocean Soundscape',
    fallbackAudioPlaying: 'Soundscape Active (Click to Mute)',
    fallbackGuideToggle: 'How do I turn on 3D?',
    fallbackGuideTitle: 'Turning on 3D',
    fallbackGuideSteps: [
      'Use a Chrome, Edge, Firefox or Safari from the last two or three years (WebGL 2 is required).',
      'Ensure hardware acceleration is enabled in browser system settings.',
      'Update your graphics driver and restart the browser.',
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
