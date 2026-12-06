// Copies the built Codexus Scan web engine into the HarmonyOS project (rawfile/www).
import { cpSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const target = join(root, 'harmonyos/entry/src/main/resources/rawfile/www');
if (!existsSync(dist)) { console.error('Run npm run build first'); process.exit(1); }
rmSync(target, { recursive: true, force: true });
cpSync(dist, target, { recursive: true });
console.log('Web engine copied to', target);
