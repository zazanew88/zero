import React, { useState, useEffect, useRef } from 'react';
import { 
  Terminal, Mic, MicOff, FolderTree, Cpu, Volume2, VolumeX, Shield, 
  Settings, Play, Send, RefreshCw, FileText, CheckCircle2, AlertTriangle, 
  Lock, Unlock, Zap, Activity, HardDrive, Wifi, Sparkles, Code, Edit3, Save, Bot, CpuIcon
} from 'lucide-react';
import { FloatingAvatar } from './components/FloatingAvatar';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  time: string;
  provider?: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'command' | 'hermes' | 'deepai' | 'files' | 'terminal' | 'system' | 'permissions'>('command');
  const [isOverlayOnly, setIsOverlayOnly] = useState(false);
  
  // AI Chat & Voice State (Jarvis / ZERO)
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'ZERO online. All laptop subsystems, local workspace files, audio controls, and FreeLLMAPI failover router are fully operational.', time: 'Just now', provider: 'Google Gemini / FreeLLMAPI Router' }
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Hermes Agent State
  const [hermesMessages, setHermesMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'Hermes Agent (Nous Hermes 3 architecture) initialized. Ready for multi-step reasoning, architectural decomposition, and failover-protected execution.', time: 'Just now', provider: 'Nous Hermes 3 / Failover Router' }
  ]);
  const [hermesInput, setHermesInput] = useState('');
  const [hermesThinking, setHermesThinking] = useState(false);
  const hermesEndRef = useRef<HTMLDivElement>(null);

  // DeepAI Code State
  const [deepaiMessages, setDeepaiMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'DeepAI Code Assistant connected (deepai.org/chat/ai-code integration). Paste your coding task, bug report, or architectural question below.', time: 'Just now', provider: 'DeepAI Code / Qwen 2.5 Coder' }
  ]);
  const [deepaiInput, setDeepaiInput] = useState('');
  const [deepaiThinking, setDeepaiThinking] = useState(false);
  const deepaiEndRef = useRef<HTMLDivElement>(null);

  // FreeLLMAPI & AI Provider Router State
  const [providerConfig, setProviderConfig] = useState<{
    mode: 'auto' | 'gemini' | 'freellmapi';
    freellmApiUrl: string;
    freellmApiKey: string;
    defaultModel: string;
  }>({
    mode: 'auto',
    freellmApiUrl: 'http://localhost:8000/v1',
    freellmApiKey: 'sk-freellmapi',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct'
  });
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [testingProviders, setTestingProviders] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);

  // File Workspace State
  const [files, setFiles] = useState<any[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileLoading, setFileLoading] = useState(false);

  // Terminal State
  const [terminalCommand, setTerminalCommand] = useState('python3 hello_jarvis.py');
  const [terminalOutput, setTerminalOutput] = useState('OpenJarvis Pro Shell v3.5.0\nType commands or select a script preset below.\n');
  const [terminalLoading, setTerminalLoading] = useState(false);

  // System & Audio State
  const [systemState, setSystemState] = useState({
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
  });

  // Fetch initial data
  useEffect(() => {
    fetchFiles();
    fetchSystemState();
    fetchProviderConfig();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  useEffect(() => {
    hermesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [hermesMessages, hermesThinking]);

  useEffect(() => {
    deepaiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [deepaiMessages, deepaiThinking]);

  const fetchFiles = async () => {
    try {
      const res = await fetch('/api/files/list');
      const data = await res.json();
      if (data.files) {
        setFiles(data.files);
        if (data.files.length > 0 && !selectedFile) {
          const findFirst = (list: any[]): string | null => {
            for (const item of list) {
              if (item.type === 'file') return item.path;
              if (item.children) {
                const found = findFirst(item.children);
                if (found) return found;
              }
            }
            return null;
          };
          const first = findFirst(data.files);
          if (first) {
            loadFileContent(first);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load files:', err);
    }
  };

  const loadFileContent = async (path: string) => {
    setSelectedFile(path);
    setFileLoading(true);
    try {
      const res = await fetch('/api/files/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: path })
      });
      const data = await res.json();
      if (data.content !== undefined) {
        setFileContent(data.content);
      }
    } catch (err) {
      console.error('Failed to read file:', err);
    } finally {
      setFileLoading(false);
    }
  };

  const saveFileContent = async () => {
    if (!selectedFile) return;
    try {
      const res = await fetch('/api/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: selectedFile, content: fileContent })
      });
      const data = await res.json();
      if (data.success) {
        alert(`File ${selectedFile} successfully saved.`);
      }
    } catch (err) {
      alert('Failed to save file.');
    }
  };

  const fetchSystemState = async () => {
    try {
      const res = await fetch('/api/system/state');
      const data = await res.json();
      setSystemState(data);
    } catch (err) {
      console.error('Failed to fetch system state:', err);
    }
  };

  const updateSystemState = async (newState: any) => {
    try {
      const updated = { ...systemState, ...newState };
      setSystemState(updated);
      await fetch('/api/system/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newState)
      });
    } catch (err) {
      console.error('Failed to update system state:', err);
    }
  };

  const fetchProviderConfig = async () => {
    try {
      const res = await fetch('/api/ai/providers');
      const data = await res.json();
      if (data.config) {
        setProviderConfig(data.config);
      }
    } catch (err) {
      console.error('Failed to fetch AI provider config:', err);
    }
  };

  const saveProviderConfig = async (newConfig: Partial<typeof providerConfig>) => {
    setSavingProvider(true);
    try {
      const updated = { ...providerConfig, ...newConfig };
      setProviderConfig(updated);
      await fetch('/api/ai/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
    } catch (err) {
      console.error('Failed to save provider config:', err);
    } finally {
      setSavingProvider(false);
    }
  };

  const testProviders = async () => {
    setTestingProviders(true);
    try {
      const res = await fetch('/api/ai/providers/test');
      const data = await res.json();
      setProviderStatus(data);
    } catch (err: any) {
      setProviderStatus({ error: err.message });
    } finally {
      setTestingProviders(false);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || inputMessage;
    if (!text.trim()) return;

    const userMsg = { role: 'user' as const, text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) setInputMessage('');
    setIsThinking(true);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json();
      const aiMsg: ChatMessage = { 
        role: 'assistant', 
        text: data.text || data.error || 'Operation completed.', 
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider
      };
      setMessages(prev => [...prev, aiMsg]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', text: 'Error connecting to ZERO core.', time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), provider: 'Local Fallback' }]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleHermesMessage = async (textToSend?: string) => {
    const text = textToSend || hermesInput;
    if (!text.trim()) return;

    const userMsg = { role: 'user' as const, text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setHermesMessages(prev => [...prev, userMsg]);
    if (!textToSend) setHermesInput('');
    setHermesThinking(true);

    try {
      const res = await fetch('/api/hermes/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json();
      const aiMsg: ChatMessage = { 
        role: 'assistant', 
        text: data.text || data.error || 'Hermes execution completed.', 
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider
      };
      setHermesMessages(prev => [...prev, aiMsg]);
    } catch (err) {
      setHermesMessages(prev => [...prev, { role: 'assistant', text: 'Error communicating with Hermes Agent.', time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), provider: 'Local Fallback' }]);
    } finally {
      setHermesThinking(false);
    }
  };

  const handleDeepaiMessage = async (textToSend?: string) => {
    const text = textToSend || deepaiInput;
    if (!text.trim()) return;

    const userMsg = { role: 'user' as const, text, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    setDeepaiMessages(prev => [...prev, userMsg]);
    if (!textToSend) setDeepaiInput('');
    setDeepaiThinking(true);

    try {
      const res = await fetch('/api/deepai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });
      const data = await res.json();
      const aiMsg: ChatMessage = { 
        role: 'assistant', 
        text: data.text || data.error || 'DeepAI Code completed.', 
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider
      };
      setDeepaiMessages(prev => [...prev, aiMsg]);
    } catch (err) {
      setDeepaiMessages(prev => [...prev, { role: 'assistant', text: 'Error communicating with DeepAI Code.', time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), provider: 'Local Fallback' }]);
    } finally {
      setDeepaiThinking(false);
    }
  };

  const runTerminalCommand = async (cmdToRun?: string) => {
    const cmd = cmdToRun || terminalCommand;
    if (!cmd.trim()) return;

    setTerminalLoading(true);
    setTerminalOutput(prev => prev + `\n$ ${cmd}\n`);
    try {
      const res = await fetch('/api/terminal/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd })
      });
      const data = await res.json();
      setTerminalOutput(prev => prev + (data.stdout || '') + (data.stderr || ''));
    } catch (err: any) {
      setTerminalOutput(prev => prev + `Error: ${err.message}\n`);
    } finally {
      setTerminalLoading(false);
    }
  };

  const toggleListening = () => {
    if (isListening) {
      setIsListening(false);
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Speech Recognition is not supported in this browser. Please use Chrome or Edge.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'id-ID';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setIsListening(false);
      handleSendMessage(transcript);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
  };

  return (
    <div className={`min-h-screen text-slate-100 flex flex-col font-sans selection:bg-cyan-500 selection:text-slate-950 transition-colors duration-300 ${isOverlayOnly ? 'bg-transparent pointer-events-none' : 'bg-slate-950'}`}>
      {/* Quick Return to Workspace Button in Overlay Mode */}
      {isOverlayOnly && (
        <button
          onClick={() => setIsOverlayOnly(false)}
          className="fixed top-4 right-4 z-40 pointer-events-auto px-3.5 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-xs text-cyan-400 border border-slate-700/80 shadow-xl backdrop-blur-md flex items-center gap-1.5 transition-all hover:scale-105"
        >
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          <span>Buka Workspace</span>
        </button>
      )}

      {/* Top Bar Contract (Hidden in pure transparent overlay mode) */}
      {!isOverlayOnly && (
        <header className="flex items-center justify-between gap-6 px-6 py-3.5 border-b border-slate-800/80 bg-slate-900/60 backdrop-blur-md sticky top-0 z-50">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 border border-cyan-400/30 overflow-hidden">
              <img src="/assets/aistudio/zero-greeting_ef4c8ccc.png" alt="ZERO" className="w-full h-full object-contain" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white whitespace-nowrap">ZERO OS</h1>
              <p className="text-[11px] text-cyan-400 font-mono tracking-wider">ZERO + HERMES + DEEPAI</p>
            </div>
          </div>

          {/* Zone 2: Navigation Links */}
          <nav className="hidden xl:flex items-center gap-1 bg-slate-950/60 p-1 rounded-xl border border-slate-800 overflow-x-auto">
            <button 
              onClick={() => setActiveTab('command')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'command' ? 'bg-cyan-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Mic className="w-3.5 h-3.5" /> Command Center
            </button>
            <button 
              onClick={() => setActiveTab('hermes')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'hermes' ? 'bg-purple-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Bot className="w-3.5 h-3.5" /> Hermes Agent
            </button>
            <button 
              onClick={() => setActiveTab('deepai')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'deepai' ? 'bg-emerald-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Code className="w-3.5 h-3.5" /> DeepAI Code
            </button>
            <button 
              onClick={() => setActiveTab('files')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'files' ? 'bg-cyan-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <FolderTree className="w-3.5 h-3.5" /> Files
            </button>
            <button 
              onClick={() => setActiveTab('terminal')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'terminal' ? 'bg-cyan-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Terminal className="w-3.5 h-3.5" /> Terminal
            </button>
            <button 
              onClick={() => setActiveTab('system')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'system' ? 'bg-cyan-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Cpu className="w-3.5 h-3.5" /> System
            </button>
            <button 
              onClick={() => setActiveTab('permissions')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'permissions' ? 'bg-cyan-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Shield className="w-3.5 h-3.5" /> Permissions
            </button>
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button 
              onClick={() => setIsOverlayOnly(true)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10 transition-colors flex items-center gap-1.5 whitespace-nowrap"
              title="Aktifkan Mode Overlay Desktop"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Overlay Mode</span>
            </button>
            <button 
              onClick={toggleListening}
              className={`px-4 py-2 text-xs font-medium rounded-xl transition-all flex items-center gap-2 shadow-lg whitespace-nowrap shrink-0 ${isListening ? 'bg-red-500 text-white animate-pulse shadow-red-500/30' : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 shadow-cyan-500/20 font-semibold'}`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {isListening ? 'Listening...' : 'Voice Wake'}
            </button>
          </div>
        </header>
      )}

      {/* Mobile Nav Bar */}
      {!isOverlayOnly && (
        <div className="xl:hidden flex overflow-x-auto gap-2 p-3 bg-slate-900 border-b border-slate-800 shrink-0">
          <button onClick={() => setActiveTab('command')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'command' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Command</button>
          <button onClick={() => setActiveTab('hermes')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'hermes' ? 'bg-purple-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Hermes Agent</button>
          <button onClick={() => setActiveTab('deepai')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'deepai' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>DeepAI Code</button>
          <button onClick={() => setActiveTab('files')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'files' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Files</button>
          <button onClick={() => setActiveTab('terminal')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'terminal' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Terminal</button>
          <button onClick={() => setActiveTab('system')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'system' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>System</button>
          <button onClick={() => setActiveTab('permissions')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'permissions' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Permissions</button>
        </div>
      )}

      {/* Main Viewport Content */}
      {!isOverlayOnly && (
        <main className="flex-1 flex flex-col p-4 md:p-6 max-w-7xl mx-auto w-full">
        
        {/* TAB 1: COMMAND CENTER */}
        {activeTab === 'command' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-900 to-cyan-950/40 border border-slate-800 p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
              <div className="space-y-2 z-10">
                <div className="flex items-center gap-2 text-cyan-400 text-xs font-mono uppercase tracking-wider">
                  <Activity className="w-4 h-4 animate-pulse" /> Jarvis Neural Core Active
                </div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">Personal Laptop Assistant</h2>
                <p className="text-sm text-slate-400 max-w-xl">
                  Ready to manage local files, execute terminal scripts, control sound volume, and handle multi-step workflows.
                </p>
              </div>

              <div className="flex items-center gap-1.5 h-12 px-6 py-2 bg-slate-950/80 rounded-xl border border-cyan-500/30 z-10">
                {[40, 80, 60, 100, 50, 90, 70, 40, 85, 60].map((h, i) => (
                  <div key={i} className="w-1.5 bg-gradient-to-t from-cyan-500 to-blue-400 rounded-full" style={{ height: `${h}%` }}></div>
                ))}
              </div>
            </div>

            <div className="flex-1 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col overflow-hidden min-h-[400px]">
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between">
                <span className="text-xs font-mono text-cyan-400">JARVIS_CONVERSATION_STREAM</span>
                <span className="text-xs text-slate-500 font-mono">GEMINI_4_HYDROGEN</span>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {messages.map((msg, index) => (
                  <div key={index} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-mono text-slate-400">{msg.role === 'user' ? 'USER' : 'JARVIS AI'}</span>
                      <span className="text-[10px] text-slate-600">{msg.time}</span>
                    </div>
                    <div className={`p-4 rounded-2xl max-w-2xl text-sm leading-relaxed ${
                      msg.role === 'user' 
                        ? 'bg-cyan-500 text-slate-950 font-medium rounded-tr-none' 
                        : 'bg-slate-800/90 border border-slate-700/60 text-slate-100 rounded-tl-none font-mono whitespace-pre-wrap'
                    }`}>
                      {msg.text}
                      {msg.provider && msg.role === 'assistant' && (
                        <div className="mt-2 pt-2 border-t border-slate-700/50 flex items-center gap-1.5 text-[10px] text-cyan-400 font-mono">
                          <Sparkles className="w-3 h-3 text-cyan-400" />
                          <span>Routing via {msg.provider}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {isThinking && (
                  <div className="flex items-start gap-2">
                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 text-cyan-400 font-mono text-xs flex items-center gap-3">
                      <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" /> Jarvis is processing...
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                <input 
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder="Ketik perintah untuk Jarvis..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-500 transition-colors"
                />
                <button
                  onClick={() => handleSendMessage()}
                  className="px-5 py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded-xl transition-colors flex items-center gap-2 shadow-lg shadow-cyan-500/20"
                >
                  <Send className="w-4 h-4" /> Send
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HERMES AGENT */}
        {activeTab === 'hermes' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-purple-950/60 via-slate-900 to-slate-900 border border-purple-900/50 p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
              <div className="space-y-2 z-10">
                <div className="flex items-center gap-2 text-purple-400 text-xs font-mono uppercase tracking-wider">
                  <Bot className="w-4 h-4 animate-pulse" /> Nous Hermes 3 Agent Integration
                </div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">Hermes Autonomous Reasoning Agent</h2>
                <p className="text-sm text-slate-400 max-w-xl">
                  Gunakan agen Hermes untuk dekomposisi masalah kompleks, perencanaan tugas multi-langkah, dan analisis arsitektur mendalam.
                </p>
              </div>
            </div>

            <div className="flex-1 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col overflow-hidden min-h-[400px]">
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between">
                <span className="text-xs font-mono text-purple-400">HERMES_AGENT_WORKFLOW_STREAM</span>
                <span className="text-xs text-slate-500 font-mono">GEMINI_4_NEON / HERMES 3</span>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {hermesMessages.map((msg, index) => (
                  <div key={index} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-mono text-slate-400">{msg.role === 'user' ? 'USER' : 'HERMES AGENT'}</span>
                      <span className="text-[10px] text-slate-600">{msg.time}</span>
                    </div>
                    <div className={`p-4 rounded-2xl max-w-2xl text-sm leading-relaxed ${
                      msg.role === 'user' 
                        ? 'bg-purple-600 text-white font-medium rounded-tr-none' 
                        : 'bg-slate-800/90 border border-purple-900/40 text-slate-100 rounded-tl-none font-mono whitespace-pre-wrap'
                    }`}>
                      {msg.text}
                      {msg.provider && msg.role === 'assistant' && (
                        <div className="mt-2 pt-2 border-t border-purple-900/50 flex items-center gap-1.5 text-[10px] text-purple-300 font-mono">
                          <Bot className="w-3 h-3 text-purple-400" />
                          <span>Routing via {msg.provider}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {hermesThinking && (
                  <div className="flex items-start gap-2">
                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-purple-900 text-purple-400 font-mono text-xs flex items-center gap-3">
                      <RefreshCw className="w-4 h-4 animate-spin text-purple-400" /> Hermes Agent is reasoning...
                    </div>
                  </div>
                )}
                <div ref={hermesEndRef} />
              </div>

              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                <input 
                  type="text"
                  value={hermesInput}
                  onChange={(e) => setHermesInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleHermesMessage()}
                  placeholder="Ketik tugas agen untuk Hermes (mis. 'Rancang arsitektur sistem backend microservices')..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500 transition-colors"
                />
                <button
                  onClick={() => handleHermesMessage()}
                  className="px-5 py-3 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-xl transition-colors flex items-center gap-2 shadow-lg shadow-purple-500/20"
                >
                  <Send className="w-4 h-4" /> Run Agent
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: DEEPAI CODE */}
        {activeTab === 'deepai' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-950/60 via-slate-900 to-slate-900 border border-emerald-900/50 p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
              <div className="space-y-2 z-10">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-mono uppercase tracking-wider">
                  <Code className="w-4 h-4 animate-pulse" /> DeepAI Code Chat Integration (deepai.org/chat/ai-code)
                </div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">DeepAI Code Assistant</h2>
                <p className="text-sm text-slate-400 max-w-xl">
                  Dapatkan kode pemrograman berkualitas tinggi, debugging instan, dan refactoring kode lintas bahasa pemrograman.
                </p>
              </div>
            </div>

            <div className="flex-1 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col overflow-hidden min-h-[400px]">
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between">
                <span className="text-xs font-mono text-emerald-400">DEEPAI_CODE_STREAM</span>
                <span className="text-xs text-slate-500 font-mono">deepai.org/chat/ai-code</span>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {deepaiMessages.map((msg, index) => (
                  <div key={index} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-mono text-slate-400">{msg.role === 'user' ? 'USER' : 'DEEPAI CODE'}</span>
                      <span className="text-[10px] text-slate-600">{msg.time}</span>
                    </div>
                    <div className={`p-4 rounded-2xl max-w-2xl text-sm leading-relaxed ${
                      msg.role === 'user' 
                        ? 'bg-emerald-600 text-slate-950 font-medium rounded-tr-none' 
                        : 'bg-slate-800/90 border border-emerald-900/40 text-slate-100 rounded-tl-none font-mono whitespace-pre-wrap'
                    }`}>
                      {msg.text}
                      {msg.provider && msg.role === 'assistant' && (
                        <div className="mt-2 pt-2 border-t border-emerald-900/50 flex items-center gap-1.5 text-[10px] text-emerald-300 font-mono">
                          <Code className="w-3 h-3 text-emerald-400" />
                          <span>Routing via {msg.provider}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {deepaiThinking && (
                  <div className="flex items-start gap-2">
                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-emerald-900 text-emerald-400 font-mono text-xs flex items-center gap-3">
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" /> DeepAI Code generating...
                    </div>
                  </div>
                )}
                <div ref={deepaiEndRef} />
              </div>

              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                <input 
                  type="text"
                  value={deepaiInput}
                  onChange={(e) => setDeepaiInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleDeepaiMessage()}
                  placeholder="Ketik pertanyaan coding ke DeepAI (mis. 'Buat fungsi Python untuk parsing JSON')..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-emerald-500 transition-colors"
                />
                <button
                  onClick={() => handleDeepaiMessage()}
                  className="px-5 py-3 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-semibold rounded-xl transition-colors flex items-center gap-2 shadow-lg shadow-emerald-500/20"
                >
                  <Send className="w-4 h-4" /> Generate Code
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: FILE WORKSPACE */}
        {activeTab === 'files' && (
          <div className="flex-1 flex flex-col md:flex-row gap-6 h-[700px]">
            <div className="w-full md:w-80 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-800 bg-slate-900 flex items-center justify-between">
                <span className="text-xs font-mono text-cyan-400">LOCAL_WORKSPACE_FILES</span>
                <button onClick={fetchFiles} className="text-slate-400 hover:text-white p-1 rounded-lg">
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-1 font-mono text-xs">
                {files.map((item, idx) => (
                  <div key={idx} className="space-y-1">
                    {item.type === 'file' ? (
                      <button
                        onClick={() => loadFileContent(item.path)}
                        className={`w-full text-left px-3 py-2 rounded-lg flex items-center gap-2 transition-colors ${selectedFile === item.path ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'text-slate-300 hover:bg-slate-800'}`}
                      >
                        <FileText className="w-3.5 h-3.5 text-cyan-400" />
                        <span className="truncate">{item.name}</span>
                      </button>
                    ) : (
                      <div className="px-3 py-1.5 text-slate-400 font-semibold flex items-center gap-2">
                        <FolderTree className="w-3.5 h-3.5 text-amber-400" />
                        <span>{item.name}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex-1 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900 flex items-center justify-between">
                <div className="flex items-center gap-2 font-mono text-xs text-slate-300">
                  <Code className="w-4 h-4 text-cyan-400" />
                  <span>{selectedFile || 'No file selected'}</span>
                </div>
                {selectedFile && (
                  <button
                    onClick={saveFileContent}
                    className="px-4 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs rounded-lg flex items-center gap-1.5 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Changes
                  </button>
                )}
              </div>

              <div className="flex-1 flex flex-col p-4 bg-slate-950 font-mono text-sm">
                {fileLoading ? (
                  <div className="flex-1 flex items-center justify-center text-slate-500">Loading file content...</div>
                ) : (
                  <textarea
                    value={fileContent}
                    onChange={(e) => setFileContent(e.target.value)}
                    className="flex-1 w-full h-full bg-transparent text-slate-200 resize-none focus:outline-none font-mono text-xs leading-relaxed"
                    spellCheck="false"
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: TERMINAL & SCRIPTS */}
        {activeTab === 'terminal' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { label: 'Run Python Automation', cmd: 'python3 hello_jarvis.py' },
                { label: 'List Workspace Directory', cmd: 'ls -la' },
                { label: 'Check System Node Version', cmd: 'node -v' }
              ].map((preset, idx) => (
                <button
                  key={idx}
                  onClick={() => runTerminalCommand(preset.cmd)}
                  className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-left transition-all flex items-center justify-between group"
                >
                  <span className="text-sm font-semibold text-white">{preset.label}</span>
                  <Play className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform" />
                </button>
              ))}
            </div>

            <div className="flex-1 rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
                  <Terminal className="w-4 h-4" /> OPENJARVIS_SHELL_EXECUTION
                </div>
                <button onClick={() => setTerminalOutput('Terminal cleared.\n')} className="text-xs text-slate-400 hover:text-white">
                  Clear Log
                </button>
              </div>

              <div className="flex-1 p-5 bg-slate-950 font-mono text-xs text-emerald-400 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {terminalOutput}
                {terminalLoading && <span className="animate-pulse">Executing command...</span>}
              </div>

              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                <span className="text-cyan-400 font-mono text-sm">$</span>
                <input
                  type="text"
                  value={terminalCommand}
                  onChange={(e) => setTerminalCommand(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runTerminalCommand()}
                  placeholder="Ketik perintah terminal..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
                />
                <button
                  onClick={() => runTerminalCommand()}
                  className="px-5 py-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Execute
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: SYSTEM & AUDIO CONTROL */}
        {activeTab === 'system' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-mono text-cyan-400">SYSTEM_PERFORMANCE</span>
                  <Cpu className="w-5 h-5 text-cyan-400" />
                </div>
                <div className="space-y-4">
                  <div>
                    <div className="flex justify-between text-xs mb-1 font-mono">
                      <span className="text-slate-400">CPU Usage</span>
                      <span className="text-white">18.4%</span>
                    </div>
                    <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div className="bg-cyan-500 h-full w-[18%]"></div>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1 font-mono">
                      <span className="text-slate-400">RAM Allocated</span>
                      <span className="text-white">4.2 GB / 16.0 GB</span>
                    </div>
                    <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div className="bg-blue-500 h-full w-[26%]"></div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-mono text-cyan-400">AUDIO_SYSTEM_CONTROL</span>
                  {systemState.muted ? <VolumeX className="w-5 h-5 text-red-400" /> : <Volume2 className="w-5 h-5 text-cyan-400" />}
                </div>
                <div className="space-y-4">
                  <div>
                    <div className="flex justify-between text-xs mb-1 font-mono">
                      <span className="text-slate-400">Master Volume</span>
                      <span className="text-white">{systemState.volume}%</span>
                    </div>
                    <input 
                      type="range" 
                      min="0" 
                      max="100" 
                      value={systemState.volume}
                      onChange={(e) => updateSystemState({ volume: Number(e.target.value) })}
                      className="w-full accent-cyan-500 cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-slate-300">Mute Audio Output</span>
                    <button
                      onClick={() => updateSystemState({ muted: !systemState.muted })}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold font-mono ${systemState.muted ? 'bg-red-500 text-white' : 'bg-slate-800 text-slate-300'}`}
                    >
                      {systemState.muted ? 'MUTED' : 'ACTIVE'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-mono text-cyan-400">HARD_DRIVE_&_NETWORK</span>
                  <HardDrive className="w-5 h-5 text-cyan-400" />
                </div>
                <div className="space-y-3 font-mono text-xs">
                  <div className="flex justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                    <span className="text-slate-400">Storage Free</span>
                    <span className="text-white">412 GB / 512 GB</span>
                  </div>
                  <div className="flex justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800">
                    <span className="text-slate-400">Network Speed</span>
                    <span className="text-emerald-400">140 Mbps (Secure)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: PERMISSIONS & SECURITY */}
        {activeTab === 'permissions' && (
          <div className="flex-1 flex flex-col gap-6">
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6">
              <div className="flex items-center gap-3 mb-6">
                <Shield className="w-6 h-6 text-cyan-400" />
                <div>
                  <h3 className="text-lg font-bold text-white">System Access Permissions</h3>
                  <p className="text-xs text-slate-400">Konfigurasi izin akses laptop agar integrasi file lokal dan agen AI berjalan mulus.</p>
                </div>
              </div>

              <div className="space-y-4">
                {[
                  { key: 'microphone', title: 'Mikrofon & Perintah Suara', desc: 'Akses microphone untuk mendengarkan perintah suara.' },
                  { key: 'fileSystem', title: 'Integrasi File Lokal', desc: 'Membaca dan menulis file di workspace lokal.' },
                  { key: 'terminalExecution', title: 'Eksekusi Skrip Terminal', desc: 'Menjalankan skrip Python, Node.js, dan bash command.' },
                  { key: 'network', title: 'Koneksi Jaringan & API', desc: 'Komunikasi dengan Gemini, Hermes Agent, dan DeepAI Code.' },
                  { key: 'camera', title: 'Kamera & Sensor', desc: 'Akses sensor kamera untuk analisis visual.' }
                ].map((item, idx) => {
                  const isEnabled = (systemState.permissions as any)[item.key];
                  return (
                    <div key={idx} className="flex items-center justify-between p-4 rounded-xl bg-slate-950/80 border border-slate-800">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">{item.title}</span>
                          {isEnabled ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertTriangle className="w-4 h-4 text-amber-400" />}
                        </div>
                        <p className="text-xs text-slate-400">{item.desc}</p>
                      </div>
                      <button
                        onClick={() => updateSystemState({
                          permissions: { ...systemState.permissions, [item.key]: !isEnabled }
                        })}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold font-mono transition-colors ${
                          isEnabled 
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' 
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {isEnabled ? 'GRANTED' : 'RESTRICTED'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* FreeLLMAPI Failover & Multi-Provider Router Panel */}
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30">
                    <Zap className="w-6 h-6 text-cyan-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-white">FreeLLMAPI & AI Provider Router</h3>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                        Anti-Quota Limits
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Integrasi FreeLLMAPI (tashfeenahmed/freellmapi): 87 provider gratis, 1,313 model endpoints dengan failover otomatis jika Google Gemini terkena rate limit atau kuota habis.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={testProviders}
                    disabled={testingProviders}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-mono font-medium rounded-xl border border-slate-700 text-slate-200 transition-colors flex items-center gap-2"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${testingProviders ? 'animate-spin' : ''}`} />
                    {testingProviders ? 'Testing Endpoints...' : 'Test Connection'}
                  </button>
                </div>
              </div>

              {/* Status Test Banner */}
              {providerStatus && (
                <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono space-y-2">
                  <div className="text-slate-300 font-bold flex items-center gap-2">
                    <Activity className="w-4 h-4 text-cyan-400" /> Connection Test Results:
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-400">Google Gemini (Native):</span>
                      <span className={`font-bold px-2 py-0.5 rounded ${
                        providerStatus.gemini?.status === 'online' ? 'text-emerald-400 bg-emerald-500/10' :
                        providerStatus.gemini?.status === 'missing_key' ? 'text-amber-400 bg-amber-500/10' :
                        'text-rose-400 bg-rose-500/10'
                      }`}>
                        {providerStatus.gemini?.status === 'online' ? 'ONLINE (Ready)' :
                         providerStatus.gemini?.status === 'missing_key' ? 'NO API KEY (Failover Active)' :
                         'OFFLINE / RATE-LIMITED'}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-400">FreeLLMAPI Router:</span>
                      <span className={`font-bold px-2 py-0.5 rounded ${
                        providerStatus.freellmapi?.status === 'online' ? 'text-emerald-400 bg-emerald-500/10' :
                        'text-amber-400 bg-amber-500/10'
                      }`}>
                        {providerStatus.freellmapi?.status === 'online' ? 'ONLINE (87 Providers)' :
                         'STANDBY / LOCAL OFFLINE'}
                      </span>
                    </div>
                  </div>
                  {providerStatus.freellmapi?.status === 'offline' && (
                    <p className="text-[11px] text-amber-400/90 pt-1">
                      Catatan: Untuk mengaktifkan router lokal FreeLLMAPI, jalankan <code>docker run -d -p 8000:8000 ghcr.io/tashfeenahmed/freellmapi:latest</code> di laptop Anda.
                    </p>
                  )}
                </div>
              )}

              {/* Mode Selection */}
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-2">Routing Mode</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      id: 'auto',
                      title: 'Auto Failover (Recommended)',
                      desc: 'Gunakan Gemini lebih dahulu; jika rate-limited atau tanpa API key, otomatis rute ke FreeLLMAPI.'
                    },
                    {
                      id: 'freellmapi',
                      title: 'FreeLLMAPI Router Only',
                      desc: 'Pakai 87 provider gratis (Llama 3.3, Mistral, Qwen) tanpa batas token kuota.'
                    },
                    {
                      id: 'gemini',
                      title: 'Google Gemini Only',
                      desc: 'Gunakan Google Gemini SDK langsung (membutuhkan kuota API key).'
                    }
                  ].map((modeOption) => (
                    <button
                      key={modeOption.id}
                      onClick={() => saveProviderConfig({ mode: modeOption.id as any })}
                      className={`p-4 rounded-xl text-left border transition-all ${
                        providerConfig.mode === modeOption.id
                          ? 'bg-cyan-500/15 border-cyan-500/60 shadow-lg shadow-cyan-500/10'
                          : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-white">{modeOption.title}</span>
                        {providerConfig.mode === modeOption.id && (
                          <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">{modeOption.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* FreeLLMAPI Base URL & Default Model */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1.5">
                    FreeLLMAPI Endpoint URL
                  </label>
                  <input
                    type="text"
                    value={providerConfig.freellmApiUrl}
                    onChange={(e) => setProviderConfig(prev => ({ ...prev, freellmApiUrl: e.target.value }))}
                    onBlur={(e) => saveProviderConfig({ freellmApiUrl: e.target.value })}
                    placeholder="http://localhost:8000/v1"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Default: http://localhost:8000/v1 (OpenAI compatible)</p>
                </div>

                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1.5">
                    Default FreeLLMAPI Model
                  </label>
                  <input
                    type="text"
                    value={providerConfig.defaultModel}
                    onChange={(e) => setProviderConfig(prev => ({ ...prev, defaultModel: e.target.value }))}
                    onBlur={(e) => saveProviderConfig({ defaultModel: e.target.value })}
                    placeholder="meta-llama/llama-3.3-70b-instruct"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Contoh: nousresearch/hermes-3-llama-3.1-405b, qwen/qwen-2.5-coder-32b-instruct</p>
                </div>
              </div>
            </div>
          </div>
        )}

        </main>
      )}

      {/* Floating Interactive Avatar Widget */}
      <FloatingAvatar 
        currentAssistant={activeTab === 'hermes' ? 'hermes' : activeTab === 'deepai' ? 'deepai' : 'zero'}
        isListening={isListening}
        isThinking={isThinking}
        isSpeaking={isThinking}
        onOpenChat={() => {
          setIsOverlayOnly(false);
          setActiveTab(activeTab === 'hermes' ? 'hermes' : activeTab === 'deepai' ? 'deepai' : 'command');
        }}
        onAvatarInteract={() => {}}
        onToggleOverlayOnly={setIsOverlayOnly}
        isOverlayOnly={isOverlayOnly}
      />
    </div>
  );
}
