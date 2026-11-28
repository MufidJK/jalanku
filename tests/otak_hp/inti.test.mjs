// Uji inti murni otak HP (src/web/otak-hp-inti.js): letterbox, decode kotak + NMS, decode mask seg.
//   node --test tests/otak_hp/inti.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const inti = require("../../src/web/otak-hp-inti.js");

const NAMA_KOTAK = ["pilar", "pohon", "tepian", "orang", "tanaman_pot", "kursi", "kendaraan", "tangga"];
const INFO = {
  nama_kelas_kotak: NAMA_KOTAK,
  nama_kelas_seg: { 0: "jalur_jalan", 1: "jalan_kendaraan", 2: "tangga" },
  conf_prediksi: 0.05,
  conf_kelas: { pilar: 0.25, pohon: 0.25, tepian: 0.2, orang: 0.6, tanaman_pot: 0.25, kursi: 0.25, kendaraan: 0.25, tangga: 0.25 },
  conf_kelas_lain: 0.35,
  iou: 0.7,
  conf_seg: 0.25,
};

// g dari letterbox sungguhan untuk gambar w x h kosong
const geomUntuk = (w, h, sz) => inti.letterbox(new Uint8Array(4 * w * h), w, h, sz).g;

// Keluaran model [1, 4+nc+nm, N], per kanal. anchor: {cx, cy, w, h, kelas, conf, koef?: [..]}
function keluaran(anchor, nc, nm = 0) {
  const N = anchor.length;
  const out = new Float32Array((4 + nc + nm) * N);
  anchor.forEach((a, i) => {
    [a.cx, a.cy, a.w, a.h].forEach((v, k) => { out[k * N + i] = v; });
    out[(4 + a.kelas) * N + i] = a.conf;
    (a.koef || []).forEach((v, k) => { out[(4 + nc + k) * N + i] = v; });
  });
  return [out, [1, 4 + nc + nm, N]];
}

const kotakXyxy = (x1, y1, x2, y2) => ({ cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, w: x2 - x1, h: y2 - y1 });

// proto [1, 32, ph, pw]: kanal 0 = nilai(x, y), kanal lain 0
function buatProto(ph, pw, nilai) {
  const proto = new Float32Array(32 * ph * pw);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) proto[y * pw + x] = nilai(x, y);
  return [proto, [1, 32, ph, pw]];
}

// Setiap piksel mask ke-0 harus 1 di dalam daerah, 0 di luar; piksel di sekitar tepi (+-batas) bebas.
function cekDaerah(mask, xAkhir, yAkhir, batas) {
  for (let y = 0; y < mask.h; y++) {
    for (let x = 0; x < mask.w; x++) {
      if (Math.abs(x + 0.5 - xAkhir) <= batas && xAkhir < mask.w) continue;
      if (Math.abs(y + 0.5 - yAkhir) <= batas && yAkhir < mask.h) continue;
      const harap = x < xAkhir && y < yAkhir ? 1 : 0;
      assert.equal(mask.data[y * mask.w + x], harap, `piksel (${x}, ${y})`);
    }
  }
}

test("letterbox landscape", () => {
  const { tensor, g } = inti.letterbox(new Uint8Array(4 * 8 * 4).fill(255), 8, 4, 8);
  assert.equal(g.top, 2);
  assert.equal(g.left, 0);
  assert.equal(tensor.length, 3 * 8 * 8);
  assert.equal(tensor[0], Math.fround(114 / 255)); // baris pad atas (tensor = float32)
  assert.equal(tensor[2 * 8 + 0], 1); // baris pertama gambar
  assert.equal(tensor[6 * 8 + 0], Math.fround(114 / 255)); // baris pad bawah
});

test("letterbox portrait", () => {
  const { g } = inti.letterbox(new Uint8Array(4 * 4 * 8).fill(255), 4, 8, 8);
  assert.equal(g.left, 2);
  assert.equal(g.top, 0);
  assert.deepEqual([g.nw, g.nh, g.w, g.h, g.sz, g.r], [4, 8, 4, 8, 8, 1]);
});

