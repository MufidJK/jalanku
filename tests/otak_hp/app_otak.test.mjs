// Uji pemilih otak (src/web/otak-config.js).
//   node --test tests/otak_hp/app_otak.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const bacaWeb = (nama) => readFileSync(new URL("../../src/web/" + nama, import.meta.url), "utf8");

test("pilihOtak: hanya 'hp' yang memilih otak HP", () => {
  const { pilihOtak } = require("../../src/web/otak-config.js");
  assert.equal(pilihOtak(undefined), "laptop");
  assert.equal(pilihOtak("laptop"), "laptop");
  assert.equal(pilihOtak("hp"), "hp");
  assert.equal(pilihOtak("HP"), "laptop");
  assert.equal(pilihOtak("lain"), "laptop");
});

test("awalanInfo: penanda hanya untuk otak HP dengan debug", () => {
  const { awalanInfo } = require("../../src/web/otak-config.js");
  assert.equal(awalanInfo("hp", false), "");
  assert.equal(awalanInfo("hp", true), "HP | ");
  assert.equal(awalanInfo("laptop", true), "");
});

test("JALANKU_OTAK: bawaan laptop, ?otak=hp memaksa hp", () => {
  const muat = (search) => {
    const konteks = vm.createContext({ location: { search }, URLSearchParams });
    vm.runInContext(bacaWeb("otak-config.js"), konteks);
    return konteks.JALANKU_OTAK;
  };
  assert.equal(muat(""), "laptop");
  assert.equal(muat("?mock=1"), "laptop");
  assert.equal(muat("?otak=laptop"), "laptop");
  assert.equal(muat("?otak=hp"), "hp");
  assert.equal(muat("?otak=hp&backend=wasm"), "hp");
});

// --- Sambungan di app.js: app.js ASLI dijalankan dengan DOM, kamera, suara, server, dan otak tiruan ---

const tunggu = () => new Promise((r) => setImmediate(r));

function janji() {
  let selesai, gagal;
  const p = new Promise((s, g) => ((selesai = s), (gagal = g)));
  return { p, selesai, gagal };
}

function elemen(catatan) {
  return {
    hidden: false,
    textContent: "",
    innerHTML: "",
    className: "",
    style: {},
    children: [],
    videoWidth: 0,
    videoHeight: 0,
    scrollWidth: 0,
    clientWidth: 0,
    isi: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    ls: {},
    addEventListener(jenis, f) {
      this.ls[jenis] = f;
    },
    setAttribute() {},
    focus() {},
    append(...bagian) {
      this.isi = bagian;
    },
    getBoundingClientRect: () => ({ top: 0, bottom: 0, width: 0 }),
    getContext: () => ({
      drawImage: () => catatan.push("drawImage"),
      clearRect() {}, beginPath() {}, rect() {}, roundRect() {}, fill() {}, stroke() {}, fillText() {},
      moveTo() {}, lineTo() {}, save() {}, restore() {}, setLineDash() {}, measureText: () => ({ width: 0 }),
    }),
    toBlob(f) {
      catatan.push("toBlob");
      f({ jpeg: true });
    },
    play: async () => {},
  };
}

const BALASAN = {
  versi_kontrak: 1,
  waktu_ms: 1,
  peringatan: null,
  objek: [],
  jalur: { status: "terbuka", persen_jalan: 0.5 },
};

// speechSynthesis tiruan: satu ucapan berbunyi sampai selesai() atau cancel()
function sintesisTiruan() {
  return {
    diucap: [],
    dipotong: [],
    sedang: null,
    get speaking() {
      return !!this.sedang;
    },
    getVoices: () => [],
    speak(u) {
      this.diucap.push(u.text);
      if (!this.sedang) this.sedang = u;
    },
    cancel() {
      if (this.sedang) this.dipotong.push(this.sedang.text);
      this.sedang = null;
    },
    selesai() {
      this.sedang = null;
    },
  };
}

