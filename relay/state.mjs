// Relay state: users -> sessions (-> subagents via parent link).
// Pure-ish module (time is injected) so it can be unit tested.

export const AGENTS = ['claude', 'codex', 'sdk', 'devin'];
export const EVENTS = [
  'SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'PermissionRequest', 'Idle', 'SubagentStart', 'SubagentStop', 'Stop',
];
export const TOKEN_FIELDS = ['in', 'out', 'cache_read', 'cache_write'];
export const IDLE_EXPIRE_MS = 30 * 60 * 1000;

const NAME_RE = /^[A-Za-z0-9._:@+\- ]{1,64}$/;
const ID_RE = /^[A-Za-z0-9._:@+\-/]{1,260}$/;
const FILE_RE = /^[A-Za-z0-9._:@+\- ]{1,96}$/;
export const BRANCH_RE = /^[A-Za-z0-9._\/+-]{1,160}$/;
export const GH_REPO_RE = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9]{0,9}-\d{1,7}$/;
/** Work context an event may carry (opt-in on the hook / Devin side). */
export const WORK_FIELDS = ['branch', 'gh_repo', 'pr', 'issue'];

/**
 * Validate an incoming event. Returns a NEW object containing only known
 * fields (unknown fields are dropped), or { error } if the shape is wrong.
 */
export function validateEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body must be an object' };
  const e = {};
  const need = (k, re) => {
    if (typeof body[k] !== 'string' || !re.test(body[k])) throw new Error(`bad ${k}`);
    e[k] = body[k];
  };
  const opt = (k, re) => {
    if (body[k] === undefined || body[k] === null) return;
    if (typeof body[k] !== 'string' || !re.test(body[k])) throw new Error(`bad ${k}`);
    e[k] = body[k];
  };
  try {
    need('user', NAME_RE);
    need('machine', NAME_RE);
    need('session_id', ID_RE);
    opt('parent_session_id', ID_RE);
    opt('tool', NAME_RE);
    opt('repo', FILE_RE);
    opt('file_basename', FILE_RE);
    opt('branch', BRANCH_RE);
    opt('gh_repo', GH_REPO_RE);
    opt('issue', ISSUE_KEY_RE);
    if (body.pr !== undefined && body.pr !== null) {
      if (!Number.isSafeInteger(body.pr) || body.pr < 1 || body.pr > 1e8) throw new Error('bad pr');
      e.pr = body.pr;
    }
    if (!AGENTS.includes(body.agent)) throw new Error('bad agent');
    e.agent = body.agent;
    if (!EVENTS.includes(body.event)) throw new Error('bad event');
    e.event = body.event;
    if (body.tokens !== undefined && body.tokens !== null) {
      const t = body.tokens;
      if (typeof t !== 'object' || Array.isArray(t)) throw new Error('bad tokens');
      e.tokens = {};
      for (const k of TOKEN_FIELDS) {
        const v = t[k] ?? 0;
        if (!Number.isSafeInteger(v) || v < 0 || v > 1e12) throw new Error('bad tokens');
        e.tokens[k] = v;
      }
    }
    if (body.ts !== undefined && (typeof body.ts !== 'number' || !Number.isFinite(body.ts))) throw new Error('bad ts');
    if (body.ts !== undefined) e.ts = body.ts;
  } catch (err) {
    return { error: err.message };
  }
  return { event: e };
}

