// VÜS etapi Exceli koond kodulehe kujundusega (tume taust, laimiroheline rõhk).
// Puhas JavaScript: ExcelJS antakse argumendina, et sama kood töötaks brauseris
// (vus/vendor/exceljs.min.js) ja Node'i testides.

import { FORMAADID } from "./core.js";
import { TYYBID } from "./tulemused.js";

// Kodulehe värvid (style.css :root), ARGB.
const V = {
  bg: "FF10120F",
  pind: "FF1B1E18",
  soe: "FF25291F",
  tekst: "FFF6F5EE",
  tekst2: "FFD5D7CC",
  tekst3: "FFB6B9AC",
  piir: "FF3D4136",
  rohk: "FFD3FC67",
  rohkTume: "FF1C2510",
  esile: "FF2D3420",
  hoiatus: "FFF2C76B",
};
const KIRI = "Inter";
const MONO = "JetBrains Mono";
const VEERGE = 30; // nii palju veerge värvitakse tumedaks, et leht ei paistaks valgena

const taidis = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const font = (o = {}) => ({ name: KIRI, size: 11, color: { argb: V.tekst }, ...o });
const joon = { style: "thin", color: { argb: V.piir } };
const alumine = { bottom: joon };

// ISO aeg → Exceli kuupäev Tallinna kellaajas (Excel ei tunne ajavööndeid).
const TALLINN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Tallinn", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
export function tallinnaKp(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  const o = Object.fromEntries(TALLINN.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
  return new Date(Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second));
}
const paev = (kp) => (/^\d{4}-\d{2}-\d{2}$/.test(kp || "") ? new Date(`${kp}T00:00:00Z`) : null);
const kpTekst = (kp) => { const [y, m, d] = String(kp).split("-"); return `${Number(d)}.${Number(m)}.${y}`; };
const kellaks = (algus, slot, pikkus) => {
  const [h, m] = String(algus).split(":").map(Number);
  const min = h * 60 + m + slot * pikkus;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
};

export const koondiNimi = (e) =>
  `VUS_${e.kuupaev}_${String(e.nimi || "etapp").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}.xlsx`;

