// Leaderboard + token meters: per-user counters bucketed by day / ISO week / month.
// Only counts are kept (no repos, files, tools or session ids), persisted to a
// small JSON file so a relay restart doesn't reset the week.
import fs from 'node:fs';
import path from 'node:path';
import { TOKEN_FIELDS, TYPING, READING, TERMINAL } from './state.mjs';

const KEEP = { days: 40, weeks: 14, months: 13 };
const LAST_TTL_MS = 40 * 24 * 3600 * 1000;
export const DEFAULT_BUDGETS = { day: 50e6, week: 250e6, month: 1e9 };

const pad = (n) => String(n).padStart(2, '0');
export function dayKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function monthKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
/** ISO-8601 week, e.g. 2026-W50 (weeks start Monday), in local time. */
export function weekKey(d) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (t.getDay() + 6) % 7; // Mon=0
  t.setDate(t.getDate() - dow + 3); // Thursday of this week decides the year
  const firstThu = new Date(t.getFullYear(), 0, 4);
  const week = 1 + Math.round(((t - firstThu) / 864e5 - 3 + ((firstThu.getDay() + 6) % 7)) / 7);
  return `${t.getFullYear()}-W${pad(week)}`;
}

const zeroTokens = () => ({ in: 0, out: 0, cache_read: 0, cache_write: 0 });
const zeroCounters = () => ({
  tokens: zeroTokens(), prompts: 0, tools: 0, edits: 0, commands: 0, reads: 0,
  subagents: 0, sessions: 0, waits: 0, waitMs: 0, maxWaitMs: 0, night: 0,
});
export const burnt = (t) => TOKEN_FIELDS.reduce((a, k) => a + (t?.[k] || 0), 0);

export class Stats {
  constructor({ file = null, now = () => Date.now(), budgets = DEFAULT_BUDGETS, log = () => {} } = {}) {
    this.file = file;
    this.now = now;
    this.budgets = { ...DEFAULT_BUDGETS, ...budgets };
    this.log = log;
    this.data = { v: 1, days: {}, weeks: {}, months: {}, last: {} };
    this.waitStart = new Map(); // session key -> ms (memory only)
    this.saveTimer = null;
    if (file) {
      try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (d && d.v === 1) this.data = { ...this.data, ...d };
      } catch { /* first run */ }
    }
  }

  _buckets(t) {
    const d = new Date(t);
    return [['days', dayKey(d)], ['weeks', weekKey(d)], ['months', monthKey(d)]];
  }

  _counters(t, user) {
    return this._buckets(t).map(([kind, key]) => {
      const b = (this.data[kind][key] ??= { users: {} });
      return (b.users[user] ??= zeroCounters());
    });
  }

  /** Record a validated event. Returns the token delta (0 if none). */
  record(e) {
    const t = this.now();
    const key = `${e.user}|${e.session_id}`;
    const cs = this._counters(t, e.user);
    const add = (field, n = 1) => { for (const c of cs) c[field] += n; };

    // Any event after a permission request means the human answered.
    const ws = this.waitStart.get(key);
    if (ws !== undefined && e.event !== 'PermissionRequest') {
      this.waitStart.delete(key);
      const ms = Math.max(0, t - ws);
      for (const c of cs) { c.waitMs += ms; c.maxWaitMs = Math.max(c.maxWaitMs, ms); }
    }

    switch (e.event) {
      case 'SessionStart': add('sessions'); break;
      case 'UserPromptSubmit': add('prompts'); break;
      case 'SubagentStart': add('subagents'); break;
      case 'PermissionRequest':
        if (!this.waitStart.has(key)) { add('waits'); this.waitStart.set(key, t); }
        break;
      case 'PreToolUse':
        add('tools');
        if (TYPING.has(e.tool)) add('edits');
        else if (TERMINAL.has(e.tool)) add('commands');
        else if (READING.has(e.tool)) add('reads');
        break;
    }
    const h = new Date(t).getHours();
    if (h < 5) add('night');

    // Tokens arrive as cumulative per-session totals: count only the growth.
    let delta = 0;
    if (e.tokens) {
      const prev = this.data.last[key];
      const d = {};
      for (const k of TOKEN_FIELDS) {
        const cur = e.tokens[k] || 0, was = prev?.[k] || 0;
        d[k] = cur >= was ? cur - was : cur; // shrank => new transcript, count it fresh
      }
      this.data.last[key] = { ...e.tokens, t };
      delta = burnt(d);
      for (const c of cs) for (const k of TOKEN_FIELDS) c.tokens[k] += d[k];
    }
    this._scheduleSave();
    return delta;
  }

  _prune() {
    for (const kind of ['days', 'weeks', 'months']) {
      const keys = Object.keys(this.data[kind]).sort();
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP[kind]))) delete this.data[kind][k];
    }
    const t = this.now();
    for (const [k, v] of Object.entries(this.data.last)) if (t - (v.t || 0) > LAST_TTL_MS) delete this.data.last[k];
  }

  _scheduleSave() {
    if (!this.file || this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.save(); }, 3000);
    this.saveTimer.unref?.();
  }

  save() {
    if (!this.file) return;
    this._prune();
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) { this.log('stats save failed', err.message); }
  }

  /** What the page needs: three periods + a 7-day history for the meter sparkline. */
  summary() {
    const t = this.now();
    const [[, dk], [, wk], [, mk]] = this._buckets(t);
    const period = (kind, key) => {
      const users = Object.entries(this.data[kind][key]?.users ?? {})
        .map(([name, c]) => ({ name, ...c, burnt: burnt(c.tokens) }))
        .sort((a, b) => b.burnt - a.burnt || b.tools - a.tools);
      return { key, burnt: users.reduce((a, u) => a + u.burnt, 0), users };
    };
    const history = [];
    for (let i = 6; i >= 0; i--) {
      const k = dayKey(new Date(t - i * 864e5));
      history.push({ key: k, burnt: Object.values(this.data.days[k]?.users ?? {}).reduce((a, c) => a + burnt(c.tokens), 0) });
    }
    return {
      budgets: this.budgets,
      day: period('days', dk),
      week: period('weeks', wk),
      month: period('months', mk),
      history,
    };
  }
}
