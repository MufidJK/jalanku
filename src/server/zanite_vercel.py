"""Zanite untuk build online (Vercel): fungsi Python kecil, satu asal dengan halaman.

tools/bangun_hp.py menyalin berkas ini ke dist-hp/api/index.py, bersama zanite.py dan zanite-config.json
(bagian `zanite:` dari config.yaml). Semua pemeriksaan dan jawaban ada di zanite.py; di sini hanya rutenya.
Tidak ada deteksi di server: HP mengirim petunjuk deteksinya sendiri. Kunci hanya dari Environment Variables Vercel.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))    # zanite.py di sebelah berkas ini (src/server atau api/)

from fastapi import FastAPI, Header, Request  # noqa: E402

from zanite import buat_zanite_env  # noqa: E402


def baca_config(jalur=Path(__file__).with_name("zanite-config.json")):
    """Bagian zanite dari config; hilang atau rusak = None (nilai bawaan). Tidak melempar."""
    try:
        return json.loads(jalur.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def buat_app(bagian=None, env=None, penyedia=None):
    """env: pemetaan tempat kunci dibaca (bawaan os.environ). penyedia: mengganti penyedia yang dibuat (untuk tes)."""
    z = buat_zanite_env(bagian, env)
    if penyedia is not None:
        z.penyedia = penyedia
    app = FastAPI()

    @app.get("/api/status")
    async def status():
        return {"siap": True, "model": "hp", "versi_kontrak": 1, "zanite": bool(z.siap), "batas_laju": z.pembatas.nama}

    @app.post("/api/zanite")
    async def zanite_jawab(request: Request, x_sesi: str | None = Header(default=None, alias="X-Sesi")):
        return await z.tangani(request, x_sesi)

    @app.post("/api/zanite/log")
    async def zanite_log(request: Request):
        return await z.terima_log(request)          # selalu "mati": tidak ada folder log di Vercel

    return app


app = buat_app(baca_config())
