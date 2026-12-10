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
    kirjeldus: "Põhitabel asetusega: kaotaja langeb välja, poolfinaalide kaotajad mängivad 3. kohale.",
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

export function loosi(asetatud, formaat, seeme) {
  const f = FORMAADID[formaat];
  if (!f) throw new Error(`Tundmatu formaat: ${formaat}`);
  const loos = { formaat, seeme, asetus: asetatud, logi: [] };
  if (formaat === "ko") {
    let suurus = 4;
    while (suurus < asetatud.length) suurus *= 2;
    loos.tabel = tabeliJarjekord(suurus).map((s) => (s <= asetatud.length ? asetatud[s - 1].nimi : null));
  } else {
    const G = f.grupid;
    loos.grupid = Array.from({ length: G }, (_, i) => ({ id: "ABCD"[i], mangijad: [] }));
    // „Madu“: 1→A, 2→B, 3→C, 4→C, 5→B, 6→A …
    asetatud.forEach((m, i) => {
      const r = Math.floor(i / G), c = i % G;
      loos.grupid[r % 2 ? G - 1 - c : c].mangijad.push(m.nimi);
    });
  }
  loos.mangud = ehitaMangud(loos);
  return loos;
}

export function ehitaMangud(loos) {
  return loos.formaat === "ko" ? tabeliMangud(loos.tabel) : grupiMangud(loos);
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

function tabeliMangud(tabel) {
  const mangud = [];
  let praegu = tabel.map((nimi) => (nimi ? { nimi } : null));
  let ring = 1;
  let poolfinaalid = [];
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
  return mangud;
}

// Kahe mängija vahetus loosis (korraldaja käsitsi muudatus); mängud ehitatakse uuesti.
export function vaheta(loos, nimi1, nimi2, pohjus) {
  const asenda = (n) => (n === nimi1 ? nimi2 : n === nimi2 ? nimi1 : n);
  if (loos.formaat === "ko") loos.tabel = loos.tabel.map(asenda);
  else loos.grupid = loos.grupid.map((g) => ({ ...g, mangijad: g.mangijad.map(asenda) }));
  loos.mangud = ehitaMangud(loos);
  loos.logi = [...(loos.logi || []), { nimi1, nimi2, pohjus: pohjus || "" }];
  return loos;
}

// ---------- ajakava ----------

export const osalised = (m) => [m.p1 || m.s1, m.p2 || m.s2];

// Ahne paigutus: igasse vabasse väljakuaega mäng, mille mõlemad osalised on vabad,
// puhanud ja saabunud; eelistatakse varasemat ringi ja kauem oodanuid.
export function teeAjakava(loos, seaded, varaseim = {}) {
  const C = seaded.valjakud.length;
  const puhkus = Number(seaded.puhkus) || 0;
  const alg = minutid(seaded.algus);
  const esimeneSlot = (nimi) => {
    const v = minutid(varaseim[nimi]);
    return v === null ? 0 : Math.max(0, Math.ceil((v - alg) / seaded.pikkus));
  };
  const ootel = loos.mangud.slice();
  const paik = {};
  const viimane = {};
  const tulemus = [];
  for (let slot = 0; ootel.length && slot < 400; slot++) {
    const valmis = ootel.filter((m) => {
      if ((m.soltub || []).some((d) => !(d in paik) || paik[d] + 1 + puhkus > slot)) return false;
      return osalised(m).every((p) => slot >= esimeneSlot(p) && !(p in viimane && viimane[p] + 1 + puhkus > slot));
    });
    const ootus = (m) => osalised(m).reduce((s, p) => s + slot - (p in viimane ? viimane[p] : -1), 0);
    valmis.sort((a, b) => a.ring - b.ring || ootus(b) - ootus(a) || loos.mangud.indexOf(a) - loos.mangud.indexOf(b));
    const hoivatud = new Set();
    let valjak = 0;
    for (const m of valmis) {
      if (valjak >= C) break;
      const [a, b] = osalised(m);
      if (hoivatud.has(a) || hoivatud.has(b)) continue;
      hoivatud.add(a).add(b);
      paik[m.id] = slot;
      viimane[a] = slot;
      viimane[b] = slot;
      tulemus.push({ id: m.id, slot, valjak });
      valjak++;
      ootel.splice(ootel.indexOf(m), 1);
    }
  }
  return tulemus;
}

// Korraldaja nihutus: mäng uude aega/väljakule; kui seal on teine mäng, vahetatakse kohad.
export function nihuta(ajakava, id, slot, valjak) {
  const see = ajakava.find((a) => a.id === id);
  if (!see) return ajakava;
  const teine = ajakava.find((a) => a.slot === slot && a.valjak === valjak && a.id !== id);
  if (teine) {
    teine.slot = see.slot;
    teine.valjak = see.valjak;
  }
  see.slot = slot;
  see.valjak = valjak;
  return ajakava;
}

// Hoiatused pärast käsitsi muutmist: topelt mängija, järjekorra rikkumine, ajakavast puuduv mäng.
export function kontrolli(loos, ajakava, seaded, varaseim = {}) {
  const hoiatused = [];
  const kus = Object.fromEntries(ajakava.map((a) => [a.id, a]));
  for (const m of loos.mangud) if (!kus[m.id]) hoiatused.push(`${m.nimi}: ajakavas puudub`);
  const slotiti = {};
  for (const a of ajakava) {
    const m = loos.mangud.find((x) => x.id === a.id);
    if (!m) continue;
    for (const p of osalised(m)) {
      const k = `${a.slot}|${p}`;
      if (slotiti[k]) hoiatused.push(`${p} mängib ${seaded ? `kell ${kell(seaded, a.slot)}` : "samal ajal"} kahes mängus korraga`);
      slotiti[k] = true;
    }
    if (seaded)
      for (const p of [m.p1, m.p2]) {
        const v = minutid(varaseim[p]);
        if (p && v !== null && minutid(seaded.algus) + a.slot * seaded.pikkus < v)
          hoiatused.push(`${p} mängib enne soovitud aega (${varaseim[p]})`);
      }
    for (const d of m.soltub || [])
      if (kus[d] && kus[d].slot >= a.slot) hoiatused.push(`${m.nimi} on enne mängu, millest selle osalised selguvad`);
  }
  return [...new Set(hoiatused)];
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
