// Devin sessions: polled from the Devin API, only status fields become events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';
import { DevinPoller, devinActivity, parseUserMap } from '../relay/devin.mjs';

const NOW = 1_800_000_000_000;

/** A Devin session as the v3 API returns it, with secrets in every field we must NOT read. */
const session = (id, status, status_detail, extra = {}) => ({
  session_id: id, status, status_detail, user_id: 'user_abc', org_id: 'org_1',
  url: 'https://app.devin.ai/sessions/SECRET_URL',
  title: 'SECRET_TITLE migrate the client manifests',
  tags: ['SECRET_TAG'], structured_output: { SECRET_OUT: 'SECRET_OUT' },
  pull_requests: [{ pr_url: 'https://github.com/SECRET_ORG/SECRET_REPO/pull/1', pr_state: 'open' }],
  playbook_id: 'SECRET_PLAYBOOK', category: 'SECRET_CAT', acus_consumed: 3.5,
  created_at: NOW / 1000 - 60, updated_at: NOW / 1000 - 10, is_archived: false,
  ...extra,
});

function setup(pages, opts = {}) {
  const { server, state, ingest, touch } = createServer({ log: () => {} });
  server.close();
  const calls = [];
  let i = 0;
  const fetch = async (url, init) => {
    calls.push({ url: String(url), auth: init.headers.authorization });
    const page = pages[Math.min(i++, pages.length - 1)];
    if (typeof page === 'number') return { ok: false, status: page, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ items: page, has_next_page: false }) };
  };
  const poller = new DevinPoller({ apiKey: 'cog_test', orgId: 'org_1', ingest, touch, fetch, now: () => NOW, log: () => {}, ...opts });
  const sessions = () => state.snapshot().users.flatMap((u) => u.sessions.map((s) => ({ user: u.name, ...s })));
  return { poller, state, calls, sessions };
}

test('status mapping', () => {
  assert.equal(devinActivity({ status: 'running', status_detail: 'working' }), 'working');
  assert.equal(devinActivity({ status: 'running', status_detail: 'waiting_for_user' }), 'waiting');
  assert.equal(devinActivity({ status: 'running', status_detail: 'waiting_for_approval' }), 'waiting');
  assert.equal(devinActivity({ status: 'running', status_detail: 'finished' }), 'idle');
  assert.equal(devinActivity({ status: 'suspended', status_detail: 'inactivity' }), 'idle');
  assert.equal(devinActivity({ status: 'new' }), 'working');
  assert.equal(devinActivity({ status: 'exit' }), 'gone');
  assert.equal(devinActivity({ status: 'running', status_detail: 'working', is_archived: true }), 'gone');
});

test('privacy: only the status reaches the island, never titles, tags, PRs, URLs or outputs', async () => {
  const { poller, state, calls } = setup([[session('devin-1', 'running', 'waiting_for_user')]]);
  await poller.poll();
  const wire = JSON.stringify(state.snapshot());
  assert.ok(!wire.includes('SECRET'), wire);
  assert.match(calls[0].url, /^https:\/\/api\.devin\.ai\/v3\/organizations\/org_1\/sessions\?/);
  assert.equal(calls[0].auth, 'Bearer cog_test');
});

test('sessions show up, change state, and leave', async () => {
  const { poller, sessions } = setup([
    [session('devin-1', 'running', 'working')],
    [session('devin-1', 'running', 'waiting_for_user')],
    [session('devin-1', 'running', 'finished')],
    [session('devin-1', 'exit', null)],
  ]);
  await poller.poll();
  assert.deepEqual(sessions().map((s) => [s.user, s.agent, s.id, s.state]), [['devin-_abc', 'devin', 'devin-1', 'working']]);
  await poller.poll();
  assert.equal(sessions()[0].state, 'waiting');
  await poller.poll();
  assert.equal(sessions()[0].state, 'idle');
  await poller.poll();
  assert.equal(sessions().length, 0);
});

test('mapped users get their own desk; old finished sessions are skipped', async () => {
  const { poller, sessions } = setup([[
    session('devin-2', 'running', 'working', { user_id: 'user_alice' }),
    session('devin-3', 'suspended', 'inactivity', { updated_at: NOW / 1000 - 86400 }),
    session('devin-4', 'exit', null),
  ]], { users: parseUserMap('user_alice=alice, x=y') });
  await poller.poll();
  assert.deepEqual(sessions().map((s) => [s.user, s.id]), [['alice', 'devin-2']]);
});

