// Tes aturan keputusan Zanite yang murni (src/web/zanite-aturan.js), jam palsu, tanpa browser:
//   node tests/zanite/tes_aturan.js
const ZC = require("../../src/web/zanite-cocok.js");
const ZA = require("../../src/web/zanite-aturan.js");

let total = 0, gagal = 0;
const cek = (nama, ok, info) => { total++; if (!ok) { gagal++; console.log("GAGAL:", nama, info === undefined ? "" : JSON.stringify(info)); } };
const D = ZC.parseDaftar(ZC.DAFTAR_AWAL), SS = ZC.parseDaftar(ZC.SENDIRI_SAJA_AWAL);
const kl = (t) => ZC.klasifikasi(t, D, true, SS);

// ---- "jadi": hanya bila langsung diikuti perintah penuh jelas(kan|in) ... sekitar
for (const [t, h] of [
  ["jadi jelaskan sekitar", "zanite jelaskan sekitar"],
  ["Jadi, jelasin sekitar gue dong", "zanite jelasin sekitar gue dong"],
  ["halo jadi jelaskan sekitar", "halo zanite jelaskan sekitar"],
  ["eh hei jadi jelasin sekitar", "eh hei zanite jelasin sekitar"],
  ["jadi jelaskan apa yang ada di sekitar saya", "zanite jelaskan apa yang ada di sekitar saya"],
]) cek("jadi diubah: " + t, ZA.ubahJadi(t) === h, ZA.ubahJadi(t));
for (const t of ["jadi", "jadi jelaskan", "jadi jelasin dong", "jadi sekitar", "jadi dong jelaskan sekitar", "jadi apa itu",
  "kamu jadi jelaskan sekitar", "eh hei halo jadi jelaskan sekitar", "jelaskan sekitar jadi", "ya sudah jadi jelaskan sekitar",
  "jelaskan sekitar", "saya jadi bingung di sekitar sini", "jadi jelaskan lagi nanti"])
  cek("jadi TIDAK diubah: " + t, ZA.ubahJadi(t) === t, ZA.ubahJadi(t));
{ const k = kl(ZA.ubahJadi("jadi jelaskan sekitar")); cek("jadi -> wake perintah", k && k.tipe === "perintah" && k.cmd === "jelaskan sekitar", k); }
cek("jadi tanpa perintah penuh bukan wake", kl(ZA.ubahJadi("jadi jelaskan")) === null && kl("jadi jelaskan sekitar") === null);

// ---- kata sopan antara varian dan perintah
for (const [t, c] of [
  ["zanite tolong jelaskan sekitar", "jelaskan sekitar"], ["Zanite, coba jelasin sekitar", "jelasin sekitar"],
  ["janit dong jelaskan", "jelaskan"], ["zanite lagi jelaskan sekitar", "jelaskan sekitar"],
  ["zanite tolong coba jelasin sekitar gue", "jelasin sekitar gue"], ["zanite ya jelasin", "jelasin"],     // "ya" bawaan spike tetap
  ["halo zanite tolong sekitar", "sekitar"],
]) { const k = kl(t); cek("sopan: " + t, k && k.tipe === "perintah" && k.cmd === c, k); }
for (const t of ["zanite tolong", "zanite coba", "zanite lagi", "zanite lagi di mana", "zanite tolong ambilkan air", "zanite coba tebak"])
  { const k = kl(t); cek("sopan tanpa perintah ditolak: " + t, k && k.tipe === "ditolak", k); }
cek("kata sopan didaftarkan", ZA.KATA_SOPAN.every((w) => ZC.FILLER.has(w)));

// ---- jenis perintah
for (const t of ["jelaskan sekitar", "jelasin sekitar gue dong", "sekitar", "jelas", "jelasin", "Apa yang ada di sekitar saya?", "tolong jelaskan"])
  cek("jelaskan: " + t, ZA.jenisPerintah(t) === "jelaskan");
for (const t of ["itu apa di depan?", "ada tangga nggak", "apakah jalannya aman", "warna bajunya apa", "baca tulisan itu", ""])
  cek("tanya: " + t, ZA.jenisPerintah(t) === "tanya");

// ---- ambilPerintah: kata bangun dibuang
for (const [t, h] of [
  ["zanite jelaskan sekitar", "jelaskan sekitar"], ["Zanite itu apa di depan", "itu apa di depan"], ["eh zanite apa itu", "apa itu"],
  ["jelaskan sekitar zanite", "jelaskan sekitar"], ["itu apa di depan?", "itu apa di depan?"], ["Zanite, jelasin dong", "jelasin dong"],
  ["itu janet temanku", "itu janet temanku"],
]) cek("ambilPerintah: " + t, ZA.ambilPerintah(t) === h, ZA.ambilPerintah(t));
for (const t of ["", "   ", "Zanite", "janet", "jani", "Danis", "eh zanite", "za nit"]) cek("ambilPerintah null: " + t, ZA.ambilPerintah(t) === null, ZA.ambilPerintah(t));

