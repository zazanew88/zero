# ZERO AI Provider Upgrade Guide

Dokumen ini mencatat implementasi provider ZERO saat ini dan menjadi peta perubahan saat endpoint, model, UI, konfigurasi, atau orkestrasi diperbarui. Baris di bawah merujuk ke keadaan kode ketika dokumen ini dibuat; nomor baris dapat bergeser setelah perubahan. Cari nama simbol yang dicantumkan bila nomor baris sudah berubah.

## 1. Ringkasan arsitektur saat ini

| Provider | Penggunaan runtime | Endpoint / protokol | Sumber key |
|---|---|---|---|
| NVIDIA Build / NIM | Chat, compiler brief, worker, auditor jika `freeLlmApiEnabled` bernilai `false` | OpenAI-compatible Chat Completions di `https://integrate.api.nvidia.com/v1/chat/completions` | Kartu NVIDIA ZERO; key tersimpan terenkripsi |
| FreeLLMAPI | Chat, compiler brief, worker, auditor jika `freeLlmApiEnabled` bernilai `true` | OpenAI-compatible Chat Completions pada endpoint FreeLLMAPI yang dikonfigurasi, default UI `http://127.0.0.1:31415/v1` | Unified API Key dari aplikasi FreeLLMAPI |
| Google Gemini | Tes koneksi, embedding memori, dan jalur Gemini/tooling khusus yang tersedia di server; **bukan** provider yang dipilih oleh sakelar routing chat/worker | Google Gemini API (`generateContent`, embeddings) melalui SDK dan helper HTTP | Kartu Google Gemini ZERO; key tersimpan terpisah |
| Unlid.ai | Task leader satu panggilan untuk tugas yang diklasifikasikan sebagai task; tidak menjadi provider chat biasa atau worker | OpenAI-compatible Chat Completions, endpoint dan model dapat dikonfigurasi | Kartu Unlid ZERO; key tersimpan terpisah |

Pengaturan `FreeLLMAPI ON/OFF` adalah pemilih antara FreeLLMAPI dan NVIDIA, bukan sakelar untuk Gemini. ON memilih FreeLLMAPI. OFF memilih NVIDIA. Tidak ada fallback lintas-provider; jika provider yang dipilih gagal, job gagal dan error dilaporkan. FreeLLMAPI masih memiliki fallback model internal tertentu ke model virtual `auto` saat respons model tertentu ditolak.

## 2. NVIDIA Build / NIM

### API dan adapter

- Implementasi adapter tes: `server/nvidiaApi.ts:1-62`.
- Konstanta model dan endpoint: `DEFAULT_NVIDIA_MODEL` dan `NVIDIA_CHAT_COMPLETIONS_URL` pada baris 1-2.
- Request memakai `POST`; server menempatkan key pada header Authorization. Body OpenAI-compatible berisi (`model`, `messages`, `temperature`, `max_tokens`) dengan `stream: false`.
- Tes koneksi sengaja memakai prompt pendek, `max_tokens: 32`, dan `chat_template_kwargs.enable_thinking: false` untuk membatasi keluaran.
- Batas waktu adapter tes adalah 30 detik (`NVIDIA_REQUEST_TIMEOUT_MS`).
- Request runtime chat/worker memakai pemanggil bersama di `server.ts:1412-1540`, model selalu dipaksa ke `DEFAULT_NVIDIA_MODEL`, thinking dinonaktifkan, dan batas waktu setiap request 25 detik.
- Input gambar ditolak secara eksplisit untuk NVIDIA pada `server.ts:1421-1423`. Teks saja yang didukung oleh konfigurasi model saat ini.
- NVIDIA dapat memakai tools OpenAI-compatible. Jika provider menolak format tools dengan HTTP 400/422, pemanggil mencoba ulang tanpa tools. Ini bukan pengalihan provider.

### UI dan konfigurasi

