// Static file serving for the page: revalidated on every load, text gzipped and cached.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { MIME } from './constants.ts';

// the phone sits on slow, lossy Wi-Fi: every load revalidates (304 when unchanged) and text goes gzipped
export function createStaticServer(publicDir: string) {
  const root = path.resolve(publicDir);
  const gzipped = new Map<string, { mtime: number; body: Buffer }>();
  return function serveStatic(pathname: string, req: http.IncomingMessage, res: http.ServerResponse) {
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    const stat = fs.statSync(file), modified = stat.mtime.toUTCString();
    const headers: http.OutgoingHttpHeaders = { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Last-Modified': modified };
    if (req.headers['if-modified-since'] === modified) { res.writeHead(304, headers).end(); return; }
    if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) || !/\.(html|js|css|json|svg)$/.test(file)) {
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(res);
      return;
    }
    let z = gzipped.get(file);
    if (!z || z.mtime !== stat.mtimeMs) gzipped.set(file, z = { mtime: stat.mtimeMs, body: zlib.gzipSync(fs.readFileSync(file)) });
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': z.body.length, Vary: 'Accept-Encoding' }).end(z.body);
  };
}
