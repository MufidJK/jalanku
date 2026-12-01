# Status JalanKu

Terakhir diperbarui: 1 Desember 2026

## Ringkasan
Aplikasi ML pendeteksi rintangan dan jalur jalan untuk pengguna tunanetra lewat kamera HP, dengan peringatan suara, getar, dan tampilan, plus asisten suara Zanite. Proyek UAS Machine Learning (Mufid, Nicksen, Kenzu). Prototipe pendamping tongkat, bukan pengganti tongkat atau alat bantu resmi. Perkiraan jarak hanya kasar.

Ada dua mode dengan UI yang sama:
- **Mode laptop (akurat):** halaman web di Chrome HP mengirim frame ke server FastAPI di laptop (hotspot + HTTPS lokal, atau tunnel Cloudflare). Server menjalankan ensemble 4 model kotak + model segmentasi.
- **Mode HP (mandiri):** https://jalanku-id.vercel.app. Model kotak dan segmentasi jalan di browser HP (ONNX Runtime Web, WebGPU dengan cadangan wasm); frame kamera tidak pernah dikirim ke server.

Tahap sekarang: demo ke dosen Rabu 2 Desember, lalu laporan dan video demo. Batas pengumpulan UAS 12 Desember 2026.

## Selesai

### Data dan label
- 8 kelas kotak (pilar, pohon (batang), tepian, orang, tanaman_pot, kursi, kendaraan, tangga) dan 3 kelas segmentasi (jalur_jalan, jalan_kendaraan, tangga), aturan di `docs/kelas.md` (v1.8). Kelas pilar mencakup tiang, bollard, dan kerucut
- Data kampus berlabel 391 frame (pilot 249, ronde 2 66, ronde 4 142) ditambah dataset publik (`docs/dataset-publik.md`, `docs/survei-dataset.md`); total 3.296 gambar kotak
- Audit label (`docs/hasil-audit.md`) dan pemeriksaan kebocoran lokasi test
- Split per lokasi: val = dapsut, perpus-lt9, tangga-naik-lt9-lt10 (54 frame); test = selasar lantai 11, pot lantai 11, taman-ubm (91 frame) (`docs/test-set.md`)

### Model
- Baseline (`docs/hasil-baseline.md`), ronde 2 (`docs/hasil-ronde2.md`), ronde 3-4, ensemble, dan TTA; aturan pemilihan tiap ronde ditulis sebelum hasilnya ada
- Model final laptop: ensemble WBF 4 model YOLO (3 di imgsz 960, 1 di 1280) + segmentasi `r2-seg-v3` (imgsz 640). Ambang per kelas dikunci dari val
- Test set dievaluasi satu kali sesudah semuanya dikunci (`docs/hasil-test-final.md`): mAP50 0,305, mAP50-95 0,172, F1 0,308 (val: mAP50 0,613). Peringatan tingkat frame: presisi 100% (0 salah dari 48 frame tanpa rintangan), recall 67%. Segmentasi jalur_jalan IoU 0,81; jalan_kendaraan gagal di test
- Kecepatan laptop (RTX 4060, mode Performance): ensemble 49,5 ms per frame, seluruh request server sekitar 66-76 ms
- Model HP: `hp-kotak-v3-416` + `hp-seg-v3-416`, ONNX fp16, dilatih ulang di imgsz 416 (tahap 5b, `data/model-hp/5b/hasil.md`; val: box mAP50 0,440, seg mask mAP50 0,572; 4,24 fps di Poco M4 Pro pada menit 3-5 tes ketahanan, seg tiap 2 frame). Distilasi dicoba 3 ronde dan ditutup (tidak lebih baik)

### Aplikasi
- Server (`src/server/`): FastAPI, ensemble + WBF, segmentasi, logika bahaya (kelas, posisi kiri/tengah/kanan 30/40/30, jarak dari tepi bawah kotak), stabilisasi antar frame, satu peringatan per frame
- Logika peringatan versi JavaScript (`src/web/logika.js`) identik 100% dengan Python
- Web (`src/web/`): UI v2 + logo JalanKu, mode suara (layar hitam, peringatan lewat suara dan getar, tekan lama 2 detik untuk keluar), kamera belakang, zona kiri/tengah/kanan, getar tingkat 3, Wake Lock, menu Atur
- Aturan peringatan dari ablasi (16 November) dan aturan v1.1 (tahan peringatan dekat 1,5 detik, benda samping maksimal kuning)
- **Zanite**, asisten suara: dipanggil dengan kata "Zanite" tanpa tombol, menjelaskan sekitar dari foto kamera lewat LLM gratis (Gemini, cadangan Groq), kunci API hanya di server, batas laju, cek Origin, penjaga jawaban (tidak pernah menjanjikan jalan "aman"), penyaring gema suara app sendiri, cahaya ungu di tepi layar saat bicara
- **Otak HP** (`src/web/otak-hp-inti.js`, `otak-hp.js`, `otak-config.js`): letterbox, decode kotak + mask, NMS, lalu `logika.js`. Paritas dengan pipeline Python di 54 frame val lulus (objek cocok 0,990/0,976, selisih conf 0,0029, IoU mask 0,998, peringatan sama 54/54; `tests/otak_hp/`)
- **Mode HP online** di Vercel, dibangun dengan `tools/bangun_hp.py` (UI byte-identik dengan `src/web`). ONNX Runtime Web di-host sendiri. Model dienkripsi AES-256-GCM per build dan didekripsi di memori browser saat dimuat
- **Tunnel Cloudflare** untuk mode laptop tanpa hotspot (spike 30 November: sekitar 461 ms per frame lewat 4G, Zanite jalan)

