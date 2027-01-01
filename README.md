# 亞特蘭提斯：深淵紀元 · Atlantis: Abyssal Epoch

**▶ [zlo-25.github.io/Atlantis-Wrold](https://zlo-25.github.io/Atlantis-Wrold/)**

在瀏覽器裡潛進沉沒的亞特蘭提斯。通過四場試煉、喚醒四條靈脈，讓城市中央的大星盤重新發光。

Dive through sunken Atlantis in your browser. Pass four trials, wake four ley lines and set the great astrolabe alight again.

## 怎麼玩 · How to play

```
             讀第一座石碑 First stele
                      │
      ┌───────────┬───┴────────┬─────────────┐
   潮汐 Tides  共鳴 Resonance  疾流 Currents  黑暗 Darkness
   轉四面銅鏡    重現水晶旋律    限時穿越九環    避開巨鯊、守住祭壇
   mirrors      melody         ring race      titan shark
      └───────────┴───┬────────┴─────────────┘
                      ▼
            重啟大星盤 Restart the astrolabe
```

Any order works. On the way there are 30 relics, which upgrade your tank, thruster and sonar, and 17 species to scan for the codex.

| | 遠征 Expedition | 放鬆 Relaxed |
|---|---|---|
| 氧氣 Air | 會用完，到氣泡泉補充 · runs out, refill at bubble vents | 無限 · endless |
| 鯊魚 Sharks | 會跟蹤並攻擊，用聲納嚇跑 · stalk and bite, sonar scares them | 只會好奇 · only curious |
| 競速 Ring race | 27 s | 48 s |

### 操作 · Controls

| Key | 動作 | Action |
|---|---|---|
| `W A S D`, mouse | 游動、轉頭 | Swim, look |
| `E` / `Q` | 上浮、下潛；靠近東西時 `E` 是互動 | Up, down; `E` interacts when something is in reach |
| `Shift` | 加速 | Sprint |
| `F` | 聲納：嚇跑鯊魚、讀石碑、顯示附近遺物 | Sonar: scares sharks, reads steles, shows relics nearby |
| `R` (hold) | 掃描生物 | Scan a species |
| `L` | 頭燈 | Headlamp |
| `T` | 切換目標 | Switch goal |
| `J` `P` `F3` `Esc` | 典籍、拍照、效能、設定 | Codex, photo mode, performance, settings |

Phones get a stick on the left, look on the right, and buttons for the rest.

## 怎麼做的 · How it is built

```
 Photo scans (CC0)
        │
        ▼
 Blender 5.3 (Python)          Web Worker                 Three.js r188 (WebGL 2)
 models, textures    ──.glb──► places ~36,700 objects ──► draws the scene ──► browser
 tools/blender                 bakes ground and glow      src/render
                                     │                        ▲
                                     ▼                        │ positions, light, state
                               rules of the dive  ────────────┘
                               src/gameplay
```

- **`tools/blender`** makes every model and texture, partly from CC0 photo scans. See its [README](tools/blender/README.md).
- **`src/world`** builds the map: terrain, layout, colliders, baked light. `growth.ts` lets coral, sponges and weed settle on every rock and ruin.
- **`src/render`** draws it: caustics, light shafts, colour lost with depth, depth of field, three levels of detail. Each frame is drawn at about two thirds of the picture size and nudged by a fraction of a pixel, and the last frames are added up into one sharp picture. The render size follows the measured GPU time, aiming at 11 ms a frame, and quality drops a level when that is not enough.
- **`src/gameplay`** holds the rules with no drawing code, so the tests can play a whole expedition with the real swimming physics. `tour.ts` is the shot list of the 70-second film.
- **`src/audio`** synthesises all sound and music. There are no audio files.

## 網址參數 · URL parameters

| Parameter | Effect |
|---|---|
| `?bench=1` | Play the 70 s film once, then show average, p99 and worst frame time |
| `?fly=1` | Start in the tour |
| `?pose=0..7` | Start at a landmark |
| `?q=0..2` | Force quality: low, balanced, high |
| `?scale=0.25..1` | Fix the render scale |
| `?w=2560&h=1440` | Fix the canvas size |
| `?t=<seconds>` | Freeze time |
| `?hud=0`, `?lang=en`, `?lang=zh-TW` | Hide the HUD, pick the language |
| `?nogpu=1` | Show the flat map used when 3D is unavailable |

## 開發 · Development

```bash
npm install
npm run dev        # local server
npm run typecheck
npm run test
npm run build      # to ./dist
```

A push to `main` runs all of these and publishes `./dist` to GitHub Pages.
