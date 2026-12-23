# SPEC.md — IP Shirt Studio

## 1. Project Overview
A JSON-driven 3D polo shirt configurator (**IP Shirt Studio** — *"Design & preview your department polo"*) built for the **International Programme Department Shirt Design Competition**. It is a **shared static web tool** that all classes can use to load a declarative JSON config and artwork assets, preview their 3D polo shirt in real time, validate competition requirements, and export high-res voting mockups and config bundles.

- **Deadline:** January 31, 2027
- **Repository:** `https://github.com/monouk-prog/IES_Shirt_Configurator.git`
- **3D Model:** `public/models/polo_shirt.glb` (optimized glTF 2.0 binary, **`3.78 MB`**)

---

## 2. Architecture & Tech Stack
- **Build Tool & Language:** Vite + TypeScript (static web app, deployable to GitHub Pages / Vercel with zero install for students)
- **3D Engine:** Three.js r186 (`GLTFLoader`, `OrbitControls`, `DecalGeometry`, `RoomEnvironment`)
- **Config Parsing & Validation:** Native `JSON.parse()` + schema/competition-rule validator (`resolveAsset()` supports exact paths, `assets/<name>`, and basename fallback)
- **Bundling / Packaging:** `jszip` for importing & exporting config + asset ZIPs and generating the example template ZIP
- **Placement Engine:** Raycasted 3D `DecalGeometry` (`src/scene/decalManager.ts`) projecting per-zone transparent 2D canvases directly onto `FABRIC_1_FRONT_1119` so logos and text never repeat or flip despite the GLB's tiling UV map
- **Fonts & Testing:** `@fontsource/inter` and `@fontsource/montserrat` bundled locally for consistent 2D canvas rendering; Playwright E2E tests (`npm run test:e2e`)
- **Bundled Default Asset:** `src/assets/Institute_of_Technology_of_Cambodia_logo.png` (ES-imported via Vite so it always loads in dev and production builds and appears in **Loaded Assets**)

---

## 3. 3D Model (`public/models/polo_shirt.glb`)
Optimized Blender-exported glTF v2 structure (**`3.78 MB`**, down from `5.74 MB` after compressing embedded button/fallback textures to `512×512` JPEGs; fabric weave maps live as WebP in `public/textures/` totaling **`706 KB`**, with default cotton at **`63 KB`**):

| Mesh / Node | Material | Verts | Texture / Attributes | Notes |
|---|---|---|---|---|
| `Object_0.002` | `FABRIC_1_FRONT_1119.004` | 63,041 | `normalTexture` (`Image_1.002`, swapped at runtime by `public/textures/{fabric}/`), `TEXCOORD_0`, `TEXCOORD_1` | Main polo fabric (torso, sleeves). No dark `Base Color` texture. |
| `Object_1.002` | `hard_FRONT_1193789.002` | 3,237 | `normalTexture` (`Image_2.002`), `TEXCOORD_0`, `TEXCOORD_1` | Sleeve trim (`colors.trim` when split, or `colors.collar`; toggled by `colors.show_trim`). |
| `Object_1.002` | `collar_FABRIC` | 2,033 | `TEXCOORD_0`, `TEXCOORD_1` | Collar underside / cuffs (`colors.collar`). |
| `Object_1.002` | `collar_OUTER` | 1,343 | `TEXCOORD_0`, `TEXCOORD_1` (`UV_CollarLine`) | Outer collar face (`colors.collar` + dedicated UV collar line shader). |
| `Object_2.002` | `FABRIC_1_FRONT_1119.002` | 5,127 | `baseColorTexture` (`Image_0.002`), `normalTexture` (`Image_1.002`), `TEXCOORD_0` | Small center detail (buttons/stitching; mapped to `colors.buttons`). |
| `Object_3.002` | `PT_FABRIC_FRONT_1104.002` | 200 | `baseColorTexture` (`Image_3.002`), `TEXCOORD_0` | Small center patch (placket/neck label; mapped to `colors.placket`). |

