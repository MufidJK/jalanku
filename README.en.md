<div align="center">

<img src="src/web/ikon/ikon-512.png" alt="Logo JalanKu" width="120">

# JalanKu

**A phone-camera walking companion that detects obstacles and gives spoken warnings.**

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
[![Video](https://img.shields.io/badge/Video_Presentation-YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/jaL4x1J38OY)

</div>

> ⚠️ JalanKu is a **prototype that complements the white cane**, not a
> replacement for official mobility aids. Distance estimates are only rough.

---

## 📌 About

JalanKu is a web app that detects obstacles and walkable paths in real time for blind and low-vision pedestrians, then warns them through voice, vibration, and the screen. The phone camera is worn on the chest or held at face level, facing straight ahead. The project is the final exam (UAS) project for the Machine Learning course at Universitas Bunda Mulia. It runs in two ways with the same UI: **HP mode** (phone mode: the models run directly in the phone's browser, no server) and **laptop mode** (the phone sends frames to a FastAPI server on a laptop that runs larger models).

The idea follows the **sighted guide** technique: a companion that walks slightly ahead, sees the path first and announces obstacles by voice. JalanKu complements the white cane; it does not replace it.

---

## ✨ Features

- 🎯 **Object detection** - 8 box classes: pilar (pillar), pohon (tree trunk), tepian (curb/edge), orang (person), tanaman_pot (potted plant), kursi (chair), kendaraan (vehicle), tangga (stairs) ([`docs/kelas.md`](docs/kelas.md)).
- 🛣️ **Path segmentation** - 3 classes: jalur_jalan (walkway), jalan_kendaraan (road), tangga (stairs); used for "Jalur terhalang" (path blocked), "Tangga di depan" (stairs ahead), "Area kendaraan, hati-hati" (vehicle area, careful), and "Hati-hati, jalur tidak terlihat" (careful, path not visible).
- 🧭 **Spatial warnings** - position kiri/depan/kanan (left/ahead/right) and distance dekat/sedang/jauh (near/medium/far), with three danger levels; level 3 interrupts any speech in progress and triggers vibration.
- 🔊 **Uniform recorded voice** - 68 fixed sentences are played from recorded clips so the voice is the same on every phone; the browser's TTS remains the fallback.
- 🕶️ **Mode suara** (voice mode) - a dark screen for hands-free use; warnings by voice and vibration, long-press for 2 seconds to exit.
- 🗣️ **Zanite voice assistant** - called with the word "Zanite", no button, and describes the surroundings using an LLM; needs internet and sends one photo only when called.
- 📱 **On-device HP mode** - the models run in the browser with WebGPU (wasm fallback); camera frames never leave the phone.
- 📲 **PWA** - installable to the home screen and works offline after the first load (except Zanite).
- 🔐 **Model encrypted per build** - AES-256-GCM with a new key for every build. The key ships to the browser, so this only deters direct downloads, not someone deliberately taking the page apart.

---

## 🧠 How It Works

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

(Diagram labels are in Indonesian: *otak* = brain, *kotak* = box model, *logika peringatan* = warning logic, *suara* = voice, *layar* = screen, *kata bangun* = wake word.)

- **HP mode:** [`src/web/otak-hp.js`](src/web/otak-hp.js) runs two ONNX models (box and segmentation, imgsz 416, fp16) with ONNX Runtime Web, then [`src/web/logika.js`](src/web/logika.js) picks the warning.
- **Laptop mode:** [`src/server/main.py`](src/server/main.py) receives frames at `POST /api/deteksi`, runs an ensemble of 4 YOLO models merged with WBF plus a segmentation model ([`config.yaml`](src/server/config.yaml)), then [`src/server/logika.py`](src/server/logika.py) picks the warning. The JavaScript and Python logic are tested to be identical.
- **Warning logic:** an object must appear in 2 of 3 frames (stabilisation), position comes from a centre zone 40% of the screen width, distance from the bottom edge of the box, score = class weight x position x distance; one warning per frame.
- **Voice:** [`src/web/suara.js`](src/web/suara.js) plays recorded clips for fixed sentences and uses TTS for the rest.
- **Zanite:** [`src/web/zanite.js`](src/web/zanite.js) listens for the wake word, sends one photo and the latest detections to `/api/zanite` (the laptop server or the Vercel function), and the Gemini/Groq answer is read out by TTS. API keys live only on the server.

---

## 🛠️ Tech Stack

| Category | Technology | Version | Purpose |
|---|---|---|---|
| Model & Training | Ultralytics YOLO (YOLO26n base) | 8.4.188 | Box detection and segmentation |
| Model & Training | PyTorch (CUDA 13.2) | 2.14.1 | Training and inference on the laptop |
| Model & Training | OpenCV | 5.0.0.93 | Reading images and video |
| Model & Training | ONNX (fp16) | - | Model format for the HP brain |
| Model & Training | Jupyter (ipykernel) | 7.4.0 | Dataset, training, evaluation, and app notebooks |
| Server (laptop mode) | Python | 3.12.10 | Server and tooling language |
| Server (laptop mode) | FastAPI | 0.163.1 | `/api/deteksi`, `/api/status`, `/api/zanite` API |
| Server (laptop mode) | Uvicorn | 0.54.0 | Local HTTPS server |
| Server (laptop mode) | PyYAML | 6.0.3 | Reading `config.yaml` |
| Web/HP | HTML, CSS, JavaScript | - | Framework-free UI ([`src/web/`](src/web/)) |
| Web/HP | ONNX Runtime Web | 1.31.1 | In-browser inference (self-hosted) |
| Web/HP | WebGPU / WebAssembly | - | Inference backend (wasm as fallback) |
| Web/HP | Web Speech API | - | Wake-word recognition and fallback TTS |
| Web/HP | Service worker + manifest | - | PWA and offline cache |
| Assistant (Zanite) | Google Gemini (google-genai) | 3.6.1 | Primary LLM |
| Assistant (Zanite) | Groq (via httpx) | 0.28.1 | Fallback LLM |
| Deploy & Infrastructure | Vercel (Python 3.12 function) | - | Hosting HP mode and online `/api/zanite` |
| Deploy & Infrastructure | Upstash Redis | - | Shared Zanite rate limit (optional) |
| Deploy & Infrastructure | Node.js + onnxruntime-node | ^1.31.1 | Running the JavaScript tests |

---

## 📱 Using It on a Phone (easiest)

1. Open **https://jalanku-id.vercel.app** in Chrome on Android.
2. Tap **Mulai** (Start).
3. Allow the camera (and the microphone if you want to use Zanite).
4. Wear the phone on your chest or hold it at face level, facing straight ahead.

> 📍 The dataset and the test set were recorded from two positions, phone on the chest and at eye level, and the
> test found no meaningful difference between them (frame-level warning recall 0.67 on the chest, 0.68 at eye
> level). In the team's day-to-day trials the phone was also often held at face level and still worked. Distance
> estimates (near/medium/far) shift when the camera angle changes, so keep the same position while walking. When
> walking with a cane, mount the phone (chest or head holder) so the hands stay free.

**Install as an app:** Chrome menu (⋮) -> "Instal aplikasi" (Install app) or "Tambahkan ke layar utama" (Add to home screen). The first load downloads about 40 MB (use wifi); afterwards the app works offline, except Zanite.

**Updates:** open the app once while online, close it fully, then open it again.

> 💡 **Tip:** add `?debug=1` to the address to see per-stage timing in the info pill.

| Control | What it does |
|---|---|
| **Mulai** (Start) / **Berhenti** (Stop) | Turns the camera and detection on or off |
| **Bisu** (Mute) | Mutes the spoken warnings |
| **Atur** (Settings) | Speech rate, volume, and delays (frame sending, repeating speech, repeating light objects) |
| **Mode suara** (voice mode) | Dark screen, warnings by voice and vibration; long-press for 2 seconds to exit |
| Say **"Zanite"** | Calls the voice assistant, then say your question |

---

## 💻 Running Laptop Mode

### Prerequisites

- Windows (`.bat` and PowerShell scripts); Python **3.12.10**; Git.
- An NVIDIA GPU is recommended (CUDA 13.2). Without a GPU the server falls back to CPU automatically, but it is much slower.
- Node.js only for tests and [`tools/suara_kalimat.py`](tools/suara_kalimat.py); ffmpeg only for [`tools/potong_suara.py`](tools/potong_suara.py).
- Chrome (on Android for the phone).

### 1. Clone & install

Clone into `C:\jalanku` (the team's HTTPS script uses that path).

```powershell
cd C:\
git clone https://github.com/MufidJK/jalanku.git
cd jalanku
py -3.12 -m venv venv
venv\Scripts\activate
pip install torch==2.14.1 torchvision==0.29.1 --index-url https://download.pytorch.org/whl/cu132
pip install -r requirements.txt
```

Without an NVIDIA GPU, replace `cu132` with `cpu`. On macOS/Linux, venv activation differs:

```bash
python3.12 -m venv venv
source venv/bin/activate
```

### 2. Models

The model files (.pt / .onnx) and datasets are not included in the repo because of their size and the privacy of campus data; they are available through the UAS submission files.

| Required file | Used by |
|---|---|
| `models/ronde2/r2-kotak-v3-960_best.pt` | Server (box ensemble) |
| `models/ronde2/r4-kotak-v3-960-seed1_best.pt` | Server (box ensemble) |
| `models/ronde2/r4-kotak-v4-960_best.pt` | Server (box ensemble) |
| `models/ronde2/r4-kotak-v3-1280_best.pt` | Server (box ensemble) |
| `models/ronde2/r2-seg-v3_best.pt` | Server (segmentation) |
| `models/onnx/hp_box_416_fp16.onnx`, `models/onnx/hp_seg_416_fp16.onnx` | HP brain |
| `vendor/ort-1.31.1/` (from `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/`) | HP brain |

A weaker laptop can use a single model; how to do that is written in the comments of [`config.yaml`](src/server/config.yaml). For the HP brain, copy the models into `src/web/model-hp/`:

```powershell
venv\Scripts\python tools\siapkan_model_web.py --force
```

### 3. Environment variables

Copy `.env.example` to `.env`, then fill in the values (see [Environment Variables](#-environment-variables)).

```powershell
Copy-Item .env.example .env
```

```bash
cp .env.example .env
```

### 4. Run

Double-click `jalankan-server.bat`. The window prints all laptop addresses, for example `https://192.168.137.1:8000/` (the line marked for the laptop hotspot) and `https://localhost:8000/`. Open that address on the laptop, or on a phone connected to the same hotspot/Wi-Fi. Chrome will show a self-signed certificate warning: choose Continue. Details: [`docs/cara-menjalankan.md`](docs/cara-menjalankan.md).

> ⚠️ `jalankan-server.bat` calls `data\https\jalankan-https.ps1` and the certificate `data\https\jalanku.crt` / `jalanku.key`. All three live in `data/`, which is not in Git, and how the certificate was made is not documented in the repo. For laptop mode, ask the team for these files.

---

## 🔑 Environment Variables

| Variable | Purpose | Required? | Used in |
|---|---|---|---|
| `GEMINI_API_KEY` | Gemini key for Zanite (primary model) | At least one of Gemini/Groq for Zanite to work | Both |
| `GROQ_API_KEY` | Groq key for Zanite (fallback) | At least one of Gemini/Groq for Zanite to work | Both |
| `KV_REST_API_URL` | Upstash Redis REST URL for the shared rate limit | No (without it the rate limit is in memory) | Vercel |
| `KV_REST_API_TOKEN` | Upstash Redis REST token | No (pair of `KV_REST_API_URL`) | Vercel |
| `ROBOFLOW_API_KEY` | Only used by the old code in [`reference/`](reference/) | No | Laptop |
| `JALANKU_REKAM` | `1` = the server saves received frames to `data/rekam/` | No (off by default) | Laptop |

> 🔑 **Where to get API keys:** [Google AI Studio](https://aistudio.google.com/apikey) (Gemini), [Groq Console](https://console.groq.com/keys) (Groq), and Upstash via the [Vercel Marketplace](https://vercel.com/marketplace/upstash).

On Vercel, set the keys as Sensitive Environment Variables. Never commit `.env`.

---

## 📂 Project Structure

```text
jalanku/
├── data/                    # datasets, recordings, experiment results (not in git)
├── docs/                    # documentation, evaluation results, logo
│   ├── logo/                # JalanKu logo and icons
│   └── tim/                 # team member profiles
├── models/                  # .pt and .onnx weights (not in git)
├── notebooks/               # 01_dataset, 02_training, 03_evaluasi, 04_aplikasi
├── reference/               # old code, reference only
├── spike/                   # early experiments (HP brain, Zanite)
├── src/
│   ├── server/              # FastAPI server (laptop mode)
│   │   ├── main.py          # API routes and static files
│   │   ├── config.yaml      # models, thresholds, warning rules, Zanite
│   │   ├── deteksi.py       # YOLO box + seg inference
│   │   ├── ensemble.py      # WBF merging
│   │   ├── logika.py        # warning logic (Python)
│   │   ├── zanite.py        # Zanite assistant: LLM chain, rate limit, guards
│   │   └── zanite_vercel.py # Zanite function for Vercel
│   └── web/                 # web app / PWA
│       ├── index.html       # main page
│       ├── app.js           # camera, main flow, UI
│       ├── logika.js        # warning logic (JavaScript)
│       ├── otak-hp.js       # HP brain: ONNX Runtime Web
│       ├── suara.js         # recorded clips + TTS
│       ├── zanite.js        # wake word and Zanite on the phone
│       ├── rekam-suara.html # voice recording tool (not in the Vercel build)
│       ├── suara-rekaman/   # 68 mp3 clips + manifest.json
│       └── model-hp/        # HP models, encrypted/plain (not in git)
├── tests/                   # logika, otak_hp, suara, zanite
├── tools/                   # dataset, training, evaluation, build tools
│   ├── bangun_hp.py         # builds dist-hp for Vercel
│   ├── siapkan_model_web.py # copies models into src/web/model-hp
│   ├── suara_kalimat.py     # list of fixed sentences
│   └── potong_suara.py      # cuts the recording into clips
├── vendor/                  # onnxruntime-web 1.31.1 (not in git)
├── dist-hp/                 # Vercel build output (not in git)
├── venv/                    # Python virtual environment (not in git)
├── .env.example             # environment variable names
├── jalankan-server.bat      # starts the laptop-mode HTTPS server
├── jalankan-tes-hp.bat      # model test page on the phone (spike, port 8443)
├── package.json             # onnxruntime-node for tests
└── requirements.txt         # server Python dependencies
```

---

## 📊 Evaluation Results

| Component | Metric | Result | Source |
|---|---|---|---|
| Laptop box model (4-YOLO ensemble), test 91 frames | mAP50 / mAP50-95 / F1 | 0.305 / 0.172 / 0.308 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Laptop box model, val 54 frames | mAP50 / F1 | 0.613 / 0.583 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Frame-level warning, test | precision / recall | 1.00 (0 false out of 48 obstacle-free frames) / 0.67 | [hasil-test-final.md](docs/hasil-test-final.md) |
| Segmentation `r2-seg-v3`, test | pixel IoU jalur_jalan / jalan_kendaraan | 0.809 / 0.028 | [hasil-test-final.md](docs/hasil-test-final.md) |
| HP box model (416, ONNX fp16), val | box mAP50 | 0.440 | `data/model-hp/5b/hasil.md` (local) |
| HP seg model (416), val | mask mAP50 | 0.572 | `data/model-hp/5b/hasil.md` (local) |
| HP brain JS vs Python, 54 val frames | same warning / objects matched / mask IoU | 54/54 / 0.990 and 0.976 / 0.998 | [tests/otak_hp](tests/otak_hp/README.md) |
| Logic JS vs Python | identical output | 100% | [tests/logika](tests/logika/README.md) |

**HP brain speed (measured 1 Dec 2026, Poco M4 Pro, camera 640x853, median of 30 frames)**

| Backend | Box | Seg | Total per frame |
|---|---|---|---|
| WebGPU | 145-223 ms | 200-271 ms | ±400-570 ms |
| wasm (fallback) | - | - | ±3.6-6.3 seconds |
| Laptop RTX 4060, same HP brain | - | - | 37 ms |

±85-90% of the time per frame is spent in the two neural networks, not in the JavaScript code.

The test set (floor 11 corridor and planters, taman-ubm; 91 frames) comes from locations not used for training, and was evaluated **once**, after the models and thresholds were locked ([`docs/test-set.md`](docs/test-set.md)).

<p align="center">
  <img src="docs/gambar/kelas.png" alt="Chart of instance counts per class, train vs val" width="700">
  <br><sub>Instances per box class: train (campus x4 + public) vs val (54 frames). Source: notebook 01, cell 18.</sub>
</p>

<p align="center">
  <img src="docs/gambar/kurva-training.png" alt="Training loss and mAP curves for r4-kotak-v3-1280" width="700">
  <br><sub>Training curves of r4-kotak-v3-1280, one of the 4 box-ensemble members; best epoch 33 of 63. Source: notebook 02, cell 25.</sub>
</p>

<p align="center">
  <img src="docs/gambar/confusion-matrix-test.png" alt="Confusion matrix of the C2 ensemble on the test set" width="700">
  <br><sub>Confusion matrix of the box ensemble (C2) on test, 91 frames, locked thresholds: 77 TP, 103 FP, 160 FN. Source: notebook 03, cell 35.</sub>
</p>

---

## 📓 Notebooks

| Notebook | Contents |
|---|---|
| [01_dataset.ipynb](notebooks/01_dataset.ipynb) | Classes, data sources, per-location train/val/test split, preprocessing, image and instance counts |
| [02_training.ipynb](notebooks/02_training.ipynb) | All training runs, selection rules for each round, training curves of the final models, overfitting and early stopping |
| [03_evaluasi.ipynb](notebooks/03_evaluasi.ipynb) | Evaluation protocol, model comparison on val, per-class thresholds, val and test confusion matrices, test results |
| [04_aplikasi.ipynb](notebooks/04_aplikasi.ipynb) | Phone-server architecture, warning logic, speed, warning-rule ablation, usage-test notes |

The notebooks are saved with their outputs, so GitHub shows the tables and charts directly without running anything. Re-running them needs `data/` and `runs/`, which are not in Git ([`notebooks/README.md`](notebooks/README.md)).

---

## ⚠️ Limitations

- Accuracy drops by about half at locations the model has never seen (domain gap), especially gardens and benches.
- The validation set is small (54 frames), so validation numbers are optimistic.
- Distance is only a heuristic from the position of the box's bottom edge, and shifts when the camera angle changes.
- Evaluation numbers only cover the phone on the chest and at eye level; other positions (e.g. the phone held low) were not measured.
- `jalan_kendaraan` segmentation is weak: IoU 0.03 on test.
- HP mode is slower and less accurate than laptop mode (val box mAP50 0.440 vs 0.613).
- WebGPU is needed for usable speed; with wasm one frame takes several seconds.
- Zanite depends on free-tier LLM APIs (can be slow or hit the daily limit) and sends one photo when called.
- A phone microphone covered by clothing makes recognising the word "Zanite" worse.

---

## 🧪 Testing

One-time setup: `npm install` in the repo root, and `venv\Scripts\python -m pip install onnx==1.23.2 onnxruntime==1.31.1 pytest==9.2.0`. Run every command from the repo root.

| Suite | Command | Covers |
|---|---|---|
| otak_hp (node) | `node --test "tests/otak_hp/*.test.mjs"` | HP brain core, decoding, service worker |
| otak_hp (pytest) | `venv\Scripts\python -m pytest tests\otak_hp -q` | HP build, encryption, model preparation, reference |
| logika | `node tests\logika\cek_logika.mjs` | JS logic identical to Python (needs `data/logika-js/`) |
| paritas | `node tests\otak_hp\cek_paritas.mjs` | HP brain JS vs Python on 54 val frames (needs `data/otak-hp/referensi/`) |
| zanite alur | `node tests\zanite\tes_alur.js` | Zanite flow on the phone, echo filter |
| zanite aturan | `node tests\zanite\tes_aturan.js` | Zanite decision rules |
| zanite cocok | `node tests\zanite\tes_cocok.js` | Wake-word matcher |
| zanite server | `venv\Scripts\python tests\zanite\tes_server.py` | Zanite API on the laptop server |
| zanite vercel | `venv\Scripts\python tests\zanite\tes_vercel.py` | Zanite function on Vercel |
| zanite redis | `venv\Scripts\python tests\zanite\tes_redis.py` | Rate limit via Upstash (fake, no network) |
| suara (node) | `node --test tests\suara\klip.test.mjs` | Recorded clip player |
| suara (pytest) | `venv\Scripts\python -m pytest tests\suara -q` | Clip build and `potong_suara.py` |

---

## 🚢 Deploying to Vercel (online HP mode)

1. **Prerequisites:** Vercel CLI installed and logged in, venv ready, HP models and `vendor/ort-1.31.1/` present (see [Models](#2-models)).
2. **Prepare the HP models:** `venv\Scripts\python tools\siapkan_model_web.py --force`
3. **Build:**
   ```powershell
   venv\Scripts\python tools\bangun_hp.py --force
   ```
   The build copies `src/web` to `dist-hp/`, encrypts `kotak.onnx` and `seg.onnx` (AES-256-GCM, a new key every build), generates `sw.js` and `vercel.json`, adds the Zanite Python function under `api/`, and leaves out `rekam-suara.html`. It refuses to run if `model-hp` is not ready or a voice clip is missing.
4. **Preview:** `vercel deploy dist-hp --scope <team>`
5. **Test the preview on a phone:** camera, warnings, Zanite, and `/api/status` (shows `zanite` and `batas_laju`).
6. **Production:** `vercel deploy dist-hp --prod --scope <team>`

Set `GEMINI_API_KEY` and `GROQ_API_KEY` as Sensitive Environment Variables in the Vercel project. Upstash Redis is added through the Vercel Marketplace (`KV_REST_API_URL`, `KV_REST_API_TOKEN`); if it is missing or unreachable, the rate limit falls back to memory and Zanite keeps working.

---

## 🎙️ Re-recording the Uniform Voice

1. **Why:** every phone's TTS sounds different; recorded clips make the warning voice the same on every phone.
2. If the app's sentences changed, regenerate the list: `venv\Scripts\python tools\suara_kalimat.py` (needs Node.js).
3. Start the laptop server (`jalankan-server.bat`), then open `https://<laptop-address>:8000/rekam-suara.html` on the phone.
4. Start a screen recording with device audio only (no microphone), tap **Mulai** (Start), and wait until every sentence has played.
5. Copy the video to the laptop, then cut it (needs ffmpeg):
   ```powershell
   venv\Scripts\python tools\potong_suara.py rekaman.mp4 --force
   ```
   Options: `--mulai` / `--akhir` (seconds, drop sound outside the range), `--ambang-db`, `--diam-min-ms`. `--force` is needed because `src/web/suara-rekaman/` already contains clips.
6. **Automatic checks:** the number of speech segments must exactly match the number of sentences (otherwise exit code 2), and duration must correlate with sentence length (Spearman >= 0.9, no clip deviating more than 2.5x; otherwise exit code 3). The output is one mp3 per sentence + `manifest.json`.
7. Run the voice tests. `rekam-suara.html` is not part of the Vercel build.

---

## 👥 Team

| Name | Role |
|---|---|
| [Mufid Refaya](https://github.com/MufidJK) | Team lead; model training, web app, server, Zanite, deployment |
| Nicksen Randitya Yogitama | Annotation guide v1.0, server v1 |
| Marcelino Kenzu Tumampas | Dataset survey, video recording, web v1/v2 |

Machine Learning course - Universitas Bunda Mulia, 2026.

---

## 📄 License & Credits

This repo has no open-source license yet; all rights belong to the team.

- **Public datasets:** ROD-Dataset (MIT), OOD (CC BY 4.0), Unstructured Road Obstacle Detection (CC BY 4.0), Dataset Lingkungan Trotoar Ver2 (CC BY 4.0), Sidewalk Segment (CC BY-SA 4.0; downloaded, not used). Full attribution: [`docs/dataset-publik.md`](docs/dataset-publik.md).
- **Third parties:** [ONNX Runtime Web](https://onnxruntime.ai/) (self-hosted copy), the [Google Gemini](https://ai.google.dev/) and [Groq](https://groq.com/) APIs, the Plus Jakarta Sans font ([OFL](src/web/fonts/OFL.txt)).
