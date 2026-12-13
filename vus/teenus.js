// VÜS registreerimise ja turniiri teenus. Sama loogika töötab kahes kohas:
//  - brauseri demos (andmed localStorage'is, kirjad demo-postkastis)
//  - Cloudflare Pages Functionis (andmed D1-s, kirjad Resendi kaudu)
// Hoidla (repo) ja kirjade saatja antakse sisse kontekstiga `ctx`.

import {
  aseta, loosi, loosiLukud, vaikeFormaat, sobivadFormaadid, FORMAADID, teeAjakava, reeglid,
  nihuta as nihutaAjakavas, vaheta as vahetaLoosis, liiguta as liigutaLoosis, kell, osalised, norm,
} from "./core.js";
import { seis, normSkoor, turniirifail, TYYBID, kehtetuks } from "./tulemused.js";

export class Viga extends Error {
  constructor(sonum, kood = 400, andmed = null) {
    super(sonum);
    this.kood = kood;
    if (andmed) this.andmed = andmed;
  }
}

const AJALUGU_MAX = 20;
const LOGI_MAX = 300;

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
    taid: !!e.max && r.filter((x) => x.olek === "osaleja").length >= e.max,
    avalik: e.avalik || null,
    tulemused: e.avalik && e.tulemused ? avalikSeis(e) : null,
    lopetatud: e.lopetatud ? { aeg: e.lopetatud.aeg } : null,
  };
}

const kordaja = (e) => Number(e.kordaja) || TYYBID[e.tyyp || "etapp"]?.kordaja || 1;

