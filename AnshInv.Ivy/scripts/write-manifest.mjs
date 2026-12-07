import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const distDir = path.join(rootDir, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

const manifest = {
  id: 'AnshInv.ivy',
  name: pkg.name,
  version: pkg.version,
  entry: 'ansh-customisations.js',
  minRamGb: 4,
  recommendedRamGb: 8,
  minCpuCores: 2,
  recommendedCpuCores: 4,
  builtAt: new Date().toISOString(),
};

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Wrote dist/manifest.json:', manifest);

