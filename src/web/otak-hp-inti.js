/*
 * JalanKu - inti otak HP: letterbox, decode kotak + NMS, decode mask segmentasi.
 *
 * Meniru jalur Python (MesinDeteksi + Ultralytics predict, retina_masks=True) supaya hasilnya dekat
 * (dibuktikan tests/otak_hp/cek_paritas.mjs). Semua fungsi murni dan sinkron: tanpa DOM, tanpa ORT.
 * Browser: globalThis.OtakHpInti. Node: module.exports.
 *
 * info = isi model-hp/info.json (dibuat tools/siapkan_model_web.py).
 * g    = geometri letterbox { r, left, top, nw, nh, w, h, sz }.
 */
(function (akar) {
  "use strict";

  const PAD = 114;
  const MAKS_DETEKSI = 300; // max_det bawaan Ultralytics

  // round(x, 4) Python: setengah-genap pada nilai biner persis (cara bulatPy di logika.js).
  function bulat4(x) {
    const a = Math.abs(x);
    const m = a * 32; // 2^(4+1)
    let hasil;
    if (Number.isInteger(m) && m % 2 === 1) {
      const bawah = (m * 625 - 1) / 2; // a * 10^4 = bawah + 0,5
      hasil = (bawah % 2 === 0 ? bawah : bawah + 1) / 10000;
    } else {
      hasil = Number(a.toFixed(4));
    }
    return x < 0 ? -hasil : hasil;
  }

  const jepit = (v, min, maks) => Math.min(Math.max(v, min), maks);

  // Titik contoh bilinear (titik tengah piksel) untuk mengubah panjang `asal` menjadi `tujuan`.
  function titikContoh(asal, tujuan) {
    const i0 = new Int32Array(tujuan), i1 = new Int32Array(tujuan), f = new Float64Array(tujuan);
    const skala = asal / tujuan;
    for (let i = 0; i < tujuan; i++) {
      const s = jepit((i + 0.5) * skala - 0.5, 0, asal - 1);
      i0[i] = Math.floor(s);
      i1[i] = Math.min(i0[i] + 1, asal - 1);
      f[i] = s - i0[i];
    }
    return { i0, i1, f };
  }

  // RGBA w x h -> tensor NCHW RGB 0..1 ukuran sz x sz: rasio tetap, sisa diisi abu-abu 114.
  function letterbox(rgba, w, h, sz) {
    const r = Math.min(sz / h, sz / w);
    const nw = Math.round(w * r), nh = Math.round(h * r);
    // "+ 0" supaya -0 menjadi 0
    const left = Math.round((sz - nw) / 2 - 0.1) + 0, top = Math.round((sz - nh) / 2 - 0.1) + 0;
    const g = { r, left, top, nw, nh, w, h, sz };

    const luas = sz * sz;
    const tensor = new Float32Array(3 * luas).fill(PAD / 255);
    const x = titikContoh(w, nw), y = titikContoh(h, nh);

    for (let j = 0; j < nh; j++) {
      const atas = y.i0[j] * w * 4, bawah = y.i1[j] * w * 4, fy = y.f[j];
      let p = (top + j) * sz + left;
      for (let i = 0; i < nw; i++, p++) {
        const a = x.i0[i] * 4, b = x.i1[i] * 4, fx = x.f[i];
        for (let k = 0; k < 3; k++) {
          const va = rgba[atas + a + k] + (rgba[atas + b + k] - rgba[atas + a + k]) * fx;
          const vb = rgba[bawah + a + k] + (rgba[bawah + b + k] - rgba[bawah + a + k]) * fx;
          // dibulatkan ke 0..255 seperti cv2.resize pada uint8
          tensor[k * luas + p] = Math.round(va + (vb - va) * fy) / 255;
        }
      }
    }
    return { tensor, g };
  }

  function iou(a, b) {
    const iw = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
    const ih = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
    if (iw <= 0 || ih <= 0) return 0;
    const irisan = iw * ih;
    return irisan / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - irisan);
  }

  // Keluaran [1, 4+nc(+nm), N] -> kandidat kelas terbaik per anchor, lalu NMS serakah per kelas.
  // Kotak masih dalam piksel letterbox; hasil urut conf turun.
  function nms(out, N, nc, ambang, ambangIou) {
    const kandidat = [];
    for (let i = 0; i < N; i++) {
      let kelas = 0, conf = out[4 * N + i];
      for (let k = 1; k < nc; k++) {
        const s = out[(4 + k) * N + i];
        if (s > conf) { conf = s; kelas = k; }
      }
      if (!(conf >= ambang)) continue;
      const cx = out[i], cy = out[N + i], w = out[2 * N + i], h = out[3 * N + i];
      kandidat.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, conf, kelas, i });
    }
    kandidat.sort((a, b) => b.conf - a.conf);

    const simpan = [];
    for (const a of kandidat) {
      if (simpan.length >= MAKS_DETEKSI) break;
      if (!simpan.some((b) => b.kelas === a.kelas && iou(a, b) > ambangIou)) simpan.push(a);
    }
    return simpan;
  }

  // Piksel letterbox -> piksel gambar asli (w x h), dipotong ke tepi. Skala per sumbu seperti
  // scale_boxes Ultralytics.
  function keGambar(d, g) {
    const sx = g.nw / g.w, sy = g.nh / g.h;
    return [
      jepit((d.x1 - g.left) / sx, 0, g.w),
      jepit((d.y1 - g.top) / sy, 0, g.h),
      jepit((d.x2 - g.left) / sx, 0, g.w),
      jepit((d.y2 - g.top) / sy, 0, g.h),
    ];
  }

  // -> [{ kelas, conf, kotak: [x1, y1, x2, y2] 0..1 }], sama bentuknya dengan MesinDeteksi.prediksi.
  function dekodeKotak(out, dims, g, info) {
    const N = dims[2], nc = dims[1] - 4;
    const hasil = [];
    for (const d of nms(out, N, nc, info.conf_prediksi, info.iou)) {
      const kelas = info.nama_kelas_kotak[d.kelas];
      const batas = info.conf_kelas[kelas] ?? info.conf_kelas_lain;
      if (!(d.conf >= batas - 1e-9)) continue;
      const [x1, y1, x2, y2] = keGambar(d, g);
      hasil.push({ kelas, conf: bulat4(d.conf), kotak: [bulat4(x1 / g.w), bulat4(y1 / g.h), bulat4(x2 / g.w), bulat4(y2 / g.h)] });
    }
    return hasil;
  }

  // Bilinear: potongan [x0, x0+lebar) x [y0, y0+tinggi) dari `sumber` (lebar baris `langkah`)
  // diubah menjadi lw x th; hanya piksel di [dariX, sampaiX) x [dariY, sampaiY) yang diisi.
  function ubahUkuran(sumber, langkah, x0, y0, lebar, tinggi, lw, th, dariX, sampaiX, dariY, sampaiY, isi) {
    const x = titikContoh(lebar, lw), y = titikContoh(tinggi, th);
    for (let j = dariY; j < sampaiY; j++) {
      const atas = (y0 + y.i0[j]) * langkah + x0, bawah = (y0 + y.i1[j]) * langkah + x0, fy = y.f[j];
      for (let i = dariX; i < sampaiX; i++) {
        const fx = x.f[i];
        const va = sumber[atas + x.i0[i]] + (sumber[atas + x.i1[i]] - sumber[atas + x.i0[i]]) * fx;
        const vb = sumber[bawah + x.i0[i]] + (sumber[bawah + x.i1[i]] - sumber[bawah + x.i0[i]]) * fx;
        isi(j, i, va + (vb - va) * fy);
      }
    }
  }

  const fpb = (a, b) => (b ? fpb(b, a % b) : a);

  // Mask seperti process_mask_native Ultralytics (yang dipakai Python): logit = koefisien . proto,
  // dibesarkan bilinear, pad letterbox dibuang, diubah ke ukuran gambar asli, > 0 (= sigmoid > 0,5),
  // lalu dipotong ke kotaknya. Mask yang kosong dibuang.
  function dekodeSeg(out0, dims0, proto, dimsP, g, info) {
    const N = dims0[2];
    const [, nm, ph, pw] = dimsP;
    const nc = dims0[1] - 4 - nm;
    const deteksi = nms(out0, N, nc, info.conf_seg, info.iou);

    // Geometri proto: pembesaran antara (1, 2, atau 4) agar pad jatuh di piksel utuh.
    const faktor = Math.round(g.sz / ph);
    const pad = (faktor * ph - g.nh) | (faktor * pw - g.nw);
    const f = faktor / fpb(faktor, pad | (pad >> 1));
    const mh = ph * f, mw = pw * f;
    const gain = Math.min(mh / g.h, mw / g.w);
    const isiW = Math.max(Math.round(g.w * gain), 1), isiH = Math.max(Math.round(g.h * gain), 1);
    const atas = Math.round((mh - isiH) / 2 - 0.1) + 0, kiri = Math.round((mw - isiW) / 2 - 0.1) + 0;

    const luasProto = ph * pw, luas = g.h * g.w;
    const logit = new Float32Array(luasProto);
    const besar = f > 1 ? new Float32Array(mh * mw) : logit;
    const masks = [], kelasSeg = [];

    for (const d of deteksi) {
      logit.fill(0);
      for (let k = 0; k < nm; k++) {
        const koef = out0[(4 + nc + k) * N + d.i];
        for (let p = 0, q = k * luasProto; p < luasProto; p++, q++) logit[p] += koef * proto[q];
      }
      if (f > 1) {
        ubahUkuran(logit, pw, 0, 0, pw, ph, mw, mh, 0, mw, 0, mh, (j, i, v) => { besar[j * mw + i] = v; });
      }

      // Hanya piksel di dalam kotak yang dihitung (di luar kotak pasti 0).
      const [x1, y1, x2, y2] = keGambar(d, g);
      const mask = new Uint8Array(luas);
      let ada = false;
      ubahUkuran(besar, mw, kiri, atas, isiW, isiH, g.w, g.h,
        Math.ceil(x1), Math.ceil(x2), Math.ceil(y1), Math.ceil(y2),
        (j, i, v) => { if (v > 0) { mask[j * g.w + i] = 1; ada = true; } });
      if (!ada) continue;
      masks.push(mask);
      kelasSeg.push(d.kelas);
    }

    if (!masks.length) return { mask_seg: null, kelas_seg: [] };
    const data = new Uint8Array(masks.length * luas);
    masks.forEach((m, i) => data.set(m, i * luas));
    return { mask_seg: { n: masks.length, h: g.h, w: g.w, data }, kelas_seg: kelasSeg };
  }

  // Format masukan MesinLogika.proses (lihat kepala logika.js).
  function hasilDeteksi(objek, seg, info, waktuMs) {
    return {
      objek,
      mask_seg: seg.mask_seg,
      kelas_seg: seg.kelas_seg,
      nama_kelas_seg: info.nama_kelas_seg,
      waktu_ms: waktuMs,
    };
  }

  const api = { letterbox, dekodeKotak, dekodeSeg, hasilDeteksi };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  akar.OtakHpInti = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
