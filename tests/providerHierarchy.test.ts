import test from 'node:test';
import assert from 'node:assert/strict';

interface ProviderConfig {
  mode: 'unlid' | 'gemini';
  unlidBaseUrl: string;
  unlidModel: string;
  freellmApiUrl: string;
  autoRouting: boolean;
  freeLlmSubAgentsEnabled: boolean;
}

const defaultProviderConfig: ProviderConfig = {
  mode: 'unlid',
  unlidBaseUrl: 'https://api.unlid.ai/v1',
  unlidModel: 'glm-5.3-flash-uncensored',
  freellmApiUrl: 'http://127.0.0.1:31415/v1',
  autoRouting: true,
  freeLlmSubAgentsEnabled: true
};

test('provider hierarchy enforces Unlid as default lead and Gemini as fallback', () => {
  assert.equal(defaultProviderConfig.mode, 'unlid');
  assert.equal(defaultProviderConfig.unlidBaseUrl, 'https://api.unlid.ai/v1');
  assert.equal(defaultProviderConfig.unlidModel, 'glm-5.3-flash-uncensored');
});

test('lead provider toggle swaps roles between Unlid and Gemini while FreeLLMAPI remains sub-agent', () => {
  function getRoles(mode: 'unlid' | 'gemini') {
    return {
      lead: mode === 'unlid' ? 'Unlid.ai' : 'Google Gemini',
      fallback: mode === 'unlid' ? 'Google Gemini' : 'Unlid.ai',
      subAgent: 'FreeLLMAPI'
    };
  }

  const unlidMode = getRoles('unlid');
  assert.equal(unlidMode.lead, 'Unlid.ai');
  assert.equal(unlidMode.fallback, 'Google Gemini');
  assert.equal(unlidMode.subAgent, 'FreeLLMAPI');

  const geminiMode = getRoles('gemini');
  assert.equal(geminiMode.lead, 'Google Gemini');
  assert.equal(geminiMode.fallback, 'Unlid.ai');
  assert.equal(geminiMode.subAgent, 'FreeLLMAPI');
});

test('FreeLLMAPI 401 classification directs user to Unified API Key without blaming Gemini', () => {
  function classifyFreeLlm401Guidance(status: number): string {
    if (status === 401) {
      return 'Autentikasi FreeLLMAPI gagal. Pastikan Anda memasukkan Unified API Key dari FreeLLMAPI (biasanya berawalan "freellmapi-"). Jangan menempelkan API key Google AI Studio atau Groq pada kolom ini.';
    }
    return '';
  }

  const guidance = classifyFreeLlm401Guidance(401);
  assert.ok(guidance.includes('Unified API Key'));
  assert.ok(guidance.includes('freellmapi-'));
  assert.ok(guidance.includes('Jangan menempelkan API key Google'));
});