- Kartu provider dan input API key: `src/components/ProviderHub.tsx:1176-1274`.
- Pengujian kartu: `handleTestProvider` pada baris 393-415, endpoint `/api/ai/providers/test/nvidia`.
- Simpan/hapus key: `handleSaveApiKey` dan `confirmDeleteKey` pada baris 306-385; API key tidak dimasukkan ke file konfigurasi JSON.
- Penyimpanan key di server: `server.ts:1891-1938`, key NVIDIA disimpan di `.zero_data/nvidia_api_key.bin`.
- Status keberadaan key tanpa mengembalikan nilainya: `server.ts:1880-1888`.
- Adapter koneksi dipanggil serta error auth/kuota/timeout diklasifikasikan di `server.ts:2150-2229`.

### Perubahan yang lazim saat upgrade NVIDIA

1. Jika model berganti, perbarui `DEFAULT_NVIDIA_MODEL` di `server/nvidiaApi.ts`; verifikasi juga nama model dan halaman model NVIDIA di UI `ProviderHub.tsx`.
2. Jika endpoint atau format API berubah, ubah adapter di `server/nvidiaApi.ts` dan pemanggil runtime di `server.ts:1412-1540`. Pertahankan error HTTP yang eksplisit serta timeout.
3. Jika input gambar/tool calling berubah, tinjau guard image, kontrak OpenAI-compatible, dan penanganan tool call di `server.ts:1421-1540`; jangan mengklaim dukungan sebelum ada tes.
4. Jangan menaruh key di UI bundle, konfigurasi provider, log, atau dokumentasi. Jalur yang benar adalah `/api/ai/providers/key` dan `writeProtectedFile`.

## 3. FreeLLMAPI

### API dan konfigurasi

- Pengaturan dasar provider: tipe `ProviderConfig` di `server.ts:79-86`, default di sekitar baris 258-266.
- Endpoint FreeLLMAPI dinormalisasi dan divalidasi di `createProviderConfigCandidate` sekitar `server.ts:430-490`.
- Endpoint, model, routing flag, dan pilihan model per kategori disimpan ke `.zero_data/provider_config.json` lewat `persistProviderConfig` sekitar `server.ts:400-421`.
- Unified API Key dikirim melalui header Authorization ke endpoint OpenAI-compatible. Key FreeLLMAPI berbeda dari key Google/Groq/OpenRouter upstream yang FreeLLMAPI sendiri simpan di aplikasinya.
- Deteksi endpoint lokal: `/api/ai/providers/detect` di `server.ts:1967-1990`; UI menjalankannya melalui tombol deteksi di `ProviderHub.tsx:437-460`.
- Tes koneksi FreeLLMAPI menguji model kategori general dan mengklasifikasikan auth, offline, model-not-found, serta rate-limit di `server.ts:2232-2303`.

### Model dan fallback

- Katalog model dan peran default tiap kategori berada di `TOP_MODEL_CATALOG`, `server.ts:128-164`.
- Model FreeLLMAPI per kategori dapat disimpan dari UI; kontrol model worker berada sekitar `ProviderHub.tsx:1530-1585`.
- Pemanggil bersama berada di `server.ts:1412-1540`. Jika model FreeLLMAPI tertentu ditolak dengan HTTP 400/404, request dapat dicoba ulang menggunakan model virtual `auto`.
- Fallback tersebut hanya perubahan model di dalam FreeLLMAPI. Tidak berarti pindah ke NVIDIA, Gemini, atau Unlid.
- Worker dijalankan berurutan; konfigurasi task leader membatasi rencana menjadi 1-4 subtugas.

### UI

- Status FreeLLMAPI dan sakelar mode berada di `ProviderHub.tsx:770-830`.
- Kartu FreeLLMAPI (deteksi endpoint, tes koneksi, Unified API Key, endpoint dan model worker) berada di `ProviderHub.tsx:1277-1590`.
- Endpoint UI memanggil `/api/ai/providers`, `/api/ai/providers/key`, `/api/ai/providers/detect`, dan `/api/ai/providers/test/freellmapi`.

## 4. Google Gemini

### Koneksi dan API

