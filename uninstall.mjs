#!/usr/bin/env node
// Removes every agent-office hook from Claude Code's settings.json.
// Leaves all other hooks/settings untouched. Backs up first.
//   node uninstall.mjs [--purge]   (--purge also deletes ~/.agent-office.json)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backup, removeOurHooks } from './hooks/config-merge.mjs';

const HOME = os.homedir();

for (const file of [path.join(HOME, '.claude', 'settings.json')]) {
  if (!fs.existsSync(file)) { console.log(`- ${file} not found, skipping`); continue; }
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    console.error(`✗ ${file} is not valid JSON (${e.message}), skipping`); continue;
  }
  const before = JSON.stringify(cfg);
  removeOurHooks(cfg);
  if (JSON.stringify(cfg) === before) { console.log(`- ${file}: no agent-office hooks`); continue; }
  const b = backup(file);
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
  console.log(`✓ removed agent-office hooks from ${file}  (backup: ${path.basename(b)})`);
}

if (process.argv.includes('--purge')) {
  const f = path.join(HOME, '.agent-office.json');
  if (fs.existsSync(f)) { fs.unlinkSync(f); console.log(`✓ deleted ${f}`); }
}
