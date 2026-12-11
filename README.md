# Agent World

One page that shows every AI coding agent on the team as a little character at its owner's desk: who is
typing, reading, running commands, thinking, idle, and above all **who is waiting on a permission prompt**.

```
Claude Code / Codex hooks ──► hooks/report.mjs ──POST /event──► server.mjs (relay, in-memory) ──ws──► page
                              (whitelist only)                   :4545                               /
```

Status: Claude Code hook + relay + **pixel-art island office** (Phaser, all art generated in code). Codex hooks are next.

What you see: snowy mountains, a sea with a sailboat, gulls and a lighthouse, a beach, and one desk per person. Every
agent session is a little human at a PC whose **screen shows what it's doing** (green terminal text, scrolling code,
documents, a flashing red screen when it's waiting on you). Subagents wear hard hats: they pop out next to their
parent, walk to the **Workshop**, work at a console, then walk back and vanish. Day/night follows your local clock.
Hover anyone for details. Press **B** for the plain board view.

**Play around:** you're the little human in the yellow cap. **WASD/arrows** walk (or click the ground),
**space** waves (anyone nearby waves back), **Z** zooms in and follows you. Click an agent and it tells you what
it's up to; click the sea, pond, trees, rocks, boat, lighthouse or sky for little surprises. All of this is
local to your browser: nothing is sent to the relay or the agents.

| URL option | what it does |
|---|---|
| `?demo` / `?demo=4` | adds fake teammates so you can see a busy office |
| `?time=21` | force the hour (0-23.99) to preview sunset / night |

## Run it (on the machine that hosts the office)

```bash
npm install
npm run build        # builds the page into web/dist
npm start            # relay on http://localhost:4545 (env: AGENT_OFFICE_PORT, AGENT_OFFICE_HOST, AGENT_OFFICE_TOKEN)
```

Open http://localhost:4545. `GET /state` returns the JSON snapshot. `npm run dev` runs the page with hot reload (it proxies to the relay).

## Install for a teammate (< 2 min)

Needs Node 18+ (for built-in `fetch`). The hook is registered by absolute path, so keep the clone where it is
(if you move it, re-run `node install.mjs`). A teammate only needs the clone for the hook: no `npm install` needed.

```bash
git clone https://github.com/fourlhs/agent-world.git && cd agent-world
node install.mjs --user <your-name> --url http://<office-host>:4545 [--token <shared-token>]
```

This will:
1. write `~/.agent-office.json` (`{ user, url, token?, hideFiles? }`),
2. back up `~/.claude/settings.json` to `settings.json.agent-office-backup-<timestamp>`,
3. merge one hook handler per event into it. It's idempotent, so re-running is safe, and your own hooks are kept.

Claude Code usually picks the hooks up live. If it doesn't, open `/hooks` once or start a new session.
Environment variables override the config file: `AGENT_OFFICE_URL`, `AGENT_OFFICE_USER`, `AGENT_OFFICE_MACHINE`, `AGENT_OFFICE_TOKEN`, `AGENT_OFFICE_HIDE_FILES`.

## Uninstall

```bash
node uninstall.mjs           # removes only agent-office hooks (backs up first), leaves everything else
node uninstall.mjs --purge   # also deletes ~/.agent-office.json
```

## Privacy guarantees

Coding agents often touch confidential material (client documents, contracts, internal code), so the hook is
built as a whitelist, never a blacklist.
The **only** thing that leaves your machine is this object:

