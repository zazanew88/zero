import React, { useState, useEffect, useMemo } from 'react';
import {
  MessageSquare, Send, RefreshCw, CheckCircle2,
  AlertTriangle, Copy, Check, Search, Trash2, Power,
  Webhook, Bot, Phone, Globe
} from 'lucide-react';

type ChannelKind = 'telegram' | 'whatsapp';
type AgentOption = 'auto' | 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

interface ChannelMessage {
  id: string;
  channel: ChannelKind;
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

interface ChannelsStatusPayload {
  telegram: {
    configured: boolean;
    maskedToken: string;
    botUsername: string;
    botName: string;
    allowedChatIds: string;
    autoReply: boolean;
    defaultAgent: AgentOption;
    pollingActive: boolean;
    lastSyncAt: string | null;
    lastError: string | null;
    webhookPath: string;
  };
  whatsapp: {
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
  };
  messages: ChannelMessage[];
}

interface MessagingHubProps {
  onJobsUpdated?: () => void;
}

export const MessagingHub: React.FC<MessagingHubProps> = ({ onJobsUpdated }) => {
  const [statusData, setStatusData] = useState<ChannelsStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [channelFilter, setChannelFilter] = useState<'all' | ChannelKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPeerKey, setSelectedPeerKey] = useState<string | null>(null);
  const [activeConfigTab, setActiveConfigTab] = useState<ChannelKind>('telegram');

  // Composer State
  const [composeChannel, setComposeChannel] = useState<ChannelKind>('telegram');
  const [composeTarget, setComposeTarget] = useState('');
  const [composeText, setComposeText] = useState('');
  const [composeWithAi, setComposeWithAi] = useState(true);
  const [sending, setSending] = useState(false);

  // Telegram Form State (inputs remain empty after save so tokens stay masked server-side)
  const [tgTokenInput, setTgTokenInput] = useState('');
  const [tgAllowedIds, setTgAllowedIds] = useState('');
  const [tgAutoReply, setTgAutoReply] = useState(true);
  const [tgDefaultAgent, setTgDefaultAgent] = useState<AgentOption>('auto');
  const [tgSaving, setTgSaving] = useState(false);
  const [tgVerifying, setTgVerifying] = useState(false);
  const [tgPollingLoading, setTgPollingLoading] = useState(false);

  // WhatsApp Form State
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [waVerifyToken, setWaVerifyToken] = useState('');
  const [waAppSecret, setWaAppSecret] = useState('');
  const [waAllowedNumbers, setWaAllowedNumbers] = useState('');
  const [waAutoReply, setWaAutoReply] = useState(true);
  const [waDefaultAgent, setWaDefaultAgent] = useState<AgentOption>('auto');
  const [waSaving, setWaSaving] = useState(false);
  const [waVerifying, setWaVerifying] = useState(false);

  // Feedback & Clipboard State
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.example';