export const TYPING = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);
export const READING = new Set(['Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'NotebookRead', 'view_image']);
export const TERMINAL = new Set(['Bash', 'PowerShell', 'shell', 'local_shell', 'exec_command', 'unified_exec', 'container.exec', 'BashOutput', 'KillShell']);

/** Activity for a tool name: typing | reading | terminal | working */
export function toolActivity(tool) {
  if (!tool) return 'working';
  if (TYPING.has(tool)) return 'typing';
  if (READING.has(tool)) return 'reading';
  if (TERMINAL.has(tool)) return 'terminal';
  return 'working';
}

export class OfficeState {
  constructor({ now = () => Date.now(), expireMs = IDLE_EXPIRE_MS } = {}) {
    this.now = now;
    this.expireMs = expireMs;
    /** @type {Map<string, {name:string, machines:Set<string>, firstSeen:number, lastSeen:number}>} */
    this.users = new Map();
    /** @type {Map<string, any>} session_id -> session */
    this.sessions = new Map();
    /** @type {Map<string, number>} ended session key -> time; late events for these are ignored */
    this.ended = new Map();
  }

  _user(name, machine, t) {
    let u = this.users.get(name);
    if (!u) {
      u = { name, machines: new Set(), firstSeen: t, lastSeen: t };
      this.users.set(name, u);
    }
    u.machines.add(machine);
    u.lastSeen = t;
    return u;
  }

  _session(e, t) {
    const key = `${e.user}|${e.session_id}`;
    let s = this.sessions.get(key);
    if (!s) {
      s = {
        key,
        id: e.session_id,
        user: e.user,
        machine: e.machine,
        agent: e.agent,
        parent: e.parent_session_id ? `${e.user}|${e.parent_session_id}` : null,
        repo: e.repo ?? null,
        state: 'idle',
        tool: null,
        file: null,
        branch: null,
        gh_repo: null,
        pr: null,
        issue: null,
        lastEvent: null,
        stateSince: t,
        firstSeen: t,
        lastSeen: t,
      };
      this.sessions.set(key, s);
      // A subagent whose parent we have never seen (hook installed mid-session): create the parent.
      if (s.parent && !this.sessions.has(s.parent)) {
        this._session({ ...e, session_id: e.parent_session_id, parent_session_id: undefined }, t);
      }
    }
    return s;
  }

  _set(s, state, t) {
    if (s.state !== state) {
      s.state = state;
      s.stateSince = t;
    }
  }

  _remove(key) {
    const removed = [];
    for (const [k, s] of this.sessions) {
      if (k === key || s.parent === key) {
        this.sessions.delete(k);
        removed.push(k);
      }
    }
    return removed;
  }

  /** Apply a validated event. Returns { changed: string[], removed: string[] }. */
  apply(e) {
    const t = this.now();
    this._user(e.user, e.machine, t);

    const key = `${e.user}|${e.session_id}`;
    if (e.event === 'SessionEnd' || e.event === 'SubagentStop') {
      const removed = this._remove(key);
      for (const k of removed) this.ended.set(k, t);
      this.ended.set(key, t);
      return { changed: [], removed };
    }
    // Async hooks can straggle in after SessionEnd/SubagentStop: don't revive a ghost.
    // A resumed session sends SessionStart, which clears the tombstone.
    const parentKey = e.parent_session_id ? `${e.user}|${e.parent_session_id}` : null;
    if (this.ended.has(key) || (parentKey && this.ended.has(parentKey))) {
      if (e.event !== 'SessionStart') return { changed: [], removed: [], ignored: true };
      this.ended.delete(key);
    }

    const s = this._session(e, t);
    s.lastSeen = t;
    s.lastEvent = e.event;
    if (e.repo) s.repo = e.repo;
    for (const k of WORK_FIELDS) if (e[k] !== undefined) s[k] = e[k];
    if (s.parent) {
      const p = this.sessions.get(s.parent);
      if (p) p.lastSeen = t;
    }

    switch (e.event) {
      case 'SessionStart':
        this._set(s, 'idle', t);
        s.tool = null; s.file = null;
        break;
      case 'SubagentStart':
        this._set(s, 'thinking', t);
        break;
      case 'UserPromptSubmit':
        this._set(s, 'thinking', t);
        s.tool = null; s.file = null;
        break;
      case 'PreToolUse':
        s.tool = e.tool ?? null;
        s.file = e.file_basename ?? null;
        // New tool => new state, even if the activity class is the same.
        s.state = toolActivity(e.tool);
        s.stateSince = t;
        break;
      case 'PostToolUse':
        // Back to thinking until the next tool / stop.
        this._set(s, 'thinking', t);
        break;
      case 'PermissionRequest':
        if (e.tool) s.tool = e.tool;
        if (e.file_basename) s.file = e.file_basename;
        this._set(s, 'waiting', t);
        break;
      case 'Idle':
      case 'Stop':
        this._set(s, 'idle', t);
        s.tool = null; s.file = null;
        break;
    }
    return { changed: [s.key], removed: [] };
  }

  /** Set work fields (already validated) on a live session without an activity event. */
  annotate(key, work) {
    const s = this.sessions.get(key);
    if (!s) return false;
    let changed = false;
    for (const k of WORK_FIELDS) if (work[k] !== undefined && s[k] !== work[k]) { s[k] = work[k]; changed = true; }
    return changed;
  }

  /** Remove sessions not seen for expireMs. Returns removed keys. */
  expire() {
    const t = this.now();
    for (const [k, when] of this.ended) if (t - when > 5 * 60 * 1000) this.ended.delete(k);
    const removed = [];
    for (const [k, s] of this.sessions) {
      if (t - s.lastSeen > this.expireMs) removed.push(...this._remove(k));
    }
    for (const [name, u] of this.users) {
      const hasSessions = [...this.sessions.values()].some((s) => s.user === name);
      if (!hasSessions && t - u.lastSeen > this.expireMs * 4) this.users.delete(name);
    }
    return [...new Set(removed)];
  }

  /**
   * Live state for a restart (Railway redeploys): users + sessions without tool and file names,
   * which refresh with the next event anyway.
   */
  dump() {
    return {
      savedAt: this.now(),
      users: [...this.users.values()].map((u) => ({ ...u, machines: [...u.machines] })),
      sessions: [...this.sessions.values()].map((s) => ({ ...s, tool: null, file: null })),
    };
  }

  /** Restore a dump(), skipping anything that would already have expired. */
  load(d) {
    if (!d || !Array.isArray(d.users) || !Array.isArray(d.sessions)) return;
    const t = this.now();
    for (const s of d.sessions) {
      if (s && typeof s.key === 'string' && t - s.lastSeen <= this.expireMs) this.sessions.set(s.key, s);
    }
    for (const u of d.users) {
      if (u && typeof u.name === 'string' && t - u.lastSeen <= this.expireMs * 4) this.users.set(u.name, { ...u, machines: new Set(u.machines || []) });
    }
  }

  /** Nested snapshot: users -> sessions -> subagents. */
  snapshot(decorate = null) {
    const t = this.now();
    const users = [...this.users.values()]
      .sort((a, b) => a.firstSeen - b.firstSeen)
      .map((u) => {
        const mine = [...this.sessions.values()].filter((s) => s.user === u.name);
        const pub = (s) => ({
          key: s.key, id: s.id, agent: s.agent, machine: s.machine, repo: s.repo,
          state: s.state, tool: s.tool, file: s.file, lastEvent: s.lastEvent,
          stateSince: s.stateSince, lastSeen: s.lastSeen,
          ...(decorate ? decorate(s) : {}),
        });
        return {
          name: u.name,
          machines: [...u.machines],
          lastSeen: u.lastSeen,
          sessions: mine
            .filter((s) => !s.parent || !this.sessions.has(s.parent))
            .sort((a, b) => a.firstSeen - b.firstSeen)
            .map((s) => ({
              ...pub(s),
              subagents: mine.filter((c) => c.parent === s.key).sort((a, b) => a.firstSeen - b.firstSeen).map(pub),
            })),
        };
      });
    return { now: t, users };
  }
}
