const pengaturanSuara = {
  jedaUlangMs: 4000,
  jedaKelasRinganMs: 8000, // benda ringan (tingkat 1) berkelas sama tidak diucapkan ulang; 0 = mati
  jedaSampingMs: 10000, // pesan samping (" di kiri"/" di kanan") yang SAMA baru diulang sesudah jeda ini; 0 = mati (v1). Aturan v1.1 B, lihat data/aturan-v1-1/hasil_ablasi.md
  rate: 1,
  volume: 1,
};
const VOLUME_KLIP = 0.8; // klip rekaman lebih keras dari TTS (yang tidak bisa di atas 1,0): diputar 0,8 x volume

let bisu = false;
let pesanTerakhir = "";
let waktuTerakhir = 0;
const waktuKelasRingan = {}; // kelas -> waktu terakhir diucapkan (khusus tingkat 1)
let namaSuara = "belum dibuka";

function pilihSuaraIndonesia() {
  const daftar = window.speechSynthesis.getVoices();
  // Android melaporkan bahasa Indonesia sebagai "in-ID" / "in_ID", jadi terima "id" DAN "in".
  return daftar.find((v) => /^(id|in)([-_]|$)/i.test(v.lang)) || null;
}

// Hanya untuk teks yang diberikan ke SpeechSynthesisUtterance: TTS HP membaca "Zanite" dengan "te" di ujung,
// padahal kata bangunnya "Zanit". Teks lain (layar, log, bahan penyaring gema) tetap "Zanite".
function lafalUcapan(teks) {
  return String(teks).replace(/\bzanite\b/gi, "Zanit");
}

// --- Suara rekaman (src/web/suara-rekaman/, dibuat tools/potong_suara.py) ---
// Kalimat tetap diputar dari rekaman supaya semua HP mendengar suara yang sama. Kuncinya ucap PERSIS (teks sesudah
// lafalUcapan). Klip diputar atas nama SpeechSynthesisUtterance yang sama: start/end/error dikirim ke objek itu, jadi
// pemantau (Zanite, pendar) tidak membedakan klip dari TTS. Tanpa klip, klip gagal, atau ?suara=tts: speechSynthesis.
const klipSuara = new Map(); // ucap -> HTMLAudioElement yang sudah termuat penuh (bisa diputar tanpa jeda)
let klipDimuat = false; // dimuat sekali per halaman, dari ketukan Mulai pertama
let klipKini = null; // { u, audio, mulai, beres, pengaman } klip yang sedang berbunyi
const antreanSuara = []; // ucapan yang menunggu giliran di belakang klip (hanya ucapkanZanite yang mengantre)
let tungguTimer = null;
let tMulaiTunggu = null;
const BATAS_TUNGGU_SINTESIS_MS = 10000; // klip menunggu TTS selesai paling lama ini (speaking bisa macet true)

function muatKlip() {
  if (klipDimuat || typeof Audio !== "function" || typeof fetch !== "function") return;
  klipDimuat = true;
  if (new URLSearchParams(location.search).get("suara") === "tts") {
    console.warn("[JalanKu] ?suara=tts: rekaman suara tidak dipakai");
    return;
  }
  const ambilBerkas = (nama, jenis) =>
    fetch("suara-rekaman/" + nama).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r[jenis]();
    });
  ambilBerkas("manifest.json", "json")
    .then((m) => {
      for (const [ucap, berkas] of Object.entries(m.klip)) {
        // Seluruh berkas ke memori (blob) lalu didekode: putar berikutnya tanpa unduh dan tanpa permintaan Range.
        ambilBerkas(berkas, "blob")
          .then((b) => new Promise((siap, gagal) => {
            const a = new Audio();
            a.preload = "auto";
            a.addEventListener("canplaythrough", () => siap(a), { once: true });
            a.addEventListener("error", () => gagal(new Error("tidak bisa didekode")), { once: true });
            a.src = URL.createObjectURL(b);
            a.load();
          }))
          .then((a) => klipSuara.set(ucap, a))
          .catch((e) => console.warn("[JalanKu] rekaman " + berkas + " tidak dipakai (" + e.message + "), pakai TTS"));
      }
    })
    .catch((e) => console.warn("[JalanKu] rekaman suara tidak ada (" + e.message + "), pakai TTS"));
}

