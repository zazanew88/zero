import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NVIDIA_MODEL,
  NVIDIA_CHAT_COMPLETIONS_URL,
  NVIDIA_REQUEST_TIMEOUT_MS,
  generateNvidiaContent
} from '../server/nvidiaApi';

test('NVIDIA requests use hosted OpenAI-compatible chat completions with the expected model', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const mockFetch: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'NVIDIA connected.' } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const response = await generateNvidiaContent('test-nvidia-api-key', 'Reply with a test.', mockFetch);

  assert.equal(response, 'NVIDIA connected.');
  assert.equal(requestUrl, NVIDIA_CHAT_COMPLETIONS_URL);
  assert.equal(requestInit?.method, 'POST');
  assert.ok(requestInit?.signal instanceof AbortSignal);
  assert.equal(requestInit.signal.aborted, false);
  assert.equal(NVIDIA_REQUEST_TIMEOUT_MS, 30_000);
  const headers = new Headers(requestInit?.headers);
  assert.equal(headers.get('Authorization'), 'Bearer test-nvidia-api-key');
  assert.equal(headers.get('Content-Type'), 'application/json');
  const body = JSON.parse(String(requestInit?.body));
  assert.equal(body.model, DEFAULT_NVIDIA_MODEL);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'Reply with a test.' }]);
  assert.equal(body.max_tokens, 32);
  assert.equal(body.stream, false);
  assert.equal(body.chat_template_kwargs.enable_thinking, false);
  assert.equal(requestUrl.includes('test-nvidia-api-key'), false);
});

test('NVIDIA requests fail explicitly when the provider request times out', async () => {
  const mockFetch: typeof fetch = async (_input, init) => {
    assert.equal(init?.signal instanceof AbortSignal, true);
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };

  await assert.rejects(
    generateNvidiaContent('test-nvidia-api-key', 'test', mockFetch),
    /NVIDIA request timed out after 30 seconds\./
  );
});

test('NVIDIA HTTP errors preserve status and provider message for classification', async () => {
  const mockFetch: typeof fetch = async () => new Response(JSON.stringify({
    error: { message: 'Trial access required.' }
  }), { status: 402, statusText: 'Payment Required' });

  await assert.rejects(
    generateNvidiaContent('test-nvidia-api-key', 'test', mockFetch),
    /NVIDIA HTTP 402: Trial access required\./
  );
});
