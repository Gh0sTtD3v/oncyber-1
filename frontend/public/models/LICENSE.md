# Avatar and model licenses

These models are **not** covered by the repository's MIT license.

Oncyber uses them under rights granted to Oncyber by their creators and
partner projects. Some declare redistribution or commercial restrictions in
their own metadata. Those restrictions still apply to anyone else.

Forks and other projects may not reuse, redistribute or modify these files
unless the license below allows it, or they get permission from the rights
holder. The license column is read from each file's embedded VRM metadata
(`VRM` 0.x `meta` or `VRMC_vrm` 1.0 `meta`).

## Open licenses

The following models are dedicated to the public domain (CC0) by their author
and may be reused freely. `Seed-san.vrm` (VirtualCast, Inc.) is under the
VRM Public License 1.0 and allows redistribution and modification, with
credit. `figure_male.vrm` is that author's `Base_Male` cut down to its skin
and face, with no images, by `tasks/avatar-figure`, and `figure_male.packed.vrm`
the same figure packed for the wire:

| File | Title | Author (from metadata) | Declared license |
| --- | --- | --- | --- |
| `figure_male.vrm` | Base_Male | VRoidプロジェクト | CC0; commercial use: Allow |
| `figure_male.packed.vrm` | Base_Male | VRoidプロジェクト | CC0; commercial use: Allow |
| `Summer_L1.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `Summer_Unlit_1.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `big.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `reduced.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `scaled.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `summer_unlit_fixed.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `summer_unlit_fixed_scaled.glb` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `summer_unlit_fixed_scaled.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `summer_unlit_fixed_scaled2.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `testscale2.vrm` | summer.jpg | NeonGlitch86 | CC0; commercial use: Allow |
| `Seed-san.vrm` | Seed-san | VirtualCast, Inc. | VRM Public License 1.0; redistribution allowed; commercial use: corporation |

One cut of hair a figure can grow is read off another model's hair by
`tasks/avatar-figure` (`npm run locks`): where each of its locks runs and
how wide it is, as numbers in
`frontend/features/procedural-avatar/figure/cuts/`. No mesh and no image
of that model is kept. It keeps its model's terms:

| File | Taken from | Author (from metadata) | Declared license |
| --- | --- | --- | --- |
| `figure/cuts/layered.ts` | `Sakurada Fumiriya.vrm` ("桜田 史利矢", VRoid Hub), sha256 `a36e91b8…44b283f3` | VRoidプロジェクト | Redistribution and modification allowed; commercial use allowed; credit not required |

The hair in `hair/` is taken from other models and cut down by
`tasks/avatar-figure` (`npm run hair`), with no images. Each keeps its
model's terms:

| File | Taken from | Author (from metadata) | Declared license |
| --- | --- | --- | --- |
| `hair/sakurada.glb` | `Sakurada Fumiriya.vrm` (VRoid Hub), sha256 `a36e91b8…44b283f3` | VRoidプロジェクト | Redistribution and modification allowed; commercial use allowed; credit not required |
| `hair/bob.glb` | `AvatarSample_A.vrm`, sha256 `b86b0b8a…58ac346e` | VRoid | VRoid sample model; licence field "Other", no URL in the file |
| `hair/short.glb` | `AvatarSample_C.vrm`, sha256 `395d5b04…1688045b8a` | VRoid | VRoid sample model; licence field "Other", no URL in the file |

The shirt, trousers and shoes in `clothes/stagehand.glb` are taken from
the same Sakurada model by `tasks/avatar-figure` (`npm run clothes`):
fitted to the figure, the shirt given long sleeves and repainted white,
the trousers widened, cropped and recoloured. The tie, badge,
headphones and socks in that file are Oncyber's own. `clothes/shoes.glb`
is that model's shoes by themselves, to wear beside an outfit that has
nothing on the feet.

