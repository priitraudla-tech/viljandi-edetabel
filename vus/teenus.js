// VÜS registreerimise ja turniiri teenus. Sama loogika töötab kahes kohas:
//  - brauseri demos (andmed localStorage'is, kirjad demo-postkastis)
//  - Cloudflare Pages Functionis (andmed D1-s, kirjad Resendi kaudu)
// Hoidla (repo) ja kirjade saatja antakse sisse kontekstiga `ctx`.

import {
  aseta, loosi, vaikeFormaat, sobivadFormaadid, FORMAADID, teeAjakava,
  nihuta as nihutaAjakavas, vaheta as vahetaLoosis, kontrolli, kell, osalised, norm,
} from "./core.js";

export class Viga extends Error {
  constructor(sonum, kood = 400) {
    super(sonum);
    this.kood = kood;
  }
}

const SAILITUS_PAEVI = 60;

// ---------- abid ----------

export function tallinnaAeg(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Tallinn", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function juhuslik(baite = 18) {
  const b = new Uint8Array(baite);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function rasi(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const tekst = (v, max) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const EPOST = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KELL = /^([01]?\d|2[0-3]):[0-5]\d$/;
const KUUPAEV = /^\d{4}-\d{2}-\d{2}$/;
const KUUD = ["jaanuar", "veebruar", "märts", "aprill", "mai", "juuni", "juuli", "august", "september", "oktoober", "november", "detsember"];
const PAEVAD = ["pühapäev", "esmaspäev", "teisipäev", "kolmapäev", "neljapäev", "reede", "laupäev"];

export function kuupaevTekst(kp) {
  const [a, k, p] = kp.split("-").map(Number);
  const nadalapaev = PAEVAD[new Date(Date.UTC(a, k - 1, p)).getUTCDay()];
  return `${nadalapaev}, ${p}. ${KUUD[k - 1]} ${a}`;
}
const tahtaegTekst = (t) => (t ? `${kuupaevTekst(t.slice(0, 10))} kell ${t.slice(11, 16)}` : "");

export function tegelikOlek(e, nyyd) {
  if (e.olek === "avatud" && e.tahtaeg && nyyd >= e.tahtaeg) return "suletud";
  return e.olek;
}

const jarjestatud = (regs) => regs.slice().sort((a, b) => (a.aeg < b.aeg ? -1 : a.aeg > b.aeg ? 1 : 0));

function avalikEtapp(e, regs, nyyd) {
  const r = jarjestatud(regs);
  return {
    id: e.id,
    nimi: e.nimi,
    kuupaev: e.kuupaev,
    koht: e.koht,
    info: e.info || "",
    tasu: e.tasu || "",
    tahtaeg: e.tahtaeg || "",
    max: e.max || null,
    olek: tegelikOlek(e, nyyd),
    osalejad: r.filter((x) => x.olek === "osaleja").map((x) => x.nimi),
    ootel: r.filter((x) => x.olek === "ootel").length,
    avalik: e.avalik || null,
  };
}

export function mangijaMangud(avalik, nimi) {
  if (!avalik) return [];
  const kus = Object.fromEntries(avalik.ajakava.map((a) => [a.id, a]));
  return avalik.loos.mangud
    .filter((m) => m.p1 === nimi || m.p2 === nimi)
    .map((m) => ({
      ...m,
      slot: kus[m.id]?.slot,
      kell: kus[m.id] ? kell(avalik.seaded, kus[m.id].slot) : "",
      valjak: kus[m.id] ? avalik.seaded.valjakud[kus[m.id].valjak] : "",
      vastane: m.p1 === nimi ? m.p2 || m.s2 : m.p1 || m.s1,
    }))
    .sort((a, b) => (a.slot ?? 999) - (b.slot ?? 999));
}

async function leiaTokeniga(ctx, t) {
  if (!t || String(t).length < 16) throw new Viga("Link on vigane või aegunud.", 404);
  const r = await ctx.repo.registreeringRasiga(await rasi(t));
  if (!r) throw new Viga("Link on vigane või aegunud. Uue lingi saad etapi lehelt.", 404);
  const e = await ctx.repo.etapp(r.etappId);
  if (!e) throw new Viga("Etappi enam ei ole.", 404);
  return { r, e };
}

const isiklikLink = (ctx, token) => `${ctx.base}/vus/minu/?t=${token}`;

function allkiri(e) {
  return `\n\n—\n${e.nimi} · ${kuupaevTekst(e.kuupaev)} · ${e.koht}\nViljandi üksikmängu sari (VÜS)`;
}

// Kohapaigutus kinnitamisel: osaleja või ootenimekiri.
function paiguta(e, r, regs) {
  const teisi = regs.filter((x) => x.olek === "osaleja" && x.id !== r.id).length;
  const loositud = ["loositud", "avaldatud"].includes(e.olek);
  r.olek = loositud || (e.max && teisi >= e.max) ? "ootel" : "osaleja";
  r.kinnitatud = new Date().toISOString();
}

async function edutaOotelt(ctx, e) {
  const regs = await ctx.repo.registreeringud(e.id);
  const osalejaid = regs.filter((x) => x.olek === "osaleja").length;
  if (e.max && osalejaid >= e.max) return;
  const jargmine = jarjestatud(regs).find((x) => x.olek === "ootel");
  if (!jargmine) return;
  jargmine.olek = "osaleja";
  await ctx.repo.salvestaReg(jargmine);
  if (jargmine.email)
    await ctx.saada({
      kellele: jargmine.email,
      teema: `Vabanes koht: ${e.nimi}`,
      tekst: `Tere, ${jargmine.nimi}!\n\nEtapil vabanes koht ja sa oled nüüd osalejate nimekirjas.\nOma registreeringut näed samalt isiklikult lingilt, mille said registreerudes.${allkiri(e)}`,
    });
}

// ---------- mängija toimingud ----------

async function etapid(ctx) {
  const nyyd = ctx.nyyd();
  const koik = await ctx.repo.etapid();
  const valja = [];
  for (const e of koik.filter((x) => x.olek !== "mustand").sort((a, b) => (a.kuupaev < b.kuupaev ? -1 : 1)))
    valja.push(avalikEtapp(e, await ctx.repo.registreeringud(e.id), nyyd));
  return { etapid: valja };
}

async function etapp(ctx, { id }) {
  const e = await ctx.repo.etapp(id);
  if (!e || e.olek === "mustand") throw new Viga("Etappi ei leitud.", 404);
  return { etapp: avalikEtapp(e, await ctx.repo.registreeringud(e.id), ctx.nyyd()) };
}

async function registreeru(ctx, a) {
  const e = await ctx.repo.etapp(a.etappId);
  if (!e || e.olek === "mustand") throw new Viga("Etappi ei leitud.", 404);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud") throw new Viga("Registreerimine sellele etapile on suletud.");
  const nimi = tekst(a.nimi, 60);
  const email = tekst(a.email, 120).toLowerCase();
  const telefon = tekst(a.telefon, 30);
  const markus = tekst(a.markus, 300);
  const varaseim = tekst(a.varaseim, 5);
  if (nimi.length < 3 || !nimi.includes(" ")) throw new Viga("Palun kirjuta ees- ja perekonnanimi.");
  if (!EPOST.test(email)) throw new Viga("E-posti aadress ei tundu õige.");
  if (varaseim && !KELL.test(varaseim)) throw new Viga("Kellaaeg kujul 11:00.");
  if (!a.noustun) throw new Viga("Registreerumiseks on vaja nõusolekut andmete kasutamisega.");

  const regs = await ctx.repo.registreeringud(e.id);
  const token = juhuslik();
  let r = regs.find((x) => x.email === email && x.olek !== "loobunud");
  if (r) {
    r.tokenRasi = await rasi(token);
  } else {
    r = {
      id: juhuslik(9), etappId: e.id, nimi, email, telefon, markus, varaseim,
      olek: "kinnitamata", makstud: false, aeg: new Date().toISOString(), tokenRasi: await rasi(token),
    };
  }
  await ctx.repo.salvestaReg(r);
  const link = isiklikLink(ctx, token);
  await ctx.saada({
    kellele: email,
    teema: `Kinnita registreerumine: ${e.nimi}`,
    tekst:
      `Tere, ${r.nimi}!\n\nKinnita oma registreerumine sellel lingil:\n${link}\n\n` +
      `Sama link on sinu isiklik leht: seal näed oma olekut, hiljem ka loosi ja mänguaegu, ning saad vajadusel loobuda.\n` +
      `Kui sa ei registreerunud, ära tee midagi: ilma kinnituseta registreering ei kehti.${allkiri(e)}`,
    link,
  });
  return {
    teade: "Saatsime sulle kirja. Registreering kehtib pärast seda, kui klõpsad kirjas oleval lingil.",
    ...(ctx.testreziim ? { link } : {}),
  };
}

async function minu(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  let kinnitati = false;
  if (r.olek === "kinnitamata") {
    paiguta(e, r, await ctx.repo.registreeringud(e.id));
    await ctx.repo.salvestaReg(r);
    kinnitati = true;
    await ctx.saada({
      kellele: r.email,
      teema: r.olek === "osaleja" ? `Oled kirjas: ${e.nimi}` : `Ootenimekirjas: ${e.nimi}`,
      tekst:
        (r.olek === "osaleja"
          ? `Tere, ${r.nimi}!\n\nRegistreering on kinnitatud, oled osalejate nimekirjas.`
          : `Tere, ${r.nimi}!\n\nEtapp on täis, oled ootenimekirjas. Kui keegi loobub, saad kirja.`) +
        `\nLoosi ja ajakava saadame pärast registreerimise sulgumist.\nIsiklik leht: sama link, millega registreeringu kinnitasid.${allkiri(e)}`,
    });
  }
  const regs = jarjestatud(await ctx.repo.registreeringud(e.id));
  const ootejrk = r.olek === "ootel" ? regs.filter((x) => x.olek === "ootel").findIndex((x) => x.id === r.id) + 1 : null;
  const avalik = avalikEtapp(e, regs, ctx.nyyd());
  return {
    kinnitati,
    reg: {
      nimi: r.nimi, email: r.email, telefon: r.telefon, markus: r.markus, varaseim: r.varaseim,
      olek: r.olek, makstud: !!r.makstud, ootejrk,
    },
    etapp: avalik,
    mangud: mangijaMangud(e.avalik, r.nimi),
    saabLoobuda: avalik.olek === "avatud" && r.olek !== "loobunud",
  };
}

async function loobu(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud")
    throw new Viga("Registreerimise tähtaeg on möödas. Loobumiseks võta ühendust korraldajaga.");
  const oli = r.olek;
  r.olek = "loobunud";
  await ctx.repo.salvestaReg(r);
  if (oli === "osaleja") await edutaOotelt(ctx, e);
  return { teade: "Loobumine on kirjas." };
}

async function kustutaAndmed(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  const avatud = tegelikOlek(e, ctx.nyyd()) === "avatud";
  const oli = r.olek;
  if (avatud) r.olek = "loobunud";
  r.email = null;
  r.telefon = "";
  r.markus = "";
  r.tokenRasi = null;
  await ctx.repo.salvestaReg(r);
  if (avatud && oli === "osaleja") await edutaOotelt(ctx, e);
  return {
    teade: avatud
      ? "Kontaktandmed on kustutatud ja registreering tühistatud."
      : "Kontaktandmed on kustutatud. Nimi jääb loosi ja tulemustesse.",
  };
}

async function uusLink(ctx, { etappId, email }) {
  const e = await ctx.repo.etapp(etappId);
  const aadress = tekst(email, 120).toLowerCase();
  if (e && EPOST.test(aadress)) {
    const r = (await ctx.repo.registreeringud(e.id)).find((x) => x.email === aadress && x.olek !== "loobunud");
    if (r) {
      const token = juhuslik();
      r.tokenRasi = await rasi(token);
      await ctx.repo.salvestaReg(r);
      const link = isiklikLink(ctx, token);
      await ctx.saada({
        kellele: aadress,
        teema: `Sinu link: ${e.nimi}`,
        tekst: `Tere, ${r.nimi}!\n\nSinu isiklik leht:\n${link}\n\nVana link enam ei kehti.${allkiri(e)}`,
        link,
      });
      if (ctx.testreziim) return { teade: "Uus link on teel.", link };
    }
  }
  return { teade: "Kui see aadress on etapile registreeritud, on uus link teel." };
}

// ---------- korraldaja toimingud ----------

function haldusEtapp(e, regs) {
  return {
    ...e,
    loendus: {
      osalejaid: regs.filter((x) => x.olek === "osaleja").length,
      ootel: regs.filter((x) => x.olek === "ootel").length,
      kinnitamata: regs.filter((x) => x.olek === "kinnitamata").length,
    },
    hoiatused: e.loos && e.ajakava
      ? kontrolli(e.loos, e.ajakava, e.seaded,
        Object.fromEntries(regs.filter((x) => x.olek === "osaleja" && x.varaseim).map((x) => [x.nimi, x.varaseim])))
      : [],
    sobivad: sobivadFormaadid(regs.filter((x) => x.olek === "osaleja").length),
  };
}

async function laeEtapp(ctx, id) {
  const e = await ctx.repo.etapp(id);
  if (!e) throw new Viga("Etappi ei leitud.", 404);
  return e;
}

async function vasta(ctx, e) {
  await ctx.repo.salvestaEtapp(e);
  return { etapp: haldusEtapp(e, await ctx.repo.registreeringud(e.id)) };
}

// Kontaktandmed kustuvad SAILITUS_PAEVI päeva pärast etappi.
async function puhasta(ctx) {
  const tana = tallinnaAeg(new Date(Date.now() - SAILITUS_PAEVI * 864e5)).slice(0, 10);
  for (const e of await ctx.repo.etapid()) {
    if (e.kuupaev >= tana) continue;
    for (const r of await ctx.repo.registreeringud(e.id)) {
      if (!r.email && !r.telefon && !r.markus) continue;
      r.email = null;
      r.telefon = "";
      r.markus = "";
      r.tokenRasi = null;
      await ctx.repo.salvestaReg(r);
    }
  }
}

async function hEtapid(ctx) {
  await puhasta(ctx);
  const koik = (await ctx.repo.etapid()).sort((a, b) => (a.kuupaev < b.kuupaev ? 1 : -1));
  const valja = [];
  for (const e of koik) valja.push(haldusEtapp(e, await ctx.repo.registreeringud(e.id)));
  return { etapid: valja, nyyd: ctx.nyyd() };
}

async function hEtapp(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  return { etapp: haldusEtapp(e, await ctx.repo.registreeringud(e.id)) };
}

async function hSalvestaEtapp(ctx, a) {
  const nimi = tekst(a.nimi, 80);
  const kuupaev = tekst(a.kuupaev, 10);
  if (nimi.length < 3) throw new Viga("Etapi nimi on puudu.");
  if (!KUUPAEV.test(kuupaev)) throw new Viga("Kuupäev on puudu.");
  const valjakud = (Array.isArray(a.valjakud) ? a.valjakud : String(a.valjakud || "").split("\n"))
    .map((v) => tekst(v, 40)).filter(Boolean).slice(0, 8);
  if (!valjakud.length) throw new Viga("Lisa vähemalt üks väljak.");
  const seaded = {
    algus: KELL.test(tekst(a.algus, 5)) ? tekst(a.algus, 5).padStart(5, "0") : "10:00",
    pikkus: Math.min(120, Math.max(20, Number(a.pikkus) || 45)),
    puhkus: Math.min(3, Math.max(0, Number(a.puhkus) || 0)),
    valjakud,
  };
  const tahtaeg = tekst(a.tahtaeg, 16);
  if (tahtaeg && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(tahtaeg)) throw new Viga("Tähtaeg kujul kuupäev ja kellaaeg.");
  const max = a.max ? Math.min(64, Math.max(2, Number(a.max))) : null;

  let e = a.id ? await ctx.repo.etapp(a.id) : null;
  if (!e) {
    const olemas = new Set((await ctx.repo.etapid()).map((x) => x.id));
    let id = kuupaev;
    for (let i = 2; olemas.has(id); i++) id = `${kuupaev}-${i}`;
    e = { id, olek: "mustand", loodud: new Date().toISOString() };
  }
  Object.assign(e, {
    nimi, kuupaev, koht: tekst(a.koht, 80), info: tekst(a.info, 500), tasu: tekst(a.tasu, 60),
    tahtaeg, max, seaded,
  });
  if (e.loos) e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e));
  if (e.loos) e.muudetud = true;
  return vasta(ctx, e);
}