// ---- pelacak "app bicara": transkrip dibuang selama bicara + 500 ms.
// Sumber kebenaran = ucapan yang TERCATAT; speechSynthesis.speaking sendiri tidak cukup (bisa macet true).
{ // alur normal: ucapan tercatat + sintesis aktif, selesai lewat onend
  let t = 0; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  cek("diam di awal", !p.sedangBicara(false, false));
  t = 100; const a = p.mulai(15000);
  cek("bicara mulai", p.sedangBicara(true, false));
  t = 5000; cek("masih bicara (sintesis aktif)", p.sedangBicara(true, false));
  t = 5200; p.selesai(a);
  cek("tepat selesai: masih dibuang (ekor)", p.sedangBicara(false, false));
  t = 5699; cek("499 ms sesudah selesai: masih dibuang", p.sedangBicara(false, false));
  t = 5700; cek("500 ms sesudah selesai: diterima", !p.sedangBicara(false, false));
  p.selesai(a); p.selesai(999); t = 9000; cek("selesai ganda / id asing aman", !p.sedangBicara(false, false));
  cek("tanpa selesai-paksa pada alur normal", p.statistik().paksa === 0 && p.statistik().dibatalkan === 0);
}
{ // speechSynthesis.speaking macet true TANPA catatan = bukan "app bicara"
  let t = 50000; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  cek("speaking macet true tanpa catatan: tidak bicara", !p.sedangBicara(true, false));
  t = 80000; cek("tetap tidak bicara 30 dtk kemudian", !p.sedangBicara(true, false));
  cek("pending macet true tanpa catatan: tidak bicara", !p.sedangBicara(false, true));
  // sesudah ucapan tercatat selesai, speaking yang masih macet true tidak memperpanjang apa pun
  const a = p.mulai(15000); t = 80300; p.selesai(a);
  t = 80800; cek("catatan selesai + speaking macet: diterima sesudah ekor 500 ms", !p.sedangBicara(true, false));
}
{ // ucapan baru (belum ada speaking) dihitung 1500 ms; sesudahnya hanya bila sintesis speaking/pending
  let t = 0; const jam = () => t; const cat = [];
  const p = ZA.buatPelacakBicara(jam, 500, { catat: (x) => cat.push(x) });
  p.mulai(15000);
  t = 1; cek("baru mulai: dihitung bicara walau speaking belum true", p.sedangBicara(false, false));
  t = 1499; cek("1499 ms: masih dihitung", p.sedangBicara(false, false));
  t = 1500; cek("1500 ms tanpa speaking/pending: ekor 500 ms masih berlaku", p.sedangBicara(false, false));
  t = 1500; cek("... dan ucapan diakhiri paksa (tidak pernah mulai)", p.statistik().paksa === 1 && p.jumlah() === 0 && cat.length === 1, [p.statistik(), cat]);
  t = 1998; cek("ekor 500 ms dari sampel bicara terakhir (1499): 1998 masih", p.sedangBicara(false, false));
  t = 1999; cek("1999: diterima", !p.sedangBicara(false, false));
}
{ // pending (antre) saja cukup menjaga ucapan tetap dihitung
  let t = 0; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  p.mulai(15000);
  t = 3000; cek("pending=true, speaking=false: tetap bicara", p.sedangBicara(false, true));
  t = 9000; cek("pending terus true: tetap bicara", p.sedangBicara(false, true) && p.statistik().paksa === 0);
}
{ // onend tidak pernah datang: diakhiri paksa ~1 dtk sesudah speaking & pending sama-sama false
  let t = 0; const jam = () => t; const cat = [];
  const p = ZA.buatPelacakBicara(jam, 500, { catat: (x) => cat.push(x) });
  p.mulai(15000);
  for (t = 0; t <= 3000; t += 250) p.sedangBicara(true, false);        // sintesis bicara sampai t=3000
  t = 3000; cek("sintesis berhenti di 3000 tanpa onend", p.jumlah() === 1);
  for (t = 3250; t < 4000; t += 250) p.sedangBicara(false, false);
  cek("750 ms sesudah sintesis diam: belum dipaksa", p.jumlah() === 1 && p.statistik().paksa === 0);
  t = 3999; p.sedangBicara(false, false); cek("999 ms: belum dipaksa", p.statistik().paksa === 0);
  t = 4000; const r = p.sedangBicara(false, false);
  cek("1000 ms: selesai-paksa tercatat", p.statistik().paksa === 1 && p.jumlah() === 0 && cat.length === 1 && /selesai-paksa/.test(cat[0]), [p.statistik(), cat]);
  cek("sesudah dipaksa: ekor dihitung dari akhir sintesis (3000), jadi sudah lewat", r === false);
  // tidak menunggu pengaman 15 dtk
  t = 4100; cek("tidak menunggu pengaman 15-20 dtk", !p.sedangBicara(false, false));
}
{ // sintesis hidup lagi (utterance antre berikutnya) sebelum 1000 ms: tidak dipaksa
  let t = 0; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  p.mulai(15000);
  for (t = 0; t <= 2000; t += 250) p.sedangBicara(true, false);
  t = 2500; p.sedangBicara(false, false);
  t = 2900; p.sedangBicara(true, false);
  t = 3800; p.sedangBicara(false, false);
  cek("jeda sintesis < 1000 ms tidak dipaksa", p.jumlah() === 1 && p.statistik().paksa === 0);
}
{ // synth.cancel(): semua catatan lama diakhiri; ucapan baru punya catatan sendiri
  let t = 1000; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  const a = p.mulai(15000), b = p.mulai(15000);
  cek("dua catatan sebelum cancel", p.jumlah() === 2 && p.sedangBicara(true, false));
  const n = p.selesaiSemua();
  const baru = p.mulai(15000);               // ucapan tingkat 3 yang di-speak() sesudah cancel
  cek("selesaiSemua mengakhiri semua yang lama, melaporkan jumlahnya", n === 2 && p.jumlah() === 1 && p.statistik().dibatalkan === 2, [n, p.jumlah()]);
  p.selesai(a); p.selesai(b);                // onerror/onend lama (kalau datang) tidak berpengaruh pada yang baru
  cek("event lama yang telat tidak menghapus catatan baru", p.jumlah() === 1);
  t = 1500; cek("ucapan baru dihitung bicara", p.sedangBicara(true, false));
  t = 2300; p.selesai(baru);
  t = 2799; cek("ekor 500 ms dari ucapan baru", p.sedangBicara(false, false));
  t = 2800; cek("selesai", !p.sedangBicara(false, false));
  // cancel tanpa ucapan baru: ekor 500 ms dari saat cancel, tidak menunggu pengaman
  let u = 100; const q = ZA.buatPelacakBicara(() => u, 500);
  q.mulai(15000); u = 4000; q.selesaiSemua();
  u = 4499; cek("cancel saja: ekor 500 ms", q.sedangBicara(true, false));
  u = 4500; cek("cancel saja: sesudah ekor diterima (speaking macet pun tidak dihitung)", !q.sedangBicara(true, false));
  cek("selesaiSemua tanpa catatan: 0, tidak mengubah ekor", ZA.buatPelacakBicara(jam, 500).selesaiSemua() === 0);
}
{ // batas pengaman: mati bila lewat batas, sekalipun sintesis dilaporkan masih true
  let t = 10000; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  p.mulai(15000);
  t = 24999; cek("pengaman: belum habis", p.sedangBicara(true, false));
  t = 25000; cek("pengaman habis, ekor 500 ms masih berlaku", p.sedangBicara(true, false));
  t = 25500; cek("pengaman: sesudah ekor diterima lagi (speaking macet diabaikan)", !p.sedangBicara(true, false));
}
{ // bip (tanpaSintesis): dihitung sampai selesai atau pengaman, tidak dipaksa selesai
  let t = 0; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  const b = p.mulai(900, { tanpaSintesis: true });
  t = 600; cek("bip: dihitung walau sintesis diam", p.sedangBicara(false, false) && p.statistik().paksa === 0);
  t = 700; p.selesai(b);
  t = 1199; cek("ekor 500 ms sesudah bip", p.sedangBicara(false, false));
  t = 1200; cek("bip selesai", !p.sedangBicara(false, false));
}
{ // dua ucapan bertumpuk: selesai satu belum cukup
  let t = 7000; const jam = () => t;
  const p = ZA.buatPelacakBicara(jam, 500);
  const b = p.mulai(15000), c = p.mulai(15000);
  t = 7500; p.selesai(b); t = 8300; cek("satu selesai, satu masih jalan", p.sedangBicara(true, false));
  t = 8400; p.selesai(c); t = 8899; cek("ekor dihitung dari yang TERAKHIR selesai", p.sedangBicara(false, false));
  t = 8900; cek("ekor habis", !p.sedangBicara(false, false));
}

