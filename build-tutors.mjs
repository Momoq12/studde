import {mkdir, readFile, writeFile} from 'node:fs/promises';

const dist = new URL('./dist/', import.meta.url);
const files = {
  'index.html': 'text/html; charset=utf-8',
  'planner.css': 'text/css; charset=utf-8',
  'cover.css': 'text/css; charset=utf-8',
  'tutor-directory.css': 'text/css; charset=utf-8',
  'account.css': 'text/css; charset=utf-8',
  'ranked.css': 'text/css; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'studde.mjs': 'text/javascript; charset=utf-8',
  'study-progress.mjs': 'text/javascript; charset=utf-8',
  'calendar-dates.mjs': 'text/javascript; charset=utf-8',
  'calendar-bs-data.mjs': 'text/javascript; charset=utf-8',
  'study-community.mjs': 'text/javascript; charset=utf-8',
  'cover.mjs': 'text/javascript; charset=utf-8',
  'tutors.mjs': 'text/javascript; charset=utf-8',
  'become-tutor.js': 'text/javascript; charset=utf-8',
  'account.mjs': 'text/javascript; charset=utf-8',
  'ranked.mjs': 'text/javascript; charset=utf-8',
  'planner-storage.mjs': 'text/javascript; charset=utf-8',
  'qrcode.mjs': 'text/javascript; charset=utf-8',
  'fraunces.woff2': 'font/woff2',
  'dm-sans.woff2': 'font/woff2',
  'manifest.webmanifest': 'application/manifest+json',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
  'icon-maskable.png': 'image/png',
  'apple-touch-icon.png': 'image/png'
};
const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([name, type]) => {
  const bytes = await readFile(new URL(name, dist));
  return [name, [type, bytes.toString('base64')]];
})));
const catalog = await readFile(new URL('./worker/catalog.mjs', import.meta.url), 'utf8');
const applications = await readFile(new URL('./worker/tutor-applications.mjs', import.meta.url), 'utf8');
const accounts = await readFile(new URL('./worker/accounts.mjs', import.meta.url), 'utf8');
const ranked = await readFile(new URL('./worker/ranked.mjs', import.meta.url), 'utf8');
const community = await readFile(new URL('./worker/study-community.mjs', import.meta.url), 'utf8');
const esewa = await readFile(new URL('./worker/esewa.mjs', import.meta.url), 'utf8');
const bridge = await readFile(new URL('./shared/sites-bridge.mjs', import.meta.url), 'utf8');
const bridgeRoutes = await readFile(new URL('./worker/vercel-bridge.mjs', import.meta.url), 'utf8');
const server = await readFile(new URL('./worker/index.mjs', import.meta.url), 'utf8');
const output = new URL('server/', dist);
await mkdir(output, {recursive: true});
await writeFile(new URL('index.js', output), `const siteAssets = ${JSON.stringify(assets)};\n${catalog}\n${applications}\n${accounts}\n${ranked}\n${community}\n${esewa}\n${bridge.replace(/^export /gm, '')}\n${bridgeRoutes}\n${server}`);
