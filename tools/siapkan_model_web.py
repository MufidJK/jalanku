"""Siapkan folder model untuk otak HP (browser): models/onnx -> src/web/model-hp.

Menyalin ONNX kotak + seg (hp-kotak-v3-416 / hp-seg-v3-416, fp16) menjadi kotak.onnx dan
seg.onnx, lalu menulis info.json: nama kelas dari metadata ONNX, ambang dari
src/server/config.yaml, dan sha256 tiap file.

  venv\\Scripts\\python tools\\siapkan_model_web.py            # tulis (menolak menimpa)
  venv\\Scripts\\python tools\\siapkan_model_web.py --force    # timpa
"""
import argparse
import ast
import hashlib
import json
import shutil
import sys
from pathlib import Path

import onnx
import yaml

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "src" / "server" / "config.yaml"
TUJUAN = ROOT / "src" / "web" / "model-hp"

SUMBER = {
    "kotak.onnx": "models/onnx/hp_box_416_fp16.onnx",
    "seg.onnx": "models/onnx/hp_seg_416_fp16.onnx",
}
IMGSZ = 416
IOU_NMS = 0.7          # bawaan predict() Ultralytics, dipakai jalur Python
CONF_KELAS_LAIN = 0.35  # kelas tanpa ambang di conf_kelas (src/server/deteksi.py)


def metadata(path):
    """(nama kelas urut id, imgsz) dari metadata ONNX buatan Ultralytics."""
    model = onnx.load(str(path), load_external_data=False)
    meta = {p.key: p.value for p in model.metadata_props}
    nama = ast.literal_eval(meta["names"])
    return [nama[i] for i in range(len(nama))], ast.literal_eval(meta["imgsz"])


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keluar", default=str(TUJUAN), help="folder tujuan")
    ap.add_argument("--force", action="store_true", help="timpa file yang sudah ada")
    args = ap.parse_args(argv)

    keluar = Path(args.keluar)
    ada = [n for n in (*SUMBER, "info.json") if (keluar / n).exists()]
    if ada and not args.force:
        print(f"Menolak menimpa {', '.join(ada)} di {keluar} (pakai --force).", file=sys.stderr)
        return 1

    hilang = [p for p in SUMBER.values() if not (ROOT / p).is_file()]
    if hilang:
        print(f"Model sumber tidak ada: {', '.join(hilang)}", file=sys.stderr)
        return 1

    nama = {}
    for tujuan, sumber in SUMBER.items():
        nama[tujuan], imgsz = metadata(ROOT / sumber)
        if imgsz != [IMGSZ, IMGSZ]:
            print(f"{sumber}: imgsz {imgsz}, seharusnya {IMGSZ}.", file=sys.stderr)
            return 1

    config = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))

    keluar.mkdir(parents=True, exist_ok=True)
    for tujuan, sumber in SUMBER.items():
        shutil.copyfile(ROOT / sumber, keluar / tujuan)

    info = {
        "imgsz": IMGSZ,
        "nama_kelas_kotak": nama["kotak.onnx"],
        "nama_kelas_seg": {str(i): n for i, n in enumerate(nama["seg.onnx"])},
        "conf_prediksi": config["conf_prediksi_kotak"],
        "conf_kelas": config["conf_kelas"],
        "conf_kelas_lain": CONF_KELAS_LAIN,
        "iou": IOU_NMS,
        "conf_seg": config["conf_seg"],
        "sumber": SUMBER,
        "sha256": {tujuan: sha256(keluar / tujuan) for tujuan in SUMBER},
    }
    with open(keluar / "info.json", "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(info, indent=2, ensure_ascii=False) + "\n")

    print(f"Ditulis: {keluar} (kotak.onnx, seg.onnx, info.json)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