// Avalik tulemuste seis arvutatakse avaldatud loosi peale.
function avalikSeis(e) {
  const s = seis(e.avalik.loos, e.tulemused || {}, kordaja(e));
  return {
    mangud: s.mangud.filter((m) => m.voitja || m.p1 || m.p2)
      .map((m) => ({ id: m.id, p1: m.p1 || null, p2: m.p2 || null, voitja: m.voitja || null, skoor: m.skoor || "" })),
    grupid: s.grupid,
    kohaGrupid: s.kohaGrupid.map(({ mangud, ...g }) => g),
    lopp: s.lopp,
    valmis: s.valmis,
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

// Ootenimekirja ei ole: kui kohad on täis, uusi osalejaid ei võeta.
const osalejaid = (regs, ilma) => regs.filter((x) => x.olek === "osaleja" && x.id !== ilma).length;
const kohadTais = (e, regs, ilma) => !!e.max && osalejaid(regs, ilma) >= e.max;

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
  let r = regs.find((x) => x.email === email && x.olek !== "loobunud");
  if (!(r && r.olek === "osaleja") && kohadTais(e, regs)) throw new Viga("Kohad on täis.");
  const token = juhuslik();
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
  let taid = false;
  if (r.olek === "kinnitamata") {
    const koik = await ctx.repo.registreeringud(e.id);
    if (tegelikOlek(e, ctx.nyyd()) !== "avatud" || kohadTais(e, koik, r.id)) {
      taid = true;
    } else {
      r.olek = "osaleja";
      r.kinnitatud = new Date().toISOString();
      await ctx.repo.salvestaReg(r);
      kinnitati = true;
      await ctx.saada({
        kellele: r.email,
        teema: `Oled kirjas: ${e.nimi}`,
        tekst:
          `Tere, ${r.nimi}!\n\nRegistreering on kinnitatud, oled osalejate nimekirjas.` +
          `\nLoosi ja ajakava saadame pärast registreerimise sulgumist.\nIsiklik leht: sama link, millega registreeringu kinnitasid.${allkiri(e)}`,
      });
    }
  }
  const regs = jarjestatud(await ctx.repo.registreeringud(e.id));
  const avalik = avalikEtapp(e, regs, ctx.nyyd());
  return {
    kinnitati,
    taid,
    reg: {
      nimi: r.nimi, email: r.email, telefon: r.telefon, markus: r.markus, varaseim: r.varaseim,
      olek: r.olek, makstud: !!r.makstud,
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
  r.olek = "loobunud";
  await ctx.repo.salvestaReg(r);
  return { teade: "Loobumine on kirjas." };
}

async function kustutaAndmed(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  const avatud = tegelikOlek(e, ctx.nyyd()) === "avatud";
  if (avatud) r.olek = "loobunud";
  r.email = null;
  r.telefon = "";
  r.markus = "";
  r.tokenRasi = null;
  await ctx.repo.salvestaReg(r);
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
  const { ajalugu, ...ilma } = e;
  const varaseim = Object.fromEntries(regs.filter((x) => x.olek === "osaleja" && x.varaseim).map((x) => [x.nimi, x.varaseim]));
  const kontroll = e.loos ? reeglid(e.loos, e.ajakava, e.seaded, varaseim) : { vead: [], hoiatused: [] };
  return {
    ...ilma,
    volitused: (e.volitused || []).filter((v) => !v.tuhistatud).map(({ rasi: _, ...v }) => v),
    logi: (e.logi || []).slice(-100).reverse(),
    tagasi: ajalugu?.length ? ajalugu[ajalugu.length - 1].tegevus : null,
    reeglid: kontroll,
    tyyp: e.tyyp || "etapp",
    kordaja: kordaja(e),
    seis: e.loos ? seis(e.loos, e.tulemused || {}, kordaja(e)) : null,
    loendus: {
      osalejaid: regs.filter((x) => x.olek === "osaleja").length,
      kinnitamata: regs.filter((x) => x.olek === "kinnitamata").length,
    },
    hoiatused: [...kontroll.vead, ...kontroll.hoiatused].map((x) => x.tekst),
    sobivad: sobivadFormaadid(regs.filter((x) => x.olek === "osaleja").length),
  };
}

async function laeEtapp(ctx, id) {
  const e = await ctx.repo.etapp(id);
  if (!e) throw new Viga("Etappi ei leitud.", 404);
  return e;
}

// ---------- muudatuste logi, tagasivõtmine, kontroll ----------

const kes = (ctx) => ctx.kasutaja?.nimi || "demo";

function logi(ctx, e, tekst) {
  e.logi = [...(e.logi || []), { aeg: new Date().toISOString(), kes: kes(ctx), tekst }].slice(-LOGI_MAX);
}

// Hetktõmmis enne loosi või ajakava muutmist, et saaks tagasi võtta.
function hetk(ctx, e, tegevus, liik = "loos") {
  const koopia = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)));
  e.ajalugu = [...(e.ajalugu || []), {
    aeg: new Date().toISOString(), kes: kes(ctx), tegevus, liik,
    loos: koopia(e.loos), ajakava: koopia(e.ajakava), tulemused: koopia(e.tulemused || {}),
  }].slice(-AJALUGU_MAX);
}

// Kui tulemusi on sisestatud, loosi enam muuta ei saa (ajakava saab).
function eiTulemusi(e) {
  if (Object.keys(e.tulemused || {}).length)
    throw new Viga("Tulemusi on juba sisestatud, loosi enam muuta ei saa. Kustuta enne tulemused (Tulemused → mäng → Kustuta).");
}

// Käsitsi muudatus läbib reeglid: uus viga keelab muudatuse, uus hoiatus vajab kinnitust.
function kontrolliMuudatus(enne, parast, kinnita) {
  const uued = (list, vana) => list.filter((x) => !vana.some((y) => y.tekst === x.tekst));
  const vead = uued(parast.vead, enne.vead).map((x) => x.tekst);
  if (vead.length)
    throw new Viga(`Seda ei saa teha: ${vead.slice(0, 2).join(" ")}${vead.length > 2 ? ` (+${vead.length - 2} samasugust)` : ""}`, 422, { vead });
  const hoiatused = uued(parast.hoiatused, enne.hoiatused).map((x) => x.tekst);
  if (hoiatused.length && !kinnita)
    throw new Viga("Muudatus tekitab hoiatusi. Kinnita, kui see on teadlik valik.", 409, { kinnitaHoiatused: hoiatused });
  return hoiatused;
}

