/*
  Goldenhour's server: serves the built game (dist/) and the rooms (WebSocket
  at /ws) from one port, so one tunnel (pinggy) is all the friends need.

    npm run build
    npm run server                 # http://localhost:6610
    npm run server -- --port=7000  # another port

  Rooms are saved in the data folder:
    Windows: %LOCALAPPDATA%\VermiNew\Goldenhour\rooms.json
    elsewhere: ~/.local/share/VermiNew/Goldenhour/rooms.json
  GOLDENHOUR_DATA (environment) or --data=<folder> chooses another folder.

  Runs on Node 22.18 or newer, which runs TypeScript files directly.
*/
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { createGzip } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { Hub } from './hub.ts';
import { RoomStore } from './rooms.ts';

const args = new Map(
  process.argv.slice(2).map(a => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k!, v.join('=') || 'true'];
  }),
);
const port = Number(args.get('port') ?? process.env.PORT ?? 6610);
const root = resolve(args.get('dist') ?? new URL('../dist', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const dataDir =
  args.get('data') ??
  process.env.GOLDENHOUR_DATA ??
  (process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'VermiNew', 'Goldenhour')
    : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'VermiNew', 'Goldenhour'));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.md': 'text/markdown; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
/** Worth compressing on the way (text and models); pictures are compressed already. */
const GZIP = new Set(['.html', '.js', '.css', '.json', '.svg', '.glb', '.hdr', '.md']);

function serveFile(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  // Only files inside dist/: no way out with ../ or an absolute path.
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nie ma takiego pliku.');
    return;
  }
  const ext = extname(file).toLowerCase();
  const headers: Record<string, string> = {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // Built scripts have their content hash in the name: keep them; everything else is checked each time.
    'Cache-Control': path.startsWith('/assets/') && /-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
  };
  const gzip = GZIP.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip) {
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  } else headers['Content-Length'] = String(statSync(file).size);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  (gzip ? stream.pipe(createGzip({ level: 6 })) : stream).pipe(res);
}

/** The game's own page only: the browser's Origin must match the address it connected to (or be this computer). */
function allowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  if (host === req.headers.host || host === req.headers['x-forwarded-host']) return true;
  const name = host.replace(/:\d+$/, '');
  // This computer (development), and the tunnels we use, which may pass on their own Host header.
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || /\.(pinggy\.link|pinggy\.online|ts\.net)$/.test(name);
}

if (!existsSync(join(root, 'index.html'))) {
  console.error(`Brak zbudowanej gry w ${root}. Najpierw: npm run build`);
  process.exit(1);
}

const store = new RoomStore(join(dataDir, 'rooms.json'));
const hub = new Hub(store);
const http = createServer(serveFile);
// Dead connections (a laptop lid closed) are noticed by missing pongs and closed.
const alive = new WeakSet<object>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });

http.on('upgrade', (req, socket, head) => {
  if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws' || !allowedOrigin(req)) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    hub.open(ws);
    ws.on('message', (data, isBinary) => {
      if (!isBinary) hub.message(ws, data.toString());
    });
    ws.on('close', () => hub.close(ws));
    ws.on('error', () => ws.terminate());
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) {
      ws.terminate();
      continue;
    }
    alive.delete(ws);
    ws.ping();
  }
}, 20_000);

http.listen(port, () => {
  console.log('');
  console.log('  Goldenhour: serwer działa.');
  console.log(`  Na tym komputerze:   http://localhost:${port}`);
  console.log(`  Dla znajomych tunel: ssh -p 443 -R0:127.0.0.1:${port} free.pinggy.io`);
  console.log('                       (wyślij im adres https:// , który pokaże pinggy)');
  console.log(`  Pokoje zapisują się w: ${dataDir}`);
  console.log('');
});

const stop = () => {
  store.flush();
  hub.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