// suaraAsli: suara.js ASLI dengan speechSynthesis tiruan, bukan fungsi suara tiruan
// jam: { t } sebagai performance.now() yang diatur tes
// sw: "ada" | "gagal" (register ditolak) | "melempar" (register melempar) | undefined (browser tanpa service worker)
function pasangApp({ search = "", siapkan, proses, suaraAsli = false, jam, fetchGagal = false, sw } = {}) {
  const catatan = []; // urutan semua panggilan penting
  const el = new Map();
  const ambil = (id) => {
    if (!el.has(id)) el.set(id, elemen(catatan));
    return el.get(id);
  };
  // textContent = "" menghapus anak yang ditambahkan append (seperti DOM asli)
  Object.defineProperty(ambil("info"), "textContent", {
    get() {
      return this.isi.map((b) => (typeof b === "string" ? b : b.textContent)).join("");
    },
    set() {
      this.isi = [];
    },
  });
  const pendengarDok = {};
  const pendengarJendela = {};
  const jadwal = [];
  const konteks = vm.createContext({
    URLSearchParams,
    performance: jam ? { now: () => jam.t } : performance,
    fetch: (url) => {
      catatan.push("fetch:" + url);
      return fetchGagal ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve({ ok: true });
    },
    location: { search },
    document: {
      getElementById: ambil,
      querySelector: ambil,
      createElement: () => elemen(catatan),
      createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: () => ({ width: 0 }) }),
      addEventListener: (jenis, f) => (pendengarDok[jenis] = f),
      visibilityState: "visible",
    },
    window: {
      innerWidth: 400,
      innerHeight: 800,
      addEventListener: (jenis, f) => (pendengarJendela[jenis] ||= []).push(f),
    },
    console: { debug: (...b) => catatan.push("debug:" + b.join(" ")) },
    navigator: {
      ...(sw && {
        serviceWorker: {
          register: (url) => {
            catatan.push("register:" + url);
            if (sw === "melempar") throw new Error("SecurityError");
            return sw === "gagal" ? Promise.reject(new Error("404")) : Promise.resolve({});
          },
        },
      }),
      mediaDevices: {
        getUserMedia: async () => {
          catatan.push("getUserMedia");
          Object.assign(ambil("kamera"), { videoWidth: 480, videoHeight: 640 });
          return { getTracks: () => [{ stop() {} }] };
        },
      },
    },
    ResizeObserver: class {
      observe() {}
    },
    requestAnimationFrame() {},
    setTimeout: (f) => jadwal.push(f),
    clearTimeout() {},

    // tiruan suara.js, server.js, mock.js
    bisu: false,
    namaSuara: "tes",
    pengaturanSuara: {},
    SESI: "sesi-tes",
    sesiBaru() {},
    bukaSuara: () => catatan.push("bukaSuara"),
    setBisu() {},
    ucapkan: (p) => p && catatan.push("ucapkan:" + p.pesan),
    ucapkanSistem: (teks) => catatan.push("ucapkanSistem:" + teks),
    tandaiServerBermasalah() {},
    kirimKeServer: async () => {
      catatan.push("kirimKeServer");
      return BALASAN;
    },
    ambilMock: async () => {
      catatan.push("ambilMock");
      return BALASAN;
    },
    // tiruan otak-hp.js
    siapkanOtakHp: () => {
      catatan.push("siapkanOtakHp");
      return siapkan ? siapkan() : Promise.resolve({ backend: "wasm", muatMs: 1 });
    },
    prosesFrameHp: (kanvas, sesi) => {
      catatan.push(`prosesFrameHp:${kanvas.width}x${kanvas.height}:${sesi}`);
      return proses ? proses() : Promise.resolve(BALASAN);
    },
  });
  vm.runInContext(bacaWeb("otak-config.js"), konteks);
  const synth = sintesisTiruan();
  if (suaraAsli) {
    konteks.window.speechSynthesis = synth;
    konteks.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
    vm.runInContext(bacaWeb("suara.js"), konteks);
  }
  vm.runInContext(bacaWeb("app.js"), konteks);
  return {
    konteks,
    catatan,
    jadwal,
    synth,
    elemenId: ambil,
    halamanDimuat: () => (pendengarJendela.load || []).forEach((f) => f()),
    jalankanJadwal: async () => {
      for (const f of jadwal.splice(0)) await f();
    },
    status: () => [ambil("status-teks").textContent, ambil("status-detail").textContent],
    info: () => ambil("info").textContent,
    tombol: () => ambil("tombol-mulai").textContent,
    sembunyikan: () => {
      konteks.document.visibilityState = "hidden";
      pendengarDok.visibilitychange();
    },
    hitung: (awalan) => catatan.filter((c) => c.startsWith(awalan)).length,
  };
}

