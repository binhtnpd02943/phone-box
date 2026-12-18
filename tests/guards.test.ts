// The narrowing helpers for untrusted JSON.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cut, num, obj, str } from '../src/server/lib/guards.ts';

test('obj: plain objects pass, arrays and primitives become {}', () => {
  assert.deepEqual(obj({ a: 1 }), { a: 1 });
  assert.deepEqual(obj([1]), {}); assert.deepEqual(obj(null), {}); assert.deepEqual(obj('x'), {});
});
test('str/num: only the right type, else null', () => {
  assert.equal(str('a'), 'a'); assert.equal(str(1), null);
  assert.equal(num(2), 2); assert.equal(num(NaN), null); assert.equal(num('2'), null);
});
test('cut: long strings end in an ellipsis at length n', () => {
  assert.equal(cut('abcdef', 4), 'abc…'); assert.equal(cut('abc', 4), 'abc');
});
