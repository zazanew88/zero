import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Eye,
  EyeOff,
  Trash2,
  Key,
  Shield,
  HelpCircle,
  ExternalLink,
  Sparkles,
  Layers,
  Copy,
  Check,
  Info,
  Server,
  Zap,
  Clock,
  ArrowRight,
  Cpu
} from 'lucide-react';

export interface ProviderConfig {
  autoRouting: boolean;
  freeLlmApiEnabled: boolean;
  unlidBaseUrl: string;
  freellmApiUrl: string;
  unlidModel: string;
  topModels: Record<string, { gemini: string; freellmapi: string; agent: string; label: string; rankReason?: string }>;
}

export interface ProviderTestResult {
  provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia';
  status: 'online' | 'missing_key' | 'auth_failed' | 'rate_limited' | 'offline' | 'model_not_found' | 'timeout' | 'error';
  message: string;
  guidance?: string;
  statusCode?: number;
  endpoint?: string;
  model?: string;
  sample?: string;
  testedAt: string;
}

interface ProviderHubProps {
  onConfigChanged?: (config: ProviderConfig) => void;
  jobsCount?: number;
}

export function ProviderHub({ onConfigChanged, jobsCount = 0 }: ProviderHubProps) {
  // Provider Config State
  const [config, setConfig] = useState<ProviderConfig>({
    autoRouting: true,
    freeLlmApiEnabled: true,
    unlidBaseUrl: 'https://api.unlid.ai/v1',
    freellmApiUrl: 'http://127.0.0.1:31415/v1',
    unlidModel: 'glm-5.3-flash-uncensored',
    topModels: {}
  });

  // Key presence status (only boolean, never stores secrets)
  const [hasKeys, setHasKeys] = useState<{
    unlid: boolean;
    gemini: boolean;
    freellmapi: boolean;
    nvidia: boolean;
  }>({
    unlid: false,
    gemini: false,
    freellmapi: false,
    nvidia: false
  });
  const [keyCounts, setKeyCounts] = useState<{
    unlid: number;
    gemini: number;
    freellmapi: number;
    nvidia: number;
  }>({ unlid: 0, gemini: 0, freellmapi: 0, nvidia: 0 });
  const [deadKeySelection, setDeadKeySelection] = useState<{
    unlid: number;
    gemini: number;
    freellmapi: number;
    nvidia: number;
  }>({ unlid: 0, gemini: 0, freellmapi: 0, nvidia: 0 });

  const [topModelCatalog, setTopModelCatalog] = useState<Record<string, any>>({});
  const [loadingConfig, setLoadingConfig] = useState(true);

  // Form inputs for Unlid endpoint & model
  const [unlidEndpointInput, setUnlidEndpointInput] = useState('https://api.unlid.ai/v1');
  const [unlidModelInput, setUnlidModelInput] = useState('glm-5.3-flash-uncensored');
  const [savingUnlidMeta, setSavingUnlidMeta] = useState(false);
  const [unlidMetaSaved, setUnlidMetaSaved] = useState(false);

  // Form inputs for FreeLLMAPI endpoint
  const [freellmEndpointInput, setFreellmEndpointInput] = useState('http://127.0.0.1:31415/v1');
  const [savingFreellmEndpoint, setSavingFreellmEndpoint] = useState(false);
  const [freellmEndpointSaved, setFreellmEndpointSaved] = useState(false);
  const [savingProviderMode, setSavingProviderMode] = useState(false);

  // Worker model inputs
  const [subAgentModels, setSubAgentModels] = useState<Record<string, string>>({});
  const [savingSubAgentModels, setSavingSubAgentModels] = useState(false);
  const [subAgentModelsSaved, setSubAgentModelsSaved] = useState(false);

  // Key input states (temporary during typing, wiped after save)
  const [keyInputs, setKeyInputs] = useState<{
    unlid: string;
    gemini: string;
    freellmapi: string;
    nvidia: string;
  }>({
    unlid: '',
    gemini: '',
    freellmapi: '',
    nvidia: ''
  });

  // Password visibility toggles
  const [showKey, setShowKey] = useState<{
    unlid: boolean;
    gemini: boolean;
    freellmapi: boolean;
    nvidia: boolean;
  }>({
    unlid: false,
    gemini: false,
    freellmapi: false,
    nvidia: false
  });

  // Per-provider save button states
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveKeySuccess, setSaveKeySuccess] = useState<Record<string, boolean>>({});

  // Per-provider test states and results
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [testResults, setTestResults] = useState<{
    unlid?: ProviderTestResult;
    gemini?: ProviderTestResult;
    freellmapi?: ProviderTestResult;
    nvidia?: ProviderTestResult;
  }>({});

  // Detection state
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState<{
    detectedUrl?: string;
    source?: string;
    message?: string;
    checkedEndpoints?: string[];
  } | null>(null);

  // Delete key confirmation modal state
  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia';
    providerName: string;
  } | null>(null);
  const [deletingKey, setDeletingKey] = useState(false);
  const [deadKeyModal, setDeadKeyModal] = useState<{
    provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia';
    providerName: string;
    index: number;
  } | null>(null);
  const [removingDeadKey, setRemovingDeadKey] = useState(false);

  // Interactive guide accordion open state
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // General feedback message banner
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // Load config on mount
  useEffect(() => {
    fetchProviders();
  }, []);

  const fetchProviders = async () => {
    try {
      setLoadingConfig(true);
      const res = await fetch('/api/ai/providers');
      const data = await res.json();
      if (data.config) {
        setConfig(data.config);
        setUnlidEndpointInput(data.config.unlidBaseUrl || 'https://api.unlid.ai/v1');
        setUnlidModelInput(data.config.unlidModel || 'glm-5.3-flash-uncensored');
        setFreellmEndpointInput(data.config.freellmApiUrl || 'http://127.0.0.1:31415/v1');

        const initialModels: Record<string, string> = {};
        if (data.config.topModels) {
          Object.entries(data.config.topModels).forEach(([cat, val]: [string, any]) => {
            initialModels[cat] = val.freellmapi || '';
          });
        }
        setSubAgentModels(initialModels);

        if (onConfigChanged) onConfigChanged(data.config);
      }
      if (data.topModelCatalog) {
        setTopModelCatalog(data.topModelCatalog);
      }
      setHasKeys({
        unlid: Boolean(data.hasUnlidKey),
        gemini: Boolean(data.hasGeminiKey),
        freellmapi: Boolean(data.hasFreeLlmApiKey),
        nvidia: Boolean(data.hasNvidiaKey)
      });
      setKeyCounts({
        unlid: Number(data.keyCounts?.unlid) || 0,
        gemini: Number(data.keyCounts?.gemini) || 0,
        freellmapi: Number(data.keyCounts?.freellmapi) || 0,
        nvidia: Number(data.keyCounts?.nvidia) || 0
      });
    } catch (err) {
      console.error('Failed to load AI provider config:', err);
      setFeedback({
        type: 'error',
        message: 'Gagal memuat konfigurasi provider AI dari ZERO Core.'
      });
    } finally {
      setLoadingConfig(false);
    }
  };

  // Save partial provider config
  const saveConfigPartial = async (patch: Partial<ProviderConfig>, successMsg?: string) => {
    try {
      const res = await fetch('/api/ai/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal menyimpan perubahan konfigurasi.');
      }
      setConfig(data.config);
      if (onConfigChanged) onConfigChanged(data.config);
      if (successMsg) {
        setFeedback({ type: 'success', message: successMsg });
        setTimeout(() => setFeedback(null), 4000);
      }
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Gagal menyimpan konfigurasi.'
      });
      return false;
    }
  };

  // Save Unlid Endpoint and Model
  const handleSaveUnlidMeta = async () => {
    setSavingUnlidMeta(true);
    setUnlidMetaSaved(false);
    const ok = await saveConfigPartial(
      {
        unlidBaseUrl: unlidEndpointInput.trim() || 'https://api.unlid.ai/v1',
        unlidModel: unlidModelInput.trim() || 'glm-5.3-flash-uncensored'
      },
      'Endpoint dan ID model Unlid.ai berhasil disimpan.'
    );
    setSavingUnlidMeta(false);
    if (ok) {
      setUnlidMetaSaved(true);
      setTimeout(() => setUnlidMetaSaved(false), 3000);
    }
  };

  // Save FreeLLMAPI Endpoint
  const handleSaveFreellmEndpoint = async () => {
    setSavingFreellmEndpoint(true);
    setFreellmEndpointSaved(false);
    const ok = await saveConfigPartial(
      { freellmApiUrl: freellmEndpointInput.trim() || 'http://127.0.0.1:31415/v1' },
      'Endpoint FreeLLMAPI berhasil disimpan.'
    );
    setSavingFreellmEndpoint(false);
    if (ok) {
      setFreellmEndpointSaved(true);
      setTimeout(() => setFreellmEndpointSaved(false), 3000);
    }
  };

  const handleToggleFreeLlmApi = async () => {
    setSavingProviderMode(true);
    await saveConfigPartial(
      { freeLlmApiEnabled: !config.freeLlmApiEnabled },
      `Mode ${!config.freeLlmApiEnabled ? 'FreeLLMAPI ON' : 'FreeLLMAPI OFF'} berhasil disimpan.`
    );
    setSavingProviderMode(false);
  };

  // Save worker models
  const handleSaveSubAgentModels = async () => {
    setSavingSubAgentModels(true);
    setSubAgentModelsSaved(false);

    const updatedTopModels: Record<string, any> = { ...config.topModels };
    Object.entries(subAgentModels).forEach(([cat, model]) => {
      if (updatedTopModels[cat]) {
        updatedTopModels[cat] = {
          ...updatedTopModels[cat],
          freellmapi: model.trim()
        };
      }
    });

    const ok = await saveConfigPartial(
      { topModels: updatedTopModels },
      'Model worker per kategori berhasil disimpan.'
    );
    setSavingSubAgentModels(false);
    if (ok) {
      setSubAgentModelsSaved(true);
      setTimeout(() => setSubAgentModelsSaved(false), 3000);
    }
  };

  // Save API Key
  const handleSaveApiKey = async (provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia') => {
    const key = keyInputs[provider].trim();
    if (!key) return;

    setSavingKey(provider);
    try {
      const res = await fetch('/api/ai/providers/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: key })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Gagal menyimpan key untuk ${provider}.`);
      }

      // Clear input immediately for security
      setKeyInputs(prev => ({ ...prev, [provider]: '' }));
      setHasKeys(prev => ({ ...prev, [provider]: true }));
      const keyCount = Number(data.keyCount) || 1;
      setKeyCounts(prev => ({ ...prev, [provider]: keyCount }));
      setDeadKeySelection(prev => ({
        ...prev,
        [provider]: Math.min(prev[provider], keyCount - 1)
      }));
      setSaveKeySuccess(prev => ({ ...prev, [provider]: true }));
      setTimeout(() => setSaveKeySuccess(prev => ({ ...prev, [provider]: false })), 3000);

      const labelMap = {
        unlid: 'Key Unlid.ai',
        gemini: 'Key Google Gemini',
        freellmapi: 'Unified API Key FreeLLMAPI',
        nvidia: 'Key NVIDIA Build'
      };
      setFeedback({
        type: 'success',
        message: `${labelMap[provider]} berhasil disimpan dan dienkripsi secara aman.`
      });
      setTimeout(() => setFeedback(null), 5000);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || `Gagal menyimpan key ${provider}.`
      });
    } finally {
      setSavingKey(null);
    }
  };

  // Execute Delete Key (after modal confirmation)
  const confirmDeleteKey = async () => {
    if (!deleteModal) return;
    const provider = deleteModal.provider;
    setDeletingKey(true);
    try {
      const res = await fetch('/api/ai/providers/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, clear: true })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Gagal menghapus key ${provider}.`);
      }
      setHasKeys(prev => ({ ...prev, [provider]: false }));
      setKeyCounts(prev => ({ ...prev, [provider]: 0 }));
      // Clear previous test results for that provider
      setTestResults(prev => ({
        ...prev,
        [provider]: {
          provider,
          status: 'missing_key',
          message: 'API key telah dihapus.',
          guidance: 'Silakan masukkan key baru untuk menggunakan provider ini.',
          testedAt: new Date().toISOString()
        }
      }));
      setFeedback({
        type: 'info',
        message: `Key ${deleteModal.providerName} telah dihapus dari ZERO.`
      });
      setTimeout(() => setFeedback(null), 4000);
      setDeleteModal(null);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || `Gagal menghapus key ${provider}.`
      });
    } finally {
      setDeletingKey(false);
    }
  };

  const confirmRemoveDeadKey = async () => {
    if (!deadKeyModal) return;
    const { provider, index } = deadKeyModal;
    setRemovingDeadKey(true);
    try {
      const res = await fetch('/api/ai/providers/key/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, index })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Gagal menghapus slot key ${index + 1} ${provider}.`);
      }

      const keyCount = Number(data.keyCount) || 0;
      setKeyCounts(prev => ({ ...prev, [provider]: keyCount }));
      setHasKeys(prev => ({ ...prev, [provider]: keyCount > 0 }));
      setDeadKeySelection(prev => ({
        ...prev,
        [provider]: Math.max(0, Math.min(
          prev[provider] > index ? prev[provider] - 1 : prev[provider],
          keyCount - 1
        ))
      }));
      setFeedback({
        type: 'success',
        message: `Slot key #${index + 1} ${deadKeyModal.providerName} dihapus permanen dari konfigurasi ZERO.`
      });
      setTimeout(() => setFeedback(null), 5000);
      setDeadKeyModal(null);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Gagal menghapus API key.'
      });
    } finally {
      setRemovingDeadKey(false);
    }
  };

  // Test single provider connection
  const handleTestProvider = async (provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia') => {
    setTestingProvider(provider);
    try {
      const res = await fetch(`/api/ai/providers/test/${provider}`);
      const data: ProviderTestResult = await res.json();
      setTestResults(prev => ({ ...prev, [provider]: data }));
    } catch (err: any) {
      setTestResults(prev => ({
        ...prev,
        [provider]: {
          provider,
          status: 'error',
          message: err.message || 'Gagal menghubungi server ZERO untuk pengujian.',
          guidance: 'Pastikan koneksi jaringan aktif dan server ZERO sedang berjalan.',
          testedAt: new Date().toISOString()
        }
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  // Test all connections
  const handleTestAll = async () => {
    setTestingAll(true);
    try {
      const res = await fetch('/api/ai/providers/test');
      const data = await res.json();
      setTestResults({
        unlid: data.unlid,
        gemini: data.gemini,
        freellmapi: data.freellmapi,
        nvidia: data.nvidia
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: 'Gagal menjalankan pengujian semua koneksi.'
      });
    } finally {
      setTestingAll(false);
    }
  };

  // Detect local FreeLLMAPI
  const handleDetectFreeLlm = async () => {
    setDetecting(true);
    setDetectResult(null);
    try {
      const res = await fetch('/api/ai/providers/detect');
      const data = await res.json();
      setDetectResult({
        detectedUrl: data.detectedUrl,
        source: data.source,
        message: data.detectedUrl
          ? `Server FreeLLMAPI terdeteksi di ${data.detectedUrl}. Endpoint otomatis diperbarui.`
          : 'Tidak ada server FreeLLMAPI aktif di port :31415 atau :3001. Pastikan aplikasi FreeLLMAPI sudah dibuka.'
      });
      if (data.detectedUrl) {
        setFreellmEndpointInput(data.detectedUrl);
        setConfig(prev => ({ ...prev, freellmApiUrl: data.detectedUrl }));
      }
    } catch (err: any) {
      setDetectResult({
        message: 'Gagal melakukan deteksi endpoint: ' + (err.message || 'Server error.')
      });
    } finally {
      setDetecting(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl(null), 2500);
  };

  // Helper for rendering status badges
  const renderStatusBadge = (res?: ProviderTestResult, hasKey?: boolean) => {
    if (!hasKey) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 shadow-[0_0_10px_rgba(251,191,36,0.15)]">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
          Belum diatur
        </span>
      );
    }
    if (!res) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700">
          <Clock className="w-3.5 h-3.5 text-zinc-400" />
          Tersimpan · Belum dites
        </span>
      );
    }
    switch (res.status) {
      case 'online':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.2)]">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Terkoneksi (Sukses)
          </span>
        );
      case 'auth_failed':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <XCircle className="w-3.5 h-3.5 text-rose-400" />
            Autentikasi Gagal (401)
          </span>
        );
      case 'rate_limited':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            Batas Kuota (429)
          </span>
        );
      case 'offline':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <Server className="w-3.5 h-3.5 text-rose-400" />
            Endpoint Offline
          </span>
        );
      case 'model_not_found':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            Model Tidak Tersedia (404)
          </span>
        );
      case 'timeout':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            Timeout (504)
          </span>
        );
      case 'missing_key':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            Key Belum Diatur
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <XCircle className="w-3.5 h-3.5 text-rose-400" />
            Error Koneksi
          </span>
        );
    }
  };

  const renderDeadKeyRemoval = (
    provider: 'unlid' | 'gemini' | 'freellmapi' | 'nvidia',
    providerName: string
  ) => {
    if (keyCounts[provider] === 0) return null;
    return (
      <div className="mt-3 p-3 rounded-lg bg-rose-950/30 border border-rose-500/25 space-y-2">
        <p className="text-[11px] text-zinc-300 leading-relaxed">
          Hapus permanen satu key yang sudah mati dari pool tersimpan. Slot ditampilkan tanpa membuka atau menampilkan nilai rahasia.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${provider}-dead-key-slot`} className="text-xs text-zinc-400">Slot key:</label>
          <select
            id={`${provider}-dead-key-slot`}
            value={deadKeySelection[provider]}
            onChange={(event) => setDeadKeySelection(prev => ({
              ...prev,
              [provider]: Number(event.target.value)
            }))}
            className="bg-zinc-900 border border-rose-500/30 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-rose-400"
          >
            {Array.from({ length: keyCounts[provider] }, (_value, index) => (
              <option key={index} value={index}>Key #{index + 1}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={removingDeadKey}
            onClick={() => setDeadKeyModal({
              provider,
              providerName,
              index: deadKeySelection[provider]
            })}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 transition-colors flex items-center gap-1.5 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Hapus key mati
          </button>
        </div>
      </div>
    );
  };

  if (loadingConfig) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-20 gap-3">
        <RefreshCw className="w-8 h-8 text-amber-400 animate-spin" />
        <p className="text-sm text-amber-300/80 font-mono">Memuat konfigurasi provider AI & router ZERO...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Toast / Feedback Banner */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`p-4 rounded-xl border flex items-start justify-between gap-3 text-sm transition-all shadow-xl ${
            feedback.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
              : feedback.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
              : 'bg-zinc-900 border-amber-500/40 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : feedback.type === 'error' ? (
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <Info className="w-5 h-5 text-amber-400 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs text-zinc-400 hover:text-white px-2 py-1 rounded cursor-pointer"
            aria-label="Tutup notifikasi"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-amber-500/25 pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5 drop-shadow-[0_0_10px_rgba(251,191,36,0.3)]">
            <Cpu className="w-6 h-6 text-amber-400" />
            AI & API Provider Router
          </h2>
          <p className="text-sm text-zinc-400 mt-1 max-w-2xl">
            Pusat konfigurasi provider AI ZERO. Kelola API key Unlid.ai, Google Gemini, dan FreeLLMAPI secara mandiri dengan enkripsi aman.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowGuide(!showGuide)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition-all cursor-pointer ${
              showGuide
                ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.2)]'
                : 'bg-zinc-900 border-amber-500/30 text-amber-300 hover:bg-zinc-800'
            }`}
          >
            <HelpCircle className="w-4 h-4 text-amber-400" />
            <span>{showGuide ? 'Tutup Panduan' : 'Panduan Memasang API'}</span>
          </button>

          <button
            type="button"
            disabled={testingAll}
            onClick={handleTestAll}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 text-zinc-950 hover:from-amber-300 hover:to-amber-400 transition-all shadow-[0_0_20px_rgba(251,191,36,0.35)] flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            title="Mengirim pengujian singkat ke setiap provider yang memiliki API key"
          >
            <RefreshCw className={`w-4 h-4 ${testingAll ? 'animate-spin' : ''}`} />
            <span>{testingAll ? 'Menguji Semua...' : 'Tes Semua Koneksi'}</span>
          </button>
        </div>
      </div>

      {/* SECTION G: Panduan Memasang API (Accordion Wizard) */}
      {showGuide && (
        <div className="p-5 rounded-2xl bg-gradient-to-br from-zinc-900 to-zinc-950 border border-amber-400/50 shadow-[0_0_25px_rgba(251,191,36,0.15)] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2 drop-shadow-[0_0_8px_rgba(251,191,36,0.4)]">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Langkah Cepat Memasang API Key di ZERO
            </h3>
            <span className="text-xs text-zinc-400">Penting: Jangan pernah membagikan API key Anda ke siapapun.</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {/* Step 1: Unlid */}
            <div className={`p-4 rounded-xl border space-y-2.5 ${hasKeys.unlid ? 'bg-zinc-900/90 border-emerald-500/40' : 'bg-zinc-900/50 border-amber-500/30'}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500/25 text-amber-400 flex items-center justify-center text-[11px] font-mono border border-amber-400/40">1</span>
                  Unlid.ai (Model Utama)
                </span>
                {hasKeys.unlid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <span className="text-[11px] text-amber-400 font-medium">Perlu diatur</span>
                )}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Buka akun Unlid.ai Anda, salin API key yang diberikan, tempelkan ke kolom kartu Unlid di bawah, lalu klik <strong>"Simpan key Unlid"</strong>.
              </p>
              <a
                href="https://unlid.ai/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 hover:underline pt-1"
              >
                <span>Dokumentasi Unlid.ai</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Step 2: Gemini */}
            <div className={`p-4 rounded-xl border space-y-2.5 ${hasKeys.gemini ? 'bg-zinc-900/90 border-emerald-500/40' : 'bg-zinc-900/50 border-amber-500/30'}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500/25 text-amber-400 flex items-center justify-center text-[11px] font-mono border border-amber-400/40">2</span>
                  Google Gemini (Tes & Fitur Khusus)
                </span>
                {hasKeys.gemini ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <span className="text-[11px] text-amber-400 font-medium">Perlu diatur</span>
                )}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Buka Google AI Studio, buat API key, lalu tempelkan ke kartu Gemini. Gemini hanya dipakai untuk pengujian koneksi dan fitur khusus yang memang memerlukannya, bukan fallback percakapan atau tugas.
              </p>
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200 hover:underline pt-1"
              >
                <span>Dapatkan Key di Google AI Studio</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Step 3: FreeLLMAPI */}
            <div className={`p-4 rounded-xl border space-y-2.5 ${hasKeys.freellmapi ? 'bg-zinc-900/90 border-emerald-500/40' : 'bg-zinc-900/50 border-amber-500/30'}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-amber-500/25 text-amber-400 flex items-center justify-center text-[11px] font-mono border border-amber-400/40">3</span>
                  FreeLLMAPI (Percakapan + Worker + Auditor)
                </span>
                {hasKeys.freellmapi ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <span className="text-[11px] text-amber-400 font-medium">Wajib</span>
                )}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Jalankan FreeLLMAPI. Di menu Keys, salin <strong>Unified API Key</strong> (biasanya diawali <code>freellmapi-</code>). Tempelkan ke kartu FreeLLMAPI.
              </p>
              <span className="block text-[11px] text-amber-400 font-semibold drop-shadow-[0_0_5px_rgba(251,191,36,0.3)]">
                Penting: Jangan tempel API key Google ke FreeLLMAPI ZERO!
              </span>
            </div>
          </div>
        </div>
      )}

      {/* SECTION A: Ringkasan Status */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 shadow-[0_0_20px_rgba(251,191,36,0.1)] space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">Ringkasan Status Router & Koneksi</h3>
          </div>
          <span className="text-xs text-zinc-400 font-mono">
            Total Job Diproses: <strong className="text-amber-300">{jobsCount}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* Item 1: Conversation and task flow */}
          <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-amber-500/20 space-y-1">
            <span className="text-xs text-zinc-400">Alur model ZERO:</span>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
              <strong className="text-sm text-amber-300 font-bold drop-shadow-[0_0_6px_rgba(251,191,36,0.4)]">
                FreeLLMAPI menangani percakapan
              </strong>
            </div>
            <p className="text-[11px] text-zinc-400 font-mono">
              Tugas: Unlid (1x) → worker + auditor FreeLLMAPI
            </p>
          </div>

          {/* Item 2: Unlid Status */}
          <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-amber-500/20 space-y-1">
            <span className="text-xs text-zinc-400">Status Unlid.ai:</span>
            <div className="pt-0.5">
              {renderStatusBadge(testResults.unlid, hasKeys.unlid)}
            </div>
            <p className="text-[11px] text-zinc-400 font-mono truncate">
              Model: {config.unlidModel || 'glm-5.3-flash-uncensored'}
            </p>
          </div>

          {/* Item 3: Gemini Status */}
          <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-amber-500/20 space-y-1">
            <span className="text-xs text-zinc-400">Status Google Gemini:</span>
            <div className="pt-0.5">
              {renderStatusBadge(testResults.gemini, hasKeys.gemini)}
            </div>
            <p className="text-[11px] text-zinc-400 font-mono">
              Peran: Tes koneksi dan fitur Gemini khusus
            </p>
          </div>

          {/* Item 4: FreeLLMAPI Status */}
          <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-amber-500/20 space-y-1">
            <span className="text-xs text-zinc-400">Status FreeLLMAPI:</span>
            <div className="pt-0.5">
              {renderStatusBadge(testResults.freellmapi, hasKeys.freellmapi)}
            </div>
            <p className="text-[11px] text-zinc-400 font-mono">
              Routing: {config.freeLlmApiEnabled ? 'aktif' : 'nonaktif'}
            </p>
          </div>
        </div>
      </div>

      {/* SECTION E: Provider routing mode */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-amber-300 flex items-center gap-2 drop-shadow-[0_0_6px_rgba(251,191,36,0.3)]">
              <Layers className="w-4 h-4 text-amber-400" />
              Mode Provider ZERO
            </h3>
            <p className="text-xs text-zinc-400">
              {config.freeLlmApiEnabled
                ? 'FreeLLMAPI menangani chat, brief, worker, dan auditor. Unlid tetap menjadi task leader satu kali per tugas.'
                : 'NVIDIA NIM menangani chat, brief, worker, dan auditor. Unlid tetap menjadi task leader satu kali per tugas; pastikan key NVIDIA sudah tersimpan.'}
              {' '}Tidak ada fallback lintas provider.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.freeLlmApiEnabled}
            disabled={savingProviderMode || loadingConfig}
            onClick={handleToggleFreeLlmApi}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors disabled:cursor-wait disabled:opacity-50 ${
              config.freeLlmApiEnabled
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            {savingProviderMode && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
            <span>FreeLLMAPI {config.freeLlmApiEnabled ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="p-4 rounded-xl border bg-zinc-950/70 border-amber-500/30">
            <strong className="text-sm text-amber-300">Percakapan — {config.freeLlmApiEnabled ? 'FreeLLMAPI' : 'NVIDIA NIM'}</strong>
            <p className="mt-1.5 text-xs text-zinc-300 leading-relaxed">Chat dan voice memakai provider aktif; percakapan biasa tidak menghubungi Unlid atau Gemini.</p>
          </div>
          <div className="p-4 rounded-xl border bg-zinc-950/70 border-amber-500/30">
            <strong className="text-sm text-amber-300">Task leader — Unlid</strong>
            <p className="mt-1.5 text-xs text-zinc-300 leading-relaxed">Hanya dipanggil satu kali per tugas untuk menyusun delegasi dan kriteria audit.</p>
          </div>
          <div className="p-4 rounded-xl border bg-zinc-950/70 border-amber-500/30">
            <strong className="text-sm text-amber-300">Eksekusi + audit — {config.freeLlmApiEnabled ? 'FreeLLMAPI' : 'NVIDIA NIM'}</strong>
            <p className="mt-1.5 text-xs text-zinc-300 leading-relaxed">Worker memakai tool/skill aktif; auditor provider aktif menilai hasil. Kegagalan dilaporkan tanpa fallback provider.</p>
          </div>
        </div>
      </div>

      {/* SECTION B: Kartu Unlid.ai */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white drop-shadow-[0_0_8px_rgba(251,191,36,0.3)]">
                Unlid.ai — Task Leader
              </h3>
              {renderStatusBadge(testResults.unlid, hasKeys.unlid)}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Provider OpenAI-compatible untuk model uncensored berkecepatan tinggi.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testingProvider === 'unlid' || !hasKeys.unlid}
              onClick={() => handleTestProvider('unlid')}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 transition-colors flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-[0_0_10px_rgba(251,191,36,0.1)]"
              title="Mengirim pesan singkat untuk memastikan koneksi Unlid.ai aktif"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingProvider === 'unlid' ? 'animate-spin' : ''}`} />
              <span>{testingProvider === 'unlid' ? 'Menguji...' : 'Tes Koneksi Unlid'}</span>
            </button>
          </div>
        </div>

        {/* Test Result Callout if available */}
        {testResults.unlid && (
          <div
            className={`p-3.5 rounded-xl text-xs space-y-1.5 border ${
              testResults.unlid.status === 'online'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                : 'bg-rose-950/80 border-rose-500/50 text-rose-200'
            }`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              {testResults.unlid.status === 'online' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span>Hasil Tes Unlid: {testResults.unlid.message}</span>
            </div>
            {testResults.unlid.guidance && (
              <p className="text-zinc-200 pl-5 leading-relaxed">{testResults.unlid.guidance}</p>
            )}
            {testResults.unlid.sample && (
              <div className="text-[11px] font-mono text-zinc-300 pl-5">
                Respon server: "{testResults.unlid.sample}"
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left: Endpoint & Model */}
          <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20">
            <span className="text-xs font-bold text-amber-300 block">Endpoint & Model Unlid</span>

            <div className="space-y-1.5">
              <label htmlFor="unlid-endpoint-input" className="text-xs text-zinc-400">Endpoint URL (default: https://api.unlid.ai/v1)</label>
              <input
                id="unlid-endpoint-input"
                type="text"
                value={unlidEndpointInput}
                onChange={(e) => setUnlidEndpointInput(e.target.value)}
                placeholder="https://api.unlid.ai/v1"
                className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="unlid-model-input" className="text-xs text-zinc-400">ID Model Unlid</label>
                <button
                  type="button"
                  onClick={() => setUnlidModelInput('glm-5.3-flash-uncensored')}
                  className="text-[11px] text-amber-400 hover:underline cursor-pointer"
                >
                  Reset ke GLM 5.3 Flash
                </button>
              </div>
              <input
                id="unlid-model-input"
                type="text"
                value={unlidModelInput}
                onChange={(e) => setUnlidModelInput(e.target.value)}
                placeholder="glm-5.3-flash-uncensored"
                className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
              />
            </div>

            <button
              type="button"
              disabled={savingUnlidMeta}
              onClick={handleSaveUnlidMeta}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/30 transition-colors flex items-center gap-2 cursor-pointer"
            >
              {savingUnlidMeta ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : unlidMetaSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Tersimpan!</span>
                </>
              ) : (
                <span>Simpan Endpoint & Model</span>
              )}
            </button>
          </div>

          {/* Right: API Key Management */}
          <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300">API Key Unlid.ai</span>
              <span className="text-xs text-zinc-400 font-mono">
                Status: {hasKeys.unlid ? <strong className="text-emerald-400">Tersimpan</strong> : <span className="text-amber-400">Belum diatur</span>}
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="unlid-key-input" className="text-xs text-zinc-400">
                {hasKeys.unlid ? 'Ganti API key baru (opsional):' : 'Masukkan API key Unlid:'}
              </label>
              <div className="space-y-1">
                <textarea
                  id="unlid-key-input"
                  rows={2}
                  autoComplete="new-password"
                  value={keyInputs.unlid}
                  onChange={(e) => setKeyInputs(prev => ({ ...prev, unlid: e.target.value }))}
                  placeholder={hasKeys.unlid ? 'Masukkan satu atau banyak API key (pisahkan baris baru / koma)...' : 'Tempel satu atau banyak API key Unlid (pisahkan baris baru / koma)'}
                  className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 resize-none"
                />
              </div>
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Key ini berasal dari akun Unlid Anda (dashboard unlid.ai). Key ini <strong>bukan</strong> dari Google AI Studio dan <strong>bukan</strong> Unified API Key FreeLLMAPI.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={savingKey === 'unlid' || !keyInputs.unlid.trim()}
                onClick={() => handleSaveApiKey('unlid')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 text-zinc-950 hover:from-amber-300 hover:to-amber-400 transition-all shadow-[0_0_15px_rgba(251,191,36,0.3)] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
              >
                {savingKey === 'unlid' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : saveKeySuccess.unlid ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-zinc-950" />
                    <span>Tersimpan</span>
                  </>
                ) : (
                  <>
                    <Key className="w-3.5 h-3.5" />
                    <span>Simpan Key Unlid</span>
                  </>
                )}
              </button>

              {hasKeys.unlid && (
                <button
                  type="button"
                  onClick={() => setDeleteModal({ isOpen: true, provider: 'unlid', providerName: 'Unlid.ai' })}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Key Unlid</span>
                </button>
              )}
            </div>
            {renderDeadKeyRemoval('unlid', 'Unlid.ai')}
          </div>
        </div>
      </div>

      {/* SECTION C: Kartu Google Gemini */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white drop-shadow-[0_0_8px_rgba(251,191,36,0.3)]">
                Google Gemini — Tes & Fitur Khusus
              </h3>
              {renderStatusBadge(testResults.gemini, hasKeys.gemini)}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Model mutakhir dari Google AI Studio untuk penalaran mendalam dan pencarian web.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testingProvider === 'gemini' || !hasKeys.gemini}
              onClick={() => handleTestProvider('gemini')}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 transition-colors flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-[0_0_10px_rgba(251,191,36,0.1)]"
              title="Mengirim pengujian singkat ke Google Gemini"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingProvider === 'gemini' ? 'animate-spin' : ''}`} />
              <span>{testingProvider === 'gemini' ? 'Menguji...' : 'Tes Koneksi Gemini'}</span>
            </button>
          </div>
        </div>

        {/* Test Result Callout if available */}
        {testResults.gemini && (
          <div
            className={`p-3.5 rounded-xl text-xs space-y-1.5 border ${
              testResults.gemini.status === 'online'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                : 'bg-rose-950/80 border-rose-500/50 text-rose-200'
            }`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              {testResults.gemini.status === 'online' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span>Hasil Tes Gemini: {testResults.gemini.message}</span>
            </div>
            {testResults.gemini.guidance && (
              <p className="text-zinc-200 pl-5 leading-relaxed">{testResults.gemini.guidance}</p>
            )}
            {testResults.gemini.sample && (
              <div className="text-[11px] font-mono text-zinc-300 pl-5">
                Respon server: "{testResults.gemini.sample}"
              </div>
            )}
          </div>
        )}

        <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300">API Key Google AI Studio</span>
            <span className="text-xs text-zinc-400 font-mono">
              Status: {hasKeys.gemini ? <strong className="text-emerald-400">Tersimpan</strong> : <span className="text-amber-400">Belum diatur</span>}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="gemini-key-input" className="text-xs text-zinc-400">
              {hasKeys.gemini ? 'Ganti API key Gemini baru (opsional):' : 'Masukkan API key Google AI Studio:'}
            </label>
          <div className="space-y-1">
            <textarea
              id="gemini-key-input"
              rows={2}
              autoComplete="new-password"
              value={keyInputs.gemini}
              onChange={(e) => setKeyInputs(prev => ({ ...prev, gemini: e.target.value }))}
              placeholder={hasKeys.gemini ? 'Masukkan satu atau banyak API key (pisahkan baris baru / koma)...' : 'AIzaSy... (tempel satu atau banyak API key Gemini)'}
              className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 resize-none"
            />
          </div>
          </div>

          <div className="p-3 rounded-lg bg-zinc-900/90 border border-amber-500/20 text-[11px] text-zinc-300 space-y-1">
            <p>
              <strong>Penjelasan konfigurasi:</strong> API key Google AI Studio digunakan untuk tes koneksi Gemini dan fitur khusus ZERO yang memang memerlukannya. Key ini tidak dipakai sebagai fallback percakapan atau tugas.
            </p>
            <p className="text-zinc-400">
              Jika Anda juga memasang key Google di aplikasi FreeLLMAPI, itu adalah pengaturan upstream terpisah untuk server FreeLLMAPI, bukan key untuk kartu ini.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingKey === 'gemini' || !keyInputs.gemini.trim()}
                onClick={() => handleSaveApiKey('gemini')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 text-zinc-950 hover:from-amber-300 hover:to-amber-400 transition-all shadow-[0_0_15px_rgba(251,191,36,0.3)] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
              >
                {savingKey === 'gemini' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : saveKeySuccess.gemini ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-zinc-950" />
                    <span>Tersimpan</span>
                  </>
                ) : (
                  <>
                    <Key className="w-3.5 h-3.5" />
                    <span>Simpan Key Gemini</span>
                  </>
                )}
              </button>

              {hasKeys.gemini && (
                <button
                  type="button"
                  onClick={() => setDeleteModal({ isOpen: true, provider: 'gemini', providerName: 'Google Gemini' })}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Key Gemini</span>
                </button>
              )}
            </div>

            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200 hover:underline"
            >
              <span>Dapatkan Key Resmi Google AI Studio</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          {renderDeadKeyRemoval('gemini', 'Google Gemini')}
        </div>
      </div>

      {/* SECTION D: Kartu NVIDIA Build */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-emerald-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white">NVIDIA Build — Nemotron 3.5 Lightning</h3>
              {renderStatusBadge(testResults.nvidia, hasKeys.nvidia)}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Hosted API NVIDIA; request uji mengirim satu pesan singkat dan memakai kuota trial.
            </p>
          </div>
          <button
            type="button"
            disabled={testingProvider === 'nvidia' || !hasKeys.nvidia}
            onClick={() => handleTestProvider('nvidia')}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 transition-colors flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testingProvider === 'nvidia' ? 'animate-spin' : ''}`} />
            <span>{testingProvider === 'nvidia' ? 'Menguji...' : 'Tes Koneksi NVIDIA'}</span>
          </button>
        </div>

        {testResults.nvidia && (
          <div className={`p-3.5 rounded-xl text-xs space-y-1.5 border ${
            testResults.nvidia.status === 'online'
              ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/80 border-rose-500/50 text-rose-200'
          }`}>
            <div className="font-semibold flex items-center gap-1.5">
              {testResults.nvidia.status === 'online'
                ? <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                : <AlertTriangle className="w-4 h-4 text-rose-400" />}
              <span>Hasil Tes NVIDIA: {testResults.nvidia.message}</span>
            </div>
            {testResults.nvidia.guidance && <p className="text-zinc-200 pl-5 leading-relaxed">{testResults.nvidia.guidance}</p>}
            {testResults.nvidia.sample && <div className="text-[11px] font-mono text-zinc-300 pl-5">Respon server: "{testResults.nvidia.sample}"</div>}
          </div>
        )}

        <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-emerald-500/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300">API Key NVIDIA Build</span>
            <span className="text-xs text-zinc-400 font-mono">
              Status: {hasKeys.nvidia ? <strong className="text-emerald-400">Tersimpan</strong> : <span className="text-amber-400">Belum diatur</span>}
            </span>
          </div>
          <div className="space-y-1">
            <textarea
              id="nvidia-key-input"
              rows={2}
              autoComplete="new-password"
              value={keyInputs.nvidia}
              onChange={(e) => setKeyInputs(prev => ({ ...prev, nvidia: e.target.value }))}
              placeholder={hasKeys.nvidia ? 'Masukkan satu atau banyak API key (pisahkan baris baru / koma)...' : 'Tempel satu atau banyak API key NVIDIA Build'}
              className="w-full bg-zinc-900 border border-emerald-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-emerald-200 focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 resize-none"
            />
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Key disimpan terenkripsi di ZERO. Model ini baru ditambahkan untuk tes koneksi; percakapan dan worker ZERO tetap memakai routing yang sudah dikonfigurasi.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingKey === 'nvidia' || !keyInputs.nvidia.trim()}
              onClick={() => handleSaveApiKey('nvidia')}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-400 to-green-500 text-zinc-950 hover:from-emerald-300 hover:to-green-400 transition-all disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
            >
              {savingKey === 'nvidia' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : saveKeySuccess.nvidia ? <Check className="w-3.5 h-3.5" /> : <Key className="w-3.5 h-3.5" />}
              <span>{savingKey === 'nvidia' ? 'Menyimpan...' : saveKeySuccess.nvidia ? 'Tersimpan' : 'Simpan Key NVIDIA'}</span>
            </button>
            {hasKeys.nvidia && (
              <button
                type="button"
                onClick={() => setDeleteModal({ isOpen: true, provider: 'nvidia', providerName: 'NVIDIA Build' })}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Key NVIDIA</span>
              </button>
            )}
            <a
              href="https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-emerald-300 hover:underline"
            >
              Buka halaman model NVIDIA <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          {renderDeadKeyRemoval('nvidia', 'NVIDIA Build')}
        </div>
      </div>

      {/* SECTION E: Kartu FreeLLMAPI */}
      <div className="p-5 rounded-2xl bg-zinc-900/80 border border-amber-500/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-white drop-shadow-[0_0_8px_rgba(251,191,36,0.3)]">FreeLLMAPI — Percakapan, Worker & Auditor</h3>
              {renderStatusBadge(testResults.freellmapi, hasKeys.freellmapi)}
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              {config.freeLlmApiEnabled
                ? 'Menangani percakapan langsung, mengompilasi task, menjalankan worker, dan mengaudit hasil.'
                : 'Tersimpan sebagai provider cadangan manual; mode aktif saat ini menggunakan NVIDIA NIM.'}
              {' '}Tidak ada fallback lintas provider.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={detecting}
              onClick={handleDetectFreeLlm}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 transition-colors flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-[0_0_10px_rgba(251,191,36,0.1)]"
              title="Mencari server FreeLLMAPI yang sedang berjalan di komputer lokal"
            >
              <Server className={`w-3.5 h-3.5 ${detecting ? 'animate-spin' : ''}`} />
              <span>{detecting ? 'Mendeteksi...' : 'Deteksi FreeLLMAPI Lokal'}</span>
            </button>

            <button
              type="button"
              disabled={testingProvider === 'freellmapi' || !hasKeys.freellmapi}
              onClick={() => handleTestProvider('freellmapi')}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 transition-colors flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-[0_0_10px_rgba(251,191,36,0.1)]"
              title="Menguji respon autentikasi Unified API Key ke server FreeLLMAPI"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingProvider === 'freellmapi' ? 'animate-spin' : ''}`} />
              <span>{testingProvider === 'freellmapi' ? 'Menguji...' : 'Tes Koneksi FreeLLMAPI'}</span>
            </button>
          </div>
        </div>

        {/* Petunjuk Langkah demi Langkah (1-5) */}
        <div className="p-4 rounded-xl bg-zinc-950/90 border border-amber-500/30 space-y-2.5">
          <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5 drop-shadow-[0_0_6px_rgba(251,191,36,0.3)]">
            <Info className="w-4 h-4 text-amber-400" />
            Langkah Menghubungkan FreeLLMAPI ke ZERO:
          </span>
          <ol className="text-xs text-zinc-300 space-y-1.5 list-decimal list-inside leading-relaxed">
            <li>Tambahkan key provider upstream (misal: Google Gemini, Groq, OpenRouter) di aplikasi FreeLLMAPI pada halaman <strong>Keys</strong>.</li>
            <li>Salin <strong>Unified API Key</strong> dari aplikasi FreeLLMAPI melalui tombol <strong>Copy Key</strong> (biasanya diawali <code>freellmapi-</code>).</li>
            <li>Tempelkan token tersebut ke kolom <strong>Unified API Key FreeLLMAPI</strong> di bawah.</li>
            <li>Klik tombol <strong>"Simpan Unified API Key"</strong>.</li>
            <li>Klik tombol <strong>"Tes Koneksi FreeLLMAPI"</strong> untuk memastikan integrasi berhasil.</li>
          </ol>
        </div>

        {/* Peringatan Kritis: Jangan tempel API Key Google/Groq */}
        <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2.5 shadow-[0_0_15px_rgba(251,191,36,0.15)]">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 animate-pulse" />
          <div className="leading-relaxed">
            <strong className="text-amber-300">Peringatan Penting:</strong> Jangan tempel API key Google atau Groq pada kolom FreeLLMAPI di ZERO. Kolom ini hanya menerima <strong>Unified API Key FreeLLMAPI</strong> (token yang diterbitkan oleh router FreeLLMAPI lokal, biasanya berawalan <code>freellmapi-</code>).
          </div>
        </div>

        {/* Detection feedback message */}
        {detectResult && (
          <div className="p-3.5 rounded-xl bg-zinc-950/90 border border-amber-500/30 text-xs space-y-1">
            <div className="font-semibold text-amber-200 flex items-center gap-1.5">
              <Server className="w-4 h-4 text-amber-400" />
              <span>Hasil Deteksi Endpoint Lokal:</span>
            </div>
            <p className="text-zinc-300 pl-5">{detectResult.message}</p>
          </div>
        )}

        {/* Test Result Callout if available */}
        {testResults.freellmapi && (
          <div
            className={`p-3.5 rounded-xl text-xs space-y-1.5 border ${
              testResults.freellmapi.status === 'online'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                : 'bg-rose-950/80 border-rose-500/50 text-rose-200'
            }`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              {testResults.freellmapi.status === 'online' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span>Hasil Tes FreeLLMAPI: {testResults.freellmapi.message}</span>
            </div>
            {testResults.freellmapi.guidance && (
              <p className="text-zinc-200 pl-5 leading-relaxed">{testResults.freellmapi.guidance}</p>
            )}
            {testResults.freellmapi.sample && (
              <div className="text-[11px] font-mono text-zinc-300 pl-5">
                Respon server: "{testResults.freellmapi.sample}"
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left: Endpoint & Quick Switch */}
          <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20">
            <span className="text-xs font-bold text-amber-300 block">Endpoint Server FreeLLMAPI</span>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="freellm-endpoint-input" className="text-xs text-zinc-400">Endpoint URL (default :31415/v1)</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFreellmEndpointInput('http://127.0.0.1:31415/v1')}
                    className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/30 font-mono cursor-pointer"
                  >
                    Windows App :31415
                  </button>
                  <button
                    type="button"
                    onClick={() => setFreellmEndpointInput('http://localhost:3001/v1')}
                    className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/30 font-mono cursor-pointer"
                  >
                    Server :3001
                  </button>
                </div>
              </div>
              <input
                id="freellm-endpoint-input"
                type="text"
                value={freellmEndpointInput}
                onChange={(e) => setFreellmEndpointInput(e.target.value)}
                placeholder="http://127.0.0.1:31415/v1"
                className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={savingFreellmEndpoint}
                onClick={handleSaveFreellmEndpoint}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/30 transition-colors flex items-center gap-2 cursor-pointer"
              >
                {savingFreellmEndpoint ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : freellmEndpointSaved ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Tersimpan!</span>
                  </>
                ) : (
                  <span>Simpan Endpoint</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => copyToClipboard('http://127.0.0.1:31415')}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-amber-300 border border-amber-500/30 flex items-center gap-1.5 cursor-pointer"
                title="Salin URL dashboard FreeLLMAPI"
              >
                {copiedUrl === 'http://127.0.0.1:31415' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin URL Dashboard (:31415)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right: Unified API Key */}
          <div className="space-y-3 p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300">Unified API Key FreeLLMAPI</span>
              <span className="text-xs text-zinc-400 font-mono">
                Status: {hasKeys.freellmapi ? <strong className="text-emerald-400">Tersimpan</strong> : <span className="text-amber-400">Belum diatur</span>}
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="freellm-key-input" className="text-xs text-zinc-400">
                {hasKeys.freellmapi ? 'Ganti Unified API Key baru (opsional):' : 'Tempel Unified API Key FreeLLMAPI:'}
              </label>
              <div className="space-y-1">
                <textarea
                  id="freellm-key-input"
                  rows={2}
                  autoComplete="new-password"
                  value={keyInputs.freellmapi}
                  onChange={(e) => setKeyInputs(prev => ({ ...prev, freellmapi: e.target.value }))}
                  placeholder={hasKeys.freellmapi ? 'Masukkan satu atau banyak API key (pisahkan baris baru / koma)...' : 'freellmapi-... (tempel satu atau banyak Unified Key)'}
                  className="w-full bg-zinc-900 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 resize-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={savingKey === 'freellmapi' || !keyInputs.freellmapi.trim()}
                onClick={() => handleSaveApiKey('freellmapi')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 text-zinc-950 hover:from-amber-300 hover:to-amber-400 transition-all shadow-[0_0_15px_rgba(251,191,36,0.3)] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
              >
                {savingKey === 'freellmapi' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : saveKeySuccess.freellmapi ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-zinc-950" />
                    <span>Tersimpan</span>
                  </>
                ) : (
                  <>
                    <Key className="w-3.5 h-3.5" />
                    <span>Simpan Unified API Key</span>
                  </>
                )}
              </button>

              {hasKeys.freellmapi && (
                <button
                  type="button"
                  onClick={() => setDeleteModal({ isOpen: true, provider: 'freellmapi', providerName: 'FreeLLMAPI' })}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Key FreeLLMAPI</span>
                </button>
              )}
            </div>
            {renderDeadKeyRemoval('freellmapi', 'FreeLLMAPI')}
          </div>
        </div>

        {/* Worker model per category */}
        <div className="p-4 rounded-xl bg-zinc-950/80 border border-amber-500/20 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-amber-300 block">Model Worker per Kategori Tugas</span>
              <p className="text-[11px] text-zinc-400">
                Tentukan model FreeLLMAPI yang dipakai worker untuk masing-masing kategori tugas.
              </p>
            </div>

            <button
              type="button"
              disabled={savingSubAgentModels}
              onClick={handleSaveSubAgentModels}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/30 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {savingSubAgentModels ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : subAgentModelsSaved ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Model Tersimpan!</span>
                </>
              ) : (
                  <span>Simpan Model Worker</span>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {Object.entries(topModelCatalog).map(([category, spec]: [string, any]) => (
              <div key={category} className="p-3 rounded-lg bg-zinc-900/90 border border-amber-500/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-amber-300 uppercase font-mono">{spec.label || category}</span>
                  <span className="text-[10px] text-zinc-400 font-mono">Agent: {spec.agent}</span>
                </div>
                <label className="block text-[11px] text-zinc-400">
                  Model FreeLLMAPI:
                  <input
                    type="text"
                    value={subAgentModels[category] !== undefined ? subAgentModels[category] : (spec.freellmapi || '')}
                    onChange={(e) => setSubAgentModels(prev => ({ ...prev, [category]: e.target.value }))}
                    placeholder={spec.freellmapi || 'model-name'}
                    className="mt-1 w-full bg-zinc-950 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-200 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400"
                  />
                </label>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Key Deletion */}
      {deleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/80 backdrop-blur-sm"
        >
          <div className="w-full max-w-md p-6 rounded-2xl bg-zinc-900 border border-amber-500/40 shadow-2xl space-y-4 shadow-[0_0_30px_rgba(251,191,36,0.15)]">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h4 className="text-base font-bold text-white">Hapus Key {deleteModal.providerName}?</h4>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">
              Apakah Anda yakin ingin menghapus API key untuk <strong>{deleteModal.providerName}</strong> dari ZERO? Tindakan ini akan menghentikan akses ke provider tersebut sampai Anda memasukkan key baru.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deletingKey}
                onClick={() => setDeleteModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingKey}
                onClick={confirmDeleteKey}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-[0_0_15px_rgba(244,63,94,0.3)]"
              >
                {deletingKey ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Hapus Key</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {deadKeyModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dead-key-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/80 backdrop-blur-sm"
        >
          <div className="w-full max-w-md p-6 rounded-2xl bg-zinc-900 border border-rose-500/40 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h4 id="dead-key-modal-title" className="text-base font-bold text-white">
                Hapus Key #{deadKeyModal.index + 1} {deadKeyModal.providerName}?
              </h4>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Key ini akan dihapus permanen dari konfigurasi terenkripsi ZERO. Key lain dalam pool tetap tersimpan. Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={removingDeadKey}
                onClick={() => setDeadKeyModal(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition-colors disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={removingDeadKey}
                onClick={confirmRemoveDeadKey}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                {removingDeadKey ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Ya, Hapus Key Ini</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
