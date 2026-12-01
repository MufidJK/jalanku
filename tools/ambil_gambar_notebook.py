"""Simpan gambar image/png dari output sel notebook yang SUDAH ada (notebook tidak dijalankan dan tidak diubah).

  venv\\Scripts\\python tools\\ambil_gambar_notebook.py notebooks\\01_dataset.ipynb 18 docs\\gambar\\kelas.png
  venv\\Scripts\\python tools\\ambil_gambar_notebook.py notebooks\\02_training.ipynb 25 keluar.png --gambar 1

cell = indeks sel (mulai 0, termasuk sel markdown). --gambar = urutan gambar PNG di antara output sel itu (mulai 0).
Menolak menimpa berkas yang sudah ada (pakai --force).
"""
import argparse
import base64
import json
import sys
from pathlib import Path


def ambil_png(notebook, cell, urutan=0):
    """Byte PNG ke-`urutan` di output sel `cell`. Melempar ValueError kalau tidak ada."""
    sel = json.loads(Path(notebook).read_text(encoding="utf-8"))["cells"]
    if not 0 <= cell < len(sel):
        raise ValueError(f"sel {cell} tidak ada (notebook punya {len(sel)} sel)")
    png = [o["data"]["image/png"] for o in sel[cell].get("outputs", []) if "image/png" in o.get("data", {})]
    if not 0 <= urutan < len(png):
        raise ValueError(f"sel {cell} punya {len(png)} gambar PNG, gambar ke-{urutan} tidak ada")
    data = png[urutan]
    return base64.b64decode("".join(data) if isinstance(data, list) else data)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("notebook")
    ap.add_argument("cell", type=int, help="indeks sel, mulai 0")
    ap.add_argument("keluar", help="berkas .png tujuan")
    ap.add_argument("--gambar", type=int, default=0, help="urutan gambar PNG di output sel, mulai 0")
    ap.add_argument("--force", action="store_true", help="timpa berkas yang sudah ada")
    args = ap.parse_args(argv)

    keluar = Path(args.keluar)
    if keluar.exists() and not args.force:
        print(f"Menolak menimpa {keluar} (pakai --force).", file=sys.stderr)
        return 1
    try:
        data = ambil_png(args.notebook, args.cell, args.gambar)
    except (OSError, ValueError, KeyError) as e:
        print(e, file=sys.stderr)
        return 1
    keluar.parent.mkdir(parents=True, exist_ok=True)
    keluar.write_bytes(data)
    print(f"Ditulis: {keluar} ({len(data) / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