- Helper HTTP untuk tes koneksi: `server/geminiApi.ts:1-61`.
- Default model helper: `gemini-flash-latest`; endpoint dibentuk sebagai `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`.
- API key dikirim melalui header khusus Google. Request memakai `contents[].parts[].text`, `generationConfig.maxOutputTokens: 16`, dan timeout 20 detik.
- Tes koneksi, klasifikasi error, dan status hasil ada di `server.ts:2079-2148`.
- Kartu UI, input key, informasi pemisahan key upstream, dan tombol tes ada di `ProviderHub.tsx:1026-1170`.
- Simpan/hapus key dan file terenkripsi memakai alur provider key generik yang sama dengan provider lain (`server.ts:1891-1938`); file key Gemini adalah `.zero_data/gemini_api_key.bin`.

### Fitur khusus dan batas peran

- Klien Google GenAI dibuat lewat `getGeminiClient` di `server.ts:568-590`.
- Embedding memori memakai model `gemini-embedding-2` pada `server.ts:641-652`. Kegagalan embedding tidak menjadikan Gemini fallback percakapan.
- Implementasi Gemini tool/web-grounding ada di `runGeminiWithTools` sekitar `server.ts:1264-1410`. Sebelum memperluas atau mengandalkannya, cari pemanggil aktualnya; deklarasi fungsi saja tidak membuktikan jalur runtime aktif.
- `/api/gemini/chat` adalah nama route kompatibilitas UI lama, bukan bukti bahwa request ditangani Google Gemini. Route itu memanggil `runOrchestratedJob` (`server.ts:1803-1827`) dan provider aktual ditentukan oleh sakelar FreeLLMAPI/NVIDIA.
- Image dari chat UI memakai `/api/vision/analyze` (`src/App.tsx:839-853` dan `server.ts:4925-4967`), lalu masuk ke `runOrchestratedJob`. Saat provider aktif NVIDIA, pemanggil runtime menolak gambar; Gemini tidak otomatis mengambil alih.
- Key Gemini di kartu ZERO berbeda dari key upstream Gemini yang mungkin sudah dikonfigurasi di aplikasi FreeLLMAPI.

## 5. Sakelar, routing, dan worker

### Sakelar provider

- Frontend type/default dan state sakelar: `src/components/ProviderHub.tsx:26-44`, `52-62`, serta handler `handleToggleFreeLlmApi` di `270-277`.
- UI sakelar persist melalui `POST /api/ai/providers`; kartu routing dan label provider yang aktif berada di `ProviderHub.tsx:783-830`.
- Server memuat default `freeLlmApiEnabled: true` di `server.ts:258-266`; konfigurasi lama tanpa properti itu tetap memakai default FreeLLMAPI.
- Validasi dan persist nilai ada di `server.ts:362-421` dan `430-436`; API update menerapkan candidate di `server.ts:1942-1963`.
- Provider runtime dipilih oleh `getExecutionProvider` pada `server.ts:1560-1568`.

### Alur percakapan dan task

Alur utama adalah `runOrchestratedJob` di `server.ts:1571-1798`:

1. Klasifikasikan pesan menjadi chat biasa atau task dan tentukan kategori/agent.
2. Pilih FreeLLMAPI atau NVIDIA melalui `getExecutionProvider`.
3. Untuk chat biasa, provider terpilih menjawab langsung dan dapat memakai tools ZERO.
4. Untuk task, provider eksekusi menyusun brief; Unlid kemudian menyusun satu delegation plan JSON.
5. Worker mengeksekusi setiap subtugas secara berurutan menggunakan provider eksekusi yang sama.
6. Provider eksekusi yang sama menjadi auditor dan menghasilkan jawaban akhir. Unlid tidak dipanggil lagi.
7. Job menyimpan provider/model/status/subtask/steps sehingga dapat ditampilkan pada histori.

`/api/hermes/chat` dan `/api/deepai/chat` memaksa task melalui route di `server.ts:1832-1858`. Berbagai channel dan scheduler juga memanggil `runOrchestratedJob`; sebelum mengubah routing, periksa seluruh call-site agar semua permukaan memakai kebijakan sama.

### Endpoint server provider

