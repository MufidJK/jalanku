// Uji pembungkus browser otak HP (src/web/otak-hp.js) dengan fetch, ort, navigator, dan dokumen tiruan.
// Inti (otak-hp-inti.js), logika.js, dan logika-config.json yang dipakai ASLI.
//   node --test tests/otak_hp/otak_hp.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { buatOtakHp, pilihBackend, buatRiwayatWaktu } = require("../../src/web/otak-hp.js");
const inti = require("../../src/web/otak-hp-inti.js");
const { MesinLogika } = require("../../src/web/logika.js");
const configLogika = require("../../src/web/logika-config.json");

const INFO = {
  imgsz: 32,
  nama_kelas_kotak: ["pilar", "pohon", "tepian", "orang", "tanaman_pot", "kursi", "kendaraan", "tangga"],
  nama_kelas_seg: { 0: "jalur_jalan", 1: "jalan_kendaraan", 2: "tangga" },
  conf_prediksi: 0.05,
  conf_kelas: { pilar: 0.25 },
  conf_kelas_lain: 0.35,
  iou: 0.7,
  conf_seg: 0.25,
};

const setTimeoutAsli = setTimeout; // tetap asli walau sebuah tes memalsukan setTimeout
const tunda = (ms) => new Promise((r) => setTimeoutAsli(r, ms));

// kunci yang ada di `hilang` -> 404; `info` dan isi berkas biner bisa diganti
function fetchTiruan({ hilang = [], info = INFO, biner = {} } = {}) {
  const diminta = [];
  const fetch = async (url) => {
    diminta.push(url);
    if (hilang.includes(url)) return { ok: false, status: 404 };
    return {
      ok: true,
      status: 200,
      json: async () => (url.endsWith("info.json") ? info : configLogika),
      arrayBuffer: async () => Uint8Array.from(biner[url] || [url.endsWith("seg.onnx") ? 2 : 1]).buffer,
    };
  };
  return { fetch, diminta, hilang };
}

// ort tiruan: model kotak mengeluarkan satu pilar di tengah bawah; seg tidak mendeteksi apa pun.
function ortTiruan({ gagalBuat = [], gagalJalan = [], lamaMs = 0 } = {}) {
  const catat = { dibuat: [], isi: [], jalan: 0, bersamaan: 0, maksBersamaan: 0, dilepas: 0, masukan: [], rusak: false };
  const kotak = new Float32Array(12);
  kotak.set([16, 24, 8, 16, 0.9]); // cx, cy, w, h, skor pilar (N = 1)
  const ort = {
    env: { wasm: {} },
    Tensor: class { constructor(type, data, dims) { Object.assign(this, { type, data, dims }); } },
    InferenceSession: {
      create: async (isi, opsi) => {
        const backend = opsi.executionProviders[0];
        if (gagalBuat.includes(backend)) throw new Error("tidak bisa " + backend);
        const seg = new Uint8Array(isi)[0] === 2;
        catat.dibuat.push((seg ? "seg:" : "kotak:") + backend);
        catat.isi.push([...new Uint8Array(isi)]);
        return {
          inputNames: ["images"],
          outputNames: seg ? ["output0", "output1"] : ["output0"],
          release: async () => { catat.dilepas++; },
          run: async (masuk) => {
            if (gagalJalan.includes(backend) || catat.rusak) throw new Error("run gagal");
            catat.jalan++;
            catat.maksBersamaan = Math.max(catat.maksBersamaan, ++catat.bersamaan);
            catat.masukan.push(masuk.images);
            await tunda(lamaMs);
            catat.bersamaan--;
            return seg
              ? { output0: { data: new Float32Array(39), dims: [1, 39, 1] }, output1: { data: new Float32Array(32 * 64), dims: [1, 32, 8, 8] } }
              : { output0: { data: kotak, dims: [1, 12, 1] } };
          },
        };
      },
    },
  };
  return { ort, catat };
}

const gpu = (fitur) => ({ gpu: { requestAdapter: async () => (fitur ? { features: new Set(fitur) } : null) } });

function otak({ fetch = fetchTiruan().fetch, ort = ortTiruan().ort, navigator = {}, ...lain } = {}) {
  return buatOtakHp({ fetch, ort, navigator, inti, MesinLogika, lokasi: { search: "", href: "https://hp.test/" }, catat: () => {}, ...lain });
}

