"""Daftar kalimat tetap yang diucapkan app, untuk direkam sekali (suara seragam di semua HP).

Tidak ada kalimat yang diketik tangan di sini. Sumbernya kode itu sendiri:
  - peringatan objek: MesinLogika.buat_pesan dari src/web/logika.js (lewat Node) untuk setiap kelas kotak kedua otak
    (HP: src/web/model-hp/info.json, laptop: conf_kelas di src/server/config.yaml) x setiap posisi dan jarak yang
    dihasilkan tentukan_posisi / tentukan_jarak (disapu 0..1), hanya kombinasi yang lolos peringatan_aktif di
    hitung_bahaya. Hasil yang sama dihitung ulang dengan src/server/logika.py dan harus identik;
  - peringatan jalur: analisis_jalur dijalankan dengan mask buatan (seg kosong, tangga, jalan kendaraan, jalur kosong);
  - kalimat sistem app.js / server.js: literal di setiap panggilan ucapkan / ucapkanSistem, dan setiap baris
    KAMERA_GAGAL persis seperti yang diucapkan tampilkanKameraGagal;
  - Zanite: konstanta yang diucapkan zanite.js, dan kalimat tetap yang dikirim server (setiap self._balas di
    src/server/zanite.py, dibaca dengan ast). Jawaban model (Gemini/Groq) tidak.
ucap = lafalUcapan(teks) dari src/web/suara.js (teks yang benar-benar dibacakan TTS). Duplikat dibuang menurut ucap.

Setiap panggilan ucapan di app diperiksa: panggilan yang tidak dikenali skrip ini = galat (daftar harus diperbarui).

  venv\\Scripts\\python tools\\suara_kalimat.py
Menulis src/web/rekam-suara.json (sumber kebenaran, ter-commit; dibaca rekam-suara.html dan tools/potong_suara.py)
serta salinan lokal data/suara/kalimat.json (data/ diabaikan git).
"""
import ast
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import yaml

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "src" / "web"
SERVER = ROOT / "src" / "server"
KELUAR = ROOT / "data" / "suara" / "kalimat.json"
SALINAN = WEB / "rekam-suara.json"
GRUP = ("peringatan-objek", "peringatan-jalur", "sistem", "zanite")

# Dijalankan Node: logika.js asli, lafalUcapan asli dari suara.js, KAMERA_GAGAL asli dari app.js.
NODE = r"""
const fs = require("fs"), path = require("path"), vm = require("vm");
const [root, masukan] = process.argv.slice(1);
const { kelas, teksLain } = JSON.parse(fs.readFileSync(masukan, "utf8"));
const { MesinLogika } = require(path.join(root, "src/web/logika.js"));
const cfg = JSON.parse(fs.readFileSync(path.join(root, "src/web/logika-config.json"), "utf8"));
const info = JSON.parse(fs.readFileSync(path.join(root, "src/web/model-hp/info.json"), "utf8"));
const m = new MesinLogika(cfg);
const posisi = new Set(), jarak = new Set();
for (let i = 0; i <= 1000; i++) {
  const v = i / 1000;
  posisi.add(m.tentukan_posisi([v, 0, v, 1]));
  jarak.add(m.tentukan_jarak([0, 0, 1, v]));
}
const objek = [];
for (const k of kelas) for (const p of posisi) for (const j of jarak)
  if (m.hitung_bahaya(k, p, j).peringatan_aktif) objek.push(m.buat_pesan(k, p, j));
const nama = info.nama_kelas_seg;
const idDari = (n) => Number(Object.keys(nama).find((id) => nama[id] === n));
const penuh = (n) => ({ n: 1, h: 30, w: 30, data: new Uint8Array(900).fill(n) });
const jalur = [
  m.analisis_jalur(null, [], nama)[1],
  m.analisis_jalur(penuh(1), [idDari("tangga")], nama)[1],
  m.analisis_jalur(penuh(1), [idDari("jalan_kendaraan")], nama)[1],
  m.analisis_jalur(penuh(0), [idDari("jalur_jalan")], nama)[1],
].map((c) => c.pesan);
const app = fs.readFileSync(path.join(root, "src/web/app.js"), "utf8");
const blok = app.match(/const KAMERA_GAGAL = (\[[\s\S]*?\n\]);/);
if (!blok) throw new Error("KAMERA_GAGAL tidak ditemukan di app.js");
const kamera = vm.runInNewContext(blok[1]).map(([judul, detail]) => (detail ? judul + " " + detail : judul));
const suara = fs.readFileSync(path.join(root, "src/web/suara.js"), "utf8");
const fn = suara.match(/function lafalUcapan\(teks\) \{[\s\S]*?\n\}/);
if (!fn) throw new Error("lafalUcapan tidak ditemukan di suara.js");
const lafalUcapan = vm.runInNewContext("(" + fn[0] + ")");
const semua = [...objek, ...jalur, ...kamera, ...teksLain];
const lafal = Object.fromEntries(semua.map((t) => [t, lafalUcapan(t)]));
console.log(JSON.stringify({ posisi: [...posisi], jarak: [...jarak], objek, jalur, kamera, lafal }));
"""

