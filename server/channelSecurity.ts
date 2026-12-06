import crypto from 'crypto';

export function safeTimingEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

export function isValidTelegramWebhookSecret(secret: string): boolean {
  return /^[A-Za-z0-9_-]{1,256}$/.test(secret);
}

export function verifyTelegramWebhookSecret(configuredSecret: string, receivedSecret: string): boolean {
  return Boolean(
    configuredSecret &&
    isValidTelegramWebhookSecret(configuredSecret) &&
    receivedSecret &&
    safeTimingEqual(receivedSecret, configuredSecret)
  );
}

export function verifyWhatsAppWebhookSignature(
  rawBody: Buffer,
  signature: string,
  appSecret: string
): boolean {
  if (!appSecret || !signature) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  return safeTimingEqual(signature, expected);
}

export function findWhatsAppSessionForPhoneNumberId<T extends { phoneNumberId: string }>(
  sessions: T[],
  phoneNumberId: string
): T | null {
  if (!phoneNumberId) return null;
  return sessions.find((session) => session.phoneNumberId === phoneNumberId) || null;
}
