# ZERO OS — Personal Laptop Assistant & Desktop Companion

<p align="center">
  <img src="public/assets/aistudio/zero-greeting_ef4c8ccc.png" alt="ZERO Desktop Companion" width="220" />
  <br>
  <strong>Autonomous AI Desktop Companion with Transparent Windows Overlay, Local File Integration & Multi-Agent Intelligence</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Avatar-3D_Anime_Physics-cyan" alt="Avatar" />
  <img src="https://img.shields.io/badge/Desktop-Tauri_v2_Overlay-blue" alt="Tauri" />
  <img src="https://img.shields.io/badge/AI-Gemini_+_Hermes_+_DeepAI-purple" alt="AI" />
  <img src="https://img.shields.io/badge/Router-FreeLLMAPI_(87_Providers)-emerald" alt="FreeLLMAPI" />
  <img src="https://img.shields.io/badge/Platform-Windows_10%2F11-blue" alt="Windows" />
</p>

---

## 🌟 Overview

**ZERO OS** adalah asisten laptop pribadi generasi baru yang menggabungkan kemampuan eksekusi sistem lokal (file workspace, terminal script, volume master) dengan **avatar robot anime interaktif (ZERO)** yang dapat terbang bebas di atas layar desktop Windows Anda secara *borderless*, transparan, dan *always-on-top* dengan *selective click-through*.

