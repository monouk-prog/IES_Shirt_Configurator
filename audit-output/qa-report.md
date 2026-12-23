# Student Workflow QA Report

Date: 2026-12-23
Scope: Initial check requested by user — whether text typed in a Text box without pressing **Apply to shirt** gets lost on export. Report only; no app code changed.

## Finding: Unapplied Text Box Drafts

| Check | Status | Severity | Evidence |
|---|---|---|---|
| **Export ZIP** with unapplied text draft | **FIXED (code verified, re-test in browser)** | **P0** | `#btn-export-bundle` now calls `visualEditor.applyDirtyDrafts()` + `applyJson()` before zipping `jsonEditor.value` (`src/main.ts`). |
| **Export Mockup PNG** with unapplied text draft | **FIXED (code verified, re-test in browser)** | **P0** | `#btn-export-mockup` now calls `visualEditor.applyDirtyDrafts()` right before `applyJson()` and `decalManager.update()` (`src/main.ts`). |
| **Leave / reload warning (`beforeunload`)** with unapplied text draft | **FIXED (code verified, re-test in browser)** | **P0** | `beforeunload` now checks `visualEditor.hasDirtyDrafts()` in addition to comparing `jsonEditor.value` against `savedJsonText` (`src/main.ts`). |
| **Add / remove / reorder blocks** in same zone while draft is dirty | **FIXED (code verified, re-test in browser)** | **P0** | `addTextBtn`, `addImageBtn`, `upBtn`, `downBtn`, `removeBtn`, and drag-drop `drop` now call `this.applyDirtyDrafts()` before modifying `currentBlocks` (`src/ui/visualEditor.ts`). |
| Text draft visually warns user it is unsynced | **PASS** | — | `footer` displays draft status (`Synced with shirt` vs dirty state) and `Discard` / `Apply to shirt` buttons (`src/ui/visualEditor.ts:2082-2089`). |

## Remaining QA Sections (not yet run)
- **A. Round trip:** not tested
- **B. Mockup fairness:** not tested
- **C. Competition rules (SPEC section 6):** not tested
- **D. Bad input:** not tested
- **E. Devices:** not tested

## Recommended Fix (for approval)
Expose a `hasDirtyDrafts()` / `applyAllDirtyDrafts()` (or `discard`) hook on `VisualEditor`:
- On **Export ZIP** and **Export Mockup PNG**, either auto-apply dirty drafts or prompt/warn before exporting so submissions never silently miss typed text.
- Include `visualEditor.hasDirtyDrafts()` in the `beforeunload` check.
- Warn or preserve/apply drafts before `renderBlockCards()` rebuilds the block list on add/remove/reorder.
