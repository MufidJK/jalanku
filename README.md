<div align="center">

<img src="src/web/ikon/ikon-512.png" alt="Logo JalanKu" width="120">

# JalanKu

**Pendamping jalan kaki berbasis kamera HP yang mendeteksi rintangan dan memberi peringatan suara.**

[🇮🇩 Bahasa Indonesia](README.md) | [🇬🇧 English](README.en.md)

[![Python](https://img.shields.io/badge/Python-3.12.10-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.163.1-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Ultralytics YOLO](https://img.shields.io/badge/Ultralytics_YOLO-8.4.188-111F68?style=for-the-badge&logo=ultralytics&logoColor=white)](https://www.ultralytics.com/)
[![PyTorch](https://img.shields.io/badge/PyTorch-2.14.1-EE4C2C?style=for-the-badge&logo=pytorch&logoColor=white)](https://pytorch.org/)
[![OpenCV](https://img.shields.io/badge/OpenCV-5.0.0.93-5C3EE8?style=for-the-badge&logo=opencv&logoColor=white)](https://opencv.org/)

[![ONNX Runtime Web](https://img.shields.io/badge/ONNX_Runtime_Web-1.31.1-005CED?style=for-the-badge&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![WebGPU](https://img.shields.io/badge/WebGPU-005A9C?style=for-the-badge&logo=webgpu&logoColor=white)](https://www.w3.org/TR/webgpu/)
[![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)](https://web.dev/explore/progressive-web-apps)
[![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://vercel.com/)
[![Upstash Redis](https://img.shields.io/badge/Upstash_Redis-00E9A3?style=for-the-badge&logo=upstash&logoColor=black)](https://upstash.com/)
[![Google Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Groq](https://img.shields.io/badge/Groq-F55036?style=for-the-badge)](https://groq.com/)

[![Live Demo](https://img.shields.io/badge/Live_Demo-jalanku--id.vercel.app-2EA043?style=for-the-badge&logo=vercel&logoColor=white)](https://jalanku-id.vercel.app)
[![Video](https://img.shields.io/badge/Video_Presentasi-YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/jaL4x1J38OY)

</div>

> ⚠️ JalanKu adalah **prototipe pendamping tongkat**, bukan pengganti alat
> bantu mobilitas resmi. Perkiraan jarak hanya kasar.

---

## 📌 Tentang

JalanKu adalah aplikasi web yang mendeteksi rintangan dan jalur jalan secara real-time untuk pejalan kaki tunanetra atau low vision, lalu memberi peringatan lewat suara, getar, dan layar. Kamera HP dipakai di dada atau dipegang setinggi muka, menghadap lurus ke depan. Proyek ini adalah UAS mata kuliah Machine Learning di Universitas Bunda Mulia. Ada dua cara menjalankannya dengan UI yang sama: **mode HP** (model jalan langsung di browser HP, tanpa server) dan **mode laptop** (HP mengirim frame ke server FastAPI di laptop yang menjalankan model lebih besar).

Konsepnya seperti **pemandu awas** (*sighted guide*): pendamping yang berjalan sedikit di depan, melihat jalur lebih dulu, lalu memberi tahu rintangan lewat suara. JalanKu melengkapi tongkat, bukan menggantikannya.

---

## ✨ Fitur

- 🎯 **Deteksi objek** - 8 kelas kotak: pilar, pohon (batang), tepian, orang, tanaman_pot, kursi, kendaraan, tangga ([`docs/kelas.md`](docs/kelas.md)).
- 🛣️ **Segmentasi jalur** - 3 kelas: jalur_jalan, jalan_kendaraan, tangga; dipakai untuk "Jalur terhalang", "Tangga di depan", "Area kendaraan, hati-hati", dan "Hati-hati, jalur tidak terlihat".
- 🧭 **Peringatan spasial** - posisi kiri/depan/kanan dan jarak dekat/sedang/jauh, dengan tiga tingkat bahaya; tingkat 3 memotong suara yang sedang berbunyi dan memicu getar.
- 🔊 **Suara seragam** - 68 kalimat tetap diputar dari klip rekaman supaya suaranya sama di semua HP; TTS browser tetap jadi cadangan.
- 🕶️ **Mode suara** - layar gelap tanpa perlu melihat layar; peringatan lewat suara dan getar, tekan lama 2 detik untuk keluar.
- 🗣️ **Asisten suara Zanite** - dipanggil dengan kata "Zanite" tanpa tombol, menjelaskan sekitar lewat LLM; butuh internet dan mengirim satu foto hanya saat dipanggil.
- 📱 **Mode HP on-device** - model berjalan di browser dengan WebGPU (cadangan wasm); frame kamera tidak pernah meninggalkan HP.
- 📲 **PWA** - bisa diinstal ke layar utama dan berjalan offline setelah dimuat pertama kali (kecuali Zanite).
- 🔐 **Model terenkripsi per build** - AES-256-GCM dengan kunci baru tiap build. Kuncinya ikut ke browser, jadi ini hanya menghalangi unduhan langsung, bukan orang yang sengaja membongkar halaman.

---

## 🧠 Cara Kerja

```mermaid
flowchart TD
    K["Kamera HP"] --> O{"Otak"}
    O -->|mode HP| H["ONNX kotak + seg<br/>di browser HP<br/>(WebGPU / wasm)"]
    O -->|mode laptop| L["Server FastAPI<br/>ensemble 4 YOLO + seg"]
    H --> G["Logika peringatan<br/>stabilisasi, posisi,<br/>jarak, tingkat"]
    L --> G
    G --> S["Suara<br/>klip rekaman / TTS<br/>+ getar tingkat 3"]
    G --> Y["Layar<br/>zona kiri/tengah/kanan"]
    W["Kata bangun 'Zanite'"] --> F["Foto + deteksi terakhir"]
    F --> A["POST /api/zanite"]
    A --> M["Gemini / Groq"]
    M --> T["Jawaban lewat TTS"]
```

- **Mode HP:** [`src/web/otak-hp.js`](src/web/otak-hp.js) menjalankan dua model ONNX (kotak dan segmentasi, imgsz 416, fp16) dengan ONNX Runtime Web, lalu [`src/web/logika.js`](src/web/logika.js) memilih peringatan.
- **Mode laptop:** [`src/server/main.py`](src/server/main.py) menerima frame di `POST /api/deteksi`, menjalankan ensemble 4 model YOLO yang digabung dengan WBF plus model segmentasi ([`config.yaml`](src/server/config.yaml)), lalu [`src/server/logika.py`](src/server/logika.py) memilih peringatan. Logika JavaScript dan Python diuji identik.
- **Logika peringatan:** objek harus muncul di 2 dari 3 frame (stabilisasi), posisi dari zona tengah 40% lebar layar, jarak dari tepi bawah kotak, skor = bobot kelas x posisi x jarak; satu peringatan per frame.
- **Suara:** [`src/web/suara.js`](src/web/suara.js) memutar klip rekaman untuk kalimat tetap dan memakai TTS untuk sisanya.
- **Zanite:** [`src/web/zanite.js`](src/web/zanite.js) mendengar kata bangun, mengirim satu foto dan deteksi terakhir ke `/api/zanite` (server laptop atau fungsi Vercel), lalu jawaban Gemini/Groq dibacakan TTS. Kunci API hanya ada di server.

---

## 🛠️ Tech Stack

| Kategori | Teknologi | Versi | Fungsi |
|---|---|---|---|
| Model & Pelatihan | Ultralytics YOLO (basis YOLO26n) | 8.4.188 | Deteksi kotak dan segmentasi |
| Model & Pelatihan | PyTorch (CUDA 13.2) | 2.14.1 | Pelatihan dan inferensi di laptop |
| Model & Pelatihan | OpenCV | 5.0.0.93 | Baca gambar dan video |
| Model & Pelatihan | ONNX (fp16) | - | Format model untuk otak HP |
| Model & Pelatihan | Jupyter (ipykernel) | 7.4.0 | Notebook dataset, training, evaluasi, aplikasi |
| Server (mode laptop) | Python | 3.12.10 | Bahasa server dan alat |
| Server (mode laptop) | FastAPI | 0.163.1 | API `/api/deteksi`, `/api/status`, `/api/zanite` |
| Server (mode laptop) | Uvicorn | 0.54.0 | Server HTTPS lokal |
| Server (mode laptop) | PyYAML | 6.0.3 | Membaca `config.yaml` |
| Web/HP | HTML, CSS, JavaScript | - | UI tanpa framework ([`src/web/`](src/web/)) |
| Web/HP | ONNX Runtime Web | 1.31.1 | Inferensi di browser (di-host sendiri) |
| Web/HP | WebGPU / WebAssembly | - | Backend inferensi (wasm sebagai cadangan) |
| Web/HP | Web Speech API | - | Pengenal kata bangun dan TTS cadangan |
| Web/HP | Service worker + manifest | - | PWA dan cache offline |
| Asisten (Zanite) | Google Gemini (google-genai) | 3.6.1 | LLM utama |
| Asisten (Zanite) | Groq (lewat httpx) | 0.28.1 | LLM cadangan |
| Deploy & Infrastruktur | Vercel (fungsi Python 3.12) | - | Hosting mode HP dan `/api/zanite` online |
| Deploy & Infrastruktur | Upstash Redis | - | Batas laju Zanite bersama (opsional) |
| Deploy & Infrastruktur | Node.js + onnxruntime-node | ^1.31.1 | Menjalankan tes JavaScript |

---

## 📱 Cara Pakai di HP (paling mudah)

1. Buka **https://jalanku-id.vercel.app** di Chrome Android.
2. Tekan **Mulai**.
3. Izinkan kamera (dan mikrofon kalau mau memakai Zanite).
4. Pakai HP di dada atau dipegang setinggi muka, menghadap lurus ke depan.

> 📍 Dataset dan test set direkam dari dua posisi, HP di dada dan setinggi mata, dan di test tidak ada beda yang
> berarti antara keduanya (recall peringatan tingkat frame 0,67 di dada, 0,68 setinggi mata). Dalam uji coba harian
> tim, HP juga sering dipegang setinggi muka dan tetap berfungsi. Perkiraan jarak (dekat/sedang/jauh) ikut berubah
> saat sudut kamera berubah, jadi pertahankan posisi yang sama selama berjalan. Untuk pemakaian sambil memegang
> tongkat, sebaiknya HP dipasang (penyangga dada atau kepala) agar tangan tetap bebas.

**Instal sebagai aplikasi:** menu Chrome (⋮) -> "Instal aplikasi" atau "Tambahkan ke layar utama". Pembukaan pertama mengunduh sekitar 40 MB (pakai wifi); sesudahnya aplikasi jalan offline, kecuali Zanite.

**Pembaruan:** buka aplikasi sekali saat online, tutup aplikasinya sepenuhnya, lalu buka lagi.

> 💡 **Tips:** tambahkan `?debug=1` di alamat untuk melihat waktu per tahap di pil info.

| Kontrol | Fungsi |
|---|---|
| **Mulai** / **Berhenti** | Menyalakan atau mematikan kamera dan deteksi |
| **Bisu** | Mematikan suara peringatan |
| **Atur** | Kecepatan bicara, volume, dan jeda (kirim gambar, ulang suara, ulang benda ringan) |
| **Mode suara** | Layar gelap, peringatan lewat suara dan getar; tekan lama 2 detik untuk keluar |
| Ucapkan **"Zanite"** | Memanggil asisten suara, lalu ucapkan pertanyaan |

---

## 💻 Menjalankan Mode Laptop

### Prasyarat

- Windows (skrip `.bat` dan PowerShell); Python **3.12.10**; Git.
- GPU NVIDIA disarankan (CUDA 13.2). Tanpa GPU, server otomatis memakai CPU, tetapi jauh lebih lambat.
- Node.js hanya untuk tes dan [`tools/suara_kalimat.py`](tools/suara_kalimat.py); ffmpeg hanya untuk [`tools/potong_suara.py`](tools/potong_suara.py).
- Chrome (Android untuk HP).

### 1. Clone & instal

Clone ke `C:\jalanku` (skrip HTTPS tim memakai path itu).

```powershell
cd C:\
git clone https://github.com/MufidJK/jalanku.git
cd jalanku
py -3.12 -m venv venv
venv\Scripts\activate
pip install torch==2.14.1 torchvision==0.29.1 --index-url https://download.pytorch.org/whl/cu132
pip install -r requirements.txt
```

Tanpa GPU NVIDIA, ganti `cu132` dengan `cpu`. Di macOS/Linux, aktivasi venv berbeda:

```bash
python3.12 -m venv venv
source venv/bin/activate
```

### 2. Model

File model (.pt / .onnx) dan dataset tidak disertakan di repo karena ukuran dan privasi data kampus; tersedia melalui berkas pengumpulan UAS.

| File yang dibutuhkan | Dipakai oleh |
|---|---|
| `models/ronde2/r2-kotak-v3-960_best.pt` | Server (ensemble kotak) |
| `models/ronde2/r4-kotak-v3-960-seed1_best.pt` | Server (ensemble kotak) |
| `models/ronde2/r4-kotak-v4-960_best.pt` | Server (ensemble kotak) |
| `models/ronde2/r4-kotak-v3-1280_best.pt` | Server (ensemble kotak) |
| `models/ronde2/r2-seg-v3_best.pt` | Server (segmentasi) |
| `models/onnx/hp_box_416_fp16.onnx`, `models/onnx/hp_seg_416_fp16.onnx` | Otak HP |
| `vendor/ort-1.31.1/` (dari `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/`) | Otak HP |

Laptop lemah bisa memakai satu model saja; caranya tertulis di komentar [`config.yaml`](src/server/config.yaml). Untuk otak HP, salin model ke `src/web/model-hp/`:

```powershell
venv\Scripts\python tools\siapkan_model_web.py --force
```

### 3. Variabel lingkungan

Salin `.env.example` menjadi `.env`, lalu isi nilainya (lihat [Variabel Lingkungan](#-variabel-lingkungan)).

```powershell
Copy-Item .env.example .env
```

```bash
cp .env.example .env
```

### 4. Jalankan

Klik dua kali `jalankan-server.bat`. Jendela mencetak semua alamat laptop, misalnya `https://192.168.137.1:8000/` (baris bertanda hotspot laptop) dan `https://localhost:8000/`. Buka alamat itu di laptop, atau di HP yang tersambung ke hotspot/Wi-Fi yang sama. Chrome akan memberi peringatan sertifikat self-signed: pilih Lanjutkan. Detail: [`docs/cara-menjalankan.md`](docs/cara-menjalankan.md).

> ⚠️ `jalankan-server.bat` memanggil `data\https\jalankan-https.ps1` dan sertifikat `data\https\jalanku.crt` / `jalanku.key`. Ketiganya ada di `data/` yang tidak masuk Git, dan cara membuat sertifikatnya tidak didokumentasikan di repo. Untuk mode laptop, minta berkas ini dari tim.

---

## 🔑 Variabel Lingkungan

| Variabel | Fungsi | Wajib? | Dipakai di |
|---|---|---|---|
| `GEMINI_API_KEY` | Kunci Gemini untuk Zanite (model utama) | Minimal satu dari Gemini/Groq agar Zanite hidup | Keduanya |
| `GROQ_API_KEY` | Kunci Groq untuk Zanite (cadangan) | Minimal satu dari Gemini/Groq agar Zanite hidup | Keduanya |
| `KV_REST_API_URL` | Alamat REST Upstash Redis untuk batas laju bersama | Tidak (tanpa ini batas laju di memori) | Vercel |
| `KV_REST_API_TOKEN` | Token REST Upstash Redis | Tidak (pasangan `KV_REST_API_URL`) | Vercel |
| `ROBOFLOW_API_KEY` | Hanya dipakai kode lama di [`reference/`](reference/) | Tidak | Laptop |
| `JALANKU_REKAM` | `1` = server menyimpan frame yang diterima ke `data/rekam/` | Tidak (mati secara bawaan) | Laptop |

> 🔑 **Tempat mendapatkan API key:** [Google AI Studio](https://aistudio.google.com/apikey) (Gemini), [Groq Console](https://console.groq.com/keys) (Groq), dan Upstash lewat [Vercel Marketplace](https://vercel.com/marketplace/upstash).

Di Vercel, isi kunci sebagai Environment Variable bertipe Sensitive. Jangan pernah commit `.env`.

---

## 📂 Struktur Proyek

```text
jalanku/
├── data/                    # dataset, rekaman, hasil eksperimen (tidak di git)
├── docs/                    # dokumentasi, hasil evaluasi, logo
│   ├── logo/                # logo dan ikon JalanKu
│   └── tim/                 # profil anggota tim
├── models/                  # bobot .pt dan .onnx (tidak di git)
├── notebooks/               # 01_dataset, 02_training, 03_evaluasi, 04_aplikasi
├── reference/               # kode lama, hanya referensi
├── spike/                   # percobaan awal (otak HP, Zanite)
├── src/
│   ├── server/              # server FastAPI (mode laptop)
│   │   ├── main.py          # rute API dan file statis
│   │   ├── config.yaml      # model, ambang, aturan peringatan, Zanite
│   │   ├── deteksi.py       # inferensi YOLO kotak + seg
│   │   ├── ensemble.py      # penggabungan WBF
│   │   ├── logika.py        # logika peringatan (Python)
│   │   ├── zanite.py        # asisten Zanite: rantai LLM, batas laju, penjaga
│   │   └── zanite_vercel.py # fungsi Zanite untuk Vercel
│   └── web/                 # aplikasi web / PWA
│       ├── index.html       # halaman utama
│       ├── app.js           # kamera, alur utama, UI
│       ├── logika.js        # logika peringatan (JavaScript)
│       ├── otak-hp.js       # otak HP: ONNX Runtime Web
│       ├── suara.js         # klip rekaman + TTS
│       ├── zanite.js        # kata bangun dan Zanite di HP
│       ├── rekam-suara.html # alat rekam suara (tidak ikut build Vercel)
│       ├── suara-rekaman/   # 68 klip mp3 + manifest.json
│       └── model-hp/        # model HP terenkripsi/polos (tidak di git)
├── tests/                   # logika, otak_hp, suara, zanite
├── tools/                   # alat dataset, training, evaluasi, build
│   ├── bangun_hp.py         # build dist-hp untuk Vercel
│   ├── siapkan_model_web.py # salin model ke src/web/model-hp
│   ├── suara_kalimat.py     # daftar kalimat tetap
│   └── potong_suara.py      # potong rekaman jadi klip
├── vendor/                  # onnxruntime-web 1.31.1 (tidak di git)
├── dist-hp/                 # hasil build Vercel (tidak di git)
├── venv/                    # virtual environment Python (tidak di git)
├── .env.example             # nama variabel lingkungan
├── jalankan-server.bat      # jalankan server HTTPS mode laptop
├── jalankan-tes-hp.bat      # halaman tes model di HP (spike, port 8443)
├── package.json             # onnxruntime-node untuk tes
└── requirements.txt         # dependensi Python server
```

---

## 📊 Hasil Evaluasi

| Komponen | Metrik | Hasil | Sumber |
|---|---|---|---|
| Model kotak laptop (ensemble 4 YOLO), test 91 frame | mAP50 / mAP50-95 / F1 | 0,305 / 0,172 / 0,308 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Model kotak laptop, val 54 frame | mAP50 / F1 | 0,613 / 0,583 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Peringatan tingkat frame, test | presisi / recall | 1,00 (0 salah dari 48 frame tanpa rintangan) / 0,67 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Segmentasi `r2-seg-v3`, test | IoU piksel jalur_jalan / jalan_kendaraan | 0,809 / 0,028 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Model HP kotak (416, ONNX fp16), val | box mAP50 | 0,440 | `data/model-hp/5b/hasil.md` (lokal) |
| Model HP seg (416), val | mask mAP50 | 0,572 | `data/model-hp/5b/hasil.md` (lokal) |
| Otak HP JS vs Python, 54 frame val | peringatan sama / objek cocok / IoU mask | 54/54 / 0,990 dan 0,976 / 0,998 | [tests/otak_hp](tests/otak_hp/README.md) |
| Logika JS vs Python | keluaran identik | 100% | [tests/logika](tests/logika/README.md) |

**Kecepatan otak HP (diukur 1 Des 2026, Poco M4 Pro, kamera 640x853, median 30 frame)**

| Backend | Kotak | Seg | Total per frame |
|---|---|---|---|
| WebGPU | 145-223 ms | 200-271 ms | ±400-570 ms |
| wasm (cadangan) | - | - | ±3,6-6,3 detik |
| Laptop RTX 4060, otak HP yang sama | - | - | 37 ms |

±85-90% waktu per frame ada di dua jaringan saraf, bukan di kode JavaScript.

Test set (selasar dan pot lantai 11, taman-ubm; 91 frame) berasal dari lokasi yang tidak dipakai untuk training, dan dievaluasi **satu kali** sesudah model dan ambang dikunci ([`docs/test-set.md`](docs/test-set.md)).

<p align="center">
  <img src="docs/gambar/kelas.png" alt="Grafik jumlah instance per kelas, train vs val" width="700">
  <br><sub>Jumlah instance per kelas kotak: train (kampus x4 + publik) vs val (54 frame). Sumber: notebook 01, sel 18.</sub>
</p>

<p align="center">
  <img src="docs/gambar/kurva-training.png" alt="Kurva loss dan mAP pelatihan r4-kotak-v3-1280" width="700">
  <br><sub>Kurva pelatihan r4-kotak-v3-1280, salah satu dari 4 anggota ensemble kotak; epoch terbaik 33 dari 63. Sumber: notebook 02, sel 25.</sub>
</p>

<p align="center">
  <img src="docs/gambar/confusion-matrix-test.png" alt="Matriks konfusi ensemble C2 di test set" width="700">
  <br><sub>Matriks konfusi ensemble kotak (C2) di test, 91 frame, ambang terkunci: 77 TP, 103 FP, 160 FN. Sumber: notebook 03, sel 35.</sub>
</p>

---

## 📓 Notebook

| Notebook | Isi |
|---|---|
| [01_dataset.ipynb](notebooks/01_dataset.ipynb) | Kelas, sumber data, pembagian train/val/test per lokasi, pra-pemrosesan, jumlah gambar dan instance |
| [02_training.ipynb](notebooks/02_training.ipynb) | Semua run pelatihan, aturan pemilihan tiap ronde, kurva pelatihan model final, overfitting dan early stopping |
| [03_evaluasi.ipynb](notebooks/03_evaluasi.ipynb) | Protokol evaluasi, perbandingan model di val, ambang per kelas, matriks konfusi val dan test, hasil test |
| [04_aplikasi.ipynb](notebooks/04_aplikasi.ipynb) | Arsitektur HP-server, logika peringatan, kecepatan, ablasi aturan peringatan, catatan uji pemakaian |

Notebook disimpan beserta keluarannya, jadi GitHub langsung menampilkan tabel dan grafiknya tanpa perlu dijalankan. Menjalankan ulang butuh `data/` dan `runs/` yang tidak ada di Git ([`notebooks/README.md`](notebooks/README.md)).

---

## ⚠️ Keterbatasan

- Akurasi turun sekitar setengah di lokasi yang belum pernah dilihat (domain gap), terutama taman dan bangku.
- Set validasi kecil (54 frame), jadi angka val terlalu optimis.
- Jarak hanya heuristik dari posisi tepi bawah kotak, dan ikut berubah saat sudut kamera berubah.
- Angka evaluasi hanya mencakup HP di dada dan setinggi mata; posisi lain (misalnya HP dipegang rendah) belum diukur.
- Segmentasi `jalan_kendaraan` lemah: IoU 0,03 di test.
- Mode HP lebih lambat dan kurang akurat daripada mode laptop (val box mAP50 0,440 vs 0,613).
- WebGPU dibutuhkan untuk kecepatan yang layak; dengan wasm satu frame butuh beberapa detik.
- Zanite bergantung pada API LLM tier gratis (bisa lambat atau kena batas harian) dan mengirim satu foto saat dipanggil.
- Mikrofon HP yang tertutup baju menurunkan pengenalan kata "Zanite".

---

## 🧪 Pengujian

Sekali pasang: `npm install` di root repo, dan `venv\Scripts\python -m pip install onnx==1.23.2 onnxruntime==1.31.1 pytest==9.2.0`. Semua perintah dijalankan dari root repo.

| Suite | Perintah | Isi |
|---|---|---|
| otak_hp (node) | `node --test "tests/otak_hp/*.test.mjs"` | Inti otak HP, decode, service worker |
| otak_hp (pytest) | `venv\Scripts\python -m pytest tests\otak_hp -q` | Build HP, enkripsi, siapkan model, referensi |
| logika | `node tests\logika\cek_logika.mjs` | Logika JS identik dengan Python (butuh `data/logika-js/`) |
| paritas | `node tests\otak_hp\cek_paritas.mjs` | Otak HP JS vs Python di 54 frame val (butuh `data/otak-hp/referensi/`) |
| zanite alur | `node tests\zanite\tes_alur.js` | Alur Zanite di HP, penyaring gema |
| zanite aturan | `node tests\zanite\tes_aturan.js` | Aturan keputusan Zanite |
| zanite cocok | `node tests\zanite\tes_cocok.js` | Pencocok kata bangun |
| zanite server | `venv\Scripts\python tests\zanite\tes_server.py` | API Zanite di server laptop |
| zanite vercel | `venv\Scripts\python tests\zanite\tes_vercel.py` | Fungsi Zanite di Vercel |
| zanite redis | `venv\Scripts\python tests\zanite\tes_redis.py` | Batas laju lewat Upstash (palsu, tanpa jaringan) |
| suara (node) | `node --test tests\suara\klip.test.mjs` | Pemutar klip rekaman |
| suara (pytest) | `venv\Scripts\python -m pytest tests\suara -q` | Build klip dan `potong_suara.py` |

---

## 🚢 Deploy ke Vercel (mode HP online)

1. **Prasyarat:** Vercel CLI terpasang dan sudah login, venv siap, model HP dan `vendor/ort-1.31.1/` ada (lihat [Model](#2-model)).
2. **Siapkan model HP:** `venv\Scripts\python tools\siapkan_model_web.py --force`
3. **Build:**
   ```powershell
   venv\Scripts\python tools\bangun_hp.py --force
   ```
   Build menyalin `src/web` ke `dist-hp/`, mengenkripsi `kotak.onnx` dan `seg.onnx` (AES-256-GCM, kunci baru tiap build), membuat `sw.js` dan `vercel.json`, menambah fungsi Python Zanite di `api/`, dan tidak menyertakan `rekam-suara.html`. Build menolak jalan kalau `model-hp` belum siap atau ada klip suara yang hilang.
4. **Preview:** `vercel deploy dist-hp --scope <tim>`
5. **Tes preview di HP:** kamera, peringatan, Zanite, dan `/api/status` (menampilkan `zanite` dan `batas_laju`).
6. **Produksi:** `vercel deploy dist-hp --prod --scope <tim>`

Isi `GEMINI_API_KEY` dan `GROQ_API_KEY` sebagai Environment Variable Sensitive di proyek Vercel. Upstash Redis dipasang lewat Vercel Marketplace (`KV_REST_API_URL`, `KV_REST_API_TOKEN`); kalau tidak ada atau tidak bisa dihubungi, batas laju memakai memori dan Zanite tetap jalan.

---

## 🎙️ Rekam Ulang Suara Seragam

1. **Kenapa:** TTS tiap HP berbeda suaranya; klip rekaman membuat suara peringatan sama di semua HP.
2. Kalau kalimat app berubah, buat ulang daftarnya: `venv\Scripts\python tools\suara_kalimat.py` (butuh Node.js).
3. Jalankan server laptop (`jalankan-server.bat`), lalu buka `https://<alamat-laptop>:8000/rekam-suara.html` di HP.
4. Mulai rekam layar dengan audio perangkat saja (tanpa mikrofon), tekan **Mulai**, tunggu sampai semua kalimat selesai.
5. Salin video ke laptop, lalu potong (butuh ffmpeg):
   ```powershell
   venv\Scripts\python tools\potong_suara.py rekaman.mp4 --force
   ```
   Opsi: `--mulai` / `--akhir` (detik, buang bunyi di luar rentang), `--ambang-db`, `--diam-min-ms`. `--force` diperlukan karena `src/web/suara-rekaman/` sudah berisi klip.
6. **Pemeriksaan otomatis:** jumlah bagian bicara harus sama persis dengan jumlah kalimat (kalau tidak, keluar dengan kode 2), dan durasi harus berkorelasi dengan panjang kalimat (Spearman >= 0,9, tidak ada klip menyimpang lebih dari 2,5x; kalau tidak, kode 3). Hasilnya mp3 per kalimat + `manifest.json`.
7. Jalankan tes suara. `rekam-suara.html` tidak ikut build Vercel.

---

## 👥 Tim

| Nama | Peran |
|---|---|
| [Mufid Refaya](https://github.com/MufidJK) | Ketua tim; pelatihan model, aplikasi web, server, Zanite, deploy |
| Nicksen Randitya Yogitama | Panduan anotasi v1.0, server v1 |
| Marcelino Kenzu Tumampas | Survei dataset, perekaman video, web v1/v2 |

Mata kuliah Machine Learning - Universitas Bunda Mulia, 2026.

---

## 📄 Lisensi & Kredit

Repo ini belum memiliki lisensi open-source; seluruh hak cipta milik tim.

- **Dataset publik:** ROD-Dataset (MIT), OOD (CC BY 4.0), Unstructured Road Obstacle Detection (CC BY 4.0), Dataset Lingkungan Trotoar Ver2 (CC BY 4.0), Sidewalk Segment (CC BY-SA 4.0; diunduh, tidak dipakai). Atribusi lengkap: [`docs/dataset-publik.md`](docs/dataset-publik.md).
- **Pihak ketiga:** [ONNX Runtime Web](https://onnxruntime.ai/) (salinan di-host sendiri), API [Google Gemini](https://ai.google.dev/) dan [Groq](https://groq.com/), font Plus Jakarta Sans ([OFL](src/web/fonts/OFL.txt)).
