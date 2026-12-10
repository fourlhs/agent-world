// Hook payload fixtures stuffed with "secrets" that must NEVER reach the relay.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SECRETS = [
  'SECRET_PROMPT', 'SECRET_CMD', 'SECRET_CONTENT', 'SECRET_OLD', 'SECRET_NEW', 'SECRET_OUTPUT',
  'SECRET_ASSISTANT', 'SECRET_NOTIFY', 'SECRET_TRANSCRIPT', 'SECRETCLIENTDIR', 'SECRET_SUBDIR',
  'SECRET_PATCHBODY', 'SECRET_DIFF', 'SECRET_PATTERN', 'SECRET_URL', 'SECRET_TITLE', 'SECRET_ERR',
];

/** Builds a temp tree:  <tmp>/SECRETCLIENTDIR/acme-app/.git  +  .../SECRET_SUBDIR  (cwd) */
export function makeRepo() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-'));
  const repo = path.join(base, 'SECRETCLIENTDIR', 'acme-app');
  const cwd = path.join(repo, 'SECRET_SUBDIR');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, 'SECRET_TRANSCRIPT.jsonl'), transcriptText());
  return { base, repo, cwd };
}

export function claudeFixtures(cwd) {
  const common = {
    session_id: 'sess-1',
    transcript_path: path.join(cwd, 'SECRET_TRANSCRIPT.jsonl'),
    cwd,
    permission_mode: 'default',
  };
  const file = path.join(cwd, 'SECRETCLIENTDIR', 'bill-of-lading.pdf');
  return [
    { ...common, hook_event_name: 'SessionStart', source: 'startup', model: 'x' },
    { ...common, hook_event_name: 'UserPromptSubmit', prompt: 'SECRET_PROMPT summarize the manifest' },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_use_id: 't1', tool_input: { file_path: file } },
    { ...common, hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: file }, tool_response: { content: 'SECRET_CONTENT SECRET_OUTPUT' } },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: file, old_string: 'SECRET_OLD', new_string: 'SECRET_NEW' } },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file, content: 'SECRET_CONTENT' } },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'cat SECRET_CMD', description: 'SECRET_TITLE' } },
    { ...common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'SECRET_CMD' }, tool_response: { stdout: 'SECRET_OUTPUT', stderr: 'SECRET_ERR' } },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'SECRET_PATTERN', path: cwd } },
    { ...common, hook_event_name: 'PreToolUse', tool_name: 'WebFetch', tool_input: { url: 'https://SECRET_URL.example', prompt: 'SECRET_PROMPT' } },
    { ...common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'SECRET_CMD' }, error: 'SECRET_ERR' },
    { ...common, hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'SECRET_NOTIFY wants to run SECRET_CMD', title: 'SECRET_TITLE' },
    { ...common, hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'SECRET_NOTIFY' },
    { ...common, hook_event_name: 'SubagentStart', agent_id: 'agent-abc', agent_type: 'Explore' },
    { ...common, hook_event_name: 'PreToolUse', agent_id: 'agent-abc', agent_type: 'Explore', tool_name: 'Glob', tool_input: { pattern: 'SECRET_PATTERN' } },
    { ...common, hook_event_name: 'SubagentStop', agent_id: 'agent-abc', agent_type: 'Explore', agent_transcript_path: '/x/SECRET_TRANSCRIPT', last_assistant_message: 'SECRET_ASSISTANT', stop_hook_active: false },
    { ...common, hook_event_name: 'Stop', last_assistant_message: 'SECRET_ASSISTANT', stop_hook_active: false },
    { ...common, hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' },
  ];
}

export function codexFixtures(cwd) {
  const common = { session_id: 'thr_123', transcript_path: path.join(cwd, 'SECRET_TRANSCRIPT.jsonl'), cwd, model: 'gpt-x' };
  const patch = [
    '*** Begin Patch',
    `*** Update File: ${path.join(cwd, 'SECRETCLIENTDIR', 'invoice.ts')}`,
    '@@',
    '-SECRET_DIFF old',
    '+SECRET_PATCHBODY new',
    '*** End Patch',
  ].join('\n');
  return [
    { ...common, hook_event_name: 'SessionStart', source: 'startup', permission_mode: 'default' },
    { ...common, hook_event_name: 'UserPromptSubmit', turn_id: 'u1', prompt: 'SECRET_PROMPT' },
    { ...common, hook_event_name: 'PreToolUse', turn_id: 'u1', tool_name: 'Bash', tool_use_id: 'c1', tool_input: { command: 'grep SECRET_CMD' } },
    { ...common, hook_event_name: 'PermissionRequest', turn_id: 'u1', tool_name: 'Bash', tool_input: { command: 'rm SECRET_CMD', description: 'SECRET_TITLE' } },
    { ...common, hook_event_name: 'PostToolUse', turn_id: 'u1', tool_name: 'Bash', tool_input: { command: 'SECRET_CMD' }, tool_response: 'SECRET_OUTPUT' },
    { ...common, hook_event_name: 'PreToolUse', turn_id: 'u1', tool_name: 'apply_patch', tool_input: { command: patch } },
    { ...common, hook_event_name: 'SubagentStart', turn_id: 'u1', agent_id: 'sub-9', agent_type: 'worker' },
    { ...common, hook_event_name: 'SubagentStop', turn_id: 'u1', agent_id: 'sub-9', agent_type: 'worker', last_assistant_message: 'SECRET_ASSISTANT', agent_transcript_path: null, stop_hook_active: false },
    { ...common, hook_event_name: 'PreCompact', turn_id: 'u1', trigger: 'auto' },
    { ...common, hook_event_name: 'PreModelRequest', turn_id: 'u1' },
    { ...common, hook_event_name: 'Interrupt', turn_id: 'u1' },
    { ...common, hook_event_name: 'Stop', turn_id: 'u1', last_assistant_message: 'SECRET_ASSISTANT', stop_hook_active: false },
    { ...common, hook_event_name: 'SessionEnd', reason: 'other' },
  ];
}

/**
 * A fake Claude Code transcript full of secrets. Message msg_1 is split over two
 * lines repeating the same usage (as the real thing does), so it must count once.
 * Expected totals: in 15, out 270, cache_read 3000, cache_write 400.
 */
export const TRANSCRIPT_TOTALS = { in: 15, out: 270, cache_read: 3000, cache_write: 400 };
export function transcriptText() {
  const u1 = { input_tokens: 10, output_tokens: 200, cache_read_input_tokens: 1000, cache_creation_input_tokens: 400 };
  const u2 = { input_tokens: 5, output_tokens: 70, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 };
  return [
    { type: 'user', message: { role: 'user', content: 'SECRET_PROMPT ship to SECRETCLIENTDIR' }, cwd: '/home/SECRETCLIENTDIR' },
    { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'thinking', thinking: 'SECRET_ASSISTANT' }], usage: u1 } },
    { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'SECRET_ASSISTANT SECRET_CONTENT' }], usage: u1 } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'SECRET_OUTPUT "usage" SECRET_DIFF' }] } },
    { type: 'assistant', message: { id: 'msg_2', content: [{ type: 'tool_use', input: { command: 'SECRET_CMD' } }], usage: u2 } },
    'not json "usage" SECRET_ERR',
  ].map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
}