test("app laptop: JPEG ke server seperti sebelumnya, otak HP tidak disentuh, tanpa penanda", async () => {
  const app = pasangApp();
  assert.equal(await app.konteks.mulaiKamera(), "jalan");
  assert.equal(app.jadwal.length, 1);
  await app.konteks.siklus();
  assert.equal(app.hitung("toBlob"), 1);
  assert.equal(app.hitung("kirimKeServer"), 1);
  assert.equal(app.hitung("siapkanOtakHp"), 0);
  assert.equal(app.hitung("prosesFrameHp"), 0);
  assert.ok(app.info().startsWith("Frame 1 | "), app.info());
});

test("app hp: Memuat model… dulu, lalu kanvas 640 ke prosesFrameHp tanpa JPEG, ?debug=1 menandai HP |", async () => {
  const muat = janji();
  const app = pasangApp({ search: "?otak=hp&debug=1", siapkan: () => muat.p });
  const hasil = app.konteks.mulaiKamera();
  await tunggu();
  assert.equal(app.status()[0], "Memuat model…");
  assert.equal(app.hitung("bukaSuara"), 1, "suara dibuka selagi masih dalam ketukan");
  assert.equal(app.hitung("getUserMedia"), 0);
  assert.equal(app.jadwal.length, 0);

  muat.selesai({ backend: "wasm", muatMs: 1 });
  assert.equal(await hasil, "jalan");
  assert.equal(app.status()[0], "Kamera aktif.");
  await app.konteks.siklus();
  assert.equal(app.hitung("prosesFrameHp:640x853:sesi-tes"), 1);
  assert.equal(app.hitung("drawImage"), 1);
  assert.equal(app.hitung("toBlob"), 0);
  assert.equal(app.hitung("kirimKeServer"), 0);
  assert.ok(app.info().startsWith("HP | Frame 1 | "), app.info());
});

test("app hp: gagal memuat -> Model bermasalah, diucapkan sekali, Mulai bisa ditekan lagi", async () => {
  let gagal = true;
  const app = pasangApp({
    search: "?otak=hp",
    siapkan: () => (gagal ? Promise.reject(new Error("Gagal memuat model")) : Promise.resolve({})),
  });
  assert.equal(await app.konteks.mulaiKamera(), "gagal-model");
  assert.deepEqual(app.status(), ["Model bermasalah", "Gagal memuat model"]);
  assert.equal(app.hitung("ucapkan:Model bermasalah"), 1);
  assert.equal(await app.konteks.mulaiKamera(), "gagal-model");
  assert.equal(app.hitung("siapkanOtakHp"), 2);
  assert.equal(app.hitung("ucapkan:Model bermasalah"), 2, "tiap pemuatan baru diucapkan lagi");
  assert.equal(app.hitung("ucapkanSistem"), 0);
  assert.equal(app.hitung("getUserMedia"), 0);
  assert.equal(app.jadwal.length, 0);
  assert.notEqual(app.tombol(), "Berhenti");

  gagal = false;
  assert.equal(await app.konteks.mulaiKamera(), "jalan");
  assert.equal(app.tombol(), "Berhenti");
});

test("app hp: halaman disembunyikan selagi memuat -> kamera tidak dibuka, kembali ke Tekan Mulai.", async () => {
  const muat = janji();
  const app = pasangApp({ search: "?otak=hp", siapkan: () => muat.p });
  const hasil = app.konteks.mulaiKamera();
  await tunggu();
  app.sembunyikan();
  muat.selesai({});
  assert.equal(await hasil, "usang");
  assert.equal(app.hitung("getUserMedia"), 0);
  assert.equal(app.status()[0], "Tekan Mulai.");
});