{ // saatPutus: pemilik janji ucapan diberi tahu bila ucapan berakhir TANPA onend (cancel, paksa, pengaman)
  let t = 0; const jam = () => t; const kabar = [];
  const p = ZA.buatPelacakBicara(jam, 500);
  const mk = (nama, opsi) => p.mulai(15000, Object.assign({ saatPutus: (alasan) => kabar.push(nama + ":" + alasan) }, opsi || {}));
  const a = mk("a"); t = 100; p.selesai(a);
  cek("selesai normal (onend) tidak memanggil saatPutus", kabar.length === 0, kabar);
  mk("b"); mk("c");
  t = 200; p.selesaiSemua();
  cek("cancel: semua pemilik diberi tahu saat itu juga", kabar.join() === "b:cancel,c:cancel", kabar);
  kabar.length = 0; t = 1000;
  mk("d"); for (t = 1000; t <= 1500; t += 250) p.sedangBicara(true, false);
  for (t = 1750; t <= 2500; t += 250) p.sedangBicara(false, false);
  cek("selesai-paksa: pemilik diberi tahu", kabar.join() === "d:paksa", kabar);
  kabar.length = 0; t = 10000; mk("e"); t = 25000; p.sedangBicara(true, false);
  cek("pengaman: pemilik diberi tahu", kabar.join() === "e:pengaman", kabar);
  // pemanggil yang melempar galat tidak merusak pelacak
  t = 30000; p.mulai(15000, { saatPutus: () => { throw new Error("x"); } }); p.selesaiSemua();
  cek("galat di saatPutus tidak merusak pelacak", p.jumlah() === 0);
}

// ---- jendela perintah (jam palsu)
{
  const w = ZA.buatJendela({ t: 0 });
  cek("jendela: jatuh tempo 6000", w.jatuhTempo() === 6000);
  cek("jendela: 5999 belum", w.periksa(5999) === null);
  const a = w.periksa(6000); cek("jendela: 6000 tutup diam-diam", a && a.aksi === "tutup" && a.alasan === "habis", a);
  cek("jendela: sesudah selesai tidak ada aksi", w.periksa(7000) === null && w.jatuhTempo() === null);
}
{ // pertanyaan bebas: kirim setelah 1200 ms diam, diperbarui oleh kata baru
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "itu apa", false);
  cek("tanya: jatuh tempo 2200", w.jatuhTempo() === 2200, w.jatuhTempo());
  w.terima(1800, "a", "itu apa di depan", false);
  cek("tanya: kata baru menggeser ke 3000", w.jatuhTempo() === 3000 && w.periksa(2999) === null);
  const a = w.periksa(3000);
  cek("tanya: dikirim apa adanya", a && a.aksi === "kirim" && a.teks === "itu apa di depan" && a.jenis === "tanya", a);
  w.terima(3100, "a", "lagi", true); cek("sesudah kirim, masukan diabaikan", w.periksa(9999) === null);
}
{ // transkrip yang sama diulang tanpa perubahan tidak menggeser hitung mundur
  const w = ZA.buatJendela({ t: 0 }); w.terima(1000, "a", "itu apa", false); w.terima(1500, "a", "itu apa", false);
  cek("tanya: ulangan sama tidak menggeser", w.jatuhTempo() === 2200, w.jatuhTempo());
}
{ // perintah jelaskan lebih cepat (700 ms)
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "jelasin sekitar", false);
  cek("jelaskan: 1699 belum", w.periksa(1699) === null);
  const a = w.periksa(1700); cek("jelaskan: 1700 kirim", a && a.aksi === "kirim" && a.jenis === "jelaskan" && a.teks === "jelasin sekitar", a);
}
{ // final: kirim 200 ms sesudahnya
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "itu apa di depan?", true);
  cek("final: 1199 belum", w.periksa(1199) === null);
  const a = w.periksa(1200); cek("final: 1200 kirim", a && a.aksi === "kirim" && a.teks === "itu apa di depan?", a);
}
{ // beberapa hasil Chrome digabung berurutan
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "jelasin", true); w.terima(1500, "b", "sekitar", false);
  cek("gabung dua hasil", w.teks() === "jelasin sekitar", w.teks());
  cek("gabung: belum final karena yang kedua belum", w.jatuhTempo() === 2200, w.jatuhTempo());
}
{ // hanya kata bangun (mis. final "Zanite" yang terlambat) bukan perintah
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "k0", "Zanite", true);
  cek("hanya kata bangun: jendela tetap menunggu", w.jatuhTempo() === 6000 && w.periksa(5999) === null);
  w.terima(2000, "k1", "jelaskan sekitar", false);
  w.terima(2300, "k0", "Zanite", true);                        // final terlambat untuk ucapan lama
  cek("kata bangun terlambat tidak mengotori perintah", w.teks() === "jelaskan sekitar", w.teks());
  const w2 = ZA.buatJendela({ t: 0 }); w2.terima(2400, "k2", "zanite jelaskan sekitar", false);   // wake + perintah di dalam jendela
  cek("kata bangun di depan perintah dibuang", w2.teks() === "jelaskan sekitar", w2.teks());
}
{ // batas atas lamanya bicara
  const w = ZA.buatJendela({ t: 0 }); let t = 1000, i = 0;
  for (; t < 11500; t += 500) w.terima(t, "a", "kata " + (i++), false);
  const a = w.periksa(11000); cek("bicara terlalu lama: dikirim di 10 dtk", a && a.aksi === "kirim", a);
}
{ const w = ZA.buatJendela({ t: 0, inline: true }); cek("jendela: penanda inline", w.inline === true && ZA.buatJendela({ t: 0 }).inline === false); }
{ // jendela yang dipakai untuk satu napas: diisi dari transkrip yang sudah ada
  const w = ZA.buatJendela({ t: 5000, inline: true });
  w.terima(4800, "1:0", "Zanite jelasin sekitar", false);
  cek("satu napas: perintah diambil dari ucapan wake", w.teks() === "jelasin sekitar" && w.jatuhTempo() === 5500, [w.teks(), w.jatuhTempo()]);
}

// ---- laporan log uji (murni)
{
  const baris = []; for (let i = 0; i < 400; i++) baris.push("12:00:00.000 +" + i + "ms baris " + i);
  const L = ZA.susunLaporan({ header: { versi: "v-uji", userAgent: "UA", TAIL_MS: 500, kosong: "" }, hitung: { "wake per tipe": { perintah: 2, sendiri: 1 }, kosong: {}, angka: 7 }, baris });
  cek("laporan: judul + header", /^== LOG ZANITE ==\nversi: v-uji\nuserAgent: UA\nTAIL_MS: 500\nkosong: -\n/.test(L), L.slice(0, 120));
  cek("laporan: hitungan (objek diurutkan, kosong = -)", /wake per tipe: perintah=2, sendiri=1\nkosong: -\nangka: 7/.test(L), L);
  const b = L.split("== ")[3].split("\n").slice(1);
  cek("laporan: hanya 300 baris terakhir", b.length === 300 && b[0].endsWith("baris 100") && b[299].endsWith("baris 399"), [b.length, b[0], b[b.length - 1]]);
  cek("laporan: tanpa masukan tidak error", typeof ZA.susunLaporan({}) === "string" && /0 BARIS TERAKHIR/.test(ZA.susunLaporan({})));
}

