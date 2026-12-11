#!/usr/bin/env node
// Registers hooks/report.mjs with Claude Code (~/.claude/settings.json).
// Idempotent; backs up the original file first.
//   node install.mjs [--user NAME] [--url http://host:4545] [--token SECRET] [--hide-files | --show-files] [--share-work | --no-share-work]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addOurHooks, backup, claudeHandler, CLAUDE_EVENTS } from './hooks/config-merge.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'hooks', 'report.mjs');
const HOME = os.homedir();

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function readJson(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8');
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch (e) {
    console.error(`✗ ${file} is not valid JSON (${e.message}). Not touching it.`);
    process.exit(1);
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

// 1. ~/.agent-office.json (create or update only the fields given)
const cfgFile = path.join(HOME, '.agent-office.json');
const cfg = fs.existsSync(cfgFile) ? readJson(cfgFile) : {};
const before = JSON.stringify(cfg);
if (arg('user')) cfg.user = arg('user');
if (arg('url')) cfg.url = arg('url');
if (arg('token')) cfg.token = arg('token');
if (process.argv.includes('--hide-files')) cfg.hideFiles = true;
if (process.argv.includes('--show-files')) delete cfg.hideFiles;
if (process.argv.includes('--share-work')) cfg.shareWork = true;
if (process.argv.includes('--no-share-work')) delete cfg.shareWork;
cfg.user ??= os.userInfo().username;
cfg.url ??= 'http://localhost:4545';
if (JSON.stringify(cfg) !== before) writeJson(cfgFile, cfg);
console.log(`✓ ${cfgFile}  (user=${cfg.user}, url=${cfg.url}, token=${cfg.token ? 'set' : 'none'}, file names=${cfg.hideFiles ? 'hidden' : 'shown'}, branch+PR=${cfg.shareWork ? 'shared' : 'off'})`);

// 2. Claude Code
const claudeFile = path.join(HOME, '.claude', 'settings.json');
const claude = readJson(claudeFile);
const b = backup(claudeFile);
addOurHooks(claude, CLAUDE_EVENTS, claudeHandler(HOOK));
writeJson(claudeFile, claude);
console.log(`✓ Claude Code hooks → ${claudeFile}${b ? `  (backup: ${path.basename(b)})` : ''}`);

console.log('\nDone. New Claude Code sessions will report to the relay.');
console.log('An already-running session may need /hooks (review) or a restart to pick them up.');
