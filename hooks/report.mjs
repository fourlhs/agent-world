#!/usr/bin/env node
// agent-office hook reporter. Zero dependencies, single file.
//
// Usage (registered by install.mjs):  node report.mjs <claude|codex|sdk>
//
// Reads the hook JSON that Claude Code / Codex writes to stdin, reduces it to a
// small WHITELISTED status event, and fire-and-forget POSTs it to the relay.
//
// PRIVACY: this script never forwards prompts, tool inputs, tool outputs, file
// contents, diffs, transcript paths, cwd or any full path. The only values
// derived from the input are: session ids, the hook event name, the tool name,
// the basename of the git root, the basename of the file being touched, and
// four token COUNTS (integers) summed locally from the session transcript.
// Strings are passed through `clean()` (strict charset + length cap); the
// transcript itself and its path never leave the machine.
// See test/whitelist.test.mjs.
//
// OPT-IN (shareWork, `node install.mjs --share-work`, off by default): also the
// current git branch name and the GitHub "owner/repo" of the origin remote, so
// the island can show the Linear issue and the pull request each agent is on.
// Read from .git/HEAD and .git/config; no git process is spawned.
//
// It never blocks or fails the agent: every code path exits 0.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENTS = ['claude', 'codex', 'sdk'];
export const EVENTS = [
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'PermissionRequest', 'Idle', 'SubagentStart', 'SubagentStop', 'Stop',
];
export const FIELDS = [
  'user', 'machine', 'agent', 'session_id', 'parent_session_id', 'event',
  'tool', 'repo', 'file_basename', 'branch', 'gh_repo', 'tokens', 'ts',
];
export const TOKEN_FIELDS = ['in', 'out', 'cache_read', 'cache_write'];
const MAX_TRANSCRIPT_BYTES = 64 * 1024 * 1024;

const HARD_DEADLINE_MS = 1900; // absolute cap; stays under the 2 s SessionEnd hook timeout
const POST_TIMEOUT_MS = 1500; // a hosted relay needs DNS+TLS per call (~300 ms+); hooks are async anyway

/** Keep only a conservative charset and cap the length. Returns undefined if nothing is left. */
export function clean(v, max = 64) {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[^A-Za-z0-9._:@+\- ]/g, '').trim().slice(0, max);
  return s || undefined;
}

/** Tool names are identifiers (Bash, Edit, mcp__server__tool). Anything else becomes "other". */
export function toolName(v) {
  if (typeof v !== 'string' || !v) return undefined;
  return /^[A-Za-z0-9_.:-]{1,64}$/.test(v) ? v : 'other';
}

/** Basename only, never a path. Handles both / and \ separators. */
export function baseName(p) {
  if (typeof p !== 'string' || !p) return undefined;
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return clean(parts[parts.length - 1], 96);
}

/** Basename of the git root containing `cwd` (walks up looking for .git). No git process spawned. */
export function repoName(cwd) {
  if (typeof cwd !== 'string' || !cwd) return undefined;
  let dir = path.resolve(cwd);
  for (let i = 0; i < 64; i++) {
    try {
      if (fs.existsSync(path.join(dir, '.git'))) return baseName(dir);
    } catch { return undefined; }
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return undefined;
}

const BRANCH_RE = /^[A-Za-z0-9._\/+-]{1,160}$/;
const GH_PART_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** "owner/repo" from a github.com remote URL (https or ssh), else undefined. */
export function githubRepo(url) {
  if (typeof url !== 'string') return undefined;
  const m = url.trim().match(/^(?:https?:\/\/(?:[^@\/]+@)?|ssh:\/\/git@|git@)github\.com[:\/]([^\/\s]+)\/([^\/\s]+?)(?:\.git)?\/?$/i);
  if (!m || !GH_PART_RE.test(m[1]) || !GH_PART_RE.test(m[2])) return undefined;
  return `${m[1]}/${m[2]}`;
}

/**
 * Current branch + GitHub origin of the repo containing `cwd`, or {}. Reads .git/HEAD and
 * .git/config directly (worktrees included). Never returns a path.
 */
export function gitInfo(cwd) {
  if (typeof cwd !== 'string' || !cwd) return {};
  try {
    let dir = path.resolve(cwd);
    let gitDir;
    for (let i = 0; i < 64 && !gitDir; i++) {
      const g = path.join(dir, '.git');
      if (fs.existsSync(g)) gitDir = g;
      else { const up = path.dirname(dir); if (up === dir) return {}; dir = up; }
    }
    if (!gitDir) return {};
    if (fs.statSync(gitDir).isFile()) { // worktree / submodule: "gitdir: <path>"
      const m = fs.readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/m);
      if (!m) return {};
      gitDir = path.resolve(dir, m[1].trim());
    }
    let common = gitDir;
    try { common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()); } catch { /* normal repo */ }
    const out = {};
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    const ref = head.match(/^ref:\s*refs\/heads\/(.+)$/);
    if (ref && BRANCH_RE.test(ref[1])) out.branch = ref[1];
    const cfg = fs.readFileSync(path.join(common, 'config'), 'utf8');
    const origin = cfg.match(/\[remote "origin"\][^[]*?^\s*url\s*=\s*(\S+)/m);
    const gh = origin && githubRepo(origin[1]);
    if (gh) out.gh_repo = gh;
    return out;
  } catch { return {}; }
}

