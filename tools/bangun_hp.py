"""Bangun dist-hp: folder statis untuk deploy mode HP (Vercel), tanpa server JalanKu.

Isinya seluruh src/web disalin byte demi byte (termasuk model-hp: model dan onnxruntime-web),
kecuali otak-config.js yang bawaannya menjadi "hp" (?otak=laptop tetap bisa), ditambah
vercel.json. Siapkan src/web/model-hp dulu dengan tools/siapkan_model_web.py.

  venv\\Scripts\\python tools\\bangun_hp.py            # tulis (menolak menimpa)
  venv\\Scripts\\python tools\\bangun_hp.py --force    # timpa; tidak menghapus apa pun
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMBER = ROOT / "src" / "web"
TUJUAN = ROOT / "dist-hp"

# Baris otak-config.js yang membuat "laptop" jadi bawaan, dan penggantinya. Tiap pola harus cocok tepat sekali.
UBAHAN = (
    (r'^  akar\.JALANKU_OTAK = "laptop";', '  akar.JALANKU_OTAK = "hp";'),
    (r'get\("otak"\) === "hp"\)', 'get("otak") === "laptop")'),
    (r'^    akar\.JALANKU_OTAK = "hp";', '    akar.JALANKU_OTAK = "laptop";'),
)

# Semua berkas se-asal, jadi COEP require-corp aman; keduanya membuat halaman cross-origin isolated (utas wasm).
VERCEL = {
    "framework": None,
    "headers": [
        {
            "source": "/(.*)",
            "headers": [
                {"key": "Cross-Origin-Opener-Policy", "value": "same-origin"},
                {"key": "Cross-Origin-Embedder-Policy", "value": "require-corp"},
            ],
        }
    ],
}


def berkas(folder):
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


def model_bermasalah():
    """Nama berkas model/ort yang hilang atau tidak cocok dengan sha256 di model-hp/info.json."""
    model = SUMBER / "model-hp"
    try:
        info = json.loads((model / "info.json").read_text(encoding="utf-8"))
        daftar = {**info["sha256"], **{f"ort/{n}": h for n, h in info["ort"]["sha256"].items()}}
    except (OSError, ValueError, KeyError):
        return ["info.json"]
    return [
        n for n, h in daftar.items()
        if not (model / n).is_file() or hashlib.sha256((model / n).read_bytes()).hexdigest() != h
    ]


def bawaan_hp(isi):
    """Isi otak-config.js dengan bawaan "hp"; akhiran baris tidak diubah."""
    teks = isi.decode("utf-8")
    hasil = []
    for pola, pengganti in UBAHAN:
        cocok = list(re.finditer(pola, teks, re.MULTILINE))
        if len(cocok) != 1:
            raise ValueError(f"otak-config.js tidak dikenali: pola {pola!r} cocok {len(cocok)} kali")
        hasil.append((*cocok[0].span(), pengganti))
    for awal, akhir, pengganti in sorted(hasil, reverse=True):
        teks = teks[:awal] + pengganti + teks[akhir:]
    return teks.encode("utf-8")


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keluar", default=str(TUJUAN), help="folder tujuan")
    ap.add_argument("--force", action="store_true", help="timpa folder yang sudah ada")
    args = ap.parse_args(argv)

    keluar = Path(args.keluar)
    if keluar.exists() and any(keluar.iterdir()) and not args.force:
        print(f"Menolak menimpa {keluar} (pakai --force).", file=sys.stderr)
        return 1

    rusak = model_bermasalah()
    if rusak:
        print(f"model-hp belum siap ({', '.join(rusak)}). Jalankan tools/siapkan_model_web.py --force.", file=sys.stderr)
        return 1
    try:
        config = bawaan_hp((SUMBER / "otak-config.js").read_bytes())
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1

    isi = berkas(SUMBER)
    for nama in isi:
        (keluar / nama).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SUMBER / nama, keluar / nama)
    (keluar / "otak-config.js").write_bytes(config)
    (keluar / "vercel.json").write_bytes((json.dumps(VERCEL, indent=2) + "\n").encode("utf-8"))

    # .vercel = tautan proyek buatan CLI; berkas asing lain akan ikut ter-deploy, jadi disebut.
    asing = [n for n in berkas(keluar) if n not in (*isi, "vercel.json") and not n.startswith(".vercel/")]
    if asing:
        print(f"PERINGATAN: berkas di {keluar} yang bukan dari build ini (ikut ter-deploy): {', '.join(asing)}")

    ukuran = sum((keluar / n).stat().st_size for n in (*isi, "vercel.json"))
    print(f"Ditulis: {keluar} ({len(isi) + 1} berkas, {ukuran} byte)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