Didukung oleh arsitektur AI multi-agen dengan **Automatic Failover Router**:
- **ZERO Core AI (Gemini 4 & Llama 3.3)**: Kontrol sistem laptop, manajemen file lokal, dan perintah suara real-time.
- **Hermes Agent (Nous Hermes 3)**: Perencanaan tugas multi-langkah (*agentic workflow*) dan penalaran mendalam.
- **DeepAI Code (`deepai.org/chat/ai-code` / Qwen 2.5 Coder)**: Pembuatan kode presisi, debugging instan, dan refactoring lintas bahasa pemrograman.
- **FreeLLMAPI Multi-Provider Failover ([tashfeenahmed/freellmapi](https://github.com/tashfeenahmed/freellmapi))**: Menghubungkan 87 free AI provider dan 1,313 endpoints (~10.1 Miliar token/bulan) sebagai failover otomatis ketika API key Gemini habis atau rate-limited.

---

## ✨ Fitur Utama

### 1. 🤖 Avatar 3D Anime Floating Companion
- **Autonomous Waypoint Gliding:** ZERO melayang bebas dan menjelajahi seluruh sudut layar laptop secara mandiri menggunakan fisika *Linear Interpolation (Lerp)* yang halus.
- **Dynamic Banking Tilt & Thruster Glow:** Memiringkan badan secara aerodinamis saat berbelok ke kiri/kanan dan dilengkapi efek pendorong jet neon cyan di bawah kaki.
- **Double-Buffer Crossfade Layer:** Pergantian antar-ekspresi dilakukan dengan transisi crossfade 250ms tanpa kedipan patah (*no hard cuts*).
- **12 Visual States Lengkap:**
  - `spawn`: Animasi muncul dramatis (*scale-up* + *cyan burst glow*).
  - `greeting`: Pose melambaikan tangan menyapa.
  - `listening`: Tangan ke telinga dengan gelombang aura saat perintah suara aktif.
  - `loading`: Pose konsentrasi loading sirkuit.
  - `processing`: Otak hologram berputar saat AI sedang berpikir.
  - `speaking`: Gelombang suara aktif saat asisten menjawab.
  - `confused`: Pose tanda tanya saat input butuh klarifikasi.
  - `waiting`: Pose siaga siap menerima perintah.
  - `updating`: Halo sirkuit berputar saat konfigurasi diperbarui.
  - `sleep`: Mode tidur santai (tanda Zzz) otomatis setelah 45 detik tidak ada aktivitas.
  - `doneprocessing`: Tampil otomatis selama 1,8 detik dengan lencana hijau `COMPLETED` setelah tugas selesai.
  - `despawning`: Animasi menghilang lembut (*scale-down* + *fade-out*).

### 2. 🪟 Windows Desktop Transparent Overlay (Tauri v2)
- **Always-on-Top & Borderless:** ZERO mengambang di atas semua aplikasi Windows (desktop, browser, IDE, game) tanpa bingkai kotak.
- **Selective Click-Through:** 
  - Seluruh area layar di luar tubuh ZERO tembus pandang dan tembus klik (*click-through*), sehingga Anda dapat mengklik ikon desktop atau aplikasi di bawahnya tanpa terganggu.
  - Saat kursor mouse menyentuh ZERO atau menu dialognya, kendali mouse otomatis aktif sehingga ZERO dapat langsung diklik, diseret (*drag & drop*), atau diajak bicara.
- **Overlay Mode Toggle:** Tombol satu klik untuk menyembunyikan panel dashboard dan membiarkan ZERO melayang bebas di layar.

### 3. 💻 Integrasi Sistem & Laptop Workspace
- **Local File Workspace:** Membaca, mengedit, dan menyimpan file skrip di direktori lokal secara aman.
- **Terminal Execution:** Menjalankan perintah bash/cmd, skrip Python (`python3 hello_zero.py`), dan utilitas Node.js dengan output konsol real-time.
- **Audio & Telemetry Control:** Pengaturan master volume suara, gain mic, muting, serta monitor alokasi RAM dan penggunaan CPU.
- **Granular Security Permissions:** Panel kendali izin untuk Mikrofon, File System, Terminal Execution, dan Jaringan.

### 4. 🛡️ FreeLLMAPI Integration & Anti-Quota Failover Router
- **Zero API Key Blocker:** Memanfaatkan repositori open-source [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) untuk mengagregasi 87 provider AI gratis, 1,313 model endpoints, dan kuota ~10.1 Miliar token/bulan.
- **Automatic Fallback:** Ketika kuota Google Gemini habis atau terjadi rate limiting (`429 Too Many Requests`), server otomatis mengalihkan request ke router FreeLLMAPI lokal tanpa interupsi atau error ke pengguna.
- **Model Mapping & Virtual Routing Cerdas:**
  - `ZERO Core`: `gemini-4-hydrogen` -> `auto` (Smart Fallback Chain)
  - `Hermes Agent`: `gemini-4-hydrogen` -> `fusion` (Multi-Model Parallel Synthesis)
  - `DeepAI Code`: `gemini-4-hydrogen` -> `qwen/qwen-2.5-coder-32b-instruct` (otomatis fallback ke `auto`)
- **Provider Attribution Badge:** Setiap respon asisten menampilkan badge sumber perutean (`via Google Gemini` atau `via FreeLLMAPI`) beserta info Agent & Top Model.

### 5. 🧠 Auto-Orchestrator, Job Handler & Komunikasi Suara Dua Arah
- **Auto-Set Model Agent & Task Splitting:** Mengklasifikasikan intent prompt secara otomatis (`coding`, `reasoning`, `system_ops`, `creative`, `general`), memecah perintah majemuk multi-langkah, dan menetapkan agen (`ZERO Core`, `Hermes Agent`, `DeepAI Code`) beserta **Top Model** terbaik.
- **Live Job Handler:** Melacak setiap eksekusi (`JOB-*`) lengkap dengan status, pembagian subtugas, model yang dipakai, dan latensi di tab Permissions & AI Router.
- **Two-Way Voice (STT + TTS):** Mendengarkan perintah suara (*Speech Recognition* `id-ID`) untuk kontrol gerak avatar maupun tanya-jawab AI, lalu menjawab balik menggunakan suara (*Text-to-Speech*) yang tersinkronisasi dengan animasi `speaking` avatar.

### 6. 💬 Multi-Session Omnichannel Messaging Hub (Telegram Bot API & WhatsApp Cloud API)
- **Multi-Session Telegram Bot API (Concurrent Long-Polling + Webhook):** Tambah dan jalankan banyak bot Telegram secara paralel dari satu konsol, masing-masing dengan label, token `@BotFather`, agen default, allowlist Chat ID, secret webhook per-session (`/api/channels/telegram/webhook/:sessionId`), verifikasi `getMe`, perintah cepat (`/start`, `/status`, `/agent hermes`, `/agent code`), serta dukungan analisis foto/screenshot.
- **Multi-Session WhatsApp Business Cloud API (Meta Graph v21.0):** Kelola multi-nomor WhatsApp Bisnis resmi lengkap dengan verifikasi nomor, handshake webhook (`hub.verify_token`), validasi signature HMAC-SHA256 (`X-Hub-Signature-256`) per session, routing otomatis via `phone_number_id`, dan allowlist nomor E.164.
- **Live Console & AI Dispatch:** Kelola direktori percakapan lintas session, filter pesan per bot atau nomor WhatsApp, dan kirim pesan langsung atau via **ZERO Auto-Orchestrator** dengan pilihan session pengirim.
- **Hermes 24/7 Piggyback Bridge (`~/.hermes/`):** Pasang Event Hook (`zero-piggyback` pada `gateway:startup` & `agent:end`) dan Plugin (`zero-bridge`) agar ZERO OS otomatis ikut menyala 24/7 bersama daemon `hermes gateway`, menumpang sesi WhatsApp Baileys/Telegram Hermes, dan membiarkan Hermes mendelegasikan tugas langsung ke multi-agent & multi-session ZERO OS.

### 7. ⚡ Autonomy Engine (ReAct Tools, Cross-Channel Memory, Scheduler, Vision & Web Grounding)
- **Autonomous ReAct Tool-Calling Engine:** Loop eksekusi multi-langkah mandiri (hingga 6 langkah) dengan dukungan native Gemini `FunctionDeclaration` maupun OpenAI `tools` di FreeLLMAPI, lengkap dengan **Execution Step Trace** yang dapat diperluas di Command Center.
- **Persistent Cross-Channel Long-Term Memory:** Menyimpan preferensi pengguna, fakta proyek, catatan tugas, dan kontak secara persisten (`.zero_data/zero_store.json`) dengan pencarian vektor `gemini-embedding-2` + *lexical fallback*, lalu otomatis disuntikkan ke sesi Desktop, Voice, Telegram, WhatsApp, dan Scheduler.
- **Proactive Task Scheduler:** Jadwalkan tugas berulang dengan interval menit, target agen pilihan, log eksekusi historis, dan pengiriman laporan otomatis ke Telegram atau WhatsApp.
- **Multimodal Vision & Screenshot Analysis:** Paste (`Ctrl+V`) atau unggah gambar (`PNG`, `JPEG`, `WEBP`) di Command Center — atau kirim foto langsung lewat Telegram — untuk dianalisis secara visual menggunakan `gemini-4-hydrogen` / FreeLLMAPI Vision.
- **Modular Skill Registry & Live Web Grounding:** Aktif/nonaktifkan modul skill secara granular (`workspace_files`, `safe_terminal`, `long_term_memory`, `web_search_grounding`, `url_inspector`, `channel_dispatch`) dengan proteksi SSRF untuk pembacaan URL publik dan sitasi Google Search grounding.

---

## 🛠️ Tech Stack

- **Desktop Shell:** [Tauri v2](https://v2.tauri.app/) (Rust)
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion
- **Backend Service:** Express.js, Node.js (`server.ts`)
- **AI Engine & Router:**
  - `@google/genai` (Google Gemini 4 Native SDK)
  - [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) (OpenAI-compatible Multi-Provider Router)
- **Asset Processing:** HTML5 Canvas BFS Flood-fill & ImageMagick

---

## 🚀 Panduan Instalasi & Menjalankan

### Persyaratan Sistem
- **Node.js** >= 18.x ([Download](https://nodejs.org/))
- **Rust Toolchain** & Cargo ([Download via rustup](https://rustup.rs/))
- **Sistem Operasi:** Windows 10 / 11 (64-bit)

### 1. Clone Repository
```bash
git clone https://github.com/zazanew88/zero.git
cd zero
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Konfigurasi Environment Variable
Salin `.env.example` ke `.env`:
```bash
cp .env.example .env
```
Isi konfigurasi di file `.env`:
- `GEMINI_API_KEY`: Kunci API Google Gemini (opsional jika menggunakan FreeLLMAPI).
- `FREELLMAPI_BASE_URL`:
  - Server / Docker (default): `http://localhost:3001/v1`
  - Windows Desktop App (Microsoft Store): `http://127.0.0.1:31415/v1`
- `FREELLMAPI_API_KEY`: **Unified API Key** (format `freellmapi-...`) yang disalin dari halaman **Keys** di dashboard FreeLLMAPI.
- `FREELLMAPI_MODEL`: Gunakan `auto` (smart chain routing) atau `fusion` (multi-model synthesis).

### 4. (Rekomendasi) Menjalankan FreeLLMAPI Router Lokal
Untuk mendapatkan kuota AI tanpa batas (~10.1 Miliar token/bulan dari 87 provider gratis), pilih salah satu cara berikut sesuai sistem Anda:

**Opsi A — Windows Desktop App (Termudah di Windows 10/11):**
1. Install **FreeLLMAPI** dari Microsoft Store (atau installer `.exe` dari [GitHub Releases](https://github.com/tashfeenahmed/freellmapi/releases/latest)).
2. Buka aplikasi -> masuk halaman **Keys**, tambahkan API key gratis Anda (Groq, Google, OpenRouter, Cloudflare, dll.), lalu salin **Unified API Key** (`freellmapi-...`).
3. Desktop App berjalan di `http://127.0.0.1:31415/v1`. Klik tombol **Auto-Detect Local** di tab Permissions untuk mendeteksi endpoint aktif dan **menyimpan otomatis `FREELLMAPI_BASE_URL` & `FREELLMAPI_MODEL` ke file `.env` lokal** tanpa salah ketik.

**Opsi B — Docker / Server One-Liner (Linux, macOS, WSL):**
```bash
curl -fsSL https://freellmapi.co/install.sh | bash
```
Buka dashboard di `http://localhost:3001`, tambahkan key provider di halaman **Keys**, lalu salin **Unified API Key** (`freellmapi-...`) ke `.env`. Router otomatis melayani endpoint OpenAI-compatible di `http://localhost:3001/v1`.

### 5. (Opsional) Batch Konversi Aset Transparan
Jika Anda menambahkan gambar JPG baru ke `/public/assets/aistudio/`:
```bash
npm run convert-assets
```

### 6. Menjalankan Aplikasi

#### A. Mode Web Dev Server:
```bash
npm run dev
```
Buka browser di `http://localhost:3000`.

#### B. Mode Desktop Overlay Windows (Tauri Dev):
```bash
npm run tauri dev
```
*ZERO akan langsung terbang melayang transparan di atas desktop Windows Anda.*

#### C. Build Release Production Bundle & Auto-Update:
```bash
npm run build:release
npm start
```
Perintah `npm run build:release` menghasilkan frontend production (`dist/`), arsip rilis (`release/zero-os-v<version>-bundle.tar.gz`), serta manifest (`release/latest.json`).

ZERO OS juga memiliki sistem **Auto-Update & Release Status** bawaan di tab **Permissions** yang otomatis mengecek rilis terbaru dari GitHub (`zazanew88/zero`) dan mendukung pembaruan satu klik (**Update Now**).

#### D. Build Installer `.exe` Windows (Lokal & GitHub Actions):
```bash
npm run tauri build
```
Build desktop akan menyiapkan frontend, backend API, dan runtime Node.js yang dipaketkan bersama installer. Backend dijalankan otomatis saat aplikasi dibuka dan dimatikan saat aplikasi ditutup; data runtime disimpan di direktori data aplikasi pengguna. File installer siap pakai akan dihasilkan di folder `src-tauri/target/release/bundle/nsis/` atau `src-tauri/target/release/zero.exe`. Setiap push tag `v*` ke GitHub juga otomatis memicu workflow `.github/workflows/release.yml` untuk membangun installer `.exe` / `.msi` Windows secara otomatis dan mengunggahnya ke GitHub Releases.

---

## 📁 Struktur Direktori Proyek

```text
zero/
├── public/
│   └── assets/
│       └── aistudio/
│           ├── zero-*.png               # Aset PNG transparan 32-bit bersih
│           └── zero-*.jpg               # Aset JPG asli
├── scripts/
│   └── convert_assets.mjs               # Skrip flood-fill background removal
├── src/
│   ├── components/
│   │   └── FloatingAvatar.tsx           # Avatar 3D anime, crossfade, & click-through
│   ├── App.tsx                          # Workspace Dashboard & Overlay Mode Controller
│   ├── index.css                        # Transparansi window & keyframes animasi
│   └── main.tsx
├── src-tauri/
│   ├── capabilities/
│   │   └── default.json                 # Tauri v2 window permissions
│   ├── src/
│   │   └── main.rs                      # Rust desktop entry point
│   ├── build.rs
│   ├── Cargo.toml                       # Konfigurasi Rust
│   └── tauri.conf.json                  # Konfigurasi desktop transparent overlay
├── workspace/                           # Direktori file lokal dan skrip otomasi
├── package.json
├── server.ts                            # Full-stack backend API & AI proxy
└── tsconfig.json
```

---

## 🎮 Kontrol & Interaksi

| Aksi | Perilaku ZERO |
| :--- | :--- |
| **Klik Karakter ZERO** | Membuka menu aksi, mengubah ekspresi pose secara acak, dan mengeluarkan balon dialog (*speech bubble*). |
| **Klik & Drag Mouse** | Menyeret ZERO ke posisi mana pun di layar; saat dilepas ZERO akan melanjutkan rute terbangnya. |
| **Hover Kursor Mouse** | Mengaktifkan interaktivitas mouse (menonaktifkan *click-through*). |
| **Tombol Voice Wake** | Mengaktifkan mikrofon dan mengubah ZERO ke mode `listening`. |
| **Mode Inaktivitas (45s)** | ZERO otomatis tertidur santai dalam mode `sleep` (Zzz). |
| **Overlay Mode** | Menyembunyikan dashboard workspace dan membiarkan ZERO meluncur bebas di layar monitor. |

---

## 📄 Lisensi
Distributed under the Apache-2.0 License.