// ---- penyaring gema (sisaSetelahGema): gema dibuang kata demi kata dari awal transkrip
{
  const PERINGATAN = ["Hati-hati, jalur tidak terlihat", "Jalur terhalang", "Area kendaraan, hati-hati", "Kendaraan di depan, dekat"];
  const BALAS = "Iya, ada yang bisa saya bantu?";
  const JAWAB = "Di depan ada beberapa mobil yang terparkir di sebelah kiri, jaraknya sedang. Ada pilar di kanan, dekat, dan kerucut lalu lintas di tengah, jauh.";
  const app = PERINGATAN.concat([BALAS, JAWAB]);
  const sisa = (t, a = app, s) => ZA.sisaSetelahGema(t, a, s);
  const sama = (nama, t, harap, a, s) => cek(nama, sisa(t, a, s) === harap, sisa(t, a, s));
  const wake = (t) => { const k = kl(t); return !!k && k.tipe === "sendiri"; };

  // string persis dari log uji HP ke-4
  sama("log 1: sisa 'Janet'", "hati-hati jalur tidak terlihat Janet", "Janet");
  cek("log 1: menyala", wake(sisa("hati-hati jalur tidak terlihat Janet")));
  sama("log 2: sisa 'Janet Janet'", "jalur terhalang hati-hati jalur tidak terlihat jalur terhalang Janet Janet", "Janet Janet");
  cek("log 2: 'Janet Janet' = satu panggilan sendirian", wake("Janet Janet"));
  sama("log 3 (gema + derau): hanya 'oh' yang tersisa", "kendaraan di depan hati-hati kendaraan di depan oh", "oh");
  cek("log 3: tidak membangunkan", !wake("oh"));

  // gema murni
  for (const t of ["hati-hati jalur tidak terlihat", "Hati-hati, jalur tidak terlihat!", "jalur tidak terlihat", "jalur",
    "kendaraan di depan hati-hati kendaraan di depan", "jalur terhalang jalur terhalang", "iya ada yang bisa saya bantu"])
    sama("gema murni dibuang: " + t, t, "");
  sama("jawaban panjang Zanite sebagai gema: dibuang", "di depan ada beberapa mobil yang terparkir di sebelah kiri jaraknya sedang ada pilar di kanan dekat dan kerucut lalu lintas di tengah jauh", "");
  sama("jawaban panjang, mic mulai di tengah dan kata terpotong", "mobil yang terparkir di sebelah kiri jaraknya sedang ada pil", "");
  sama("kata terpotong >= 3 huruf: 'kendara'", "area kendara", "");
  sama("kata terpotong: 'terha'", "jalur terha", "");
  sama("potongan 2 huruf tidak dihitung", "jalur tidak te", "te");

  // suara pengguna
  sama("teman saya Janet: tidak disentuh", "teman saya Janet", "teman saya Janet");
  cek("teman saya Janet: tetap ditolak", kl(sisa("teman saya Janet")).tipe === "ditolak");
  sama("perintah menempel sesudah gema", "hati-hati jalur tidak terlihat jelaskan sekitar", "jelaskan sekitar");
  sama("zanite-app-10: ekor gema sesudah kata bangun ikut dibuang", "jalur terhalang Janet jalur terhalang", "Janet");
  sama("huruf dan tanda baca sisa dipertahankan", "Jalur terhalang. Itu apa di depan?", "Itu apa di depan?");
  sama("tanpa ucapan app: transkrip utuh", "hati-hati jalur tidak terlihat", "hati-hati jalur tidak terlihat", []);
  sama("tanda baca saja: bukan gema", "...", "...");
  sama("satu kata di tengah kalimat tidak ikut dimakan sesudah potongan pertama", "jalur terhalang saya", "saya");
  // keterbatasan yang diketahui (aturan literal): kata awal pengguna yang sama dengan ucapan app ikut dibuang
  sama("keterbatasan: 'di depan ada apa' sesudah peringatan 'di depan' + balasan", "di depan ada apa", "ada apa", ["Kendaraan di depan, dekat", BALAS]);

  // kata bangun sendirian vs kalimat app yang memuatnya
  const P = "Maaf, tidak terdengar. Panggil Zanite lagi.", J = "Zanite butuh internet atau server sedang bermasalah.";
  sama("gema pesan 'tidak terdengar' utuh: dibuang", "maaf tidak terdengar panggil zanite lagi", "", [P], [P]);
  sama("sesudah pesan selesai: 'Zanite' dari pengguna diteruskan", "Zanite", "Zanite", [P], []);
  sama("sesudah PESAN_JARINGAN selesai: 'Zanite' diteruskan", "Zanite", "Zanite", [J], []);
  sama("gema pesan lalu pengguna memanggil", "maaf tidak terdengar panggil zanite lagi Zanite", "Zanite", [P], []);
  sama("selama pesan masih berbunyi: 'zanite' sendirian = gema", "zanite", "", [J], [J]);

  // app melafalkan "Zanit" (suara.js), bahan gema tetap "Zanite"
  sama("lafal 'Zanit': 'panggil zanit lagi' saat pesan berbunyi = gema", "panggil zanit lagi", "", [P], [P]);
  sama("lafal 'Zanit': 'zanit' sendirian saat pesan berbunyi = gema", "zanit", "", [P], [P]);
  sama("sesudah pesan selesai: 'zanit' dari pengguna diteruskan", "zanit", "zanit", [P], []);
  cek("'zanit' yang diteruskan itu kata bangun", kl("zanit") && kl("zanit").tipe === "sendiri", kl("zanit"));

  // kalimat app yang memuat "Zanite" masih berbunyi (termasuk ekor): SEMUA bentuk kata bangun = gema
  const BERZANITE = [P, J, "Izin mikrofon ditolak, Zanite mati.",                       // zanite.js
    "Zanite belum aktif di server.", "Tunggu sebentar, Zanite baru saja menjawab.",    // zanite.py
    "Batas Zanite hari ini sudah habis.", "Permintaan ini tidak diterima oleh Zanite.",
    "Gambar terlalu besar untuk dikirim ke Zanite.", "Maaf, Zanite tidak bisa membaca permintaan tadi. Coba ucapkan sekali lagi."];
  const EJAAN_BANGUN = D.concat(SS);
  const menyala = (h) => { const k = h && kl(h); return !!k && k.tipe !== "ditolak"; };
  cek("daftar ejaan kata bangun terbaca", EJAAN_BANGUN.length === 22 && EJAAN_BANGUN.every(menyala), EJAAN_BANGUN);
  for (const kalimat of BERZANITE) {
    const kata = ZC.norm(kalimat).split(" "), z = kata.indexOf("zanite"), bocor = [];
    for (const v of EJAAN_BANGUN) {
      // kata bangun sendirian, kalimat yang tumbuh sampai di situ, dan kalimat utuh
      for (const h of [v, kata.slice(0, z).concat(v).join(" "), kata.slice(0, z).concat(v, kata.slice(z + 1)).join(" ")]) {
        const sisaH = ZA.sisaSetelahGema(h, [kalimat], [kalimat]);
        if (z < 0 || menyala(sisaH)) bocor.push(h + " -> " + sisaH);
      }
    }
    cek("tidak ada ejaan yang menyala saat berbunyi: " + kalimat, bocor.length === 0, [bocor.length, bocor.slice(0, 3)]);
  }
  sama("'panggil janet lagi' saat pesan berbunyi = gema", "panggil janet lagi", "", [P], [P]);
  for (const h of ["janet janet", "hai janet", "oke zanet", "za net", "za nit", "zanid", "pak janet lagi", "janet sekitar"]) {
    const sisaH = ZA.sisaSetelahGema(h, [P], [P]);
    cek("bentuk lain saat berbunyi tidak menyala: " + h, !menyala(sisaH), sisaH);
  }
  sama("kata lain pengguna saat pesan berbunyi tetap diteruskan", "di depan ada apa", "di depan ada apa", [P], [P]);
  sama("hanya kata bangunnya yang dibuang", "janet di depan ada apa", "di depan ada apa", [P], [P]);
  for (const h of ["janet", "zanit"]) {
    sama("sesudah pesan dan ekornya: '" + h + "' dari pengguna diteruskan", h, h, [P], []);
    cek("... dan itu kata bangun: " + h, menyala(ZA.sisaSetelahGema(h, [P], [])));
  }
  // kalimat app TANPA "Zanite" berbunyi: seperti sebelumnya, walau pesan ber-"Zanite" yang sudah selesai masih diingat
  const HH = "Hati-hati, jalur tidak terlihat";
  const berubah = EJAAN_BANGUN.concat("za net", "hai janet").filter((v) => ZA.sisaSetelahGema(v, [HH, P], [HH]) !== v);
  cek("saat peringatan tanpa 'Zanite' berbunyi: semua ejaan diteruskan apa adanya", berubah.length === 0, berubah);

  // hasil yang datang SESUDAH ekor: kata di posisi "Zanite" dalam rentetan kata app = gema (aturan posisi)
  sama("sesudah ekor: 'maaf tidak terdengar panggil janet lagi' = gema", "maaf tidak terdengar panggil janet lagi", "", [P], []);
  for (const kalimat of BERZANITE) {
    const kata = ZC.norm(kalimat).split(" "), z = kata.indexOf("zanite"), bocor = [];
    for (const v of EJAAN_BANGUN.concat("za net")) {
      const bentukH = [kata.slice(0, z).concat(v, kata.slice(z + 1)).join(" ")];   // kalimat utuh
      if (z > 0) bentukH.push(kata.slice(0, z).concat(v).join(" "));               // berakhir di celah (satu sisi)
      if (z < kata.length - 1) bentukH.push([v].concat(kata.slice(z + 1)).join(" "));   // mulai di celah (satu sisi)
      for (const h of bentukH) {
        const sisaH = ZA.sisaSetelahGema(h, [kalimat], []);
        if (sisaH !== "") bocor.push(h + " -> " + sisaH);
      }
    }
    cek("sesudah ekor, semua ejaan di celah = gema: " + kalimat, bocor.length === 0, [bocor.length, bocor.slice(0, 3)]);
  }
  sama("panggilan di ujung hasil yang sama tetap lolos", "maaf tidak terdengar panggil janet lagi zanit", "zanit", [P], []);
  cek("... dan menyala", menyala(ZA.sisaSetelahGema("maaf tidak terdengar panggil janet lagi zanit", [P], [])));
  {
    const hilang = EJAAN_BANGUN.filter((v) => ZA.sisaSetelahGema("maaf tidak terdengar panggil zanit lagi " + v, [P], []) !== v);
    cek("panggilan di ujung: semua ejaan lolos", hilang.length === 0, hilang);
    const sendiriH = EJAAN_BANGUN.concat("za net").filter((v) => ZA.sisaSetelahGema(v, BERZANITE, []) !== v);
    cek("sesudah ekor, kata bangun sendirian: semua ejaan lolos", sendiriH.length === 0, sendiriH);
  }
  sama("diapit satu sisi saja di TENGAH hasil: bukan celah", "panggil janet sekarang", "janet sekarang", [P], []);
  sama("di luar celah: seperti sebelumnya", "teman saya janet di sini", "teman saya janet di sini", [P], []);
  sama("peringatan tanpa 'Zanite': ejaan di tengah kalimatnya seperti sebelumnya", "hati hati jalur janet terlihat", "janet", [HH, P], []);
  {
    const berubahH = EJAAN_BANGUN.filter((v) => ZA.sisaSetelahGema("hati hati " + v, [HH, P], []) !== v);
    cek("peringatan tanpa 'Zanite' lalu kata bangun: semua ejaan lolos", berubahH.length === 0, berubahH);
  }

  // pengecualian: kata bangun yang LANGSUNG diikuti jelaskan/jelasin (kata sopan di antaranya boleh) bukan gema
  const perintah = (h) => { const k = h && kl(h); return k && k.tipe === "perintah" ? k.cmd : null; };
  for (const [h, cmd] of [["janet jelaskan sekitar", "jelaskan sekitar"], ["zanit jelasin sekitar", "jelasin sekitar"]]) {
    sama("saat pesan berbunyi: '" + h + "' utuh", h, h, [P], [P]);
    cek("... wake dengan perintah: " + h, perintah(ZA.sisaSetelahGema(h, [P], [P])) === cmd, ZA.sisaSetelahGema(h, [P], [P]));
  }
  sama("hasil telat: 'janet lagi jelaskan sekitar' utuh", "janet lagi jelaskan sekitar", "janet lagi jelaskan sekitar", [P], []);
  cek("... perintahnya tidak hilang", perintah(ZA.sisaSetelahGema("janet lagi jelaskan sekitar", [P], [])) === "jelaskan sekitar");
  sama("gema pesan lalu panggilan + perintah saat berbunyi", "maaf tidak terdengar panggil janet lagi janet jelaskan sekitar", "janet jelaskan sekitar", [P], [P]);
  sama("gema pesan lalu panggilan + perintah sesudah ekor", "maaf tidak terdengar panggil janet lagi zanit jelasin sekitar", "zanit jelasin sekitar", [P], []);
  for (const kalimat of BERZANITE) {
    const hilang = [];
    for (const v of EJAAN_BANGUN.concat("za net")) {
      for (const h of [v + " jelaskan sekitar", v + " jelasin sekitar", v + " lagi jelaskan sekitar", v + " dong jelasin"]) {
        for (const sedang of [[kalimat], []]) {
          const sisaH = ZA.sisaSetelahGema(h, [kalimat], sedang);
          if (!perintah(sisaH)) hilang.push((sedang.length ? "berbunyi " : "sesudah ") + h + " -> " + sisaH);
        }
      }
    }
    cek("semua ejaan + perintah tetap wake: " + kalimat, hilang.length === 0, [hilang.length, hilang.slice(0, 3)]);
  }
  sama("peringatan tanpa 'Zanite' berbunyi: perintah seperti sebelumnya", "hati hati janet jelaskan sekitar", "janet jelaskan sekitar", [HH, P], [HH]);
  // kalimat app yang SENDIRI memuat pasangan itu di posisi tersebut: tetap gema
  const T = "Katakan Zanite jelaskan sekitar untuk mulai.";
  sama("kalimat app memuat pasangannya, saat berbunyi: gema", "katakan janet jelaskan sekitar", "", [T], [T]);
  sama("... sesudah ekor, ejaan perintah lain: gema", "katakan zanet jelasin sekitar", "", [T], []);
  sama("... mulai dari kata bangunnya: gema", "janet jelaskan sekitar untuk mulai", "", [T], [T]);
  // "sekitar" sesudahnya juga kata kalimat app itu, jadi tetap dibuang aturan ekor; perintahnya tetap "jelaskan"
  sama("... panggilan pengguna di posisi lain tetap wake", "katakan janet jelaskan sekitar untuk mulai janet jelaskan sekitar", "janet jelaskan", [T], []);

  // hasil FINAL: "kata bangun + jelaskan" sesudah sisa gema yang salah dengar tetap perintah satu napas
  {
    const KIRI = "Kendaraan di kiri, dekat";
    const LOG = "tidak terdengar panggil zanis lagi kendaraan dikirim dekat hati-hati jalur tidak terlihat janit jelasin sekitar";
    const dari = (t, a) => ZA.dariPanggilan(t, a);
    for (const sedang of [[HH], [KIRI, HH], []]) {
      const s = ZA.sisaSetelahGema(LOG, [P, KIRI, HH], sedang);
      cek("log HP: sisa sesudah gema (berbunyi " + sedang.length + ")", s === "dikirim dekat janit jelasin sekitar", s);
      cek("log HP: wake + perintah 'jelasin sekitar' (berbunyi " + sedang.length + ")",
        perintah(dari(s, [P, KIRI, HH])) === "jelasin sekitar", dari(s, [P, KIRI, HH]));
    }
    cek("sisa gema saja: tidak berubah, tidak menyala", dari("dikirim dekat", [KIRI]) === "dikirim dekat" && !menyala("dikirim dekat"));
    for (const h of ["janit di depan ada apa", "dikirim dekat janit di depan ada apa", "dikirim dekat janit sekitar", "dikirim dekat jadi jelasin sekitar"]) {
      cek("tanpa pasangan kata bangun + jelaskan: seperti sebelumnya: " + h, dari(h, [KIRI]) === h && !menyala(dari(h, [KIRI])), dari(h, [KIRI]));
    }
    cek("kata sopan di antaranya boleh; huruf asli dipertahankan",
      dari("dikirim dekat, Janit tolong jelaskan sekitar", [KIRI]) === "Janit tolong jelaskan sekitar", dari("dikirim dekat, Janit tolong jelaskan sekitar", [KIRI]));
    cek("pasangan di awal: tidak berubah", dari("Janit jelasin sekitar.", [KIRI]) === "Janit jelasin sekitar.");
    const T2 = "Katakan Zanite jelaskan sekitar untuk mulai.";
    cek("pasangan milik kalimat app di posisi itu: tidak dipakai", dari("katakan janet jelaskan sekitar", [T2]) === "katakan janet jelaskan sekitar");
    cek("pasangan yang sama sesudah kata lain: panggilan pengguna", dari("dekat janet jelaskan sekitar", [T2]) === "janet jelaskan sekitar", dari("dekat janet jelaskan sekitar", [T2]));
    for (const kalimat of BERZANITE) {
      const kata = ZC.norm(kalimat).split(" "), z = kata.indexOf("zanite"), bocor = [];
      for (const v of EJAAN_BANGUN.concat("za net")) {
        const utuh = kata.slice(0, z).concat(v, kata.slice(z + 1)).join(" ");
        for (const h of [utuh, "dikirim dekat " + utuh]) {
          for (const sedang of [[kalimat], []]) {
            const hasil = dari(ZA.sisaSetelahGema(h, [kalimat], sedang), [kalimat]);
            if (menyala(hasil)) bocor.push(h + " -> " + hasil);
          }
        }
      }
      cek("hasil final kalimat ber-Zanite tidak membangunkan: " + kalimat, bocor.length === 0, [bocor.length, bocor.slice(0, 3)]);
    }
  }

  cek("potonganDari: gema balasan", ZA.potonganDari("iya ada yang bisa saya bantu", BALAS, 3) && ZA.potonganDari("yang bisa saya", BALAS, 3));
  cek("potonganDari: pertanyaan pengguna bukan gema", !ZA.potonganDari("ada tangga di depan", BALAS, 3) && !ZA.potonganDari("iya ada", BALAS, 3));
}

