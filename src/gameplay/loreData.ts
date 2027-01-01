import type { DistrictId } from '../world/landmarks';

export type Locale = 'zh-TW' | 'en';

export interface BilingualText {
  'zh-TW': string;
  en: string;
}

export interface DistrictLore {
  id: DistrictId;
  title: BilingualText;
  subtitle: BilingualText;
  depthRange: BilingualText;
  summary: BilingualText;
}

export interface ConduitLore {
  id: number;
  key: string;
  district: DistrictId;
  name: BilingualText;
  epithet: BilingualText;
  directionHint: BilingualText;
  description: BilingualText;
}

export interface SteleLore {
  id: number;
  key: string;
  district: DistrictId;
  epoch: BilingualText;
  title: BilingualText;
  chronicle: {
    'zh-TW': readonly [string, string];
    en: readonly [string, string];
  };
}

export const DISTRICT_LORE: Readonly<Record<DistrictId, DistrictLore>> = {
  plaza: {
    id: 'plaza',
    title: {
      'zh-TW': '日輪星盤廣場',
      en: 'Solar Astrolabe Plaza',
    },
    subtitle: {
      'zh-TW': '亞特蘭提斯核心聖壇',
      en: 'Central Sanctum of Atlantis',
    },
    depthRange: {
      'zh-TW': '水深 0m — 24m',
      en: 'Depth 0m — 24m',
    },
    summary: {
      'zh-TW':
        '四條靈脈大道在此交匯。四重黃金星盤環繞著懸浮的核心晶球無聲轉動，記錄著大沉沒前最後一次太陽正午的天象。',
      en:
        'Four ley-line avenues converge beneath the grand dome. Four concentric orichalcum astrolabe rings orbit a suspended core sphere, still keeping celestial time from the last noon before the Submersion.',
    },
  },
  colonnade: {
    id: 'colonnade',
    title: {
      'zh-TW': '第一環迴廊柱陣',
      en: 'First Ring Colonnade',
    },
    subtitle: {
      'zh-TW': '星海觀測外廊與環形神龕',
      en: 'Outer Peristyle & Ring Shrines',
    },
    depthRange: {
      'zh-TW': '水深 0m — 16m',
      en: 'Depth 0m — 16m',
    },
    summary: {
      'zh-TW':
        '四十八根大理石廊柱拱衛著八座元素神殿，柱身鑲嵌的山銅符文至今仍在幽藍海流中維持微弱的磁力共振。',
      en:
        'Forty-eight fluted marble columns shelter eight radial shrines. Their inlaid orichalcum runes still hum with faint magnetohydrodynamic resonance in the passing current.',
    },
  },
  canal: {
    id: 'canal',
    title: {
      'zh-TW': '黃金運河與弧橋',
      en: 'Golden Canal & Span Bridges',
    },
    subtitle: {
      'zh-TW': '環城潮汐水道',
      en: 'Concentric Tidal Waterway',
    },
    depthRange: {
      'zh-TW': '水深 2m — 18m',
      en: 'Depth 2m — 18m',
    },
    summary: {
      'zh-TW':
        '寬闊的環形運河曾以潮汐泵浦將港灣艦隊引向內城；如今四座石拱橋下僅餘魚群與鬼蝠魟在珊瑚簇間穿行。',
      en:
        'Once driven by tidal sluices to carry triremes around the citadel, the concentric canal walls and arched bridges now guide only schooling fish and manta rays through sunlit water.',
    },
  },
  poseidon: {
    id: 'poseidon',
    title: {
      'zh-TW': '波賽頓聖殿與傾頹巨像',
      en: 'Sanctuary of Poseidon',
    },
    subtitle: {
      'zh-TW': '北方三叉戟終端',
      en: 'Northern Trident Terminus',
    },
    depthRange: {
      'zh-TW': '水深 0m — 40m',
      en: 'Depth 0m — 40m',
    },
    summary: {
      'zh-TW':
        '海皇的青銅山銅巨像仍矗立於三重階壇之上，但其頭顱與三叉戟已在大震動中墜落海床，長滿海綿與發光藻苔。',
      en:
        'The towering colossus still stands upon its stepped plinth, though its crowned head and fallen trident rest in the silt below, veiled in sea moss and amber bioluminescence.',
    },
  },
  amphitheater: {
    id: 'amphitheater',
    title: {
      'zh-TW': '下沉共鳴圓形劇場',
      en: 'Sunken Resonant Amphitheater',
    },
    subtitle: {
      'zh-TW': '深音律與群議之壇',
      en: 'Basin of Harmonics & Civic Council',
    },
    depthRange: {
      'zh-TW': '海床下 8m 凹盆',
      en: '-8m Excavated Acoustic Basin',
    },
    summary: {
      'zh-TW':
        '這座低於基準海床八公尺的石造半圓劇場專為水聲共鳴而建，每一聲聲納脈衝都能喚起台階間久遠的回響。',
      en:
        'Carved eight meters below the surrounding seabed, this tiered stone basin amplifies every acoustic pulse into crystal-clear harmonics across its submerged colonnade.',
    },
  },
  shipwreck: {
    id: 'shipwreck',
    title: {
      'zh-TW': '山銅運礦巨艦殘骸',
      en: 'Orichalcum Barque Wreck',
    },
    subtitle: {
      'zh-TW': '外環城牆缺口處的最後航行',
      en: 'Final Crossing at the Breached Wall',
    },
    depthRange: {
      'zh-TW': '水深 0m — 16m',
      en: 'Depth 0m — 16m',
    },
    summary: {
      'zh-TW':
        '一艘滿載未精煉山銅原礦的重型古艦傾覆於西南城牆邊，斜插的桅桿與殘破帆布已成為海葵與礁魚的堡壘。',
      en:
        'A heavy ore-carrier laden with raw orichalcum ingots listed hard against the outer wall during the final evacuation, its broken masts now colonized by glowing anemones.',
    },
  },
  gardens: {
    id: 'gardens',
    title: {
      'zh-TW': '螢光珊瑚秘苑',
      en: 'Bioluminescent Coral Gardens',
    },
    subtitle: {
      'zh-TW': '西側熱泉與活體礁林',
      en: 'Western Thermal Reef & Living Flora',
    },
    depthRange: {
      'zh-TW': '水深 2m — 14m',
      en: 'Depth 2m — 14m',
    },
    summary: {
      'zh-TW':
        '溫暖的地熱氣泡從岩縫升騰，滋養出繁茂的螢光珊瑚、海扇與巨型海藻，是整座沉沒之城最富有生機的角落。',
      en:
        'Gentle thermal vents feed dense thickets of iridescent staghorn coral, sea fans, and kelp fronds, turning the western shelf into a living lantern garden.',
    },
  },
  abyss: {
    id: 'abyss',
    title: {
      'zh-TW': '山銅深淵裂谷',
      en: 'Orichalcum Abyssal Rift',
    },
    subtitle: {
      'zh-TW': '海床下 95m 地熱海溝與巨獸骨塚',
      en: '-95m Geothermal Trench & Leviathan Ribyard',
    },
    depthRange: {
      'zh-TW': '海床下 36m — 95m',
      en: 'Depth -36m — -95m',
    },
    summary: {
      'zh-TW':
        '日光幾乎無法穿透的玄武岩深淵。炙熱的黑煙囪噴湧熔融礦脈，太古利維坦的巨型肋骨化石拱衛著最深處的裂谷聖壇。',
      en:
        'Far beneath the sunlit plateau, black-smoker chimneys vent superheated mineral plumes past colossal leviathan fossil ribs toward the primal orichalcum altar.',
    },
  },
};