function uusLeht(wb, nimi, laiused, { pais = 0, rist = false } = {}) {
  const ws = wb.addWorksheet(nimi, {
    properties: { tabColor: { argb: V.rohk }, defaultRowHeight: 18 },
    views: [{ showGridLines: false, state: pais ? "frozen" : "normal", ySplit: pais, zoomScale: 110 }],
    pageSetup: {
      paperSize: 9, orientation: rist ? "landscape" : "portrait",
      fitToPage: true, fitToWidth: 1, fitToHeight: 0, blackAndWhite: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
    headerFooter: { oddFooter: "&L&8VÜS · Viljandi tennis&R&8&P / &N" },
  });
  // Tume taust kogu nähtavale alale: veeru stiil kehtib ka tühjadele lahtritele.
  ws.columns = Array.from({ length: VEERGE }, (_, i) => ({
    width: laiused[i] ?? 4,
    style: { fill: taidis(V.bg), font: font() },
  }));
  return ws;
}

// Pikk tekst üle mitme veeru (ühendatud lahter, murdub ridadele).
function pikk(ws, rida, tekst, laius, f = {}, tahti = 90) {
  ws.mergeCells(rida, 1, rida, laius);
  const c = ws.getCell(rida, 1);
  c.value = tekst;
  c.font = font(f);
  c.alignment = { wrapText: true, vertical: "top" };
  ws.getRow(rida).height = Math.max(18, Math.ceil(String(tekst).length / tahti) * 15 + 3);
  return c;
}

function silt(ws, rida, tekst, veerg = 1) {
  ws.mergeCells(rida, veerg, rida, veerg + 3);
  const c = ws.getCell(rida, veerg);
  c.value = tekst.toUpperCase();
  c.font = font({ name: MONO, size: 9, bold: true, color: { argb: V.rohk } });
  ws.getRow(rida).height = 20;
  return c;
}

// Tabel: laimiroheline päis, tume pind, õhukesed eraldusjooned.
function tabel(ws, algRida, veerud, read, { esile = () => false, nummerda = false } = {}) {
  const p = ws.getRow(algRida);
  veerud.forEach((v, i) => {
    const c = p.getCell(i + 1);
    c.value = v.pais;
    c.fill = taidis(V.rohk);
    c.font = font({ name: MONO, size: 9, bold: true, color: { argb: V.rohkTume } });
    c.alignment = { vertical: "middle", horizontal: v.joondus || "left" };
  });
  p.height = 22;
  read.forEach((r, j) => {
    const row = ws.getRow(algRida + 1 + j);
    const eriline = esile(r, j);
    veerud.forEach((v, i) => {
      const c = row.getCell(i + 1);
      const val = v.vaartus(r, j);
      c.value = val ?? null;
      c.fill = taidis(eriline ? V.esile : j % 2 ? V.soe : V.pind);
      c.font = font({ ...(v.font ? v.font(r, j) : {}), ...(eriline && v.rohk !== false && i < 2 ? { bold: true } : {}) });
      c.border = alumine;
      c.alignment = { vertical: "middle", horizontal: v.joondus || "left", wrapText: !!v.murra };
      if (v.formaat) c.numFmt = v.formaat;
    });
    row.height = 20;
  });
  if (nummerda && read.length) {
    ws.autoFilter = { from: { row: algRida, column: 1 }, to: { row: algRida + read.length, column: veerud.length } };
  }
  return algRida + read.length + 1;
}

// ---------- lehed ----------

function kokkuvote(wb, e, osalejad, nyyd) {
  const ws = uusLeht(wb, "Kokkuvõte", [12, 30, 12, 12, 26]);
  const s = e.seis;
  silt(ws, 1, "VÜS · Viljandi tennis");
  pikk(ws, 2, e.nimi || "VÜS etapp", 4, { size: 22, bold: true }, 40);
  ws.getRow(2).height = 34;
  pikk(ws, 3, [kpTekst(e.kuupaev), e.koht, FORMAADID[e.loos?.formaat]?.nimi].filter(Boolean).join(" · "), 4, { color: { argb: V.tekst3 } }, 70);

  const mangud = s?.mangud || [];
  const mangitud = mangud.filter((m) => m.voitja).length;
  const osalejaid = (osalejad || []).filter((o) => o.olek === "osaleja").length || (e.loos?.asetus || []).length;
  const olek = e.lopetatud
    ? `${e.lopetatud.muudetud ? "Muudetud pärast lõpetamist" : "Lõpetatud"}${e.lopetatud.kes ? ` (${e.lopetatud.kes})` : ""}`
    : s?.valmis ? "Kõik mängud mängitud, lõpetamata" : "Pooleli";
  const info = [
    ["Kuupäev", paev(e.kuupaev), "dd.mm.yyyy"],
    ["Koht", e.koht || "—"],
    ["Formaat", FORMAADID[e.loos?.formaat]?.nimi || "—"],
    ["Tüüp", `${TYYBID[e.tyyp]?.nimi || e.tyyp || "Tavaetapp"}, punktid ×${e.kordaja ?? 1}`],
    ["Osalejaid", osalejaid],
    ["Mänge", `${mangitud} / ${mangud.length} mängitud`],
    ["Olek", olek],
    ...(e.lopetatud ? [["Lõpetatud", tallinnaKp(e.lopetatud.aeg), "dd.mm.yyyy hh:mm"]] : []),
    ["Koond tehtud", tallinnaKp(nyyd), "dd.mm.yyyy hh:mm"],
  ];
  let r = 5;
  silt(ws, r++, "Etapp");
  for (const [k, v, fmt] of info) {
    const a = ws.getCell(r, 1), b = ws.getCell(r, 2);
    a.value = k;
    a.font = font({ color: { argb: V.tekst3 }, size: 10 });
    b.value = v;
    b.font = font({ bold: true });
    b.alignment = { horizontal: "left" };
    if (fmt) b.numFmt = fmt;
    [a, b].forEach((c) => { c.border = alumine; });
    r++;
  }

  r++;
  silt(ws, r++, "Lõppjärjestus");
  const asetus = Object.fromEntries((e.loos?.asetus || []).map((a) => [a.nimi, a.asetus]));
  const lopp = s?.lopp || [];
  if (!lopp.length) {
    pikk(ws, r, "Kohti pole veel selgunud.", 4, { color: { argb: V.tekst3 }, italic: true });
    return;
  }
  const MEDAL = { 1: V.rohk, 2: V.tekst, 3: V.tekst };
  r = tabel(ws, r, [
    { pais: "KOHT", joondus: "center", vaartus: (x) => (x.kohtLopp > x.koht ? `${x.koht}.–${x.kohtLopp}.` : `${x.koht}.`),
      font: (x) => ({ bold: x.koht <= 3, color: { argb: MEDAL[x.koht] || V.tekst2 } }) },
    { pais: "MÄNGIJA", vaartus: (x) => x.mangija, font: (x) => ({ color: { argb: x.koht === 1 ? V.rohk : V.tekst } }) },
    { pais: "ASETUS", joondus: "center", vaartus: (x) => asetus[x.mangija] ?? null, font: () => ({ color: { argb: V.tekst3 } }) },
    { pais: "PUNKTID", joondus: "right", vaartus: (x) => x.punktid, formaat: "0", font: (x) => ({ bold: true, color: { argb: x.koht <= 3 ? V.rohk : V.tekst } }) },
  ], lopp, { esile: (x) => x.koht <= 3 });
  if (!s.valmis) {
    pikk(ws, r + 1, "Järjestus on esialgne: kõik mängud pole veel mängitud.", 4, { color: { argb: V.hoiatus }, size: 10 });
  }
}

function manguleht(wb, e) {
  const ws = uusLeht(wb, "Mängud", [6, 8, 12, 26, 24, 24, 24, 16, 18, 17], { pais: 1, rist: true });
  const s = e.seis;
  const kus = Object.fromEntries((e.ajakava || []).map((a) => [a.id, a]));
  const seaded = e.seaded || {};
  const tulemused = e.tulemused || {};
  const jarjest = [...(s?.mangud || [])].sort((a, b) =>
    (kus[a.id]?.slot ?? 1e9) - (kus[b.id]?.slot ?? 1e9) || (kus[a.id]?.valjak ?? 0) - (kus[b.id]?.valjak ?? 0));
  const nimi = (m, k) => m[`p${k}`] || (m[`s${k}`] ? `(${m[`s${k}`]})` : "vaba pääs");
  tabel(ws, 1, [
    { pais: "NR", joondus: "center", vaartus: (_, j) => j + 1, font: () => ({ color: { argb: V.tekst3 } }) },
    { pais: "KELL", joondus: "center", vaartus: (m) => (kus[m.id] && seaded.algus ? kellaks(seaded.algus, kus[m.id].slot, seaded.pikkus) : null) },
    { pais: "VÄLJAK", vaartus: (m) => (kus[m.id] ? seaded.valjakud?.[kus[m.id].valjak] ?? null : null), font: () => ({ color: { argb: V.tekst2 } }) },
    { pais: "MÄNG", vaartus: (m) => m.nimi || m.id, font: () => ({ color: { argb: V.tekst2 } }) },
    { pais: "MÄNGIJA 1", vaartus: (m) => nimi(m, 1), font: (m) => ({ bold: m.voitja === m.p1, color: { argb: m.p1 ? (m.voitja && m.voitja !== m.p1 ? V.tekst3 : V.tekst) : V.tekst3 } }) },
    { pais: "MÄNGIJA 2", vaartus: (m) => nimi(m, 2), font: (m) => ({ bold: m.voitja === m.p2, color: { argb: m.p2 ? (m.voitja && m.voitja !== m.p2 ? V.tekst3 : V.tekst) : V.tekst3 } }) },
    { pais: "VÕITJA", vaartus: (m) => m.voitja || null, font: () => ({ bold: true, color: { argb: V.rohk } }) },
    { pais: "SKOOR", vaartus: (m) => (m.voitja ? m.skoor || "?" : null), font: () => ({ name: MONO, size: 10 }) },
    { pais: "SISESTAS", vaartus: (m) => tulemused[m.id]?.kes || null, font: () => ({ color: { argb: V.tekst3 }, size: 10 }) },
    { pais: "SISESTATUD", vaartus: (m) => tallinnaKp(tulemused[m.id]?.aeg), formaat: "dd.mm hh:mm", font: () => ({ color: { argb: V.tekst3 }, size: 10 }) },
  ], jarjest, { nummerda: true });
}

function grupileht(wb, e) {
  const s = e.seis;
  const tabelid = [...(s?.grupid || []), ...(s?.kohaGrupid || [])];
  if (!tabelid.length) return;
  const ws = uusLeht(wb, "Grupid", [8, 26, 6, 6, 6, 11, 8]);
  let r = 1;
  for (const g of tabelid) {
    silt(ws, r++, g.nimi);
    const algus = g.algus || 1;
    r = tabel(ws, r, [
      { pais: "KOHT", joondus: "center", vaartus: (x) => `${algus + x.koht - 1}.`, font: () => ({ color: { argb: V.tekst2 } }) },
      { pais: "MÄNGIJA", vaartus: (x) => x.mangija },
      { pais: "M", joondus: "center", vaartus: (x) => x.mangitud },
      { pais: "V", joondus: "center", vaartus: (x) => x.voidud, font: () => ({ bold: true, color: { argb: V.rohk } }) },
      { pais: "K", joondus: "center", vaartus: (x) => x.kaotused },
      { pais: "GEIMID", joondus: "center", vaartus: (x) => `${x.geimidV}:${x.geimidK}`, font: () => ({ name: MONO, size: 10 }) },
      { pais: "VAHE", joondus: "right", vaartus: (x) => x.geimidV - x.geimidK, formaat: "+0;−0;0" },
    ], g.read, { esile: (x) => g.valmis && x.koht === 1 });
    for (const rida of g.selgitus || []) pikk(ws, r++, rida, 7, { size: 10, italic: true, color: { argb: V.tekst3 } }, 85);
    if (!g.valmis) pikk(ws, r++, "Tabel on pooleli.", 7, { size: 10, color: { argb: V.hoiatus } });
    r += 1;
  }
  pikk(ws, r, "Viigireegel: võitude arv → kahe võrdse vahel omavaheline mäng → kolme ja enama vahel omavaheliste mängude võidud, siis geimide vahe → asetus. Supertiebreak loeb ühe geimina.", 7, { size: 9, color: { argb: V.tekst3 } }, 95);
}

const OLEK = { osaleja: "Osaleja", kinnitamata: "Kinnitamata", kontroll: "Ootab kinnitust", ootel: "Ootel", loobunud: "Loobus" };

function osalejaleht(wb, e, osalejad) {
  const ws = uusLeht(wb, "Osalejad", [5, 26, 8, 13, 10, 30, 16, 10, 17, 30], { pais: 1, rist: true });
  const asetus = Object.fromEntries((e.loos?.asetus || []).map((a) => [a.nimi, a.asetus]));
  tabel(ws, 1, [
    { pais: "NR", joondus: "center", vaartus: (_, j) => j + 1, font: () => ({ color: { argb: V.tekst3 } }) },
    { pais: "NIMI", vaartus: (o) => o.nimi },
    { pais: "ASETUS", joondus: "center", vaartus: (o) => asetus[o.nimi] ?? null },
    { pais: "OLEK", vaartus: (o) => OLEK[o.olek] || o.olek, font: (o) => ({ color: { argb: o.olek === "osaleja" ? V.tekst : V.hoiatus } }) },
    { pais: "MAKSTUD", joondus: "center", vaartus: (o) => (o.makstud ? "jah" : "ei"), font: (o) => ({ color: { argb: o.makstud ? V.rohk : V.tekst3 } }) },
    { pais: "E-POST", vaartus: (o) => o.email || null, font: () => ({ color: { argb: V.tekst2 } }) },
    { pais: "TELEFON", vaartus: (o) => o.telefon || null, font: () => ({ color: { argb: V.tekst2 } }) },
    { pais: "VARASEIM", joondus: "center", vaartus: (o) => o.varaseim || null },
    { pais: "REGISTREERUS", vaartus: (o) => tallinnaKp(o.aeg), formaat: "dd.mm.yyyy hh:mm", font: () => ({ color: { argb: V.tekst3 }, size: 10 }) },
    { pais: "MÄRKUS", vaartus: (o) => [o.markus, o.lisasKorraldaja ? "lisas korraldaja" : ""].filter(Boolean).join(" · ") || null, murra: true, font: () => ({ color: { argb: V.tekst3 }, size: 10 }) },
  ], (osalejad || []).filter((o) => o.olek !== "kutsutud"), { nummerda: true });
}

function logileht(wb, e) {
  const ws = uusLeht(wb, "Logi", [17, 22, 80], { pais: 1 });
  const logi = [...(e.logi || [])].sort((a, b) => String(a.aeg).localeCompare(String(b.aeg)));
  tabel(ws, 1, [
    { pais: "AEG", vaartus: (x) => tallinnaKp(x.aeg), formaat: "dd.mm.yyyy hh:mm", font: () => ({ color: { argb: V.tekst3 }, size: 10 }) },
    { pais: "KES", vaartus: (x) => x.kes || null, font: () => ({ color: { argb: V.tekst2 } }) },
    { pais: "TEGEVUS", vaartus: (x) => x.tekst, murra: true },
  ], logi, { nummerda: true });
}

// e: haldusvaate etapp (h-etapp vastus), osalejad: h-osalejad vastuse massiiv.
export function teeKoond(ExcelJS, e, osalejad = [], { nyyd = new Date().toISOString() } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VÜS süsteem";
  wb.title = e.nimi || "VÜS etapp";
  wb.created = new Date(nyyd);
  kokkuvote(wb, e, osalejad, nyyd);
  manguleht(wb, e);
  grupileht(wb, e);
  osalejaleht(wb, e, osalejad);
  logileht(wb, e);
  return wb;
}
