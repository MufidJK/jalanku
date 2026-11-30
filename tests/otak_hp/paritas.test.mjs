// Uji logika pembanding di cek_paritas.mjs (tanpa model, tanpa data): salah hitung di sini = lulus palsu.
//   node --test tests/otak_hp/paritas.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import { dariRle, cocokkanObjek, iouKelas, samaPeringatan, nilaiAturan } from "./cek_paritas.mjs";

const o = (kelas, conf, kotak) => ({ kelas, conf, kotak });

test("dariRle: run pertama adalah nol, baris demi baris", () => {
  assert.deepEqual([...dariRle([0, 2, 2, 2], 6)], [1, 1, 0, 0, 1, 1]);
  assert.deepEqual([...dariRle([1, 1], 2)], [0, 1]);
  assert.throws(() => dariRle([3], 4)); // jumlah run tidak pas
});

test("cocokkanObjek: kelas sama dan IoU >= 0,90", () => {
  const py = [o("pilar", 0.8, [0, 0, 1, 1]), o("kursi", 0.7, [0, 0, 1, 1])];
  assert.equal(cocokkanObjek(py, [o("pilar", 0.8, [0, 0, 1, 0.9])]).length, 1); // IoU 0,9 pas
  assert.equal(cocokkanObjek(py, [o("pilar", 0.8, [0, 0, 1, 0.89])]).length, 0);
  assert.equal(cocokkanObjek(py, [o("pohon", 0.8, [0, 0, 1, 1])]).length, 0);
});

test("cocokkanObjek: serakah menurut conf, satu objek JS hanya dipakai sekali", () => {
  const py = [o("pilar", 0.3, [0, 0, 1, 1]), o("pilar", 0.9, [0, 0, 1, 0.99])];
  const pasangan = cocokkanObjek(py, [o("pilar", 0.85, [0, 0, 1, 1])]);
  assert.equal(pasangan.length, 1);
  assert.equal(pasangan[0][0].conf, 0.9);
});

test("iouKelas: gabungan mask per kelas, keduanya kosong dilewati", () => {
  const a = { masks: [Uint8Array.from([1, 0, 0, 0]), Uint8Array.from([0, 1, 0, 0])], kelas: [0, 0] };
  const b = { masks: [Uint8Array.from([1, 1, 1, 0])], kelas: [0] };
  assert.equal(iouKelas(a, b, 0, 4), 2 / 3);
  assert.equal(iouKelas(a, b, 2, 4), null);
  assert.equal(iouKelas(a, { masks: [], kelas: [] }, 0, 4), 0);
});

test("samaPeringatan: hanya null, kelas, tingkat, posisi", () => {
  const p = { pesan: "A", kelas: "pilar", tingkat: 2, posisi: "kiri", jarak: "dekat" };
  assert.equal(samaPeringatan(null, null), true);
  assert.equal(samaPeringatan(null, p), false);
  assert.equal(samaPeringatan(p, { ...p, jarak: "jauh", pesan: "B" }), true);
  for (const beda of [{ kelas: "kursi" }, { tingkat: 3 }, { posisi: "kanan" }]) {
    assert.equal(samaPeringatan(p, { ...p, ...beda }), false);
  }
});

// 54 gambar sempurna: 1 objek, 1 mask, peringatan sama
const sempurna = () => Array.from({ length: 54 }, (_, i) => ({
  id: "g" + i, nPy: 1, nJs: 1, selisihConf: [0], iou: [{ kelas: "jalur_jalan", nilai: 1 }], samaStabil: true,
}));
const lulus = (gambar) => nilaiAturan(gambar).map((a) => a.lulus);

test("nilaiAturan: semua sempurna -> semua lulus", () => {
  assert.deepEqual(lulus(sempurna()), [true, true, true, true]);
});

test("nilaiAturan: aturan 1 butuh >= 0,95 dua arah", () => {
  const g = sempurna();
  for (let i = 0; i < 3; i++) g[i].nJs = 2; // 54/57 = 0,947 dari sisi JS
  for (const x of g.slice(0, 3)) x.selisihConf = [0];
  assert.deepEqual(lulus(g), [false, true, true, true]);
  const h = sempurna();
  for (let i = 0; i < 2; i++) h[i].nPy = 2; // 54/56 = 0,964
  assert.deepEqual(lulus(h), [true, true, true, true]);
});

test("nilaiAturan: aturan 2 rata-rata <= 0,02", () => {
  const g = sempurna();
  for (const x of g) x.selisihConf = [0.021];
  assert.deepEqual(lulus(g), [true, false, true, true]);
});

test("nilaiAturan: aturan 3 butuh rata-rata >= 0,95 DAN minimum >= 0,90", () => {
  const g = sempurna();
  g[0].iou = [{ kelas: "tangga", nilai: 0.89 }];
  assert.deepEqual(lulus(g), [true, true, false, true]);
  const h = sempurna();
  for (const x of h) x.iou = [{ kelas: "jalur_jalan", nilai: 0.94 }];
  assert.deepEqual(lulus(h), [true, true, false, true]);
});

test("nilaiAturan: aturan 4 butuh >= 52 dari 54", () => {
  const g = sempurna();
  g[0].samaStabil = g[1].samaStabil = false;
  assert.deepEqual(lulus(g), [true, true, true, true]);
  g[2].samaStabil = false;
  assert.deepEqual(lulus(g), [true, true, true, false]);
});
