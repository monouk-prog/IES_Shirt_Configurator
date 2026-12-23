# IP Shirt Studio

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

- **Design details:** Required `class_name`, `design_name`, and `authors` fields start blank with placeholder suggestions and trigger non-blocking warnings until filled.
- **Colors & themes:** Pick colors with the unified inline popover (quick swatches, live preview swatch beside hex code, and `H / S / L` sliders with decimal inputs). Use the top-bar theme button to cycle **Studio**, **Paper**, and **Dark**.
- **Body color gradient:** Enable a procedural body-only gradient with up to **5 color stops**, a **multi-knob distribution slider**, orientation controls, and up to **2 extra oriented gradient layers**.
- **Line styling:** Dedicated section with **Body**, **Collar**, **Left Trim**, and **Right Trim**. Adjust color, thickness, height, rotation (roll/tilt), and pitch (front/back tilt on body/trim, subtle arch curve on collar). **Collar** wraps along the outer collar only via the dedicated `collar_OUTER` material and `UV_CollarLine` (`TEXCOORD_1`). Left/Right Trim wrap around each sleeve and clip at the torso.
- **Artwork & lettering:** Unified collapsible block editor shared by all 4 areas (`Front Chest`, `Back`, `Left Sleeve`, `Right Sleeve`). Includes an **Auto layout** toggle (default ON) with a clickable **3×3 alignment grid**, compact 2-row **Padding (%)** (`L`/`R` and `T`/`B`), and **Spacing (px)** — toggle OFF for **Freeform** `(x, y)` positioning from the UV map center `(0, 0)`. Add **Text boxes** (with alignment icons, per-selection bold/italic/color/size/font, rotation, and **Apply to shirt** / **Discard** confirmation) and **Images** (asset picker, scale, rotation, offset), and reorder blocks via drag-and-drop (`⋮⋮`) or `↑` / `↓`.
- **Unsaved changes guard:** Warns before closing or reloading when edits haven't been exported, and automatically recovers the 3D viewer, lighting, controls, and decals if leaving is canceled.
- **Sliders & precision:** Every slider includes an inline numeric input box supporting decimal values.
- **3D Scene popover:** Adjust directional key light **Intensity**, **Angle**, and **Backdrop** color.
- **Developer mode:** Enable `More ▾ → Developer mode` to reveal the `shirt.json` tab and the **Bounds Debug** overlay. Valid JSON changes update the visual controls; invalid JSON preserves the last valid preview until corrected.

Visual changes serialize the JSON document and preserve additional project fields. Export ZIP saves the current configuration and artwork.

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
- [x] Separate **Collar** and **Trim** color controls with a toggle for independent coloring (`collar_FABRIC` and `hard_FRONT_1193789*` split in `public/models/polo_shirt.glb`).
- [x] Add a **color gradient** and **gradient orientation** control for the shirt **body only**, implemented procedurally (e.g., 3D position-based shader) so it renders smoothly despite the GLB's tiling UVs. *(Includes multi-stop colors, multi-knob distribution slider, and up to 3 oriented layers.)*
- [x] Remove **Cuffs** color selection completely from the UI, JSON schema/template, and PNG export swatches/footer. Emit a **warning** if an uploaded older `shirt.json` still contains `colors.cuffs`.

### Artwork & Lettering
- [x] Replace the per-zone hardcoded input forms with a unified **block-based editor** shared by all 4 areas:
  - Keep the current default ITC logo, back text, and sleeve labels preloaded as blocks on initial load; newly added or cleared areas start empty.
  - Provide two add bars in every area: **Add text box** and **Add image** (`Line styling` is now its own dedicated section).
  - Default to **top-down stacking** based on added order with configurable gap/padding and arrow reordering (`↑` / `↓`), plus optional per-block X/Y offset for freeform nudges.
- [x] **Rich text box block:** Replace single-line text inputs with a multi-line rich text editor supporting alignment icons (left, center, right, justify), per-selection formatting (**color**, **font size**, **bold**, **italic**, **font**), rotation, and **Apply to shirt** / **Discard** confirmation. Content is stored as structured JSON spans/runs for deterministic 2D canvas decal rendering.
- [x] **Image block:** Keep existing image controls (asset picker, scale, rotation, X/Y offset).
- [x] **Line styling — Collar UV:** Added dedicated `collar_OUTER` material and `UV_CollarLine` (`TEXCOORD_1`) in Blender (`public/models/polo_shirt.glb`), wired `collar_OUTER` to `colors.collar` and a UV-based collar line shader (`polo-collar-outer-uv-lines-v1-*`) in `src/scene/poloModel.ts`, and unlocked the **Collar** tab in `src/ui/visualEditor.ts`.
- [x] **Line styling — Body, Left Trim & Right Trim:** Dedicated `Line styling` section with independent color, thickness, height, rotation (roll), and pitch sliders; Left/Right Trim wrap around each sleeve and clip where they meet the body.

## Remaining tasks & guides