async function hKustutaEtapp(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  for (const r of await ctx.repo.registreeringud(e.id)) await ctx.repo.kustutaReg(r.id);
  await ctx.repo.kustutaEtapp(e.id);
  return { teade: "Etapp on kustutatud." };
}

async function hOlek(ctx, { id, olek }) {
  const e = await laeEtapp(ctx, id);
  if (!["mustand", "avatud", "suletud"].includes(olek)) throw new Viga("Tundmatu olek.");
  if (["loositud", "avaldatud"].includes(e.olek) && olek !== "suletud")
    throw new Viga("Loositud etappi ei saa uuesti avada. Kustuta loos, kui on vaja.");
  e.olek = olek;
  if (olek === "avatud" && e.tahtaeg && ctx.nyyd() >= e.tahtaeg) e.tahtaeg = "";
  return vasta(ctx, e);
}

async function hOsalejad(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  const regs = jarjestatud(await ctx.repo.registreeringud(e.id)).map(({ tokenRasi, ...r }) => r);
  return { osalejad: regs };
}

async function hLisaOsaleja(ctx, { id, nimi, email, telefon }) {
  const e = await laeEtapp(ctx, id);
  const n = tekst(nimi, 60);
  if (n.length < 3) throw new Viga("Nimi on puudu.");
  const aadress = tekst(email, 120).toLowerCase();
  if (aadress && !EPOST.test(aadress)) throw new Viga("E-posti aadress ei tundu õige.");
  const regs = await ctx.repo.registreeringud(e.id);
  if (regs.some((x) => norm(x.nimi) === norm(n) && x.olek !== "loobunud")) throw new Viga(`${n} on juba nimekirjas.`);
  const token = juhuslik();
  const r = {
    id: juhuslik(9), etappId: e.id, nimi: n, email: aadress || null, telefon: tekst(telefon, 30), markus: "",
    varaseim: "", olek: "osaleja", makstud: false, aeg: new Date().toISOString(), tokenRasi: await rasi(token),
    lisasKorraldaja: true,
  };
  await ctx.repo.salvestaReg(r);
  if (aadress) {
    const link = isiklikLink(ctx, token);
    await ctx.saada({
      kellele: aadress,
      teema: `Oled kirjas: ${e.nimi}`,
      tekst: `Tere, ${n}!\n\nKorraldaja lisas sind osalejate nimekirja.\nIsiklik leht (loos, mänguajad, loobumine):\n${link}${allkiri(e)}`,
      link,
    });
  }
  return hOsalejad(ctx, { id });
}

