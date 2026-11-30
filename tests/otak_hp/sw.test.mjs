// Uji service worker mode HP (tools/sw_templat.js, diisi seperti di tools/bangun_hp.py), dengan self/caches/fetch tiruan.
//   node --test tests/otak_hp/sw.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ASAL = "https://jalanku-id.vercel.app";
const DAFTAR = ["./", "app.js", "index.html", "model-hp/info.json", "model-hp/kotak.onnx.enc"];
const NAMA = "jalanku-abc123def456";

function pasang(cacheAwal = {}) {
  const gudang = new Map(Object.entries(cacheAwal).map(([n, isi]) => [n, new Map(Object.entries(isi))]));
  const catatan = [];
  const pendengar = {};
  const penuh = (u) => new URL(u, ASAL + "/").href;
  const tanpaCari = (u) => u.split("?")[0];
  const caches = {
    open: async (nama) => {
      if (!gudang.has(nama)) gudang.set(nama, new Map());
      return {
        addAll: async (daftar) => {
          for (const u of daftar) gudang.get(nama).set(penuh(u), `${nama}:${u}`);
        },
      };
    },
    keys: async () => [...gudang.keys()],
    delete: async (nama) => gudang.delete(nama),
    // seperti CacheStorage.match: semua cache menurut urutan dibuat, kecuali cacheName disebut
    match: async (req, { ignoreSearch, cacheName } = {}) => {
      const kunci = (u) => (ignoreSearch ? tanpaCari(u) : u);
      for (const [nama, isi] of gudang) {
        if (cacheName && nama !== cacheName) continue;
        for (const [url, balasan] of isi) if (kunci(url) === kunci(req.url)) return balasan;
      }
      return undefined;
    },
  };
  const self = {
    location: new URL(ASAL + "/sw.js"),
    addEventListener: (jenis, f) => (pendengar[jenis] = f),
    skipWaiting: () => catatan.push("skipWaiting"),
    clients: { claim: () => catatan.push("claim") },
  };
  const fetch = async (req) => {
    catatan.push("jaringan:" + req.url);
    return "dari-jaringan";
  };
  const kode = readFileSync(new URL("../../tools/sw_templat.js", import.meta.url), "utf8")
    .replace("__VERSI__", NAMA.slice("jalanku-".length))
    .replace("__DAFTAR__", JSON.stringify(DAFTAR));
  vm.runInContext(kode, vm.createContext({ self, caches, fetch, URL }));

  const siklusHidup = async (jenis) => {
    let tunggu;
    pendengar[jenis]({ waitUntil: (p) => (tunggu = p) });
    await tunggu;
  };
  // balasan service worker, atau undefined bila tidak dicegat (browser mengambil sendiri)
  const minta = async (jalur, method = "GET") => {
    let balasan;
    pendengar.fetch({ request: { url: penuh(jalur), method }, respondWith: (p) => (balasan = p) });
    return balasan === undefined ? undefined : await balasan;
  };
  return { gudang, catatan, siklusHidup, minta, penuh };
}

test("install: persis DAFTAR di cache berversi, tanpa skipWaiting", async () => {
  const sw = pasang();
  await sw.siklusHidup("install");
  assert.deepEqual([...sw.gudang.keys()], [NAMA]);
  assert.deepEqual([...sw.gudang.get(NAMA).keys()], DAFTAR.map(sw.penuh));
  assert.deepEqual(sw.catatan, []);
});

test("activate: cache jalanku lama dibuang, cache lain dibiarkan, tanpa clients.claim", async () => {
  const sw = pasang({ "jalanku-lama": {}, "lain-cache": {}, [NAMA]: {} });
  await sw.siklusHidup("activate");
  assert.deepEqual([...sw.gudang.keys()].sort(), [NAMA, "lain-cache"].sort());
  assert.deepEqual(sw.catatan, []);
});

test("fetch: GET se-asal dari cache build ini, juga dengan ?debug=1, tanpa jaringan", async () => {
  const sw = pasang();
  await sw.siklusHidup("install");
  assert.equal(await sw.minta("/?debug=1"), `${NAMA}:./`);
  assert.equal(await sw.minta("/"), `${NAMA}:./`);
  assert.equal(await sw.minta("/model-hp/info.json"), `${NAMA}:model-hp/info.json`);
  assert.deepEqual(sw.catatan, []);
});

test("fetch: /api/, selain GET, dan asal lain tidak dicegat", async () => {
  const sw = pasang();
  await sw.siklusHidup("install");
  for (const [jalur, method] of [
    ["/api/status", "GET"],
    ["/api/zanite", "POST"],
    ["/api/zanite/log?sesi=a", "POST"],
    ["/app.js", "POST"],
    ["/app.js", "HEAD"],
    ["https://lain.example/app.js", "GET"],
  ]) {
    assert.equal(await sw.minta(jalur, method), undefined, method + " " + jalur);
  }
  assert.deepEqual(sw.catatan, []);
});

test("fetch: tidak ada di cache -> jaringan", async () => {
  const sw = pasang();
  await sw.siklusHidup("install");
  assert.equal(await sw.minta("/tidak-ada.js"), "dari-jaringan");
  assert.deepEqual(sw.catatan, ["jaringan:" + ASAL + "/tidak-ada.js"]);
});

test("fetch: cache build lain tidak pernah dipakai (info.json lama tidak bercampur dengan *.enc baru)", async () => {
  const sw = pasang({ "jalanku-lama": { [ASAL + "/model-hp/info.json"]: "kunci-lama" } });
  await sw.siklusHidup("install");
  assert.equal(await sw.minta("/model-hp/info.json"), `${NAMA}:model-hp/info.json`);
});
