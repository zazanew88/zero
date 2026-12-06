# Roadmap Peningkatan Lanjutan — ZERO OS Next-Gen Architecture

Dokumen ini merangkum daftar peningkatan lanjutan yang dapat membawa **ZERO OS** melampaui kapabilitas asisten AI desktop dan omnichannel standar (seperti Hermes), berfokus pada kontrol sistem Windows native, protokol standar industri (MCP), suara real-time latensi rendah, kolaborasi multi-agen, dan keamanan tingkat produksi.

---

## Ringkasan Status Saat Ini (Sudah Terpasang)

- [x] **Transparent Desktop Overlay (Tauri v2):** Avatar melayang *always-on-top* dengan *selective click-through*.
- [x] **Multi-Agent + Anti-Quota Failover:** Auto-orchestrator (`ZERO Core`, `Hermes Agent`, `DeepAI Code`) dengan failover ke FreeLLMAPI.
- [x] **Omnichannel Messaging Hub:** Telegram Bot API (Long-Polling + Webhook + Foto) & WhatsApp Business Cloud API (Meta Graph v21.0).
- [x] **Autonomous ReAct Engine:** Eksekusi tool multi-langkah (max 6 step) dengan *Execution Step Trace*.
- [x] **Cross-Channel Long-Term Memory:** Penyimpanan persisten lintas kanal dengan `gemini-embedding-2` + *lexical fallback*.
- [x] **Proactive Scheduler & Multimodal Vision:** Jadwal tugas otomatis di latar belakang + analisis gambar/screenshot (`PNG`/`JPEG`/`WEBP`) & Google Search grounding.

---

## Peningkatan Lanjutan yang Direkomendasikan

### Fase 6 — Native Windows OS Integration (Rust / Tauri v2)
Menghubungkan otak AI langsung ke sistem operasi Windows tanpa bergantung pada browser:

- [ ] **One-Click Live Screen Context (`xcap` / Rust):** Perintah seperti *"lihat layar saya dan bantu perbaiki error ini"* otomatis mengambil screenshot monitor aktif dari Rust, mengirimnya ke `/api/vision/analyze`, lalu menampilkan solusi + suara TTS.
- [ ] **Global Hotkey & System Tray Mode:** Pintasan keyboard global (mis. `Ctrl+Shift+Z`) untuk membangunkan ZERO dari aplikasi apa pun, serta ikon System Tray Windows agar ZERO tetap siaga di latar belakang saat jendela utama ditutup.
- [ ] **Native Audio & App Launcher Control:** Binding Rust ke Windows `CoreAudio` untuk mengatur master volume laptop sungguhan (bukan hanya state web), membuka aplikasi/URL lokal dari allowlist, dan membaca status baterai/CPU/RAM nyata via crate `sysinfo`.
- [ ] **Clipboard Monitor Opsional:** Mendeteksi otomatis saat pengguna menyalin *stacktrace* error atau kode panjang dan menawarkan tombol cepat *"Analisis Clipboard dengan DeepAI Code"*.

---

### Fase 7 — MCP (Model Context Protocol) Client & Interactive Approval
Menjadikan ZERO OS kompatibel penuh dengan ekosistem tool open-source global:

- [ ] **MCP Server Host (Stdio & Streamable HTTP/SSE):** Antarmuka untuk menambahkan server MCP eksternal (GitHub, PostgreSQL, Notion, Google Drive, Docker, Figma) lewat konfigurasi JSON di tab **Autonomy → Skills**.
- [ ] **Interactive Human-in-the-Loop Approval:** Modal konfirmasi real-time sebelum mengeksekusi aksi berisiko tinggi (seperti menimpa file penting, menjalankan perintah terminal baru, atau mengirim pesan massal ke WhatsApp/Telegram) dengan opsi **Izinkan Sekali** atau **Selalu Izinkan di Sesi Ini**.
- [ ] **Execution Sandbox Isolation:** Menjalankan skrip Python/Node agen di kontainer ringan atau direktori *staging* sementara sebelum hasil final disetujui masuk ke workspace utama.

