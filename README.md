# ZERO OS — Personal Laptop Assistant & Desktop Companion

<p align="center">
  <img src="public/assets/aistudio/zero-greeting_ef4c8ccc.png" alt="ZERO Desktop Companion" width="220" />
  <br>
  <strong>Autonomous AI Desktop Companion with Transparent Windows Overlay, Local File Integration & Multi-Agent Intelligence</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Avatar-3D_Anime_Physics-cyan" alt="Avatar" />
  <img src="https://img.shields.io/badge/Desktop-Tauri_v2_Overlay-blue" alt="Tauri" />
  <img src="https://img.shields.io/badge/AI-FreeLLMAPI_+_Unlid-purple" alt="AI providers" />
  <img src="https://img.shields.io/badge/Workers-FreeLLMAPI-emerald" alt="FreeLLMAPI workers" />
  <img src="https://img.shields.io/badge/Platform-Windows_10%2F11-blue" alt="Windows" />
</p>

---

## 🌟 Overview

**ZERO OS** adalah asisten laptop pribadi generasi baru yang menggabungkan kemampuan eksekusi sistem lokal (file workspace, terminal script, volume master) dengan **avatar robot anime interaktif (ZERO)** yang dapat terbang bebas di atas layar desktop Windows Anda secara *borderless*, transparan, dan *always-on-top* dengan *selective click-through*.

