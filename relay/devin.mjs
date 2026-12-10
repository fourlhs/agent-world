// Devin (Cognition) sessions on the island. Devin runs in the cloud, so there is
// no hook to install: the relay polls the Devin v3 API and turns each session's
// status into the same whitelisted events the hooks send.
//
// Privacy: from each Devin session we read ONLY session_id, status,
// status_detail, user_id, is_archived and updated_at. Titles (which are usually
// the prompt), structured output, PR URLs, tags, repos and everything else are
// never read into an event. test/devin.test.mjs proves this.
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
  constructor({ apiKey, orgId, ingest, touch, users = new Map(), defaultUser = '', fetch = globalThis.fetch,
    now = () => Date.now(), log = console.error, intervalMs = 15_000, base = 'https://api.devin.ai' }) {
    Object.assign(this, { apiKey, orgId, ingest, touch, users, defaultUser, fetch, now, log, intervalMs, base });
    this.seen = new Map(); // session id -> { user, activity }
    this.failures = 0;
    this.announced = new Set(); // unmapped user ids already logged
    this.useFilter = true;
  }

  start() {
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
    const url = new URL(`/v3/organizations/${encodeURIComponent(this.orgId)}/sessions`, this.base);
    url.searchParams.set('first', '100');
    if (this.useFilter) url.searchParams.set('updated_after', String(Math.floor((this.now() - RECENT_MS) / 1000)));
    const res = await this.fetch(url, { headers: { authorization: `Bearer ${this.apiKey}` } });
    if (res.status === 400 || res.status === 422) {
      if (this.useFilter) { this.useFilter = false; return this._list(); } // filter encoding not accepted: list unfiltered
    }
    if (!res.ok) throw new Error(`Devin API ${res.status}`);
    const body = await res.json();
    return Array.isArray(body?.items) ? body.items : [];
  }

  async poll() {
    let items;
    try { items = await this._list(); this.failures = 0; }
    catch (err) {
      this.failures++;
      if (this.failures === 1 || this.failures % 20 === 0) this.log(`devin: ${err.message}`);
      return;
    }
    const t = this.now();
    for (const s of items) {
      if (!s || typeof s !== 'object' || typeof s.session_id !== 'string') continue;
      const raw = s.session_id.replace(ID_SAFE, '').slice(0, 120);
      if (!raw) continue;
      const id = raw.startsWith('devin-') ? raw : `devin-${raw}`;
      const user = this._userFor(s.user_id);
      const activity = devinActivity(s);
      const prev = this.seen.get(id);

      if (!prev) {
        const updated = Number(s.updated_at) < 1e12 ? Number(s.updated_at) * 1000 : Number(s.updated_at);
        if (activity === 'gone' || activity === 'idle' && !(t - updated < RECENT_MS)) continue;
        this.seen.set(id, { user, activity });
        this._emit(user, id, 'SessionStart');
        if (activity !== 'idle') this._emit(user, id, EVENT_FOR[activity]);
        continue;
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

  _emit(user, id, event) {
    const e = { user, machine: 'devin-cloud', agent: 'devin', session_id: id, event, ts: this.now() };
    if (event === 'PreToolUse' || event === 'PermissionRequest') e.tool = 'Devin';
    this.ingest(e);
  }
}
