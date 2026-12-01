"""Potong rekaman suara TTS (dari src/web/rekam-suara.html) menjadi satu klip mp3 per kalimat.

Rekaman = 3 dtk diam, lalu setiap `ucap` di src/web/rekam-suara.json berurutan dengan 1,5 dtk diam di antaranya.
  1. audio diambil dengan ffmpeg (mono 44,1 kHz);
  2. bagian bicara dicari dari energi per 10 ms: bicara = di atas ambang (otomatis dari lantai derau dan puncak,
     atau --ambang-db); dua bagian yang dipisah diam < --diam-min-ms (bawaan 1000) dianggap satu kalimat, jadi jeda
     koma / titik di dalam kalimat tidak memotong, jeda 1,5 dtk antar kalimat memotong;
  3. jumlah bagian HARUS sama dengan jumlah kalimat. Kalau tidak: cetak jumlahnya, 10 terpanjang dan 10 terpendek,
     keluar dengan kode 2. Tidak pernah menebak atau menggabung diam-diam;
  4. keselarasan: durasi vs panjang ucap harus berkorelasi (Spearman >= 0,9) dan tidak ada klip yang menyimpang
     lebih dari 2,5x dari detik-per-karakter (median). Kalau tidak: cetak id yang bermasalah, keluar dengan kode 3;
  5. tiap klip dipotong ke bagian bicara + 60 ms, puncaknya disamakan (-1 dBFS), mono, mp3 64 kbps 44,1 kHz.
Menulis <keluar>/<id>.mp3 dan <keluar>/manifest.json = {versi, jumlah, klip: {ucap: "<id>.mp3"}}.

  venv\\Scripts\\python tools\\potong_suara.py rekaman.mp4
  venv\\Scripts\\python tools\\potong_suara.py rekaman.mp4 --mulai 2.5 --akhir 290   # buang bunyi di luar rentang
Menolak menimpa folder keluar yang sudah berisi (pakai --force); tidak pernah menghapus berkas.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
KALIMAT = ROOT / "src" / "web" / "rekam-suara.json"  # sumber kebenaran (ter-commit)
KELUAR = ROOT / "src" / "web" / "suara-rekaman"
SR = 44100
FRAME_MS = 10
PAD_MS = 60
MIN_BICARA_MS = 80          # bagian sependek ini = klik/letupan, bukan kalimat (dibuang, dan disebut)
PUNCAK_DBFS = -1.0
SPEARMAN_MIN = 0.9
RASIO_MAKS = 2.5
KODE_JUMLAH, KODE_SELARAS = 2, 3


def ffmpeg():
    exe = shutil.which("ffmpeg")
    if not exe:
        raise SystemExit("ffmpeg tidak ditemukan di PATH. Pasang dulu (tanya Mufid sebelum memasang apa pun).")
    return exe


def baca_audio(berkas, mulai=None, akhir=None):
    """Audio berkas -> float32 mono SR Hz. mulai/akhir (detik) membatasi rentang."""
    cmd = [ffmpeg(), "-v", "error", "-nostdin"]
    if mulai is not None:
        cmd += ["-ss", str(mulai)]
    if akhir is not None:
        cmd += ["-to", str(akhir)]
    cmd += ["-i", str(berkas), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    hasil = subprocess.run(cmd, capture_output=True)
    if hasil.returncode:
        raise SystemExit("ffmpeg gagal membaca " + str(berkas) + ":\n" + hasil.stderr.decode(errors="replace"))
    return np.frombuffer(hasil.stdout, dtype=np.float32)


def energi_db(x):
    n = SR * FRAME_MS // 1000
    k = len(x) // n
    if k == 0:
        return np.zeros(0)
    rms = np.sqrt(np.mean(x[: k * n].astype(np.float64).reshape(k, n) ** 2, axis=1))
    return 20 * np.log10(np.maximum(rms, 1e-5))   # lantai -100 dB


def ambang_otomatis(db):
    lantai = float(np.percentile(db, 10))
    puncak = float(np.percentile(db, 99))
    return max(lantai + 12, puncak - 40)


def cari_segmen(x, ambang_db=None, diam_min_ms=1000):
    """[(awal_s, akhir_s)] bagian bicara, ambang yang dipakai, dan jumlah bagian pendek yang dibuang."""
    db = energi_db(x)
    if len(db) == 0:
        return [], ambang_db, 0
    ambang = ambang_otomatis(db) if ambang_db is None else ambang_db
    suara = np.concatenate(([False], db > ambang, [False]))
    ubah = np.flatnonzero(suara[1:] != suara[:-1])
    runs = [[a, b] for a, b in zip(ubah[::2], ubah[1::2])]      # frame [a, b)
    gabung = []
    celah = diam_min_ms / FRAME_MS
    for r in runs:
        if gabung and r[0] - gabung[-1][1] < celah:
            gabung[-1][1] = r[1]
        else:
            gabung.append(r)
    dibuang = sum(1 for a, b in gabung if (b - a) * FRAME_MS < MIN_BICARA_MS)
    seg = [(a * FRAME_MS / 1000, b * FRAME_MS / 1000) for a, b in gabung if (b - a) * FRAME_MS >= MIN_BICARA_MS]
    return seg, ambang, dibuang


def peringkat(a):
    """Peringkat 1..n, seri = rata-rata (seperti scipy.stats.rankdata)."""
    a = np.asarray(a, dtype=float)
    r = np.empty(len(a))
    r[np.argsort(a, kind="mergesort")] = np.arange(1, len(a) + 1)
    _, inv = np.unique(a, return_inverse=True)
    return (np.bincount(inv, weights=r) / np.bincount(inv))[inv]


def spearman(a, b):
    ra, rb = peringkat(a), peringkat(b)
    if ra.std() == 0 or rb.std() == 0:
        return 0.0
    return float(np.corrcoef(ra, rb)[0, 1])


def periksa_selaras(durasi, panjang):
    """(rho, detik per karakter, [indeks yang menyimpang > RASIO_MAKS])."""
    d = np.asarray(durasi, dtype=float)
    n = np.asarray(panjang, dtype=float)
    dpk = float(np.median(d / n))
    rasio = d / (dpk * n)
    buruk = [i for i, r in enumerate(rasio) if r > RASIO_MAKS or r < 1 / RASIO_MAKS]
    return spearman(d, n), dpk, buruk


def jam(s):
    return f"{int(s // 60):d}:{s % 60:06.3f}"


def tulis_mp3(potongan, tujuan):
    sementara = tujuan.with_suffix(".tmp.mp3")
    cmd = [ffmpeg(), "-v", "error", "-nostdin", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
           "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "64k", "-ar", str(SR), "-ac", "1", str(sementara)]
    hasil = subprocess.run(cmd, input=potongan.astype("<f4").tobytes(), capture_output=True)
    if hasil.returncode:
        raise SystemExit("ffmpeg gagal menulis " + tujuan.name + ":\n" + hasil.stderr.decode(errors="replace"))
    os.replace(sementara, tujuan)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("rekaman", help="rekaman layar/audio (.mp4, .m4a, .wav, ...)")
    ap.add_argument("--kalimat", default=str(KALIMAT))
    ap.add_argument("--keluar", default=str(KELUAR))
    ap.add_argument("--ambang-db", type=float, default=None, help="ambang bicara dBFS (bawaan: otomatis)")
    ap.add_argument("--diam-min-ms", type=float, default=1000, help="diam terpendek yang memisah kalimat")
    ap.add_argument("--mulai", type=float, default=None, help="abaikan rekaman sebelum detik ini")
    ap.add_argument("--akhir", type=float, default=None, help="abaikan rekaman sesudah detik ini")
    ap.add_argument("--force", action="store_true", help="timpa klip di folder keluar yang sudah berisi")
    args = ap.parse_args(argv)

    kalimat = json.loads(Path(args.kalimat).read_text(encoding="utf-8"))
    keluar = Path(args.keluar)
    if keluar.exists() and any(keluar.iterdir()) and not args.force:
        print(f"Menolak menimpa {keluar} (sudah berisi; pakai --force).", file=sys.stderr)
        return 1

    x = baca_audio(args.rekaman, args.mulai, args.akhir)
    seg, ambang, dibuang = cari_segmen(x, args.ambang_db, args.diam_min_ms)
    geser = args.mulai or 0.0
    print(f"Audio {len(x) / SR:.1f} dtk, ambang {ambang:.1f} dBFS, diam minimal {args.diam_min_ms:.0f} ms: "
          f"{len(seg)} bagian bicara" + (f" ({dibuang} bunyi < {MIN_BICARA_MS} ms dibuang)" if dibuang else ""))

    if len(seg) != len(kalimat):
        print(f"GAGAL: {len(seg)} bagian, padahal kalimat {len(kalimat)}. Tidak ada yang ditulis.")
        urut = sorted(range(len(seg)), key=lambda i: seg[i][1] - seg[i][0])
        for judul, daftar in (("10 terpanjang", urut[::-1][:10]), ("10 terpendek", urut[:10])):
            print(f"  {judul}:")
            for i in daftar:
                a, b = seg[i]
                print(f"    #{i + 1:3d}  {jam(a + geser)} - {jam(b + geser)}  {b - a:6.2f} dtk")
        print("  Coba --mulai/--akhir untuk membuang bunyi di luar bacaan, atau --ambang-db / --diam-min-ms.")
        return KODE_JUMLAH

    durasi = [b - a for a, b in seg]
    panjang = [len(k["ucap"]) for k in kalimat]
    rho, dpk, buruk = periksa_selaras(durasi, panjang)
    print(f"Keselarasan: Spearman {rho:.3f} (min {SPEARMAN_MIN}), {dpk * 1000:.1f} ms per karakter")
    if rho < SPEARMAN_MIN or buruk:
        print("GAGAL: durasi klip tidak cocok dengan panjang kalimat. Tidak ada yang ditulis.")
        for i in buruk:
            print(f"  {kalimat[i]['id']}: {durasi[i]:.2f} dtk, diharapkan sekitar {dpk * panjang[i]:.2f} dtk "
                  f"({jam(seg[i][0] + geser)})")
        return KODE_SELARAS

    keluar.mkdir(parents=True, exist_ok=True)
    pad = PAD_MS / 1000
    target = 10 ** (PUNCAK_DBFS / 20)
    klip = {}
    for k, (a, b) in zip(kalimat, seg):
        potongan = x[max(0, int((a - pad) * SR)): min(len(x), int((b + pad) * SR))].astype(np.float64)
        puncak = float(np.max(np.abs(potongan)))
        if puncak > 0:
            potongan = potongan * (target / puncak)
        tulis_mp3(potongan, keluar / f"{k['id']}.mp3")
        klip[k["ucap"]] = f"{k['id']}.mp3"

    sidik = hashlib.sha256()
    for ucap in sorted(klip):
        sidik.update(ucap.encode("utf-8") + (keluar / klip[ucap]).read_bytes())
    manifest = {"versi": sidik.hexdigest()[:12], "jumlah": len(klip), "klip": klip}
    (keluar / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    asing = sorted(p.name for p in keluar.iterdir() if p.is_file() and p.name != "manifest.json"
                   and p.name not in klip.values())
    if asing:
        print(f"PERINGATAN: berkas lama di {keluar} yang bukan bagian manifest ini (tidak dihapus): {', '.join(asing)}")
    total = sum((keluar / n).stat().st_size for n in klip.values()) + (keluar / "manifest.json").stat().st_size
    print(f"Ditulis: {len(klip)} klip + manifest.json di {keluar}, total {total / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
