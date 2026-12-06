import React, { useState, useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Terminal, Mic, MicOff, FolderTree, Cpu, Volume2, VolumeX, Shield, 
  Settings, Play, Send, RefreshCw, FileText, CheckCircle2, AlertTriangle, 
  Lock, Unlock, Zap, Activity, HardDrive, Wifi, Sparkles, Code, Edit3, Save, Bot, CpuIcon,
  Download, ExternalLink, MessageSquare, Layers, Paperclip, X, ChevronDown, ChevronUp
} from 'lucide-react';
import { FloatingAvatar } from './components/FloatingAvatar';
import { MessagingHub } from './components/MessagingHub';
import { AutonomyHub } from './components/AutonomyHub';
import { resolveVoiceCommand, type VoiceCommandAction } from '../shared/voiceCommands';

interface AgentStepTrace {
  step: number;
  type: string;
  toolName?: string;
  argsSummary?: string;
  outputSummary?: string;
  status: 'success' | 'blocked' | 'error';
  durationMs: number;
}

interface JobInfo {
  id: string;
  prompt: string;
  primaryCategory: string;
  assignedAgent: string;
  selectedModel: string;
  provider: string;
  status: string;
  durationMs?: number;
  steps?: AgentStepTrace[];
  groundingUrls?: Array<{ uri: string; title: string }>;
  subtasks?: Array<{
    id: string;
    category: string;
    agent: string;
    model: string;
    status: string;
    provider?: string;
  }>;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  time: string;
  provider?: string;
  job?: JobInfo;
  groundingUrls?: Array<{ uri: string; title: string }>;
  imagePreview?: string;
}

interface CoreStatus {
  running: boolean;
  uptimeSeconds: number;
  apiAuthEnabled: boolean;
  startupTask: {
    supported: boolean;
    installed: boolean;
    startsAtBoot: boolean;
    restartOnFailure: boolean;
  };
}

interface VoiceRuntimeStatus {
  wakeWordEnabled: boolean;
  modelReady: boolean;
  localProcessing: boolean;
  listeningActive: boolean;
  listenerStatus: string;
}

