"""Tes batas laju bersama lewat Upstash Redis (PembatasRedis di zanite.py). Tanpa jaringan: Upstash palsu lewat
httpx.MockTransport, penyedia LLM lewat PenyediaPalsu.

    venv\\Scripts\\python tests\\zanite\\tes_redis.py

Kode keluar 0 = semua lulus. Format sama dengan tes_server.py.
"""
import asyncio
import base64
import io
import json
import logging
import os
import sys
import tempfile
import traceback
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVER = ROOT / "src" / "server"
sys.path.insert(0, str(SERVER))
sys.path.insert(0, str(Path(__file__).resolve().parent))

# Kunci sungguhan dari lingkungan pemakai tidak boleh dipakai tes (app tingkat modul dibuat saat impor).
for _nama in ("GEMINI_API_KEY", "GROQ_API_KEY", "KV_REST_API_URL", "KV_REST_API_TOKEN"):
    os.environ.pop(_nama, None)

import httpx  # noqa: E402
import yaml  # noqa: E402
from fastapi import FastAPI, Request  # noqa: E402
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
# Semua catatan modul logging (httpx mencatat URL tiap permintaan di tingkat INFO) masuk ke LOG juga.
logging.basicConfig(level=logging.DEBUG, stream=LOG, format="%(name)s %(message)s")

import zanite as Z  # noqa: E402
from palsu import PenyediaPalsu  # noqa: E402

CONFIG = yaml.safe_load(open(SERVER / "config.yaml", encoding="utf-8"))
URL_PALSU = "https://upstash-palsu.example"
TOKEN_PALSU = "TOKENRAHASIA456"
KUNCI_PALSU = "TESKUNCI123"
BARIS_GAGAL = "batas-laju: redis gagal, pakai memori"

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

class Jam:
    def __init__(self, t=1000.0):
        self.t = t

    def __call__(self):
        return self.t

    def maju(self, detik):
        self.t += detik


def utc(*bagian):
    return datetime(*bagian, tzinfo=timezone.utc).timestamp()


class UpstashPalsu:
    """Cukup untuk INCR, DECR, dan EXPIRE lewat /pipeline. mode: "ok" | "500" | "waktu-habis" | "bukan-json" |
    "galat-perintah" | "bentuk" | "putus". mode_batal: bila diisi, dipakai untuk pipeline DECR saja."""

    def __init__(self):
        self.mode = "ok"
        self.mode_batal = None
        self.tunda = 0
        self.nilai = {}
        self.permintaan = []

    async def __call__(self, request):
        self.permintaan.append(request)
        if self.tunda:
            await asyncio.sleep(self.tunda)
        perintah = json.loads(request.content)
        mode = self.mode_batal if self.mode_batal and perintah[0][0] == "DECR" else self.mode
        if mode == "500":
            return httpx.Response(500, text="rusak " + TOKEN_PALSU)
        if mode == "waktu-habis":
            raise httpx.ReadTimeout("waktu habis " + URL_PALSU, request=request)
        if mode == "putus":
            raise httpx.ConnectError("putus " + URL_PALSU, request=request)
        if mode == "bukan-json":
            return httpx.Response(200, text="<html>bukan json</html>")
        if mode == "bentuk":
            return httpx.Response(200, json={"result": 1})
        if mode == "galat-perintah":
            return httpx.Response(200, json=[{"error": "ERR " + TOKEN_PALSU} for _ in perintah])
        hasil = []
        for p in perintah:
            if p[0] in ("INCR", "DECR"):
                self.nilai[p[1]] = self.nilai.get(p[1], 0) + (1 if p[0] == "INCR" else -1)
                hasil.append({"result": self.nilai[p[1]]})
            else:
                hasil.append({"result": 1})
        return httpx.Response(200, json=hasil)