async function hMuudaOsaleja(ctx, { regId, makstud, olek }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  if (typeof makstud === "boolean") r.makstud = makstud;
  if (olek) {
    if (!["osaleja", "ootel", "loobunud"].includes(olek)) throw new Viga("Tundmatu olek.");
    r.olek = olek;
  }
  await ctx.repo.salvestaReg(r);
  return hOsalejad(ctx, { id: r.etappId });
}

async function hEemalda(ctx, { regId }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  await ctx.repo.kustutaReg(r.id);
  return hOsalejad(ctx, { id: r.etappId });
}

async function varaseimad(ctx, e) {
  const v = {};
  for (const r of await ctx.repo.registreeringud(e.id)) if (r.olek === "osaleja" && r.varaseim) v[r.nimi] = r.varaseim;
  return v;
}

async function hLoosi(ctx, { id, formaat, seeme, edetabel, kohad }) {
  const e = await laeEtapp(ctx, id);
  const nimed = jarjestatud(await ctx.repo.registreeringud(e.id)).filter((x) => x.olek === "osaleja").map((x) => x.nimi);
  if (nimed.length < 3) throw new Viga("Loosimiseks on vaja vähemalt 3 osalejat.");
  const f = formaat && FORMAADID[formaat] ? formaat : vaikeFormaat(nimed.length);
  if (!sobivadFormaadid(nimed.length).includes(f)) throw new Viga(`${FORMAADID[f].nimi} ei sobi ${nimed.length} osalejale.`);
  const s = tekst(seeme, 40) || juhuslik(6);
  e.loos = loosi(aseta(nimed, edetabel || [], s, kohad), f, s);
  e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e));
  if (e.olek !== "avaldatud") e.olek = "loositud";
  e.muudetud = true;
  return vasta(ctx, e);
}

