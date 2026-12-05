import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { exec } from 'child_process';
import { promisify } from 'util';
import { GoogleGenAI, FunctionDeclaration, Type } from '@google/genai';
import {
  createStoreManager,
  rankMemories,
  validateSafePublicUrl,
  validateHermesEndpointUrl,
  MemoryCategory,
  MemorySourceChannel,
  MemoryEntry,
  ScheduledTask,
  TelegramSessionConfig,
  WhatsAppSessionConfig,
  ChannelDefaultAgent
} from './server/store';
import {
  inspectLocalHermesInstall,
  buildHermesPiggybackFiles,
  installHermesPiggybackLocally,
  uninstallHermesPiggybackLocally,
  startHermesLogWatcherNode
} from './server/hermesBridge';
import {
  loadAllGovernanceDocs,
  saveGovernanceDoc,
  resetGovernanceDoc,
  buildDynamicAgentInstruction,
  GovernanceDocId
} from './server/governance';
import {
  loadAdvancedFeatures,
  saveAdvancedFeatures,
  AdvancedFeatureState
} from './server/advancedEngine';

const execAsync = promisify(exec);
const __dirname = path.resolve();

type TaskCategory = 'coding' | 'reasoning' | 'system_ops' | 'creative' | 'general';
type AgentRole = 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

interface ProviderConfig {
  mode: 'auto' | 'gemini' | 'freellmapi' | 'unlid';
  autoRouting: boolean;
  freellmApiUrl: string;
  freellmApiKey: string;
  defaultModel: string;
  topModels: Record<TaskCategory, { gemini: string; freellmapi: string; agent: AgentRole; label: string }>;
}

interface SubTaskResult {
  id: string;
  category: TaskCategory;
  agent: AgentRole;
  model: string;
  prompt: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  provider?: string;
}

interface AgentStepTrace {
  step: number;
  type: 'tool_call' | 'tool_result' | 'grounding' | 'final';
  toolName?: string;
  argsSummary?: string;
  outputSummary?: string;
  status: 'success' | 'blocked' | 'error';
  durationMs: number;
}

interface AiJob {
  id: string;
  prompt: string;
  primaryCategory: TaskCategory;
  assignedAgent: AgentRole;
  selectedModel: string;
  provider: string;
  sourceChannel?: MemorySourceChannel;
  status: 'queued' | 'classifying' | 'routing' | 'executing' | 'completed' | 'failed';
  subtasks: SubTaskResult[];
  steps?: AgentStepTrace[];
  groundingUrls?: Array<{ uri: string; title: string }>;
  createdAt: string;
  completedAt?: string;
  durationMs?: number;
  error?: string;
}

const TOP_MODEL_CATALOG: Record<TaskCategory, { gemini: string; freellmapi: string; agent: AgentRole; label: string; rankReason: string }> = {
  coding: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'qwen/qwen-2.5-coder-32b-instruct',
    agent: 'DeepAI Code',
    label: 'Code & Debugging Top Tier',
    rankReason: 'Optimasi generasi kode, refactoring, dan debugging presisi tinggi (otomatis fallback ke virtual model "auto" di FreeLLMAPI)'
  },
  reasoning: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'fusion',
    agent: 'Hermes Agent',
    label: 'Deep Reasoning & Fusion Synthesis',
    rankReason: 'Penalaran multi-langkah menggunakan mode "fusion" (sintesis paralel multi-model di FreeLLMAPI)'
  },
  system_ops: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'auto',
    agent: 'ZERO Core',
    label: 'OS, Workspace & Terminal Ops',
    rankReason: 'Respons cepat menggunakan smart routing "auto" dari FreeLLMAPI'
  },
  creative: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'auto',
    agent: 'ZERO Core',
    label: 'Voice Dialogue & Creative',
    rankReason: 'Komunikasi natural dua arah dengan model tercepat yang tersedia'
  },
  general: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'auto',
    agent: 'ZERO Core',
    label: 'Balanced Fast Assistant',
    rankReason: 'Keseimbangan kecepatan dan reliabilitas via FreeLLMAPI "auto"'
  }
};

