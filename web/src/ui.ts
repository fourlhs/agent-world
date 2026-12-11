// DOM overlay: HUD, waiting banner, board panel, tooltip.
import type { AgentView, Snapshot, State } from './types';
import { VIBE, fmtTokens, tierFor, pick } from './genz';
import { renderStats, type PeriodName } from './statsui';

const STATES: readonly State[] = ['idle', 'thinking', 'typing', 'reading', 'terminal', 'working', 'waiting'];
const LABEL: Record<State, string> = {
  idle: 'zzz idle', thinking: 'thinking', typing: 'typing', reading: 'reading', terminal: 'terminal', working: 'working', waiting: '! WAITING',
};
const BEGS = ['bestie pls approve 🙏', 'you left them on read 💀', "it's giving blocked", 'approve or they riot', 'go click allow fr'];

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeState = (s: unknown): State => (STATES.includes(s as State) ? (s as State) : 'idle');
/** Only ever link to GitHub / Linear, over https. */
const safeHref = (u: unknown) => {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && ['github.com', 'linear.app'].includes(x.hostname) ? x.href : null; } catch { return null; }
};
const link = (u: unknown, label: string, cls = '') => {
  const h = safeHref(u);
  return h ? `<a class="${cls}" href="${esc(h)}" target="_blank" rel="noopener noreferrer">${label}</a>` : `<span class="${cls}">${label}</span>`;
};
/** Small chips: Linear key + PR number, for the board rows. */
const workChips = (a: AgentView) =>
  (a.issue ? link(a.issue.url, esc(a.issue.key), 'chip issue') : '') +
  (a.pr ? link(a.pr.url, `#${esc(a.pr.number)}`, `chip pr pr-${esc(a.pr.state ?? 'open')}`) : '');

export class UI {
  private snap: Snapshot = { now: Date.now(), users: [] };
  private offset = 0;
  private hud = document.getElementById('hud-stats')!;
  private conn = document.getElementById('conn')!;
  private banner = document.getElementById('banner')!;
  private board = document.getElementById('board-list')!;
  private tip = document.getElementById('tooltip')!;
  private tipKey: string | null = null;
  private burnEl = document.getElementById('hud-burn')!;
  private statsEl = document.getElementById('tab-stats')!;
  private liveEl = document.getElementById('tab-live')!;
  private tab: 'live' | 'stats' = 'live';
  private period: PeriodName = 'day';
  private statsHtml = '';
  private begs = new Map<string, string>();

