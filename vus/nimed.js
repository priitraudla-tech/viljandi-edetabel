// Nimede võrdlus ja mängijate nimekirja lugemine kleebitud tekstist (brauser ja server).

import { norm } from "./core.js";

// "Kask  Märt" → "kask mart": täpitähed, sidekriips ja sõnade järjekord ei loe.
const lihtne = (s) => norm(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .split(" ").sort().join(" ");

function kaugus(a, b) {
  let rida = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const uus = [i];
    for (let j = 1; j <= b.length; j++)
      uus[j] = Math.min(rida[j] + 1, uus[j - 1] + 1, rida[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    rida = uus;
  }
  return rida[b.length];
}

// Sama nimi ka siis, kui täpitähed või järjekord erinevad või üks täht on vale.
export const sarnane = (a, b) => kaugus(lihtne(a), lihtne(b)) <= 1;

// Edetabeli nimi, mida kirjutaja ilmselt mõtles. Täpne vaste või vasteta nimi → null.
export function lahimNimi(nimi, nimed) {
  const n = lihtne(nimi);
  if (n.length < 5 || nimed.some((x) => norm(x) === norm(nimi))) return null;
  const parim = nimed.map((x) => ({ x, k: kaugus(n, lihtne(x)) })).sort((a, b) => a.k - b.k)[0];
  return parim && parim.k <= 2 ? parim.x : null;
}

const MEIL = /[^\s@,;<>"'()|]+@[^\s@,;<>"'()|]+\.[^\s@,;<>"'()|]{2,}/;
const TEL = /\+?\d[\d ()-]{5,}\d/;

// Üks mängija rea kohta, veerud vabas järjekorras: "Mart Kask; mart@x.ee; 5551234",
// "Mart Kask <mart@x.ee>", Excelist kleebitud read. Meiliprogrammi aadressirida
// ("A B <a@x.ee>, C D <c@x.ee>") jagatakse komadest.
export function loeMangijad(sisend) {
  const read = String(sisend || "").split(/\r?\n/).flatMap((r) =>
    ((r.match(new RegExp(MEIL, "g")) || []).length > 1 ? r.split(/[,;](?=[^,;]*@)/) : [r]));
  const mangijad = [], vead = [];
  for (const toores of read) {
    const rida = toores.trim();
    if (!rida) continue;
    const email = (rida.match(MEIL)?.[0] || "").toLowerCase();
    const ilma = email ? rida.replace(MEIL, ";") : rida;
    const telefon = (ilma.match(TEL)?.[0] || "").trim();
    const nimi = (telefon ? ilma.replace(telefon, ";") : ilma).replace(/^\s*\d+[.)]?\s+/, "").replace(/[<>"()|\t;,]+/g, " ").replace(/\s+/g, " ").trim();
    if (/^(nimi|mängija)\b/i.test(nimi) && !email) continue;
    if (!nimi.includes(" ") || nimi.includes("@")) vead.push(rida.slice(0, 80));
    else mangijad.push({ nimi: nimi.slice(0, 60), email, telefon });
  }
  return { mangijad, vead };
}
