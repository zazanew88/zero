# ZERO OS Next-Gen Autonomous Upgrade Plan (Beyond Hermes)

Rencana pengembangan terstruktur untuk meningkatkan kecerdasan, otonomi eksekusi, memori jangka panjang, kemampuan multimodal, dan otomasi proaktif **ZERO OS** agar melampaui kapabilitas standar agen Hermes di desktop Windows maupun kanal messaging (Telegram & WhatsApp).

---

## Status Checklist Kemajuan Keseluruhan

### Pondasi yang Sudah Aktif (`Completed`)
- [x] **Desktop Transparent Overlay (Tauri v2):** Jendela transparan *always-on-top*, *selective click-through*, 12 state visual avatar, *crossfade*, dan drag-and-drop.
- [x] **Multi-Provider AI Failover:** Dukungan `@google/genai` (`gemini-4-hydrogen`) dengan failover otomatis ke FreeLLMAPI lokal (`:3001/v1` / `:31415/v1`, model virtual `auto` & `fusion`) serta auto-simpan konfigurasi ke `.env`.
- [x] **Auto-Orchestrator & Job Handler:** Klasifikasi intent tugas (`coding`, `reasoning`, `system_ops`, `creative`, `general`), pemecahan subtugas majemuk, dan pelacakan eksekusi (`JOB-*`).
- [x] **Komunikasi Suara Dua Arah:** Input suara (STT) untuk kendali avatar & perintah AI serta balasan suara (TTS) yang tersinkronisasi dengan animasi `speaking`.
- [x] **Omnichannel Messaging Hub:** Konsol Telegram Bot API (*Long-Polling* lokal + Webhook + `getMe` verify) dan WhatsApp Business Cloud API (Meta Graph v21.0 + HMAC verification).
- [x] **Release & Auto-Update:** Build bundle produksi, pipeline Windows `.exe` via GitHub Actions, dan pemeriksaan/instalasi pembaruan satu klik.

### Peningkatan Lanjutan (`Planned — Menunggu Persetujuan`)
- [ ] **Fase 1 — Autonomous ReAct Tool-Calling Engine:** Loop eksekusi mandiri multi-langkah (baca/tulis file, jalankan terminal, cek hasil, perbaiki otomatis) memakai `FunctionDeclaration` Gemini & OpenAI tool-calling FreeLLMAPI dengan gerbang izin terstruktur.
- [ ] **Fase 2 — Persistent Cross-Channel Long-Term Memory:** Penyimpanan fakta pengguna, konteks proyek, dan riwayat percakapan lintas sesi & lintas kanal (Desktop, Voice, Telegram, WhatsApp) dengan pencarian semantik `gemini-embedding-2` + indeks lokal.
- [ ] **Fase 3 — Proactive Scheduler & Event Triggers:** Penjadwal tugas cron/interval otomatis (ringkasan harian ke Telegram/WhatsApp, pemantauan repo/workspace, pengecekan update berkala) lengkap dengan UI manajemen jadwal.
- [ ] **Fase 4 — Multimodal Screen & Document Vision:** Analisis tangkapan layar (*screen snip*/gambar upload), diagram arsitektur, dan screenshot error langsung dari dashboard atau Telegram/WhatsApp dengan penjelasan suara & perbaikan kode otomatis.
- [ ] **Fase 5 — Modular Skill Registry & Web Grounding (MCP-Ready):** Integrasi pencarian web real-time (`googleSearch` + `urlContext` terverifikasi), pembacaan status Git lokal, serta registri tool/skill kustom yang bisa diaktifkan/nonaktifkan per agen.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Sebelum Fase 1–5 dieksekusi, harap tinjau tiga keputusan arsitektur berikut yang telah diberi nilai default paling aman untuk penggunaan desktop pribadi di Windows.

- **Keputusan 1 — Mode Eksekusi Tool Terminal & File pada ReAct Loop**:
  - *Default Direkomendasikan*: **Policy-Gated Autonomy** — operasi baca (`list_files`, `read_file`, `search_workspace`, `git_status`) berjalan otomatis, sedangkan operasi tulis/eksekusi (`write_file`, `run_terminal`) mematuhi toggle di tab **Permissions** serta memblokir perintah destruktif dan akses di luar direktori proyek/workspace.
- **Keputusan 2 — Media Penyimpanan Memori & Jadwal Lokal**:
  - *Default Direkomendasikan*: **Server-Side Persistent Store Lokal** (database/store lokal terstruktur di sisi server yang ter-gitignore, tanpa memerlukan server database eksternal tambahan agar aplikasi tetap ringan dijalankan di Windows `npm start` maupun `.exe`).
- **Keputusan 3 — Prioritas Urutan Pengerjaan**:
  - *Default Direkomendasikan*: Eksekusi berurutan **Fase 1 (ReAct Tools) → Fase 2 (Memory) → Fase 3 (Scheduler) → Fase 4 (Vision) → Fase 5 (Web Grounding & Skill Registry)**.

---

## 1. Overview & Core Concept

