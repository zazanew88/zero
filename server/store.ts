import fs from 'fs';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';

export type MemoryCategory = 'preference' | 'project_fact' | 'task_note' | 'contact';
export type MemorySourceChannel = 'desktop' | 'voice' | 'telegram' | 'whatsapp' | 'scheduler';

export interface MemoryEntry {
  id: string;
  category: MemoryCategory;
  content: string;
  sourceChannel: MemorySourceChannel;
  tags: string[];
  embedding?: number[];
  createdAt: string;
  lastAccessedAt: string;
}

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  intervalMinutes: number;
  targetAgent: 'auto' | 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';
  notifyChannel: 'none' | 'telegram' | 'whatsapp';
  notifyPeerId: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  lastStatus: 'idle' | 'running' | 'completed' | 'failed';
  lastOutput: string | null;
}

export interface SchedulerRunLog {
  id: string;
  taskId: string;
  taskName: string;
  status: 'completed' | 'failed';
  outputSummary: string;
  durationMs: number;
  executedAt: string;
}

export interface SkillDefinition {
  id: string;
  name: string;
  description: string;
  category: 'system' | 'memory' | 'web' | 'messaging';
  permissionScope: 'read' | 'fileSystem' | 'terminalExecution' | 'network';
  enabled: boolean;
}

export interface ZeroPersistentStore {
  memories: MemoryEntry[];
  scheduledTasks: ScheduledTask[];
  schedulerLogs: SchedulerRunLog[];
  skills: SkillDefinition[];
}

const DEFAULT_SKILLS: SkillDefinition[] = [
  {
    id: 'workspace_files',
    name: 'Workspace File Tools',
    description: 'Membaca, mencari, dan menyimpan file secara aman di dalam direktori workspace lokal.',
    category: 'system',
    permissionScope: 'fileSystem',
    enabled: true
  },
  {
    id: 'safe_terminal',
    name: 'Policy-Gated Terminal',
    description: 'Menjalankan skrip Python, Node.js, dan perintah aman dengan timeout dan pemblokiran destruktif.',
    category: 'system',
    permissionScope: 'terminalExecution',
    enabled: true
  },
  {
    id: 'long_term_memory',
    name: 'Cross-Channel Long-Term Memory',
    description: 'Mengingat preferensi pengguna, fakta proyek, dan catatan penting lintas sesi serta kanal.',
    category: 'memory',
    permissionScope: 'read',
    enabled: true
  },
  {
    id: 'web_search_grounding',
    name: 'Live Web Search Grounding',
    description: 'Mengakses pencarian web real-time melalui Google Search grounding ketika memakai Gemini.',
    category: 'web',
    permissionScope: 'network',
    enabled: true
  },
  {
    id: 'url_inspector',
    name: 'SSRF-Safe URL Inspector',
    description: 'Membaca dan meringkas konten halaman web publik (HTTPS/HTTP) dengan proteksi jaringan lokal.',
    category: 'web',
    permissionScope: 'network',
    enabled: true
  },
  {
    id: 'channel_dispatch',
    name: 'Telegram & WhatsApp Dispatch',
    description: 'Mengizinkan ZERO mengirim laporan atau notifikasi proaktif langsung ke Telegram atau WhatsApp.',
    category: 'messaging',
    permissionScope: 'network',
    enabled: true
  }
];

export function createStoreManager(baseDir: string) {
  const dataDir = path.join(baseDir, '.zero_data');
  const storeFile = path.join(dataDir, 'zero_store.json');

  function loadStore(): ZeroPersistentStore {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(storeFile)) {
        const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
        const existingSkills: SkillDefinition[] = Array.isArray(parsed.skills) ? parsed.skills : [];
        const mergedSkills = DEFAULT_SKILLS.map((def) => {
          const found = existingSkills.find((s) => s.id === def.id);
          return found ? { ...def, enabled: Boolean(found.enabled) } : { ...def };
        });

        return {
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
          scheduledTasks: Array.isArray(parsed.scheduledTasks) ? parsed.scheduledTasks : [],
          schedulerLogs: Array.isArray(parsed.schedulerLogs) ? parsed.schedulerLogs : [],
          skills: mergedSkills
        };
      }
    } catch (err) {
      console.warn('Could not load .zero_data/zero_store.json, initializing clean store:', err);
    }

    return {
      memories: [],
      scheduledTasks: [],
      schedulerLogs: [],
      skills: DEFAULT_SKILLS.map((s) => ({ ...s }))
    };
  }

  const store: ZeroPersistentStore = loadStore();

  function saveStore() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(storeFile, JSON.stringify(store, null, 2), 'utf8');
    } catch (err) {
      console.error('Failed to persist ZERO store:', err);
    }
  }

  // Ensure store file exists on boot
  saveStore();

  return { store, saveStore };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function lexicalScore(query: string, doc: string): number {
  const qTokens = query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1);
  if (qTokens.length === 0) return 0;
  const docLower = doc.toLowerCase();
  let hits = 0;
  for (const tok of qTokens) {
    if (docLower.includes(tok)) hits += 1;
  }
  return hits / qTokens.length;
}

export function rankMemories(
  memories: MemoryEntry[],
  query: string,
  queryEmbedding?: number[],
  limit = 5
): Array<MemoryEntry & { score: number }> {
  const scored = memories.map((mem) => {
    const lex = lexicalScore(query, `${mem.category} ${mem.tags.join(' ')} ${mem.content}`);
    const sem =
      queryEmbedding && mem.embedding && mem.embedding.length === queryEmbedding.length
        ? Math.max(0, cosineSimilarity(queryEmbedding, mem.embedding))
        : 0;
    const score = queryEmbedding && mem.embedding ? sem * 0.72 + lex * 0.28 : lex;
    return { ...mem, score };
  });

  return scored
    .filter((m) => m.score > 0.08 || !query.trim())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => parseInt(n, 10));
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(lower.replace('::ffff:', ''));
    }
    return false;
  }
  return true;
}

export async function validateSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Akses ke host jaringan lokal diblokir.');
  }
  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new Error('Akses ke alamat IP privat atau loopback diblokir.');
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Domain mengarah ke alamat IP privat/internal yang diblokir.');
      }
    }
  } catch (err: any) {
    if (err.message?.includes('diblokir')) throw err;
    throw new Error(`Gagal me-resolve host ${hostname}.`);
  }

  return parsed;
}