/** Find the single file a tool is about to touch, and return ONLY its basename. */
export function fileBasename(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return undefined;
  // Only explicit FILE fields. Never `path` (Grep/Glob/LS take a directory, and a
  // directory name can itself be sensitive, e.g. a client's name).
  for (const k of ['file_path', 'notebook_path']) {
    if (typeof toolInput[k] === 'string') return baseName(toolInput[k]);
  }
  // Codex apply_patch: the patch text is in tool_input.command (or .input / .patch).
  // We look ONLY at the "*** Update/Add/Delete File: <path>" header line, take
  // the first one, and keep its basename. The patch body is never read further.
  for (const k of ['command', 'input', 'patch']) {
    const v = toolInput[k];
    const text = typeof v === 'string' ? v : Array.isArray(v) ? v.filter(x => typeof x === 'string').join('\n') : '';
    const m = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/m.exec(text);
    if (m) return baseName(m[1].trim());
  }
  return undefined;
}

const nonNegInt = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/**
 * Sum token usage from a Claude Code transcript (JSONL), read locally.
 * Returns ONLY four integers, or undefined. Assistant messages are split over
 * several lines that repeat the same usage, so we keep one entry per message id.
 * No text from the transcript is ever returned.
 */
export function transcriptTokens(file) {
  try {
    if (typeof file !== 'string' || !file.endsWith('.jsonl')) return undefined;
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_TRANSCRIPT_BYTES) return undefined;
    const byId = new Map();
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.includes('"usage"')) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      const m = o?.message;
      if (o?.type !== 'assistant' || !m?.usage) continue;
      byId.set(typeof m.id === 'string' ? m.id : String(byId.size), m.usage);
    }
    const t = { in: 0, out: 0, cache_read: 0, cache_write: 0 };
    for (const u of byId.values()) {
      t.in += nonNegInt(u.input_tokens);
      t.out += nonNegInt(u.output_tokens);
      t.cache_read += nonNegInt(u.cache_read_input_tokens);
      t.cache_write += nonNegInt(u.cache_creation_input_tokens);
    }
    return t.in + t.out + t.cache_read + t.cache_write > 0 ? t : undefined;
  } catch { return undefined; }
}

/** Map a raw hook payload to our event name, or undefined to skip. */
export function mapEvent(raw) {
  const name = raw?.hook_event_name;
  switch (name) {
    case 'SessionStart':
    case 'SessionEnd':
    case 'UserPromptSubmit':
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PermissionRequest': // Codex native; Claude has it too
    case 'SubagentStart':
    case 'SubagentStop':
    case 'Stop':
      return name;
    case 'PostToolUseFailure':
      return 'PostToolUse';
    case 'Notification': // Claude Code only
      if (raw.notification_type === 'permission_prompt') return 'PermissionRequest';
      if (raw.notification_type === 'idle_prompt') return 'Idle';
      return undefined;
    case 'Interrupt': // Codex: user interrupted the turn -> agent is idle again
      return 'Stop';
    default:
      return undefined;
  }
}

/**
 * Build the whitelisted event. This is the ONLY function that decides what
 * leaves the machine. It reads specific fields by name and copies nothing else.
 */
