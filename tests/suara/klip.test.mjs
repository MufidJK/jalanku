// Uji suara rekaman di suara.js (klip per kalimat, cadangan TTS). Memuat suara.js ASLI ke konteks vm dengan Audio,
// fetch, speechSynthesis, dan jam tiruan; manifest = src/web/suara-rekaman/manifest.json yang sebenarnya.
//   node --test tests/suara/klip.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "web");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(WEB, "suara-rekaman", "manifest.json"), "utf8"));
const KALIMAT = JSON.parse(fs.readFileSync(path.join(WEB, "rekam-suara.json"), "utf8"));

const PILAR = { pesan: "Pilar di depan, sedang", tingkat: 2, kelas: "pilar" };
const KURSI = { pesan: "Kursi di depan, dekat", tingkat: 1, kelas: "kursi" };
const TANGGA = { pesan: "Tangga di depan, dekat", tingkat: 3, kelas: "tangga" };
const TAK_TERDENGAR = "Maaf, tidak terdengar. Panggil Zanite lagi."; // teks app; klipnya "... Zanit lagi."
const BEBAS = "Di kiri ada pilar, jaraknya sedang."; // jawaban model: tidak ada klip

// o: { search, manifest404, rusak (nama berkas yang gagal didekode), tolakPlay (nama berkas), durasi, zanite, tanpaEnded }
function dunia(o = {}) {
  let now = 0, nid = 0;
  const timers = [];
  const setT = (fn, ms) => { const id = ++nid; timers.push({ id, at: now + (ms || 0), fn }); return id; };
  const clearT = (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };
  const tick = () => new Promise((r) => setImmediate(r));
  async function maju(ms) {
    const akhir = now + ms;
    for (;;) {
      await tick();
      const t = timers.filter((x) => x.at <= akhir).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!t) break;
      now = Math.max(now, t.at);
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
    now = akhir;
    await tick();
  }

  const D = { putar: [], audio: [], fetch: [], warn: [], getar: 0, pantau: [], batal: 0, maju, waktu: () => now };

  class AudioTiruan {
    constructor() { this.ls = {}; this.paused = true; this.duration = o.durasi || 1.5; this.volume = 1; this.playbackRate = 1; D.audio.push(this); }
    addEventListener(t, f) { (this.ls[t] ||= []).push(f); }
    get nama() { return String(this.src).replace("blob:", ""); }
    load() { setT(() => (this.ls[this.nama === o.rusak ? "error" : "canplaythrough"] || []).forEach((f) => f()), 0); }
    play() {
      if (this.nama === o.tolakPlay) return Promise.reject(Object.assign(new Error("ditolak"), { name: "NotAllowedError" }));
      this.paused = false;
      D.putar.push(this.nama);
      if (!o.tanpaEnded) setT(() => { if (!this.paused) { this.paused = true; this.onended && this.onended(); } }, (this.duration / this.playbackRate) * 1000);
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }

  // speechSynthesis tiruan: antre, start segera, end sesudah 800 ms; cancel = error untuk semua
  const synth = {
    antre: [], sedang: null, diucap: [], timer: null,
    get speaking() { return !!this.sedang; },
    get pending() { return this.antre.length > 0; },
    getVoices: () => [{ lang: "id-ID", name: "Suara Indonesia" }],
    speak(u) { if (u.text.trim()) this.antre.push(u); if (!this.sedang) this.lanjut(); },
    lanjut() {
      const u = this.antre.shift();
      this.sedang = u || null;
      if (!u) return;
      this.diucap.push(u.text);
      u.dispatchEvent(new Event("start"));
      this.timer = setT(() => { this.sedang = null; u.dispatchEvent(new Event("end")); this.lanjut(); }, 800);
    },
    cancel() {
      D.cancel = (D.cancel || 0) + 1;
      const semua = [this.sedang, ...this.antre].filter(Boolean);
      clearT(this.timer);
      this.antre = []; this.sedang = null;
      semua.forEach((u) => u.dispatchEvent(new Event("error")));
    },
  };

  class Ucapan extends EventTarget {
    constructor(text) { super(); this.text = text; }
  }

  const fetchTiruan = (url) => {
    D.fetch.push(url);
    return new Promise((selesai) => setT(() => {
      const nama = url.replace("suara-rekaman/", "");
      if (nama === "manifest.json") {
        selesai(o.manifest404 ? { ok: false, status: 404 } : { ok: true, json: async () => MANIFEST });
      } else {
        selesai({ ok: true, blob: async () => ({ nama }) });
      }
    }, 1));
  };

  const ctx = {
    console: { warn: (...b) => D.warn.push(b.join(" ")), log() {}, debug() {} },
    Promise, Event, EventTarget, URLSearchParams,
    setTimeout: setT, clearTimeout: clearT,
    performance: { now: () => now },
    location: { search: o.search || "" },
    navigator: { vibrate: () => { D.getar += 1; } },
    fetch: fetchTiruan,
    URL: { createObjectURL: (b) => "blob:" + b.nama },
    Audio: AudioTiruan,
    SpeechSynthesisUtterance: Ucapan,
    speechSynthesis: synth,
  };
  ctx.window = ctx;
  if (o.zanite !== false) {
    // Zanite tiruan: mencatat bicaraPantau dan event tiap ucapan, seperti pelacak di zanite.js
    ctx.Zanite = {
      fokus: () => false, peringatanDitahan() {}, bisuBerubah() {}, catat() {}, cancelTerakhir: () => -Infinity,
      pendarPantau() {}, pendarSelesai() {},
      sintesisDibatalkan: () => { D.batal += 1; },
      bicaraPantau(u, teks, saatPutus, tingkat) {
        const p = { teks, tingkat, event: [] };
        D.pantau.push(p);
        for (const j of ["start", "end", "error"]) u.addEventListener(j, () => p.event.push(j));
      },
    };
  }
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WEB, "suara.js"), "utf8"), ctx, { filename: "suara.js" });
  D.ctx = ctx;
  D.synth = synth;
  D.audioDari = (nama) => D.audio.find((a) => a.nama === nama);
  D.klipUntuk = (teks) => MANIFEST.klip[ctx.lafalUcapan(teks)];
  // Mulai ditekan: suara dibuka, klip dimuat
  D.buka = async () => { ctx.bukaSuara(); await maju(50); };
  return D;
}

