"""Uji bagian murni tests/otak_hp/buat_referensi.py (tanpa model, tanpa gambar).

  venv\\Scripts\\python -m pytest tests/otak_hp/test_buat_referensi.py -v
"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import buat_referensi  # noqa: E402


def test_rle_baris_demi_baris_mulai_dari_run_nol():
    mask = np.array([[1, 1, 0], [0, 1, 1]], dtype=bool)
    assert buat_referensi.rle(mask) == [0, 2, 2, 2]
    assert buat_referensi.rle(np.array([[0, 1]], dtype=bool)) == [1, 1]
    assert buat_referensi.rle(np.zeros((2, 2), dtype=bool)) == [4]


def test_tinggi_kirim_dibulatkan_seperti_app_js():
    assert buat_referensi.tinggi_kirim(1280, 720) == 360
    assert buat_referensi.tinggi_kirim(1280, 725) == 363  # 362,5 -> Math.round ke atas
    assert buat_referensi.tinggi_kirim(480, 640) == 853


def test_menolak_menimpa(tmp_path):
    (tmp_path / "daftar.json").write_text("{}", encoding="utf-8")
    assert buat_referensi.main(["--keluar", str(tmp_path)]) != 0
    assert [p.name for p in tmp_path.iterdir()] == ["daftar.json"]
