// Leaderboard / token meter bookkeeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Stats, weekKey, dayKey } from '../relay/stats.mjs';
import { validateEvent } from '../relay/state.mjs';

const ev = (event, extra = {}) => ({ user: 'alice', machine: 'box', agent: 'claude', session_id: 's1', event, ...extra });
const tok = (i, o, cr, cw) => ({ in: i, out: o, cache_read: cr, cache_write: cw });

test('ISO week keys', () => {
  assert.equal(weekKey(new Date(2026, 11, 10)), '2026-W50'); // Thu 10 Dec 2026
  assert.equal(weekKey(new Date(2026, 0, 1)), '2026-W01'); // Thu 1 Jan 2026
  assert.equal(weekKey(new Date(2027, 0, 1)), '2026-W53'); // Fri 1 Jan 2027 belongs to 2026's last week
  assert.equal(dayKey(new Date(2026, 11, 10)), '2026-12-10');
});

test('cumulative token totals are counted once (deltas), into day/week/month', () => {
  let t = new Date(2026, 11, 10, 14).getTime();
  const s = new Stats({ now: () => t });
  assert.equal(s.record(ev('Stop', { tokens: tok(10, 100, 1000, 50) })), 1160);
  assert.equal(s.record(ev('Stop', { tokens: tok(10, 100, 1000, 50) })), 0); // repeated report: nothing new
  assert.equal(s.record(ev('Stop', { tokens: tok(12, 150, 1500, 50) })), 552);
  s.record(ev('Stop', { session_id: 's1/agent-1', tokens: tok(1, 2, 3, 4) })); // subagent: its own transcript
  let sum = s.summary();
  for (const p of ['day', 'week', 'month']) assert.equal(sum[p].burnt, 1722);
  assert.deepEqual(sum.day.users[0].tokens, tok(13, 152, 1503, 54));

  // next day: day bucket resets, week and month keep counting
  t = new Date(2026, 11, 11, 9).getTime();
  s.record(ev('Stop', { tokens: tok(12, 250, 1500, 50) }));
  sum = s.summary();
  assert.equal(sum.day.burnt, 100);
  assert.equal(sum.week.burnt, 1822);
  assert.equal(sum.history.length, 7);
  assert.deepEqual(sum.history.slice(-2).map((h) => h.burnt), [1722, 100]);
});

test('activity counters and time left waiting for a human', () => {
  let t = 1_000_000;
  const s = new Stats({ now: () => t });
  s.record(ev('SessionStart'));
  s.record(ev('UserPromptSubmit'));
  s.record(ev('PreToolUse', { tool: 'Edit' }));
  s.record(ev('PreToolUse', { tool: 'Bash' }));
  s.record(ev('PreToolUse', { tool: 'Read' }));
  s.record(ev('SubagentStart', { session_id: 's1/a' }));
  s.record(ev('PermissionRequest', { tool: 'Bash' }));
  t += 90_000;
  s.record(ev('PermissionRequest', { tool: 'Bash' })); // duplicate notification: still one wait
  t += 30_000;
  s.record(ev('PreToolUse', { tool: 'Bash' }));
  const u = s.summary().day.users[0];
  assert.equal(u.name, 'alice');
  assert.deepEqual(
    [u.sessions, u.prompts, u.tools, u.edits, u.commands, u.reads, u.subagents, u.waits, u.waitMs, u.maxWaitMs],
    [1, 1, 4, 1, 2, 1, 1, 1, 120_000, 120_000],
  );
});

test('persists to disk and survives a restart without double counting', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ao-stats-')), 'stats.json');
  const t = Date.now();
  const a = new Stats({ file, now: () => t });
  a.record(ev('Stop', { tokens: tok(1, 1, 1, 1) }));
  a.save();
  const b = new Stats({ file, now: () => t });
  assert.equal(b.summary().day.burnt, 4);
  assert.equal(b.record(ev('Stop', { tokens: tok(1, 1, 1, 1) })), 0); // same totals after restart
  assert.equal(b.record(ev('Stop', { tokens: tok(2, 1, 1, 1) })), 1);
  // only counts on disk: no repo, tool or file names
  const disk = fs.readFileSync(file, 'utf8');
  assert.ok(!disk.includes('Bash') && !disk.includes('repo'));
});

test('relay validation: tokens must be four small non-negative integers', () => {
  const base = ev('Stop');
  assert.deepEqual(validateEvent({ ...base, tokens: { ...tok(1, 2, 3, 4), sneaky: 'SECRET' } }).event.tokens, tok(1, 2, 3, 4));
  for (const bad of [{ in: -1 }, { out: 1.5 }, { in: 'SECRET' }, { cache_read: 1e15 }, [1, 2], 'x']) {
    assert.ok(validateEvent({ ...base, tokens: bad }).error, JSON.stringify(bad));
  }
});
