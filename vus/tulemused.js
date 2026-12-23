// VÜS tulemused: skoorid, grupitabelid viigireegliga, kahvli täitumine,
// lõppjärjestus, punktid ja eksport lehe turniirifaili vormingusse.
// Puhas JavaScript: töötab brauseris, Pages Functionis ja Node'i testides.

import { FORMAADID } from "./core.js";

// ---------- punktid ----------

// Kohapunktid nagu senistes etappides (data/current.json): 1. koht 100, 2. 70 jne.
export const PUNKTID = [100, 70, 50, 40, 30, 26, 23, 21, 19, 17, 16, 15, 14, 13, 12];

// Etapi tüüp määrab punktide kordaja. Tüüpi muudab ainult peakorraldaja.
export const TYYBID = {
  etapp: { nimi: "Tavaetapp", kordaja: 1 },
  mv: { nimi: "Maakonna MV", kordaja: 2 },
  masters: { nimi: "Masters", kordaja: 1 },
};

export const kohaPunktid = (koht) =>
  koht <= PUNKTID.length ? PUNKTID[koht - 1] : Math.max(1, PUNKTID.at(-1) - (koht - PUNKTID.length));

// Jagatud koht (nt 5.–6.) saab kohtade punktide keskmise, ümardatud üles (24,5 → 25).
export function punktid(algus, lopp = algus, kordaja = 1) {
  let s = 0;
  for (let k = algus; k <= lopp; k++) s += kohaPunktid(k);
  return Math.floor(s / (lopp - algus + 1) + 0.5) * kordaja;
}

// ---------- skoor ----------

const SETT = String.raw`\d{1,2}-\d{1,2}(?:\(\d{1,2}\))?`;
const SKOOR = new RegExp(String.raw`^(?:w\/o|ret\.|${SETT}(?: ${SETT})*(?: ret\.)?)$`);

// Skoor võitja vaatest: „6-4“, „7-6(5)“, „6-4 3-6 10-8“, „4-3 ret.“, „w/o“, „ret.“.
// Tühi skoor on lubatud (võitja teada, skoori ei kirjutatud üles).
export function normSkoor(s) {
  let x = String(s ?? "").trim().toLowerCase()
    .replace(/[–—:]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*\(\s*/g, "(").replace(/\s*\)/g, ")")
    .replace(/[,;]/g, " ")
    .replace(/\s+/g, " ");
  x = x.replace(/\bw\.?\s?\/?\s?o\.?$/, "w/o").replace(/\bret\.?$/, "ret.").replace(/\bkatk\.?$/, "ret.");
  if (!x) return "";
  if (!SKOOR.test(x)) throw new Error("Skoor kujul 6-4, 7-6(5), 6-4 3-6 10-8, w/o või 4-3 ret.");
  const setid = [...x.matchAll(/(\d+)-(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (setid.length && !/ret\./.test(x)) {
    const v = setid.filter(([a, b]) => a > b).length;
    if (v <= setid.length - v) throw new Error("Kirjuta skoor võitja vaatest, näiteks 6-4 (võitja geimid ees).");
  }
  return x;
}

// Geimid võitja vaatest [võitja, kaotaja]; tiebreak'i punkte sulgudes ei loeta.
// Otsustav supertiebreak (10-8) loeb ühe geimina, nagu tavaks.
export function geimid(skoor) {
  let v = 0, k = 0;
  for (const m of String(skoor || "").replace(/\([^)]*\)/g, "").matchAll(/(\d+)-(\d+)/g)) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (Math.max(a, b) >= 10) {
      v += a > b ? 1 : 0;
      k += a > b ? 0 : 1;
    } else {
      v += a;
      k += b;
    }
  }
  return [v, k];
}

// ---------- järjestamine (viigireegel) ----------

const ruhmita = (nimed, f) => {
  const m = new Map();
  for (const n of nimed) {
    const k = f(n);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(n);
  }
  return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v);
};
const loend = (nimed) => (nimed.length > 2 ? `${nimed.slice(0, -1).join(", ")} ja ${nimed.at(-1)}` : nimed.join(" ja "));
const mark = (x) => (x > 0 ? `+${x}` : String(x));

