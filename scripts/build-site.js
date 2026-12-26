import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const source = path => new URL(`../${path}`, import.meta.url);
const target = path => new URL(`../dist/${path}`, import.meta.url);

const { version } = JSON.parse(await readFile(source('node_modules/three/package.json'), 'utf8'));
const cdnPrefix = `https://cdn.jsdelivr.net/npm/three@${version}/`;
const html = await readFile(source('index.html'), 'utf8');
if (!html.includes(`${cdnPrefix}build/three.module.js`) || !html.includes(`${cdnPrefix}examples/jsm/`)) {
  throw new Error(`The Three.js import map must match the installed version (${version}).`);
}

await rm(target(''), { recursive: true, force: true });
await mkdir(target(''), { recursive: true });
for (const path of ['app.js', 'styles.css', '.nojekyll']) {
  await copyFile(source(path), target(path));
}
for (const dir of ['src', 'styles']) {
  await cp(source(dir), target(dir), { recursive: true });
}
await writeFile(target('index.html'), html.replaceAll(cdnPrefix, './vendor/three/'));

for (const path of ['build/three.module.js', 'build/three.core.js', 'LICENSE']) {
  const file = target(`vendor/three/${path}`);
  await mkdir(new URL('.', file), { recursive: true });
  await copyFile(source(`node_modules/three/${path}`), file);
}
for (const dir of ['controls', 'postprocessing', 'shaders', 'utils']) {
  const path = `examples/jsm/${dir}`;
  await cp(source(`node_modules/three/${path}`), target(`vendor/three/${path}`), { recursive: true });
}