PANGGIL = re.compile(r"\b(ucapkan|ucapkanSistem|ucapkanZ|ucapkanZanite)\(")


def baris(teks, pos):
    return teks.count("\n", 0, pos) + 1


def logika_python(kelas):
    """Hal yang sama dengan bagian NODE, memakai src/server/logika.py dan config.yaml (otak laptop)."""
    sys.path.insert(0, str(SERVER))
    from logika import MesinLogika

    cfg = yaml.safe_load((SERVER / "config.yaml").read_text(encoding="utf-8"))
    m = MesinLogika(cfg)
    posisi, jarak = {}, {}
    for i in range(1001):
        v = i / 1000
        posisi[m.tentukan_posisi([v, 0, v, 1])] = None
        jarak[m.tentukan_jarak([0, 0, 1, v])] = None
    objek = [
        m.buat_pesan(k, p, j) for k in kelas for p in posisi for j in jarak
        if m.hitung_bahaya(k, p, j)["peringatan_aktif"]
    ]
    info = json.loads((WEB / "model-hp" / "info.json").read_text(encoding="utf-8"))
    nama = {int(k): v for k, v in info["nama_kelas_seg"].items()}
    id_dari = {v: k for k, v in nama.items()}
    penuh = lambda n: np.full((1, 30, 30), n, dtype=np.uint8)
    jalur = [
        m.analisis_jalur(None, [], nama)[1],
        m.analisis_jalur(penuh(1), [id_dari["tangga"]], nama)[1],
        m.analisis_jalur(penuh(1), [id_dari["jalan_kendaraan"]], nama)[1],
        m.analisis_jalur(penuh(0), [id_dari["jalur_jalan"]], nama)[1],
    ]
    return list(posisi), list(jarak), objek, [c["pesan"] for c in jalur]


def konstanta_js(teks):
    """const NAMA = "..." di tingkat mana pun (string lurus saja)."""
    return {m[1]: m[2] for m in re.finditer(r'\bconst ([A-Z_]+) = "((?:[^"\\]|\\.)*)";', teks)}


def periksa_panggilan():
    """Setiap panggilan ucapan di app: (kalimat tetap [(grup, teks, sumber)], tetap TTS [(sumber, alasan)])."""
    tetap, tts = [], []
    zjs = (WEB / "zanite.js").read_text(encoding="utf-8")
    kz = konstanta_js(zjs)
    for nama in ("app.js", "server.js", "zanite.js", "suara.js"):
        isi = (WEB / nama).read_text(encoding="utf-8")
        for m in PANGGIL.finditer(isi):
            awal = isi.rfind("\n", 0, m.start()) + 1
            akhir = isi.find("\n", m.start())
            potong = isi[m.start():akhir]
            sumber = f"src/web/{nama}:{baris(isi, m.start())}"
            if re.match(r"\s*function\s*$", isi[awal:m.start()]) or isi[m.start() - 9:m.start()] == "function ":
                continue  # definisi
            if "//" in isi[awal:m.start()] or isi[awal:m.start()].lstrip().startswith("*"):
                continue  # komentar
            if lit := re.match(r'ucapkanSistem\("([^"]+)"\)', potong):
                tetap.append(("sistem", lit[1], sumber))
            elif lit := re.match(r'ucapkan\(\{ pesan: "([^"]+)", tingkat: \d', potong):
                tetap.append(("sistem", lit[1], sumber))
            elif potong.startswith("ucapkan(p);") and nama == "app.js":
                pass  # peringatan dari logika: dicakup bagian logika
            elif potong.startswith('ucapkanSistem(detail ? judul + " " + detail : judul);') and nama == "app.js":
                pass  # KAMERA_GAGAL: dicakup bagian NODE
            elif (k := re.match(r"ucapkanZ\(([A-Z_]+)\b", potong)) and k[1] in kz:
                tetap.append(("zanite", kz[k[1]], sumber))
            elif potong.startswith('ucapkanZ(jawaban.teks, "jawab")') and nama == "zanite.js":
                # jawaban: konstanta klien (teks: PESAN_X), kalimat tetap server, atau jawaban model
                for t in re.finditer(r"\{ teks: ([A-Z_]+),", zjs):
                    tetap.append(("zanite", kz[t[1]], f"src/web/zanite.js:{baris(zjs, t.start())}"))
                tts.append((sumber, "jawaban model Zanite (Gemini/Groq) dari server: teks bebas"))
                if mock := re.search(r"ambilJawabanZaniteMock\(\)\)\.jawaban", zjs):
                    tts.append((f"src/web/zanite.js:{baris(zjs, mock.start())}", "jawaban mode ?mock=1 (mock.js), hanya uji"))
            elif potong.startswith("ucapkanZanite(teks, label)") and nama == "zanite.js":
                pass  # pembungkus ucapkanZ
            else:
                raise SystemExit(f"Panggilan ucapan tidak dikenali di {sumber}: {potong.strip()}\nPerbarui tools/suara_kalimat.py.")
    return tetap, tts


