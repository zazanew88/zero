# Audit Sistem Konfigurasi ZERO dan FreeLLMAPI

## Ringkasan

Integrasi ZERO dengan FreeLLMAPI menggunakan pola yang tepat: ZERO menjalankan backend lokalnya sendiri, lalu backend itu mengirim permintaan ke endpoint OpenAI-compatible FreeLLMAPI. Port `3000` adalah milik API ZERO, bukan FreeLLMAPI; keduanya memang perlu endpoint terpisah.

Alur konfigurasi dan request:

```text
UI ZERO
  -> backend ZERO: http://127.0.0.1:3000
      -> FreeLLMAPI:
         - Windows Desktop App: http://127.0.0.1:31415/v1
         - Server / Docker:     http://localhost:3001/v1
```

FreeLLMAPI mengelola API key provider upstream dari halaman **Keys** miliknya. ZERO menggunakan endpoint router dan Unified API Key FreeLLMAPI (`freellmapi-...`); Unified API Key bukan API key provider seperti Groq atau Google.

## Temuan

### 1. Unified API Key tidak dapat dikonfigurasi dari UI ZERO

Backend membaca `FREELLMAPI_API_KEY` dari environment saat startup (`server.ts:206–208`). UI hanya menampilkan apakah key tersedia (`src/App.tsx:1843`), dan `FREELLMAPI_API_KEY` tidak masuk daftar variabel yang boleh ditulis oleh helper persistensi environment (`server.ts:138–150`).

**Dampak:** pengguna harus mengetahui lokasi `.env` dan memasukkan Unified API Key di sana. Mengganti key saat backend sudah berjalan tidak memperbarui nilai yang digunakan proses sampai aplikasi dimulai ulang.

### 2. Lokasi `.env` desktop tidak jelas bagi pengguna

Backend desktop berjalan dengan direktori kerja runtime di direktori data aplikasi. Karena itu file konfigurasi desktop berada di:

```text
%APPDATA%\com.zero.assistant\desktop-runtime\.env
```

Pada instalasi Windows standar saat ini, path tersebut adalah:

```text
C:\Users\Windows 10\AppData\Roaming\com.zero.assistant\desktop-runtime\.env
```

UI saat ini menyebut `.env` tanpa menampilkan lokasi absolut atau tombol untuk membuka direktori konfigurasi.

### 3. Sebagian pilihan konfigurasi tidak persisten

Endpoint FreeLLMAPI dan model default disimpan sebagai `FREELLMAPI_BASE_URL` dan `FREELLMAPI_MODEL`. Namun `mode`, `autoRouting`, dan `topModels` hanya diperbarui pada konfigurasi backend yang sedang berjalan (`server.ts:1557–1578`).

**Dampak:** setelah backend dimulai ulang, pilihan routing kembali ke nilai awal, termasuk mode `auto`; perubahan konfigurasi runtime lain juga tidak dipulihkan.

### 4. UI dapat mengesankan penyimpanan berhasil walau gagal

UI memperbarui state lokal sebelum mengirim konfigurasi, lalu tidak memeriksa status HTTP atau isi respons server (`src/App.tsx:400–414`). Backend juga dapat menjawab `success: true` saat penulisan `.env` gagal; status penulisan hanya dikembalikan terpisah sebagai `envSaved` (`server.ts:1567–1578`).

**Dampak:** endpoint atau model dapat terlihat tersimpan, padahal hanya aktif sementara atau gagal disimpan ke disk.

### 5. Auto-detect mendeteksi server, bukan memvalidasi kredensial

Auto-detect menerima endpoint yang menjawab `/models` dengan HTTP 200 maupun HTTP 401 (`server.ts:414–448`). Respons 401 menandakan server dapat dijangkau, bukan bahwa Unified API Key valid. Tombol **Test Connection** menjalankan request chat terpisah dan lebih sesuai untuk memeriksa apakah request dapat diproses.

### 6. Klaim kuota di dokumentasi terlalu mutlak

README ZERO menyebut penggunaan provider “tanpa batas” (`README.md:137`). FreeLLMAPI menggabungkan kuota free tier dari provider-provider berbeda; batas, ketersediaan, dan kebijakan masing-masing provider tetap berlaku. Angka agregat tidak menjamin semua model/provider selalu tersedia atau bebas limit.

## Rekomendasi

1. Tambahkan UI untuk memasukkan atau mengganti Unified API Key dengan input bertipe password; jangan pernah mengembalikan nilai key ke UI, cukup kembalikan status tersimpan.
2. Simpan konfigurasi ZERO yang persisten dalam file konfigurasi/data aplikasi, bukan hanya environment proses. Pertahankan dukungan `.env` sebagai sumber nilai awal atau konfigurasi deployment.
3. Jadikan hasil simpan eksplisit: validasi respons server, baru perbarui state sukses, dan tampilkan error jika penyimpanan gagal.
4. Bedakan status **endpoint terdeteksi** dengan **autentikasi/API request berhasil** pada UI.
5. Tampilkan lokasi konfigurasi desktop dan sediakan cara yang jelas untuk membuka atau menyalin lokasinya.
6. Ganti klaim “tanpa batas” dengan penjelasan bahwa FreeLLMAPI merutekan ke free tier yang memiliki kuota dan ketersediaan berbeda.

## Kesimpulan

Pemisahan port ZERO `3000` dan FreeLLMAPI `3001`/`31415` adalah desain yang benar, bukan penyebab error koneksi dengan sendirinya. Perbaikan utama yang tersisa berada pada persistensi konfigurasi, alur pengaturan Unified API Key, kejelasan status penyimpanan/koneksi, dan akurasi klaim kuota.

## Audit Hermes, WhatsApp, dan Telegram

### Gambaran fitur yang ditemukan

Kode memiliki dua jenis integrasi Hermes yang perlu dibedakan:

