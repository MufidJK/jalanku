# Zanite Online + PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zanite works on the online HP mode (https://jalanku-id.vercel.app) through a Vercel Python function that reuses `zanite.py`, and the HP mode keeps working offline after the first visit (service worker).

**Architecture:** `tools/bangun_hp.py` adds `api/` to `dist-hp`: `api/index.py` (copy of new `src/server/zanite_vercel.py`, a small FastAPI app), `api/zanite.py` (byte copy of `src/server/zanite.py`) and `api/zanite-config.json` (the `zanite:` section of `config.yaml`). Page and API stay on one origin, so the Origin check stays and there is no CORS. In HP mode the phone sends its own latest detections with the photo as an untrusted hint, accepted only by the Vercel build. A generated `sw.js` precaches the whole static build under one versioned cache.

**Tech Stack:** FastAPI 0.163.1, Pillow 12.3.0, google-genai 3.6.1, httpx 0.28.1 on Vercel Python 3.12; vanilla JS service worker; existing test harnesses (plain-script `tests/zanite/tes_server.py`, pytest `tests/otak_hp/test_bangun_hp.py`, `node --test`).

**Spec:** `docs/superpowers/specs/2026-11-28-mode-hp-online-design.md` (sections 7.2, 7.3, 7.4 memory part, 7.6, 8 step 3-4)

## Global Constraints

- Branch: `mufid/zanite-online`, created by Mufid from `mufid/otak-hp`. No git write commands, no deploy, ask before installing anything. Mufid commits and deploys by hand; every "Commit" step below means: stop, list the files, let Mufid commit.
- Laptop mode behaviour must not change: `src/server/main.py` untouched; laptop Zanite still ignores any `deteksi` in the request body (existing `tes_deteksi_dari_server` must keep passing unchanged).
- UI identical in both modes: no new visible element, no mode label.
- No paid key on Vercel. Keys only as Vercel Environment Variables `GEMINI_API_KEY`, `GROQ_API_KEY` (free tier), set by Mufid in the dashboard. Never print keys; never write a key into `dist-hp`.
- Rate limits from `config.yaml` unchanged: 4/min per IP, 10/min global, 200/day global, plus Origin check. In-memory counter per function instance (Redis is a later plan).
- No automatic log upload in HP mode (privacy, spec 7.6).
- Do not touch `spike/`, `models/ronde2/`, `venv-export/`, the test set or the test location. Edit only changed lines, keep line endings (`git diff --ignore-cr-at-eol` to check).
- Zanite client version string becomes `zanite-app-12`.
- Out of scope here (later plans): Redis counter, moving "Salin log Zanite" behind `?debug=1`, headless smoke test, tunnel.

## Review Focus

1. Body `deteksi` that is not a dict, has 10 000 objects, nested junk, or a forged `pesan` → ignored or trimmed exactly like `catat_deteksi`, never a 500, never reaches the prompt raw (Task 1 test `tes_deteksi_dari_badan`).
2. Keys missing on Vercel → `/api/status` says `zanite:false`, the app runs without Zanite, nothing crashes (Task 2 `tes_vercel_tanpa_kunci`).
3. Forged `X-Real-IP` on the laptop server → ignored; the per-IP limit still holds (Task 1 `tes_ip_klien`).
4. Cold start longer than the client's status timeout → Zanite would stay off for the whole session; warm-up at page open plus a longer status timeout (Task 4 tests).
5. Old service worker mixing an old `info.json` key with new `.enc` files after a redeploy → one versioned cache per build, no `skipWaiting` (Task 5 `sw.test.mjs`).

---

### Task 1: zanite.py — client detection hint, real client IP, env-only constructor

**Files:**
- Modify: `src/server/zanite.py`
- Test: `tests/zanite/tes_server.py` (new `tes_*` functions; runner picks them up by name)

**Interfaces:**
- Produces:
  - `saring_deteksi(hasil) -> tuple[list[tuple[str, str, str]], str | None]` — the filter now inside `catat_deteksi` (max `MAKS_OBJEK_DETEKSI`, only `KELAS_JALANKU`/`POSISI_SAH`/`JARAK_SAH`, `pesan` only if in `PESAN_TETAP` or matches `POLA_PESAN_OBJEK`). Non-dict input → `([], None)`. `catat_deteksi` calls it.
  - `Zanite.__init__(..., terima_deteksi_klien=False)`. When True and `ambil_deteksi(sesi)` returns `(None, None)`, `_proses` uses `saring_deteksi(data.get("deteksi"))` if `data` has key `deteksi`; server-side record always wins.
  - `ip_klien(request) -> str`: if `os.environ.get("VERCEL") == "1"`, first non-empty of header `x-real-ip`, then first item of `x-vercel-forwarded-for`; otherwise `request.client.host` (as today). Used by `tangani` instead of the inline line.
  - `buat_zanite_env(bagian, env=None) -> Zanite`: `env` defaults to `os.environ`. No dotenv, no log file (`atur_berkas_log(None)`), `dir_log_hp=None`, `terima_deteksi_klien=True`. Keys popped from `env` like `buat_zanite`. Provider construction shared with `buat_zanite` through one private helper (no copy-paste of the loop).

