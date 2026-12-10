// All the brainrot lives here, so the rest of the code can stay serious.
import type { State, UserStats } from './types';

export const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

/** How each state is described in the board / tooltip. */
export const VIBE: Record<State, string> = {
  idle: 'touching grass 🌱',
  thinking: 'overthinking 🤔',
  typing: 'cooking 🍳',
  reading: 'reading the lore 📚',
  terminal: 'hacking the mainframe 💻',
  working: 'grinding 💪',
  waiting: 'left on read 💀',
};

/** What agents say when you poke them. Only uses fields already on the board. */
export function lineFor(state: State, file: string, tool: string | null, isSub: boolean): string {
  switch (state) {
    case 'waiting': return pick(['bestie pls approve 🙏', 'left on read fr 💀', 'approve me or i riot', 'it\'s giving… blocked', 'the permission prompt is NOT gonna click itself']);
    case 'typing': return pick([`cooking ${file} rn 🍳`, 'let him cook', 'no thoughts just code', `${file} is about to be bussin`, 'lowkey goated edit incoming']);
    case 'reading': return pick([`reading ${file}, it's giving legacy`, 'who wrote this 😭', 'catching up on the lore', 'this code is so mid ngl', 'researching (doom-scrolling)']);
    case 'terminal': return pick(['npm install era 📦', 'tests go brrr', 'sudo make me a sandwich', 'hacking the mainframe 😎', 'if this fails it\'s a vibe check']);
    case 'thinking': return pick(['hmm… 🤔', 'big brain time', 'overthinking it rn', 'brb, buffering', 'thinking fr fr']);
    case 'working':
      if (tool === 'Devin') return pick(['cooking in the cloud ☁️', 'remote work era 🏝️', 'shipping from a VM somewhere', 'devin mode: activated', 'ACUs go brrr']);
      return pick([`using ${tool ?? 'tools'} no cap`, 'on my grind', 'busy, don\'t perceive me', 'locked in 🔒']);
    case 'idle': return pick(['zzz… 5 more minutes', 'give me a task bestie', 'so bored it\'s actually crazy', 'touching grass 🌱', 'unemployed era']);
  }
  return isSub ? 'on it, boss 🫡' : 'hiii';
}

export const GREETINGS = ['hiii bestie', 'wsg 👋', 'yo!', 'slay 💅', 'heyyy', 'sup', 'oh hey it\'s you'];
export const WAVES = ['hiii besties 👋', 'wsg team', 'vibe check!', 'i\'m here, slay', 'who\'s cooking?'];

// ---------- numbers ----------

export function fmtTokens(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
  return String(Math.round(n));
}

export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return `${Math.round(ms / 1000)}s`;
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Silly real-world equivalents. ~1.3 tokens per word. */
export function equivalent(tokens: number): string {
  const options = [
    { per: 780_000, name: 'copies of War and Peace' },
    { per: 45, name: 'tweets' },
    { per: 2_600, name: 'college essays nobody read' },
    { per: 12_000, name: 'terms & conditions you didn\'t read' },
    { per: 65, name: 'unread group chat messages' },
  ];
  const o = options[Math.floor(tokens / 1e6) % options.length];
  const n = tokens / o.per;
  if (n < 1) return 'barely a text message';
  return `≈ ${n >= 100 ? fmtTokens(n) : n.toFixed(n < 10 ? 1 : 0)} ${o.name}`;
}

// ---------- meters ----------

export interface Tier { at: number; label: string; color: string }
/** Fraction of the budget -> vibe. */
export const TIERS: Tier[] = [
  { at: 0, label: 'touching grass 🌱', color: '#7fd07f' },
  { at: 0.1, label: 'warming up ☕', color: '#a6d96a' },
  { at: 0.3, label: 'locked in 🔒', color: '#ffd23f' },
  { at: 0.6, label: 'cooking 🔥', color: '#ff9f43' },
  { at: 0.9, label: 'unhinged 😵‍💫', color: '#ff6b6b' },
  { at: 1.2, label: 'COOKED 💀 no cap', color: '#e04bff' },
];
export const tierFor = (frac: number) => [...TIERS].reverse().find((t) => frac >= t.at) ?? TIERS[0];

// ---------- leaderboard ----------

export interface Award { emoji: string; title: string; blurb: string; metric: (u: UserStats) => number; fmt: (n: number) => string }

export const AWARDS: Award[] = [
  { emoji: '👑', title: 'Main Character', blurb: 'most tokens burnt', metric: (u) => u.burnt, fmt: (n) => `${fmtTokens(n)} tokens` },
  { emoji: '🗣️', title: 'Yapper', blurb: 'most prompts sent', metric: (u) => u.prompts, fmt: (n) => `${n} prompts` },
  { emoji: '🍳', title: 'Let Him Cook', blurb: 'most file edits', metric: (u) => u.edits, fmt: (n) => `${n} edits` },
  { emoji: '💻', title: 'Terminally Online', blurb: 'most commands run', metric: (u) => u.commands, fmt: (n) => `${n} commands` },
  { emoji: '💅', title: 'Delegation Era', blurb: 'most subagents spawned', metric: (u) => u.subagents, fmt: (n) => `${n} minions` },
  { emoji: '📚', title: 'Lore Enjoyer', blurb: 'most files read', metric: (u) => u.reads, fmt: (n) => `${n} reads` },
  { emoji: '💀', title: 'Left Them On Read', blurb: 'agents waited longest for you', metric: (u) => u.waitMs, fmt: (n) => fmtDuration(n) },
  { emoji: '🦉', title: 'Goblin Mode', blurb: 'most activity 00:00–05:00', metric: (u) => u.night, fmt: (n) => `${n} 3am events` },
];

/** One roast per person, based on what stands out in their stats. */
export function roast(u: UserStats, rank: number, total: number): string {
  if (u.burnt === 0 && u.tools === 0) return 'npc behavior. no activity detected 🫥';
  if (rank === 0 && total > 1) return 'main character energy, the GPUs fear you';
  if (u.maxWaitMs > 10 * 60_000) return `left an agent on read for ${fmtDuration(u.maxWaitMs)}. toxic 💀`;
  if (u.subagents >= 5) return 'manager era: just tells AIs to do stuff';
  if (u.night >= 20) return 'goblin mode. go to sleep bestie 🦉';
  if (u.prompts > 0 && u.tools / u.prompts > 25) return 'one prompt, 30 tool calls. efficient queen';
  if (u.prompts >= 20) return 'yapper alert 🗣️ certified prompt spammer';
  if (u.edits > u.reads) return 'ships first, reads docs never';
  if (u.reads > u.edits * 3) return 'reads everything, edits nothing. lurker';
  if (rank === total - 1 && total > 2) return 'lowkey chilling. touch-grass champion 🌱';
  return 'solid vibes, no notes ✨';
}