class Dunia:
    """Zanite seperti di Vercel (env berisi KV_*), dengan Upstash palsu dan jam palsu."""

    def __init__(self, waktu=None):
        env = {"KV_REST_API_URL": URL_PALSU, "KV_REST_API_TOKEN": TOKEN_PALSU, "GEMINI_API_KEY": KUNCI_PALSU}
        self.z = Z.buat_zanite_env(CONFIG["zanite"], env)
        self.penyedia = PenyediaPalsu()
        self.z.penyedia = self.penyedia
        self.upstash = UpstashPalsu()
        self.jam = Jam()
        self.waktu = Jam(waktu if waktu is not None else utc(2026, 12, 1, 3, 0, 5))   # 10:00:05 WIB
        self.pembatas = self.z.pembatas
        self.pembatas.jam, self.pembatas.waktu = self.jam, self.waktu
        self.pembatas.client = httpx.AsyncClient(transport=httpx.MockTransport(self.upstash))
        z = self.z
        app = FastAPI()

        @app.post("/api/zanite")
        async def jawab(request: Request):
            return await z.tangani(request)

        self.app = app

    async def tanya(self, ip="10.0.0.1", sesi="s1"):
        keluar = io.BytesIO()
        Image.new("RGB", (64, 48), (90, 120, 60)).save(keluar, "JPEG")
        isi = json.dumps({"teks": "jelaskan sekitar", "gambar": base64.b64encode(keluar.getvalue()).decode()})
        transport = httpx.ASGITransport(app=self.app, client=(ip, 5000))
        async with httpx.AsyncClient(transport=transport, base_url="http://tes") as k:
            return await k.post("/api/zanite", content=isi, headers={"Content-Type": "application/json", "X-Sesi": sesi})


def hasil(r):
    return r.status_code, r.json()["alasan"]


def tanpa_rahasia(ket):
    cek(TOKEN_PALSU not in LOG.semua(), f"{ket}: token muncul di log")
    cek("upstash-palsu" not in LOG.semua(), f"{ket}: URL muncul di log")


# ---------------------------------------------------------------- tes

async def tes_batas_per_ip():
    d = Dunia()
    h = [hasil(await d.tanya(sesi=f"a{i}")) for i in range(4)]
    r5 = await d.tanya(sesi="a5")
    lain = await d.tanya(ip="10.0.0.2", sesi="b1")
    cek(h == [(200, None)] * 4, f"per IP: 4 pertama {h}")
    cek(r5.status_code == 429 and r5.json() == {"jawaban": Z.TEKS_BATAS, "jenis": "batas", "alasan": "klien", "model": None},
        f"per IP: ke-5 {r5.status_code} {r5.text}")
    cek(lain.status_code == 200, f"per IP: IP lain ikut kena {lain.status_code}")
    d.waktu.maju(60)                                   # menit baru
    r6 = await d.tanya(sesi="a6")
    cek(r6.status_code == 200, f"per IP: menit baru tidak pulih {r6.text}")
    cek(len(d.penyedia.panggilan) == 6, f"per IP: penyedia dipanggil {len(d.penyedia.panggilan)}x")
    cek("jenis=batas penjaga=klien" in LOG.semua(), "per IP: log penolakan hilang")


async def tes_batas_global():
    d = Dunia()
    h = [hasil(await d.tanya(ip=f"10.0.1.{i}", sesi=f"g{i}")) for i in range(11)]
    cek(h == [(200, None)] * 10 + [(429, "global")], f"global: {h}")
    d.waktu.maju(60)
    r = await d.tanya(ip="10.0.1.99", sesi="g99")
    cek(r.status_code == 200, f"global: menit baru tidak pulih {r.text}")


async def tes_batas_harian():
    d = Dunia(utc(2026, 11, 30, 17, 0, 0))             # 00:00 WIB 1 Des
    ditolak = []
    for i in range(200):
        alasan = await d.pembatas.minta(f"10.1.{i // 100}.{i % 100}", f"h{i}")
        d.pembatas.lepas(f"h{i}")
        if alasan:
            ditolak.append((i, alasan))
        d.waktu.maju(60)                               # tiap panggilan di menit baru
    cek(not ditolak, f"harian: 200 pertama ditolak {ditolak[:3]}")
    r = await d.tanya(sesi="h200")
    cek(r.status_code == 429 and r.json() == {"jawaban": Z.TEKS_BATAS_HARI, "jenis": "batas", "alasan": "hari", "model": None},
        f"harian: ke-201 {r.status_code} {r.text}")
    d.waktu.t = utc(2026, 12, 1, 17, 0, 0)             # 00:00 WIB 2 Des
    r = await d.tanya(sesi="h201")
    cek(r.status_code == 200, f"harian: hari baru (WIB) tidak pulih {r.text}")


MENIT, HARI = "jalanku:zanite:global:202612011000", "jalanku:zanite:hari:20261201"    # jam bawaan Dunia (10:00 WIB)
IP = "jalanku:zanite:ip:{}:202612011000"
BATALKAN = [["DECR", MENIT], ["DECR", HARI]]


