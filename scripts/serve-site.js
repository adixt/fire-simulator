import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const projectPath = '/fire-simulator/';
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/') {
    response.writeHead(302, { location: projectPath }).end();
    return;
  }
  if (!url.pathname.startsWith(projectPath)) {
    response.writeHead(404).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }

  try {
    const asset = decodeURIComponent(url.pathname.slice(projectPath.length)) || 'index.html';
    const file = resolve(directory, asset);
    const path = relative(directory, file);
    if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) {
      response.writeHead(404).end();
      return;
    }

    const body = await readFile(file);
    const type = contentTypes[extname(file)] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Podgląd GitHub Pages: http://127.0.0.1:${port}${projectPath}`);
});