1. **Hermes sebagai label agen internal ZERO.** Request `/api/hermes/chat` menggunakan orchestrator provider ZERO; jalur model rutinnya memilih Gemini atau FreeLLMAPI. Pemilihan agen “Hermes Agent” bukan bukti bahwa inferensi dikirim ke model atau server Hermes (`server.ts:1215–1310`, `1494–1500`).
2. **Hermes Bridge eksternal/lokal.** Bridge menyediakan status dan probe API, konfigurasi, install/uninstall hook dan plugin, rotasi secret, heartbeat/telemetry, inbound delegation, dispatch channel, serta relay chat manual (`server.ts:3257–3363`, `3384–3559`; `server/hermesBridge.ts:412–447`, `519–620`). Relay API Hermes menggunakan model hard-coded `hermes-agent` dan merupakan route terpisah; tidak tampak menjadi provider untuk request chat utama ZERO (`server.ts:3523–3560`).
3. **Fitur channel milik ZERO.** Telegram dan WhatsApp memiliki session/configuration tersendiri, default agent, allowlist, polling Telegram, webhook/verifikasi, pengiriman pesan, dan routing AI per session (`server.ts:1912–2005`, `2415–2461`, `2599–2898`, `3120–3185`). Ini adalah integrasi bot langsung oleh ZERO; tidak otomatis berarti ZERO memakai atau mengendalikan sesi WhatsApp/Telegram milik Hermes.
4. **Fitur asisten lokal ZERO.** Memory, scheduler, task log/notifikasi, dan skill/tool registry tersedia pada backend ZERO (`server.ts:339–410`, `3735–3894`; `server/store.ts:120–155`). Ini adalah kapabilitas ZERO, bukan bukti bahwa fitur tersebut dijalankan oleh Hermes.

### Temuan

#### 1. Klaim “ZERO memakai model gratis dari Hermes” belum didukung jalur kode utama

Request AI utama memakai provider yang dikonfigurasi di ZERO. Hermes hanya tampak dipanggil melalui relay terpisah; tidak ditemukan fallback atau routing reguler dari orchestrator ke API Hermes (`server.ts:1215–1310`, `3523–3560`).

**Dampak:** konfigurasi Hermes Bridge aktif atau status Hermes `online` tidak dengan sendirinya berarti jawaban ZERO dihasilkan model Hermes. Bila targetnya memakai model yang disediakan Hermes, diperlukan endpoint/provider Hermes eksplisit pada orchestrator, beserta URL, autentikasi, pemilihan model, failover, dan tes koneksi.

#### 2. Klaim “piggyback” pada sesi channel Hermes lebih luas daripada implementasi yang terlihat

Hook lokal menjalankan lifecycle/auto-start ZERO dan mengirim telemetry atas event `agent:end`; plugin menyediakan tool eksplisit untuk delegasi dan pengiriman pesan. Kode yang diaudit tidak menunjukkan sinkronisasi otomatis atau pengambilalihan sesi Baileys/Telegram Hermes (`server/hermesBridge.ts:412–447`, `519–582`). README menggambarkan integrasi Hermes sebagai penggunaan sesi WhatsApp/Telegram dengan cakupan lebih kuat (`README.md:82`).

**Dampak:** dokumentasi sebaiknya menyebut fungsi aktual—hook lifecycle, telemetry, dan tool relay—serta membedakannya dari bot WhatsApp/Telegram native ZERO.

#### 3. Webhook channel berisiko menerima request tanpa verifikasi jika secret tidak diisi

Verifikasi signature WhatsApp dilewati jika `appSecret` kosong (`server.ts:3120–3121`). Pemeriksaan secret Telegram hanya menolak request jika secret session telah dikonfigurasi dan tidak cocok (`server.ts:2862–2874`). Allowlist kosong berarti tidak membatasi peer (`server.ts:1995–2005`), sementara session baru dapat memiliki `autoReply: true` (`server.ts:1912–1913`, `1934–1935`).

**Dampak:** jika webhook dipublikasikan melalui tunnel/proxy dan secret serta allowlist belum dikonfigurasi, request yang tidak terautentikasi berpotensi memicu pemrosesan AI dan balasan. Konfigurasi deployment perlu mewajibkan secret dan allowlist sebelum webhook dibuka ke jaringan publik.

#### 4. Pencocokan session WhatsApp dapat jatuh ke kredensial session pertama

Pada webhook global, `phone_number_id` yang tidak cocok dapat jatuh ke session configured pertama (`server.ts:3145–3150`).

**Dampak:** event untuk nomor yang tidak dikenal berpotensi diproses menggunakan konfigurasi session lain. Request yang tidak cocok seharusnya ditolak/diabaikan, bukan dialihkan ke session pertama.

#### 5. Telegram berpotensi kehilangan update saat handler gagal

Polling menyimpan `pollingOffset` sebelum handler pesan selesai, lalu menjalankan pemrosesan secara async (`server.ts:2433–2461`). Webhook Telegram mengirim HTTP 200 sebelum handler selesai (`server.ts:2892–2898`).

**Dampak:** proses mati atau error sesudah offset/HTTP 200 dapat menyebabkan update tidak diproses ulang. Semantik acknowledgment, retry, dan deduplikasi perlu diuji untuk menghindari pesan hilang atau diproses ganda.

#### 6. Status instalasi dan deteksi lokal bukan bukti sesi channel aktif

Deteksi WhatsApp lokal hanya memeriksa keberadaan direktori `~/.hermes/platforms/whatsapp`, bukan apakah sesi Baileys valid atau tersambung (`server/hermesBridge.ts:54–58`). Status file hook/plugin terpasang juga tidak membuktikan Hermes telah memuat atau menjalankannya (`server/hermesBridge.ts:116–123`). UI menyebut hasil deteksi tersebut sebagai “Hermes WA Baileys: Terdeteksi” (`src/components/MessagingHub.tsx:1958–1960`).

