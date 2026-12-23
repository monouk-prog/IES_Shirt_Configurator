# Performance Baseline & Optimization Plan

Date: 2026-12-23
Target device: mid-range Android phone on mobile data.
Baseline only; **no app code changed**.

## 1. Current Bundle & Asset Sizes (`size-report.mjs dist`)

| Raw KB | Gzip KB | File | Loads on first visit? |
|---:|---:|---|---|
| **3,874.9** | **3,278.3** | `models/polo_shirt.glb` | Yes |
| **565.9** | **141.3** | `assets/three-C580fukw.js` | Yes |
| 342.6 | 342.7 | `textures/denim/normal.webp` | No (only if Denim selected) |
| 238.7 | 238.8 | `textures/polyester/normal.webp` | No (only if Polyester selected) |
| **188.9** | **57.1** | `assets/index-s6O0C254.js` | Yes |
| **108.3** | **107.6** | `assets/Institute_of_Technology_of_Cambodia_logo-*.png` | Yes |
| 108.3 | 107.6 | `template/assets/Institute_of_Technology_of_Cambodia_logo.png` | No (duplicate copy in `dist/`) |
| **95.2** | **29.4** | `assets/jszip-*.js` | Yes (eager import) |
| **43.5** | **8.4** | `assets/index-*.css` | Yes |
| **37.1** | **37.2** | `textures/cotton/normal.webp` | Yes (default fabric) |
| 33.3 | 33.4 | `textures/polyester/roughness.webp` | No (only if Polyester selected) |
| **26.0** | **26.1** | `textures/cotton/roughness.webp` | Yes (default fabric) |
| 27.9 | 27.9 | `textures/denim/roughness.webp` | No (only if Denim selected) |
| 162.7 | 161.8 | `assets/*-latin-*.woff` (6 legacy `.woff` files) | No (modern browsers use `.woff2`) |
| 128.7 | 128.7 | `assets/*-latin-*.woff2` (6 `.woff2` files) | Yes |
| 11.7 | 2.9 | `index.html` | Yes |
| 3.7 | 0.7 | `template/shirt.json` | Yes |
| **5,999.6** | **4,732.2** | **TOTAL (27 files)** | **~3.79 MB gzip on first visit** |

## 2. Runtime Baseline (Code-Verified vs. Not Measured in Sandbox)

| Metric | Status | Evidence / Note |
|---|---|---|
| Frames render while idle? | **Yes (continuous 60 FPS)** | `StudioScene.startLoop()` uses `renderer.setAnimationLoop(...)` (`src/scene/studio.ts`). Previous `perf/on-demand-rendering` branch was reverted per user request. |
| Pixel ratio capped? | **PASS (`≤ 2`)** | `Math.min(window.devicePixelRatio, 2)` (`src/scene/studio.ts:44`). |
| Shadow map size | `1024 × 1024` (`PCFShadowMap`) | `src/scene/studio.ts:49,85`. |
| Color/meta drags rebuild decals? | **PASS (no rebuild)** | `placementsKey` check in `src/main.ts` + per-zone signature cache in `src/scene/decalManager.ts`. |
| Decal / fabric disposal | **PASS** | `clearZone()` disposes old `geometry`, `material`, and `map`; `poloModel.dispose()` disposes cached fabric textures. |
| Slow-network time-to-shirt, `renderer.info.memory`, JS heap, per-zone decal ms | **Not measured** | Requires headless/real browser with DevTools/Playwright (bundled Chromium unavailable in this sandbox). Run locally to capture exact ms/MB. |

## 3. Ranked Optimization Candidates (by Expected Gain)

| Priority | Change | Expected Gain | Risk / Notes |
|---|---|---|---|
| **1 (Largest)** | **Meshopt geometry compression on `models/polo_shirt.glb`** (single-purpose `gltf-transform`, preserving `TEXCOORD_1` on `collar_OUTER` and all material names; register `MeshoptDecoder` on `GLTFLoader`). | **~2.0–2.5 MB** smaller gzip download (`3.28 MB` → `~0.8–1.2 MB`). Fastest win for mobile data. | Keep original backup. **Do not** run default `gltf-transform optimize` (can strip `TEXCOORD_1`). Verify all 4 views + collar lines after. |
| **2 (High)** | **Dynamic `import("jszip")`** in `src/main.ts` & `src/scene/exporter.ts` (load only on Open ZIP, Template ZIP, or Export ZIP). | **-95.2 KB raw / -29.4 KB gzip** off initial JS load & parse. | Low risk, clean async load with small button busy state. |
| **3 (Medium)** | **Downscale oversized user-uploaded images** (e.g., 4000px phone photos) inside `addAssetFromBlob()` to max `2048px` while keeping PNG/SVG crisp. | Prevents mobile RAM spikes and slow canvas draws when students upload huge photos. | Low risk; never touches original files unless > `2048px`. |
| **4 (Low–Med)** | **Remove duplicate `template/assets/Institute_of_Technology_of_Cambodia_logo.png`** from `public/` (it's already bundled in `src/assets/`). | **-108.3 KB** from `dist/` repo/deploy size. | Zero runtime risk after checking nothing fetches `./template/assets/...` directly. |
| **5 (Low)** | **Drop legacy `.woff` font files** (keep `.woff2` only) via custom `@font-face` or CSS imports. | **-162.7 KB** from `dist/` deploy size (modern browsers already skip `.woff`). | Tiny compatibility tradeoff only for very old browsers. |
| **6 (Low)** | **Already tried / optional: Idle rendering** (`requestRender()` on demand). | Big battery/heat win on phones. | Earlier branch had an issue and was reverted; only revisit with a verified test plan. |

## 4. Results (Implemented #2, #3, #4, #5 — Skipped #6)

| Metric | Before | After | Change |
|---|---:|---:|---:|
| `dist/` files | 27 | **21** | **-6 files** |
| `dist/` raw size | 5,999.6 KB | **5,731.6 KB** | **-268.0 KB** |
| `dist/` gzip size | 4,732.2 KB | **4,464.4 KB** | **-267.8 KB** |
| `jszip` on initial load | Eager (95.2 KB raw / 29.4 KB gzip) | **Lazy `import("jszip")`** | **-29.4 KB gzip off first load** |
| Duplicate `template/assets/` logo | 108.3 KB | **Removed** | **-108.3 KB** |
| Legacy `.woff` fonts | 162.7 KB (6 files) | **Removed (`.woff2` only)** | **-162.7 KB** |
| Oversized uploads (`> 2048px`) | Loaded raw into RAM/canvas | **Auto-downscaled (`max 2048px`)** | Lower phone RAM usage |
| **#1 `polo_shirt.glb` Meshopt** | 3,874.9 KB raw / 3,278.3 KB gzip | **Not run in sandbox** (`gltf-transform` unavailable) | Left untouched to protect `TEXCOORD_1` |
| **#6 Idle rendering** | Continuous 60 FPS | **Skipped per user request** | Unchanged |

### To run #1 locally (keeps `TEXCOORD_1` on `collar_OUTER` intact)
```bash
cp public/models/polo_shirt.glb public/models/polo_shirt.backup.glb
npx @gltf-transform/cli meshopt public/models/polo_shirt.backup.glb public/models/polo_shirt.glb
```
Then register `MeshoptDecoder` on `GLTFLoader` in `src/scene/poloModel.ts` and visually check all 4 views + collar lines.
