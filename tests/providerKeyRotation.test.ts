import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GEMINI_MODEL, generateGeminiContent } from '../server/geminiApi';
import { generateNvidiaContent } from '../server/nvidiaApi';
import { executeWithKeyRotation, resetProviderKeyRotation } from '../server/providerKeyRotation';

const providers = [
  {
    name: 'Gemini',
    call: (apiKey: string, fetchImpl: typeof fetch) =>
      generateGeminiContent(apiKey, DEFAULT_GEMINI_MODEL, 'test', fetchImpl),
    getApiKey: (init?: RequestInit) => new Headers(init?.headers).get('X-goog-api-key'),
    successBody: { candidates: [{ content: { parts: [{ text: 'connected' }] } }] }
  },
  {
    name: 'NVIDIA',
    call: (apiKey: string, fetchImpl: typeof fetch) =>
      generateNvidiaContent(apiKey, 'test', fetchImpl),
    getApiKey: (init?: RequestInit) => new Headers(init?.headers).get('Authorization')?.replace(/^Bearer\s+/, ''),
    successBody: { choices: [{ message: { content: 'connected' } }] }
  }
];

for (const provider of providers) {
  for (const status of [401, 403, 429]) {
    test(`${provider.name} rotates to the next key after HTTP ${status}`, async () => {
      const providerId = `${provider.name}-${status}`;
      const attemptedKeys: string[] = [];
      const mockFetch: typeof fetch = async (_input, init) => {
        const apiKey = provider.getApiKey(init) || '';
        attemptedKeys.push(apiKey);
        if (apiKey === 'test-first-key') {
          return new Response(JSON.stringify({ error: { message: 'invalid API key' } }), {
            status,
            headers: status === 429 ? { 'Retry-After': '30' } : undefined
          });
        }
        return new Response(JSON.stringify(provider.successBody), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      };

      const result = await executeWithKeyRotation(providerId, ['test-first-key', 'test-second-key'],
        (apiKey) => provider.call(apiKey, mockFetch));

      assert.equal(result, 'connected');
      assert.deepEqual(attemptedKeys, ['test-first-key', 'test-second-key']);

      if (status === 429) {
        attemptedKeys.length = 0;
        const secondResult = await executeWithKeyRotation(providerId, ['test-first-key', 'test-second-key'],
          (apiKey) => provider.call(apiKey, async (_input, init) => {
            attemptedKeys.push(provider.getApiKey(init) || '');
            return new Response(JSON.stringify(provider.successBody), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            });
          }));
        assert.equal(secondResult, 'connected');
        assert.deepEqual(attemptedKeys, ['test-second-key'], 'the rate-limited key must be skipped during Retry-After cooldown');
      }
    });
  }
}

test('successful requests rotate to the next configured key in round-robin order', async () => {
  const providerId = 'round-robin-provider';
  resetProviderKeyRotation(providerId);
  const attempts: string[] = [];
  const operation = async (apiKey: string) => {
    attempts.push(apiKey);
    return apiKey;
  };

  assert.equal(await executeWithKeyRotation(providerId, ['first', 'second'], operation), 'first');
  assert.equal(await executeWithKeyRotation(providerId, ['first', 'second'], operation), 'second');
  assert.equal(await executeWithKeyRotation(providerId, ['first', 'second'], operation), 'first');
  assert.deepEqual(attempts, ['first', 'second', 'first']);
});

test('a generic 403 fails over for this request without cooling the key', async () => {
  const providerId = 'generic-403-provider';
  resetProviderKeyRotation(providerId);
  const calls: string[] = [];
  const firstResult = await executeWithKeyRotation(providerId, ['first', 'second'], async (key) => {
    calls.push(key);
    if (key === 'first') throw Object.assign(new Error('Model access denied'), { status: 403 });
    return key;
  });
  assert.equal(firstResult, 'second');

  const secondRequest = await executeWithKeyRotation(providerId, ['first', 'second'], async (key) => {
    calls.push(key);
    return key;
  });
  assert.equal(secondRequest, 'first');
  assert.deepEqual(calls, ['first', 'second', 'first']);
});

test('a 403 with an explicit invalid-key message cools that key until expiry or pool reset', async () => {
  const providerId = 'explicit-invalid-403-provider';
  resetProviderKeyRotation(providerId);
  const calls: string[] = [];
  const call = async (key: string) => {
    calls.push(key);
    if (key === 'invalid') {
      throw Object.assign(new Error('API key is revoked'), { status: 403 });
    }
    return key;
  };

  assert.equal(await executeWithKeyRotation(providerId, ['invalid', 'healthy'], call), 'healthy');
  assert.equal(await executeWithKeyRotation(providerId, ['invalid', 'healthy'], call), 'healthy');
  assert.deepEqual(calls, ['invalid', 'healthy', 'healthy']);

  resetProviderKeyRotation(providerId);
  assert.equal(await executeWithKeyRotation(providerId, ['invalid', 'healthy'], async (key) => key), 'invalid');
});

