// Stats tab: token meters (day / week / month), 7-day history, leaderboard, awards.
import type { Period, StatsSummary } from './types';
import { AWARDS, equivalent, fmtTokens, roast, tierFor } from './genz';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export type PeriodName = 'day' | 'week' | 'month';
const PERIOD_LABEL: Record<PeriodName, string> = { day: 'Today', week: 'This week', month: 'This month' };
const MEDALS = ['🥇', '🥈', '🥉'];

function meter(name: PeriodName, p: Period, budget: number) {
  const burnt = num(p.burnt), frac = budget > 0 ? burnt / budget : 0;
  const tier = tierFor(frac);
  return `<div class="meter${frac > 1 ? ' over' : ''}">
    <div class="m-top"><b>${PERIOD_LABEL[name]}</b><span class="m-vibe" style="color:${tier.color}">${esc(tier.label)}</span></div>
    <div class="m-bar"><div class="m-fill" style="width:${Math.min(100, frac * 100).toFixed(1)}%;background:${tier.color}"></div></div>
    <div class="m-sub"><b>${fmtTokens(burnt)}</b> / ${fmtTokens(budget)} · ${Math.round(frac * 100)}% <span class="muted">· ${esc(equivalent(burnt))}</span></div>
  </div>`;
}

function spark(stats: StatsSummary) {
  const max = Math.max(1, ...stats.history.map((h) => num(h.burnt)));
  const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  return `<div class="spark">${stats.history.map((h, i) => {
    const [y, m, d] = h.key.split('-').map(Number);
    const dow = days[new Date(y, m - 1, d).getDay()] ?? '';
    const pct = Math.max(2, (num(h.burnt) / max) * 100);
    return `<div class="sp-col" title="${esc(h.key)}: ${fmtTokens(num(h.burnt))}"><span class="sp-n">${num(h.burnt) ? fmtTokens(num(h.burnt)) : ''}</span>
      <div class="sp-bar${i === stats.history.length - 1 ? ' today' : ''}" style="height:${pct.toFixed(0)}%"></div><span class="sp-d">${dow}</span></div>`;
  }).join('')}</div>`;
}

export function renderStats(stats: StatsSummary | undefined, period: PeriodName): string {
  if (!stats) return '<p class="muted">no stats yet. is the relay up? 🤨</p>';
  const p = stats[period];
  const users = p.users.filter((u) => num(u.burnt) > 0 || num(u.tools) > 0);
  const top = Math.max(1, ...users.map((u) => num(u.burnt)));

  const board = users.length ? `<ol class="lb">${users.map((u, i) => `
    <li${i === 0 ? ' class="first"' : ''}>
      <span class="lb-rank">${MEDALS[i] ?? `#${i + 1}`}</span>
      <span class="lb-name">${esc(u.name)}${i === 0 ? ' 👑' : ''}</span>
      <span class="lb-num">${fmtTokens(num(u.burnt))}</span>
      <div class="lb-bar"><div style="width:${((num(u.burnt) / top) * 100).toFixed(1)}%"></div></div>
      <div class="lb-roast">${esc(roast(u, i, users.length))}</div>
      <div class="lb-meta muted">${num(u.prompts)} prompts · ${num(u.tools)} tools · ${num(u.edits)} edits · ${num(u.subagents)} minions</div>
    </li>`).join('')}</ol>`
    : '<p class="muted">nobody\'s cooked anything yet. go prompt something bestie 🫵</p>';

  const awards = users.length ? `<ul class="awards">${AWARDS.map((a) => {
    const best = [...users].sort((x, y) => a.metric(y) - a.metric(x))[0];
    const v = best ? a.metric(best) : 0;
    return `<li title="${esc(a.blurb)}"><span class="aw-e">${a.emoji}</span><span class="aw-t"><b>${esc(a.title)}</b><i>${esc(a.blurb)}</i></span>
      <span class="aw-w">${v > 0 ? `${esc(best.name)}<i>${esc(a.fmt(v))}</i>` : '<i>up for grabs</i>'}</span></li>`;
  }).join('')}</ul>` : '';

  return `
    <h2>Token meters 🔥</h2>
    ${meter('day', stats.day, stats.budgets.day)}
    ${meter('week', stats.week, stats.budgets.week)}
    ${meter('month', stats.month, stats.budgets.month)}
    <h3 class="muted small">last 7 days</h3>
    ${spark(stats)}
    <h2>Leaderboard 🏆</h2>
    <div class="seg">${(['day', 'week', 'month'] as PeriodName[]).map((k) =>
      `<button data-period="${k}" class="${k === period ? 'on' : ''}">${PERIOD_LABEL[k]}</button>`).join('')}</div>
    ${board}
    ${awards ? `<h2>Awards 🏅</h2>${awards}` : ''}
    <p class="muted small">tokens = input + output + cache, counted from local transcripts. only numbers leave anyone's machine.</p>`;
}
