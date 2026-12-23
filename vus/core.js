// VÜS turniiri loogika: asetus, loos ja ajakava.
// Puhas JavaScript ilma sõltuvusteta: sama fail töötab brauseris (demo),
// Cloudflare Pages Functionis (päris süsteem) ja Node'i testides.

// ---------- abid ----------

const ALIASED = { "helmar mirka": "heimar mirka", "gen lepp": "gennadi lepp" };
export const norm = (s) => {
  const n = String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
  return ALIASED[n] || n;
};

export function rasi32(s) {
  let h = 2166136261 >>> 0;
  for (const c of String(s)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

// Seemnega juhuarv (mulberry32): sama seeme annab alati sama loosi.
export function juhus(seeme) {
  let a = rasi32(seeme);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const minutid = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const hhmm = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const kell = (seaded, slot) => hhmm(minutid(seaded.algus) + slot * seaded.pikkus);

// ---------- formaadid ----------

export const FORMAADID = {
  rr1: { nimi: "Üks grupp", kirjeldus: "Igaüks mängib igaühega.", min: 3, max: 6, grupid: 1 },
  g2x: {
    nimi: "2 gruppi + poolfinaalid",
    kirjeldus: "Kaks gruppi ringsüsteemis. Grupi kaks paremat lähevad ristpoolfinaali (A1–B2, B1–A2), järgnevad finaal ja kohamängud.",
    min: 5, max: 10, grupid: 2,
  },
  g3: {
    nimi: "3 gruppi + kohamängud",
    kirjeldus: "Kolm gruppi ringsüsteemis. Grupivõitjad mängivad omavahel kohtadele 1–3, teised kohad samamoodi.",
    min: 7, max: 15, grupid: 3,
  },
  g4: {
    nimi: "4 gruppi + kohamängud",
    kirjeldus: "Neli gruppi ringsüsteemis. Grupivõitjad mängivad poolfinaalid ja finaali kohtadele 1–4, teised kohad samamoodi.",
    min: 8, max: 20, grupid: 4,
  },
  ko: {
    nimi: "Väljalangemine",
    kirjeldus: "Põhitabel asetusega: kaotaja langeb välja, poolfinaalide kaotajad mängivad 3. kohale. Soovi korral mängivad veerandfinaalide kaotajad kohtadele 5.–8.",
    min: 4, max: 32, grupid: 0,
  },
};

export function vaikeFormaat(n) {
  if (n <= 5) return "rr1";
  if (n <= 7) return "g2x";
  if (n <= 9) return "g3";
  if (n <= 12) return "g4";
  return "ko";
}

export const sobivadFormaadid = (n) =>
  Object.keys(FORMAADID).filter((id) => n >= FORMAADID[id].min && n <= FORMAADID[id].max);

// ---------- asetus ----------

// edetabel = nimed edetabeli järjekorras (võrdsed punktid: sama koht, vt kohad).
export function aseta(nimed, edetabel, seeme, kohad) {
  const rnd = juhus(`${seeme}|asetus`);
  const koht = new Map();
  (edetabel || []).forEach((n, i) => {
    if (!koht.has(norm(n))) koht.set(norm(n), kohad?.[i] ?? i + 1);
  });
  const viga = new Map(nimed.map((n) => [n, rnd()]));
  const reas = nimed
    .filter((n) => koht.has(norm(n)))
    .sort((a, b) => koht.get(norm(a)) - koht.get(norm(b)) || viga.get(a) - viga.get(b));
  const uued = nimed.filter((n) => !koht.has(norm(n))).sort((a, b) => viga.get(a) - viga.get(b));
  return [...reas, ...uued].map((nimi, i) => ({
    nimi,
    asetus: i + 1,
    edetabeliKoht: koht.get(norm(nimi)) ?? null,
  }));
}

// ---------- loos ----------

// Ringsüsteem ringmeetodil: igas ringis mängib igaüks kõige rohkem korra.
export function ringsysteem(mangijad) {
  const p = mangijad.slice();
  if (p.length % 2) p.push(null);
  const n = p.length;
  const out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = p.at(i), b = p.at(n - 1 - i);
      if (a !== null && b !== null) out.push({ ring: r + 1, a, b });
    }
    p.splice(1, 0, p.pop());
  }
  return out;
}

// Standardne tabelikoht asetusele: 1 ja 2 eri pooltes, 3–4 eri veerandites jne.
function tabeliJarjekord(suurus) {
  let j = [1, 2];
  while (j.length < suurus) {
    const s = j.length * 2 + 1;
    j = j.flatMap((x, i) => (i % 2 ? [s - x, x] : [x, s - x]));
  }
  return j;
}

// lukud: { nimi: grupi id } gruppidega formaadis või { nimi: tabelikoht } väljalangemisel.
// Lukustatud mängija jääb oma kohale, ülejäänud paigutatakse asetuse järgi vabadele kohtadele.
// valikud.kohamangud (ainult ko): veerandfinaalide kaotajad mängivad kohtadele 5.–8. (vaikimisi jah).
export function loosi(asetatud, formaat, seeme, lukud = {}, valikud = {}) {
  const f = FORMAADID[formaat];
  if (!f) throw new Error(`Tundmatu formaat: ${formaat}`);
  const loos = { formaat, seeme, asetus: asetatud, logi: [], lukus: [] };
  if (formaat === "ko") loos.kohamangud = valikud.kohamangud !== false;
  const n = asetatud.length;
  if (formaat === "ko") {
    let suurus = 4;
    while (suurus < n) suurus *= 2;
    const jrk = tabeliJarjekord(suurus);
    loos.tabel = Array(suurus).fill(null);
    for (const a of asetatud) {
      const k = lukud[a.nimi];
      if (Number.isInteger(k) && k >= 0 && k < suurus && loos.tabel[k] === null) {
        loos.tabel[k] = a.nimi;
        loos.lukus.push(a.nimi);
      }
    }
    // Vabad kohad asetuse järjekorras: koht, kuhu läheks 1. asetus, siis 2. jne.
    const vabad = jrk.map((sNr, i) => [sNr, i]).filter(([sNr, i]) => sNr <= n && loos.tabel[i] === null)
      .sort((x, y) => x[0] - y[0]).map(([, i]) => i);
    const lisaVaba = jrk.map((sNr, i) => [sNr, i]).filter(([sNr, i]) => sNr > n && loos.tabel[i] === null)
      .sort((x, y) => x[0] - y[0]).map(([, i]) => i);
    const kohad = [...vabad, ...lisaVaba];
    asetatud.filter((a) => !loos.lukus.includes(a.nimi)).forEach((a, i) => { loos.tabel[kohad[i]] = a.nimi; });
  } else {
    const G = f.grupid;
    loos.grupid = Array.from({ length: G }, (_, i) => ({ id: "ABCD"[i], mangijad: [] }));
    // „Madu“: 1→A, 2→B, 3→C, 4→C, 5→B, 6→A …
    const madu = asetatud.map((_, i) => {
      const r = Math.floor(i / G), c = i % G;
      return r % 2 ? G - 1 - c : c;
    });
    const jaanud = madu.slice();
    for (const a of asetatud) {
      const g = loos.grupid.findIndex((x) => x.id === lukud[a.nimi]);
      const koht = jaanud.indexOf(g);
      if (g < 0 || koht < 0) continue;
      jaanud.splice(koht, 1);
      loos.lukus.push(a.nimi);
    }
    let v = 0;
    for (const a of asetatud) {
      const g = loos.lukus.includes(a.nimi) ? loos.grupid.findIndex((x) => x.id === lukud[a.nimi]) : jaanud[v++];
      loos.grupid[g].mangijad.push(a.nimi);
    }
  }
  loos.mangud = ehitaMangud(loos);
  return loos;
}

// Lukustatud mängijate praegused kohad uue loosi jaoks.
export function loosiLukud(loos, nimed) {
  const lukud = {};
  for (const nimi of loos?.lukus || []) {
    if (nimed && !nimed.includes(nimi)) continue;
    if (loos.formaat === "ko") {
      const i = loos.tabel.indexOf(nimi);
      if (i >= 0) lukud[nimi] = i;
    } else {
      const g = loos.grupid.find((x) => x.mangijad.includes(nimi));
      if (g) lukud[nimi] = g.id;
    }
  }
  return lukud;
}

export function ehitaMangud(loos) {
  return loos.formaat === "ko" ? tabeliMangud(loos.tabel, loos.kohamangud) : grupiMangud(loos);
}

function grupiMangud(loos) {
  const mangud = [];
  const G = loos.grupid.length;
  for (const g of loos.grupid) {
    ringsysteem(g.mangijad).forEach((p, k) =>
      mangud.push({
        id: `${g.id}-${k + 1}`,
        faas: "grupp",
        grupp: g.id,
        ring: p.ring,
        nimi: G === 1 ? `${p.ring}. ring` : `Grupp ${g.id} · ${p.ring}. ring`,
        p1: p.a,
        p2: p.b,
      }),
    );
  }
  const grupist = (ids) => mangud.filter((m) => ids.includes(m.grupp)).map((m) => m.id);
  const suurim = Math.max(...loos.grupid.map((g) => g.mangijad.length));
  const lisa = (m) => mangud.push({ faas: "koham", ring: 1, ...m });

  if (loos.formaat === "g2x") {
    const koik = grupist(["A", "B"]);
    lisa({ id: "PF1", nimi: "Poolfinaal 1", s1: "A1", s2: "B2", soltub: koik });
    lisa({ id: "PF2", nimi: "Poolfinaal 2", s1: "B1", s2: "A2", soltub: koik });
    lisa({ id: "F", nimi: "Finaal", ring: 2, s1: "PF1 võitja", s2: "PF2 võitja", soltub: ["PF1", "PF2"] });
    lisa({ id: "K3", nimi: "3. koha mäng", ring: 2, s1: "PF1 kaotaja", s2: "PF2 kaotaja", soltub: ["PF1", "PF2"] });
    for (let k = 3; k <= suurim; k++) {
      const osa = loos.grupid.filter((g) => g.mangijad.length >= k);
      if (osa.length === 2)
        lisa({ id: `K${2 * k - 1}`, nimi: `Kohad ${2 * k - 1}–${2 * k}`, s1: `A${k}`, s2: `B${k}`, soltub: koik });
    }
    return mangud;
  }

  if (G > 1) {
    let koht = 1;
    for (let k = 1; k <= suurim; k++) {
      const osa = loos.grupid.filter((g) => g.mangijad.length >= k);
      const sildid = osa.map((g) => `${g.id}${k}`);
      const soltub = grupist(osa.map((g) => g.id));
      const vahemik = `${koht}–${koht + osa.length - 1}`;
      if (osa.length === 2) {
        lisa({ id: `T${k}`, nimi: `Kohad ${vahemik}`, s1: sildid[0], s2: sildid[1], soltub });
      } else if (osa.length === 3) {
        ringsysteem(sildid).forEach((p, i) =>
          lisa({ id: `T${k}-${i + 1}`, nimi: `Kohad ${vahemik} · ${p.ring}. ring`, ring: p.ring, s1: p.a, s2: p.b, soltub }),
        );
      } else if (osa.length === 4) {
        const [a, b, c, d] = sildid;
        lisa({ id: `T${k}-PF1`, nimi: `Kohad ${vahemik} · poolfinaal 1`, s1: a, s2: d, soltub });
        lisa({ id: `T${k}-PF2`, nimi: `Kohad ${vahemik} · poolfinaal 2`, s1: b, s2: c, soltub });
        const pf = [`T${k}-PF1`, `T${k}-PF2`];
        lisa({ id: `T${k}-F`, nimi: `Kohad ${koht}–${koht + 1}`, ring: 2, s1: `T${k}-PF1 võitja`, s2: `T${k}-PF2 võitja`, soltub: pf });
        lisa({ id: `T${k}-K`, nimi: `Kohad ${koht + 2}–${koht + 3}`, ring: 2, s1: `T${k}-PF1 kaotaja`, s2: `T${k}-PF2 kaotaja`, soltub: pf });
      }
      koht += osa.length;
    }
  }
  return mangud;
}

function vooruNimi(osalejaid) {
  if (osalejaid === 2) return "Finaal";
  if (osalejaid === 4) return "Poolfinaal";
  if (osalejaid === 8) return "Veerandfinaal";
  if (osalejaid === 16) return "1/8-finaal";
  return "1/16-finaal";
}
function vooruLuhend(osalejaid) {
  return { 2: "F", 4: "PF", 8: "VF", 16: "R16" }[osalejaid] || "R32";
}

function tabeliMangud(tabel, kohamangud = false) {
  const mangud = [];
  let praegu = tabel.map((nimi) => (nimi ? { nimi } : null));
  let ring = 1;
  let poolfinaalid = [];
  let vfRing = 0;
  const veerandfinaalid = [];
  while (praegu.length > 1) {
    const suurus = praegu.length;
    const jargmine = [];
    for (let i = 0; i < suurus / 2; i++) {
      const a = praegu[2 * i], b = praegu[2 * i + 1];
      if (a && b) {
        const id = suurus === 2 ? "F" : `${vooruLuhend(suurus)}${suurus > 8 ? "-" : ""}${i + 1}`;
        mangud.push({
          id,
          faas: ring === 1 ? "tabel" : "tabel2",
          ring,
          nimi: suurus === 2 ? "Finaal" : `${vooruNimi(suurus)} ${i + 1}`,
          p1: a.nimi || null,
          p2: b.nimi || null,
          s1: a.nimi ? null : a.silt,
          s2: b.nimi ? null : b.silt,
          soltub: [a.mang, b.mang].filter(Boolean),
        });
        if (suurus === 4) poolfinaalid.push(id);
        if (suurus === 8) { veerandfinaalid[i] = id; vfRing = ring; }
        jargmine.push({ silt: `${id} võitja`, mang: id });
      } else {
        jargmine.push(a || b); // vaba pääs
      }
    }
    praegu = jargmine;
    ring++;
  }
  if (poolfinaalid.length === 2) {
    const [x, y] = poolfinaalid;
    const f = mangud.find((m) => m.id === "F");
    mangud.push({
      id: "K3", faas: "tabel2", ring: f ? f.ring : ring, nimi: "3. koha mäng",
      p1: null, p2: null, s1: `${x} kaotaja`, s2: `${y} kaotaja`, soltub: [x, y],
    });
  }
  if (kohamangud && vfRing) mangud.push(...kohamangud58(veerandfinaalid, vfRing));
  return mangud;
}

// Kohad 5.–8.: VF1 ja VF2 kaotajad ning VF3 ja VF4 kaotajad mängivad poolfinaali,
// võitjad 5.–6. ja kaotajad 7.–8. kohale. Vaba pääsu korral (VF puudub) läheb
// paari teine kaotaja otse 5.–6. koha mängu.
function kohamangud58(vf, vfRing) {
  const out = [];
  const lisa = (m) => out.push({ faas: "tabel2", p1: null, p2: null, ...m });
  const voitjad = [], kaotajad = [];
  for (const k of [0, 1]) {
    const [a, b] = [vf[2 * k], vf[2 * k + 1]];
    if (a && b) {
      const id = `K5-PF${k + 1}`;
      lisa({ id, ring: vfRing + 1, nimi: `5.–8. koha poolfinaal ${k + 1}`, s1: `${a} kaotaja`, s2: `${b} kaotaja`, soltub: [a, b] });
      voitjad.push({ silt: `${id} võitja`, mang: id });
      kaotajad.push({ silt: `${id} kaotaja`, mang: id });
    } else if (a || b) {
      voitjad.push({ silt: `${a || b} kaotaja`, mang: a || b });
    }
  }
  if (voitjad.length === 2)
    lisa({ id: "K5", ring: vfRing + 2, nimi: "5. koha mäng", s1: voitjad[0].silt, s2: voitjad[1].silt, soltub: voitjad.map((x) => x.mang) });
  if (kaotajad.length === 2)
    lisa({ id: "K7", ring: vfRing + 2, nimi: "7. koha mäng", s1: kaotajad[0].silt, s2: kaotajad[1].silt, soltub: kaotajad.map((x) => x.mang) });
  return out;
}

const lukusta = (loos, ...nimed) => {
  loos.lukus = [...new Set([...(loos.lukus || []), ...nimed.filter(Boolean)])];
};

// Kahe mängija vahetus loosis (korraldaja käsitsi muudatus); mängud ehitatakse uuesti.
// Mõlemad mängijad lukustuvad: uus loos jätab nad sinna, kuhu korraldaja nad pani.
export function vaheta(loos, nimi1, nimi2, pohjus) {
  const asenda = (n) => (n === nimi1 ? nimi2 : n === nimi2 ? nimi1 : n);
  if (loos.formaat === "ko") loos.tabel = loos.tabel.map(asenda);
  else loos.grupid = loos.grupid.map((g) => ({ ...g, mangijad: g.mangijad.map(asenda) }));
  loos.mangud = ehitaMangud(loos);
  loos.logi = [...(loos.logi || []), { nimi1, nimi2, pohjus: pohjus || "" }];
  lukusta(loos, nimi1, nimi2);
  return loos;
}

// Mängija teise gruppi (siht.grupp) või põhitabeli kohale (siht.koht).
// Kui tabelikohal on teine mängija, vahetavad nad kohad.
export function liiguta(loos, nimi, siht, pohjus) {
  if (loos.formaat === "ko") {
    const i = loos.tabel.indexOf(nimi);
    const j = Number(siht?.koht);
    if (i < 0) throw new Error(`${nimi} pole tabelis.`);
    if (!Number.isInteger(j) || j < 0 || j >= loos.tabel.length) throw new Error("Vigane tabelikoht.");
    if (i === j) return loos;
    const teine = loos.tabel[j];
    [loos.tabel[i], loos.tabel[j]] = [teine, nimi];
    lukusta(loos, nimi, teine);
    loos.logi = [...(loos.logi || []), teine ? { nimi1: nimi, nimi2: teine, pohjus: pohjus || "" } : { nimi1: nimi, koht: j + 1, pohjus: pohjus || "" }];
  } else {
    const kust = loos.grupid.find((g) => g.mangijad.includes(nimi));
    const kuhu = loos.grupid.find((g) => g.id === siht?.grupp);
    if (!kust) throw new Error(`${nimi} pole loosis.`);
    if (!kuhu) throw new Error("Tundmatu grupp.");
    if (kust === kuhu) return loos;
    kust.mangijad = kust.mangijad.filter((x) => x !== nimi);
    kuhu.mangijad.push(nimi);
    lukusta(loos, nimi);
    loos.logi = [...(loos.logi || []), { nimi1: nimi, grupp: kuhu.id, pohjus: pohjus || "" }];
  }
  loos.mangud = ehitaMangud(loos);
  return loos;
}

// ---------- ajakava ----------

export const osalised = (m) => [m.p1 || m.s1, m.p2 || m.s2];

// Ahne paigutus: igasse vabasse väljakuaega mäng, mille mõlemad osalised on vabad,
// puhanud ja saabunud; eelistatakse varasemat ringi ja kauem oodanuid.
// Lukustatud kirjed (lukk: true) jäävad oma ajale ja väljakule, ülejäänu paigutatakse nende ümber.
export function teeAjakava(loos, seaded, varaseim = {}, eelmine = []) {
  const C = seaded.valjakud.length;
  const puhkus = Number(seaded.puhkus) || 0;
  const alg = minutid(seaded.algus);
  const mang = Object.fromEntries(loos.mangud.map((m) => [m.id, m]));
  const esimeneSlot = (nimi) => {
    const v = minutid(varaseim[nimi]);
    return v === null ? 0 : Math.max(0, Math.ceil((v - alg) / seaded.pikkus));
  };
  const rakud = new Set();
  const tulemus = [];
  for (const a of eelmine || []) {
    if (!a.lukk || !mang[a.id] || !(a.valjak >= 0 && a.valjak < C) || !(a.slot >= 0)) continue;
    const k = `${a.slot}|${a.valjak}`;
    if (rakud.has(k) || tulemus.some((x) => x.id === a.id)) continue;
    rakud.add(k);
    tulemus.push({ id: a.id, slot: a.slot, valjak: a.valjak, lukk: true });
  }
  const paik = Object.fromEntries(tulemus.map((a) => [a.id, a.slot]));
  const lukuAjad = {};
  for (const a of tulemus) for (const p of osalised(mang[a.id])) (lukuAjad[p] ||= []).push(a.slot);
  const ootel = loos.mangud.filter((m) => !(m.id in paik));
  const viimane = {};
  for (let slot = 0; ootel.length && slot < 400; slot++) {
    const valmis = ootel.filter((m) => {
      if ((m.soltub || []).some((d) => !(d in paik) || paik[d] + 1 + puhkus > slot)) return false;
      return osalised(m).every((p) => slot >= esimeneSlot(p)
        && !(p in viimane && viimane[p] + 1 + puhkus > slot)
        && !(lukuAjad[p] || []).some((s) => Math.abs(s - slot) <= puhkus));
    });
    const ootus = (m) => osalised(m).reduce((s, p) => s + slot - (p in viimane ? viimane[p] : -1), 0);
    valmis.sort((a, b) => a.ring - b.ring || ootus(b) - ootus(a) || loos.mangud.indexOf(a) - loos.mangud.indexOf(b));
    const hoivatud = new Set();
    const vabad = Array.from({ length: C }, (_, v) => v).filter((v) => !rakud.has(`${slot}|${v}`));
    for (const m of valmis) {
      if (!vabad.length) break;
      const [a, b] = osalised(m);
      if (hoivatud.has(a) || hoivatud.has(b)) continue;
      hoivatud.add(a).add(b);
      const valjak = vabad.shift();
      paik[m.id] = slot;
      viimane[a] = slot;
      viimane[b] = slot;
      tulemus.push({ id: m.id, slot, valjak });
      ootel.splice(ootel.indexOf(m), 1);
    }
  }
  return tulemus.sort((x, y) => x.slot - y.slot || x.valjak - y.valjak);
}

// Korraldaja nihutus: mäng uude aega/väljakule; kui seal on teine mäng, vahetatakse kohad.
// Mõlemad liigutatud mängud lukustuvad.
export function nihuta(ajakava, id, slot, valjak) {
  const see = ajakava.find((a) => a.id === id);
  if (!see) return ajakava;
  const teine = ajakava.find((a) => a.slot === slot && a.valjak === valjak && a.id !== id);
  if (teine) {
    teine.slot = see.slot;
    teine.valjak = see.valjak;
    teine.lukk = true;
  }
  see.slot = slot;
  see.valjak = valjak;
  see.lukk = true;
  return ajakava;
}

// ---------- reeglid ----------
// vead: võimatu olukord, sellist muudatust ei lubata ja sellist kava ei saa avaldada.
// hoiatused: lubatud, aga korraldaja peab teadlikult kinnitama.
export function reeglid(loos, ajakava, seaded, varaseim = {}) {
  const vead = [];
  const hoiatused = [];
  const lisa = (list, kood, tekst, mangud = []) => {
    if (!list.some((x) => x.tekst === tekst)) list.push({ kood, tekst, mangud });
  };
  if (!loos) return { vead, hoiatused };
  const mang = Object.fromEntries(loos.mangud.map((m) => [m.id, m]));
  const C = seaded?.valjakud?.length || 0;
  const puhkus = Number(seaded?.puhkus) || 0;
  const aeg = (slot) => (seaded ? `kell ${kell(seaded, slot)}` : `ajal ${slot + 1}`);

  // Loos
  if (loos.grupid && loos.grupid.length > 1) {
    const suurused = loos.grupid.map((g) => g.mangijad.length);
    if (Math.max(...suurused) - Math.min(...suurused) > 1)
      lisa(vead, "grupid", `Grupid on eri suurusega (${loos.grupid.map((g) => `${g.id}: ${g.mangijad.length}`).join(", ")}). Vahe võib olla kõige rohkem 1.`);
  }
  const koik = loos.grupid ? loos.grupid.flatMap((g) => g.mangijad) : (loos.tabel || []).filter(Boolean);
  const topelt = koik.filter((n, i) => koik.indexOf(n) !== i);
  for (const n of new Set(topelt)) lisa(vead, "topelt", `${n} on loosis kaks korda.`);
  const asetus = Object.fromEntries((loos.asetus || []).map((a) => [a.nimi, a.asetus]));
  if (loos.grupid && loos.grupid.length > 1) {
    const G = loos.grupid.length;
    for (const g of loos.grupid) {
      const paremad = g.mangijad.filter((n) => asetus[n] && asetus[n] <= G);
      if (paremad.length > 1)
        lisa(hoiatused, "asetus", `Grupis ${g.id} on mitu esiasetatut: ${paremad.map((n) => `${n} ${asetus[n]}`).join(", ")}.`);
    }
  }
  if (loos.formaat === "ko" && loos.tabel) {
    const T = loos.tabel.length;
    for (let i = 0; i < T; i += 2)
      if (!loos.tabel[i] && !loos.tabel[i + 1])
        lisa(hoiatused, "vabapaas", `Tabeli paaris ${i / 2 + 1} on kaks vaba pääsu: järgmises ringis pääseb keegi mänguta edasi.`);
    const osa = (n, jagu) => Math.floor(loos.tabel.indexOf(n) / (T / jagu));
    const nimi = (s) => Object.keys(asetus).find((n) => asetus[n] === s);
    const [a1, a2] = [nimi(1), nimi(2)];
    if (a1 && a2 && loos.tabel.includes(a1) && loos.tabel.includes(a2) && osa(a1, 2) === osa(a2, 2))
      lisa(hoiatused, "asetus", `1. ja 2. asetus (${a1}, ${a2}) on samas tabelipooles ja võivad kohtuda enne finaali.`);
    if (T >= 8) {
      const neli = [1, 2, 3, 4].map(nimi).filter((n) => n && loos.tabel.includes(n));
      for (let i = 0; i < neli.length; i++)
        for (let j = i + 1; j < neli.length; j++)
          if (osa(neli[i], 4) === osa(neli[j], 4))
            lisa(hoiatused, "asetus", `${neli[i]} ${asetus[neli[i]]} ja ${neli[j]} ${asetus[neli[j]]} on samas tabeliveerandis.`);
    }
  }
  if (!ajakava) return { vead, hoiatused };

  // Ajakava
  const kus = {};
  for (const a of ajakava) if (mang[a.id]) kus[a.id] = a;
  for (const m of loos.mangud) if (!kus[m.id]) lisa(vead, "puudub", `${m.nimi}: ajakavas puudub.`, [m.id]);
  const rakk = {};
  for (const a of Object.values(kus)) {
    if (C && !(a.valjak >= 0 && a.valjak < C)) lisa(vead, "valjak", `${mang[a.id].nimi}: väljakut pole olemas.`, [a.id]);
    const k = `${a.slot}|${a.valjak}`;
    if (rakk[k]) lisa(vead, "rakk", `${aeg(a.slot)} on samal väljakul kaks mängu.`, [rakk[k], a.id]);
    rakk[k] = a.id;
  }
  const mangijaAjad = {};
  for (const a of Object.values(kus))
    for (const p of osalised(mang[a.id])) (mangijaAjad[p] ||= []).push(a);
  for (const [p, list] of Object.entries(mangijaAjad)) {
    list.sort((x, y) => x.slot - y.slot);
    for (let i = 1; i < list.length; i++) {
      const vahe = list[i].slot - list[i - 1].slot;
      if (vahe === 0) lisa(vead, "korraga", `${p} mängib ${aeg(list[i].slot)} kahes mängus korraga.`, [list[i - 1].id, list[i].id]);
      else if (vahe < 1 + puhkus) lisa(hoiatused, "puhkus", `${p}: ${aeg(list[i - 1].slot)} ja ${aeg(list[i].slot)} järjest, puhkust pole.`, [list[i - 1].id, list[i].id]);
    }
  }
  for (const a of Object.values(kus)) {
    const m = mang[a.id];
    for (const d of m.soltub || []) {
      if (!kus[d]) continue;
      if (kus[d].slot >= a.slot) lisa(vead, "jarjekord", `${m.nimi} on enne mängu „${mang[d].nimi}“, millest selle osalised selguvad.`, [d, a.id]);
      else if (kus[d].slot + 1 + puhkus > a.slot && puhkus)
        lisa(hoiatused, "puhkus", `${m.nimi} algab kohe pärast mängu „${mang[d].nimi}“, puhkust pole.`, [d, a.id]);
    }
    if (seaded)
      for (const p of [m.p1, m.p2]) {
        const v = minutid(varaseim[p]);
        if (p && v !== null && minutid(seaded.algus) + a.slot * seaded.pikkus < v)
          lisa(hoiatused, "varaseim", `${p} mängib ${aeg(a.slot)}, aga soovis alustada kõige varem ${varaseim[p]}.`, [a.id]);
      }
  }
  return { vead, hoiatused };
}

// Ühilduvus: kõik märkused tekstina.
export function kontrolli(loos, ajakava, seaded, varaseim = {}) {
  const r = reeglid(loos, ajakava, seaded, varaseim);
  return [...r.vead, ...r.hoiatused].map((x) => x.tekst);
}

// ---------- kalender ----------

export function ics(etapp, read) {
  const kp = etapp.kuupaev.replace(/-/g, "");
  const aeg = (min) => `${kp}T${hhmm(min).replace(":", "")}00`;
  const sundmus = (r) => [
    "BEGIN:VEVENT",
    `UID:${etapp.id}-${r.id}@vus`,
    `DTSTAMP:${kp}T000000Z`,
    `DTSTART:${aeg(r.algus)}`,
    `DTEND:${aeg(r.algus + r.pikkus)}`,
    `SUMMARY:${r.pealkiri}`.replace(/[,;]/g, (c) => `\\${c}`),
    `LOCATION:${(r.koht || "").replace(/[,;]/g, (c) => `\\${c}`)}`,
    "END:VEVENT",
  ];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//VUS//Viljandi//ET", ...read.flatMap(sundmus), "END:VCALENDAR"].join("\r\n");
}