// ---- gema yang salah dengar (log HP 5, zanite-app-6)
{
  const HH = "Hati-hati, jalur tidak terlihat";
  const JAWAB = "Di depan Anda, dekat, ada lemari kayu berwarna cokelat dengan tulisan sahabat dan stiker bunga. Di sisi kiri lemari, dekat, terlihat laci plastik berwarna biru dan kuning.";
  const sama = (nama, t, harap, app, s) => { const h = ZA.sisaSetelahGema(t, app, s); cek(nama, h === harap, h); };

  sama("log 5: 'tidak' terdengar 'pindah': gema penuh", "hati-hati jalur pindah terlihat", "", [HH]);
  sama("log 5: disusul peringatan berikutnya: tetap gema penuh", "hati-hati jalur pindah terlihat hati-hati jalur tidak terlihat", "", [HH]);
  sama("log 5: 'cokelat' ditulis 'coklat': seluruh jawaban + peringatan gema",
    "di depan Anda dekat ada lemari kayu berwarna coklat dengan tulisan sahabat dan stiker bunga di sisi kiri lemari dekat terlihat laci plastik berwarna biru dan kuning hati-hati jalur tidak terlihat",
    "", [JAWAB, HH]);
  sama("interim 'coklat' yang belum utuh", "ada lemari kayu berwarna cokl", "", [JAWAB]);
  sama("'Janet' sesudah peringatan tetap tersisa", "hati-hati jalur tidak terlihat Janet", "Janet", [HH]);
  sama("'Janet' sesudah gema yang salah dengar tetap tersisa", "hati-hati jalur pindah terlihat Janet", "Janet", [HH]);
  sama("teman saya Janet saat app bicara: tidak disentuh", "teman saya Janet", "teman saya Janet", [HH, JAWAB], [JAWAB]);

  // jarak edit: 4-6 huruf boleh 1, 7+ boleh 2, <= 3 huruf harus persis
  sama("4-6 huruf, 1 beda", "jalam terlihat", "", ["jalan terlihat"]);
  sama("4-6 huruf, 2 beda: bukan gema", "dekat", "dekat", ["depan"]);
  sama("7+ huruf, 2 beda", "terhalamg sekalih", "", ["terhalang sekali"]);
  sama("7+ huruf, 3 beda: bukan gema", "terpakir", "terpakir", ["terhalang"]);
  sama("3 huruf, 1 beda: bukan gema", "ada", "ada", ["apa"]);
  sama("huruf berulang dirapatkan", "maaf saat", "", ["maf sat"]);
  sama("pasangan ejaan", "silahkan antri", "", ["silakan antre"]);
  sama("kata gabung vs dua kata", "hatihati jalur", "", [HH]);
  sama("dua kata vs kata gabung", "tempat sampah di kiri", "", ["Tempatsampah di kiri"]);

  // satu kata tak cocok: hanya bila diapit kata yang cocok, dan hanya satu per potongan
  sama("kata tak cocok di ujung: tersisa", "hati-hati jalur pindah", "pindah", [HH]);
  sama("dua kata tak cocok berurutan: tersisa", "hati-hati jalur pindah sekali terlihat", "pindah sekali terlihat", [HH]);
  sama("kata tak cocok kedua dalam satu potongan tidak dilewati", "satu merah tiga hijau lima", "hijau lima", ["satu dua tiga empat lima"]);

  // kata bangun tidak pernah dianggap gema kecuali teks app memuatnya
  sama("varian tidak dilewati sebagai kata tak cocok (ekor gemanya dibuang)", "hati-hati jalur Janet terlihat", "Janet", [HH]);
  sama("varian tidak cocok secara fuzzy ('sanit' vs 'sakit')", "sanit", "sanit", ["Ada orang sakit"]);
  sama("varian sendiri-saja tidak cocok secara fuzzy ('jani' vs 'janji')", "ini jani", "jani", ["Ini janji saya"]);
  sama("varian yang memang ada di teks app: tetap gema", "poster janet", "", ["Ada poster Janet"], ["Ada poster Janet"]);
  const APP = [HH, JAWAB, "Kendaraan di depan, dekat", "Iya, ada yang bisa saya bantu?"];
  for (const v of D.concat(SS)) sama("varian tersisa sesudah gema: " + v, "hati-hati jalur tidak terlihat " + v, v, APP, []);
}

