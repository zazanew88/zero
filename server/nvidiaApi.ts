import { createProviderHttpError } from './providerKeyRotation';

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
export const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
export const NVIDIA_REQUEST_TIMEOUT_MS = 30_000;

interface NvidiaChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
  detail?: string;
}

export async function generateNvidiaContent(
  apiKey: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(NVIDIA_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        model: DEFAULT_NVIDIA_MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 1,
        top_p: 0.95,
        max_tokens: 32,
        chat_template_kwargs: { enable_thinking: false },
        stream: false
      }),
      signal: AbortSignal.timeout(NVIDIA_REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || /timed?\s*out|timeout/i.test(error.message))) {
      throw new Error(`NVIDIA request timed out after ${NVIDIA_REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
    throw error;
  }

  const bodyText = await response.text();
  let body: NvidiaChatCompletionResponse;
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw new Error(`NVIDIA returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = typeof body.error?.message === 'string'
      ? body.error.message
      : typeof body.detail === 'string'
        ? body.detail
        : response.statusText;
    throw createProviderHttpError(
      `NVIDIA HTTP ${response.status}: ${message}`,
      response.status,
      response.headers.get('Retry-After')
    );
  }

  const text = body.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('NVIDIA returned an empty response.');
  return text;
}
