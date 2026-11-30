// Service worker mode HP. sw.js di dist-hp dibuat tools/bangun_hp.py dari berkas ini (jangan sunting sw.js).
// Seluruh build disimpan di satu cache berversi supaya deteksi dan peringatan jalan offline sesudah kunjungan pertama.
// Tanpa skipWaiting / clients.claim: halaman yang terbuka tetap memakai satu build utuh (info.json dan *.enc dari
// build yang sama); build baru dipakai sesudah semua tab ditutup.
"use strict";

const VERSI = "__VERSI__";
const DAFTAR = __DAFTAR__;
const AWALAN = "jalanku-";
const NAMA = AWALAN + VERSI;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(NAMA).then((c) => c.addAll(DAFTAR)));
});

// Hanya cache jalanku dari build lain yang dibuang.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((semua) =>
      Promise.all(semua.filter((n) => n.startsWith(AWALAN) && n !== NAMA).map((n) => caches.delete(n)))
    )
  );
});

// Hanya GET se-asal di luar /api/ yang dijawab dari cache build ini; sisanya tidak dicegat sama sekali.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(caches.match(req, { cacheName: NAMA, ignoreSearch: true }).then((r) => r || fetch(req)));
});
