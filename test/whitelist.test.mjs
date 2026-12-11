// PRIVACY TEST: proves no prompt / tool input / tool output / file content /
// diff / full path ever leaves the hook, both at the function level and
// end-to-end (real child process -> real HTTP POST captured by a test server).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEvent, FIELDS, TOKEN_FIELDS, transcriptTokens } from '../hooks/report.mjs';
import { SECRETS, makeRepo, claudeFixtures, codexFixtures, TRANSCRIPT_TOTALS } from './fixtures.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'report.mjs');
const { cwd, base } = makeRepo();

function assertClean(ev, raw) {
  const json = JSON.stringify(ev);
  for (const s of SECRETS) assert.ok(!json.includes(s), `leaked ${s} from ${raw.hook_event_name}: ${json}`);
  // nothing from the temp path above the repo either
  assert.ok(!json.includes(base.split(/[\\/]/).pop()), `leaked temp dir name: ${json}`);
  for (const k of Object.keys(ev)) assert.ok(FIELDS.includes(k), `unexpected key ${k}`);
  for (const k of ['repo', 'file_basename', 'tool', 'user', 'machine']) {
    if (ev[k] !== undefined) assert.ok(!/[\\/]/.test(ev[k]), `${k} contains a path separator: ${ev[k]}`);
  }
  assert.ok(!/[\\]/.test(ev.session_id));
  assertTokensAreJustNumbers(ev);
}

/** tokens, if present, is exactly four non-negative integers: nothing else can ride along. */
function assertTokensAreJustNumbers(ev) {
  if (ev.tokens === undefined) return;
  assert.deepEqual(Object.keys(ev.tokens).sort(), [...TOKEN_FIELDS].sort());
  for (const v of Object.values(ev.tokens)) assert.ok(Number.isSafeInteger(v) && v >= 0, `token count not an int: ${v}`);
}

test('token counts: read locally from the transcript, only four integers come out', () => {
  const raw = claudeFixtures(cwd).find((r) => r.hook_event_name === 'Stop');
  const ev = buildEvent(raw, { agent: 'claude', user: 'alice', machine: 'box' });
  assert.deepEqual(ev.tokens, TRANSCRIPT_TOTALS); // msg_1 split over two lines counts once
  assertClean(ev, raw);
  // tool events never read the transcript
  const pre = claudeFixtures(cwd).find((r) => r.hook_event_name === 'PreToolUse');
  assert.equal(buildEvent(pre, { agent: 'claude' }).tokens, undefined);
  // missing / weird paths are harmless
  for (const f of [undefined, null, 42, '/nope/x.jsonl', cwd, path.join(cwd, 'x.txt')]) assert.equal(transcriptTokens(f), undefined);
});

for (const [agent, fixtures] of [['claude', claudeFixtures(cwd)], ['codex', codexFixtures(cwd)]]) {
  test(`buildEvent whitelist: ${agent}`, () => {
    let emitted = 0;
    for (const raw of fixtures) {
      const ev = buildEvent(raw, { agent, user: 'alice', machine: 'box' });
      if (!ev) continue;
      emitted++;
      assertClean(ev, raw);
      if (ev.repo !== undefined) assert.equal(ev.repo, 'acme-app');
      if (ev.file_basename !== undefined) assert.ok(['bill-of-lading.pdf', 'invoice.ts'].includes(ev.file_basename), ev.file_basename);
    }
    assert.ok(emitted >= 10, `expected most fixtures to emit, got ${emitted}`);
  });
}

test('buildEvent also refuses secrets smuggled into id/tool fields', () => {
  const ev = buildEvent({
    hook_event_name: 'PreToolUse', session_id: '../../etc/passwd SECRET_X', tool_name: 'Bash; cat /secret/file',
    tool_input: { file_path: '/very/secret/path/report.pdf' }, cwd: '/nonexistent',
  }, { agent: 'claude', user: 'a/b\\c', machine: 'm' });
  assert.ok(!JSON.stringify(ev).includes('/'), JSON.stringify(ev));
  assert.equal(ev.file_basename, 'report.pdf');
  assert.equal(ev.tool, 'other');
});