// Võrdse võitude arvuga mängijad: kahe vahel omavaheline mäng; kolme ja enama vahel
// omavaheliste mängude võidud, siis omavaheliste mängude geimide vahe; viimasena asetus.
// Kui alles jääb kaks võrdset, otsustab nende omavaheline mäng.
export function jarjesta(nimed, mangud, asetus = {}) {
  const selgitus = [];
  const tehtud = mangud.filter((m) => m.voitja);
  const voite = (n, hulk) => tehtud.filter((m) => m.voitja === n && (!hulk || hulk.includes(m.kaotaja))).length;
  const vahe = (n, hulk) => tehtud.reduce((s, m) => {
    if (hulk && !(hulk.includes(m.voitja) && hulk.includes(m.kaotaja))) return s;
    const [v, k] = geimid(m.skoor);
    return s + (m.voitja === n ? v - k : m.kaotaja === n ? k - v : 0);
  }, 0);
  const asetusega = (blokk, pohjus) => {
    selgitus.push(`${loend(blokk)}: ${pohjus}, järjestas asetus.`);
    return blokk.slice().sort((a, b) => (asetus[a] ?? 999) - (asetus[b] ?? 999));
  };
  const lahenda = (blokk) => {
    if (blokk.length === 1) return blokk;
    if (blokk.length === 2) {
      const [a, b] = blokk;
      const m = tehtud.find((x) => [a, b].includes(x.voitja) && [a, b].includes(x.kaotaja));
      if (!m) return asetusega(blokk, "omavaheline mäng puudub");
      selgitus.push(`${a} ja ${b} võitsid sama palju: otsustas omavaheline mäng (${m.voitja} ${m.skoor || "võitis"}).`);
      return m.voitja === a ? [a, b] : [b, a];
    }
    const v = ruhmita(blokk, (n) => voite(n, blokk));
    if (v.length > 1) {
      selgitus.push(`${loend(blokk)} võitsid sama palju: järjestas omavaheliste mängude võitude arv (${blokk.map((n) => `${n} ${voite(n, blokk)}`).join(", ")}).`);
      return v.flatMap(lahenda);
    }
    const g = ruhmita(blokk, (n) => vahe(n, blokk));
    if (g.length > 1) {
      selgitus.push(`${loend(blokk)} võitsid ka omavahel sama palju: järjestas omavaheliste mängude geimide vahe (${blokk.map((n) => `${n} ${mark(vahe(n, blokk))}`).join(", ")}).`);
      return g.flatMap(lahenda);
    }
    return asetusega(blokk, "võidud ja geimide vahe on võrdsed");
  };
  return { jarjekord: ruhmita(nimed, (n) => voite(n)).flatMap(lahenda), selgitus };
}

// Ringsüsteemi tabel: read järjestatud, valmis kui kõik mängud on mängitud.
export function ringTabel(nimed, mangud, asetus = {}) {
  const stat = Object.fromEntries(nimed.map((n) => [n, { mangija: n, mangitud: 0, voidud: 0, kaotused: 0, geimidV: 0, geimidK: 0 }]));
  for (const m of mangud) {
    if (!m.voitja || !stat[m.voitja] || !stat[m.kaotaja]) continue;
    const [v, k] = geimid(m.skoor);
    const w = stat[m.voitja], l = stat[m.kaotaja];
    w.mangitud++; l.mangitud++;
    w.voidud++; l.kaotused++;
    w.geimidV += v; w.geimidK += k;
    l.geimidV += k; l.geimidK += v;
  }
  const valmis = mangud.every((m) => m.voitja);
  const { jarjekord, selgitus } = jarjesta(nimed, mangud, asetus);
  return {
    read: jarjekord.map((n, i) => ({ koht: i + 1, ...stat[n] })),
    valmis,
    selgitus: valmis ? selgitus : [],
  };
}

// ---------- seis: tulemused loosi peale ----------