async function hTuhistaLoos(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  if (e.avalik) throw new Viga("Avaldatud loosi ei saa tühistada; loosi uuesti ja avalda.");
  delete e.loos;
  delete e.ajakava;
  e.olek = "suletud";
  e.muudetud = false;
  return vasta(ctx, e);
}

async function hVaheta(ctx, { id, nimi1, nimi2, pohjus }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  if (!nimi1 || !nimi2 || nimi1 === nimi2) throw new Viga("Vali kaks erinevat mängijat.");
  vahetaLoosis(e.loos, nimi1, nimi2, tekst(pohjus, 120));
  e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e));
  e.muudetud = true;
  return vasta(ctx, e);
}

async function hUusAjakava(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e));
  e.muudetud = true;
  return vasta(ctx, e);
}

async function hNihuta(ctx, { id, mangId, slot, valjak }) {
  const e = await laeEtapp(ctx, id);
  if (!e.ajakava) throw new Viga("Ajakava on tegemata.");
  const s = Number(slot), v = Number(valjak);
  if (!(s >= 0 && s < 60) || !(v >= 0 && v < e.seaded.valjakud.length)) throw new Viga("Vigane aeg või väljak.");
  nihutaAjakavas(e.ajakava, mangId, s, v);
  e.muudetud = true;
  return vasta(ctx, e);
}

