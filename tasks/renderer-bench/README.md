# Renderer bench: three.js vs PixiJS 3D

The lobby scene drawn twice, once with the repository's three.js
(`vendor/three`, `WebGPURenderer`) and once with PixiJS 3D (`@pixi/3d`
0.1.0 on `pixi.js` 8.23), so the two engines can be compared on the same
work.

Both draw the same thing:

- the lobby's graphite grid floor, lights and clear colour
  (`features/lobby/webgpu/backend.ts`, `lobbyEnvironment.ts`);
- a contact-shadow disc under each avatar, one instanced draw;
- a crowd in the lobby benchmark's fan layout (`crowdBenchmark.ts`), half
  walking, half idle, out of step;
- the same camera sweep, 58° field of view, 4x MSAA.

Two ways to animate the crowd:

- **skinned**: one animated model per avatar, each engine's standard path
  (three: `SkeletonUtils.clone` + `AnimationMixer`; Pixi: `Model3D` +
  its player).
- **baked**: the lobby's GPU crowd. Every clip frame's skin matrices are
  baked into a float texture and each avatar part is one instanced draw that
  skins in the vertex shader (three: TSL, as in `webgpu/avatarCrowd.ts`;
  Pixi: a WGSL shader bit on `BatchedMesh3D`, WebGPU only).

Avatars are `frontend/public/models/pfp.vrm` (light, 2.4k triangles, the
lobby's local fallback) and `AliciaSolid.vrm` (heavy VRoid, 32k triangles,
2048px PNG textures), with the same two clips added by `bake-clips.mjs`
so both engines play identical bone tracks. VRM extensions (MToon, spring
bones) are dropped: PixiJS 3D can't read them.

## Run

```sh
npm install
npm run avatars   # writes public/avatar-*.glb
npm run dev       # pick engine, crowd and size; or "Run full comparison"
```

`?engine=pixi&mode=baked&count=256` runs one case on load and leaves the
result in `window.__bench`.

## What it measures

Draws are counted by wrapping the WebGPU API itself (including render
bundles), so both engines are counted the same way.

- **fps, frame p95**: paced by the display.
- **JS**: script time per frame: animation, scene update, command encoding.
- **full frame**: script plus GPU until `onSubmittedWorkDone`, not paced.
- **ready**: from the start of the run to the first frame on screen.
