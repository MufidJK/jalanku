"""Uji tools/bangun_hp.py: folder statis dist-hp untuk deploy mode HP.

Butuh src/web/model-hp (jalankan tools/siapkan_model_web.py lebih dulu) dan Node.
  venv\Scripts\python -m pytest tests/otak_hp/test_bangun_hp.py -v
"""
import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "src" / "web"
sys.path.insert(0, str(ROOT / "tools"))

import bangun_hp  # noqa: E402

ORT = ("ort.webgpu.min.js", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm")


def berkas(folder):
    return {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    keluar = tmp_path_factory.mktemp("bangun") / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    return keluar


def test_semua_berkas_ui_sama_byte_kecuali_otak_config(dist):
    assert berkas(dist) == berkas(WEB) | {"vercel.json"}
    beda = [n for n in sorted(berkas(WEB)) if (dist / n).read_bytes() != (WEB / n).read_bytes()]
    assert beda == ["otak-config.js"]


def test_model_dan_ort_ikut(dist):
    ada = berkas(dist)
    for nama in ("model-hp/info.json", "model-hp/kotak.onnx", "model-hp/seg.onnx", *(f"model-hp/ort/{n}" for n in ORT)):
        assert nama in ada


def test_tanpa_cdn(dist):
    assert [n for n in sorted(berkas(dist)) if b"cdn.jsdelivr" in (dist / n).read_bytes()] == []


def otak(path, search):
    """Jalankan otak-config.js dengan location.search tiruan, laporkan pilihan otak dan penandanya."""
    kode = (
        "const vm=require('vm'),fs=require('fs');"
        "const ctx={location:{search:process.argv[2]},URLSearchParams};vm.createContext(ctx);"
        "vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),ctx);"
        "console.log(JSON.stringify([ctx.pilihOtak(ctx.JALANKU_OTAK),ctx.awalanInfo(ctx.JALANKU_OTAK,true),"
        "ctx.awalanInfo(ctx.JALANKU_OTAK,false)]))"
    )
    keluaran = subprocess.run(["node", "-e", kode, "--", str(path), search], capture_output=True, text=True, check=True)
    return json.loads(keluaran.stdout)


def test_bawaan_hp_override_dan_penanda_tetap(dist):
    hasil = dist / "otak-config.js"
    for search in ("", "?otak=hp", "?otak=lain", "?debug=1"):
        assert otak(hasil, search) == ["hp", "HP | ", ""], search
    assert otak(hasil, "?otak=laptop") == ["laptop", "", ""]
    assert otak(WEB / "otak-config.js", "") == ["laptop", "", ""]  # sumbernya tidak berubah
    assert b"\r\r" not in hasil.read_bytes()


def test_vercel_json(dist):
    conf = json.loads((dist / "vercel.json").read_text(encoding="utf-8"))
    assert conf["framework"] is None and "buildCommand" not in conf
    [aturan] = conf["headers"]
    assert aturan["source"] == "/(.*)"
    assert {h["key"]: h["value"] for h in aturan["headers"]} == {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
    }


def test_menolak_menimpa_tanpa_force(tmp_path, capsys):
    keluar = tmp_path / "dist-hp"
    keluar.mkdir()
    (keluar / "index.html").write_text("lama", encoding="utf-8")
    (keluar / ".vercel").mkdir()
    (keluar / ".vercel" / "project.json").write_text("{}", encoding="utf-8")  # tautan proyek dari CLI

    assert bangun_hp.main(["--keluar", str(keluar)]) != 0
    assert (keluar / "index.html").read_text(encoding="utf-8") == "lama"

    (keluar / "sisa.js").write_text("sisa", encoding="utf-8")
    assert bangun_hp.main(["--keluar", str(keluar), "--force"]) == 0
    assert (keluar / "index.html").read_bytes() == (WEB / "index.html").read_bytes()
    assert (keluar / ".vercel" / "project.json").is_file()  # tidak ada yang dihapus
    keluaran = capsys.readouterr().out
    assert "sisa.js" in keluaran and "project.json" not in keluaran  # berkas asing diperingatkan


def test_model_belum_disiapkan_ditolak(tmp_path, monkeypatch):
    web = tmp_path / "web"
    web.mkdir()
    (web / "otak-config.js").write_bytes((WEB / "otak-config.js").read_bytes())
    monkeypatch.setattr(bangun_hp, "SUMBER", web)
    keluar = tmp_path / "dist-hp"

    assert bangun_hp.main(["--keluar", str(keluar)]) != 0
    assert not keluar.exists()