async function hAvalda(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos || !e.ajakava) throw new Viga("Loos ja ajakava on tegemata.");
  const esimest = !e.avalik;
  e.avalik = {
    loos: JSON.parse(JSON.stringify(e.loos)),
    ajakava: JSON.parse(JSON.stringify(e.ajakava)),
    seaded: { ...e.seaded },
    aeg: new Date().toISOString(),
  };
  e.olek = "avaldatud";
  e.muudetud = false;
  await ctx.repo.salvestaEtapp(e);
  let saadetud = 0;
  for (const r of await ctx.repo.registreeringud(e.id)) {
    if (r.olek !== "osaleja" || !r.email) continue;
    const read = mangijaMangud(e.avalik, r.nimi)
      .map((m) => `  ${m.kell} · ${m.valjak} · ${m.nimi}: vastane ${m.vastane}`)
      .join("\n");
    const grupp = (e.avalik.loos.grupid || []).find((g) => g.mangijad.includes(r.nimi));
    await ctx.saada({
      kellele: r.email,
      teema: esimest ? `Loos ja ajakava: ${e.nimi}` : `Ajakava muutus: ${e.nimi}`,
      tekst:
        `Tere, ${r.nimi}!\n\n${esimest ? "Loos ja ajakava on valmis." : "Ajakavas on muudatusi, allpool on sinu kehtivad ajad."}\n` +
        (grupp ? `Oled grupis ${grupp.id}: ${grupp.mangijad.join(", ")}.\n` : "") +
        `\nSinu mängud:\n${read || "  ajad selguvad tabeli edenedes"}\n\n` +
        `Loos, ajakava ja kalendrifail on sinu isiklikul lehel (link registreerimise kirjas).${allkiri(e)}`,
    });
    saadetud++;
  }
  return { ...(await vasta(ctx, e)), teade: `Avaldatud. Kirju saadeti: ${saadetud}.` };
}