### Uji
- Gladi di HP lewat hotspot dan HTTPS (15-16 November): sekitar 4 frame per detik
- Tes bareng di kelas Machine Learning 18 November; masukan dosen: UI lebih bagus, logo, mode suara, model di HP terenkripsi (semuanya sudah dikerjakan)
- Tes Zanite di HP (24-30 November) dengan log otomatis; tes alur otomatis untuk penyaring gema (bangun sendiri 540 dari 594 kasus menjadi 0)
- Mode HP online dites di HP lewat 4G tanpa laptop (30 November): jalan, sekitar 672 ms per frame
- Tes otomatis: logika 100%, Zanite (aturan, alur, server), otak HP (node + pytest)

- **Zanite online** di Vercel (fungsi Python yang memakai ulang `zanite.py`, kunci di Environment Variables Vercel) dan **PWA** dengan cache offline, live di https://jalanku-id.vercel.app sejak 1 Desember (dites: Zanite menjawab 2,5-4,3 detik lewat 4G, halaman jalan offline). Rencana: `docs/superpowers/plans/2026-11-30-zanite-online-pwa.md`
- 1 Des 2026: batas laju Zanite online bersama lewat Upstash Redis (cadangan: penghitung di memori kalau Redis tidak ada atau gagal)
- 1 Des 2026: waktu per tahap otak HP di pil info dengan `?debug=1` (Poco M4 Pro, WebGPU: total sekitar 400-570 ms per frame; wasm 3,6-6,3 detik)
- 1 Des 2026: suara seragam, 68 klip rekaman untuk kalimat tetap (volume 0,8, TTS tetap cadangan); alat `tools/suara_kalimat.py` dan `tools/potong_suara.py`
- 1 Des 2026: README dalam dua bahasa (`README.md`, `README.en.md`)

## Sedang jalan
- Persiapan demo Rabu 2 Desember dari `main` (merge `mufid/otak-hp` lebih dulu)

## Belum
- Laporan akhir dan video demo
- Panduan UAS resmi dari dosen dan izin publikasi data kampus
- Opsional sesudah demo: uji asap otomatis, percepatan mode HP

## Keputusan
- Data: dataset publik (link dicatat, tidak diunggah ulang) ditambah video kampus UBM Serpong; wajah diblur sebelum frame dibagikan
- Gambar kampus, rekaman, bobot model, dan model ONNX tidak di-commit ke repo; bobot disimpan di Drive bersama
- Test set (lantai 11 dan taman) tidak dipakai untuk training maupun untuk memilih ambang atau aturan; sudah dievaluasi sekali dan tidak dipakai lagi
- Split per video atau lokasi, bukan acak per frame
- Dua mode, satu UI: mode laptop untuk akurasi (demo, evaluasi), mode HP online untuk kemandirian. Mode HP tidak mengirim frame kamera; Zanite hanya mengirim satu foto saat dipanggil
- Bentuk aplikasi akhir: PWA dari link mode HP (aplikasi Android native dibatalkan karena waktu)
- Deploy mode HP lewat Vercel CLI dari `dist-hp` (tidak tersambung GitHub, karena model dan kunci tidak ada di repo). Tetap memakai `jalanku-id.vercel.app` (tanpa domain sendiri)
- Zanite hanya memakai tier gratis; tidak ada kunci berbayar di server online
- Rintangan di luar 8 kelas ditangani lewat jalur jalan (jalur tertutup = ada halangan) dan Zanite
- Satu peringatan per frame, dipilih dari tingkat bahaya; pesan suara umum, tidak menjanjikan nama benda yang selalu benar
- Roboflow opsional (plan gratis membuat data jadi publik)

## Keterbatasan yang sudah diketahui
- Model turun sekitar setengah di lokasi yang belum pernah dilihat (domain gap), terutama taman dan bangku
- Jarak dekat/sedang/jauh ditebak dari posisi tepi bawah kotak di layar, jadi ikut berubah saat sudut kamera berubah. Pakai pose pegang HP yang sama (di dada, lurus ke depan)
- Model HP lebih lemah dari ensemble laptop (val mAP50 0,440 vs 0,613) dan lebih lambat (sekitar 1,5 frame per detik di HP uji)
- Enkripsi model menahan unduhan langsung, bukan rahasia mutlak: kunci harus ada di browser supaya model bisa jalan
- Segmentasi bisa mengira furnitur berukir sebagai tangga, dan tidak mengenali eskalator sebagai tangga
- Zanite bergantung pada LLM gratis (bisa lambat atau kena batas harian); mic HP yang tertutup baju menurunkan pengenalan kata "Zanite"
- Kerb dan undakan kecil di lokasi baru adalah risiko terbesar; pengguna tetap memakai tongkat

## Catatan dosen (lisan)
Originalitas, UI/UX bagus, fungsi jalan dengan baik. Dataset publik boleh. Disarankan image segmentation. Cukup berjalan di HP; akan ada pameran. Sesudah tes 18 November: minta UI lebih bagus, logo, mode suara, dan model di HP yang dienkripsi. Panduan UAS resmi belum keluar.