test("app hp: gagal memproses -> diucapkan sekali, loop jalan terus, diucapkan lagi sesudah pulih", async () => {
  let gagal = true;
  const app = pasangApp({
    search: "?otak=hp",
    proses: () => (gagal ? Promise.reject(new Error("Gagal memproses gambar")) : Promise.resolve(BALASAN)),
  });
  await app.konteks.mulaiKamera();
  await app.konteks.siklus();
  assert.deepEqual(app.status(), ["Model bermasalah", "Gagal memproses gambar"]);
  assert.equal(app.jadwal.length, 2, "frame berikutnya tetap dijadwalkan");
  await app.konteks.siklus();
  assert.equal(app.hitung("ucapkan:Model bermasalah"), 1);

  gagal = false;
  await app.konteks.siklus();
  assert.equal(app.status()[0], "Aman.", "banner pulih pada balasan pertama");
  gagal = true;
  await app.konteks.siklus();
  assert.equal(app.hitung("ucapkan:Model bermasalah"), 2);
});

test("app hp: Berhenti selagi inferensi -> hasil atau galat usang dibuang", async () => {
  for (const akhiri of [(j) => j.selesai(BALASAN), (j) => j.gagal(new Error("Gagal memproses gambar"))]) {
    const lambat = janji();
    const app = pasangApp({ search: "?otak=hp", proses: () => lambat.p });
    await app.konteks.mulaiKamera();
    const siklus = app.konteks.siklus();
    await tunggu();
    app.konteks.berhentiKamera();
    akhiri(lambat);
    await siklus;
    assert.equal(app.hitung("prosesFrameHp"), 1);
    assert.deepEqual(app.status(), ["Tekan Mulai.", ""]);
    assert.equal(app.info(), "");
    assert.equal(app.hitung("ucapkanSistem"), 0);
    assert.equal(app.hitung("ucapkan:"), 0);
  }
});

const diucapModel = (app) => app.synth.diucap.filter((t) => t === "Model bermasalah").length;
const T3 = { pesan: "Berhenti, tangga di depan", tingkat: 3, kelas: "tangga" };

test("'Model bermasalah' tidak memotong peringatan tingkat 3; diucapkan sekali sesudahnya", async () => {
  const app = pasangApp({
    search: "?otak=hp",
    suaraAsli: true,
    proses: () => Promise.reject(new Error("Gagal memproses gambar")),
  });
  await app.konteks.mulaiKamera();
  app.synth.selesai(); // ucapan pembuka suara
  app.konteks.ucapkan(T3);
  await app.konteks.siklus();
  await app.jalankanJadwal();
  assert.deepEqual(app.synth.dipotong, []);
  assert.equal(app.synth.sedang.text, T3.pesan);
  assert.equal(diucapModel(app), 0, "belum diucapkan selagi tingkat 3 berbunyi");

  app.synth.selesai();
  await app.jalankanJadwal();
  assert.equal(diucapModel(app), 1);
  app.synth.selesai();
  await app.jalankanJadwal();
  await app.jalankanJadwal();
  assert.equal(diucapModel(app), 1);
  assert.deepEqual(app.synth.dipotong, []);
});

test("gagal memuat selagi suara lain berbunyi: tetap terdengar sekali; gagal kedua terdengar lagi", async () => {
  const app = pasangApp({
    search: "?otak=hp",
    suaraAsli: true,
    siapkan: () => Promise.reject(new Error("Gagal memuat model")),
  });
  for (const ke of [1, 2]) {
    assert.equal(await app.konteks.mulaiKamera(), "gagal-model");
    assert.ok(app.synth.speaking, "ucapan pembuka suara masih berbunyi");
    app.synth.selesai();
    await app.jalankanJadwal();
    assert.equal(diucapModel(app), ke, "pemuatan ke-" + ke);
    app.synth.selesai();
    await app.jalankanJadwal();
    assert.equal(diucapModel(app), ke);
  }
  assert.deepEqual(app.synth.dipotong, []);
});