// ---- ucapan app yang menempel SESUDAH kata bangun / di tengah (log HP, zanite-app-9, 28 Nov 01:34 WIB)
{
  const HH = "Hati-hati, jalur tidak terlihat";
  const BALAS = "Iya, ada yang bisa saya bantu?";
  const TAK_DENGAR = "Maaf, suara tidak terdengar. Panggil Zanite lagi.";
  const TOLAK = "Maaf, itu tidak bisa saya lakukan. Silakan tanya tentang sekitar Anda.";
  const app = [HH, "Jalur terhalang", "Area kendaraan, hati-hati", BALAS, TAK_DENGAR, TOLAK];
  const sama = (nama, t, harap, a = app, s = []) => { const h = ZA.sisaSetelahGema(t, a, s); cek(nama, h === harap, h); };
  const tipe = (t) => { const k = kl(ZA.sisaSetelahGema(t, app, [])); return k && k.tipe; };

  // aturan 1: sesudah kata bangun, ekor yang seluruhnya ucapan app dibuang
  for (const [t, harap] of [
    ["Janet hati-hati jalur tidak terlihat", "Janet"], ["hati-hati Janet hati-hati jalur tidak terlihat", "Janet"],
    ["Janet hati-hati", "Janet"], ["Janet hati-hati jalur", "Janet"], ["Janet hati-hati jalur tid", "Janet"], ["Janet hati-hati jalur pindah terlihat", "Janet"],
    ["Zanet hati", "Zanet"], ["Zanet Iya ada", "Zanet"], ["Zanet Iya ada yang bisa saya bantu", "Zanet"],
    ["tidak terdengar panggil zanita lagi Zanet hati", "Zanet"], ["Janet Janet hati-hati jalur", "Janet Janet"], ["halo Janet hati-hati", "halo Janet"]]) {
    sama("ekor gema sesudah kata bangun: " + t, t, harap);
    cek("menyala: " + t, tipe(t) === "sendiri", tipe(t));
  }
  // aturan 2: potongan >= 3 kata berurutan dari satu ucapan app dibuang di mana pun
  sama("log: balasan di dalam perintah", "Zanet Iya ada yang bisa saya bantu di depan ada apa", "Zanet di depan ada apa");
  sama("log: baris penuh", "tidak terdengar panggil zanita lagi Zanet Iya ada yang bisa saya bantu di depan ada apa", "Zanet di depan ada apa");
  sama("balasan di depan perintah", "iya ada yang bisa saya bantu di depan ada apa", "di depan ada apa");
  cek("perintahnya 'di depan ada apa'", ZA.ambilPerintah(ZA.sisaSetelahGema("Zanet Iya ada yang bisa saya bantu di depan ada apa", app, [])) === "di depan ada apa");
  sama("2 kata 'di depan' sedang diucapkan app: perintah tidak dipotong", "Zanet di depan ada apa", "Zanet di depan ada apa", app.concat("Tangga di depan"));
  sama("potongan >= 3 kata di tengah", "lihat apa hati-hati jalur tidak terlihat di kiri saya", "lihat apa di kiri saya");
  sama("potongan >= 3 kata di ujung, tanpa kata bangun", "tolong lihat hati-hati jalur tidak terlihat", "tolong lihat");
  sama("potongan 2 kata di tengah tetap", "lihat apa jalur terhalang ya", "lihat apa jalur terhalang ya");
  sama("potongan tidak disambung lintas ucapan", "lihat di depan ada apa", "lihat di depan ada apa", ["Tangga di depan", BALAS]);
  sama("tanda baca sisa dipertahankan", "Zanet. Iya, ada yang bisa saya bantu? Di depan ada apa?", "Zanet Di depan ada apa?");

  // tetap ditolak / tidak disentuh
  for (const t of ["teman saya Janet", "Janet itu teman saya"]) {
    sama("tidak disentuh: " + t, t, t);
    cek("tetap ditolak: " + t, tipe(t) === "ditolak", tipe(t));
  }
  cek("teman saya Janet + gema di belakangnya: tetap ditolak", tipe("teman saya Janet hati-hati jalur tidak terlihat") === "ditolak");
  cek("Janet itu teman saya + gema: tetap ditolak", tipe("Janet itu teman saya hati-hati jalur tidak terlihat") === "ditolak");
  sama("ekor yang tidak seluruhnya gema tetap", "Janet hati-hati teman", "Janet hati-hati teman");

  // aturan 3: kata bangun tidak dibuang kecuali ucapan app memuatnya
  sama("kata bangun di tengah potongan gema tetap", "jalur tidak Janet terlihat", "Janet", [HH]);
  sama("kata bangun kedua dari pengguna tetap (pesan sudah selesai)", "Zanite Zanite", "Zanite Zanite", [TAK_DENGAR]);
  sama("app memuat kata bangunnya: potongan >= 3 kata dibuang", "eh coba panggil zanite lagi", "eh coba", [TAK_DENGAR]);
  sama("'Janet' di posisi \"Zanite\" (aturan posisi): ikut potongan gema", "oke panggil Janet lagi dong", "oke dong", [TAK_DENGAR]);
}