// Untuk pil ?debug=1.
function suaraRekamanAktif() {
  return klipSuara.size > 0;
}

// App sedang bicara: klip berbunyi/mengantre, atau speechSynthesis sedang bicara.
function sedangBicara() {
  return !!klipKini || antreanSuara.length > 0 || ("speechSynthesis" in window && window.speechSynthesis.speaking);
}

// Ucapan TTS dari bicara() yang belum end/error dan belum dipotong. Klip hanya menunggu TTS yang tercatat di sini:
// speechSynthesis.speaking bisa macet true sesudah cancel() di Chrome Android.
const ttsBerbunyi = new Set();

function ucapTts(u) {
  if (u.addEventListener) {
    ttsBerbunyi.add(u);
    const lepas = () => ttsBerbunyi.delete(u);
    u.addEventListener("end", lepas);
    u.addEventListener("error", lepas);
  }
  window.speechSynthesis.speak(u);
}

function ttsSedangBicara() {
  const s = window.speechSynthesis;
  return ttsBerbunyi.size > 0 && !!s && (s.speaking || s.pending);
}

function tembak(u, jenis) {
  try {
    u.dispatchEvent(new Event(jenis));
  } catch (e) {
    // objek tanpa EventTarget: tidak ada pendengar
  }
}

// Pengganti speechSynthesis.speak(u). segera: pemanggil baru saja memotong semua suara (hentikanSuara).
// Selain itu ucapan mengantre seperti di speechSynthesis: di belakang klip, atau klip di belakang TTS yang berbunyi.
function bicara(u, segera) {
  const a = klipSuara.get(u.text);
  if (!segera && (klipKini || antreanSuara.length > 0)) {
    antreanSuara.push(u);
    return;
  }
  if (!a) {
    ucapTts(u);
    return;
  }
  if (!segera && ttsSedangBicara()) {
    antreanSuara.push(u);
    tungguGiliran();
    return;
  }
  putarKlip(u, a);
}

function tungguGiliran() {
  if (tungguTimer) return;
  if (tMulaiTunggu === null) tMulaiTunggu = performance.now();
  tungguTimer = setTimeout(() => {
    tungguTimer = null;
    lanjutAntrean();
  }, 100);
}

function lanjutAntrean() {
  clearTimeout(tungguTimer);
  tungguTimer = null;
  while (!klipKini && antreanSuara.length > 0) {
    const u = antreanSuara[0];
    const a = klipSuara.get(u.text);
    if (!a) {
      antreanSuara.shift();
      if ("speechSynthesis" in window) ucapTts(u); // urutan TTS sesudahnya dijaga antrean speechSynthesis sendiri
      else tembak(u, "error");
      continue;
    }
    if (ttsSedangBicara() && performance.now() - (tMulaiTunggu ?? performance.now()) < BATAS_TUNGGU_SINTESIS_MS) {
      tungguGiliran();
      return;
    }
    antreanSuara.shift();
    putarKlip(u, a);
  }
  tMulaiTunggu = null;
}

function putarKlip(u, a) {
  const k = { u, audio: a, mulai: false, beres: false, pengaman: null };
  klipKini = k;
  tMulaiTunggu = null;
  a.volume = pengaturanSuara.volume * VOLUME_KLIP;
  a.playbackRate = pengaturanSuara.rate;
  a.preservesPitch = true; // laju diubah, nada tetap
  a.currentTime = 0;
  a.onended = () => {
    selesaiKlip(k, "end");
    lanjutAntrean();
  };
  a.onerror = () => gagalKlip(k, new Error("galat media"));
  // "ended" yang tidak datang tidak boleh membuat app diam selamanya
  const lama = (Number.isFinite(a.duration) ? a.duration : 10) / pengaturanSuara.rate;
  k.pengaman = setTimeout(() => {
    if (k.beres) return;
    selesaiKlip(k, "end");
    lanjutAntrean();
  }, lama * 1000 + 2000);
  let janji;
  try {
    janji = a.play();
  } catch (e) {
    gagalKlip(k, e);
    return;
  }
  Promise.resolve(janji).then(
    () => {
      if (k.beres || k.mulai) return;
      k.mulai = true;
      tembak(u, "start");
    },
    (e) => gagalKlip(k, e)
  );
}

