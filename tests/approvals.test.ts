// Approval queue, risk labels and the card details shown on the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ApprovalQueue, hookOutput } from '../src/server/approvals/queue.ts';
import { alwaysLabel, describeTool, diffOf, questionsOf } from '../src/server/approvals/cards.ts';
import { riskOf } from '../src/server/approvals/risk.ts';
import { KIND, RISK } from '../src/server/approvals/types.ts';
import { BATTERY_STATE } from '../src/server/commands.ts';

const bash = (command: string, session = 's1', extra: Record<string, unknown> = {}) => ({
  session_id: session, cwd: '/Users/mac/Projects/phone-box', tool_name: 'Bash', tool_input: { command, description: 'why' }, ...extra,
});
const ASK = {
  session_id: 's1', cwd: '/p', tool_name: 'AskUserQuestion',
  tool_input: { questions: [
    { question: 'Which layout?', header: 'Layout', multiSelect: false, options: [{ label: 'Bento', description: 'all in one' }, { label: 'Grid', description: '' }] },
    { question: 'Show what?', header: 'Show', multiSelect: true, options: [{ label: 'Timer', description: '' }, { label: 'Risk', description: '' }] },
  ] },
};
const RULE = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }], behavior: 'allow', destination: 'localSettings' };

test('describeTool shows the command, file or url the request is about', () => {
  assert.equal(describeTool('Bash', { command: 'npm test' }), 'npm test');
  assert.equal(describeTool('Edit', { file_path: '/a/b.ts' }), '/a/b.ts');
  assert.equal(describeTool('WebFetch', { url: 'https://x.dev' }), 'https://x.dev');
  assert.equal(describeTool('Bash', { command: 'x'.repeat(500) }).length, 300);
});

test('riskOf labels commands from destructive down to read-only', () => {
  const b = (c: string) => riskOf('Bash', { command: c });
  for (const c of ['rm -rf dist', 'sudo rm x', 'git push --force origin main', 'git reset --hard HEAD~1', 'rm -f a.txt'])
    assert.equal(b(c), 'danger', c);
  assert.equal(b('curl https://x.dev'), 'network');
  assert.equal(b('npm install left-pad'), 'network');
  assert.equal(b('echo hi > out.txt'), 'write');
  assert.equal(b('git commit -m x'), 'write');
  assert.equal(b('npm test -- --test-name-pattern x'), 'read');
  assert.equal(b('git status'), 'read');
  assert.equal(b('node script.js'), 'exec');
  assert.equal(b('ls 2>&1'), 'read');
  assert.equal(riskOf('Edit', {}), 'write');
  assert.equal(riskOf('WebFetch', {}), 'network');
});

test('diffOf previews Edit as -/+ lines and caps the size', () => {
  assert.deepEqual(diffOf('Edit', { old_string: 'a\nb', new_string: 'c' }),
    [{ op: '-', text: 'a' }, { op: '-', text: 'b' }, { op: '+', text: 'c' }]);
  assert.equal(diffOf('Write', { content: Array(40).fill('x').join('\n') }).length, 12);
  assert.equal(diffOf('Edit', { old_string: '', new_string: 'y'.repeat(400) })[0].text.length, 160);
});

test('questionsOf keeps the AskUserQuestion shape and drops junk', () => {
  const q = questionsOf(ASK.tool_input);
  assert.equal(q.length, 2);
  assert.deepEqual(q[0].options[0], { label: 'Bento', description: 'all in one' });
  assert.equal(q[1].multiSelect, true);
  assert.deepEqual(questionsOf({ questions: [{ question: '' }, 'x'] }), []);
});

