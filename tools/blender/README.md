# How the models and textures are made · 模型與貼圖怎麼來的

Everything under `public/assets` is built by the scripts in this folder. Some of it starts from real things: photo scans from [Poly Haven](https://polyhaven.com) and the MakeHuman body. **Every outside source is CC0** (public domain), so nothing here carries a licence to track.

`public/assets` 裡的東西全部由這個資料夾的程式產生。部分以實物為底：Poly Haven 的照片掃描，以及 MakeHuman 的人體。**外部素材全部是 CC0**（公眾領域）。

```
 Poly Haven scans (CC0)                     numpy
   8 surfaces ──► scans.py ──┐    textures.py (bronze, polyps, skin)
                             ▼         ▼
                       public/assets/tex/*.webp ◄── sampled by the shaders in src/render

 Poly Haven scans (CC0)   Blender (Python module, no window)
   9 models ──► reef.py ─────► bommie, coral, growth, relic
                architecture.py  city, hub, arch, props
                nature.py        fan, flora, rock, crystal
                creatures.py     fish, shark, manta, whale, turtle, jellyfish, sea nettle
                ship.py          the wreck
                statue.py        Poseidon and his colossal head
        │  three levels of detail, ambient occlusion baked into vertex colours
        ▼
   $ATL_RAW/*.glb ──► gltf-transform meshopt ──► public/assets/models/*.glb
        │
        └──► anchors.py ──► src/world/anchors.json   spots where coral and weed can settle
```

## Outside sources · 外部素材

| From | Used for |
|---|---|
| [coral_fort_wall_01](https://polyhaven.com/a/coral_fort_wall_01), [rock_boulder_dry](https://polyhaven.com/a/rock_boulder_dry), [coral_mud_01](https://polyhaven.com/a/coral_mud_01), [coral_ground_02](https://polyhaven.com/a/coral_ground_02), [shell_floor_01](https://polyhaven.com/a/shell_floor_01), [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock), [coral_stone_wall](https://polyhaven.com/a/coral_stone_wall), [weathered_brown_planks](https://polyhaven.com/a/weathered_brown_planks) | stone, rock, crust, sand, rubble, algae, paving, wood |
| [boulder_01](https://polyhaven.com/a/boulder_01), [rock_moss_set_01](https://polyhaven.com/a/rock_moss_set_01), [moon_rock_03](https://polyhaven.com/a/moon_rock_03), [moon_rock_07](https://polyhaven.com/a/moon_rock_07) | the rock under the reef heads |
| [lambis_shell](https://polyhaven.com/a/lambis_shell), [marble_bust_01](https://polyhaven.com/a/marble_bust_01), [lion_head](https://polyhaven.com/a/lion_head) | shells, the fallen giant head, the guardian lions |
| [gothic_statue](https://polyhaven.com/a/gothic_statue), [horse_statue_01](https://polyhaven.com/a/horse_statue_01) | the crowned keepers and rearing horses around the rotunda |
| MakeHuman base mesh | Poseidon |

## Rebuild · 重新產生

```bash
python3.13 -m venv .venv && .venv/bin/pip install bpy==5.3.1 numpy pillow scipy
export ATL_RAW=/tmp/atl_raw && mkdir -p $ATL_RAW

# scans: scans.py fetches its photos by itself; download the 9 models as glTF into $ATL_MODELS/<name>/<name>.gltf
export ATL_SCANS=/tmp/scans ATL_MODELS=/path/to/models

# statues only: the CC0 body, read as data, nothing in it is executed
npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz && export ATL_HUMAN=$PWD/package/assets

.venv/bin/python tools/blender/scans.py               # surfaces from photo scans
.venv/bin/python tools/blender/textures.py            # the painted ones; or name them: textures.py skin
.venv/bin/python tools/blender/architecture.py city   # one group, or no argument for all
npx @gltf-transform/cli@4 meshopt $ATL_RAW/city.glb public/assets/models/city.glb --level high
.venv/bin/python tools/blender/anchors.py             # after any change to rocks or ruins
```

## Vertex colours · 頂點顏色的意思

| Channel | Stone and metal | Reef life |
|---|---|---|
| R | ambient occlusion, baked with Cycles | the same |
| G | where orichalcum shows | 0 old root .. 1 growing tip |
| B | where it glows: runes, crystal hearts | where it glows |
| A | row of the relief strip, uses UV0 | how far the current bends it |