// kanvas tiruan 16x32; `warna` = nilai semua piksel saat getImageData dipanggil
function kanvasTiruan(warna = 0) {
  const k = {
    width: 16,
    height: 32,
    warna,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 32 * 4).fill(k.warna) }) }),
  };
  return k;
}

test("pilihBackend falls back to wasm", async () => {
  const tanpa = { search: "" };
  assert.equal(await pilihBackend({}, tanpa), "wasm");
  assert.equal(await pilihBackend(undefined, tanpa), "wasm");
  assert.equal(await pilihBackend(gpu(null), tanpa), "wasm"); // tidak ada adapter
  assert.equal(await pilihBackend(gpu([]), tanpa), "wasm"); // tanpa shader-f16
  assert.equal(await pilihBackend({ gpu: { requestAdapter: async () => { throw new Error("x"); } } }, tanpa), "wasm");
});

test("pilihBackend: webgpu kalau ada shader-f16, kecuali ?backend=wasm", async () => {
  assert.equal(await pilihBackend(gpu(["shader-f16"]), { search: "" }), "webgpu");
  assert.equal(await pilihBackend(gpu(["shader-f16"]), { search: "?otak=hp&backend=wasm" }), "wasm");
});

test("siapkanOtakHp rejects on 404", async () => {
  for (const url of ["model-hp/info.json", "logika-config.json", "model-hp/kotak.onnx", "model-hp/seg.onnx"]) {
    await assert.rejects(otak({ fetch: fetchTiruan({ hilang: [url] }).fetch }).siapkanOtakHp(), { message: "Gagal memuat model" }, url);
  }
});

test("siapkanOtakHp: gagal lalu bisa dicoba lagi", async () => {
  const f = fetchTiruan({ hilang: ["model-hp/info.json"] });
  const o = otak({ fetch: f.fetch });
  await assert.rejects(o.siapkanOtakHp(), { message: "Gagal memuat model" });
  f.hilang.length = 0;
  assert.equal((await o.siapkanOtakHp()).backend, "wasm");
});

test("siapkanOtakHp: sekali muat, hasil disimpan; pemanggilan bersamaan berbagi", async () => {
  const f = fetchTiruan(), r = ortTiruan();
  const o = otak({ fetch: f.fetch, ort: r.ort });
  const [a, b] = await Promise.all([o.siapkanOtakHp(), o.siapkanOtakHp()]);
  assert.equal(a, b);
  assert.equal(await o.siapkanOtakHp(), a);
  assert.deepEqual(r.catat.dibuat, ["kotak:wasm", "seg:wasm"]);
  assert.equal(r.catat.jalan, 2); // pemanasan sekali per model
  assert.equal(typeof a.muatMs, "number");
  assert.equal(f.diminta.filter((u) => u === "model-hp/kotak.onnx").length, 1);
});

// Vektor tetap dibuat dengan AESGCM Python (cryptography): kunci = byte 0..31, sandi diakhiri tag GCM.
const INFO_SANDI = {
  ...INFO,
  terenkripsi: true,
  enkripsi: {
    algoritma: "AES-256-GCM",
    kunci: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
    iv: { "kotak.onnx": "AAECAwQFBgcICQoL", "seg.onnx": "ZGVmZ2hpamtsbW5v" },
  },
};
const SANDI = {
  "model-hp/kotak.onnx.enc": Buffer.from("RgjCBbo+EclldOGnsApamTUhmjo=", "base64"),
  "model-hp/seg.onnx.enc": Buffer.from("SjPsWky1Uj003WyKQ1Z/jwb0yww=", "base64"),
};

test("siapkanOtakHp: terenkripsi -> ambil .enc, dekripsi di memori, ORT menerima byte asli", async () => {
  const f = fetchTiruan({ info: INFO_SANDI, biner: SANDI }), r = ortTiruan();
  await otak({ fetch: f.fetch, ort: r.ort }).siapkanOtakHp();
  assert.deepEqual([...f.diminta].sort(), ["logika-config.json", "model-hp/info.json", "model-hp/kotak.onnx.enc", "model-hp/seg.onnx.enc"]);
  assert.deepEqual(r.catat.isi, [[1, 10, 20, 30], [2, 40, 50, 60]]);
});

