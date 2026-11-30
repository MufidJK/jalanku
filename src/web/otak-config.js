/*
 * JalanKu - pemilih "otak" deteksi: "laptop" (server, bawaan) atau "hp" (di browser, otak-hp.js).
 * ?otak=hp = paksaan untuk pengembangan. Build online (Plan 2) hanya mengganti berkas ini.
 * Harus dimuat paling awal.
 *
 * globalThis: JALANKU_OTAK, pilihOtak, awalanInfo.  module.exports (uji di Node): pilihOtak, awalanInfo.
 */
(function (akar) {
  "use strict";

  const pilihOtak = (cfg) => (cfg === "hp" ? "hp" : "laptop");
  // Penanda di pil info teknis, hanya untuk otak HP dengan ?debug=1; selain itu tanpa penanda.
  const awalanInfo = (otak, debug) => (otak === "hp" && debug === true ? "HP | " : "");

  akar.JALANKU_OTAK = "laptop";
  if (akar.location && new URLSearchParams(akar.location.search).get("otak") === "hp") {
    akar.JALANKU_OTAK = "hp";
  }
  akar.pilihOtak = pilihOtak;
  akar.awalanInfo = awalanInfo;
  if (typeof module !== "undefined" && module.exports) module.exports = { pilihOtak, awalanInfo };
})(typeof globalThis !== "undefined" ? globalThis : this);