> **Implementation notes:**
> - **Prefix matching:** `src/scene/poloModel.ts` matches material names by prefix (e.g. `FABRIC_1_FRONT_1119*`, `hard_FRONT_1193789*`, `collar_FABRIC*`, `collar_OUTER*`, `PT_FABRIC_FRONT_1104*`, `Material1299032*`) and selects the largest `FABRIC_1_FRONT_1119*` mesh as the main body so Blender export suffixes (`.002`, `.004`, `.005`, etc.) do not break bindings.
> - **Tiling UVs & decals:** `FABRIC_1_FRONT_1119*` uses a tiling fabric-weave UV map where panels overlap. To avoid repeating/flipped artwork without modifying the GLB, placements are projected directly onto the normalized 3D mesh using `DecalGeometry` + `Raycaster`, with **per-zone signature caching** so editing one zone only rebuilds that zone.
> - **Calibrated defaults:** Projection origins, scales, and rotations live in `ZONE_SPECS` inside `src/scene/decalManager.ts`, so default JSON values stay at `offset: { x: 0, y: 0 }`, `scale: 1.0`, `rotation: 0`. A **Bounds Debug** toggle in the camera bar (revealed in **Developer mode**) shows dashed red projection borders and raycast hit points.
> - **Fabric textures:** Live **Fabric** selector swaps WebP normal (`1024×1024`) and roughness (`512×512`) maps from `public/textures/{cotton,polyester,denim}/` (`NoColorSpace`, `RepeatWrapping`, `flipY = false`).
> - **Bundle splitting & recovery:** `vite.config.ts` splits `three` and `jszip` into separate vendor chunks (`index` chunk is ~`57 KB` gzipped). `StudioScene.resume(true)` recovers cleanly after a canceled `beforeunload` dialog, bfcache restore, or WebGL context restore by resetting `OrbitControls`, rebuilding `RoomEnvironment`, refreshing shadows, and forcing decal re-upload.

---

## 4. User Workflow & Features

### 4.1 Template-First Workflow
- **Download Example Template ZIP:** Provides a working `shirt.json` + sample placeholder assets structured exactly for the configurator so students do not break the model or schema.
- **Load Project:** Primary workflow is uploading a **folder or ZIP** containing `shirt.json` + referenced local artwork assets (`.svg`, `.png`, `.jpg`, `.webp`).
- **Live JSON Editor:** Built-in editor pane for tweaking `shirt.json` in real time with instant 3D preview updates.

### 4.1.1 Visual Editor
- **Design Details:** Required `class_name`, `design_name`, and `authors` start blank with greyed-out placeholder suggestions; missing fields trigger non-blocking warnings.
- **Colors & Themes:** Unified color popover (`src/ui/colorPopover.ts`) portaled to `document.body` (`position: fixed; z-index: 1000`, viewport-clamped so scroll containers and the 3D viewport never clip it) with quick swatches, live preview swatch beside hex code, and `H / S / L` sliders with inline decimal inputs. Top-bar theme switcher cycles **Studio**, **Paper**, and **Dark** (persisted in `localStorage`).
- **Body Color Gradient:** Procedural 3D world-space shader (`polo-body-gradient-lines-v7` in `src/scene/poloModel.ts`) immune to tiling UVs — supports up to **5 color stops**, a **multi-knob distribution slider** (`0–100%`), orientation presets/slider, and up to **2 extra oriented gradient layers** blended by opacity.
- **Line Styling:** Dedicated top-level collapsible section (separate from **Artwork & Lettering**) with 2×2 target tabs (**Body**, **Collar**, **Left Trim**, **Right Trim**). Each line has independent `color`, `thickness`, `height`, `rotation`, and `pitch` sliders with inline decimal inputs (`polo-body-gradient-lines-v7` on body, `polo-collar-outer-uv-lines-v1-*` on `collar_OUTER`, `polo-trim-lines-v3` on `hard_FRONT_1193789*`). **Collar** lines sample `TEXCOORD_1` (`uv1` / `UV_CollarLine`) normalized to `collar_OUTER` bounds so stripes appear only on the outer collar fabric (with `Pitch` applying a gentle arch curve). **Left Trim** and **Right Trim** wrap around each sleeve and clip where they meet the torso (`p3.x > 0.22` / `p3.x < -0.22`). Calibrated base offsets baked into `poloModel.ts` so UI sliders start at `0° / 0°`: Collar `5.5% / 65%` (base `−12° / 90°`), Left Trim `0.5% / 23%` (base `−52° / −1°`), Right Trim `0.5% / 21%` (base `49° / −1°`).
- **Collar / Trim & Cuffs:** `colors.cuffs` has been removed completely (older JSON files containing it emit a non-blocking deprecation warning). `colors.collar` drives `collar_FABRIC*` and `collar_OUTER*`, while `colors.trim` (when enabled via **Separate collar & trim**) drives `hard_FRONT_1193789*`. **Show trim** (`colors.show_trim`) toggles trim mesh visibility.
- **Unified Block-Based Artwork & Lettering:** All 4 areas share one collapsible block editor with **Spacing between blocks (px)**, `↑` / `↓` / `×` controls, and 2 add bars (**Add text box**, **Add image**).
  - **Text box block:** Local draft preview + explicit **Apply to shirt** / **Discard** confirmation so typing never triggers 3D rebuilds. Supports alignment icons (`left`, `center`, `right`, `justify`), per-selection **bold**, **italic**, **color**, **size**, and **font** stored as structured JSON `spans`, plus **Offset & rotation**.
  - **Image block:** Asset picker, scale, rotation, and offset nudge.