test("siapkanOtakHp: kunci salah atau berkas diubah -> Gagal memuat model, tidak ada sesi", async () => {
  const salah = { ...INFO_SANDI, enkripsi: { ...INFO_SANDI.enkripsi, kunci: "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=" } };
  const diubah = Buffer.from(SANDI["model-hp/seg.onnx.enc"]);
  diubah[0] ^= 1;
  for (const [nama, opsi] of [
    ["kunci salah", { info: salah, biner: SANDI }],
    ["berkas diubah", { info: INFO_SANDI, biner: { ...SANDI, "model-hp/seg.onnx.enc": diubah } }],
    ["tanpa kunci", { info: { ...INFO, terenkripsi: true }, biner: SANDI }],
  ]) {
    const r = ortTiruan();
    await assert.rejects(otak({ fetch: fetchTiruan(opsi).fetch, ort: r.ort }).siapkanOtakHp(), { message: "Gagal memuat model" }, nama);
    assert.deepEqual(r.catat.dibuat, [], nama);
  }
});

test("siapkanOtakHp: dasar menentukan folder model", async () => {
  const f = fetchTiruan();
  await otak({ fetch: f.fetch }).siapkanOtakHp({ dasar: "lain/" });
  assert.deepEqual([...f.diminta].sort(), ["lain/info.json", "lain/kotak.onnx", "lain/seg.onnx", "logika-config.json"]);
});

test("siapkanOtakHp: sesi WebGPU gagal dibuat atau dipanaskan -> wasm", async () => {
  for (const gagal of [{ gagalBuat: ["webgpu"] }, { gagalJalan: ["webgpu"] }]) {
    const r = ortTiruan(gagal);
    const hasil = await otak({ ort: r.ort, navigator: gpu(["shader-f16"]) }).siapkanOtakHp();
    assert.equal(hasil.backend, "wasm");
    // semua sesi webgpu yang sempat dibuat harus dilepas
    assert.equal(r.catat.dilepas, r.catat.dibuat.filter((n) => n.endsWith(":webgpu")).length);
    assert.equal(r.catat.dilepas, gagal.gagalJalan ? 1 : 0);
  }
});

test("siapkanOtakHp: wasm juga gagal -> Gagal memuat model", async () => {
  const r = ortTiruan({ gagalBuat: ["wasm"] });
  await assert.rejects(otak({ ort: r.ort }).siapkanOtakHp(), { message: "Gagal memuat model" });
});

// dokumen tiruan: <script> yang dipasang memanggil onload atau onerror
function dokumenTiruan(saatPasang) {
  const skrip = [];
  return {
    skrip,
    createElement: () => ({ remove() { this.dibuang = true; } }),
    head: { appendChild: (el) => { skrip.push(el); queueMicrotask(() => saatPasang(el)); } },
  };
}

test("siapkanOtakHp: skrip ORT dan wasmPaths dari asal yang sama (model-hp/ort/), dimuat sekali", async () => {
  const r = ortTiruan();
  const global = {};
  const dokumen = dokumenTiruan((el) => { global.ort = r.ort; el.onload(); });
  const lokasi = { search: "?otak=hp", href: "https://hp.test/app/index.html?otak=hp" };
  const o = otak({ ort: null, dokumen, global, lokasi });
  await o.siapkanOtakHp();
  await o.siapkanOtakHp();
  assert.equal(dokumen.skrip.length, 1);
  assert.equal(dokumen.skrip[0].src, "https://hp.test/app/model-hp/ort/ort.webgpu.min.js");
  assert.equal(r.ort.env.wasm.wasmPaths, "https://hp.test/app/model-hp/ort/"); // URL penuh, bukan relatif: dipakai import()
  assert.equal(r.ort.env.wasm.numThreads, 1); // halaman tidak cross-origin isolated
});

test("siapkanOtakHp: skrip ORT gagal dimuat -> Gagal memuat model, tag dibuang", async () => {
  const dokumen = dokumenTiruan((el) => el.onerror());
  const o = otak({ ort: null, dokumen, global: {} });
  await assert.rejects(o.siapkanOtakHp(), { message: "Gagal memuat model" });
  assert.equal(dokumen.skrip[0].dibuang, true);
});

test("tidak ada URL CDN di src/web (termasuk model-hp/ort)", () => {
  const web = fileURLToPath(new URL("../../src/web/", import.meta.url));
  const berkas = readdirSync(web, { recursive: true, withFileTypes: true }).filter((d) => d.isFile());
  assert.ok(berkas.length > 10);
  const kena = berkas.map((d) => `${d.parentPath}/${d.name}`).filter((p) => readFileSync(p).includes("cdn.jsdelivr"));
  assert.deepEqual(kena, []);
});

const kosongkan = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
const macet = () => new Promise(() => {});

