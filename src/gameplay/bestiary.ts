/** Codex entries for everything that swims. The notes are real marine biology unless marked as legend. */
import type { BilingualText } from './loreData';
import type { SpeciesId } from './expedition';

export interface SpeciesEntry {
  name: BilingualText;
  latin: string;
  where: BilingualText;
  fact: BilingualText;
  legend?: boolean;
}

export const BESTIARY: Readonly<Record<SpeciesId, SpeciesEntry>> = {
  tang: {
    name: { 'zh-TW': '藍倒吊', en: 'Blue tang' }, latin: 'Paracanthurus hepatus',
    where: { 'zh-TW': '珊瑚秘苑、內城礁石', en: 'Coral gardens and inner reefs' },
    fact: { 'zh-TW': '尾巴根部藏著一對像手術刀的硬棘，受威脅時會豎起來自衛。牠啃食藻類，等於幫珊瑚除草。', en: 'A pair of scalpel-sharp spines sits at the base of its tail and stands up when it feels threatened. It grazes on algae, which keeps corals from being smothered.' },
  },
  angel: {
    name: { 'zh-TW': '皇后神仙魚', en: 'Emperor angelfish' }, latin: 'Pomacanthus imperator',
    where: { 'zh-TW': '珊瑚秘苑、劇場周邊', en: 'Coral gardens, around the theatre' },
    fact: { 'zh-TW': '幼魚是深藍底配白色同心圓，長大後換成黃藍直紋，差異大到曾被當成兩種魚。', en: 'Juveniles are dark blue with white rings and adults wear yellow stripes. The two look so different that they were once thought to be separate species.' },
  },
  butterfly: {
    name: { 'zh-TW': '蝴蝶魚', en: 'Butterflyfish' }, latin: 'Chaetodon sp.',
    where: { 'zh-TW': '珊瑚秘苑、廣場南側', en: 'Coral gardens, south of the plaza' },
    fact: { 'zh-TW': '黑色條紋遮住真正的眼睛，尾端的黑斑像一隻假眼，讓掠食者咬錯方向。', en: 'A dark band hides the real eye while a spot near the tail imitates one, so attackers often strike the wrong end.' },
  },
  anthias: {
    name: { 'zh-TW': '海金魚', en: 'Anthias' }, latin: 'Pseudanthias sp.',
    where: { 'zh-TW': '成群停在珊瑚上方', en: 'In clouds just above the coral' },
    fact: { 'zh-TW': '出生時全是雌魚。群裡的雄魚消失後，最強壯的雌魚會在幾週內變成雄魚。', en: 'All of them are born female. When the resident male disappears, the dominant female turns into a male within weeks.' },
  },
  jack: {
    name: { 'zh-TW': '六帶鰺', en: 'Bigeye trevally' }, latin: 'Caranx sexfasciatus',
    where: { 'zh-TW': '圍著星盤穹頂打轉', en: 'Circling the astrolabe dome' },
    fact: { 'zh-TW': '白天聚成旋轉的魚群龍捲風，讓掠食者很難鎖定單一目標；到了晚上才散開獵食。', en: 'By day they turn in a slow tornado that makes it hard to single out one fish. At night the school breaks up to hunt.' },
  },
  sardine: {
    name: { 'zh-TW': '沙丁魚', en: 'Sardine' }, latin: 'Sardinella sp.',
    where: { 'zh-TW': '南大道上空、沉船上方', en: 'Above the south avenue and the wreck' },
    fact: { 'zh-TW': '身體兩側的「側線」能感覺鄰居推動的水流，所以上千條魚可以幾乎同時轉彎。', en: 'The lateral line along each flank feels the water pushed by its neighbours, which is how thousands can turn almost as one.' },
  },
  grouper: {
    name: { 'zh-TW': '石斑魚', en: 'Coral grouper' }, latin: 'Plectropomus sp.',
    where: { 'zh-TW': '沉船內外、聖殿基座', en: 'In and around the wreck, by the sanctuary' },
    fact: { 'zh-TW': '牠會對海鰻搖頭示意，邀牠一起打獵：海鰻鑽縫隙趕魚，石斑在外面等。', en: 'It shakes its head at moray eels to invite them hunting. The eel flushes prey out of crevices while the grouper waits outside.' },
  },
  lantern: {
    name: { 'zh-TW': '燈籠魚', en: 'Lanternfish' }, latin: 'Myctophidae',
    where: { 'zh-TW': '深淵裂谷', en: 'The abyssal rift' },
    fact: { 'zh-TW': '肚子上的發光器能抵銷自己的影子。牠們每晚上浮覓食、清晨下潛，是地球上規模最大的動物遷徙之一。', en: 'Light organs on its belly cancel out its own shadow. Every night these fish rise to feed and sink again at dawn, one of the largest animal migrations on Earth.' },
  },
  turtle: {
    name: { 'zh-TW': '綠蠵龜', en: 'Green sea turtle' }, latin: 'Chelonia mydas',
    where: { 'zh-TW': '珊瑚秘苑、南側礁石', en: 'Coral gardens and the southern reef' },
    fact: { 'zh-TW': '沙子的溫度決定小海龜的性別：越暖，雌龜越多。長大後牠能靠地球磁場找回出生的海灘。', en: 'The warmth of the sand decides the sex of the hatchlings: warmer nests give more females. Adults use the Earth’s magnetic field to find the beach where they were born.' },
  },
  manta: {
    name: { 'zh-TW': '鬼蝠魟', en: 'Manta ray' }, latin: 'Mobula birostris',
    where: { 'zh-TW': '城市上空的水層（靠近按 E 可以搭乘）', en: 'Open water above the city (press E nearby to ride)' },
    fact: { 'zh-TW': '牠是腦部最大的魚，沒有毒刺，只濾食浮游生物。腹部的斑紋像指紋，每一隻都不同。', en: 'It has the largest brain of any fish, carries no sting and eats only plankton. The spots on its belly are as individual as fingerprints.' },
  },
  jelly: {
    name: { 'zh-TW': '水母', en: 'Jellyfish' }, latin: 'Scyphozoa',
    where: { 'zh-TW': '沉船上方、深淵裂谷', en: 'Above the wreck and in the rift' },
    fact: { 'zh-TW': '沒有大腦、心臟和骨頭，身體約九成五是水，卻已經在海裡活了超過五億年。', en: 'It has no brain, heart or bones and is about 95% water, yet its kind has been drifting for more than 500 million years.' },
  },
  reef_shark: {
    name: { 'zh-TW': '礁鯊', en: 'Reef shark' }, latin: 'Carcharhinus sp.',
    where: { 'zh-TW': '沉船、聖殿與西北外城巡邏', en: 'Patrolling the wreck, the sanctuary and the north-west wall' },
    fact: { 'zh-TW': '鼻子前端的小孔能感應微弱電場，連獵物的心跳都藏不住。遇到牠時放慢動作，或用聲納把牠嚇跑。', en: 'Pores on its snout sense faint electric fields, even a heartbeat. If one shows interest, slow down, or drive it off with sonar.' },
  },
  giant_shark: {
    name: { 'zh-TW': '深淵巨鯊', en: 'Rift titan' }, latin: 'Otodus megalodon（傳說）',
    where: { 'zh-TW': '深淵祭壇周圍', en: 'Around the altar in the rift' },
    fact: { 'zh-TW': '虛構的守衛，靈感來自巨齒鯊。真正的巨齒鯊約在三百六十萬年前滅絕，牙齒可長達十八公分。', en: 'An invented guardian inspired by megalodon. The real one died out about 3.6 million years ago and had teeth up to 18 cm long.' },
    legend: true,
  },
  whale: {
    name: { 'zh-TW': '座頭鯨', en: 'Humpback whale' }, latin: 'Megaptera novaeangliae',
    where: { 'zh-TW': '在城市高處繞行', en: 'Circling high above the city' },
    fact: { 'zh-TW': '胸鰭約有身長的三分之一。只有雄鯨會唱長歌，同一片海域的鯨魚會唱同一首，而且每年慢慢改編。', en: 'Its flippers are about a third of its body length. Only males sing the long songs, and whales of one region share a tune that changes a little every year.' },
  },
  clown: {
    name: { 'zh-TW': '小丑魚', en: 'Clownfish' }, latin: 'Amphiprion ocellaris',
    where: { 'zh-TW': '礁石上的海葵叢裡', en: 'Among the anemones on the reef' },
    fact: { 'zh-TW': '體表黏液讓海葵的刺細胞認不出牠是外人。一叢海葵裡最大的那隻是雌魚，牠一旦消失，體型第二的雄魚會變成雌魚接手。', en: 'A coat of mucus keeps the anemone from treating it as food. The largest fish in an anemone is the female. If she disappears, the biggest male turns into a female and takes over.' },
  },
  idol: {
    name: { 'zh-TW': '角蝶魚', en: 'Moorish idol' }, latin: 'Zanclus cornutus',
    where: { 'zh-TW': '南大道兩側的礁石', en: 'The reef heads along the south avenue' },
    fact: { 'zh-TW': '背上的白色長飄帶是背鰭拉長而成。牠是鐮魚科唯一還活著的成員，用長嘴從縫隙裡挑海綿吃。', en: 'The long white pennant is a stretched part of its dorsal fin. It is the only living member of its family and picks sponges out of crevices with its narrow snout.' },
  },
  nettle: {
    name: { 'zh-TW': '太平洋海刺水母', en: 'Pacific sea nettle' }, latin: 'Chrysaora fuscescens',
    where: { 'zh-TW': '城市上方陽光照得到的水層', en: 'The sunlit water above the city' },
    fact: { 'zh-TW': '細長觸手上的刺細胞負責麻痺獵物，再由蕾絲般的口腕慢慢送進嘴裡。觸手可以長到四公尺以上。', en: 'Stinging cells on the long tentacles stun its prey, and the frilled arms then pass the meal up to the mouth. The tentacles can grow to more than four metres.' },
  },
};
