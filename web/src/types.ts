export type State = 'idle' | 'thinking' | 'typing' | 'reading' | 'terminal' | 'working' | 'waiting';

export interface AgentView {
  key: string;
  id: string;
  agent: 'claude' | 'codex' | 'sdk' | 'devin';
  machine: string;
  repo: string | null;
  state: State;
  tool: string | null;
  file: string | null;
  lastEvent: string | null;
  stateSince: number;
  /** What it's working on (only when the team shares branches; see README "Linear + GitHub"). */
  branch?: string | null;
  pr?: PullRequest | null;
  issue?: Issue | null;
  lastSeen: number;
}

export interface PullRequest { number: number; title?: string; url?: string; state?: 'open' | 'draft' | 'merged' | 'closed'; branch?: string }
export interface Issue { key: string; title?: string; url?: string; state?: string }

export interface SessionView extends AgentView {
  subagents: AgentView[];
}

export interface UserView {
  name: string;
  machines: string[];
  lastSeen: number;
  sessions: SessionView[];
}

export interface Tokens { in: number; out: number; cache_read: number; cache_write: number }

export interface UserStats {
  name: string;
  tokens: Tokens;
  burnt: number;
  prompts: number; tools: number; edits: number; commands: number; reads: number;
  subagents: number; sessions: number; waits: number; waitMs: number; maxWaitMs: number; night: number;
}

export interface Period { key: string; burnt: number; users: UserStats[] }

export interface StatsSummary {
  budgets: { day: number; week: number; month: number };
  day: Period; week: Period; month: Period;
  history: { key: string; burnt: number }[];
}

/** Tokens just burnt by a session (for the floating "+12k" in the world). */
export interface Burn { key: string; user: string; tokens: number }

export interface Snapshot {
  now: number;
  users: UserView[];
  stats?: StatsSummary;
}

export type ServerMsg =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'event'; snapshot: Snapshot; changed: string[]; removed: string[]; burn?: Burn }
  | { type: 'expire'; snapshot: Snapshot; removed: string[] };