export const CONDUIT_LORE: ReadonlyArray<ConduitLore> = [
  {
    id: 0,
    key: 'conduit_poseidon',
    district: 'poseidon',
    name: {
      'zh-TW': '波賽頓三叉戟節點',
      en: 'Poseidon Trident Nexus',
    },
    epithet: {
      'zh-TW': '潮汐 / Tides',
      en: 'Tides / 潮汐',
    },
    directionHint: {
      'zh-TW': '北方聖殿東側壇座 (79, -118)',
      en: 'North Sanctuary East Plinth (79, -118)',
    },
    description: {
      'zh-TW': '它只認得陽光。轉動聖殿旁的四面銅鏡，把海面落下的光一面接一面送到祭壇。',
      en: 'It answers only to sunlight. Turn the four bronze mirrors near the sanctuary and pass the light from one to the next until it reaches the altar.',
    },
  },
  {
    id: 1,
    key: 'conduit_amphitheater',
    district: 'amphitheater',
    name: {
      'zh-TW': '共鳴劇場節點',
      en: 'Resonant Theater Node',
    },
    epithet: {
      'zh-TW': '共鳴 / Resonance',
      en: 'Resonance / 共鳴',
    },
    directionHint: {
      'zh-TW': '東南下沉劇場舞台 (57, 100)',
      en: 'Southeast Theater Stage (57, 100)',
    },
    description: {
      'zh-TW': '它只認得音樂。在劇場舞台聽五根水晶唱歌，再照順序敲回去，一共三段。',
      en: 'It answers only to music. Listen to the five crystals on the stage and play the tune back, three phrases in all.',
    },
  },
  {
    id: 2,
    key: 'conduit_shipwreck',
    district: 'shipwreck',
    name: {
      'zh-TW': '山銅船體核心',
      en: 'Orichalcum Hull Core',
    },
    epithet: {
      'zh-TW': '山銅 / Orichalcum',
      en: 'Orichalcum / 山銅',
    },
    directionHint: {
      'zh-TW': '西南沉船外舷礁丘 (-136, 128)',
      en: 'Southwest Wreck Outer Reef (-136, 128)',
    },
    description: {
      'zh-TW': '它只認得速度。九個金環沿著沉船上方的洋流排列，要在時間內全部穿過。',
      en: 'It answers only to speed. Nine gold rings follow the current over the wreck, and you must clear them all in time.',
    },
  },
  {
    id: 3,
    key: 'conduit_abyss',
    district: 'abyss',
    name: {
      'zh-TW': '深淵地熱核心',
      en: 'Abyssal Geothermal Heart',
    },
    epithet: {
      'zh-TW': '地熱 / Abyssal Core',
      en: 'Abyssal Core / 地熱',
    },
    directionHint: {
      'zh-TW': '北西北 -95m 深淵裂谷中央 (-78, -245)',
      en: 'NNW -95m Abyssal Rift Floor (-78, -245)',
    },
    description: {
      'zh-TW': '它只認得勇氣。潛進漆黑的裂谷，避開守在那裡的巨鯊，把手放在祭壇上四秒。',
      en: 'It answers only to nerve. Go down into the dark, slip past the titan that guards it, and keep your hand on the altar for four seconds.',
    },
  },
];

