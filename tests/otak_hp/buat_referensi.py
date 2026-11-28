"""Acuan paritas otak HP: keluaran pipeline Python (MesinDeteksi + MesinLogika, model HP) di VAL v2.

HANYA VAL v2 (er.cek_val: 54 frame kampus, lokasi val). Tidak pernah test. Semua keluaran tetap di
laptop (data/ tidak masuk Git; frame bisa memuat wajah orang). Menolak menimpa.

  venv\\Scripts\\python tests\\otak_hp\\buat_referensi.py

Keluaran di data/otak-hp/referensi/:
  daftar.json   {"sumber": folder gambar val, "ids": [...]}
  <id>.rgba     byte RGBA mentah gambar yang sudah diperkecil ke lebar 640: persis masukan otak
  <id>.json     {w, h, objek, kelas_seg, nama_kelas_seg, mask_rle, logika, logika_stabil}
                logika        = MesinLogika.proses sekali, sesi baru, waktu_s = 0
                logika_stabil = frame yang sama diberikan stabil.jendela kali di sesi lain
                                (satu frame saja tidak pernah lolos penstabil, peringatannya selalu null)

Model dijalankan di CPU (GPU disembunyikan), sama dengan jalur onnxruntime-node di cek_paritas.mjs.
"""
import argparse
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
KELUAR = ROOT / "data" / "otak-hp" / "referensi"
CONFIG = ROOT / "tests" / "otak_hp" / "config_hp.yaml"
LEBAR_KIRIM = 640  # sama dengan src/web/app.js


def tinggi_kirim(lebar, tinggi):
    """Tinggi kanvas di app.js: Math.round(h * 640 / w), setengah dibulatkan ke atas."""
    return math.floor(tinggi * LEBAR_KIRIM / lebar + 0.5)


def rle(mask):
    """Panjang run mask biner, baris demi baris, selalu dimulai dengan run nol."""
    d = np.asarray(mask, dtype=bool).reshape(-1)
    batas = np.flatnonzero(d[1:] != d[:-1]) + 1
    panjang = np.diff(np.concatenate(([0], batas, [d.size]))).tolist()
    return [0] + panjang if d[0] else panjang


def tulis_json(path, isi):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(isi, ensure_ascii=False) + "\n")


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keluar", default=str(KELUAR), help="folder tujuan (harus kosong atau belum ada)")
    args = ap.parse_args(argv)

    keluar = Path(args.keluar)
    if keluar.exists() and any(keluar.iterdir()):
        print(f"Menolak menimpa: {keluar} sudah berisi file.", file=sys.stderr)
        return 1

    # Sebelum torch / ultralytics diimpor: paksa CPU dan matikan pemasangan otomatis.
    os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
    os.environ["YOLO_AUTOINSTALL"] = "False"
    sys.path.insert(0, str(ROOT / "src" / "server"))
    sys.path.insert(0, str(ROOT / "tools"))

    import cv2
    import torch

    import evaluasi_ronde2 as er
    from deteksi import MesinDeteksi, muat_config
    from logika import MesinLogika

    if torch.cuda.is_available():
        print("GPU masih terlihat oleh torch; acuan harus di CPU.", file=sys.stderr)
        return 1

    _, gambar_val, _ = er.cek_val(er.YK)  # gagal kalau bukan 54 frame lokasi val

    config = muat_config(CONFIG)
    mesin = MesinDeteksi(config)
    logika = MesinLogika(config)

    keluar.mkdir(parents=True, exist_ok=True)
    ids = []
    jumlah_objek = ada_mask = ada_peringatan = ada_peringatan_stabil = 0

    for path in gambar_val:
        asli = cv2.imread(str(path), cv2.IMREAD_COLOR)
        if asli is None:
            print(f"Gambar tidak terbaca: {path.name}", file=sys.stderr)
            return 1
        tinggi_asli, lebar_asli = asli.shape[:2]
        w, h = LEBAR_KIRIM, tinggi_kirim(lebar_asli, tinggi_asli)
        kecil = cv2.resize(asli, (w, h), interpolation=cv2.INTER_AREA)

        id_ = path.stem
        (keluar / f"{id_}.rgba").write_bytes(cv2.cvtColor(kecil, cv2.COLOR_BGR2RGBA).tobytes())

        det = mesin.prediksi(kecil)
        sekali = logika.proses(det, sesi_id=f"p-{id_}", waktu_s=0)
        for _ in range(logika.jendela_stabil):
            stabil = logika.proses(det, sesi_id=f"s-{id_}", waktu_s=0)

        mask = det["mask_seg"]
        mask_rle = [] if mask is None else [rle(m) for m in mask]
        tulis_json(keluar / f"{id_}.json", {
            "w": w,
            "h": h,
            "objek": det["objek"],
            "kelas_seg": det["kelas_seg"],
            "nama_kelas_seg": {str(k): v for k, v in det["nama_kelas_seg"].items()},
            "mask_rle": mask_rle,
            "logika": sekali,
            "logika_stabil": stabil,
        })

        ids.append(id_)
        jumlah_objek += len(det["objek"])
        ada_mask += bool(mask_rle)
        ada_peringatan += sekali["peringatan"] is not None
        ada_peringatan_stabil += stabil["peringatan"] is not None

    tulis_json(keluar / "daftar.json", {
        "sumber": gambar_val[0].parent.as_posix(),
        "lebar": LEBAR_KIRIM,
        "ids": ids,
    })

    print(f"Ditulis: {keluar}")
    print(f"gambar: {len(ids)} | objek: {jumlah_objek} | gambar dengan >=1 mask: {ada_mask}")
    print(f"peringatan tidak null: sekali {ada_peringatan}, stabil {ada_peringatan_stabil}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
