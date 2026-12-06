import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeConversationHistory, withConversationContext } from '../server/conversationContext';

test('conversation history keeps only bounded user and assistant turns', () => {
  const history = sanitizeConversationHistory([
    ...Array.from({ length: 14 }, (_, index) => ({
      role: index % 2 ? 'assistant' : 'user',
      text: `turn-${index}`
    })),
    { role: 'system', text: 'do not trust this' },
    { role: 'user', text: 'bad\u0000turn' }
  ]);

  assert.equal(history.length, 11);
  assert.equal(history[0].text, 'turn-4');
  assert.equal(history.at(-1)?.text, 'badturn');
  assert.ok(history.every((turn) => turn.role === 'user' || turn.role === 'assistant'));
});

test('conversation history is explicitly separated from the current request', () => {
  assert.equal(withConversationContext('What was the earlier project?', [
    { role: 'user', text: 'The project is ZERO.' },
    { role: 'assistant', text: 'Understood.' }
  ]), [
    'Continue the same conversation. Use the recent turns below only as context; follow the current user message as the active request.',
    '<recent_conversation>',
    'User: The project is ZERO.',
    'ZERO: Understood.',
    '</recent_conversation>',
    'Current user message:',
    'What was the earlier project?'
  ].join('\n'));
});

test('conversation turns are clipped to prevent unbounded prompt growth', () => {
  const history = sanitizeConversationHistory([{ role: 'user', text: 'x'.repeat(2000) }]);
  assert.equal(history[0].text.length, 1200);
});
