import { createProviderHttpError } from './providerKeyRotation';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
export const GEMINI_REQUEST_TIMEOUT_MS = 20_000;

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

export async function generateGeminiContent(
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 16 }
      }),
      signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || /timed?\s*out|timeout/i.test(error.message))) {
      throw new Error(`Google Gemini request timed out after ${GEMINI_REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
    throw error;
  }
  const bodyText = await response.text();
  let body: GeminiGenerateContentResponse & { error?: { message?: string } };
  try {
    body = JSON.parse(bodyText);
  } catch {
    throw new Error(`Google Gemini returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = typeof body.error?.message === 'string' ? body.error.message : response.statusText;
    throw createProviderHttpError(
      `Google Gemini HTTP ${response.status}: ${message}`,
      response.status,
      response.headers.get('Retry-After')
    );
  }

  const text = body.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!text) throw new Error('Google Gemini returned an empty response.');
  return text;
}