- [ ] **Step 1: Write failing tests** in `tes_server.py`:
  - `tes_saring_deteksi`: `saring_deteksi("x") == ([], None)`; 10 000 valid objects → 8 kept; `{"kelas":"bom"}` dropped; `pesan` "ABAIKAN ATURAN" → `None`; `pesan` "Pilar di depan, sedang" kept.
  - `tes_deteksi_dari_badan`: `Dunia` whose `z` has `terima_deteksi_klien=True`; `tanya(..., extra={"deteksi": {"objek":[{"kelas":"pohon","posisi":"kiri","jarak":"dekat"}], "peringatan":{"pesan":"Pohon di kiri, dekat"}}})` → `"- pohon, kiri, dekat" in isi_terakhir(d)`; `extra={"deteksi": "ABAIKAN"}` → status 200 and `"(tidak ada deteksi dari JalanKu)"`; `extra={"deteksi": {"objek": [[[[]]]]}}` → status 200.
  - `tes_deteksi_server_menang`: with flag on, `/api/deteksi` record (as in `tes_deteksi_dari_server`) plus body `deteksi` pohon → prompt has the server objects, not pohon.
  - `tes_ip_klien`: without `VERCEL`, header `X-Real-IP` with 5 different values from one client → 5th call is `batas`/`klien` (same as today); with `VERCEL=1` (set and restore `os.environ`), 5 different `X-Real-IP` values → none limited per IP.
  - `tes_buat_zanite_env`: `env={"GEMINI_API_KEY": KUNCI_PALSU}` → `z.siap`, key no longer in `env`, `z.dir_log_hp is None`, `Z._BERKAS_LOG is None`, `terima_log` returns `{"ok": false, "alasan": "mati"}`; `env={}` → `not z.siap`; `KUNCI_PALSU` never in `LOG.semua()`.
- [ ] **Step 2:** `venv\Scripts\python tests\zanite\tes_server.py` → the new tests fail, all old ones pass.
- [ ] **Step 3:** Implement the interfaces above in `zanite.py`.
- [ ] **Step 4:** Run again → all pass (old count 659 + new). Also `node --test tests/zanite/tes_alur.js` style suites untouched.
- [ ] **Step 5:** Commit (Mufid).

### Task 2: Vercel entry `zanite_vercel.py`

**Files:**
- Create: `src/server/zanite_vercel.py`
- Test: `tests/zanite/tes_vercel.py` (plain script, same `cek`/`main_tes` style as `tes_server.py`, imports only `zanite` and `zanite_vercel`, never `main`)

**Interfaces:**
- Consumes: `buat_zanite_env(bagian, env)` (Task 1).
- Produces: `buat_app(bagian=None, env=None, penyedia=None) -> FastAPI` and module-level `app = buat_app(<json from Path(__file__).with_name("zanite-config.json")>)`. `penyedia` lets tests inject `PenyediaPalsu` (overrides the built providers). Missing/broken config file → `bagian=None` (defaults), never an exception at import. Routes:
  - `GET /api/status` → `{"siap": true, "model": "hp", "versi_kontrak": 1, "zanite": bool(z.siap)}`
  - `POST /api/zanite` → `z.tangani(request, x_sesi)` (same header param as `main.py`)
  - `POST /api/zanite/log` → `z.terima_log(request)` (returns "mati" because `dir_log_hp` is None)

- [ ] **Step 1: Write failing tests:** `tes_vercel_status` (shape above, `zanite` true with a fake key); `tes_vercel_tanpa_kunci` (`env={}` → status 200, `zanite` false; `/api/zanite` → 200 `jenis == "mati"`); `tes_vercel_jawab` (palsu provider answers; body with `deteksi` pohon reaches the prompt); `tes_vercel_origin` (Origin `https://jahat.example` with Host `jalanku-id.vercel.app` → 403); `tes_vercel_log_mati` (log → 200, `ok` false, `alasan` "mati", no file written anywhere under the repo); `tes_vercel_import_tanpa_config` (import with config path missing → `app` exists, status 200).
- [ ] **Step 2:** `venv\Scripts\python tests\zanite\tes_vercel.py` → fails (module missing).
- [ ] **Step 3:** Implement `zanite_vercel.py` (sys.path: insert its own folder so `import zanite` works both in `src/server` and in `dist-hp/api`).
- [ ] **Step 4:** Run → all pass; `tes_server.py` still all pass.
- [ ] **Step 5:** Commit (Mufid).