// Klip berakhir (habis, dipotong, atau galat sesudah mulai): ucapannya mendapat event seperti TTS.
function selesaiKlip(k, jenis) {
  if (k.beres) return;
  k.beres = true;
  clearTimeout(k.pengaman);
  k.audio.onended = null;
  k.audio.onerror = null;
  k.audio.pause();
  if (klipKini === k) klipKini = null;
  tembak(k.u, jenis);
}

// Klip tidak mau diputar: tidak dicoba lagi. Belum berbunyi -> ucapan yang sama diserahkan ke speechSynthesis.
function gagalKlip(k, e) {
  if (k.beres) return;
  if (klipSuara.get(k.u.text) === k.audio) klipSuara.delete(k.u.text);
  console.warn("[JalanKu] rekaman gagal diputar (" + ((e && (e.name || e.message)) || "?") + "), pakai TTS: " + k.u.text);
  if (k.mulai || !("speechSynthesis" in window)) {
    selesaiKlip(k, "error");
  } else {
    k.beres = true;
    clearTimeout(k.pengaman);
    k.audio.onended = null;
    k.audio.onerror = null;
    if (klipKini === k) klipKini = null;
    ucapTts(k.u);
  }
  lanjutAntrean();
}

// Memotong semua suara app (klip, antrean, speechSynthesis). Seperti speechSynthesis.cancel(): ucapan yang terpotong
// mendapat "error". Pemanggil tetap memanggil sintesisDibatalkan() lebih dulu, seperti sebelum cancel().
function hentikanSuara() {
  const terpotong = antreanSuara.splice(0);
  clearTimeout(tungguTimer);
  tungguTimer = null;
  tMulaiTunggu = null;
  ttsBerbunyi.clear();
  if (klipKini) selesaiKlip(klipKini, "error");
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  for (const u of terpotong) tembak(u, "error");
}

// Dipanggil saat tombol Mulai ditekan: "membuka" suara di HP.
function bukaSuara() {
  muatKlip();
  if (!("speechSynthesis" in window)) {
    namaSuara = "tidak didukung";
    return;
  }
  const kosong = new SpeechSynthesisUtterance(" ");
  kosong.volume = 0;
  window.speechSynthesis.speak(kosong);
  const v = pilihSuaraIndonesia();
  namaSuara = v ? v.name : "bawaan (tanpa id-ID)";
}

function setBisu(nilai) {
  bisu = nilai;
  if (bisu && "speechSynthesis" in window) {
    sintesisDibatalkan();
    hentikanSuara();
  }
  if (window.Zanite) window.Zanite.bisuBerubah(bisu); // Bisu = Zanite tidak mendengar
}

function ucapkan(peringatan) {
  if (!peringatan) return;

  const sekarang = Date.now();
  const sama = peringatan.pesan === pesanTerakhir;
  const samping = / di (kiri|kanan)/.test(peringatan.pesan);
  const jedaSama =
    samping && pengaturanSuara.jedaSampingMs > 0
      ? Math.max(pengaturanSuara.jedaUlangMs, pengaturanSuara.jedaSampingMs)
      : pengaturanSuara.jedaUlangMs;
  if (sama && !peringatan.ulang && sekarang - waktuTerakhir < jedaSama) return; // ulang: gagal memuat lagi

  // Benda ringan (tingkat 1): kelas yang sama tidak diucapkan lagi dalam jeda ini,
  // walau teksnya berbeda (kanan/depan, dekat/sedang). Tingkat 2 dan 3 tidak terpengaruh.
  const jedaRingan = pengaturanSuara.jedaKelasRinganMs;
  if (
    peringatan.tingkat === 1 &&
    jedaRingan > 0 &&
    sekarang - (waktuKelasRingan[peringatan.kelas] ?? -Infinity) < jedaRingan
  ) {
    return;
  }

  // Getar: tingkat 3, tetap jalan walau Bisu (Bisu hanya mematikan suara).
  if (peringatan.tingkat === 3 && navigator.vibrate) {
    navigator.vibrate([200, 100, 200]);
  }

  // Fokus Zanite (sejak kata bangun sampai alurnya selesai): tingkat 1 dan 2 tidak diucapkan, dan tidak dicatat
  // sebagai sudah diucapkan, jadi berulang seperti biasa sesudah fokus selesai. Layar tetap diperbarui oleh app.js.
  if (peringatan.tingkat !== 3 && window.Zanite && window.Zanite.fokus()) {
    window.Zanite.peringatanDitahan(peringatan.pesan);
    return;
  }

  if ("speechSynthesis" in window && !bisu) {
    if (peringatan.tingkat === 3) {
      sintesisDibatalkan();
      hentikanSuara(); // memotong suara yang sedang bicara (klip atau TTS)
    } else if (sedangBicara()) {
      return; // tingkat rendah tidak memotong dan tidak menumpuk antrean
    }

    const u = new SpeechSynthesisUtterance(lafalUcapan(peringatan.pesan));
    u.lang = "id-ID";
    u.rate = pengaturanSuara.rate;
    u.volume = pengaturanSuara.volume;
    const v = pilihSuaraIndonesia();
    if (v) u.voice = v;
    pantauBicara(u, peringatan.pesan, undefined, peringatan.tingkat);
    bicara(u, peringatan.tingkat === 3);
  }

  pesanTerakhir = peringatan.pesan;
  waktuTerakhir = sekarang;
  if (peringatan.tingkat === 1) waktuKelasRingan[peringatan.kelas] = sekarang;
}

