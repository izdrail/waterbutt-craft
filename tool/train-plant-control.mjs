// Seeded simulator-only teacher, not plant operational data.
// Run with --check to verify the embedded weights without changing the source.
import { readFileSync, writeFileSync } from 'node:fs';
const file = new URL('../assets/game/plant-control.js', import.meta.url);
const clamp = x => Math.max(0, Math.min(1, x));
let seed = 61591;
const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const matrix = (rows, cols) => Array.from({ length: rows }, () => Array.from({ length: cols }, () => (rng() - .5) * .6));
const hidden = matrix(16, 8), outputs = matrix(5, 17);
const dot = (row, x) => row[x.length] + x.reduce((s, v, i) => s + row[i] * v, 0);
for (let n = 0; n < 60000; n++) {
  // Normalized incoming flow, queue, blockage, sludge, oxygen, residual, rain.
  // Include zero-flow periods and weight common residuals more than extremes.
  const x = [n % 5 === 0 ? 0 : rng(), n % 3 === 0 ? 0 : rng(), rng(), rng(), rng(), n % 2 ? .16 + rng() * .5 : rng(), n % 4 === 0 ? 0 : rng()];
  const [inlet, queue, screen, sludge, oxygen, residual, rain] = x;
  const load = Math.max(inlet, queue * .9);
  const wanted = [
    .15 + .83 * load + 1.12 * (.56 - oxygen) + .24 * sludge + .12 * screen + .10 * rain * load,
    .12 + 4 * (residual - .42) - .13 * load,
    .02 + .78 * queue + .28 * inlet + .25 * rain + .15 * screen,
    .02 + .95 * screen + .17 * inlet + .22 * queue,
    .04 + .98 * sludge + .13 * load + .09 * screen,
  ].map(clamp);
  const activations = hidden.map(row => Math.max(0, dot(row, x)));
  const errors = outputs.map((row, i) => dot(row, activations) - wanted[i]);
  const rate = n < 35000 ? .02 : .008;
  hidden.forEach((row, j) => {
    if (activations[j] === 0) return;
    const delta = errors.reduce((sum, e, i) => sum + e * outputs[i][j], 0);
    for (let k = 0; k < row.length; k++) row[k] -= rate * delta * (x[k] ?? 1);
  });
  outputs.forEach((row, j) => {
    for (let k = 0; k < row.length; k++) row[k] -= rate * errors[j] * (activations[k] ?? 1);
  });
}
const pack = rows => rows.map(row => row.map(x => Number(x.toFixed(5))));
const model = JSON.stringify({ hidden: pack(hidden), outputs: pack(outputs) }).replaceAll('],[', '],\n    [');
const text = readFileSync(file, 'utf8');
const marker = /  const model = [\s\S]*?; \/\/ trained weights/;
if (!marker.test(text)) throw new Error('Missing model marker');
const updated = text.replace(marker, `  const model = ${model}; // trained weights`);
if (process.argv.includes('--check')) {
  if (text !== updated) throw new Error('Plant weights differ. Run node tool/train-plant-control.mjs');
} else writeFileSync(file, updated);