export const STELE_LORE: ReadonlyArray<SteleLore> = [
  {
    id: 0,
    key: 'stele_plaza',
    district: 'plaza',
    epoch: {
      'zh-TW': '星曆第 1 紀元・天頂之盟',
      en: 'Epoch I · Covenant of the Zenith',
    },
    title: {
      'zh-TW': '第一碑文：太陽星盤的鑄造',
      en: 'Stele I: Forging of the Solar Astrolabe',
    },
    chronicle: {
      'zh-TW': [
        '當克雷托與波賽頓的後裔在十重水環之間立起穹頂，我們將天空的軌道鑄成四重山銅環。星盤並不只是量測日光與潮汐的儀器，更是維繫整座城邦重力、照明與水脈循環的心臟。',
        '凡踏入中央廣場者皆須立誓：唯有四方元素導管同頻共振，中央晶球方會以太陽的金輝甦醒，照亮深海永夜。',
      ],
      en: [
        'When the descendants of Cleito raised the central dome across the concentric rings, we forged the paths of the heavens into four interlocking rings of living orichalcum. The Astrolabe was never a mere clock; it governed the city’s tides, light, and harmonic balance.',
        'Every navigator who crossed the Plaza read this oath: only when all four elemental conduits resonate in unison shall the central sphere rekindle with solar fire against the abyssal night.',
      ],
    },
  },
  {
    id: 1,
    key: 'stele_colonnade',
    district: 'colonnade',
    epoch: {
      'zh-TW': '星曆第 2 紀元・環廊議會',
      en: 'Epoch II · Council of the Peristyle',
    },
    title: {
      'zh-TW': '第二碑文：八神殿的幾何律',
      en: 'Stele II: Geometry of the Eight Shrines',
    },
    chronicle: {
      'zh-TW': [
        '四十八柱迴廊將內城劃分為八分儀，每一座神殿對應一種星象方位與海流節律。工匠們在白石縫隙中澆鑄赤色山銅，使整圈柱陣成為一座巨大的磁場線圈。',
        '每當晨光透過水層灑落柱間，祭司便能從地面焦散紋的偏移讀出遠方深海溝的壓力變化。',
      ],
      en: [
        'The forty-eight columns divided the inner citadel into octants, aligning each ring shrine with a stellar bearing and seasonal current. Artisans poured molten orichalcum into the stone joints, turning the entire peristyle into an architectural coil.',
        'Whenever sunlight refracted through the surface canopy, priests read the shifting caustic lattices across the marble floor to forecast pressure surges in the outer trench.',
      ],
    },
  },
  {
    id: 2,
    key: 'stele_canal',
    district: 'canal',
    epoch: {
      'zh-TW': '星曆第 3 紀元・百艦入港',
      en: 'Epoch III · Passage of the Hundred Fleets',
    },
    title: {
      'zh-TW': '第三碑文：潮汐運河之歌',
      en: 'Stele III: Song of the Tidal Canals',
    },
    chronicle: {
      'zh-TW': [
        '環形運河以七十八與九十二公尺雙堤束水，無須槳櫓，船隻便能乘著人工旋流繞城巡航。四座飛虹石橋下掛滿藍晶燈盞，為夜歸的採礦船指引歸途。',
        '如今水閘已沉寂千年，唯有流過橋墩的微弱旋渦，仍在重複當年引導艦隊的節拍。',
      ],
      en: [
        'Bounded by twin stone embankments, the concentric canal propelled vessels around the citadel using tuned current gyres rather than oars. Beneath its four arched bridges, crystal lanterns guided ore-ships home through twilight surf.',
        'Though the sluice gates fell silent ages ago, the lingering eddies around these bridge piers still trace the exact cadence of the ancient tideway.',
      ],
    },
  },
  {
    id: 3,
    key: 'stele_poseidon',
    district: 'poseidon',
    epoch: {
      'zh-TW': '星曆第 4 紀元・海皇垂眸',
      en: 'Epoch IV · Gaze of the Sea King',
    },
    title: {
      'zh-TW': '第四碑文：波賽頓巨像的隕落',
      en: 'Stele IV: Fall of Poseidon’s Colossus',
    },
    chronicle: {
      'zh-TW': [
        '高踞北方聖殿的巨像曾高舉三叉戟，向星盤廣場致意；鑄像所用的山銅純度之高，令它在百步之外仍散發溫潤金輝。',
        '然而在裂谷初次撕裂海床的那個夜晚，震波折斷了巨像的冠首與長戟。我們未曾將其扶起——就讓傾落的冠冕作為警示，提醒後人勿過度索取地核之火。',
      ],
      en: [
        'Facing the central plaza from the northern steps, the great colossus once raised its orichalcum trident in eternal salute. So pure was the alloy of its armor that divers saw its warm luster from across the ring.',
        'On the night the southern rift first tore open the seafloor, a violent tremor sheared away both crown and trident. We left them where they fell as a silent warning against over-harvesting the mantle below.',
      ],
    },
  },
  {
    id: 4,
    key: 'stele_amphitheater',
    district: 'amphitheater',
    epoch: {
      'zh-TW': '星曆第 5 紀元・千音共鳴',
      en: 'Epoch V · Chorus of the Deep Basin',
    },
    title: {
      'zh-TW': '第五碑文：聲納與水聲之書',
      en: 'Stele V: Codex of Hydroacoustics',
    },
    chronicle: {
      'zh-TW': [
        '為傾聽深海巨獸與地殼的脈動，樂師與水文學家向下開鑿八公尺，建成這座負標高共鳴劇場。石階弧度經過精密計算，能將微弱的低頻震動聚攏於中央石臺。',
        '在大沉沒前夕，正是這座劇場最先捕捉到裂谷深處傳來的長鳴——比海嘯早了整整七日。',
      ],
      en: [
        'To listen to both leviathans and tectonic tremors, acousticians excavated this amphitheater eight meters beneath the city datum. Its curved stone tiers focus distant low-frequency waves directly onto the central dais.',
        'Seven days before the Great Submersion, it was here that listeners first heard the long, mournful groan rising from the ruptured abyss.',
      ],
    },
  },
  {
    id: 5,
    key: 'stele_shipwreck',
    district: 'shipwreck',
    epoch: {
      'zh-TW': '星曆第 6 紀元・最後航線',
      en: 'Epoch VI · The Final Crossing',
    },
    title: {
      'zh-TW': '第六碑文：山銅巨艦的擱淺',
      en: 'Stele VI: Wreck of the Ore-Barque',
    },
    chronicle: {
      'zh-TW': [
        '這是最後一艘自裂谷採礦站返航的重型木鐵複合艦，船艙封存著足以維持星盤運轉百年的精煉山銅錠。當渦流吞噬外環城牆時，舵手選擇衝向城牆缺口以護住船艙導流核心。',
        '木質船骨雖已被海水侵蝕，艙底的山銅導流核卻依然完好，等待著聲納喚醒它的脈衝。',
      ],
      en: [
        'The last heavy ore-barque to ascend from the rift stations carried enough refined orichalcum to power the Astrolabe for a century. When a sudden maelstrom breached the outer wall, the helmsman drove the hull aground to preserve its shielded core.',
        'Centuries of brine have softened its cedar ribs, yet the orichalcum conduit resting just beyond its prow still awaits a resonant pulse.',
      ],
    },
  },
  {
    id: 6,
    key: 'stele_gardens',
    district: 'gardens',
    epoch: {
      'zh-TW': '星曆第 7 紀元・生命回潮',
      en: 'Epoch VII · Return of the Living Tide',
    },
    title: {
      'zh-TW': '第七碑文：珊瑚花園的庇護',
      en: 'Stele VII: Sanctuary of the Coral Shelf',
    },
    chronicle: {
      'zh-TW': [
        '當人類撤離沉沒的穹頂，海洋沒有留下荒蕪，而是沿著西側溫熱泉眼種下無數發光珊瑚與巨藻。魚群在斷柱之間築巢，巨型鬼蝠魟則學會乘著舊日的靈脈上升氣流滑翔。',
        '若你貼近鬼蝠魟的翼尖順流而行，便能感受到整座城市的水脈並未死去，只是換了一種呼吸方式。',
      ],
      en: [
        'When the citizens departed the sinking domes, the ocean refused to leave a desert. Along these warm western vents, radiant corals, sea fans, and towering kelp took root around the fallen marble.',
        'Even the great manta rays learned to ride the city’s lingering updrafts; glide within their slipstream, and you will feel the living breath of Atlantis.',
      ],
    },
  },
  {
    id: 7,
    key: 'stele_abyss',
    district: 'abyss',
    epoch: {
      'zh-TW': '星曆第 8 紀元・大沉沒之刻',
      en: 'Epoch VIII · Hour of the Great Submersion',
    },
    title: {
      'zh-TW': '第八碑文：深淵裂谷與大沉沒',
      en: 'Stele VIII: The Abyssal Rift & Great Submersion',
    },
    chronicle: {
      'zh-TW': [
        '所有山銅皆源自這條海床下九十五公尺的熾熱裂谷。礦工在黑煙囪與太古利維坦的化石肋骨之間開鑿導管，卻也意外削弱了地殼封層。當四座節點過度超載，整片大陸在一夜之間安靜地滑入碧藍深海。',
        '如今四條靈脈重新等待校準——不為重返陸地，而為讓深淵之底再次燃起那座不滅的黃金星盤。',
      ],
      en: [
        'Every ounce of Atlantean orichalcum was mined from this ninety-five-meter basalt rift. Beneath black smokers and the fossilized ribs of primeval leviathans, engineers tapped the mantle itself—until an overload fractured the shelf and lowered the entire citadel into the sea.',
        'Now the conduits await recalibration once more—not to raise the city back to air, but to awaken the eternal golden Astrolabe in the heart of the abyss.',
      ],
    },
  },
];

export function getDistrictLore(id: DistrictId): DistrictLore {
  return DISTRICT_LORE[id];
}

export function getConduitLore(id: number): ConduitLore | undefined {
  return CONDUIT_LORE[id];
}

export function getSteleLore(id: number): SteleLore | undefined {
  return STELE_LORE[id];
}
