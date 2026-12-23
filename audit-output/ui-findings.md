# UI Audit Findings (Mobile-First)

Date: 2026-12-23
Scope: Mobile-first (`390px`) and desktop (`1366px`) code & stylesheet audit per `ui-audit` skill. Audit only; no app code changed in this pass.

> **Note on screenshots:** Bundled Playwright Chromium is unavailable in this sandbox, so live visual screenshots (`capture.mjs`) across 390px / 1366px and Studio / Paper / Dark were not captured here. All findings below are backed by direct source inspection.

## Findings

| # | Severity | Status | Where (screen, width, theme) | What happens | Fix applied |
|---|---|---|---|---|---|
| 1 | **P0** | **FIXED** | Top bar & sidebar, all widths, all themes | **Reset design**, **block delete (`×`)**, and **ZIP/folder import over unsaved work** had no confirmation. | Added `window.confirm()` guards on Reset/Import (when `hasUnsavedWork()`) and block delete (`×`). Updated Test 9 to accept the confirm dialog. |
| 2 | **P1** | **FIXED** | All sliders, `390px` phone, all themes | Range slider thumbs were `12px × 12px`. | Grew thumbs to `22px × 22px` with `padding: 10px 0` under `@media (pointer: coarse), (max-width: 600px)`. |
| 3 | **P1** | **FIXED** | Initial load, no-WebGL devices | `new StudioScene()` ran outside `try/catch`. | Wrapped in `try/catch` with plain-language fallback text and hidden spinner. |
| 4 | **P1** | **FIXED** | Camera bar & top bar (`≤600px`) | Small tap targets on phone. | Set `min-height: 36px` on `.btn`/`.cam-btn` and `38px` on `.zone-btn` under `max-width: 600px`. |
| 5 | **P1** | **FIXED** | Viewport scroll vs. orbit (`≤600px`) | Canvas locks swipe to orbit with no scroll cue. | Added subtle `pointer-events: none` pill hint (*"Drag shirt to rotate · Scroll below"*). |
| 6 | **P2** | **FIXED** | Range thumbs, Paper & Dark themes | Hard-coded `#0e192b` and `#7c5210` borders. | Replaced with `var(--primary-border)` and `var(--accent)`. |
| 7 | **P2** | **FIXED** | `Checks` drawer warnings | `placements.*` warnings weren't clickable. | Added `visualEditor.selectZone()` and wired `placements.<zone>.*` rows to jump & open that zone. |

## Passed Checks (Code-Verified)
- **Unapplied text drafts (previously P0):** Fixed — `Export ZIP`, `Export Mockup PNG`, block add/reorder/delete, and `beforeunload` now check/flush dirty drafts (`src/ui/visualEditor.ts:310-320`, `src/main.ts:652-684`).
- **Block reordering on touch:** `↑` / `↓` arrow buttons exist alongside drag handles (`src/ui/visualEditor.ts:1805-1827`).
- **Color popover keyboard & `Escape`:** Pressing `Escape` closes the popover and returns focus to `trigger.focus()` (`src/ui/colorPopover.ts:311-316`).
- **Color popover HSL slider accessibility:** `H`, `S`, and `L` sliders now have `aria-label` attributes (`src/ui/colorPopover.ts:184-190`).
- **Developer mode gating:** `#tab-json` and `#btn-toggle-uv` stay hidden by default until enabled under `More ▾ → Developer mode`.
- **Theme contrast:** **Warm Slate** passes all WCAG pairs in `contrast.mjs` across Studio, Paper, and Dark.

## Not Tested in This Sandbox
- Live visual screenshots via `capture.mjs` at `390px` and `1366px` in all 3 themes (run `node .agents/skills/ui-audit/scripts/capture.mjs http://localhost:4173` locally).
- Physical iPhone Safari / Android Chrome on-screen keyboard covering the text box editor.
- Actual Telegram / in-app browser file picker and ZIP/PNG download behavior.
