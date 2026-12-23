---
name: student-workflow-qa
description: Tests IP Shirt Studio end to end the way classes will use it, covering import, design, export, re-import, competition rules, bad files and devices. Use when asked to test or QA the app, verify exports, check competition requirements, or confirm that class submissions will be correct.
---

# Student workflow QA

A class's work must survive export and re-import, and every class's voting mockup must be comparable. Read `SPEC.md` and `README.md` first. Report findings; do not change app code until approved.

## A. Round trip
- Build one design that uses everything: 5 gradient stops plus 2 layers, all 4 line targets, separate trim color, trim hidden, a non-default fabric, mixed text formatting, PNG, JPG, SVG and WebP images, auto and freeform zones.
- Export the ZIP, import it in a fresh browser profile, export again. Compare the two `shirt.json` files and screenshots of all four views.
- List every visible setting that is not restored (check fabric, trim visibility, scene settings).
- Repeat with folder import. Check that the downloaded template ZIP imports unchanged.

## B. Mockup fairness
- Export the same design under each theme, with different Scene light and backdrop settings, with the camera rotated and zoomed, with Bounds Debug on, and at phone and desktop sizes. The mockups should match. Report anything a class could change to make its mockup look better.
- Try a very long class name, many authors and many swatches in the header.
- Sample shirt pixels and report how far they are from the chosen hex colors.

## C. Competition rules (SPEC section 6)
- Chest logo sits on the wearer's left. Nothing is mirrored. Department name is above program and majors. Both sleeves carry generation and major.
- Each empty mandatory zone and blank detail field raises a warning.
- The spec also asks for print-ready artwork and a color and size guide, which Export does not produce. Do not build these; ask the owner who makes them and when.

## D. Bad input
Each case must give a readable message or a sensible result, never a blank screen or lost work:
malformed JSON; missing asset; ZIP with an extra top-level folder or `__MACOSX` files; uppercase extensions; spaces or non-Latin characters in filenames; two assets with the same name in different folders; very large images; SVG without width and height or with external links; very long text; emoji and Khmer text (bundled fonts may not cover them); HTML tags typed into text fields.

## E. Devices
Target: Android Chrome, iPhone Safari, desktop Chrome, Edge and Firefox, and in-app browsers such as Telegram. Check file picking and ZIP and PNG download. Emulation does not prove these, so write a short manual checklist for the owner.

## Report
Save to `audit-output/qa-report.md`. For each item give pass, fail or not tested, with evidence. Never mark an untested item as passed. Severity: P0 lost work or wrong submission, P1 student gets stuck, P2 polish.