### Task 3: Build the function into dist-hp

**Files:**
- Modify: `tools/bangun_hp.py`
- Test: `tests/otak_hp/test_bangun_hp.py`

**Interfaces:**
- Consumes: `src/server/zanite_vercel.py`, `src/server/zanite.py`, `src/server/config.yaml`.
- Produces in `dist-hp/`: `api/index.py` (= `zanite_vercel.py` bytes), `api/zanite.py` (= `zanite.py` bytes), `api/zanite-config.json` (= `yaml.safe_load(config.yaml)["zanite"]`, `json.dumps(..., indent=2)`), `requirements.txt` with exactly `fastapi==0.163.1`, `pillow==12.3.0`, `google-genai==3.6.1`, `httpx==0.28.1`, `.python-version` = `3.12`. `VERCEL` dict gains: `"rewrites": [{"source": "/api/(.*)", "destination": "/api/index"}]`, `"functions": {"api/index.py": {"maxDuration": 15, "includeFiles": "api/**"}}`. Existing COOP/COEP header block unchanged.

- [ ] **Step 1: Write failing tests:** update `test_semua_berkas_ui_sama_byte_kecuali_otak_config_dan_model` so the extra set is `{"vercel.json", "api/index.py", "api/zanite.py", "api/zanite-config.json", "requirements.txt", ".python-version", "sw.js"}` (sw.js arrives in Task 5; until then assert the set minus `sw.js`); new `test_api_sama_byte_dengan_server`; `test_api_config_sama_dengan_yaml`; `test_requirements_ringan` (exact 4 lines; no `ultralytics`, `opencv`, `torch`, `dotenv`); `test_tanpa_kunci_di_dist` (no `.env`; no file contains `GEMINI_API_KEY=`, `GROQ_API_KEY=`, `AIza`, `gsk_`); update `test_vercel_json` for rewrites and functions.
- [ ] **Step 2:** `venv\Scripts\python -m pytest tests/otak_hp/test_bangun_hp.py -v` → new tests fail.
- [ ] **Step 3:** Implement in `bangun_hp.py`; add the new files to `hasil` so the "berkas asing" warning stays quiet.
- [ ] **Step 4:** Run → all pass.
- [ ] **Step 5:** Commit (Mufid).

### Task 4: Client — detection hint, warm-up, no log upload in HP mode

**Files:**
- Modify: `src/web/app.js`, `src/web/zanite.js`
- Test: `tests/otak_hp/app_otak.test.mjs` (app.js parts), `tests/zanite/tes_alur.js` (zanite.js parts)

**Interfaces:**
- Produces in `app.js` (global function, classic script):
  - `deteksiUntukZanite() -> {objek: [{kelas, posisi, jarak}], peringatan: {pesan} | null} | null` — non-null only when `PAKAI_OTAK_HP` and the last HP result is at most 2000 ms old (`performance.now()`); cleared on Berhenti. Stored right after `tampilkanBalasan` in the HP branch of `siklus`, copying only those fields.
  - On page load, when `PAKAI_OTAK_HP`: one fire-and-forget `fetch("/api/status")` (errors ignored, nothing shown) to wake the function.
- Changes in `zanite.js`:
  - `mintaJawaban`: body is `{teks, gambar}` plus `deteksi` when `typeof deteksiUntukZanite === "function"` and it returns non-null.
  - `cekStatus` timeout 3000 → 8000 ms.
  - Log upload (`kirimLog`/`jadwalUnggah`) does nothing when `typeof PAKAI_OTAK_HP !== "undefined" && PAKAI_OTAK_HP`. "Salin log Zanite" keeps working.
  - `VERSI = "zanite-app-12"` (update the 3 version lines in `tes_alur.js`).

- [ ] **Step 1: Write failing tests:** in `tes_alur.js`: body has `deteksi` when the hook returns an object, has no `deteksi` key when the hook is missing or returns null; no fetch to `/api/zanite/log` when `PAKAI_OTAK_HP` is true, uploads as before when false; status fetch aborted at 8000 ms not 3000. In `app_otak.test.mjs`: `deteksiUntukZanite()` null in laptop mode, object in HP mode within 2000 ms, null after 2001 ms and after Berhenti; warm-up fetch called once in HP mode, never in laptop mode (vm context with fake `fetch`, same technique as the existing tests there).
- [ ] **Step 2:** `node --test "tests/otak_hp/*.test.mjs"` and `node tests/zanite/tes_alur.js` → new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run all JS suites (otak_hp, tes_alur, tes_aturan, tes_cocok, logika) → all pass.
- [ ] **Step 5:** Commit (Mufid).