| Endpoint | Tujuan | Lokasi |
|---|---|---|
| `GET /api/ai/providers` | Sanitized config, katalog model, boolean key tersedia | `server.ts:1880-1888` |
| `POST /api/ai/providers` | Update konfigurasi/sakelar | `server.ts:1942-1963` |
| `POST /api/ai/providers/key` | Simpan atau hapus key provider | `server.ts:1891-1938` |
| `GET /api/ai/providers/detect` | Deteksi endpoint FreeLLMAPI lokal | `server.ts:1967-1990` |
| `GET /api/ai/providers/test/:provider` | Tes satu provider | `server.ts:2306-2320` |
| `GET /api/ai/providers/test` | Tes semua provider | `server.ts:2323-2335` |
| `POST /api/gemini/chat` | Route chat UI yang meneruskan ke orkestrasi aktif | `server.ts:1803-1827` |
| `POST /api/hermes/chat`, `/api/deepai/chat` | Task yang dipaksa untuk agent khusus | `server.ts:1832-1858` |
| `POST /api/vision/analyze` | Validasi gambar lalu masuk orkestrasi | `server.ts:4925-4967` |

## 6. Penyimpanan rahasia dan kompatibilitas

- `server.ts` memuat key provider dari environment lalu protected file; saat key dipasang lewat UI, file DPAPI menjadi sumber utama dan environment terkait dibersihkan. Jalur muat berada di sekitar `server.ts:282-359`.
- Fungsi simpan/baca protected file: `server/secureStorage.ts:1-77`. Pada Windows, implementasi memakai DPAPI LocalMachine; penanda file adalah `dpapi-machine-v1`. Mode `plain-v1` tersedia untuk platform selain Windows dan bukan enkripsi.
- Path file key: `server.ts:270-280`. Key NVIDIA, Gemini, Unlid, dan FreeLLMAPI dipisah ke file masing-masing.
- **Multi-Key Pool & Automatic Failover:** Key dari Unlid, Gemini, FreeLLMAPI, dan NVIDIA disimpan sebagai array JSON dalam protected file; UI menerima pemisah baris baru atau koma. Helper bersama ada di `server/providerKeyRotation.ts` dan dipakai untuk request chat/worker OpenAI-compatible (FreeLLMAPI/NVIDIA), request Gemini termasuk embedding dan tes koneksi, serta tes koneksi NVIDIA. Request baru memakai round-robin lintas key sehat; kegagalan autentikasi/kuota mencoba key berikutnya. HTTP 401 atau pesan eksplisit key invalid/revoked/disabled/blocked/expired memberi cooldown 24 jam; 403 lain hanya failover pada request itu. Error 429/kuota memberi cooldown per-key dengan `Retry-After` (detik atau HTTP-date, maksimum 15 menit) atau exponential backoff 5 detik–5 menit dengan jitter. Counter kegagalan bertahan setelah cooldown berakhir dan reset saat key sukses; mengganti pool key mereset state provider.
- **Isolasi retry:** Untuk provider OpenAI-compatible, rotasi membungkus satu HTTP request model, bukan tool loop; tool hanya dijalankan setelah respons model berhasil diterima. Fallback Gemini tanpa built-in tools hanya berjalan untuk error kompatibilitas built-in tool yang terdeteksi secara spesifik.
- `/api/ai/providers` hanya mengembalikan flag seperti `hasNvidiaKey` dan `keyCounts`; jangan pernah menambahkan nilai key ke sanitized config atau response UI.
- Jangan menaruh API key nyata di tes, screenshot, commit, Markdown, `.env` yang dilacak, atau log.

## 7. Peta file untuk upgrade

