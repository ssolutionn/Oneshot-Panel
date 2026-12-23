import http from 'node:http';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { bookmakersResponse } from './netlify/functions/bookmakers.mjs';
import { proxyFaceit } from './netlify/functions/faceit.mjs';
import { nodeRelay } from './server/veto-relay-node.mjs';
import { FileRelayStore } from './server/veto-relay-file.js';
import {shortIdValid,shortPathValid} from './assets/veto-short-protocol.js';
import { createCs2, handleCs2, loadToken } from './server/cs2-api.js';
import { eventScript, eventSlug } from './events/event-script.js';

const root = path.dirname(fileURLToPath(import.meta.url));
// Lobby notes from external sources (the Tampermonkey userscript).
const lobbyNotes = [];
function addLobbyNote(note) {
  lobbyNotes.push({ ...note, id: Date.now() + Math.random() });
  if (lobbyNotes.length > 200) lobbyNotes.shift();
}
const getLobbyNotes = since => lobbyNotes.filter(n => (n.at || 0) > since);
const publicFiles = new Set([
  'index.html', 'app.js', 'core.js', 'style.css', 'theme.js',
  'card.html', 'card.js', 'card.css', 'live.js', 'obs.js', 'vdo.js',
  'lobby.js', 'faceit.js', 'qualifications-controller.js', 'qualifications-data.js', 'notifications.js', 'notification-worker.js', 'obs-bridge.html', 'obs-bridge.js',
  'veto.html', 'veto.js', 'veto.css', 'veto-room.js', 'veto-watch.js', 'bookmakers.js', 'bookies.js', 'lan.js', 'lan-event.js', 'lan-images.js', 'cs2.js',
  'oneshot-webcams.js', 'veto-mobile.html', 'cam.html', 'ww.html', 'v.html'
]);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml'
};
// The page's /event.js (events/event-script.js): which event this panel is.
// EVENT=reu npm start opens the panel of events/reu; CyberClash by default.
export function eventFile(slug = '') {
  const file = name => path.join(root, 'events', name, 'event.json');
  const chosen = eventSlug({ slug, exists: name => fs.existsSync(file(name)) });
  return eventScript(JSON.parse(fs.readFileSync(file(chosen), 'utf8')));
}
// cs2: the referee's journal of a CS2 server on this computer (server/cs2-api.js);
// off unless given, so tests and plain static hosting never open it.
export function createServer({cs2 = null, event = eventFile(process.env.EVENT || ''), relayStore = new FileRelayStore(process.env.VETO_RELAY_DIR || path.join(root, '.veto-relay-data')),
  shortStore = new FileRelayStore(path.join(process.env.VETO_RELAY_DIR || path.join(root, '.veto-relay-data'),'links'),shortIdValid)} = {}) {
  return http.createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    response.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://lh3.googleusercontent.com; connect-src 'self' https://docs.google.com https://open.faceit.com https://oneshot-veto.pages.dev https://oneshot-veto.cyberclash.workers.dev ws://127.0.0.1:* ws://localhost:*; frame-src https://vdo.ninja https://cdn-backup.vdo.ninja; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    if (cs2 && await handleCs2(request, response, cs2)) return;
    if (await nodeRelay(request, response, relayStore, shortStore)) return;
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end();
      return;
    }
    // Bookmakers' line check (netlify/functions/bookmakers.mjs), locally too.
    if (request.url.startsWith('/api/bookmakers?') && request.method === 'GET') {
      try {
        const reply = await bookmakersResponse(new Request('http://localhost' + request.url));
        const body = Buffer.from(await reply.arrayBuffer());
        response.writeHead(reply.status, Object.fromEntries(reply.headers));
        response.end(body);
      } catch {
        if (!response.headersSent) response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: 'upstream' }));
      }
      return;
    }
    // The Netlify function, served here too so the lobby works locally.
    if (request.url.startsWith('/api/faceit?') && request.method === 'GET') {
      // An upstream that fails mid-body must answer 502, not stop the server.
      try {
        const reply = await proxyFaceit(new Request('http://localhost' + request.url, {
          headers: {
            authorization: request.headers.authorization || '',
            'sec-fetch-site': request.headers['sec-fetch-site'] || '',
            // Local Origin is http://<host>; compare it to the server's own.
            origin: request.headers.origin === `http://${request.headers.host}` ? 'http://localhost' : ''
          }
        }), process.env.FACEIT_API_KEY);
        const body = Buffer.from(await reply.arrayBuffer());
        response.writeHead(reply.status, Object.fromEntries(reply.headers));
        response.end(body);
      } catch {
        if (!response.headersSent) response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: 'upstream', message: 'FACEIT не ответил.' }));
      }
      return;
    }
    // Lobby notes: POST from the userscript, GET polled by lobby.js.
    if (request.url.startsWith('/api/lobby-note') && request.method === 'POST') {
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        try {
          const note = JSON.parse(body);
          if (note?.text) {
            addLobbyNote(note);
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ ok: true }));
          } else {
            response.writeHead(400, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ error: 'missing text' }));
          }
        } catch {
          response.writeHead(400, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ error: 'invalid json' }));
        }
      });
      return;
    }
    if (request.url.startsWith('/api/lobby-note') && request.method === 'GET') {
      const url = new URL(request.url, 'http://localhost');
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ notes: getLobbyNotes(Number(url.searchParams.get('since') || '0')) }));
      return;
    }
    try {
      const pathname = decodeURIComponent(
        new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/event.js') {
        response.writeHead(200, { 'Content-Type': mime['.js'], 'Cache-Control': 'no-cache' });
        response.end(request.method === 'HEAD' ? undefined : event);
        return;
      }
      const relative = pathname === '/' ? 'index.html' : pathname === '/ww' ? 'ww.html' : pathname === '/cam' ? 'cam.html' : pathname === '/v' ? 'v.html' : shortPathValid(pathname)?'veto.html':pathname.slice(1);
      const target = path.resolve(root, relative);
      const asset =
        /^assets\/[\w./-]+$/.test(relative) &&
        target.startsWith(path.join(root, 'assets') + path.sep) &&
        !relative.split('/').some(part => part.startsWith('.'));
      if (!target.startsWith(root + path.sep) ||
          !(publicFiles.has(relative) || asset)) {
        response.writeHead(404);
        response.end('Not found');
        return;
      }
      const data = await readFile(target);
      response.writeHead(200, {
        'Content-Type': mime[path.extname(target)] ||
          'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : 404);
      response.end('Not found');
    }
  });
}
if (process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  // CS2_JOURNAL=1: take the log of a CS2 server on this computer (logaddress_add_http).
  const dataDir = path.join(root, '.cs2-data');
  const cs2 = process.env.CS2_JOURNAL === '1' ?
    createCs2({ token: loadToken({ dir: dataDir }), port, dataDir,
      rawLog: process.env.CS2_RAW_LOG === '1' ? path.join(dataDir, 'raw.log') : '' }) : null;
  createServer({ cs2 }).listen(port, host, () => {
    console.log(`Oneshot Panel listening on ${host}:${port}`);
    if (!cs2) return;
    console.log('\nCS2: журнал сервера включён. Выполни на сервере CS2 (консоль или RCON):');
    for (const command of [`logaddress_add_http "http://127.0.0.1:${port}/api/cs2-log?token=${cs2.token}"`, 'mp_logdetail 3', 'log on']) console.log('  ' + command);
    console.log(cs2.rconConfig.password ? '  (RCON: сообщения на сервер включены)' : '  (RCON выключен: задай CS2_RCON_PASSWORD, чтобы писать в чат сервера)');
    // What the panel can do here, in one place, so an operator does not have
    // to read the source to find out why a tab is empty.
    if (cs2.roster) console.log(`  Ростер SteamID: ${dataDir}/roster.json`);
    else console.log('  Ростер SteamID выключен (CS2_ROSTER=0).');
    console.log(cs2.archive ? `  Архив игр: ${cs2.archive.dir}` : '  Архив игр выключен: задай CS2_ARCHIVE_DIR.');
    console.log(cs2.launcher?.available ? `  Запуск сервера CS2: ${cs2.launcher.bin}` :
      '  Запуск сервера выключен: задай CS2_LAUNCH=1, CS2_SERVER_BIN и CS2_SERVER_DIR.');
  });
}