def kalimat_server():
    """Kalimat tetap yang dikirim server Zanite: argumen ke-2 setiap self._balas(...) di zanite.py."""
    berkas = SERVER / "zanite.py"
    pohon = ast.parse(berkas.read_text(encoding="utf-8"))
    nilai = {
        t.id: n.value.value for n in pohon.body if isinstance(n, ast.Assign) and isinstance(n.value, ast.Constant)
        and isinstance(n.value.value, str) for t in n.targets if isinstance(t, ast.Name)
    }
    tetap, tts = [], []

    def ambil(simpul, sumber):
        if isinstance(simpul, ast.IfExp):
            ambil(simpul.body, sumber)
            ambil(simpul.orelse, sumber)
        elif isinstance(simpul, ast.Name) and simpul.id in nilai:
            tetap.append(("zanite", nilai[simpul.id], sumber))
        elif isinstance(simpul, ast.Constant) and isinstance(simpul.value, str):
            tetap.append(("zanite", simpul.value, sumber))
        else:
            tts.append((sumber, f"jawaban server bukan konstanta ({ast.unparse(simpul)})"))

    for n in ast.walk(pohon):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "_balas":
            ambil(n.args[1], f"src/server/zanite.py:{n.lineno}")
    return tetap, tts


def slug(teks):
    s = re.sub(r"[^a-z0-9]+", "-", teks.lower()).strip("-")
    return s[:60].rstrip("-")


def main():
    info = json.loads((WEB / "model-hp" / "info.json").read_text(encoding="utf-8"))
    cfg = yaml.safe_load((SERVER / "config.yaml").read_text(encoding="utf-8"))
    kelas_hp = list(info["nama_kelas_kotak"])
    kelas_laptop = list(cfg["conf_kelas"])
    kelas = kelas_hp + [k for k in kelas_laptop if k not in kelas_hp]

    lain, tts = periksa_panggilan()
    server, tts_server = kalimat_server()
    lain += server
    tts += tts_server

    import tempfile
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump({"kelas": kelas, "teksLain": [t for _, t, _ in lain]}, f)
    try:
        hasil = subprocess.run(["node", "-e", NODE, str(ROOT), f.name], capture_output=True, text=True, encoding="utf-8")
    finally:
        Path(f.name).unlink()
    if hasil.returncode:
        raise SystemExit("Node gagal:\n" + hasil.stderr)
    js = json.loads(hasil.stdout)

    posisi, jarak, objek_py, jalur_py = logika_python(kelas)
    if (posisi, jarak, objek_py, jalur_py) != (js["posisi"], js["jarak"], js["objek"], js["jalur"]):
        raise SystemExit("logika.js dan logika.py menghasilkan kalimat berbeda: periksa paritas dulu.")

    calon = (
        [("peringatan-objek", t, "logika: buat_pesan") for t in js["objek"]]
        + [("peringatan-jalur", t, "logika: analisis_jalur") for t in js["jalur"]]
        + [("sistem", t, "src/web/app.js: KAMERA_GAGAL") for t in js["kamera"]]
        + lain
    )
    per_ucap = {}
    for grup, teks, sumber in calon:
        ucap = js["lafal"][teks]
        if ucap not in per_ucap:
            per_ucap[ucap] = {"grup": grup, "teks": teks, "ucap": ucap}
    daftar = sorted(per_ucap.values(), key=lambda k: (GRUP.index(k["grup"]), k["ucap"]))
    for k in daftar:
        k["id"] = slug(k["ucap"])
    if len({k["id"] for k in daftar}) != len(daftar):
        raise SystemExit("id kembar sesudah slug")
    daftar = [{"id": k["id"], "grup": k["grup"], "teks": k["teks"], "ucap": k["ucap"]} for k in daftar]

    isi = (json.dumps(daftar, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    KELUAR.parent.mkdir(parents=True, exist_ok=True)
    KELUAR.write_bytes(isi)
    SALINAN.write_bytes(isi)

    print(f"Kelas kotak: HP {kelas_hp}; laptop (config.yaml) {kelas_laptop}")
    print(f"Posisi {js['posisi']}, jarak {js['jarak']} (disapu dari tentukan_posisi/tentukan_jarak); "
          "hanya kombinasi peringatan_aktif (tengah, atau dekat). JS = Python.")
    for g in GRUP:
        print(f"  {g:17s} {sum(k['grup'] == g for k in daftar)}")
    print(f"  {'TOTAL':17s} {len(daftar)}  ({sum(len(k['ucap']) for k in daftar)} karakter)")
    print("Tetap TTS (tidak bisa didaftar):")
    for sumber, alasan in tts:
        print(f"  {sumber}  {alasan}")
    print(f"Ditulis: {KELUAR.relative_to(ROOT)} dan {SALINAN.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
