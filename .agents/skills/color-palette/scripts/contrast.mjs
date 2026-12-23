// Checks WCAG contrast for the Studio, Paper and Dark themes in a palette file.
// Usage: node .agents/skills/color-palette/scripts/contrast.mjs palette.json
// Colors must be solid #RRGGBB. Flatten any transparent color onto its background first.
import { readFile } from 'node:fs/promises';

const pairs = [
  ['text', 'bg', 4.5], ['text', 'surface', 4.5],
  ['muted', 'bg', 4.5], ['muted', 'surface', 4.5],
  ['on-accent', 'accent', 4.5], ['accent', 'surface', 3],
  ['control-border', 'surface', 3],
  ['focus', 'bg', 3], ['focus', 'surface', 3],
  ['warning', 'surface', 4.5], ['danger', 'surface', 4.5],
];

const luminance = (hex) => {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) return null;
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const { themes = {} } = JSON.parse(await readFile(process.argv[2], 'utf8'));
let failures = 0;
for (const name of ['studio', 'paper', 'dark']) {
  const theme = themes[name] ?? {};
  for (const [fg, bg, min] of pairs) {
    const a = luminance(theme[fg]);
    const b = luminance(theme[bg]);
    const ratio = a === null || b === null ? null : (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio === null || ratio < min) {
      failures++;
      console.log(`FAIL ${name}: ${fg} on ${bg} ${ratio === null ? 'missing or not #RRGGBB' : `${ratio.toFixed(2)} (needs ${min})`}`);
    }
  }
}
console.log(failures ? `${failures} failure(s)` : 'All pairs pass');
process.exitCode = failures ? 1 : 0;
