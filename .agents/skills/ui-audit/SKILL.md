---
name: ui-audit
description: Audits the IP Shirt Studio interface for usability, responsive layout, themes and accessibility, then fixes approved issues. Use when asked to audit, review, polish or fix the UI, UX, layout, mobile view, themes or accessibility of the shirt configurator.
---

# UI audit

The users are students, many on phones, who use the tool a few times and read no manual. Judge each screen by whether such a student can finish and submit a design.

## Rules
- Read `SPEC.md` and `README.md` first. Where docs and code disagree, trust the code and report the mismatch.
- Audit first. Write findings to `audit-output/ui-findings.md`, then stop and wait for approval before editing code.
- Saved designs must keep looking the same: do not change `ZONE_SPECS` (`src/scene/decalManager.ts`), the baked line offsets in `src/scene/poloModel.ts`, the GLB, or the meaning of any `shirt.json` field.
- No new frameworks or visual redesign unless asked.

## Steps
1. Run `npm run build`, then `npm run preview` in a separate terminal (`npm.cmd` on Windows PowerShell).
2. Run `node .agents/skills/ui-audit/scripts/capture.mjs http://localhost:4173` and look at every screenshot. The script only sees the first screen.
3. Using a browser tool or a temporary Playwright test, do the first-time student task at 390px and 1366px wide: fill design details, change colors, add a text box, add an image, add a line, export the mockup and the ZIP. Note each place where the next step is unclear.
4. Work through the checklist in all three themes (Studio, Paper, Dark).

## Checklist
- Unapplied text: type in a text box, do not press **Apply to shirt**, then export. Also collapse the section and close the tab. The text must not vanish silently.
- Phone: page scroll versus 3D rotate gestures; on-screen keyboard covering the text editor; block reordering (drag handles often fail on touch, so arrows must work); color popover fits; sliders usable by thumb.
- Keyboard: every control reachable, focus visible, Esc closes popovers and focus returns to the trigger.
- Contrast in each theme, including placeholders, warnings and disabled states.
- Messages for: model still loading, model or texture failed to load, no WebGL, invalid import.
- `Checks` warnings: plain language, say how to fix, jump to the field.
- Reset design, delete block, and import over unsaved work: ask first or allow undo.
- Developer mode items stay hidden by default.

## Findings format
| # | Severity | Where (screen, width, theme) | What happens | Proposed fix | Evidence |

Severity: **P0** lost work or wrong submission, **P1** student gets stuck, **P2** polish.

## Fixing
Fix approved items one at a time, P0 first. After each, run `npm run build` and `npm run test:e2e`. Add a test for each P0. If an existing test fails, report it rather than weakening it.