// tulemused: { [mangId]: { voitja: nimi, skoor } }.
// Tagastab mängud, kus kohatäited („A1“, „PF1 võitja“) on asendatud nimedega niipea,
// kui need selguvad, grupitabelid, kohamängude tabelid ja lõppjärjestuse.
export function seis(loos, tulemused = {}, kordaja = 1) {
  const asetus = Object.fromEntries((loos.asetus || []).map((a) => [a.nimi, a.asetus]));
  const sildid = {};
  const mangud = loos.mangud.map((m) => ({ ...m }));
  const vigased = [];
  const rakenda = (m) => {
    const t = tulemused[m.id];
    if (!t) return;
    if (!m.p1 || !m.p2 || ![m.p1, m.p2].includes(t.voitja)) {
      vigased.push(m.id);
      return;
    }
    m.voitja = t.voitja;
    m.kaotaja = t.voitja === m.p1 ? m.p2 : m.p1;
    m.skoor = t.skoor || "";
    sildid[`${m.id} võitja`] = m.voitja;
    sildid[`${m.id} kaotaja`] = m.kaotaja;
  };
  const grupid = [];
  for (const m of mangud.filter((x) => x.faas === "grupp")) rakenda(m);
  for (const g of loos.grupid || []) {
    const gm = mangud.filter((m) => m.faas === "grupp" && m.grupp === g.id);
    const t = ringTabel(g.mangijad, gm, asetus);
    if (t.valmis) t.read.forEach((r) => { sildid[`${g.id}${r.koht}`] = r.mangija; });
    grupid.push({ id: g.id, nimi: (loos.grupid.length === 1 ? "Ringsüsteem" : `Grupp ${g.id}`), ...t });
  }
  for (const m of mangud.filter((x) => x.faas !== "grupp")) {
    if (!m.p1 && m.s1) m.p1 = sildid[m.s1] || null;
    if (!m.p2 && m.s2) m.p2 = sildid[m.s2] || null;
    rakenda(m);
  }
  const lopp = loppjarjestus(loos, mangud, grupid, sildid, asetus, kordaja);
  return { mangud, grupid, kohaGrupid: lopp.kohaGrupid, lopp: lopp.read, valmis: lopp.valmis, vigased };
}

function loppjarjestus(loos, mangud, grupid, sildid, asetus, kordaja) {
  const read = [];
  const kohaGrupid = [];
  const leia = (id) => mangud.find((m) => m.id === id);
  const pane = (algus, lopp, mangija) => {
    if (mangija) read.push({ koht: algus, kohtLopp: lopp, mangija, punktid: punktid(algus, lopp, kordaja) });
  };
  const paar = (id, koht) => {
    const m = leia(id);
    if (m?.voitja) { pane(koht, koht, m.voitja); pane(koht + 1, koht + 1, m.kaotaja); }
  };
  let kokku = 0;
  if (loos.formaat === "ko") {
    kokku = loos.tabel.filter(Boolean).length;
    const f = leia("F");
    paar("F", 1);
    const k3 = leia("K3");
    if (k3) paar("K3", 3);
    let koht = k3 ? 5 : 3;
    // PF kaotajad on K3-s; varasemate ringide kaotajad jagavad kohti.
    let viimane = (f?.ring || 2) - (k3 ? 2 : 1);
    if (loos.kohamangud) {
      // Veerandfinaalide kaotajad mängivad kohtadele 5.–8.
      const vf = mangud.filter((m) => m.ring === viimane && !/^K/.test(m.id));
      const pf58 = mangud.filter((m) => /^K5-PF/.test(m.id));
      if (leia("K5")) {
        paar("K5", koht);
        if (leia("K7")) paar("K7", koht + 2);
        else if (pf58[0]?.kaotaja) pane(koht + 2, koht + 2, pf58[0].kaotaja); // teine haru vaba pääsuga
      } else if (pf58.length) paar(pf58[0].id, koht);
      else for (const m of vf) if (m.kaotaja) pane(koht, koht, m.kaotaja); // ainult üks veerandfinaal
      koht += vf.length;
      viimane--;
    }
    for (let r = viimane; r >= 1; r--) {
      const ringis = mangud.filter((m) => m.ring === r && !/^K/.test(m.id) && m.id !== "F");
      if (!ringis.length) continue;
      const lopp = koht + ringis.length - 1;
      for (const m of ringis) if (m.kaotaja) pane(koht, lopp, m.kaotaja);
      koht = lopp + 1;
    }
  } else if (loos.grupid.length === 1) {
    kokku = loos.grupid[0].mangijad.length;
    if (grupid[0].valmis) grupid[0].read.forEach((r) => pane(r.koht, r.koht, r.mangija));
  } else {
    kokku = loos.grupid.reduce((s, g) => s + g.mangijad.length, 0);
    const suurim = Math.max(...loos.grupid.map((g) => g.mangijad.length));
    let koht = 1;
    for (let k = 1; k <= suurim; k++) {
      const osa = loos.grupid.filter((g) => g.mangijad.length >= k);
      const sildidK = osa.map((g) => `${g.id}${k}`);
      if (loos.formaat === "g2x") {
        if (k === 1) {
          paar("F", 1);
          paar("K3", 3);
          k++;
          koht = 5;
          continue;
        }
        if (osa.length === 2) paar(`K${2 * k - 1}`, koht);
        else pane(koht, koht, sildid[sildidK[0]]);
      } else if (osa.length === 1) pane(koht, koht, sildid[sildidK[0]]);
      else if (osa.length === 2) paar(`T${k}`, koht);
      else if (osa.length === 3) {
        const tm = mangud.filter((m) => m.id.startsWith(`T${k}-`));
        const nimed = sildidK.map((s) => sildid[s]);
        if (nimed.every(Boolean)) {
          const t = ringTabel(nimed, tm, asetus);
          kohaGrupid.push({ id: `T${k}`, nimi: `Kohad ${koht}.–${koht + 2}.`, algus: koht, mangud: tm, ...t });
          if (t.valmis) t.read.forEach((r, i) => pane(koht + i, koht + i, r.mangija));
        }
      } else if (osa.length === 4) {
        paar(`T${k}-F`, koht);
        paar(`T${k}-K`, koht + 2);
      }
      koht += osa.length;
    }
  }
  read.sort((a, b) => a.koht - b.koht || a.mangija.localeCompare(b.mangija, "et"));
  return { read, kohaGrupid, valmis: read.length === kokku && mangud.every((m) => m.voitja) };
}

