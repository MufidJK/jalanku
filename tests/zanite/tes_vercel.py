"""Tes fungsi Zanite untuk Vercel (src/server/zanite_vercel.py). Tanpa jaringan dan tanpa server laptop (main.py).

    venv\\Scripts\\python tests\\zanite\\tes_vercel.py

Kode keluar 0 = semua lulus. Format sama dengan tes_server.py.
"""
import asyncio
import base64
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "src" / "server"
sys.path.insert(0, str(SERVER))
sys.path.insert(0, str(Path(__file__).resolve().parent))

# Kunci sungguhan dari lingkungan pemakai tidak boleh dipakai tes (app tingkat modul dibuat saat impor).
for _nama in ("GEMINI_API_KEY", "GROQ_API_KEY"):
    os.environ.pop(_nama, None)

import httpx  # noqa: E402
import yaml  # noqa: E402
from PIL import Image  # noqa: E402

ASLI = sys.__stdout__


class Tangkap:
    def __init__(self):
        self.teks = []

    def write(self, s):
        self.teks.append(s)
        return len(s)

    def flush(self):
        pass

    def semua(self):
        return "".join(self.teks)


LOG = Tangkap()
sys.stdout = LOG

CONFIG = yaml.safe_load(open(SERVER / "config.yaml", encoding="utf-8"))["zanite"]
KUNCI_PALSU = "TESKUNCI123"
ASAL = "https://jalanku-id.vercel.app"

total = 0
gagal = 0
daftar_gagal = []


def cek(kondisi, ket=""):
    global total, gagal
    total += 1
    if not kondisi:
        gagal += 1
        daftar_gagal.append(ket)
        print("GAGAL:", ket, file=ASLI, flush=True)


# ---------------------------------------------------------------- alat bantu

def modul():
    import zanite_vercel
    return zanite_vercel


def klien(app):
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app, client=("10.0.0.1", 5000)), base_url=ASAL)


def badan(**extra):
    keluar = io.BytesIO()
    Image.new("RGB", (64, 48), (90, 120, 60)).save(keluar, "JPEG")
    return json.dumps(dict({"teks": "jelaskan sekitar", "gambar": base64.b64encode(keluar.getvalue()).decode()}, **extra))


async def tanya(k, header=None, **extra):
    h = {"Content-Type": "application/json", "X-Sesi": "v1"}
    h.update(header or {})
    return await k.post("/api/zanite", content=badan(**extra), headers=h)


# ---------------------------------------------------------------- tes

async def tes_vercel_status():
    app = modul().buat_app(CONFIG, env={"GEMINI_API_KEY": KUNCI_PALSU})
    async with klien(app) as k:
        r = await k.get("/api/status")
    cek(r.status_code == 200 and r.json() == {"siap": True, "model": "hp", "versi_kontrak": 1, "zanite": True, "batas_laju": "memori"}, f"status: {r.status_code} {r.text}")
    cek(KUNCI_PALSU not in r.text, "status: kunci bocor")


async def tes_vercel_tanpa_kunci():
    app = modul().buat_app(CONFIG, env={})
    async with klien(app) as k:
        s = await k.get("/api/status")
        r = await tanya(k)
    cek(s.status_code == 200 and s.json()["zanite"] is False, f"tanpa kunci: status {s.status_code} {s.text}")
    cek(r.status_code == 200 and r.json()["jenis"] == "mati", f"tanpa kunci: jawab {r.status_code} {r.text}")


async def tes_vercel_jawab():
    from palsu import PenyediaPalsu
    palsu = PenyediaPalsu()
    app = modul().buat_app(CONFIG, env={}, penyedia=palsu)
    deteksi = {"objek": [{"kelas": "pohon", "posisi": "kiri", "jarak": "dekat"}], "peringatan": None}
    async with klien(app) as k:
        r = await tanya(k, deteksi=deteksi)
    cek(r.status_code == 200 and r.json()["jenis"] == "jawaban", f"jawab: {r.status_code} {r.text}")
    cek(len(palsu.panggilan) == 1 and "- pohon, kiri, dekat" in palsu.panggilan[0][1], f"jawab: deteksi HP tidak sampai ke prompt {palsu.panggilan[-1:]}")


