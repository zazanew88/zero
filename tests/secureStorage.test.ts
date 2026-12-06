import test from 'node:test';
import assert from 'node:assert/strict';
import { protectSecret, unprotectSecret } from '../server/secureStorage';

test('protected secrets round-trip without embedding plaintext', () => {
  const value = 'sensitive-test-value-123';
  const protectedValue = protectSecret(value);
  assert.equal(protectedValue.includes(value), false);
  assert.equal(unprotectSecret(protectedValue), value);
  if (process.platform === 'win32') {
    assert.match(protectedValue, /^dpapi-machine-v1:/);
  }
});

test('unknown or platform-incompatible protected formats fail explicitly', () => {
  assert.throws(() => unprotectSecret('unknown-v1:abc'), /cannot be opened/);
  if (process.platform !== 'win32') {
    assert.throws(() => unprotectSecret('dpapi-machine-v1:abc'), /cannot be opened/);
  }
});
