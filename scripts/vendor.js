// Copies the browser builds of the export libraries into web/vendor, so the app needs no build step.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  ['mediabunny/dist/bundles/mediabunny.min.mjs', 'mediabunny.min.mjs'],
  ['@mediabunny/mp3-encoder/dist/bundles/mediabunny-mp3-encoder.min.mjs', 'mp3-encoder.min.mjs'],
  ['mediabunny/LICENSE', 'LICENSE-mediabunny.txt'],
  ['qrcode-generator/dist/qrcode.mjs', 'qrcode.mjs'],
];

mkdirSync(join(root, 'web/vendor'), { recursive: true });
for (const [from, to] of files) {
  copyFileSync(join(root, 'node_modules', from), join(root, 'web/vendor', to));
  console.log('vendor/' + to);
}
