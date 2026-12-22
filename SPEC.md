# SPEC.md — IP Shirt Configurator

## 1. Project Overview
A JSON-driven 3D polo shirt configurator built for the **International Programme Department Shirt Design Competition**. It is a **shared static web tool** that all classes can use to load a declarative JSON config and artwork assets, preview their 3D polo shirt in real time, validate competition requirements, and export high-res voting mockups and config bundles.

- **Deadline:** January 31, 2027
- **Repository:** `https://github.com/monouk-prog/IES_Shirt_Configurator.git`
- **3D Model:** `public/models/polo_shirt.glb` (external glTF 2.0 binary, ~8.3 MB)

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
Inspected Blender-exported glTF v2 structure (`~8.3 MB`, no Draco/KTX2 extensions):

| Mesh / Node | Material | Verts | Texture / Attributes | Notes |
|---|---|---|---|---|
| `Object_0.002` | `FABRIC_1_FRONT_1119.005` | 63,041 | `baseColorTexture` (`cotton_jersey_anisotropy_rotation_4k`), `normalTexture` (`Image_1.003`), `TEXCOORD_0`, `TEXCOORD_1` | Main polo fabric (torso, sleeves, collar/cuffs UV). |
| `Object_1.002` | `hard_FRONT_1193789.003` | 6,542 | No `baseColorTexture`, `normalTexture` (`Image_2.003`), `TEXCOORD_0` | Trim / hard parts (mapped to `colors.collar`). |
| `Object_2.002` | `FABRIC_1_FRONT_1119.006` | 5,127 | `baseColorTexture` (`Image_0.003`), `normalTexture` (`Image_1.003`), `TEXCOORD_0` | Small center detail (buttons/stitching; mapped to `colors.buttons`). |
| `Object_3.002` | `PT_FABRIC_FRONT_1104.003` | 200 | `baseColorTexture` (`Image_3.003`), `TEXCOORD_0` | Small center patch (placket/neck label; mapped to `colors.placket`). |

> **Implementation notes:**
> - **Prefix matching:** `src/scene/poloModel.ts` matches material names by prefix (e.g. `FABRIC_1_FRONT_1119*`, `hard_FRONT_1193789*`, `PT_FABRIC_FRONT_1104*`, `Material1299032*`) and selects the largest `FABRIC_1_FRONT_1119*` mesh as the main body so Blender export suffixes (`.002`, `.004`, `.005`, etc.) do not break bindings.
> - **Tiling UVs & decals:** `FABRIC_1_FRONT_1119*` uses a tiling fabric-weave UV map where panels overlap. To avoid repeating/flipped artwork without modifying the GLB, placements are projected directly onto the normalized 3D mesh using `DecalGeometry` + `Raycaster`.
> - **Calibrated defaults:** Projection origins, scales, and rotations live in `ZONE_SPECS` inside `src/scene/decalManager.ts` (derived from `Class_A_shirt_bundle.zip`), so default JSON values stay at `offset: { x: 0, y: 0 }`, `scale: 1.0`, `rotation: 0`. A **Bounds Debug** toggle in the camera bar shows dashed red projection borders and raycast hit points.
> - **Texture workaround & Blender guidelines:** Because the current `FABRIC_1_FRONT_1119.005` material has `cotton_jersey_anisotropy_rotation_4k` (a dark scalar data map) plugged into `Base Color`, `src/scene/poloModel.ts` temporarily disposes and clears `bodyEntry.mat.map` (`null`) while preserving `normalMap` so `colors.body` renders at its true brightness. Future Blender exports should connect a bright neutral cotton albedo/diffuse map (`sRGB`) — or leave `Base Color` empty — and keep embedded textures at 1K–2K. See `README.md` (**Updating the 3D model textures**) for steps.

---

## 4. User Workflow & Features

