"""Uji tools/siapkan_model_web.py: folder model untuk otak HP.

  venv\\Scripts\\python -m pytest tests/otak_hp/test_siapkan_model_web.py -v
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import siapkan_model_web  # noqa: E402


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_info_json(tmp_path):
    assert siapkan_model_web.main(["--keluar", str(tmp_path)]) == 0
    info = json.loads((tmp_path / "info.json").read_text(encoding="utf-8"))

    assert info["imgsz"] == 416
    assert info["nama_kelas_kotak"] == [
        "pilar", "pohon", "tepian", "orang", "tanaman_pot", "kursi", "kendaraan", "tangga",
    ]
    assert info["nama_kelas_seg"] == {"0": "jalur_jalan", "1": "jalan_kendaraan", "2": "tangga"}
    assert info["conf_prediksi"] == 0.05
    assert info["conf_kelas"]["orang"] == 0.6
    assert info["conf_kelas"]["tepian"] == 0.2
    assert info["conf_kelas_lain"] == 0.35
    assert info["iou"] == 0.7
    assert info["conf_seg"] == 0.25
    assert info["sumber"] == {
        "kotak.onnx": "models/onnx/hp_box_416_fp16.onnx",
        "seg.onnx": "models/onnx/hp_seg_416_fp16.onnx",
    }
    for nama in ("kotak.onnx", "seg.onnx"):
        assert (tmp_path / nama).is_file()
        assert sha256(tmp_path / nama) == info["sha256"][nama]
        assert sha256(ROOT / info["sumber"][nama]) == info["sha256"][nama]


BERKAS_ORT = ("ort.webgpu.min.js", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm")


def test_berkas_ort(tmp_path):
    assert siapkan_model_web.main(["--keluar", str(tmp_path)]) == 0
    info = json.loads((tmp_path / "info.json").read_text(encoding="utf-8"))

    assert info["ort"]["versi"] == "1.31.1"
    assert info["ort"]["sumber"] == "vendor/ort-1.31.1"
    assert sorted(info["ort"]["sha256"]) == sorted(BERKAS_ORT)
    assert sorted(p.name for p in (tmp_path / "ort").iterdir()) == sorted(BERKAS_ORT)
    for nama in BERKAS_ORT:
        assert sha256(tmp_path / "ort" / nama) == info["ort"]["sha256"][nama]
        assert sha256(ROOT / "vendor" / "ort-1.31.1" / nama) == info["ort"]["sha256"][nama]


def test_vendor_rusak_atau_hilang_ditolak(tmp_path, monkeypatch):
    vendor = tmp_path / "vendor"
    vendor.mkdir()
    monkeypatch.setattr(siapkan_model_web, "VENDOR_ORT", vendor)
    keluar = tmp_path / "keluar"

    assert siapkan_model_web.main(["--keluar", str(keluar)]) != 0  # hilang
    for nama in BERKAS_ORT:
        (vendor / nama).write_bytes(b"unduhan terpotong")
    assert siapkan_model_web.main(["--keluar", str(keluar)]) != 0  # isi tidak cocok
    assert not keluar.exists()


def test_menolak_menimpa(tmp_path):
    assert siapkan_model_web.main(["--keluar", str(tmp_path)]) == 0
    (tmp_path / "info.json").write_text("{}", encoding="utf-8")

    assert siapkan_model_web.main(["--keluar", str(tmp_path)]) != 0
    assert (tmp_path / "info.json").read_text(encoding="utf-8") == "{}"

    assert siapkan_model_web.main(["--keluar", str(tmp_path), "--force"]) == 0
    assert json.loads((tmp_path / "info.json").read_text(encoding="utf-8"))["imgsz"] == 416


def test_menolak_menimpa_berkas_ort(tmp_path):
    (tmp_path / "ort").mkdir()
    lama = tmp_path / "ort" / "ort.webgpu.min.js"
    lama.write_text("lama", encoding="utf-8")

    assert siapkan_model_web.main(["--keluar", str(tmp_path)]) != 0
    assert lama.read_text(encoding="utf-8") == "lama"
    assert not (tmp_path / "info.json").exists()
