import { cpSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = resolve(webRoot, '../..');
const source = join(repositoryRoot, 'node_modules', '@vladmandic', 'face-api', 'model');
const destination = join(webRoot, 'public', 'face-models');
const required = [
  'ssd_mobilenetv1_model-weights_manifest.json',
  'ssd_mobilenetv1_model.bin',
  'face_landmark_68_model-weights_manifest.json',
  'face_landmark_68_model.bin',
  'face_recognition_model-weights_manifest.json',
  'face_recognition_model.bin'
];
const missing = required.filter(file => !existsSync(join(source, file)));
if (missing.length) {
  throw new Error(`Face verification model assets are missing from @vladmandic/face-api: ${missing.join(', ')}. Refusing to build a deployment that depends on an external model CDN.`);
}
mkdirSync(destination, { recursive: true });
for (const file of required) cpSync(join(source, file), join(destination, file));
const totalBytes = required.reduce((sum, file) => sum + statSync(join(destination, file)).size, 0);
console.log(`Bundled ${required.length} local face verification assets (${(totalBytes / 1024 / 1024).toFixed(2)} MiB) into public/face-models.`);