test("manifest asli mencakup tepat semua kalimat di rekam-suara.json, berkasnya ada", () => {
  assert.deepEqual(Object.keys(MANIFEST.klip).sort(), KALIMAT.map((k) => k.ucap).sort());
  assert.equal(MANIFEST.jumlah, KALIMAT.length);
  for (const f of Object.values(MANIFEST.klip)) assert.ok(fs.existsSync(path.join(WEB, "suara-rekaman", f)), f);
});

test("ada klip: peringatan diputar dari rekaman, tanpa speechSynthesis; volume dan laju ikut pengaturan", async () => {
  const d = dunia();
  await d.buka();
  assert.equal(d.ctx.suaraRekamanAktif(), true);
  vm.runInContext("pengaturanSuara.volume = 0.4; pengaturanSuara.rate = 1.5;", d.ctx); // const tingkat atas
  d.ctx.ucapkan(PILAR);
  await d.maju(1);
  assert.deepEqual(d.putar, [d.klipUntuk(PILAR.pesan)]);
  assert.deepEqual(d.synth.diucap, []);
  const a = d.audioDari(d.klipUntuk(PILAR.pesan));
  assert.equal(a.volume, 0.4 * 0.8, "klip: 0,8 x pengaturanSuara.volume");
  assert.equal(a.playbackRate, 1.5);
  assert.equal(a.preservesPitch, true);
  assert.equal(d.warn.length, 0);
});

test("tidak ada klip (teks bebas): speechSynthesis seperti sebelumnya, volume 1 x pengaturanSuara.volume", async () => {
  const d = dunia();
  await d.buka();
  vm.runInContext("pengaturanSuara.volume = 0.4;", d.ctx);
  d.ctx.ucapkanSistem(BEBAS);
  await d.maju(1);
  assert.deepEqual(d.putar, []);
  assert.deepEqual(d.synth.diucap, [BEBAS]);
  assert.equal(d.synth.sedang.volume, 0.4);
});

test("?suara=tts: semua lewat speechSynthesis, manifest tidak diambil, satu console.warn", async () => {
  const d = dunia({ search: "?suara=tts" });
  await d.buka();
  d.ctx.bukaSuara(); // Mulai kedua: tidak mengulang
  d.ctx.ucapkan(PILAR);
  await d.maju(1);
  assert.deepEqual(d.fetch, []);
  assert.deepEqual(d.putar, []);
  assert.deepEqual(d.synth.diucap, [PILAR.pesan]);
  assert.equal(d.warn.length, 1);
});

test("manifest tidak ada: TTS, satu console.warn, tanpa galat", async () => {
  const d = dunia({ manifest404: true });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(1);
  assert.deepEqual(d.synth.diucap, [PILAR.pesan]);
  assert.equal(d.ctx.suaraRekamanAktif(), false);
  assert.equal(d.warn.length, 1);
});

test("klip gagal didekode: kalimat itu TTS (satu warn), klip lain tetap dipakai", async () => {
  const rusak = MANIFEST.klip["Pilar di depan, sedang"];
  const d = dunia({ rusak });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(900);
  assert.deepEqual(d.synth.diucap, [PILAR.pesan]);
  d.ctx.ucapkan(KURSI);
  await d.maju(1);
  assert.deepEqual(d.putar, [d.klipUntuk(KURSI.pesan)]);
  assert.equal(d.warn.length, 1);
});

