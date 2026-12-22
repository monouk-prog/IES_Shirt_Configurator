---
name: schema-migration
description: Checklist for adding, renaming, or removing shirt.json config fields while keeping schema, validator, UI, template, exporter, and tests in sync. Use when changing ShirtConfig or migrating legacy project bundles.
---

# Schema migration

1. Update TypeScript types and `DEFAULT_CONFIG` in `src/config/schema.ts`.
2. Update `public/template/shirt.json` to match the new shape.
3. Update `src/config/validator.ts`:
   - Validate new fields and types.
   - Emit non-blocking deprecation warnings when legacy removed fields are present (e.g., `colors.cuffs`).
4. Update `src/ui/visualEditor.ts` controls and bindings.
5. Update `src/scene/exporter.ts` (PNG swatches/labels/footer and ZIP export).
6. Update `src/scene/poloModel.ts` or `src/scene/decalManager.ts` if rendering changes.
7. Update `tests/visual-editor.spec.ts` and `SPEC.md`.
8. Run `tsc --noEmit && vite build` and verify with a sample legacy `shirt.json`.
