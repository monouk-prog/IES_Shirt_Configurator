# SPEC.md — IP Shirt Configurator

## 1. Project Overview
A YAML-driven 3D polo shirt configurator built for the **International Programme Department Shirt Design Competition**. It is a **shared static web tool** that all classes can use to load a declarative YAML config and artwork assets, preview their 3D polo shirt in real time, validate competition requirements, and export high-res voting mockups and config bundles.

- **Deadline:** January 31, 2027
- **Repository:** `ip-shirt-configurator`
- **3D Model:** `polo_shirt.glb` (external glTF 2.0 binary, ~7.6 MB)

---

## 2. Architecture & Tech Stack
- **Build Tool & Language:** Vite + TypeScript (static web app, deployable to GitHub Pages / Vercel with zero install for students)
- **3D Engine:** Three.js (`GLTFLoader`, `OrbitControls`)
- **Config Parsing & Validation:** `js-yaml` + schema/competition-rule validator
- **Bundling / Packaging:** `jszip` for importing & exporting config + asset ZIPs and generating the example template ZIP
- **Canvas Compositor:** Offscreen HTML5 2D Canvas generating the shirt's diffuse/baseColor texture in real time from YAML colors, stripes, patterns, images/SVGs, and text

---

## 3. 3D Model (`polo_shirt.glb`)
Inspected glTF v2 structure (`7,941,464` bytes, root node `Polo Shirt_1`, no Draco/KTX2 extensions):

| Mesh / Node | Material | Verts / Tris | Texture / Attributes | Notes |
|---|---|---|---|---|
| `Object_0` (`Object_4`) | `FABRIC_1_FRONT_1119` | 63,038 / 123,484 | `baseColorTexture` (img 0), `TEXCOORD_0`, `TEXCOORD_1`, `NORMAL`, `TANGENT` | Main polo fabric (torso, sleeves, collar/cuffs UV). |
| `Object_1` (`Object_5`) | `hard_FRONT_1193789` | 6,542 / 12,160 | No `baseColorTexture`, `TEXCOORD_0`, `NORMAL`, `TANGENT` | Trim / hard parts spanning full width. |
| `Object_2` (`Object_6`) | `Material1299032` | 5,127 / 8,292 | No `baseColorTexture`, `TEXCOORD_0`, `NORMAL` | Small center detail (likely buttons/stitching near placket). |
| `Object_3` (`Object_7`) | `PT_FABRIC_FRONT_1104` | 200 / 222 | `baseColorTexture` (img 3), `TEXCOORD_0`, `NORMAL` | Small center patch (likely placket/neck label). |

> **Implementation note:** The loader will normalize the model's bounding box, scale, and center (coordinates are currently in cm with `Sketchfab_model` transform). A UV island overlay helper should be used during development to calibrate exact canvas coordinates for front left chest, back, left sleeve, right sleeve, collar, cuffs, and placket.

---

## 4. User Workflow & Features

### 4.1 Template-First Workflow
- **Download Example Template ZIP:** Provides a working `shirt.yaml` + sample placeholder assets structured exactly for the configurator so students do not break the model or schema.
- **Load Project:** Primary workflow is uploading a **folder or ZIP** containing `shirt.yaml` + referenced local artwork assets (`.svg`, `.png`, `.jpg`, `.webp`).
- **Live YAML Editor:** Built-in editor pane for tweaking `shirt.yaml` in real time with instant 3D preview updates.

### 4.2 Validation (Non-Blocking Warnings)
- Validates YAML syntax, schema types, and missing asset references.
- Emits **non-blocking warnings** (does not block preview or export) when:
  - Any of the 4 mandatory competition zones is empty.
  - Raster artwork is low resolution for print.
  - A placement extends outside its safe print bounds.

### 4.3 3D Studio Viewer
- Clean **light studio backdrop** with soft three-point lighting and subtle fabric shading/grain.
- Interactive `OrbitControls` plus preset camera buttons: **Front**, **Back**, **Left Sleeve**, **Right Sleeve**.

### 4.4 Export
1. **Voting Mockup (`1_Mockup_For_Voting.png`):** High-res **2×2 grid** showing Front, Back, Left Sleeve, and Right Sleeve with a header containing the class/design name and color swatches.
2. **Config + Assets Bundle (`.zip`):** Exports the current `shirt.yaml` and all referenced artwork assets so each class can submit their reproducible editable package.

---

## 5. Draft `shirt.yaml` Schema

```yaml
meta:
  class_name: "Class A"
  design_name: "Classic Navy Trim"
  authors: ["Student Name"]

colors:
  body: "#F5F5F0"
  collar: "#1B2A4A"
  placket: "#1B2A4A"
  cuffs: "#1B2A4A"
  buttons: "#FFFFFF"

patterns:
  collar_stripes:
    enabled: false
    colors: ["#FFFFFF"]
    width: 6
  cuff_stripes:
    enabled: false
    colors: ["#FFFFFF"]
    width: 6

placements:
  front_left_chest:
    type: image # image | text | both
    asset: "assets/university_logo.svg"
    offset: { x: 0, y: 0 }
    scale: 1.0
    rotation: 0

  back:
    department_text:
      text: "International Programme"
      font: "Montserrat"
      color: "#1B2A4A"
      size: 42
      offset: { x: 0, y: 0 }
    program_text:
      text: "Computer Science • Business • Engineering"
      font: "Inter"
      color: "#334155"
      size: 24
      offset: { x: 0, y: 60 }
    asset: null # optional back graphic

  left_sleeve:
    generation: "Gen 1"
    major: "CS"
    font: "Montserrat"
    color: "#1B2A4A"
    asset: null
    offset: { x: 0, y: 0 }
    scale: 1.0
    rotation: 0

  right_sleeve:
    generation: "Gen 1"
    major: "CS"
    font: "Montserrat"
    color: "#1B2A4A"
    asset: null
    offset: { x: 0, y: 0 }
    scale: 1.0
    rotation: 0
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
2. **Configurator Package:** `shirt.yaml` + referenced artwork assets.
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