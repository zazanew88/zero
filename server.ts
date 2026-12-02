import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { exec } from 'child_process';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';

const execAsync = promisify(exec);
const __dirname = path.resolve();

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

  // Mock initial workspace files if none exist
  const workspaceDir = path.join(__dirname, 'workspace');
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
    fs.writeFileSync(path.join(workspaceDir, 'hello_jarvis.py'), '# OpenJarvis Python Automation Script\nimport os\n\ndef main():\n    print("Jarvis AI Laptop Assistant initialized successfully.")\n    print(f"Current working directory: {os.getcwd()}")\n\nif __name__ == "__main__":\n    main()\n');
    fs.writeFileSync(path.join(workspaceDir, 'system_config.json'), JSON.stringify({
      version: "3.5.0",
      assistant: "OpenJarvis Pro",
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

  // API Routes

  // 1. Gemini AI Chat / Voice Command Assistant
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) {
        return res.status(400).json({ error: 'Message is required' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({
          error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in the Settings > Secrets panel.'
        });
      }

      const systemInstruction = `You are ZERO, an elite personal AI laptop assistant featuring floating avatar integration, full command over system files, scripts, audio control, and terminal execution. Answer concisely, professionally, and with authoritative technical precision. Format code blocks clearly when discussing scripts.`;

      const chat = ai.chats.create({
        model: 'gemini-4-hydrogen',
        config: { systemInstruction }
      });

      const response = await chat.sendMessage({ message });
      res.json({ text: response.text || 'ZERO operational. How may I assist your system?' });
    } catch (error: any) {
      console.error('Gemini Chat Error:', error);
      res.status(500).json({ error: error.message || 'Failed to process AI assistant request.' });
    }
  });

  // 2. Hermes Agent Integration Route
  app.post('/api/hermes/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: 'GEMINI_API_KEY required for Hermes Agent reasoning.' });
      }

      const systemInstruction = `You are Hermes Agent (Nous Hermes 3 architecture), an advanced autonomous reasoning and multi-step agent designed for complex problem solving, tool orchestration, and systems engineering. Provide structured, methodical, and expert analytical outputs.`;

      const chat = ai.chats.create({
        model: 'gemini-4-neon',
        config: { systemInstruction }
      });

      const response = await chat.sendMessage({ message });
      res.json({ text: response.text || 'Hermes Agent online and ready.' });
    } catch (error: any) {
      console.error('Hermes Agent Error:', error);
      res.status(500).json({ error: error.message || 'Hermes agent execution failed.' });
    }
  });

  // 3. DeepAI Code Integration Route (https://deepai.org/chat/ai-code)
  app.post('/api/deepai/chat', async (req, res) => {
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: 'Message is required' });

      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({ error: 'GEMINI_API_KEY required for DeepAI Code generation.' });
      }

      const systemInstruction = `You are DeepAI Code Assistant, specialized in generating pristine, production-grade source code, debugging complex bugs, refactoring modules, and explaining technical architectures across Python, JavaScript, TypeScript, C++, and Go.`;

      const chat = ai.chats.create({
        model: 'gemini-4-hydrogen',
        config: { systemInstruction }
      });

      const response = await chat.sendMessage({ message });
      res.json({ text: response.text || 'DeepAI Code Assistant ready.' });
    } catch (error: any) {
      console.error('DeepAI Code Error:', error);
      res.status(500).json({ error: error.message || 'DeepAI Code request failed.' });
    }
  });

  // 4. File System Integration Routes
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

  // 5. Terminal & Script Execution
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

  // 6. System & Audio Control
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
    console.log(`OpenJarvis Pro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