async def tes_ditolak_tidak_menguras_kuota():
    d = Dunia()
    h, panggilan = [], []
    for i in range(20):
        sebelum = len(d.upstash.permintaan)
        h.append(hasil(await d.tanya(sesi=f"t{i}")))
        panggilan.append([json.loads(p.content) for p in d.upstash.permintaan[sebelum:]])
    cek(h == [(200, None)] * 4 + [(429, "klien")] * 16, f"kuras: {h}")
    n = d.upstash.nilai
    cek((n[IP.format("10.0.0.1")], n[MENIT], n[HARI]) == (20, 4, 4), f"kuras: ip/global/hari {n}")
    cek([len(p) for p in panggilan] == [1] * 4 + [2] * 16, f"kuras: panggilan per permintaan {[len(p) for p in panggilan]}")
    cek(all(p[1] == BATALKAN for p in panggilan[4:]), f"kuras: isi pembatalan {panggilan[4][1:]}")
    cek((await d.tanya(ip="10.0.0.2", sesi="lain")).status_code == 200, "kuras: IP lain ikut terhalang")


async def tes_tolak_global_dan_hari_dibatalkan():
    d = Dunia()
    for i in range(10):
        await d.tanya(ip=f"10.0.1.{i}", sesi=f"g{i}")
    cek(hasil(await d.tanya(ip="10.0.1.50", sesi="g50")) == (429, "global"), "global: persiapan ditolak")
    n = d.upstash.nilai
    cek((n[IP.format("10.0.1.50")], n[MENIT], n[HARI]) == (1, 10, 10), f"global ditolak: ip/global/hari {n}")

    d = Dunia()
    d.pembatas.per_hari_global = 1
    await d.tanya(sesi="h1")
    cek(hasil(await d.tanya(ip="10.0.0.2", sesi="h2")) == (429, "hari"), "hari: persiapan ditolak")
    cek((d.upstash.nilai[MENIT], d.upstash.nilai[HARI]) == (1, 1), f"hari ditolak: global/hari {d.upstash.nilai}")


async def tes_pembatalan_memakai_kunci_yang_sama():
    d = Dunia(utc(2026, 12, 1, 3, 0, 59))
    d.pembatas.per_menit_klien = 0

    async def ganti_menit(request):
        r = await d.upstash(request)
        d.waktu.t = utc(2026, 12, 1, 3, 1, 0)         # menit berganti selagi menunggu Redis
        return r

    d.pembatas.client = httpx.AsyncClient(transport=httpx.MockTransport(ganti_menit))
    await d.tanya()
    cek(json.loads(d.upstash.permintaan[-1].content) == BATALKAN, f"batal: kunci {d.upstash.permintaan[-1].content!r}")


async def tes_pembatalan_gagal():
    for mode, jenis in (("500", "HTTPStatusError"), ("waktu-habis", "ReadTimeout"),
                        ("bukan-json", "JSONDecodeError"), ("galat-perintah", "KeyError")):
        d = Dunia()
        d.pembatas.per_menit_klien = 1
        d.upstash.mode_batal = mode
        await d.tanya(sesi="b0")
        awal = len(LOG.semua())
        r = [await d.tanya(sesi="b1"), await d.tanya(sesi="b1")]
        baris = [x for x in LOG.semua()[awal:].splitlines() if "redis" in x]
        cek([hasil(x) for x in r] == [(429, "klien")] * 2 and r[0].json()["jawaban"] == Z.TEKS_BATAS,
            f"batal {mode}: jawaban berubah {[x.text for x in r]}")
        cek(len(d.upstash.permintaan) == 5, f"batal {mode}: diulang atau hilang ({len(d.upstash.permintaan)} panggilan)")
        cek(baris == [f"[JalanKu] Zanite batas-laju: redis gagal membatalkan hitungan ({jenis})"], f"batal {mode}: log {baris}")
        d.pembatas.per_menit_klien = 100
        cek((await d.tanya(sesi="b1")).status_code == 200, f"batal {mode}: sesi tertahan")
        tanpa_rahasia(f"batal {mode}")


async def tes_urutan_alasan():
    d = Dunia()
    d.pembatas.per_menit_klien, d.pembatas.per_menit_global, d.pembatas.per_hari_global = 1, 1, 1
    await d.tanya(sesi="u1")
    cek(hasil(await d.tanya(sesi="u2")) == (429, "klien"), "urutan: klien didahulukan")
    cek(hasil(await d.tanya(ip="10.0.0.2", sesi="u3")) == (429, "global"), "urutan: lalu global")
    d.waktu.maju(60)
    cek(hasil(await d.tanya(ip="10.0.0.3", sesi="u4")) == (429, "hari"), "urutan: lalu hari")


