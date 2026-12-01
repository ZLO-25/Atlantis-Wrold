# 亞特蘭提斯：深淵紀元 · Atlantis: Abyssal Epoch

A real-time WebGPU underwater civilization exploration experience built with TypeScript, WGSL, Web Workers, and Web Audio API.

潛入沉沒於碧藍深海的亞特蘭提斯黃金水城——透過 WebGPU 即時體積光、GPU Compute 魚群模擬與水聲程序化音景，喚醒四方山銅導管、破譯八座古碑，並下潛至海床下 95 公尺的深淵裂谷。

---

## Features · 核心特色

- **Modern WebGPU Pipeline**
  - Compute Shader Boids (`boids.wgsl`) with spatial school attraction, alignment, separation, and sonar shockwave scattering.
  - Reverse-Z Depth Prepass + Forward HDR PBR (`scene.wgsl`) with 3D procedural caustics, directional sliding shadow map (`shadow.wgsl`), and 4-per-cell clustered point lights.
  - Half-resolution volumetric god-rays, diver spotlight scatter, 5-mip dual-Kawase bloom, ACES Filmic tonemapping, and edge-aware AA (`post.wgsl`).
  - Dynamic Resolution Scaling (DRS) driven by GPU timestamp queries (`timestamp-query`) with seamless `device.lost` recovery.
- **8 Interconnected Districts & -95m Abyssal Rift**
  - Solar Astrolabe Plaza, First Ring Colonnade, Golden Canal, Sanctuary of Poseidon, Sunken Resonant Amphitheater, Orichalcum Barque Wreck, Bioluminescent Coral Gardens, and the `-95m` Orichalcum Abyssal Rift with black smokers and leviathan fossil ribs.
- **Interactive Gameplay & Diegetic Visor HUD**
  - 6-DOF submersible physics with Spatial Collider Grid (`SpatialColliderGrid`) and Manta Ray slipstream gliding.
  - Acoustic Sonar Pulse (`[F]`) that propagates a glowing cyan wavefront, reveals buried orichalcum veins, and awakens Elemental Conduits (`0/4`) & Stelae (`0/8`).
  - Bilingual `zh-TW / EN` UI, Codex (`[J]`), Photo Mode (`[P]`) with sun elevation control & PNG capture, SRE Telemetry (`[F3]`), and a 70s Cinematic Tour.
  - **Interactive Canvas 2D Abyssal Atlas Fallback** when WebGPU is unavailable (`?nowebgpu=1`), featuring animated water caustics, clickable 8-district map, full bilingual chronicles, and Web Audio soundscape.

---

## Controls · 操作方式

### Keyboard & Mouse · 鍵盤與滑鼠
| Key / Input | Action (EN) | 操作說明 (繁體中文) |
|---|---|---|
| `W / A / S / D` or Arrow Keys | Thrust forward / strafe | 前後左右推進 |
| `Mouse` (Click viewport to lock) | Free-look pitch & yaw | 點擊畫面鎖定視角環視 |
| `Space` / `E` | Ascend (when not interacting) | 上浮（非互動時） |
| `Q` / `C` / `Ctrl` | Descend | 下潛 |
| `Shift` | Hydrodynamic boost | 加速推進 |
| `F` | Emit Sonar Pulse (attunes Conduits / decodes Stelae) | 發射聲納脈衝（喚醒導管／破譯古碑） |
| `E` | Attune nearby Conduit / Decode Stele / Ride Manta Ray | 互動／乘上鬼蝠魟滑翔 |
| `L` | Toggle Diver Spotlight | 開關探照燈 |
| `J` | Open / Close Codex Archives | 開啟／關閉銘文典籍 |
| `P` | Toggle Photo Mode | 切換深海攝影模式 |
| `F3` | Toggle SRE Performance Telemetry | 切換效能遙測面板 |
| `Esc` | Pause / Settings & Release Pointer Lock | 暫停選單與釋放滑鼠鎖定 |
| `1` – `8` (in Tour Mode) | Jump to Landmark Pose | 跳轉至指定地標視角 |

### Touch Controls · 觸控操作
- **Left Virtual Stick**: Move forward / backward / strafe
- **Right Screen Drag**: Look around
- **Action Pad**: `UP` / `DOWN` / `SONAR` / `LIGHT` / `BOOST` / `USE`

---

## URL Parameters · 網址參數

| Parameter | Description |
|---|---|
| `?lang=zh-TW` \| `?lang=en` | Force initial interface language |
| `?fly=1` | Launch directly into the 70-second Cinematic Tour |
| `?pose=0..7` | Start directly at one of the 8 landmark camera poses |
| `?q=0..2` | Force WebGPU quality tier (`0` Low, `1` Balanced, `2` High) |
| `?scale=0.25..1.0` | Fix internal render scale (disables DRS) |
| `?t=<seconds>` | Freeze simulation time at a deterministic timestamp |
| `?frames=<n>` | Render `n` frames then stop (useful for automated benchmarks) |
| `?hud=0` | Hide HUD overlay |
| `?nots=1` | Disable GPU `timestamp-query` |
| `?nowebgpu=1` | Force Interactive Canvas 2D Abyssal Atlas fallback mode |

---

## Development & Testing · 本地開發與測試

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Strict TypeScript check
npm run typecheck

# Run Vitest unit suite
npm run test

# Production build (outputs to ./dist)
npm run build
```

---

## CI/CD & GitHub Pages

The repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which automatically runs `npm ci`, `npm run typecheck`, `npm run test`, `npm run build`, and deploys `./dist` to GitHub Pages on pushes to `main`.
