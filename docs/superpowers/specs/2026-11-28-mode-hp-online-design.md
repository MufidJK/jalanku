# Desain: Mode HP online (A) + tunnel mode laptop (C)

Status: **DISETUJUI Mufid** (28 Nov 2026, 03.35 WIB). Basis repo: `main` = `6c5d56a`. Rencana kerja pertama: `docs/superpowers/plans/2026-11-28-otak-hp.md`.

Keputusan Mufid: A sebagai dasar; C = tunnel untuk link laptop (bukan saklar di dalam app); B paling belakang sebagai eksperimen (belum tentu dipakai); Zanite ada di dua mode ("sinkron"); hosting Vercel; Redis untuk batas laju dimasukkan (dikerjakan setelah inti jalan).

## 1. Maksud dan alasan
- **Mode HP = produk utama yang beneran dipakai.** Web yang di-deploy dan selalu online, dibuka dari HP, jalan tanpa laptop. Model HP (hasil latih + distilasi) adalah keluaran yang Mufid harapkan dari awal.
- **Mode laptop tetap ada sebagai "mode akurat".** Skornya lebih tinggi (val C2 0,613 vs hp-416 0,440), tapi laptop harus nyala. Selisih akurasi ini **bukan masalah, tapi temuan laporan**: trade-off akurasi vs kemandirian, dua-duanya diukur.
- **Zanite harus ada di dua mode** ("mau bener-bener sinkron") dan **benar-benar online** (tidak mati sendiri walau lama tidak dipakai).
- **Tunnel**: supaya mode laptop bisa dibuka dari mana saja tanpa hotspot. Hotspot tetap bisa dipakai.
- Mufid tidak suka tes manual → **pengujian sebisa mungkin otomatis**, tes manual seminimal mungkin.

## 2. Sasaran
1. Dua link, satu kode `src/web`:
   - Link online (Vercel) → otak HP (ONNX di browser + `logika.js`).
   - Link laptop (`https://<ip>:8000` atau alamat tunnel) → otak laptop (FastAPI + GPU), seperti sekarang.
2. **UI identik di dua link** (UI v2 + mode suara + Zanite + cahaya ungu). Tidak ada label mode di layar (keputusan Mufid 28 Nov: UI harus benar-benar sama). Penanda otak hanya di pil info teknis yang sudah ada: awalan `HP | ` (pola sama dengan `MOCK | `); mode laptop tanpa penanda.
3. Zanite di mode HP lewat backend online; API key hanya di server online.
4. Deteksi + peringatan di mode HP tetap jalan **offline** setelah kunjungan pertama (cache). Zanite butuh internet.
5. Tunnel untuk mode laptop, dites dulu lewat spike latensi.
6. Batas laju Zanite online yang akurat lewat Redis (setelah inti jalan).

## 3. Bukan sasaran (putaran ini)
- Saklar pindah mode di dalam app (opsi B / ide Fadhil) → eksperimen di langkah 8, paling belakang.
- Enkripsi model → tunggu konfirmasi maksud dosen (demo Rabu 2 Des).
- PWA install / APK (Tahap 7/8).
- Ganti model, latih ulang, atau fitur Zanite baru.
- Menyentuh `main` sebelum demo Rabu.

## 4. Anti-sasaran (gagal walaupun "jalan")
- UI mode HP beda dari mode laptop.
- API key ada di HP / di kode browser / di repo.
- Key berbayar (OpenRouter, kalau suatu saat di-top up) ditaruh di Vercel.
- Penjaga Zanite hilang di versi online (kata "aman", jalan kosong, bocor instruksi, pengingat keselamatan).
- Mode laptop jadi rusak atau berubah perilaku.
- Peringatan mode HP diam-diam berbeda dari logika yang sudah paritas 100%.
- Backend bergantung pada layanan gratis yang berhenti sendiri kalau lama tidak dipakai (mis. Supabase free, Render free).
- Zanite mati karena Redis bermasalah.

## 5. Batasan
- Semua kerja di branch, merge setelah 2 Des.
- Submit laporan 12 Des → mode HP harus cukup stabil untuk video demo.
- Gratis saja: Vercel Hobby, Gemini free tier (tanpa billing), Groq free tier, Upstash Redis free. Kalau nanti bayar, lewat OpenRouter, dan key-nya hanya di laptop.
- Aturan agent: tidak git write, tanya sebelum install, tidak cetak secret, jangan sentuh `spike/`, `models/ronde2/`, `venv-export/`, jangan pakai lokasi/gambar test.
- Poco M4 Pro: WebGPU belum tentu ada → wasm harus jadi cadangan yang layak.