test("letterbox: urutan kanal RGB dan bilinear titik-tengah-piksel", () => {
  // 4x1 diperkecil ke 2x1 (sz 2): tiap piksel keluaran = rata-rata dua piksel masukan
  const rgba = Uint8Array.from([0, 10, 20, 255, 100, 10, 20, 255, 200, 10, 20, 255, 250, 10, 20, 255]);
  const { tensor, g } = inti.letterbox(rgba, 4, 1, 2);
  assert.equal(g.nw, 2);
  const baris = g.top * 2;
  assert.equal(tensor[baris], Math.fround(50 / 255));
  assert.equal(tensor[baris + 1], Math.fround(225 / 255));
  assert.equal(tensor[4 + baris], Math.fround(10 / 255)); // G
  assert.equal(tensor[8 + baris], Math.fround(20 / 255)); // B
});

test("dekodeKotak NMS keeps higher", () => {
  const [out, dims] = keluaran([
    { ...kotakXyxy(0, 0, 50, 45), kelas: 0, conf: 0.7 },
    { ...kotakXyxy(0, 0, 50, 50), kelas: 0, conf: 0.8 }, // IoU 0,9 dengan yang di atas
  ], 8);
  const hasil = inti.dekodeKotak(out, dims, geomUntuk(64, 64, 64), INFO);
  assert.equal(hasil.length, 1);
  assert.equal(hasil[0].kelas, "pilar");
  assert.equal(hasil[0].conf, 0.8); // dibulatkan 4 desimal
});

test("dekodeKotak NMS per kelas, urut conf turun", () => {
  const [out, dims] = keluaran([
    { ...kotakXyxy(0, 0, 50, 50), kelas: 0, conf: 0.5 },
    { ...kotakXyxy(0, 0, 50, 50), kelas: 1, conf: 0.9 },
  ], 8);
  const hasil = inti.dekodeKotak(out, dims, geomUntuk(64, 64, 64), INFO);
  assert.deepEqual(hasil.map((o) => o.kelas), ["pohon", "pilar"]);
});

test("dekodeKotak class threshold", () => {
  const [out, dims] = keluaran([
    { ...kotakXyxy(0, 0, 20, 20), kelas: 3, conf: 0.59 }, // orang, ambang 0,60
    { ...kotakXyxy(30, 30, 50, 50), kelas: 2, conf: 0.21 }, // tepian, ambang 0,20
  ], 8);
  const hasil = inti.dekodeKotak(out, dims, geomUntuk(64, 64, 64), INFO);
  assert.deepEqual(hasil.map((o) => o.kelas), ["tepian"]);
});

test("dekodeKotak maps back portrait", () => {
  const g = geomUntuk(4, 8, 8); // pad kiri-kanan 2
  const [out, dims] = keluaran([{ cx: 4, cy: 4, w: 2, h: 4, kelas: 0, conf: 0.9 }], 8);
  const [{ kotak }] = inti.dekodeKotak(out, dims, g, INFO);
  assert.deepEqual(kotak, [0.25, 0.25, 0.75, 0.75]);
  assert.ok(Math.abs((kotak[0] + kotak[2]) / 2 - 0.5) < 1e-6);
  assert.ok(Math.abs((kotak[1] + kotak[3]) / 2 - 0.5) < 1e-6);
});

test("dekodeKotak memotong ke tepi gambar", () => {
  const g = geomUntuk(4, 8, 8);
  const [out, dims] = keluaran([{ ...kotakXyxy(0, 0, 8, 8), kelas: 0, conf: 0.9 }], 8); // menutupi pad juga
  assert.deepEqual(inti.dekodeKotak(out, dims, g, INFO)[0].kotak, [0, 0, 1, 1]);
});

test("dekodeSeg empty", () => {
  const [out, dims] = keluaran([{ ...kotakXyxy(0, 0, 32, 32), kelas: 0, conf: 0.1, koef: [1] }], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, () => 10);
  assert.deepEqual(inti.dekodeSeg(out, dims, proto, dimsP, geomUntuk(32, 32, 32), INFO), { mask_seg: null, kelas_seg: [] });
});

test("dekodeSeg: mask tanpa satu piksel pun dibuang (seperti Ultralytics)", () => {
  const [out, dims] = keluaran([{ ...kotakXyxy(0, 0, 32, 32), kelas: 0, conf: 0.9, koef: [-1] }], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, () => 10); // logit = -10 di mana-mana
  assert.deepEqual(inti.dekodeSeg(out, dims, proto, dimsP, geomUntuk(32, 32, 32), INFO), { mask_seg: null, kelas_seg: [] });
});

