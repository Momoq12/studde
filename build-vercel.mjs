import {copyFile, mkdir, readdir} from 'node:fs/promises';

const dist = new URL('./dist/', import.meta.url);
const output = new URL('./vercel-public/', import.meta.url);
await mkdir(output, {recursive: true});
for (const entry of await readdir(dist, {withFileTypes: true})) {
  if (entry.isFile() && !entry.name.startsWith('.')) await copyFile(new URL(entry.name, dist), new URL(entry.name, output));
}
