#!/usr/bin/env node
// agent-office relay: POST /event, GET /state, GET /ws (websocket), GET / (built page).
// Local only, in-memory. Config via env:
//   AGENT_OFFICE_PORT (or PORT, else 4545)  AGENT_OFFICE_HOST (0.0.0.0)  AGENT_OFFICE_TOKEN (off)
//   AGENT_OFFICE_PASSWORD (off; when set, the page and its data need a login)
//   AGENT_OFFICE_TRUST_PROXY (off; set 1 behind Fly/Render/nginx so https + client IP are read from headers)
//   AGENT_OFFICE_HIDE_FILES (off; set 1 to drop file names from every event, whatever the hooks send)
//   AGENT_OFFICE_DATA (./data, where stats.json lives)
//   DEVIN_API_KEY + DEVIN_ORG_ID (off; when set, Devin cloud sessions appear too, see relay/devin.mjs)
//   AGENT_OFFICE_SHARE_WORK (off; set 1 to read PR links / issue keys from Devin sessions)
//   GITHUB_TOKEN / LINEAR_API_KEY (off; PR and issue titles + states for branches, see relay/work.mjs)
//   AGENT_OFFICE_BUDGET_DAY / _WEEK / _MONTH (token meter targets)
import http from 'node:http';
import dns from 'node:dns';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { OfficeState, validateEvent } from './relay/state.mjs';
import { Stats } from './relay/stats.mjs';
import { createAuth, LOGIN_PAGE } from './relay/auth.mjs';
import { DevinPoller, parseUserMap } from './relay/devin.mjs';
import { WorkLookup } from './relay/work.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'web', 'dist');
const MAX_BODY = 4096;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon',
};

export function createServer({ token = '', password = '', hideFiles = false, trustProxy = false, state = new OfficeState(), stats = new Stats(), log = console.log, auth = createAuth({ password, trustProxy }), githubToken = '', linearKey = '', fetch = globalThis.fetch } = {}) {
  let work;
  const snap = () => ({ ...state.snapshot((s) => work.decorate(s)), stats: stats.summary() });
  const wss = new WebSocketServer({ noServer: true });

  const broadcast = (msg) => {
    const data = JSON.stringify(msg);
    for (const c of wss.clients) if (c.readyState === 1) c.send(data);
  };

  work = new WorkLookup({ githubToken, linearKey, fetch, log, onUpdate: () => broadcast({ type: 'snapshot', snapshot: snap() }) });

  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };

  const expected = Buffer.from(`Bearer ${token}`);
  const authorized = (req) => {
    if (!token) return true;
    const got = Buffer.from(String(req.headers.authorization || ''));
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  };

  /** One way in for every event (hooks over HTTP, the Devin poller): validate, apply, count, broadcast. */
  function ingest(body) {
    const { event, error } = validateEvent(body);
    if (error) return { error };
    if (hideFiles) delete event.file_basename;
    let result;
    let burn = 0;
    try { result = state.apply(event); burn = stats.record(event); } catch (err) { log('apply failed', err); return { error: 'internal' }; }
    if (result.ignored && !burn) return {};
    const burnMsg = burn ? { key: `${event.user}|${event.parent_session_id ?? event.session_id}`, user: event.user, tokens: burn } : undefined;
    try { broadcast({ type: 'event', changed: result.changed, removed: result.removed, burn: burnMsg, snapshot: snap() }); }
    catch (err) { log('broadcast failed', err); }
    return {};
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, { error: 'bad url' }); }

    if (req.method === 'POST' && url.pathname === '/event') {
      if (!authorized(req)) return send(res, 401, { error: 'bad token' });
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          // Answer once, keep draining so the client can read the 413.
          if (!res.writableEnded) send(res, 413, { error: 'too large' });
          chunks.length = 0;
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        if (res.writableEnded) return;
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: 'bad json' }); }
        const r = ingest(body);
        send(res, r.error === 'internal' ? 500 : r.error ? 400 : 204, r.error ? { error: r.error } : '');
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') return send(res, 200, { ok: true });

    // Login gate for everything below (page, assets, state, stats).
    if (url.pathname === '/login' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { if (body.length < 1024) body += c; });
      req.on('end', () => {
        const r = auth.login(req, new URLSearchParams(body).get('password') || '');
        if (r.cookie) { res.writeHead(303, { location: '/', 'set-cookie': r.cookie, 'cache-control': 'no-store' }); return res.end(); }
        if (r.retryAfter) res.setHeader('retry-after', String(r.retryAfter));
        send(res, r.retryAfter ? 429 : 401, LOGIN_PAGE(true, r.retryAfter), 'text/html; charset=utf-8');
      });
      return;
    }
    if (url.pathname === '/logout') {
      res.writeHead(303, { location: auth.enabled ? '/login' : '/', 'set-cookie': auth.logoutCookie(req), 'cache-control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/login' && req.method === 'GET') {
      if (!auth.enabled || auth.ok(req)) { res.writeHead(303, { location: '/' }); return res.end(); }
      return send(res, 200, LOGIN_PAGE(false), 'text/html; charset=utf-8');
    }
    if (!auth.ok(req)) {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname.endsWith('.html'))) { res.writeHead(303, { location: '/login' }); return res.end(); }
      return send(res, 401, { error: 'login required' });
    }

    if (req.method === 'GET' && url.pathname === '/state') return send(res, 200, snap());
    if (req.method === 'GET' && url.pathname === '/stats') return send(res, 200, stats.summary());
    if (req.method === 'GET') {
      // Static files from web/dist (path-traversal safe).
      let rel;
      try { rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, ''); }
      catch { return send(res, 404, { error: 'not found' }); } // malformed %-escape must not crash the relay
      const file = path.resolve(DIST, rel);
      if (!file.startsWith(DIST + path.sep)) return send(res, 404, { error: 'not found' });
      fs.readFile(file, (err, buf) => {
        if (err) {
          if (url.pathname === '/') return send(res, 200, '<p>Page not built yet. Run <code>npm run build</code>.</p>', 'text/html');
          return send(res, 404, { error: 'not found' });
        }
        send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream');
      });
      return;
    }
    send(res, 405, { error: 'method not allowed' });
  });

  server.on('upgrade', (req, socket, head) => {
    let p;
    try { p = new URL(req.url, 'http://x').pathname; } catch { return socket.destroy(); }
    if (p !== '/ws') return socket.destroy();
    if (!auth.ok(req) || !auth.sameOrigin(req)) { socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => {});
      ws.send(JSON.stringify({ type: 'snapshot', snapshot: snap() }));
    });
  });

  const sweep = setInterval(() => {
    const removed = state.expire();
    if (removed.length) broadcast({ type: 'expire', removed, snapshot: snap() });
    else if (work.enabled && wss.clients.size) snap(); // refresh stale PR / issue lookups (broadcasts if they changed)
  }, 60_000);
  sweep.unref();
  server.on('close', () => { clearInterval(sweep); wss.close(); stats.save(); });

  const touch = (key) => { const s = state.sessions.get(key); if (s) s.lastSeen = Date.now(); };
  /** Work fields for a live session (Devin PR links show up after the session started). */
  const annotate = (key, fields) => {
    const { event, error } = validateEvent({ user: 'x', machine: 'x', agent: 'devin', session_id: 'x', event: 'Stop', ...fields });
    if (error || !state.annotate(key, event)) return;
    broadcast({ type: 'event', changed: [key], removed: [], snapshot: snap() });
  };
  return { server, state, wss, ingest, touch, annotate, work };
}