async function kontrollitud(ctx, e, a, tegevus, muuda) {
  const v = await varaseimad(ctx, e);
  const enne = reeglid(e.loos, e.ajakava, e.seaded, v);
  hetk(ctx, e, tegevus);
  await muuda(v);
  const kinnitatud = kontrolliMuudatus(enne, reeglid(e.loos, e.ajakava, e.seaded, v), a.kinnita);
  logi(ctx, e, kinnitatud.length ? `${tegevus} (kinnitas hoiatuse: ${kinnitatud.join(" ")})` : tegevus);
  e.muudetud = true;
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
  if (e.loos) {
    hetk(ctx, e, "Seadete muutmine");
    e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e), e.ajakava);
    e.muudetud = true;
  }
  logi(ctx, e, a.id ? "Muutis etapi seadeid" : "Lõi etapi");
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
  logi(ctx, e, { mustand: "Muutis mustandiks", avatud: "Avas registreerimise", suletud: "Sulges registreerimise" }[olek]);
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
  logi(ctx, e, `Lisas osaleja: ${n}`);
  await ctx.repo.salvestaEtapp(e);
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
    if (!["osaleja", "loobunud"].includes(olek)) throw new Viga("Tundmatu olek.");
    r.olek = olek;
  }
  await ctx.repo.salvestaReg(r);
  const e = await ctx.repo.etapp(r.etappId);
  if (e) {
    logi(ctx, e, typeof makstud === "boolean" ? `${r.nimi}: ${makstud ? "makstud" : "maksmata"}` : `${r.nimi}: ${olek}`);
    await ctx.repo.salvestaEtapp(e);
  }
  return hOsalejad(ctx, { id: r.etappId });
}

async function hEemalda(ctx, { regId }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  await ctx.repo.kustutaReg(r.id);
  const e = await ctx.repo.etapp(r.etappId);
  if (e) {
    logi(ctx, e, `Eemaldas osaleja: ${r.nimi}`);
    await ctx.repo.salvestaEtapp(e);
  }
  return hOsalejad(ctx, { id: r.etappId });
}

async function varaseimad(ctx, e) {
  const v = {};
  for (const r of await ctx.repo.registreeringud(e.id)) if (r.olek === "osaleja" && r.varaseim) v[r.nimi] = r.varaseim;
  return v;
}

async function hLoosi(ctx, { id, formaat, seeme, edetabel, kohad, hoiaLukud, kohamangud }) {
  const e = await laeEtapp(ctx, id);
  eiTulemusi(e);
  const nimed = jarjestatud(await ctx.repo.registreeringud(e.id)).filter((x) => x.olek === "osaleja").map((x) => x.nimi);
  if (nimed.length < 3) throw new Viga("Loosimiseks on vaja vähemalt 3 osalejat.");
  const f = formaat && FORMAADID[formaat] ? formaat : vaikeFormaat(nimed.length);
  if (!sobivadFormaadid(nimed.length).includes(f)) throw new Viga(`${FORMAADID[f].nimi} ei sobi ${nimed.length} osalejale.`);
  const s = tekst(seeme, 40) || juhuslik(6);
  const lukud = hoiaLukud && e.loos?.formaat === f ? loosiLukud(e.loos, nimed) : {};
  hetk(ctx, e, e.loos ? "Uus loos" : "Loos");
  const vanaAjakava = hoiaLukud && e.loos?.formaat === f ? e.ajakava : [];
  e.loos = loosi(aseta(nimed, edetabel || [], s, kohad), f, s, lukud, { kohamangud: kohamangud !== false });
  e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e), vanaAjakava);
  if (e.olek !== "avaldatud") e.olek = "loositud";
  e.muudetud = true;
  const lukke = Object.keys(lukud).length;
  logi(ctx, e, `${e.ajalugu.at(-1).tegevus}: ${FORMAADID[f].nimi}${f === "ko" ? (e.loos.kohamangud ? " + kohad 5.–8." : ", kohamängudeta") : ""}, seeme ${s}${lukke ? `, lukustatud jäid paika (${lukke})` : ""}`);
  return vasta(ctx, e);
}

