// Devin (Cognition) sessions on the island. Devin runs in the cloud, so there is
// no hook to install: the relay polls the Devin v3 API and turns each session's
// status into the same whitelisted events the hooks send.
//
// Privacy: from each Devin session we read ONLY session_id, status,
// status_detail, user_id, is_archived and updated_at. Titles (which are usually
// the prompt), structured output, PR URLs, tags, repos and everything else are
// never read into an event. test/devin.test.mjs proves this.
// With shareWork on (AGENT_OFFICE_SHARE_WORK=1 on the relay) it ALSO reads the session's
// pull request links (-> owner/repo + PR number) and pulls a Linear-style issue key
// (ABC-123) out of the title. The title itself is still never sent anywhere.
//
// Env (on the relay):
//   DEVIN_API_KEY   cog_... service user key with ViewOrgSessions
//   DEVIN_ORG_ID    your org id (Settings > Devin API shows it)
//   DEVIN_USERS     optional "devin-user-id=alice,other-id=bob" -> put a session at that person's desk
//   DEVIN_DEFAULT_USER  put ALL unmapped sessions at one desk with this name. Unset (default): every
//                       Devin account gets its own desk "devin-<last 4 of its user id>", and the relay logs
//                       each new user id once so you can map it in DEVIN_USERS.
//   DEVIN_POLL_SECONDS  default 15

const ID_SAFE = /[^A-Za-z0-9._:@+\-]/g;
const RECENT_MS = 2 * 3600 * 1000; // ignore sessions untouched for 2h when we first see them

/** working | waiting | idle | gone, from the two status fields only. */
export function devinActivity(s) {
  if (s.is_archived === true) return 'gone';
  const st = s.status, d = s.status_detail;
  if (st === 'exit' || st === 'error') return 'gone';
  if (st === 'suspended') return 'idle';
  if (st === 'running') {
    if (d === 'waiting_for_user' || d === 'waiting_for_approval') return 'waiting';
    if (d === 'finished') return 'idle';
    return 'working';
  }
  return 'working'; // new, claimed, resuming
}

/**
 * One diagnostic line about the API's answer, logged once: counts, field NAMES, status values and
 * timestamps only. Never titles or any other value.
 */
export function describeResponse(body, items, pages, now) {
  const safe = (v) => String(v).replace(/[^a-z_]/gi, '').slice(0, 40);
  const keys = body && typeof body === 'object' ? Object.keys(body).map(safe).join(',') : typeof body;
  const itemKeys = items[0] && typeof items[0] === 'object' ? Object.keys(items[0]).map(safe).join(',') : '-';
  const statuses = {};
  let newest = 0, withUser = 0;
  for (const s of items) {
    const k = `${safe(s?.status)}/${safe(s?.status_detail)}`;
    statuses[k] = (statuses[k] || 0) + 1;
    const u = Number(s?.updated_at);
    if (u) newest = Math.max(newest, u < 1e12 ? u * 1000 : u);
    if (typeof s?.user_id === 'string' && s.user_id) withUser++;
  }
  const ago = newest ? `${Math.round((now - newest) / 60000)} min ago` : 'n/a';
  return `devin: API ok. response [${keys}], ${items.length} sessions over ${pages} page(s), newest update ${ago}, ${withUser} with user_id, statuses ${JSON.stringify(statuses)}, session fields [${itemKeys}]`;
}

import { issueKey, parsePrUrl } from './work.mjs';

/** PR + issue key of a Devin session (only called with shareWork on). Never returns the title. */
export function devinWork(s) {
  const out = {};
  const lists = [s?.pull_requests, s?.pull_request ? [s.pull_request] : null].filter(Array.isArray);
  for (const list of lists) for (const p of list) {
    const pr = parsePrUrl(typeof p === 'string' ? p : p?.pr_url ?? p?.url ?? p?.html_url);
    if (pr) { Object.assign(out, pr); break; }
  }
  const key = issueKey(typeof s?.title === 'string' ? s.title : undefined)
    ?? (Array.isArray(s?.tags) ? s.tags.map((t) => issueKey(typeof t === 'string' ? t : undefined)).find(Boolean) : undefined);
  if (key) out.issue = key;
  return out;
}

const EVENT_FOR = { working: 'PreToolUse', waiting: 'PermissionRequest', idle: 'Stop', gone: 'SessionEnd' };

