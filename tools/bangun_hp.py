"""Bangun dist-hp: folder statis untuk deploy mode HP (Vercel), tanpa server JalanKu.

Isinya seluruh src/web disalin byte demi byte (termasuk model-hp/ort: onnxruntime-web),
kecuali otak-config.js yang bawaannya menjadi "hp" (?otak=laptop tetap bisa), ditambah
vercel.json dan fungsi Python Zanite: api/index.py (src/server/zanite_vercel.py), api/zanite.py,
api/zanite-config.json (bagian zanite: dari config.yaml), requirements.txt, dan .python-version.
Kunci LLM tidak ikut: diisi sebagai Environment Variables di Vercel.
sw.js (dari tools/sw_templat.js) menyimpan seluruh berkas halaman build ini untuk dipakai offline.
Siapkan src/web/model-hp dulu dengan tools/siapkan_model_web.py.

Model tidak disalin polos: kotak.onnx dan seg.onnx dienkripsi AES-256-GCM menjadi *.onnx.enc
dengan kunci baru tiap build. Kunci dan IV hanya ditulis ke model-hp/info.json di folder tujuan.
Kunci itu ikut ter-deploy (browser memerlukannya), jadi ini menghalangi unduhan langsung,
bukan orang yang sengaja membongkar halaman.

  venv\\Scripts\\python tools\\bangun_hp.py            # tulis (menolak menimpa)
  venv\\Scripts\\python tools\\bangun_hp.py --force    # timpa; tidak menghapus apa pun
"""
import argparse
import base64
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path

import yaml
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parents[1]
SUMBER = ROOT / "src" / "web"
SERVER = ROOT / "src" / "server"
TUJUAN = ROOT / "dist-hp"
MODEL = ("kotak.onnx", "seg.onnx")  # dienkripsi; berkas ORT tidak
# yang diimpor zanite.py + zanite_vercel.py; versinya sama dengan venv
SYARAT = ("fastapi==0.163.1", "pillow==12.3.0", "google-genai==3.6.1", "httpx==0.28.1")
PYTHON_VERCEL = "3.12"
SW_TEMPLAT = ROOT / "tools" / "sw_templat.js"
# bukan berkas halaman, tidak disimpan service worker (api/ juga tidak)
BUKAN_PRECACHE = ("vercel.json", "requirements.txt", ".python-version")
# alat rekam suara (tools/suara_kalimat.py): hanya dibuka lewat server laptop, tidak ikut build
BUKAN_BUILD = ("rekam-suara.html", "rekam-suara.json")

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
        },
        # build baru harus segera terlihat: browser selalu memeriksa ulang sw.js
        {"source": "/sw.js", "headers": [{"key": "Cache-Control", "value": "no-cache"}]},
    ],
    # semua /api/* ke satu fungsi. Builder Python membungkus semua berkas build ke dalam fungsi (includeFiles tidak
    # dibacanya), jadi model dan aset halaman dikeluarkan supaya fungsi kecil dan cepat bangun
    "rewrites": [{"source": "/api/(.*)", "destination": "/api/index"}],
    "functions": {
        "api/index.py": {"maxDuration": 15, "includeFiles": "api/**", "excludeFiles": "{model-hp/**,fonts/**,ikon/**}"}
    },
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


def klip_hilang():
    """Klip suara rekaman yang disebut suara-rekaman/manifest.json tetapi tidak ada. Tanpa manifest: [] (app pakai TTS).
    Klip dan manifest ikut build seperti berkas lain, jadi juga masuk daftar simpan sw.js."""
    manifest = SUMBER / "suara-rekaman" / "manifest.json"
    if not manifest.is_file():
        return []
    try:
        klip = json.loads(manifest.read_text(encoding="utf-8"))["klip"]
    except (ValueError, KeyError):
        return ["manifest.json"]
    return sorted(n for n in klip.values() if not (manifest.parent / n).is_file())


def enkripsi_model(model):
    """AES-256-GCM dengan kunci baru: ({nama.enc: sandi + tag}, info.json yang memuat kunci dan IV)."""
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    kunci = AESGCM.generate_key(bit_length=256)
    iv = {n: os.urandom(12) for n in MODEL}
    sandi = {f"{n}.enc": AESGCM(kunci).encrypt(iv[n], (model / n).read_bytes(), None) for n in MODEL}
    info = json.loads((model / "info.json").read_text(encoding="utf-8"))
    info["terenkripsi"] = True
    info["enkripsi"] = {"algoritma": "AES-256-GCM", "kunci": b64(kunci), "iv": {n: b64(v) for n, v in iv.items()}}
    return sandi, info