// Pesan aplikasi (bukan peringatan): selalu memotong suara yang sedang bicara
// dan tidak menyentuh catatan jeda ulang peringatan.
function ucapkanSistem(teks) {
  if (!("speechSynthesis" in window) || bisu) return;
  sintesisDibatalkan();
  hentikanSuara();
  const u = new SpeechSynthesisUtterance(lafalUcapan(teks));
  u.lang = "id-ID";
  u.rate = pengaturanSuara.rate;
  u.volume = pengaturanSuara.volume;
  const v = pilihSuaraIndonesia();
  if (v) u.voice = v;
  pantauBicara(u, teks);
  bicara(u, true);
}

// Zanite: beri tahu kapan app sedang bicara. Mic Zanite tidak pernah dimatikan; transkrip yang datang
// selama app bicara (dan sebentar sesudahnya) dibuang oleh zanite.js.
function pantauBicara(u, teks, saatPutus, tingkat) {
  if (window.Zanite) window.Zanite.bicaraPantau(u, teks, saatPutus, tingkat);
}

// Tepat sebelum speechSynthesis.cancel(): ucapan yang dibatalkan belum tentu mengirim end/error, jadi Zanite
// diberi tahu supaya tidak menunggu pengaman 15-20 detik.
function sintesisDibatalkan() {
  if (window.Zanite) window.Zanite.sintesisDibatalkan();
}

// Jawaban/balasan Zanite. TIDAK memotong suara lain: peringatan tingkat 3 yang sedang bicara selesai dulu, ucapan
// masuk antrean di belakangnya. Peringatan tingkat 3 berikutnya tetap memotongnya (synth.cancel di ucapkan).
// label: "balas" | "jawab" (untuk log siklus hidup). Janji selesai (dengan alasannya) bila ucapan habis ("end"),
// gagal ("error"), dibatalkan ("cancel"), dipaksa selesai oleh pelacak ("paksa"), lewat batas pengaman ("pengaman"),
// atau tidak pernah mulai walau sudah diulang sekali ("gagal").
//
// Chrome HP kadang membuang speak() yang datang tepat sesudah cancel() tanpa event apa pun. Karena itu:
//  - speak() diberi jarak JEDA_SESUDAH_CANCEL_MS dari cancel() terakhir;
//  - pengawas: bila tidak ada event "start" dan sintesis tidak sedang bicara selama BATAS_START_MS sesudah speak(),
//    ucapan dibatalkan dan diulang SEKALI; bila tetap tidak mulai, menyerah ("gagal") dan alur ditutup oleh pemanggil.
const JEDA_SESUDAH_CANCEL_MS = 150;
const BATAS_START_MS = 1500;
const PERIODE_PENGAWAS_MS = 250;

