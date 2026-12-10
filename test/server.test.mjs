// Relay HTTP surface: static page is served as real HTML/JS/CSS, events flow to /state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');

async function withServer(opts, fn) {
  const { server } = createServer({ ...opts, log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.closeAllConnections?.(); server.close(); }
}

test('GET / serves the built page as HTML, assets with the right type', { skip: !fs.existsSync(path.join(DIST, 'index.html')) && 'run npm run build first' }, async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();
    assert.ok(html.startsWith('<!DOCTYPE html>'), html.slice(0, 80));
    const js = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
    const jsRes = await fetch(base + js);
    assert.match(jsRes.headers.get('content-type'), /javascript/);
    assert.ok(!(await jsRes.text()).startsWith('{"type":"Buffer"'));
  });
});

test('POST /event -> /state, unknown fields dropped, bad payload rejected', async () => {
  await withServer({}, async (base) => {
    const ev = { user: 'alice', machine: 'laptop', agent: 'claude', session_id: 's1', event: 'PreToolUse', tool: 'Edit', prompt: 'SECRET' };
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body: JSON.stringify(ev) })).status, 204);
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body: '{"event":"x"}' })).status, 400);
    const state = await (await fetch(`${base}/state`)).json();
    assert.equal(state.users[0].sessions[0].state, 'typing');
    assert.ok(!JSON.stringify(state).includes('SECRET'));
  });
});

test('token: required when configured', async () => {
  await withServer({ token: 't0k' }, async (base) => {
    const body = JSON.stringify({ user: 'u', machine: 'm', agent: 'claude', session_id: 's', event: 'Stop' });
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body })).status, 401);
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body, headers: { authorization: 'Bearer t0k' } })).status, 204);
  });
});

test('no path traversal out of web/dist', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/..%2f..%2fpackage.json`);
    assert.equal(res.status, 404);
  });
});

test('malformed URL does not crash the relay', async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 404);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
  });
});

test('oversized body gets a readable 413', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/event`, { method: 'POST', body: 'x'.repeat(20000) });
    assert.equal(res.status, 413);
  });
});
