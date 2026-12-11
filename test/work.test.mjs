// Linear issue + GitHub PR visibility ("share work"): opt-in on the hook, lookups on the relay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildEvent, gitInfo, githubRepo, loadConfig, FIELDS } from '../hooks/report.mjs';
import { validateEvent } from '../relay/state.mjs';
import { WorkLookup, issueKey, parsePrUrl } from '../relay/work.mjs';
import { devinWork, DevinPoller } from '../relay/devin.mjs';
import { createServer } from '../server.mjs';

function fakeRepo({ branch = 'alice/eng-42-retry-webhooks', origin = 'git@github.com:acme/acme-app.git', worktree = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-git-'));
  const repo = path.join(root, 'acme-app');
  const git = path.join(repo, '.git');
  fs.mkdirSync(path.join(repo, 'src', 'deep'), { recursive: true });
  fs.mkdirSync(git);
  fs.writeFileSync(path.join(git, 'HEAD'), `ref: refs/heads/${branch}\n`);
  fs.writeFileSync(path.join(git, 'config'), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${origin}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);
  if (!worktree) return { root, cwd: path.join(repo, 'src', 'deep') };
  // A linked worktree: .git is a file pointing at .git/worktrees/<name>, which has its own HEAD.
  const wt = path.join(root, 'acme-app-wt');
  const wtGit = path.join(git, 'worktrees', 'wt');
  fs.mkdirSync(wtGit, { recursive: true });
  fs.mkdirSync(wt);
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${wtGit}\n`);
  fs.writeFileSync(path.join(wtGit, 'HEAD'), 'ref: refs/heads/bob/eng-7-worktree\n');
  fs.writeFileSync(path.join(wtGit, 'commondir'), '../..\n');
  return { root, cwd: wt };
}

const raw = (cwd) => ({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd, prompt: 'secret client prompt' });

test('hook: branch + GitHub repo are OFF by default', () => {
  const { cwd } = fakeRepo();
  const ev = buildEvent(raw(cwd), { agent: 'claude', user: 'alice', machine: 'box' });
  assert.equal(ev.branch, undefined);
  assert.equal(ev.gh_repo, undefined);
  assert.equal(loadConfig({}, fs.mkdtempSync(path.join(os.tmpdir(), 'aw-home-'))).shareWork, false);
});

test('hook: shareWork sends the branch and owner/repo, never a path or the prompt', () => {
  const { root, cwd } = fakeRepo();
  const ev = buildEvent(raw(cwd), { agent: 'claude', user: 'alice', machine: 'box', shareWork: true });
  assert.equal(ev.branch, 'alice/eng-42-retry-webhooks');
  assert.equal(ev.gh_repo, 'acme/acme-app');
  for (const k of Object.keys(ev)) assert.ok(FIELDS.includes(k), `unexpected key ${k}`);
  const wire = JSON.stringify(ev);
  assert.ok(!wire.includes(root) && !wire.includes(os.tmpdir()) && !wire.includes('secret'), wire);
  assert.equal(validateEvent(ev).error, undefined);
});

test('hook: worktrees, https remotes, non-GitHub remotes and detached HEAD', () => {
  assert.deepEqual(gitInfo(fakeRepo({ worktree: true }).cwd), { branch: 'bob/eng-7-worktree', gh_repo: 'acme/acme-app' });
  assert.equal(gitInfo(fakeRepo({ origin: 'https://x-token:abc@github.com/acme/api.git' }).cwd).gh_repo, 'acme/api');
  assert.equal(gitInfo(fakeRepo({ origin: 'git@gitlab.com:acme/api.git' }).cwd).gh_repo, undefined);
  const { cwd } = fakeRepo();
  fs.writeFileSync(path.join(cwd, '..', '..', '.git', 'HEAD'), 'a1b2c3d4e5f6\n');
  assert.equal(gitInfo(cwd).branch, undefined);
  assert.deepEqual(gitInfo(os.tmpdir()), gitInfo(os.tmpdir())); // never throws
  assert.deepEqual(gitInfo(undefined), {});
  assert.equal(githubRepo('https://github.com/a/b/../../etc'), undefined);
});

test('hook config: shareWork from ~/.agent-office.json or AGENT_OFFICE_SHARE_WORK', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-home-'));
  assert.equal(loadConfig({ AGENT_OFFICE_SHARE_WORK: '1' }, home).shareWork, true);
  fs.writeFileSync(path.join(home, '.agent-office.json'), JSON.stringify({ shareWork: true }));
  assert.equal(loadConfig({}, home).shareWork, true);
});

test('relay: work fields are validated', () => {
  const base = { user: 'a', machine: 'b', agent: 'claude', session_id: 's', event: 'Stop' };
  assert.equal(validateEvent({ ...base, branch: 'a/b-1', gh_repo: 'o/r', pr: 12, issue: 'ENG-1' }).error, undefined);
  for (const bad of [{ branch: 'a b' }, { branch: '<script>' }, { gh_repo: 'nope' }, { gh_repo: '../x/y' }, { pr: 0 }, { pr: '12' }, { issue: 'eng-1' }]) {
    assert.ok(validateEvent({ ...base, ...bad }).error, JSON.stringify(bad));
  }
});

test('issue keys and PR urls', () => {
  assert.equal(issueKey('alice/eng-42-retry-webhooks'), 'ENG-42');
  assert.equal(issueKey('ENG-7'), 'ENG-7');
  assert.equal(issueKey('devin/1712345678-cleanup'), undefined);
  assert.equal(issueKey('main'), undefined);
  assert.deepEqual(parsePrUrl('https://github.com/acme/api/pull/17'), { gh_repo: 'acme/api', pr: 17 });
  assert.equal(parsePrUrl('https://evil.com/acme/api/pull/17'), undefined);
});

function fakeApis(calls) {
  return async (url, opts = {}) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://api.github.com/repos/acme/api/pulls?')) {
      return Response.json([{ number: 17, title: 'Retry webhooks', html_url: 'https://github.com/acme/api/pull/17', state: 'open', draft: false, merged_at: null, head: { ref: 'alice/eng-42-retry' } }]);
    }
    if (u === 'https://api.github.com/repos/acme/api/pulls/9') {
      return Response.json({ number: 9, title: 'Devin: ENG-50 cleanup', html_url: 'https://github.com/acme/api/pull/9', state: 'closed', merged_at: '2026-01-01', head: { ref: 'devin/eng-50-cleanup' } });
    }
    if (u === 'https://api.linear.app/graphql') {
      const { variables } = JSON.parse(opts.body);
      if (variables.id === 'FIX-1') return Response.json({ data: null, errors: [{ message: 'not found' }] }, { status: 400 });
      return Response.json({ data: { issue: { identifier: variables.id, title: 'Retry failed webhooks', url: `https://linear.app/acme/issue/${variables.id}`, state: { name: 'In Progress' } } } });
    }
    return new Response('nope', { status: 404 });
  };
}