test("siapkanOtakHp: satu batas 120 dtk (skrip ORT, info.json, model); sesudahnya bisa dicoba lagi", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const mana of ["skrip", "model-hp/info.json", "model-hp/kotak.onnx", "model-hp/seg.onnx"]) {
    const f = fetchTiruan(), r = ortTiruan(), global = {}, sinyal = [];
    let tersendat = true;
    const fetch = (url, opsi) => {
      sinyal.push(opsi?.signal);
      return tersendat && url === mana ? macet() : f.fetch(url);
    };
    const dokumen = dokumenTiruan((el) => {
      if (tersendat && mana === "skrip") return; // skrip tidak pernah selesai
      global.ort = r.ort;
      el.onload();
    });
    const o = otak({ fetch, ort: null, dokumen, global });
    let hasil = null;
    o.siapkanOtakHp().then(() => (hasil = "siap"), (e) => (hasil = e.message));
    await kosongkan();
    t.mock.timers.tick(119999);
    await kosongkan();
    assert.equal(hasil, null, mana + ": belum 120 dtk");
    t.mock.timers.tick(1);
    await kosongkan();
    assert.equal(hasil, "Gagal memuat model", mana);
    if (mana !== "skrip") assert.ok(sinyal.every((s) => s?.aborted), mana + ": unduhan dibatalkan");
    tersendat = false;
    assert.equal((await o.siapkanOtakHp()).backend, "wasm", mana + ": bisa dicoba lagi");
  }
});

test("siapkanOtakHp: muatan yang lewat batas lalu selesai belakangan dibuang, sesinya dilepas", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = ortTiruan();
  const buat = r.ort.InferenceSession.create;
  let tahan = true, lanjutkan;
  r.ort.InferenceSession.create = async (...a) => {
    if (tahan) {
      tahan = false;
      await new Promise((s) => (lanjutkan = s)); // seperti unduhan wasm di dalam ORT yang tersendat
    }
    return buat(...a);
  };
  const o = otak({ ort: r.ort });
  let hasil = null;
  o.siapkanOtakHp().then(() => (hasil = "siap"), (e) => (hasil = e.message));
  await kosongkan();
  t.mock.timers.tick(120000);
  await kosongkan();
  assert.equal(hasil, "Gagal memuat model");
  await o.siapkanOtakHp(); // percobaan kedua berhasil
  lanjutkan();
  await tunda(30);
  assert.equal(r.catat.dibuat.length, 4);
  assert.equal(r.catat.dilepas, 2, "sesi percobaan lama dilepas");
  await o.prosesFrameHp(kanvasTiruan(), "s"); // sesi percobaan kedua masih dipakai
});

test("prosesFrameHp: keluaran kontrak v1 dari MesinLogika", async () => {
  const r = ortTiruan();
  const o = otak({ ort: r.ort });
  await o.siapkanOtakHp();
  const satu = await o.prosesFrameHp(kanvasTiruan(), "s1");
  const dua = await o.prosesFrameHp(kanvasTiruan(), "s1");
  assert.deepEqual(Object.keys(dua).sort(), ["jalur", "objek", "peringatan", "versi_kontrak", "waktu_hp", "waktu_ms"]);
  assert.equal(dua.versi_kontrak, 1);
  assert.equal(typeof dua.waktu_ms, "number");
  assert.equal(satu.peringatan, null); // belum stabil
  assert.deepEqual([dua.peringatan.kelas, dua.peringatan.posisi], ["pilar", "tengah"]);
  assert.equal(dua.objek[0].kelas, "pilar");
  assert.equal(dua.jalur.status, "tidak_jelas");
  assert.deepEqual(r.catat.masukan.at(-1).dims, [1, 3, 32, 32]);
});

const TAHAP = ["ambil", "pra", "kotak", "seg", "dekode", "logika", "total"];

