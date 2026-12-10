// Codex hook payloads -> our schema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvent, mapEvent } from '../hooks/report.mjs';
import { makeRepo, codexFixtures } from './fixtures.mjs';

const { cwd } = makeRepo();
const opts = { agent: 'codex', user: 'bob', machine: 'mbp', now: 1000 };
const byName = (n) => codexFixtures(cwd).find((f) => f.hook_event_name === n);

test('event name mapping', () => {
  assert.equal(mapEvent({ hook_event_name: 'SessionStart' }), 'SessionStart');
  assert.equal(mapEvent({ hook_event_name: 'PermissionRequest' }), 'PermissionRequest');
  assert.equal(mapEvent({ hook_event_name: 'Interrupt' }), 'Stop');
  // events with no office meaning are skipped
  for (const n of ['PreCompact', 'PostCompact', 'PreModelRequest', 'PostModelRequest']) {
    assert.equal(mapEvent({ hook_event_name: n }), undefined, n);
  }
});

test('SessionStart', () => {
  assert.deepEqual(buildEvent(byName('SessionStart'), opts), {
    user: 'bob', machine: 'mbp', agent: 'codex', session_id: 'thr_123', event: 'SessionStart', repo: 'acme-app', ts: 1000,
  });
});

test('Bash PreToolUse carries tool but not the command', () => {
  const ev = buildEvent(byName('PreToolUse'), opts);
  assert.equal(ev.event, 'PreToolUse');
  assert.equal(ev.tool, 'Bash');
  assert.equal(ev.file_basename, undefined);
});

test('apply_patch -> only the basename of the first patched file', () => {
  const raw = codexFixtures(cwd).find((f) => f.tool_name === 'apply_patch');
  const ev = buildEvent(raw, opts);
  assert.equal(ev.tool, 'apply_patch');
  assert.equal(ev.file_basename, 'invoice.ts');
});

test('PermissionRequest -> waiting signal with tool', () => {
  const ev = buildEvent(byName('PermissionRequest'), opts);
  assert.equal(ev.event, 'PermissionRequest');
  assert.equal(ev.tool, 'Bash');
});

test('Codex subagents (parent session id + agent_id) become child sessions', () => {
  const start = buildEvent(byName('SubagentStart'), opts);
  assert.equal(start.session_id, 'thr_123/sub-9');
  assert.equal(start.parent_session_id, 'thr_123');
  const stop = buildEvent(byName('SubagentStop'), opts);
  assert.equal(stop.session_id, 'thr_123/sub-9');
  assert.equal(stop.event, 'SubagentStop');
});

test('Interrupt -> Stop, SessionEnd passes through', () => {
  assert.equal(buildEvent(byName('Interrupt'), opts).event, 'Stop');
  assert.equal(buildEvent(byName('SessionEnd'), opts).event, 'SessionEnd');
});