test("'Model bermasalah' yang masih menunggu dibatalkan oleh Berhenti", async () => {
  const app = pasangApp({
    search: "?otak=hp",
    suaraAsli: true,
    proses: () => Promise.reject(new Error("Gagal memproses gambar")),
  });
  await app.konteks.mulaiKamera();
  app.synth.selesai();
  app.konteks.ucapkan(T3);
  await app.konteks.siklus();
  app.konteks.berhentiKamera();
  app.synth.selesai();
  await app.jalankanJadwal();
  await app.jalankanJadwal();
  assert.equal(diucapModel(app), 0);
});

test("kanvas: willReadFrequently hanya untuk otak HP; laptop dan mock persis seperti sebelumnya", async () => {
  const kasus = [
    ["", ["2d"]],
    ["?mock=1&otak=hp", ["2d"]],
    ["?otak=hp", ["2d", { willReadFrequently: true }]],
  ];
  for (const [search, harap] of kasus) {
    const app = pasangApp({ search });
    const panggilan = [];
    app.elemenId("kanvas").getContext = (...argumen) => {
      panggilan.push(argumen);
      return { drawImage() {} };
    };
    await app.konteks.mulaiKamera();
    await app.konteks.siklus();
    assert.equal(JSON.stringify(panggilan), JSON.stringify([harap]), search);
  }
});

test("app hp tanpa ?debug=1: pil info tanpa penanda", async () => {
  for (const search of ["?otak=hp", "?otak=hp&debug=0"]) {
    const app = pasangApp({ search });
    await app.konteks.mulaiKamera();
    await app.konteks.siklus();
    assert.equal(app.hitung("prosesFrameHp"), 1);
    assert.ok(app.info().startsWith("Frame 1 | "), app.info());
  }
});

// --- Baris waktu per tahap (otak HP, ?debug=1) ---

const WAKTU_HP = {
  backend: "webgpu",
  w: 640,
  h: 853,
  ms: { ambil: 9, pra: 9, kotak: 9, seg: 9, dekode: 9, logika: 9, total: 54 },
  median: { ambil: 3.4, pra: 12.5, kotak: 40.49, seg: 55.5, dekode: 7, logika: 0.2, total: 119.6 },
};
const BALASAN_WAKTU = { ...BALASAN, waktu_hp: WAKTU_HP };
const BARIS = "webgpu 640x853 | ambil 3 pra 13 kotak 40 seg 56 dekode 7 logika 0 | total 120 ms";

// isi pil persis: potongan teks dan elemen (kelas + teks) berurutan
const isiPil = (app) => JSON.stringify(app.elemenId("info").isi.map((b) => (typeof b === "string" ? b : [b.className, b.textContent])));

async function satuFrame(search, balasan, opsi = {}) {
  const app = pasangApp({ search, proses: () => Promise.resolve(balasan), ...opsi });
  await app.konteks.mulaiKamera();
  await app.konteks.siklus();
  return app;
}

test("barisWaktuHp: format tetap, median dibulatkan; kosong tanpa debug atau tanpa waktu_hp", () => {
  const { barisWaktuHp } = require("../../src/web/otak-config.js");
  assert.equal(barisWaktuHp(true, WAKTU_HP), BARIS);
  assert.equal(barisWaktuHp(false, WAKTU_HP), "");
  assert.equal(barisWaktuHp(undefined, WAKTU_HP), "");
  assert.equal(barisWaktuHp(true, undefined), "");
});

test("app hp ?debug=1: satu baris waktu per tahap di bawah pil", async () => {
  const app = await satuFrame("?otak=hp&debug=1", BALASAN_WAKTU);
  const isi = app.elemenId("info").isi;
  const akhir = isi.at(-1);
  assert.equal(akhir.className, "waktu-hp");
  assert.equal(akhir.textContent, BARIS);
  assert.ok(app.info().startsWith("HP | Frame 1 | "), app.info());
  // bagian lain pil sama dengan tanpa waktu_hp
  const tanpa = await satuFrame("?otak=hp&debug=1", BALASAN);
  assert.equal(JSON.stringify(JSON.parse(isiPil(app)).slice(0, -1)), isiPil(tanpa));
});

