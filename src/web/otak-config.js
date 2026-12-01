/*
 * JalanKu - pemilih "otak" deteksi: "laptop" (server, bawaan) atau "hp" (di browser, otak-hp.js).
 * ?otak=hp = paksaan untuk pengembangan. Build online (Plan 2) hanya mengganti berkas ini.
 * Harus dimuat paling awal.
 *
 * globalThis: JALANKU_OTAK, pilihOtak, awalanInfo, barisWaktuHp.
 * module.exports (uji di Node): pilihOtak, awalanInfo, barisWaktuHp.
 */
(function (akar) {
  "use strict";

  const pilihOtak = (cfg) => (cfg === "hp" ? "hp" : "laptop");
  // Penanda di pil info teknis, hanya untuk otak HP dengan ?debug=1; selain itu tanpa penanda.
  const awalanInfo = (otak, debug) => (otak === "hp" && debug === true ? "HP | " : "");
  // Baris tambahan pil info, hanya dengan ?debug=1: median waktu per tahap (balasan.waktu_hp dari otak-hp.js),
  // dibulatkan ke ms. Tanpa debug atau tanpa waktu_hp: "" (pil tidak berubah).
  function barisWaktuHp(debug, waktu) {
    if (debug !== true || !waktu) return "";
    const m = (t) => Math.round(waktu.median[t]);
    return `${waktu.backend} ${waktu.w}x${waktu.h} | ambil ${m("ambil")} pra ${m("pra")} kotak ${m("kotak")} ` +
      `seg ${m("seg")} dekode ${m("dekode")} logika ${m("logika")} | total ${m("total")} ms`;
  }

  akar.JALANKU_OTAK = "laptop";
  if (akar.location && new URLSearchParams(akar.location.search).get("otak") === "hp") {
    akar.JALANKU_OTAK = "hp";
  }
  akar.pilihOtak = pilihOtak;
  akar.awalanInfo = awalanInfo;
  akar.barisWaktuHp = barisWaktuHp;
  if (typeof module !== "undefined" && module.exports) module.exports = { pilihOtak, awalanInfo, barisWaktuHp };
})(typeof globalThis !== "undefined" ? globalThis : this);
