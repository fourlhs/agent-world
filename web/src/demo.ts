// ?demo: fake teammates so you can see a busy office without real agents.
import type { AgentView, Burn, Period, SessionView, State, StatsSummary, UserStats, UserView } from './types';

const PEOPLE = ['maria', 'kostas', 'eleni', 'jon'];
const REPOS = ['web-app', 'api', 'ml-pipeline', 'infra', 'docs-site'];
const TOOLS: Record<string, string[]> = {
  typing: ['Edit', 'Write', 'apply_patch'], reading: ['Read', 'Grep', 'Glob'], terminal: ['Bash'], working: ['mcp__linear__list_issues'],
};
const FILES = ['index.ts', 'server.go', 'model.py', 'README.md', 'main.tf', 'app.tsx'];
const FLOW: State[] = ['thinking', 'reading', 'typing', 'terminal', 'thinking', 'typing', 'working', 'reading', 'idle', 'waiting'];

const rand = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const fakeStats = (name: string, scale: number): UserStats => {
  const r = () => Math.random();
  const tokens = { in: Math.round(2e4 * scale * r()), out: Math.round(4e5 * scale * r()), cache_read: Math.round(2.4e7 * scale * (0.5 + r())), cache_write: Math.round(1.2e6 * scale * r()) };
  return {
    name, tokens, burnt: tokens.in + tokens.out + tokens.cache_read + tokens.cache_write,
    prompts: Math.round(30 * scale * r()), tools: Math.round(400 * scale * r()), edits: Math.round(90 * scale * r()),
    commands: Math.round(120 * scale * r()), reads: Math.round(160 * scale * r()), subagents: Math.round(12 * scale * r()),
    sessions: 1 + Math.round(4 * scale * r()), waits: Math.round(8 * scale * r()), waitMs: Math.round(2.4e6 * scale * r()),
    maxWaitMs: Math.round(9e5 * r()), night: Math.round(30 * scale * r() * r()),
  };
};

export class Demo {
  private users: UserView[];
  private n = 0;
  private stat: Record<'day' | 'week' | 'month', UserStats[]>;
  private history = Array.from({ length: 6 }, () => Math.round(1.5e7 + Math.random() * 6e7));
  burns: Burn[] = [];

  constructor(count = 3) {
    const now = Date.now();
    this.users = PEOPLE.slice(0, count).map((name, i) => ({
      name, machines: [`${name}-laptop`], lastSeen: now,
      sessions: Array.from({ length: 1 + (i % 2) + (i === 0 ? 1 : 0) }, (_, j) => this.session(name, j, i === 0 ? (['claude', 'codex', 'claude'] as const)[j] : i === 1 ? 'codex' : 'claude')),
    }));
    // start with one person waiting so the "!" is visible right away
    this.set(this.users[0].sessions[0], 'waiting');
    const names = this.users.map((u) => u.name);
    this.stat = { day: names.map((n, i) => fakeStats(n, 1 / (i + 1))), week: [], month: [] };
    this.stat.week = this.stat.day.map((u, i) => { const w = fakeStats(u.name, 4 / (i + 1)); return w; });
    this.stat.month = this.stat.week.map((u, i) => fakeStats(u.name, 14 / (i + 1)));
  }

  /** Fake stats to merge with the relay's real ones. */
  stats(): Pick<StatsSummary, 'day' | 'week' | 'month'> & { history: number[] } {
    const period = (users: UserStats[]): Period => ({ key: '', burnt: users.reduce((a, u) => a + u.burnt, 0), users: structuredClone(users) });
    return { day: period(this.stat.day), week: period(this.stat.week), month: period(this.stat.month), history: [...this.history, 0] };
  }

  private burn(user: string, key: string) {
    const n = Math.round(2e4 + Math.random() * Math.random() * 6e5);
    for (const p of ['day', 'week', 'month'] as const) {
      const u = this.stat[p].find((x) => x.name === user);
      if (!u) continue;
      u.tokens.cache_read += n; u.burnt += n; u.tools += 3; u.edits += Math.random() < 0.4 ? 1 : 0;
    }
    this.burns.push({ key, user, tokens: n });
  }

  private session(user: string, j: number, agent: 'claude' | 'codex' | 'sdk'): SessionView {
    const now = Date.now();
    return {
      key: `demo-${user}|s${j}`, id: `s${j}`, agent, machine: `${user}-laptop`, repo: rand(REPOS),
      state: rand(FLOW), tool: null, file: null, lastEvent: null, stateSince: now, lastSeen: now, subagents: [],
      ...(j % 2 === 0 ? {
        branch: `${user}/eng-${120 + j * 7}-fix-retry-logic`,
        issue: { key: `ENG-${120 + j * 7}`, title: 'Retry failed webhooks with backoff', state: 'In Progress' },
        pr: j === 0 ? { number: 40 + j, title: 'Retry webhooks with exponential backoff', state: 'open' as const } : null,
      } : {}),
    };
  }

  private set(a: AgentView, st: State) {
    a.state = st;
    a.stateSince = Date.now();
    a.tool = TOOLS[st] ? rand(TOOLS[st]) : st === 'waiting' ? 'Bash' : null;
    a.file = st === 'typing' || st === 'reading' ? rand(FILES) : null;
  }

  tick(): UserView[] {
    this.n++;
    for (const u of this.users) {
      for (const s of u.sessions) {
        if (Math.random() < 0.3) this.set(s, rand(FLOW));
        if (s.state !== 'idle' && s.state !== 'waiting' && Math.random() < 0.25) this.burn(u.name, s.key);
        // spawn / finish subagents
        if (s.state !== 'idle' && s.subagents.length < 3 && Math.random() < 0.12) {
          const id = `${s.key}/sub${this.n}`;
          s.subagents.push({ key: id, id: id.split('|')[1], agent: s.agent, machine: s.machine, repo: s.repo, state: 'thinking', tool: null, file: null, lastEvent: null, stateSince: Date.now(), lastSeen: Date.now() });
        }
        for (const c of s.subagents) if (Math.random() < 0.4) this.set(c, rand(['reading', 'typing', 'terminal', 'thinking'] as State[]));
        if (s.subagents.length && Math.random() < 0.08) s.subagents.shift();
      }
    }
    return structuredClone(this.users);
  }
}