test("prosesFrameHp: waktu_hp berisi backend, ukuran kanvas, dan semua tahap; median = rata-rata dua frame", async () => {
  const r = ortTiruan({ lamaMs: 5 });
  const o = otak({ ort: r.ort });
  await o.siapkanOtakHp();
  const satu = (await o.prosesFrameHp(kanvasTiruan(), "s")).waktu_hp;
  const dua = (await o.prosesFrameHp(kanvasTiruan(), "s")).waktu_hp;
  assert.deepEqual(Object.keys(dua).sort(), ["backend", "h", "median", "ms", "w"]);
  assert.deepEqual([dua.backend, dua.w, dua.h], ["wasm", 16, 32]);
  for (const w of [satu, dua]) {
    assert.deepEqual(Object.keys(w.ms), TAHAP);
    assert.deepEqual(Object.keys(w.median), TAHAP);
    for (const t of TAHAP) assert.ok(Number.isFinite(w.ms[t]) && w.ms[t] >= 0, t);
    const jumlah = TAHAP.slice(0, -1).reduce((s, t) => s + w.ms[t], 0);
    assert.ok(Math.abs(w.ms.total - jumlah) < 1e-6, "total = jumlah tahap");
  }
  assert.ok(dua.ms.kotak >= 4 && dua.ms.seg >= 4, "session.run tercatat di kotak dan seg");
  assert.deepEqual(satu.median, satu.ms);
  for (const t of TAHAP) assert.ok(Math.abs(dua.median[t] - (satu.ms[t] + dua.ms[t]) / 2) < 1e-9, t);
});

test("prosesFrameHp: waktu_hp.backend mengikuti sesi yang benar-benar jalan (webgpu atau cadangan wasm)", async () => {
  const pakai = async (opsi) => {
    const o = otak({ ort: ortTiruan(opsi).ort, navigator: gpu(["shader-f16"]) });
    await o.siapkanOtakHp();
    return (await o.prosesFrameHp(kanvasTiruan(), "s")).waktu_hp.backend;
  };
  assert.equal(await pakai({}), "webgpu");
  assert.equal(await pakai({ gagalBuat: ["webgpu"] }), "wasm");
});

test("buatRiwayatWaktu: median per tahap atas 30 frame terakhir", () => {
  const catat = buatRiwayatWaktu();
  const frame = (v) => Object.fromEntries(TAHAP.map((t, i) => [t, v * (i + 1)]));
  assert.deepEqual(catat(frame(3)), frame(3));
  assert.equal(catat(frame(1)).pra, 4); // (3 + 1) / 2 * 2
  assert.equal(catat(frame(100)).ambil, 3); // ganjil: nilai tengah, bukan rata-rata
  let m;
  for (let v = 1; v <= 35; v++) m = catat(frame(v)); // tinggal 6..35
  assert.equal(m.ambil, 20.5);
  assert.equal(m.total, 20.5 * 7);
  const kecil = buatRiwayatWaktu(3);
  for (const v of [50, 1, 2, 3]) m = kecil(frame(v));
  assert.equal(m.ambil, 2, "frame tertua (50) sudah keluar");
});

test("prosesFrameHp is serialized", async () => {
  const r = ortTiruan({ lamaMs: 5 });
  const o = otak({ ort: r.ort });
  await o.siapkanOtakHp();
  r.catat.maksBersamaan = 0;
  await Promise.all([o.prosesFrameHp(kanvasTiruan(), "a"), o.prosesFrameHp(kanvasTiruan(), "b")]);
  assert.equal(r.catat.maksBersamaan, 1);
  assert.equal(r.catat.jalan, 2 + 4);
});

test("prosesFrameHp: piksel diambil saat dipanggil, bukan setelah antre", async () => {
  const r = ortTiruan({ lamaMs: 5 });
  const o = otak({ ort: r.ort });
  await o.siapkanOtakHp();
  const kanvas = kanvasTiruan(0);
  const a = o.prosesFrameHp(kanvas, "a");
  kanvas.warna = 255;
  const b = o.prosesFrameHp(kanvas, "a");
  kanvas.warna = 0; // app.js memakai kanvas yang sama untuk frame berikutnya
  await Promise.all([a, b]);
  const tengah = (t) => t.data[16 * 32 + 16];
  assert.equal(tengah(r.catat.masukan.at(-2)), 1); // frame kedua = putih
});

test("prosesFrameHp: galat -> Gagal memproses gambar, panggilan berikutnya tetap jalan", async () => {
  const r = ortTiruan();
  const o = otak({ ort: r.ort });
  await assert.rejects(o.prosesFrameHp(kanvasTiruan(), "a"), { message: "Gagal memproses gambar" }); // belum disiapkan
  await o.siapkanOtakHp();
  r.catat.rusak = true;
  await assert.rejects(o.prosesFrameHp(kanvasTiruan(), "a"), { message: "Gagal memproses gambar" });
  r.catat.rusak = false;
  assert.equal((await o.prosesFrameHp(kanvasTiruan(), "a")).versi_kontrak, 1);
});