**Dampak:** bedakan status seperti **direktori ditemukan**, **konfigurasi terpasang**, **gateway tersambung**, dan **session channel siap** agar indikator tidak memberi kesan koneksi aktif yang belum diverifikasi.

#### 7. Kredensial bot dan bridge tersimpan plaintext dalam store ZERO

Store mencakup token Telegram/WhatsApp dan kredensial bridge (`server/store.ts:97–101`). `saveStore()` menulis serialisasi store ke file tanpa enkripsi atau pengaturan permission file terbatas (`server/store.ts:173`, `286–290`). Permission terbatas pada file `bridge_config.json` yang dipasang lokal tidak melindungi salinan kredensial dalam `.zero_data/zero_store.json` (`server/hermesBridge.ts:600–620`).

**Dampak:** siapa pun yang dapat membaca file store pengguna dapat memperoleh kredensial channel/bridge. Pertimbangkan proteksi penyimpanan yang sesuai platform, pembatasan ACL file Windows, redaksi rahasia dari export/log, dan rotasi token saat dicurigai terekspos.

#### 8. Polling dan webhook Telegram perlu diuji sebagai mode yang saling eksklusif

README menyebut polling dan webhook Telegram (`README.md:79`), sementara alur polling menggunakan `getUpdates` (`server.ts:2415`). Audit kode tidak menemukan penegakan mutual-exclusion atau penghapusan webhook saat polling diaktifkan.

**Dampak:** konfigurasi bot yang sama dengan webhook Telegram masih aktif dapat membuat `getUpdates` gagal atau channel berperilaku tidak konsisten. Perlu verifikasi implementasi API Telegram dan alur setup untuk memastikan hanya satu mekanisme penerimaan update yang aktif per bot.

### Rekomendasi Hermes dan channel

1. Tegaskan dalam UI dan dokumentasi perbedaan antara **Hermes Agent internal ZERO**, **Hermes API relay**, **Hermes local hook/plugin**, dan **bot channel native ZERO**.
2. Jika ZERO memang harus memakai model yang tersedia melalui Hermes, tambahkan Hermes sebagai provider AI yang nyata dalam orchestrator; jangan menyamakan relay route terpisah dengan routing chat utama.
3. Jangan menerima webhook tanpa autentikasi: wajibkan secret/signature untuk WhatsApp dan Telegram, validasi allowlist sebelum AI dipanggil, dan tolak session yang belum dikonfigurasi aman.
4. Pada multi-session WhatsApp, tolak `phone_number_id` yang tidak cocok dengan session mana pun.
5. Ubah alur Telegram agar pengakuan update mengikuti hasil pemrosesan atau mekanisme antrean persisten dengan retry dan deduplikasi; tetapkan mode polling/webhook secara eksplisit.
6. Lindungi kredensial persisten menggunakan penyimpanan aman OS atau setidaknya ACL file pengguna; jangan mengembalikan token mentah ke UI/log.
7. Ganti indikator deteksi file dengan pemeriksaan health/session yang nyata, dan bedakan hasilnya dari konektivitas API.
8. Tambahkan integration test untuk routing provider Hermes, beberapa session Telegram/WhatsApp, signature/allowlist, event dengan ID nomor tak dikenal, restart saat pemrosesan update, dan mode webhook versus polling.

### Kesimpulan Hermes

ZERO sudah memiliki Hermes Bridge, fitur channel Telegram/WhatsApp multi-session, serta memory/scheduler/skills lokal. Namun, bukti kode menunjukkan bahwa **model Hermes belum menjadi provider pada jalur chat utama**; bridge lebih berfungsi untuk integrasi lifecycle, telemetry, delegasi/tool, dan relay terpisah. Beberapa perilaku webhook/session, ketahanan update Telegram, indikator status, dan perlindungan kredensial perlu diperkuat sebelum klaim integrasi penuh atau keandalan multi-session dapat dianggap terbukti.

## Audit Klaim ZERO Ikut Online 24/7 Bersama Hermes

### Verdict

**Kode yang diaudit belum menjamin ZERO tetap online 24/7 bersama Hermes.** Implementasi yang terlihat adalah upaya auto-start satu kali ketika Hermes Gateway memicu event `gateway:startup`, asalkan hook sudah dipasang dan dimuat serta `autoStartZeroOnGatewayBoot` aktif. Setelah pengecekan awal, tidak terlihat supervisor yang terus memantau dan me-restart ZERO jika crash. Sebaliknya, tidak terlihat pula hook `gateway:shutdown` untuk menghentikan ZERO ketika Hermes berhenti.

Deskripsi yang sesuai dengan implementasi: **Hermes dapat mencoba menyalakan ZERO saat gateway dimulai. ZERO kemudian berjalan sebagai proses tersendiri; plugin Hermes dapat meminta ZERO bekerja melalui tool delegasi yang dipanggil eksplisit. Ini bukan jaminan uptime 24/7 atau berbagi sesi bot secara otomatis.**

### Siklus hidup dan alur proses

