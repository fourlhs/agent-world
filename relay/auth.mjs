// Page login: one shared team password, a signed session cookie, and a small
// per-IP brake on wrong guesses. Off when no password is set (local / tailnet use).
import crypto from 'node:crypto';

const COOKIE = 'aw_session';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_FAILS = 8;            // wrong passwords per IP per window
const FAIL_WINDOW_MS = 15 * 60 * 1000;

export function createAuth({ password = '', trustProxy = false, now = () => Date.now() } = {}) {
  const enabled = Boolean(password);
  // Key derived from the password: changing the password logs everyone out.
  const key = crypto.createHash('sha256').update(`agent-world-session\0${password}`).digest();
  const sign = (exp) => crypto.createHmac('sha256', key).update(String(exp)).digest('base64url');
  const fails = new Map(); // ip -> { n, until }

  const ipOf = (req) => {
    if (trustProxy) {
      const fwd = String(req.headers['fly-client-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return req.socket?.remoteAddress || '?';
  };
  const isHttps = (req) => Boolean(req.socket?.encrypted) || (trustProxy && req.headers['x-forwarded-proto'] === 'https');

  const cookieValue = (req) => {
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
    }
    return '';
  };

  const eq = (a, b) => {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };

  /** True when the request may see the page and its data. */
  function ok(req) {
    if (!enabled) return true;
    const [exp, sig] = cookieValue(req).split('.');
    if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now()) return false;
    return eq(sig, sign(exp));
  }

  /** Browsers send Origin on websocket upgrades; refuse other sites (cross-site WS hijack). */
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }

  /** Check a submitted password. Returns { cookie } on success or { error, retryAfter? }. */
  function login(req, given) {
    const ip = ipOf(req);
    const f = fails.get(ip);
    if (f && f.until > now() && f.n >= MAX_FAILS) return { error: 'slow down', retryAfter: Math.ceil((f.until - now()) / 1000) };
    // Hash both sides so the comparison is constant-time whatever the lengths.
    const good = eq(crypto.createHash('sha256').update(String(given)).digest('hex'), crypto.createHash('sha256').update(password).digest('hex'));
    if (!good) {
      const cur = f && f.until > now() ? f : { n: 0, until: now() + FAIL_WINDOW_MS };
      cur.n++;
      fails.set(ip, cur);
      if (fails.size > 10_000) fails.clear(); // memory cap, never a bypass that matters at 8 tries
      return { error: 'wrong password' };
    }
    fails.delete(ip);
    const exp = now() + SESSION_MS;
    return { cookie: cookie(`${exp}.${sign(exp)}`, SESSION_MS / 1000, isHttps(req)) };
  }

  const cookie = (value, maxAge, secure) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  return { enabled, ok, sameOrigin, login, logoutCookie: (req) => cookie('', 0, isHttps(req)) };
}

export const LOGIN_PAGE = (failed, wait) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Agent World · login</title>
<style>
  html,body{height:100%;margin:0}
  body{display:grid;place-items:center;background:#1b2a3a;font:14px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#f4e9d0}
  form{background:#2a3d52;border:3px solid #0f1822;box-shadow:6px 6px 0 #0f1822;padding:28px 30px;width:min(320px,86vw)}
  h1{margin:0 0 4px;font-size:20px;letter-spacing:2px;color:#ffd25e}
  p{margin:0 0 18px;color:#a9bccf;font-size:12px}
  input{box-sizing:border-box;width:100%;padding:10px;border:3px solid #0f1822;background:#f4e9d0;color:#1b2a3a;font:inherit}
  button{margin-top:12px;width:100%;padding:10px;border:3px solid #0f1822;background:#ffd25e;color:#1b2a3a;font:inherit;font-weight:bold;cursor:pointer}
  button:hover{background:#ffe08a}
  .err{color:#ff8a7a;margin:10px 0 0;font-size:12px}
</style></head>
<body><form method="post" action="/login">
  <h1>AGENT WORLD</h1>
  <p>team password pls 🔒 no cap</p>
  <input type="password" name="password" autocomplete="current-password" autofocus required aria-label="Password">
  <button type="submit">let me in</button>
  ${failed ? `<div class="err">${wait ? `too many tries, chill for ${Math.ceil(wait / 60)} min 💀` : 'nope, wrong password 💀'}</div>` : ''}
</form></body></html>`;