async def tes_vercel_origin():
    from palsu import PenyediaPalsu
    palsu = PenyediaPalsu()
    app = modul().buat_app(CONFIG, env={}, penyedia=palsu)
    async with klien(app) as k:
        asing = await tanya(k, header={"Origin": "https://jahat.example"})
        sama = await tanya(k, header={"Origin": ASAL})
    cek(asing.status_code == 403 and asing.json()["alasan"] == "origin", f"origin asing: {asing.status_code} {asing.text}")
    cek(sama.status_code == 200 and len(palsu.panggilan) == 1, f"origin sama: {sama.status_code}, panggilan {len(palsu.panggilan)}")
    cek("access-control-allow-origin" not in sama.headers, "origin: ada header CORS")


def potret():
    """Berkas yang bisa ditulisi Zanite di repo: data/zanite (log) dan src (di samping kode)."""
    return {
        str(p): (p.stat().st_size, p.stat().st_mtime_ns)
        for akar in (ROOT / "data" / "zanite", ROOT / "src")
        for p in akar.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts
    }


async def tes_vercel_log_mati():
    app = modul().buat_app(CONFIG, env={"GEMINI_API_KEY": KUNCI_PALSU})
    sebelum = potret()
    isi = json.dumps({"dari": 1, "kepala": "KEPALA", "baris": ["MARKERLOGVERCEL"]})
    async with klien(app) as k:
        r = await k.post("/api/zanite/log?sesi=v1", content=isi, headers={"Content-Type": "text/plain"})
    cek(r.status_code == 200 and r.json() == {"ok": False, "alasan": "mati"}, f"log: {r.status_code} {r.text}")
    cek(potret() == sebelum, "log: ada berkas ditulis di repo")
    cek("MARKERLOGVERCEL" not in LOG.semua(), "log: badan tercetak")


async def tes_vercel_import_tanpa_config():
    """Salinan zanite_vercel.py di folder lain, seperti di dist-hp/api: config-nya dibaca dari sebelahnya."""
    kasus = [
        (None, True, "config hilang: bawaan"),
        ("{ rusak", True, "config rusak: bawaan"),
        (json.dumps(dict(CONFIG, aktif=False)), False, "config di sebelah berkas dibaca"),
    ]
    for i, (config, harap, ket) in enumerate(kasus):
        with tempfile.TemporaryDirectory() as tmp:
            salinan = Path(tmp) / "index.py"
            shutil.copyfile(SERVER / "zanite_vercel.py", salinan)
            if config is not None:
                (Path(tmp) / "zanite-config.json").write_text(config, encoding="utf-8")
            os.environ["GEMINI_API_KEY"] = KUNCI_PALSU
            try:
                spec = importlib.util.spec_from_file_location(f"index_tes_{i}", salinan)
                m = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(m)
                async with klien(m.app) as k:
                    r = await k.get("/api/status")
                cek(r.status_code == 200 and r.json()["zanite"] is harap, f"{ket}: {r.status_code} {r.text}")
                # nonaktif: kunci tidak dibaca sama sekali (sama seperti buat_zanite)
                cek(("GEMINI_API_KEY" not in os.environ) is harap, f"{ket}: pencabutan kunci dari os.environ")
            finally:
                os.environ.pop("GEMINI_API_KEY", None)
                while tmp in sys.path:
                    sys.path.remove(tmp)


# ---------------------------------------------------------------- jalankan

def main_tes():
    daftar = [(n, f) for n, f in sorted(globals().items()) if n.startswith("tes_") and callable(f)]
    for nama, f in daftar:
        mulai = total
        try:
            asyncio.run(f())
        except Exception:
            global gagal
            gagal += 1
            daftar_gagal.append(nama)
            print(f"GALAT di {nama}:\n{traceback.format_exc()}", file=ASLI, flush=True)
        print(f"  {nama}: {total - mulai} pemeriksaan", file=ASLI, flush=True)
    cek(KUNCI_PALSU not in LOG.semua(), "kunci palsu muncul di log seluruh tes")
    print(f"\nzanite vercel: {len(daftar)} tes, {total - gagal}/{total} pemeriksaan lulus", file=ASLI, flush=True)
    print("semua lulus" if not gagal else f"GAGAL {gagal}: {daftar_gagal}", file=ASLI, flush=True)
    return 1 if gagal else 0


if __name__ == "__main__":
    sys.exit(main_tes())
