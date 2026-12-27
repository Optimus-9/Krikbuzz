import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Precache exact Vite build output, not a guessed list of hashed JS/CSS files.
export function buildOfflineWorker() {
  let outDir;
  return {
    name: 'krikbuzz-offline-worker', apply: 'build', enforce: 'post',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const files = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
      const assets = await readdir(path.join(outDir, 'assets'), { recursive: true, withFileTypes: true });
      for (const item of assets) if (item.isFile() && /\.(?:js|css|woff2?|png|svg|webp|jpg|jpeg|gif|ico)$/.test(item.name)) {
        const parent = item.parentPath || item.path;
        files.push(path.relative(outDir, path.join(parent, item.name)).split(path.sep).join('/'));
      }
      files.sort();
      const template = await readFile(fileURLToPath(new URL('./service-worker.js', import.meta.url)), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const file of files) hash.update(file).update(await readFile(path.join(outDir,file)));
      const version = hash.digest('hex').slice(0,16);
      await writeFile(path.join(outDir,'sw.js'), `const CACHE_NAME = 'krikbuzz-shell-${version}';\nconst PRECACHE = ${JSON.stringify(files.map(file => '/' + file))};\n${template}`);
    },
  };
}