async def tes_kunci_dan_expire():
    d = Dunia(utc(2026, 11, 30, 18, 30, 59))           # 01:30:59 WIB 1 Des, walau di UTC masih 30 Nov
    r = await d.tanya(ip="203.0.113.7")
    cek(r.status_code == 200 and len(d.upstash.permintaan) == 1, f"kunci: {r.status_code}, {len(d.upstash.permintaan)} panggilan")
    p = d.upstash.permintaan[0]
    cek(p.method == "POST" and str(p.url) == URL_PALSU + "/pipeline", f"kunci: {p.method} {p.url}")
    cek(p.headers["authorization"] == "Bearer " + TOKEN_PALSU, "kunci: header Authorization")
    cek(p.extensions["timeout"] == {"connect": 0.8, "read": 0.8, "write": 0.8, "pool": 0.8}, f"kunci: timeout {p.extensions['timeout']}")
    ip, menit, hari = ("jalanku:zanite:ip:203.0.113.7:202612010130", "jalanku:zanite:global:202612010130",
                       "jalanku:zanite:hari:20261201")
    harap = [["INCR", ip], ["EXPIRE", ip, 120], ["INCR", menit], ["EXPIRE", menit, 120], ["INCR", hari], ["EXPIRE", hari, 172800]]
    cek(json.loads(p.content) == harap, f"kunci: pipeline {p.content!r}")
    d.waktu.t = utc(2026, 11, 30, 16, 59, 59)          # 23:59:59 WIB 30 Nov
    await d.tanya(sesi="s2")
    cek(json.loads(d.upstash.permintaan[-1].content)[4] == ["INCR", "jalanku:zanite:hari:20261130"], "kunci: batas hari WIB")


async def tes_url_berakhiran_garis_miring():
    d = Dunia()
    p = Z.PembatasRedis(URL_PALSU + "/", TOKEN_PALSU, 4, 10, 200)
    p.client = d.pembatas.client
    await p.minta("10.0.0.1", "s")
    cek(str(d.upstash.permintaan[-1].url) == URL_PALSU + "/pipeline", f"garis miring: {d.upstash.permintaan[-1].url}")


async def tes_satu_per_sesi():
    d = Dunia()
    d.upstash.tunda = 0.05                             # dua permintaan datang selagi Redis belum menjawab
    a, b = await asyncio.gather(d.tanya(sesi="sama"), d.tanya(sesi="sama"))
    cek(sorted([hasil(a), hasil(b)], key=str) == [(200, None), (429, "sesi")], f"sesi: {hasil(a)} {hasil(b)}")
    cek(len(d.upstash.permintaan) == 1, f"sesi: yang ditolak ikut menghitung di Redis ({len(d.upstash.permintaan)})")
    d.upstash.tunda = 0
    cek((await d.tanya(sesi="sama")).status_code == 200, "sesi: tidak dilepas sesudah selesai")

    # ditolak Redis atau dibatalkan di tengah panggilan: sesi tidak tertahan
    d.pembatas.per_menit_klien = 0
    cek(hasil(await d.tanya(sesi="x")) == (429, "klien"), "sesi: persiapan ditolak")
    d.pembatas.per_menit_klien = 100
    cek((await d.tanya(sesi="x")).status_code == 200, "sesi: tertahan sesudah ditolak Redis")
    d.upstash.tunda = 5
    tugas = asyncio.ensure_future(d.pembatas.minta("10.0.0.1", "batal"))
    await asyncio.sleep(0.02)
    tugas.cancel()
    await asyncio.gather(tugas, return_exceptions=True)
    d.upstash.tunda = 0
    cek(await d.pembatas.minta("10.0.0.1", "batal") is None, "sesi: tertahan sesudah dibatalkan")


async def tes_cadangan_memori():
    for mode, jenis in (("500", "HTTPStatusError"), ("waktu-habis", "ReadTimeout"), ("putus", "ConnectError"),
                        ("bukan-json", "JSONDecodeError"), ("bentuk", "KeyError"), ("galat-perintah", "KeyError")):
        d = Dunia()
        d.upstash.mode = mode
        awal = len(LOG.semua())
        h = [hasil(await d.tanya(sesi=f"c{i}")) for i in range(5)]
        baris = [x for x in LOG.semua()[awal:].splitlines() if "redis" in x]
        cek(h == [(200, None)] * 4 + [(429, "klien")], f"cadangan {mode}: batas memori {h}")
        cek(len(d.penyedia.panggilan) == 4, f"cadangan {mode}: penyedia {len(d.penyedia.panggilan)}x")
        cek(len(d.upstash.permintaan) == 5, f"cadangan {mode}: Redis tetap dicoba tiap permintaan ({len(d.upstash.permintaan)})")
        cek(baris == [f"[JalanKu] Zanite {BARIS_GAGAL} ({jenis})"], f"cadangan {mode}: log {baris}")
        tanpa_rahasia(f"cadangan {mode}")


