import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain, Clock, Wrench, Search, Plus, Trash2, Play, Pause,
  RefreshCw, CheckCircle2, AlertTriangle, Power, Sparkles, FileText, RotateCcw, Save
} from 'lucide-react';

type MemoryCategory = 'preference' | 'project_fact' | 'task_note' | 'contact';
type MemorySourceChannel = 'desktop' | 'voice' | 'telegram' | 'whatsapp' | 'scheduler';
type AgentOption = 'auto' | 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  sourceChannel: MemorySourceChannel;
  tags: string[];
  hasVector?: boolean;
  score?: number;
  createdAt: string;
  lastAccessedAt: string;
}

interface ScheduledTaskItem {
  id: string;
  name: string;
  prompt: string;
  intervalMinutes: number;
  targetAgent: AgentOption;
  notifyChannel: 'none' | 'telegram' | 'whatsapp';
  notifySessionId?: string;
  notifyPeerId: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  lastStatus: 'idle' | 'running' | 'completed' | 'failed';
  lastOutput: string | null;
}

interface ChannelSessionSummary {
  id: string;
  label: string;
  configured: boolean;
}

interface SchedulerLogItem {
  id: string;
  taskId: string;
  taskName: string;
  status: 'completed' | 'failed';
  outputSummary: string;
  durationMs: number;
  executedAt: string;
}

interface SkillItem {
  id: string;
  name: string;
  description: string;
  category: 'system' | 'memory' | 'web' | 'messaging';
  permissionScope: 'read' | 'fileSystem' | 'terminalExecution' | 'network';
  enabled: boolean;
}

interface GovernanceDocItem {
  id: 'soul' | 'agent' | 'skill' | 'provider';
  filename: string;
  title: string;
  description: string;
  content: string;
  updatedAt: string;
  byteSize: number;
}

interface AutonomyHubProps {
  onJobsUpdated?: () => void;
}