// ---- varian diulang = satu panggilan
for (const t of ["Janet Janet", "janet janit", "zanite zanite zanite", "halo Janet Janet"]) cek("ulangan sendirian: " + t, kl(t).tipe === "sendiri", kl(t));
{ const k = kl("Janet Janet jelaskan sekitar"); cek("ulangan + perintah", k.tipe === "perintah" && k.cmd === "jelaskan sekitar", k); }
cek("ulangan tidak meloloskan kalimat lain", kl("teman saya Janet Janet").tipe === "ditolak" && kl("Janet Janet temanku").tipe === "ditolak");
cek("ambilPerintah: ulangan dibuang", ZA.ambilPerintah("Janet Janet") === null && ZA.ambilPerintah("Janet Janet di depan ada apa") === "di depan ada apa" && ZA.ambilPerintah("Janet di depan ada apa") === "di depan ada apa");

// ---- jendela: hasil yang ditarik kembali / gema balasan bukan perintah
{
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "ba", false); w.terima(1200, "a", "", false);
  cek("ditarik kembali: tidak mengirim perintah kosong", w.periksa(2500) === null && w.jatuhTempo() === 6000);
  const g = ZA.buatJendela({ t: 0, gema: (c) => ZA.potonganDari(c, "Iya, ada yang bisa saya bantu?", 3) });
  g.terima(1000, "a", "Janet iya ada yang bisa saya bantu", false);
  cek("gema balasan sesudah kata bangun: bukan perintah", g.teks() === "" && g.jatuhTempo() === 6000, g.teks());
}