test('unchanged polls do not recount; API errors never throw; filter falls back', async () => {
  const { poller, calls, sessions } = setup([422, [session('devin-5', 'running', 'working')], [session('devin-5', 'running', 'working')], 500, 429]);
  poller.useFilter = true; // opt-in
  await poller.poll(); // 422 with filter -> retried without it
  assert.match(calls[0].url, /updated_after=/);
  assert.doesNotMatch(calls[1].url, /updated_after=/);
  await poller.poll();
  assert.equal(sessions().length, 1);
  await poller.poll(); // 500
  await poller.poll(); // 429
  assert.equal(poller.failures, 2);
  assert.equal(sessions().length, 1);
});

test('each Devin account gets its own desk, and new ids are logged once for mapping', async () => {
  const logs = [];
  const { poller, sessions } = setup([[
    session('devin-6', 'running', 'working', { user_id: 'user_11112222' }),
    session('devin-7', 'running', 'working', { user_id: 'user_33334444' }),
    session('devin-8', 'running', 'working', { user_id: 'user_33334444' }),
    session('devin-9', 'running', 'working', { user_id: 'user_mapped' }),
    session('devin-10', 'running', 'working', { user_id: null }),
  ]], { users: parseUserMap('user_mapped=carol'), log: (m) => logs.push(m) });
  await poller.poll();
  const desks = {};
  for (const s of sessions()) (desks[s.user] ??= []).push(s.id);
  assert.deepEqual(desks, { 'devin-2222': ['devin-6'], 'devin-4444': ['devin-7', 'devin-8'], carol: ['devin-9'], devin: ['devin-10'] });
  const newUsers = logs.filter((l) => l.includes('new Devin user'));
  assert.equal(newUsers.length, 2);
  assert.match(newUsers[0], /DEVIN_USERS=user_11112222=<name>/);
});

test('DEVIN_DEFAULT_USER puts every unmapped session at one desk', async () => {
  const { poller, sessions } = setup([[session('devin-11', 'running', 'working', { user_id: 'user_x' })]], { defaultUser: 'devin' });
  await poller.poll();
  assert.equal(sessions()[0].user, 'devin');
});

test('follows pages and logs one privacy-safe description of the answer', async () => {
  const logs = [];
  const { server, ingest, touch, state } = createServer({ log: () => {} });
  server.close();
  const pages = {
    '': { items: [session('devin-old', 'exit', null, { updated_at: 1 })], has_next_page: true, end_cursor: 'c1' },
    c1: { items: [session('devin-new', 'running', 'working', { user_id: 'user_zzzz9999' })], has_next_page: false, end_cursor: null },
  };
  const fetch = async (url) => ({ ok: true, status: 200, json: async () => pages[new URL(url).searchParams.get('after') ?? ''] });
  const poller = new DevinPoller({ apiKey: 'k', orgId: 'o', ingest, touch, fetch, now: () => NOW, log: (m) => logs.push(m) });
  await poller.poll();
  assert.deepEqual(state.snapshot().users.map((u) => u.name), ['devin-9999']);
  const desc = logs.find((l) => l.startsWith('devin: API ok'));
  assert.match(desc, /2 sessions over 2 page/);
  assert.ok(!desc.includes('SECRET'), desc);
  await poller.poll();
  assert.equal(logs.filter((l) => l.startsWith('devin: API ok')).length, 1);
});

test('whoami logs only the token owner id, and old sessions do not announce users', async () => {
  const logs = [];
  const { server, ingest, touch } = createServer({ log: () => {} });
  server.close();
  const fetch = async (url) => new URL(url).pathname === '/v3/self'
    ? { ok: true, status: 200, json: async () => ({ user_id: 'user-aaaa1234', email: 'SECRET@x.com', name: 'SECRET NAME' }) }
    : { ok: true, status: 200, json: async () => ({ items: [session('devin-z', 'suspended', 'inactivity', { user_id: 'user-old0000', updated_at: 1 })] }) };
  const poller = new DevinPoller({ apiKey: 'k', orgId: 'o', ingest, touch, fetch, now: () => NOW, log: (m) => logs.push(m) });
  await poller.whoami();
  await poller.poll();
  assert.ok(logs.some((l) => l.includes('belongs to Devin user user-aaaa1234 -> desk "devin-1234"')));
  assert.ok(!logs.join('
').includes('SECRET'));
  assert.ok(!logs.some((l) => l.includes('user-old0000')));
});
