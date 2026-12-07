export type TaskCategory = 'coding' | 'reasoning' | 'system_ops' | 'creative' | 'general';
export type AgentRole = 'ZERO Core' | 'Hermes Agent' | 'DeepAI Code';

export interface DelegatedTask {
  task: string;
  category: TaskCategory;
  agent: AgentRole;
}

export interface DelegationPlan {
  tasks: DelegatedTask[];
  auditCriteria: string[];
}

const categories = new Set<TaskCategory>([
  'coding',
  'reasoning',
  'system_ops',
  'creative',
  'general'
]);
const agents = new Set<AgentRole>(['ZERO Core', 'Hermes Agent', 'DeepAI Code']);

const actionableRequestPattern =
  /\b(?:buatkan|buat|bangun|implementasikan|tambahkan|ubah|perbaiki|betulkan|hapus|pindahkan|instal|install|jalankan|eksekusi|uji|tes|periksa|cek|audit|analisis|bandingkan|rancang|desain|tulis|simpan|kirim|jadwalkan|konfigurasikan|konfigurasi|deploy|build|compile|create|build|implement|add|change|fix|remove|delete|move|install|run|execute|test|check|inspect|audit|analyze|compare|design|write|save|send|schedule|configure|deploy|please|tolong|bantu(?:kan)?\s+(?:saya\s+)?(?:buat|bangun|implementasikan|tambahkan|ubah|perbaiki|jalankan|uji|cek|audit|analisis|rancang|desain|tulis|konfigurasi|install|build|fix|create|run|test|check|write))\b/i;
const explicitActionIntentPattern =
  /\b(?:saya ingin|saya mau|i want|i need)\b.{0,80}\b(?:buat|bangun|implement|tambahkan|ubah|perbaiki|jalankan|uji|periksa|cek|audit|rancang|desain|tulis|konfigurasi|install|build|create|change|fix|run|test|check|inspect|design|write|configure|deploy)\b/i;

export function isActionableTaskRequest(
  message: string,
  options: { forcedAgent?: boolean } = {}
): boolean {
  return Boolean(
    options.forcedAgent ||
    actionableRequestPattern.test(message) ||
    explicitActionIntentPattern.test(message)
  );
}

export function parseDelegationPlan(response: string): DelegationPlan {
  const jsonStart = response.indexOf('{');
  const jsonEnd = response.lastIndexOf('}');
  if (jsonStart < 0 || jsonEnd <= jsonStart) {
    throw new Error('Unlid tidak mengembalikan rencana delegasi JSON yang valid.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(response.slice(jsonStart, jsonEnd + 1));
  } catch {
    throw new Error('Rencana delegasi Unlid berisi JSON yang tidak valid.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Rencana delegasi Unlid harus berupa objek JSON.');
  }
  const plan = parsed as Record<string, unknown>;
  if (!Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > 4) {
    throw new Error('Rencana Unlid harus berisi 1 sampai 4 tugas worker.');
  }
  if (!Array.isArray(plan.auditCriteria) || plan.auditCriteria.length < 1 || plan.auditCriteria.length > 8) {
    throw new Error('Rencana Unlid harus berisi 1 sampai 8 kriteria audit.');
  }

  const tasks = plan.tasks.map((item, index): DelegatedTask => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Tugas worker Unlid ke-${index + 1} tidak valid.`);
    }
    const task = item as Record<string, unknown>;
    if (
      typeof task.task !== 'string' ||
      !task.task.trim() ||
      task.task.length > 4000 ||
      typeof task.category !== 'string' ||
      !categories.has(task.category as TaskCategory) ||
      typeof task.agent !== 'string' ||
      !agents.has(task.agent as AgentRole)
    ) {
      throw new Error(`Tugas worker Unlid ke-${index + 1} memiliki isi, kategori, atau peran yang tidak valid.`);
    }
    return {
      task: task.task.trim(),
      category: task.category as TaskCategory,
      agent: task.agent as AgentRole
    };
  });

  const auditCriteria = plan.auditCriteria.map((criterion, index) => {
    if (typeof criterion !== 'string' || !criterion.trim() || criterion.length > 1000) {
      throw new Error(`Kriteria audit Unlid ke-${index + 1} tidak valid.`);
    }
    return criterion.trim();
  });

  return { tasks, auditCriteria };
}