1. **ZERO desktop dimulai:** Tauri membuka backend Node sebagai child process, menjalankan watcher Rust, dan menghentikan backend child ketika aplikasi desktop keluar (`src-tauri/src/main.rs:53–126`, `470–490`). Backend dan watcher tersebut mengikuti lifecycle aplikasi ZERO, bukan lifecycle Hermes.
2. **Backend ZERO siap:** Express mendengarkan pada `127.0.0.1:3000`, lalu memulai Node log watcher (`server.ts:3999–4029`). Watcher membaca file log Hermes dan menyinkronkan ringkasan status; watcher ini bukan koneksi health-check gateway atau supervisor ZERO (`server/hermesBridge.ts:147–258`).
3. **Hermes Gateway mulai:** Hook yang dipasang oleh proses instalasi bridge menangani `gateway:startup`. Hook memeriksa endpoint health ZERO, mengirim heartbeat bila sudah hidup, atau mencoba meluncurkan ZERO jika belum hidup dan auto-start aktif; health check dibatasi sekitar delapan detik (`server/hermesBridge.ts:320–410`; instalasi file: `server.ts:3342–3365`, `server/hermesBridge.ts:598–637`).
4. **Hermes menjalankan giliran agen:** Hook `agent:end` mencoba mengirim telemetry percakapan akhir ke ZERO. Ini bukan pengiriman otomatis pesan masuk untuk diproses oleh ZERO; telemetry dijalankan async dengan timeout dan tidak tampak memiliki retry atau antrean persisten (`server/hermesBridge.ts:412–447`).
5. **Delegasi dari Hermes:** Plugin menyediakan tool `delegate_to_zero` dan `zero_channel_send`; Hermes harus memilih/memanggil tool tersebut agar request dikirim ke API ZERO. Jika ZERO tidak tersedia, request tool gagal; tidak terlihat mekanisme antrean otomatis untuk mencoba lagi nanti (`server/hermesBridge.ts:519–590`; route: `server.ts:3430–3521`).

### Mode operasi yang didukung kode

| Kondisi | Perilaku yang terlihat |
|---|---|
| ZERO berjalan | Backend dan watcher berjalan; channel native ZERO dapat diproses, termasuk Telegram polling yang tersimpan aktif. |
| Hermes mulai, hook sudah dimuat, auto-start aktif, ZERO mati | Hook mencoba meluncurkan ZERO sekali dan melakukan health check terbatas. |
| ZERO mati setelah event startup Hermes lewat | Tidak terlihat restart loop atau trigger berkala yang memulai kembali ZERO. |
| Hermes berhenti setelah memulai ZERO | Tidak terlihat hook shutdown yang menghentikan ZERO; proses ZERO yang detached dapat tetap hidup. |
| ZERO mati, Hermes tetap hidup | Percakapan channel Hermes dapat terus berjalan di Hermes, tetapi telemetry, delegasi, dan dispatch plugin yang memerlukan API ZERO dapat gagal. |
| ZERO hidup, Hermes mati | Backend dan channel native ZERO dapat tetap berjalan; tidak ada ketergantungan lifecycle yang menghentikannya. |

### Temuan utama tentang availability

#### 1. Auto-start Gateway bukan process supervision

Hook startup melakukan pemeriksaan dan peluncuran awal, tetapi tidak mempertahankan health loop setelah upaya itu selesai (`server/hermesBridge.ts:328–410`). Tidak ada bukti bahwa Hermes akan menghidupkan kembali ZERO ketika ZERO berhenti setelah startup.

**Dampak:** kondisi “auto-start aktif” tidak sama dengan “ZERO selalu hidup selama Hermes hidup”. Auto-start juga bergantung pada hook yang berhasil dipasang dan benar-benar dimuat Hermes.

#### 2. Auto-start detached tidak punya kebijakan shutdown yang terlihat

Hook meluncurkan ZERO secara detached, sementara daftar event hook hanya mencakup `gateway:startup` dan `agent:end`; tidak terlihat penanganan `gateway:shutdown` (`server/hermesBridge.ts:320–420`).

**Dampak:** ZERO dapat tetap berjalan ketika Hermes berhenti. Sebaliknya, ketika ZERO gagal setelah start, Hermes tidak tampak memonitor atau me-restart-nya.

#### 3. “Heartbeat” dan status watcher bukan bukti bot/gateway aktif

Route heartbeat memperbarui timestamp ketika dipanggil; hook tampak mengirim heartbeat pada startup, bukan secara berkala (`server.ts:3384–3408`; `server/hermesBridge.ts:328–410`). Timestamp status juga dapat diperbarui melalui telemetry, inbound, relay, watcher sync, dan Node watcher (`server.ts:3564–3625`, `3999–4029`). Watcher menyimpulkan status dari pencocokan teks log, bukan dari health/session check bot (`src-tauri/src/main.rs:202–257`, `301–425`; `server/hermesBridge.ts:147–258`).

**Dampak:** label seperti gateway/daemon “aktif 24/7” atau timestamp baru tidak membuktikan gateway Hermes sehat, sesi Baileys/Telegram tersambung, atau pesan bot berhasil diproses. Probe `/health` Hermes API yang digunakan status daemon juga tidak membuktikan sesi channel aktif (`server/hermesBridge.ts:169–172`, `245–258`).

#### 4. Channel milik Hermes dan channel native ZERO adalah dua jalur berbeda

Kredensial Telegram/WhatsApp Cloud dan konfigurasi sesi native dimiliki store ZERO (`server.ts:1904–1948`, `2033–2164`; `server/store.ts:175–225`). Plugin Hermes dapat mengirim melalui session yang dikonfigurasi di ZERO, tetapi audit tidak menemukan pemindahan atau pengambilalihan sesi Baileys/Telegram milik Hermes (`server/hermesBridge.ts:520–590`; `server.ts:3430–3521`).

**Dampak ketika ZERO mati:** Hermes masih dapat melayani percakapan yang memang berjalan pada channel Hermes, tetapi panggilan delegasi/dispatch ke ZERO tidak dapat diandalkan. Channel native ZERO tidak berjalan tanpa backend ZERO.

#### 5. Event dan pesan tidak memiliki antrean pemulihan menyeluruh