export function parseUserMap(str = '') {
  const map = new Map();
  for (const pair of String(str).split(',')) {
    const i = pair.indexOf('=');
    if (i > 0) map.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return map;
}

export class DevinPoller {
  constructor({ apiKey, orgId, ingest, touch, annotate = null, shareWork = false, users = new Map(), defaultUser = '', fetch = globalThis.fetch,
    now = () => Date.now(), log = console.error, intervalMs = 15_000, base = 'https://api.devin.ai' }) {
    Object.assign(this, { apiKey, orgId, ingest, touch, annotate, shareWork, users, defaultUser, fetch, now, log, intervalMs, base });
    this.seen = new Map(); // session id -> { user, activity }
    this.failures = 0;
    this.announced = new Set(); // unmapped user ids already logged
    // The updated_after filter is opt-in: in practice it hid every session, and we page through anyway.
    this.useFilter = false;
    this.sawSessions = false;
  }

  start() {
    this.log(`devin: polling every ${Math.round(this.intervalMs / 1000)} s`);
    this.whoami();
    const loop = async () => {
      await this.poll();
      // Back off on errors (rate limits, bad key) up to 5 minutes.
      const wait = Math.min(this.intervalMs * 2 ** Math.min(this.failures, 5), 300_000);
      this.timer = setTimeout(loop, wait);
      this.timer.unref?.();
    };
    loop();
    return this;
  }

  stop() { clearTimeout(this.timer); }

  async _list() {
    // Follow every page: we can't rely on the API's sort order or on the filter being honoured.
    const items = [];
    let after = null, pages = 0, first;
    for (;;) {
      const url = new URL(`/v3/organizations/${encodeURIComponent(this.orgId)}/sessions`, this.base);
      url.searchParams.set('first', '200');
      if (after) url.searchParams.set('after', after);
      if (this.useFilter) url.searchParams.set('updated_after', String(Math.floor((this.now() - RECENT_MS) / 1000)));
      // Never hang: a stuck request would silently stop the whole poll loop.
      const res = await this.fetch(url, { headers: { authorization: `Bearer ${this.apiKey}` }, signal: AbortSignal.timeout(10_000) });
      if ((res.status === 400 || res.status === 422) && this.useFilter && pages === 0) {
        this.useFilter = false; // filter encoding not accepted: list unfiltered
        continue;
      }
      if (!res.ok) throw new Error(`Devin API ${res.status}`);
      const body = await res.json();
      first ??= body;
      if (Array.isArray(body?.items)) items.push(...body.items);
      after = body?.has_next_page && typeof body.end_cursor === 'string' && body.end_cursor ? body.end_cursor : null;
      pages++;
      if (!after || pages >= 10) break;
    }
    // Describe the answer once at start, and once more the first time sessions show up.
    if (!this.described || (!this.sawSessions && items.length)) {
      this.described = true;
      this.sawSessions ||= items.length > 0;
      this.log(describeResponse(first, items, pages, this.now()));
    }
    return items;
  }

  async poll() {
    let items;
    try { items = await this._list(); this.failures = 0; }
    catch (err) {
      this.failures++;
      if (this.failures === 1 || this.failures % 20 === 0) this.log(`devin: ${err.name === 'TimeoutError' ? 'Devin API did not answer within 10 s' : err.message}${err.cause?.code ? ` (${err.cause.code})` : ''}`);
      return;
    }
    const t = this.now();
    for (const s of items) {
      if (!s || typeof s !== 'object' || typeof s.session_id !== 'string') continue;
      const raw = s.session_id.replace(ID_SAFE, '').slice(0, 120);
      if (!raw) continue;
      const id = raw.startsWith('devin-') ? raw : `devin-${raw}`;
      const activity = devinActivity(s);
      const prev = this.seen.get(id);

      if (!prev) {
        const updated = Number(s.updated_at) < 1e12 ? Number(s.updated_at) * 1000 : Number(s.updated_at);
        if (activity === 'gone' || activity === 'idle' && !(t - updated < RECENT_MS)) continue;
        const user = this._userFor(s.user_id); // only now: logs name accounts that actually appear
        const work = this.shareWork ? devinWork(s) : {};
        this.seen.set(id, { user, activity, work: JSON.stringify(work) });
        this._emit(user, id, 'SessionStart', work);
        if (activity !== 'idle') this._emit(user, id, EVENT_FOR[activity]);
        continue;
      }
      if (this.shareWork && activity !== 'gone') {
        const work = devinWork(s);
        const sig = JSON.stringify(work);
        if (sig !== prev.work) { prev.work = sig; this.annotate?.(`${prev.user}|${id}`, work); }
      }
      if (prev.activity !== activity) {
        prev.activity = activity;
        this._emit(prev.user, id, EVENT_FOR[activity]);
        if (activity === 'gone') this.seen.delete(id);
      } else if (activity === 'working' || activity === 'waiting') {
        this.touch?.(`${prev.user}|${id}`); // still busy: keep it from expiring, without recounting
      }
    }
  }

  /** Log which Devin account a personal token belongs to (its id only; never name or email). */
  async whoami() {
    try {
      const res = await this.fetch(new URL('/v3/self', this.base), { headers: { authorization: `Bearer ${this.apiKey}` }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return;
      const b = await res.json();
      const raw = [b?.user_id, b?.id, b?.user?.id, b?.user?.user_id].find((v) => typeof v === 'string' && v);
      const uid = raw ? raw.replace(ID_SAFE, '').slice(0, 120) : '';
      if (!uid) return;
      const desk = this.users.get(uid) || this.defaultUser || `devin-${uid.slice(-4)}`;
      this.log(`devin: this API token belongs to Devin user ${uid} -> desk "${desk}" (that's whoever created the token)`);
    } catch { /* optional nicety */ }
  }

  /** Desk name for a Devin user id: DEVIN_USERS mapping, else one shared desk, else "devin-<last4>". */
  _userFor(userId) {
    const uid = typeof userId === 'string' ? userId.replace(ID_SAFE, '').slice(0, 120) : '';
    const mapped = this.users.get(uid);
    if (mapped) return mapped;
    if (this.defaultUser) return this.defaultUser;
    if (!uid) return 'devin'; // e.g. sessions started by a service user / automation
    if (!this.announced.has(uid)) {
      this.announced.add(uid);
      this.log(`devin: new Devin user ${uid} -> desk "devin-${uid.slice(-4)}". To rename: DEVIN_USERS=${uid}=<name>`);
    }
    return `devin-${uid.slice(-4)}`;
  }

  _emit(user, id, event, work = {}) {
    const e = { user, machine: 'devin-cloud', agent: 'devin', session_id: id, event, ts: this.now(), ...work };
    if (event === 'PreToolUse' || event === 'PermissionRequest') e.tool = 'Devin';
    this.ingest(e);
  }
}
