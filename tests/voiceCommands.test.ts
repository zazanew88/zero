import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVoiceCommand } from '../shared/voiceCommands';

test('voice commands route recognized desktop actions locally', () => {
  assert.deepEqual(resolveVoiceCommand('ZERO, terbang ke kiri'), {
    action: 'fly_left',
    reply: 'Baik, ZERO meluncur ke sisi kiri layar.'
  });
  assert.equal(resolveVoiceCommand('sembunyikan dashboard')?.action, 'overlay_only');
  assert.equal(resolveVoiceCommand('tampilkan dashboard')?.action, 'dashboard');
  assert.equal(resolveVoiceCommand('tolong ZERO, terbang ke kanan ya')?.action, 'fly_right');
  assert.equal(resolveVoiceCommand('Ceritakan tentang mode tidur pada hewan'), null);
});