test('buildEvent ignores unknown or malformed input', () => {
  assert.equal(buildEvent(null, {}), undefined);
  assert.equal(buildEvent('str', {}), undefined);
  assert.equal(buildEvent({ hook_event_name: 'PreToolUse' }, {}), undefined); // no session id
  assert.equal(buildEvent({ hook_event_name: 'Bogus', session_id: 's' }, {}), undefined);
});

// ---- end to end: spawn the real script, capture the real HTTP body ----

function captureServer() {
  const bodies = [];
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => { bodies.push({ headers: req.headers, body: b }); res.writeHead(204).end(); });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, bodies, port: server.address().port })));
}

function runHook(agent, stdin, env) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [HOOK, agent], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', (c) => (out += c));
    p.on('close', (code) => resolve({ code, out }));
    p.stdin.end(stdin);
  });
}

test('end-to-end: real hook process sends only whitelisted fields over HTTP', async () => {
  const { server, bodies, port } = await captureServer();
  const env = { AGENT_OFFICE_URL: `http://127.0.0.1:${port}`, AGENT_OFFICE_USER: 'alice', AGENT_OFFICE_MACHINE: 'box', AGENT_OFFICE_TOKEN: 'tok' };
  try {
    let expected = 0;
    for (const [agent, fixtures] of [['claude', claudeFixtures(cwd)], ['codex', codexFixtures(cwd)]]) {
      for (const raw of fixtures) {
        if (buildEvent(raw, { agent })) expected++;
        const { code, out } = await runHook(agent, JSON.stringify(raw), env);
        assert.equal(code, 0);
        assert.equal(out, '', 'hook must print nothing (stdout could be fed back to the agent)');
      }
    }
    assert.equal(bodies.length, expected);
    for (const { headers, body } of bodies) {
      for (const s of SECRETS) assert.ok(!body.includes(s), `leaked ${s} over the wire: ${body}`);
      assert.equal(headers.authorization, 'Bearer tok');
      const ev = JSON.parse(body);
      for (const k of Object.keys(ev)) assert.ok(FIELDS.includes(k), `unexpected key on the wire: ${k}`);
      assertTokensAreJustNumbers(ev);
    }
    assert.ok(bodies.some(({ body }) => JSON.stringify(JSON.parse(body).tokens) === JSON.stringify(TRANSCRIPT_TOTALS)),
      'expected the Stop event to carry token counts');
  } finally {
    server.close();
  }
});

test('hook exits 0 fast when the relay is down or stdin is garbage', async () => {
  const env = { AGENT_OFFICE_URL: 'http://127.0.0.1:1' };
  const t0 = Date.now();
  const raw = claudeFixtures(cwd)[1];
  assert.equal((await runHook('claude', JSON.stringify(raw), env)).code, 0);
  assert.equal((await runHook('claude', 'not json{{', env)).code, 0);
  assert.equal((await runHook('claude', '', env)).code, 0);
  assert.ok(Date.now() - t0 < 4000, 'should not hang');
});

test('hook exits 0 within its deadline when the relay never answers', async () => {
  const hang = http.createServer(() => { /* never respond */ });
  await new Promise((r) => hang.listen(0, '127.0.0.1', r));
  try {
    const t0 = Date.now();
    const r = await runHook('claude', JSON.stringify(claudeFixtures(cwd)[1]), { AGENT_OFFICE_URL: `http://127.0.0.1:${hang.address().port}` });
    assert.equal(r.code, 0);
    assert.ok(Date.now() - t0 < 2500, `took ${Date.now() - t0}ms`);
  } finally {
    hang.closeAllConnections?.();
    hang.close();
  }
});
