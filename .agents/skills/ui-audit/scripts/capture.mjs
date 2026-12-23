// Screenshots the first screen at several sizes and records basic UI problems.
// Usage (from the project root, with the preview server running):
//   node .agents/skills/ui-audit/scripts/capture.mjs [url] [outDir]
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const url = process.argv[2] ?? 'http://localhost:4173';
const outDir = process.argv[3] ?? 'audit-output';
const sizes = [
  { name: 'phone-small', width: 360, height: 740, touch: true },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'tablet', width: 768, height: 1024, touch: true },
  { name: 'laptop', width: 1366, height: 768, touch: false },
  { name: 'desktop', width: 1920, height: 1080, touch: false },
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  args: ['--enable-unsafe-swiftshader'], // lets headless browsers without a GPU run WebGL
});
const report = [];

for (const size of sizes) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    hasTouch: size.touch,
    isMobile: size.width < 500,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(2000); // give the 3D model time to draw
  await page.screenshot({ path: `${outDir}/${size.name}.png`, fullPage: true });

  const layout = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length);
    const describe = (el) =>
      `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.classList.length ? '.' + [...el.classList].join('.') : ''}`;
    return {
      sidewaysScrollPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      smallTargets: controls
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; })
        .map(describe),
      unlabelled: controls
        .filter((el) => !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
          el.getAttribute('title') || el.textContent.trim() || el.labels?.length))
        .map(describe),
    };
  });
  report.push({ size: size.name, ...layout, errors });
  await context.close();
}

await browser.close();
await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 2));
for (const r of report) {
  console.log(`${r.size}: sideways ${r.sidewaysScrollPx}px, small targets ${r.smallTargets.length}, unlabelled ${r.unlabelled.length}, errors ${r.errors.length}`);
}
console.log(`Screenshots and report.json are in ${outDir}/`);
