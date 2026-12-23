---
name: release-check
description: Final gate before the IP Shirt Studio link goes to classes, covering clean install, build, tests, deployment, documentation accuracy, file safety and asset licences. Use when asked whether the app is ready to ship, deploy, publish or share, or to prepare a release.
---

# Release check

Read `SPEC.md` and `README.md` first. Report go or no-go; ask before changing anything. Use `npm.cmd` on Windows PowerShell.

## 1. Clean build
In a fresh clone: `npm ci` (the lockfile may be out of sync since `js-yaml` was removed), `npm run build`, `npm run test:e2e`, `npm audit`.

## 2. Deployment
- Serve the build under a subpath, then check the real URL if one exists: no 404s for the model, textures, template or fonts; template ZIP downloads.
- Files in `public/` keep the same name between releases. Check that a cached old model or template cannot pair badly with new code.

## 3. Docs against code
Verify these known doubts, plus anything else you find:
- README's "current code workaround" note says a model texture is still wrong; its checklist says it was fixed.
- The SPEC schema example still has `patterns.cuff_stripes`, although cuffs were removed.
- The SPEC example `left_trim` line has `rotation: -52`, `pitch: -1`, but the spec says those are built-in base offsets and sliders start at 0. Check that the offset is not applied twice.
- The schema example shows no `colors.trim`, `colors.show_trim` or fabric field. Confirm what is really saved.

## 4. Safety
Imported text is rendered as text, never as HTML. Imported SVG is only drawn as an image. An oversized ZIP fails with a message. No secrets in the repository.

## 5. Rights
Record the source and licence of `polo_shirt.glb` and the fabric textures, and whether use of the university logo is approved. Report unknowns to the owner; do not judge legality.

## 6. Freeze
- Save a reference ZIP and its mockup from the release, and tag the release in git.
- After classes start designing, do not change the model, `ZONE_SPECS`, line offsets, fonts or schema in ways that move or restyle designs. Re-run the reference ZIP after any bug fix.

## Report
List blockers first, then warnings, then anything not checked.
