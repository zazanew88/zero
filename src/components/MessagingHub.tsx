import React, { useState, useEffect, useMemo } from 'react';
import {
  MessageSquare, Send, RefreshCw, CheckCircle2,
  AlertTriangle, Copy, Check, Search, Trash2, Power,
  Webhook, Bot, Phone, Globe, Plus, X,
  Link2, Terminal, KeyRound, ChevronDown, ChevronUp, ShieldCheck
} from 'lucide-react';

type ChannelKind = 'telegram' | 'whatsapp';
type RecordChannel = ChannelKind | 'hermes';
type ConfigTab = ChannelKind | 'hermes';
type AgentOption = 'auto' | 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

interface ChannelMessage {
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

interface HermesBridgeStatusPayload {
  config: {
    enabled: boolean;
    hermesApiUrl: string;
    hasHermesApiKey: boolean;
    maskedHermesApiKey: string;
    maskedBridgeSecret: string;
    autoStartZeroOnGatewayBoot: boolean;
    mirrorGatewayTurns: boolean;
    commandPrefix: string;
    defaultAgent: AgentOption;
    lastHeartbeatAt: string | null;
    lastEventSummary: string | null;
    lastError: string | null;
  };
  localInstall: {
    hermesHomeExists: boolean;
    hermesHomePath: string;
    hasEnvFile: boolean;
    hasConfigYaml: boolean;
    hasWhatsAppSession: boolean;
    envFlags: {
      apiServerEnabled: boolean;
      webhookEnabled: boolean;
      telegramConfigured: boolean;
      whatsappConfigured: boolean;
    };
    hookInstalled: boolean;
    pluginInstalled: boolean;
    watcherState?: {
      active: boolean;
      source: string;
      updatedAt: string;
      lastEvent: string;
      activeLogFile?: string | null;
      whatsappStatus?: string | null;
      telegramStatus?: string | null;
      gatewayStatus?: string | null;
      lastError?: string | null;
    };
  };
  daemonOnline: boolean;
  daemonStatusText: string;
}

interface HermesBundlePayload {
  targetHookPath: string;
  targetPluginPath: string;
  files: {
    hookYaml: string;
    handlerPy: string;
    bridgeConfigJson: string;
    pluginYaml: string;
    pluginInitPy: string;
  };
}

interface TelegramSessionView {
  id: string;
  label: string;
  configured: boolean;
  maskedToken: string;
  hasWebhookSecret: boolean;
  botUsername: string;
  botName: string;
  allowedChatIds: string;
  autoReply: boolean;
  defaultAgent: AgentOption;
  pollingActive: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  webhookPath: string;
  createdAt: string;
}

interface WhatsAppSessionView {
  id: string;
  label: string;
  configured: boolean;
  hasAccessToken: boolean;
  maskedAccessToken: string;
  hasVerifyToken: boolean;
  maskedVerifyToken: string;
  hasAppSecret: boolean;
  phoneNumberId: string;
  displayPhone: string;
  verifiedName: string;
  allowedNumbers: string;
  autoReply: boolean;
  defaultAgent: AgentOption;
  lastSyncAt: string | null;
  lastError: string | null;
  webhookPath: string;
  createdAt: string;
}

interface ChannelsStatusPayload {
  sessions: {
    telegram: TelegramSessionView[];
    whatsapp: WhatsAppSessionView[];
  };
  telegram: TelegramSessionView;
  whatsapp: WhatsAppSessionView;
  messages: ChannelMessage[];
  queue?: {
    pending: number;
    failed: number;
  };
}

interface MessagingHubProps {
  onJobsUpdated?: () => void;
}

const HUB_STORAGE_KEYS = {
  ACTIVE_TAB: 'zero_hub_active_tab',
  SELECTED_TG: 'zero_hub_selected_tg_session',
  SELECTED_WA: 'zero_hub_selected_wa_session',
  CHANNEL_FILTER: 'zero_hub_channel_filter',
  SESSION_FILTER: 'zero_hub_session_filter',
  COMPOSE_CHANNEL: 'zero_hub_compose_channel',
  COMPOSE_SESSION_ID: 'zero_hub_compose_session_id',
} as const;

function safeStorageGet<T extends string>(key: string, fallback: T, validator?: (v: string) => boolean): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const val = localStorage.getItem(key);
    if (val && (!validator || validator(val))) {
      return val as T;
    }
  } catch {}
  return fallback;
}

function safeStorageSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export const MessagingHub: React.FC<MessagingHubProps> = ({ onJobsUpdated }) => {
  const [statusData, setStatusData] = useState<ChannelsStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [channelFilter, setChannelFilter] = useState<'all' | RecordChannel>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.CHANNEL_FILTER, 'all', (v) =>
      ['all', 'telegram', 'whatsapp', 'hermes'].includes(v)
    )
  );
  const [sessionFilter, setSessionFilter] = useState<string>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.SESSION_FILTER, 'all')
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [activeConfigTab, setActiveConfigTab] = useState<ConfigTab>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.ACTIVE_TAB, 'telegram', (v) =>
      ['telegram', 'whatsapp', 'hermes'].includes(v)
    )
  );

  // Selected session IDs for config inspector (persisted safely in localStorage)
  const [selectedTgSessionId, setSelectedTgSessionId] = useState<string>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.SELECTED_TG, 'tg-default')
  );
  const [selectedWaSessionId, setSelectedWaSessionId] = useState<string>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.SELECTED_WA, 'wa-default')
  );

  // New Session Inline Form State
  const [showNewSessionForm, setShowNewSessionForm] = useState(false);
  const [newSessionLabel, setNewSessionLabel] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);

  // Composer State (persisted safely in localStorage)
  const [composeChannel, setComposeChannel] = useState<ChannelKind>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.COMPOSE_CHANNEL, 'telegram', (v) =>
      ['telegram', 'whatsapp'].includes(v)
    )
  );
  const [composeSessionId, setComposeSessionId] = useState<string>(() =>
    safeStorageGet(HUB_STORAGE_KEYS.COMPOSE_SESSION_ID, '')
  );
  const [composeTarget, setComposeTarget] = useState('');
  const [composeText, setComposeText] = useState('');
  const [composeWithAi, setComposeWithAi] = useState(true);
  const [sending, setSending] = useState(false);

  // Telegram Form State
  const [tgLabelInput, setTgLabelInput] = useState('');
  const [tgTokenInput, setTgTokenInput] = useState('');
  const [tgWebhookSecret, setTgWebhookSecret] = useState('');
  const [tgAllowedIds, setTgAllowedIds] = useState('');
  const [tgAutoReply, setTgAutoReply] = useState(true);
  const [tgDefaultAgent, setTgDefaultAgent] = useState<AgentOption>('auto');
  const [tgSaving, setTgSaving] = useState(false);
  const [tgVerifying, setTgVerifying] = useState(false);
  const [tgPollingLoading, setTgPollingLoading] = useState(false);

  // WhatsApp Form State
  const [waLabelInput, setWaLabelInput] = useState('');
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [waVerifyToken, setWaVerifyToken] = useState('');
  const [waAppSecret, setWaAppSecret] = useState('');
  const [waAllowedNumbers, setWaAllowedNumbers] = useState('');
  const [waAutoReply, setWaAutoReply] = useState(true);
  const [waDefaultAgent, setWaDefaultAgent] = useState<AgentOption>('auto');
  const [waSaving, setWaSaving] = useState(false);
  const [waVerifying, setWaVerifying] = useState(false);

  // Hermes 24/7 Piggyback Bridge State
  const [hermesStatus, setHermesStatus] = useState<HermesBridgeStatusPayload | null>(null);
  const [hbEnabled, setHbEnabled] = useState(true);
  const [hbApiUrl, setHbApiUrl] = useState('http://127.0.0.1:8642');
  const [hbApiKeyInput, setHbApiKeyInput] = useState('');
  const [hbAutoStart, setHbAutoStart] = useState(true);
  const [hbMirrorTurns, setHbMirrorTurns] = useState(true);
  const [hbCommandPrefix, setHbCommandPrefix] = useState('!zero');
  const [hbDefaultAgent, setHbDefaultAgent] = useState<AgentOption>('auto');
  const [hbSaving, setHbSaving] = useState(false);
  const [hbInstalling, setHbInstalling] = useState(false);
  const [hbRotating, setHbRotating] = useState(false);
  const [rotatedSecretOnce, setRotatedSecretOnce] = useState<string | null>(null);
  const [showBundleDrawer, setShowBundleDrawer] = useState(false);
  const [hbBundle, setHbBundle] = useState<HermesBundlePayload | null>(null);
  const [activeBundleFile, setActiveBundleFile] = useState<
    'hookYaml' | 'handlerPy' | 'bridgeConfigJson' | 'pluginYaml' | 'pluginInitPy'
  >('handlerPy');
  const [hbRelayPrompt, setHbRelayPrompt] = useState('');
  const [hbRelaying, setHbRelaying] = useState(false);
  const [hbRelayReply, setHbRelayReply] = useState<{ ok: boolean; text: string } | null>(null);

  // Feedback & Clipboard State
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [retryingFailedEvents, setRetryingFailedEvents] = useState(false);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.example';

  const tgSessions = statusData?.sessions?.telegram || [];
  const waSessions = statusData?.sessions?.whatsapp || [];

  const activeTgSession = useMemo(
    () => tgSessions.find((s) => s.id === selectedTgSessionId) || tgSessions[0] || null,
    [tgSessions, selectedTgSessionId]
  );

  const activeWaSession = useMemo(
    () => waSessions.find((s) => s.id === selectedWaSessionId) || waSessions[0] || null,
    [waSessions, selectedWaSessionId]
  );

  const syncTelegramForm = (session: TelegramSessionView | null) => {
    if (!session) return;
    setTgLabelInput(session.label || '');
    setTgAllowedIds(session.allowedChatIds || '');
    setTgAutoReply(session.autoReply);
    setTgDefaultAgent(session.defaultAgent);
    setTgTokenInput('');
    setTgWebhookSecret('');
  };

  const syncWhatsAppForm = (session: WhatsAppSessionView | null) => {
    if (!session) return;
    setWaLabelInput(session.label || '');
    setWaPhoneId(session.phoneNumberId || '');
    setWaAllowedNumbers(session.allowedNumbers || '');
    setWaAutoReply(session.autoReply);
    setWaDefaultAgent(session.defaultAgent);
    setWaAccessToken('');
    setWaVerifyToken('');
    setWaAppSecret('');
  };

  const applyStatusPayload = (data: ChannelsStatusPayload, syncForms = false) => {
    setStatusData(data);
    const tList = data.sessions?.telegram || [];
    const wList = data.sessions?.whatsapp || [];

    // Fallback if stored/current selected session was deleted or does not exist
    let nextTg = tList.find((s) => s.id === selectedTgSessionId) || null;
    if (!nextTg && tList.length > 0) {
      nextTg = tList[0];
      setSelectedTgSessionId(nextTg.id);
      safeStorageSet(HUB_STORAGE_KEYS.SELECTED_TG, nextTg.id);
    } else if (nextTg && nextTg.id !== selectedTgSessionId) {
      setSelectedTgSessionId(nextTg.id);
      safeStorageSet(HUB_STORAGE_KEYS.SELECTED_TG, nextTg.id);
    }

    let nextWa = wList.find((s) => s.id === selectedWaSessionId) || null;
    if (!nextWa && wList.length > 0) {
      nextWa = wList[0];
      setSelectedWaSessionId(nextWa.id);
      safeStorageSet(HUB_STORAGE_KEYS.SELECTED_WA, nextWa.id);
    } else if (nextWa && nextWa.id !== selectedWaSessionId) {
      setSelectedWaSessionId(nextWa.id);
      safeStorageSet(HUB_STORAGE_KEYS.SELECTED_WA, nextWa.id);
    }

    // Fallback if session filter points to a removed session
    if (sessionFilter !== 'all') {
      const validSessionIds = new Set([
        ...tList.map((s) => s.id),
        ...wList.map((s) => s.id),
        'hermes-bridge'
      ]);
      if (!validSessionIds.has(sessionFilter)) {
        setSessionFilter('all');
        safeStorageSet(HUB_STORAGE_KEYS.SESSION_FILTER, 'all');
      }
    }

    if (syncForms) {
      syncTelegramForm(nextTg);
      syncWhatsAppForm(nextWa);
    }
  };

  const switchConfigTab = (tab: ConfigTab) => {
    setActiveConfigTab(tab);
    safeStorageSet(HUB_STORAGE_KEYS.ACTIVE_TAB, tab);
    setShowNewSessionForm(false);
  };

  const switchChannelFilter = (filter: 'all' | RecordChannel) => {
    setChannelFilter(filter);
    safeStorageSet(HUB_STORAGE_KEYS.CHANNEL_FILTER, filter);
    setSessionFilter('all');
    safeStorageSet(HUB_STORAGE_KEYS.SESSION_FILTER, 'all');
    setSelectedThreadKey(null);
  };

  const switchSessionFilter = (filter: string) => {
    setSessionFilter(filter);
    safeStorageSet(HUB_STORAGE_KEYS.SESSION_FILTER, filter);
    setSelectedThreadKey(null);
  };

  const switchComposeChannel = (ch: ChannelKind) => {
    setComposeChannel(ch);
    safeStorageSet(HUB_STORAGE_KEYS.COMPOSE_CHANNEL, ch);
  };

  const switchComposeSession = (sid: string) => {
    setComposeSessionId(sid);
    safeStorageSet(HUB_STORAGE_KEYS.COMPOSE_SESSION_ID, sid);
  };

  const syncHermesForm = (data: HermesBridgeStatusPayload) => {
    setHbEnabled(data.config.enabled);
    setHbApiUrl(data.config.hermesApiUrl || 'http://127.0.0.1:8642');
    setHbAutoStart(data.config.autoStartZeroOnGatewayBoot);
    setHbMirrorTurns(data.config.mirrorGatewayTurns);
    setHbCommandPrefix(data.config.commandPrefix || '!zero');
    setHbDefaultAgent(data.config.defaultAgent || 'auto');
    setHbApiKeyInput('');
  };

  const fetchHermesStatus = async (syncForm = false) => {
    try {
      const res = await fetch('/api/hermes/bridge/status');
      if (!res.ok) return;
      const data: HermesBridgeStatusPayload = await res.json();
      setHermesStatus(data);
      if (syncForm) syncHermesForm(data);
    } catch {
      // Ignore transient poll error
    }
  };

  const fetchChannelsStatus = async (syncForms = false) => {
    try {
      const res = await fetch('/api/channels/status');
      const data: ChannelsStatusPayload = await res.json();
      applyStatusPayload(data, syncForms);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal memuat status kanal.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchChannelsStatus(true);
    fetchHermesStatus(true);
    const interval = setInterval(() => {
      fetchChannelsStatus(false);
      fetchHermesStatus(false);
    }, 6000);
    return () => clearInterval(interval);
  }, []);

  // Keep composer session aligned with selected compose channel
  useEffect(() => {
    const list = composeChannel === 'telegram' ? tgSessions : waSessions;
    if (list.length === 0) {
      if (composeSessionId !== '') setComposeSessionId('');
      return;
    }
    if (!list.some((s) => s.id === composeSessionId)) {
      const preferred = list.find((s) => s.configured) || list[0];
      setComposeSessionId(preferred.id);
    }
  }, [composeChannel, tgSessions, waSessions, composeSessionId]);

  const selectTelegramSession = (id: string) => {
    setSelectedTgSessionId(id);
    const found = tgSessions.find((s) => s.id === id) || null;
    syncTelegramForm(found);
  };

  const selectWhatsAppSession = (id: string) => {
    setSelectedWaSessionId(id);
    const found = waSessions.find((s) => s.id === id) || null;
    syncWhatsAppForm(found);
  };

  const copyText = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  // Group conversation threads by channel + sessionId + peerId
  const threads = useMemo(() => {
    const msgs = statusData?.messages || [];
    const map = new Map<
      string,
      {
        key: string;
        channel: RecordChannel;
        sessionId: string;
        sessionLabel: string;
        peerId: string;
        peerName: string;
        lastMessage: string;
        lastTime: string;
        count: number;
      }
    >();

    for (const msg of msgs) {
      if (channelFilter !== 'all' && msg.channel !== channelFilter) continue;
      if (sessionFilter !== 'all' && msg.sessionId !== sessionFilter) continue;
      const sid =
        msg.sessionId ||
        (msg.channel === 'telegram' ? 'tg-default' : msg.channel === 'whatsapp' ? 'wa-default' : 'hermes-bridge');
      const key = `${msg.channel}:${sid}:${msg.peerId}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          channel: msg.channel,
          sessionId: sid,
          sessionLabel:
            msg.sessionLabel ||
            (msg.channel === 'telegram' ? 'Bot Utama' : msg.channel === 'whatsapp' ? 'WhatsApp Utama' : 'Hermes Gateway'),
          peerId: msg.peerId,
          peerName: msg.peerName || msg.peerId,
          lastMessage: msg.text,
          lastTime: msg.timestamp,
          count: 1
        });
      } else {
        existing.count += 1;
      }
    }

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values()).filter((t) => {
      if (!q) return true;
      return (
        t.peerId.toLowerCase().includes(q) ||
        t.peerName.toLowerCase().includes(q) ||
        t.sessionLabel.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [statusData?.messages, channelFilter, sessionFilter, searchQuery]);

  const visibleMessages = useMemo(() => {
    const msgs = statusData?.messages || [];
    const q = searchQuery.trim().toLowerCase();

    return msgs
      .filter((msg) => {
        const sid = msg.sessionId || (msg.channel === 'telegram' ? 'tg-default' : 'wa-default');
        if (channelFilter !== 'all' && msg.channel !== channelFilter) return false;
        if (sessionFilter !== 'all' && sid !== sessionFilter) return false;
        if (selectedThreadKey && `${msg.channel}:${sid}:${msg.peerId}` !== selectedThreadKey) return false;
        if (q) {
          return (
            msg.text.toLowerCase().includes(q) ||
            msg.peerId.toLowerCase().includes(q) ||
            msg.peerName.toLowerCase().includes(q) ||
            (msg.sessionLabel || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .reverse();
  }, [statusData?.messages, channelFilter, sessionFilter, selectedThreadKey, searchQuery]);

  const selectThread = (channel: RecordChannel, sessionId: string, peerId: string) => {
    const key = `${channel}:${sessionId}:${peerId}`;
    setSelectedThreadKey((prev) => (prev === key ? null : key));
    if (channel === 'telegram' || channel === 'whatsapp') {
      setComposeChannel(channel);
      setComposeSessionId(sessionId);
      setComposeTarget(peerId);
      setActiveConfigTab(channel);
      if (channel === 'telegram') {
        selectTelegramSession(sessionId);
      } else {
        selectWhatsAppSession(sessionId);
      }
    } else {
      setActiveConfigTab('hermes');
    }
  };

  // Multi-Session Create & Delete
  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingSession(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/channels/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: activeConfigTab,
          label: newSessionLabel.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat session baru.');
      applyStatusPayload(data.status, false);
      if (activeConfigTab === 'telegram' && data.session) {
        setSelectedTgSessionId(data.session.id);
        syncTelegramForm(data.session);
      } else if (activeConfigTab === 'whatsapp' && data.session) {
        setSelectedWaSessionId(data.session.id);
        syncWhatsAppForm(data.session);
      }
      setNewSessionLabel('');
      setShowNewSessionForm(false);
      setFeedback({
        type: 'success',
        text: `Session ${activeConfigTab === 'telegram' ? 'Telegram' : 'WhatsApp'} "${data.session?.label}" berhasil dibuat.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setCreatingSession(false);
    }
  };

  const handleDeleteSession = async (channel: ChannelKind, sessionId: string, label: string) => {
    setFeedback(null);
    try {
      const url = `/api/channels/sessions/${channel}/${encodeURIComponent(sessionId)}`;
      let res = await fetch(url, { method: 'DELETE' });
      let data = await res.json();
      if (res.status === 409 && (data.queuedEvents > 0 || data.failedEvents > 0)) {
        const discardConfirmed = window.confirm(
          `Session "${label}" memiliki ${data.queuedEvents} event antrean dan ${data.failedEvents} event gagal. Hapus session sekaligus buang event tersebut?`
        );
        if (!discardConfirmed) return;
        res = await fetch(url, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ discardQueuedEvents: true })
        });
        data = await res.json();
      }
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus session.');
      applyStatusPayload(data.status, true);
      if (sessionFilter === sessionId) setSessionFilter('all');
      setSelectedThreadKey(null);
      setFeedback({ type: 'success', text: `Session "${label}" dihapus.` });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  // Telegram Actions
  const saveTelegramConfig = async () => {
    setTgSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/channels/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeTgSession?.id,
          label: tgLabelInput.trim() || undefined,
          botToken: tgTokenInput.trim() || undefined,
          webhookSecret: tgWebhookSecret.trim() || undefined,
          allowedChatIds: tgAllowedIds,
          autoReply: tgAutoReply,
          defaultAgent: tgDefaultAgent
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi Telegram.');
      setTgTokenInput('');
      setTgWebhookSecret('');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `Konfigurasi "${data.session?.label || 'Telegram Bot'}" tersimpan persisten di server.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setTgSaving(false);
    }
  };

  const verifyTelegramBot = async () => {
    setTgVerifying(true);
    setFeedback(null);
    try {
      const targetId = activeTgSession?.id;
      if (tgTokenInput.trim()) {
        await fetch('/api/channels/telegram/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: targetId, botToken: tgTokenInput.trim() })
        });
        setTgTokenInput('');
      }
      const res = await fetch('/api/channels/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: targetId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verifikasi bot Telegram gagal.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `Telegram "${data.session?.label}" terverifikasi: ${data.bot?.first_name || 'Bot'} (@${data.bot?.username || 'unknown'}).`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setTgVerifying(false);
    }
  };

  const toggleTelegramPolling = async () => {
    if (!activeTgSession) return;
    setTgPollingLoading(true);
    setFeedback(null);
    try {
      const nextAction = activeTgSession.pollingActive ? 'stop' : 'start';
      const res = await fetch('/api/channels/telegram/polling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: nextAction, sessionId: activeTgSession.id })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah status polling Telegram.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: data.pollingActive
          ? `Long-Polling "${activeTgSession.label}" aktif 24/7 selama server berjalan.`
          : `Long-Polling "${activeTgSession.label}" dihentikan.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setTgPollingLoading(false);
    }
  };

  // WhatsApp Actions
  const saveWhatsAppConfig = async () => {
    setWaSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/channels/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeWaSession?.id,
          label: waLabelInput.trim() || undefined,
          phoneNumberId: waPhoneId,
          accessToken: waAccessToken.trim() || undefined,
          verifyToken: waVerifyToken.trim() || undefined,
          appSecret: waAppSecret.trim() || undefined,
          allowedNumbers: waAllowedNumbers,
          autoReply: waAutoReply,
          defaultAgent: waDefaultAgent
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi WhatsApp Cloud API.');
      setWaAccessToken('');
      setWaVerifyToken('');
      setWaAppSecret('');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `Konfigurasi "${data.session?.label || 'WhatsApp Cloud'}" tersimpan aman di server.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setWaSaving(false);
    }
  };

  const verifyWhatsAppCloud = async () => {
    setWaVerifying(true);
    setFeedback(null);
    try {
      const targetId = activeWaSession?.id;
      if (waAccessToken.trim() || waPhoneId.trim()) {
        await fetch('/api/channels/whatsapp/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: targetId,
            phoneNumberId: waPhoneId,
            accessToken: waAccessToken.trim() || undefined
          })
        });
        setWaAccessToken('');
      }
      const res = await fetch('/api/channels/whatsapp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: targetId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verifikasi WhatsApp Graph API gagal.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `WhatsApp "${data.session?.label}" terverifikasi: ${data.phone?.verified_name || 'Business'} (${data.phone?.display_phone_number || waPhoneId}).`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setWaVerifying(false);
    }
  };

  // Hermes 24/7 Piggyback Bridge Actions
  const saveHermesConfig = async (clearKey = false) => {
    setHbSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/hermes/bridge/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: hbEnabled,
          hermesApiUrl: hbApiUrl.trim(),
          hermesApiKey: !clearKey && hbApiKeyInput.trim() ? hbApiKeyInput.trim() : undefined,
          clearHermesApiKey: clearKey,
          autoStartZeroOnGatewayBoot: hbAutoStart,
          mirrorGatewayTurns: hbMirrorTurns,
          commandPrefix: hbCommandPrefix.trim(),
          defaultAgent: hbDefaultAgent
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi Hermes Bridge.');
      setHermesStatus(data.status);
      setHbApiKeyInput('');
      setFeedback({ type: 'success', text: 'Konfigurasi Hermes 24/7 Bridge tersimpan di server.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setHbSaving(false);
    }
  };

  const installHermesLocal = async () => {
    setHbInstalling(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/hermes/bridge/install', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memasang hook & plugin ke ~/.hermes/.');
      setHermesStatus(data.status);
      if (showBundleDrawer) {
        await loadHermesBundle();
      }
      setFeedback({
        type: 'success',
        text: `Hook "zero-piggyback" & Plugin "zero-bridge" terpasang di ${data.status?.localInstall?.hermesHomePath}. Aktifkan dengan: hermes plugins enable zero-bridge`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setHbInstalling(false);
    }
  };

  const uninstallHermesLocal = async () => {
    setHbInstalling(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/hermes/bridge/uninstall', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mencabut hook & plugin Hermes.');
      setHermesStatus(data.status);
      setFeedback({ type: 'success', text: 'Hook zero-piggyback & plugin zero-bridge telah dicabut dari ~/.hermes/.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setHbInstalling(false);
    }
  };

  const rotateHermesSecret = async () => {
    setHbRotating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/hermes/bridge/rotate-secret', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal merotasi secret bridge.');
      setHermesStatus(data.status);
      setRotatedSecretOnce(data.newSecret || null);
      setFeedback({
        type: 'success',
        text: 'Bridge secret baru dibuat dan otomatis disinkronkan jika hook lokal terpasang.'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setHbRotating(false);
    }
  };

  const loadHermesBundle = async () => {
    try {
      const res = await fetch('/api/hermes/bridge/bundle');
      const data: HermesBundlePayload = await res.json();
      if (res.ok) setHbBundle(data);
    } catch {
      // Ignore error
    }
  };

  const toggleBundleDrawer = async () => {
    const next = !showBundleDrawer;
    setShowBundleDrawer(next);
    if (next && !hbBundle) {
      await loadHermesBundle();
    }
  };

  const testHermesRelay = async () => {
    if (!hbRelayPrompt.trim()) return;
    setHbRelaying(true);
    setHbRelayReply(null);
    try {
      const res = await fetch('/api/hermes/bridge/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: hbRelayPrompt.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghubungi Hermes API Server.');
      setHbRelayReply({ ok: true, text: data.reply || 'OK' });
      fetchHermesStatus(false);
    } catch (err: any) {
      setHbRelayReply({ ok: false, text: err.message });
    } finally {
      setHbRelaying(false);
    }
  };

  // Unified Dispatch
  const handleSendMessage = async () => {
    if (!composeTarget.trim() || !composeText.trim()) {
      setFeedback({
        type: 'error',
        text: composeChannel === 'telegram'
          ? 'Isi Chat ID Telegram dan pesan terlebih dahulu.'
          : 'Isi nomor WhatsApp tujuan (contoh: 6281234567890) dan pesan.'
      });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const endpoint =
        composeChannel === 'telegram' ? '/api/channels/telegram/send' : '/api/channels/whatsapp/send';
      const payload =
        composeChannel === 'telegram'
          ? {
              sessionId: composeSessionId || undefined,
              chatId: composeTarget.trim(),
              message: composeText.trim(),
              useAi: composeWithAi
            }
          : {
              sessionId: composeSessionId || undefined,
              to: composeTarget.trim(),
              message: composeText.trim(),
              useAi: composeWithAi
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim pesan.');
      applyStatusPayload(data.status, false);
      setComposeText('');
      if (composeWithAi && onJobsUpdated) {
        onJobsUpdated();
      }
      setFeedback({
        type: 'success',
        text: composeWithAi
          ? `Pesan diproses oleh Auto-Orchestrator dan dikirim via ${composeChannel === 'telegram' ? 'Telegram' : 'WhatsApp'}.`
          : `Pesan langsung terkirim via ${composeChannel === 'telegram' ? 'Telegram' : 'WhatsApp'}.`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSending(false);
    }
  };

  const clearHistory = async () => {
    try {
      await fetch('/api/channels/messages', { method: 'DELETE' });
      setSelectedThreadKey(null);
      await fetchChannelsStatus(false);
    } catch {
      // Ignore transient error
    }
  };

  const retryFailedEvents = async () => {
    setRetryingFailedEvents(true);
    try {
      const res = await fetch('/api/channels/queue/retry-failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Retry failed with HTTP ${res.status}`);
      }
      if (data.status) applyStatusPayload(data.status, false);
      setFeedback({ type: 'success', text: `${data.retried} event dimasukkan kembali ke antrean.` });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Gagal menjalankan ulang event gagal.'
      });
    } finally {
      setRetryingFailedEvents(false);
    }
  };

  const pollingCount = tgSessions.filter((s) => s.pollingActive).length;
  const configuredTgCount = tgSessions.filter((s) => s.configured).length;
  const configuredWaCount = waSessions.filter((s) => s.configured).length;
  const verifiedWaCount = waSessions.filter((s) => Boolean(s.verifiedName)).length;

  const allSessionsForFilter = [
    ...tgSessions.map((s) => ({ id: s.id, label: `TG · ${s.label}` })),
    ...waSessions.map((s) => ({ id: s.id, label: `WA · ${s.label}` })),
    ...((statusData?.messages || []).some((m) => m.sessionId === 'hermes-bridge')
      ? [{ id: 'hermes-bridge', label: 'HM · Hermes Relay' }]
      : [])
  ];

  const hermesInstalledBoth = Boolean(
    hermesStatus?.localInstall?.hookInstalled && hermesStatus?.localInstall?.pluginInstalled
  );
  const hermesStatusBadgeText = hermesStatus?.daemonOnline
    ? 'Daemon Online'
    : hermesInstalledBoth
      ? 'Hook Terpasang'
      : hermesStatus?.localInstall?.hermesHomeExists
        ? '~/.hermes Siap'
        : 'Standby';
  const hermesStatusColor = hermesStatus?.daemonOnline
    ? 'text-emerald-400'
    : hermesInstalledBoth
      ? 'text-violet-400'
      : 'text-slate-400';

  const composerSessions = composeChannel === 'telegram' ? tgSessions : waSessions;
  const currentThreadLabel = useMemo(() => {
    if (!selectedThreadKey) return 'Aliran Pesan Lintas Kanal';
    const parts = selectedThreadKey.split(':');
    const peer = parts.slice(2).join(':') || parts[1] || '';
    const match = threads.find((t) => t.key === selectedThreadKey);
    return match ? `${match.peerName} (${match.sessionLabel})` : `Percakapan ${peer}`;
  }, [selectedThreadKey, threads]);

  return (
    <div className="flex-1 flex flex-col gap-5">
      {/* Executive Channels Summary Bar */}
      <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-xl">
          <div className="flex items-center gap-2 text-xs font-medium text-cyan-400">
            <MessageSquare className="w-4 h-4" />
            <span>Multi-Session Omnichannel</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400 font-normal">Telegram, Meta Cloud & Hermes Gateway</span>
          </div>
          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-white">
            Komunikasi Terpadu Multi-Session
          </h2>
          <p className="text-xs md:text-sm text-slate-400 leading-relaxed">
            Kelola bot Telegram dan nomor WhatsApp Cloud per session. Hermes Bridge terpisah dan tidak menjamin ZERO tetap aktif 24/7.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => switchConfigTab('telegram')}
            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
              activeConfigTab === 'telegram'
                ? 'bg-slate-950 border-sky-500/60'
                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-white">Telegram Bots</span>
              <span className={`text-[11px] font-mono tabular-nums ${pollingCount > 0 ? 'text-emerald-400' : configuredTgCount > 0 ? 'text-sky-400' : 'text-slate-400'}`}>
                {pollingCount > 0 ? `${pollingCount} Polling` : configuredTgCount > 0 ? `${configuredTgCount} Siap` : 'Standby'}
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-1 truncate max-w-[190px]">
              {tgSessions.length} Bot · {activeTgSession?.botUsername || activeTgSession?.label || 'BotFather API'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => switchConfigTab('whatsapp')}
            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
              activeConfigTab === 'whatsapp'
                ? 'bg-slate-950 border-emerald-500/60'
                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-white">WhatsApp Cloud</span>
              <span className={`text-[11px] font-mono tabular-nums ${verifiedWaCount > 0 ? 'text-emerald-400' : configuredWaCount > 0 ? 'text-cyan-400' : 'text-slate-400'}`}>
                {verifiedWaCount > 0 ? `${verifiedWaCount} Verified` : configuredWaCount > 0 ? `${configuredWaCount} Siap` : 'Standby'}
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-1 truncate max-w-[190px]">
              {waSessions.length} Nomor · {activeWaSession?.displayPhone || activeWaSession?.label || 'Meta Graph v21.0'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => switchConfigTab('hermes')}
            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
              activeConfigTab === 'hermes'
                ? 'bg-slate-950 border-violet-500/60'
                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-white">Hermes Bridge</span>
              <span className={`text-[11px] font-mono tabular-nums ${hermesStatusColor}`}>
                {hermesStatusBadgeText}
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-1 truncate max-w-[190px]">
              {hermesStatus?.localInstall?.hasWhatsAppSession
                ? 'Direktori WA Hermes terdeteksi'
                : 'Hook lifecycle & tool delegasi'}
            </div>
          </button>
        </div>
      </section>

      {statusData?.queue && (
        <section className="rounded-xl bg-slate-900/70 border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono text-slate-300">
            Antrean inbound: <span className="text-cyan-300">{statusData.queue.pending} pending</span>
            <span className="text-slate-600 px-2">·</span>
            <span className={statusData.queue.failed > 0 ? 'text-rose-300' : 'text-emerald-300'}>
              {statusData.queue.failed} dead-letter
            </span>
          </div>
          {statusData.queue.failed > 0 && (
            <button
              type="button"
              onClick={retryFailedEvents}
              disabled={retryingFailedEvents}
              className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs disabled:opacity-50"
            >
              {retryingFailedEvents ? 'Memasukkan ulang...' : `Coba ulang semua (${statusData.queue.failed})`}
            </button>
          )}
        </section>
      )}

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white text-[11px] shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main 3-Column Operations Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 flex-1 min-h-[640px]">
        {/* Left Column: Directory & Multi-Session Thread Filters */}
        <aside className="xl:col-span-3 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Direktori Percakapan</h3>
              <button
                type="button"
                onClick={() => fetchChannelsStatus(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title="Segarkan status & pesan"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'telegram', label: 'TG' },
                { id: 'whatsapp', label: 'WA' },
                { id: 'hermes', label: 'Hermes' }
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchChannelFilter(item.id as any)}
                  className={`py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    channelFilter === item.id
                      ? 'bg-slate-800 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {allSessionsForFilter.length > 1 && (
              <select
                value={sessionFilter}
                onChange={(e) => switchSessionFilter(e.target.value)}
                aria-label="Filter berdasarkan session bot"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                <option value="all">Semua Session ({allSessionsForFilter.length})</option>
                {allSessionsForFilter.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari session, Chat ID, pesan..."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
            {loading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 rounded-lg bg-slate-800/40 animate-pulse" />
                ))}
              </div>
            ) : threads.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs font-medium text-slate-300">Belum ada percakapan aktif</p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Hubungkan token bot di panel kanan atau kirim pesan perdana melalui komposer di tengah.
                </p>
              </div>
            ) : (
              threads.map((thread) => {
                const isSelected = selectedThreadKey === thread.key;
                return (
                  <button
                    key={thread.key}
                    type="button"
                    onClick={() => selectThread(thread.channel, thread.sessionId, thread.peerId)}
                    className={`w-full text-left p-3.5 transition-colors ${
                      isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">{thread.peerName}</span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                        {new Date(thread.lastTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 truncate">
                      <span
                        className={
                          thread.channel === 'telegram'
                            ? 'text-sky-400'
                            : thread.channel === 'whatsapp'
                              ? 'text-emerald-400'
                              : 'text-violet-400'
                        }
                      >
                        {thread.channel === 'telegram' ? 'TG' : thread.channel === 'whatsapp' ? 'WA' : 'HM'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-300 truncate">{thread.sessionLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums truncate">{thread.peerId}</span>
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-1.5">{thread.lastMessage}</p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Column: Omnichannel Stream & Dispatch Composer */}
        <section className="xl:col-span-5 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">{currentThreadLabel}</h3>
              <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                <span className="tabular-nums">{visibleMessages.length} pesan</span>
                <span aria-hidden="true">·</span>
                <span>Auto-Orchestrator Routing</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedThreadKey && (
                <button
                  type="button"
                  onClick={() => setSelectedThreadKey(null)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  Semua Thread
                </button>
              )}
              {statusData && statusData.messages.length > 0 && (
                <button
                  type="button"
                  onClick={clearHistory}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                  title="Bersihkan riwayat sesi"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-950/40">
            {visibleMessages.length === 0 ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4 space-y-2">
                <MessageSquare className="w-7 h-7 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">Siap Menerima & Mengirim Pesan</p>
                <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
                  Pilih atau tambahkan session Telegram/WhatsApp di panel kanan, lalu aktifkan polling atau webhook untuk menerima pesan secara otomatis.
                </p>
              </div>
            ) : (
              visibleMessages.map((msg) => {
                const isOutbound = msg.direction === 'outbound';
                return (
                  <div key={msg.id} className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 mb-1">
                      <span
                        className={
                          msg.channel === 'telegram'
                            ? 'text-sky-400 font-medium'
                            : msg.channel === 'whatsapp'
                              ? 'text-emerald-400 font-medium'
                              : 'text-violet-400 font-medium'
                        }
                      >
                        {msg.channel === 'telegram' ? 'Telegram' : msg.channel === 'whatsapp' ? 'WhatsApp' : 'Hermes'}
                      </span>
                      {msg.sessionLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-300">{msg.sessionLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{isOutbound ? `Ke ${msg.peerName}` : msg.peerName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div
                      className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs md:text-sm leading-relaxed whitespace-pre-wrap ${
                        isOutbound
                          ? 'bg-slate-800 border border-slate-700 text-slate-100'
                          : 'bg-slate-950 border border-slate-800 text-slate-200'
                      }`}
                    >
                      {msg.text}

                      {(msg.agent || msg.error) && (
                        <div className="mt-2 pt-2 border-t border-slate-700/60 flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                          {msg.agent && <span className="text-cyan-400">{msg.agent}</span>}
                          {msg.model && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msg.model}</span>
                            </>
                          )}
                          {msg.provider && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msg.provider}</span>
                            </>
                          )}
                          {msg.error && (
                            <span className="text-rose-400">Gagal: {msg.error}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Direct Dispatch Composer */}
          <div className="p-4 border-t border-slate-800 bg-slate-900/90 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-5 flex p-1 rounded-lg bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  onClick={() => switchComposeChannel('telegram')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composeChannel === 'telegram' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Telegram
                </button>
                <button
                  type="button"
                  onClick={() => switchComposeChannel('whatsapp')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composeChannel === 'whatsapp' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  WhatsApp
                </button>
              </div>

              <select
                value={composeSessionId}
                onChange={(e) => switchComposeSession(e.target.value)}
                aria-label="Pilih session pengirim"
                className="sm:col-span-7 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              >
                {composerSessions.length === 0 ? (
                  <option value="">Belum ada session</option>
                ) : (
                  composerSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} {s.configured ? '(Siap)' : '(Belum token)'}
                    </option>
                  ))
                )}
              </select>
            </div>

            <input
              type="text"
              value={composeTarget}
              onChange={(e) => setComposeTarget(e.target.value)}
              placeholder={
                composeChannel === 'telegram'
                  ? 'Chat ID Telegram tujuan (mis. 123456789)'
                  : 'No. WhatsApp E.164 tujuan (mis. 6281234567890)'
              }
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />

            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={composeWithAi}
                  onChange={(e) => setComposeWithAi(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 accent-cyan-500"
                />
                <span>Proses lewat ZERO Auto-Orchestrator sebelum dikirim</span>
              </label>
            </div>

            <div className="flex items-center gap-2.5">
              <input
                type="text"
                value={composeText}
                onChange={(e) => setComposeText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !sending && handleSendMessage()}
                placeholder={
                  composeWithAi
                    ? 'Tulis instruksi/prompt untuk dijawab AI lalu dikirim...'
                    : 'Tulis pesan teks langsung ke penerima...'
                }
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-2.5 text-xs md:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={handleSendMessage}
                disabled={sending}
                className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Mengirim...' : 'Kirim'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: Multi-Session Config & Hermes 24/7 Piggyback Inspector */}
        <aside className="xl:col-span-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-slate-800 grid grid-cols-3 gap-1.5 bg-slate-900">
            <button
              type="button"
              onClick={() => switchConfigTab('telegram')}
              className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeConfigTab === 'telegram'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>TG ({tgSessions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchConfigTab('whatsapp')}
              className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeConfigTab === 'whatsapp'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>WA ({waSessions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchConfigTab('hermes')}
              className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeConfigTab === 'hermes'
                  ? 'bg-violet-500 text-slate-950'
                  : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Hermes 24/7</span>
            </button>
          </div>

          {activeConfigTab !== 'hermes' && (
            <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">
                  Session Aktif ({activeConfigTab === 'telegram' ? 'Bot Telegram' : 'Nomor WhatsApp'})
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewSessionForm((prev) => !prev)}
                  className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-cyan-300 flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  {showNewSessionForm ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>{showNewSessionForm ? 'Batal' : activeConfigTab === 'telegram' ? 'Bot Baru' : 'Nomor Baru'}</span>
                </button>
              </div>

              {showNewSessionForm && (
                <form onSubmit={handleCreateSession} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newSessionLabel}
                    onChange={(e) => setNewSessionLabel(e.target.value)}
                    placeholder={activeConfigTab === 'telegram' ? 'Nama bot (mis. Bot Support)' : 'Label nomor (mis. WA Sales)'}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="submit"
                    disabled={creatingSession}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs whitespace-nowrap"
                  >
                    {creatingSession ? '...' : 'Buat'}
                  </button>
                </form>
              )}

              <div className="flex items-center gap-2">
                <select
                  value={activeConfigTab === 'telegram' ? activeTgSession?.id || '' : activeWaSession?.id || ''}
                  onChange={(e) =>
                    activeConfigTab === 'telegram'
                      ? selectTelegramSession(e.target.value)
                      : selectWhatsAppSession(e.target.value)
                  }
                  aria-label="Pilih session untuk dikonfigurasi"
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  {activeConfigTab === 'telegram' ? (
                    tgSessions.length === 0 ? (
                      <option value="">Belum ada session Telegram</option>
                    ) : (
                      tgSessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label} {s.pollingActive ? '· Polling ON' : s.configured ? '· Token Siap' : '· Belum Token'}
                        </option>
                      ))
                    )
                  ) : waSessions.length === 0 ? (
                    <option value="">Belum ada session WhatsApp</option>
                  ) : (
                    waSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} {s.verifiedName ? `· ${s.verifiedName}` : s.configured ? '· Cloud Siap' : '· Standby'}
                      </option>
                    ))
                  )}
                </select>

                {activeConfigTab === 'telegram' && activeTgSession && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSession('telegram', activeTgSession.id, activeTgSession.label)}
                    title="Hapus session Telegram ini"
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                {activeConfigTab === 'whatsapp' && activeWaSession && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSession('whatsapp', activeWaSession.id, activeWaSession.label)}
                    title="Hapus session WhatsApp ini"
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {activeConfigTab === 'telegram' ? (
              !activeTgSession ? (
                <div className="py-10 text-center space-y-2 text-xs text-slate-400">
                  <p>Belum ada session Telegram Bot.</p>
                  <p className="text-slate-500">Klik tombol "Bot Baru" di atas untuk menambahkan bot pertama Anda.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3 gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-white truncate">
                        {activeTgSession.botName || activeTgSession.label}
                        {activeTgSession.botUsername ? ` (${activeTgSession.botUsername})` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Long-Polling paralel berjalan langsung tanpa domain publik.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleTelegramPolling}
                      disabled={tgPollingLoading}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 ${
                        activeTgSession.pollingActive
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                          : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{tgPollingLoading ? '...' : activeTgSession.pollingActive ? 'Stop Polling' : 'Start Polling'}</span>
                    </button>
                  </div>

                  {activeTgSession.lastError && (
                    <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-[11px] text-rose-200">
                      Error terakhir: {activeTgSession.lastError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Label Session</label>
                    <input
                      type="text"
                      value={tgLabelInput}
                      onChange={(e) => setTgLabelInput(e.target.value)}
                      placeholder="Misal: Bot Utama / Bot Support"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">Bot Token (@BotFather)</label>
                      {activeTgSession.configured && (
                        <span className="text-[11px] font-mono text-emerald-400">
                          Tersimpan ({activeTgSession.maskedToken})
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={tgTokenInput}
                      onChange={(e) => setTgTokenInput(e.target.value)}
                      placeholder={activeTgSession.configured ? 'Kosongkan untuk tetap memakai token tersimpan' : '123456789:AAH...'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">Webhook Secret Token (Wajib untuk webhook)</label>
                      {activeTgSession.hasWebhookSecret && (
                        <span className="text-[10px] font-mono text-emerald-400">Aktif</span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={tgWebhookSecret}
                      onChange={(e) => setTgWebhookSecret(e.target.value)}
                      placeholder={activeTgSession.hasWebhookSecret ? 'Tersimpan di server; isi untuk mengganti' : 'Token rahasia header webhook Telegram'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      Webhook akan ditolak tanpa secret yang sama dengan token secret pada konfigurasi webhook Telegram. Long polling tidak memerlukan secret ini.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Agen Default untuk Session Ini</label>
                    <select
                      value={tgDefaultAgent}
                      onChange={(e) => setTgDefaultAgent(e.target.value as AgentOption)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                    >
                      <option value="auto">Auto-Orchestrator (Rekomendasi)</option>
                      <option value="ZERO Core">ZERO Core (Voice & OS)</option>
                      <option value="Hermes Agent">Hermes Agent (Deep Reasoning)</option>
                      <option value="DeepAI Code">DeepAI Code (Coding & Debug)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Allowlist Chat ID (Opsional)</label>
                    <input
                      type="text"
                      value={tgAllowedIds}
                      onChange={(e) => setTgAllowedIds(e.target.value)}
                      placeholder="Pisahkan koma, mis. 12345678, 98765432"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      Kosongkan untuk mengizinkan semua pengirim, atau batasi ke Chat ID tertentu.
                    </p>
                  </div>

                  <label className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-white">Auto-Reply Pesan Masuk</div>
                      <div className="text-[11px] text-slate-400">Balas otomatis via Auto-Orchestrator</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={tgAutoReply}
                      onChange={(e) => setTgAutoReply(e.target.checked)}
                      className="rounded border-slate-700 accent-sky-500"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={saveTelegramConfig}
                      disabled={tgSaving}
                      className="py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors"
                    >
                      {tgSaving ? 'Menyimpan...' : 'Simpan Config'}
                    </button>
                    <button
                      type="button"
                      onClick={verifyTelegramBot}
                      disabled={tgVerifying}
                      className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-medium text-xs transition-colors"
                    >
                      {tgVerifying ? 'Memeriksa...' : 'Verifikasi Bot'}
                    </button>
                  </div>

                  <div className="pt-3 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-300 font-medium">
                      <span className="flex items-center gap-1.5">
                        <Webhook className="w-3.5 h-3.5 text-sky-400" />
                        <span>Webhook URL Session Ini</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText('tg-webhook', `${originUrl}${activeTgSession.webhookPath}`)}
                        className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                      >
                        {copiedKey === 'tg-webhook' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'tg-webhook' ? 'Disalin' : 'Salin'}</span>
                      </button>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 truncate">
                      {`${originUrl}${activeTgSession.webhookPath}`}
                    </div>
                  </div>
                </>
              )
            ) : activeConfigTab === 'whatsapp' ? (
              !activeWaSession ? (
                <div className="py-10 text-center space-y-2 text-xs text-slate-400">
                  <p>Belum ada session WhatsApp Cloud.</p>
                  <p className="text-slate-500">Klik tombol "Nomor Baru" di atas untuk menambahkan nomor bisnis.</p>
                </div>
              ) : (
                <>
                <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-white truncate">
                      {activeWaSession.verifiedName || activeWaSession.label}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Integrasi resmi Meta Graph API v21.0 (multi-nomor).
                    </div>
                  </div>
                  <span className={`text-[11px] font-mono shrink-0 ${activeWaSession.verifiedName ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {activeWaSession.displayPhone || 'Graph v21.0'}
                  </span>
                </div>

                {activeWaSession.lastError && (
                  <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-[11px] text-rose-200">
                    Error terakhir: {activeWaSession.lastError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Label Session</label>
                  <input
                    type="text"
                    value={waLabelInput}
                    onChange={(e) => setWaLabelInput(e.target.value)}
                    placeholder="Misal: WhatsApp Utama / WA Cabang"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Phone Number ID (Meta Developer)</label>
                  <input
                    type="text"
                    value={waPhoneId}
                    onChange={(e) => setWaPhoneId(e.target.value)}
                    placeholder="Contoh: 458912034567890"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-300">Permanent Access Token</label>
                    {activeWaSession.hasAccessToken && (
                      <span className="text-[11px] font-mono text-emerald-400">
                        Tersimpan ({activeWaSession.maskedAccessToken})
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={waAccessToken}
                    onChange={(e) => setWaAccessToken(e.target.value)}
                    placeholder={activeWaSession.hasAccessToken ? 'Kosongkan untuk tetap memakai token tersimpan' : 'EAAG...'}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">Verify Token</label>
                      {activeWaSession.hasVerifyToken && (
                        <span className="text-[10px] font-mono text-emerald-400">{activeWaSession.maskedVerifyToken}</span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={waVerifyToken}
                      onChange={(e) => setWaVerifyToken(e.target.value)}
                      placeholder={activeWaSession.hasVerifyToken ? 'Tersimpan' : 'Token webhook'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">App Secret (HMAC, wajib untuk webhook)</label>
                      {activeWaSession.hasAppSecret && (
                        <span className="text-[10px] font-mono text-emerald-400">Aktif</span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={waAppSecret}
                      onChange={(e) => setWaAppSecret(e.target.value)}
                      placeholder={activeWaSession.hasAppSecret ? 'Tersimpan; isi untuk mengganti' : 'App Secret dari Meta Developer'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      Request webhook tanpa signature HMAC valid akan ditolak. Pastikan Phone Number ID event cocok dengan session ini.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Agen Default untuk Session Ini</label>
                  <select
                    value={waDefaultAgent}
                    onChange={(e) => setWaDefaultAgent(e.target.value as AgentOption)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="auto">Auto-Orchestrator (Rekomendasi)</option>
                    <option value="ZERO Core">ZERO Core (Voice & OS)</option>
                    <option value="Hermes Agent">Hermes Agent (Deep Reasoning)</option>
                    <option value="DeepAI Code">DeepAI Code (Coding & Debug)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Allowlist Nomor E.164 (Opsional)</label>
                  <input
                    type="text"
                    value={waAllowedNumbers}
                    onChange={(e) => setWaAllowedNumbers(e.target.value)}
                    placeholder="Contoh: 6281234567890, 628987654321"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <label className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-white">Auto-Reply Webhook Masuk</div>
                    <div className="text-[11px] text-slate-400">Balas chat WhatsApp otomatis via Meta Cloud API</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={waAutoReply}
                    onChange={(e) => setWaAutoReply(e.target.checked)}
                    className="rounded border-slate-700 accent-emerald-500"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={saveWhatsAppConfig}
                    disabled={waSaving}
                    className="py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors"
                  >
                    {waSaving ? 'Menyimpan...' : 'Simpan Config'}
                  </button>
                  <button
                    type="button"
                    onClick={verifyWhatsAppCloud}
                    disabled={waVerifying}
                    className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-medium text-xs transition-colors"
                  >
                    {waVerifying ? 'Memeriksa...' : 'Verifikasi Cloud'}
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-300 font-medium">
                    <span className="flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Callback URL Session Ini</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('wa-webhook', `${originUrl}${activeWaSession.webhookPath}`)}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                    >
                      {copiedKey === 'wa-webhook' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'wa-webhook' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 truncate">
                    {`${originUrl}${activeWaSession.webhookPath}`}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Webhook global <span className="font-mono text-slate-400">/api/channels/whatsapp/webhook</span> juga otomatis merutekan ke session yang sesuai berdasarkan <span className="font-mono text-slate-400">phone_number_id</span>.
                  </p>
                </div>
                </>
              )
            ) : (
              <>
                <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3 gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-semibold text-white truncate">
                      Hermes Gateway 24/7 Piggyback
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Menumpang daemon <span className="font-mono text-slate-300">hermes gateway</span> via Event Hook & Plugin.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchHermesStatus(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                    title="Segarkan deteksi lokal ~/.hermes/"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Local Hermes Detection Grid */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Hook zero-piggyback</div>
                    <div className={`text-xs font-mono font-semibold mt-0.5 ${hermesStatus?.localInstall?.hookInstalled ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {hermesStatus?.localInstall?.hookInstalled ? 'Terpasang' : 'Belum'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Plugin zero-bridge</div>
                    <div className={`text-xs font-mono font-semibold mt-0.5 ${hermesStatus?.localInstall?.pluginInstalled ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {hermesStatus?.localInstall?.pluginInstalled ? 'Terpasang' : 'Belum'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Hermes WA Baileys</div>
                    <div className={`text-xs font-mono font-semibold mt-0.5 ${hermesStatus?.localInstall?.hasWhatsAppSession ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {hermesStatus?.localInstall?.hasWhatsAppSession ? 'Terdeteksi' : 'Tidak ada'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-[10px] text-slate-400">Hermes API (:8642)</div>
                    <div className={`text-xs font-mono font-semibold mt-0.5 ${hermesStatus?.daemonOnline ? 'text-emerald-400' : hermesStatus?.localInstall?.envFlags?.apiServerEnabled ? 'text-sky-400' : 'text-slate-400'}`}>
                      {hermesStatus?.daemonOnline ? 'Online' : hermesStatus?.localInstall?.envFlags?.apiServerEnabled ? 'ENV Aktif' : 'Belum Aktif'}
                    </div>
                  </div>
                </div>

                {hermesStatus?.localInstall?.hermesHomePath && (
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-2 text-slate-300">
                      <span>Target ~/.hermes/</span>
                      <span className="font-mono text-slate-400 truncate max-w-[200px]">
                        {hermesStatus.localInstall.hermesHomePath}
                      </span>
                    </div>
                    <div className="text-slate-500">
                      {hermesStatus.daemonStatusText}
                    </div>
                    {hermesStatus.config.lastEventSummary && (
                      <div className="text-violet-300 font-mono truncate">
                        {hermesStatus.config.lastEventSummary}
                      </div>
                    )}
                    {hermesStatus.config.lastError && (
                      <div className="text-rose-400 truncate">
                        {hermesStatus.config.lastError}
                      </div>
                    )}
                  </div>
                )}

                {/* Live 24/7 Background Watcher Telemetry */}
                <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-medium text-slate-200">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      <span>Log Watcher 24/7 (Daemon Desktop)</span>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {hermesStatus?.localInstall?.watcherState?.source === 'tauri_rust_watcher'
                        ? 'Tauri Rust Worker'
                        : hermesStatus?.localInstall?.watcherState?.source
                        ? 'Node Companion'
                        : 'Siaga Otomatis'}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">
                    {hermesStatus?.localInstall?.watcherState?.activeLogFile
                      ? `File: ${hermesStatus.localInstall.watcherState.activeLogFile}`
                      : 'Memantau ~/.hermes/logs/gateway.log & hermes.log'}
                  </div>
                  {hermesStatus?.localInstall?.watcherState?.whatsappStatus && (
                    <div className="flex items-center justify-between text-[10px] text-emerald-400 font-medium">
                      <span>WhatsApp Handover:</span>
                      <span>{hermesStatus.localInstall.watcherState.whatsappStatus}</span>
                    </div>
                  )}
                  {hermesStatus?.localInstall?.watcherState?.lastEvent && (
                    <div className="text-[10px] text-violet-300 font-mono truncate">
                      Event: {hermesStatus.localInstall.watcherState.lastEvent}
                    </div>
                  )}
                </div>

                {/* One-Click Install / Uninstall & CLI Command */}
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={installHermesLocal}
                      disabled={hbInstalling}
                      className="col-span-2 py-2 px-3 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-slate-950 font-semibold text-xs transition-colors"
                    >
                      {hbInstalling ? 'Memproses...' : hermesInstalledBoth ? 'Update File ~/.hermes/' : 'Pasang ke ~/.hermes/'}
                    </button>
                    <button
                      type="button"
                      onClick={uninstallHermesLocal}
                      disabled={hbInstalling || (!hermesStatus?.localInstall?.hookInstalled && !hermesStatus?.localInstall?.pluginInstalled)}
                      className="py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-40 border border-slate-800 text-rose-300 font-medium text-xs transition-colors"
                    >
                      Cabut
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Tombol <span className="text-slate-200 font-medium">Pasang</span> otomatis menulis hook &amp; plugin jika ZERO OS berjalan di laptop lokal. Dari preview cloud, salin bundle manual ke <span className="font-mono text-slate-300">~/.hermes/</span> laptop Anda.
                  </p>

                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 text-[11px] font-mono text-cyan-300 truncate">
                      <Terminal className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">hermes plugins enable zero-bridge &amp;&amp; hermes gateway</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('hermes-cli', 'hermes plugins enable zero-bridge && hermes gateway')}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 shrink-0 flex items-center gap-1"
                    >
                      {copiedKey === 'hermes-cli' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={toggleBundleDrawer}
                    className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 flex items-center justify-between transition-colors"
                  >
                    <span>Lihat / Salin Bundle File Hook &amp; Plugin</span>
                    {showBundleDrawer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {showBundleDrawer && hbBundle && (
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5">
                      <div className="flex flex-wrap gap-1">
                        {[
                          { id: 'handlerPy', label: 'handler.py' },
                          { id: 'hookYaml', label: 'HOOK.yaml' },
                          { id: 'bridgeConfigJson', label: 'bridge_config.json' },
                          { id: 'pluginInitPy', label: '__init__.py' },
                          { id: 'pluginYaml', label: 'plugin.yaml' }
                        ].map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveBundleFile(tab.id as any)}
                            className={`px-2 py-1 rounded text-[10px] font-mono transition-colors ${
                              activeBundleFile === tab.id
                                ? 'bg-violet-500 text-slate-950 font-semibold'
                                : 'bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span>
                          {activeBundleFile === 'pluginYaml' || activeBundleFile === 'pluginInitPy'
                            ? hbBundle.targetPluginPath
                            : hbBundle.targetHookPath}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(`bundle-${activeBundleFile}`, hbBundle.files[activeBundleFile])}
                          className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                        >
                          {copiedKey === `bundle-${activeBundleFile}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedKey === `bundle-${activeBundleFile}` ? 'Disalin' : 'Salin File'}</span>
                        </button>
                      </div>
                      <pre className="p-2.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-300 overflow-x-auto max-h-44 whitespace-pre">
                        {hbBundle.files[activeBundleFile]}
                      </pre>
                    </div>
                  )}
                </div>

                {/* Hermes Bridge Config Form */}
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Hermes API Server URL</label>
                    <input
                      type="text"
                      value={hbApiUrl}
                      onChange={(e) => setHbApiUrl(e.target.value)}
                      placeholder="http://127.0.0.1:8642"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">Hermes API Key (Opsional)</label>
                      {hermesStatus?.config?.hasHermesApiKey && (
                        <span className="text-[11px] font-mono text-emerald-400">
                          Tersimpan ({hermesStatus.config.maskedHermesApiKey})
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={hbApiKeyInput}
                      onChange={(e) => setHbApiKeyInput(e.target.value)}
                      placeholder={hermesStatus?.config?.hasHermesApiKey ? 'Kosongkan untuk tetap memakai key tersimpan' : 'Bearer key API Server (:8642)'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Agen Default Relay</label>
                      <select
                        value={hbDefaultAgent}
                        onChange={(e) => setHbDefaultAgent(e.target.value as AgentOption)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                      >
                        <option value="auto">Auto-Orchestrator</option>
                        <option value="ZERO Core">ZERO Core</option>
                        <option value="Hermes Agent">Hermes Agent</option>
                        <option value="DeepAI Code">DeepAI Code</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-300">Command Prefix</label>
                      <input
                        type="text"
                        value={hbCommandPrefix}
                        onChange={(e) => setHbCommandPrefix(e.target.value)}
                        placeholder="!zero"
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-white focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                      <div>
                        <div className="text-xs font-medium text-white">Aktifkan Bridge Inbound</div>
                        <div className="text-[11px] text-slate-400">Terima delegasi dari plugin Hermes</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={hbEnabled}
                        onChange={(e) => setHbEnabled(e.target.checked)}
                        className="rounded border-slate-700 accent-violet-500"
                      />
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                      <div>
                        <div className="text-xs font-medium text-white">Auto-Boot ZERO via Hook</div>
                        <div className="text-[11px] text-slate-400">Bangunkan ZERO saat Hermes Gateway boot</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={hbAutoStart}
                        onChange={(e) => setHbAutoStart(e.target.checked)}
                        className="rounded border-slate-700 accent-violet-500"
                      />
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                      <div>
                        <div className="text-xs font-medium text-white">Mirror Aktivitas Hermes</div>
                        <div className="text-[11px] text-slate-400">Rekam respons Hermes ke Inbox ZERO</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={hbMirrorTurns}
                        onChange={(e) => setHbMirrorTurns(e.target.checked)}
                        className="rounded border-slate-700 accent-violet-500"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => saveHermesConfig(false)}
                      disabled={hbSaving}
                      className="py-2 px-3 rounded-lg bg-violet-500 hover:bg-violet-400 text-slate-950 font-semibold text-xs transition-colors"
                    >
                      {hbSaving ? 'Menyimpan...' : 'Simpan Config'}
                    </button>
                    <button
                      type="button"
                      onClick={rotateHermesSecret}
                      disabled={hbRotating}
                      className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-medium text-xs transition-colors flex items-center justify-center gap-1.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{hbRotating ? '...' : 'Rotate Secret'}</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1">
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Bridge Secret: {hermesStatus?.config?.maskedBridgeSecret || '••••'}</span>
                    </span>
                  </div>

                  {rotatedSecretOnce && (
                    <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between text-emerald-300 font-medium">
                        <span>Bridge Secret Baru (tampil sekali):</span>
                        <button
                          type="button"
                          onClick={() => copyText('rotated-secret', rotatedSecretOnce)}
                          className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                        >
                          {copiedKey === 'rotated-secret' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>Salin</span>
                        </button>
                      </div>
                      <div className="font-mono text-white break-all select-all">{rotatedSecretOnce}</div>
                    </div>
                  )}
                </div>

                {/* Direct Relay Test */}
                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="text-xs font-medium text-slate-300">Uji Relay ke Hermes API Server</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={hbRelayPrompt}
                      onChange={(e) => setHbRelayPrompt(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !hbRelaying && testHermesRelay()}
                      placeholder="Ping Hermes daemon (:8642)..."
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={testHermesRelay}
                      disabled={hbRelaying || !hbRelayPrompt.trim()}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-xs font-medium text-white shrink-0"
                    >
                      {hbRelaying ? '...' : 'Kirim'}
                    </button>
                  </div>
                  {hbRelayReply && (
                    <div
                      className={`p-2.5 rounded-lg border text-[11px] whitespace-pre-wrap ${
                        hbRelayReply.ok
                          ? 'bg-slate-950 border-slate-800 text-slate-200'
                          : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                      }`}
                    >
                      {hbRelayReply.text}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