- **Telegram polling:** polling mencoba ulang request yang gagal, tetapi offset disimpan sebelum pemrosesan async pesan selesai (`server.ts:2396–2461`). Jika proses mati setelah offset maju, update bisa terlewat.
- **Telegram dan WhatsApp webhook:** handler dimulai async dan respons HTTP 200 diberikan sebelum pemrosesan selesai (`server.ts:2855–2898`, `3126–3177`). Kegagalan setelah acknowledgment tidak terlihat masuk antrean persisten untuk retry.
- **Hermes telemetry:** kegagalan kirim ditelan tanpa antrean/retry yang terlihat (`server/hermesBridge.ts:424–447`).
- **Histori channel:** konfigurasi store persisten, tetapi `channelMessages` berada di memori backend, bukan sebagai antrean durable (`server.ts:1975–1990`).

**Dampak:** restart, kegagalan provider, atau ZERO yang sementara tidak tersedia dapat menyebabkan event hilang; sebaliknya, menambah retry tanpa deduplikasi juga dapat menghasilkan pesan ganda.

### Rekomendasi untuk klaim dan desain 24/7

1. Dokumentasikan fitur saat ini sebagai **auto-start best-effort pada Hermes Gateway startup**, bukan jaminan ZERO online 24/7.
2. Pisahkan indikator **hook file terpasang**, **Hermes Gateway terjangkau**, **ZERO backend sehat**, dan **setiap session bot aktif**. Masing-masing harus berasal dari pemeriksaan nyata dan timestamp health-check terpisah.
3. Jika uptime adalah persyaratan, tambahkan process supervisor yang memantau health dan exit code, menerapkan restart/backoff, serta mencatat kegagalan secara terlihat. Tetapkan secara eksplisit apakah shutdown Hermes harus menghentikan ZERO.
4. Untuk pesan dan telemetry penting, gunakan antrean persisten, acknowledgment setelah enqueue/pemrosesan sesuai kontrak platform, retry dengan batas/backoff, dan idempotency key untuk deduplikasi.
5. Uji skenario: Hermes hidup/ZERO mati saat startup; ZERO crash setelah startup; Hermes shutdown; Windows logout/reboot; backend API mati tetapi proses ZERO masih hidup; Telegram polling/webhook; serta offline dan pemulihan FreeLLMAPI/Hermes API.

### Kesimpulan 24/7

ZERO dan Hermes dapat saling berintegrasi, dan Hermes dapat mencoba menyalakan ZERO pada startup gateway. Namun, mekanisme yang diaudit **belum merupakan daemon bersama atau jaminan uptime 24/7**: tidak tampak supervisor berkelanjutan, retry/queue menyeluruh, atau health-check per sesi bot. Selain itu, channel native ZERO berbeda dari sesi channel Hermes; ketika ZERO mati, integrasi yang membutuhkan API ZERO berhenti meskipun Hermes sendiri masih hidup.

## Arah Desain: ZERO 24/7 dengan Multi-Session Terisolasi

### Kelayakan

**ZERO dapat dikembangkan agar berjalan 24/7 dan mengelola multi-session secara mandiri.** Hermes bisa menjadi referensi untuk pola konfigurasi dan lifecycle, tetapi ZERO tidak perlu bergantung pada Hermes sebagai supervisor. Hermes Bridge lebih tepat menjadi konektor opsional; ZERO Core dan sesi bot harus tetap hidup ketika Hermes tidak terpasang atau sedang offline.

Sasaran teknisnya bukan menjanjikan tidak akan pernah crash, melainkan membatasi dampak: **worker/session yang gagal tidak menjatuhkan sesi lain, pesan dapat dipulihkan setelah restart, dan Core dapat pulih otomatis.**

### Arsitektur yang disarankan

```text
ZERO Control UI (Tauri)
        | konfigurasi, status, kontrol
        v
ZERO Core (Windows Service, mulai saat boot)
        |-- supervisor dan health monitor
        |-- persistent message queue + deduplication
        |-- worker Telegram session A
        |-- worker Telegram session B
        |-- worker WhatsApp session A
        `-- worker WhatsApp session B
                |
                `-- provider AI: FreeLLMAPI / Gemini / Hermes connector (opsional)
```

1. **Pisahkan Core dari UI desktop.** Jadikan backend Core proses/service Windows yang berjalan tanpa jendela dan mulai saat boot. Tauri menjadi control panel. Menutup UI tidak menghentikan bot; aksi stop Core harus eksplisit dan menampilkan dampaknya.
2. **Supervisor per sesi.** Core memiliki daftar session dan lifecycle masing-masing: `stopped`, `starting`, `online`, `degraded`, `backoff`, `failed`. Restart worker hanya untuk session yang gagal dengan exponential backoff dan batas restart; kegagalan Core sendiri ditangani Windows Service Recovery.
3. **Isolasi worker.** Untuk kebutuhan “tanpa crash antar sesi”, tiap session sebaiknya memiliki worker process tersendiri, bukan hanya task dalam satu event loop Node. Supervisor melakukan restart terarah dan membatasi concurrency/resource. Isolasi proses meningkatkan ketahanan tetapi menambah penggunaan memori dan kompleksitas deploy.
4. **Antrean durable.** Terima dan validasi event, simpan ke antrean persisten sebelum acknowledgment yang sesuai protokol, lalu proses dengan retry/backoff dan idempotency key. Pisahkan antrean per session agar satu provider atau bot lambat tidak memblokir yang lain. Tentukan kebijakan retry/dead-letter dan deduplikasi secara eksplisit.
5. **Konfigurasi dan secret per session.** Simpan konfigurasi global, provider, dan tiap bot/session dalam lokasi data aplikasi yang stabil—bukan folder runtime hasil ekstraksi. Pisahkan secret dari konfigurasi biasa dan gunakan Windows Credential Manager/DPAPI atau mekanisme OS yang sesuai. UI tidak pernah membaca ulang atau menampilkan secret mentah.
6. **Status yang berasal dari health nyata.** Pantau kesehatan Core, worker process, koneksi Telegram/WhatsApp, request provider AI, antrean tertunda, dan waktu pesan terakhir secara terpisah. “Hook terpasang” atau log gateway bukan indikator bahwa bot siap menerima pesan.
7. **Hermes sebagai integrasi opsional.** Sediakan adapter eksplisit untuk delegasi masuk/keluar dan telemetry. Status Hermes tidak boleh menentukan status session native ZERO, dan ZERO tetap harus bisa menerima serta memproses pesan ketika Hermes offline.