test("play() ditolak: ucapan yang sama diucapkan TTS (pemantau tetap dapat start/end), lalu klip itu tidak dicoba lagi", async () => {
  const tolak = MANIFEST.klip["Pilar di depan, sedang"];
  const d = dunia({ tolakPlay: tolak });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(900);
  assert.deepEqual(d.synth.diucap, [PILAR.pesan]);
  assert.deepEqual(d.pantau[0].event, ["start", "end"]);
  assert.equal(d.warn.length, 1);
  d.ctx.ucapkan({ ...PILAR, ulang: true });
  await d.maju(900);
  assert.deepEqual(d.synth.diucap, [PILAR.pesan, PILAR.pesan]);
  assert.equal(d.warn.length, 1, "tidak ada warn kedua");
});

test("tingkat 3 memotong klip yang berbunyi (dan bergetar)", async () => {
  const d = dunia({ durasi: 3 });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(500);
  d.ctx.ucapkan(TANGGA);
  await d.maju(1);
  const pilar = d.audioDari(d.klipUntuk(PILAR.pesan));
  assert.equal(pilar.paused, true);
  assert.deepEqual(d.putar, [d.klipUntuk(PILAR.pesan), d.klipUntuk(TANGGA.pesan)]);
  assert.deepEqual(d.pantau[0].event, ["start", "error"], "yang dipotong mendapat error, seperti cancel()");
  assert.equal(d.batal, 1, "sintesisDibatalkan dipanggil sebelum memotong");
  assert.equal(d.getar, 1);
});

test("tingkat 3 memotong TTS yang berbunyi dan memutar klip", async () => {
  const d = dunia();
  await d.buka();
  d.ctx.ucapkanZanite(BEBAS, "jawab");
  await d.maju(100);
  d.ctx.ucapkan(TANGGA);
  await d.maju(1);
  assert.equal(d.synth.speaking, false);
  assert.deepEqual(d.putar, [d.klipUntuk(TANGGA.pesan)]);
});

test("tingkat 1-2 dibuang selagi klip berbunyi: tidak memotong, tidak mengantre", async () => {
  const d = dunia({ durasi: 2 });
  await d.buka();
  d.ctx.ucapkan(TANGGA);
  await d.maju(200);
  assert.equal(d.ctx.sedangBicara(), true);
  d.ctx.ucapkan(PILAR);
  d.ctx.ucapkan(KURSI);
  await d.maju(3000);
  assert.deepEqual(d.putar, [d.klipUntuk(TANGGA.pesan)]);
  assert.deepEqual(d.synth.diucap, []);
  assert.equal(d.ctx.sedangBicara(), false);
  d.ctx.ucapkan(PILAR); // sesudah sepi: berbunyi
  await d.maju(1);
  assert.equal(d.putar.at(-1), d.klipUntuk(PILAR.pesan));
});

test("Bisu menghentikan klip dan tidak ada suara sesudahnya", async () => {
  const d = dunia({ durasi: 3 });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(300);
  d.ctx.setBisu(true);
  assert.equal(d.audioDari(d.klipUntuk(PILAR.pesan)).paused, true);
  assert.equal(d.ctx.sedangBicara(), false);
  d.ctx.ucapkan(TANGGA);
  d.ctx.ucapkanSistem("Lanjut.");
  await d.maju(100);
  assert.deepEqual(d.putar, [d.klipUntuk(PILAR.pesan)]);
  assert.equal(d.getar, 1, "getar tetap jalan walau Bisu");
});

test("pantauBicara: klip mendapat teks app yang sama (Zanite, bukan Zanit) dan start/end; janji ucapkanZanite selesai 'end'", async () => {
  const d = dunia({ durasi: 2.5 });
  await d.buka();
  const janji = d.ctx.ucapkanZanite(TAK_TERDENGAR, "tutup");
  await d.maju(100);
  assert.deepEqual(d.putar, [d.klipUntuk(TAK_TERDENGAR)]);
  assert.equal(d.pantau[0].teks, TAK_TERDENGAR);
  assert.deepEqual(d.pantau[0].event, ["start"]);
  assert.equal(d.ctx.sedangBicara(), true);
  await d.maju(2500);
  assert.deepEqual(d.pantau[0].event, ["start", "end"]);
  assert.equal(d.ctx.sedangBicara(), false);
  assert.equal(await janji, "end");
});

