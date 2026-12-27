// Fetches the pinned sherpa-onnx Android AAR into modules/voice-input/android/libs/ before `npm run android`.
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const VERSION = '2.0.4';
const NAME = `sherpa-onnx-static-link-onnxruntime-${VERSION}.aar`;
const URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/v${VERSION}/${NAME}`;
const EXPECTED_SIZE = 42_076_452;

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const libs = join(root, 'modules', 'voice-input', 'android', 'libs');
const dest = join(libs, NAME);
const part = `${dest}.part`;

if (existsSync(dest) && statSync(dest).size === EXPECTED_SIZE) {
  console.log(`Already present: ${dest}`);
  process.exit(0);
}

mkdirSync(libs, { recursive: true });
console.log(`Downloading ${URL}…`);
const res = await fetch(URL, { redirect: 'follow' });
if (!res.ok || !res.body) {
  console.error(`Download failed: HTTP ${res.status}`);
  process.exit(1);
}

const hash = createHash('sha256');
let bytes = 0;
try {
  const out = createWriteStream(part);
  for await (const chunk of Readable.fromWeb(res.body)) {
    bytes += chunk.length;
    hash.update(chunk);
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
  }
  await new Promise((r, j) => out.end(err => (err ? j(err) : r())));
  if (bytes !== EXPECTED_SIZE) {
    throw new Error(`Unexpected size: ${bytes} (expected ${EXPECTED_SIZE})`);
  }
  renameSync(part, dest);
  console.log(`Saved ${dest} (${bytes} bytes, sha256=${hash.digest('hex')})`);
} catch (err) {
  if (existsSync(part)) unlinkSync(part);
  console.error(err);
  process.exit(1);
}
