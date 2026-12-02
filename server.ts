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
    rankReason: 'Optimasi generasi kode, refactoring, dan debugging presisi tinggi'
  },
  reasoning: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'nousresearch/hermes-3-llama-3.1-405b',
    agent: 'Hermes Agent',
    label: 'Deep Reasoning & Architecture',
    rankReason: 'Penalaran multi-langkah, perencanaan arsitektur, dan analisis kompleks'
  },
  system_ops: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'meta-llama/llama-3.3-70b-instruct',
    agent: 'ZERO Core',
    label: 'OS, Workspace & Terminal Ops',
    rankReason: 'Respons cepat untuk kontrol laptop, skrip terminal, dan manajemen file'
  },
  creative: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'mistralai/mistral-large-latest',
    agent: 'ZERO Core',
    label: 'Voice Dialogue & Creative',
    rankReason: 'Komunikasi natural dua arah dan penyusunan konten terstruktur'
  },
  general: {
    gemini: 'gemini-4-hydrogen',
    freellmapi: 'meta-llama/llama-3.3-70b-instruct',
    agent: 'ZERO Core',
    label: 'Balanced Fast Assistant',
    rankReason: 'Keseimbangan kecepatan dan akurasi untuk perintah harian'
  }
};

let providerConfig: ProviderConfig = {
  mode: 'auto',
  autoRouting: true,
  freellmApiUrl: process.env.FREELLMAPI_BASE_URL || 'http://localhost:8000/v1',
  freellmApiKey: process.env.FREELLMAPI_API_KEY || 'sk-freellmapi',
  defaultModel: 'meta-llama/llama-3.3-70b-instruct',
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

  // Call FreeLLMAPI / OpenAI-compatible endpoint with failover routing
  async function callFreeLlmApi(
    messages: Array<{ role: string; content: string }>, 
    model = providerConfig.defaultModel
  ): Promise<string> {
    const url = `${providerConfig.freellmApiUrl.replace(/\/+$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${providerConfig.freellmApiKey || 'sk-free'}`
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7
      }),
      signal: AbortSignal.timeout(15000)
    });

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
  app.get('/api/ai/providers', (req, res) => {
    res.json({
      config: providerConfig,
      topModelCatalog: TOP_MODEL_CATALOG,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      availableProviders: [
        'Google Gemini (Native SDK)',
        'FreeLLMAPI Local Router (87 Providers, 1,313 Endpoints)',
        'OpenRouter Free Tier (Llama 3.3, Mistral, Qwen)',
        'Groq / SambaNova / Cerebras High-Speed Free'
      ]
    });
  });

  app.post('/api/ai/providers', (req, res) => {
    try {
      const { mode, autoRouting, freellmApiUrl, freellmApiKey, defaultModel, topModels } = req.body;
      if (mode) providerConfig.mode = mode;
      if (typeof autoRouting === 'boolean') providerConfig.autoRouting = autoRouting;
      if (freellmApiUrl) providerConfig.freellmApiUrl = freellmApiUrl;
      if (freellmApiKey !== undefined) providerConfig.freellmApiKey = freellmApiKey;
      if (defaultModel) providerConfig.defaultModel = defaultModel;
      if (topModels) providerConfig.topModels = { ...providerConfig.topModels, ...topModels };

      res.json({ success: true, config: providerConfig });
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

    // Test FreeLLMAPI endpoint
    try {
      const reply = await callFreeLlmApi([{ role: 'user', content: 'Ping' }]);
      results.freellmapi = { status: 'online', sample: reply.slice(0, 50) };
    } catch (err: any) {
      results.freellmapi = { status: 'offline', message: err.message };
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

  app.post('/api/files/read', (req, res) => {
    try {
      const { filePath } = req.body;
      if (!filePath) return res.status(400).json({ error: 'File path required' });
      const safePath = path.join(workspaceDir, filePath);
      if (!fs.existsSync(safePath)) {
        return res.status(404).json({ error: 'File not found' });
      }
      const content = fs.readFileSync(safePath, 'utf8');
      res.json({ content, path: filePath });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/files/write', (req, res) => {
    try {
      const { filePath, content } = req.body;
      if (!filePath || content === undefined) return res.status(400).json({ error: 'File path and content required' });
      const safePath = path.join(workspaceDir, filePath);
      fs.mkdirSync(path.dirname(safePath), { recursive: true });
      fs.writeFileSync(safePath, content, 'utf8');
      res.json({ success: true, path: filePath });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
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

  // Setup Vite middleware for React frontend in development
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZERO OS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