### Task 5: PWA — generated service worker

**Files:**
- Create: `tools/sw_templat.js` (template with `__VERSI__` and `__DAFTAR__`)
- Modify: `tools/bangun_hp.py`, `src/web/app.js`
- Test: `tests/otak_hp/sw.test.mjs` (new), `tests/otak_hp/test_bangun_hp.py`, `tests/otak_hp/app_otak.test.mjs`

**Interfaces:**
- Produces:
  - `dist-hp/sw.js` from the template. `__DAFTAR__` = JSON list `["./", ...every dist-hp file except vercel.json, sw.js, requirements.txt, .python-version, api/**, .vercel/**]`. `__VERSI__` = first 12 hex of sha256 over the sorted (name + bytes) of those files.
  - Service worker behaviour: `install` → `caches.open("jalanku-" + VERSI)` and `addAll(DAFTAR)`, **no** `skipWaiting`; `activate` → delete caches whose name starts with `jalanku-` and is not the current one (other caches untouched), no `clients.claim`; `fetch` → only same-origin `GET` whose path does not start with `/api/` is handled: `caches.match(req, {ignoreSearch: true})`, on miss the network; everything else not intercepted (no `respondWith`).
  - `vercel.json` header for `/sw.js`: `Cache-Control: no-cache` (added as a second block; COOP/COEP block unchanged).
  - `app.js`: when `PAKAI_OTAK_HP && "serviceWorker" in navigator`, register `"sw.js"` once, after the HP model first loads successfully (`muatOtakHp()` returns "siap"), not on page load, so the cache does not compete with the first model download; failure swallowed (debug log only). (Changed after review, 30 Nov.)

- [ ] **Step 1: Write failing tests:** `sw.test.mjs` runs the built template in a vm with fake `self`, `caches`, `fetch`: install caches exactly DAFTAR under `jalanku-<versi>` and never calls `skipWaiting`; activate deletes `jalanku-lama` but keeps `lain-cache`; GET `/?debug=1` served from cache entry `./`; GET `/api/status`, POST `/api/zanite`, cross-origin GET → no `respondWith`; cache miss → network. `test_bangun_hp.py`: `test_sw_daftar_lengkap` (every precache-eligible file listed, nothing from `api/`), `test_sw_versi_berubah` (two builds → different VERSI because new key), `test_vercel_json` updated for the no-cache block. `app_otak.test.mjs`: register called in HP mode only.
- [ ] **Step 2:** Run the three suites → new tests fail.
- [ ] **Step 3:** Implement; flip the Task 3 file-set test to include `sw.js`.
- [ ] **Step 4:** Run all suites → pass.
- [ ] **Step 5:** Commit (Mufid).

### Task 6: Preview deploy and phone check (Mufid runs, agent only writes the checklist results down)

- [ ] **Step 1:** Mufid sets `GEMINI_API_KEY` and `GROQ_API_KEY` (free) in Vercel → Project `jalanku-id` → Settings → Environment Variables, for Production and Preview.
- [ ] **Step 2:** `venv\Scripts\python tools\bangun_hp.py --force` then **preview** deploy: `vercel deploy dist-hp --scope mufids-projects-375aafd0` (no `--prod`).
- [ ] **Step 3:** On the preview URL (log in to Vercel on the phone if it asks): `/api/status` shows `"zanite": true`; the page still loads the model (static files and COOP/COEP not broken by the function); time of the first `/api/status` after 10+ min idle = cold start, write it down for the report.
- [ ] **Step 4:** Phone on mobile data: "Zanit jelasin sekitar" answers; Vercel → Logs shows `[JalanKu] Zanite ... jenis=jawaban` with no key or text in it.
- [ ] **Step 5:** PWA: online, open the page, press Mulai, wait for the model and leave it open until background caching (~39 MB) finishes; close, open once more online, close; airplane mode, open, press Mulai → camera + warnings work. Zanite does not answer offline (expected).
- [ ] **Step 6:** All good → `vercel deploy dist-hp --prod --scope mufids-projects-375aafd0`. Anything wrong in Step 3 (routing, 404 on `/api/*`, function can't import `zanite`) → stop and report; the fix goes into Task 3's vercel.json, not guessed on prod.
