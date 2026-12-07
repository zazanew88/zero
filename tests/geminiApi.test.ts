import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GEMINI_MODEL, GEMINI_REQUEST_TIMEOUT_MS, generateGeminiContent } from '../server/geminiApi';

test('Gemini requests use the v1beta generateContent endpoint and API-key header', async () => {
  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  const mockFetch: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Gemini connected.' }] } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const response = await generateGeminiContent(
    'test-google-api-key',
    DEFAULT_GEMINI_MODEL,
    'Reply with: Gemini connected.',
    mockFetch
  );

  assert.equal(response, 'Gemini connected.');
  assert.equal(
    requestUrl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent'
  );
  assert.equal(requestInit?.method, 'POST');
  assert.ok(requestInit?.signal instanceof AbortSignal);
  assert.equal(requestInit.signal.aborted, false);
  const headers = new Headers(requestInit?.headers);
  assert.equal(headers.get('X-goog-api-key'), 'test-google-api-key');
  assert.equal(headers.get('Content-Type'), 'application/json');
  const body = JSON.parse(String(requestInit?.body));
  assert.deepEqual(body.contents, [{ parts: [{ text: 'Reply with: Gemini connected.' }] }]);
  assert.equal(body.generationConfig.maxOutputTokens, 16);
  assert.equal(requestUrl.includes('test-google-api-key'), false);
});

test('Gemini requests fail explicitly when the provider request times out', async () => {
  const mockFetch: typeof fetch = async (_input, init) => {
    assert.equal(init?.signal instanceof AbortSignal, true);
    assert.equal(GEMINI_REQUEST_TIMEOUT_MS, 20_000);
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };

  await assert.rejects(
    generateGeminiContent('test-google-api-key', DEFAULT_GEMINI_MODEL, 'test', mockFetch),
    /Google Gemini request timed out after 20 seconds\./
  );
});

test('Gemini HTTP errors preserve status and provider message for classification', async () => {
  const mockFetch: typeof fetch = async () => new Response(JSON.stringify({
    error: { message: 'Model not found.' }
  }), { status: 404, statusText: 'Not Found' });

  await assert.rejects(
    generateGeminiContent('test-google-api-key', DEFAULT_GEMINI_MODEL, 'test', mockFetch),
    /Google Gemini HTTP 404: Model not found\./
  );
});
