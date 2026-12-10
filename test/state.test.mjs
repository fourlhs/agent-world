// Relay state transitions + payload validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfficeState, validateEvent, toolActivity } from '../relay/state.mjs';
import { EVENTS as HOOK_EVENTS, AGENTS as HOOK_AGENTS } from '../hooks/report.mjs';
import { EVENTS, AGENTS } from '../relay/state.mjs';

function setup() {
  let t = 0;
  const s = new OfficeState({ now: () => t, expireMs: 1000 });
  const ev = (event, extra = {}) => s.apply({ user: 'alice', machine: 'laptop', agent: 'claude', session_id: 'S1', event, ...extra });
  return { s, ev, tick: (ms) => (t += ms), get: (id = 'S1') => s.sessions.get(`alice|${id}`) };
}

test('hook and relay agree on the schema', () => {
  assert.deepEqual([...HOOK_EVENTS].sort(), [...EVENTS].sort());
  assert.deepEqual([...HOOK_AGENTS, 'devin'].sort(), [...AGENTS].sort()); // devin comes from the relay's poller, not a hook
});

test('a session walks through the main states', () => {
  const { ev, get, tick } = setup();
  ev('SessionStart', { repo: 'app' });
  assert.equal(get().state, 'idle');
  assert.equal(get().repo, 'app');
  tick(10); ev('UserPromptSubmit');
  assert.equal(get().state, 'thinking');
  tick(10); ev('PreToolUse', { tool: 'Read', file_basename: 'a.ts' });
  assert.equal(get().state, 'reading');
  assert.equal(get().file, 'a.ts');
  ev('PostToolUse', { tool: 'Read' });
  assert.equal(get().state, 'thinking');
  ev('PreToolUse', { tool: 'Edit' }); assert.equal(get().state, 'typing');
  ev('PreToolUse', { tool: 'Bash' }); assert.equal(get().state, 'terminal');
  ev('PermissionRequest', { tool: 'Bash' }); assert.equal(get().state, 'waiting');
  ev('PostToolUse', { tool: 'Bash' }); assert.equal(get().state, 'thinking');
  ev('Stop'); assert.equal(get().state, 'idle'); assert.equal(get().tool, null);
  ev('UserPromptSubmit'); ev('Idle'); assert.equal(get().state, 'idle');
});

test('stateSince only resets on a real change (except a new tool)', () => {
  const { ev, get, tick } = setup();
  ev('UserPromptSubmit');
  const t0 = get().stateSince;
  tick(50); ev('PostToolUse');
  assert.equal(get().stateSince, t0);
  tick(50); ev('PreToolUse', { tool: 'Read' }); const t1 = get().stateSince;
  tick(50); ev('PreToolUse', { tool: 'Grep' });
  assert.ok(get().stateSince > t1);
});

test('unknown sessions are auto-created (hook installed mid-session)', () => {
  const { ev, get } = setup();
  ev('PreToolUse', { tool: 'Bash' });
  assert.equal(get().state, 'terminal');
});

test('subagents attach to their parent and vanish on SubagentStop', () => {
  const { s, ev, get } = setup();
  ev('SessionStart');
  ev('SubagentStart', { session_id: 'S1/a1', parent_session_id: 'S1' });
  ev('PreToolUse', { session_id: 'S1/a1', parent_session_id: 'S1', tool: 'Grep' });
  assert.equal(get('S1/a1').state, 'reading');
  assert.equal(get('S1/a1').parent, 'alice|S1');
  const snap = s.snapshot();
  assert.equal(snap.users[0].sessions.length, 1);
  assert.equal(snap.users[0].sessions[0].subagents.length, 1);
  const r = ev('SubagentStop', { session_id: 'S1/a1', parent_session_id: 'S1' });
  assert.deepEqual(r.removed, ['alice|S1/a1']);
  assert.equal(s.snapshot().users[0].sessions[0].subagents.length, 0);
});

test('subagent with unseen parent creates the parent too', () => {
  const { s, ev } = setup();
  ev('SubagentStart', { session_id: 'S9/a1', parent_session_id: 'S9' });
  const u = s.snapshot().users[0];
  assert.equal(u.sessions.length, 1);
  assert.equal(u.sessions[0].id, 'S9');
  assert.equal(u.sessions[0].subagents[0].id, 'S9/a1');
});

test('SessionEnd removes the session and its subagents', () => {
  const { s, ev } = setup();
  ev('SessionStart');
  ev('SubagentStart', { session_id: 'S1/a1', parent_session_id: 'S1' });
  const r = ev('SessionEnd');
  assert.deepEqual(r.removed.sort(), ['alice|S1', 'alice|S1/a1']);
  assert.equal(s.sessions.size, 0);
  assert.equal(s.snapshot().users[0].sessions.length, 0, 'user desk stays');
});

