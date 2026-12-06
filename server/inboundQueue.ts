import { InboundChannelEvent } from './store';

export function selectFailedEventsForRetry(
  failedEvents: InboundChannelEvent[],
  sessionExists: (channel: InboundChannelEvent['channel'], sessionId: string) => boolean,
  requestedId?: string,
  availableCapacity = Number.MAX_SAFE_INTEGER
): InboundChannelEvent[] {
  const selected = requestedId
    ? failedEvents.filter((event) => event.id === requestedId)
    : [...failedEvents];

  if (requestedId && selected.length === 0) {
    throw new Error('Failed inbound event was not found.');
  }
  if (selected.some((event) => !sessionExists(event.channel, event.sessionId))) {
    throw new Error('One or more failed events belong to a session that no longer exists.');
  }
  if (selected.length > availableCapacity) {
    throw new Error('Inbound queue capacity would be exceeded.');
  }

  return selected.map((event) => ({
    ...event,
    payload: { ...event.payload },
    attempts: 0,
    lastError: null
  }));
}
