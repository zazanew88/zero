import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  findWhatsAppSessionForPhoneNumberId,
  isValidTelegramWebhookSecret,
  verifyTelegramWebhookSecret,
  verifyWhatsAppWebhookSignature
} from '../server/channelSecurity';

test('Telegram webhook rejects missing, malformed, and mismatched secrets', () => {
  assert.equal(isValidTelegramWebhookSecret('A_b-123'), true);
  assert.equal(isValidTelegramWebhookSecret('spaces are invalid'), false);
  assert.equal(verifyTelegramWebhookSecret('', ''), false);
  assert.equal(verifyTelegramWebhookSecret('secret_123', ''), false);
  assert.equal(verifyTelegramWebhookSecret('secret_123', 'different'), false);
  assert.equal(verifyTelegramWebhookSecret('secret_123', 'secret_123'), true);
});

test('WhatsApp signature requires a configured app secret and valid HMAC', () => {
  const body = Buffer.from('{"entry":[]}');
  const secret = 'test-meta-app-secret';
  const signature = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;

  assert.equal(verifyWhatsAppWebhookSignature(body, signature, ''), false);
  assert.equal(verifyWhatsAppWebhookSignature(body, '', secret), false);
  assert.equal(verifyWhatsAppWebhookSignature(body, signature, 'wrong-secret'), false);
  assert.equal(verifyWhatsAppWebhookSignature(body, signature, secret), true);
});

test('WhatsApp webhook routing never falls back to an unrelated session', () => {
  const sessions = [
    { id: 'wa-one', phoneNumberId: '12345' },
    { id: 'wa-two', phoneNumberId: '67890' }
  ];

  assert.equal(findWhatsAppSessionForPhoneNumberId(sessions, '67890')?.id, 'wa-two');
  assert.equal(findWhatsAppSessionForPhoneNumberId(sessions, 'unknown'), null);
  assert.equal(findWhatsAppSessionForPhoneNumberId(sessions, ''), null);
});