async function hTuhistaLoos(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  eiTulemusi(e);
  if (e.avalik) throw new Viga("Avaldatud loosi ei saa tühistada; loosi uuesti ja avalda.");
  hetk(ctx, e, "Loosi tühistamine");
  delete e.loos;
  delete e.ajakava;
  e.olek = "suletud";
  e.muudetud = false;
  logi(ctx, e, "Tühistas loosi");
  return vasta(ctx, e);
}

async function hVaheta(ctx, a) {
  const { id, nimi1, nimi2, pohjus } = a;
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  if (!nimi1 || !nimi2 || nimi1 === nimi2) throw new Viga("Vali kaks erinevat mängijat.");
  eiTulemusi(e);
  await kontrollitud(ctx, e, a, `Vahetas loosis: ${nimi1} ↔ ${nimi2}`, async (v) => {
    vahetaLoosis(e.loos, nimi1, nimi2, tekst(pohjus, 120));
    e.ajakava = teeAjakava(e.loos, e.seaded, v, e.ajakava);
  });
  return vasta(ctx, e);
}

async function hLiiguta(ctx, a) {
  const { id, nimi, grupp, koht, pohjus } = a;
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  eiTulemusi(e);
  const kuhu = e.loos.formaat === "ko" ? `tabelikohale ${Number(koht) + 1}` : `gruppi ${grupp}`;
  await kontrollitud(ctx, e, a, `Tõstis ${nimi} ${kuhu}`, async (v) => {
    try {
      liigutaLoosis(e.loos, nimi, e.loos.formaat === "ko" ? { koht: Number(koht) } : { grupp }, tekst(pohjus, 120));
    } catch (err) {
      throw new Viga(err.message);
    }
    e.ajakava = teeAjakava(e.loos, e.seaded, v, e.ajakava);
  });
  return vasta(ctx, e);
}

async function hUusAjakava(ctx, { id, lukudLahti }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  hetk(ctx, e, lukudLahti ? "Ajakava algusest" : "Ajakava uuesti (lukud paigas)");
  e.ajakava = teeAjakava(e.loos, e.seaded, await varaseimad(ctx, e), lukudLahti ? [] : e.ajakava);
  e.muudetud = true;
  logi(ctx, e, e.ajalugu.at(-1).tegevus);
  return vasta(ctx, e);
}

async function hNihuta(ctx, a) {
  const { id, mangId, slot, valjak } = a;
  const e = await laeEtapp(ctx, id);
  if (!e.ajakava) throw new Viga("Ajakava on tegemata.");
  const s = Number(slot), v = Number(valjak);
  if (!(s >= 0 && s < 60) || !(v >= 0 && v < e.seaded.valjakud.length)) throw new Viga("Vigane aeg või väljak.");
  const m = e.loos.mangud.find((x) => x.id === mangId);
  if (!m) throw new Viga("Mängu ei leitud.", 404);
  await kontrollitud(ctx, e, a, `Nihutas: ${m.nimi} → ${kell(e.seaded, s)}, ${e.seaded.valjakud[v]}`, async () => {
    nihutaAjakavas(e.ajakava, mangId, s, v);
  });
  return vasta(ctx, e);
}

// Lukk ühele mängule (ajakavas) või mängijale (loosis); lukud: false vabastab kõik.
async function hLukk(ctx, { id, mangId, nimi, lukus, koik }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  hetk(ctx, e, "Lukud");
  if (koik) {
    e.loos.lukus = [];
    for (const x of e.ajakava || []) delete x.lukk;
    logi(ctx, e, "Vabastas kõik lukud");
  } else if (mangId) {
    const x = (e.ajakava || []).find((y) => y.id === mangId);
    if (!x) throw new Viga("Mängu ei leitud.", 404);
    if (lukus) x.lukk = true;
    else delete x.lukk;
    logi(ctx, e, `${lukus ? "Lukustas" : "Vabastas"} mängu ${e.loos.mangud.find((m) => m.id === mangId)?.nimi || mangId}`);
  } else if (nimi) {
    const list = new Set(e.loos.lukus || []);
    if (lukus) list.add(nimi);
    else list.delete(nimi);
    e.loos.lukus = [...list];
    logi(ctx, e, `${lukus ? "Lukustas" : "Vabastas"} mängija ${nimi}`);
  }
  return vasta(ctx, e);
}