  const applyStatusPayload = (data: ChannelsStatusPayload, syncForms = false) => {
    setStatusData(data);
    if (syncForms) {
      setTgAllowedIds(data.telegram.allowedChatIds || '');
      setTgAutoReply(data.telegram.autoReply);
      setTgDefaultAgent(data.telegram.defaultAgent);

      setWaPhoneId(data.whatsapp.phoneNumberId || '');
      setWaAllowedNumbers(data.whatsapp.allowedNumbers || '');
      setWaAutoReply(data.whatsapp.autoReply);
      setWaDefaultAgent(data.whatsapp.defaultAgent);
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
    const interval = setInterval(() => {
      fetchChannelsStatus(false);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  const copyText = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  // Group conversation threads by channel + peerId
  const threads = useMemo(() => {
    const msgs = statusData?.messages || [];
    const map = new Map<
      string,
      {
        key: string;
        channel: ChannelKind;
        peerId: string;
        peerName: string;
        lastMessage: string;
        lastTime: string;
        count: number;
      }
    >();

    for (const msg of msgs) {
      if (channelFilter !== 'all' && msg.channel !== channelFilter) continue;
      const key = `${msg.channel}:${msg.peerId}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          channel: msg.channel,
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
        t.lastMessage.toLowerCase().includes(q)
      );
    });
  }, [statusData?.messages, channelFilter, searchQuery]);

  const visibleMessages = useMemo(() => {
    const msgs = statusData?.messages || [];
    const q = searchQuery.trim().toLowerCase();

    return msgs
      .filter((msg) => {
        if (channelFilter !== 'all' && msg.channel !== channelFilter) return false;
        if (selectedPeerKey && `${msg.channel}:${msg.peerId}` !== selectedPeerKey) return false;
        if (q) {
          return (
            msg.text.toLowerCase().includes(q) ||
            msg.peerId.toLowerCase().includes(q) ||
            msg.peerName.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice()
      .reverse();
  }, [statusData?.messages, channelFilter, selectedPeerKey, searchQuery]);

  const selectThread = (channel: ChannelKind, peerId: string) => {
    const key = `${channel}:${peerId}`;
    setSelectedPeerKey((prev) => (prev === key ? null : key));
    setComposeChannel(channel);
    setComposeTarget(peerId);
    setActiveConfigTab(channel);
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
          botToken: tgTokenInput.trim() || undefined,
          allowedChatIds: tgAllowedIds,
          autoReply: tgAutoReply,
          defaultAgent: tgDefaultAgent
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi Telegram.');
      setTgTokenInput('');
      applyStatusPayload(data.status, false);
      setFeedback({ type: 'success', text: 'Konfigurasi Telegram Bot API berhasil disimpan ke server & .env.' });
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
      if (tgTokenInput.trim()) {
        await fetch('/api/channels/telegram/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botToken: tgTokenInput.trim() })
        });
        setTgTokenInput('');
      }
      const res = await fetch('/api/channels/telegram/verify', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verifikasi bot Telegram gagal.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `Telegram terverifikasi: ${data.bot?.first_name || 'Bot'} (@${data.bot?.username || 'unknown'}).`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setTgVerifying(false);
    }
  };

  const toggleTelegramPolling = async () => {
    setTgPollingLoading(true);
    setFeedback(null);
    try {
      const nextAction = statusData?.telegram.pollingActive ? 'stop' : 'start';
      const res = await fetch('/api/channels/telegram/polling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: nextAction })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah status polling Telegram.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: data.pollingActive
          ? 'Long-Polling Telegram aktif. Pesan masuk akan otomatis dijawab oleh ZERO.'
          : 'Long-Polling Telegram dihentikan.'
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
      setFeedback({ type: 'success', text: 'Konfigurasi WhatsApp Cloud API tersimpan aman di server & .env.' });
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
      if (waAccessToken.trim() || waPhoneId.trim()) {
        await fetch('/api/channels/whatsapp/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phoneNumberId: waPhoneId,
            accessToken: waAccessToken.trim() || undefined
          })
        });
        setWaAccessToken('');
      }
      const res = await fetch('/api/channels/whatsapp/verify', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verifikasi WhatsApp Graph API gagal.');
      applyStatusPayload(data.status, false);
      setFeedback({
        type: 'success',
        text: `WhatsApp Cloud terverifikasi: ${data.phone?.verified_name || 'Business'} (${data.phone?.display_phone_number || waPhoneId}).`
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setWaVerifying(false);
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
          ? { chatId: composeTarget.trim(), message: composeText.trim(), useAi: composeWithAi }
          : { to: composeTarget.trim(), message: composeText.trim(), useAi: composeWithAi };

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
      setSelectedPeerKey(null);
      await fetchChannelsStatus(false);
    } catch {
      // Ignore transient error
    }
  };

  const tg = statusData?.telegram;
  const wa = statusData?.whatsapp;

  return (
    <div className="flex-1 flex flex-col gap-5">
      {/* Executive Channels Summary Bar */}
      <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-cyan-400">
            <MessageSquare className="w-4 h-4" />
            <span>Omnichannel Messaging Hub</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400 font-normal">Telegram Bot API & WhatsApp Business Cloud</span>
          </div>
          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-white">
            Komunikasi Terpadu Lintas Platform
          </h2>
          <p className="text-xs md:text-sm text-slate-400 leading-relaxed">
            Hubungkan Telegram dan WhatsApp langsung ke ZERO Auto-Orchestrator, Hermes Agent, dan DeepAI Code dengan manajemen allowlist serta kredensial tersimpan aman di server.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setActiveConfigTab('telegram')}
            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
              activeConfigTab === 'telegram'
                ? 'bg-slate-950 border-sky-500/60'
                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-white">Telegram Bot</span>
              <span className={`text-[11px] font-mono ${tg?.pollingActive ? 'text-emerald-400' : tg?.configured ? 'text-sky-400' : 'text-slate-400'}`}>
                {tg?.pollingActive ? 'Polling Active' : tg?.configured ? 'Configured' : 'Not Connected'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1 truncate max-w-[200px]">
              {tg?.botUsername || (tg?.configured ? `Token ${tg.maskedToken}` : 'BotFather API')}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveConfigTab('whatsapp')}
            className={`text-left px-4 py-3 rounded-xl border transition-colors ${
              activeConfigTab === 'whatsapp'
                ? 'bg-slate-950 border-emerald-500/60'
                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-white">WhatsApp Cloud</span>
              <span className={`text-[11px] font-mono ${wa?.verifiedName ? 'text-emerald-400' : wa?.configured ? 'text-cyan-400' : 'text-slate-400'}`}>
                {wa?.verifiedName ? 'Verified' : wa?.configured ? 'Configured' : 'Standby'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-1 truncate max-w-[200px]">
              {wa?.displayPhone || (wa?.phoneNumberId ? `ID ${wa.phoneNumberId}` : 'Meta Graph v21.0')}
            </div>
          </button>
        </div>
      </section>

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
        {/* Left Column: Directory & Thread Filters */}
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

            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'telegram', label: 'Telegram' },
                { id: 'whatsapp', label: 'WhatsApp' }
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setChannelFilter(item.id as any);
                    setSelectedPeerKey(null);
                  }}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    channelFilter === item.id
                      ? 'bg-slate-800 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Chat ID, nomor, pesan..."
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
                const isSelected = selectedPeerKey === thread.key;
                return (
                  <button
                    key={thread.key}
                    type="button"
                    onClick={() => selectThread(thread.channel, thread.peerId)}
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
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                      <span className={thread.channel === 'telegram' ? 'text-sky-400' : 'text-emerald-400'}>
                        {thread.channel === 'telegram' ? 'Telegram' : 'WhatsApp'}
                      </span>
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
              <h3 className="text-sm font-semibold text-white truncate">
                {selectedPeerKey ? `Percakapan ${selectedPeerKey.split(':')[1]}` : 'Aliran Pesan Lintas Kanal'}
              </h3>
              <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                <span className="tabular-nums">{visibleMessages.length} pesan</span>
                <span aria-hidden="true">·</span>
                <span>Auto-Orchestrator Routing</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedPeerKey && (
                <button
                  type="button"
                  onClick={() => setSelectedPeerKey(null)}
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
                  Aktifkan Long-Polling Telegram untuk menerima chat langsung ke komputer Anda, atau kirim pesan keluar ke Chat ID / WhatsApp menggunakan komposer di bawah.
                </p>
              </div>
            ) : (
              visibleMessages.map((msg) => {
                const isOutbound = msg.direction === 'outbound';
                return (
                  <div key={msg.id} className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-1">
                      <span className={msg.channel === 'telegram' ? 'text-sky-400 font-medium' : 'text-emerald-400 font-medium'}>
                        {msg.channel === 'telegram' ? 'Telegram' : 'WhatsApp'}
                      </span>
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
              <div className="sm:col-span-4 flex p-1 rounded-lg bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setComposeChannel('telegram')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composeChannel === 'telegram' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Telegram
                </button>
                <button
                  type="button"
                  onClick={() => setComposeChannel('whatsapp')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    composeChannel === 'whatsapp' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  WhatsApp
                </button>
              </div>

              <input
                type="text"
                value={composeTarget}
                onChange={(e) => setComposeTarget(e.target.value)}
                placeholder={
                  composeChannel === 'telegram'
                    ? 'Chat ID Telegram (mis. 123456789)'
                    : 'No. WhatsApp E.164 (mis. 6281234567890)'
                }
                className="sm:col-span-8 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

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

        {/* Right Column: Channel Configuration & Security Inspector */}
        <aside className="xl:col-span-4 rounded-xl bg-slate-900/70 border border-slate-800 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-slate-800 grid grid-cols-2 gap-1.5 bg-slate-900">
            <button
              type="button"
              onClick={() => setActiveConfigTab('telegram')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 ${
                activeConfigTab === 'telegram'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Telegram Bot API</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveConfigTab('whatsapp')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-2 ${
                activeConfigTab === 'whatsapp'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-950 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>WhatsApp Cloud API</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {activeConfigTab === 'telegram' ? (
              <>
                <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">Koneksi Long-Polling Lokal</div>
                    <div className="text-[11px] text-slate-400">
                      Berjalan langsung di PC Windows tanpa perlu domain publik.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={toggleTelegramPolling}
                    disabled={tgPollingLoading}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 ${
                      tg?.pollingActive
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{tgPollingLoading ? '...' : tg?.pollingActive ? 'Stop Polling' : 'Start Polling'}</span>
                  </button>
                </div>

                {tg?.lastError && (
                  <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-[11px] text-rose-200">
                    Error terakhir: {tg.lastError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-300">Bot Token (@BotFather)</label>
                    {tg?.configured && (
                      <span className="text-[11px] font-mono text-emerald-400">Tersimpan ({tg.maskedToken})</span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={tgTokenInput}
                    onChange={(e) => setTgTokenInput(e.target.value)}
                    placeholder={tg?.configured ? 'Kosongkan untuk tetap memakai token tersimpan' : '123456789:AAH...'}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Agen Default untuk Telegram</label>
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
                    Jika diisi, hanya Chat ID terdaftar yang dapat memicu balasan AI.
                  </p>
                </div>

                <label className="flex items-center justify-between p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-white">Auto-Reply Pesan Masuk</div>
                    <div className="text-[11px] text-slate-400">Balas otomatis via Auto-Orchestrator + FreeLLMAPI</div>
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
                      <span>Webhook URL (Opsional untuk Server Publik)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('tg-webhook', `${originUrl}/api/channels/telegram/webhook`)}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                    >
                      {copiedKey === 'tg-webhook' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'tg-webhook' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 truncate">
                    {`${originUrl}/api/channels/telegram/webhook`}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-3">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">Meta WhatsApp Business Cloud API</div>
                    <div className="text-[11px] text-slate-400">
                      Integrasi resmi Graph API v21.0 (bebas blokir Baileys 405).
                    </div>
                  </div>
                  <span className={`text-[11px] font-mono ${wa?.verifiedName ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {wa?.verifiedName || 'Graph v21.0'}
                  </span>
                </div>

                {wa?.lastError && (
                  <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-[11px] text-rose-200">
                    Error terakhir: {wa.lastError}
                  </div>
                )}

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
                    {wa?.hasAccessToken && (
                      <span className="text-[11px] font-mono text-emerald-400">Tersimpan ({wa.maskedAccessToken})</span>
                    )}
                  </div>
                  <input
                    type="password"
                    value={waAccessToken}
                    onChange={(e) => setWaAccessToken(e.target.value)}
                    placeholder={wa?.hasAccessToken ? 'Kosongkan untuk tetap memakai token tersimpan' : 'EAAG...'}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">Verify Token</label>
                      {wa?.hasVerifyToken && (
                        <span className="text-[10px] font-mono text-emerald-400">{wa.maskedVerifyToken}</span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={waVerifyToken}
                      onChange={(e) => setWaVerifyToken(e.target.value)}
                      placeholder={wa?.hasVerifyToken ? 'Tersimpan' : 'Token bebas webhook'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-300">App Secret (HMAC)</label>
                      {wa?.hasAppSecret && (
                        <span className="text-[10px] font-mono text-emerald-400">Aktif</span>
                      )}
                    </div>
                    <input
                      type="password"
                      value={waAppSecret}
                      onChange={(e) => setWaAppSecret(e.target.value)}
                      placeholder={wa?.hasAppSecret ? 'Tersimpan' : 'Opsional'}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Agen Default untuk WhatsApp</label>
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
                      <span>Callback URL untuk Meta App Dashboard</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('wa-webhook', `${originUrl}/api/channels/whatsapp/webhook`)}
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                    >
                      {copiedKey === 'wa-webhook' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'wa-webhook' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400 truncate">
                    {`${originUrl}/api/channels/whatsapp/webhook`}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
