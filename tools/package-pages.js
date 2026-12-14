import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = resolve(process.argv[2] ?? '_site');
for (const input of ['web', 'src', 'assets/workshop', 'node_modules/three/build', 'node_modules/three/examples/jsm', 'node_modules/three/LICENSE']) {
  const destination = join(target, input);
  await mkdir(dirname(destination), { recursive: true });
  await cp(join(root, input), destination, {
    recursive: true,
    filter: file => file !== join(root, 'web/sfx'),
  });
}
const index = await readFile(join(root, 'docs/index.html'), 'utf8');
await writeFile(join(target, 'index.html'), index.replace('href="../web/menu.html"', 'href="web/menu.html"'));
const storage = join(target, 'web/storage.js');
await writeFile(storage, (await readFile(storage, 'utf8')).replace('const hosted = false', 'const hosted = true'));
await writeFile(join(target, '.nojekyll'), '');
