// Paritas otak HP: jalur JavaScript (onnxruntime-node CPU + otak-hp-inti.js + logika.js) dibandingkan
// dengan acuan Python (buat_referensi.py) di 54 gambar VAL v2.
//   node tests/otak_hp/cek_paritas.mjs        (keluar 0 = semua aturan lulus, 1 = ada yang gagal)
// Laporan: data/otak-hp/paritas.md.
//
// ATURAN LULUS ditetapkan di rencana SEBELUM dijalankan (docs/superpowers/plans/2026-11-28-otak-hp.md,
// Task 4). JANGAN diubah sesudah melihat hasil.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const IOU_OBJEK = 0.9;      // aturan 1: pasangan objek
const MIN_COCOK = 0.95;     // aturan 1: cocok / objek, dua arah
const MAKS_SELISIH = 0.02;  // aturan 2: rata-rata |conf|
const MIN_IOU_RATA = 0.95;  // aturan 3
const MIN_IOU = 0.9;        // aturan 3
const MIN_SAMA = 0.95;      // aturan 4: 52 dari 54
const N_TERBURUK = 5;

// Run-length (baris demi baris, run pertama nol) -> Uint8Array
export function dariRle(runs, luas) {
  const mask = new Uint8Array(luas);
  let p = 0;
  runs.forEach((n, i) => {
    if (i % 2) mask.fill(1, p, p + n);
    p += n;
  });
  if (p !== luas) throw new Error(`RLE ${p} piksel, seharusnya ${luas}`);
  return mask;
}

function iouKotak(a, b) {
  const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (iw <= 0 || ih <= 0) return 0;
  const irisan = iw * ih;
  return irisan / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - irisan);
}

// Pasangan [objekPy, objekJs]: serakah menurut conf Python, kelas sama, IoU >= 0,90.
export function cocokkanObjek(py, js) {
  const terpakai = new Set();
  const pasangan = [];
  for (const a of [...py].sort((x, y) => y.conf - x.conf)) {
    let terbaik = null, nilai = IOU_OBJEK - 1e-9;
    for (const b of js) {
      if (terpakai.has(b) || b.kelas !== a.kelas) continue;
      const v = iouKotak(a.kotak, b.kotak);
      if (v >= nilai) { terbaik = b; nilai = v; }
    }
    if (terbaik) { terpakai.add(terbaik); pasangan.push([a, terbaik]); }
  }
  return pasangan;
}

// IoU gabungan mask satu kelas; sisi = { masks: [Uint8Array], kelas: [id] }. null = keduanya kosong.
export function iouKelas(py, js, kelas, luas) {
  const pilih = (s) => s.masks.filter((_, i) => s.kelas[i] === kelas);
  const a = pilih(py), b = pilih(js);
  let irisan = 0, gabungan = 0;
  for (let p = 0; p < luas; p++) {
    const x = a.some((m) => m[p]), y = b.some((m) => m[p]);
    if (x && y) irisan++;
    if (x || y) gabungan++;
  }
  return gabungan ? irisan / gabungan : null;
}

export function samaPeringatan(a, b) {
  if (a === null || b === null) return a === b;
  return a.kelas === b.kelas && a.tingkat === b.tingkat && a.posisi === b.posisi;
}

const rata = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const jumlah = (a, f) => a.reduce((s, v) => s + f(v), 0);
const angka = (v, d = 4) => v.toFixed(d);

// gambar: [{ id, nPy, nJs, selisihConf: [..], iou: [{kelas, nilai}], samaStabil }]
export function nilaiAturan(gambar) {
  const cocok = jumlah(gambar, (g) => g.selisihConf.length);
  const nPy = jumlah(gambar, (g) => g.nPy), nJs = jumlah(gambar, (g) => g.nJs);
  const selisih = gambar.flatMap((g) => g.selisihConf);
  const iou = gambar.flatMap((g) => g.iou.map((m) => m.nilai));
  const sama = gambar.filter((g) => g.samaStabil).length;
  const iouRata = iou.length ? rata(iou) : 0, iouMin = iou.length ? Math.min(...iou) : 0;

  return [
    {
      nama: "1. Objek (kelas sama, IoU >= 0,90)",
      lulus: nPy > 0 && nJs > 0 && cocok / nPy >= MIN_COCOK && cocok / nJs >= MIN_COCOK,
      angka: `cocok ${cocok}; /Python ${cocok}/${nPy} = ${angka(cocok / nPy)}; /JS ${cocok}/${nJs} = ${angka(cocok / nJs)} (butuh >= ${MIN_COCOK})`,
    },
    {
      nama: "2. Selisih conf rata-rata",
      lulus: selisih.length > 0 && rata(selisih) <= MAKS_SELISIH,
      angka: `rata-rata ${selisih.length ? angka(rata(selisih), 5) : "-"}, maks ${selisih.length ? angka(Math.max(...selisih)) : "-"} (butuh rata-rata <= ${MAKS_SELISIH})`,
    },
    {
      nama: "3. IoU mask gabungan per gambar dan kelas",
      lulus: iou.length > 0 && iouRata >= MIN_IOU_RATA && iouMin >= MIN_IOU,
      angka: `${iou.length} pasangan; rata-rata ${angka(iouRata)} (butuh >= ${MIN_IOU_RATA}); minimum ${angka(iouMin)} (butuh >= ${MIN_IOU.toFixed(2)})`,
    },
    {
      nama: "4. Peringatan akhir (logika_stabil) + jalur.status",
      lulus: gambar.length > 0 && sama / gambar.length >= MIN_SAMA,
      angka: `sama ${sama}/${gambar.length} = ${angka(sama / gambar.length)} (butuh >= ${MIN_SAMA})`,
    },
  ];
}

