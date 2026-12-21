# IP Shirt Configurator

A static 3D polo shirt configurator for the International Programme Department Shirt Design Competition. See [SPEC.md](SPEC.md) for the workflow, YAML schema, and competition requirements.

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

No `.env` file, API keys, database, or backend service is required. The polo model is included at `public/models/polo_shirt.glb`, the default logo at `src/assets/Institute_of_Technology_of_Cambodia_logo.png`, and the example configuration at `public/template/shirt.yaml`.

## Build and preview

```powershell
npm.cmd run build
npm.cmd run preview
```

The build first checks TypeScript, then writes the static site to `dist/`. Open the preview URL printed in the terminal (normally <http://localhost:4173>). The relative asset paths configured in `vite.config.ts` support deployment under a subdirectory, such as GitHub Pages.

Use a modern browser with WebGL support to view the shirt. Upload a folder or ZIP containing `shirt.yaml` and its artwork, or start with the app's Template ZIP download.

## Visual editor

The sidebar opens with visual controls that update `shirt.yaml` and the preview together:

- Pick shirt and text colors using swatches, hex codes, or expandable hue, saturation, and lightness sliders.
- Choose a shirt area to switch the preview camera and edit its artwork and lettering.
- Enter X/Y offsets, adjust scale, and rotate using the dial, slider, or degree field. Positive Y moves up; negative Y moves down for all areas and back text lines. Placement offsets are pixel nudges, not physical print measurements.
- Choose fonts and edit chest text, department/program text, and sleeve generation/major labels. Inter and Montserrat are bundled locally; other choices use system fonts.
- Open the `shirt.yaml` tab for direct editing. Valid changes update the controls; invalid YAML keeps the last valid preview and pauses the visual controls until corrected.

Visual changes serialize the YAML document and preserve additional project fields, but do not preserve YAML comments or original formatting. Export Bundle saves the current configuration and artwork. Cuff color is included in YAML and exports; the supplied model has no separate cuff material for an independent preview.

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

The tests build the app, start their own preview server on port 5174, and cover controls, YAML synchronization, imported/exported bundles, invalid configuration, and mobile layout.
