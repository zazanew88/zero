import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';

const execAsync = promisify(exec);
const __dirname = path.resolve();

interface ProviderConfig {
  mode: 'auto' | 'gemini' | 'freellmapi';
  freellmApiUrl: string;
  freellmApiKey: string;
  defaultModel: string;
}

let providerConfig: ProviderConfig = {
  mode: 'auto',
  freellmApiUrl: process.env.FREELLMAPI_BASE_URL || 'http://localhost:8000/v1',
  freellmApiKey: process.env.FREELLMAPI_API_KEY || 'sk-freellmapi',
  defaultModel: 'meta-llama/llama-3.3-70b-instruct'
};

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
  ): Promise<{ text: string; provider: string }> {
    // 1. If user explicitly selected FreeLLMAPI router only
    if (providerConfig.mode === 'freellmapi') {
      const text = await callFreeLlmApi([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ], freeModel);
      return { text, provider: 'FreeLLMAPI (Multi-Provider Router)' };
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
          return { text: response.text, provider: 'Google Gemini' };
        }
      } catch (err: any) {
        console.warn('Gemini request rate-limited or failed, falling back to FreeLLMAPI:', err.message);
        // Fallback to FreeLLMAPI below
      }
    }

    // 3. Fallback to FreeLLMAPI (or primary if no Gemini key)
    try {
      const text = await callFreeLlmApi([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ], freeModel);
      return { text, provider: 'FreeLLMAPI (Unlimited Failover)' };
    } catch (freeErr: any) {
      if (!process.env.GEMINI_API_KEY) {
        throw new Error(`Kunci Gemini API belum diatur dan FreeLLMAPI di ${providerConfig.freellmApiUrl} tidak merespons (${freeErr.message}). Silakan jalankan FreeLLMAPI router di laptop Anda atau isi GEMINI_API_KEY.`);
      }
      throw new Error(`AI Request gagal: ${freeErr.message}`);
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

  // 1. ZERO Core Assistant Chat with Automatic Failover
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const systemInstruction = `You are ZERO, an elite personal AI laptop assistant featuring floating avatar integration, full command over system files, scripts, audio control, and terminal execution. Answer concisely, professionally, and with authoritative technical precision. Format code blocks clearly when discussing scripts.`;

      const result = await executeAiWithFailover(systemInstruction, message, 'gemini-4-hydrogen', 'meta-llama/llama-3.3-70b-instruct');
      res.json({ text: result.text, provider: result.provider });
    } catch (error: any) {
      console.error('ZERO Chat Error:', error);
      res.status(500).json({ error: error.message || 'Failed to process AI assistant request.' });
    }
  });

  // 2. Hermes Agent Route with Failover
  app.post('/api/hermes/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const systemInstruction = `You are Hermes Agent (Nous Hermes 3 architecture), an advanced autonomous reasoning and multi-step agent designed for complex problem solving, tool orchestration, and systems engineering. Provide structured, methodical, and expert analytical outputs.`;

      const result = await executeAiWithFailover(systemInstruction, message, 'gemini-4-neon', 'nousresearch/hermes-3-llama-3.1-405b');
      res.json({ text: result.text, provider: result.provider });
    } catch (error: any) {
      console.error('Hermes Agent Error:', error);
      res.status(500).json({ error: error.message || 'Hermes agent execution failed.' });
    }
  });

  // 3. DeepAI Code Route with Failover
  app.post('/api/deepai/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      const systemInstruction = `You are DeepAI Code Assistant, specialized in generating pristine, production-grade source code, debugging complex bugs, refactoring modules, and explaining technical architectures across Python, JavaScript, TypeScript, C++, and Go.`;

      const result = await executeAiWithFailover(systemInstruction, message, 'gemini-4-hydrogen', 'qwen/qwen-2.5-coder-32b-instruct');
      res.json({ text: result.text, provider: result.provider });
    } catch (error: any) {
      console.error('DeepAI Code Error:', error);
      res.status(500).json({ error: error.message || 'DeepAI Code request failed.' });
    }
  });

  // 4. Provider & FreeLLMAPI Configuration Routes
  app.get('/api/ai/providers', (req, res) => {
    res.json({
      config: providerConfig,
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
      const { mode, freellmApiUrl, freellmApiKey, defaultModel } = req.body;
      if (mode) providerConfig.mode = mode;
      if (freellmApiUrl) providerConfig.freellmApiUrl = freellmApiUrl;
      if (freellmApiKey !== undefined) providerConfig.freellmApiKey = freellmApiKey;
      if (defaultModel) providerConfig.defaultModel = defaultModel;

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
