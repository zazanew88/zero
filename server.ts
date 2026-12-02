import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';

const execAsync = promisify(exec);
const __dirname = path.resolve();

type TaskCategory = 'coding' | 'reasoning' | 'system_ops' | 'creative' | 'general';
type AgentRole = 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

interface ProviderConfig {
  mode: 'auto' | 'gemini' | 'freellmapi';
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

interface AiJob {
  id: string;
  prompt: string;
  primaryCategory: TaskCategory;
  assignedAgent: AgentRole;
  selectedModel: string;
  provider: string;
  status: 'queued' | 'classifying' | 'routing' | 'executing' | 'completed' | 'failed';
  subtasks: SubTaskResult[];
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

const ALLOWED_ENV_KEYS = new Set(['FREELLMAPI_BASE_URL', 'FREELLMAPI_MODEL']);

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
  app.use(express.json());

  // Initialize Gemini AI client server-side
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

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
    messages: Array<{ role: string; content: string }>, 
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
        signal: AbortSignal.timeout(20000)
      });
    };

    let res = await sendChat(model);

    // If specific model is not enabled in user's FreeLLMAPI fallback chain, automatically retry with FreeLLMAPI virtual model "auto"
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

  // Unified Multi-Provider Execution with Automatic Failover
  async function executeAiWithFailover(
    systemPrompt: string, 
    userMessage: string, 
    geminiModel = 'gemini-4-hydrogen',
    freeModel = providerConfig.defaultModel
  ): Promise<{ text: string; provider: string; modelUsed: string }> {
    // 1. If user explicitly selected FreeLLMAPI router only
    if (providerConfig.mode === 'freellmapi') {
      const text = await callFreeLlmApi([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ], freeModel);
      return { text, provider: 'FreeLLMAPI (Multi-Provider Router)', modelUsed: freeModel };
    }

    // 2. Try Gemini first if API key is present
    if (process.env.GEMINI_API_KEY) {
      try {
        const chat = ai.chats.create({
          model: geminiModel,
          config: { systemInstruction: systemPrompt }
        });
        const response = await chat.sendMessage({ message: userMessage });
        if (response.text) {
          return { text: response.text, provider: 'Google Gemini', modelUsed: geminiModel };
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

    // 3. Fallback to FreeLLMAPI (or primary if no Gemini key)
    try {
      const text = await callFreeLlmApi([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ], freeModel);
      return { text, provider: 'FreeLLMAPI (Unlimited Failover)', modelUsed: freeModel };
    } catch (freeErr: any) {
      if (!process.env.GEMINI_API_KEY) {
        throw new Error(`GEMINI_API_KEY belum diatur dan FreeLLMAPI di ${providerConfig.freellmApiUrl} tidak merespons (${freeErr.message}). Jalankan FreeLLMAPI router atau pilih API key di Settings.`);
      }
      throw new Error(`AI Request gagal: ${freeErr.message}`);
    }
  }

  function buildAgentInstruction(agent: AgentRole, category: TaskCategory): string {
    if (agent === 'DeepAI Code') {
      return `You are DeepAI Code Assistant inside ZERO OS, specialized in pristine production-grade source code, debugging, and refactoring (${category}). Reply concisely in the user's language (Indonesian or English) with clean code blocks.`;
    }
    if (agent === 'Hermes Agent') {
      return `You are Hermes Agent (Nous Hermes 3 architecture) inside ZERO OS, specialized in autonomous multi-step reasoning, architectural decomposition, and engineering decisions (${category}). Provide structured, actionable analysis in the user's language.`;
    }
    return `You are ZERO, an elite personal AI laptop & desktop companion with floating avatar integration, voice communication, workspace file control, and system command handling (${category}). Answer concisely, naturally (suitable to be spoken aloud by voice TTS), and accurately in the user's language.`;
  }

  async function runOrchestratedJob(
    message: string,
    forcedAgent?: AgentRole
  ): Promise<{ text: string; provider: string; job: AiJob }> {
    const startTime = Date.now();
    const jobId = `JOB-${Date.now().toString(36).toUpperCase()}`;
    const rawSubtasks = providerConfig.autoRouting && !forcedAgent ? splitMultiStepPrompt(message) : [message];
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
      createdAt: new Date().toISOString()
    };

    jobHistory.unshift(job);
    if (jobHistory.length > 30) jobHistory.pop();

    try {
      job.status = 'executing';
      const outputs: string[] = [];
      let lastProvider = 'Google Gemini';
      let lastModel = job.selectedModel;

      for (const subtask of job.subtasks) {
        subtask.status = 'running';
        const spec = providerConfig.topModels[subtask.category];
        const sysInstruction = buildAgentInstruction(subtask.agent, subtask.category);
        try {
          const result = await executeAiWithFailover(
            sysInstruction,
            subtask.prompt,
            spec.gemini,
            spec.freellmapi
          );
          subtask.status = 'completed';
          subtask.provider = result.provider;
          subtask.model = result.modelUsed;
          lastProvider = result.provider;
          lastModel = result.modelUsed;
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

      job.status = 'completed';
      job.provider = lastProvider;
      job.selectedModel = lastModel;
      job.completedAt = new Date().toISOString();
      job.durationMs = Date.now() - startTime;

      return {
        text: outputs.join('\n\n'),
        provider: lastProvider,
        job
      };
    } catch (err: any) {
      job.status = 'failed';
      job.error = err.message;
      job.completedAt = new Date().toISOString();
      job.durationMs = Date.now() - startTime;
      throw err;
    }
  }

  // Mock initial workspace files if none exist
  const workspaceDir = path.join(__dirname, 'workspace');
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, 'hello_jarvis.py'), '# ZERO OS Python Automation Script\nimport os\n\ndef main():\n    print("ZERO AI Laptop Assistant initialized successfully.")\n    print(f"Current working directory: {os.getcwd()}")\n\nif __name__ == "__main__":\n    main()\n');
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

  // --- API Routes ---

  // 1. ZERO Core Assistant Chat with Auto-Agent Routing & Job Handler
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const { message, autoRoute = true } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const forcedAgent = autoRoute && providerConfig.autoRouting ? undefined : 'ZERO Core';
      const result = await runOrchestratedJob(message, forcedAgent);
      res.json({
        text: result.text,
        provider: result.provider,
        job: result.job
      });
    } catch (error: any) {
      console.error('ZERO Chat Error:', error);
      res.status(500).json({ error: error.message || 'Failed to process AI assistant request.' });
    }
  });

  // 2. Hermes Agent Route with Job Tracking & Failover
  app.post('/api/hermes/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const result = await runOrchestratedJob(message, 'Hermes Agent');
      res.json({ text: result.text, provider: result.provider, job: result.job });
    } catch (error: any) {
      console.error('Hermes Agent Error:', error);
      res.status(500).json({ error: error.message || 'Hermes agent execution failed.' });
    }
  });

  // 3. DeepAI Code Route with Job Tracking & Failover
  app.post('/api/deepai/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const result = await runOrchestratedJob(message, 'DeepAI Code');
      res.json({ text: result.text, provider: result.provider, job: result.job });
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
          if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'openjarvis_src') continue;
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

  function resolveWorkspacePath(filePath: string): string {
    const resolvedBase = path.resolve(workspaceDir);
    const resolvedTarget = path.resolve(resolvedBase, filePath);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
      throw new Error('Invalid file path outside workspace directory');
    }
    return resolvedTarget;
  }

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

  // 7. System & Audio Control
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

  // Serve built static assets in production, or mount Vite dev middleware in development
  const distPath = path.join(__dirname, 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distPath, 'index.html'))) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZERO OS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