const isMain = (() => {
  try { return path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url); } catch { return false; }
})();
if (isMain) {
  dns.setDefaultResultOrder('ipv4first'); // some hosts (Railway) have no outbound IPv6 by default
  const port = Number(process.env.AGENT_OFFICE_PORT || process.env.PORT || 4545); // PORT: set by Railway/Render
  const host = process.env.AGENT_OFFICE_HOST || '0.0.0.0';
  const token = process.env.AGENT_OFFICE_TOKEN || '';
  const password = process.env.AGENT_OFFICE_PASSWORD || '';
  const trustProxy = /^(1|true|yes)$/i.test(process.env.AGENT_OFFICE_TRUST_PROXY || '');
  const hideFiles = /^(1|true|yes)$/i.test(process.env.AGENT_OFFICE_HIDE_FILES || '');
  if (password && !token) console.error('WARNING: login is on but AGENT_OFFICE_TOKEN is not set, so anyone can POST /event. Set both for a public deploy.');
  const num = (v) => (Number(v) > 0 ? Number(v) : undefined);
  const budgets = Object.fromEntries(Object.entries({
    day: num(process.env.AGENT_OFFICE_BUDGET_DAY), week: num(process.env.AGENT_OFFICE_BUDGET_WEEK), month: num(process.env.AGENT_OFFICE_BUDGET_MONTH),
  }).filter(([, v]) => v));
  const stats = new Stats({ file: path.join(process.env.AGENT_OFFICE_DATA || path.join(ROOT, 'data'), 'stats.json'), budgets, log: console.error });
  // Who's on the island survives restarts (each Railway deploy restarts the relay).
  const liveFile = path.join(process.env.AGENT_OFFICE_DATA || path.join(ROOT, 'data'), 'live.json');
  const state = new OfficeState();
  try { state.load(JSON.parse(fs.readFileSync(liveFile, 'utf8'))); } catch { /* first start */ }
  const saveLive = () => {
    try {
      fs.mkdirSync(path.dirname(liveFile), { recursive: true });
      fs.writeFileSync(liveFile + '.tmp', JSON.stringify(state.dump()));
      fs.renameSync(liveFile + '.tmp', liveFile);
    } catch (err) { console.error('live state save failed', err.message); }
  };
  setInterval(saveLive, 30_000).unref();
  const shareWork = /^(1|true|yes)$/i.test(process.env.AGENT_OFFICE_SHARE_WORK || '');
  const githubToken = process.env.GITHUB_TOKEN || '';
  const linearKey = process.env.LINEAR_API_KEY || '';
  const { server, ingest, touch, annotate } = createServer({ token, password, trustProxy, hideFiles, stats, state, githubToken, linearKey, log: console.error });
  const devin = process.env.DEVIN_API_KEY && process.env.DEVIN_ORG_ID
    ? new DevinPoller({
      apiKey: process.env.DEVIN_API_KEY, orgId: process.env.DEVIN_ORG_ID, ingest, touch, annotate, shareWork,
      users: parseUserMap(process.env.DEVIN_USERS), defaultUser: process.env.DEVIN_DEFAULT_USER || '',
      intervalMs: (Number(process.env.DEVIN_POLL_SECONDS) || 15) * 1000,
    }).start()
    : null;
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stats.save(); saveLive(); process.exit(0); });
  server.listen(port, host, () => {
    console.log(`agent-office relay on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (token ${token ? 'ON' : 'off'}, login ${password ? 'ON' : 'off'}, file names ${hideFiles ? 'hidden' : 'shown'}, devin ${devin ? 'ON' : 'off'}, github ${githubToken ? 'ON' : 'off'}, linear ${linearKey ? 'ON' : 'off'})`);
  });
}
