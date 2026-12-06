import test from 'node:test';
import assert from 'node:assert/strict';
import { InboundChannelEvent } from '../server/store';
import { selectFailedEventsForRetry } from '../server/inboundQueue';

const failedEvent: InboundChannelEvent = {
  id: 'telegram:tg-a:100',
  channel: 'telegram',
  sessionId: 'tg-a',
  peerId: '42',
  peerName: 'Test',
  payload: { text: 'retry me' },
  receivedAt: new Date(0).toISOString(),
  attempts: 8,
  lastError: 'provider unavailable'
};

test('failed event retry resets attempts without mutating dead-letter record', () => {
  const [retry] = selectFailedEventsForRetry(
    [failedEvent],
    (channel, sessionId) => channel === 'telegram' && sessionId === 'tg-a',
    failedEvent.id,
    1
  );
  assert.equal(retry.attempts, 0);
  assert.equal(retry.lastError, null);
  assert.equal(failedEvent.attempts, 8);
  assert.equal(failedEvent.lastError, 'provider unavailable');
});

test('failed event retry rejects missing sessions and queue overflow', () => {
  assert.throws(
    () => selectFailedEventsForRetry([failedEvent], () => false, failedEvent.id),
    /session that no longer exists/
  );
  assert.throws(
    () => selectFailedEventsForRetry([failedEvent], () => true, undefined, 0),
    /capacity/
  );
  assert.throws(
    () => selectFailedEventsForRetry([failedEvent], () => true, 'unknown-id'),
    /not found/
  );
});
