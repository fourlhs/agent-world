// What each agent is working on: Linear issue + GitHub pull request, looked up by the relay.
//
// Sessions carry (opt-in, see hooks/report.mjs `shareWork` and DevinPoller `shareWork`)
// a branch name, a GitHub "owner/repo", sometimes a PR number or an issue key. From
// those the relay asks GitHub for the PR (number, title, state, link) and Linear for
// the issue (key, title, state, link). Results are cached; lookups never block an
// event: the first snapshot shows what is known, and a fresh snapshot is broadcast
// when a lookup lands.
//
// Env (on the relay, all optional):
//   GITHUB_TOKEN    read-only token (fine-grained: Pull requests: read on your repos)
//   LINEAR_API_KEY  Linear personal API key (read)
// Without them the page still shows the branch and the issue key parsed from it.

import { BRANCH_RE, GH_REPO_RE, ISSUE_KEY_RE } from './state.mjs';

const PR_TTL_MS = 60_000;
const ISSUE_TTL_MS = 120_000;
const MAX_CACHE = 1000;
const TEXT_MAX = 140;

/** First Linear-style key (ABC-123) in a branch name or text, upper-cased; else undefined. */
export function issueKey(text) {
  if (typeof text !== 'string') return undefined;
  const m = text.match(/(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,9}-\d{1,7})(?![A-Za-z0-9])/);
  const k = m && m[1].toUpperCase();
  return k && ISSUE_KEY_RE.test(k) ? k : undefined;
}

/** { gh_repo, pr } from a github.com pull request URL, else undefined. */
export function parsePrUrl(url) {
  if (typeof url !== 'string') return undefined;
  const m = url.match(/^https:\/\/github\.com\/([A-Za-z0-9._-]{1,100})\/([A-Za-z0-9._-]{1,100})\/pull\/(\d{1,8})(?:[\/?#].*)?$/);
  if (!m) return undefined;
  return { gh_repo: `${m[1]}/${m[2]}`, pr: Number(m[3]) };
}

const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, TEXT_MAX) : undefined);
const httpsUrl = (v, host) => {
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === host ? u.href : undefined; } catch { return undefined; }
};

export class WorkLookup {
  constructor({ githubToken = '', linearKey = '', fetch = globalThis.fetch, now = () => Date.now(), log = console.error, onUpdate = () => {} } = {}) {
    Object.assign(this, { githubToken, linearKey, fetch, now, log, onUpdate });
    this.cache = new Map(); // key -> { t, v (undefined = not loaded yet, null = none), pending }
    this.warned = new Set();
    this.updateTimer = null;
  }

  get enabled() { return Boolean(this.githubToken || this.linearKey); }

  /** Extra fields for one session in the snapshot: { branch, pr, issue }. */
  decorate(s) {
    const gh = typeof s.gh_repo === 'string' && GH_REPO_RE.test(s.gh_repo) ? s.gh_repo : null;
    const ownBranch = typeof s.branch === 'string' && BRANCH_RE.test(s.branch) ? s.branch : null;
    let pr = null;
    if (gh && Number.isSafeInteger(s.pr)) {
      const fallback = { number: s.pr, url: `https://github.com/${gh}/pull/${s.pr}` };
      pr = (this.githubToken && this._get(`pr:${gh}#${s.pr}`, PR_TTL_MS, () => this._prByNumber(gh, s.pr))) || fallback;
    } else if (gh && ownBranch && this.githubToken) {
      pr = this._get(`br:${gh}:${ownBranch}`, PR_TTL_MS, () => this._prByBranch(gh, ownBranch)) || null;
    }
    const branch = ownBranch ?? pr?.branch ?? null;
    const key = (typeof s.issue === 'string' && ISSUE_KEY_RE.test(s.issue) ? s.issue : undefined) ?? issueKey(branch) ?? issueKey(pr?.title);
    let issue = null;
    if (key) {
      if (this.linearKey) {
        const v = this._get(`li:${key}`, ISSUE_TTL_MS, () => this._linear(key));
        issue = v === undefined ? { key } : v; // null: Linear says no such issue (e.g. "fix-123" in a branch)
      } else issue = { key };
    }
    return { branch, pr, issue };
  }

  /** Cached value for key; starts a background refresh when missing or stale. */
  _get(key, ttl, load) {
    const t = this.now();
    const c = this.cache.get(key);
    if (c && (c.pending || t - c.t < ttl)) return c.v;
    const entry = { t, v: c?.v, pending: true };
    this.cache.delete(key);
    this.cache.set(key, entry);
    if (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    Promise.resolve().then(load).then((v) => {
      entry.pending = false; entry.t = this.now();
      const before = JSON.stringify(entry.v ?? null);
      entry.v = v ?? null;
      if (JSON.stringify(entry.v) !== before || c === undefined) this._changed();
    }, (err) => {
      entry.pending = false; entry.t = this.now();
      this._warn(String(err?.name === 'TimeoutError' ? 'timeout' : err?.message || err));
    });
    return entry.v;
  }

  _changed() {
    if (this.updateTimer) return;
    this.updateTimer = setTimeout(() => { this.updateTimer = null; this.onUpdate(); }, 300);
    this.updateTimer.unref?.();
  }

  _warn(msg) {
    if (this.warned.has(msg)) return;
    this.warned.add(msg);
    this.log(`work: ${msg}`);
  }

  async _github(pathAndQuery) {
    const res = await this.fetch(new URL(pathAndQuery, 'https://api.github.com'), {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${this.githubToken}`, 'user-agent': 'agent-world', 'x-github-api-version': '2022-11-28' },
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub API ${res.status}${res.status === 401 || res.status === 403 ? ' (check GITHUB_TOKEN and its repo access)' : ''}`);
    return res.json();
  }

  _pr(p) {
    if (!p || typeof p !== 'object' || !Number.isSafeInteger(p.number)) return null;
    const branch = typeof p.head?.ref === 'string' && BRANCH_RE.test(p.head.ref) ? p.head.ref : undefined;
    return {
      number: p.number,
      title: text(p.title),
      url: httpsUrl(p.html_url, 'github.com'),
      state: p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : p.draft ? 'draft' : 'open',
      branch,
    };
  }

  async _prByNumber(gh, n) { return this._pr(await this._github(`/repos/${gh}/pulls/${n}`)); }

  async _prByBranch(gh, branch) {
    const owner = gh.split('/')[0];
    const q = new URLSearchParams({ head: `${owner}:${branch}`, state: 'all', per_page: '5', sort: 'updated', direction: 'desc' });
    const list = await this._github(`/repos/${gh}/pulls?${q}`);
    if (!Array.isArray(list) || !list.length) return null;
    return this._pr(list.find((p) => p.state === 'open') ?? list[0]);
  }

  async _linear(key) {
    const res = await this.fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: this.linearKey },
      body: JSON.stringify({ query: 'query($id:String!){issue(id:$id){identifier title url state{name}}}', variables: { id: key } }),
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 401 || res.status === 403) throw new Error(`Linear API ${res.status} (check LINEAR_API_KEY)`);
    if (!res.ok && res.status !== 400) throw new Error(`Linear API ${res.status}`);
    const body = await res.json().catch(() => null);
    const i = body?.data?.issue;
    if (!i || typeof i.identifier !== 'string' || !ISSUE_KEY_RE.test(i.identifier)) return null; // not found
    return { key: i.identifier, title: text(i.title), url: httpsUrl(i.url, 'linear.app'), state: text(i.state?.name) };
  }
}
