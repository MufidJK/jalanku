/*
 * JalanKu - otak HP di browser: onnxruntime-web + otak-hp-inti.js + logika.js.
 *
 * Keluaran prosesFrameHp sama bentuknya dengan balasan POST /api/deteksi (kontrak v1), jadi UI tidak
 * perlu tahu otak mana yang jalan. Butuh otak-hp-inti.js dan logika.js dimuat di halaman yang sama.
 *
 * globalThis: pilihBackend, siapkanOtakHp, prosesFrameHp.
 * module.exports (untuk uji di Node): ditambah buatOtakHp({ fetch, ort, navigator, ... }) dan buatRiwayatWaktu.
 * Tambahan di luar kontrak: balasan.waktu_hp = { backend, w, h, ms, median } (ms per tahap, untuk ?debug=1).
 */
(function (akar) {
  "use strict";

  // onnxruntime-web 1.31.1 dari asal yang sama (disalin tools/siapkan_model_web.py), tanpa CDN.
  const DASAR_ORT = "model-hp/ort/";
  const SKRIP_ORT = "ort.webgpu.min.js"; // berisi WebGPU dan wasm
  const PESAN_MUAT = "Gagal memuat model";
  const PESAN_PROSES = "Gagal memproses gambar";
  const BATAS_MUAT_MS = 120000; // satu batas untuk seluruh pemuatan; jaringan tersendat tidak boleh menggantung
  const JENDELA_WAKTU = 30; // median waktu per tahap atas 30 frame terakhir (pil info ?debug=1)
  const TAHAP = ["ambil", "pra", "kotak", "seg", "dekode", "logika", "total"];

  const jam = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const dariBase64 = (teks) => Uint8Array.from(atob(teks), (c) => c.charCodeAt(0));

  function median(angka) {
    const urut = [...angka].sort((a, b) => a - b);
    const t = urut.length >> 1;
    return urut.length % 2 ? urut[t] : (urut[t - 1] + urut[t]) / 2;
  }

  // Mengembalikan catat(ms): simpan waktu satu frame { ambil, ..., total }, hasilnya median per tahap
  // atas paling banyak n frame terakhir.
  function buatRiwayatWaktu(n = JENDELA_WAKTU) {
    const riwayat = Object.fromEntries(TAHAP.map((t) => [t, []]));
    return (ms) => {
      const hasil = {};
      for (const t of TAHAP) {
        riwayat[t].push(ms[t]);
        if (riwayat[t].length > n) riwayat[t].shift();
        hasil[t] = median(riwayat[t]);
      }
      return hasil;
    };
  }

  // "webgpu" hanya kalau adapternya punya shader-f16 (model fp16); ?backend=wasm memaksa wasm.
  async function pilihBackend(navigatorLike, lokasi = akar.location) {
    if (lokasi && new URLSearchParams(lokasi.search).get("backend") === "wasm") return "wasm";
    try {
      const adapter = await navigatorLike?.gpu?.requestAdapter();
      return adapter?.features.has("shader-f16") ? "webgpu" : "wasm";
    } catch (_) {
      return "wasm";
    }
  }

  // Dependensi yang tidak disuntikkan diambil dari global saat dipakai (urutan <script> bebas).
  function buatOtakHp(dep = {}) {
    const global = dep.global || akar;
    const ambilDep = (nama, namaGlobal) => dep[nama] || global[namaGlobal];
    const catat = dep.catat || ((...pesan) => console.warn("[otak-hp]", ...pesan));

    let janjiSiap = null;
    let siap = null; // { ort, info, mesin, sesi: { kotak, seg }, backend }
    let antrean = Promise.resolve();
    const catatWaktu = buatRiwayatWaktu();

    function muatSkripOrt(dasarOrt) {
      const dokumen = ambilDep("dokumen", "document");
      return new Promise((selesai, gagal) => {
        const skrip = dokumen.createElement("script");
        skrip.src = dasarOrt + SKRIP_ORT;
        skrip.onload = () => (global.ort ? selesai(global.ort) : gagal(new Error("ort tidak tersedia")));
        skrip.onerror = () => {
          skrip.remove();
          gagal(new Error("skrip onnxruntime-web gagal dimuat"));
        };
        dokumen.head.appendChild(skrip);
      });
    }

    async function muatOrt(navigatorLike) {
      // URL penuh: ORT meng-import() wasmPaths + nama .mjs, dan jalur "model-hp/..." ditolak import().
      const dasarOrt = new URL(DASAR_ORT, ambilDep("lokasi", "location").href).href;
      const ort = ambilDep("ort", "ort") || (await muatSkripOrt(dasarOrt));
      ort.env.wasm.wasmPaths = dasarOrt;
      // utas > 1 butuh halaman cross-origin isolated (sama dengan halaman ukur HP)
      ort.env.wasm.numThreads = global.crossOriginIsolated ? Math.min(4, navigatorLike?.hardwareConcurrency || 4) : 1;
      ort.env.wasm.simd = true;
      return ort;
    }

    async function ambilBerkas(url, signal) {
      const fetch = dep.fetch || ((u, opsi) => global.fetch(u, opsi));
      const balasan = await fetch(url, { signal });
      if (!balasan.ok) throw new Error(`${url}: HTTP ${balasan.status}`);
      return balasan;
    }

    // Build Vercel (tools/bangun_hp.py): info.terenkripsi, model berupa <nama>.enc (AES-256-GCM).
    // Hasil dekripsi hanya ada di memori dan langsung diberikan ke ORT; tidak pernah disimpan.
    async function ambilModel(dasar, info, nama, signal) {
      const isi = await ambilBerkas(dasar + nama + (info.terenkripsi ? ".enc" : ""), signal).then((b) => b.arrayBuffer());
      if (!info.terenkripsi) return isi;
      const { subtle } = ambilDep("crypto", "crypto");
      const kunci = await subtle.importKey("raw", dariBase64(info.enkripsi.kunci), "AES-GCM", false, ["decrypt"]);
      return subtle.decrypt({ name: "AES-GCM", iv: dariBase64(info.enkripsi.iv[nama]) }, kunci, isi);
    }

    // Kedua sesi dibuat lalu dipanaskan sekali; kalau gagal di tengah, yang sudah jadi dilepas.
    async function buatSesi(ort, backend, imgsz, isi) {
      const sesi = {};
      try {
        const kosong = new ort.Tensor("float32", new Float32Array(3 * imgsz * imgsz), [1, 3, imgsz, imgsz]);
        for (const nama of ["kotak", "seg"]) {
          sesi[nama] = await ort.InferenceSession.create(isi[nama], { executionProviders: [backend], graphOptimizationLevel: "all" });
          await sesi[nama].run({ [sesi[nama].inputNames[0]]: kosong });
        }
        return sesi;
      } catch (e) {
        for (const s of Object.values(sesi)) await s.release().catch(() => {});
        throw e;
      }
    }

    // signal.aborted = batas waktu sudah lewat: hasil percobaan ini tidak boleh dipakai lagi.
    async function muat(dasar, signal) {
      const mulai = jam();
      const navigatorLike = ambilDep("navigator", "navigator");
      const ort = await muatOrt(navigatorLike);
      const janjiInfo = ambilBerkas(dasar + "info.json", signal).then((b) => b.json()); // menentukan berkas model
      const [info, config, kotak, seg] = await Promise.all([
        janjiInfo,
        ambilBerkas("logika-config.json", signal).then((b) => b.json()),
        janjiInfo.then((i) => ambilModel(dasar, i, "kotak.onnx", signal)),
        janjiInfo.then((i) => ambilModel(dasar, i, "seg.onnx", signal)),
      ]);
      if (signal.aborted) return null;
      const MesinLogika = ambilDep("MesinLogika", "MesinLogika");
      const mesin = new MesinLogika(config);

      let backend = await pilihBackend(navigatorLike, ambilDep("lokasi", "location"));
      let sesi;
      try {
        sesi = await buatSesi(ort, backend, info.imgsz, { kotak, seg });
      } catch (e) {
        if (backend === "wasm") throw e;
        catat("WebGPU gagal, pakai wasm:", e.message);
        backend = "wasm";
        sesi = await buatSesi(ort, backend, info.imgsz, { kotak, seg });
      }

      if (signal.aborted) {
        for (const s of Object.values(sesi)) await s.release().catch(() => {});
        return null;
      }
      siap = { ort, info, mesin, sesi, backend };
      return { backend, muatMs: Math.round(jam() - mulai) };
    }

    // muat() dengan satu batas waktu; lewat batas = unduhan dibatalkan dan janji ditolak.
    function muatDenganBatas(dasar) {
      const kontrol = new AbortController();
      let batas;
      const habis = new Promise((_, gagal) => {
        batas = setTimeout(() => {
          kontrol.abort();
          gagal(new Error(`tidak selesai dalam ${BATAS_MUAT_MS / 1000} dtk`));
        }, BATAS_MUAT_MS);
      });
      return Promise.race([muat(dasar, kontrol.signal), habis]).finally(() => clearTimeout(batas));
    }

    // Sekali berhasil, hasilnya disimpan. Gagal = boleh dicoba lagi (tombol Mulai ditekan ulang).
    function siapkanOtakHp({ dasar = "model-hp/" } = {}) {
      if (!janjiSiap) {
        janjiSiap = muatDenganBatas(dasar).catch((e) => {
          janjiSiap = null;
          catat(PESAN_MUAT + ":", e.message);
          throw new Error(PESAN_MUAT);
        });
      }
      return janjiSiap;
    }

    // ambilMs = lama getImageData di prosesFrameHp (tidak termasuk waktu_ms, seperti sebelumnya).
    async function kerjakan(piksel, w, h, sesiId, ambilMs) {
      const mulai = jam();
      const { ort, info, mesin, sesi, backend } = siap;
      const inti = ambilDep("inti", "OtakHpInti");
      const sz = info.imgsz;

      const { tensor, g } = inti.letterbox(piksel, w, h, sz);
      const masukan = new ort.Tensor("float32", tensor, [1, 3, sz, sz]);
      const tPra = jam();
      const jalankan = async (s) => {
        const keluaran = await s.run({ [s.inputNames[0]]: masukan });
        return s.outputNames.map((nama) => keluaran[nama]);
      };
      const [kotak] = await jalankan(sesi.kotak);
      const tKotak = jam();
      const [seg0, proto] = await jalankan(sesi.seg);
      const tSeg = jam();

      const objek = inti.dekodeKotak(kotak.data, kotak.dims, g, info);
      const seg = inti.dekodeSeg(seg0.data, seg0.dims, proto.data, proto.dims, g, info);
      const tDekode = jam();
      const hasil = mesin.proses(inti.hasilDeteksi(objek, seg, info, 0), sesiId);
      const tLogika = jam();
      // seperti server: seluruh pemrosesan, termasuk logika
      hasil.waktu_ms = Math.round((jam() - mulai) * 100) / 100;
      // Ukur saja: ms per tahap frame ini (total = ambil + pemrosesan, tanpa antre) dan median 30 frame.
      const ms = {
        ambil: ambilMs,
        pra: tPra - mulai,
        kotak: tKotak - tPra,
        seg: tSeg - tKotak,
        dekode: tDekode - tSeg,
        logika: tLogika - tDekode,
        total: ambilMs + (tLogika - mulai),
      };
      hasil.waktu_hp = { backend, w, h, ms, median: catatWaktu(ms) };
      return hasil;
    }

    function gagalProses(e) {
      catat(PESAN_PROSES + ":", e.message);
      throw new Error(PESAN_PROSES);
    }

    // Piksel diambil SEKARANG (kanvas dipakai ulang untuk frame berikutnya); inferensinya antre,
    // jadi tidak pernah ada dua session.run bersamaan.
    function prosesFrameHp(kanvas, sesiId) {
      let piksel, ambilMs;
      const { width: w, height: h } = kanvas;
      try {
        if (!siap) throw new Error("otak belum disiapkan");
        const tAmbil = jam();
        piksel = kanvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
        ambilMs = jam() - tAmbil;
      } catch (e) {
        return Promise.resolve(e).then(gagalProses);
      }
      const hasil = antrean.then(() => kerjakan(piksel, w, h, sesiId, ambilMs)).catch(gagalProses);
      antrean = hasil.catch(() => {});
      return hasil;
    }

    return { siapkanOtakHp, prosesFrameHp };
  }

  const otak = buatOtakHp();
  akar.pilihBackend = pilihBackend;
  akar.siapkanOtakHp = otak.siapkanOtakHp;
  akar.prosesFrameHp = otak.prosesFrameHp;
  if (typeof module !== "undefined" && module.exports) module.exports = { buatOtakHp, pilihBackend, buatRiwayatWaktu };
})(typeof globalThis !== "undefined" ? globalThis : this);