  constructor(private onFocus: (key: string) => void) {
    document.getElementById('board-toggle')!.addEventListener('click', () => document.body.classList.toggle('board-open'));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'b' || e.key === 'B') document.body.classList.toggle('board-open');
      if (e.key === 't' || e.key === 'T') this.openStats();
    });
    document.querySelector('#board .tabs')!.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab;
      if (t === 'live' || t === 'stats') this.setTab(t);
    });
    this.statsEl.addEventListener('click', (e) => {
      const p = (e.target as HTMLElement).closest<HTMLElement>('[data-period]')?.dataset.period;
      if (p === 'day' || p === 'week' || p === 'month') { this.period = p; this.render(); }
    });
    this.burnEl.addEventListener('click', () => this.openStats());
    this.banner.addEventListener('click', (e) => {
      const k = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
      if (k) this.onFocus(k);
    });
    setInterval(() => this.render(), 1000);
  }

  openStats() {
    const open = document.body.classList.contains('board-open') && this.tab === 'stats';
    document.body.classList.toggle('board-open', !open);
    if (!open) this.setTab('stats');
  }

  private setTab(t: 'live' | 'stats') {
    this.tab = t;
    this.liveEl.hidden = t !== 'live';
    this.statsEl.hidden = t !== 'stats';
    document.querySelectorAll<HTMLElement>('#board .tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    this.render();
  }

  setLive(live: boolean) {
    this.conn.textContent = live ? 'LIVE' : 'OFFLINE';
    this.conn.className = live ? 'pill live' : 'pill off';
  }

  setSnapshot(s: Snapshot) {
    this.snap = s;
    this.offset = s.now - Date.now();
    this.render();
  }

  private ago(since: number) {
    const s = Math.max(0, Math.round((Date.now() + this.offset - since) / 1000));
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  }

  private all() {
    const out: { a: AgentView; user: string; sub: boolean }[] = [];
    for (const u of this.snap.users) for (const s of u.sessions) {
      out.push({ a: s, user: u.name, sub: false });
      for (const c of s.subagents) out.push({ a: c, user: u.name, sub: true });
    }
    return out;
  }

  private render() {
    const all = this.all();
    const waiting = all.filter((x) => safeState(x.a.state) === 'waiting');
    const busy = all.filter((x) => !['idle', 'waiting'].includes(safeState(x.a.state))).length;
    this.hud.innerHTML = `<b>${this.snap.users.length}</b> people · <b>${all.length}</b> agents · <b>${busy}</b> busy` +
      (waiting.length ? ` · <b class="warn">${waiting.length} waiting</b>` : '');
    const st = this.snap.stats;
    if (st) {
      const tier = tierFor(st.budgets.day > 0 ? st.day.burnt / st.budgets.day : 0);
      this.burnEl.innerHTML = `🔥 <b>${fmtTokens(st.day.burnt)}</b> today <span style="color:${tier.color}">${tier.label}</span>`;
    }
    if (this.tab === 'stats') {
      const html = renderStats(st, this.period);
      if (html !== this.statsHtml) { this.statsHtml = html; this.statsEl.innerHTML = html; } // keep scroll/hover stable
    }
    document.title = waiting.length ? `(${waiting.length}!) Agent World` : 'Agent World';

    this.banner.hidden = !waiting.length;
    this.banner.innerHTML = waiting.map(({ a, user, sub }) =>
      `<button data-key="${esc(a.key)}"><span class="bang">!</span> <b>${esc(user)}</b>'s ${esc(a.agent)}${sub ? ' subagent' : ''} needs permission` +
      `${a.tool ? ` · <code>${esc(a.tool)}</code>` : ''} · ${this.ago(a.stateSince)} · <i>${esc(this.beg(a.key))}</i></button>`).join('');
    for (const k of this.begs.keys()) if (!waiting.some((w) => w.a.key === k)) this.begs.delete(k);

    this.board.innerHTML = this.snap.users.map((u) => `
      <section>
        <h3>${esc(u.name)}</h3>
        ${u.sessions.length ? '' : '<p class="muted">away</p>'}
        <ul>${u.sessions.map((s) => this.row(s, false) + s.subagents.map((c) => this.row(c, true)).join('')).join('')}</ul>
      </section>`).join('') || '<p class="muted">No agents yet.</p>';

    if (this.tipKey) {
      const hit = all.find((x) => x.a.key === this.tipKey);
      if (hit) this.tip.innerHTML = this.tipHtml(hit.a, hit.user, hit.sub);
    }
  }

  /** A stable joke per waiting agent (so the banner doesn't flicker every second). */
  private beg(key: string) {
    let b = this.begs.get(key);
    if (!b) { b = pick(BEGS); this.begs.set(key, b); }
    return b;
  }

  private row(a: AgentView, sub: boolean) {
    const st = safeState(a.state);
    return `<li class="${sub ? 'sub' : ''}"><span class="dot s-${st}"></span><span class="st s-${st}" title="${LABEL[st]}">${VIBE[st]}</span>
      <span class="who">${sub ? '↳ subagent' : esc(a.agent)}</span>
      <span class="what">${esc(a.repo ?? '—')}${a.tool ? ` · ${esc(a.tool)}` : ''}</span>
      <span class="t">${this.ago(a.stateSince)}</span>${workChips(a) ? `<span class="work">${workChips(a)}${a.pr?.title ?? a.issue?.title ? ` <span class="muted">${esc(a.pr?.title ?? a.issue?.title)}</span>` : ''}</span>` : ''}</li>`;
  }

  private tipHtml(a: AgentView, user: string, sub: boolean) {
    const st = safeState(a.state);
    return `<div class="tt-head"><b>${esc(user)}</b> · ${esc(a.agent)}${sub ? ' <i>subagent</i>' : ''}</div>
      <div><span class="k">repo</span> ${esc(a.repo ?? '—')}</div>
      ${a.branch ? `<div><span class="k">branch</span> <code>${esc(a.branch)}</code></div>` : ''}
      ${a.issue ? `<div><span class="k">issue</span> <b>${esc(a.issue.key)}</b>${a.issue.title ? ` ${esc(a.issue.title)}` : ''}${a.issue.state ? ` <span class="muted">· ${esc(a.issue.state)}</span>` : ''}</div>` : ''}
      ${a.pr ? `<div><span class="k">PR</span> <b>#${esc(a.pr.number)}</b>${a.pr.title ? ` ${esc(a.pr.title)}` : ''} <span class="pr-${esc(a.pr.state ?? 'open')}">· ${esc(a.pr.state ?? 'open')}</span></div>` : ''}
      <div><span class="k">state</span> <span class="s-${st}">${LABEL[st]}</span> <span class="muted">· ${VIBE[st]}</span></div>
      <div><span class="k">tool</span> ${esc(a.tool ?? '—')}${a.file ? ` · ${esc(a.file)}` : ''}</div>
      <div><span class="k">for</span> ${this.ago(a.stateSince)}</div>`;
  }

  hover(info: { view: AgentView; user: string; isSub: boolean } | null, ev?: PointerEvent) {
    if (!info) { this.tip.hidden = true; this.tipKey = null; return; }
    this.tipKey = info.view.key;
    this.tip.innerHTML = this.tipHtml(info.view, info.user, info.isSub);
    this.tip.hidden = false;
    if (ev) {
      this.tip.style.left = `${Math.min(ev.clientX + 14, window.innerWidth - 240)}px`;
      this.tip.style.top = `${ev.clientY + 14}px`;
    }
  }
}