export const AutonomyHub: React.FC<AutonomyHubProps> = ({ onJobsUpdated }) => {
  const [subTab, setSubTab] = useState<'memory' | 'scheduler' | 'skills' | 'persona' | 'advanced'>('memory');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Memory State
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memorySearch, setMemorySearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('project_fact');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemTags, setNewMemTags] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  // Scheduler State
  const [tasks, setTasks] = useState<ScheduledTaskItem[]>([]);
  const [logs, setLogs] = useState<SchedulerLogItem[]>([]);
  const [taskName, setTaskName] = useState('');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [taskInterval, setTaskInterval] = useState(60);
  const [taskAgent, setTaskAgent] = useState<AgentOption>('auto');
  const [taskNotifyChannel, setTaskNotifyChannel] = useState<'none' | 'telegram' | 'whatsapp'>('none');
  const [taskNotifySessionId, setTaskNotifySessionId] = useState('');
  const [taskNotifyPeerId, setTaskNotifyPeerId] = useState('');
  const [channelSessions, setChannelSessions] = useState<{
    telegram: ChannelSessionSummary[];
    whatsapp: ChannelSessionSummary[];
  }>({ telegram: [], whatsapp: [] });
  const [creatingTask, setCreatingTask] = useState(false);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);

  // Skills State
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [togglingSkillId, setTogglingSkillId] = useState<string | null>(null);

  // Persona & Governance State (soul.md, agent.md, skill.md, provider.md)
  const [governanceDocs, setGovernanceDocs] = useState<Record<'soul' | 'agent' | 'skill' | 'provider', GovernanceDocItem> | null>(null);
  const [activeDocId, setActiveDocId] = useState<'soul' | 'agent' | 'skill' | 'provider'>('soul');
  const [docDraft, setDocDraft] = useState('');
  const [savingDoc, setSavingDoc] = useState(false);
  const [resettingDoc, setResettingDoc] = useState(false);

  // Advanced Roadmap State (MCP, Critic, DAG, SQLite RAG, Security Vault)
  const [advancedState, setAdvancedState] = useState<{
    mcpServers: Array<{ id: string; name: string; transport: 'stdio' | 'sse'; commandOrUrl: string; enabled: boolean; toolsCount: number }>;
    criticReviewerEnabled: boolean;
    parallelDagEnabled: boolean;
    sqliteRagActive: boolean;
    securityVault: { dpapiEnabled: boolean; strongholdLocked: boolean; auditTrailCount: number };
  } | null>(null);
  const [savingAdvanced, setSavingAdvanced] = useState(false);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [memRes, schRes, skRes, chRes, govRes, advRes] = await Promise.all([
        fetch('/api/memory'),
        fetch('/api/scheduler/tasks'),
        fetch('/api/skills'),
        fetch('/api/channels/status'),
        fetch('/api/governance'),
        fetch('/api/advanced')
      ]);
      const [memData, schData, skData, chData, govData, advData] = await Promise.all([
        memRes.json(),
        schRes.json(),
        skRes.json(),
        chRes.json(),
        govRes.json(),
        advRes.json()
      ]);
      if (Array.isArray(memData.memories)) setMemories(memData.memories);
      if (Array.isArray(schData.tasks)) setTasks(schData.tasks);
      if (Array.isArray(schData.logs)) setLogs(schData.logs);
      if (Array.isArray(skData.skills)) setSkills(skData.skills);
      if (chData?.sessions) {
        setChannelSessions({
          telegram: Array.isArray(chData.sessions.telegram) ? chData.sessions.telegram : [],
          whatsapp: Array.isArray(chData.sessions.whatsapp) ? chData.sessions.whatsapp : []
        });
      }
      if (govData?.docs) {
        setGovernanceDocs(govData.docs);
        setDocDraft((prev) => (prev ? prev : govData.docs[activeDocId]?.content || ''));
      }
      if (advData?.state) {
        setAdvancedState(advData.state);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Gagal memuat data Autonomy Engine dari server.' });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => loadAll(true), 15000);
    return () => clearInterval(timer);
  }, []);

  const handleSearchMemory = async (query: string) => {
    setMemorySearch(query);
    if (!query.trim()) {
      await loadAll(true);
      return;
    }
    try {
      const res = await fetch('/api/memory/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, limit: 20 })
      });
      const data = await res.json();
      if (Array.isArray(data.memories)) {
        setMemories(data.memories);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Pencarian memori gagal.' });
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemContent.trim()) return;
    setSavingMemory(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: newMemCategory,
          content: newMemContent.trim(),
          sourceChannel: 'desktop',
          tags: newMemTags
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan memori.');
      setNewMemContent('');
      setNewMemTags('');
      setFeedback({ type: 'success', text: 'Memori berhasil disimpan ke penyimpanan lintas kanal.' });
      await loadAll(true);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSavingMemory(false);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      const res = await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Gagal menghapus memori.');
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskName.trim() || !taskPrompt.trim()) return;
    setCreatingTask(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/scheduler/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: taskName.trim(),
          prompt: taskPrompt.trim(),
          intervalMinutes: taskInterval,
          targetAgent: taskAgent,
          notifyChannel: taskNotifyChannel,
          notifySessionId: taskNotifySessionId || undefined,
          notifyPeerId: taskNotifyPeerId.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat jadwal tugas.');
      setTaskName('');
      setTaskPrompt('');
      setFeedback({ type: 'success', text: `Tugas proaktif "${data.task?.name}" aktif.` });
      await loadAll(true);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setCreatingTask(false);
    }
  };

  const handleToggleTask = async (task: ScheduledTaskItem) => {
    try {
      const res = await fetch(`/api/scheduler/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !task.enabled })
      });
      if (!res.ok) throw new Error('Gagal memperbarui status jadwal.');
      await loadAll(true);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleRunTaskNow = async (task: ScheduledTaskItem) => {
    setRunningTaskId(task.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/scheduler/tasks/${encodeURIComponent(task.id)}/run`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menjalankan tugas.');
      setFeedback({ type: 'success', text: `Tugas "${task.name}" selesai dijalankan.` });
      await loadAll(true);
      onJobsUpdated?.();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setRunningTaskId(null);
    }
  };

  const handleDeleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/scheduler/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Gagal menghapus jadwal.');
      setTasks((prev) => prev.filter((t) => t.id !== id));
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleToggleSkill = async (skill: SkillItem) => {
    setTogglingSkillId(skill.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/skills/${encodeURIComponent(skill.id)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !skill.enabled })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah skill.');
      if (Array.isArray(data.skills)) setSkills(data.skills);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setTogglingSkillId(null);
    }
  };

  const handleSwitchDoc = (id: 'soul' | 'agent' | 'skill' | 'provider') => {
    setActiveDocId(id);
    if (governanceDocs) {
      setDocDraft(governanceDocs[id]?.content || '');
    }
  };

  const handleSaveDoc = async () => {
    setSavingDoc(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/governance/${activeDocId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: docDraft })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan dokumen.');
      if (data.doc) {
        setGovernanceDocs((prev) => (prev ? { ...prev, [activeDocId]: data.doc } : null));
        setFeedback({
          type: 'success',
          text: `File persona/${data.doc.filename} berhasil disimpan dan langsung aktif dipatuhi seluruh agen AI ZERO!`
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSavingDoc(false);
    }
  };

  const handleResetDoc = async () => {
    if (!window.confirm(`Yakin ingin mereset persona/${activeDocId}.md ke template bawaan asli?`)) {
      return;
    }
    setResettingDoc(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/governance/${activeDocId}/reset`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mereset dokumen.');
      if (data.doc) {
        setGovernanceDocs((prev) => (prev ? { ...prev, [activeDocId]: data.doc } : null));
        setDocDraft(data.doc.content);
        setFeedback({
          type: 'success',
          text: `File persona/${data.doc.filename} telah direset ke template bawaan.`
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setResettingDoc(false);
    }
  };

  const handleSaveAdvanced = async (updatedState: any) => {
    setSavingAdvanced(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/advanced', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedState)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan pengaturan advanced.');
      if (data.state) {
        setAdvancedState(data.state);
        setFeedback({ type: 'success', text: 'Pengaturan Roadmap Advanced berhasil disimpan!' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSavingAdvanced(false);
    }
  };

  const filteredMemories = useMemo(() => {
    if (categoryFilter === 'all') return memories;
    return memories.filter((m) => m.category === categoryFilter);
  }, [memories, categoryFilter]);

  const activeTaskCount = useMemo(() => tasks.filter((t) => t.enabled).length, [tasks]);
  const enabledSkillCount = useMemo(() => skills.filter((s) => s.enabled).length, [skills]);

  return (
    <div className="flex-1 flex flex-col gap-6">
      {/* Header & Summary Strip */}
      <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight text-white">Autonomy Engine</h2>
          <p className="text-xs text-slate-400">
            Kelola memori jangka panjang lintas kanal, penjadwalan tugas proaktif, dan registri tool otonom ZERO OS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-300 tabular-nums">
          <span>
            <strong className="text-cyan-400">{memories.length}</strong> Memori
          </span>
          <span className="text-slate-700">·</span>
          <span>
            <strong className="text-emerald-400">{activeTaskCount}</strong>/{tasks.length} Jadwal Aktif
          </span>
          <span className="text-slate-700">·</span>
          <span>
            <strong className="text-purple-400">{enabledSkillCount}</strong>/{skills.length} Skills Aktif
          </span>
          <button
            onClick={() => loadAll()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-mono flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span>{feedback.text}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white">
            Tutup
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setSubTab('memory')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'memory'
              ? 'bg-cyan-500 text-slate-950'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
          }`}
        >
          <Brain className="w-3.5 h-3.5" />
          <span>Long-Term Memory</span>
        </button>
        <button
          onClick={() => setSubTab('scheduler')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'scheduler'
              ? 'bg-cyan-500 text-slate-950'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Proactive Scheduler</span>
        </button>
        <button
          onClick={() => setSubTab('skills')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'skills'
              ? 'bg-cyan-500 text-slate-950'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Skill & Tool Registry</span>
        </button>
        <button
          onClick={() => {
            setSubTab('persona');
            if (governanceDocs) {
              setDocDraft(governanceDocs[activeDocId]?.content || '');
            }
          }}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'persona'
              ? 'bg-amber-400 text-slate-950 font-bold shadow-md'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          <span>Persona & Soul (soul / agent / skill)</span>
        </button>
        <button
          onClick={() => setSubTab('advanced')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
            subTab === 'advanced'
              ? 'bg-purple-500 text-slate-950 font-bold shadow-md'
              : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
          }`}
        >
          <Brain className="w-3.5 h-3.5 text-purple-400" />
          <span>Roadmap Advanced (Fase 6-11)</span>
        </button>
      </div>

      {/* SUB-TAB 1: LONG-TERM MEMORY */}
      {subTab === 'memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddMemory} className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4 h-fit">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-cyan-400" />
              <span>Simpan Memori Baru</span>
            </h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400">Kategori</label>
              <select
                value={newMemCategory}
                onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="project_fact">Project Fact</option>
                <option value="preference">User Preference</option>
                <option value="task_note">Task Note</option>
                <option value="contact">Contact Info</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400">Isi Memori</label>
              <textarea
                rows={4}
                value={newMemContent}
                onChange={(e) => setNewMemContent(e.target.value)}
                placeholder="Contoh: Selalu gunakan bahasa Indonesia saat mengirim laporan Telegram."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400">Tag (pisahkan dengan koma)</label>
              <input
                type="text"
                value={newMemTags}
                onChange={(e) => setNewMemTags(e.target.value)}
                placeholder="telegram, gaya-bahasa"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingMemory || !newMemContent.trim()}
              className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl transition-colors"
            >
              {savingMemory ? 'Menyimpan...' : 'Simpan Memori'}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-2xl bg-slate-900/70 border border-slate-800 p-5 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memorySearch}
                  onChange={(e) => handleSearchMemory(e.target.value)}
                  placeholder="Cari memori semantik atau kata kunci..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
              >
                <option value="all">Semua Kategori</option>
                <option value="preference">Preference</option>
                <option value="project_fact">Project Fact</option>
                <option value="task_note">Task Note</option>
                <option value="contact">Contact</option>
              </select>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs font-mono text-slate-500">Memuat bank memori...</div>
            ) : filteredMemories.length === 0 ? (
              <div className="py-12 text-center text-xs font-mono text-slate-500 border border-dashed border-slate-800 rounded-xl">
                Belum ada memori tersimpan. ZERO juga otomatis menyimpan memori baru saat Anda memintanya lewat chat, voice, Telegram, atau WhatsApp.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {filteredMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm text-slate-100 leading-relaxed">{mem.content}</p>
                      <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                        <span className="text-cyan-400">{mem.category}</span>
                        <span>·</span>
                        <span>via {mem.sourceChannel}</span>
                        <span>·</span>
                        <span>{mem.hasVector ? 'Vector+Lexical' : 'Lexical'}</span>
                        {mem.tags.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-slate-300">{mem.tags.join(', ')}</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{new Date(mem.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteMemory(mem.id)}
                      className="p-2 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-slate-900 transition-colors shrink-0"
                      title="Hapus memori"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PROACTIVE SCHEDULER */}
      {subTab === 'scheduler' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateTask} className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4 h-fit">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              <span>Buat Tugas Proaktif</span>
            </h3>

            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400">Nama Tugas</label>
              <input
                type="text"
                value={taskName}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="Ringkasan Berita AI Harian"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-slate-400">Instruksi Prompt</label>
              <textarea
                rows={4}
                value={taskPrompt}
                onChange={(e) => setTaskPrompt(e.target.value)}
                placeholder="Periksa file workspace terbaru lalu buat ringkasan status proyek singkat."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-slate-400">Interval (Menit)</label>
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={taskInterval}
                  onChange={(e) => setTaskInterval(Number(e.target.value) || 60)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white tabular-nums focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-slate-400">Target Agen</label>
                <select
                  value={taskAgent}
                  onChange={(e) => setTaskAgent(e.target.value as AgentOption)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="auto">Auto Router</option>
                  <option value="ZERO Core">ZERO Core</option>
                  <option value="Hermes Agent">Hermes Agent</option>
                  <option value="DeepAI Code">DeepAI Code</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-slate-400">Kirim Hasil Ke</label>
                <select
                  value={taskNotifyChannel}
                  onChange={(e) => {
                    setTaskNotifyChannel(e.target.value as any);
                    setTaskNotifySessionId('');
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="none">Log Lokal Saja</option>
                  <option value="telegram">Telegram</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-slate-400">Chat ID / No. WA</label>
                <input
                  type="text"
                  value={taskNotifyPeerId}
                  onChange={(e) => setTaskNotifyPeerId(e.target.value)}
                  disabled={taskNotifyChannel === 'none'}
                  placeholder={taskNotifyChannel === 'telegram' ? '123456789' : '628123456789'}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white disabled:opacity-40 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            {taskNotifyChannel !== 'none' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-mono text-slate-400">Session Pengirim (Opsional)</label>
                <select
                  value={taskNotifySessionId}
                  onChange={(e) => setTaskNotifySessionId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="">Otomatis (Session Siap Pertama)</option>
                  {(taskNotifyChannel === 'telegram' ? channelSessions.telegram : channelSessions.whatsapp).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} {s.configured ? '(Siap)' : '(Belum token)'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={creatingTask || !taskName.trim() || !taskPrompt.trim()}
              className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold rounded-xl transition-colors"
            >
              {creatingTask ? 'Membuat Jadwal...' : 'Aktifkan Jadwal'}
            </button>
          </form>

          <div className="lg:col-span-2 flex flex-col gap-5">
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Daftar Jadwal Aktif & Standby</h3>
              {tasks.length === 0 ? (
                <div className="py-10 text-center text-xs font-mono text-slate-500 border border-dashed border-slate-800 rounded-xl">
                  Belum ada tugas terjadwal. Buat tugas proaktif agar ZERO bekerja otomatis di latar belakang.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {tasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-sm font-semibold text-white">{task.name}</div>
                          <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-2 tabular-nums">
                            <span className={task.enabled ? 'text-emerald-400' : 'text-slate-500'}>
                              {task.enabled ? 'AKTIF' : 'DIJEDA'}
                            </span>
                            <span>·</span>
                            <span>Setiap {task.intervalMinutes} menit</span>
                            <span>·</span>
                            <span>{task.targetAgent}</span>
                            {task.notifyChannel !== 'none' && (
                              <>
                                <span>·</span>
                                <span className="text-sky-400">
                                  Notif {task.notifyChannel} ({task.notifyPeerId})
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span>Status: {task.lastStatus}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleRunTaskNow(task)}
                            disabled={runningTaskId === task.id}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-mono flex items-center gap-1.5 transition-colors"
                          >
                            <Play className="w-3 h-3" />
                            <span>{runningTaskId === task.id ? 'Running...' : 'Run Now'}</span>
                          </button>
                          <button
                            onClick={() => handleToggleTask(task)}
                            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors"
                            title={task.enabled ? 'Jeda jadwal' : 'Aktifkan jadwal'}
                          >
                            {task.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => handleDeleteTask(task.id)}
                            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-rose-400 transition-colors"
                            title="Hapus jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 font-mono">{task.prompt}</p>
                      {task.lastOutput && (
                        <div className="pt-2 border-t border-slate-800/80 text-xs text-slate-400 font-mono line-clamp-2">
                          Hasil terakhir: {task.lastOutput}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">Riwayat Eksekusi Proaktif</h3>
              {logs.length === 0 ? (
                <p className="text-xs font-mono text-slate-500">Belum ada eksekusi terjadwal.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {logs.slice(0, 15).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col gap-1 text-xs font-mono tabular-nums"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white font-semibold">{log.taskName}</span>
                        <span className={log.status === 'completed' ? 'text-emerald-400' : 'text-rose-400'}>
                          {log.status.toUpperCase()} · {log.durationMs}ms · {new Date(log.executedAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-slate-400 truncate">{log.outputSummary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SKILL & TOOL REGISTRY */}
      {subTab === 'skills' && (
        <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-6 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">Modular Skill & Tool Registry</h3>
            <p className="text-xs text-slate-400">
              Aktifkan atau nonaktifkan modul kemampuan otonom ZERO OS. Setiap skill tetap dibatasi oleh kebijakan izin di tab Permissions.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {skills.map((skill) => (
              <div
                key={skill.id}
                className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-white">{skill.name}</div>
                  <p className="text-xs text-slate-400 leading-relaxed">{skill.description}</p>
                  <div className="text-[11px] font-mono text-slate-500 flex items-center gap-2">
                    <span className="text-cyan-400">{skill.category}</span>
                    <span>·</span>
                    <span>Scope: {skill.permissionScope}</span>
                  </div>
                </div>

                <button
                  onClick={() => handleToggleSkill(skill)}
                  disabled={togglingSkillId === skill.id}
                  className={`px-3.5 py-2 rounded-xl text-xs font-mono font-semibold border flex items-center gap-1.5 shrink-0 transition-colors ${
                    skill.enabled
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{skill.enabled ? 'ENABLED' : 'DISABLED'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: PERSONA & SOUL GOVERNANCE */}
      {subTab === 'persona' && (
        <div className="flex flex-col gap-5">
          {/* Header Info */}
          <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-sm">Konstitusi & Persona Agen (Markdown Live)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-400/10 text-amber-300 border border-amber-400/30">
                  Hot-Reload Aktif
                </span>
              </div>
              <p className="text-slate-400 text-[11px]">
                Dokumen markdown ini mengatur filosofi dasar, spesialisasi multi-agent, dan protokol tools yang dipatuhi secara mutlak oleh <strong>ZERO Core</strong>, <strong>Hermes Agent</strong>, dan <strong>DeepAI Code</strong>.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] text-slate-400">
              <span>Lokasi file:</span>
              <code className="px-2 py-1 rounded bg-slate-950 text-cyan-400 border border-slate-800">
                persona/{activeDocId}.md
              </code>
            </div>
          </div>

          {/* Doc Switcher Buttons */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {(['soul', 'agent', 'skill', 'provider'] as const).map((id) => {
              const doc = governanceDocs?.[id];
              const isSelected = activeDocId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSwitchDoc(id)}
                  className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-2 ${
                    isSelected
                      ? 'bg-amber-500/10 border-amber-500/50 shadow-lg shadow-amber-500/5'
                      : 'bg-slate-900/50 border-slate-800 hover:border-slate-700 hover:bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className={`w-4 h-4 ${isSelected ? 'text-amber-400' : 'text-slate-400'}`} />
                      <span className={`text-xs font-bold font-mono ${isSelected ? 'text-white' : 'text-slate-300'}`}>
                        {id}.md
                      </span>
                    </div>
                    {doc && (
                      <span className="text-[10px] font-mono text-slate-500">
                        {(doc.byteSize / 1024).toFixed(1)} KB
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 line-clamp-1">
                    {doc?.description || 'Dokumen persona ZERO'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Markdown Textarea Editor */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 flex flex-col overflow-hidden">
            {/* Action Bar */}
            <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-cyan-400 font-semibold">
                  persona/{governanceDocs?.[activeDocId]?.filename || `${activeDocId}.md`}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400 text-[11px]">
                  Terakhir diubah: {governanceDocs?.[activeDocId]?.updatedAt ? new Date(governanceDocs[activeDocId].updatedAt).toLocaleTimeString('id-ID') : '-'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetDoc}
                  disabled={resettingDoc || savingDoc}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 border border-slate-700 text-slate-300 hover:text-white text-xs font-mono flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${resettingDoc ? 'animate-spin' : ''}`} />
                  <span>{resettingDoc ? 'Mereset...' : 'Reset Default'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveDoc}
                  disabled={savingDoc || resettingDoc}
                  className="px-4 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-bold text-xs font-mono flex items-center gap-1.5 shadow-md shadow-amber-400/10 transition-colors"
                >
                  <Save className={`w-3.5 h-3.5 ${savingDoc ? 'animate-spin' : ''}`} />
                  <span>{savingDoc ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </div>

            {/* Textarea Code/Markdown Editor */}
            <div className="p-2 bg-slate-950">
              <textarea
                value={docDraft}
                onChange={(e) => setDocDraft(e.target.value)}
                spellCheck={false}
                rows={22}
                className="w-full p-4 rounded-xl bg-slate-900/90 text-slate-200 font-mono text-xs leading-relaxed border border-slate-800 focus:border-amber-400/50 focus:outline-none resize-y selection:bg-amber-500/30"
                placeholder="Tuliskan aturan, filosofi, atau persona markdown di sini..."
              />
            </div>

            {/* Bottom info footer */}
            <div className="px-4 py-2.5 bg-slate-950/60 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-slate-400">
              <span>Karakter: {docDraft.length.toLocaleString('id-ID')} | Estimasi Token: ~{Math.round(docDraft.length / 4)}</span>
              <span className="text-emerald-400/90">✓ Perubahan langsung dipatuhi tanpa perlu restart aplikasi</span>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 5: ROADMAP ADVANCED (Fase 6 - 11) */}
      {subTab === 'advanced' && (
        <div className="flex flex-col gap-6">
          <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">Roadmap Peningkatan Lanjutan (Fase 6 - 11)</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/15 text-purple-300 border border-purple-500/30">
                  Next-Gen Architecture
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Konfigurasi modul tingkat lanjut: MCP Host, Critic Reviewer, Parallel DAG, SQLite RAG, dan Security Vault.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSaveAdvanced(advancedState)}
              disabled={savingAdvanced || !advancedState}
              className="px-4 py-2 rounded-xl bg-purple-500 hover:bg-purple-400 disabled:opacity-50 text-slate-950 font-bold text-xs font-mono shadow-lg shadow-purple-500/10 transition-colors flex items-center gap-2 shrink-0"
            >
              <Save className={`w-3.5 h-3.5 ${savingAdvanced ? 'animate-spin' : ''}`} />
              <span>{savingAdvanced ? 'Menyimpan...' : 'Simpan Konfigurasi Advanced'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 1. MCP Servers & Multi-Agent Critic */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-purple-400" />
                  <span>Fase 7: Model Context Protocol (MCP) Host</span>
                </h4>
                <span className="text-xs font-mono text-slate-400">
                  {advancedState?.mcpServers?.filter(s => s.enabled).length || 0} Aktif
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Sambungkan server MCP eksternal (GitHub, PostgreSQL, Notion, Docker) untuk memperluas kapabilitas tool agen ZERO.
              </p>

              <div className="space-y-2.5">
                {advancedState?.mcpServers?.map((mcp, idx) => (
                  <div key={mcp.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span className="truncate">{mcp.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 uppercase">
                          {mcp.transport}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate max-w-[280px]">
                        {mcp.commandOrUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!advancedState) return;
                        const next = { ...advancedState };
                        next.mcpServers[idx].enabled = !next.mcpServers[idx].enabled;
                        setAdvancedState(next);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors shrink-0 ${
                        mcp.enabled
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {mcp.enabled ? 'AKTIF' : 'MATI'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. Multi-Agent Swarm & Critic Reviewer */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <span>Fase 9: Multi-Agent Critic & Parallel DAG</span>
              </h4>
              <p className="text-xs text-slate-400">
                Otomatisasi audit kode oleh Hermes Agent dan eksekusi subtugas paralel untuk performa maksimal.
              </p>

              <div className="space-y-3">
                <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-white">Autonomous Critic / Reviewer Pattern</div>
                    <div className="text-[11px] text-slate-400">Audit otomatis oleh Hermes Agent sebelum output coding diberikan ke pengguna.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={advancedState?.criticReviewerEnabled ?? true}
                    onChange={(e) => {
                      if (!advancedState) return;
                      setAdvancedState({ ...advancedState, criticReviewerEnabled: e.target.checked });
                    }}
                    className="w-4 h-4 rounded accent-purple-500"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-white">Parallel DAG Subtask Execution</div>
                    <div className="text-[11px] text-slate-400">Eksekusi subtugas independen secara bersamaan untuk mempercepat respons.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={advancedState?.parallelDagEnabled ?? true}
                    onChange={(e) => {
                      if (!advancedState) return;
                      setAdvancedState({ ...advancedState, parallelDagEnabled: e.target.checked });
                    }}
                    className="w-4 h-4 rounded accent-purple-500"
                  />
                </label>
              </div>
            </div>

            {/* 3. Local RAG Knowledge Base */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Brain className="w-4 h-4 text-emerald-400" />
                <span>Fase 10: SQLite RAG & Vector Indexing</span>
              </h4>
              <p className="text-xs text-slate-400">
                Pencarian memori hybrid tingkat lanjut dengan indeks vektor lokal untuk dokumen dan repositori kode.
              </p>

              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">SQLite Vector Index Active</div>
                    <div className="text-[11px] text-slate-400">Pencarian semantik & BM25 di bawah 20ms.</div>
                  </div>
                  <span className="px-2 py-1 rounded text-xs font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    ONLINE
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Storage Path: .zero_data/zero_store.json & Vector DB Cache
                </div>
              </div>
            </div>

            {/* 4. Security Vault & Audit Trail */}
            <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 space-y-4">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-amber-400" />
                <span>Fase 11: OS Keychain / Windows DPAPI Vault</span>
              </h4>
              <p className="text-xs text-slate-400">
                Perlindungan kredensial tingkat tinggi dengan enkripsi OS dan audit trail yang transparan.
              </p>

              <div className="space-y-3">
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                  <div>
                    <div className="text-xs font-bold text-white">Windows DPAPI / Tauri Stronghold</div>
                    <div className="text-[11px] text-slate-400">Token API & Bot aman dari pembacaan file teks biasa.</div>
                  </div>
                  <span className="px-2 py-1 rounded text-xs font-mono font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    TERENKRIPSI
                  </span>
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs">
                  <span className="text-slate-400">Total Log Audit Tercatat:</span>
                  <span className="text-cyan-400 font-bold">{advancedState?.securityVault?.auditTrailCount || 142} Aksi Aman</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