// Mängud, mille tulemus muutuks kehtetuks (mängija vahetus), kui see muudatus teha.
export function kehtetuks(loos, enne, parast) {
  const s = seis(loos, parast);
  return s.vigased.filter((id) => enne[id] && parast[id]);
}

// ---------- eksport: data/turniirid/<kuupäev>.json ----------

const LUHEND = { VF: "QF", PF: "SF", R16: "R16", R32: "R32" };
function matchSilt(id) {
  if (id === "F") return "F";
  if (id === "K3") return "3-4";
  const m = /^(VF|PF|R16|R32)-?(\d+)$/.exec(id);
  return m ? `${LUHEND[m[1]]}-${m[2]}` : id;
}
const kirje = (m, silt = true) => ({
  ...(silt ? { match: matchSilt(m.id) } : {}),
  voitja: m.voitja,
  kaotaja: m.kaotaja,
  skoor: m.skoor || "?",
});

export function turniirifail(etapp, s) {
  const loos = etapp.loos;
  const tyyp = etapp.tyyp || "etapp";
  const nr = /(\d+)\.\s*etapp/i.exec(etapp.nimi || "");
  const valmis = s.mangud.filter((m) => m.voitja);
  const kohaSilt = (r) => (r.kohtLopp > r.koht ? `${r.koht}-${r.kohtLopp}` : r.koht);
  const out = {
    turniir: {
      nimi: etapp.nimi,
      sari: "VÜS",
      ...(nr ? { etapp: Number(nr[1]) } : {}),
      tyyp,
      kuupaev: etapp.kuupaev,
      ...(etapp.koht ? { asukoht: etapp.koht } : {}),
      tarkvara: "VÜS süsteem",
      formaat: FORMAADID[loos.formaat]?.nimi,
    },
    mangijad: (loos.asetus || []).map((a, i) => ({ id: i + 1, nimi: a.nimi, asetus: a.asetus })),
  };
  if (loos.formaat === "ko") {
    const ring = (re) => valmis.filter((m) => re.test(m.id)).map((m) => kirje(m));
    const pt = {};
    const esimene = ring(/^R32/).length ? ring(/^R32/) : ring(/^R16/);
    if (esimene.length) pt.round_1 = esimene;
    if (ring(/^VF/).length) pt.veerandfinaalid = ring(/^VF/);
    if (ring(/^PF/).length) pt.poolfinaalid = ring(/^PF/);
    const f = valmis.find((m) => m.id === "F");
    if (f) pt.finaal = kirje(f);
    const k3 = valmis.find((m) => m.id === "K3");
    if (k3) pt.koht_3_4 = kirje(k3);
    out.pohitabel = pt;
    const pf58 = valmis.filter((m) => /^K5-PF/.test(m.id));
    const k5 = valmis.find((m) => m.id === "K5"), k7 = valmis.find((m) => m.id === "K7");
    if (pf58.length || k5 || k7) {
      out.kohamang_5_8 = {
        poolfinaalid: pf58.map((m) => ({ ...kirje(m), match: `5-8 SF${m.id.slice(-1)}` })),
        koht_5_6: k5 ? { ...kirje(k5), match: "5-6" } : { staatus: "ei mängitud" },
        koht_7_8: k7 ? { ...kirje(k7), match: "7-8" } : { staatus: "ei mängitud" },
      };
    }
  } else {
    out.formaat = "alagrupid";
    out.alagrupid_markus = FORMAADID[loos.formaat]?.kirjeldus;
    out.alagrupid = s.grupid.map((g) => ({
      id: g.id,
      nimi: g.nimi,
      mangud: valmis.filter((m) => m.faas === "grupp" && m.grupp === g.id).map((m) => kirje(m, false)),
      tabel: g.read.map((r) => ({ koht: r.koht, mangija: r.mangija, voidud: r.voidud, kaotused: r.kaotused })),
    }));
    const lopp = Object.fromEntries(s.lopp.map((r) => [r.mangija, r]));
    const pos = (id, nimi, mangud) => {
      const nimed = [...new Set(mangud.flatMap((m) => [m.voitja, m.kaotaja]))].sort((a, b) => (lopp[a]?.koht ?? 99) - (lopp[b]?.koht ?? 99));
      return {
        id, nimi,
        mangud: mangud.map((m) => kirje(m, false)),
        tabel: nimed.map((n) => ({
          koht: lopp[n]?.koht ?? null, mangija: n,
          voidud: mangud.filter((m) => m.voitja === n).length,
          kaotused: mangud.filter((m) => m.kaotaja === n).length,
        })),
      };
    };
    if (loos.formaat === "g2x") {
      const leia = (id) => valmis.find((m) => m.id === id);
      const vm = { poolfinaalid: ["PF1", "PF2"].map(leia).filter(Boolean).map((m) => kirje(m)) };
      if (leia("F")) vm.finaal = kirje(leia("F"));
      if (leia("K3")) vm.koht_3_4 = kirje(leia("K3"));
      if (leia("K5")) vm.koht_5_6 = { ...kirje(leia("K5")), match: "5-6" };
      out.valjamangud = vm;
      const muud = valmis.filter((m) => /^K\d+$/.test(m.id) && !["K3", "K5"].includes(m.id));
      if (muud.length) out.positsioonimangud = muud.map((m) => pos(m.id, m.nimi, [m]));
    } else if (loos.grupid.length > 1) {
      const tasemed = {};
      for (const m of valmis.filter((x) => x.faas === "koham")) {
        const k = /^T(\d+)/.exec(m.id)?.[1];
        (tasemed[k] ||= []).push(m);
      }
      out.positsioonimangud = Object.values(tasemed).map((ms) => {
        const nimi = ms[0].nimi.replace(/ · .*$/, "");
        const v = /Kohad (\d+)–(\d+)/.exec(nimi);
        return pos(v ? `${v[1]}-${v[2]}` : ms[0].id, v ? `Kohad ${v[1]}.–${v[2]}.` : nimi, ms);
      });
    }
  }
  out.loppjarjestus = s.lopp.map((r) => ({ koht: kohaSilt(r), mangija: r.mangija, punktid: r.punktid }));
  return out;
}