// ---- jendela: sisa yang hanya kata seru diabaikan
{
  for (const t of ["oh", "eh", "hmm", "ya", "nah", "oke", "ok", "hah", "ha", "Oh, ya.", "hah ha oke", "Janet oh", "..."]) {
    const w = ZA.buatJendela({ t: 0 });
    w.terima(1000, "a", t, true);
    cek("kata seru diabaikan: " + t, w.teks() === "" && w.periksa(2000) === null && w.jatuhTempo() === 6000, [w.teks(), w.jatuhTempo()]);
  }
  for (const t of ["ya jelaskan sekitar", "oh itu apa", "apa", "iya", "oke lanjut"]) {
    const w = ZA.buatJendela({ t: 0 });
    w.terima(1000, "a", t, true);
    cek("bukan hanya kata seru: " + t, w.teks() === t, w.teks());
  }
  const w = ZA.buatJendela({ t: 0 });
  w.terima(1000, "a", "ya", false); w.terima(1400, "a", "ya jelaskan sekitar", false);
  cek("hasil yang tumbuh dari kata seru menjadi perintah: dikirim utuh", w.teks() === "ya jelaskan sekitar" && w.jatuhTempo() === 2100, [w.teks(), w.jatuhTempo()]);
  const x = ZA.buatJendela({ t: 0 });
  x.terima(1000, "a", "oh", true); x.terima(1500, "b", "jelaskan sekitar", true);
  cek("kata seru di hasil lain tidak ikut ke perintah", x.teks() === "jelaskan sekitar", x.teks());
}

// ---- pelacak: teks ucapan (bahan gema) dan tingkat 3
{
  let t = 0; const p = ZA.buatPelacakBicara(() => t, 500);
  cek("kosong: tidak ada teks, bukan tingkat 3", p.teksBicara().length === 0 && p.adaTingkat3() === false);
  const a = p.mulai(15000, { teks: "Pilar di kiri, dekat", tingkat: 2 });
  const b = p.mulai(15000, { teks: "Tangga di depan", tingkat: 3 });
  cek("dua ucapan tercatat: teksnya ada, tingkat 3 terdeteksi", p.teksBicara().length === 2 && p.adaTingkat3() === true, p.teksBicara());
  t = 800; p.selesai(b);
  cek("t3 selesai: bukan t3 lagi, teksnya masih dihitung", p.adaTingkat3() === false && p.teksBicara().includes("Tangga di depan"), p.teksBicara());
  cek("dalam ekor 500 ms: masih 'sedang'", p.teksSedang().includes("Tangga di depan"));
  t = 1300; cek("sesudah ekor: tidak 'sedang' lagi", !p.teksSedang().includes("Tangga di depan") && p.teksSedang().includes("Pilar di kiri, dekat"), p.teksSedang());
  t = 60799; cek("59999 ms sesudah selesai: teks masih ada", p.teksBicara().includes("Tangga di depan"));
  t = 14000; p.selesaiSemua();
  t = 60800; cek("60 dtk sesudah selesai: teks dilepas", !p.teksBicara().includes("Tangga di depan") && p.teksBicara().includes("Pilar di kiri, dekat"), p.teksBicara());
  cek("cancel: teks yang dibatalkan masih dihitung", p.teksSedang().length === 0 && p.teksBicara().includes("Pilar di kiri, dekat"));
  t = 74000; cek("lewat 60 dtk: bersih", p.teksBicara().length === 0, p.teksBicara());
  const bip = p.mulai(900, { tanpaSintesis: true });
  cek("bip tanpa teks tidak masuk bahan gema", p.teksBicara().length === 0);
  p.selesai(bip); t = 75000; cek("bip selesai: tetap tanpa teks", p.teksBicara().length === 0);
  const x = p.mulai(15000, { teks: "Jalur terhalang" }); p.selesai(x); const y = p.mulai(15000, { teks: "Jalur terhalang" }); p.selesai(y);
  cek("peringatan berulang tidak menumpuk duplikat", p.teksBicara().length === 1, p.teksBicara());
}

// ---- satu napas: "jelasin" yang salah dengar (log HP, 1 Des) -- hanya bila langsung diikuti "sekitar"
{
  const sd = ZA.ubahSalahDengar;
  const perintah = (h) => { const k = h && kl(h); return k && k.tipe === "perintah" ? k.cmd : null; };
  const HH = "Hati-hati, jalur tidak terlihat";
  const LOG = "hati-hati jalur tidak terlihat janit Yasin sekitar";
  for (const salah of ["yasin", "Yasin", "gelasin", "kelasin", "jelas in", "jelasan"]) {
    const h = sd("janit " + salah + " sekitar");
    cek("salah dengar diterima: " + salah, h === "janit jelaskan sekitar" && perintah(h) === "jelaskan sekitar", h);
    for (const t of ["janit " + salah, "Zanit " + salah, "janit " + salah + " dong sekitar", "janit " + salah + " di sekitar",
      salah + " sekitar", "pak " + salah + " sekitar", "janit di " + salah + " sekitar"])
      cek("salah dengar TIDAK diubah: " + t, sd(t) === t, sd(t));
  }
  cek("log HP 1 Des: hanya bentuk salah dengarnya yang diganti", sd(LOG) === "hati-hati jalur tidak terlihat janit jelaskan sekitar", sd(LOG));
  const sisa = ZA.sisaSetelahGema(sd(LOG), [HH], [HH]);
  cek("log HP 1 Des: sesudah gema = wake + 'jelaskan sekitar'", perintah(sisa) === "jelaskan sekitar", sisa);
  cek("kata sopan di antaranya tetap boleh", perintah(sd("Zanite tolong coba gelasin sekitar saya")) === "jelaskan sekitar saya", sd("Zanite tolong coba gelasin sekitar saya"));
  cek("ejaan pasangan ('za net')", perintah(sd("za net kelasin sekitar")) === "jelaskan sekitar", sd("za net kelasin sekitar"));
}

// ---- pelacak: teks ucapan sejak waktu tertentu (fokus Zanite)
{
  let t = 0; const p = ZA.buatPelacakBicara(() => t, 500);
  const lama = p.mulai(15000, { teks: "Kendaraan di depan, dekat" }); t = 800; p.selesai(lama);
  p.mulai(15000, { teks: "Hati-hati, jalur tidak terlihat" });
  t = 900; const sejak = t; p.selesaiSemua();          // dimulai sebelum fokus, baru berakhir sesudahnya: tetap lama
  t = 1100; const b = p.mulai(15000, { teks: "Iya" });
  cek("sejak: hanya ucapan yang DIMULAI sejak itu (sedang berbunyi)", p.teksBicara(sejak).join("|") === "Iya", p.teksBicara(sejak));
  t = 1900; p.selesai(b);
  cek("sejak: hanya ucapan yang DIMULAI sejak itu (sudah selesai)", p.teksBicara(sejak).join("|") === "Iya", p.teksBicara(sejak));
  cek("tanpa 'sejak': semua riwayat seperti sebelumnya", p.teksBicara().length === 3, p.teksBicara());
}

console.log("aturan zanite: " + (total - gagal) + "/" + total + " lulus");
console.log(gagal ? "GAGAL " + gagal : "semua lulus");
process.exit(gagal ? 1 : 0);