const teksPeringatan = (p) => (p ? `${p.kelas}/${p.posisi}/${p.tingkat}` : "-");
const teksObjek = (a) => a.map((o) => `${o.kelas} ${o.conf} [${o.kotak.join(" ")}]`).join("; ") || "-";

function terburuk(gambar) {
  const takCocok = (g) => g.takCocokPy.length + g.takCocokJs.length;
  return [
    [...gambar].filter(takCocok).sort((a, b) => takCocok(b) - takCocok(a)).slice(0, N_TERBURUK).map((g) =>
      `${g.id}: py ${g.nPy}, js ${g.nJs}, cocok ${g.selisihConf.length} | tak cocok py: ${teksObjek(g.takCocokPy)} | tak cocok js: ${teksObjek(g.takCocokJs)}`),
    gambar.filter((g) => g.selisihConf.length).sort((a, b) => rata(b.selisihConf) - rata(a.selisihConf)).slice(0, N_TERBURUK).map((g) =>
      `${g.id}: rata-rata ${angka(rata(g.selisihConf), 5)}, maks ${angka(Math.max(...g.selisihConf))} (${g.selisihConf.length} objek)`),
    gambar.flatMap((g) => g.iou.map((m) => ({ id: g.id, ...m }))).sort((a, b) => a.nilai - b.nilai).slice(0, N_TERBURUK).map((m) =>
      `${m.id}: ${m.kelas} IoU ${angka(m.nilai)} (piksel py ${m.pikselPy}, js ${m.pikselJs})`),
    gambar.filter((g) => !g.samaStabil).slice(0, N_TERBURUK).map((g) =>
      `${g.id}: peringatan py ${teksPeringatan(g.pPy)} vs js ${teksPeringatan(g.pJs)}; jalur py ${g.jalurPy} vs js ${g.jalurJs}`),
  ];
}

const gabunganPiksel = (sisi, kelas) => {
  const pilih = sisi.masks.filter((_, i) => sisi.kelas[i] === kelas);
  let n = 0;
  if (pilih.length) for (let p = 0; p < pilih[0].length; p++) if (pilih.some((m) => m[p])) n++;
  return n;
};