Didukung arsitektur AI multi-agen dengan routing peran yang tetap:
- **FreeLLMAPI ON (default)**: Menangani percakapan teks, voice, gambar yang didukung upstream, worker, dan auditor tanpa memanggil Unlid atau Gemini untuk percakapan biasa.
- **FreeLLMAPI OFF**: Mengalihkan chat teks, compiler brief, worker, dan auditor ke NVIDIA Build / Nemotron hosted. Input gambar belum didukung pada mode ini; tidak ada fallback provider otomatis.
- **Unlid.ai sebagai task leader**: Dipanggil maksimal satu kali per tugas untuk menyusun rencana worker dan kriteria audit; model default `glm-5.3-flash-uncensored`.
- **Provider eksekusi untuk worker dan auditor**: Worker menjalankan tugas dengan skill/tool ZERO yang aktif; provider aktif mengaudit bukti dan menyusun jawaban akhir. Kegagalan tidak memicu fallback provider.
- **Google Gemini**: Tersedia untuk tes koneksi dan fitur khusus yang memang memerlukannya, bukan sebagai fallback chat atau task.
- **Hermes Agent ZERO**: Peran reasoning dan arsitektur yang diterapkan melalui provider yang ditugaskan ZERO. Ini bukan jaminan request memakai model atau daemon Hermes eksternal.
- **DeepAI Code (`deepai.org/chat/ai-code` / Qwen 2.5 Coder)**: Pembuatan kode presisi, debugging instan, dan refactoring lintas bahasa pemrograman.
- **FreeLLMAPI ([tashfeenahmed/freellmapi](https://github.com/tashfeenahmed/freellmapi))**: Menangani percakapan sekaligus worker dan auditor untuk pekerjaan yang didelegasikan.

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

### 4. 🛡️ FreeLLMAPI Integration & Task Routing
- ZERO mengirim request ke router OpenAI-compatible [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi). Jumlah model, provider aktif, kuota, dan ketersediaan berubah mengikuti upstream FreeLLMAPI dan kebijakan masing-masing provider.
- **Conversation Routing:** Chat, voice, dan image conversation menggunakan FreeLLMAPI langsung.
- **Task Routing:** FreeLLMAPI menyusun brief; Unlid dipanggil maksimal satu kali untuk rencana worker dan kriteria audit; worker serta auditor memakai FreeLLMAPI. Kegagalan dilaporkan tanpa beralih ke provider lain.
- **Model Mapping:** Model FreeLLMAPI dapat dikonfigurasi per kategori (`coding`, `reasoning`, `system_ops`, `creative`, `general`); worker yang gagal model spesifik dapat mencoba virtual model `auto` pada provider FreeLLMAPI yang sama.
- **Gemini:** Tersedia untuk tes koneksi dan fitur khusus. Bukan fallback percakapan atau task.
- **Hermes Agent ZERO:** Peran reasoning dan arsitektur yang diterapkan melalui provider yang ditugaskan ZERO; bukan provider Hermes Bridge.
- **Provider Attribution Badge:** Setiap respon asisten menampilkan badge sumber perutean (`via Google Gemini` atau `via FreeLLMAPI`) beserta info Agent & Top Model.

### 5. 🧠 Auto-Orchestrator, Job Handler & Komunikasi Suara Dua Arah
- **Auto-Set Model Agent & Task Routing:** Menjaga percakapan tetap di FreeLLMAPI; mengklasifikasikan task (`coding`, `reasoning`, `system_ops`, `creative`, `general`), meminta rencana Unlid satu kali, lalu menjalankan worker dan audit FreeLLMAPI.
- **Live Job Handler:** Melacak setiap eksekusi (`JOB-*`) lengkap dengan status, pembagian subtugas, model yang dipakai, dan latensi di tab Permissions & AI Router.
- **Two-Way Voice (STT + TTS):** Mendukung perintah desktop lokal dan percakapan AI berkelanjutan. Wake phrase desktop memakai model Whisper multibahasa lokal; Web Speech dapat dipakai pada browser yang mendukungnya. TTS memilih suara Windows berbahasa Indonesia jika tersedia, lalu memakai suara Windows default sebagai fallback.
- **ZERO ONLINE Wake:** Task per-user menjaga listener mikrofon aktif setelah login. Ucapkan “ZERO ONLINE” untuk membuka/menampilkan ZERO; audio ditranskripsi lokal dan teks perintah dikirim ke provider ZERO yang dikonfigurasi.

### 6. 💬 Multi-Session Omnichannel Messaging Hub (Telegram Bot API & WhatsApp Cloud API)
- **Multi-Session Telegram Bot API:** Kelola beberapa bot dengan konfigurasi terpisah, allowlist Chat ID, webhook ber-secret per session (`/api/channels/telegram/webhook/:sessionId`), verifikasi `getMe`, polling, dan dukungan analisis foto/screenshot.
- **Multi-Session WhatsApp Business Cloud API (Meta Graph v21.0):** Kelola multi-nomor WhatsApp Bisnis resmi lengkap dengan verifikasi nomor, handshake webhook (`hub.verify_token`), validasi signature HMAC-SHA256 (`X-Hub-Signature-256`) per session, routing otomatis via `phone_number_id`, dan allowlist nomor E.164.
- **Live Console & AI Dispatch:** Kelola direktori percakapan lintas session, filter pesan per bot atau nomor WhatsApp, dan kirim pesan langsung atau via **ZERO Auto-Orchestrator** dengan pilihan session pengirim.
- **Secret & antrean aman:** Token, webhook secret, dan API key dipisahkan dari `zero_store.json`; legacy secret di `.env` dimigrasikan saat startup. Penghapusan session yang punya antrean/dead-letter meminta konfirmasi sebelum membuang event tersebut.
- **Hermes Bridge (`~/.hermes/`):** Memasang hook lifecycle/telemetry serta plugin delegasi eksplisit. Hook dapat mencoba auto-start ZERO saat Gateway Hermes mulai, tetapi tidak menyediakan supervisor/restart loop 24/7 dan tidak mengambil alih sesi WhatsApp Baileys/Telegram milik Hermes. Bot channel native ZERO berjalan melalui konfigurasi session ZERO.

### 7. ⚡ Autonomy Engine (ReAct Tools, Cross-Channel Memory, Scheduler, Vision & Web Grounding)
- **Autonomous ReAct Tool-Calling Engine:** Loop eksekusi multi-langkah mandiri (hingga 6 langkah) dengan dukungan native Gemini `FunctionDeclaration` maupun OpenAI `tools` di FreeLLMAPI, lengkap dengan **Execution Step Trace** yang dapat diperluas di Command Center.
- **Persistent Cross-Channel Long-Term Memory:** Menyimpan preferensi pengguna, fakta proyek, catatan tugas, dan kontak secara persisten (`.zero_data/zero_store.json`) dengan pencarian vektor `gemini-embedding-2` + *lexical fallback*, lalu otomatis disuntikkan ke sesi Desktop, Voice, Telegram, WhatsApp, dan Scheduler.
- **Proactive Task Scheduler:** Jadwalkan tugas berulang dengan interval menit, target agen pilihan, log eksekusi historis, dan pengiriman laporan otomatis ke Telegram atau WhatsApp.
- **Multimodal Vision & Screenshot Analysis:** Paste (`Ctrl+V`) atau unggah gambar (`PNG`, `JPEG`, `WEBP`) di Command Center — atau kirim foto langsung lewat Telegram — untuk dianalisis secara visual menggunakan `gemini-flash-latest` / FreeLLMAPI Vision.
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
- **Microsoft Visual C++ Redistributable x64** untuk runtime native Whisper ([Download resmi Microsoft](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist))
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

### 3. Konfigurasi Provider AI
Provider, endpoint, model utama, key, dan model FreeLLMAPI per kategori dapat diatur dari **Settings > Permissions & AI Router**. Key tidak ditampilkan kembali setelah disimpan. Untuk konfigurasi awal deployment, backend juga membaca:
- `UNLID_BASE_URL` (default `https://api.unlid.ai/v1`) dan `UNLID_MODEL` (default `glm-5.3-flash-uncensored`).
- `FREELLMAPI_BASE_URL`:
  - Server / Docker (default): `http://localhost:3001/v1`
  - Windows Desktop App (Microsoft Store): `http://127.0.0.1:31415/v1`
- `UNLID_API_KEY`, `GEMINI_API_KEY`, `FREELLMAPI_API_KEY`, `NVIDIA_API_KEY`: variabel key lama/deployment. Saat startup, key yang tersedia dimigrasikan ke protected storage; di Windows, penyimpanan memakai DPAPI. Untuk FreeLLMAPI, gunakan **Unified API Key** dari halaman **Keys** FreeLLMAPI. Pengaturan lewat UI disarankan.
- Sakelar **FreeLLMAPI ON/OFF** berada di panel provider. OFF membutuhkan NVIDIA API key yang valid; NVIDIA memakai `nvidia/nemotron-3.5-lightning-30b-a3b`.
- `FREELLMAPI_MODEL` bukan konfigurasi model utama ZERO. Model percakapan dan worker FreeLLMAPI dipilih per kategori di UI.

**Pemisahan key FreeLLMAPI:** key Google/Groq/provider lain dimasukkan ke halaman **Keys** di aplikasi FreeLLMAPI. Setelah itu salin **Unified API Key** FreeLLMAPI (`freellmapi-…`) dari header halaman Keys atau menu tray **Copy Key**, lalu simpan hanya pada kartu **FreeLLMAPI** di ZERO. Jangan masukkan key Google langsung ke kartu FreeLLMAPI di ZERO.

### 4. (Rekomendasi) Menjalankan FreeLLMAPI Router Lokal
FreeLLMAPI dapat merutekan request ke provider/model yang dikonfigurasi. Setiap provider dapat memiliki kuota, batas rate, dan ketersediaan tersendiri; agregasi router tidak menjamin kuota tanpa batas.

**Opsi A — Windows Desktop App (Termudah di Windows 10/11):**
1. Install **FreeLLMAPI** dari Microsoft Store (atau installer `.exe` dari [GitHub Releases](https://github.com/tashfeenahmed/freellmapi/releases/latest)).
2. Buka aplikasi -> masuk halaman **Keys**, tambahkan API key gratis Anda (Groq, Google, OpenRouter, Cloudflare, dll.), lalu salin **Unified API Key** (`freellmapi-...`).
3. Desktop App berjalan di `http://127.0.0.1:31415/v1`. Klik **Auto-Detect Local** di tab Permissions untuk mendeteksi endpoint. URL yang terdeteksi disimpan ke konfigurasi provider ZERO di `.zero_data/provider_config.json`.

**Opsi B — Docker / Server One-Liner (Linux, macOS, WSL):**
```bash
curl -fsSL https://freellmapi.co/install.sh | bash
```
Buka dashboard di `http://localhost:3001`, tambahkan key provider di halaman **Keys**, lalu salin **Unified API Key** (`freellmapi-...`) ke panel AI Router ZERO. Router otomatis melayani endpoint OpenAI-compatible di `http://localhost:3001/v1`.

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

#### C. ZERO Core otomatis berjalan saat boot Windows
Backend desktop berjalan terpisah dari jendela Tauri. Untuk menjalankannya tanpa harus membuka UI dan memulihkannya setelah proses gagal:
1. Buka tab **Permissions & AI Router**.
2. Pada panel **ZERO Core**, pilih **Install startup task** dan setujui prompt UAC. Task Scheduler mendaftarkan task `ZERO Core` untuk berjalan sebagai `SYSTEM` saat boot, dengan restart-on-failure.
3. Tutup jendela ZERO untuk menutup UI saja; task/Core tetap berjalan. Gunakan **Remove startup task** untuk menghapus task boot. Penghapusan task tidak menghapus konfigurasi maupun data.

Runtime dan data desktop berada di `%APPDATA%\com.zero.assistant\desktop-runtime`; secret disimpan di `.zero_data` dan dilindungi DPAPI Windows. API Core lokal memakai token autentikasi yang juga tersimpan di data directory. Fitur startup task hanya tersedia pada Windows; reboot/recovery dan operasi jangka panjang tetap perlu diuji pada mesin target.

Untuk wake word, aktifkan **ZERO ONLINE Wake** di tab **Permissions & AI Router**. Task `ZERO Voice Wake` berjalan hanya pada sesi pengguna yang login dan listener tetap aktif selama fitur diaktifkan. Unduhan model pertama sekitar 466 MB dan disimpan di `.zero_data\voice\ggml-small.bin`; transkripsi audio berjalan lokal, sementara teks dan jawaban tetap memakai provider ZERO. Ucapkan “berhenti” atau matikan fitur suara untuk menjeda percakapan. Jika suara TTS Indonesia belum terpasang di Windows, ZERO memakai suara default Windows. Build desktop Windows memerlukan **.NET 10 SDK**; installer hasil build tidak memerlukan SDK.

#### D. Build Release Production Bundle & Auto-Update:
```bash
npm run build:release
npm start
```
Perintah `npm run build:release` menghasilkan frontend production (`dist/`), arsip rilis (`release/zero-os-v<version>-bundle.tar.gz`), serta manifest (`release/latest.json`).

ZERO OS juga memiliki sistem **Auto-Update & Release Status** bawaan di tab **Permissions** yang otomatis mengecek rilis terbaru dari GitHub (`zazanew88/zero`) dan mendukung pembaruan satu klik (**Update Now**).

#### E. Build Installer `.exe` Windows (Lokal & GitHub Actions):
```bash
npm run tauri build
```
Build desktop menyiapkan frontend, backend API, runtime Node.js, dan helper voice lokal sebelum resource dimasukkan ke installer. ZERO Core dapat berjalan terpisah dari UI melalui task `ZERO Core`; menutup jendela tidak menghentikan task tersebut. Runtime aktif dan data pengguna berada di direktori data aplikasi. Installer siap pakai dihasilkan di `src-tauri/target/release/bundle/nsis/` atau `src-tauri/target/release/zero.exe`. Setiap push tag `v*` ke GitHub memicu workflow `.github/workflows/release.yml` untuk membangun dan mengunggah installer `.exe` / `.msi`.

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
