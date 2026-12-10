// Page login: with AGENT_OFFICE_PASSWORD set, nothing but /login, /healthz and
// token-protected POST /event is reachable without a valid session cookie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer } from '../server.mjs';
import { createAuth } from '../relay/auth.mjs';

const PASSWORD = 'correct horse battery';

async function withServer(opts, fn) {
  const { server } = createServer({ password: PASSWORD, log: () => {}, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.closeAllConnections?.(); server.close(); }
}

const login = (base, password) => fetch(`${base}/login`, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ password }).toString(),
});
const sessionCookie = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

function wsResult(base, headers = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers });
    ws.on('message', (m) => { resolve(JSON.parse(m).type); ws.close(); });
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', () => resolve('error'));
  });
}

test('logged out: page redirects to /login, data and websocket are refused', async () => {
  await withServer({}, async (base) => {
    const page = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(page.status, 303);
    assert.equal(page.headers.get('location'), '/login');
    assert.equal((await fetch(`${base}/state`)).status, 401);
    assert.equal((await fetch(`${base}/stats`)).status, 401);
    assert.equal((await fetch(`${base}/assets/index.js`)).status, 401);
    assert.equal(await wsResult(base), 401);
    const form = await fetch(`${base}/login`);
    assert.equal(form.status, 200);
    assert.match(await form.text(), /type="password"/);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
  });
});

test('wrong password is refused, right one gives an HttpOnly cookie that unlocks everything', async () => {
  await withServer({}, async (base) => {
    const bad = await login(base, 'nope');
    assert.equal(bad.status, 401);
    assert.equal(bad.headers.get('set-cookie'), null);

    const good = await login(base, PASSWORD);
    assert.equal(good.status, 303);
    const setCookie = good.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const cookie = sessionCookie(good);

    assert.equal((await fetch(`${base}/state`, { headers: { cookie } })).status, 200);
    assert.equal(await wsResult(base, { cookie }), 'snapshot');
    // Another website can't ride the cookie over a websocket.
    assert.equal(await wsResult(base, { cookie, origin: 'https://evil.example' }), 401);

    const out = await fetch(`${base}/logout`, { redirect: 'manual', headers: { cookie } });
    assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  });
});

test('tampered, foreign and expired cookies are refused', async () => {
  await withServer({}, async (base) => {
    const cookie = sessionCookie(await login(base, PASSWORD));
    const [name, value] = cookie.split('=');
    const [exp, sig] = value.split('.');
    const tries = [
      `${name}=${Number(exp) + 1}.${sig}`,               // extended expiry, old signature
      `${name}=${exp}.${sig.slice(0, -2)}AA`,             // forged signature
      `${name}=${exp}`,                                    // no signature
      `${name}=junk`,
    ];
    for (const c of tries) assert.equal((await fetch(`${base}/state`, { headers: { cookie: c } })).status, 401, c);
  });
  // A cookie from a server with another password doesn't work here.
  const other = createAuth({ password: 'different' });
  const { cookie } = other.login({ headers: {}, socket: {} }, 'different');
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/state`, { headers: { cookie: cookie.split(';')[0] } })).status, 401);
  });
  // Expired.
  let t = 1_000;
  const auth = createAuth({ password: PASSWORD, now: () => t });
  const c = auth.login({ headers: {}, socket: {} }, PASSWORD).cookie.split(';')[0];
  assert.equal(auth.ok({ headers: { cookie: c } }), true);
  t += 31 * 24 * 3600 * 1000;
  assert.equal(auth.ok({ headers: { cookie: c } }), false);
});

test('brute force: after 8 wrong guesses even the right password waits', async () => {
  await withServer({}, async (base) => {
    for (let i = 0; i < 8; i++) assert.equal((await login(base, `guess${i}`)).status, 401);
    const locked = await login(base, PASSWORD);
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) > 0);
  });
});

test('hooks still post with the bearer token, no login needed', async () => {
  await withServer({ token: 'tok' }, async (base) => {
    const ev = { user: 'alice', machine: 'laptop', agent: 'claude', session_id: 's1', event: 'SessionStart' };
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body: JSON.stringify(ev) })).status, 401);
    assert.equal((await fetch(`${base}/event`, { method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify(ev) })).status, 204);
  });
});

test('no password set: page is open as before', async () => {
  await withServer({ password: '' }, async (base) => {
    assert.equal((await fetch(`${base}/state`)).status, 200);
    assert.equal(await wsResult(base), 'snapshot');
  });
});