- **Apa yang Dilakukan**: Mengubah ZERO OS dari sekadar asisten tanya-jawab menjadi **agen otonom sejati** yang mampu mengeksekusi rangkaian tindakan nyata di komputer, mengingat preferensi serta konteks lintas platform (Desktop, Voice, Telegram, WhatsApp), bekerja proaktif sesuai jadwal, serta memahami konteks visual dari gambar/screenshot.
- **Target Pengguna**: Pengguna teknis, developer, dan kreator di Windows yang menginginkan asisten pribadi sekelas atau lebih canggih dari Hermes dengan antarmuka desktop visual dan kendali jarak jauh via Telegram/WhatsApp.
- **Nilai Utama**: Satu perintah kompleks (misalnya *"Cek error pada script di workspace, perbaiki, uji jalankan, lalu kirim ringkasannya ke Telegram"*) dapat diselesaikan penuh oleh ZERO dari awal hingga verifikasi akhir tanpa perlu salin-tempel manual.

---

## 2. User Experience & Visual Design

### Alur Pengguna Utama (Key User Flows)
1. **Autonomous Tool Trace di Command Center & Overlay**:
   - Saat user memberi tugas nyata, balasan menampilkan **Execution Step Trace** yang ringkas dan dapat diperluas (alat yang dipanggil, argumen aman, status sukses/gagal, serta ringkasan hasil) sementara avatar ZERO bertransisi halus `listening → processing → speaking → doneprocessing`.
2. **Memory & Context Console**:
   - Di dalam workspace, user dapat melihat daftar memori tersimpan (fakta proyek, preferensi bahasa/model, kontak favorit), mengedit/menghapus entri memori tertentu, serta mencari memori secara instan.
3. **Automation & Scheduler Workspace**:
   - Panel terstruktur untuk membuat tugas terjadwal (misal: setiap pukul 08:00 cek rilis repo atau jalankan script Python lalu laporkan ke Telegram/WhatsApp), mengaktifkan/menjeda jadwal, memicu *Run Now*, dan melihat log riwayat eksekusi.
4. **Visual Inspector (Screen & Image Analysis)**:
   - User dapat menempelkan gambar (`Ctrl+V` / unggah file / ambil cuplikan layar) langsung ke Command Center atau mengirim foto via Telegram Bot untuk dianalisis oleh Gemini multimodal.
5. **Skill & Tool Registry**:
   - Daftar toggle modular di UI yang memperlihatkan seluruh tool aktif (`Workspace File Ops`, `Safe Terminal`, `Memory Read/Write`, `Web Search Grounding`, `Channel Dispatch`, `Vision Analyzer`) dengan kontrol izin satu klik.

### Identitas Visual & Tata Letak
- **Aesthetic Direction**: Mempertahankan konsol operasi *Dark Slate Enterprise* (`#020617` kanvas utama, `#0F172A` panel struktural dengan border hairline `#1E293B`, dan aksen terfokus `cyan` / `emerald` / `sky`) dengan hierarki tipografi tegas dan *tabular numerals* (`tabular-nums`) untuk seluruh angka durasi, timestamp, dan ID job.
- **Disiplin Komponen**:
  - Elevasi datar satu tingkat (*no nested cards inside cards*); pemisahan konten memakai jarak antarbagian dan garis pemisah tipis.
  - Metadata menggunakan teks polos dengan pemisah `·` (tanpa tumpukan *pill badge* dekoratif atau titik berkedip palsu).
  - Kontrol navigasi tetap satu baris (*single-line*) dengan lebar desktop 1440px responsif.
- **Feedback & State Completeness**:
  - Setiap panel (Tool Trace, Memory Bank, Scheduler Jobs, Vision Dropzone, Skill Registry) wajib memiliki status *Populated*, *Empty* (dengan tombol aksi perdana), *Loading* (skeleton/spinner halus $\le 200\text{ms}$ feedback), dan *Error* dengan pesan penyebab yang jelas.

---

## 3. Key Product Decisions & Trade-Offs

- **Keputusan 1 — Hybrid Tool-Calling Engine (Gemini + FreeLLMAPI)**
  - *Pendekatan Dipilih*: Mendefinisikan registri tool terpadu yang otomatis diterjemahkan ke `FunctionDeclaration` (`@google/genai`) saat memakai Gemini dan ke format `tools` OpenAI-compatible saat failover ke FreeLLMAPI (dengan batas maksimum 6 iterasi ReAct per tugas agar tidak terjadi loop tak terbatas).
  - *Alasan*: Memastikan otonomi tool tetap berjalan meski kuota Gemini habis dan beralih ke FreeLLMAPI.
  - *Alternatif yang Ditolak*: Mengandalkan regex parsing teks biasa pada output model (rentan gagal dan sulit diaudit).

- **Keputusan 2 — Strategi Long-Term Memory Hybrid (Semantic + Keyword)**
  - *Pendekatan Dipilih*: Menyimpan entri memori terstruktur per kategori (`preference`, `project_fact`, `task_note`, `contact`) disertai vektor embedding dari `gemini-embedding-2` (bila API key Gemini tersedia) dan fallback pencarian *BM25/token scoring* lokal saat berjalan offline/FreeLLMAPI-only.
  - *Alasan*: Tetap berfungsi 100% di semua mode provider tanpa gagal ketika kunci embedding tidak tersedia.