test('lookups: branch -> PR on GitHub and issue on Linear, cached, announced once', async () => {
  const calls = [];
  let updates = 0;
  const w = new WorkLookup({ githubToken: 'gh', linearKey: 'lin', fetch: fakeApis(calls), log: () => {}, onUpdate: () => updates++ });
  const s = { branch: 'alice/eng-42-retry', gh_repo: 'acme/api', pr: null, issue: null };
  assert.deepEqual(w.decorate(s), { branch: 'alice/eng-42-retry', pr: null, issue: { key: 'ENG-42' } }); // nothing loaded yet
  await new Promise((r) => setTimeout(r, 400));
  const d = w.decorate(s);
  assert.equal(d.pr.number, 17);
  assert.equal(d.pr.state, 'open');
  assert.equal(d.issue.title, 'Retry failed webhooks');
  assert.equal(d.issue.state, 'In Progress');
  assert.ok(updates >= 1);
  const n = calls.length;
  w.decorate(s);
  assert.equal(calls.length, n, 'cached');
  assert.ok(calls.some((c) => c.includes('head=acme%3Aalice%2Feng-42-retry')));
});

test('lookups: a Devin PR number fills in branch, state and issue; Linear "not found" hides false keys', async () => {
  const w = new WorkLookup({ githubToken: 'gh', linearKey: 'lin', fetch: fakeApis([]), log: () => {} });
  w.decorate({ gh_repo: 'acme/api', pr: 9 });
  w.decorate({ branch: 'hotfix/fix-1' });
  await new Promise((r) => setTimeout(r, 400));
  const d = w.decorate({ gh_repo: 'acme/api', pr: 9 });
  assert.equal(d.pr.state, 'merged');
  assert.equal(d.branch, 'devin/eng-50-cleanup');
  assert.equal(d.issue.key, 'ENG-50');
  assert.equal(w.decorate({ branch: 'hotfix/fix-1' }).issue, null);
});

test('lookups: without tokens only the branch and its key are shown, and nothing is fetched', () => {
  const calls = [];
  const w = new WorkLookup({ fetch: fakeApis(calls) });
  assert.deepEqual(w.decorate({ branch: 'eng-3-x', gh_repo: 'acme/api' }), { branch: 'eng-3-x', pr: null, issue: { key: 'ENG-3' } });
  assert.deepEqual(w.decorate({ gh_repo: 'acme/api', pr: 4 }).pr, { number: 4, url: 'https://github.com/acme/api/pull/4' });
  assert.equal(calls.length, 0);
});

test('devin: work is read only with shareWork, and the title never leaves', async () => {
  const item = {
    session_id: 'abc', status: 'running', status_detail: 'working', user_id: 'u1', updated_at: Date.now() / 1000,
    title: 'ENG-77 move CLIENT_ACME manifests', pull_requests: [{ pr_url: 'https://github.com/acme/api/pull/31', pr_state: 'open' }],
  };
  assert.deepEqual(devinWork(item), { gh_repo: 'acme/api', pr: 31, issue: 'ENG-77' });
  for (const shareWork of [false, true]) {
    const events = [];
    const p = new DevinPoller({
      apiKey: 'k', orgId: 'o', shareWork, ingest: (e) => events.push(e), log: () => {},
      fetch: async () => Response.json({ items: [item], has_next_page: false }),
    });
    await p.poll();
    const wire = JSON.stringify(events);
    assert.ok(!wire.includes('CLIENT') && !wire.includes('manifest'), wire);
    assert.equal(wire.includes('"pr":31'), shareWork);
  }
});

test('relay end to end: a hook event with a branch shows up in /state with its issue key', async () => {
  const { server } = createServer({ log: () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ev = { user: 'alice', machine: 'box', agent: 'claude', session_id: 's1', event: 'UserPromptSubmit', branch: 'alice/eng-42-x', gh_repo: 'acme/api' };
    assert.equal((await fetch(`${base}/event`, { method: 'POST', body: JSON.stringify(ev) })).status, 204);
    const s = (await (await fetch(`${base}/state`)).json()).users[0].sessions[0];
    assert.equal(s.branch, 'alice/eng-42-x');
    assert.deepEqual(s.issue, { key: 'ENG-42' });
    assert.equal(s.pr, null);
  } finally { server.closeAllConnections?.(); server.close(); }
});