function ucapkanZanite(teks, label) {
  return new Promise((selesai) => {
    if (!("speechSynthesis" in window) || bisu || !teks) return selesai("lewat");
    const nama = label || "jawab";
    const Z = window.Zanite;
    const log = (t) => { if (Z && Z.catat) Z.catat(nama + ": " + t); };
    const kini = () => performance.now();
    const t0 = kini();
    const ms = () => Math.round(kini() - t0) + " ms";
    let beres = false, percobaan = 0, token = 0, sudahMulai = false, tSpeak = 0, tSibuk = 0, pengawas = null;
    let uKini = null;                        // ucapan yang sedang dicoba (untuk pendar tepi layar)
    const lepasPendar = () => { if (uKini && Z && Z.pendarSelesai) Z.pendarSelesai(uKini); };
    const akhir = (alasan) => {
      if (beres) return;
      beres = true;
      lepasPendar();
      clearTimeout(pengawas);
      clearTimeout(pengaman);
      log(alasan + " " + ms());
      selesai(alasan);
    };
    const pengaman = setTimeout(() => akhir("pengaman"), 20000 + teks.length * 120);

    function awasi(saya) {
      const periksa = () => {
        if (beres || saya !== token || sudahMulai) return;
        const t = kini();
        if (sedangBicara()) tSibuk = t;                    // ada ucapan lain yang bicara: giliran kita belum tiba
        if (t - Math.max(tSpeak, tSibuk) >= BATAS_START_MS) { tanpaStart(saya); return; }
        pengawas = setTimeout(periksa, PERIODE_PENGAWAS_MS);
      };
      pengawas = setTimeout(periksa, PERIODE_PENGAWAS_MS);
    }

    // saya: percobaan yang dinilai gagal; panggilan dari percobaan lama (atau sesudah selesai) diabaikan.
    function tanpaStart(saya) {
      if (beres || saya !== token) return;
      token += 1;                                          // event dari ucapan lama tidak dihiraukan lagi
      sintesisDibatalkan();
      hentikanSuara();
      if (percobaan >= 2) { log("gagal " + ms()); akhir("gagal"); return; }
      log("ulang (tanpa start) " + ms());
      coba();
    }

    function coba() {
      percobaan += 1;
      const saya = ++token;
      sudahMulai = false;
      const u = new SpeechSynthesisUtterance(lafalUcapan(teks));
      u.lang = "id-ID";
      u.rate = pengaturanSuara.rate;
      u.volume = pengaturanSuara.volume;
      const v = pilihSuaraIndonesia();
      if (v) u.voice = v;
      lepasPendar();                         // ucapan percobaan sebelumnya (bila ada) tidak dihitung lagi
      uKini = u;
      if (Z && Z.pendarPantau) Z.pendarPantau(u);
      u.addEventListener("start", () => { if (saya === token) { sudahMulai = true; log("start " + ms()); } });
      u.addEventListener("end", () => { if (saya === token) akhir("end"); });
      u.addEventListener("error", () => { if (saya === token) akhir("error"); });
      // saatPutus: dipotong cancel / dipaksa selesai oleh pelacak -> janji selesai saat itu juga, bukan setelah pengaman
      // Dipaksa selesai oleh pelacak padahal event "start" tidak pernah datang = ucapan dibuang, BUKAN selesai:
      // diperlakukan sebagai tanpa-start (diulang sekali), bukan membuka jendela perintah dalam diam.
      pantauBicara(u, teks, (alasan) => {
        if (saya !== token) return;
        if (alasan === "paksa" && !sudahMulai) setTimeout(() => tanpaStart(saya), 0);
        else akhir(alasan);
      });
      const mulaiBicara = () => {
        if (beres || saya !== token) return;
        tSpeak = tSibuk = kini();
        log("speak" + (percobaan > 1 ? " (ulang)" : "") + " " + ms());
        bicara(u);
        awasi(saya);
      };
      const sisa = JEDA_SESUDAH_CANCEL_MS - (Z && Z.cancelTerakhir ? kini() - Z.cancelTerakhir() : Infinity);
      if (sisa > 0) setTimeout(mulaiBicara, sisa); else mulaiBicara();
    }

    coba();
  });
}

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    const v = pilihSuaraIndonesia();
    namaSuara = v ? v.name : "bawaan (tanpa id-ID)";
  };
}