### Perbedaan dengan meniru konfigurasi Hermes

Meniru **pola** hook/lifecycle Hermes dapat membantu auto-start dan integrasi event, tetapi menyalin mekanisme startup hook saja tidak cukup untuk uptime. Komponen yang menentukan ketersediaan adalah service supervisor yang terus berjalan, restart policy, state/queue persisten, dan health-check tiap worker. Hook Gateway Hermes cocok sebagai pemicu integrasi, bukan sebagai satu-satunya process manager ZERO.

### Tahapan implementasi dan kriteria penerimaan

1. **Fondasi Core:** ekstrak server dari lifecycle Tauri, tetapkan data directory, migrasi konfigurasi, health endpoint lokal dengan autentikasi/ACL, dan perintah install/start/stop/uninstall Windows Service.
2. **Supervisor session:** representasikan setiap session sebagai unit lifecycle terpisah; tambahkan worker process, restart/backoff, isolasi konfigurasi, dan status per session.
3. **Reliabilitas pesan:** tambahkan antrean durable, retry, deduplikasi, dead-letter, dan pencatatan hasil pemrosesan sebelum memigrasikan webhook/polling.
4. **Migrasi dan UI:** migrasikan `.env`/store lama tanpa kehilangan konfigurasi, sediakan status Core/session, serta bedakan tutup UI, stop session, dan stop Core.
5. **Integrasi Hermes dan validasi:** pertahankan Bridge sebagai adapter opsional dan uji kegagalan terisolasi, restart, serta pemulihan antrean.

Kriteria minimum untuk menyebut sistem siap 24/7:

- ZERO Core tetap hidup setelah UI ditutup dan otomatis mulai setelah reboot Windows.
- Mematikan atau membuat crash satu worker tidak mematikan worker/session lain; supervisor memulihkan worker yang gagal.
- Pesan yang sudah diterima tetap tercatat setelah Core restart dan tidak hilang/terkirim ganda ketika diproses ulang.
- Session dengan kredensial atau koneksi gagal hanya masuk status error/backoff miliknya sendiri.
- Core, worker, antrean, dan koneksi provider memiliki health/status yang dapat diamati dan log yang bisa ditelusuri.
- Instalasi, update, uninstall, permission secret, serta migrasi konfigurasi telah diuji pada Windows tanpa menghapus data pengguna.

Sebagian fondasi sudah diimplementasikan; bagian yang belum diuji atau belum memiliki worker terisolasi tetap belum memenuhi seluruh kriteria 24/7 di atas.

## Status Tindak Lanjut Perbaikan

Status berikut mencatat perubahan kode pada branch kerja setelah audit di atas. Status ini bukan klaim bahwa seluruh kriteria operasi 24/7 sudah terpenuhi.