async def tes_cadangan_sesi_dan_pulih():
    d = Dunia()
    d.upstash.mode, d.upstash.tunda = "500", 0.05
    a, b = await asyncio.gather(d.tanya(sesi="sama"), d.tanya(sesi="sama"))
    cek(sorted([hasil(a), hasil(b)], key=str) == [(200, None), (429, "sesi")], f"cadangan sesi: {hasil(a)} {hasil(b)}")
    d.upstash.tunda = 0
    cek((await d.tanya(sesi="sama")).status_code == 200, "cadangan sesi: tidak dilepas")
    d.upstash.mode = "ok"
    d.upstash.nilai.clear()
    h = [hasil(await d.tanya(ip="10.0.0.9", sesi=f"p{i}")) for i in range(5)]
    cek(h == [(200, None)] * 4 + [(429, "klien")] and d.upstash.nilai, f"pulih: kembali ke Redis {h}")


async def tes_env_memilih_pembatas():
    import zanite_vercel

    async def status(env):
        app = zanite_vercel.buat_app(CONFIG["zanite"], env=env)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://tes") as k:
            return (await k.get("/api/status")).json()

    kasus = [
        ({}, "memori"),
        ({"KV_REST_API_URL": URL_PALSU}, "memori"),
        ({"KV_REST_API_TOKEN": TOKEN_PALSU}, "memori"),
        ({"KV_REST_API_URL": " ", "KV_REST_API_TOKEN": TOKEN_PALSU}, "memori"),
        ({"KV_REST_API_URL": URL_PALSU, "KV_REST_API_TOKEN": TOKEN_PALSU}, "redis"),
    ]
    for kv, harap in kasus:
        env = dict(kv, GEMINI_API_KEY=KUNCI_PALSU)
        s = await status(env)
        cek(s == {"siap": True, "model": "hp", "versi_kontrak": 1, "zanite": True, "batas_laju": harap},
            f"env {sorted(kv)}: status {s}")
        cek("KV_REST_API_TOKEN" not in env, f"env {sorted(kv)}: token tertinggal di env")
        z = Z.buat_zanite_env(CONFIG["zanite"], dict(kv, GEMINI_API_KEY=KUNCI_PALSU))
        cek(type(z.pembatas) is (Z.PembatasRedis if harap == "redis" else Z.PembatasLaju), f"env {sorted(kv)}: {type(z.pembatas)}")
        teks = repr(z.pembatas) + str(vars(z))
        cek(TOKEN_PALSU not in teks and "upstash-palsu" not in teks, f"env {sorted(kv)}: rahasia di repr/vars {teks}")
    p = Z.buat_zanite_env(CONFIG["zanite"], {"KV_REST_API_URL": URL_PALSU, "KV_REST_API_TOKEN": TOKEN_PALSU,
                                             "GEMINI_API_KEY": KUNCI_PALSU}).pembatas
    cek((p.per_menit_klien, p.per_menit_global, p.per_hari_global) == (4, 10, 200), "env: batas dari Pengaturan")


async def tes_laptop_tetap_memori():
    os.environ["KV_REST_API_URL"], os.environ["KV_REST_API_TOKEN"] = URL_PALSU, TOKEN_PALSU
    try:
        with tempfile.TemporaryDirectory() as tmp:
            z = Z.buat_zanite(CONFIG, tmp)
            cek(type(z.pembatas) is Z.PembatasLaju, f"laptop: {type(z.pembatas)}")
            cek(os.environ.get("KV_REST_API_TOKEN") == TOKEN_PALSU, "laptop: env KV disentuh")
            Z.atur_berkas_log(None)
    finally:
        os.environ.pop("KV_REST_API_URL", None)
        os.environ.pop("KV_REST_API_TOKEN", None)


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
    tanpa_rahasia("seluruh tes")
    cek(KUNCI_PALSU not in LOG.semua(), "kunci palsu muncul di log seluruh tes")
    print(f"\nzanite redis: {len(daftar)} tes, {total - gagal}/{total} pemeriksaan lulus", file=ASLI, flush=True)
    print("semua lulus" if not gagal else f"GAGAL {gagal}: {daftar_gagal}", file=ASLI, flush=True)
    return 1 if gagal else 0


if __name__ == "__main__":
    sys.exit(main_tes())
