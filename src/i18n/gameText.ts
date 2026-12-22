/** Words for the expedition layer. The older interface strings live in locales.ts. */
import type { ObjectiveId } from '../gameplay/expedition';
import type { Locale } from './locales';

export interface GameText {
  startExpedition: string;
  startRelax: string;
  continueDive: string;
  modeNote: string;
  mode: string;
  modeExpedition: string;
  modeRelax: string;
  air: string;
  airNear: string;
  relics: string;
  species: string;
  switchHint: string;
  objective: Record<ObjectiveId, { title: string; hint: string }>;
  far: (m: number) => string;
  mirror: (lit: number) => string;
  melodyStart: string;
  melodyListen: (r: number) => string;
  melodyPlay: string;
  melodyAim: string;
  altar: string;
  altarHold: string;
  core: string;
  coreLocked: (n: number) => string;
  raceStart: string;
  race: (s: string) => string;
  trialHint: readonly [string, string, string];
  scanHint: (name: string) => string;
  scanKnown: (name: string) => string;
  toast: {
    relic: (n: number) => [string, string];
    upgrades: readonly [string, string][];
    scan: (name: string, n: number) => [string, string];
    raceStart: [string, string];
    raceLate: [string, string];
    raceDone: (s: string) => [string, string];
    melodyRound: (r: number) => [string, string];
    melodyWrong: [string, string];
    altarBroken: [string, string];
    airLow: [string, string];
    airBack: [string, string];
    bite: (giant: boolean) => [string, string];
    finale: [string, string];
    allDone: [string, string];
    sharkFled: [string, string];
  };
  codexSpecies: string;
  codexRelics: string;
  notScanned: string;
  scanned: string;
  where: string;
  relicProgress: (n: number) => string;
  relicRewards: readonly string[];
  best: (s: string) => string;
  touchScan: string;
  touchHint: string;
  controls: readonly (readonly [string, string])[];
  controlsTitle: string;
}