def berkas_fungsi():
    """{nama di dist-hp: isi} untuk fungsi Python Zanite. zanite.py disalin byte demi byte: satu sumber kode."""
    zanite = yaml.safe_load((SERVER / "config.yaml").read_text(encoding="utf-8"))["zanite"]
    return {
        "api/index.py": (SERVER / "zanite_vercel.py").read_bytes(),
        "api/zanite.py": (SERVER / "zanite.py").read_bytes(),
        "api/zanite-config.json": (json.dumps(zanite, indent=2) + "\n").encode("utf-8"),
        "requirements.txt": "".join(f"{b}\n" for b in SYARAT).encode("utf-8"),
        ".python-version": f"{PYTHON_VERCEL}\n".encode("utf-8"),
    }


def isi_sw(keluar, nama_berkas):
    """sw.js untuk build di `keluar`. Daftar simpan = berkas halaman yang ditulis build ini (bukan semua isi folder:
    berkas seperti .gitignore tidak diunggah Vercel, dan satu 404 menggagalkan seluruh penyimpanan). Versi = sidik
    nama + isi berkas itu."""
    daftar = sorted(
        n for n in nama_berkas
        if n not in BUKAN_PRECACHE and not n.startswith("api/") and not any(b.startswith(".") for b in n.split("/"))
    )
    sidik = hashlib.sha256()
    for n in daftar:
        sidik.update(n.encode("utf-8") + (keluar / n).read_bytes())
    teks = SW_TEMPLAT.read_text(encoding="utf-8")
    teks = teks.replace("__VERSI__", sidik.hexdigest()[:12]).replace("__DAFTAR__", json.dumps(["./", *daftar]))
    return teks.encode("utf-8")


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
    # kunci hanya boleh jatuh di tempat yang diabaikan git
    penuh = keluar.resolve()
    if penuh.is_relative_to(ROOT) and not penuh.is_relative_to(ROOT / "dist-hp"):
        print(f"Menolak menulis ke {keluar}: di dalam repo hanya dist-hp/ yang diabaikan git.", file=sys.stderr)
        return 1
    if keluar.exists() and any(keluar.iterdir()) and not args.force:
        print(f"Menolak menimpa {keluar} (pakai --force).", file=sys.stderr)
        return 1
    polos = [n for n in berkas(keluar) if n.lower().endswith(".onnx")]
    if polos:
        print(f"Menolak: model polos masih ada di {keluar}: {', '.join(polos)}. Hapus dulu.", file=sys.stderr)
        return 1

    rusak = model_bermasalah()
    if rusak:
        print(f"model-hp belum siap ({', '.join(rusak)}). Jalankan tools/siapkan_model_web.py --force.", file=sys.stderr)
        return 1
    hilang = klip_hilang()
    if hilang:
        print(f"suara-rekaman/manifest.json menyebut klip yang tidak ada: {', '.join(hilang)}", file=sys.stderr)
        return 1
    try:
        config = bawaan_hp((SUMBER / "otak-config.js").read_bytes())
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1

    fungsi = berkas_fungsi()
    sandi, info = enkripsi_model(SUMBER / "model-hp")
    isi = [n for n in berkas(SUMBER) if not n.lower().endswith(".onnx") and n not in BUKAN_BUILD]  # tidak ada model polos
    for nama in isi:
        (keluar / nama).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SUMBER / nama, keluar / nama)
    for nama, data in sandi.items():
        (keluar / "model-hp" / nama).write_bytes(data)
    (keluar / "model-hp" / "info.json").write_bytes((json.dumps(info, indent=2) + "\n").encode("utf-8"))
    (keluar / "otak-config.js").write_bytes(config)
    (keluar / "vercel.json").write_bytes((json.dumps(VERCEL, indent=2) + "\n").encode("utf-8"))
    for nama, data in fungsi.items():
        (keluar / nama).parent.mkdir(parents=True, exist_ok=True)
        (keluar / nama).write_bytes(data)

    hasil = (*isi, *(f"model-hp/{n}" for n in sandi), "vercel.json", *fungsi)
    (keluar / "sw.js").write_bytes(isi_sw(keluar, hasil))     # terakhir: sidiknya atas berkas yang sudah ditulis
    hasil = (*hasil, "sw.js")

    # .vercel = tautan proyek buatan CLI; berkas asing lain akan ikut ter-deploy, jadi disebut.
    asing = [n for n in berkas(keluar) if n not in hasil and not n.startswith(".vercel/")]
    if asing:
        print(f"PERINGATAN: berkas di {keluar} yang bukan dari build ini (ikut ter-deploy): {', '.join(asing)}")

    ukuran = sum((keluar / n).stat().st_size for n in hasil)
    print(f"Ditulis: {keluar} ({len(hasil)} berkas, {ukuran} byte)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