export function buildEvent(raw, { agent, user, machine, now = Date.now(), readTokens = transcriptTokens, hideFiles = false, shareWork = false, readGit = gitInfo } = {}) {
  if (!raw || typeof raw !== 'object') return undefined;
  const event = mapEvent(raw);
  if (!event) return undefined;
  const sid = clean(raw.session_id, 128);
  if (!sid) return undefined;

  // Subagents: Claude tags every hook fired inside a subagent with agent_id;
  // Codex tags SubagentStart/SubagentStop. The subagent becomes its own
  // "session" whose parent is the main session.
  const agentId = clean(raw.agent_id, 128);
  const out = {
    user: clean(user) || 'unknown',
    machine: clean(machine) || 'unknown',
    agent: AGENTS.includes(agent) ? agent : 'claude',
    session_id: agentId ? `${sid}/${agentId}` : sid,
    parent_session_id: agentId ? sid : undefined,
    event,
    tool: undefined,
    repo: repoName(raw.cwd),
    file_basename: undefined,
    branch: undefined,
    gh_repo: undefined,
    ts: now,
  };
  if (shareWork) {
    const g = readGit(raw.cwd) || {};
    if (typeof g.branch === 'string' && BRANCH_RE.test(g.branch)) out.branch = g.branch;
    if (typeof g.gh_repo === 'string' && githubRepo(`https://github.com/${g.gh_repo}`)) out.gh_repo = g.gh_repo;
  }
  if (event === 'PreToolUse' || event === 'PostToolUse' || event === 'PermissionRequest') {
    out.tool = toolName(raw.tool_name);
    if (event !== 'PostToolUse' && !hideFiles) out.file_basename = fileBasename(raw.tool_input);
  }
  // Token counts at the end of a turn / subagent / session (cumulative per session).
  if (event === 'Stop' || event === 'SessionEnd' || event === 'SubagentStop') {
    const file = agentId ? raw.agent_transcript_path : raw.transcript_path;
    const t = readTokens(file);
    if (t) {
      out.tokens = {};
      for (const k of TOKEN_FIELDS) out.tokens[k] = nonNegInt(t[k]);
    }
  }
  // Drop undefined keys; return a fresh object with whitelisted keys only.
  const result = {};
  for (const k of FIELDS) if (out[k] !== undefined) result[k] = out[k];
  return result;
}

export function loadConfig(env = process.env, home = os.homedir()) {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(home, '.agent-office.json'), 'utf8')) || {};
  } catch { /* no config file is fine */ }
  return {
    url: env.AGENT_OFFICE_URL || file.url || 'http://localhost:4545',
    user: env.AGENT_OFFICE_USER || file.user || os.userInfo().username,
    machine: env.AGENT_OFFICE_MACHINE || file.machine || os.hostname(),
    token: env.AGENT_OFFICE_TOKEN || file.token || '',
    // Never send file names, not even basenames (`node install.mjs --hide-files`).
    hideFiles: /^(1|true|yes)$/i.test(env.AGENT_OFFICE_HIDE_FILES || '') || file.hideFiles === true,
    // Opt-in: branch name + GitHub owner/repo, for Linear issue / PR visibility (`--share-work`).
    shareWork: /^(1|true|yes)$/i.test(env.AGENT_OFFICE_SHARE_WORK || '') || file.shareWork === true,
  };
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

async function main() {
  const timer = setTimeout(() => process.exit(0), HARD_DEADLINE_MS);
  timer.unref();
  try {
    const agent = process.argv[2] || process.env.AGENT_OFFICE_AGENT || 'claude';
    const cfg = loadConfig();
    let raw;
    try { raw = JSON.parse(await readStdin()); } catch { return; }
    const ev = buildEvent(raw, { agent, user: cfg.user, machine: cfg.machine, hideFiles: cfg.hideFiles, shareWork: cfg.shareWork });
    raw = undefined; // drop the full payload as early as possible
    if (!ev) return;
    const headers = { 'content-type': 'application/json' };
    if (cfg.token) headers.authorization = `Bearer ${cfg.token}`;
    await fetch(new URL('/event', cfg.url), {
      method: 'POST',
      headers,
      body: JSON.stringify(ev),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    }).catch(() => {});
  } catch { /* never fail the agent */ }
}

const isMain = (() => {
  try { return path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url); } catch { return false; }
})();
if (isMain) main().finally(() => process.exit(0));