async function hTagasi(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  const h = (e.ajalugu || []).pop();
  if (!h) throw new Viga("Pole midagi tagasi võtta.");
  if (h.liik === "tulemus") {
    e.tulemused = h.tulemused || {};
    if (e.lopetatud) e.lopetatud.muudetud = true;
    logi(ctx, e, `Võttis tagasi: ${h.tegevus}`);
    return vasta(ctx, e);
  }
  if (h.tulemused && Object.keys(h.tulemused).length) e.tulemused = h.tulemused;
  if (!h.loos && e.avalik) throw new Viga("Avaldatud etapil peab loos alles jääma.");
  if (h.loos) {
    e.loos = h.loos;
    e.ajakava = h.ajakava;
    e.olek = e.avalik ? "avaldatud" : "loositud";
  } else {
    delete e.loos;
    delete e.ajakava;
    e.olek = "suletud";
  }
  e.muudetud = !!e.avalik || !!e.loos;
  logi(ctx, e, `Võttis tagasi: ${h.tegevus}`);
  return vasta(ctx, e);
}

async function hAvalda(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos || !e.ajakava) throw new Viga("Loos ja ajakava on tegemata.");
  const kontroll = reeglid(e.loos, e.ajakava, e.seaded, await varaseimad(ctx, e));
  if (kontroll.vead.length)
    throw new Viga(`Enne avaldamist paranda: ${kontroll.vead.map((x) => x.tekst).join(" ")}`, 422, { vead: kontroll.vead.map((x) => x.tekst) });
  const esimest = !e.avalik;
  e.avalik = {
    loos: JSON.parse(JSON.stringify(e.loos)),
    ajakava: JSON.parse(JSON.stringify(e.ajakava)),
    seaded: { ...e.seaded },
    aeg: new Date().toISOString(),
  };
  e.olek = "avaldatud";
  e.muudetud = false;
  logi(ctx, e, esimest ? "Avaldas loosi ja ajakava" : "Avaldas muudatused");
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

// ---------- tulemused ----------

// Loosi osa, millest tulemused sõltuvad (lukud ja põhjused ei loe).
const loosiKuju = (l) => JSON.stringify([
  (l.grupid || []).map((g) => [g.id, g.mangijad]),
  l.mangud.map((m) => [m.id, m.p1 || null, m.p2 || null, m.s1 || null, m.s2 || null]),
]);

// Mängu tulemus: voitja = nimi (null kustutab), skoor võitja vaatest.
async function hTulemus(ctx, { id, mangId, voitja, skoor }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  if (!e.avalik) throw new Viga("Avalda enne tulemuste sisestamist loos ja ajakava.");
  if (loosiKuju(e.avalik.loos) !== loosiKuju(e.loos))
    throw new Viga("Loosis on avaldamata muudatusi. Avalda need enne tulemuste sisestamist.");
  const enne = e.tulemused || {};
  const m = seis(e.loos, enne).mangud.find((x) => x.id === mangId);
  if (!m) throw new Viga("Mängu ei leitud.", 404);
  const parast = { ...enne };
  let tegevus;
  if (voitja == null || voitja === "") {
    if (!enne[mangId]) throw new Viga("Sellel mängul pole tulemust.");
    delete parast[mangId];
    tegevus = `Kustutas tulemuse: ${m.nimi}`;
  } else {
    if (!m.p1 || !m.p2) throw new Viga("Selle mängu osalised pole veel selgunud.");
    if (![m.p1, m.p2].includes(voitja)) throw new Viga("Võitja peab olema üks mängu osalistest.");
    let sk;
    try {
      sk = normSkoor(skoor);
    } catch (err) {
      throw new Viga(err.message);
    }
    parast[mangId] = { voitja, skoor: sk, aeg: new Date().toISOString(), kes: kes(ctx) };
    const kaotaja = voitja === m.p1 ? m.p2 : m.p1;
    tegevus = `${enne[mangId] ? "Muutis tulemust" : "Tulemus"}: ${m.nimi} · ${voitja} – ${kaotaja} ${sk || ""}`.trim();
  }
  const katki = kehtetuks(e.loos, enne, parast);
  if (katki.length) {
    const nimed = katki.map((x) => e.loos.mangud.find((y) => y.id === x)?.nimi || x);
    throw new Viga(`See muudaks järgmiste mängude osalisi: ${nimed.join(", ")}. Kustuta enne nende tulemused.`, 409, { mangud: katki });
  }
  hetk(ctx, e, tegevus, "tulemus");
  e.tulemused = parast;
  if (e.lopetatud) e.lopetatud.muudetud = true;
  logi(ctx, e, tegevus);
  return vasta(ctx, e);
}

