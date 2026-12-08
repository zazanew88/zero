import { createHash } from 'node:crypto';

const INITIAL_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const MAX_RETRY_AFTER_MS = 15 * 60_000;
const INVALID_KEY_COOLDOWN_MS = 24 * 60 * 60_000;

interface KeyState {
  provider: string;
  until: number;
  failures: number;
}

const keyStates = new Map<string, KeyState>();
const nextKeyByProvider = new Map<string, string>();

function getKeyId(provider: string, apiKey: string): string {
  const hash = createHash('sha256').update(apiKey).digest('hex');
  return `${provider}:${hash}`;
}

function getRetryAfterMs(value: unknown): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const seconds = Number(value);
  const durationMs = Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : (() => {
        const date = Date.parse(value);
        return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
      })();
  return durationMs === undefined ? undefined : Math.min(durationMs, MAX_RETRY_AFTER_MS);
}

function getErrorDetails(error: unknown): { message: string; status: number; retryAfter?: unknown } {
  const err = error as {
    message?: unknown;
    status?: unknown;
    code?: unknown;
    response?: { status?: unknown; headers?: Headers | Record<string, unknown> };
    retryAfter?: unknown;
  } | null;
  const message = [
    error instanceof Error ? error.message : String(error),
    typeof err?.code === 'string' ? err.code : ''
  ].filter(Boolean).join(' ');
  const numericCode = typeof err?.code === 'number' || /^\d{3}$/.test(String(err?.code || ''))
    ? Number(err?.code)
    : 0;
  const parsedStatus = Number(
    err?.status || err?.response?.status ||
    numericCode ||
    message.match(/HTTP (\d{3})/)?.[1] ||
    0
  );
  const responseHeaders = err?.response?.headers;
  const responseRetryAfter = responseHeaders && typeof (responseHeaders as Headers).get === 'function'
    ? (responseHeaders as Headers).get('Retry-After')
    : Object.entries(responseHeaders || {}).find(([name]) => name.toLowerCase() === 'retry-after')?.[1];
  return {
    message,
    status: Number.isFinite(parsedStatus) ? parsedStatus : 0,
    retryAfter: err?.retryAfter ?? responseRetryAfter
  };
}

function isInvalidKeyError(status: number, message: string): boolean {
  return status === 401 ||
    /\b(invalid|revoked|disabled|blocked|expired)\b.{0,40}\b(api[ _-]?key|key|token|credential)\b|\b(api[ _-]?key|key|token|credential)\b.{0,40}\b(invalid|revoked|disabled|blocked|expired)\b/i.test(message);
}

function isAuthenticationError(status: number, message: string): boolean {
  return status === 401 || status === 403 ||
    /(unauthenticated|unauthorized|invalid[ _-]?api[ _-]?key|permission[_ -]?denied|forbidden|revoked|disabled|blocked)/i.test(message);
}

function isQuotaOrRateLimitError(status: number, message: string): boolean {
  return status === 429 || status === 402 ||
    /(rate[ _-]?limit|too many requests|quota|resource[_ -]?exhausted|insufficient|exceeded|credits|payment required)/i.test(message);
}

function getCooldownMs(failures: number, retryAfter: unknown): number {
  const retryAfterMs = getRetryAfterMs(retryAfter);
  if (retryAfterMs !== undefined) return retryAfterMs;
  const exponential = Math.min(MAX_BACKOFF_MS, INITIAL_BACKOFF_MS * (2 ** (failures - 1)));
  const jittered = exponential * (0.8 + Math.random() * 0.4);
  return Math.min(MAX_BACKOFF_MS, Math.max(INITIAL_BACKOFF_MS, Math.round(jittered)));
}

export function resetProviderKeyRotation(provider: string): void {
  for (const [id, state] of keyStates) {
    if (state.provider === provider) keyStates.delete(id);
  }
  nextKeyByProvider.delete(provider);
}

export async function executeWithKeyRotation<T>(
  provider: string,
  configuredKeys: string[],
  operation: (apiKey: string) => Promise<T>
): Promise<T> {
  const keys = [...new Set(configuredKeys)];
  if (keys.length === 0) return await operation('');

  const now = Date.now();
  const availableKeys = keys.filter((apiKey) => {
    const state = keyStates.get(getKeyId(provider, apiKey));
    return !state || state.until <= now;
  });

  if (availableKeys.length === 0) {
    const retryAt = Math.min(...keys.map((apiKey) =>
      keyStates.get(getKeyId(provider, apiKey))?.until ?? now));
    const waitSeconds = Math.max(1, Math.ceil((retryAt - now) / 1000));
    const error = new Error(`All ${provider} API keys are cooling down; retry in ${waitSeconds} seconds.`);
    Object.assign(error, { status: 429, retryAfter: String(waitSeconds) });
    throw error;
  }

  const previousKeyId = nextKeyByProvider.get(provider);
  const previousIndex = previousKeyId
    ? availableKeys.findIndex((key) => getKeyId(provider, key) === previousKeyId)
    : -1;
  const startIndex = previousIndex < 0 ? 0 : (previousIndex + 1) % availableKeys.length;
  const orderedKeys = [...availableKeys.slice(startIndex), ...availableKeys.slice(0, startIndex)];

  let lastError: unknown;
  for (let index = 0; index < orderedKeys.length; index++) {
    const apiKey = orderedKeys[index];
    const keyId = getKeyId(provider, apiKey);
    nextKeyByProvider.set(provider, keyId);
    try {
      const result = await operation(apiKey);
      keyStates.delete(keyId);
      return result;
    } catch (error) {
      lastError = error;
      const details = getErrorDetails(error);
      const invalidKey = isInvalidKeyError(details.status, details.message);
      const authFailure = isAuthenticationError(details.status, details.message);
      const quotaFailure = isQuotaOrRateLimitError(details.status, details.message);

      if (invalidKey) {
        keyStates.set(keyId, {
          provider,
          until: Date.now() + INVALID_KEY_COOLDOWN_MS,
          failures: keyStates.get(keyId)?.failures ?? 0
        });
      } else if (quotaFailure) {
        const failures = (keyStates.get(keyId)?.failures ?? 0) + 1;
        keyStates.set(keyId, {
          provider,
          until: Date.now() + getCooldownMs(failures, details.retryAfter),
          failures
        });
      }

      if (authFailure || quotaFailure) {
        if (index < orderedKeys.length - 1) {
          console.warn(`[KeyRotation] Provider ${provider} key index ${keys.indexOf(apiKey)} failed with status ${details.status || 'unknown'}. Rotating to next key.`);
          continue;
        }
      }
      throw error;
    }
  }
  throw lastError;
}

export function createProviderHttpError(message: string, status: number, retryAfter: string | null): Error {
  const error = new Error(message);
  Object.assign(error, { status });
  if (retryAfter) Object.assign(error, { retryAfter });
  return error;
}
