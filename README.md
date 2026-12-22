# IP Shirt Configurator

A static 3D polo shirt configurator for the International Programme Department Shirt Design Competition. See [SPEC.md](SPEC.md) for the workflow, JSON schema, and competition requirements.

## Local development

Use Node.js 24 LTS and its bundled npm. The recommended Node version is recorded in `.nvmrc` for compatible version managers.

From the project directory, install the exact dependencies recorded in `package-lock.json`:

```powershell
npm.cmd ci
```

Start the development server:

```powershell
npm.cmd run dev
```

Open <http://localhost:5173>. Vite also opens the browser automatically. Stop the server with Ctrl+C.

On Windows PowerShell, use `npm.cmd` if `npm` fails with a script execution policy error. This does not require changing the machine's execution policy. On macOS, Linux, or another shell, use `npm` in place of `npm.cmd`.

No `.env` file, API keys, database, or backend service is required. The polo model is included at `public/models/polo_shirt.glb`, the default logo at `src/assets/Institute_of_Technology_of_Cambodia_logo.png`, and the example configuration at `public/template/shirt.json`.

## Build and preview

```powershell
npm.cmd run build
npm.cmd run preview
```

The build first checks TypeScript, then writes the static site to `dist/`. Open the preview URL printed in the terminal (normally <http://localhost:4173>). The relative asset paths configured in `vite.config.ts` support deployment under a subdirectory, such as GitHub Pages.

Use a modern browser with WebGL support to view the shirt. Upload a folder or ZIP containing `shirt.json` and its artwork, or start with the app's Template ZIP download.

## Visual editor

The sidebar opens with visual controls that update `shirt.json` and the preview together:

- Pick shirt and text colors using swatches, hex codes, or expandable hue, saturation, and lightness sliders.
- Choose a shirt area to switch the preview camera and edit its artwork and lettering.
- Enter X/Y offsets, adjust scale, and rotate using the slider or degree field. Positive Y moves up; negative Y moves down for all areas and back text lines. Placement offsets are pixel nudges, not physical print measurements.
- Choose fonts and edit chest text, department/program text, and sleeve generation/major labels. Inter and Montserrat are bundled locally; other choices use system fonts.
- Open the `shirt.json` tab for direct editing. Valid changes update the controls; invalid JSON keeps the last valid preview and pauses the visual controls until corrected.
- Use the **Lighting** panel in the 3D viewer to adjust lighting intensity and rotate the studio light angle around the shirt.

Visual changes serialize the JSON document and preserve additional project fields. Export ZIP saves the current configuration and artwork. Cuff color is included in JSON and exports; the supplied model has no separate cuff material for an independent preview.

## Browser checks

```powershell
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

If Chrome is already installed, you can use it without downloading Chromium:

```powershell
$env:PLAYWRIGHT_CHANNEL = "chrome"
npm.cmd run test:e2e
```

The tests build the app, start their own preview server on port 5174, and cover controls, JSON synchronization, imported/exported bundles, invalid configuration, and mobile layout.

## Updating the 3D model textures

The app loads `public/models/polo_shirt.glb`. When editing and re-exporting the model from Blender, make sure you save the exported file to **`public/models/polo_shirt.glb`** (replacing the root `polo_shirt.glb` alone will not change what the app renders).

### What textures to use (and what to avoid)

| Blender / PBR Slot | Color Space | What to plug in |
|---|---|---|
| **Base Color** (Albedo / Diffuse) | `sRGB` | A **bright, neutral white/light cotton weave** photo — or leave it **unconnected / pure white** so `colors.body` in `shirt.json` controls the exact shirt color. |
| **Normal** | `Non-Color` | A **tangent-space normal map** (purple/blue) for the knit/cotton fabric weave depth. |
| **Roughness** *(optional)* | `Non-Color` | A matte fabric roughness map (values ~`0.75–0.90`). Keep `Metallic` at `0`. |

> **Avoid:** Do **not** plug data/utility maps such as `anisotropy_rotation`, `roughness`, `metallic`, or `AO` into **Base Color**. They are dark grayscale scalar maps, and Three.js multiplies `colors.body` by the Base Color texture — which makes the shirt appear much darker than the selected color.

### How to swap textures in Blender and export

1. Open the polo model in Blender and go to the **Shading** workspace.
2. Select the main shirt body material (`FABRIC_1_FRONT_1119*`).
3. Verify its **Principled BSDF** connections:
   - Disconnect any non-color map (like `cotton_jersey_anisotropy_rotation_*`) from **Base Color**.
   - Either leave **Base Color** empty/white, or connect a **light/neutral albedo (diffuse) cotton texture** (`sRGB`).
   - Connect your **cotton normal map** (`Non-Color`) through a **Normal Map** node into **Normal**.
   - Set **Metallic** to `0` and **Roughness** around `0.8`.
4. Downsize embedded textures to **1K–2K** (avoid 4K PNGs) so the exported `.glb` stays fast to load on the web (~5–10 MB).
5. Export via **File → Export → glTF 2.0 (`.glb`)** directly to `public/models/polo_shirt.glb`.

### Note on the current code workaround

Because the current `public/models/polo_shirt.glb` still has `cotton_jersey_anisotropy_rotation_4k` connected to `Base Color`, [src/scene/poloModel.ts](src/scene/poloModel.ts) temporarily disposes and clears `bodyEntry.mat.map` while keeping `normalMap` so `colors.body` renders at its true brightness. Once you re-export with a proper albedo/diffuse map, you can remove those lines in `src/scene/poloModel.ts` to re-enable the fabric base color map.

## Planned fixes and features

### Design Details
- [x] Add greyed-out placeholder suggestions inside the `Design Details` input boxes (Class name, Design name, Authors).
- [x] Mark `Design Details` fields as required. Enforce with **non-blocking warnings** in `Checks` and the status badge on `Export Mockup PNG` (matching the existing validation approach).

### Shirt Color
- [ ] Separate **Collar** and **Trim** color controls with a toggle for independent coloring. Keep both linked to the current trim material (`hard_FRONT_1193789*`) for now, label the toggle as **"Not implemented yet"**, and complete full independent preview once the GLB splits collar and trim into separate materials. *(UI toggle added; GLB material split still pending.)*
- [x] Add a **color gradient** and **gradient orientation** control for the shirt **body only**, implemented procedurally (e.g., 3D position-based shader) so it renders smoothly despite the GLB's tiling UVs. *(Includes multi-stop colors, multi-knob distribution slider, and up to 3 oriented layers.)*
- [x] Remove **Cuffs** color selection completely from the UI, JSON schema/template, and PNG export swatches/footer. Emit a **warning** if an uploaded older `shirt.json` still contains `colors.cuffs`.

### Artwork & Lettering
- [ ] Replace the per-zone hardcoded input forms with a unified **block-based editor** shared by all 4 areas:
  - Keep the current default ITC logo, back text, and sleeve labels preloaded as blocks on initial load; newly added or cleared areas start empty.
  - Provide three add bars in every area: **Add text box**, **Add image**, and **Add line styling**.
  - Default to **top-down stacking** based on added order with configurable gap/padding and drag/arrow reordering, plus optional per-block X/Y offset for freeform nudges.
- [ ] **Rich text box block:** Replace single-line text inputs with a multi-line rich text editor supporting alignment (left, center, right, justify) and per-selection formatting (**color**, **font size**, **bold**, **italic**). Store content as structured JSON spans/runs (plus block alignment) so 2D canvas decal rendering stays clean and deterministic.
- [ ] **Image block:** Keep existing image controls (asset picker, scale, rotation, X/Y offset).
- [ ] **Line styling — Collar UV:** Being implemented. Duplicate/add a dedicated collar UV map (and adjust vertex/UV weights) in Blender so collar lines wrap cleanly around the collar curve instead of using a flat 3D plane cut.
- [x] **Line styling — Body, Left Trim & Right Trim:** Dedicated `Line styling` section with independent color, thickness, height, rotation (roll), and pitch sliders; Left/Right Trim wrap around each sleeve and clip where they meet the body.
