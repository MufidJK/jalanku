"""Uji tools/bangun_hp.py: folder statis dist-hp untuk deploy mode HP.

Butuh src/web/model-hp (jalankan tools/siapkan_model_web.py lebih dulu) dan Node.
  venv\Scripts\python -m pytest tests/otak_hp/test_bangun_hp.py -v
"""
import ast
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "src" / "web"
SERVER = ROOT / "src" / "server"
sys.path.insert(0, str(ROOT / "tools"))

import bangun_hp  # noqa: E402

ORT = ("ort.webgpu.min.js", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm")
MODEL = ("kotak.onnx", "seg.onnx")
# berkas yang hanya ada di build (di luar model terenkripsi)
TAMBAHAN = {"vercel.json", "api/index.py", "api/zanite.py", "api/zanite-config.json", "requirements.txt", ".python-version", "sw.js"}
# tidak disimpan service worker: bukan berkas halaman (api/* juga tidak)
BUKAN_PRECACHE = {"vercel.json", "sw.js", "requirements.txt", ".python-version"}
# potongan yang ada di model polos; tidak boleh terlihat di berkas mana pun dalam build
PENANDA_ONNX = (b"graph_input_cast_0", b"ultralytics", b"model.0.conv")


def berkas(folder):
    return {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}


def info_build(keluar):
    return json.loads((keluar / "model-hp" / "info.json").read_text(encoding="utf-8"))


def buka(keluar, nama):
    """Dekripsi model-hp/<nama>.enc dengan kunci dan IV dari info.json build itu."""
    e = info_build(keluar)["enkripsi"]
    isi = (keluar / "model-hp" / f"{nama}.enc").read_bytes()
    return AESGCM(base64.b64decode(e["kunci"])).decrypt(base64.b64decode(e["iv"][nama]), isi, None)


def web_tiruan(folder):
    """src/web kecil dengan model-hp yang sha256-nya cocok."""
    web = folder / "web"
    (web / "model-hp" / "ort").mkdir(parents=True)
    (web / "otak-config.js").write_bytes((WEB / "otak-config.js").read_bytes())
    for nama in (*MODEL, *(f"ort/{n}" for n in ORT)):
        (web / "model-hp" / nama).write_bytes(nama.encode())
    sidik = lambda nama: hashlib.sha256(nama.encode()).hexdigest()
    info = {"sha256": {n: sidik(n) for n in MODEL}, "ort": {"sha256": {n: sidik(f"ort/{n}") for n in ORT}}}
    (web / "model-hp" / "info.json").write_text(json.dumps(info), encoding="utf-8")
    return web


@pytest.fixture(scope="module")
def dist(tmp_path_factory):
    keluar = tmp_path_factory.mktemp("bangun") / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    return keluar


def test_semua_berkas_ui_sama_byte_kecuali_otak_config_dan_model(dist):
    polos = {f"model-hp/{n}" for n in MODEL}
    alat = set(bangun_hp.BUKAN_BUILD)
    assert berkas(dist) == (berkas(WEB) - polos - alat) | {f"{n}.enc" for n in polos} | TAMBAHAN
    beda = [n for n in sorted(berkas(WEB) - polos - alat) if (dist / n).read_bytes() != (WEB / n).read_bytes()]
    assert beda == ["model-hp/info.json", "otak-config.js"]


def test_halaman_rekam_suara_tidak_ikut(dist):
    assert set(bangun_hp.BUKAN_BUILD) == {"rekam-suara.html", "rekam-suara.json"}
    assert not set(bangun_hp.BUKAN_BUILD) & berkas(dist)


def test_model_dan_ort_ikut(dist):
    ada = berkas(dist)
    for nama in ("model-hp/info.json", "model-hp/kotak.onnx.enc", "model-hp/seg.onnx.enc", *(f"model-hp/ort/{n}" for n in ORT)):
        assert nama in ada
    for nama in ORT:  # ORT tidak dienkripsi
        assert (dist / "model-hp" / "ort" / nama).read_bytes() == (WEB / "model-hp" / "ort" / nama).read_bytes()


def test_tanpa_onnx_polos(dist):
    assert [n for n in berkas(dist) if n.lower().endswith(".onnx")] == []
    for nama in MODEL:
        polos = (WEB / "model-hp" / nama).read_bytes()
        sandi = (dist / "model-hp" / f"{nama}.enc").read_bytes()
        assert len(sandi) == len(polos) + 16  # + tag GCM
        assert sandi[:16] != polos[:16]  # kepala protobuf ONNX tidak terlihat
        for penanda in PENANDA_ONNX:
            assert penanda in polos and penanda not in sandi, (nama, penanda)


def test_dekripsi_bolak_balik(dist):
    info = info_build(dist)
    asli = json.loads((WEB / "model-hp" / "info.json").read_text(encoding="utf-8"))
    assert info.pop("terenkripsi") is True
    enkripsi = info.pop("enkripsi")
    assert info == asli  # keterangan model lainnya tetap
    assert "terenkripsi" not in asli  # sumber (mode laptop) tidak berubah
    assert enkripsi["algoritma"] == "AES-256-GCM"
    assert len(base64.b64decode(enkripsi["kunci"])) == 32
    iv = [base64.b64decode(enkripsi["iv"][n]) for n in MODEL]
    assert [len(x) for x in iv] == [12, 12] and iv[0] != iv[1]
    for nama in MODEL:
        assert buka(dist, nama) == (WEB / "model-hp" / nama).read_bytes(), nama


def test_kunci_baru_tiap_build_hanya_di_dist(tmp_path, capsys):
    pantau = lambda: {
        p: p.stat().st_mtime_ns
        for folder in (WEB, ROOT / "tools")
        for p in folder.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts
    }
    sebelum = pantau()
    keluar = tmp_path / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    satu = info_build(keluar)["enkripsi"]
    assert bangun_hp.main(["--keluar", str(keluar), "--force"]) == 0
    dua = info_build(keluar)["enkripsi"]
    assert satu["kunci"] != dua["kunci"]
    assert all(satu["iv"][n] != dua["iv"][n] for n in MODEL)
    assert buka(keluar, "kotak.onnx") == (WEB / "model-hp" / "kotak.onnx").read_bytes()

    assert pantau() == sebelum  # tidak ada yang ditulis ke src/web atau tools
    mentah = base64.b64decode(dua["kunci"])
    bentuk = (mentah, dua["kunci"].encode(), mentah.hex().encode())
    kena = [n for n in berkas(keluar) if any(b in (keluar / n).read_bytes() for b in bentuk)]
    assert kena == ["model-hp/info.json"]
    cetak = "".join(capsys.readouterr())
    assert satu["kunci"] not in cetak and dua["kunci"] not in cetak  # kunci tidak dicetak


def test_git_mengabaikan_semua_yang_memegang_kunci():
    assert bangun_hp.TUJUAN == ROOT / "dist-hp"
    for nama in ("info.json", "kotak.onnx.enc", "seg.onnx.enc"):
        jalur = f"dist-hp/model-hp/{nama}"
        assert subprocess.run(["git", "check-ignore", "-q", jalur], cwd=ROOT).returncode == 0, jalur
    terlacak = subprocess.run(["git", "ls-files", "dist-hp"], cwd=ROOT, capture_output=True, text=True, check=True)
    assert terlacak.stdout == ""


def test_menolak_keluar_di_dalam_repo_selain_dist_hp(tmp_path, monkeypatch):
    repo = tmp_path / "repo"  # ROOT tiruan: tidak ada yang bisa tertulis ke repo sungguhan
    monkeypatch.setattr(bangun_hp, "ROOT", repo)
    for keluar in (repo / "src" / "web" / "x", repo / "bocor"):
        assert bangun_hp.main(["--keluar", str(keluar)]) != 0, keluar
        assert not keluar.exists()


def test_menolak_onnx_polos_lama_di_tujuan(tmp_path, capsys):
    keluar = tmp_path / "dist-hp"
    (keluar / "model-hp").mkdir(parents=True)
    (keluar / "model-hp" / "kotak.onnx").write_bytes(b"polos lama")

    assert bangun_hp.main(["--keluar", str(keluar), "--force"]) != 0
    assert berkas(keluar) == {"model-hp/kotak.onnx"}  # tidak ditulis apa pun, tidak dihapus apa pun
    assert "model-hp/kotak.onnx" in capsys.readouterr().err


def test_onnx_lain_di_sumber_tidak_ikut(tmp_path, monkeypatch):
    web = web_tiruan(tmp_path)
    (web / "model-hp" / "lama.onnx").write_bytes(b"model lama")
    (web / "model-hp" / "CADANGAN.ONNX").write_bytes(b"cadangan")
    monkeypatch.setattr(bangun_hp, "SUMBER", web)
    keluar = tmp_path / "dist-hp"

    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    assert [n for n in berkas(keluar) if n.lower().endswith(".onnx")] == []
    assert buka(keluar, "seg.onnx") == b"seg.onnx"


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


def test_api_sama_byte_dengan_server(dist):
    assert (dist / "api" / "index.py").read_bytes() == (SERVER / "zanite_vercel.py").read_bytes()
    assert (dist / "api" / "zanite.py").read_bytes() == (SERVER / "zanite.py").read_bytes()


def test_api_config_sama_dengan_yaml(dist):
    asli = yaml.safe_load((SERVER / "config.yaml").read_text(encoding="utf-8"))["zanite"]
    assert json.loads((dist / "api" / "zanite-config.json").read_text(encoding="utf-8")) == asli


def test_requirements_ringan(dist):
    baris = (dist / "requirements.txt").read_text(encoding="utf-8").split()
    assert baris == ["fastapi==0.163.1", "pillow==12.3.0", "google-genai==3.6.1", "httpx==0.28.1"]
    for berat in ("ultralytics", "opencv", "torch", "dotenv"):
        assert not [b for b in baris if berat in b], berat
    assert (dist / ".python-version").read_text(encoding="utf-8").strip() == "3.12"


def test_tanpa_kunci_di_dist(dist):
    assert [n for n in berkas(dist) if n.split("/")[-1].startswith(".env")] == []
    pola = (b"GEMINI_API_KEY=", b"GROQ_API_KEY=", b"AIza", b"gsk_")
    # *.enc dilewati: sandi acak, empat byte yang sama bisa muncul kebetulan
    kena = [(n, p) for n in sorted(berkas(dist)) if not n.endswith(".enc") for p in pola if p in (dist / n).read_bytes()]
    assert kena == []


def test_hanya_index_yang_jadi_fungsi(dist):
    """Vercel menjadikan setiap .py di api/ dengan app/application/handler tingkat atas sebuah rute; api/zanite.py
    yang jadi fungsi akan merebut /api/zanite dari index.py."""
    def nama_atas(berkas_py):
        pohon = ast.parse(berkas_py.read_text(encoding="utf-8"))
        nama = set()
        for n in pohon.body:
            if isinstance(n, (ast.Assign, ast.AnnAssign)):
                nama |= {t.id for t in getattr(n, "targets", [getattr(n, "target", None)]) if isinstance(t, ast.Name)}
            elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                nama.add(n.name.lower() if isinstance(n, ast.ClassDef) else n.name)
            elif isinstance(n, (ast.Import, ast.ImportFrom)):
                nama |= {a.asname or a.name for a in n.names}
        return nama & {"app", "application", "handler"}

    assert nama_atas(dist / "api" / "index.py") == {"app"}
    assert nama_atas(dist / "api" / "zanite.py") == set()


def test_fungsi_diimpor_dari_folder_build(dist, tmp_path):
    kode = """if 1:
        import importlib.util, sys
        spec = importlib.util.spec_from_file_location("index", sys.argv[1])
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        print(sys.modules["zanite"].__file__)
        print(sorted(r.path for r in m.app.routes if r.path.startswith("/api/")))
    """
    env = {k: v for k, v in os.environ.items() if k not in ("GEMINI_API_KEY", "GROQ_API_KEY", "PYTHONPATH")}
    hasil = subprocess.run([sys.executable, "-B", "-c", kode, str(dist / "api" / "index.py")], cwd=tmp_path, env=env,
                           capture_output=True, text=True)
    assert hasil.returncode == 0, hasil.stderr
    jalur_zanite, rute = hasil.stdout.strip().splitlines()[-2:]
    assert Path(jalur_zanite).resolve() == (dist / "api" / "zanite.py").resolve()
    assert rute == "['/api/status', '/api/zanite', '/api/zanite/log']"


def isi_sw(keluar):
    """(versi, daftar precache) dari sw.js yang dibangun."""
    teks = (keluar / "sw.js").read_text(encoding="utf-8")
    assert "__VERSI__" not in teks and "__DAFTAR__" not in teks
    [versi] = re.findall(r'^const VERSI = "([0-9a-f]{12})";$', teks, re.MULTILINE)
    [daftar] = re.findall(r"^const DAFTAR = (\[.*\]);$", teks, re.MULTILINE)
    return versi, json.loads(daftar)


def test_sw_daftar_lengkap(dist):
    versi, daftar = isi_sw(dist)
    nama = sorted(n for n in berkas(dist) - BUKAN_PRECACHE if not n.startswith("api/"))
    assert daftar == ["./", *nama]
    assert {"index.html", "model-hp/info.json", "model-hp/kotak.onnx.enc", f"model-hp/ort/{ORT[2]}"} <= set(daftar)
    sidik = hashlib.sha256()
    for n in nama:
        sidik.update(n.encode() + (dist / n).read_bytes())
    assert versi == sidik.hexdigest()[:12]


def test_sw_versi_berubah(tmp_path):
    keluar = tmp_path / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    satu = isi_sw(keluar)
    assert bangun_hp.main(["--keluar", str(keluar), "--force"]) == 0
    dua = isi_sw(keluar)
    assert satu[0] != dua[0]  # kunci model baru -> info.json lain -> cache baru
    assert satu[1] == dua[1]


def test_sw_tanpa_berkas_asing(tmp_path):
    """addAll gagal seluruhnya bila satu berkas 404, dan CLI Vercel tidak mengunggah .gitignore, .env.local, dkk."""
    keluar = tmp_path / "dist-hp"
    keluar.mkdir()
    for nama in (".gitignore", ".env.local", "sisa.js"):
        (keluar / nama).write_text("x", encoding="utf-8")
    assert bangun_hp.main(["--keluar", str(keluar), "--force"]) == 0
    assert not {".gitignore", ".env.local", "sisa.js"} & set(isi_sw(keluar)[1])


def test_sw_tanpa_berkas_titik_dari_sumber(tmp_path, monkeypatch):
    """CLI Vercel tidak mengunggah .DS_Store dkk; kalau terdaftar, satu 404 menggagalkan seluruh penyimpanan."""
    web = web_tiruan(tmp_path)
    (web / ".DS_Store").write_bytes(b"x")
    (web / "model-hp" / ".gitignore").write_bytes(b"x")
    monkeypatch.setattr(bangun_hp, "SUMBER", web)
    keluar = tmp_path / "dist-hp"
    assert bangun_hp.main(["--keluar", str(keluar)]) == 0
    daftar = isi_sw(keluar)[1]
    assert "otak-config.js" in daftar
    assert not [n for n in daftar[1:] if any(b.startswith(".") for b in n.split("/"))], daftar


def test_vercel_json(dist):
    conf = json.loads((dist / "vercel.json").read_text(encoding="utf-8"))
    assert conf["framework"] is None and "buildCommand" not in conf
    aturan, sw = conf["headers"]
    assert sw == {"source": "/sw.js", "headers": [{"key": "Cache-Control", "value": "no-cache"}]}
    assert aturan["source"] == "/(.*)"
    assert {h["key"]: h["value"] for h in aturan["headers"]} == {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
    }
    assert conf["rewrites"] == [{"source": "/api/(.*)", "destination": "/api/index"}]
    # tanpa excludeFiles builder Python membungkus SEMUA berkas build, termasuk model, ke dalam fungsi
    assert conf["functions"] == {
        "api/index.py": {"maxDuration": 15, "includeFiles": "api/**", "excludeFiles": "{model-hp/**,fonts/**,ikon/**}"}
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
    [peringatan] = [b for b in keluaran.splitlines() if b.startswith("PERINGATAN")]
    assert not [n for n in TAMBAHAN if n in peringatan], peringatan


def test_model_belum_disiapkan_ditolak(tmp_path, monkeypatch):
    web = tmp_path / "web"
    web.mkdir()
    (web / "otak-config.js").write_bytes((WEB / "otak-config.js").read_bytes())
    monkeypatch.setattr(bangun_hp, "SUMBER", web)
    keluar = tmp_path / "dist-hp"

    assert bangun_hp.main(["--keluar", str(keluar)]) != 0
    assert not keluar.exists()