test("dekodeSeg crops to box", () => {
  const [out, dims] = keluaran([{ ...kotakXyxy(0, 0, 16, 32), kelas: 0, conf: 0.9, koef: [1] }], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, () => 10);
  const { mask_seg, kelas_seg } = inti.dekodeSeg(out, dims, proto, dimsP, geomUntuk(32, 32, 32), INFO);
  assert.deepEqual(kelas_seg, [0]);
  assert.deepEqual([mask_seg.n, mask_seg.h, mask_seg.w, mask_seg.data.length], [1, 32, 32, 32 * 32]);
  assert.ok(mask_seg.data instanceof Uint8Array);
  cekDaerah(mask_seg, 16, 32, 1);
});

test("dekodeSeg maps back portrait: pad dibuang (pad pas di grid proto)", () => {
  const g = geomUntuk(16, 32, 32); // left 8
  const [out, dims] = keluaran([{ ...kotakXyxy(8, 0, 24, 32), kelas: 2, conf: 0.9, koef: [1] }], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, (x, y) => (x < 4 && y < 4 ? 10 : -10)); // kiri atas
  const { mask_seg, kelas_seg } = inti.dekodeSeg(out, dims, proto, dimsP, g, INFO);
  assert.deepEqual(kelas_seg, [2]);
  assert.deepEqual([mask_seg.h, mask_seg.w], [32, 16]);
  cekDaerah(mask_seg, 8, 16, 2);
});

test("dekodeSeg maps back portrait: pad tidak pas di grid proto", () => {
  const g = geomUntuk(18, 32, 32); // left 7
  const [out, dims] = keluaran([{ ...kotakXyxy(7, 0, 25, 32), kelas: 0, conf: 0.9, koef: [1] }], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, (x) => (x < 4 ? 10 : -10)); // x letterbox < 16
  const { mask_seg } = inti.dekodeSeg(out, dims, proto, dimsP, g, INFO);
  assert.deepEqual([mask_seg.h, mask_seg.w], [32, 18]);
  cekDaerah(mask_seg, 9, 32, 2);
});

test("dekodeSeg: dua mask berurutan [n][h][w], conf tertinggi dulu", () => {
  const [out, dims] = keluaran([
    { ...kotakXyxy(0, 0, 32, 16), kelas: 1, conf: 0.5, koef: [1] },
    { ...kotakXyxy(0, 16, 32, 32), kelas: 0, conf: 0.9, koef: [1] },
  ], 3, 32);
  const [proto, dimsP] = buatProto(8, 8, () => 10);
  const { mask_seg, kelas_seg } = inti.dekodeSeg(out, dims, proto, dimsP, geomUntuk(32, 32, 32), INFO);
  assert.deepEqual(kelas_seg, [0, 1]);
  assert.equal(mask_seg.n, 2);
  assert.equal(mask_seg.data[0], 0); // mask 0 = paruh bawah
  assert.equal(mask_seg.data[31 * 32], 1);
  assert.equal(mask_seg.data[32 * 32], 1); // mask 1 = paruh atas
});

test("hasilDeteksi sesuai format masukan logika.js", () => {
  const { MesinLogika } = require("../../src/web/logika.js");
  const config = require("../../src/web/logika-config.json");
  const objek = [{ kelas: "pilar", conf: 0.9, kotak: [0.4, 0.4, 0.6, 0.9] }];
  const seg = { mask_seg: { n: 1, h: 3, w: 5, data: new Uint8Array(15).fill(1) }, kelas_seg: [0] };
  const h = inti.hasilDeteksi(objek, seg, INFO, 12.5);
  assert.deepEqual(h, {
    objek, mask_seg: seg.mask_seg, kelas_seg: [0], nama_kelas_seg: INFO.nama_kelas_seg, waktu_ms: 12.5,
  });
  const keluar = new MesinLogika(config).proses(h, "uji", 0);
  assert.equal(keluar.jalur.status, "terbuka");
  assert.equal(keluar.waktu_ms, 12.5);
});