export default function App() {
  const isDesktopShell =
    window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost';
  const [activeTab, setActiveTab] = useState<'command' | 'hermes' | 'deepai' | 'autonomy' | 'channels' | 'files' | 'terminal' | 'system' | 'permissions'>('command');
  const [isOverlayOnly, setIsOverlayOnly] = useState(false);
  
  // AI Chat & Voice State (ZERO)
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'ZERO online. Mode otomatis aktif: auto-set agen, klasifikasi top model, job handler, dan komunikasi suara dua arah siap digunakan.', time: 'Just now', provider: 'Auto-Orchestrator (Gemini / FreeLLMAPI)' }
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [speechOverride, setSpeechOverride] = useState<string | null>(null);
  const [avatarCommand, setAvatarCommand] = useState<{ type: 'fly_left' | 'fly_right' | 'fly_random' | 'sleep' | 'wake' | 'summon'; seq: number } | null>(null);
  const [attachedImage, setAttachedImage] = useState<{ dataUrl: string; base64: string; mimeType: string; name: string } | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const visionInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const lastVoiceEventId = useRef(0);

  // Preload speech synthesis voices
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => {
        window.speechSynthesis.getVoices();
      };
      loadVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
      }
    }
  }, []);
  const [hermesMessages, setHermesMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: 'Hermes Agent ZERO initialized. This agent uses the configured ZERO provider router; it is separate from the optional Hermes Bridge.', time: 'Just now', provider: 'ZERO provider router' }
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
    mode: 'gemini' | 'unlid';
    autoRouting: boolean;
    unlidBaseUrl: string;
    freellmApiUrl: string;
    unlidModel: string;
    freeLlmSubAgentsEnabled: boolean;
    topModels: Record<string, { gemini: string; freellmapi: string; agent: string; label: string; rankReason?: string }>;
  }>({
    mode: 'unlid',
    autoRouting: true,
    unlidBaseUrl: 'https://api.unlid.ai/v1',
    freellmApiUrl: 'http://localhost:3001/v1',
    unlidModel: 'glm-5.3-flash-uncensored',
    freeLlmSubAgentsEnabled: true,
    topModels: {}
  });
  const [providerKeyStatus, setProviderKeyStatus] = useState({
    unlid: false,
    gemini: false,
    freellmapi: false
  });
  const [providerKeyInputs, setProviderKeyInputs] = useState({
    unlid: '',
    gemini: '',
    freellmapi: ''
  });
  const [savingProviderKey, setSavingProviderKey] = useState<string | null>(null);
  const [hasFreeLlmApiKey, setHasFreeLlmApiKey] = useState(false);
  const [detectingFreeLlm, setDetectingFreeLlm] = useState(false);
  const [detectResult, setDetectResult] = useState<{
    detectedUrl: string | null;
    models: string[];
    source: string;
    configSaved?: boolean;
    configPath?: string | null;
  } | null>(null);
  const [topModelCatalog, setTopModelCatalog] = useState<Record<string, { gemini: string; freellmapi: string; agent: string; label: string; rankReason: string }>>({});
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [testingProviders, setTestingProviders] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [providerSaveFeedback, setProviderSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [coreStatus, setCoreStatus] = useState<CoreStatus | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceRuntimeStatus | null>(null);
  const [coreTaskBusy, setCoreTaskBusy] = useState(false);
  const [coreTaskFeedback, setCoreTaskFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Auto-Update & Release State
  const [updateInfo, setUpdateInfo] = useState<{
    currentVersion: string;
    latestVersion: string;
    latestTag: string;
    hasUpdate: boolean;
    localCommit: string;
    remoteCommit: string;
    releaseUrl: string;
    releaseNotes?: string;
    assets?: Array<{ name: string; size: number; downloadUrl: string }>;
    checkError?: string | null;
    checkedAt: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);

  // File Workspace State
  const [files, setFiles] = useState<any[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileLoading, setFileLoading] = useState(false);

  // Terminal State
  const [terminalCommand, setTerminalCommand] = useState('python3 hello_zero.py');
  const [terminalOutput, setTerminalOutput] = useState('ZERO OS Shell v3.5.0\nType commands or select a script preset below.\n');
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

  // Fetch initial data & periodic auto-update check
  useEffect(() => {
    fetchFiles();
    fetchSystemState();
    fetchProviderConfig();
    fetchJobs();
    void fetchCoreStatus();
    void fetchVoiceStatus();
    checkForUpdates(true);

    const timer = setInterval(() => {
      checkForUpdates(true);
    }, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isDesktopShell) return;
    const pollVoiceEvents = async () => {
      try {
        const response = await fetch(`/api/system/voice/events?after=${lastVoiceEventId.current}`);
        if (!response.ok) return;
        const data = await response.json() as {
          events: Array<{ id: number; type: string; text: string; createdAt: string }>;
        };
        for (const event of data.events) {
          lastVoiceEventId.current = Math.max(lastVoiceEventId.current, event.id);
          if (event.type === 'wake') {
            setIsListening(true);
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('show_zero_window');
          } else if (event.type === 'user' || event.type === 'assistant' || event.type === 'error') {
            setMessages((previous) => [...previous, {
              role: event.type === 'user' ? 'user' : 'assistant',
              text: event.text,
              time: new Date(event.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              provider: event.type === 'user' ? undefined : 'ZERO Local Voice'
            }]);
            if (event.type === 'user') {
              const command = resolveVoiceCommand(event.text);
              if (command) applyVoiceCommand(command.action);
            }
          } else if (event.type === 'status') {
            setSpeechOverride(event.text);
            if (/dijeda|dinonaktifkan|belum dimulai/i.test(event.text)) setIsListening(false);
          }
        }
        void fetchVoiceStatus();
      } catch (error) {
        console.error('Failed to poll ZERO voice events:', error);
      }
    };
    void pollVoiceEvents();
    const timer = window.setInterval(() => void pollVoiceEvents(), 800);
    return () => {
      window.clearInterval(timer);
    };
  }, [isDesktopShell]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  useEffect(() => {
    hermesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [hermesMessages, hermesThinking]);

  useEffect(() => {
    deepaiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [deepaiMessages, deepaiThinking]);

  // Desktop Overlay & Avatar Summon Functions
  const toggleDesktopOverlay = async (mode?: boolean) => {
    const nextMode = typeof mode === 'boolean' ? mode : !isOverlayOnly;
    setIsOverlayOnly(nextMode);

    if (nextMode) {
      setAvatarCommand({ type: 'summon', seq: Date.now() });
    }

    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('toggle_overlay_mode', { overlayOnly: nextMode });
      } catch (err) {
        console.warn('Tauri toggle_overlay_mode call skipped:', err);
      }
    }
  };

  const applyVoiceCommand = (action: VoiceCommandAction) => {
    if (action === 'overlay_only') {
      setIsOverlayOnly(true);
    } else if (action === 'dashboard') {
      setIsOverlayOnly(false);
    } else {
      setAvatarCommand({ type: action, seq: Date.now() });
    }
  };

  const summonZeroAvatar = async () => {
    setAvatarCommand({ type: 'summon', seq: Date.now() });
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('summon_zero_avatar');
      } catch (err) {
        console.warn('Tauri summon_zero_avatar call skipped:', err);
      }
    }
  };

  // Global Shortcut listener: Ctrl+Shift+Z / Cmd+Shift+Z / Alt+Shift+Z
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const isZ = e.key === 'z' || e.key === 'Z';
      const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
      if (isZ && hasModifier && e.shiftKey) {
        e.preventDefault();
        toggleDesktopOverlay();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isOverlayOnly]);

  // Tauri Native Event listener for zero://toggle-overlay
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      import('@tauri-apps/api/event').then(({ listen }) => {
        listen('zero://toggle-overlay', (event: any) => {
          const payload = event?.payload;
          if (payload && typeof payload.overlay_only === 'boolean') {
            setIsOverlayOnly(payload.overlay_only);
            if (payload.overlay_only) {
              setAvatarCommand({ type: 'summon', seq: Date.now() });
            }
          }
        }).then(u => { unlisten = u; });
      }).catch(() => {});
    }
    return () => {
      if (unlisten) unlisten();
    };
  }, []);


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
      if (!res.ok) throw new Error(`Provider config request failed with HTTP ${res.status}`);
      const data = await res.json();
      if (data.config) {
        setProviderConfig(data.config);
      }
      setProviderKeyStatus({
        unlid: Boolean(data.hasUnlidKey),
        gemini: Boolean(data.hasGeminiKey),
        freellmapi: Boolean(data.hasFreeLlmApiKey)
      });
      setHasFreeLlmApiKey(Boolean(data.hasFreeLlmApiKey));
      if (data.topModelCatalog) {
        setTopModelCatalog(data.topModelCatalog);
      }
    } catch (err) {
      console.error('Failed to fetch AI provider config:', err);
    }
  };

  const fetchCoreStatus = async () => {
    try {
      const res = await fetch('/api/system/core/status');
      if (!res.ok) throw new Error(`ZERO Core status failed with HTTP ${res.status}`);
      setCoreStatus(await res.json());
    } catch (error) {
      console.error('Failed to fetch ZERO Core status:', error);
    }
  };

  const fetchVoiceStatus = async () => {
    try {
      const response = await fetch('/api/system/voice/status');
      if (!response.ok) throw new Error(`ZERO voice status failed with HTTP ${response.status}`);
      setVoiceStatus(await response.json());
    } catch (error) {
      console.error('Failed to fetch ZERO voice status:', error);
    }
  };

  const manageCoreStartupTask = async (
    action: 'Install' | 'Uninstall' | 'InstallVoiceWake' | 'UninstallVoiceWake'
  ) => {
    setCoreTaskBusy(true);
    setCoreTaskFeedback(null);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const message = await invoke<string>('manage_zero_core_startup', { action });
      setCoreTaskFeedback({ ok: true, message });
      await fetchCoreStatus();
      await fetchVoiceStatus();
    } catch (error) {
      console.error(`ZERO Core startup task ${action.toLowerCase()} failed:`, error);
      setCoreTaskFeedback({
        ok: false,
        message: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setCoreTaskBusy(false);
    }
  };

  const detectFreeLlmEndpoint = async () => {
    setDetectingFreeLlm(true);
    try {
      const res = await fetch('/api/ai/providers/detect');
      if (!res.ok) throw new Error(`FreeLLMAPI detection failed with HTTP ${res.status}`);
      const data = await res.json();
      setDetectResult(data);
      if (data.detectedUrl) {
        setProviderConfig(prev => ({ ...prev, freellmApiUrl: data.detectedUrl }));
      }
      setProviderSaveFeedback(data.configSaved
        ? { ok: true, message: `Endpoint tersimpan di ${data.configPath}` }
        : data.detectedUrl
          ? { ok: false, message: 'Endpoint terdeteksi tetapi konfigurasi gagal disimpan.' }
          : null);
    } catch (err) {
      console.error('Failed to detect FreeLLMAPI endpoint:', err);
      setProviderSaveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mendeteksi endpoint FreeLLMAPI.'
      });
    } finally {
      setDetectingFreeLlm(false);
    }
  };

  const fetchJobs = async () => {
    try {
      const res = await fetch('/api/ai/jobs');
      const data = await res.json();
      if (data.jobs) setJobs(data.jobs);
      if (data.topModelCatalog) setTopModelCatalog(data.topModelCatalog);
    } catch (err) {
      console.error('Failed to fetch jobs:', err);
    }
  };

  const saveProviderConfig = async (newConfig: Partial<typeof providerConfig>) => {
    setSavingProvider(true);
    setProviderSaveFeedback(null);
    try {
      const updated = { ...providerConfig, ...newConfig };
      const res = await fetch('/api/ai/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Provider config save failed with HTTP ${res.status}`);
      }
      setProviderConfig(data.config);
      setProviderSaveFeedback({
        ok: true,
        message: `Konfigurasi tersimpan di ${data.configPath}`
      });
    } catch (err) {
      console.error('Failed to save provider config:', err);
      setProviderSaveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi provider.'
      });
    } finally {
      setSavingProvider(false);
    }
  };

  const testProviders = async () => {
    setTestingProviders(true);
    try {
      const res = await fetch('/api/ai/providers/test');
      if (!res.ok) throw new Error(`Provider test failed with HTTP ${res.status}`);
      const data = await res.json();
      setProviderStatus(data);
    } catch (err: any) {
      setProviderStatus({ error: err.message });
    } finally {
      setTestingProviders(false);
    }
  };

  const saveProviderApiKey = async (
    provider: 'unlid' | 'gemini' | 'freellmapi',
    clear = false
  ) => {
    setSavingProviderKey(provider);
    setProviderSaveFeedback(null);
    try {
      const res = await fetch('/api/ai/providers/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(clear
          ? { provider, clear: true }
          : { provider, apiKey: providerKeyInputs[provider] })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `${provider} API key save failed with HTTP ${res.status}`);
      }
      const configured = Boolean(data.configured);
      setProviderKeyStatus((previous) => ({ ...previous, [provider]: configured }));
      if (provider === 'freellmapi') setHasFreeLlmApiKey(configured);
      setProviderKeyInputs((previous) => ({ ...previous, [provider]: '' }));
      setProviderSaveFeedback({
        ok: true,
        message: clear
          ? `API key ${provider} dihapus.`
          : `API key ${provider} tersimpan terlindungi di ${data.configPath}`
      });
    } catch (err) {
      console.error(`Failed to save ${provider} API key:`, err);
      setProviderSaveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : `Gagal menyimpan API key ${provider}.`
      });
    } finally {
      setSavingProviderKey(null);
    }
  };

  const checkForUpdates = async (silent = false) => {
    if (!silent) setCheckingUpdate(true);
    try {
      const res = await fetch('/api/system/update/check');
      const data = await res.json();
      setUpdateInfo(data);
    } catch {
      if (!silent) setUpdateStatusMsg('Gagal memeriksa pembaruan dari GitHub.');
    } finally {
      if (!silent) setCheckingUpdate(false);
    }
  };

  const applyAutoUpdate = async () => {
    setApplyingUpdate(true);
    setUpdateStatusMsg(null);
    try {
      const res = await fetch('/api/system/update/apply', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setUpdateStatusMsg(
          data.updated
            ? `Berhasil update ke v${data.currentVersion}. Silakan restart aplikasi/server untuk memuat build terbaru.`
            : 'ZERO OS sudah menggunakan versi terbaru.'
        );
        await checkForUpdates(true);
        await fetchProviderConfig();
      } else {
        setUpdateStatusMsg(data.error || 'Gagal menerapkan pembaruan.');
      }
    } catch (err: any) {
      setUpdateStatusMsg(err.message || 'Gagal menerapkan pembaruan.');
    } finally {
      setApplyingUpdate(false);
    }
  };

  // Text-to-Speech (Two-Way Voice Reply Engine)
  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const speakText = (rawText: string) => {
    if (!voiceReplyEnabled || systemState.muted) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    // Clean markdown, code blocks, and symbols so TTS sounds natural
    const cleaned = rawText
      .replace(/```[\s\S]*?```/g, ' Silakan lihat blok kode di layar. ')
      .replace(/[#*_`>~]/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 480);

    if (!cleaned) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const voices = window.speechSynthesis.getVoices() || [];
    const idVoice = voices.find(v => v.lang.toLowerCase().includes('id') || v.lang.toLowerCase().includes('ind') || v.name.toLowerCase().includes('indonesia'));
    if (idVoice) {
      utterance.voice = idVoice;
      utterance.lang = idVoice.lang;
    } else if (voices.length > 0) {
      utterance.voice = voices[0];
      utterance.lang = voices[0].lang;
    } else {
      utterance.lang = 'id-ID';
    }
    utterance.volume = Math.max(0.1, Math.min(1, systemState.volume / 100));
    utterance.rate = 1.04;
    utterance.pitch = 1.05;

    setSpeechOverride(cleaned.slice(0, 120) + (cleaned.length > 120 ? '...' : ''));
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    setTimeout(() => {
      try {
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.error('Speech synthesis error:', e);
        setIsSpeaking(false);
      }
    }, 50);
  };

  const readImageBlob = (file: File) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      alert('Format gambar harus PNG, JPEG, atau WEBP.');
      return;
    }
    if (file.size > 7.5 * 1024 * 1024) {
      alert('Ukuran gambar maksimal 7.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      setAttachedImage({
        dataUrl,
        base64,
        mimeType: file.type,
        name: file.name || 'screenshot.png'
      });
    };
    reader.readAsDataURL(file);
  };

  const handleVisionFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readImageBlob(file);
    e.target.value = '';
  };

  const handleVisionPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          readImageBlob(file);
          break;
        }
      }
    }
  };

  const toggleTrace = (key: string) => {
    setExpandedTraces((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSendMessage = async (textToSend?: string, shouldSpeak = false) => {
    const rawText = textToSend || inputMessage;
    const currentImage = !textToSend ? attachedImage : null;
    const text = rawText.trim() || (currentImage ? 'Analisis gambar/screenshot ini secara detail dan rangkum temuan utamanya.' : '');
    if (!text) return;

    // Handle direct desktop commands before sending ordinary conversation to the model.
    if (!currentImage) {
      const command = resolveVoiceCommand(text);
      if (command) {
        applyVoiceCommand(command.action);
        speakText(command.reply);
        if (!textToSend) setInputMessage('');
        return;
      }
    }

    const userMsg: ChatMessage = {
      role: 'user',
      text,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      imagePreview: currentImage?.dataUrl
    };
    setMessages(prev => [...prev, userMsg]);
    if (!textToSend) {
      setInputMessage('');
      setAttachedImage(null);
    }
    setIsThinking(true);

    try {
      const endpoint = currentImage ? '/api/vision/analyze' : '/api/gemini/chat';
      const payload = currentImage
        ? {
            prompt: text,
            imageBase64: currentImage.base64,
            mimeType: currentImage.mimeType
          }
        : {
            message: text,
            autoRoute: providerConfig.autoRouting,
            sourceChannel: shouldSpeak ? 'voice' : 'desktop',
            history: messages.slice(-12).map(({ role, text: historyText }) => ({ role, text: historyText }))
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      const replyText = data.text || data.error || 'Operation completed.';
      const aiMsg: ChatMessage = {
        role: 'assistant',
        text: replyText,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider,
        job: data.job,
        groundingUrls: data.groundingUrls || data.job?.groundingUrls
      };
      setMessages(prev => [...prev, aiMsg]);
      fetchJobs();
      if (shouldSpeak || voiceReplyEnabled) {
        speakText(replyText);
      }
    } catch (err) {
      const errMsg = 'Error connecting to ZERO core.';
      setMessages(prev => [...prev, { role: 'assistant', text: errMsg, time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), provider: 'Local Fallback' }]);
      if (shouldSpeak) speakText(errMsg);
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
        provider: data.provider,
        job: data.job,
        groundingUrls: data.groundingUrls || data.job?.groundingUrls
      };
      setHermesMessages(prev => [...prev, aiMsg]);
      fetchJobs();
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
        provider: data.provider,
        job: data.job,
        groundingUrls: data.groundingUrls || data.job?.groundingUrls
      };
      setDeepaiMessages(prev => [...prev, aiMsg]);
      fetchJobs();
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
    if (isDesktopShell) {
      const route = isListening ? '/api/system/voice/deactivate' : '/api/system/voice/activate';
      void fetch(route, { method: 'POST' }).then((response) => {
        if (!response.ok) throw new Error(`ZERO voice activation failed with HTTP ${response.status}`);
        setIsListening(!isListening);
      }).catch((error) => {
        console.error('ZERO voice activation failed:', error);
        setCoreTaskFeedback({ ok: false, message: String(error) });
      });
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    stopSpeaking();

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      const promptText = prompt('Speech Recognition (Web Speech API) tidak didukung langsung di Tauri Desktop. Ketik perintah Anda untuk dikirim ke ZERO AI:');
      if (promptText && promptText.trim()) {
        handleSendMessage(promptText.trim(), true);
      }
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
      handleSendMessage(transcript, true);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
  };

  return (
    <div className={`text-slate-100 flex flex-col font-sans selection:bg-cyan-500 selection:text-slate-950 transition-colors duration-300 ${isOverlayOnly ? 'min-h-screen bg-transparent pointer-events-none' : 'h-screen overflow-y-auto bg-slate-950'}`}>
      {/* Quick Return & Desktop Summon HUD in Overlay Mode */}
      {isOverlayOnly && (
        <div className="fixed top-4 right-4 z-40 pointer-events-auto flex items-center gap-2 bg-slate-900/90 hover:bg-slate-900 text-xs border border-slate-700/80 shadow-2xl backdrop-blur-md rounded-2xl p-1.5 transition-all">
          <div className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-slate-300 font-mono">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping inline-block" />
            <span className="font-semibold text-cyan-400">ZERO Desktop</span>
          </div>
          <button
            onClick={summonZeroAvatar}
            className="px-2.5 py-1 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 flex items-center gap-1.5 transition-all hover:scale-105 cursor-pointer"
            title="Panggil ZERO langsung ke tengah layar Anda"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Panggil ZERO</span>
          </button>
          <button
            onClick={() => toggleDesktopOverlay(false)}
            className="px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600/60 flex items-center gap-1.5 transition-all hover:scale-105 cursor-pointer"
            title="Kembali ke Workspace ZERO OS (Ctrl+Shift+Z)"
          >
            <span>Buka Workspace</span>
            <kbd className="px-1.5 py-0.5 text-[9px] bg-slate-950/80 rounded border border-slate-700 text-slate-400 font-mono">Ctrl+Shift+Z</kbd>
          </button>
        </div>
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
              onClick={() => setActiveTab('autonomy')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'autonomy' ? 'bg-amber-400 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <Layers className="w-3.5 h-3.5" /> Autonomy
            </button>
            <button 
              onClick={() => setActiveTab('channels')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 ${activeTab === 'channels' ? 'bg-sky-500 text-slate-950 shadow-md font-semibold' : 'text-slate-400 hover:text-white hover:bg-slate-800/50'}`}
            >
              <MessageSquare className="w-3.5 h-3.5" /> Channels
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
            {updateInfo?.hasUpdate && (
              <button
                onClick={() => setActiveTab('permissions')}
                className="px-3 py-2 text-xs font-mono font-semibold rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 transition-colors flex items-center gap-1.5 whitespace-nowrap animate-pulse"
                title="Pembaruan ZERO OS tersedia di GitHub Releases"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Update {updateInfo.latestTag}</span>
              </button>
            )}
            <button
              onClick={() => {
                if (isSpeaking) stopSpeaking();
                setVoiceReplyEnabled(prev => !prev);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-xl border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                voiceReplyEnabled
                  ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                  : 'border-slate-700 text-slate-400 bg-slate-900'
              }`}
              title="Aktif/nonaktifkan jawaban suara TTS ZERO"
            >
              {voiceReplyEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{isSpeaking ? 'Speaking...' : voiceReplyEnabled ? 'Voice On' : 'Muted'}</span>
            </button>
            <button 
              onClick={() => toggleDesktopOverlay(true)}
              className="px-3 py-2 text-xs font-medium rounded-xl border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10 transition-colors flex items-center gap-1.5 whitespace-nowrap group cursor-pointer"
              title="Lepaskan avatar ZERO melayang bebas di atas semua aplikasi desktop (Ctrl+Shift+Z)"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-400 group-hover:rotate-12 transition-transform" />
              <span>Lepaskan ke Desktop</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] bg-slate-800/90 border border-slate-700 rounded text-slate-400 font-mono">Ctrl+Shift+Z</kbd>
            </button>
            <button 
              onClick={toggleListening}
              className={`px-4 py-2 text-xs font-medium rounded-xl transition-all flex items-center gap-2 shadow-lg whitespace-nowrap shrink-0 ${isListening ? 'bg-red-500 text-white animate-pulse shadow-red-500/30' : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 shadow-cyan-500/20 font-semibold'}`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {isListening ? 'Listening...' : 'Voice Wake'}
            </button>

            {/* Window Controls (Minimize, Maximize, Close) */}
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-800">
              <button
                onClick={() => {
                  void getCurrentWindow().minimize().catch(error => {
                    console.error('Failed to minimize ZERO window:', error);
                  });
                }}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
                title="Minimize"
              >
                <div className="w-3 h-0.5 bg-current" />
              </button>
              <button
                onClick={() => {
                  void getCurrentWindow().toggleMaximize().catch(error => {
                    console.error('Failed to maximize or restore ZERO window:', error);
                  });
                }}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
                title="Maximize / Restore"
              >
                <div className="w-3 h-3 border border-current rounded-sm" />
              </button>
              <button
                onClick={() => {
                  void getCurrentWindow().close().catch(error => {
                    console.error('Failed to close ZERO window:', error);
                  });
                }}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/20 flex items-center justify-center transition-colors"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Mobile Nav Bar */}
      {!isOverlayOnly && (
        <div className="xl:hidden flex overflow-x-auto gap-2 p-3 bg-slate-900 border-b border-slate-800 shrink-0">
          <button onClick={() => setActiveTab('command')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'command' ? 'bg-cyan-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Command</button>
          <button onClick={() => setActiveTab('hermes')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'hermes' ? 'bg-purple-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Hermes Agent</button>
          <button onClick={() => setActiveTab('deepai')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'deepai' ? 'bg-emerald-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>DeepAI Code</button>
          <button onClick={() => setActiveTab('autonomy')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'autonomy' ? 'bg-amber-400 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Autonomy</button>
          <button onClick={() => setActiveTab('channels')} className={`px-3 py-1.5 text-xs rounded-lg whitespace-nowrap ${activeTab === 'channels' ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'}`}>Channels</button>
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
                  <Activity className="w-4 h-4 animate-pulse" /> ZERO Neural Core Active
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
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono text-cyan-400">ZERO_AUTO_ORCHESTRATOR_STREAM</span>
                  <button
                    onClick={() => saveProviderConfig({ autoRouting: !providerConfig.autoRouting })}
                    className={`px-2.5 py-0.5 rounded-lg text-[10px] font-mono border transition-colors ${
                      providerConfig.autoRouting
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    AUTO ROUTING: {providerConfig.autoRouting ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                  <span>JOBS PROCESSED: <strong className="text-cyan-400">{jobs.length}</strong></span>
                  <span>VOICE: <strong className={voiceReplyEnabled ? 'text-emerald-400' : 'text-slate-500'}>{voiceReplyEnabled ? 'TWO-WAY' : 'TEXT ONLY'}</strong></span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {messages.map((msg, index) => (
                  <div key={index} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-mono text-slate-400">{msg.role === 'user' ? 'USER' : (msg.job?.assignedAgent || 'ZERO AI')}</span>
                      <span className="text-[10px] text-slate-600">{msg.time}</span>
                    </div>
                    <div className={`p-4 rounded-2xl max-w-2xl text-sm leading-relaxed ${
                      msg.role === 'user' 
                        ? 'bg-cyan-500 text-slate-950 font-medium rounded-tr-none' 
                        : 'bg-slate-800/90 border border-slate-700/60 text-slate-100 rounded-tl-none font-mono whitespace-pre-wrap'
                    }`}>
                      {msg.imagePreview && (
                        <img
                          src={msg.imagePreview}
                          alt="Uploaded preview"
                          className="max-h-56 rounded-xl mb-2.5 border border-slate-950/30 object-contain"
                        />
                      )}
                      {msg.text}
                      {msg.role === 'assistant' && (msg.provider || msg.job || (msg.groundingUrls && msg.groundingUrls.length > 0)) && (
                        <div className="mt-2.5 pt-2 border-t border-slate-700/50 space-y-2 text-[10px] text-cyan-400 font-mono">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {msg.provider && (
                              <span className="flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-cyan-400" /> {msg.provider}
                              </span>
                            )}
                            {msg.job && (
                              <>
                                <span className="text-purple-300">Agent: {msg.job.assignedAgent}</span>
                                <span className="text-emerald-300">Task: {msg.job.primaryCategory}</span>
                                <span className="text-amber-300">Model: {msg.job.selectedModel}</span>
                                {msg.job.subtasks && msg.job.subtasks.length > 1 && (
                                  <span className="text-cyan-300">Split: {msg.job.subtasks.length} steps</span>
                                )}
                                {msg.job.durationMs !== undefined && (
                                  <span className="text-slate-400 tabular-nums">{msg.job.durationMs}ms</span>
                                )}
                                {msg.job.steps && msg.job.steps.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleTrace(`cmd-${index}`)}
                                    className="text-cyan-300 hover:underline flex items-center gap-1"
                                  >
                                    <span>Execution Trace ({msg.job.steps.length})</span>
                                    {expandedTraces[`cmd-${index}`] ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  </button>
                                )}
                              </>
                            )}
                          </div>

                          {expandedTraces[`cmd-${index}`] && msg.job?.steps && msg.job.steps.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5 text-[11px]">
                              {msg.job.steps.map((st, sIdx) => (
                                <div key={sIdx} className="flex flex-col gap-0.5 border-b border-slate-800/60 pb-1 last:border-b-0 last:pb-0">
                                  <div className="flex items-center justify-between gap-2 tabular-nums">
                                    <span className="text-slate-200 font-semibold">
                                      #{st.step} · {st.toolName || st.type}
                                    </span>
                                    <span className={
                                      st.status === 'success' ? 'text-emerald-400' :
                                      st.status === 'blocked' ? 'text-amber-400' : 'text-rose-400'
                                    }>
                                      {st.status.toUpperCase()} · {st.durationMs}ms
                                    </span>
                                  </div>
                                  {st.argsSummary && <div className="text-slate-500 truncate">Args: {st.argsSummary}</div>}
                                  {st.outputSummary && <div className="text-slate-400 truncate">Result: {st.outputSummary}</div>}
                                </div>
                              ))}
                            </div>
                          )}

                          {msg.groundingUrls && msg.groundingUrls.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <span className="text-slate-400">Sources:</span>
                              {msg.groundingUrls.map((src, gIdx) => (
                                <a
                                  key={gIdx}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-300 hover:underline flex items-center gap-1"
                                >
                                  <span>{src.title}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {isThinking && (
                  <div className="flex items-start gap-2">
                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 text-cyan-400 font-mono text-xs flex items-center gap-3">
                      <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" /> ZERO is processing...
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {attachedImage && (
                <div className="px-4 py-2.5 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img src={attachedImage.dataUrl} alt={attachedImage.name} className="w-12 h-12 rounded-lg object-cover border border-slate-700" />
                    <div className="text-xs font-mono">
                      <div className="text-slate-200">{attachedImage.name}</div>
                      <div className="text-[11px] text-cyan-400">Vision Mode siap · kirim prompt atau langsung klik Send</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    title="Hapus lampiran gambar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-3">
                <input
                  ref={visionInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleVisionFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => visionInputRef.current?.click()}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/50 text-slate-300 hover:text-cyan-300 transition-colors"
                  title="Lampirkan gambar / screenshot (PNG, JPEG, WEBP) atau Ctrl+V di kolom ketik"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <input 
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onPaste={handleVisionPaste}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder="Ketik perintah untuk ZERO, atau paste (Ctrl+V) screenshot untuk analisis Vision..."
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
                  <Bot className="w-4 h-4 animate-pulse" /> Hermes Agent ZERO
                </div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">Hermes Autonomous Reasoning Agent</h2>
                <p className="text-sm text-slate-400 max-w-xl">
                  Agen ini memakai orchestrator/provider ZERO; integrasi ke Hermes Gateway eksternal tersedia terpisah melalui Hermes Bridge.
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

        {/* TAB: AUTONOMY ENGINE (MEMORY, SCHEDULER, SKILLS) */}
        {activeTab === 'autonomy' && (
          <AutonomyHub onJobsUpdated={fetchJobs} />
        )}

        {/* TAB: OMNICHANNEL MESSAGING HUB (TELEGRAM & WHATSAPP) */}
        {activeTab === 'channels' && (
          <MessagingHub onJobsUpdated={fetchJobs} />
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
                { label: 'Run Python Automation', cmd: 'python3 hello_zero.py' },
                { label: 'List Workspace Directory', cmd: 'node -e "require(\'fs\').readdirSync(\'.\').forEach(f=>console.log(f))"' },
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
                  <Terminal className="w-4 h-4" /> ZERO_SHELL_EXECUTION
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
            <section className="rounded-2xl bg-slate-900/60 border border-cyan-900/50 p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">ZERO Core Background Runtime</h3>
                  <p className="text-xs text-slate-400">
                    Backend tetap berjalan saat jendela ditutup. Startup Task Windows dapat memulai Core saat boot dan mencoba ulang setelah proses gagal.
                  </p>
                  <p className="text-[11px] text-amber-300/90">
                    Instalasi memerlukan persetujuan UAC dan menjalankan Core sebagai SYSTEM; API lokal dilindungi token yang hanya tersedia bagi akun aplikasi.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                    coreStatus?.running
                      ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                  }`}>
                    {coreStatus?.running ? `CORE ONLINE · ${Math.floor(coreStatus.uptimeSeconds / 60)}m` : 'MEMERIKSA CORE'}
                  </span>
                  {coreStatus?.startupTask.installed ? (
                    <button
                      type="button"
                      disabled={!isDesktopShell || coreTaskBusy}
                      onClick={() => void manageCoreStartupTask('Uninstall')}
                      className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs disabled:opacity-50"
                    >
                      {coreTaskBusy ? 'Memproses...' : 'Hapus Startup Task'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!isDesktopShell || !coreStatus?.startupTask.supported || coreTaskBusy}
                      onClick={() => void manageCoreStartupTask('Install')}
                      className="px-3 py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs disabled:opacity-50"
                    >
                      {coreTaskBusy ? 'Memproses UAC...' : 'Aktifkan Core Saat Boot'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void fetchCoreStatus()}
                    className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300"
                    aria-label="Refresh ZERO Core status"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {coreStatus && (
                <div className="text-[11px] font-mono text-slate-400">
                  Boot task: {coreStatus.startupTask.installed
                    ? `${coreStatus.startupTask.startsAtBoot ? 'ON BOOT' : 'TRIGGER TIDAK VALID'} · ${coreStatus.startupTask.restartOnFailure ? 'RECOVERY ON' : 'TANPA RECOVERY'}`
                    : coreStatus.startupTask.supported ? 'BELUM DIPASANG' : 'WINDOWS ONLY'}
                  <span className="text-slate-600 px-2">·</span>
                  API token auth: {coreStatus.apiAuthEnabled ? 'AKTIF' : 'NONAKTIF (mode development)'}
                </div>
              )}
              {coreTaskFeedback && (
                <div className={`text-xs ${coreTaskFeedback.ok ? 'text-emerald-300' : 'text-rose-300'}`} role="status">
                  {coreTaskFeedback.message}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-slate-900/60 border border-violet-900/50 p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">ZERO Offline Voice Wake</h3>
                  <p className="text-xs text-slate-400">
                    Ucapkan “ZERO ONLINE” untuk membuka ZERO dan memulai percakapan suara berkelanjutan. Transkripsi berjalan lokal dengan model Whisper multibahasa.
                  </p>
                  <p className="text-[11px] text-amber-300/90">
                    Mikrofon tetap aktif saat fitur ini dipasang; unduhan model pertama sekitar 466 MB. Audio tidak dikirim untuk transkripsi.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                    voiceStatus?.wakeWordEnabled
                      ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                      : 'text-slate-400 bg-slate-800 border-slate-700'
                  }`}>
                    {voiceStatus?.wakeWordEnabled ? 'WAKE WORD AKTIF' : 'WAKE WORD NONAKTIF'}
                  </span>
                  <button
                    type="button"
                    disabled={!isDesktopShell || coreTaskBusy}
                    onClick={() => void manageCoreStartupTask(
                      voiceStatus?.wakeWordEnabled ? 'UninstallVoiceWake' : 'InstallVoiceWake'
                    )}
                    className={`px-3 py-2 rounded-lg border text-xs disabled:opacity-50 ${
                      voiceStatus?.wakeWordEnabled
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                        : 'bg-violet-500/15 border-violet-500/40 text-violet-200'
                    }`}
                  >
                    {coreTaskBusy
                      ? 'Memproses...'
                      : voiceStatus?.wakeWordEnabled ? 'Matikan Voice Wake' : 'Aktifkan ZERO ONLINE'}
                  </button>
                </div>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                Model lokal: {voiceStatus?.modelReady ? 'SIAP' : voiceStatus?.wakeWordEnabled ? 'DIUNDUH SAAT START' : 'BELUM DIUNDUH'}
                <span className="text-slate-600 px-2">·</span>
                Status: {voiceStatus?.listenerStatus || 'belum tersedia'}
                <span className="text-slate-600 px-2">·</span>
                Pemrosesan: lokal di perangkat
              </div>
            </section>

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

            {/* Primary Unlid/Gemini provider and subordinate FreeLLMAPI agents */}
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30">
                    <Zap className="w-6 h-6 text-cyan-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-white">Hierarki Provider AI</h3>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                        LEAD · FALLBACK · SUB-AGENT
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Unlid memimpin secara default, Gemini menjadi fallback, dan FreeLLMAPI hanya mengerjakan subtask yang didelegasikan.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={detectFreeLlmEndpoint}
                    disabled={detectingFreeLlm}
                    className="px-4 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-mono font-medium rounded-xl border border-cyan-500/40 text-cyan-300 transition-colors flex items-center gap-2"
                  >
                    <Wifi className={`w-3.5 h-3.5 ${detectingFreeLlm ? 'animate-pulse' : ''}`} />
                    {detectingFreeLlm ? 'Scanning :3001 & :31415...' : 'Deteksi FreeLLMAPI lokal'}
                  </button>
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

              {detectResult && (
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-400">Auto-Detect: </span>
                    {detectResult.detectedUrl ? (
                      <>
                        <span className="text-emerald-400 font-bold">{detectResult.source} ditemukan di {detectResult.detectedUrl}</span>
                        {detectResult.configSaved && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px]">
                            Tersimpan persisten di konfigurasi ZERO
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-amber-400">Belum ditemukan server aktif di :3001 atau :31415 (pastikan FreeLLMAPI sedang berjalan).</span>
                    )}
                  </div>
                  {detectResult.models && detectResult.models.length > 0 && (
                    <span className="text-cyan-400">{detectResult.models.length} model siap pakai</span>
                  )}
                </div>
              )}

              {providerSaveFeedback && (
                <div className={`p-3 rounded-xl border text-xs font-mono ${
                  providerSaveFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}>
                  {providerSaveFeedback.message}
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
                {[
                  { id: 'unlid' as const, label: 'Unlid.ai · Model utama', hint: 'Key akun Unlid (ul-...)' },
                  { id: 'gemini' as const, label: 'Google Gemini · Fallback', hint: 'Google AI API key' },
                  { id: 'freellmapi' as const, label: 'FreeLLMAPI · Sub-agent', hint: 'Unified API key FreeLLMAPI' }
                ].map((provider) => (
                  <div key={provider.id} className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-3 text-xs font-mono">
                      <span className="text-slate-300">{provider.label}</span>
                      <span className={providerKeyStatus[provider.id] ? 'text-emerald-400' : 'text-amber-400'}>
                        {providerKeyStatus[provider.id] ? 'TERPASANG' : 'BELUM DIATUR'}
                      </span>
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={providerKeyInputs[provider.id]}
                      onChange={(event) => setProviderKeyInputs((previous) => ({
                        ...previous,
                        [provider.id]: event.target.value
                      }))}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && providerKeyInputs[provider.id].trim()) {
                          void saveProviderApiKey(provider.id);
                        }
                      }}
                      placeholder={provider.hint}
                      aria-label={`${provider.label} API key`}
                      className="w-full min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={savingProviderKey === provider.id || !providerKeyInputs[provider.id].trim()}
                        onClick={() => void saveProviderApiKey(provider.id)}
                        className="px-3 py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs disabled:opacity-50"
                      >
                        {savingProviderKey === provider.id ? 'Menyimpan...' : 'Simpan key'}
                      </button>
                      {providerKeyStatus[provider.id] && (
                        <button
                          type="button"
                          disabled={savingProviderKey === provider.id}
                          onClick={() => void saveProviderApiKey(provider.id, true)}
                          className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs disabled:opacity-50"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-slate-500">
                Setiap key disimpan terpisah dan terlindungi di Windows, tidak dikirim kembali ke UI. Test Connection mengirim satu request singkat ke tiap provider yang key-nya tersedia dan dapat memakai saldo/kuota provider.
              </p>

              {/* Status Test Banner */}
              {providerStatus && (
                <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono space-y-2">
                  <div className="text-slate-300 font-bold flex items-center gap-2">
                    <Activity className="w-4 h-4 text-cyan-400" /> Connection Test Results:
                  </div>
                  {providerStatus.error && (
                    <p className="text-rose-300">{providerStatus.error}</p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-400">Unlid {providerConfig.mode === 'unlid' ? 'Primary' : 'Fallback'}:</span>
                      <span className={`font-bold px-2 py-0.5 rounded ${
                        providerStatus.unlid?.status === 'online' ? 'text-emerald-400 bg-emerald-500/10' :
                        providerStatus.unlid?.status === 'missing_key' ? 'text-amber-400 bg-amber-500/10' :
                        'text-rose-400 bg-rose-500/10'
                      }`}>
                        {providerStatus.unlid?.status === 'online' ? 'ONLINE' :
                         providerStatus.unlid?.status === 'missing_key' ? 'NO API KEY' : 'OFFLINE / ERROR'}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-400">Gemini {providerConfig.mode === 'gemini' ? 'Primary' : 'Fallback'}:</span>
                      <span className={`font-bold px-2 py-0.5 rounded ${
                        providerStatus.gemini?.status === 'online' ? 'text-emerald-400 bg-emerald-500/10' :
                        providerStatus.gemini?.status === 'missing_key' ? 'text-amber-400 bg-amber-500/10' :
                        'text-rose-400 bg-rose-500/10'
                      }`}>
                        {providerStatus.gemini?.status === 'online' ? 'ONLINE (Ready)' :
                         providerStatus.gemini?.status === 'missing_key' ? 'NO API KEY' :
                         'OFFLINE / RATE-LIMITED'}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between">
                      <span className="text-slate-400">FreeLLMAPI Sub-agent:</span>
                      <span className={`font-bold px-2 py-0.5 rounded ${
                        providerStatus.freellmapi?.status === 'online' ? 'text-emerald-400 bg-emerald-500/10' :
                        'text-amber-400 bg-amber-500/10'
                      }`}>
                        {providerStatus.freellmapi?.status === 'online' ? 'ONLINE' :
                         providerStatus.freellmapi?.status === 'missing_key' ? 'NO API KEY' : 'OFFLINE'}
                      </span>
                    </div>
                  </div>
                  {providerStatus.unlid?.status === 'error' && (
                    <p className="text-[11px] text-amber-400/90 pt-1">
                      Unlid gagal. ZERO mencoba provider lead/fallback sesuai mode dan ketersediaan key; FreeLLMAPI tetap sub-agent dan tidak mengambil alih jawaban utama.
                    </p>
                  )}
                  {providerStatus.freellmapi?.status === 'offline' && (
                    <p className="text-[11px] text-amber-400/90 pt-1">
                      Pastikan endpoint FreeLLMAPI aktif dan Unified API Key benar. FreeLLMAPI hanya dipanggil sebagai sub-agent jika task dipecah.
                    </p>
                  )}
                </div>
              )}

              {/* Mode Selection */}
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-2">Provider model utama (provider lain tetap fallback/sub-agent)</label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[
                    {
                      id: 'unlid' as const,
                      title: 'Unlid.ai sebagai Lead (Recommended)',
                      desc: 'Unlid memimpin dengan model utama pilihan Anda. Jika gagal, ZERO mencoba Gemini; FreeLLMAPI hanya menjadi sub-agent.'
                    },
                    {
                      id: 'gemini' as const,
                      title: 'Gemini sebagai Lead',
                      desc: 'Jadikan Gemini model utama; Unlid menjadi fallback kedua. FreeLLMAPI tetap hanya sub-agent.'
                    }
                  ].map((modeOption) => (
                    <button
                      key={modeOption.id}
                      onClick={() => saveProviderConfig({ mode: modeOption.id })}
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

              {/* Auto-Agent & Task-Splitting Orchestrator Switch */}
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">Auto-Set Agent, Task Splitting & Top Model Routing</span>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${providerConfig.autoRouting ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                      {providerConfig.autoRouting ? 'ACTIVE' : 'MANUAL'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Klasifikasikan tugas dan pecah prompt majemuk menjadi subtask yang dapat didelegasikan.
                  </p>
                </div>
                <button
                  onClick={() => saveProviderConfig({ autoRouting: !providerConfig.autoRouting })}
                  className={`px-4 py-2 rounded-xl text-xs font-mono font-semibold transition-colors shrink-0 ${
                    providerConfig.autoRouting
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {providerConfig.autoRouting ? 'AUTO MODE: ON' : 'AUTO MODE: OFF'}
                </button>
              </div>
              <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">FreeLLMAPI Sub-Agent</span>
                    <span className={`text-[10px] font-mono px-2 py-0.5 rounded ${providerConfig.freeLlmSubAgentsEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                      {providerConfig.freeLlmSubAgentsEnabled ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Jalankan subtask melalui FreeLLMAPI; provider lead tetap menyatukan dan memberi jawaban akhir.
                  </p>
                </div>
                <button
                  onClick={() => saveProviderConfig({ freeLlmSubAgentsEnabled: !providerConfig.freeLlmSubAgentsEnabled })}
                  className={`px-4 py-2 rounded-xl text-xs font-mono font-semibold transition-colors shrink-0 ${
                    providerConfig.freeLlmSubAgentsEnabled
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {providerConfig.freeLlmSubAgentsEnabled ? 'SUB-AGENT: ON' : 'SUB-AGENT: OFF'}
                </button>
              </div>

              {/* Top Model Classification Matrix */}
              {Object.keys(topModelCatalog).length > 0 && (
                <div className="space-y-2.5">
                  <label className="block text-xs font-mono text-slate-300">Top Model Classification Matrix (Per Task Domain)</label>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(topModelCatalog).map(([category, spec]) => (
                      <div key={category} className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono uppercase font-bold text-cyan-400">{category}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                            {spec.agent}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-white">{spec.label}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">Gemini fallback model: {spec.gemini}</div>
                        <label className="block text-[10px] font-mono text-emerald-400/90">
                          FreeLLMAPI Sub-agent model
                          <input
                            type="text"
                            value={providerConfig.topModels[category]?.freellmapi || spec.freellmapi}
                            onChange={(event) => setProviderConfig((previous) => ({
                              ...previous,
                              topModels: {
                                ...previous.topModels,
                                [category]: {
                                  ...previous.topModels[category],
                                  ...spec,
                                  freellmapi: event.target.value
                                }
                              }
                            }))}
                            onBlur={(event) => void saveProviderConfig({
                              topModels: {
                                ...providerConfig.topModels,
                                [category]: {
                                  ...spec,
                                  ...providerConfig.topModels[category],
                                  freellmapi: event.target.value
                                }
                              }
                            })}
                            aria-label={`${category} FreeLLMAPI sub-agent model`}
                            className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[10px] font-mono text-emerald-300 focus:outline-none focus:border-emerald-500"
                          />
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* FreeLLMAPI Base URL & Default Model */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-mono text-slate-400">
                      FreeLLMAPI Endpoint URL
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => saveProviderConfig({ freellmApiUrl: 'http://localhost:3001/v1' })}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300"
                      >
                        Server :3001
                      </button>
                      <button
                        type="button"
                        onClick={() => saveProviderConfig({ freellmApiUrl: 'http://127.0.0.1:31415/v1' })}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-purple-300"
                      >
                        Windows App :31415
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={providerConfig.freellmApiUrl}
                    onChange={(e) => setProviderConfig(prev => ({ ...prev, freellmApiUrl: e.target.value }))}
                    onBlur={(e) => saveProviderConfig({ freellmApiUrl: e.target.value })}
                    placeholder="http://localhost:3001/v1"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    API key sub-agent: <span className={hasFreeLlmApiKey ? 'text-emerald-400' : 'text-amber-400'}>{hasFreeLlmApiKey ? 'TERPASANG' : 'BELUM DIATUR'}</span>
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-mono text-slate-400">
                      Unlid Primary Endpoint & Model
                    </label>
                  </div>
                  <input
                    type="text"
                    value={providerConfig.unlidBaseUrl}
                    onChange={(event) => setProviderConfig((previous) => ({ ...previous, unlidBaseUrl: event.target.value }))}
                    onBlur={(event) => void saveProviderConfig({ unlidBaseUrl: event.target.value })}
                    placeholder="https://api.unlid.ai/v1"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="text"
                      value={providerConfig.unlidModel}
                      onChange={(event) => setProviderConfig((previous) => ({ ...previous, unlidModel: event.target.value }))}
                      onBlur={(event) => void saveProviderConfig({ unlidModel: event.target.value })}
                      placeholder="glm-5.3-flash-uncensored"
                      aria-label="Unlid primary model ID"
                      className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => void saveProviderConfig({ unlidModel: 'glm-5.3-flash-uncensored' })}
                      className="text-[10px] font-mono px-2 py-2 rounded bg-slate-800 hover:bg-slate-700 text-amber-300"
                    >
                      GLM 5.3 Flash
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">Gunakan ID model persis seperti yang tampil pada katalog Unlid.</p>
                </div>
              </div>

              {/* Job Handler Execution History */}
              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-mono text-slate-300">Live Job Handler & Routing Trace</label>
                  <button onClick={fetchJobs} className="text-[11px] font-mono text-cyan-400 hover:underline flex items-center gap-1">
                    <RefreshCw className="w-3 h-3" /> Refresh Jobs
                  </button>
                </div>
                {jobs.length === 0 ? (
                  <p className="text-xs text-slate-500 font-mono p-3 rounded-xl bg-slate-950/50 border border-slate-800/60">
                    Belum ada job tereksekusi di sesi ini. Kirim perintah melalui Command Center, Voice, atau Agent tab.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {jobs.slice(0, 10).map((job) => (
                      <div key={job.id} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col gap-1 text-xs font-mono">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-cyan-400 font-bold">{job.id} • {job.assignedAgent}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-emerald-300">{job.primaryCategory}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] ${
                              job.status === 'completed' ? 'bg-emerald-500/20 text-emerald-300' :
                              job.status === 'failed' ? 'bg-rose-500/20 text-rose-300' :
                              'bg-amber-500/20 text-amber-300'
                            }`}>{job.status.toUpperCase()}</span>
                            {job.durationMs !== undefined && <span className="text-slate-500">{job.durationMs}ms</span>}
                          </div>
                        </div>
                        <div className="text-slate-300 truncate">{job.prompt}</div>
                        <div className="text-[10px] text-slate-500 flex flex-wrap gap-3">
                          <span>Model: {job.selectedModel}</span>
                          <span>Provider: {job.provider}</span>
                          {job.subtasks && job.subtasks.length > 1 && (
                            <span className="text-purple-300">Subtasks: {job.subtasks.length} routed steps</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Auto-Update & Release Status */}
            <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                    <Download className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-white">Auto-Update & Release Status</h3>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                        updateInfo?.hasUpdate
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}>
                        {updateInfo?.hasUpdate ? `UPDATE AVAILABLE (${updateInfo.latestTag})` : `UP TO DATE (v${updateInfo?.currentVersion || '1.1.0'})`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Sinkronisasi otomatis dengan rilis GitHub <code className="text-cyan-400">zazanew88/zero</code> (Web bundle + Windows Tauri <code>.exe</code>).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => checkForUpdates(false)}
                    disabled={checkingUpdate}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-mono font-medium rounded-xl border border-slate-700 text-slate-200 transition-colors flex items-center gap-2"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${checkingUpdate ? 'animate-spin' : ''}`} />
                    {checkingUpdate ? 'Checking...' : 'Check Updates'}
                  </button>
                  <button
                    onClick={applyAutoUpdate}
                    disabled={applyingUpdate}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-mono font-semibold rounded-xl transition-colors flex items-center gap-2"
                  >
                    <Download className={`w-3.5 h-3.5 ${applyingUpdate ? 'animate-bounce' : ''}`} />
                    {applyingUpdate ? 'Updating & Building...' : 'Update Now'}
                  </button>
                  <a
                    href={updateInfo?.releaseUrl || 'https://github.com/zazanew88/zero/releases'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-xs font-mono rounded-xl border border-slate-700 text-cyan-300 transition-colors flex items-center gap-1.5"
                  >
                    <span>GitHub Releases</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                  <span className="text-slate-400">Versi Terpasang:</span>
                  <span className="text-white font-bold">v{updateInfo?.currentVersion || '1.1.0'} ({updateInfo?.localCommit || 'local'})</span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                  <span className="text-slate-400">Rilis Terbaru Repo:</span>
                  <span className="text-cyan-400 font-bold">{updateInfo?.latestTag || 'v1.1.0'} ({updateInfo?.remoteCommit || 'main'})</span>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                  <span className="text-slate-400">Terakhir Dicek:</span>
                  <span className="text-slate-300">{updateInfo?.checkedAt ? new Date(updateInfo.checkedAt).toLocaleTimeString() : 'Baru saja'}</span>
                </div>
              </div>

              {updateStatusMsg && (
                <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/40 text-xs font-mono text-cyan-200">
                  {updateStatusMsg}
                </div>
              )}

              {updateInfo?.assets && updateInfo.assets.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-mono text-slate-400">Artifak Rilis Tersedia ({updateInfo.latestTag}):</div>
                  <div className="flex flex-wrap gap-2">
                    {updateInfo.assets.map((asset) => (
                      <a
                        key={asset.name}
                        href={asset.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-cyan-500/50 text-xs font-mono text-cyan-300 flex items-center gap-2 transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>{asset.name}</span>
                        <span className="text-slate-500">({(asset.size / 1024 / 1024).toFixed(2)} MB)</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        </main>
      )}

      {/* Floating Interactive Avatar Widget */}
      <FloatingAvatar 
        currentAssistant={activeTab === 'hermes' ? 'hermes' : activeTab === 'deepai' ? 'deepai' : 'zero'}
        isListening={isListening}
        isThinking={isThinking || hermesThinking || deepaiThinking}
        isSpeaking={isSpeaking}
        speechOverride={speechOverride}
        avatarCommand={avatarCommand}
        voiceReplyEnabled={voiceReplyEnabled}
        onToggleVoice={toggleListening}
        onStopSpeaking={stopSpeaking}
        onToggleVoiceReply={() => {
          if (isSpeaking) stopSpeaking();
          setVoiceReplyEnabled(prev => !prev);
        }}
        onOpenChat={() => {
          setIsOverlayOnly(false);
          setActiveTab(activeTab === 'hermes' ? 'hermes' : activeTab === 'deepai' ? 'deepai' : 'command');
        }}
        onAvatarInteract={(dialogue) => speakText(dialogue)}
        onToggleOverlayOnly={toggleDesktopOverlay}
        isOverlayOnly={isOverlayOnly}
      />
    </div>
  );
}
