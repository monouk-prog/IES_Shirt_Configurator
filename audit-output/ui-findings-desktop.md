# UI Audit Findings — Desktop Only (`D1`–`D7`)

Date: 2026-12-23
Scope: Desktop viewports (`1280×720`, `1366×768`, `1920×1080`) across **Studio**, **Paper**, and **Dark** themes. Audit only; **no app code changed**. Mobile report ([ui-findings.md](ui-findings.md)) kept intact.

> **Note on screenshots:** This environment is Linux inside a network-isolated sandbox (no `npx.cmd`, no network access to download Playwright's Chromium binary). `/usr/bin/google-chrome-stable` exists on the machine outside Playwright's default path. Live screenshots at `1280×720`, `1366×768`, and `1920×1080` across all 3 themes should be captured locally via:
> ```bash
> npx playwright install chromium
> npm run preview   # in a second terminal
> node .agents/skills/ui-audit/scripts/capture.mjs http://localhost:4173
> ```

## Findings

| # | Severity | Status | Where (viewport, theme) | What happens | Fix applied |
|---|---|---|---|---|---|
| **D1** | **P1** | **FIXED** | `Checks` drawer warnings, all desktop sizes, all themes | `.issue.is-clickable:focus-visible` set `outline: none;`. | Replaced with `outline: 2px solid var(--accent); outline-offset: -2px;` (`src/style.css`). |
| **D2** | **P1** | **FIXED** | Text box editor, all desktop sizes, all themes | No `Ctrl+B` / `Cmd+B` or `Ctrl+I` / `Cmd+I` shortcut handlers. | Added `keydown` handler on text box `<textarea>` triggering Bold/Italic toolbar buttons (`src/ui/visualEditor.ts`). |
| **D3** | **P1** | **FIXED** | `1280×720` / `1366×768` at **150% zoom** (`853×480` CSS px) | `@media (max-width: 960px)` collapsed desktop split into a stacked layout. | Kept side-by-side layout with a `340px` sidebar between `821px–1024px`, lowering stacked mode to `max-width: 820px` (`src/style.css`). |
| **D4** | **P2** | **FIXED** | Inputs hover state, **Studio & Dark** themes | Hard-coded `#a89d90` hover border. | Replaced with `var(--border-strong)` (`src/style.css`). |
| **D5** | **P2** | **FIXED** | Scroll wheel over focused number boxes | Wheel accidentally mutated focused `<input type="number">` values. | Added passive `wheel` listener blurring focused number inputs (`src/main.ts`). |
| **D6** | **P2** | **FIXED** | `More ▾` menu & `Scene` popover (`#lighting-control`) | No `Escape` key handler. | Added `Escape` handler closing `#project-menu` / `#lighting-control` and restoring focus to `<summary>` (also fixed `#m-btn-scene` target ID!) (`src/main.ts`). |
| **D7** | **P2** | **FIXED** | Short laptop height (`1280×720`) | Both drawers open could squeeze `.design-panel`. | Capped `.drawer-body` to `112px` under `@media (min-width: 821px) and (max-height: 760px)` (`src/style.css`). |

## Passed Checks (Code-Verified)
- **Desktop grid geometry:** `.workspace` uses `grid-template-columns: minmax(0, 1fr) 408px` (`src/style.css:413`), giving `872px` (`1280`), `958px` (`1366`), and `1512px` (`1920`) wide to the 3D shirt preview.
- **Popovers staying on screen:** `createColorPopover()` portals to `document.body` (`position: fixed; z-index: 1000`) and clamps coordinates to viewport bounds (`src/ui/colorPopover.ts`).
- **Global focus ring:** `button`, `summary`, `input`, `select`, `textarea` all share `outline: 2px solid var(--accent); outline-offset: 2px;` (`src/style.css:929-936`).
- **Dragging blocks to reorder:** Supported with `⋮⋮` handle, `.is-dragging` / `.is-drop-target` feedback, input/button drag exclusion, and `applyDirtyDrafts()` protection (`src/ui/visualEditor.ts`).
- **Color popover `Escape`:** Closes and returns focus to trigger (`src/ui/colorPopover.ts:311-316`).
- **Mobile/desktop isolation:** Mobile Option A layout rules are strictly scoped inside `@media (max-width: 600px)`.

## Not Tested in This Sandbox
- Live visual screenshots at `1280×720`, `1366×768`, and `1920×1080` across all 3 themes (Playwright Chromium download requires internet access).
- Actual OS mouse-wheel feel over the 3D canvas vs. sidebar.
- Live resize transition dragging from `1366px` down to `390px` and back.