test("app hp tanpa ?debug=1: pil persis sama dengan sebelum ada waktu_hp", async () => {
  for (const search of ["?otak=hp", "?otak=hp&debug=0"]) {
    const dengan = await satuFrame(search, BALASAN_WAKTU);
    const tanpa = await satuFrame(search, BALASAN);
    assert.equal(isiPil(dengan), isiPil(tanpa), search);
    assert.equal(dengan.elemenId("info").isi.length, 3, search);
    assert.ok(!dengan.info().includes("ambil"), dengan.info());
  }
});

test("app laptop dan mock dengan ?debug=1: tidak ada baris waktu, walau balasan membawa waktu_hp", async () => {
  for (const search of ["?debug=1", "?otak=laptop&debug=1", "?mock=1&otak=hp&debug=1"]) {
    const app = pasangApp({ search });
    app.konteks.kirimKeServer = async () => BALASAN_WAKTU;
    app.konteks.ambilMock = async () => BALASAN_WAKTU;
    await app.konteks.mulaiKamera();
    await app.konteks.siklus();
    assert.equal(app.hitung("prosesFrameHp"), 0, search);
    assert.equal(app.hitung("kirimKeServer") + app.hitung("ambilMock"), 0, "tiruan pengganti yang dipakai");
    assert.equal(app.elemenId("info").isi.length, 3, search);
    assert.ok(!app.info().includes("ambil"), app.info());
  }
});

test("app ?mock=1&otak=hp: tetap mock, model tidak dimuat", async () => {
  const app = pasangApp({ search: "?mock=1&otak=hp&debug=1" });
  assert.equal(await app.konteks.mulaiKamera(), "jalan");
  await app.konteks.siklus();
  assert.equal(app.hitung("siapkanOtakHp"), 0);
  assert.equal(app.hitung("prosesFrameHp"), 0);
  assert.equal(app.hitung("ambilMock"), 1);
  assert.ok(app.info().startsWith("MOCK | HP | Frame 1 | "), app.info());
});

// --- Zanite online: petunjuk deteksi dan pembangun cold start ---
const BALASAN_POHON = {
  ...BALASAN,
  peringatan: { pesan: "Pohon di kiri, dekat", kelas: "pohon", posisi: "kiri", jarak: "dekat", tingkat: 2 },
  objek: [{ kelas: "pohon", conf: 0.9, kotak: [0, 0, 1, 1], posisi: "kiri", jarak: "dekat" }],
};

test("deteksiUntukZanite: otak HP, hasil paling lama 2000 ms, hanya kolom petunjuk, hilang saat Berhenti", async () => {
  const jam = { t: 1000 };
  let balasan = BALASAN_POHON;
  const app = pasangApp({ search: "?otak=hp", jam, proses: () => Promise.resolve(balasan) });
  const petunjuk = () => JSON.stringify(app.konteks.deteksiUntukZanite());
  assert.equal(petunjuk(), "null", "belum ada hasil");
  await app.konteks.mulaiKamera();
  await app.konteks.siklus();
  const harap = JSON.stringify({
    objek: [{ kelas: "pohon", posisi: "kiri", jarak: "dekat" }],
    peringatan: { pesan: "Pohon di kiri, dekat" },
  });
  assert.equal(petunjuk(), harap);
  jam.t += 2000;
  assert.equal(petunjuk(), harap, "tepat 2000 ms");
  jam.t += 1;
  assert.equal(petunjuk(), "null", "2001 ms: basi");

  balasan = BALASAN;
  await app.konteks.siklus();
  assert.equal(petunjuk(), JSON.stringify({ objek: [], peringatan: null }), "frame tanpa objek");
  app.konteks.berhentiKamera();
  assert.equal(petunjuk(), "null", "sesudah Berhenti");
});

test("deteksiUntukZanite: selalu null di mode laptop dan mock", async () => {
  for (const search of ["", "?mock=1&otak=hp"]) {
    const app = pasangApp({ search });
    await app.konteks.mulaiKamera();
    await app.konteks.siklus();
    assert.equal(app.konteks.deteksiUntukZanite(), null, search);
  }
});

