// Installing and uninstalling the Claude Code hooks in settings.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHooks } from '../src/server/scripts/install-hook.ts';

const userHook = { matcher: 'Bash', hooks: [{ type: 'command', command: 'my-lint.sh' }] };

test('install adds PermissionRequest and withdraw hooks, keeping the user\'s own hooks and settings', () => {
  const before = { model: 'opus', hooks: { PostToolUse: [userHook] } };
  const after = applyHooks(before, 8788, true);
  assert.equal(after.model, 'opus');
  assert.deepEqual(after.hooks!.PostToolUse[0], userHook);
  assert.match(after.hooks!.PermissionRequest[0].hooks![0].command, /127\.0\.0\.1:8788\/api\/hooks\/claude\/permission/);
  assert.equal(after.hooks!.PermissionRequest[0].hooks![0].timeout, 135);
  assert.ok(['PostToolUse', 'Stop', 'UserPromptSubmit'].every(e => after.hooks![e].some(g => g.hooks![0].command.includes('/continued'))));
  assert.deepEqual(before.hooks.PostToolUse, [userHook], 'input is not mutated');
});

test('installing twice does not duplicate, uninstall restores the original', () => {
  const before = { hooks: { PostToolUse: [userHook] } };
  const twice = applyHooks(applyHooks(before, 8788, true), 8788, true);
  assert.equal(twice.hooks!.PermissionRequest.length, 1);
  assert.deepEqual(applyHooks(twice, 8788, false), before);
  assert.deepEqual(applyHooks(applyHooks({}, 8788, true), 8788, false), {});
});

test('refuses a hooks value of the wrong shape instead of overwriting it', () => {
  assert.throws(() => applyHooks({ hooks: [] as never }, 8788, true), /not an object/);
});