export const GAME_TEXT: Record<Locale, GameText> = {
  'zh-TW': {
    startExpedition: '開始遠征',
    startRelax: '放鬆探索',
    continueDive: '繼續下潛',
    modeNote: '遠征：要管理氧氣，鯊魚會攻擊。放鬆：沒有氧氣限制，鯊魚只會好奇跟著你。',
    mode: '遊戲模式',
    modeExpedition: '遠征',
    modeRelax: '放鬆',
    air: '氧氣',
    airNear: '最近的氣泡泉',
    relics: '遺物',
    species: '生物',
    switchHint: '[T] 切換目標',
    objective: {
      stele: { title: '讀懂第一座石碑', hint: '沿著南大道往前游，靠近發光的石碑按 E。' },
      poseidon: { title: '潮汐試煉：把陽光送到祭壇', hint: '轉動四面銅鏡，讓光束一面接一面傳下去。' },
      amphitheater: { title: '共鳴試煉：重現失落的旋律', hint: '到劇場舞台中央，聽五根水晶唱歌，再照順序彈回去。' },
      shipwreck: { title: '疾流試煉：穿越沉船九環', hint: '從第一個金環出發，時間內穿過全部九環。按住 Shift 加速。' },
      abyss: { title: '黑暗試煉：喚醒深淵祭壇', hint: '潛入裂谷，避開巨鯊，在祭壇旁按住 E 四秒。關燈、放慢動作比較不會被發現。' },
      core: { title: '重啟大星盤', hint: '四條靈脈都醒了。回到城市中央，靠近核心按 E。' },
      free: { title: '自由探索', hint: '找齊 30 件遺物，掃描全部 14 種生物。' },
    },
    far: (m) => `${m} 公尺`,
    mirror: (n) => `[E] 轉動銅鏡 45° · 已接通 ${n}/4`,
    melodyStart: '[E] 聆聽水晶的旋律',
    melodyListen: (r) => `第 ${r}/3 段：仔細聽…`,
    melodyPlay: '[E] 敲響準星對準的水晶',
    melodyAim: '轉頭把準星對準水晶',
    altar: '按住 [E] 喚醒祭壇',
    altarHold: '別放手…',
    core: '[E] 重啟大星盤',
    coreLocked: (n) => `核心沉睡中 · 靈脈 ${n}/4`,
    raceStart: '穿過第一個金環，計時就開始',
    race: (s) => `剩下 ${s} 秒`,
    trialHint: ['祭壇在等陽光。去轉動附近的四面銅鏡。', '祭壇在等旋律。去劇場舞台中央。', '祭壇在等速度。去穿越沉船上方的金環。'],
    scanHint: (n) => `按住 [R] 掃描：${n}`,
    scanKnown: (n) => n,
    toast: {
      relic: (n) => [`遺物 ${n}/30`, '已收進典籍'],
      upgrades: [['大容量氣瓶', '氧氣上限增加 50%'], ['山銅推進器', '加速快了 30%'], ['深海聲納', '驅趕鯊魚的範圍變大'], ['收藏家', '30 件遺物全部找到了！']],
      scan: (name, n) => [`已記錄：${name}`, `生物圖鑑 ${n}/14，按 J 看介紹`],
      raceStart: ['計時開始！', '跟著金色光環前進'],
      raceLate: ['時間到', '回到第一環再試一次，記得按住 Shift'],
      raceDone: (s) => ['九環全數通過', `完成時間 ${s} 秒`],
      melodyRound: (r) => [`第 ${r}/3 段正確`, '下一段會多一個音'],
      melodyWrong: ['音不對', '換一段旋律，再聽一次'],
      altarBroken: ['儀式中斷', '先用聲納 [F] 趕走巨鯊'],
      airLow: ['氧氣不足 25%', '跟著藍色標記去最近的氣泡泉'],
      airBack: ['氣泡泉把你救醒了', '進度都還在，繼續吧'],
      bite: (g) => (g ? ['被巨鯊撞擊！', '按 F 用聲納震退牠'] : ['被鯊魚攻擊！', '按 F 用聲納把牠嚇跑']),
      finale: ['亞特蘭提斯甦醒了', '抬頭看，鯨魚回來了'],
      allDone: ['圖鑑完成', '14 種生物全部記錄'],
      sharkFled: ['聲納奏效', '鯊魚被嚇跑了'],
    },
    codexSpecies: '生物圖鑑',
    codexRelics: '遺物',
    notScanned: '未記錄',
    scanned: '已記錄',
    where: '出沒地點',
    relicProgress: (n) => `已找到 ${n}/30 件。靠近就會自動收起來，留意小小的光點。`,
    relicRewards: ['8 件：氧氣上限增加 50%', '16 件：加速快 30%', '24 件：聲納驅趕範圍變大', '30 件：收藏家稱號'],
    best: (s) => `九環最佳紀錄 ${s} 秒`,
    touchScan: '掃描',
    touchHint: '左邊搖桿游動 · 右半邊滑動轉頭 · 右下按鈕互動',
    controls: [['W A S D', '游動'], ['滑鼠', '轉頭'], ['E / Q', '上浮 / 下潛'], ['Shift', '加速'], ['E', '互動'], ['F', '聲納'], ['L', '頭燈'], ['R', '掃描生物'], ['T', '換目標'], ['J', '典籍'], ['P', '拍照']],
    controlsTitle: '操作方式',
  },
  en: {
    startExpedition: 'Start expedition',
    startRelax: 'Relaxed dive',
    continueDive: 'Continue the dive',
    modeNote: 'Expedition: watch your air, and sharks bite. Relaxed: endless air, and sharks are only curious.',
    mode: 'Game mode',
    modeExpedition: 'Expedition',
    modeRelax: 'Relaxed',
    air: 'Air',
    airNear: 'Nearest bubble vent',
    relics: 'Relics',
    species: 'Species',
    switchHint: '[T] Switch goal',
    objective: {
      stele: { title: 'Read the first stele', hint: 'Follow the south avenue and press E beside the glowing stone.' },
      poseidon: { title: 'Trial of Tides: bring sunlight to the altar', hint: 'Turn the four bronze mirrors so the beam passes from one to the next.' },
      amphitheater: { title: 'Trial of Resonance: play the lost melody', hint: 'Swim to the stage, listen to the five crystals, then play the tune back.' },
      shipwreck: { title: 'Trial of Currents: nine rings over the wreck', hint: 'Start at the first gold ring and clear all nine in time. Hold Shift to sprint.' },
      abyss: { title: 'Trial of Darkness: wake the altar in the rift', hint: 'Slip past the titan and hold E at the altar for four seconds. Lights off and slow movement keep you hidden.' },
      core: { title: 'Restart the great astrolabe', hint: 'All four ley lines are awake. Return to the centre and press E at the core.' },
      free: { title: 'Explore freely', hint: 'Find all 30 relics and scan all 14 species.' },
    },
    far: (m) => `${m} m`,
    mirror: (n) => `[E] Turn the mirror 45° · ${n}/4 linked`,
    melodyStart: '[E] Listen to the crystals',
    melodyListen: (r) => `Phrase ${r}/3: listen…`,
    melodyPlay: '[E] Strike the crystal in your sights',
    melodyAim: 'Turn until the reticle rests on a crystal',
    altar: 'Hold [E] to wake the altar',
    altarHold: 'Hold on…',
    core: '[E] Restart the astrolabe',
    coreLocked: (n) => `The core sleeps · ley lines ${n}/4`,
    raceStart: 'Swim through the first gold ring to start the clock',
    race: (s) => `${s} s left`,
    trialHint: ['This altar waits for sunlight. Turn the four mirrors nearby.', 'This altar waits for a melody. Go to the middle of the stage.', 'This altar waits for speed. Clear the rings above the wreck.'],
    scanHint: (n) => `Hold [R] to scan: ${n}`,
    scanKnown: (n) => n,
    toast: {
      relic: (n) => [`Relic ${n}/30`, 'Added to the codex'],
      upgrades: [['Larger tank', '50% more air'], ['Orichalcum thruster', 'Sprint is 30% faster'], ['Deep sonar', 'Drives sharks off from farther away'], ['Collector', 'You found all 30 relics!']],
      scan: (name, n) => [`Recorded: ${name}`, `Species ${n}/14, press J to read`],
      raceStart: ['The clock is running!', 'Follow the gold rings'],
      raceLate: ['Out of time', 'Go back to the first ring, and hold Shift'],
      raceDone: (s) => ['All nine rings cleared', `Finished in ${s} s`],
      melodyRound: (r) => [`Phrase ${r}/3 correct`, 'The next one is a note longer'],
      melodyWrong: ['Wrong note', 'Here is a new phrase, listen again'],
      altarBroken: ['The rite was broken', 'Drive the titan off with sonar [F] first'],
      airLow: ['Air below 25%', 'Follow the blue marker to a bubble vent'],
      airBack: ['A bubble vent revived you', 'Your progress is safe, carry on'],
      bite: (g) => (g ? ['The titan struck you!', 'Press F to stun it with sonar'] : ['Shark attack!', 'Press F to scare it off with sonar']),
      finale: ['Atlantis is awake', 'Look up, the whale has returned'],
      allDone: ['Codex complete', 'All 14 species recorded'],
      sharkFled: ['Sonar worked', 'The shark fled'],
    },
    codexSpecies: 'Species',
    codexRelics: 'Relics',
    notScanned: 'Not recorded',
    scanned: 'Recorded',
    where: 'Where',
    relicProgress: (n) => `${n}/30 found. Swim close to collect them, and watch for small points of light.`,
    relicRewards: ['8 relics: 50% more air', '16 relics: sprint 30% faster', '24 relics: stronger sonar', '30 relics: the title of Collector'],
    best: (s) => `Best ring time ${s} s`,
    touchScan: 'SCAN',
    touchHint: 'Left stick to swim · Drag the right side to look · Buttons to act',
    controls: [['W A S D', 'Swim'], ['Mouse', 'Look'], ['E / Q', 'Up / down'], ['Shift', 'Sprint'], ['E', 'Interact'], ['F', 'Sonar'], ['L', 'Headlamp'], ['R', 'Scan species'], ['T', 'Switch goal'], ['J', 'Codex'], ['P', 'Photo']],
    controlsTitle: 'Controls',
  },
};

const BUTTONS: Record<Locale, Record<string, string>> = {
  'zh-TW': { E: '互動', F: '聲納', R: '掃描', J: '典籍', Shift: '推進' },
  en: { E: 'USE', F: 'SONAR', R: 'SCAN', J: 'Codex', Shift: 'BOOST' },
};
/** Key names become the names of the on-screen buttons on phones. */
export function forTouch(s: string, locale: Locale): string {
  const B = BUTTONS[locale];
  if (locale === 'zh-TW') return s.replace(/\[T\] /, '').replace(/ ?\[([EFR])\] ?/g, (_, k: string) => `「${B[k]}」`).replace(/(按住?) (E|F|J|Shift) ?/g, (_, a: string, k: string) => `${a}「${B[k]}」`);
  return s.replace(/\[T\] /, '').replace(/\[([EFR])\]/g, (_, k: string) => B[k]).replace(/\b(press|hold) (E|F|J|Shift)\b/gi, (_, a: string, k: string) => `${a} ${B[k]}`);
}
