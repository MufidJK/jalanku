# Uji otak HP

Otak HP (`src/web/otak-hp-inti.js` + `logika.js`, model ONNX di `src/web/model-hp/`) harus dekat dengan
pipeline Python (`MesinDeteksi` + `MesinLogika`) yang memakai model HP yang sama (`config_hp.yaml`).

Sekali pasang: `venv\Scripts\python -m pip install onnx==1.23.2 onnxruntime==1.31.1 pytest==9.2.0` (jangan pasang
`onnxruntime-gpu`) dan `npm install` di root repo.

1. Siapkan model web (butuh `models/onnx/hp_box_416_fp16.onnx` dan `hp_seg_416_fp16.onnx`; menolak menimpa,
   pakai `--force` kalau modelnya atau ambang di `config.yaml` berubah):
   `venv\Scripts\python tools\siapkan_model_web.py`
2. Buat acuan Python dari 54 gambar val v2, di CPU (hasil di `data/otak-hp/referensi/`, menolak menimpa; hapus dulu
   kalau mau buat ulang):
   `venv\Scripts\python tests\otak_hp\buat_referensi.py`
3. Jalankan paritas: `node tests\otak_hp\cek_paritas.mjs` (kode keluar 0 = semua aturan lulus, 1 = ada yang gagal).
   Laporan per gambar di `data/otak-hp/paritas.md`.

Aturan lulus (ditetapkan sebelum dijalankan, jangan diubah sesudah melihat hasil):

1. Objek: kelas sama dan IoU >= 0,90; cocok/objek Python >= 0,95 dan cocok/objek JS >= 0,95.
2. Rata-rata selisih conf pada objek yang cocok <= 0,02.
3. IoU mask gabungan per gambar dan kelas: rata-rata >= 0,95, minimum >= 0,90.
4. Peringatan akhir (null, kelas, tingkat, posisi) dan `jalur.status` sama di >= 52 dari 54 gambar, pada
   `logika_stabil` (frame yang sama diberikan `stabil.jendela` kali; sekali saja tidak pernah lolos penstabil).

Yang TIDAK diuji di sini: pengecilan gambar kamera di browser dan WebGPU/wasm di HP.

Uji unit (tanpa gambar val):

- `node --test tests\otak_hp\inti.test.mjs tests\otak_hp\paritas.test.mjs tests\otak_hp\otak_hp.test.mjs`
- `venv\Scripts\python -m pytest tests\otak_hp -q`

Hanya val. Test set dan lokasi test tidak pernah dipakai. `data/` tidak masuk Git (frame bisa memuat wajah orang).