async function main() {
  const require = createRequire(import.meta.url);
  const akar = fileURLToPath(new URL("../../", import.meta.url));
  const ort = require("onnxruntime-node");
  const inti = require("../../src/web/otak-hp-inti.js");
  const { MesinLogika } = require("../../src/web/logika.js");
  const config = require("../../src/web/logika-config.json");

  const dirModel = akar + "src/web/model-hp/";
  const dirRef = akar + "data/otak-hp/referensi/";
  const bacaJson = (p) => JSON.parse(readFileSync(p, "utf-8"));
  const info = bacaJson(dirModel + "info.json");

  const sesi = {};
  for (const [kunci, nama] of [["kotak", "kotak.onnx"], ["seg", "seg.onnx"]]) {
    const isi = readFileSync(dirModel + nama);
    if (createHash("sha256").update(isi).digest("hex") !== info.sha256[nama]) {
      throw new Error(`${nama} tidak sama dengan info.json: jalankan tools/siapkan_model_web.py --force`);
    }
    sesi[kunci] = await ort.InferenceSession.create(isi, { executionProviders: ["cpu"] });
  }

  const mesin = new MesinLogika(config);
  const { ids } = bacaJson(dirRef + "daftar.json");
  const gambar = [];

  for (const id of ids) {
    const ref = bacaJson(dirRef + id + ".json");
    const rgba = readFileSync(dirRef + id + ".rgba");
    const { w, h } = ref;
    const luas = w * h;
    if (rgba.length !== 4 * luas) throw new Error(`${id}.rgba: ${rgba.length} byte, seharusnya ${4 * luas}`);

    const { tensor, g } = inti.letterbox(rgba, w, h, info.imgsz);
    const masukan = new ort.Tensor("float32", tensor, [1, 3, info.imgsz, info.imgsz]);
    const jalankan = async (s) => {
      const keluaran = await s.run({ [s.inputNames[0]]: masukan });
      return s.outputNames.map((n) => keluaran[n]);
    };
    const [kotak] = await jalankan(sesi.kotak);
    const [seg0, proto] = await jalankan(sesi.seg);

    const objek = inti.dekodeKotak(kotak.data, kotak.dims, g, info);
    const seg = inti.dekodeSeg(seg0.data, seg0.dims, proto.data, proto.dims, g, info);
    const hasil = inti.hasilDeteksi(objek, seg, info, 0);

    const sekali = mesin.proses(hasil, "p-" + id, 0);
    let stabil;
    for (let i = 0; i < mesin.jendela_stabil; i++) stabil = mesin.proses(hasil, "s-" + id, 0);

    const pasangan = cocokkanObjek(ref.objek, objek);
    const maskPy = { masks: ref.mask_rle.map((r) => dariRle(r, luas)), kelas: ref.kelas_seg };
    const m = seg.mask_seg;
    const maskJs = { masks: m ? Array.from({ length: m.n }, (_, i) => m.data.subarray(i * luas, (i + 1) * luas)) : [], kelas: seg.kelas_seg };

    const iou = [];
    for (const [k, kelas] of Object.entries(info.nama_kelas_seg)) {
      const nilai = iouKelas(maskPy, maskJs, Number(k), luas);
      if (nilai === null) continue;
      iou.push({ kelas, nilai, pikselPy: gabunganPiksel(maskPy, Number(k)), pikselJs: gabunganPiksel(maskJs, Number(k)) });
    }

    const sama = (a, b) => samaPeringatan(a.peringatan, b.peringatan) && a.jalur.status === b.jalur.status;
    gambar.push({
      id,
      nPy: ref.objek.length,
      nJs: objek.length,
      selisihConf: pasangan.map(([a, b]) => Math.abs(a.conf - b.conf)),
      takCocokPy: ref.objek.filter((o) => !pasangan.some(([a]) => a === o)),
      takCocokJs: objek.filter((o) => !pasangan.some(([, b]) => b === o)),
      iou,
      samaStabil: sama(ref.logika_stabil, stabil),
      samaSekali: sama(ref.logika, sekali),
      pPy: ref.logika_stabil.peringatan,
      pJs: stabil.peringatan,
      jalurPy: ref.logika_stabil.jalur.status,
      jalurJs: stabil.jalur.status,
    });
  }

  const aturan = nilaiAturan(gambar);
  const jelek = terburuk(gambar);
  const semua = aturan.every((a) => a.lulus);

  const ringkas = [];
  aturan.forEach((a, i) => {
    ringkas.push("", `## ${a.nama}: ${a.lulus ? "LULUS" : "GAGAL"}`, "", a.angka, "", "Terburuk:", "");
    ringkas.push(...(jelek[i].length ? jelek[i].map((t) => "- " + t) : ["- (tidak ada selisih)"]));
  });
  const info4 = `Tambahan (tidak dinilai): logika sekali jalan sama di ${gambar.filter((g) => g.samaSekali).length}/${gambar.length} gambar.`;

  const kolomIou = Object.values(info.nama_kelas_seg);
  const tabel = [
    `| gambar | objek py/js/cocok | rata selisih conf | ${kolomIou.map((k) => "IoU " + k).join(" | ")} | peringatan py | peringatan js | jalur py/js | aturan 4 |`,
    `|${" --- |".repeat(7 + kolomIou.length)}`,
    ...gambar.map((g) => {
      const per = kolomIou.map((k) => { const x = g.iou.find((m) => m.kelas === k); return x ? angka(x.nilai) : "-"; });
      return `| ${g.id} | ${g.nPy}/${g.nJs}/${g.selisihConf.length} | ${g.selisihConf.length ? angka(rata(g.selisihConf)) : "-"} | ${per.join(" | ")} | ${teksPeringatan(g.pPy)} | ${teksPeringatan(g.pJs)} | ${g.jalurPy}/${g.jalurJs} | ${g.samaStabil ? "sama" : "BEDA"} |`;
    }),
  ];

  const laporan = [
    "# Paritas otak HP (JavaScript) vs pipeline Python",
    "",
    `Hasil: **${semua ? "LULUS (semua aturan)" : "GAGAL"}**. ${gambar.length} gambar val v2, model hp-416 fp16, CPU di kedua sisi.`,
    "",
    "Perkiraan sumber selisih kecil (ditulis di rencana): interpolasi resize (cv2 vs bilinear JavaScript) dan fp16.",
    "Catatan: di cek ini kedua sisi memakai file fp16 yang sama di CPU; selisih fp16 antar perangkat (WebGPU HP)",
    "tidak diuji di sini. Resize kamera di browser (drawImage) juga tidak diuji: kedua sisi memulai dari RGBA yang sama.",
    ...ringkas,
    "",
    info4,
    "",
    "## Per gambar",
    "",
    ...tabel,
    "",
  ].join("\n");
  writeFileSync(akar + "data/otak-hp/paritas.md", laporan);

  console.log(ringkas.join("\n"));
  console.log("\n" + info4);
  console.log(`\nHASIL: ${semua ? "LULUS" : "GAGAL"} | laporan: data/otak-hp/paritas.md`);
  return semua ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