test("fungsi Zanite dibangunkan sekali saat halaman dibuka, hanya di otak HP", async () => {
  for (const [search, harap] of [["?otak=hp", 1], ["", 0], ["?mock=1&otak=hp", 0]]) {
    const app = pasangApp({ search });
    assert.equal(app.hitung("fetch:/api/status"), harap, "saat dibuka " + search);
    await app.konteks.mulaiKamera();
    await app.konteks.siklus();
    assert.equal(app.hitung("fetch:"), harap, "sesudah jalan " + search);
  }
  const gagal = pasangApp({ search: "?otak=hp", fetchGagal: true });
  await tunggu();
  assert.deepEqual([gagal.hitung("ucapkan"), gagal.status()[0]], [0, ""], "gagal membangunkan: diam");
});

test("service worker: tidak saat halaman dibuka; sekali sesudah model pertama kali berhasil dimuat", async () => {
  const muat = janji();
  const app = pasangApp({ search: "?otak=hp", sw: "ada", siapkan: () => muat.p });
  app.halamanDimuat();
  assert.equal(app.hitung("register:"), 0, "tidak saat load");
  const hasil = app.konteks.mulaiKamera();
  await tunggu();
  assert.equal(app.hitung("register:"), 0, "belum selagi model dimuat");
  muat.selesai({});
  assert.equal(await hasil, "jalan");
  assert.equal(app.hitung("register:sw.js"), 1);
  app.konteks.berhentiKamera();
  assert.equal(await app.konteks.mulaiKamera(), "jalan");
  assert.equal(app.hitung("register:"), 1, "paling banyak sekali per halaman");
});

test("service worker: tidak didaftarkan bila model gagal dimuat atau pemuatan usang", async () => {
  let gagal = true;
  const app = pasangApp({
    search: "?otak=hp",
    sw: "ada",
    siapkan: () => (gagal ? Promise.reject(new Error("Gagal memuat model")) : Promise.resolve({})),
  });
  assert.equal(await app.konteks.mulaiKamera(), "gagal-model");
  assert.equal(app.hitung("register:"), 0, "model gagal");
  gagal = false;
  assert.equal(await app.konteks.mulaiKamera(), "jalan");
  assert.equal(app.hitung("register:sw.js"), 1, "pemuatan berikutnya berhasil");

  const muat = janji();
  const usang = pasangApp({ search: "?otak=hp", sw: "ada", siapkan: () => muat.p });
  const hasil = usang.konteks.mulaiKamera();
  await tunggu();
  usang.sembunyikan();
  muat.selesai({});
  assert.equal(await hasil, "usang");
  assert.equal(usang.hitung("register:"), 0, "halaman disembunyikan selagi memuat");
});

test("service worker: tidak pernah di mode laptop dan mock", async () => {
  for (const search of ["", "?mock=1&otak=hp"]) {
    const app = pasangApp({ search, sw: "ada" });
    app.halamanDimuat();
    assert.equal(await app.konteks.mulaiKamera(), "jalan");
    await app.konteks.siklus();
    assert.equal(app.hitung("register:"), 0, search);
  }
});

test("service worker: gagal daftar hanya dicatat debug, kamera tetap jalan; tanpa dukungan tidak apa-apa", async () => {
  for (const sw of ["gagal", "melempar"]) {
    const app = pasangApp({ search: "?otak=hp", sw });
    assert.equal(await app.konteks.mulaiKamera(), "jalan", sw);
    await tunggu();
    assert.equal(app.hitung("register:"), 1, sw);
    assert.equal(app.hitung("debug:"), 1, sw);
    assert.equal(app.hitung("ucapkan"), 0, sw);
    assert.equal(app.status()[0], "Kamera aktif.", sw);
  }
  const tanpa = pasangApp({ search: "?otak=hp" });
  assert.equal(await tanpa.konteks.mulaiKamera(), "jalan");
  assert.equal(tanpa.hitung("register:"), 0);
});

