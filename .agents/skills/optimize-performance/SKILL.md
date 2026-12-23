---
name: optimize-performance
description: Measures and improves load time, frame rate, memory and battery use of the IP Shirt Studio 3D configurator. Use when asked to optimize, speed up or shrink the app, or to fix lag, slow loading, crashes or a hot phone.
---

# Optimize performance

Target device: a mid-range Android phone on mobile data. Read `SPEC.md` and `README.md` first.

## Baseline first
Record these in `audit-output/perf.md` before changing anything:
- `npm run build`, then `node .agents/skills/optimize-performance/scripts/size-report.mjs dist` (`npm.cmd` on Windows PowerShell).
- Time until the shirt is visible with a slow network and 4x CPU throttling.
- `renderer.info.memory` (geometries, textures) and JS heap, before and after 30 edits and 3 imports.
- Time to rebuild one zone decal.
- Whether frames keep rendering while nothing changes.

## Candidates
Check the code for each first, since some may already be done.
1. Model download. The GLB (about 3.8 MB) is far larger than the app's own code, so look here first. Read the hazards below.
2. Idle rendering. Render only when something changes (camera, config, texture load, resize, export, resume).
3. Cap the pixel ratio (2 or lower on phones) and review shadow map size.
4. Memory. Dispose old decal geometry, canvas textures and fabric textures on every rebuild, swap and import.
5. Color drags and meta typing must not rebuild decals (the spec says they don't; verify).
6. Load on demand: `jszip` by dynamic import, unselected fabric textures, unused font weights and subsets.
7. Large uploaded images: downscale to the size the zone canvas needs, without lowering print or mockup quality.

## GLB hazards
- Keep a copy of the original file.
- Do not run `gltf-transform optimize` with default settings. It can remove `TEXCOORD_1` (`UV_CollarLine`, which no glTF material references), join meshes, merge materials or simplify geometry. That breaks collar lines, material name matching or decal placement.
- If compressing, use single-purpose commands (for example meshopt) and register the matching decoder on `GLTFLoader`. Quantization changes raw positions and UVs, so recheck code that reads them directly (decals, collar shader).
- Compare before and after with `gltf-transform inspect`: material names, `TEXCOORD_1` on `collar_OUTER`. Then compare screenshots of all four camera views with artwork and all four lines on.

## Rules
- One change at a time. Record the before and after number. Revert if the gain is not measurable.
- Do not change `ZONE_SPECS`, line offsets or `shirt.json` meaning. Saved designs must look the same.
- After each change, run `npm run build` and `npm run test:e2e`.
- Say which numbers came from throttled desktop emulation and which from a real phone.
