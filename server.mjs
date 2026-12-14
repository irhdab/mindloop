#!/usr/bin/env node
/* loop local server. Serves the static prototype. No dependencies. */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, code, type, body) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health') {
    return send(res, 200, 'application/json', JSON.stringify({ ok: true, llm: false, model: null }));
  }

  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) return send(res, 403, 'text/plain', 'forbidden');
  try {
    const st = await stat(file);
    if (st.isDirectory()) throw new Error('dir');
    const buf = await readFile(file);
    send(res, 200, MIME[path.extname(file)] || 'application/octet-stream', buf);
  } catch {
    send(res, 404, 'text/plain', 'not found');
  }
});

server.listen(PORT, () => {
  console.log(`loop on http://localhost:${PORT}`);
});