| field | example | where it comes from |
|---|---|---|
| `user` | `alice` | your config |
| `machine` | `alice-laptop` | hostname (or config) |
| `agent` | `claude` / `codex` / `sdk` | which tool fired the hook |
| `session_id` / `parent_session_id` | random ids | agent session / subagent ids |
| `event` | `PreToolUse` | hook event name (normalized) |
| `tool` | `Edit`, `Bash` | tool **name** only (anything unusual becomes `other`) |
| `repo` | `acme-app` | **basename** of the git root, if any |
| `file_basename` | `invoice.ts` | **basename** of the one file being read/edited (`file_path` or patch header only) |
| `branch` / `gh_repo` | `alice/eng-42-retry`, `acme/api` | **only with `--share-work`** (off by default): git branch + GitHub origin, see [Linear + GitHub](#linear--github-what-is-each-agent-working-on) |
| `tokens` | `{in, out, cache_read, cache_write}` | four **integers** on `Stop` / `SubagentStop` / `SessionEnd` only (see below) |
| `ts` | `1765...` | timestamp |

**Never sent:** prompts, assistant messages, tool inputs (commands, search patterns, URLs, edit strings), tool
outputs, file contents, diffs/patch bodies, transcript paths, `cwd`, any full path, directory names other than the
repo root's name. Every string is also stripped to a safe charset and length-capped. The relay rejects any
value that looks like a path and drops unknown fields.

`test/whitelist.test.mjs` proves this. It feeds realistic Claude Code and Codex payloads stuffed with `SECRET_*`
markers (prompt, command, file content, old/new edit strings, tool output, patch body, client folder names) through
both `buildEvent()` and the **real hook process making a real HTTP POST**. It then asserts that no marker reaches the
wire and that only whitelisted keys are present. Run `npm test`.

**Token counts:** at the end of each turn the hook reads the session transcript **locally**, sums the `usage`
numbers of the assistant messages (once per message id) and sends only those four integers. The transcript text and
its path never leave the machine. The whitelist test includes a transcript stuffed with secrets and asserts that only
the expected numbers come out. Codex counts are not read yet (phase 2).

**Hide file names:** if even a basename like `CLIENT_bill_of_lading.pdf` is too much, turn file names off. Either
per laptop (they never leave the machine) or on the relay (enforced for everyone, whatever their hook sends):

```bash
node install.mjs --hide-files              # this laptop: never send file names (--show-files to undo)
AGENT_OFFICE_HIDE_FILES=1 npm start        # relay: drop file names from every event
```

Agents still show what they're doing (reading, editing, running commands), just without the file. Repo names
(the git root's folder name) are still sent; name repos accordingly.

The hook never blocks or breaks your agent. It's registered `async` (except `SessionEnd`), POSTs with a 300 ms
timeout, has a 1.5 s hard deadline, prints nothing, and always exits 0.

## Sharing with teammates over Tailscale

No cloud, no deploy. The relay already listens on `0.0.0.0:4545`.

1. Host and teammates join the same tailnet.
2. Host runs `npm start`, ideally with a token: `AGENT_OFFICE_TOKEN=<secret> npm start`.
3. Teammates run `node install.mjs --user <name> --url http://<host-machine-name>:4545 --token <secret>`.
   (`<host-machine-name>` is the MagicDNS name, e.g. `office-box`, or the 100.x address.)
4. Everyone opens `http://<host-machine-name>:4545`.

Notes: the token protects `POST /event`. To also lock the page, set `AGENT_OFFICE_PASSWORD` (see below).
Don't use `tailscale funnel` without it. On Windows you may need to allow inbound TCP 4545 for the Tailscale
interface in Windows Firewall.

## Login

Set `AGENT_OFFICE_PASSWORD=<team password>` and the page, `/state`, `/stats`, the websocket and the built assets
all require a login. Visitors get a small login page; the right password sets a signed, `HttpOnly`,
`SameSite=Lax` cookie valid for 30 days (also `Secure` over https). Details:

- One shared team password, no accounts. Changing it logs everyone out.
- 8 wrong guesses per IP lock that IP out for 15 minutes (`429`).
- Websockets from other sites are refused (Origin check).
- `/healthz` stays open for uptime checks. `/logout` clears the cookie.
- Hooks don't log in: `POST /event` uses `AGENT_OFFICE_TOKEN` as before. **Public deploy = set both.**
- Behind a proxy that terminates https (Fly, Render, nginx) also set `AGENT_OFFICE_TRUST_PROXY=1`, so the
  cookie gets `Secure` and the brute-force brake sees real client IPs. The Docker image sets it already.

Without a password the page is open, as before (fine on a tailnet).

## Deploy

The office only works while the relay runs, so host it on something that stays on.

### Railway (easiest: all clicks, about $5/month)

1. On [railway.com](https://railway.com), sign in with GitHub, **New Project → Deploy from GitHub repo**, pick your
   fork/clone of this repo. Railway builds the `Dockerfile`.
2. In the service: **Variables**: `AGENT_OFFICE_PASSWORD`, `AGENT_OFFICE_TOKEN` (long random), optionally
   `AGENT_OFFICE_HIDE_FILES=1`, and `RAILWAY_RUN_UID=0` (lets the app write to the volume).
3. Right-click the service → **Attach volume**, mount path `/data` (keeps the stats across deploys).
4. **Settings → Networking → Generate Domain**. Open it, log in, then on every laptop:
   `node install.mjs --user <name> --url https://<your-app>.up.railway.app --token <token>`.

Pushing to the repo redeploys. Keep it at one replica (live state is in memory).

### Fly.io (cheapest, about $2–3/month, needs the `flyctl` CLI)

One small always-on machine plus a 1 GB volume for the stats. `Dockerfile` and `fly.toml` are in the repo.

```bash
# once: install flyctl (https://fly.io/docs/flyctl/install/) and `fly auth signup` or `fly auth login`
# edit fly.toml: set `app` to a unique name and `primary_region` to one near you
fly launch --no-deploy --copy-config          # registers the app, keeps our fly.toml
fly volumes create agent_world_data --size 1  # stats.json lives here
fly secrets set AGENT_OFFICE_PASSWORD='<team password>' AGENT_OFFICE_TOKEN='<long random token>'
fly deploy
```

Then open `https://<app>.fly.dev`, and every teammate (re)runs:

```bash
node install.mjs --user <name> --url https://<app>.fly.dev --token '<long random token>'
```

Updates later are just `git pull && fly deploy`. Generate a token with
`node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.

Keep it at one machine (`fly scale count 1`): live state is in memory, so two machines would each see half the
agents.

### Any Docker host

```bash
docker build -t agent-world .
docker run -d --restart unless-stopped -p 8080:8080 -v agent-world-data:/data \
  -e AGENT_OFFICE_PASSWORD='<team password>' -e AGENT_OFFICE_TOKEN='<token>' agent-world
```

Put it behind https (Caddy, nginx, a platform's proxy) if it's reachable from the internet.

### A spare machine or small VM on the tailnet (no public URL)

Clone, then `npm install && npm run build && AGENT_OFFICE_TOKEN=<secret> npm start`, and keep it running with
`pm2 start server.mjs --name agent-world` (or a systemd unit / Windows Task Scheduler). Same steps as the
Tailscale section; it just doesn't sleep when your laptop does.

## Devin

Devin runs in Cognition's cloud, so there's nothing to install on a laptop. Instead the relay polls the Devin API
(v3) every 15 s and shows each recent Devin session as a character in a blue shirt.

1. In Devin: **Settings → Devin API → Service users**, create a service user with a role that can view org
   sessions (`ViewOrgSessions`), and create its API key (`cog_...`, shown once). Note your org id.
2. On the relay (Railway → Variables, or env): `DEVIN_API_KEY=cog_...` and `DEVIN_ORG_ID=<org id>`.
One key per Devin **organization** is enough: it sees everyone's sessions.

3. Every Devin account gets its own desk automatically, named `devin-<last 4 of its user id>`. The relay logs each
   new one once (Railway → Deployments → logs), e.g.
   `devin: new Devin user user_8f2a… -> desk "devin-1c9e". To rename: DEVIN_USERS=user_8f2a…=<name>`.
   Set `DEVIN_USERS=<id>=alice,<id>=bob` to rename. Use the same name as that person's `--user` and their Devin
   sessions sit at the same desk as their Claude Code agents. `DEVIN_DEFAULT_USER=devin` instead puts every
   unmapped session at one shared desk. `DEVIN_POLL_SECONDS` changes the pace (default 15).

| Devin status | on the island |
|---|---|
| `running` + `working`, `new`, `claimed`, `resuming` | working |
| `running` + `waiting_for_user` / `waiting_for_approval` | waiting (red screen, banner, counts as a wait) |
| `running` + `finished`, `suspended` | idle |
| `exit`, `error`, archived | leaves |

**Privacy:** from each Devin session the relay reads only `session_id`, `status`, `status_detail`, `user_id`,
`is_archived` and `updated_at`. Titles (usually your prompt), PR links, tags, outputs and URLs are never read
into an event. `test/devin.test.mjs` stuffs every other field with secrets and checks none reach the page.
Devin token / ACU usage isn't on the leaderboard (yet). Note that the API key lives on the relay, so keep it on a
host you trust.

## Linear + GitHub (what is each agent working on?)

Off by default. When it's on, every agent on the board gets its **Linear issue** (key, title, state) and its
**pull request** (number, title, open / draft / merged / closed), with links, plus the **branch** in the hover card.

1. **Each laptop:** `node install.mjs --share-work`. The hook then also sends the current git branch name
   and the GitHub `owner/repo` of `origin`, read from `.git/HEAD` and `.git/config`. Nothing else changes.
2. **The relay (optional, for titles and states):**
   - `GITHUB_TOKEN`: a fine-grained token with *Pull requests: read* on your repos. It finds the PR for each branch.
   - `LINEAR_API_KEY`: a Linear personal API key. It fetches the issue whose key is in the branch name
     (`alice/eng-42-retry-webhooks` gives `ENG-42`; Linear's "copy git branch name" already does this).

   Without these, the board still shows the branch and the issue key.
3. **Devin:** set `AGENT_OFFICE_SHARE_WORK=1` on the relay. It then reads each session's PR link, and the issue key
   from its title (only the key is kept; the title is never sent).

Branch names, issue titles and PR titles can describe client work. Turn this on only for a private, logged-in
office. `test/work.test.mjs` checks that it stays off unless enabled and never sends paths or prompts.

## How states are derived

| state | from |
|---|---|
| idle (z z z, asleep at desk) | `SessionStart`, `Stop`, idle notification |
| thinking | `UserPromptSubmit`, after each `PostToolUse` |
| typing | `PreToolUse` Edit / Write / MultiEdit / NotebookEdit / apply_patch |
| reading | `PreToolUse` Read / Grep / Glob / WebFetch / WebSearch |
| terminal | `PreToolUse` Bash / PowerShell / shell |
| working | any other tool (MCP etc.) |
| **waiting (!)** | permission prompt (`Notification: permission_prompt`, Codex `PermissionRequest`) |

Subagents: Claude Code tags every hook fired inside a subagent with `agent_id`. The hook reports those as session
`<parent>/<agent_id>` with `parent_session_id`, so subagents get their own character next to the parent and
disappear on `SubagentStop`. Sessions that go quiet expire after 30 minutes. `SessionEnd` removes a session immediately.

## Stats, meters and leaderboard

Press **T** (or click the 🔥 counter in the top bar, or the scoreboard on the beach) for the **Stats & tea** tab:

- **Token meters** for today, this ISO week and this month, with a 7-day history. The vibe goes from
  *touching grass* through *locked in* and *cooking* to *COOKED 💀*.
- **Leaderboard** per day/week/month with a roast for each person, plus awards: Main Character (tokens), Yapper
  (prompts), Let Him Cook (edits), Terminally Online (commands), Delegation Era (subagents), Lore Enjoyer (reads),
  Left Them On Read (time agents waited for your approval) and Goblin Mode (activity 00:00 to 05:00).
- **In the world:** a crown floats over the top burner's desk, "+12k 🔥" pops over agents as they burn tokens, and
  the scoreboard on the beach shows today's total.

"Tokens" means input + output + cache reads + cache writes. Cache reads dominate, so the numbers get big fast.
Counters are kept in `data/stats.json` (counts only, per user and period: no repos, files or tools). They survive
restarts: each session reports cumulative totals and the relay only counts growth.

| env | default |
|---|---|
| `AGENT_OFFICE_BUDGET_DAY` / `_WEEK` / `_MONTH` | 50M / 250M / 1B tokens (100% on the meters) |
| `AGENT_OFFICE_DATA` | `./data` |

## Layout

```
hooks/report.mjs        the hook (zero deps, single file)
hooks/config-merge.mjs  install/uninstall merge logic
install.mjs / uninstall.mjs
server.mjs              relay: POST /event, GET /state, GET /ws, static page
relay/state.mjs         validation + state machine (pure, tested)
relay/devin.mjs         Devin cloud sessions via the Devin API (status only)
relay/auth.mjs          optional page login (shared password, signed cookie, brute-force brake)
relay/stats.mjs         day/week/month counters for meters + leaderboard (persisted to data/stats.json)
web/                    Vite + TS + Phaser page (web/src/art = procedural pixel art, web/src/world = scene)
test/                   node --test: whitelist (incl. token counts), codex mapping, relay state, stats, install merge, login
Dockerfile, fly.toml     container + Fly.io deploy
```

## Future steps

- **Codex CLI** (phase 2): register the same script in `~/.codex/hooks.json` (`node report.mjs codex`). The mapping
  is already implemented and tested. Codex has no idle notification, so `Stop`/`Interrupt` mean idle.
  Codex also requires trusting new hooks once via `/hooks`.
- **Claude Agent SDK pipelines**: SDK apps can register the same hooks programmatically and call the reporter with
  agent `sdk`. Those sessions get drawn in a separate "back office" room.
- **`set_status` remote MCP tool**: a tiny MCP server on the relay so a claude.ai chat can post a short status bubble
  ("drafting the Q3 memo") for its user. The status gets the same charset and length limits as everything else.
