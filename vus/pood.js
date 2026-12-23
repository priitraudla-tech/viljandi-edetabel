// Andmete pood lehtedele: üks funktsioon kutsu(toiming, andmed).
// Päris süsteemis (Cloudflare, D1 seadistatud) läheb kutse /api/vus/<toiming>.
// Kui server ei vasta päris režiimis, töötab demo: sama teenus jookseb brauseris,
// andmed on localStorage'is ja kirjad demo-postkastis.

import { kaivita, tallinnaAeg } from "./teenus.js";

export const BAAS = new URL("..", import.meta.url).href.replace(/\/$/, "");
const VOTI = "vus_demo_v1";

let info = null;

export async function reziim() {
  if (info) return info;
  const q = new URLSearchParams(location.search);
  if (q.has("demo")) sessionStorage.setItem("vus_demo", "1");
  if (!sessionStorage.getItem("vus_demo")) {
    try {
      const r = await fetch(`${BAAS}/api/vus/olek`, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        if (j.mode === "live") return (info = { reziim: "live", ...j });
      }
    } catch (e) {
      // võrguviga: jääb demo
    }
  }
  return (info = { reziim: "demo" });
}

export async function kutsu(toiming, andmed = {}) {
  const r = await reziim();
  return r.reziim === "live" ? kutsuServerit(toiming, andmed) : kutsuDemot(toiming, andmed);
}

async function kutsuServerit(toiming, andmed) {
  const headers = { "content-type": "application/json" };
  const r = await fetch(`${BAAS}/api/vus/${toiming}`, { method: "POST", headers, body: JSON.stringify(andmed) });
  const j = await r.json().catch(() => ({ viga: "Server ei vastanud. Proovi hetke pärast uuesti." }));
  if (!r.ok) {
    const e = new Error(j.viga || "Midagi läks valesti.");
    e.kood = r.status;
    e.andmed = j;
    throw e;
  }
  return j;
}

// ---------- demo ----------

const klooni = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

function loeDemo() {
  try {
    return JSON.parse(localStorage.getItem(VOTI));
  } catch (e) {
    return null;
  }
}

function salvestaDemo(d) {
  try {
    localStorage.setItem(VOTI, JSON.stringify(d));
  } catch (e) {
    // privaatrežiim: demo töötab, aga ei püsi
  }
}

class DemoRepo {
  constructor(d) {
    this.d = d;
  }
  async etapid() {
    return Object.values(this.d.etapid).map(klooni);
  }
  async etapp(id) {
    return klooni(this.d.etapid[id]) || null;
  }
  async salvestaEtapp(e) {
    this.d.etapid[e.id] = klooni(e);
    salvestaDemo(this.d);
  }
  async kustutaEtapp(id) {
    delete this.d.etapid[id];
    salvestaDemo(this.d);
  }
  async registreeringud(etappId) {
    return Object.values(this.d.regs).filter((r) => r.etappId === etappId).map(klooni);
  }
  async registreering(id) {
    return klooni(this.d.regs[id]) || null;
  }
  async registreeringRasiga(rasi) {
    return klooni(Object.values(this.d.regs).find((r) => r.tokenRasi === rasi || r.vanadRasid?.includes(rasi))) || null;
  }
  async salvestaReg(r) {
    this.d.regs[r.id] = klooni(r);
    salvestaDemo(this.d);
  }
  async salvestaRegid(list) {
    for (const r of list) this.d.regs[r.id] = klooni(r);
    salvestaDemo(this.d);
  }
  async mangijad() {
    return Object.values(this.d.mangijad).map(klooni);
  }
  async salvestaMangijad(list) {
    for (const m of list) this.d.mangijad[m.id] = klooni(m);
    salvestaDemo(this.d);
  }
  async kustutaMangija(id) {
    delete this.d.mangijad[id];
    salvestaDemo(this.d);
  }
  async kustutaReg(id) {
    delete this.d.regs[id];
    salvestaDemo(this.d);
  }
}

function demoKontekst(d) {
  return {
    repo: new DemoRepo(d),
    base: BAAS,
    nyyd: () => tallinnaAeg(),
    testreziim: true,
    saada: async (kiri) => {
      d.postkast.unshift({ aeg: new Date().toISOString(), ...kiri });
      d.postkast = d.postkast.slice(0, 60);
      salvestaDemo(d);
    },
  };
}

let demoAndmed = null;

async function laeDemo() {
  if (demoAndmed) return demoAndmed;
  const d = loeDemo();
  if (d && d.versioon === 3) return (demoAndmed = d);
  demoAndmed = { versioon: 3, etapid: {}, regs: {}, mangijad: {}, postkast: [] };
  await kulvaDemo(demoAndmed);
  salvestaDemo(demoAndmed);
  return demoAndmed;
}

async function kutsuDemot(toiming, andmed) {
  const d = await laeDemo();
  try {
    return await kaivita(demoKontekst(d), toiming, klooni(andmed), true);
  } catch (e) {
    const v = new Error(e.message);
    v.kood = e.kood || 500;
    v.andmed = e.andmed || {};
    throw v;
  }
}