- **Keputusan 3 — Keamanan Eksekusi Otonom & SSRF/Path Confinement**
  - *Pendekatan Dipilih*: Seluruh akses file dikunci ketat ke direktori `workspace` (pengecekan `path.resolve` + prefix batas direktori), eksekusi terminal memakai daftar larangan perintah berbahaya + batas waktu (*timeout*) + izin tab Permissions, dan pembacaan URL eksternal memakai validasi skema `https://` serta pemblokiran IP privat/loopback.
  - *Alasan*: Mencegah agen melakukan perubahan destruktif atau kebocoran data ketika menerima prompt dari kanal eksternal (Telegram/WhatsApp).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Diagram Arsitektur Sistem Terpadu

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    ZERO OS Presentation & Overlay                       │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────────────┐  │
│  │ Command +    │ │ Channels Hub │ │ Memory &     │ │ Avatar Overlay │  │
│  │ Vision Input │ │ (TG / WA)    │ │ Scheduler UI │ │ (Tauri + TTS)  │  │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └───────┬────────┘  │
└─────────┼────────────────┼────────────────┼─────────────────┼───────────┘
          │                │                │                 │
          ▼                ▼                ▼                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     ZERO Core Server Runtime                            │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │              ReAct Orchestrator & Safety Policy Gate              │  │
│  │   [Intent & Agent Router] ──► [Tool Loop (max 6 steps)]           │  │
│  │   [Context Assembler]     ◄── [Permission & Allowlist Guard]      │  │
│  └──────┬─────────────────┬──────────────────┬───────────────────────┘  │
│         │                 │                  │                          │
│         ▼                 ▼                  ▼                          │
│  ┌─────────────┐   ┌─────────────┐   ┌───────────────────────────────┐  │
│  │ AI Providers│   │ Tool & MCP  │   │ Persistent Store & Cron Loop  │  │
│  │ Gemini 4    │   │ Registry    │   │ - Long-Term Memory Index      │  │
│  │ + FreeLLMAPI│   │ - File Ops  │   │ - Scheduled Jobs & Run Logs   │  │
│  │ + Vision    │   │ - Terminal  │   │ - Cross-Channel Thread Links  │  │
│  │ + Search    │   │ - Channel   │   └───────────────────────────────┘  │
│  └─────────────┘   └─────────────┘                                      │
└─────────────────────────────────────────────────────────────────────────┘
```

### Model Data & Entitas Utama
- **`AgentStepTrace`**: Menyimpan urutan langkah ReAct pada tiap `AiJob` (`stepNumber`, `toolName`, `argsSummary`, `status`, `outputSummary`, `durationMs`).
- **`MemoryEntry`**: Menyimpan `id`, `category`, `content`, `sourceChannel` (`desktop` | `voice` | `telegram` | `whatsapp`), `tags`, `embedding` (opsional), `createdAt`, dan `lastAccessedAt`.
- **`ScheduledTask`**: Menyimpan `id`, `name`, `prompt`, `intervalMinutes` atau `cronTime`, `targetAgent`, `notifyChannel` (`none` | `telegram` | `whatsapp`), `notifyPeerId`, `enabled`, `lastRunAt`, `nextRunAt`, dan `lastStatus`.
- **`SkillDefinition`**: Menyimpan `id`, `name`, `description`, `permissionScope`, `enabled`, dan skema parameter tool.

### Pemetaan Interaksi & Siklus Eksekusi
1. **Prompt / Voice / Telegram / WhatsApp Masuk** → *Context Assembler* mengambil top-5 memori relevan + ringkasan percakapan terakhir → diserahkan ke *ReAct Orchestrator*.
2. **Tool Invocation Loop**: Model memilih `FunctionDeclaration` (mis. baca file workspace, simpan memori baru, cek status sistem, cari info web via `googleSearch`/`urlContext`, atau kirim pesan Telegram/WhatsApp) → server memvalidasi izin di `systemState.permissions` → menjalankan tool → mengirim `functionResponse` kembali ke model hingga menghasilkan jawaban final.
3. **Multimodal Vision Flow**: Gambar base64 (`image/png`, `image/jpeg`, `image/webp`) dari dashboard atau attachment bot dikirim ke endpoint server untuk dianalisis melalui `ai.models.generateContent` (`gemini-4-hydrogen`) dengan bagian `inlineData` + instruksi pengguna, lalu hasilnya ditampilkan sekaligus disuarakan oleh TTS bila Voice aktif.
4. **Proactive Scheduler Loop**: Timer server mengevaluasi `ScheduledTask` yang aktif setiap menit; saat jatuh tempo, tugas dijalankan lewat *ReAct Orchestrator* dan hasilnya dicatat ke log serta otomatis diteruskan ke Telegram/WhatsApp bila target notifikasi dikonfigurasi.