function normalizeFreeLlmBaseUrl(rawUrl: string): string {
  const trimmed = (rawUrl || 'http://localhost:3001/v1').trim().replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

const ALLOWED_ENV_KEYS = new Set([
  'FREELLMAPI_BASE_URL',
  'FREELLMAPI_MODEL',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_ALLOWED_CHAT_IDS',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_ALLOWED_NUMBERS'
]);

function persistEnvVars(updates: Record<string, string>): { saved: boolean; updatedKeys: string[]; error?: string } {
  try {
    const envPath = path.join(__dirname, '.env');
    const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const lines = existing ? existing.split(/\r?\n/) : [];
    const updatedKeys: string[] = [];

    const sanitizedEntries = Object.entries(updates)
      .filter(([key, val]) => ALLOWED_ENV_KEYS.has(key) && typeof val === 'string' && val.trim().length > 0)
      .map(([key, val]) => [key, val.replace(/[\r\n"]/g, '').trim()] as const);

    for (const [key, cleanVal] of sanitizedEntries) {
      const formattedLine = `${key}=${cleanVal}`;
      const idx = lines.findIndex((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
      if (idx >= 0) {
        lines[idx] = formattedLine;
      } else {
        lines.push(formattedLine);
      }
      process.env[key] = cleanVal;
      updatedKeys.push(key);
    }

    const finalContent = lines.filter((line, i) => !(i === lines.length - 1 && line === '')).join('\n') + '\n';
    fs.writeFileSync(envPath, finalContent, 'utf8');
    return { saved: true, updatedKeys };
  } catch (err: any) {
    return { saved: false, updatedKeys: [], error: err.message };
  }
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function readLocalPackageVersion(): string {
  try {
    const pkgPath = path.join(__dirname, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return pkg.version || '1.1.0';
  } catch {
    return '1.1.0';
  }
}

let providerConfig: ProviderConfig = {
  mode: 'auto',
  autoRouting: true,
  freellmApiUrl: normalizeFreeLlmBaseUrl(process.env.FREELLMAPI_BASE_URL || 'http://localhost:3001/v1'),
  freellmApiKey: process.env.FREELLMAPI_API_KEY || '',
  defaultModel: process.env.FREELLMAPI_MODEL || 'auto',
  topModels: {
    coding: { ...TOP_MODEL_CATALOG.coding },
    reasoning: { ...TOP_MODEL_CATALOG.reasoning },
    system_ops: { ...TOP_MODEL_CATALOG.system_ops },
    creative: { ...TOP_MODEL_CATALOG.creative },
    general: { ...TOP_MODEL_CATALOG.general },
  }
};

const jobHistory: AiJob[] = [];

function classifyPromptCategory(text: string): TaskCategory {
  const lower = text.toLowerCase();
  if (/(kode|code|bug|debug|refactor|typescript|python|react|rust|tauri|sql|api|function|script|compile|error|stacktrace|html|css|regex)/.test(lower)) {
    return 'coding';
  }
  if (/(arsitektur|architecture|rencana|plan|strategi|analisis mendalam|bandinkan|compare|reason|microservices|workflow|design system|evaluasi|audit)/.test(lower)) {
    return 'reasoning';
  }
  if (/(file|folder|terminal|bash|cmd|jalankan|run|volume|audio|mic|sistem|cpu|ram|workspace|simpan|baca|hapus|restart)/.test(lower)) {
    return 'system_ops';
  }
  if (/(cerita|story|tulis|draft|email|ringkas|summarize|jelaskan|terjemah|translate|ucap|halo|hai|siapa kamu)/.test(lower)) {
    return 'creative';
  }
  return 'general';
}

function splitMultiStepPrompt(text: string): string[] {
  // Split compound user requests joined by explicit connectors when sufficiently long
  const parts = text
    .split(/\s*(?:\blalu\b|\bkemudian\b|\bsetelah itu\b|\band then\b|\bthen\b|;)\s+/i)
    .map(p => p.trim())
    .filter(p => p.length > 6);
  if (parts.length > 1 && parts.length <= 4) {
    return parts;
  }
  return [text.trim()];
}

async function startServer() {
  const app = express();
  const desktopOrigins = new Set([
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost'
  ]);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && desktopOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(origin && desktopOrigins.has(origin) ? 204 : 403);
    }
    next();
  });
  app.use(express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  }));

  // Initialize Gemini AI client server-side
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Persistent store for Long-Term Memory, Proactive Scheduler & Skill Registry
  const { store, saveStore } = createStoreManager(__dirname);

  // Hoisted System & Security Permissions (enforced by ReAct tools & API routes)
  let systemState = {
    volume: 75,
    muted: false,
    micGain: 90,
    wakeWordActive: true,
    permissions: {
      microphone: true,
      fileSystem: true,
      terminalExecution: true,
      network: true,
      camera: false
    }
  };

  // Workspace initialization & boundary resolver
  const workspaceDir = path.join(__dirname, 'workspace');
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, 'hello_zero.py'), '# ZERO OS Python Automation Script\nimport os\n\ndef main():\n    print("ZERO AI Laptop Assistant initialized successfully.")\n    print(f"Current working directory: {os.getcwd()}")\n\nif __name__ == "__main__":\n    main()\n');
    fs.writeFileSync(path.join(workspaceDir, 'system_config.json'), JSON.stringify({
      version: "3.5.0",
      assistant: "ZERO OS",
      voiceMode: "continuous_wake_word",
      soundGain: 85,
      permissions: {
        microphone: true,
        fileSystem: true,
        terminalExecution: true,
        network: true,
        camera: false
      }
    }, null, 2));
  }

  function resolveWorkspacePath(filePath: string): string {
    const resolvedBase = path.resolve(workspaceDir);
    const resolvedTarget = path.resolve(resolvedBase, filePath);
    if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
      throw new Error('Invalid file path outside workspace directory');
    }
    return resolvedTarget;
  }

  let dispatchChannelMessage: ((channel: 'telegram' | 'whatsapp', peerId: string, text: string, sessionId?: string) => Promise<void>) | null = null;

  function isSkillEnabled(id: string): boolean {
    const found = store.skills.find((s) => s.id === id);
    return found ? found.enabled : false;
  }

  async function computeEmbedding(text: string): Promise<number[] | undefined> {
    if (!process.env.GEMINI_API_KEY) return undefined;
    try {
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text.slice(0, 4000)
      });
      const values = result.embeddings?.[0]?.values;
      return Array.isArray(values) && values.length > 0 ? values : undefined;
    } catch {
      return undefined;
    }
  }

  async function saveMemoryRecord(params: {
    category: MemoryCategory;
    content: string;
    sourceChannel: MemorySourceChannel;
    tags?: string[];
  }): Promise<MemoryEntry> {
    const cleanContent = params.content.trim().slice(0, 2000);
    const validCategories: MemoryCategory[] = ['preference', 'project_fact', 'task_note', 'contact'];
    const category: MemoryCategory = validCategories.includes(params.category) ? params.category : 'task_note';
    const tags = Array.isArray(params.tags)
      ? params.tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8)
      : [];
    const now = new Date().toISOString();

    const existing = store.memories.find(
      (m) => m.content.toLowerCase() === cleanContent.toLowerCase() && m.category === category
    );
    if (existing) {
      existing.lastAccessedAt = now;
      existing.tags = Array.from(new Set([...existing.tags, ...tags])).slice(0, 8);
      saveStore();
      return existing;
    }

    const embedding = await computeEmbedding(`${category}: ${cleanContent} ${tags.join(' ')}`);
    const entry: MemoryEntry = {
      id: `MEM-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      category,
      content: cleanContent,
      sourceChannel: params.sourceChannel,
      tags,
      embedding,
      createdAt: now,
      lastAccessedAt: now
    };

    store.memories.unshift(entry);
    if (store.memories.length > 500) {
      store.memories.pop();
    }
    saveStore();
    return entry;
  }

  async function retrieveMemoryContext(query: string, limit = 5): Promise<Array<MemoryEntry & { score: number }>> {
    if (!isSkillEnabled('long_term_memory') || store.memories.length === 0) return [];
    const hasVectors = store.memories.some((m) => Array.isArray(m.embedding) && m.embedding.length > 0);
    const queryEmbedding = hasVectors && query.trim() ? await computeEmbedding(query) : undefined;
    const ranked = rankMemories(store.memories, query, queryEmbedding, limit);
    if (ranked.length > 0) {
      const now = new Date().toISOString();
      for (const hit of ranked) {
        const original = store.memories.find((m) => m.id === hit.id);
        if (original) original.lastAccessedAt = now;
      }
      saveStore();
    }
    return ranked;
  }

  // Probe active FreeLLMAPI endpoints (Self-hosted :3001/v1 and Windows Desktop App :31415/v1)
  async function detectFreeLlmEndpoint(): Promise<{ detectedUrl: string | null; models: string[]; source: string }> {
    const candidates = Array.from(new Set([
      normalizeFreeLlmBaseUrl(providerConfig.freellmApiUrl),
      'http://127.0.0.1:31415/v1',
      'http://localhost:3001/v1'
    ]));

    for (const baseUrl of candidates) {
      try {
        const headers: Record<string, string> = {};
        if (providerConfig.freellmApiKey) {
          headers['Authorization'] = `Bearer ${providerConfig.freellmApiKey}`;
        }
        const res = await fetch(`${baseUrl}/models`, {
          headers,
          signal: AbortSignal.timeout(2000)
        });
        if (res.ok || res.status === 401) {
          let models: string[] = [];
          if (res.ok) {
            const body = await res.json().catch(() => ({}));
            models = Array.isArray(body.data) ? body.data.map((m: any) => m.id).slice(0, 20) : [];
          }
          const source = baseUrl.includes('31415')
            ? 'FreeLLMAPI Windows Desktop App'
            : baseUrl.includes('3001')
              ? 'FreeLLMAPI Server / Docker'
              : 'Custom FreeLLMAPI Endpoint';
          return { detectedUrl: baseUrl, models, source };
        }
      } catch {
        // Continue probing next candidate
      }
    }

    return { detectedUrl: null, models: [], source: 'offline' };
  }

  // Call FreeLLMAPI / OpenAI-compatible endpoint with automatic model fallback to virtual "auto"
  async function callFreeLlmApi(
    messages: Array<any>,
    model = providerConfig.defaultModel
  ): Promise<string> {
    const baseUrl = normalizeFreeLlmBaseUrl(providerConfig.freellmApiUrl);
    const url = `${baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (providerConfig.freellmApiKey) {
      headers['Authorization'] = `Bearer ${providerConfig.freellmApiKey}`;
    }

    const sendChat = async (targetModel: string) => {
      return fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: targetModel,
          messages,
          temperature: 0.7
        }),
        signal: AbortSignal.timeout(25000)
      });
    };

    let res = await sendChat(model);

    if (!res.ok && (res.status === 400 || res.status === 404) && model !== 'auto') {
      res = await sendChat('auto');
    }

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`FreeLLMAPI HTTP ${res.status}: ${err}`);
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content || 'No response generated from FreeLLMAPI router.';
  }

  // --- Autonomous ReAct Tool Registry (Phases 1, 2, 5) ---
  interface ToolSpec {
    skillId: string;
    declaration: FunctionDeclaration;
    openAiSchema: {
      type: 'function';
      function: {
        name: string;
        description: string;
        parameters: Record<string, any>;
      };
    };
  }

  const TOOL_SPECS: ToolSpec[] = [
    {
      skillId: 'workspace_files',
      declaration: {
        name: 'list_workspace_files',
        description: 'List files and directories inside the local ZERO workspace folder.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            subpath: { type: Type.STRING, description: 'Optional relative subfolder path inside workspace' }
          }
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'list_workspace_files',
          description: 'List files and directories inside the local ZERO workspace folder.',
          parameters: {
            type: 'object',
            properties: {
              subpath: { type: 'string', description: 'Optional relative subfolder path inside workspace' }
            }
          }
        }
      }
    },
    {
      skillId: 'workspace_files',
      declaration: {
        name: 'read_workspace_file',
        description: 'Read the text content of a file inside the local ZERO workspace.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            filePath: { type: Type.STRING, description: 'Relative file path inside workspace (e.g. hello_zero.py)' }
          },
          required: ['filePath']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'read_workspace_file',
          description: 'Read the text content of a file inside the local ZERO workspace.',
          parameters: {
            type: 'object',
            properties: {
              filePath: { type: 'string', description: 'Relative file path inside workspace (e.g. hello_zero.py)' }
            },
            required: ['filePath']
          }
        }
      }
    },
    {
      skillId: 'workspace_files',
      declaration: {
        name: 'write_workspace_file',
        description: 'Create or overwrite a file inside the local ZERO workspace.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            filePath: { type: Type.STRING, description: 'Relative file path inside workspace' },
            content: { type: Type.STRING, description: 'Full text content to write into the file' }
          },
          required: ['filePath', 'content']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'write_workspace_file',
          description: 'Create or overwrite a file inside the local ZERO workspace.',
          parameters: {
            type: 'object',
            properties: {
              filePath: { type: 'string', description: 'Relative file path inside workspace' },
              content: { type: 'string', description: 'Full text content to write into the file' }
            },
            required: ['filePath', 'content']
          }
        }
      }
    },
    {
      skillId: 'safe_terminal',
      declaration: {
        name: 'execute_terminal',
        description: 'Execute a safe shell or Python/Node command inside the local ZERO workspace.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            command: { type: Type.STRING, description: 'Command to run inside workspace' }
          },
          required: ['command']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'execute_terminal',
          description: 'Execute a safe shell or Python/Node command inside the local ZERO workspace.',
          parameters: {
            type: 'object',
            properties: {
              command: { type: 'string', description: 'Command to run inside workspace' }
            },
            required: ['command']
          }
        }
      }
    },
    {
      skillId: 'long_term_memory',
      declaration: {
        name: 'save_memory',
        description: 'Save an important user preference, project fact, task note, or contact to persistent cross-channel long-term memory.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING, description: 'One of: preference, project_fact, task_note, contact' },
            content: { type: Type.STRING, description: 'Concise factual summary to remember across sessions' },
            tags: { type: Type.STRING, description: 'Comma-separated tags (optional)' }
          },
          required: ['category', 'content']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'save_memory',
          description: 'Save an important user preference, project fact, task note, or contact to persistent cross-channel long-term memory.',
          parameters: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: ['preference', 'project_fact', 'task_note', 'contact'] },
              content: { type: 'string', description: 'Concise factual summary to remember across sessions' },
              tags: { type: 'string', description: 'Comma-separated tags (optional)' }
            },
            required: ['category', 'content']
          }
        }
      }
    },
    {
      skillId: 'long_term_memory',
      declaration: {
        name: 'search_memory',
        description: 'Search persistent long-term memory for stored user preferences, project facts, or past notes.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: { type: Type.STRING, description: 'Keywords or topic to search in memory' }
          },
          required: ['query']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'search_memory',
          description: 'Search persistent long-term memory for stored user preferences, project facts, or past notes.',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Keywords or topic to search in memory' }
            },
            required: ['query']
          }
        }
      }
    },
    {
      skillId: 'url_inspector',
      declaration: {
        name: 'fetch_public_url',
        description: 'Fetch and extract clean readable text from a public http:// or https:// web page.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            url: { type: Type.STRING, description: 'Public https:// or http:// URL to read' }
          },
          required: ['url']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'fetch_public_url',
          description: 'Fetch and extract clean readable text from a public http:// or https:// web page.',
          parameters: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Public https:// or http:// URL to read' }
            },
            required: ['url']
          }
        }
      }
    },
    {
      skillId: 'channel_dispatch',
      declaration: {
        name: 'send_channel_notification',
        description: 'Send a direct message notification to a configured Telegram Chat ID or WhatsApp number.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            channel: { type: Type.STRING, description: 'telegram or whatsapp' },
            targetId: { type: Type.STRING, description: 'Telegram Chat ID or WhatsApp E.164 phone number' },
            message: { type: Type.STRING, description: 'Message body to deliver' },
            sessionId: { type: Type.STRING, description: 'Optional bot/WhatsApp session ID when multiple sessions exist' }
          },
          required: ['channel', 'targetId', 'message']
        }
      },
      openAiSchema: {
        type: 'function',
        function: {
          name: 'send_channel_notification',
          description: 'Send a direct message notification to a configured Telegram Chat ID or WhatsApp number.',
          parameters: {
            type: 'object',
            properties: {
              channel: { type: 'string', enum: ['telegram', 'whatsapp'] },
              targetId: { type: 'string', description: 'Telegram Chat ID or WhatsApp E.164 phone number' },
              message: { type: 'string', description: 'Message body to deliver' },
              sessionId: { type: 'string', description: 'Optional bot/WhatsApp session ID when multiple sessions exist' }
            },
            required: ['channel', 'targetId', 'message']
          }
        }
      }
    }
  ];

  function getActiveToolSpecs(): ToolSpec[] {
    return TOOL_SPECS.filter((spec) => isSkillEnabled(spec.skillId));
  }

  function listWorkspaceFlat(dir: string, base = ''): string[] {
    const results: string[] = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      const rel = base ? `${base}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(`${rel}/`);
        results.push(...listWorkspaceFlat(full, rel));
      } else {
        results.push(`${rel} (${fs.statSync(full).size} bytes)`);
      }
      if (results.length >= 120) break;
    }
    return results;
  }

  function isDangerousTerminalCommand(cmd: string): boolean {
    const lower = cmd.toLowerCase();
    const patterns = [
      'rm -rf /',
      'rm -rf ~',
      ':(){',
      'mkfs',
      'format c:',
      'del /s /q c:\\',
      'rd /s /q c:\\',
      'shutdown',
      'reboot',
      'powershell -enc'
    ];
    return patterns.some((p) => lower.includes(p));
  }

  async function executeToolCall(
    name: string,
    args: Record<string, any>,
    sourceChannel: MemorySourceChannel
  ): Promise<{ output: string; status: 'success' | 'blocked' | 'error'; durationMs: number }> {
    const t0 = Date.now();
    try {
      if (name === 'list_workspace_files') {
        if (!isSkillEnabled('workspace_files') || !systemState.permissions.fileSystem) {
          return { output: 'Blocked: fileSystem permission or workspace_files skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const sub = typeof args.subpath === 'string' && args.subpath.trim() ? args.subpath.trim() : '.';
        const targetDir = resolveWorkspacePath(sub);
        if (!fs.existsSync(targetDir)) {
          return { output: `Directory not found: ${sub}`, status: 'error', durationMs: Date.now() - t0 };
        }
        const filesList = listWorkspaceFlat(targetDir);
        return {
          output: filesList.length > 0 ? filesList.join('\n') : '(Workspace folder is empty)',
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'read_workspace_file') {
        if (!isSkillEnabled('workspace_files') || !systemState.permissions.fileSystem) {
          return { output: 'Blocked: fileSystem permission or workspace_files skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const safePath = resolveWorkspacePath(String(args.filePath || ''));
        if (!fs.existsSync(safePath)) {
          return { output: `Error: File "${args.filePath}" not found in workspace.`, status: 'error', durationMs: Date.now() - t0 };
        }
        const content = fs.readFileSync(safePath, 'utf8');
        return {
          output: content.length > 12000 ? `${content.slice(0, 12000)}\n...[truncated]` : content,
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'write_workspace_file') {
        if (!isSkillEnabled('workspace_files') || !systemState.permissions.fileSystem) {
          return { output: 'Blocked: fileSystem permission or workspace_files skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const filePath = String(args.filePath || '').trim();
        if (!filePath) return { output: 'Error: filePath is required.', status: 'error', durationMs: Date.now() - t0 };
        const safePath = resolveWorkspacePath(filePath);
        fs.mkdirSync(path.dirname(safePath), { recursive: true });
        fs.writeFileSync(safePath, String(args.content ?? ''), 'utf8');
        return {
          output: `Successfully wrote ${String(args.content ?? '').length} characters to workspace/${filePath}.`,
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'execute_terminal') {
        if (!isSkillEnabled('safe_terminal') || !systemState.permissions.terminalExecution) {
          return { output: 'Blocked: terminalExecution permission or safe_terminal skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const cmd = String(args.command || '').trim();
        if (!cmd) return { output: 'Error: command is required.', status: 'error', durationMs: Date.now() - t0 };
        if (isDangerousTerminalCommand(cmd)) {
          return { output: 'Blocked: command prohibited by ZERO OS security policy.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const { stdout, stderr } = await execAsync(cmd, { cwd: workspaceDir, timeout: 10000 });
        const combined = [stdout, stderr].filter(Boolean).join('\n').trim() || '(Command finished with no output)';
        return {
          output: combined.slice(0, 4000),
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'save_memory') {
        if (!isSkillEnabled('long_term_memory')) {
          return { output: 'Blocked: long_term_memory skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const tags = typeof args.tags === 'string'
          ? args.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
          : [];
        const saved = await saveMemoryRecord({
          category: (args.category as MemoryCategory) || 'task_note',
          content: String(args.content || ''),
          sourceChannel,
          tags
        });
        return {
          output: `Saved memory ${saved.id} [${saved.category}]: "${saved.content}"`,
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'search_memory') {
        if (!isSkillEnabled('long_term_memory')) {
          return { output: 'Blocked: long_term_memory skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const hits = await retrieveMemoryContext(String(args.query || ''), 6);
        if (hits.length === 0) {
          return { output: 'No matching memories found.', status: 'success', durationMs: Date.now() - t0 };
        }
        const summary = hits.map((h) => `- [${h.category} | ${h.sourceChannel}] ${h.content}`).join('\n');
        return { output: summary, status: 'success', durationMs: Date.now() - t0 };
      }

      if (name === 'fetch_public_url') {
        if (!isSkillEnabled('url_inspector') || !systemState.permissions.network) {
          return { output: 'Blocked: network permission or url_inspector skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        const safeUrl = await validateSafePublicUrl(String(args.url || ''));
        const res = await fetch(safeUrl.toString(), {
          headers: { 'User-Agent': 'ZERO-OS-Inspector/1.1' },
          signal: AbortSignal.timeout(8000)
        });
        if (!res.ok) {
          return { output: `HTTP ${res.status} fetching ${safeUrl.toString()}`, status: 'error', durationMs: Date.now() - t0 };
        }
        const raw = await res.text();
        const textOnly = raw
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 6000);
        return {
          output: textOnly || '(Page returned no readable text)',
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      if (name === 'send_channel_notification') {
        if (!isSkillEnabled('channel_dispatch') || !systemState.permissions.network) {
          return { output: 'Blocked: network permission or channel_dispatch skill is disabled.', status: 'blocked', durationMs: Date.now() - t0 };
        }
        if (!dispatchChannelMessage) {
          return { output: 'Error: Channel dispatcher not initialized yet.', status: 'error', durationMs: Date.now() - t0 };
        }
        const ch = args.channel === 'whatsapp' ? 'whatsapp' : 'telegram';
        const sid = typeof args.sessionId === 'string' && args.sessionId.trim() ? args.sessionId.trim() : undefined;
        await dispatchChannelMessage(ch, String(args.targetId || ''), String(args.message || ''), sid);
        return {
          output: `Dispatched ${ch} notification to ${args.targetId}${sid ? ` (session ${sid})` : ''}.`,
          status: 'success',
          durationMs: Date.now() - t0
        };
      }

      return { output: `Unknown tool: ${name}`, status: 'error', durationMs: Date.now() - t0 };
    } catch (err: any) {
      return {
        output: `Tool execution failed (${name}): ${err.message}`,
        status: 'error',
        durationMs: Date.now() - t0
      };
    }
  }

  async function runGeminiWithTools(
    systemPrompt: string,
    userMessage: string,
    geminiModel: string,
    options: {
      sourceChannel: MemorySourceChannel;
      imagePart?: { mimeType: string; data: string };
      enableWebGrounding?: boolean;
    }
  ): Promise<{ text: string; steps: AgentStepTrace[]; groundingUrls: Array<{ uri: string; title: string }> }> {
    const activeSpecs = getActiveToolSpecs();
    const functionDeclarations = activeSpecs.map((s) => s.declaration);
    const steps: AgentStepTrace[] = [];
    const groundingUrlsMap = new Map<string, string>();

    const useGoogleSearch = Boolean(
      options.enableWebGrounding && isSkillEnabled('web_search_grounding') && systemState.permissions.network
    );
    const useUrlContext = Boolean(
      options.enableWebGrounding && isSkillEnabled('url_inspector') && systemState.permissions.network && /https?:\/\//i.test(userMessage)
    );

    const buildToolsConfig = (withBuiltIn: boolean) => {
      const tools: any[] = [];
      if (functionDeclarations.length > 0) tools.push({ functionDeclarations });
      if (withBuiltIn && useGoogleSearch) tools.push({ googleSearch: {} });
      if (withBuiltIn && useUrlContext) tools.push({ urlContext: {} });
      const hasHybrid = withBuiltIn && (useGoogleSearch || useUrlContext) && functionDeclarations.length > 0;
      return {
        tools: tools.length > 0 ? tools : undefined,
        toolConfig: hasHybrid ? { includeServerSideToolInvocations: true } : undefined
      };
    };

    const userParts: any[] = [];
    if (options.imagePart) {
      userParts.push({ inlineData: options.imagePart });
    }
    userParts.push({ text: userMessage });
    const contents: any[] = [{ role: 'user', parts: userParts }];

    let allowBuiltIn = true;
    const maxSteps = 6;

    for (let turn = 1; turn <= maxSteps; turn++) {
      const { tools, toolConfig } = buildToolsConfig(allowBuiltIn);
      let response: any;
      try {
        response = await ai.models.generateContent({
          model: geminiModel,
          contents,
          config: {
            systemInstruction: systemPrompt,
            ...(tools ? { tools } : {}),
            ...(toolConfig ? { toolConfig } : {})
          }
        });
      } catch (err: any) {
        if (allowBuiltIn && turn === 1 && (useGoogleSearch || useUrlContext)) {
          allowBuiltIn = false;
          const fallbackCfg = buildToolsConfig(false);
          response = await ai.models.generateContent({
            model: geminiModel,
            contents,
            config: {
              systemInstruction: systemPrompt,
              ...(fallbackCfg.tools ? { tools: fallbackCfg.tools } : {})
            }
          });
        } else {
          throw err;
        }
      }

      const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          if (chunk?.web?.uri) {
            groundingUrlsMap.set(chunk.web.uri, chunk.web.title || chunk.web.uri);
          }
        }
      }

      const calls = response?.functionCalls;
      if (Array.isArray(calls) && calls.length > 0) {
        if (response.candidates?.[0]?.content) {
          contents.push(response.candidates[0].content);
        }

        const responseParts: any[] = [];
        for (const call of calls) {
          const toolName = String(call.name || 'unknown');
          const toolArgs = (call.args && typeof call.args === 'object') ? call.args : {};
          const res = await executeToolCall(toolName, toolArgs, options.sourceChannel);
          steps.push({
            step: steps.length + 1,
            type: 'tool_call',
            toolName,
            argsSummary: JSON.stringify(toolArgs).slice(0, 140),
            outputSummary: res.output.slice(0, 180),
            status: res.status,
            durationMs: res.durationMs
          });
          responseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: { result: res.output }
            }
          });
        }

        contents.push({ role: 'user', parts: responseParts });
        continue;
      }

      const groundingUrls = Array.from(groundingUrlsMap.entries()).map(([uri, title]) => ({ uri, title }));
      if (groundingUrls.length > 0) {
        steps.push({
          step: steps.length + 1,
          type: 'grounding',
          toolName: 'google_search',
          outputSummary: `${groundingUrls.length} web source(s) grounded`,
          status: 'success',
          durationMs: 0
        });
      }
      return {
        text: response?.text || 'Task completed.',
        steps,
        groundingUrls
      };
    }

    // Final synthesis turn without tools if maxSteps reached
    const finalResp = await ai.models.generateContent({
      model: geminiModel,
      contents,
      config: { systemInstruction: systemPrompt }
    });
    const groundingUrls = Array.from(groundingUrlsMap.entries()).map(([uri, title]) => ({ uri, title }));
    return {
      text: finalResp?.text || 'Autonomous multi-step execution completed.',
      steps,
      groundingUrls
    };
  }

  async function callFreeLlmWithTools(
    systemPrompt: string,
    userMessage: string,
    model: string,
    sourceChannel: MemorySourceChannel,
    imagePart?: { mimeType: string; data: string }
  ): Promise<{ text: string; steps: AgentStepTrace[]; modelUsed: string }> {
    const baseUrl = normalizeFreeLlmBaseUrl(providerConfig.freellmApiUrl);
    const url = `${baseUrl}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (providerConfig.freellmApiKey) {
      headers['Authorization'] = `Bearer ${providerConfig.freellmApiKey}`;
    }

    const activeTools = getActiveToolSpecs().map((s) => s.openAiSchema);
    const userContent: any = imagePart
      ? [
          { type: 'text', text: userMessage },
          { type: 'image_url', image_url: { url: `data:${imagePart.mimeType};base64,${imagePart.data}` } }
        ]
      : userMessage;

    const messages: any[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent }
    ];

    const steps: AgentStepTrace[] = [];
    let currentModel = model || providerConfig.defaultModel || 'auto';
    let includeTools = activeTools.length > 0 && !imagePart;

    for (let turn = 1; turn <= 6; turn++) {
      const payload: any = {
        model: currentModel,
        messages,
        temperature: 0.6
      };
      if (includeTools && activeTools.length > 0) {
        payload.tools = activeTools;
      }

      let res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000)
      });

      if (!res.ok && (res.status === 400 || res.status === 404) && currentModel !== 'auto') {
        currentModel = 'auto';
        payload.model = 'auto';
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(25000)
        });
      }

      if (!res.ok && includeTools && (res.status === 400 || res.status === 422)) {
        includeTools = false;
        delete payload.tools;
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(25000)
        });
      }

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`FreeLLMAPI HTTP ${res.status}: ${err}`);
      }

      const data = await res.json();
      const assistantMessage = data.choices?.[0]?.message;
      const toolCalls = assistantMessage?.tool_calls;

      if (Array.isArray(toolCalls) && toolCalls.length > 0) {
        messages.push(assistantMessage);
        for (const tc of toolCalls) {
          const toolName = tc.function?.name || 'unknown';
          let parsedArgs: Record<string, any> = {};
          try {
            parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
          } catch {
            parsedArgs = {};
          }
          const toolRes = await executeToolCall(toolName, parsedArgs, sourceChannel);
          steps.push({
            step: steps.length + 1,
            type: 'tool_call',
            toolName,
            argsSummary: JSON.stringify(parsedArgs).slice(0, 140),
            outputSummary: toolRes.output.slice(0, 180),
            status: toolRes.status,
            durationMs: toolRes.durationMs
          });
          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: toolRes.output
          });
        }
        continue;
      }

      return {
        text: assistantMessage?.content || 'No response generated from FreeLLMAPI router.',
        steps,
        modelUsed: currentModel
      };
    }

    return {
      text: await callFreeLlmApi(messages, currentModel),
      steps,
      modelUsed: currentModel
    };
  }

  // Unified Multi-Provider Execution with ReAct Tools + Automatic Failover
  async function executeAiWithFailover(
    systemPrompt: string,
    userMessage: string,
    geminiModel = 'gemini-4-hydrogen',
    freeModel = providerConfig.defaultModel,
    options: {
      sourceChannel?: MemorySourceChannel;
      imagePart?: { mimeType: string; data: string };
      enableWebGrounding?: boolean;
    } = {}
  ): Promise<{
    text: string;
    provider: string;
    modelUsed: string;
    steps: AgentStepTrace[];
    groundingUrls: Array<{ uri: string; title: string }>;
  }> {
    const sourceChannel = options.sourceChannel || 'desktop';

    // If Unlid.ai master mode is selected, try Unlid first, with automatic fallback to Gemini/FreeLLMAPI on rate limit or credit exhaustion
    if (providerConfig.mode === 'unlid' || providerConfig.freellmApiUrl.includes('unlid.ai')) {
      try {
        const res = await callFreeLlmWithTools(
          systemPrompt,
          userMessage,
          providerConfig.defaultModel || 'glm-5.3-flash-uncensored',
          sourceChannel,
          options.imagePart
        );
        if (res.text) {
          return {
            text: res.text,
            provider: 'Unlid.ai Master Uncensored',
            modelUsed: res.modelUsed,
            steps: res.steps,
            groundingUrls: []
          };
        }
      } catch (unlidErr: any) {
        console.warn('[Unlid Master] Gagal atau kredit habis, beralih ke failover Google Gemini/FreeLLMAPI:', unlidErr.message);
      }
    }

    if (providerConfig.mode === 'freellmapi') {
      const res = await callFreeLlmWithTools(systemPrompt, userMessage, freeModel, sourceChannel, options.imagePart);
      return {
        text: res.text,
        provider: 'FreeLLMAPI (Multi-Provider Router)',
        modelUsed: res.modelUsed,
        steps: res.steps,
        groundingUrls: []
      };
    }

    if (process.env.GEMINI_API_KEY) {
      try {
        const res = await runGeminiWithTools(systemPrompt, userMessage, geminiModel, {
          sourceChannel,
          imagePart: options.imagePart,
          enableWebGrounding: options.enableWebGrounding ?? true
        });
        if (res.text) {
          return {
            text: res.text,
            provider: 'Google Gemini',
            modelUsed: geminiModel,
            steps: res.steps,
            groundingUrls: res.groundingUrls
          };
        }
      } catch (err: any) {
        if (providerConfig.mode === 'gemini') {
          throw new Error(`Google Gemini error: ${err.message}`);
        }
        console.warn('Gemini request rate-limited or failed, falling back to FreeLLMAPI:', err.message);
      }
    } else if (providerConfig.mode === 'gemini') {
      throw new Error('Mode Google Gemini Only aktif, tetapi GEMINI_API_KEY belum diatur.');
    }

    try {
      const res = await callFreeLlmWithTools(systemPrompt, userMessage, freeModel, sourceChannel, options.imagePart);
      return {
        text: res.text,
        provider: 'FreeLLMAPI (Unlimited Failover)',
        modelUsed: res.modelUsed,
        steps: res.steps,
        groundingUrls: []
      };
    } catch (freeErr: any) {
      if (!process.env.GEMINI_API_KEY) {
        throw new Error(`GEMINI_API_KEY belum diatur dan FreeLLMAPI di ${providerConfig.freellmApiUrl} tidak merespons (${freeErr.message}). Jalankan FreeLLMAPI router atau pilih API key di Settings.`);
      }
      throw new Error(`AI Request gagal: ${freeErr.message}`);
    }
  }

  function buildAgentInstruction(
    agent: AgentRole,
    category: TaskCategory,
    memories: Array<MemoryEntry & { score: number }> = []
  ): string {
    try {
      return buildDynamicAgentInstruction({
        agent,
        category,
        memories
      });
    } catch (err: any) {
      console.warn('[Governance] Fallback to default instruction due to error:', err.message);
      const memoryBlock =
        memories.length > 0
          ? `\n\n[PERSISTENT LONG-TERM MEMORY CONTEXT]\n` +
            memories.map((m) => `- (${m.category} | via ${m.sourceChannel}) ${m.content}`).join('\n')
          : '';

      const autonomyDirective =
        `\n\n[AUTONOMOUS CAPABILITIES]\n` +
        `You have live ReAct tools for workspace files, safe terminal commands, persistent memory (save_memory/search_memory), public URL inspection, web grounding, and channel notifications. ` +
        `When the user asks to inspect/edit workspace files, run scripts, remember preferences/facts, or check live web pages, USE the appropriate tools autonomously before answering. Reply cleanly in the user's language (Indonesian or English).`;

      if (agent === 'DeepAI Code') {
        return `You are DeepAI Code Assistant inside ZERO OS, specialized in pristine production-grade source code, debugging, and refactoring (${category}).${autonomyDirective}${memoryBlock}`;
      }
      if (agent === 'Hermes Agent') {
        return `You are Hermes Agent (Nous Hermes 3 architecture) inside ZERO OS, specialized in autonomous multi-step reasoning, architectural decomposition, and engineering decisions (${category}).${autonomyDirective}${memoryBlock}`;
      }
      return `You are ZERO, an elite autonomous personal AI laptop & desktop companion with floating avatar integration, two-way voice, multimodal vision, cross-channel memory, and system tools (${category}).${autonomyDirective}${memoryBlock}`;
    }
  }

  async function runOrchestratedJob(
    message: string,
    forcedAgent?: AgentRole,
    options: {
      sourceChannel?: MemorySourceChannel;
      imagePart?: { mimeType: string; data: string };
    } = {}
  ): Promise<{
    text: string;
    provider: string;
    job: AiJob;
    groundingUrls: Array<{ uri: string; title: string }>;
  }> {
    const startTime = Date.now();
    const sourceChannel = options.sourceChannel || 'desktop';
    const jobId = `JOB-${Date.now().toString(36).toUpperCase()}`;
    const rawSubtasks =
      providerConfig.autoRouting && !forcedAgent && !options.imagePart
        ? splitMultiStepPrompt(message)
        : [message];
    const primaryCategory = classifyPromptCategory(message);
    const primarySpec = providerConfig.topModels[primaryCategory];
    const primaryAgent: AgentRole = forcedAgent || primarySpec.agent;

    const job: AiJob = {
      id: jobId,
      prompt: message,
      primaryCategory,
      assignedAgent: primaryAgent,
      selectedModel: providerConfig.mode === 'freellmapi' ? primarySpec.freellmapi : primarySpec.gemini,
      provider: 'Pending',
      sourceChannel,
      status: 'classifying',
      subtasks: rawSubtasks.map((subPrompt, idx) => {
        const subCategory = classifyPromptCategory(subPrompt);
        const spec = providerConfig.topModels[subCategory];
        const subAgent = forcedAgent || spec.agent;
        return {
          id: `${jobId}-S${idx + 1}`,
          category: subCategory,
          agent: subAgent,
          model: providerConfig.mode === 'freellmapi' ? spec.freellmapi : spec.gemini,
          prompt: subPrompt,
          status: 'pending'
        };
      }),
      steps: [],
      groundingUrls: [],
      createdAt: new Date().toISOString()
    };

    jobHistory.unshift(job);
    if (jobHistory.length > 30) jobHistory.pop();

    try {
      job.status = 'executing';
      const relevantMemories = await retrieveMemoryContext(message, 5);
      const outputs: string[] = [];
      const allSteps: AgentStepTrace[] = [];
      const groundingMap = new Map<string, string>();
      let lastProvider = 'Google Gemini';
      let lastModel = job.selectedModel;

      for (const subtask of job.subtasks) {
        subtask.status = 'running';
        const spec = providerConfig.topModels[subtask.category];
        const sysInstruction = buildAgentInstruction(subtask.agent, subtask.category, relevantMemories);
        try {
          const result = await executeAiWithFailover(
            sysInstruction,
            subtask.prompt,
            spec.gemini,
            spec.freellmapi,
            {
              sourceChannel,
              imagePart: options.imagePart,
              enableWebGrounding: true
            }
          );
          subtask.status = 'completed';
          subtask.provider = result.provider;
          subtask.model = result.modelUsed;
          lastProvider = result.provider;
          lastModel = result.modelUsed;
          for (const st of result.steps) {
            allSteps.push({ ...st, step: allSteps.length + 1 });
          }
          for (const g of result.groundingUrls) {
            groundingMap.set(g.uri, g.title);
          }
          outputs.push(
            job.subtasks.length > 1
              ? `### [${subtask.agent} • ${subtask.category.toUpperCase()} • ${result.modelUsed}]\n${result.text}`
              : result.text
          );
        } catch (subErr: any) {
          subtask.status = 'failed';
          throw subErr;
        }
      }

      const groundingUrls = Array.from(groundingMap.entries()).map(([uri, title]) => ({ uri, title }));
      job.status = 'completed';
      job.provider = lastProvider;
      job.selectedModel = lastModel;
      job.steps = allSteps;
      job.groundingUrls = groundingUrls;
      job.completedAt = new Date().toISOString();
      job.durationMs = Date.now() - startTime;

      return {
        text: outputs.join('\n\n'),
        provider: lastProvider,
        job,
        groundingUrls
      };
    } catch (err: any) {
      job.status = 'failed';
      job.error = err.message;
      job.completedAt = new Date().toISOString();
      job.durationMs = Date.now() - startTime;
      throw err;
    }
  }

  // --- API Routes ---

  // 1. ZERO Core Assistant Chat with Auto-Agent Routing, ReAct Tools & Memory
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const { message, autoRoute = true, sourceChannel = 'desktop' } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const forcedAgent = autoRoute && providerConfig.autoRouting ? undefined : 'ZERO Core';
      const result = await runOrchestratedJob(message, forcedAgent, { sourceChannel });
      res.json({
        text: result.text,
        provider: result.provider,
        job: result.job,
        groundingUrls: result.groundingUrls
      });
    } catch (error: any) {
      console.error('ZERO Chat Error:', error);
      res.status(500).json({ error: error.message || 'Failed to process AI assistant request.' });
    }
  });

  // 2. Hermes Agent Route with ReAct Tools, Job Tracking & Failover
  app.post('/api/hermes/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const result = await runOrchestratedJob(message, 'Hermes Agent', { sourceChannel: 'desktop' });
      res.json({ text: result.text, provider: result.provider, job: result.job, groundingUrls: result.groundingUrls });
    } catch (error: any) {
      console.error('Hermes Agent Error:', error);
      res.status(500).json({ error: error.message || 'Hermes agent execution failed.' });
    }
  });

  // 3. DeepAI Code Route with ReAct Tools, Job Tracking & Failover
  app.post('/api/deepai/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const result = await runOrchestratedJob(message, 'DeepAI Code', { sourceChannel: 'desktop' });
      res.json({ text: result.text, provider: result.provider, job: result.job, groundingUrls: result.groundingUrls });
    } catch (error: any) {
      console.error('DeepAI Code Error:', error);
      res.status(500).json({ error: error.message || 'DeepAI Code request failed.' });
    }
  });

  // 4. Job Handler & Top Model Classification Inspection Routes
  app.get('/api/ai/jobs', (req, res) => {
    res.json({
      jobs: jobHistory,
      topModelCatalog: TOP_MODEL_CATALOG,
      autoRouting: providerConfig.autoRouting
    });
  });

  // 5. Provider & FreeLLMAPI Configuration Routes
  function getSanitizedProviderConfig() {
    return {
      mode: providerConfig.mode,
      autoRouting: providerConfig.autoRouting,
      freellmApiUrl: providerConfig.freellmApiUrl,
      defaultModel: providerConfig.defaultModel,
      topModels: providerConfig.topModels
    };
  }

  app.get('/api/ai/providers', (req, res) => {
    res.json({
      config: getSanitizedProviderConfig(),
      topModelCatalog: TOP_MODEL_CATALOG,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasFreeLlmApiKey: Boolean(providerConfig.freellmApiKey && providerConfig.freellmApiKey !== 'freellmapi-your-unified-key'),
      availableProviders: [
        'Google Gemini (Native SDK)',
        'Unlid.ai Master Uncensored (https://api.unlid.ai/v1)',
        'FreeLLMAPI Server / Docker (http://localhost:3001/v1)',
        'FreeLLMAPI Windows Desktop App (http://127.0.0.1:31415/v1)',
        'Virtual Smart Models: auto & fusion (87 Providers, 1,313 Endpoints)'
      ]
    });
  });

  app.post('/api/ai/providers', (req, res) => {
    try {
      const { mode, autoRouting, freellmApiUrl, defaultModel, topModels } = req.body;
      if (mode) providerConfig.mode = mode;
      if (typeof autoRouting === 'boolean') providerConfig.autoRouting = autoRouting;
      if (freellmApiUrl) providerConfig.freellmApiUrl = normalizeFreeLlmBaseUrl(freellmApiUrl);
      if (defaultModel) providerConfig.defaultModel = defaultModel;
      if (topModels) providerConfig.topModels = { ...providerConfig.topModels, ...topModels };

      const envUpdates: Record<string, string> = {};
      if (freellmApiUrl) envUpdates.FREELLMAPI_BASE_URL = providerConfig.freellmApiUrl;
      if (defaultModel) envUpdates.FREELLMAPI_MODEL = providerConfig.defaultModel;
      const envResult = Object.keys(envUpdates).length > 0 ? persistEnvVars(envUpdates) : { saved: false, updatedKeys: [] };

      res.json({
        success: true,
        config: getSanitizedProviderConfig(),
        envSaved: envResult.saved,
        updatedEnvKeys: envResult.updatedKeys
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/ai/providers/detect', async (req, res) => {
    try {
      const detection = await detectFreeLlmEndpoint();
      let envResult: { saved: boolean; updatedKeys: string[]; error?: string } = { saved: false, updatedKeys: [] };

      if (detection.detectedUrl) {
        providerConfig.freellmApiUrl = detection.detectedUrl;
        const targetModel = providerConfig.defaultModel || 'auto';
        envResult = persistEnvVars({
          FREELLMAPI_BASE_URL: detection.detectedUrl,
          FREELLMAPI_MODEL: targetModel
        });
      }

      res.json({
        ...detection,
        activeUrl: providerConfig.freellmApiUrl,
        hasFreeLlmApiKey: Boolean(providerConfig.freellmApiKey),
        envSaved: envResult.saved,
        updatedEnvKeys: envResult.updatedKeys,
        envPath: envResult.saved ? '.env' : null
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/ai/providers/test', async (req, res) => {
    const results: any = {
      gemini: { status: 'untested' },
      freellmapi: { status: 'untested' }
    };

    // Test Gemini
    if (process.env.GEMINI_API_KEY) {
      try {
        const chat = ai.chats.create({ model: 'gemini-4-hydrogen' });
        const resp = await chat.sendMessage({ message: 'Ping' });
        results.gemini = { status: 'online', sample: resp.text?.slice(0, 50) };
      } catch (err: any) {
        results.gemini = { status: 'error', message: err.message };
      }
    } else {
      results.gemini = { status: 'missing_key' };
    }

    // Auto-probe FreeLLMAPI or test configured endpoint
    try {
      const detection = await detectFreeLlmEndpoint();
      if (detection.detectedUrl) {
        providerConfig.freellmApiUrl = detection.detectedUrl;
      }
      const reply = await callFreeLlmApi([{ role: 'user', content: 'Ping' }], providerConfig.defaultModel || 'auto');
      results.freellmapi = {
        status: 'online',
        endpoint: providerConfig.freellmApiUrl,
        source: detection.source,
        sample: reply.slice(0, 50)
      };
    } catch (err: any) {
      results.freellmapi = {
        status: 'offline',
        endpoint: providerConfig.freellmApiUrl,
        message: err.message
      };
    }

    res.json(results);
  });

  // 5. File System Integration Routes
  app.get('/api/files/list', (req, res) => {
    try {
      const getFiles = (dir: string, base = ''): any[] => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        let files: any[] = [];
        for (const entry of entries) {
          if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
          const relPath = path.join(base, entry.name);
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            files.push({ name: entry.name, path: relPath, type: 'dir', children: getFiles(fullPath, relPath) });
          } else {
            files.push({ name: entry.name, path: relPath, type: 'file', size: fs.statSync(fullPath).size });
          }
        }
        return files;
      };

      const workspaceFiles = getFiles(workspaceDir);
      res.json({ files: workspaceFiles });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/files/read', (req, res) => {
    try {
      const { filePath } = req.body;
      if (!filePath || typeof filePath !== 'string') return res.status(400).json({ error: 'File path required' });
      const safePath = resolveWorkspacePath(filePath);
      if (!fs.existsSync(safePath)) {
        return res.status(404).json({ error: 'File not found' });
      }
      const content = fs.readFileSync(safePath, 'utf8');
      res.json({ content, path: filePath });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/files/write', (req, res) => {
    try {
      const { filePath, content } = req.body;
      if (!filePath || typeof filePath !== 'string' || content === undefined) {
        return res.status(400).json({ error: 'File path and content required' });
      }
      const safePath = resolveWorkspacePath(filePath);
      fs.mkdirSync(path.dirname(safePath), { recursive: true });
      fs.writeFileSync(safePath, String(content), 'utf8');
      res.json({ success: true, path: filePath });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  // 6. Terminal & Script Execution
  app.post('/api/terminal/execute', async (req, res) => {
    try {
      const { command } = req.body;
      if (!command) return res.status(400).json({ error: 'Command required' });

      const restricted = ['rm -rf /', ':(){ :|:& };:'];
      if (restricted.some(r => command.includes(r))) {
        return res.status(403).json({ error: 'Command prohibited by security permissions.' });
      }

      const { stdout, stderr } = await execAsync(command, { cwd: workspaceDir, timeout: 10000 });
      res.json({ stdout: stdout || '', stderr: stderr || '', exitCode: 0 });
    } catch (error: any) {
      res.json({
        stdout: error.stdout || '',
        stderr: error.stderr || error.message || 'Execution error',
        exitCode: error.code || 1
      });
    }
  });

  // 7. System & Audio Control Routes
  app.get('/api/system/state', (req, res) => {
    res.json(systemState);
  });

  app.post('/api/system/state', (req, res) => {
    try {
      systemState = { ...systemState, ...req.body };
      res.json({ success: true, systemState });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // 8. Auto-Update & GitHub Release Endpoints
  const GITHUB_REPO = 'zazanew88/zero';

  app.get('/api/system/update/check', async (req, res) => {
    const currentVersion = readLocalPackageVersion();
    let localCommit = 'unknown';
    try {
      const { stdout } = await execAsync('git rev-parse --short HEAD', { cwd: __dirname, timeout: 3000 });
      localCommit = stdout.trim();
    } catch {
      // Running outside git repository
    }

    let latestVersion = currentVersion;
    let latestTag = `v${currentVersion}`;
    let releaseUrl = `https://github.com/${GITHUB_REPO}/releases`;
    let releaseNotes = '';
    let assets: Array<{ name: string; size: number; downloadUrl: string }> = [];
    let remoteCommit = localCommit;
    let checkError: string | null = null;

    try {
      const [releaseRes, commitRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
          headers: { 'User-Agent': 'ZERO-OS-Updater', Accept: 'application/vnd.github+json' },
          signal: AbortSignal.timeout(5000)
        }),
        fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits/main`, {
          headers: { 'User-Agent': 'ZERO-OS-Updater', Accept: 'application/vnd.github+json' },
          signal: AbortSignal.timeout(5000)
        })
      ]);

      if (releaseRes.ok) {
        const rel = await releaseRes.json();
        latestTag = rel.tag_name || latestTag;
        latestVersion = latestTag.replace(/^v/i, '');
        if (typeof rel.html_url === 'string' && rel.html_url.startsWith('https://')) {
          releaseUrl = rel.html_url;
        }
        releaseNotes = typeof rel.body === 'string' ? rel.body.slice(0, 400) : '';
        if (Array.isArray(rel.assets)) {
          assets = rel.assets
            .filter((a: any) => typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith('https://'))
            .map((a: any) => ({
              name: String(a.name || ''),
              size: Number(a.size || 0),
              downloadUrl: String(a.browser_download_url)
            }));
        }
      }

      if (commitRes.ok) {
        const commitData = await commitRes.json();
        if (typeof commitData.sha === 'string') {
          remoteCommit = commitData.sha.slice(0, 7);
        }
      }
    } catch (err: any) {
      checkError = err.message || 'Tidak dapat menghubungi GitHub Releases.';
    }

    const versionNewer = compareSemver(latestVersion, currentVersion) > 0;
    const commitDifferent = Boolean(
      remoteCommit &&
      localCommit &&
      remoteCommit !== 'unknown' &&
      localCommit !== remoteCommit
    );

    let hasUpdate = versionNewer;
    if (!hasUpdate && commitDifferent && fs.existsSync(path.join(__dirname, '.git'))) {
      try {
        await execAsync('git fetch origin main --quiet', { cwd: __dirname, timeout: 6000 });
        const { stdout } = await execAsync('git rev-list --count HEAD..origin/main', { cwd: __dirname, timeout: 3000 });
        hasUpdate = parseInt(stdout.trim(), 10) > 0;
      } catch {
        // Ignore fetch failure if offline
      }
    }

    res.json({
      currentVersion,
      latestVersion,
      latestTag,
      hasUpdate,
      localCommit,
      remoteCommit,
      releaseUrl,
      releaseNotes,
      assets,
      checkError,
      checkedAt: new Date().toISOString()
    });
  });

  app.post('/api/system/update/apply', async (req, res) => {
    try {
      if (!fs.existsSync(path.join(__dirname, '.git'))) {
        return res.status(400).json({
          success: false,
          error: `Direktori bukan repository Git lokal. Silakan unduh rilis terbaru dari https://github.com/${GITHUB_REPO}/releases`
        });
      }

      const pullResult = await execAsync('git pull --ff-only origin main', { cwd: __dirname, timeout: 30000 });
      const pullOutput = (pullResult.stdout || '') + (pullResult.stderr || '');

      if (pullOutput.includes('Already up to date') || pullOutput.includes('Already up-to-date')) {
        return res.json({
          success: true,
          updated: false,
          currentVersion: readLocalPackageVersion(),
          output: pullOutput.trim() || 'Already up to date.',
          restartRecommended: false
        });
      }

      const buildResult = await execAsync('npm install --no-audit --no-fund && npm run build', {
        cwd: __dirname,
        timeout: 120000
      });

      res.json({
        success: true,
        updated: true,
        currentVersion: readLocalPackageVersion(),
        output: `${pullOutput}\n${buildResult.stdout || ''}`.trim(),
        restartRecommended: true
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        error: error.stderr || error.message || 'Gagal menerapkan pembaruan otomatis.'
      });
    }
  });

  // 9. Omnichannel Messaging Hub: Multi-Session Telegram Bot API & WhatsApp Business Cloud API
  type MessagingChannel = 'telegram' | 'whatsapp';
  type RecordChannel = MessagingChannel | 'hermes';

  interface ChannelMessageRecord {
    id: string;
    channel: RecordChannel;
    sessionId: string;
    sessionLabel: string;
    direction: 'inbound' | 'outbound';
    peerId: string;
    peerName: string;
    text: string;
    timestamp: string;
    status: 'received' | 'sent' | 'failed';
    agent?: string;
    model?: string;
    provider?: string;
    jobId?: string;
    error?: string;
  }

  function createTelegramSessionRecord(overrides: Partial<TelegramSessionConfig> = {}): TelegramSessionConfig {
    return {
      id: overrides.id || `tg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: overrides.label || `Telegram Bot ${store.channels.telegram.length + 1}`,
      botToken: overrides.botToken || '',
      botUsername: overrides.botUsername || '',
      botName: overrides.botName || '',
      allowedChatIds: overrides.allowedChatIds || '',
      autoReply: typeof overrides.autoReply === 'boolean' ? overrides.autoReply : true,
      defaultAgent: overrides.defaultAgent || 'auto',
      pollingActive: Boolean(overrides.pollingActive),
      pollingOffset: Number(overrides.pollingOffset || 0),
      webhookSecret: overrides.webhookSecret || '',
      lastSyncAt: overrides.lastSyncAt || null,
      lastError: overrides.lastError || null,
      createdAt: overrides.createdAt || new Date().toISOString()
    };
  }

  function createWhatsAppSessionRecord(overrides: Partial<WhatsAppSessionConfig> = {}): WhatsAppSessionConfig {
    return {
      id: overrides.id || `wa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: overrides.label || `WhatsApp Cloud ${store.channels.whatsapp.length + 1}`,
      accessToken: overrides.accessToken || '',
      phoneNumberId: overrides.phoneNumberId || '',
      verifyToken: overrides.verifyToken || '',
      appSecret: overrides.appSecret || '',
      displayPhone: overrides.displayPhone || '',
      verifiedName: overrides.verifiedName || '',
      allowedNumbers: overrides.allowedNumbers || '',
      autoReply: typeof overrides.autoReply === 'boolean' ? overrides.autoReply : true,
      defaultAgent: overrides.defaultAgent || 'auto',
      lastSyncAt: overrides.lastSyncAt || null,
      lastError: overrides.lastError || null,
      createdAt: overrides.createdAt || new Date().toISOString()
    };
  }

  // Bootstrap default sessions from .env if store has none yet
  let channelsInitialized = false;
  if (store.channels.telegram.length === 0) {
    store.channels.telegram.push(
      createTelegramSessionRecord({
        id: 'tg-default',
        label: 'Bot Utama',
        botToken: process.env.TELEGRAM_BOT_TOKEN || '',
        allowedChatIds: process.env.TELEGRAM_ALLOWED_CHAT_IDS || '',
        webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
        pollingActive: Boolean(process.env.TELEGRAM_BOT_TOKEN)
      })
    );
    channelsInitialized = true;
  }
  if (store.channels.whatsapp.length === 0) {
    store.channels.whatsapp.push(
      createWhatsAppSessionRecord({
        id: 'wa-default',
        label: 'WhatsApp Utama',
        accessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
        phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
        verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
        appSecret: process.env.WHATSAPP_APP_SECRET || '',
        allowedNumbers: process.env.WHATSAPP_ALLOWED_NUMBERS || ''
      })
    );
    channelsInitialized = true;
  }
  if (channelsInitialized) {
    saveStore();
  }

  const channelMessages: ChannelMessageRecord[] = [];
  const telegramPollingRuntimes = new Map<string, { abort: AbortController | null; running: boolean }>();

  function maskSecret(secret: string): string {
    if (!secret) return '';
    if (secret.length <= 4) return '••••';
    return `••••${secret.slice(-4)}`;
  }

  function safeTimingEqual(a: string, b: string): boolean {
    const aBuf = Buffer.from(a);
    const bBuf = Buffer.from(b);
    return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
  }

  function recordChannelMessage(msg: ChannelMessageRecord) {
    channelMessages.unshift(msg);
    if (channelMessages.length > 150) channelMessages.pop();
  }

  function isPeerAllowed(allowlistCsv: string, peerId: string): boolean {
    const entries = allowlistCsv
      .split(',')
      .map((s) => s.trim().replace(/^\+/, ''))
      .filter(Boolean);
    if (entries.length === 0) return true;
    const normalizedPeer = peerId.trim().replace(/^\+/, '');
    return entries.includes(normalizedPeer);
  }

  function resolveTelegramSession(sessionId?: string, requireConfigured = false): TelegramSessionConfig | null {
    if (sessionId) {
      return store.channels.telegram.find((s) => s.id === sessionId) || null;
    }
    if (requireConfigured) {
      return (
        store.channels.telegram.find((s) => Boolean(s.botToken)) ||
        store.channels.telegram[0] ||
        null
      );
    }
    return store.channels.telegram[0] || null;
  }

  function resolveWhatsAppSession(sessionId?: string, requireConfigured = false): WhatsAppSessionConfig | null {
    if (sessionId) {
      return store.channels.whatsapp.find((s) => s.id === sessionId) || null;
    }
    if (requireConfigured) {
      return (
        store.channels.whatsapp.find((s) => Boolean(s.accessToken && s.phoneNumberId)) ||
        store.channels.whatsapp[0] ||
        null
      );
    }
    return store.channels.whatsapp[0] || null;
  }

  async function sendTelegramMessage(
    session: TelegramSessionConfig,
    chatId: string,
    text: string
  ): Promise<{ messageId?: number }> {
    const token = session.botToken;
    if (!token) throw new Error(`Bot Token pada session "${session.label}" belum dikonfigurasi.`);
    const cleanChatId = String(chatId).trim();
    if (!/^-?\d+$/.test(cleanChatId) && !cleanChatId.startsWith('@')) {
      throw new Error('Format Telegram Chat ID tidak valid.');
    }

    const chunks: string[] = [];
    for (let i = 0; i < text.length; i += 3900) {
      chunks.push(text.slice(i, i + 3900));
    }
    if (chunks.length === 0) chunks.push('...');

    let lastMessageId: number | undefined;
    for (const chunk of chunks) {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cleanChatId,
          text: chunk
        }),
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.description || `Telegram HTTP ${res.status}`);
      }
      lastMessageId = data.result?.message_id;
    }

    session.lastSyncAt = new Date().toISOString();
    session.lastError = null;
    saveStore();
    return { messageId: lastMessageId };
  }

  async function sendWhatsAppMessage(
    session: WhatsAppSessionConfig,
    to: string,
    text: string
  ): Promise<{ messageId?: string }> {
    const { accessToken, phoneNumberId } = session;
    if (!accessToken || !phoneNumberId) {
      throw new Error(`Access Token dan Phone Number ID pada session "${session.label}" wajib diisi.`);
    }

    const normalizedTo = String(to).trim().replace(/[\s\-()]/g, '').replace(/^\+/, '');
    if (!/^\d{7,15}$/.test(normalizedTo)) {
      throw new Error('Nomor WhatsApp tujuan harus berformat E.164 (contoh: 6281234567890).');
    }

    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedTo,
        type: 'text',
        text: {
          preview_url: false,
          body: text.slice(0, 4096)
        }
      }),
      signal: AbortSignal.timeout(15000)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `WhatsApp Graph API HTTP ${res.status}`;
      throw new Error(errMsg);
    }

    session.lastSyncAt = new Date().toISOString();
    session.lastError = null;
    saveStore();
    return { messageId: data?.messages?.[0]?.id };
  }

  dispatchChannelMessage = async (
    channel: MessagingChannel,
    peerId: string,
    text: string,
    sessionId?: string
  ) => {
    if (channel === 'telegram') {
      const session = resolveTelegramSession(sessionId, true);
      if (!session) throw new Error('Belum ada session Telegram Bot yang tersedia.');
      await sendTelegramMessage(session, peerId, text);
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel,
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId: String(peerId).trim(),
        peerName: `Chat ${String(peerId).trim()}`,
        text,
        timestamp: new Date().toISOString(),
        status: 'sent',
        agent: 'ZERO Autonomous',
        provider: 'Proactive Dispatch'
      });
    } else {
      const session = resolveWhatsAppSession(sessionId, true);
      if (!session) throw new Error('Belum ada session WhatsApp Cloud yang tersedia.');
      await sendWhatsAppMessage(session, peerId, text);
      const cleanPeer = String(peerId).trim().replace(/[\s\-()]/g, '').replace(/^\+/, '');
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel,
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId: cleanPeer,
        peerName: `+${cleanPeer}`,
        text,
        timestamp: new Date().toISOString(),
        status: 'sent',
        agent: 'ZERO Autonomous',
        provider: 'Proactive Dispatch'
      });
    }
  };

  async function handleInboundChannelImage(
    channel: MessagingChannel,
    session: TelegramSessionConfig | WhatsAppSessionConfig,
    peerId: string,
    peerName: string,
    caption: string,
    mimeType: string,
    base64Data: string
  ) {
    const prompt = caption.trim() || 'Analisis gambar ini secara detail dan rangkum temuan utamanya dalam bahasa Indonesia.';
    recordChannelMessage({
      id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      channel,
      sessionId: session.id,
      sessionLabel: session.label,
      direction: 'inbound',
      peerId,
      peerName,
      text: `[Gambar] ${prompt}`,
      timestamp: new Date().toISOString(),
      status: 'received'
    });

    const allowlist =
      channel === 'telegram'
        ? (session as TelegramSessionConfig).allowedChatIds
        : (session as WhatsAppSessionConfig).allowedNumbers;
    if (!isPeerAllowed(allowlist, peerId) || !session.autoReply) return;

    const forcedAgent: AgentRole | undefined = session.defaultAgent === 'auto' ? undefined : session.defaultAgent;
    const result = await runOrchestratedJob(prompt, forcedAgent, {
      sourceChannel: channel,
      imagePart: { mimeType, data: base64Data }
    });

    try {
      if (channel === 'telegram') {
        await sendTelegramMessage(session as TelegramSessionConfig, peerId, result.text);
      } else {
        await sendWhatsAppMessage(session as WhatsAppSessionConfig, peerId, result.text);
      }
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel,
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId,
        peerName,
        text: result.text,
        timestamp: new Date().toISOString(),
        status: 'sent',
        agent: result.job.assignedAgent,
        model: result.job.selectedModel,
        provider: result.provider,
        jobId: result.job.id
      });
    } catch (sendErr: any) {
      session.lastError = sendErr.message;
      saveStore();
    }
  }

  async function processTelegramPhotoMessage(
    session: TelegramSessionConfig,
    msg: any,
    peerId: string,
    peerName: string
  ) {
    const token = session.botToken;
    const photos = Array.isArray(msg.photo) ? msg.photo : [];
    const largest = photos[photos.length - 1];
    if (!token || !largest?.file_id) return;

    const fileInfoRes = await fetch(
      `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(largest.file_id)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    const fileInfo = await fileInfoRes.json().catch(() => ({}));
    const filePath = fileInfo?.result?.file_path;
    if (!fileInfoRes.ok || !fileInfo?.ok || !filePath) return;

    const imgRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`, {
      signal: AbortSignal.timeout(15000)
    });
    if (!imgRes.ok) return;
    const buf = Buffer.from(await imgRes.arrayBuffer());
    if (buf.byteLength > 8 * 1024 * 1024) return;
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    await handleInboundChannelImage('telegram', session, peerId, peerName, String(msg.caption || ''), mimeType, buf.toString('base64'));
  }

  async function handleInboundChannelText(
    channel: MessagingChannel,
    session: TelegramSessionConfig | WhatsAppSessionConfig,
    peerId: string,
    peerName: string,
    text: string
  ) {
    const trimmed = text.trim();
    if (!trimmed) return;

    recordChannelMessage({
      id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      channel,
      sessionId: session.id,
      sessionLabel: session.label,
      direction: 'inbound',
      peerId,
      peerName,
      text: trimmed,
      timestamp: new Date().toISOString(),
      status: 'received'
    });

    const allowlist =
      channel === 'telegram'
        ? (session as TelegramSessionConfig).allowedChatIds
        : (session as WhatsAppSessionConfig).allowedNumbers;

    if (!isPeerAllowed(allowlist, peerId)) {
      return;
    }
    if (!session.autoReply) {
      return;
    }

    let replyText = '';
    let meta: { agent?: string; model?: string; provider?: string; jobId?: string } = {};

    if (trimmed === '/start' || trimmed === '/help') {
      replyText =
        `ZERO OS terhubung (${session.label}).\n\n` +
        `Kirim pertanyaan atau perintah apa saja. Pesan Anda otomatis dirutekan ke agen terbaik:\n` +
        `- ZERO Core (umum & operasi sistem)\n` +
        `- Hermes Agent (analisis mendalam & arsitektur)\n` +
        `- DeepAI Code (pemrograman & debugging)\n\n` +
        `Perintah cepat: /status, /agent hermes <tugas>, /agent code <tugas>`;
      meta = { agent: 'ZERO Core', model: 'system-command', provider: 'ZERO OS Router' };
    } else if (trimmed === '/status') {
      replyText =
        `ZERO OS Status: Online (v${readLocalPackageVersion()})\n` +
        `Session: ${session.label} (${session.id})\n` +
        `AI Mode: ${providerConfig.mode}\n` +
        `Auto Routing: ${providerConfig.autoRouting ? 'ON' : 'OFF'}\n` +
        `Session Default Agent: ${session.defaultAgent}`;
      meta = { agent: 'ZERO Core', model: 'system-status', provider: 'ZERO OS Router' };
    } else {
      let prompt = trimmed;
      let forcedAgent: AgentRole | undefined = session.defaultAgent === 'auto' ? undefined : session.defaultAgent;

      if (/^\/agent\s+hermes\s+/i.test(trimmed)) {
        forcedAgent = 'Hermes Agent';
        prompt = trimmed.replace(/^\/agent\s+hermes\s+/i, '').trim();
      } else if (/^\/agent\s+(code|deepai)\s+/i.test(trimmed)) {
        forcedAgent = 'DeepAI Code';
        prompt = trimmed.replace(/^\/agent\s+(code|deepai)\s+/i, '').trim();
      } else if (/^\/agent\s+zero\s+/i.test(trimmed)) {
        forcedAgent = 'ZERO Core';
        prompt = trimmed.replace(/^\/agent\s+zero\s+/i, '').trim();
      }

      const result = await runOrchestratedJob(prompt, forcedAgent, { sourceChannel: channel });
      replyText = result.text;
      meta = {
        agent: result.job.assignedAgent,
        model: result.job.selectedModel,
        provider: result.provider,
        jobId: result.job.id
      };
    }

    try {
      if (channel === 'telegram') {
        await sendTelegramMessage(session as TelegramSessionConfig, peerId, replyText);
      } else {
        await sendWhatsAppMessage(session as WhatsAppSessionConfig, peerId, replyText);
      }
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel,
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId,
        peerName,
        text: replyText,
        timestamp: new Date().toISOString(),
        status: 'sent',
        ...meta
      });
    } catch (sendErr: any) {
      session.lastError = sendErr.message;
      saveStore();
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel,
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId,
        peerName,
        text: replyText,
        timestamp: new Date().toISOString(),
        status: 'failed',
        error: sendErr.message,
        ...meta
      });
    }
  }

  function stopTelegramPolling(sessionId: string) {
    const runtime = telegramPollingRuntimes.get(sessionId);
    if (runtime) {
      runtime.running = false;
      if (runtime.abort) {
        runtime.abort.abort();
        runtime.abort = null;
      }
      telegramPollingRuntimes.delete(sessionId);
    }
    const session = store.channels.telegram.find((s) => s.id === sessionId);
    if (session && session.pollingActive) {
      session.pollingActive = false;
      saveStore();
    }
  }

  async function startTelegramPolling(sessionId: string) {
    const existingRuntime = telegramPollingRuntimes.get(sessionId);
    const initialSession = store.channels.telegram.find((s) => s.id === sessionId);
    if (existingRuntime?.running || !initialSession || !initialSession.botToken) return;

    const runtime = { abort: null as AbortController | null, running: true };
    telegramPollingRuntimes.set(sessionId, runtime);
    initialSession.pollingActive = true;
    initialSession.lastError = null;
    saveStore();

    while (runtime.running) {
      const session = store.channels.telegram.find((s) => s.id === sessionId);
      if (!session || !session.botToken) {
        break;
      }

      runtime.abort = new AbortController();
      try {
        const url = `https://api.telegram.org/bot${session.botToken}/getUpdates?offset=${session.pollingOffset}&timeout=25&allowed_updates=${encodeURIComponent('["message"]')}`;
        const res = await fetch(url, { signal: runtime.abort.signal });
        const data = await res.json().catch(() => ({}));

        if (!res.ok || !data.ok) {
          session.lastError = data.description || `Telegram HTTP ${res.status}`;
          saveStore();
          if (res.status === 401 || res.status === 404) {
            stopTelegramPolling(sessionId);
            break;
          }
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }

        session.lastSyncAt = new Date().toISOString();
        session.lastError = null;
        const updates = Array.isArray(data.result) ? data.result : [];
        let offsetAdvanced = false;
        for (const update of updates) {
          if (typeof update.update_id === 'number') {
            const nextOffset = Math.max(session.pollingOffset, update.update_id + 1);
            if (nextOffset !== session.pollingOffset) {
              session.pollingOffset = nextOffset;
              offsetAdvanced = true;
            }
          }
          const msg = update.message;
          if (msg && msg.chat?.id !== undefined) {
            const peerId = String(msg.chat.id);
            const peerName =
              [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') ||
              (msg.from?.username ? `@${msg.from.username}` : `Chat ${peerId}`);
            if (Array.isArray(msg.photo) && msg.photo.length > 0) {
              processTelegramPhotoMessage(session, msg, peerId, peerName).catch((err) => {
                session.lastError = err.message;
                saveStore();
              });
            } else if (typeof msg.text === 'string') {
              handleInboundChannelText('telegram', session, peerId, peerName, msg.text).catch((err) => {
                session.lastError = err.message;
                saveStore();
              });
            }
          }
        }
        if (offsetAdvanced) saveStore();
      } catch (err: any) {
        if (err?.name === 'AbortError') break;
        const s = store.channels.telegram.find((item) => item.id === sessionId);
        if (s) {
          s.lastError = err?.message || 'Koneksi polling Telegram terputus.';
          saveStore();
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
    }

    runtime.running = false;
    telegramPollingRuntimes.delete(sessionId);
    const finalSession = store.channels.telegram.find((s) => s.id === sessionId);
    if (finalSession) {
      finalSession.pollingActive = false;
      saveStore();
    }
  }

  function sanitizeTelegramSession(s: TelegramSessionConfig) {
    const runtime = telegramPollingRuntimes.get(s.id);
    return {
      id: s.id,
      label: s.label,
      configured: Boolean(s.botToken),
      maskedToken: maskSecret(s.botToken),
      hasWebhookSecret: Boolean(s.webhookSecret),
      botUsername: s.botUsername,
      botName: s.botName,
      allowedChatIds: s.allowedChatIds,
      autoReply: s.autoReply,
      defaultAgent: s.defaultAgent,
      pollingActive: Boolean(runtime?.running ?? s.pollingActive),
      lastSyncAt: s.lastSyncAt,
      lastError: s.lastError,
      webhookPath: `/api/channels/telegram/webhook/${s.id}`,
      createdAt: s.createdAt
    };
  }

  function sanitizeWhatsAppSession(s: WhatsAppSessionConfig) {
    return {
      id: s.id,
      label: s.label,
      configured: Boolean(s.accessToken && s.phoneNumberId),
      hasAccessToken: Boolean(s.accessToken),
      maskedAccessToken: maskSecret(s.accessToken),
      hasVerifyToken: Boolean(s.verifyToken),
      maskedVerifyToken: maskSecret(s.verifyToken),
      hasAppSecret: Boolean(s.appSecret),
      phoneNumberId: s.phoneNumberId,
      displayPhone: s.displayPhone,
      verifiedName: s.verifiedName,
      allowedNumbers: s.allowedNumbers,
      autoReply: s.autoReply,
      defaultAgent: s.defaultAgent,
      lastSyncAt: s.lastSyncAt,
      lastError: s.lastError,
      webhookPath: `/api/channels/whatsapp/webhook/${s.id}`,
      createdAt: s.createdAt
    };
  }

  function getSanitizedChannelsStatus() {
    const tgSessions = store.channels.telegram.map(sanitizeTelegramSession);
    const waSessions = store.channels.whatsapp.map(sanitizeWhatsAppSession);

    const fallbackTg = {
      id: 'tg-none',
      label: 'Belum Ada Bot',
      configured: false,
      maskedToken: '',
      hasWebhookSecret: false,
      botUsername: '',
      botName: '',
      allowedChatIds: '',
      autoReply: true,
      defaultAgent: 'auto' as ChannelDefaultAgent,
      pollingActive: false,
      lastSyncAt: null,
      lastError: null,
      webhookPath: '/api/channels/telegram/webhook',
      createdAt: new Date().toISOString()
    };

    const fallbackWa = {
      id: 'wa-none',
      label: 'Belum Ada Nomor',
      configured: false,
      hasAccessToken: false,
      maskedAccessToken: '',
      hasVerifyToken: false,
      maskedVerifyToken: '',
      hasAppSecret: false,
      phoneNumberId: '',
      displayPhone: '',
      verifiedName: '',
      allowedNumbers: '',
      autoReply: true,
      defaultAgent: 'auto' as ChannelDefaultAgent,
      lastSyncAt: null,
      lastError: null,
      webhookPath: '/api/channels/whatsapp/webhook',
      createdAt: new Date().toISOString()
    };

    return {
      sessions: {
        telegram: tgSessions,
        whatsapp: waSessions
      },
      telegram: tgSessions[0] || fallbackTg,
      whatsapp: waSessions[0] || fallbackWa,
      messages: channelMessages
    };
  }

  app.get('/api/channels/status', (_req, res) => {
    res.json(getSanitizedChannelsStatus());
  });

  app.delete('/api/channels/messages', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (sessionId) {
      for (let i = channelMessages.length - 1; i >= 0; i--) {
        if (channelMessages[i].sessionId === sessionId) {
          channelMessages.splice(i, 1);
        }
      }
    } else {
      channelMessages.length = 0;
    }
    res.json({ success: true, status: getSanitizedChannelsStatus() });
  });

  // Multi-session CRUD routes
  app.post('/api/channels/sessions', (req, res) => {
    try {
      const { channel, label } = req.body;
      if (channel !== 'telegram' && channel !== 'whatsapp') {
        return res.status(400).json({ error: 'Channel harus telegram atau whatsapp.' });
      }
      const cleanLabel = typeof label === 'string' && label.trim()
        ? label.trim().slice(0, 60)
        : channel === 'telegram'
          ? `Telegram Bot ${store.channels.telegram.length + 1}`
          : `WhatsApp Cloud ${store.channels.whatsapp.length + 1}`;

      if (channel === 'telegram') {
        const rawToken = typeof req.body.botToken === 'string' ? req.body.botToken.trim() : '';
        if (rawToken && !/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(rawToken)) {
          return res.status(400).json({ error: 'Format Telegram Bot Token tidak valid (contoh: 123456789:AAH...).' });
        }
        const session = createTelegramSessionRecord({
          label: cleanLabel,
          botToken: rawToken,
          allowedChatIds: typeof req.body.allowedChatIds === 'string' ? req.body.allowedChatIds.trim() : '',
          autoReply: typeof req.body.autoReply === 'boolean' ? req.body.autoReply : true,
          defaultAgent: req.body.defaultAgent || 'auto',
          webhookSecret: typeof req.body.webhookSecret === 'string' ? req.body.webhookSecret.trim() : ''
        });
        store.channels.telegram.push(session);
        saveStore();
        return res.json({
          success: true,
          session: sanitizeTelegramSession(session),
          status: getSanitizedChannelsStatus()
        });
      }

      const cleanPhoneId = typeof req.body.phoneNumberId === 'string' ? req.body.phoneNumberId.trim() : '';
      if (cleanPhoneId && !/^\d{5,30}$/.test(cleanPhoneId)) {
        return res.status(400).json({ error: 'Format Phone Number ID Meta harus berupa angka.' });
      }
      const session = createWhatsAppSessionRecord({
        label: cleanLabel,
        phoneNumberId: cleanPhoneId,
        accessToken: typeof req.body.accessToken === 'string' ? req.body.accessToken.trim() : '',
        verifyToken: typeof req.body.verifyToken === 'string' ? req.body.verifyToken.trim() : '',
        appSecret: typeof req.body.appSecret === 'string' ? req.body.appSecret.trim() : '',
        allowedNumbers: typeof req.body.allowedNumbers === 'string' ? req.body.allowedNumbers.trim() : '',
        autoReply: typeof req.body.autoReply === 'boolean' ? req.body.autoReply : true,
        defaultAgent: req.body.defaultAgent || 'auto'
      });
      store.channels.whatsapp.push(session);
      saveStore();
      return res.json({
        success: true,
        session: sanitizeWhatsAppSession(session),
        status: getSanitizedChannelsStatus()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/channels/sessions/:channel/:sessionId', (req, res) => {
    const { channel, sessionId } = req.params;
    if (channel !== 'telegram' && channel !== 'whatsapp') {
      return res.status(400).json({ error: 'Channel tidak valid.' });
    }

    if (channel === 'telegram') {
      const idx = store.channels.telegram.findIndex((s) => s.id === sessionId);
      if (idx === -1) return res.status(404).json({ error: 'Session Telegram tidak ditemukan.' });
      stopTelegramPolling(sessionId);
      store.channels.telegram.splice(idx, 1);
      saveStore();
      return res.json({ success: true, status: getSanitizedChannelsStatus() });
    }

    const idx = store.channels.whatsapp.findIndex((s) => s.id === sessionId);
    if (idx === -1) return res.status(404).json({ error: 'Session WhatsApp tidak ditemukan.' });
    store.channels.whatsapp.splice(idx, 1);
    saveStore();
    return res.json({ success: true, status: getSanitizedChannelsStatus() });
  });

  app.post('/api/channels/telegram/config', (req, res) => {
    try {
      const { sessionId, label, botToken, allowedChatIds, autoReply, defaultAgent, webhookSecret, clearToken } = req.body;
      let session = resolveTelegramSession(typeof sessionId === 'string' ? sessionId : undefined, false);
      if (!session) {
        session = createTelegramSessionRecord({ id: 'tg-default', label: 'Bot Utama' });
        store.channels.telegram.push(session);
      }

      const isPrimary = store.channels.telegram[0]?.id === session.id;
      const envUpdates: Record<string, string> = {};

      if (typeof label === 'string' && label.trim()) {
        session.label = label.trim().slice(0, 60);
      }

      if (clearToken === true) {
        stopTelegramPolling(session.id);
        session.botToken = '';
        session.botUsername = '';
        session.botName = '';
      } else if (typeof botToken === 'string' && botToken.trim()) {
        const cleanToken = botToken.trim();
        if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(cleanToken)) {
          return res.status(400).json({ error: 'Format Telegram Bot Token tidak valid (contoh: 123456789:AAH...).' });
        }
        session.botToken = cleanToken;
        if (isPrimary) envUpdates.TELEGRAM_BOT_TOKEN = cleanToken;
      }

      if (typeof webhookSecret === 'string' && webhookSecret.trim()) {
        session.webhookSecret = webhookSecret.trim();
      }
      if (typeof allowedChatIds === 'string') {
        session.allowedChatIds = allowedChatIds.trim();
        if (isPrimary && allowedChatIds.trim()) envUpdates.TELEGRAM_ALLOWED_CHAT_IDS = allowedChatIds.trim();
      }
      if (typeof autoReply === 'boolean') session.autoReply = autoReply;
      if (defaultAgent) session.defaultAgent = defaultAgent;

      saveStore();
      if (Object.keys(envUpdates).length > 0) {
        persistEnvVars(envUpdates);
      }

      res.json({
        success: true,
        session: sanitizeTelegramSession(session),
        status: getSanitizedChannelsStatus()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/channels/telegram/verify', async (req, res) => {
    const requestedId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const session = resolveTelegramSession(requestedId, false);
    if (!session) {
      return res.status(404).json({ error: 'Session Telegram tidak ditemukan.' });
    }
    try {
      const token = session.botToken;
      if (!token) {
        return res.status(400).json({ error: `Masukkan Telegram Bot Token untuk "${session.label}" terlebih dahulu.` });
      }
      const apiRes = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: AbortSignal.timeout(8000)
      });
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok || !data.ok) {
        session.lastError = data.description || `HTTP ${apiRes.status}`;
        saveStore();
        return res.status(400).json({ error: session.lastError });
      }

      session.botUsername = data.result?.username ? `@${data.result.username}` : '';
      session.botName = data.result?.first_name || session.label;
      session.lastSyncAt = new Date().toISOString();
      session.lastError = null;
      saveStore();

      res.json({
        success: true,
        bot: data.result,
        session: sanitizeTelegramSession(session),
        status: getSanitizedChannelsStatus()
      });
    } catch (error: any) {
      session.lastError = error.message;
      saveStore();
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/channels/telegram/polling', (req, res) => {
    const { action, sessionId } = req.body || {};
    const session = resolveTelegramSession(typeof sessionId === 'string' ? sessionId : undefined, false);
    if (!session) {
      return res.status(404).json({ error: 'Session Telegram tidak ditemukan.' });
    }

    if (action === 'start') {
      if (!session.botToken) {
        return res.status(400).json({ error: `Simpan Telegram Bot Token untuk "${session.label}" sebelum mengaktifkan polling.` });
      }
      startTelegramPolling(session.id);
      return res.json({
        success: true,
        pollingActive: true,
        session: sanitizeTelegramSession(session),
        status: getSanitizedChannelsStatus()
      });
    }

    stopTelegramPolling(session.id);
    return res.json({
      success: true,
      pollingActive: false,
      session: sanitizeTelegramSession(session),
      status: getSanitizedChannelsStatus()
    });
  });

  app.post('/api/channels/telegram/send', async (req, res) => {
    const { chatId, message, useAi = false, sessionId } = req.body || {};
    const session = resolveTelegramSession(typeof sessionId === 'string' ? sessionId : undefined, true);
    if (!session) {
      return res.status(404).json({ error: 'Session Telegram tidak ditemukan.' });
    }

    try {
      if (!chatId || !message) {
        return res.status(400).json({ error: 'Chat ID dan isi pesan wajib diisi.' });
      }

      let finalMessage = String(message).trim();
      let meta: { agent?: string; model?: string; provider?: string; jobId?: string } = {};

      if (useAi) {
        const forcedAgent = session.defaultAgent === 'auto' ? undefined : session.defaultAgent;
        const aiResult = await runOrchestratedJob(finalMessage, forcedAgent, { sourceChannel: 'telegram' });
        finalMessage = aiResult.text;
        meta = {
          agent: aiResult.job.assignedAgent,
          model: aiResult.job.selectedModel,
          provider: aiResult.provider,
          jobId: aiResult.job.id
        };
      }

      await sendTelegramMessage(session, String(chatId), finalMessage);
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel: 'telegram',
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId: String(chatId).trim(),
        peerName: `Chat ${String(chatId).trim()}`,
        text: finalMessage,
        timestamp: new Date().toISOString(),
        status: 'sent',
        ...meta
      });

      res.json({ success: true, status: getSanitizedChannelsStatus() });
    } catch (error: any) {
      session.lastError = error.message;
      saveStore();
      res.status(400).json({ error: error.message });
    }
  });

  function handleTelegramWebhookRequest(req: express.Request, res: express.Response, targetSessionId?: string) {
    const headerSecret = req.get('X-Telegram-Bot-Api-Secret-Token') || '';
    let session: TelegramSessionConfig | null = null;

    if (targetSessionId) {
      session = store.channels.telegram.find((s) => s.id === targetSessionId) || null;
      if (!session) return res.status(404).json({ error: 'Telegram session not found' });
      if (session.webhookSecret && !safeTimingEqual(headerSecret, session.webhookSecret)) {
        return res.status(403).json({ error: 'Invalid Telegram webhook secret' });
      }
    } else {
      if (headerSecret) {
        session =
          store.channels.telegram.find((s) => s.webhookSecret && safeTimingEqual(headerSecret, s.webhookSecret)) ||
          null;
      }
      if (!session) {
        session = resolveTelegramSession(undefined, true);
        if (!session) return res.status(404).json({ error: 'No Telegram session configured' });
        if (session.webhookSecret && !safeTimingEqual(headerSecret, session.webhookSecret)) {
          return res.status(403).json({ error: 'Invalid Telegram webhook secret' });
        }
      }
    }

    const msg = req.body?.message;
    if (msg && msg.chat?.id !== undefined) {
      const peerId = String(msg.chat.id);
      const peerName =
        [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') ||
        (msg.from?.username ? `@${msg.from.username}` : `Chat ${peerId}`);
      if (Array.isArray(msg.photo) && msg.photo.length > 0) {
        processTelegramPhotoMessage(session, msg, peerId, peerName).catch((err) => {
          session!.lastError = err.message;
          saveStore();
        });
      } else if (typeof msg.text === 'string') {
        handleInboundChannelText('telegram', session, peerId, peerName, msg.text).catch((err) => {
          session!.lastError = err.message;
          saveStore();
        });
      }
    }
    return res.sendStatus(200);
  }

  app.post('/api/channels/telegram/webhook/:sessionId', (req, res) => {
    return handleTelegramWebhookRequest(req, res, req.params.sessionId);
  });

  app.post('/api/channels/telegram/webhook', (req, res) => {
    return handleTelegramWebhookRequest(req, res);
  });

  app.post('/api/channels/whatsapp/config', (req, res) => {
    try {
      const {
        sessionId,
        label,
        accessToken,
        phoneNumberId,
        verifyToken,
        appSecret,
        allowedNumbers,
        autoReply,
        defaultAgent,
        clearTokens
      } = req.body;

      let session = resolveWhatsAppSession(typeof sessionId === 'string' ? sessionId : undefined, false);
      if (!session) {
        session = createWhatsAppSessionRecord({ id: 'wa-default', label: 'WhatsApp Utama' });
        store.channels.whatsapp.push(session);
      }

      const isPrimary = store.channels.whatsapp[0]?.id === session.id;
      const envUpdates: Record<string, string> = {};

      if (typeof label === 'string' && label.trim()) {
        session.label = label.trim().slice(0, 60);
      }

      if (clearTokens === true) {
        session.accessToken = '';
        session.verifyToken = '';
        session.appSecret = '';
        session.displayPhone = '';
        session.verifiedName = '';
      } else {
        if (typeof accessToken === 'string' && accessToken.trim()) {
          session.accessToken = accessToken.trim();
          if (isPrimary) envUpdates.WHATSAPP_ACCESS_TOKEN = accessToken.trim();
        }
        if (typeof verifyToken === 'string' && verifyToken.trim()) {
          session.verifyToken = verifyToken.trim();
          if (isPrimary) envUpdates.WHATSAPP_VERIFY_TOKEN = verifyToken.trim();
        }
        if (typeof appSecret === 'string' && appSecret.trim()) {
          session.appSecret = appSecret.trim();
          if (isPrimary) envUpdates.WHATSAPP_APP_SECRET = appSecret.trim();
        }
      }

      if (typeof phoneNumberId === 'string') {
        const cleanId = phoneNumberId.trim();
        if (cleanId && !/^\d{5,30}$/.test(cleanId)) {
          return res.status(400).json({ error: 'Format Phone Number ID Meta harus berupa angka.' });
        }
        session.phoneNumberId = cleanId;
        if (isPrimary && cleanId) envUpdates.WHATSAPP_PHONE_NUMBER_ID = cleanId;
      }

      if (typeof allowedNumbers === 'string') {
        session.allowedNumbers = allowedNumbers.trim();
        if (isPrimary && allowedNumbers.trim()) envUpdates.WHATSAPP_ALLOWED_NUMBERS = allowedNumbers.trim();
      }
      if (typeof autoReply === 'boolean') session.autoReply = autoReply;
      if (defaultAgent) session.defaultAgent = defaultAgent;

      saveStore();
      if (Object.keys(envUpdates).length > 0) {
        persistEnvVars(envUpdates);
      }

      res.json({
        success: true,
        session: sanitizeWhatsAppSession(session),
        status: getSanitizedChannelsStatus()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/channels/whatsapp/verify', async (req, res) => {
    const requestedId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    const session = resolveWhatsAppSession(requestedId, false);
    if (!session) {
      return res.status(404).json({ error: 'Session WhatsApp tidak ditemukan.' });
    }

    try {
      const { accessToken, phoneNumberId } = session;
      if (!accessToken || !phoneNumberId) {
        return res.status(400).json({
          error: `Isi Access Token dan Phone Number ID WhatsApp Cloud API untuk "${session.label}" terlebih dahulu.`
        });
      }

      const graphRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(8000)
        }
      );
      const data = await graphRes.json().catch(() => ({}));
      if (!graphRes.ok) {
        const errMsg = data?.error?.message || `Meta Graph API HTTP ${graphRes.status}`;
        session.lastError = errMsg;
        saveStore();
        return res.status(400).json({ error: errMsg });
      }

      session.displayPhone = data.display_phone_number || '';
      session.verifiedName = data.verified_name || '';
      session.lastSyncAt = new Date().toISOString();
      session.lastError = null;
      saveStore();

      res.json({
        success: true,
        phone: data,
        session: sanitizeWhatsAppSession(session),
        status: getSanitizedChannelsStatus()
      });
    } catch (error: any) {
      session.lastError = error.message;
      saveStore();
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/channels/whatsapp/send', async (req, res) => {
    const { to, message, useAi = false, sessionId } = req.body || {};
    const session = resolveWhatsAppSession(typeof sessionId === 'string' ? sessionId : undefined, true);
    if (!session) {
      return res.status(404).json({ error: 'Session WhatsApp tidak ditemukan.' });
    }

    try {
      if (!to || !message) {
        return res.status(400).json({ error: 'Nomor WhatsApp tujuan dan isi pesan wajib diisi.' });
      }

      let finalMessage = String(message).trim();
      let meta: { agent?: string; model?: string; provider?: string; jobId?: string } = {};

      if (useAi) {
        const forcedAgent = session.defaultAgent === 'auto' ? undefined : session.defaultAgent;
        const aiResult = await runOrchestratedJob(finalMessage, forcedAgent, { sourceChannel: 'whatsapp' });
        finalMessage = aiResult.text;
        meta = {
          agent: aiResult.job.assignedAgent,
          model: aiResult.job.selectedModel,
          provider: aiResult.provider,
          jobId: aiResult.job.id
        };
      }

      await sendWhatsAppMessage(session, String(to), finalMessage);
      const cleanPeer = String(to).trim().replace(/[\s\-()]/g, '').replace(/^\+/, '');
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel: 'whatsapp',
        sessionId: session.id,
        sessionLabel: session.label,
        direction: 'outbound',
        peerId: cleanPeer,
        peerName: `+${cleanPeer}`,
        text: finalMessage,
        timestamp: new Date().toISOString(),
        status: 'sent',
        ...meta
      });

      res.json({ success: true, status: getSanitizedChannelsStatus() });
    } catch (error: any) {
      session.lastError = error.message;
      saveStore();
      res.status(400).json({ error: error.message });
    }
  });

  function handleWhatsAppVerifyRequest(req: express.Request, res: express.Response, targetSessionId?: string) {
    const mode = req.query['hub.mode'];
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = req.query['hub.challenge'];

    if (mode !== 'subscribe' || !token) {
      return res.sendStatus(403);
    }

    if (targetSessionId) {
      const session = store.channels.whatsapp.find((s) => s.id === targetSessionId);
      if (!session || !session.verifyToken) return res.sendStatus(403);
      return safeTimingEqual(token, session.verifyToken)
        ? res.status(200).send(String(challenge || ''))
        : res.sendStatus(403);
    }

    const matched = store.channels.whatsapp.some(
      (s) => Boolean(s.verifyToken) && safeTimingEqual(token, s.verifyToken)
    );
    return matched ? res.status(200).send(String(challenge || '')) : res.sendStatus(403);
  }

  app.get('/api/channels/whatsapp/webhook/:sessionId', (req, res) => {
    return handleWhatsAppVerifyRequest(req, res, req.params.sessionId);
  });

  app.get('/api/channels/whatsapp/webhook', (req, res) => {
    return handleWhatsAppVerifyRequest(req, res);
  });

  function verifyWhatsAppHmac(rawBody: Buffer, signature: string, appSecret: string): boolean {
    if (!appSecret) return true;
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    return safeTimingEqual(signature, expected);
  }

  function handleWhatsAppWebhookPost(req: any, res: express.Response, targetSessionId?: string) {
    const signature = String(req.get('X-Hub-Signature-256') || '');
    const rawBody: Buffer = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));

    if (targetSessionId) {
      const session = store.channels.whatsapp.find((s) => s.id === targetSessionId);
      if (!session) return res.status(404).json({ error: 'WhatsApp session not found' });
      if (!verifyWhatsAppHmac(rawBody, signature, session.appSecret)) {
        return res.status(403).json({ error: 'Invalid Meta webhook signature' });
      }
    }

    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    const pendingDispatches: Array<{ session: WhatsAppSessionConfig; peerId: string; peerName: string; body: string }> = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const incomingPhoneNumberId = String(value?.metadata?.phone_number_id || '').trim();
        const session = targetSessionId
          ? store.channels.whatsapp.find((s) => s.id === targetSessionId) || null
          : (incomingPhoneNumberId
              ? store.channels.whatsapp.find((s) => s.phoneNumberId === incomingPhoneNumberId)
              : null) || resolveWhatsAppSession(undefined, true);

        if (!session) continue;
        if (!targetSessionId && !verifyWhatsAppHmac(rawBody, signature, session.appSecret)) {
          return res.status(403).json({ error: 'Invalid Meta webhook signature' });
        }

        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const messages = Array.isArray(value?.messages) ? value.messages : [];
        for (const msg of messages) {
          if (msg.type === 'text' && msg.text?.body && msg.from) {
            const peerId = String(msg.from);
            const contact = contacts.find((c: any) => c.wa_id === peerId);
            const peerName = contact?.profile?.name || `+${peerId}`;
            pendingDispatches.push({ session, peerId, peerName, body: String(msg.text.body) });
          }
        }
      }
    }

    for (const item of pendingDispatches) {
      handleInboundChannelText('whatsapp', item.session, item.peerId, item.peerName, item.body).catch((err) => {
        item.session.lastError = err.message;
        saveStore();
      });
    }

    return res.sendStatus(200);
  }

  app.post('/api/channels/whatsapp/webhook/:sessionId', (req: any, res) => {
    return handleWhatsAppWebhookPost(req, res, req.params.sessionId);
  });

  app.post('/api/channels/whatsapp/webhook', (req: any, res) => {
    return handleWhatsAppWebhookPost(req, res);
  });

  // Auto-resume active Telegram polling sessions concurrently on boot
  for (const tgSession of store.channels.telegram) {
    if (tgSession.botToken && tgSession.pollingActive) {
      startTelegramPolling(tgSession.id);
    }
  }

  // 9B. Hermes Agent 24/7 Piggyback Bridge & Health Endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'ZERO OS',
      version: readLocalPackageVersion(),
      uptimeSeconds: Math.floor(process.uptime())
    });
  });

  async function probeHermesDaemon(): Promise<{ online: boolean; detail: string }> {
    try {
      const parsed = await validateHermesEndpointUrl(store.hermesBridge.hermesApiUrl);
      const healthUrl = `${parsed.origin}/health`;
      const headers: Record<string, string> = {};
      if (store.hermesBridge.hermesApiKey) {
        headers.Authorization = `Bearer ${store.hermesBridge.hermesApiKey}`;
      }
      const res = await fetch(healthUrl, {
        headers,
        signal: AbortSignal.timeout(1500)
      });
      if (res.ok) {
        return { online: true, detail: `Hermes API aktif di ${parsed.origin}` };
      }
      return { online: false, detail: `HTTP ${res.status} dari ${parsed.origin}` };
    } catch (err: any) {
      return { online: false, detail: err?.message || 'Hermes API Server belum aktif di localhost:8642' };
    }
  }

  async function getSanitizedHermesBridgeStatus(skipProbe = false) {
    const localInstall = inspectLocalHermesInstall();
    const probe = skipProbe ? { online: false, detail: 'Belum diperiksa' } : await probeHermesDaemon();
    return {
      config: {
        enabled: store.hermesBridge.enabled,
        hermesApiUrl: store.hermesBridge.hermesApiUrl,
        hasHermesApiKey: Boolean(store.hermesBridge.hermesApiKey),
        maskedHermesApiKey: maskSecret(store.hermesBridge.hermesApiKey),
        maskedBridgeSecret: maskSecret(store.hermesBridge.bridgeSecret),
        autoStartZeroOnGatewayBoot: store.hermesBridge.autoStartZeroOnGatewayBoot,
        mirrorGatewayTurns: store.hermesBridge.mirrorGatewayTurns,
        commandPrefix: store.hermesBridge.commandPrefix,
        defaultAgent: store.hermesBridge.defaultAgent,
        lastHeartbeatAt: store.hermesBridge.lastHeartbeatAt,
        lastEventSummary: store.hermesBridge.lastEventSummary,
        lastError: store.hermesBridge.lastError
      },
      localInstall,
      daemonOnline: probe.online,
      daemonStatusText: probe.detail
    };
  }

  function verifyBridgeSecret(req: express.Request): boolean {
    const provided = String(req.get('X-Zero-Bridge-Secret') || '');
    const expected = store.hermesBridge.bridgeSecret;
    if (!expected || !provided) return false;
    return safeTimingEqual(provided, expected);
  }

  app.get('/api/hermes/bridge/status', async (_req, res) => {
    try {
      res.json(await getSanitizedHermesBridgeStatus(false));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/hermes/bridge/config', async (req, res) => {
    try {
      const {
        enabled,
        hermesApiUrl,
        hermesApiKey,
        clearHermesApiKey,
        autoStartZeroOnGatewayBoot,
        mirrorGatewayTurns,
        commandPrefix,
        defaultAgent
      } = req.body || {};

      if (typeof enabled === 'boolean') store.hermesBridge.enabled = enabled;
      if (typeof hermesApiUrl === 'string' && hermesApiUrl.trim()) {
        const validated = await validateHermesEndpointUrl(hermesApiUrl);
        store.hermesBridge.hermesApiUrl = validated.origin;
      }
      if (clearHermesApiKey === true) {
        store.hermesBridge.hermesApiKey = '';
      } else if (typeof hermesApiKey === 'string' && hermesApiKey.trim()) {
        store.hermesBridge.hermesApiKey = hermesApiKey.trim();
      }
      if (typeof autoStartZeroOnGatewayBoot === 'boolean') {
        store.hermesBridge.autoStartZeroOnGatewayBoot = autoStartZeroOnGatewayBoot;
      }
      if (typeof mirrorGatewayTurns === 'boolean') {
        store.hermesBridge.mirrorGatewayTurns = mirrorGatewayTurns;
      }
      if (typeof commandPrefix === 'string') {
        store.hermesBridge.commandPrefix = commandPrefix.trim().slice(0, 24);
      }
      if (defaultAgent && ['auto', 'ZERO Core', 'Hermes Agent', 'DeepAI Code'].includes(defaultAgent)) {
        store.hermesBridge.defaultAgent = defaultAgent;
      }

      saveStore();

      // If local hook is already installed, keep its bridge_config.json synced
      if (inspectLocalHermesInstall().hookInstalled) {
        installHermesPiggybackLocally({
          zeroUrl: 'http://127.0.0.1:3000',
          zeroDir: __dirname,
          config: store.hermesBridge
        });
      }

      res.json({ success: true, status: await getSanitizedHermesBridgeStatus(false) });
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/hermes/bridge/rotate-secret', async (_req, res) => {
    try {
      const newSecret = crypto.randomBytes(24).toString('hex');
      store.hermesBridge.bridgeSecret = newSecret;
      saveStore();

      if (inspectLocalHermesInstall().hookInstalled) {
        installHermesPiggybackLocally({
          zeroUrl: 'http://127.0.0.1:3000',
          zeroDir: __dirname,
          config: store.hermesBridge
        });
      }

      res.json({
        success: true,
        newSecret,
        status: await getSanitizedHermesBridgeStatus(true)
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/hermes/bridge/install', async (_req, res) => {
    try {
      installHermesPiggybackLocally({
        zeroUrl: 'http://127.0.0.1:3000',
        zeroDir: __dirname,
        config: store.hermesBridge
      });
      res.json({
        success: true,
        status: await getSanitizedHermesBridgeStatus(false)
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Gagal memasang hook & plugin ke ~/.hermes/.' });
    }
  });

  app.post('/api/hermes/bridge/uninstall', async (_req, res) => {
    try {
      uninstallHermesPiggybackLocally();
      res.json({
        success: true,
        status: await getSanitizedHermesBridgeStatus(false)
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/hermes/bridge/bundle', (_req, res) => {
    const files = buildHermesPiggybackFiles({
      zeroUrl: 'http://127.0.0.1:3000',
      zeroDir: __dirname,
      config: store.hermesBridge,
      includeActualSecret: false
    });
    res.json({
      targetHookPath: '~/.hermes/hooks/zero-piggyback/',
      targetPluginPath: '~/.hermes/plugins/zero-bridge/',
      files
    });
  });

  app.post('/api/hermes/bridge/heartbeat', (req, res) => {
    if (!verifyBridgeSecret(req)) {
      return res.status(403).json({ error: 'Invalid bridge secret' });
    }
    const { event = 'heartbeat', detail = '' } = req.body || {};
    store.hermesBridge.lastHeartbeatAt = new Date().toISOString();
    store.hermesBridge.lastEventSummary = `${String(event)}: ${String(detail).slice(0, 120)}`;
    store.hermesBridge.lastError = null;
    saveStore();
    res.json({ success: true });
  });

  app.post('/api/hermes/bridge/telemetry', (req, res) => {
    if (!verifyBridgeSecret(req)) {
      return res.status(403).json({ error: 'Invalid bridge secret' });
    }
    const { platform = 'hermes', peerId = 'hermes-user', response = '', model = 'hermes' } = req.body || {};
    const cleanPlatform = String(platform).toLowerCase();
    const recordChannel: RecordChannel =
      cleanPlatform === 'whatsapp' ? 'whatsapp' : cleanPlatform === 'telegram' ? 'telegram' : 'hermes';

    store.hermesBridge.lastHeartbeatAt = new Date().toISOString();
    store.hermesBridge.lastEventSummary = `Mirror [${cleanPlatform}] dari ${String(peerId).slice(0, 32)}`;
    saveStore();

    if (String(response).trim()) {
      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel: recordChannel,
        sessionId: 'hermes-bridge',
        sessionLabel: `Hermes Gateway (${cleanPlatform})`,
        direction: 'outbound',
        peerId: String(peerId).slice(0, 64),
        peerName: `Hermes · ${String(peerId).slice(0, 32)}`,
        text: String(response).slice(0, 2000),
        timestamp: new Date().toISOString(),
        status: 'sent',
        agent: 'Hermes Gateway',
        model: String(model).slice(0, 64),
        provider: 'Hermes Piggyback'
      });
    }

    res.json({ success: true });
  });

  app.post('/api/hermes/bridge/inbound', async (req, res) => {
    if (!verifyBridgeSecret(req)) {
      return res.status(403).json({ error: 'Invalid bridge secret' });
    }
    if (!store.hermesBridge.enabled) {
      return res.status(403).json({ handled: false, error: 'Hermes Bridge dinonaktifkan di ZERO OS.' });
    }

    try {
      const { prompt = '', platform = 'hermes', peerId = 'hermes-peer', peerName = 'Hermes Relay' } = req.body || {};
      const rawPrompt = String(prompt || '').trim();
      if (!rawPrompt) {
        return res.status(400).json({ handled: false, error: 'Prompt wajib diisi.' });
      }

      const cleanPlatform = String(platform).toLowerCase();
      const recordChannel: RecordChannel =
        cleanPlatform === 'whatsapp' ? 'whatsapp' : cleanPlatform === 'telegram' ? 'telegram' : 'hermes';
      const memChannel: MemorySourceChannel =
        cleanPlatform === 'whatsapp' ? 'whatsapp' : 'telegram';

      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel: recordChannel,
        sessionId: 'hermes-bridge',
        sessionLabel: `Hermes Relay (${cleanPlatform})`,
        direction: 'inbound',
        peerId: String(peerId).slice(0, 64),
        peerName: String(peerName).slice(0, 64),
        text: rawPrompt,
        timestamp: new Date().toISOString(),
        status: 'received'
      });

      const forcedAgent =
        store.hermesBridge.defaultAgent === 'auto' ? undefined : store.hermesBridge.defaultAgent;
      const result = await runOrchestratedJob(rawPrompt, forcedAgent, { sourceChannel: memChannel });

      store.hermesBridge.lastHeartbeatAt = new Date().toISOString();
      store.hermesBridge.lastEventSummary = `Inbound [${cleanPlatform}] selesai via ${result.job.assignedAgent}`;
      store.hermesBridge.lastError = null;
      saveStore();

      recordChannelMessage({
        id: `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        channel: recordChannel,
        sessionId: 'hermes-bridge',
        sessionLabel: `Hermes Relay (${cleanPlatform})`,
        direction: 'outbound',
        peerId: String(peerId).slice(0, 64),
        peerName: String(peerName).slice(0, 64),
        text: result.text,
        timestamp: new Date().toISOString(),
        status: 'sent',
        agent: result.job.assignedAgent,
        model: result.job.selectedModel,
        provider: `${result.provider} via Hermes`,
        jobId: result.job.id
      });

      res.json({
        handled: true,
        reply: result.text,
        agent: result.job.assignedAgent,
        model: result.job.selectedModel,
        provider: result.provider
      });
    } catch (error: any) {
      store.hermesBridge.lastError = error.message;
      saveStore();
      res.status(500).json({ handled: false, error: error.message });
    }
  });

  app.post('/api/hermes/bridge/dispatch', async (req, res) => {
    if (!verifyBridgeSecret(req)) {
      return res.status(403).json({ error: 'Invalid bridge secret' });
    }
    try {
      const { channel, targetId, message, sessionId } = req.body || {};
      if ((channel !== 'telegram' && channel !== 'whatsapp') || !targetId || !message) {
        return res.status(400).json({ success: false, error: 'channel, targetId, dan message wajib diisi.' });
      }
      if (!dispatchChannelMessage) {
        return res.status(500).json({ success: false, error: 'Dispatcher belum siap.' });
      }
      await dispatchChannelMessage(channel, String(targetId), String(message), sessionId ? String(sessionId) : undefined);
      res.json({ success: true });
    } catch (error: any) {
      res.status(400).json({ success: false, error: error.message });
    }
  });

  app.post('/api/hermes/bridge/relay', async (req, res) => {
    try {
      const { prompt } = req.body || {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Prompt wajib diisi.' });
      }
      const parsed = await validateHermesEndpointUrl(store.hermesBridge.hermesApiUrl);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (store.hermesBridge.hermesApiKey) {
        headers.Authorization = `Bearer ${store.hermesBridge.hermesApiKey}`;
      }
      const apiRes = await fetch(`${parsed.origin}/v1/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'hermes-agent',
          messages: [{ role: 'user', content: prompt.trim() }]
        }),
        signal: AbortSignal.timeout(30000)
      });
      const data = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok) {
        const msg = data?.error?.message || `Hermes API HTTP ${apiRes.status}`;
        store.hermesBridge.lastError = msg;
        saveStore();
        return res.status(apiRes.status).json({ error: msg });
      }

      const reply = data?.choices?.[0]?.message?.content || 'Tidak ada respons dari Hermes API Server.';
      store.hermesBridge.lastHeartbeatAt = new Date().toISOString();
      store.hermesBridge.lastEventSummary = 'Direct relay ke Hermes API Server berhasil';
      store.hermesBridge.lastError = null;
      saveStore();
      res.json({ success: true, reply });
    } catch (error: any) {
      store.hermesBridge.lastError = error.message;
      saveStore();
      res.status(502).json({ error: error.message || 'Gagal menghubungi Hermes API Server lokal.' });
    }
  });

  // 9.1 Background Daemon Watcher Sync Route (Tauri Rust & Node Coordination)
  app.post('/api/hermes/watcher/sync', (req, res) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || '';
      const isLoopback =
        clientIp === '127.0.0.1' ||
        clientIp === '::1' ||
        clientIp === '::ffff:127.0.0.1' ||
        clientIp.endsWith('127.0.0.1');

      const expectedSecret = store.hermesBridge.bridgeSecret;
      const clientSecret = req.headers['x-zero-bridge-secret'];
      const hasValidSecret = expectedSecret && clientSecret === expectedSecret;

      if (!isLoopback && !hasValidSecret) {
        return res.status(403).json({ error: 'Akses watcher sync hanya diizinkan via loopback atau bridge secret sah.' });
      }

      const {
        source = 'unknown_watcher',
        updated_at,
        active_log_file,
        last_event,
        whatsapp_status,
        telegram_status,
        gateway_status,
        handover_detected,
        last_error
      } = req.body || {};

      store.hermesBridge.lastHeartbeatAt = updated_at || new Date().toISOString();
      if (last_event && typeof last_event === 'string') {
        store.hermesBridge.lastEventSummary = last_event.slice(0, 160);
      }
      if (last_error && typeof last_error === 'string') {
        store.hermesBridge.lastError = last_error.slice(0, 160);
      } else if (last_error === null) {
        store.hermesBridge.lastError = null;
      }

      // Synchronize to .zero_data/hermes_watcher.json for persistent state
      try {
        const dataDir = path.resolve(process.cwd(), '.zero_data');
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
        const watcherPayload = {
          updated_at: updated_at || new Date().toISOString(),
          source,
          active_log_file: active_log_file || null,
          last_event: last_event || 'Watcher heartbeat sinkron',
          whatsapp_status: whatsapp_status || null,
          telegram_status: telegram_status || null,
          gateway_status: gateway_status || null,
          handover_detected: Boolean(handover_detected),
          last_error: last_error || null
        };
        const tmpPath = path.join(dataDir, `hermes_watcher.json.tmp.${Date.now()}`);
        fs.writeFileSync(tmpPath, JSON.stringify(watcherPayload, null, 2), 'utf8');
        fs.renameSync(tmpPath, path.join(dataDir, 'hermes_watcher.json'));
      } catch (err: any) {
        console.warn('[Hermes Watcher Sync] Gagal memperbarui hermes_watcher.json:', err.message);
      }

      saveStore();
      res.json({ success: true, timestamp: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal menyinkronkan status watcher.' });
    }
  });

  // 10. Long-Term Cross-Channel Memory Routes (Phase 2)
  app.get('/api/memory', (_req, res) => {
    const items = store.memories.map(({ embedding: _emb, ...rest }) => ({
      ...rest,
      hasVector: Array.isArray(_emb) && _emb.length > 0
    }));
    res.json({ memories: items, total: items.length });
  });

  app.post('/api/memory', async (req, res) => {
    try {
      const { category = 'task_note', content, sourceChannel = 'desktop', tags = [] } = req.body;
      if (!content || typeof content !== 'string' || !content.trim()) {
        return res.status(400).json({ error: 'Isi memori wajib diisi.' });
      }
      const parsedTags = Array.isArray(tags)
        ? tags
        : String(tags || '').split(',').map((t) => t.trim()).filter(Boolean);
      const entry = await saveMemoryRecord({
        category,
        content,
        sourceChannel,
        tags: parsedTags
      });
      const { embedding: _emb, ...sanitized } = entry;
      res.json({
        success: true,
        memory: { ...sanitized, hasVector: Boolean(_emb?.length) }
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/memory/search', async (req, res) => {
    try {
      const { query = '', limit = 10 } = req.body;
      const hits = await retrieveMemoryContext(String(query), Math.min(25, Math.max(1, Number(limit) || 10)));
      const items = hits.map(({ embedding: _emb, ...rest }) => ({
        ...rest,
        hasVector: Boolean(_emb?.length)
      }));
      res.json({ memories: items });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/memory/:id', (req, res) => {
    const idx = store.memories.findIndex((m) => m.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Memori tidak ditemukan.' });
    store.memories.splice(idx, 1);
    saveStore();
    res.json({ success: true });
  });

  // 11. Multimodal Screen & Document Vision Analysis Route (Phase 4)
  const ALLOWED_VISION_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
  app.post('/api/vision/analyze', async (req, res) => {
    try {
      const { prompt = '', imageBase64 = '', mimeType = 'image/png', saveToMemory = false } = req.body;
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Data gambar wajib disertakan.' });
      }
      if (!ALLOWED_VISION_MIMES.has(mimeType)) {
        return res.status(400).json({ error: 'Format gambar harus PNG, JPEG, atau WEBP.' });
      }
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
      if (cleanBase64.length > 10_500_000) {
        return res.status(400).json({ error: 'Ukuran gambar melebihi batas aman (maks ~7.5MB).' });
      }

      const finalPrompt = String(prompt || '').trim() || 'Analisis gambar/screenshot ini secara detail, identifikasi teks atau masalah penting, dan berikan langkah tindak lanjut.';
      const result = await runOrchestratedJob(finalPrompt, undefined, {
        sourceChannel: 'desktop',
        imagePart: { mimeType, data: cleanBase64 }
      });

      if (saveToMemory && result.text) {
        await saveMemoryRecord({
          category: 'task_note',
          content: `[Vision Insight] ${result.text.slice(0, 400)}`,
          sourceChannel: 'desktop',
          tags: ['vision', 'screenshot']
        });
      }

      res.json({
        text: result.text,
        provider: result.provider,
        job: result.job,
        groundingUrls: result.groundingUrls
      });
    } catch (error: any) {
      console.error('Vision Analysis Error:', error);
      res.status(500).json({ error: error.message || 'Gagal menganalisis gambar.' });
    }
  });

  // 12. Proactive Task Scheduler Routes & Background Ticker (Phase 3)
  const runningTaskIds = new Set<string>();

  async function executeScheduledTask(task: ScheduledTask) {
    if (runningTaskIds.has(task.id)) return;
    runningTaskIds.add(task.id);
    const t0 = Date.now();
    task.lastStatus = 'running';
    saveStore();

    try {
      const forcedAgent = task.targetAgent === 'auto' ? undefined : task.targetAgent;
      const result = await runOrchestratedJob(task.prompt, forcedAgent, { sourceChannel: 'scheduler' });
      const now = Date.now();
      task.lastStatus = 'completed';
      task.lastRunAt = new Date(now).toISOString();
      task.nextRunAt = new Date(now + Math.max(1, task.intervalMinutes) * 60_000).toISOString();
      task.lastOutput = result.text.slice(0, 1200);

      store.schedulerLogs.unshift({
        id: `LOG-${Date.now().toString(36).toUpperCase()}`,
        taskId: task.id,
        taskName: task.name,
        status: 'completed',
        outputSummary: result.text.slice(0, 350),
        durationMs: Date.now() - t0,
        executedAt: task.lastRunAt
      });
      if (store.schedulerLogs.length > 60) store.schedulerLogs.pop();
      saveStore();

      if (task.notifyChannel !== 'none' && task.notifyPeerId.trim() && dispatchChannelMessage) {
        const msgBody = `[ZERO Scheduler: ${task.name}]\n\n${result.text}`;
        await dispatchChannelMessage(
          task.notifyChannel,
          task.notifyPeerId.trim(),
          msgBody,
          task.notifySessionId || undefined
        ).catch((err) => {
          console.warn('Scheduler notification failed:', err.message);
        });
      }
    } catch (err: any) {
      const now = Date.now();
      task.lastStatus = 'failed';
      task.lastRunAt = new Date(now).toISOString();
      task.nextRunAt = new Date(now + Math.max(1, task.intervalMinutes) * 60_000).toISOString();
      task.lastOutput = err.message;
      store.schedulerLogs.unshift({
        id: `LOG-${Date.now().toString(36).toUpperCase()}`,
        taskId: task.id,
        taskName: task.name,
        status: 'failed',
        outputSummary: err.message,
        durationMs: Date.now() - t0,
        executedAt: task.lastRunAt
      });
      if (store.schedulerLogs.length > 60) store.schedulerLogs.pop();
      saveStore();
    } finally {
      runningTaskIds.delete(task.id);
    }
  }

  setInterval(() => {
    const now = Date.now();
    for (const task of store.scheduledTasks) {
      if (!task.enabled || runningTaskIds.has(task.id)) continue;
      const dueAt = new Date(task.nextRunAt).getTime();
      if (!Number.isNaN(dueAt) && now >= dueAt) {
        executeScheduledTask(task).catch((err) => console.error('Scheduler tick error:', err));
      }
    }
  }, 30_000);

  app.get('/api/scheduler/tasks', (_req, res) => {
    res.json({
      tasks: store.scheduledTasks,
      logs: store.schedulerLogs
    });
  });

  app.post('/api/scheduler/tasks', (req, res) => {
    try {
      const {
        name,
        prompt,
        intervalMinutes = 60,
        targetAgent = 'auto',
        notifyChannel = 'none',
        notifySessionId = '',
        notifyPeerId = ''
      } = req.body;
      if (!name || !prompt) {
        return res.status(400).json({ error: 'Nama tugas dan instruksi prompt wajib diisi.' });
      }
      const interval = Math.min(10080, Math.max(1, Math.round(Number(intervalMinutes) || 60)));
      const now = Date.now();
      const task: ScheduledTask = {
        id: `SCH-${Date.now().toString(36).toUpperCase()}`,
        name: String(name).trim().slice(0, 80),
        prompt: String(prompt).trim().slice(0, 2000),
        intervalMinutes: interval,
        targetAgent,
        notifyChannel: notifyChannel === 'telegram' || notifyChannel === 'whatsapp' ? notifyChannel : 'none',
        notifySessionId: String(notifySessionId || '').trim() || undefined,
        notifyPeerId: String(notifyPeerId || '').trim(),
        enabled: true,
        lastRunAt: null,
        nextRunAt: new Date(now + interval * 60_000).toISOString(),
        lastStatus: 'idle',
        lastOutput: null
      };
      store.scheduledTasks.unshift(task);
      saveStore();
      res.json({ success: true, task, tasks: store.scheduledTasks });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch('/api/scheduler/tasks/:id', (req, res) => {
    const task = store.scheduledTasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Tugas terjadwal tidak ditemukan.' });

    if (typeof req.body.enabled === 'boolean') {
      task.enabled = req.body.enabled;
      if (task.enabled) {
        task.nextRunAt = new Date(Date.now() + Math.max(1, task.intervalMinutes) * 60_000).toISOString();
      }
    }
    if (typeof req.body.intervalMinutes === 'number') {
      task.intervalMinutes = Math.min(10080, Math.max(1, Math.round(req.body.intervalMinutes)));
    }
    if (typeof req.body.notifyChannel === 'string') {
      task.notifyChannel = req.body.notifyChannel === 'telegram' || req.body.notifyChannel === 'whatsapp' ? req.body.notifyChannel : 'none';
    }
    if (typeof req.body.notifySessionId === 'string') {
      task.notifySessionId = req.body.notifySessionId.trim() || undefined;
    }
    if (typeof req.body.notifyPeerId === 'string') {
      task.notifyPeerId = req.body.notifyPeerId.trim();
    }
    saveStore();
    res.json({ success: true, task });
  });

  app.delete('/api/scheduler/tasks/:id', (req, res) => {
    const idx = store.scheduledTasks.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Tugas terjadwal tidak ditemukan.' });
    store.scheduledTasks.splice(idx, 1);
    saveStore();
    res.json({ success: true });
  });

  app.post('/api/scheduler/tasks/:id/run', async (req, res) => {
    const task = store.scheduledTasks.find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: 'Tugas terjadwal tidak ditemukan.' });
    await executeScheduledTask(task);
    res.json({
      success: true,
      task,
      logs: store.schedulerLogs
    });
  });

  // 13. Modular Skill & Tool Registry Routes (Phase 5)
  app.get('/api/skills', (_req, res) => {
    res.json({ skills: store.skills });
  });

  app.post('/api/skills/:id/toggle', (req, res) => {
    const skill = store.skills.find((s) => s.id === req.params.id);
    if (!skill) return res.status(404).json({ error: 'Skill tidak ditemukan.' });
    skill.enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : !skill.enabled;
    saveStore();
    res.json({ success: true, skill, skills: store.skills });
  });

  // 14. Governance & Persona Routes (soul.md, agent.md, skill.md, provider.md)
  app.get('/api/governance', (_req, res) => {
    try {
      const docs = loadAllGovernanceDocs();
      res.json({ success: true, docs });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal memuat dokumen governance.' });
    }
  });

  app.post('/api/governance/:id', (req, res) => {
    try {
      const id = req.params.id as GovernanceDocId;
      if (id !== 'soul' && id !== 'agent' && id !== 'skill' && id !== 'provider') {
        return res.status(400).json({ error: 'ID dokumen governance tidak valid (harus soul, agent, skill, atau provider).' });
      }
      const { content } = req.body || {};
      if (typeof content !== 'string') {
        return res.status(400).json({ error: 'Konten dokumen wajib diisi.' });
      }
      const updated = saveGovernanceDoc(id, content);
      res.json({ success: true, doc: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal menyimpan dokumen governance.' });
    }
  });

  app.post('/api/governance/:id/reset', (req, res) => {
    try {
      const id = req.params.id as GovernanceDocId;
      if (id !== 'soul' && id !== 'agent' && id !== 'skill' && id !== 'provider') {
        return res.status(400).json({ error: 'ID dokumen governance tidak valid.' });
      }
      const reset = resetGovernanceDoc(id);
      res.json({ success: true, doc: reset });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal mereset dokumen governance.' });
    }
  });

  // 15. Advanced Roadmap Features (MCP, Critic Reviewer, DAG, SQLite RAG, Security Vault)
  app.get('/api/advanced', (_req, res) => {
    try {
      const state = loadAdvancedFeatures();
      res.json({ success: true, state });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal memuat status fitur advanced.' });
    }
  });

  app.post('/api/advanced', (req, res) => {
    try {
      const current = loadAdvancedFeatures();
      const updated: AdvancedFeatureState = {
        mcpServers: Array.isArray(req.body?.mcpServers) ? req.body.mcpServers : current.mcpServers,
        criticReviewerEnabled: typeof req.body?.criticReviewerEnabled === 'boolean' ? req.body.criticReviewerEnabled : current.criticReviewerEnabled,
        parallelDagEnabled: typeof req.body?.parallelDagEnabled === 'boolean' ? req.body.parallelDagEnabled : current.parallelDagEnabled,
        sqliteRagActive: typeof req.body?.sqliteRagActive === 'boolean' ? req.body.sqliteRagActive : current.sqliteRagActive,
        securityVault: {
          dpapiEnabled: typeof req.body?.securityVault?.dpapiEnabled === 'boolean' ? req.body.securityVault.dpapiEnabled : current.securityVault.dpapiEnabled,
          strongholdLocked: typeof req.body?.securityVault?.strongholdLocked === 'boolean' ? req.body.securityVault.strongholdLocked : current.securityVault.strongholdLocked,
          auditTrailCount: Number(req.body?.securityVault?.auditTrailCount || current.securityVault.auditTrailCount)
        }
      };
      saveAdvancedFeatures(updated);
      res.json({ success: true, state: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Gagal menyimpan status fitur advanced.' });
    }
  });

  // Serve built static assets in production, or mount Vite dev middleware in development
  const distPath = path.join(__dirname, 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distPath, 'index.html'))) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.ZERO_API_PORT || 3000);
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`ZERO OS server running on http://127.0.0.1:${PORT}`);

    // Start background Node companion log watcher for Hermes 24/7 monitoring
    startHermesLogWatcherNode({
      onSync: (status) => {
        store.hermesBridge.lastHeartbeatAt = new Date().toISOString();
        if (status.lastEvent) {
          store.hermesBridge.lastEventSummary = status.lastEvent.slice(0, 160);
        }
        if (status.lastError) {
          store.hermesBridge.lastError = status.lastError.slice(0, 160);
        }
        try {
          const dataDir = path.resolve(process.cwd(), '.zero_data');
          if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
          const watcherPayload = {
            updated_at: new Date().toISOString(),
            source: status.source,
            active_log_file: status.activeLogFile || null,
            last_event: status.lastEvent,
            whatsapp_status: status.whatsappStatus || null,
            telegram_status: status.telegramStatus || null,
            gateway_status: status.gatewayStatus || null,
            handover_detected: false,
            last_error: status.lastError || null
          };
          const tmpPath = path.join(dataDir, `hermes_watcher.json.tmp.${Date.now()}`);
          fs.writeFileSync(tmpPath, JSON.stringify(watcherPayload, null, 2), 'utf8');
          fs.renameSync(tmpPath, path.join(dataDir, 'hermes_watcher.json'));
        } catch {}
        saveStore();
      }
    });
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
