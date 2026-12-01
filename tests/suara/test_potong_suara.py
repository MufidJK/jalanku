"""Uji tools/potong_suara.py dengan rekaman sintetis (nada dengan jeda yang diketahui). Butuh ffmpeg di PATH.
  venv\\Scripts\\python -m pytest tests/suara -v
"""
import json
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import potong_suara  # noqa: E402

pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg tidak ada")

SR = 44100
DPK = 0.065      # detik per karakter, kira-kira TTS id-ID rate 1
KALIMAT = [
    "Lanjut.",
    "Sebentar.",
    "Jalur terhalang",
    "Model bermasalah",
    "Tangga di depan",
    "Pilar di depan, dekat",
    "Tanaman pot di kiri, dekat",
    "Area kendaraan, hati-hati",
    "Mode suara aktif. Tekan lama dua detik untuk keluar.",
    "Iya, ada yang bisa saya bantu?",
    "Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu tekan Mulai lagi.",
    "Maaf, saya belum bisa menjelaskan sekarang. Ikuti peringatan JalanKu dan hati-hati.",
]


def daftar_kalimat(teks):
    return [{"id": f"k{i:02d}", "grup": "uji", "teks": t, "ucap": t} for i, t in enumerate(teks)]


def nada(detik, frek=220.0, amp=0.3):
    t = np.arange(int(detik * SR)) / SR
    return (amp * np.sin(2 * np.pi * frek * t) * (1 + 0.3 * np.sin(2 * np.pi * 3 * t))).astype(np.float32)


def diam(detik):
    return np.zeros(int(detik * SR), dtype=np.float32)


def ucapan(teks, skala=1.0):
    """Nada sepanjang teks; jeda 350 ms di setiap koma dan 650 ms di setiap titik di dalam kalimat (tidak boleh memotong)."""
    bagian, potong = [], [p for p in teks.replace(". ", ".|").replace(", ", ",|").split("|")]
    for i, p in enumerate(potong):
        bagian.append(nada(len(p) * DPK * skala, frek=180 + 15 * (i % 5)))
        if i < len(potong) - 1:
            bagian.append(diam(0.65 if p.endswith(".") else 0.35))
    return np.concatenate(bagian)


def rekaman(teks, skala=None, jeda=1.5, derau=True, ekor=2.0):
    skala = skala or {}
    bagian = [diam(3.0)]
    for i, t in enumerate(teks):
        bagian.append(ucapan(t, skala.get(i, 1.0)))
        bagian.append(diam(jeda))
    bagian.append(diam(ekor))
    x = np.concatenate(bagian)
    if derau:
        x = x + np.random.default_rng(1).normal(0, 10 ** (-70 / 20), len(x)).astype(np.float32)
    return x


def tulis_wav(x, berkas):
    with wave.open(str(berkas), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    return berkas


def siapkan(tmp_path, teks, x):
    k = tmp_path / "kalimat.json"
    k.write_text(json.dumps(daftar_kalimat(teks)), encoding="utf-8")
    return [str(tulis_wav(x, tmp_path / "rekaman.wav")), "--kalimat", str(k), "--keluar", str(tmp_path / "klip")]


def durasi_mp3(berkas):
    keluar = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(berkas)],
                            capture_output=True, text=True)
    return float(keluar.stdout)


def puncak_mp3(berkas):
    x = potong_suara.baca_audio(berkas)
    return 20 * np.log10(np.max(np.abs(x)))


def test_berhasil_satu_klip_per_kalimat(tmp_path, capsys):
    argv = siapkan(tmp_path, KALIMAT, rekaman(KALIMAT))
    assert potong_suara.main(argv) == 0
    klip = tmp_path / "klip"
    manifest = json.loads((klip / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["jumlah"] == len(KALIMAT)
    assert manifest["klip"] == {t: f"k{i:02d}.mp3" for i, t in enumerate(KALIMAT)}
    assert len(manifest["versi"]) == 12
    for i, t in enumerate(KALIMAT):
        harap = ucapan(t).size / SR + 2 * potong_suara.PAD_MS / 1000
        d = durasi_mp3(klip / f"k{i:02d}.mp3")
        assert abs(d - harap) < 0.12, (t, d, harap)      # jeda koma/titik di dalam kalimat ikut, tidak memotong
    puncak = [puncak_mp3(klip / f"k{i:02d}.mp3") for i in range(len(KALIMAT))]
    assert max(puncak) - min(puncak) < 0.5 and abs(np.mean(puncak) - potong_suara.PUNCAK_DBFS) < 0.6
    keluar = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels,bit_rate",
                             "-of", "json", str(klip / "k00.mp3")], capture_output=True, text=True)
    s = json.loads(keluar.stdout)["streams"][0]
    assert (s["sample_rate"], s["channels"], s["bit_rate"]) == ("44100", 1, "64000")
    assert "total" in capsys.readouterr().out


