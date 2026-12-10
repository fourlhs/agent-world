// Config merging: idempotent, preserves the user's own hooks, cleanly reversible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOurHooks, removeOurHooks, claudeHandler, CLAUDE_EVENTS } from '../hooks/config-merge.mjs';

const HOOK = 'C:\\Users\\me\\agent-office\\hooks\\report.mjs';

const userSettings = () => ({
  model: 'opus',
  permissions: { allow: ['Bash(ls)'] },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-linter.sh' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
  },
});

test('install adds one handler per event and keeps user hooks', () => {
  const cfg = addOurHooks(userSettings(), CLAUDE_EVENTS, claudeHandler(HOOK));
  for (const ev of CLAUDE_EVENTS) {
    const ours = cfg.hooks[ev].flatMap((g) => g.hooks).filter((h) => h.command.includes('report.mjs'));
    assert.equal(ours.length, 1, ev);
    assert.equal(ours[0].command, 'node "C:/Users/me/agent-office/hooks/report.mjs" claude');
  }
  assert.equal(cfg.hooks.PreToolUse[0].hooks[0].command, 'my-linter.sh');
  assert.equal(cfg.hooks.Stop[0].hooks[0].command, 'say done');
  assert.equal(cfg.model, 'opus');
  assert.equal(cfg.hooks.PreToolUse.find((g) => g.hooks[0].command.includes('report')).hooks[0].async, true);
  assert.equal(cfg.hooks.SessionEnd[0].hooks[0].async, undefined);
});

test('install is idempotent', () => {
  const once = addOurHooks(userSettings(), CLAUDE_EVENTS, claudeHandler(HOOK));
  const twice = addOurHooks(structuredClone(once), CLAUDE_EVENTS, claudeHandler(HOOK));
  assert.deepEqual(twice, once);
});

test('re-install from a moved folder replaces the old entry', () => {
  const a = addOurHooks(userSettings(), CLAUDE_EVENTS, claudeHandler('/old/place/hooks/report.mjs'));
  const b = addOurHooks(a, CLAUDE_EVENTS, claudeHandler('/new/place/hooks/report.mjs'));
  const all = JSON.stringify(b);
  assert.ok(!all.includes('/old/place'));
  assert.equal(b.hooks.SessionStart.length, 1);
});

test('uninstall restores the original exactly', () => {
  const orig = userSettings();
  const cfg = addOurHooks(userSettings(), CLAUDE_EVENTS, claudeHandler(HOOK));
  assert.deepEqual(removeOurHooks(cfg), orig);
});

test('uninstall on a config that only had our hooks removes the hooks key', () => {
  const cfg = addOurHooks({ theme: 'dark' }, CLAUDE_EVENTS, claudeHandler(HOOK));
  assert.deepEqual(removeOurHooks(cfg), { theme: 'dark' });
});

test('mixed group: only our handler is removed from a shared group', () => {
  const cfg = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say hi' }, { type: 'command', command: 'node "/x/hooks/report.mjs" claude' }] }] } };
  assert.deepEqual(removeOurHooks(cfg), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say hi' }] }] } });
});
