// Lists built file sizes, raw and gzipped, largest first.
// Usage: node .agents/skills/optimize-performance/scripts/size-report.mjs [dir]
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.argv[2] ?? 'dist';
const entries = await readdir(root, { recursive: true, withFileTypes: true });
const rows = [];
for (const e of entries.filter((e) => e.isFile())) {
  const path = join(e.parentPath, e.name);
  const data = await readFile(path);
  rows.push({ file: relative(root, path), raw: data.length, gzip: gzipSync(data).length });
}
rows.sort((a, b) => b.raw - a.raw);
const kb = (n) => (n / 1024).toFixed(1).padStart(9);
console.log('   raw KB   gzip KB  file');
for (const r of rows) console.log(`${kb(r.raw)} ${kb(r.gzip)}  ${r.file}`);
const sum = (key) => rows.reduce((total, r) => total + r[key], 0);
console.log(`${kb(sum('raw'))} ${kb(sum('gzip'))}  TOTAL (${rows.length} files, not all load on first visit)`);
