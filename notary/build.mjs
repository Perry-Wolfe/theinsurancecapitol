// Bundles the notary app into ../site/notary/app. Run after build.py, which rebuilds ../site.
import { build } from 'esbuild';
import { cp, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'site', 'notary', 'app');
const vendor = join(out, 'vendor');
const models = join(vendor, 'models');
const modelNames = ['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness'];

await mkdir(models, { recursive: true });

await build({
  entryPoints: [join(here, 'src', 'main.js')],
  bundle: true,
  splitting: true,
  format: 'esm',
  inject: [join(here, 'src', 'lib', 'node-globals.js')],
  minify: true,
  sourcemap: false,
  target: ['es2022'],
  outdir: out,
  entryNames: 'app',
  chunkNames: 'chunks/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const html = (await readFile(join(here, 'src', 'index.html'), 'utf8'))
  .replace('__CONFIG__', JSON.stringify(config).replace(/</g, '\\u003c'));
await writeFile(join(out, 'index.html'), html);
await copyFile(join(here, 'src', 'app.css'), join(out, 'app.css'));
await copyFile(join(here, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'), join(vendor, 'pdf.worker.min.mjs'));
await copyFile(join(here, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'), join(vendor, 'zxing_reader.wasm'));
for (const name of modelNames) {
  for (const ext of ['json', 'bin']) {
    await copyFile(join(here, 'node_modules', '@vladmandic', 'human', 'models', `${name}.${ext}`), join(models, `${name}.${ext}`));
  }
}
console.log('notary app built in', out);
