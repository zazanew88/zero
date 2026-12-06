export type VoiceCommandAction =
  | 'fly_left'
  | 'fly_right'
  | 'fly_random'
  | 'sleep'
  | 'wake'
  | 'overlay_only'
  | 'dashboard';

export interface VoiceCommand {
  action: VoiceCommandAction;
  reply: string;
}

const VOICE_COMMANDS: Array<{ pattern: RegExp; action: VoiceCommandAction; reply: string }> = [
  { pattern: /^(?:terbang ke kiri|geser ke kiri|ke kiri)$/, action: 'fly_left', reply: 'Baik, ZERO meluncur ke sisi kiri layar.' },
  { pattern: /^(?:terbang ke kanan|geser ke kanan|ke kanan)$/, action: 'fly_right', reply: 'Siap, ZERO bergerak ke sisi kanan layar.' },
  { pattern: /^(?:terbang acak|terbang bebas|keliling)$/, action: 'fly_random', reply: 'Meluncur menjelajahi layar desktop Anda!' },
  { pattern: /^(?:mode tidur|tidurlah)$/, action: 'sleep', reply: 'Baik, ZERO masuk mode tidur standby.' },
  { pattern: /^(?:bangun|wake up)$/, action: 'wake', reply: 'ZERO aktif kembali dan siap membantu!' },
  { pattern: /^(?:mode overlay|sembunyikan dashboard)$/, action: 'overlay_only', reply: 'Mengaktifkan mode overlay transparan.' },
  { pattern: /^(?:buka workspace|tampilkan dashboard)$/, action: 'dashboard', reply: 'Menampilkan workspace dashboard ZERO.' }
];

export function resolveVoiceCommand(message: string): VoiceCommand | null {
  const normalized = message.toLocaleLowerCase('id-ID')
    .replace(/[,.!?;:]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?:zero|tolong|please|bisa|coba|silakan)\s+)+/, '')
    .replace(/\s+(?:dong|ya)$/, '');
  const match = VOICE_COMMANDS.find(({ pattern }) => pattern.test(normalized));
  return match ? { action: match.action, reply: match.reply } : null;
}