def test_kalimat_asli_utuh(tmp_path):
    """Seluruh src/web/rekam-suara.json lolos pemeriksaan jumlah dan keselarasan bila rekamannya rapi."""
    asli = json.loads((ROOT / "src" / "web" / "rekam-suara.json").read_text(encoding="utf-8"))
    teks = [k["ucap"] for k in asli]
    x = rekaman(teks)
    seg, _, _ = potong_suara.cari_segmen(x)
    assert len(seg) == len(teks)
    rho, _, buruk = potong_suara.periksa_selaras([b - a for a, b in seg], [len(t) for t in teks])
    assert rho >= potong_suara.SPEARMAN_MIN and buruk == []


def test_jumlah_salah_gagal_tanpa_menulis(tmp_path, capsys):
    argv = siapkan(tmp_path, KALIMAT, rekaman(KALIMAT[:-1]))   # satu kalimat tidak terucap
    assert potong_suara.main(argv) == potong_suara.KODE_JUMLAH
    out = capsys.readouterr().out
    assert f"{len(KALIMAT) - 1} bagian, padahal kalimat {len(KALIMAT)}" in out
    assert "10 terpanjang" in out and "10 terpendek" in out
    assert out.split("10 terpanjang:")[1].split("10 terpendek")[0].count("dtk") == 10
    assert not (tmp_path / "klip").exists()


def test_bunyi_tambahan_gagal(tmp_path, capsys):
    """Bunyi asing (mis. suara sentuh) jadi bagian tambahan: ditolak, tidak dibuang diam-diam."""
    x = rekaman(KALIMAT, ekor=0.5)
    x = np.concatenate([x, nada(0.3, frek=1000), diam(2.0)])
    argv = siapkan(tmp_path, KALIMAT, x)
    assert potong_suara.main(argv) == potong_suara.KODE_JUMLAH
    assert f"{len(KALIMAT) + 1} bagian" in capsys.readouterr().out
    # rentang --akhir membuang bunyi itu dengan sengaja
    akhir = rekaman(KALIMAT, ekor=0.5).size / SR
    assert potong_suara.main([*argv, "--akhir", str(akhir)]) == 0


def test_jeda_kalimat_lebih_pendek_dari_diam_min_menggabung_dan_gagal(tmp_path, capsys):
    argv = siapkan(tmp_path, KALIMAT, rekaman(KALIMAT, jeda=0.8))
    assert potong_suara.main(argv) == potong_suara.KODE_JUMLAH


def test_salah_urut_gagal_spearman(tmp_path, capsys):
    teks = sorted(KALIMAT, key=len)
    x = rekaman(teks[::-1])                     # jumlah benar, urutan terbalik
    argv = siapkan(tmp_path, teks, x)
    assert potong_suara.main(argv) == potong_suara.KODE_SELARAS
    out = capsys.readouterr().out
    assert "GAGAL: durasi klip" in out
    assert not (tmp_path / "klip").exists()


def test_satu_klip_menyimpang_gagal_dengan_id(tmp_path, capsys):
    i = KALIMAT.index("Jalur terhalang")
    argv = siapkan(tmp_path, KALIMAT, rekaman(KALIMAT, skala={i: 3.2}))
    assert potong_suara.main(argv) == potong_suara.KODE_SELARAS
    out = capsys.readouterr().out
    baris = [b for b in out.splitlines() if b.startswith("  k")]
    assert baris and all(b.startswith(f"  k{i:02d}:") for b in baris), out


def test_menolak_menimpa_tanpa_force(tmp_path, capsys):
    argv = siapkan(tmp_path, KALIMAT, rekaman(KALIMAT))
    (tmp_path / "klip").mkdir()
    (tmp_path / "klip" / "lama.mp3").write_bytes(b"x")
    assert potong_suara.main(argv) == 1
    assert potong_suara.main([*argv, "--force"]) == 0
    assert (tmp_path / "klip" / "lama.mp3").read_bytes() == b"x"     # tidak pernah menghapus
    assert "lama.mp3" in capsys.readouterr().out


def test_spearman_dan_peringkat_seri():
    assert potong_suara.peringkat([10, 20, 20, 30]).tolist() == [1, 2.5, 2.5, 4]
    assert potong_suara.spearman([1, 2, 3, 4], [10, 20, 30, 40]) == pytest.approx(1.0)
    assert potong_suara.spearman([1, 2, 3, 4], [40, 30, 20, 10]) == pytest.approx(-1.0)
