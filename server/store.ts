import fs from 'fs';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import crypto from 'crypto';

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

export type ChannelDefaultAgent = 'auto' | 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

export interface TelegramSessionConfig {
  id: string;
  label: string;
  botToken: string;
  botUsername: string;
  botName: string;
  allowedChatIds: string;
  autoReply: boolean;
  defaultAgent: ChannelDefaultAgent;
  pollingActive: boolean;
  pollingOffset: number;
  webhookSecret: string;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface WhatsAppSessionConfig {
  id: string;
  label: string;
  accessToken: string;
  phoneNumberId: string;
  verifyToken: string;
  appSecret: string;
  displayPhone: string;
  verifiedName: string;
  allowedNumbers: string;
  autoReply: boolean;
  defaultAgent: ChannelDefaultAgent;
  lastSyncAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface ChannelSessionsStore {
  telegram: TelegramSessionConfig[];
  whatsapp: WhatsAppSessionConfig[];
}

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  intervalMinutes: number;
  targetAgent: ChannelDefaultAgent;
  notifyChannel: 'none' | 'telegram' | 'whatsapp';
  notifySessionId?: string;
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

export interface HermesBridgeConfig {
  enabled: boolean;
  hermesApiUrl: string;
  hermesApiKey: string;
  bridgeSecret: string;
  autoStartZeroOnGatewayBoot: boolean;
  mirrorGatewayTurns: boolean;
  commandPrefix: string;
  defaultAgent: ChannelDefaultAgent;
  lastHeartbeatAt: string | null;
  lastEventSummary: string | null;
  lastError: string | null;
}

export interface ZeroPersistentStore {
  memories: MemoryEntry[];
  scheduledTasks: ScheduledTask[];
  schedulerLogs: SchedulerRunLog[];
  skills: SkillDefinition[];
  channels: ChannelSessionsStore;
  hermesBridge: HermesBridgeConfig;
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

        const rawTg = Array.isArray(parsed.channels?.telegram) ? parsed.channels.telegram : [];
        const rawWa = Array.isArray(parsed.channels?.whatsapp) ? parsed.channels.whatsapp : [];

        const rawBridge = parsed.hermesBridge || {};

        return {
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
          scheduledTasks: Array.isArray(parsed.scheduledTasks) ? parsed.scheduledTasks : [],
          schedulerLogs: Array.isArray(parsed.schedulerLogs) ? parsed.schedulerLogs : [],
          skills: mergedSkills,
          channels: {
            telegram: rawTg.map((s: any, idx: number) => ({
              id: String(s.id || `tg-${idx + 1}`),
              label: String(s.label || `Telegram Bot ${idx + 1}`),
              botToken: String(s.botToken || ''),
              botUsername: String(s.botUsername || ''),
              botName: String(s.botName || ''),
              allowedChatIds: String(s.allowedChatIds || ''),
              autoReply: typeof s.autoReply === 'boolean' ? s.autoReply : true,
              defaultAgent: (['auto', 'ZERO Core', 'Hermes Agent', 'DeepAI Code'].includes(s.defaultAgent)
                ? s.defaultAgent
                : 'auto') as ChannelDefaultAgent,
              pollingActive: Boolean(s.pollingActive),
              pollingOffset: Number(s.pollingOffset || 0),
              webhookSecret: String(s.webhookSecret || ''),
              lastSyncAt: s.lastSyncAt || null,
              lastError: s.lastError || null,
              createdAt: String(s.createdAt || new Date().toISOString())
            })),
            whatsapp: rawWa.map((s: any, idx: number) => ({
              id: String(s.id || `wa-${idx + 1}`),
              label: String(s.label || `WhatsApp Cloud ${idx + 1}`),
              accessToken: String(s.accessToken || ''),
              phoneNumberId: String(s.phoneNumberId || ''),
              verifyToken: String(s.verifyToken || ''),
              appSecret: String(s.appSecret || ''),
              displayPhone: String(s.displayPhone || ''),
              verifiedName: String(s.verifiedName || ''),
              allowedNumbers: String(s.allowedNumbers || ''),
              autoReply: typeof s.autoReply === 'boolean' ? s.autoReply : true,
              defaultAgent: (['auto', 'ZERO Core', 'Hermes Agent', 'DeepAI Code'].includes(s.defaultAgent)
                ? s.defaultAgent
                : 'auto') as ChannelDefaultAgent,
              lastSyncAt: s.lastSyncAt || null,
              lastError: s.lastError || null,
              createdAt: String(s.createdAt || new Date().toISOString())
            }))
          },
          hermesBridge: {
            enabled: typeof rawBridge.enabled === 'boolean' ? rawBridge.enabled : true,
            hermesApiUrl: String(rawBridge.hermesApiUrl || 'http://127.0.0.1:8642'),
            hermesApiKey: String(rawBridge.hermesApiKey || ''),
            bridgeSecret: String(rawBridge.bridgeSecret || crypto.randomBytes(24).toString('hex')),
            autoStartZeroOnGatewayBoot:
              typeof rawBridge.autoStartZeroOnGatewayBoot === 'boolean'
                ? rawBridge.autoStartZeroOnGatewayBoot
                : true,
            mirrorGatewayTurns:
              typeof rawBridge.mirrorGatewayTurns === 'boolean' ? rawBridge.mirrorGatewayTurns : true,
            commandPrefix: typeof rawBridge.commandPrefix === 'string' ? rawBridge.commandPrefix : '/zero',
            defaultAgent: (['auto', 'ZERO Core', 'Hermes Agent', 'DeepAI Code'].includes(rawBridge.defaultAgent)
              ? rawBridge.defaultAgent
              : 'auto') as ChannelDefaultAgent,
            lastHeartbeatAt: rawBridge.lastHeartbeatAt || null,
            lastEventSummary: rawBridge.lastEventSummary || null,
            lastError: rawBridge.lastError || null
          }
        };
      }
    } catch (err) {
      console.warn('Could not load .zero_data/zero_store.json, initializing clean store:', err);
    }

    return {
      memories: [],
      scheduledTasks: [],
      schedulerLogs: [],
      skills: DEFAULT_SKILLS.map((s) => ({ ...s })),
      channels: {
        telegram: [],
        whatsapp: []
      },
      hermesBridge: {
        enabled: true,
        hermesApiUrl: 'http://127.0.0.1:8642',
        hermesApiKey: '',
        bridgeSecret: crypto.randomBytes(24).toString('hex'),
        autoStartZeroOnGatewayBoot: true,
        mirrorGatewayTurns: true,
        commandPrefix: '/zero',
        defaultAgent: 'auto',
        lastHeartbeatAt: null,
        lastEventSummary: null,
        lastError: null
      }
    };
  }

  const store: ZeroPersistentStore = loadStore();

  function saveStore() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmpFile = path.join(dataDir, `zero_store.json.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`);
      fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
      try {
        fs.renameSync(tmpFile, storeFile);
      } catch {
        // Fallback for Windows if target file is momentarily open
        fs.copyFileSync(tmpFile, storeFile);
        try { fs.unlinkSync(tmpFile); } catch {}
      }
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

export async function validateHermesEndpointUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL Hermes API Server tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') {
    return parsed;
  }
  return validateSafePublicUrl(rawUrl);
}