// Etapi tüüp ja punktide kordaja: ainult peakorraldaja.
async function hTyyp(ctx, { id, tyyp, kordaja: k }) {
  const e = await laeEtapp(ctx, id);
  if (!TYYBID[tyyp]) throw new Viga("Tundmatu etapi tüüp.");
  const uus = k == null || k === "" ? TYYBID[tyyp].kordaja : Number(k);
  if (!(uus > 0 && uus <= 5)) throw new Viga("Kordaja peab olema 0–5.");
  e.tyyp = tyyp;
  e.kordaja = uus;
  if (e.lopetatud) e.lopetatud.muudetud = true;
  logi(ctx, e, `Etapi tüüp: ${TYYBID[tyyp].nimi}, punktid ×${uus}`);
  return vasta(ctx, e);
}

// Etapi lõpetamine: lõppjärjestus ja punktid lähevad lehe turniirifaili (GitHub).
async function hLopeta(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  if (!e.loos) throw new Viga("Loos on tegemata.");
  const s = seis(e.loos, e.tulemused || {}, kordaja(e));
  if (!s.valmis) {
    const puudu = s.mangud.filter((m) => !m.voitja).length;
    throw new Viga(`Kõik tulemused pole sisestatud (puudu ${puudu}).`);
  }
  const fail = turniirifail(e, s);
  let teade, commit = null;
  if (ctx.github) {
    try {
      commit = await ctx.github.salvestaTurniir(e.kuupaev, fail);
    } catch (err) {
      throw new Viga(err.message, err.kood || 502);
    }
    teade = `Tulemused on salvestatud (data/turniirid/${e.kuupaev}.json). Leht uueneb umbes minutiga.`;
  } else {
    teade = "Testrežiim: GitHubi ühendust pole, fail on allalaadimiseks olemas.";
  }
  e.lopetatud = { aeg: new Date().toISOString(), kes: kes(ctx), commit };
  logi(ctx, e, `Lõpetas etapi: ${s.lopp.slice(0, 3).map((r) => `${r.koht}. ${r.mangija}`).join(", ")}`);
  return { ...(await vasta(ctx, e)), teade, fail };
}

// ---------- volitused: tulemuste sisestaja ----------