### 4.1 Template-First Workflow
- **Download Example Template ZIP:** Provides a working `shirt.json` + sample placeholder assets structured exactly for the configurator so students do not break the model or schema.
- **Load Project:** Primary workflow is uploading a **folder or ZIP** containing `shirt.json` + referenced local artwork assets (`.svg`, `.png`, `.jpg`, `.webp`).
- **Live JSON Editor:** Built-in editor pane for tweaking `shirt.json` in real time with instant 3D preview updates.

### 4.1.1 Visual Editor
- **Colors:** Pickers, hex inputs, and expandable hue/saturation/lightness sliders for shirt and text colors.
- **Placements:** Per-zone X/Y position fields, scale, a rotation slider, and a degree input. Positive Y moves up; negative Y moves down. Back department and program lines have independent text offsets using the same direction. Selecting a zone switches the preview camera.
- **Lettering:** Editable chest, department/program, and sleeve text with font selection. Inter and Montserrat are bundled locally for consistent canvas rendering.
- **Synchronization:** Visual edits update the JSON and preview together. Direct JSON edits, loaded projects, and resets update the controls. Schema errors pause the visual controls and preserve the last valid preview until corrected.
- **Serialization:** Additional JSON fields survive visual edits.
- **Model limitation:** Cuff color is saved in JSON and exports, but the supplied model has no separate cuff material for an independent preview.

### 4.2 Validation (Non-Blocking Warnings)
- Validates JSON syntax, schema types, and missing asset references.
- Emits **non-blocking warnings** (does not block preview or export) when:
  - Any of the 4 mandatory competition zones is empty.
  - Raster artwork is low resolution for print.
  - A placement extends outside its safe print bounds.

### 4.3 3D Studio Viewer
- Clean **light studio backdrop** with soft three-point lighting, `RoomEnvironment` PBR IBL (`PMREMGenerator`), `PCFShadowMap`, and `THREE.Timer` + `setAnimationLoop`.
- Interactive `OrbitControls`, preset camera buttons aligned with wearer orientation (**Front**, **Back**, **Left Sleeve** (`+X`), **Right Sleeve** (`-X`), and **Bounds Debug**), plus a collapsible **Lighting** control for intensity and rotating the studio lights around the shirt.

### 4.4 Export
1. **Voting Mockup (`1_Mockup_For_Voting.png`):** High-res **2×2 grid** showing Front, Back, Left Sleeve, and Right Sleeve with a header containing the class/design name and color swatches.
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
    "body_gradient": { "enabled": false, "stops": ["#1B2A4A"], "angle": 0 },
    "collar": "#1B2A4A",
    "placket": "#1B2A4A",
    "buttons": "#FFFFFF"
  },
  "patterns": {
    "collar_stripes": { "enabled": false, "colors": ["#FFFFFF"], "width": 6 },
    "cuff_stripes": { "enabled": false, "colors": ["#FFFFFF"], "width": 6 }
  },
  "placements": {
    "front_left_chest": {
      "type": "image",
      "asset": "assets/Institute_of_Technology_of_Cambodia_logo.png",
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    },
    "back": {
      "department_text": {
        "text": "International Programme",
        "font": "Montserrat, sans-serif",
        "color": "#1B2A4A",
        "size": 67,
        "offset": { "x": 0, "y": 0 }
      },
      "program_text": {
        "text": "Computer Science • Business • Engineering",
        "font": "Inter, sans-serif",
        "color": "#334155",
        "size": 26,
        "offset": { "x": 0, "y": 0 }
      },
      "asset": null
    },
    "left_sleeve": {
      "generation": "Gen 1",
      "major": "CS",
      "font": "Montserrat",
      "color": "#1B2A4A",
      "asset": null,
      "offset": { "x": 0, "y": 0 },
      "scale": 1.0,
      "rotation": 0
    },
    "right_sleeve": {
      "generation": "Gen 1",
      "major": "CS",
      "font": "Montserrat",
      "color": "#1B2A4A",
      "asset": null,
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