- **Inline Decimal Inputs:** Every slider across the visual editor, color popovers, and **Scene** popover pairs with a compact hairline numeric input (`.slider-num-wrap`, `step="any"`) allowing exact decimal entry without fighting active drags.
- **Unified UV Zone Rules:** All 4 zones share an integrated per-zone **Auto layout** toggle (default `true`, flat section without a nested card border): when **ON**, blocks stack automatically with a clickable **3×3 alignment grid** (`align_h`: `left` / `center` / `right`, `align_v`: `top` / `center` / `bottom`), compact 2-row 4-side **Padding (%)** (`L`/`R` horizontal row, `T`/`B` vertical row; `0–45%`, default `6%`), and **Spacing/gap** (`px`), clipped to the padded safe area. Block `(X, Y)` inputs show live read-only computed positions from UV center `(0, 0)` (cached per zone and skipped when hidden). When **OFF (Freeform)**, padding/spacing/align controls hide, no safe-area clip is applied, and each block's `(x, y)` coordinates become editable from the UV map center `(0, 0)` (switching from Auto → Freeform converts stacked positions so nothing jumps). **Rotation & scale** work in both modes. `front_left_chest` is `0.442 × 0.51` (`1024 × 1184`). Overflowing content triggers non-blocking warnings in `Checks` and a dashed red border in **Bounds Debug**.
- **Color Popover Accessibility & Sync:** `src/ui/colorPopover.ts` labels all `H / S / L` range sliders (`aria-label`) for screen readers and keyboard/E2E testing. `VisualEditor` caches the last synced `ShirtConfig` to avoid redundant `JSON.parse()` on every slider tick.
- **Developer Mode:** Hidden by default under `More ▾ → Developer mode` (persisted in `localStorage`), revealing the `shirt.json` tab and **Bounds Debug** button.
- **Synchronization:** Visual edits update JSON and preview together (skipping 3D decal rebuilds when only colors/gradient/meta change). Schema errors pause visual controls and preserve the last valid preview.

### 4.2 Validation (Non-Blocking Warnings)
- Validates JSON syntax, schema types, required Design Details, legacy `colors.cuffs`, and missing asset references.
- Emits **non-blocking warnings** (does not block preview or export) when:
  - Any of the 4 mandatory competition zones is empty or Design Details are blank.
  - Raster artwork is low resolution for print.
  - Content extends outside its padded safe print bounds (`overflowZones`).
  - An uploaded older `shirt.json` still contains `colors.cuffs`.

### 4.3 3D Studio Viewer
- Configurable studio backdrop matching the active theme (**Studio**, **Paper**, **Dark**) with soft ambient + directional three-point lighting, `RoomEnvironment` PBR IBL (`PMREMGenerator`), `PCFShadowMap`, and `THREE.Timer` + `setAnimationLoop`.
- Interactive `OrbitControls`, preset camera buttons aligned with wearer orientation (**Front**, **Back**, **Left Sleeve** (`+X`), **Right Sleeve** (`-X`), and developer-only **Bounds Debug**), plus a collapsible **Scene** popover for **directional key light intensity**, **key light angle** (orbits only the key light), and **3D backdrop color**.

### 4.4 Export
1. **Voting Mockup (`1_Mockup_For_Voting.png`):** High-res **2×2 grid** showing Front, Back, Left Sleeve, and Right Sleeve with a header containing the class/design name and color swatches (including active gradient stops; cuff swatch/footer removed).
2. **Config + Assets Bundle (`.zip`):** Exports the current `shirt.json` and all referenced artwork assets so each class can submit their reproducible editable package.

---

## 5. Draft `shirt.json` Schema