// --- Teks kegagalan kamera ---
const DIPAKAI = ["Kamera sedang dipakai aplikasi lain.", "Tutup aplikasi itu, lalu tekan Mulai lagi."];
const DITOLAK = ["Izin kamera ditolak.", "Izinkan kamera di pengaturan browser, lalu tekan Mulai lagi."];
const TIADA = ["Kamera tidak ditemukan di perangkat ini.", ""];
const LAIN = ["Kamera gagal dibuka.", "Tekan Mulai lagi."];
const KASUS_KAMERA = [
  ["NotReadableError", DIPAKAI], ["TrackStartError", DIPAKAI], ["AbortError", DIPAKAI],
  ["NotAllowedError", DITOLAK], ["SecurityError", DITOLAK], ["PermissionDeniedError", DITOLAK],
  ["NotFoundError", TIADA], ["OverconstrainedError", TIADA], ["DevicesNotFoundError", TIADA],
  ["TypeError", LAIN], ["", LAIN], ["constructor", LAIN],
];

function appKamera() {
  const app = pasangApp();
  const kelas = new Set();
  app.elemenId("status").classList = {
    add: (k) => kelas.add(k),
    remove: (k) => kelas.delete(k),
    toggle: (k, on) => (on ? kelas.add(k) : kelas.delete(k)),
    contains: (k) => kelas.has(k),
  };
  const rusak = (nama) => {
    app.konteks.navigator.mediaDevices.getUserMedia = async () => {
      throw Object.assign(new Error("x"), { name: nama });
    };
  };
  const diucap = () => app.catatan.filter((c) => c.startsWith("ucapkanSistem:")).map((c) => c.slice("ucapkanSistem:".length));
  return { app, kelas, rusak, diucap };
}

test("kamera gagal: err.name dijadikan kalimat biasa, tampil dan diucapkan; nama mentah hanya di log debug", async () => {
  for (const [nama, [judul, detail]] of KASUS_KAMERA) {
    const { app, kelas, rusak, diucap } = appKamera();
    rusak(nama);
    assert.equal(await app.konteks.mulaiKamera(), "gagal", nama);
    assert.deepEqual(app.status(), [judul, detail], nama);
    assert.ok(kelas.has("dua-baris"), "judul boleh dua baris: " + nama);
    assert.deepEqual(diucap(), [detail ? judul + " " + detail : judul], nama);
    assert.ok(app.catatan.some((c) => c.startsWith("debug:") && c.endsWith("kamera gagal: " + nama)), nama);
    if (nama) assert.ok(![...app.status(), ...diucap()].join(" ").includes(nama), "nama mentah tidak tampil: " + nama);

    app.konteks.berhentiKamera();
    assert.ok(!kelas.has("dua-baris"), "status lain kembali satu baris");
  }
});

test("kamera gagal lewat Mode suara: diucapkan sekali", async () => {
  const { app, rusak, diucap } = appKamera();
  rusak("NotReadableError");
  await app.elemenId("tombol-mode-suara").ls.click();
  assert.deepEqual(diucap(), [DIPAKAI.join(" ")]);
});

test("kamera gagal saat lanjut otomatis: kalimat yang sama, tampil dan diucapkan", async () => {
  const { app, rusak, diucap } = appKamera();
  await app.konteks.mulaiKamera();
  app.sembunyikan();
  rusak("NotAllowedError");
  await app.konteks.lanjutOtomatis();
  assert.deepEqual(app.status(), DITOLAK);
  assert.deepEqual(diucap(), [DITOLAK.join(" ")]);
  assert.equal(app.tombol(), "Mulai");
});

test("index.html: otak-config.js paling awal; logika dan otak HP sebelum app.js", () => {
  const urutan = [...bacaWeb("index.html").matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(urutan[0], "otak-config.js");
  const posisi = ["logika.js", "otak-hp-inti.js", "otak-hp.js", "app.js"].map((n) => urutan.indexOf(n));
  assert.ok(!posisi.includes(-1), "semua skrip dimuat: " + posisi);
  assert.deepEqual(posisi, [...posisi].sort((a, b) => a - b));
});