---

### Fase 8 — Real-Time Duplex Voice (Gemini Live API + Local Wake Word)
Mengubah komunikasi suara dari *turn-based* menjadi percakapan dua arah yang sangat natural:

- [ ] **Gemini Live API Bidirectional Audio Stream:** Koneksi WebSocket audio dua arah agar ZERO dapat mendengar dan merespons dengan latensi sub-detik, termasuk kemampuan memotong pembicaraan (*barge-in*) saat pengguna mulai berbicara.
- [ ] **Always-On Offline Wake-Word (`Silero VAD` + Keyword Spotting di Rust):** Mendeteksi panggilan *"Hey ZERO"* secara lokal di CPU tanpa mengirim audio ke cloud sebelum kata pemicu terucap.
- [ ] **Omnichannel Voice Note:** Mendukung pesan suara masuk (`.ogg` / `.opus`) dari Telegram dan WhatsApp untuk langsung ditranskripsi oleh Gemini dan dibalas balik sebagai teks maupun *voice note*.

---

### Fase 9 — Multi-Agent Swarm & Critic Verification Loop
Meningkatkan kualitas output untuk tugas teknik dan riset kompleks:

- [ ] **Autonomous Critic / Reviewer Pattern:** Untuk tugas kategori `coding` atau `reasoning`, output awal `DeepAI Code` otomatis diaudit oleh `Hermes Agent` (memeriksa bug logika, keamanan, dan *edge case*) sebelum hasil final disajikan ke pengguna.
- [ ] **Parallel DAG Subtask Execution:** Menjalankan subtugas yang tidak saling bergantung secara paralel (`Promise.all`) alih-alih berurutan, memangkas total waktu tunggu untuk permintaan majemuk.
- [ ] **Shared Working Memory Scratchpad:** Ruang konteks bersama antar-agen dalam satu `JOB-*` agar agen kedua dapat membaca temuan tool agen pertama tanpa mengulang pemanggilan API.

---

### Fase 10 — Local RAG Knowledge Base (SQLite Vector + Document Ingestion)
Membuat ZERO memahami seluruh dokumen pribadi dan repositori kode pengguna:

- [ ] **Upgrade Storage ke SQLite (`better-sqlite3` + Vector Index):** Menggantikan penyimpanan JSON flat untuk mendukung puluhan ribu entri memori dan pencarian *hybrid semantic + BM25* di bawah 20ms.
- [ ] **Drag & Drop Document & Repo Indexing:** Unggah PDF, DOCX, CSV, Markdown, atau tautkan folder proyek lokal agar dipecah (*chunking*), dihitung vektornya dengan `gemini-embedding-2`, dan bisa ditanyakan kapan saja lengkap dengan nomor halaman/nama file sumber.
- [ ] **Auto-Memory Distillation & Compaction:** Tugas terjadwal berkala yang merangkum memori harian menjadi fakta profil jangka panjang agar konteks prompt tetap ringkas dan relevan.

---

### Fase 11 — Headless Browser Automation & Security Hardening
Memberikan "tangan" untuk berinteraksi dengan web modern sekaligus memperketat perlindungan rahasia:

- [ ] **Playwright / CDP Controlled Browser Tool:** Mengizinkan ZERO membuka halaman SPA dinamis yang membutuhkan JavaScript, mengambil screenshot halaman web, atau memantau perubahan harga/status dashboard dengan *domain allowlist* ketat.
- [ ] **OS Keychain / Windows DPAPI Secret Vault:** Memindahkan penyimpanan token sensitif (Telegram Bot Token, WhatsApp Access Token, API Keys) dari file `.env` teks biasa ke Windows Credential Manager / `tauri-plugin-stronghold` terenkripsi.
- [ ] **Signed Audit Trail & Rate Limiter:** Catatan log terstruktur (siapa memanggil tool apa, dari kanal mana, hasil & durasi) serta pembatas frekuensi otomatis untuk mencegah *loop* tool tak terduga atau spam ke WhatsApp/Telegram.