```json
{
  "meta": {
    "class_name": "",
    "design_name": "",
    "authors": []
  },
  "colors": {
    "body": "#F5F5F0",
    "body_gradient": {
      "enabled": false,
      "stops": ["#1B2A4A"],
      "positions": [0, 100],
      "angle": 0,
      "layers": []
    },
    "collar": "#1B2A4A",
    "placket": "#1B2A4A",
    "buttons": "#FFFFFF"
  },
  "patterns": {
    "collar_stripes": { "enabled": false, "colors": ["#FFFFFF"], "width": 6 },
    "cuff_stripes": { "enabled": false, "colors": ["#FFFFFF"], "width": 6 },
    "lines": [
      {
        "target": "left_trim",
        "color": "#FFFFFF",
        "thickness": 0.5,
        "height": 23,
        "rotation": -52,
        "pitch": -1
      }
    ]
  },
  "placements": {
    "front_left_chest": {
      "gap": 24,
      "blocks": [
        {
          "type": "image",
          "asset": "assets/Institute_of_Technology_of_Cambodia_logo.png",
          "offset": { "x": 0, "y": 0 },
          "scale": 1.0,
          "rotation": 0
        }
      ],
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    },
    "back": {
      "gap": 28,
      "blocks": [
        {
          "type": "text",
          "align": "center",
          "font": "Montserrat, sans-serif",
          "color": "#1B2A4A",
          "size": 67,
          "spans": [{ "text": "International Programme", "bold": true }],
          "offset": { "x": 0, "y": 0 }
        },
        {
          "type": "text",
          "align": "center",
          "font": "Inter, sans-serif",
          "color": "#334155",
          "size": 26,
          "spans": [{ "text": "Computer Science • Business • Engineering" }],
          "offset": { "x": 0, "y": 0 }
        }
      ],
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    },
    "left_sleeve": {
      "gap": 16,
      "blocks": [
        {
          "type": "text",
          "align": "center",
          "font": "Montserrat, sans-serif",
          "color": "#1B2A4A",
          "size": 52,
          "spans": [
            { "text": "Gen 1\n", "size": 48, "bold": true },
            { "text": "CS", "size": 66, "bold": true }
          ],
          "offset": { "x": 0, "y": 0 }
        }
      ],
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    },
    "right_sleeve": {
      "gap": 16,
      "blocks": [
        {
          "type": "text",
          "align": "center",
          "font": "Montserrat, sans-serif",
          "color": "#1B2A4A",
          "size": 52,
          "spans": [
            { "text": "Gen 1\n", "size": 48, "bold": true },
            { "text": "CS", "size": 66, "bold": true }
          ],
          "offset": { "x": 0, "y": 0 }
        }
      ],
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    }
  }
}
```

---

## 6. Competition Rules & Constraints

### Eligibility & Workflow
- Open to all students in the International Programme.
- **Class-level submissions:** Designs must be vetted internally within each class/group and submitted via class monitors for final voting.
- Each class must submit **at least one design**.
- **Winner selection:** Final voting + vetting with the Department Head.
- **Prize:** The winning design becomes the official department shirt.
- **Contact:** Competition coordinator or class monitors.

### Mandatory Placements
| Zone | Requirement | Notes |
|---|---|---|
| **Front (Left Chest)** | University logo | Wearer's left (viewer's right when facing front). No logo restriction rules. |
| **Back** | Department name (top) + Program & majors listed below | Centered on upper-to-mid back. |
| **Left Arm Sleeve** | Generation (`Gen 1`, `Gen 2`, ...) + Major abbreviation | ~2–3 in (5–7.5 cm) wide. |
| **Right Arm Sleeve** | Generation (`Gen 1`, `Gen 2`, ...) + Major abbreviation | ~2–3 in (5–7.5 cm) wide. |

### Shirt & Color Guidelines
- Any color is allowed.
- **Preferred:** Light, formal colors suitable for official occasions (other colors are acceptable if they work well).

### Submission Format (Per Class)
Each class submits a folder/ZIP containing:
1. **Voting Mockup:** Front, Back, and Both Sleeves view (`.png` / `.jpg`).
2. **Configurator Package:** `shirt.json` + referenced artwork assets.
3. **Print-Ready Artwork** *(for final production)*: Separated flat files on transparent backgrounds (`.AI`, `.SVG`, `.EPS`, editable `.PDF`, or 300 DPI `.PNG`).
4. **Color & Size Guide** *(for final production)*: 1-page PDF listing fabric type, shirt/collar/ink hex codes, font names, and approximate print dimensions.

```text
Class_A_Submission/
├── 1_Mockup_For_Voting.png
├── shirt_config_bundle.zip
└── 2_Print_Ready_Artwork/
    ├── front_left_chest_logo.svg
    ├── back_department_text.svg
    ├── left_sleeve.svg
    ├── right_sleeve.svg
    └── color_and_size_guide.pdf
```
