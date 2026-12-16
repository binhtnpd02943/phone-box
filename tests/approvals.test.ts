import test from 'node:test';
import assert from 'node:assert/strict';
import { ApprovalQueue, describeTool, hookOutput } from '../src/server/approvals.ts';

const bash = (command: string, session = 's1') => ({
  session_id: session, cwd: '/Users/mac/Projects/phone-box', tool_name: 'Bash', tool_input: { command },
});

test('describeTool shows the command, file or url the request is about', () => {
  assert.equal(describeTool('Bash', { command: 'npm test' }), 'npm test');
  assert.equal(describeTool('Edit', { file_path: '/a/b.ts' }), '/a/b.ts');
  assert.equal(describeTool('WebFetch', { url: 'https://x.dev' }), 'https://x.dev');
  assert.equal(describeTool('Bash', { command: 'x'.repeat(500) }).length, 300);
});

test('hookOutput uses the PermissionRequest decision shape', () => {
  assert.deepEqual(hookOutput('allow'), { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
  assert.equal(hookOutput('deny').hookSpecificOutput.decision.behavior, 'deny');
});

test('a phone decision resolves the waiting hook and clears the card', async () => {
  const changes: number[] = [];
  const q = new ApprovalQueue(list => changes.push(list.length));
  const pending = q.request(bash('rm -rf dist'), 5000);
  const [card] = q.list();
  assert.equal(card.detail, 'rm -rf dist');
  assert.equal(card.project, 'phone-box');
  assert.equal(q.resolve(card.id, 'allow'), true);
  assert.equal(await pending, 'allow');
  assert.deepEqual(changes, [1, 0]);
});

test('unknown or already answered ids are rejected', async () => {
  const q = new ApprovalQueue(() => {});
  const pending = q.request(bash('ls'), 5000);
  const id = q.list()[0].id;
  assert.equal(q.resolve('nope', 'allow'), false);
  q.resolve(id, 'deny');
  assert.equal(q.resolve(id, 'allow'), false);
  assert.equal(await pending, 'deny');
});

test('timeout hands the prompt back to the terminal (null)', async () => {
  const q = new ApprovalQueue(() => {});
  assert.equal(await q.request(bash('ls'), 20), null);
  assert.equal(q.list().length, 0);
});

test('answering in the terminal withdraws only the matching card of that session', async () => {
  const q = new ApprovalQueue(() => {});
  const a = q.request(bash('npm test'), 5000);
  const b = q.request(bash('git push'), 5000);
  const other = q.request(bash('npm test', 's2'), 5000);
  // PostToolUse for "npm test" in s1
  q.withdraw({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  assert.equal(await a, null);
  assert.deepEqual(q.list().map(c => c.detail), ['git push', 'npm test']);
  // Stop ends the turn: every card of s1 goes
  q.withdraw({ session_id: 's1', hook_event_name: 'Stop' });
  assert.equal(await b, null);
  assert.equal(q.list().length, 1);
  q.resolve(q.list()[0].id, 'allow');
  assert.equal(await other, 'allow');
});