// ---------- toimingute register ----------

export const TOIMINGUD = {
  etapid: [etapid, false],
  etapp: [etapp, false],
  registreeru: [registreeru, false],
  minu: [minu, false],
  loobu: [loobu, false],
  "kustuta-andmed": [kustutaAndmed, false],
  "uus-link": [uusLink, false],
  "h-etapid": [hEtapid, true],
  "h-etapp": [hEtapp, true],
  "h-salvesta-etapp": [hSalvestaEtapp, true],
  "h-kustuta-etapp": [hKustutaEtapp, true],
  "h-olek": [hOlek, true],
  "h-osalejad": [hOsalejad, true],
  "h-lisa-osaleja": [hLisaOsaleja, true],
  "h-muuda-osaleja": [hMuudaOsaleja, true],
  "h-eemalda": [hEemalda, true],
  "h-loosi": [hLoosi, true],
  "h-tuhista-loos": [hTuhistaLoos, true],
  "h-vaheta": [hVaheta, true],
  "h-uus-ajakava": [hUusAjakava, true],
  "h-nihuta": [hNihuta, true],
  "h-avalda": [hAvalda, true],
};

export async function kaivita(ctx, toiming, andmed, onHaldur) {
  const t = TOIMINGUD[toiming];
  if (!t) throw new Viga("Tundmatu toiming.", 404);
  if (t[1] && !onHaldur) throw new Viga("Selleks on vaja korraldaja õigusi.", 401);
  return t[0](ctx, andmed || {});
}

export { tahtaegTekst, osalised };