test('idle sessions expire after the timeout; subagent activity keeps parent alive', () => {
  const { s, ev, tick } = setup();
  ev('SessionStart');
  ev('SessionStart', { session_id: 'S2' });
  ev('SubagentStart', { session_id: 'S2/a', parent_session_id: 'S2' });
  tick(900);
  ev('PreToolUse', { session_id: 'S2/a', parent_session_id: 'S2', tool: 'Read' });
  tick(200);
  const removed = s.expire();
  assert.deepEqual(removed, ['alice|S1']);
  assert.ok(s.sessions.has('alice|S2'));
});

test('sessions are namespaced per user', () => {
  const { s, ev } = setup();
  ev('SessionStart');
  ev('SessionStart', { user: 'maria' });
  assert.equal(s.sessions.size, 2);
  assert.equal(s.snapshot().users.length, 2);
});

test('validateEvent drops unknown fields and rejects bad shapes', () => {
  const ok = validateEvent({
    user: 'alice', machine: 'laptop', agent: 'claude', session_id: 'abc-1/agent-2', event: 'PreToolUse',
    tool: 'Edit', repo: 'app', file_basename: 'x.ts', ts: 1, prompt: 'SECRET', tool_input: { a: 1 },
  });
  assert.ok(ok.event);
  assert.equal(ok.event.prompt, undefined);
  assert.equal(ok.event.tool_input, undefined);
  assert.deepEqual(Object.keys(ok.event).sort(), ['agent', 'event', 'file_basename', 'machine', 'repo', 'session_id', 'tool', 'ts', 'user']);

  const base = { user: 'u', machine: 'm', agent: 'claude', session_id: 's', event: 'Stop' };
  assert.ok(validateEvent(base).event);
  assert.ok(validateEvent({ ...base, agent: 'gpt' }).error);
  assert.ok(validateEvent({ ...base, event: 'Hack' }).error);
  assert.ok(validateEvent({ ...base, file_basename: '/etc/passwd' }).error);
  assert.ok(validateEvent({ ...base, repo: 'a\\b' }).error);
  assert.ok(validateEvent({ ...base, user: 'x'.repeat(65) }).error);
  assert.ok(validateEvent({ ...base, ts: 'now' }).error);
  assert.ok(validateEvent([]).error);
  assert.ok(validateEvent(null).error);
});

test('tool activity classes', () => {
  assert.equal(toolActivity('Edit'), 'typing');
  assert.equal(toolActivity('apply_patch'), 'typing');
  assert.equal(toolActivity('Grep'), 'reading');
  assert.equal(toolActivity('Bash'), 'terminal');
  assert.equal(toolActivity('mcp__linear__list_issues'), 'working');
});

test('late events after SessionEnd/SubagentStop do not resurrect ghosts', () => {
  const { s, ev } = setup();
  ev('SessionStart');
  ev('SubagentStart', { session_id: 'S1/a1', parent_session_id: 'S1' });
  ev('SubagentStop', { session_id: 'S1/a1', parent_session_id: 'S1' });
  assert.equal(ev('PostToolUse', { session_id: 'S1/a1', parent_session_id: 'S1' }).ignored, true);
  ev('SessionEnd');
  assert.equal(ev('Stop').ignored, true);
  assert.equal(ev('PreToolUse', { session_id: 'S1/a2', parent_session_id: 'S1', tool: 'Read' }).ignored, true);
  assert.equal(s.sessions.size, 0);
  ev('SessionStart'); // resumed session comes back
  assert.equal(s.sessions.size, 1);
});

test('dump/load keeps who is on the island across a restart, without tool or file names', () => {
  let t = 1000;
  const a = new OfficeState({ now: () => t });
  a.apply({ user: 'alice', machine: 'laptop', agent: 'claude', session_id: 'S1', event: 'PreToolUse', tool: 'Edit', file_basename: 'secret.ts' });
  a.apply({ user: 'bob', machine: 'box', agent: 'claude', session_id: 'S2', event: 'SessionStart' });
  const dump = JSON.parse(JSON.stringify(a.dump()));
  assert.ok(!JSON.stringify(dump).includes('secret.ts'));
  assert.ok(!JSON.stringify(dump).includes('Edit'));
  const b = new OfficeState({ now: () => t + 60_000 });
  b.load(dump);
  const snap = b.snapshot();
  assert.deepEqual(snap.users.map((u) => u.name), ['alice', 'bob']);
  assert.equal(snap.users[0].sessions[0].state, 'typing');
  assert.deepEqual(snap.users[0].machines, ['laptop']);
  const late = new OfficeState({ now: () => t + 2 * 3600_000 });
  late.load(dump);
  assert.equal(late.snapshot().users[0]?.sessions.length ?? 0, 0);
  late.load(null); late.load({ users: 'x' }); // garbage is ignored
});