### Checklist
- [x] **Replace the default template** (`public/template/shirt.json` and default loaded assets/blocks) with the final competition starter template (`Genie 1 / AIECS`).
- [x] **Split Collar & Trim materials** in Blender (`public/models/polo_shirt.glb`), and enabled independent coloring via the **Separate collar & trim** toggle in `src/ui/visualEditor.ts` and `src/scene/poloModel.ts`.
- [x] **Add a dedicated Collar UV map** (`collar_OUTER` + `UV_CollarLine` / `TEXCOORD_1`) in Blender and unlocked **Collar** lines in `src/scene/poloModel.ts` and `src/ui/visualEditor.ts`. Base angle/pitch offsets for Collar (`-12°, 90°`), Left Trim (`-52°, -1°`), and Right Trim (`49°, -1°`) are baked into `poloModel.ts` so UI sliders start at `0° / 0°`.
- [x] **Swap the `Base Color` texture** in Blender (removed `cotton_jersey_anisotropy_rotation_4k`) and removed the temporary `bodyEntry.mat.map` clear in `src/scene/poloModel.ts`. Added live **Fabric** selector (`Cotton` / `Polyester` / `Denim`) with 1K web normal & roughness maps in `public/textures/`.
- [x] **Update Playwright E2E tests** (`tests/visual-editor.spec.ts`) for **IP Shirt Studio** branding, Developer mode, portaled color popovers, unified `blocks`, empty `Design details`, `Checks` click-to-jump, `Line styling`, `Fabric`, `Show trim`, and body gradients.
- [x] **UI polish:**
  - Click any `meta.*` warning in `Checks` to auto-open **Design details** and focus the field.
  - Wrap PNG export header swatches onto a second row when a multi-stop gradient creates more than 5 swatches.
  - Swapped the zone-level `Position & rotation` `Degrees` box to `.slider-num-wrap` for consistency across all sliders.
  - Added drag-and-drop block reordering (`⋮⋮` handle) alongside the `↑` / `↓` buttons.
  - Run `npm install` locally when convenient to sync `package-lock.json` after removing `js-yaml`.

### Quick guides

#### 1. Replacing the default template
1. Design your desired starter shirt right in the app (colors, line styling, default logo, and back/sleeve blocks).
2. Click **Export ZIP** and extract `shirt.json` (and any new default image files).
3. Replace `public/template/shirt.json` with your new `shirt.json`.
4. If you changed the default logo/artwork file:
   - Place the image in `src/assets/` and update the import + `DEFAULT_LOGO_PATH` in `src/main.ts`.
   - Mirror the file into `public/template/assets/` so the static template folder stays in sync.
5. Update `DEFAULT_CONFIG` in `src/config/schema.ts` to match (used as fallback before the template finishes fetching).
6. Run `npm run build` and test loading the fresh app and **Reset design**.

#### 2. Splitting Collar & Trim materials in Blender
1. Open the polo model in Blender and select the mesh using `hard_FRONT_1193789*`.
2. Switch to **Edit Mode**, select the collar faces, and assign them to a **new material slot** (e.g., `collar_FABRIC_*`). Keep the sleeve/other trim faces on `hard_FRONT_1193789*`.
3. Export via **File → Export → glTF 2.0 (`.glb`)** directly to `public/models/polo_shirt.glb`.
4. In `src/scene/poloModel.ts`, bind `colors.trim` (when provided) to the trim material and `colors.collar` to the new collar material.
5. In `src/ui/visualEditor.ts`, enable the **Separate collar & trim** toggle and remove the `"Not implemented yet"` chip.

#### 3. Adding a dedicated Collar UV map in Blender
1. Select the collar faces in **Edit Mode**.
2. Under **Object Data Properties → UV Maps**, click `+` to duplicate the UV map and name it clearly (e.g., `UV_CollarLine`).
3. Unwrap the collar strip linearly along `U` (length around the neck) and `V` (height from collar base to edge) so a horizontal line maps smoothly around the collar curve.
4. Keep the main fabric weave map as the active render UV, export to `public/models/polo_shirt.glb`, and inspect the new `TEXCOORD_*` attribute in `poloModel.ts`.
5. Update the collar line shader in `src/scene/poloModel.ts` to sample `vCollarUv.y` instead of world-space `vGradWorldPos`, then enable the **Collar** tab's add button in `src/ui/visualEditor.ts`.

#### 4. Updating Playwright E2E tests
1. In `tests/visual-editor.spec.ts`, open `More ▾ → Developer mode` before clicking the `shirt.json` tab in tests that edit raw JSON.
2. Replace native `input[type="color"]` interactions with clicking `.rich-color-trigger` and interacting with the portaled `.rich-color-popover` (or the inline hex input).
3. Update assertions for empty initial `Design details`, unified `placements.<zone>.blocks`, and text box **Apply to shirt** confirmation.
4. Add smoke tests for **Line styling** (`Body`, `Left Trim`, `Right Trim`) and **Body color gradient** stops/layers.
5. Run `npm run test:e2e` (or `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`).