| File | Taken from | Author (from metadata) | Declared license |
| --- | --- | --- | --- |
| `clothes/stagehand.glb` (shirt, trousers, shoes and their texture) | `Sakurada Fumiriya.vrm` (VRoid Hub), sha256 `a36e91b8…44b283f3` | VRoidプロジェクト | Redistribution and modification allowed; commercial use allowed; credit not required |
| `clothes/shoes.glb` (the shoes and their texture) | `Sakurada Fumiriya.vrm` (VRoid Hub), sha256 `a36e91b8…44b283f3` | VRoidプロジェクト | Redistribution and modification allowed; commercial use allowed; credit not required |

## Used by Oncyber with permission

All rights are reserved by their respective holders. Oncyber's own use is
licensed. Nobody else may redistribute or reuse these files:

| File | Title | Author (from metadata) | Declared license |
| --- | --- | --- | --- |
| `03182023_-_AU_-_Chimpers_Avatar_final_4.glb` | Chimpers Avatar | — | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `03182023_-_AU_-_Chimpers_Avatar_final_4.vrm` | Chimpers Avatar | — | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `2324.vrmV01.vrm` | Voltz_Avatar #120 | BAAKO | Redistribution_Prohibited; commercial use: Disallow |
| `AliciaSolid.vrm` | アリシア-ソリッド | © DWANGO Co., Ltd. | Redistribution_Prohibited; commercial use: Disallow |
| `MALE_GUARDIANv10.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `MALE_GUARDIANv8.vrm` | GUARDIAN V8 | CLONE FORCE | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `OCman_01.vrm` | OCman | — | Redistribution_Prohibited; commercial use: Disallow |
| `PEPE.vrm` | pepe | kero | Redistribution_Prohibited; commercial use: Disallow |
| `Pepe_Avatar_VRM_v15_Final_030723.vrm` | pepe_roller_skater | — | Redistribution_Prohibited; commercial use: Disallow |
| `SACCECE.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `SACCECE2.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `Yobs.vrm` | Yobs | RTFKT | Redistribution_Prohibited; commercial use: Disallow |
| `appliedtest.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `appliedtest2.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `chim2.glb` | — | — | No embedded license |
| `chim3.vrm` | Chimpers avatar 00001 | ArtUnchained | Redistribution_Prohibited; commercial use: Disallow |
| `chimp2.vrm` | Chimpers avatar 00001 | ArtUnchained | Redistribution_Prohibited; commercial use: Disallow |
| `chimp3.vrm` | Chimpers avatar 00001 | ArtUnchained | Redistribution_Prohibited; commercial use: Disallow |
| `chimptest.vrm` | Chimpers Avatar | — | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `clonex.vrm` | Yobs | RTFKT | Redistribution_Prohibited; commercial use: Disallow |
| `cyber_pepe.vrm` | pepe_vrm_1 | — | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `cybercityold.glb` | — | — | No embedded license |
| `fem_vroid.vrm` | female vroid | jin | Other; commercial use: Allow |
| `human.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `human2.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `human8.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `meebit_09842test6.vrm` | Meebit #9842 | https://meebits.larvalabs.com/meebits/detail?index=9842 | Redistribution_Prohibited; commercial use: Disallow |
| `pepe_roller_skater_vrm0_v.2.9_handpainted.vrm` | pepe_roller_skater | — | Redistribution_Prohibited; commercial use: Disallow |
| `pepe_roller_skater_vrm0_v.2.9_handpainted_1k.vrm` | pepe_roller_skater | — | Redistribution_Prohibited; commercial use: Disallow |
| `pfp.vrm` | OCman | — | Redistribution_Prohibited; commercial use: Disallow |
| `pfp_coinHead_01.vrm` | CoinHead | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rekt.glb` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rekt.vrm` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rekt2.glb` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rekt3Dguy_v1.1.glb` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rekt3Dguy_v1.2.glb` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rektfix.glb` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `rektgoodscale.vrm` | rekt3Dguy | PrestigeW | Redistribution_Prohibited; commercial use: Disallow |
| `sound.gltf` | — | — | No embedded license |
| `untitled.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `weirdpeople_vrm1.vrm` | 1 | — | Redistribution_Prohibited; commercial use: Disallow |
| `yolo3343.vrm` | Guardian Male | Clone Force | VRM Public License 1.0; redistribution not allowed; commercial use: personalNonProfit |
| `yolomodel.glb` | — | — | No embedded license |
