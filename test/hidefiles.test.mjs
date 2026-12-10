// "Hide file names" switch: on the hook (names never leave the laptop) and on
// the relay (enforced for the whole team, whatever each hook sends).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildEvent, loadConfig } from '../hooks/report.mjs';
import { createServer } from '../server.mjs';

const pre = {
  hook_event_name: 'PreToolUse', session_id: 's1', cwd: '/work/acme-app',
  tool_name: 'Read', tool_input: { file_path: '/work/acme-app/docs/CLIENT_bill_of_lading.pdf' },
};

test('hook: hideFiles drops the file basename and nothing else', () => {
  const shown = buildEvent(pre, { agent: 'claude', user: 'alice', machine: 'box' });
  assert.equal(shown.file_basename, 'CLIENT_bill_of_lading.pdf');
  const hidden = buildEvent(pre, { agent: 'claude', user: 'alice', machine: 'box', hideFiles: true });
  assert.equal(hidden.file_basename, undefined);
  assert.ok(!JSON.stringify(hidden).includes('CLIENT'));
  assert.equal(hidden.tool, 'Read');
});

test('hook config: hideFiles from ~/.agent-office.json or AGENT_OFFICE_HIDE_FILES', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-home-'));
  assert.equal(loadConfig({}, home).hideFiles, false);
  assert.equal(loadConfig({ AGENT_OFFICE_HIDE_FILES: '1' }, home).hideFiles, true);
  fs.writeFileSync(path.join(home, '.agent-office.json'), JSON.stringify({ hideFiles: true }));
  assert.equal(loadConfig({}, home).hideFiles, true);
});

test('relay: hideFiles strips file names from every event before state, stats and broadcast', async () => {
  const { server } = createServer({ hideFiles: true, log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ev = { user: 'alice', machine: 'box', agent: 'claude', session_id: 's1', event: 'PreToolUse', tool: 'Read', file_basename: 'CLIENT_manifest.pdf' };
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body: JSON.stringify(ev) })).status, 204);
    const state = await (await fetch(`${base}/state`)).json();
    assert.equal(state.users[0].sessions[0].state, 'reading');
    assert.ok(!JSON.stringify(state).includes('CLIENT'));
  } finally { server.closeAllConnections?.(); server.close(); }
});
