---
name: color-palette
description: Redesigns the color palettes of IP Shirt Studio's Studio, Paper and Dark interface themes. Use when asked to change, improve or refresh the app's colors, theme, palette, dark mode, 3D backdrop or overall look.
---

# Color palette

The shirt should be the most colorful thing on screen. Students judge shirt colors against this interface, so a strongly tinted panel or backdrop changes how those colors look.

## Rules
- Read `SPEC.md` and `README.md` first.
- Change interface colors only. Leave shirt colors (`shirt.json`, `DEFAULT_CONFIG`, the template), lighting, tone mapping and the exported mockup as they are.
- Keep the three theme names and the saved theme preference.
- Show options first. Apply only after the owner picks one.

## Steps
1. List every interface color by role: CSS variables, plus hard-coded hex, rgb and hsl values in CSS and TypeScript, including the 3D backdrop.
2. Screenshot the current three themes.
3. Ask the owner one question: what feels wrong now (dull, too blue, hard to read, not like the department)?
4. Build `audit-output/palette-preview.html`: the current palette and at least three options, each in Studio, Paper and Dark. Use a mock of the real sidebar with buttons, inputs, a warning, a focus ring, and the backdrop behind one white and one navy shirt shape. Include the two starters in `references/` and at least one of your own based on the owner's answer. Then stop.
5. Save the chosen palette as JSON in the same format as the starters and run `node .agents/skills/color-palette/scripts/contrast.mjs <file>`. Fix every failure.
6. Apply it as one set of CSS custom properties per theme, replacing hard-coded colors.
7. Check all three themes at phone and laptop widths, including popovers, warnings, disabled and focus states. Run `npm run build` and `npm run test:e2e` (`npm.cmd` on Windows PowerShell).

## Palette guidance
- Neutrals cover most of the screen. Use one accent, for the main action and the current selection.
- Studio is a cool light theme, Paper a gently warm one, and Dark a dark gray rather than pure black. Studio and Paper must be clearly different.
- In Dark, surfaces get lighter as they come forward.
- Keep backdrops low in saturation. A white shirt and a navy shirt must both stand out in every theme.
- Warning and error colors differ from the accent and from each other, and never carry meaning by color alone.