| File | Edit saat... |
|---|---|
| `server/nvidiaApi.ts` | Endpoint/model/payload/timeout NVIDIA atau tes adapter berubah |
| `server/geminiApi.ts` | Endpoint/model/payload/timeout helper Google `generateContent` berubah |
| `server/providerKeyRotation.ts` | Kebijakan failover dan klasifikasi error API key berubah |
| `server/providerErrors.ts` | Klasifikasi fallback kompatibilitas tool provider berubah |
| `tests/providerKeyRotation.test.ts` | Verifikasi round-robin, failover, cooldown, Retry-After, dan backoff berubah |
| `tests/providerErrors.test.ts` | Klasifikasi fallback tool Gemini/OpenAI-compatible berubah |
| `server/secureStorage.ts` | Mekanisme proteksi key atau format file rahasia berubah |
| `server.ts` | Provider config, pemanggil OpenAI-compatible, client Gemini, test status, HTTP routes, routing, orchestration, workers, audit, atau multimodal behavior berubah |
| `src/components/ProviderHub.tsx` | Kartu provider, key forms, endpoint controls, model controls, test results, mode switch, atau copy/instructions berubah |
| `src/App.tsx` | Provider config global, pemilihan endpoint chat/vision, parameter request chat, atau komponen ProviderHub berubah |
| `tests/nvidiaApi.test.ts` | Kontrak adapter NVIDIA berubah |
| `tests/geminiApi.test.ts` | Kontrak helper Gemini berubah |
| `tests/server.integration.test.ts` | API provider/config/key, mode routing, atau integrasi server berubah |
| `PROVIDER_UPGRADE_GUIDE.md` | Setelah alur, kontrak, model default, endpoint, lokasi file, atau perilaku provider berubah |

State dan label provider yang aktif di UI utama disinkronkan lewat `providerConfig` lokal di `src/App.tsx:156-170`, sidebar sekitar baris 1105, dan panel alur provider sekitar baris 2529. Perbarui juga lokasi ini jika nama mode atau pilihan provider berubah; sakelar persisten tetap berada di `ProviderHub`.

## 8. Checklist upgrade dan validasi

1. Cari simbol dengan `rg` sebelum mengedit; jangan hanya mengandalkan nomor baris pada dokumen.
2. Tentukan apakah perubahan menyentuh adapter API, penyimpanan key, UI/config, routing, model, tools, image, atau worker. Update semua permukaan terkait dan dokumentasi.
3. Gunakan mock `fetch` untuk tes adapter; jangan memakai key nyata atau mengonsumsi trial provider di tes otomatis.
4. Tambahkan/ubah tes unit untuk kontrak payload, endpoint, autentikasi, timeout, response kosong, serta error HTTP yang relevan.
5. Tambahkan tes integrasi untuk API config/key serta routing dan pastikan tidak ada fallback provider yang tidak disengaja.
6. Jalankan validasi proyek:

   ```powershell
   npm run lint
   node --import tsx --test tests/nvidiaApi.test.ts tests/geminiApi.test.ts tests/server.integration.test.ts
   git diff --check
   ```

7. Jika perubahan hanya menyentuh satu adapter, jalankan tes adapter terkait; jika orchestration/config berubah, jalankan tes integrasi server juga.
8. Verifikasi UI membaca config yang telah disimpan setelah reload dan menampilkan provider aktif dengan benar.
9. Perbarui tabel file/line, penjelasan perilaku, dan checklist pada dokumen ini sebelum menyatakan upgrade selesai.

## 9. Catatan perilaku penting untuk operator

- FreeLLMAPI ON adalah default kompatibilitas instalasi lama.
- NVIDIA OFF membutuhkan key NVIDIA tersimpan. Error ditampilkan jika key hilang; FreeLLMAPI tidak dipanggil diam-diam.
- Task membutuhkan key Unlid selain key provider eksekusi karena Unlid menjalankan peran task leader.
- Gemini tidak dipilih oleh sakelar FreeLLMAPI ON/OFF. Mengubah/menghapus key Gemini dapat memengaruhi tes Gemini dan embedding memori, tetapi tidak mengalihkan chat/worker ke Gemini.
- Tes koneksi provider mengirim request ke layanan eksternal dan dapat memakai kuota. Tes otomatis memakai mock dan tidak menghubungi API eksternal.
- Bila provider, model, kemampuan image/tool, atau batas penggunaan upstream berubah, verifikasi dokumentasi resmi provider sebelum mengubah asumsi kode.