test("jawaban Zanite mengantre di belakang klip yang berbunyi (klip maupun TTS), tanpa memotong", async () => {
  const d = dunia({ durasi: 2 });
  await d.buka();
  d.ctx.ucapkan(TANGGA);
  await d.maju(100);
  const hasil = {};
  d.ctx.ucapkanZanite("Iya, ada yang bisa saya bantu?", "balas").then((h) => { hasil.balas = h; });
  d.ctx.ucapkanZanite(BEBAS, "jawab").then((h) => { hasil.jawab = h; });
  await d.maju(1700);
  assert.deepEqual(d.putar, [d.klipUntuk(TANGGA.pesan)], "pengawas tanpa-start tidak memotong klip yang berbunyi");
  assert.deepEqual(d.synth.diucap, []);
  await d.maju(300);
  assert.equal(d.putar.at(-1), d.klipUntuk("Iya, ada yang bisa saya bantu?"));
  assert.deepEqual(d.synth.diucap, []);
  assert.equal(d.audioDari(d.klipUntuk(TANGGA.pesan)).paused, true);
  await d.maju(2000);
  assert.equal(hasil.balas, "end");
  assert.deepEqual(d.synth.diucap, [BEBAS], "TTS sesudah klip balasan selesai");
  await d.maju(900);
  assert.equal(hasil.jawab, "end");
});

test("klip Zanite menunggu jawaban TTS yang sedang berbunyi", async () => {
  const d = dunia();
  await d.buka();
  d.ctx.ucapkanZanite(BEBAS, "jawab");
  await d.maju(1);
  d.ctx.ucapkanZanite("Sebentar.", "tunggu");
  await d.maju(500);
  assert.deepEqual(d.putar, []);
  await d.maju(500);
  assert.deepEqual(d.putar, [d.klipUntuk("Sebentar.")]);
});

test("klip tidak menunggu TTS yang sudah dipotong walau speaking macet true", async () => {
  const d = dunia();
  await d.buka();
  d.ctx.ucapkanZanite(BEBAS, "jawab");
  await d.maju(1);
  d.ctx.sintesisDibatalkan();
  d.ctx.hentikanSuara();
  Object.defineProperty(d.synth, "speaking", { get: () => true }); // Chrome Android
  d.ctx.ucapkanZanite("Iya, ada yang bisa saya bantu?", "balas");
  await d.maju(200);
  assert.deepEqual(d.putar, [d.klipUntuk("Iya, ada yang bisa saya bantu?")]);
});

test("ended tidak pernah datang: klip diakhiri pengaman (durasi/laju + 2 dtk), app tidak diam selamanya", async () => {
  const d = dunia({ durasi: 1, tanpaEnded: true });
  await d.buka();
  d.ctx.ucapkan(TANGGA);
  await d.maju(2900);
  assert.equal(d.ctx.sedangBicara(), true);
  await d.maju(200);
  assert.equal(d.ctx.sedangBicara(), false);
  assert.deepEqual(d.pantau[0].event, ["start", "end"]);
});

test("pesan sistem memotong klip dan diputar dari rekaman", async () => {
  const d = dunia({ durasi: 3 });
  await d.buka();
  d.ctx.ucapkan(PILAR);
  await d.maju(100);
  d.ctx.ucapkanSistem("Mode suara mati.");
  await d.maju(1);
  assert.deepEqual(d.putar, [d.klipUntuk(PILAR.pesan), d.klipUntuk("Mode suara mati.")]);
  assert.equal(d.audioDari(d.klipUntuk(PILAR.pesan)).paused, true);
});

test("klip dimuat sekali, dengan alamat relatif yang sama untuk otak laptop dan HP", async () => {
  for (const otak of ["laptop", "hp"]) {
    const d = dunia();
    d.ctx.JALANKU_OTAK = otak;
    await d.buka();
    d.ctx.bukaSuara();
    await d.maju(50);
    assert.equal(d.fetch.filter((u) => u === "suara-rekaman/manifest.json").length, 1);
    assert.equal(d.fetch.length, 1 + Object.keys(MANIFEST.klip).length);
    assert.ok(d.fetch.every((u) => u.startsWith("suara-rekaman/")));
  }
});

test("Zanite asli: klip yang berbunyi lebih dari 2,5 dtk tidak diakhiri paksa oleh pelacak", async () => {
  const d = dunia({ durasi: 4, zanite: false });
  for (const f of ["zanite-cocok.js", "zanite-aturan.js", "zanite.js"]) {
    vm.runInContext(fs.readFileSync(path.join(WEB, f), "utf8"), d.ctx, { filename: f });
  }
  await d.buka();
  const janji = d.ctx.ucapkanZanite(TAK_TERDENGAR, "tutup");
  await d.maju(3500);
  assert.equal(d.ctx.Zanite._uji.sedangBicara(), true, "masih bicara di 3,5 dtk");
  assert.equal(d.ctx.Zanite._uji.statistik().paksa, 0);
  await d.maju(700);
  assert.equal(await janji, "end");
  await d.maju(600);
  assert.equal(d.ctx.Zanite._uji.sedangBicara(), false, "sesudah klip + ekor");
});