| Area | Perubahan yang sudah ada | Batasan yang masih tersisa |
|---|---|---|
| Provider ZERO | Hierarki Unlid/Gemini/FreeLLMAPI dirinci pada bagian **Hierarki Provider ZERO** di bawah. Konfigurasi routing disimpan ke `.zero_data/provider_config.json`; UI memeriksa respons server dan mempertahankan status/error simpan. | Test provider mengirim request ke layanan upstream dan dapat memakai kuota. Test suite lokal belum mensimulasikan fallback dan delegasi end-to-end. |
| API key router | UI menerima key sebagai password, mendukung penghapusan, tidak menerima nilai key kembali dari API, dan menyimpan key terpisah dari store biasa. Nilai legacy dari `.env` dimigrasikan ke protected store lalu dihapus dari `.env`. Bisa digunakan untuk FreeLLMAPI Unified Key atau API key endpoint Unlid. | Di Windows, key dilindungi DPAPI `LocalMachine`; di platform lain format `plain-v1` hanya memberi pemisahan file, bukan enkripsi. Data masih berada di `.zero_data` relatif terhadap runtime. |
| Webhook Telegram | Secret wajib dan dibandingkan sebelum event diterima. Polling memeriksa bahwa webhook Telegram tidak aktif. HTTP integration test mencakup auth Core, secret salah/benar, deduplikasi, dan pemrosesan durable lokal. | Belum diuji dengan layanan Telegram nyata atau simulasi crash ketika update sedang diproses. |
| Webhook WhatsApp | Signature HMAC-SHA256 diwajibkan; session dipilih tepat lewat `phone_number_id`; ID tidak dikenal ditolak tanpa fallback ke session lain. HTTP integration test memeriksa signature, verify challenge, dan session tak dikenal. | Belum diuji dengan layanan Meta nyata atau beberapa webhook concurrent saat restart. |
| Inbound messages | Polling dan webhook memasukkan event ke store persisten sebelum acknowledgment/offset maju; event memiliki deduplikasi, retry terbatas, backoff, dan dead-letter queue. HTTP integration test mencakup validasi webhook, redrive dead-letter, pemulihan antrean saat restart Core, dan deduplikasi setelah restart. Penghapusan session dengan antrean/dead-letter meminta konfirmasi sebelum membuang event. | Semantik tetap **at-least-once**, bukan exactly-once: crash sesudah pesan terkirim ke provider tetapi sebelum status selesai tersimpan dapat mengirim balasan duplikat. Belum diuji polling/outbound ke provider nyata atau hard kill tepat di setiap batas transaksi. |
| Penyimpanan session | Konfigurasi non-secret ditulis ke `zero_store.json`; token Telegram/WhatsApp, app secret, Hermes secret dan provider key disimpan terpisah dalam file DPAPI `LocalMachine` pada Windows. Secret lama pada `.env` dimigrasikan ke protected store dan baris secret dihapus setelah persistensi sukses. Store korup kini gagal startup tanpa menimpa file asal. | Non-Windows memakai `plain-v1` tanpa enkripsi OS. Sebagian operasi metadata/background masih mengabaikan hasil `saveStore()` karena side effect provider tidak aman untuk diulang secara otomatis. |
| Dead-letter | UI menampilkan status pending/failed dan dapat meminta retry bagi event gagal; retry mengatur ulang event yang sama tanpa menghapus riwayat event asal. HTTP integration test memvalidasi redrive dan pemrosesan event setelah retry. | Semantik at-least-once tetap dapat menghasilkan pengiriman duplikat pada crash setelah side effect provider. |
| Hermes dan klaim model | README/UI kini membedakan Hermes Agent ZERO (routing provider ZERO) dari Hermes Bridge dan tidak lagi mengklaim bridge berbagi sesi bot Hermes atau memberi uptime 24/7. Klaim kuota tanpa batas dihapus. | Hermes tetap belum menjadi provider pada orchestrator utama; Bridge tetap konektor opsional dan bukan supervisor ZERO. |
| ZERO Core terpisah dari UI | Backend Core berjalan terpisah dari jendela desktop. Task `ZERO Core` berjalan sebagai SYSTEM saat boot dengan restart-on-failure; supervisor sebelumnya terbukti memulihkan proses Node yang dihentikan. Setelah pemasangan NSIS 1.1.0, Windows direstart: task Core berjalan kembali otomatis, route voice terautentikasi mengembalikan JSON, dan UI berhasil dibuka lalu ditutup normal. | Ini Task Scheduler, bukan Windows Service. Belum ada isolasi proses per session: satu event loop/backend masih dapat terdampak masalah bersama. |
| Voice wake dan percakapan berkelanjutan | Helper C# memakai Whisper.net 1.8.1 dan model multilingual lokal; model berhasil dimuat pada Windows 10 build 19045. Task logon `ZERO Voice Wake` sudah dipasang dan berjalan; marker aktivasi aktif, status Core menyatakan model siap, serta helper tetap berjalan setelah UI ditutup. Route status/wake/deactivate lulus uji terautentikasi; konteks dibatasi, mode tidak kedaluwarsa setelah 60 detik, dan perintah desktop dipetakan lokal. | Uji frasa nyata belum berhasil: Windows menampilkan perangkat Realtek aktif, izin mikrofon `Allow`, input gain sekitar 92,7%, dan tidak mute, tetapi indikator input yang diperiksa pengguna tidak bergerak; probe callback WaveIn terpisah juga menerima 0 paket. Ini mengarah ke masalah input audio di tingkat Windows/perangkat, bukan bukti kegagalan transkripsi Whisper. Sampai Windows menerima input, wake word, percakapan suara, dan TTS belum dapat divalidasi end-to-end. TTS Indonesia belum tersedia; suara bawaan yang terdeteksi en-US. |

### Hierarki Provider ZERO

- **Unlid.ai** adalah lead default dengan endpoint `https://api.unlid.ai/v1` dan model `glm-5.3-flash-uncensored`. Endpoint dan model dapat diubah dari UI.
- **Google Gemini** memakai key yang disimpan terpisah dan menjadi fallback ketika Unlid dipilih sebagai lead. Pengguna juga dapat memilih Gemini sebagai lead, dengan Unlid sebagai fallback.
- **FreeLLMAPI** bukan provider jawaban utama atau fallback akhir. Ia hanya menerima subtask untuk prompt majemuk ketika fitur sub-agent aktif dan key tersedia; model dapat diatur per kategori. Provider lead menyintesis jawaban akhir. Jika request sub-agent gagal, ZERO mencoba menjalankan subtask itu melalui rantai lead/fallback.
- Key Unlid, Gemini, dan FreeLLMAPI disimpan terpisah dalam protected storage dan API hanya mengembalikan status keberadaan key. Key lama dari environment dimigrasikan ke protected storage; konfigurasi lama `defaultModel` dan endpoint Unlid yang pernah tersimpan di `freellmApiUrl` tetap dimigrasikan.
- Build UI, TypeScript, dan test suite lokal berhasil setelah perubahan ini. Integration test memeriksa default/config tersimpan dan memastikan key tidak dikembalikan oleh API, tetapi belum menguji eksekusi primary/fallback atau delegasi sub-agent dengan mock, maupun koneksi live ke provider. **Test Connection** adalah request nyata ke upstream dan dapat menggunakan kuota.

### Status instalasi dan tes FreeLLMAPI (2026-12-06)