export async function postkast() {
  return (await laeDemo()).postkast;
}

export async function lahtestaDemo() {
  localStorage.removeItem(VOTI);
  demoAndmed = null;
  await laeDemo();
}

// ---------- edetabel ----------

let edetabelVahemalu = null;
export async function edetabel() {
  if (edetabelVahemalu) return edetabelVahemalu;
  try {
    const j = await (await fetch(`${BAAS}/data/current.json`, { cache: "no-cache" })).json();
    const read = j.players.slice().sort((a, b) => a.rank - b.rank);
    edetabelVahemalu = { nimed: read.map((p) => p.name), kohad: read.map((p) => p.rank), seis: j.title };
  } catch (e) {
    edetabelVahemalu = { nimed: [], kohad: [], seis: "" };
  }
  return edetabelVahemalu;
}

// Demo algandmed: üks avatud etapp ja üks juba loositud näidis, nimed edetabelist.
async function kulvaDemo(d) {
  const ctx = demoKontekst(d);
  const { nimed, kohad } = await edetabel();
  const n = nimed.length >= 16 ? nimed : [
    "Heimar Mirka", "Priit Raudla", "Reevo Kirna", "Viljar Vahemaa", "Henri Liiv", "Ilja Balabko",
    "Andrus Jürgenson", "Priit Pihl", "Gabriel Tralla", "Eneli Pihl", "Lauri Tõnisalu", "Marcel Mikiver",
  ];
  const valjakud = ["Kaalu 2 · väljak 1", "Kaalu 2 · väljak 2"];
  const toiming = (t, a) => kaivita(ctx, t, a, true);
  // Kuupäevad tänasest: näidis järgmisel laupäeval, avatud etapp kaks nädalat hiljem.
  const laupaev = (paevi) => {
    const t = new Date(Date.now() + paevi * 864e5);
    t.setUTCDate(t.getUTCDate() + ((6 - t.getUTCDay() + 7) % 7));
    return t.toISOString().slice(0, 10);
  };
  const enne = (kp, paevi) => new Date(Date.parse(kp) - paevi * 864e5).toISOString().slice(0, 10);
  const kp1 = laupaev(3), kp2 = laupaev(17);

  const naidis = await toiming("h-salvesta-etapp", {
    nimi: "Näidisetapp (loositud)", kuupaev: kp1, koht: "Kaalu 2 sisehall", tasu: "10 €",
    tahtaeg: `${enne(kp1, 2)}T20:00`, max: 12, algus: "10:00", pikkus: 45, puhkus: 0, valjakud,
    info: "Valmis näide: nii näeb välja avaldatud loos ja ajakava.",
  });
  for (const nimi of [n[0], n[1], n[2], n[3], n[5], n[6], n[8], n[10], n[11]])
    await toiming("h-lisa-osaleja", { id: naidis.etapp.id, nimi });
  await toiming("h-olek", { id: naidis.etapp.id, olek: "suletud" });
  await toiming("h-loosi", { id: naidis.etapp.id, seeme: "naidis", edetabel: nimed, kohad });
  await toiming("h-avalda", { id: naidis.etapp.id });

  const tabel = await toiming("h-salvesta-etapp", {
    nimi: "Näidis: põhitabel (13 osalejat)", kuupaev: laupaev(10), koht: "Kaalu 2 sisehall", tasu: "10 €",
    max: 16, algus: "09:00", pikkus: 45, puhkus: 0, valjakud: [...valjakud, "Kaalu 2 · väljak 3"],
    info: "Näide suuremast etapist: väljalangemisega põhitabel ja 3. koha mäng.",
  });
  for (const nimi of n.slice(0, 13)) await toiming("h-lisa-osaleja", { id: tabel.etapp.id, nimi });
  await toiming("h-olek", { id: tabel.etapp.id, olek: "suletud" });
  await toiming("h-loosi", { id: tabel.etapp.id, formaat: "ko", seeme: "tabel", edetabel: nimed, kohad });
  await toiming("h-avalda", { id: tabel.etapp.id });

  const avatud = await toiming("h-salvesta-etapp", {
    nimi: "VÜS järgmine etapp (demo)", kuupaev: kp2, koht: "Kaalu 2 sisehall", tasu: "10 € kohapeal",
    tahtaeg: `${enne(kp2, 2)}T20:00`, max: 9, algus: "10:00", pikkus: 45, puhkus: 0, valjakud,
    info: "Üksikmäng, üks sett kuni 6 (6:6 juures tie-break). Palun ole kohal 15 minutit enne oma esimest mängu.",
  });
  for (const nimi of [n[1], n[2], n[4], n[7], n[9]]) await toiming("h-lisa-osaleja", { id: avatud.etapp.id, nimi });
  await toiming("h-olek", { id: avatud.etapp.id, olek: "avatud" });
  await toiming("h-impordi-mangijad", { mangijad: n.slice(0, 14).map((nimi, i) => ({ nimi, email: i < 12 ? `mangija${i + 1}@naide.ee` : "", telefon: "" })) });
  d.postkast = [];
}
