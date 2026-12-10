// Shared helpers for install.mjs / uninstall.mjs (tested in test/install.test.mjs).
import fs from 'node:fs';

/** Copy file to file.agent-office-backup-<timestamp>. Returns the backup path or null. */
export function backup(file) {
  if (!fs.existsSync(file)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = file + '.agent-office-backup-' + stamp;
  fs.copyFileSync(file, dest);
  return dest;
}

export const MARKER_RE = /hooks[\\/]report\.mjs/;

export const CLAUDE_EVENTS = [
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'Notification', 'SubagentStart', 'SubagentStop', 'Stop',
];

/** The command string. Forward slashes + quotes work in Git Bash, sh and PowerShell. */
export function hookCommand(hookPath, agent) {
  return `node "${hookPath.replace(/\\/g, '/')}" ${agent}`;
}

const isOurs = (h) => h && typeof h.command === 'string' && MARKER_RE.test(h.command);

/** Remove every agent-office handler from a `{ hooks: { Event: [groups] } }` config. Mutates + returns cfg. */
export function removeOurHooks(cfg) {
  if (!cfg || typeof cfg.hooks !== 'object' || cfg.hooks === null) return cfg;
  for (const [event, groups] of Object.entries(cfg.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = [];
    for (const g of groups) {
      if (!g || !Array.isArray(g.hooks)) { kept.push(g); continue; }
      const hooks = g.hooks.filter((h) => !isOurs(h));
      if (hooks.length) kept.push({ ...g, hooks });
    }
    if (kept.length) cfg.hooks[event] = kept;
    else delete cfg.hooks[event];
  }
  if (!Object.keys(cfg.hooks).length) delete cfg.hooks;
  return cfg;
}

/** Idempotently add our handlers. `handlerFor(event)` returns the handler object. */
export function addOurHooks(cfg, events, handlerFor) {
  removeOurHooks(cfg);
  cfg.hooks ??= {};
  for (const ev of events) {
    cfg.hooks[ev] ??= [];
    cfg.hooks[ev].push({ hooks: [handlerFor(ev)] });
  }
  return cfg;
}

export function claudeHandler(hookPath) {
  const command = hookCommand(hookPath, 'claude');
  return (event) =>
    event === 'SessionEnd'
      // SessionEnd: run synchronously (an async hook may be dropped as the process exits).
      ? { type: 'command', command, timeout: 2 }
      // Everything else: async so the agent never waits on us.
      : { type: 'command', command, async: true, timeout: 5 };
}