- FreeLLMAPI Desktop `0.16.66` diunduh dari GitHub Release resmi `v0.16.66`. SHA-256 installer diverifikasi cocok dengan `SHA256SUMS.txt`; installer release tidak memiliki tanda tangan Authenticode. Instalasi interaktif selesai pada `%LOCALAPPDATA%\Programs\freellmapi-desktop`.
- Aplikasi aktif dan dashboard lokal `http://127.0.0.1:31415/` merespons HTTP 200. Endpoint OpenAI-compatible memakai port `31415`.
- Pengguna menambahkan key Google AI Studio pada FreeLLMAPI dan menyimpan kredensial FreeLLMAPI di ZERO. Pembacaan status ZERO mengonfirmasi endpoint `http://127.0.0.1:31415/v1` dan status key FreeLLMAPI `configured`; key Unlid serta Gemini di ZERO belum dikonfigurasi.
- Tes chat dari ZERO ke FreeLLMAPI menghasilkan HTTP 401 `Invalid API key`. Jadi key yang dikirim ZERO belum diterima sebagai Unified API Key oleh router; jangan anggap konfigurasi model sudah berhasil. Nilai secret tidak dicatat. Ulangi salin melalui **FreeLLMAPI → Keys → Copy Key** (atau menu tray **Copy Key**) dan simpan token `freellmapi-…` pada kolom **FreeLLMAPI · Sub-agent** ZERO.
- Verifikasi tersebut dilakukan terhadap ZERO Core yang sedang terpasang, yang mungkin belum memuat build sumber terbaru. Sumber branch saat ini sudah memiliki field key dan aksi simpan yang terpisah per provider; kesesuaian UI pada runtime desktop harus diuji setelah build desktop diperbarui.
- Permintaan berikutnya sebelum perombakan UI: buat tes koneksi per-provider yang jelas dan terpisah, tampilkan kesalahan autentikasi di segmen provider yang benar, serta berikan petunjuk tegas bahwa key upstream Google berbeda dari Unified API Key FreeLLMAPI. Hindari menguji semua provider sebagai satu aksi yang membuat hasil segmen tidak jelas.

### Validasi perubahan

- `npm run lint`: lulus.
- `npm test`: lulus, 15 test termasuk voice activation/deactivation, perintah desktop lokal, auth Core, Telegram/WhatsApp webhook, deduplikasi, antrean, dead-letter, proteksi secret, dan pemulihan store.
- `dotnet publish voice\ZeroVoice.csproj -c Release`: lulus dengan .NET SDK 10.0.404. `ZeroVoice.exe --self-test` dan uji Whisper memakai model multilingual berhasil di Windows 10; native OpenMP DLL ditandatangani Microsoft dan dimasukkan ke runtime.
- `npm run build:desktop` dan build Tauri NSIS release lulus. Installer `src-tauri\target\release\bundle\nsis\zero_1.1.0_x64-setup.exe` berhasil dipasang; app dibuka lalu ditutup dengan normal, dan `voice\ZeroVoice.exe` serta `vcomp140.dll` terverifikasi di runtime data pengguna. Vite masih menampilkan peringatan `INEFFECTIVE_DYNAMIC_IMPORT` untuk API Tauri.
- Setelah reboot Windows pada 2026-12-06, task `ZERO Core` berjalan otomatis. Route `/api/system/voice/status` mengembalikan JSON terautentikasi (`modelReady=true`); endpoint status/wake/deactivate berhasil diuji tanpa merekam audio. Aplikasi desktop dapat dibuka dan ditutup; Core tetap berjalan.
- Task `ZERO Voice Wake` dipasang untuk pengguna interaktif dan berjalan dengan model siap. Setelah UI dibuka lalu ditutup, task/helper tetap aktif. Listener melaporkan mikrofon aktif, tetapi pengujian frasa oleh pengguna tidak menghasilkan wake event. Pemeriksaan menunjukkan endpoint Realtek aktif, izin Windows `Allow`, mute `false`, gain `0.927`; pengguna menyatakan indikator input tidak bergerak. Probe WaveIn terpisah menerima `0` callback/paket. Audio tidak disimpan; penyebab input diam belum ditentukan.
- Build release Tauri mengompilasi backend Rust; perubahan terbaru lolos build release.
- Parser PowerShell menerima kedua script startup/task; cmdlet `ScheduledTasks` tersedia dan definisi task yang dibangun lewat cmdlet berhasil diekspor sebagai XML valid; `git diff --check` bersih.
- Uji Windows elevated/UAC: task terdaftar untuk SYSTEM dengan trigger boot dan restart-on-failure; query task berhasil dari akun pengguna setelah ACL read-only diterapkan.
- Task supervisor dimulai, proses Core dihentikan paksa menggunakan PID yang diverifikasi, lalu Core pulih dengan PID baru dan `/api/health` kembali `ok`. Uninstall task terverifikasi, kemudian task dipasang kembali dan ditinggalkan aktif.
- Runtime backend dan kedua skrip task disalin ke direktori runtime instalasi untuk pengujian; endpoint autentikasi Core melaporkan task terpasang, boot trigger aktif, dan restart-on-failure aktif.
- Seluruh 15 test lulus saat dijalankan serial. Run awal paralel dengan build sempat melewati batas waktu server integration; pengulangan suite penuh lulus.
- Reboot Windows dan startup otomatis Core sudah diuji. Task wake logon aktif, tetapi pengenalan frasa nyata belum lulus karena tidak ada paket input audio; percakapan lanjutan dan TTS belum diuji. Uji live terhadap Telegram/Meta/provider juga belum dilakukan.

### Prioritas pekerjaan tersisa

1. Pulihkan input mikrofon Windows terlebih dahulu: jalankan **Settings > System > Sound > Input > Microphone Array (Realtek) > Test your microphone** dan pastikan meter bergerak; bila tetap nol, periksa pemilihan perangkat, privasi/mute OEM, jack/headset, serta driver. Ulangi wake phrase setelah input terverifikasi.
2. Setelah mikrofon menghasilkan input, uji “ZERO ONLINE” ketika UI ditutup, pemunculan UI, percakapan berkelanjutan, stop/resume, dan TTS.
3. Tambahkan uji live terhadap Telegram/Meta/provider dan simulasi hard kill di batas send-then-persist untuk menetapkan risiko duplikasi outbound.
4. Pertimbangkan worker process per session bila target “satu sesi gagal tanpa mematikan sesi lain” tetap menjadi persyaratan; implementasi sekarang masih satu proses/event loop sehingga belum mengisolasi crash antar-session.
5. Uji migrasi data dan upgrade penuh; `.zero_data` desktop berada di `%APPDATA%\com.zero.assistant\desktop-runtime` dan dipertahankan saat file runtime diperbarui.
