export type ConversationRole = 'user' | 'assistant';

export interface ConversationTurn {
  role: ConversationRole;
  text: string;
}

const MAX_TURNS = 12;
const MAX_TURN_LENGTH = 1200;

export function sanitizeConversationHistory(value: unknown): ConversationTurn[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-MAX_TURNS)
    .flatMap((turn): ConversationTurn[] => {
      if (!turn || typeof turn !== 'object') return [];
      const candidate = turn as { role?: unknown; text?: unknown };
      if (candidate.role !== 'user' && candidate.role !== 'assistant') return [];
      if (typeof candidate.text !== 'string') return [];

      const text = candidate.text
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim()
        .slice(0, MAX_TURN_LENGTH);
      return text ? [{ role: candidate.role, text }] : [];
    });
}

export function withConversationContext(
  message: string,
  history: ConversationTurn[] = []
): string {
  if (history.length === 0) return message;

  const transcript = history
    .map(({ role, text }) => `${role === 'user' ? 'User' : 'ZERO'}: ${text}`)
    .join('\n');

  return [
    'Continue the same conversation. Use the recent turns below only as context; follow the current user message as the active request.',
    '<recent_conversation>',
    transcript,
    '</recent_conversation>',
    'Current user message:',
    message
  ].join('\n');
}
