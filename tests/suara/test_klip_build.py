"""Klip suara rekaman ikut build HP (dan daftar simpan sw.js), halaman rekam tidak; laptop menyajikannya dari src/web.
  venv\\Scripts\\python -m pytest tests/suara -v
"""
import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "src" / "web"
sys.path.insert(0, str(ROOT / "tools"))

import bangun_hp  # noqa: E402

MANIFEST = json.loads((WEB / "suara-rekaman" / "manifest.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    keluar = tmp_path_factory.mktemp("bangun") / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    return keluar


def daftar_sw(keluar):
    teks = (keluar / "sw.js").read_text(encoding="utf-8")
    [daftar] = re.findall(r"^const DAFTAR = (\[.*\]);$", teks, re.MULTILINE)
    return json.loads(daftar)


def test_build_memuat_semua_klip_sama_byte(dist):
    for nama in ["manifest.json", *MANIFEST["klip"].values()]:
        assert (dist / "suara-rekaman" / nama).read_bytes() == (WEB / "suara-rekaman" / nama).read_bytes(), nama


def test_sw_menyimpan_semua_klip_dan_manifest(dist):
    daftar = set(daftar_sw(dist))
    perlu = {f"suara-rekaman/{n}" for n in ["manifest.json", *MANIFEST["klip"].values()]}
    assert perlu <= daftar, sorted(perlu - daftar)


def test_halaman_rekam_tidak_ikut_build(dist):
    assert not (dist / "rekam-suara.html").exists()
    assert not (dist / "rekam-suara.json").exists()
    assert not {"rekam-suara.html", "rekam-suara.json"} & set(daftar_sw(dist))


def test_klip_hilang_build_ditolak(tmp_path, monkeypatch):
    folder = tmp_path / "web" / "suara-rekaman"
    folder.mkdir(parents=True)
    (folder / "ada.mp3").write_bytes(b"x")
    (folder / "manifest.json").write_text(json.dumps({"versi": "x", "jumlah": 2, "klip": {"A": "ada.mp3", "B": "hilang.mp3"}}),
                                          encoding="utf-8")
    monkeypatch.setattr(bangun_hp, "SUMBER", tmp_path / "web")
    assert bangun_hp.klip_hilang() == ["hilang.mp3"]
    (folder / "manifest.json").unlink()
    assert bangun_hp.klip_hilang() == []        # tanpa rekaman: build tetap jalan, app pakai TTS


def test_laptop_menyajikan_klip_dari_src_web():
    main = (ROOT / "src" / "server" / "main.py").read_text(encoding="utf-8")
    assert 'WEB_DIR = ROOT / "src" / "web"' in main
    assert "StaticFiles(directory=str(WEB_DIR)" in main
    assert all((WEB / "suara-rekaman" / n).is_file() for n in MANIFEST["klip"].values())
    # suara.js memuat dengan alamat relatif, jadi sama untuk laptop (src/web) dan HP (dist-hp)
    suara = (WEB / "suara.js").read_text(encoding="utf-8")
    assert 'fetch("suara-rekaman/" + nama)' in suara
