import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isGeminiBuiltInToolCompatibilityError,
  isOpenAiToolCompatibilityError
} from '../server/providerErrors';

test('Gemini built-in-tool fallback classifier only accepts specific compatibility errors', () => {
  assert.equal(isGeminiBuiltInToolCompatibilityError(Object.assign(
    new Error('Google Search is not supported for this model'),
    { status: 400 }
  )), true);
  assert.equal(isGeminiBuiltInToolCompatibilityError(Object.assign(
    new Error('URL context has invalid argument'),
    { code: 'INVALID_ARGUMENT' }
  )), true);
  assert.equal(isGeminiBuiltInToolCompatibilityError(Object.assign(
    new Error('Quota exceeded'),
    { status: 429 }
  )), false);
  assert.equal(isGeminiBuiltInToolCompatibilityError(Object.assign(
    new Error('Request timed out'),
    { status: 504 }
  )), false);
  assert.equal(isGeminiBuiltInToolCompatibilityError(Object.assign(
    new Error('Invalid API key'),
    { status: 401 }
  )), false);
});

test('OpenAI-compatible tool fallback rejects unrelated HTTP errors', () => {
  assert.equal(isOpenAiToolCompatibilityError(Object.assign(
    new Error('tools are not supported'),
    { status: 400 }
  )), true);
  assert.equal(isOpenAiToolCompatibilityError(Object.assign(
    new Error('quota exceeded'),
    { status: 429 }
  )), false);
  assert.equal(isOpenAiToolCompatibilityError(Object.assign(
    new Error('invalid model'),
    { status: 400 }
  )), false);
});