## 6. Pendekatan yang dipertimbangkan
| | Apa | Untung | Rugi |
|---|---|---|---|
| **A (dipilih)** | Dua link, satu kode; otak ditentukan alamat | Paling sederhana, tidak dilawan browser | Pindah mode = buka link lain |
| B (paling belakang) | A + tombol pindah alamat di Atur | Nyaman | Reload, setelan terpisah per alamat, tidak bisa cek laptop dulu |
| C asli (ditolak) | Satu app online, otak diganti di tempat lewat tunnel | Satu saklar | Frame lewat internet terus, laptop tetap harus nyala |
| **C sebagai tunnel (dipilih)** | Link laptop dibuka lewat Cloudflare Tunnel | Tanpa hotspot, HTTPS asli | Latensi + sinyal; alamat publik |

## 7. Bentuk teknisnya

### 7.1 Pemisahan otak
- `src/web/server.js` (`POST /api/deteksi`) = **otak laptop**.
- **Otak HP** menghasilkan keluaran dengan bentuk SAMA dengan respons `/api/deteksi` (kontrak v1), jadi `app.js`, `suara.js`, `zanite.js` tidak perlu tahu otak mana yang jalan.
- Otak HP: ONNX `hp-kotak-v3-416` + `hp-seg-v3-416` fp16, WebGPU dengan cadangan wasm, decode mask seg di JS, ambang per kelas, lalu `logika.js`.
- Pemilihan otak saat build/deploy; dibuka dari server laptop = otak laptop.
- **UI sama persis karena file yang sama:** build online memakai file UI `src/web` apa adanya. Yang beda hanya file otak dan penanda otak (awalan `HP | ` di pil info). `spike/hp/` hanya halaman ukur, tidak dipakai.

### 7.2 Hosting: Vercel
- `zanite.py` itu Python ringan (FastAPI, Pillow, google-genai, httpx). Vercel menjalankan fungsi Python → `zanite.py` + tes Python-nya dipakai ulang. Halaman + fungsi satu asal → cek Origin tetap berlaku, tanpa CORS.
- Referensi di akun Mufid: Affanverse (`affanverse` Next.js + `affanverse-uncr` FastAPI, `affanverse-ai-backend.vercel.app`), masih READY sejak Juni 2026.
- File model + onnxruntime-web di-host sendiri supaya bisa di-cache offline.

### 7.3 Zanite online
- Rantai, prompt, penjaga, batas ukuran, encode ulang gambar sama dengan `zanite.py`, satu sumber kode.
- Mode HP: daftar deteksi dikirim HP bersama foto, diperlakukan sebagai petunjuk tak tepercaya (dibatasi, dibersihkan); foto tetap sumber utama.
- Key free tier di Environment Variables Vercel; tidak ada key berbayar di Vercel.
- Cold start: app membangunkan fungsi (cek-sehat tanpa LLM) saat app dibuka / Mulai. Cold start diukur, dicatat di laporan.
- Tanpa kode akses untuk pengguna. Batas laju sama dengan `config.yaml`: 4/menit per IP, 10/menit global, 200/hari global, plus cek Origin. Tujuannya menjaga Zanite tetap tersedia (tidak ada risiko uang).

### 7.4 Batas laju: memori dulu, lalu Redis
- Penghitung memori di serverless tidak akurat (beberapa salinan fungsi, reset saat nyala ulang).
- Penghitung di balik satu antarmuka (memori / Redis). Redis (Upstash free via Vercel Marketplace) dipilih kalau env var-nya ada; kalau Redis tidak bisa dihubungi → jatuh ke memori, Zanite tetap jalan.

### 7.5 Tunnel
- Spike: `cloudflared` quick tunnel, latensi lewat data seluler vs hotspot, cek Origin Zanite lewat tunnel.
- Kalau layak: cara resmi kedua dengan token akses di link. Kalau tidak: angka masuk laporan.

### 7.6 Log di mode HP
- "Salin log Zanite" pindah ke `?debug=1`; di mode HP satu-satunya cara ambil log. Tidak ada kirim log otomatis (privasi).

### 7.7 Pengujian (otomatis dulu)
- UI identik (file UI build online = `src/web`, kecuali penanda otak).
- Paritas otak HP vs pipeline Python.
- Zanite online: tes Python yang ada + tes jalur deteksi dari klien, cek-sehat, Redis + jatuh ke memori.
- Uji asap headless dengan kamera palsu (video tanpa wajah, bukan lokasi test).
- Manual hanya di akhir: satu tes jalan di HP + pengukuran spike tunnel.

## 8. Urutan kerja
1. Sampai Rabu: `main` tidak disentuh.
2. Otak HP + paritas otomatis (Rencana 1).
3. Zanite online di Vercel + tes + pembangun cold start.
4. Deploy, cache offline, uji asap otomatis.
5. Spike tunnel (paralel).
6. Satu tes jalan HP → merge → bahan laporan/video sebelum 12 Des.
7. Redis (dilepas pertama kalau waktu habis).
8. B (eksperimen di branch sendiri; puas → merge, tidak → hapus branch).