test('alwaysLabel names the rule Claude Code offers to remember', () => {
  assert.equal(alwaysLabel([RULE]), 'Yes, and don’t ask again for npm test:*');
  assert.equal(alwaysLabel([{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]), 'Yes, allow all edits this session');
  assert.equal(alwaysLabel([]), '');
});

test('hookOutput uses the PermissionRequest decision shape', () => {
  const base = { toolInput: { command: 'x' }, suggestions: [RULE] };
  assert.deepEqual(hookOutput({ ...base, answer: { decision: 'allow' } }),
    { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
  assert.equal(hookOutput({ ...base, answer: { decision: 'deny' } }).hookSpecificOutput.decision.behavior, 'deny');
  assert.deepEqual(hookOutput({ ...base, answer: { decision: 'allow', always: true } }).hookSpecificOutput.decision,
    { behavior: 'allow', updatedPermissions: [RULE] });
});

test('a phone decision resolves the waiting hook and clears the card', async () => {
  const changes: number[] = [];
  const q = new ApprovalQueue(list => changes.push(list.length));
  const pending = q.request(bash('rm -rf dist'), 5000);
  const [card] = q.list();
  assert.equal(card.detail, 'rm -rf dist');
  assert.equal(card.project, 'phone-box');
  assert.equal(card.risk, 'danger');
  assert.equal(card.description, 'why');
  assert.ok(card.expiresAt - card.createdAt === 5000);
  assert.equal(q.resolve(card.id, { decision: 'allow' }), true);
  assert.deepEqual((await pending)?.answer, { decision: 'allow' });
  assert.deepEqual(changes, [1, 0]);
});

test('"don\'t ask again" echoes Claude Code\'s suggestion, never for destructive commands', async () => {
  const q = new ApprovalQueue(() => {});
  const safe = q.request(bash('npm test', 's1', { permission_suggestions: [RULE] }), 5000);
  const risky = q.request(bash('rm -rf dist', 's1', { permission_suggestions: [RULE] }), 5000);
  const [a, b] = q.list();
  assert.equal(a.always, 'Yes, and don’t ask again for npm test:*');
  assert.equal(b.always, '');
  assert.equal(q.resolve(b.id, { decision: 'allow', always: true }), false, 'no rule to remember on a destructive command');
  q.resolve(a.id, { decision: 'allow', always: true });
  assert.deepEqual(hookOutput((await safe)!).hookSpecificOutput.decision, { behavior: 'allow', updatedPermissions: [RULE] });
  q.resolve(b.id, { decision: 'deny' });
  await risky;
});

test('a question is answered with labels it offered, sent back in updatedInput.answers', async () => {
  const q = new ApprovalQueue(() => {});
  const pending = q.request(ASK, 5000);
  const card = q.list()[0];
  assert.equal(card.kind, 'question');
  assert.equal(q.resolve(card.id, { decision: 'allow' }), false, 'a question needs answers');
  assert.equal(q.resolve(card.id, { decision: 'allow', answers: { 'Which layout?': 'Nope' } }), false);
  assert.equal(q.resolve(card.id, { decision: 'allow', answers: { 'Other?': 'Bento' } }), false);
  const answers = { 'Which layout?': 'Bento', 'Show what?': 'Timer, Risk' };
  assert.equal(q.resolve(card.id, { decision: 'allow', answers }), true);
  const out = hookOutput((await pending)!).hookSpecificOutput.decision as { updatedInput: Record<string, unknown> };
  assert.deepEqual(out.updatedInput.answers, answers);
  assert.deepEqual(out.updatedInput.questions, ASK.tool_input.questions, 'the rest of the input is kept');
});

test('"answer on Mac", unknown ids and timeouts hand the prompt back (null)', async () => {
  const q = new ApprovalQueue(() => {});
  const p = q.request(bash('ls'), 5000);
  const id = q.list()[0].id;
  assert.equal(q.resolve('nope', { decision: 'allow' }), false);
  assert.equal(q.resolve(id, { decision: 'mac' }), true);
  assert.equal(await p, null);
  assert.equal(await q.request(bash('ls'), 20), null);
  assert.equal(q.list().length, 0);
});

test('answering in the terminal withdraws only the matching card of that session', async () => {
  const q = new ApprovalQueue(() => {});
  const a = q.request(bash('npm test'), 5000);
  const b = q.request(bash('git push'), 5000);
  const other = q.request(bash('npm test', 's2'), 5000);
  q.withdraw({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  assert.equal(await a, null);
  assert.deepEqual(q.list().map(c => c.detail), ['git push', 'npm test']);
  q.withdraw({ session_id: 's1', hook_event_name: 'Stop' });
  assert.equal(await b, null);
  assert.equal(q.list().length, 1);
  q.resolve(q.list()[0].id, { decision: 'allow' });
  assert.ok(await other);
});

test('enumeration values are the wire strings the phone reads', () => {
  assert.deepEqual(Object.values(RISK), ['danger', 'network', 'write', 'read', 'exec']);
  assert.deepEqual(Object.values(KIND), ['bash', 'edit', 'question', 'tool']);
  assert.deepEqual(Object.values(BATTERY_STATE), ['unplugged', 'charging', 'full']);
});