// Haldur volitab inimese (nt Eneli Pihl) selle etapi tulemusi sisestama. Link annab
// ainult tulemuste sisestamise õiguse sellele etapile ja kehtib kuupäevani (kaasa arvatud).
const lisaPaevi = (kp, n) => new Date(Date.parse(`${kp}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

async function hVolita(ctx, { id, nimi, kuni }) {
  const e = await laeEtapp(ctx, id);
  const n = tekst(nimi, 60);
  if (n.length < 3) throw new Viga("Kirjuta volitatava nimi.");
  const tana = ctx.nyyd().slice(0, 10);
  const lopp = /^\d{4}-\d{2}-\d{2}$/.test(kuni || "") ? kuni : lisaPaevi(e.kuupaev, 1);
  if (lopp < tana) throw new Viga("Kehtivuse lõpp on minevikus.");
  if (lopp > lisaPaevi(tana, 30)) throw new Viga("Volitus võib kehtida kuni 30 päeva.");
  const token = juhuslik(18);
  const v = { id: juhuslik(6), nimi: n, rasi: await rasi(token), kuni: lopp, loodud: new Date().toISOString(), kes: kes(ctx) };
  e.volitused = [...(e.volitused || []).filter((x) => !x.tuhistatud), v];
  logi(ctx, e, `Volitas tulemusi sisestama: ${n} (kuni ${lopp})`);
  const vastus = await vasta(ctx, e);
  return { ...vastus, link: `${ctx.base}/vus/tulemused/?e=${encodeURIComponent(e.id)}&v=${token}` };
}

async function hVolitusTuhista(ctx, { id, volitusId }) {
  const e = await laeEtapp(ctx, id);
  const v = (e.volitused || []).find((x) => x.id === volitusId && !x.tuhistatud);
  if (!v) throw new Viga("Volitust ei leitud.", 404);
  v.tuhistatud = new Date().toISOString();
  logi(ctx, e, `Tühistas volituse: ${v.nimi}`);
  return vasta(ctx, e);
}

// ---------- toimingute register ----------

// Õigus: 0 = kõik, 1 = vaataja ja üles (lugemine), 2 = haldur (muutmine), 3 = peakorraldaja.
export const TOIMINGUD = {
  etapid: [etapid, 0],
  etapp: [etapp, 0],
  registreeru: [registreeru, 0],
  minu: [minu, 0],
  loobu: [loobu, 0],
  "kustuta-andmed": [kustutaAndmed, 0],
  "uus-link": [uusLink, 0],
  "h-etapid": [hEtapid, 1],
  "h-etapp": [hEtapp, 1],
  "h-osalejad": [hOsalejad, 1],
  "h-salvesta-etapp": [hSalvestaEtapp, 2],
  "h-kustuta-etapp": [hKustutaEtapp, 2],
  "h-olek": [hOlek, 2],
  "h-lisa-osaleja": [hLisaOsaleja, 2],
  "h-muuda-osaleja": [hMuudaOsaleja, 2],
  "h-eemalda": [hEemalda, 2],
  "h-loosi": [hLoosi, 2],
  "h-tuhista-loos": [hTuhistaLoos, 2],
  "h-vaheta": [hVaheta, 2],
  "h-uus-ajakava": [hUusAjakava, 2],
  "h-nihuta": [hNihuta, 2],
  "h-liiguta": [hLiiguta, 2],
  "h-lukk": [hLukk, 2],
  "h-tagasi": [hTagasi, 2],
  "h-avalda": [hAvalda, 2],
  "h-tulemus": [hTulemus, 2],
  "h-lopeta": [hLopeta, 2],
  "h-tyyp": [hTyyp, 3],
  "h-volita": [hVolita, 2],
  "h-volitus-tuhista": [hVolitusTuhista, 2],
};

// Volitatud sisestaja: ainult oma etapi vaade ja tulemused.
const SISESTAJA = new Set(["h-etapp", "h-tulemus"]);

// peakorraldaja: kõik halduri õigused + etapi tüüp ja punktid.
const TASE = { vaataja: 1, haldur: 2, peakorraldaja: 3 };

// roll: "peakorraldaja" | "haldur" | "vaataja" | null (true = kõik õigused, demo jaoks)
export async function kaivita(ctx, toiming, andmed, roll) {
  const t = TOIMINGUD[toiming];
  if (!t) throw new Viga("Tundmatu toiming.", 404);
  if (roll === "sisestaja" && t[1] > 0) {
    if (!SISESTAJA.has(toiming)) throw new Viga("Volitusega saab ainult tulemusi sisestada.", 403);
    if (!andmed || andmed.id !== ctx.kasutaja?.etapp) throw new Viga("Volitus kehtib teise etapi kohta.", 403);
    return t[0](ctx, andmed);
  }
  const tase = roll === true ? 3 : TASE[roll] || 0;
  if (t[1] > tase)
    throw !tase ? new Viga("Selleks on vaja korraldaja õigusi.", 401)
      : t[1] === 3 ? new Viga("Etapi tüüpi ja punkte muudab ainult peakorraldaja.", 403)
        : new Viga("Vaatajana saad ainult vaadata. Muutmiseks on vaja halduri õigusi.", 403);
  return t[0](ctx, andmed || {});
}

export { tahtaegTekst, osalised };