test('401 cools an invalid key for 24 hours and skips it on subsequent requests', async () => {
  const providerId = 'invalid-key-cooldown-provider';
  resetProviderKeyRotation(providerId);
  const calls: string[] = [];
  const call = (key: string) => {
    calls.push(key);
    if (key === 'invalid') throw Object.assign(new Error('Unauthorized'), { status: 401 });
    return Promise.resolve(key);
  };

  assert.equal(await executeWithKeyRotation(providerId, ['invalid', 'healthy'], call), 'healthy');
  assert.equal(await executeWithKeyRotation(providerId, ['invalid', 'healthy'], call), 'healthy');
  assert.deepEqual(calls, ['invalid', 'healthy', 'healthy']);
});

test('quota messages rotate for common provider error wording', async () => {
  const messages = ['quota exceeded', 'RESOURCE_EXHAUSTED', 'insufficient credits', 'request limit exceeded'];
  for (const [index, message] of messages.entries()) {
    const providerId = `quota-message-provider-${index}`;
    resetProviderKeyRotation(providerId);
    const tried: string[] = [];
    const result = await executeWithKeyRotation(providerId, ['limited', 'healthy'], async (key) => {
      tried.push(key);
      if (key === 'limited') throw new Error(message);
      return key;
    });
    assert.equal(result, 'healthy', message);
    assert.deepEqual(tried, ['limited', 'healthy'], message);
  }
});

test('quota failure count survives cooldown expiry and Retry-After is capped at 15 minutes', async () => {
  const originalNow = Date.now;
  const originalRandom = Math.random;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  Math.random = () => 0.5;
  try {
    const providerId = 'backoff-counter-provider';
    resetProviderKeyRotation(providerId);
    const quotaError = Object.assign(new Error('HTTP 429: quota exceeded'), { status: 429 });
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => { throw quotaError; }));
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => {
      assert.fail('key should remain cooling down');
    }), /cooling down/);

    now += 5_001;
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => { throw quotaError; }));
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => {
      assert.fail('second cooldown should remain active');
    }), (error: unknown) => {
      assert.match(error instanceof Error ? error.message : String(error), /retry in 10 seconds/);
      return true;
    });

    now += 10_001;
    assert.equal(await executeWithKeyRotation(providerId, ['only-key'], async () => 'recovered'), 'recovered');
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => { throw quotaError; }));
    await assert.rejects(executeWithKeyRotation(providerId, ['only-key'], async () => {
      assert.fail('fresh failure counter should use the initial backoff');
    }), (error: unknown) => {
      assert.match(error instanceof Error ? error.message : String(error), /retry in 5 seconds/);
      return true;
    });

    const retryAfterProvider = 'retry-after-cap-provider';
    resetProviderKeyRotation(retryAfterProvider);
    const retryAfterError = Object.assign(new Error('HTTP 429: quota exceeded'), {
      status: 429,
      retryAfter: '999999'
    });
    await assert.rejects(executeWithKeyRotation(retryAfterProvider, ['only-key'], async () => { throw retryAfterError; }));
    await assert.rejects(executeWithKeyRotation(retryAfterProvider, ['only-key'], async () => {
      assert.fail('Retry-After cooldown should remain active');
    }), (error: unknown) => {
      assert.match(error instanceof Error ? error.message : String(error), /retry in 900 seconds/);
      return true;
    });

    const retryAfterDateProvider = 'retry-after-date-provider';
    resetProviderKeyRotation(retryAfterDateProvider);
    const retryAfterDateError = Object.assign(new Error('HTTP 429: quota exceeded'), {
      status: 429,
      retryAfter: new Date(now + 30_000).toUTCString()
    });
    await assert.rejects(executeWithKeyRotation(retryAfterDateProvider, ['only-key'], async () => {
      throw retryAfterDateError;
    }));
    await assert.rejects(executeWithKeyRotation(retryAfterDateProvider, ['only-key'], async () => {
      assert.fail('HTTP-date Retry-After should be honored');
    }), (error: unknown) => {
      assert.match(error instanceof Error ? error.message : String(error), /retry in 30 seconds/);
      return true;
    });
  } finally {
    Date.now = originalNow;
    Math.random = originalRandom;
  }
});
