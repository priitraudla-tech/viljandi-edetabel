// VÜS registreerimise ja turniiri teenus. Sama loogika töötab kahes kohas:
//  - brauseri demos (andmed localStorage'is, kirjad demo-postkastis)
//  - Cloudflare Pages Functionis (andmed D1-s, kirjad Resendi kaudu)
// Hoidla (repo) ja kirjade saatja antakse sisse kontekstiga `ctx`.

import {
  aseta, loosi, loosiLukud, vaikeFormaat, sobivadFormaadid, FORMAADID, teeAjakava, reeglid,
  nihuta as nihutaAjakavas, vaheta as vahetaLoosis, liiguta as liigutaLoosis, kell, osalised, norm,
} from "./core.js";
import { sarnane } from "./nimed.js";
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

// Uus isiklik link. Varem saadetud lingid jäävad kehtima (meeldetuletus ei tohi esimest kutset rikkuda).
async function lisaLink(ctx, r) {
  const token = juhuslik();
  if (r.tokenRasi) r.vanadRasid = [...(r.vanadRasid || []), r.tokenRasi].slice(-8);
  r.tokenRasi = await rasi(token);
  return isiklikLink(ctx, token);
}

// Saadab kirjad ja jätab iga registreeringu juurde meelde, kas kiri läks teele.
async function saadaRegidele(ctx, paarid) {
  if (!paarid.length) return { ok: 0, vead: [] };
  if (ctx.kasitsi) {
    // Saatmisteenust pole: kiri jääb ootele, korraldaja saadab selle oma postkastist (h-kiri).
    const aeg = new Date().toISOString();
    for (const { r, liik } of paarid) r.kiri = { aeg, ok: false, ootel: liik };
    await ctx.repo.salvestaRegid(paarid.map((p) => p.r));
    return { ok: 0, vead: [] };
  }
  const kirjad = paarid.map((p) => p.kiri);
  let v = [];
  if (ctx.saadaKoik) v = await ctx.saadaKoik(kirjad);
  else for (const k of kirjad) v.push(await ctx.saada(k));
  const aeg = new Date().toISOString();
  paarid.forEach(({ r }, i) => { r.kiri = { aeg, ok: !v[i]?.viga, ...(v[i]?.viga ? { viga: tekst(v[i].viga, 200) } : {}) }; });
  await ctx.repo.salvestaRegid(paarid.map((p) => p.r));
  return { ok: paarid.filter(({ r }) => r.kiri.ok).length, vead: paarid.filter(({ r }) => !r.kiri.ok).map(({ r }) => r) };
}

// Mis kiri ootab korraldaja saatmist (null = ei oota). Kutse aegub, kui mängija on juba vastanud.
function ootelKiri(r) {
  if (!r.email || !r.kiri || r.kiri.ok || r.olek === "loobunud") return null;
  const liik = r.kiri.ootel || (r.olek === "kutsutud" ? "kutse" : "link");
  return ["kutse", "meelde"].includes(liik) && r.olek !== "kutsutud" ? null : liik;
}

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

// Sama inimese kirje: sama e-post ja (peaaegu) sama nimi. Üks aadress võib olla mitmel pereliikmel.
const omaKirje = (list, nimi, email) => list.find((x) => x.email && x.email === email && sarnane(x.nimi, nimi));
const samaNimi = (a, b) => norm(a.nimi) === norm(b.nimi);

async function registreeru(ctx, a) {
  const e = await ctx.repo.etapp(a.etappId);
  if (!e || e.olek === "mustand") throw new Viga("Etappi ei leitud.", 404);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud") throw new Viga("Registreerimine sellele etapile on suletud.");
  let nimi = tekst(a.nimi, 60);
  const email = tekst(a.email, 120).toLowerCase();
  const telefon = tekst(a.telefon, 30);
  const markus = tekst(a.markus, 300);
  const varaseim = tekst(a.varaseim, 5);
  if (nimi.length < 3 || !nimi.includes(" ")) throw new Viga("Palun kirjuta ees- ja perekonnanimi.");
  if (!EPOST.test(email)) throw new Viga("E-posti aadress ei tundu õige.");
  if (varaseim && !KELL.test(varaseim)) throw new Viga("Kellaaeg kujul 11:00.");
  if (!a.noustun) throw new Viga("Registreerumiseks on vaja nõusolekut andmete kasutamisega.");

  // Nimekirjas olija saab oma õige nimekuju ka siis, kui kirjutas selle veidi valesti.
  const mangija = omaKirje(await ctx.repo.mangijad(), nimi, email);
  if (mangija) nimi = mangija.nimi;
  const regs = await ctx.repo.registreeringud(e.id);
  let r = omaKirje(regs, nimi, email);
  if (regs.some((x) => x !== r && x.olek === "osaleja" && norm(x.nimi) === norm(nimi)))
    throw new Viga(`${nimi} on juba kirjas. Kui see oled sina, küsi oma link uuesti või võta ühendust korraldajaga.`);
  if (r?.olek !== "osaleja" && kohadTais(e, regs)) throw new Viga("Kohad on täis.");
  if (!r) r = { id: juhuslik(9), etappId: e.id, nimi, email, makstud: false };
  if (!["osaleja", "kontroll"].includes(r.olek))
    Object.assign(r, { olek: "kinnitamata", nimi, telefon, markus, varaseim, aeg: new Date().toISOString() });
  if (mangija) r.mangijaId = mangija.id;
  if (a.kutsed) r.soovibKutseid = true;
  // Käsitsi saatmisel tekib link alles kirja koostades: võõras ei saa korduva vormiga kehtivaid linke välja tõrjuda.
  const link = ctx.kasitsi && !ctx.testreziim ? null : await lisaLink(ctx, r);
  await ctx.repo.salvestaReg(r);
  const { ok } = await saadaRegidele(ctx, [{ r, liik: "link", kiri: linkKiri(e, r, link) }]);
  if (ctx.kasitsi) return {
    teade: "Korraldaja saadab sulle e-postiga lingi. Registreering kehtib pärast seda, kui oled lingi avanud või korraldaja on su kinnitanud.",
    kiri: false, kasitsi: true, ...(link ? { link } : {}),
  };
  return {
    teade: ok || ctx.testreziim
      ? "Saatsime sulle kirja. Registreering kehtib pärast seda, kui avad kirjas oleva lingi. Kui kirja pole, vaata rämpsposti."
      : "Sinu andmed on kirjas, aga kinnituskirja saatmine ebaõnnestus. Korraldaja näeb seda ja saab su käsitsi kinnitada. Kiire korral helista korraldajale.",
    kiri: ok > 0,
    ...(ctx.testreziim ? { link } : {}),
  };
}

function linkKiri(e, r, link) {
  if (r.olek === "kinnitamata") {
    return {
      kellele: r.email, link,
      teema: `Kinnita registreerumine: ${e.nimi}`,
      tekst:
        `Tere, ${r.nimi}!\n\nKinnita oma registreerumine sellel lingil:\n${link}\n\n` +
        `Sama link on sinu isiklik leht: seal näed oma olekut, hiljem ka loosi ja mänguaegu, ning saad vajadusel loobuda.\n` +
        `Kui sa ei registreerunud, ära tee midagi: ilma kinnituseta registreering ei kehti.${allkiri(e)}`,
    };
  }
  return {
    kellele: r.email, link,
    teema: `Sinu link: ${e.nimi}`,
    tekst: `Tere, ${r.nimi}!\n\nSinu isiklik leht (${r.olek === "osaleja" ? "oled kirjas" : "siin saad vastata, kas tuled"}):\n${link}\n\nParooli pole vaja. Link on ainult sinu oma, ära jaga seda edasi.${allkiri(e)}`,
  };
}

const lisatudKiri = (e, r, link) => ({
  kellele: r.email, link,
  teema: `Oled kirjas: ${e.nimi}`,
  tekst: `Tere, ${r.nimi}!\n\nKorraldaja lisas sind osalejate nimekirja.\nIsiklik leht (loos, mänguajad, loobumine):\n${link}${allkiri(e)}`,
});

const oledKirjasKiri = (e, r, link) => ({
  kellele: r.email, ...(link ? { link } : {}),
  teema: `Oled kirjas: ${e.nimi}`,
  tekst:
    `Tere, ${r.nimi}!\n\nRegistreering on kinnitatud, oled osalejate nimekirjas.` +
    `\nLoosi ja ajakava saadame pärast registreerimise sulgumist.\n` +
    `${link ? `Isiklik leht (loos, mänguajad, loobumine):\n${link}` : "Isiklik leht: sama link, millega registreeringu kinnitasid."}${allkiri(e)}`,
});

// Registreering jõustub. Kui nimi kuulub nimekirjas teisele aadressile, otsustab haldur.
async function joustu(ctx, r, regs) {
  const nimekiri = await ctx.repo.mangijad();
  const teised = regs.filter((x) => x.id !== r.id && samaNimi(x, r));
  const voorasNimi = !r.kontrollitud &&
    nimekiri.some((m) => samaNimi(m, r) && m.email && m.email !== r.email);
  if (voorasNimi || teised.some((x) => x.olek === "osaleja")) {
    r.olek = "kontroll";
  } else {
    r.olek = "osaleja";
    r.kinnitatud = new Date().toISOString();
    for (const x of teised) if (["kutsutud", "kinnitamata"].includes(x.olek)) await ctx.repo.kustutaReg(x.id);
    if (r.soovibKutseid) await lisaNimekirja(ctx, r, nimekiri);
  }
  await ctx.repo.salvestaReg(r);
}

async function lisaNimekirja(ctx, r, nimekiri) {
  const m = nimekiri.find((x) => samaNimi(x, r)) || { id: juhuslik(9), lahku: juhuslik(12), nimi: r.nimi, lisatud: new Date().toISOString() };
  Object.assign(m, { email: r.email, telefon: r.telefon || m.telefon || "", kutsed: true, loobusIse: false });
  r.mangijaId = m.id;
  await ctx.repo.salvestaMangijad([m]);
}

async function minu(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  let kinnitati = false;
  let taid = false;
  const avatud = tegelikOlek(e, ctx.nyyd()) === "avatud";
  if (r.olek === "kinnitamata") {
    const koik = await ctx.repo.registreeringud(e.id);
    if (!avatud || kohadTais(e, koik, r.id)) {
      taid = true;
    } else {
      await joustu(ctx, r, koik);
      kinnitati = r.olek === "osaleja";
      if (kinnitati && ctx.kasitsi) {
        // Kinnitust näeb mängija samal lehel, eraldi kirja pole vaja.
        delete r.kiri;
        await ctx.repo.salvestaReg(r);
      } else if (kinnitati) await saadaRegidele(ctx, [{ r, liik: "kirjas", kiri: oledKirjasKiri(e, r) }]);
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
    saabLoobuda: avatud && r.olek !== "loobunud",
    saabTulla: avatud && ["kutsutud", "loobunud"].includes(r.olek) && !avalik.taid,
  };
}

// Vastus kutsele. Eraldi nupp, sest meilifiltrid avavad linke ka ise.
async function vastaKutsele(ctx, { t, tulen, varaseim, markus }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud")
    throw new Viga("Registreerimise tähtaeg on möödas. Võta ühendust korraldajaga.");
  if (!tulen) {
    r.olek = "loobunud";
    await ctx.repo.salvestaReg(r);
    return { olek: r.olek };
  }
  if (["osaleja", "kontroll"].includes(r.olek)) return { olek: r.olek };
  const regs = await ctx.repo.registreeringud(e.id);
  if (kohadTais(e, regs, r.id)) throw new Viga("Kohad on täis. Kui keegi loobub, saad siit uuesti proovida.");
  const kellaaeg = tekst(varaseim, 5);
  if (kellaaeg && !KELL.test(kellaaeg)) throw new Viga("Kellaaeg kujul 11:00.");
  Object.assign(r, { varaseim: kellaaeg, markus: tekst(markus, 300), aeg: new Date().toISOString() });
  await joustu(ctx, r, regs);
  return { olek: r.olek };
}

async function loobu(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud")
    throw new Viga("Registreerimise tähtaeg on möödas. Loobumiseks võta ühendust korraldajaga.");
  r.olek = "loobunud";
  await ctx.repo.salvestaReg(r);
  return { teade: "Loobumine on kirjas." };
}

// Mängija ise lahkub: kontaktid kustuvad, nimi jääb märkega, et uus import teda tagasi ei tooks.
const unusta = (m) => Object.assign(m, { email: null, telefon: "", kutsed: false, loobusIse: true });

async function lahku(ctx, { k, kustuta }) {
  const m = k && String(k).length >= 12 ? (await ctx.repo.mangijad()).find((x) => x.lahku === k) : null;
  if (!m) throw new Viga("Link on vigane. Kirjuta korraldajale, kui sa kutseid enam ei soovi.", 404);
  if (kustuta) unusta(m);
  else Object.assign(m, { kutsed: false, loobusIse: true });
  await ctx.repo.salvestaMangijad([m]);
  return { teade: kustuta ? "Sinu e-post ja telefon on mängijate nimekirjast kustutatud." : "Rohkem me sulle kutseid ei saada. Registreeruda saad etappide lehel ikka." };
}

async function kustutaAndmed(ctx, { t }) {
  const { r, e } = await leiaTokeniga(ctx, t);
  const avatud = tegelikOlek(e, ctx.nyyd()) === "avatud";
  const m = (await ctx.repo.mangijad()).find((x) => x.email && x.email === r.email && samaNimi(x, r));
  if (m) await ctx.repo.salvestaMangijad([unusta(m)]);
  if (avatud) r.olek = "loobunud";
  tyhjenda(r);
  await ctx.repo.salvestaReg(r);
  return {
    teade: avatud
      ? "Kontaktandmed on kustutatud ja registreering tühistatud."
      : "Kontaktandmed on kustutatud. Nimi jääb loosi ja tulemustesse.",
  };
}

function tyhjenda(r) {
  Object.assign(r, { email: null, telefon: "", markus: "", tokenRasi: null });
  delete r.vanadRasid;
  delete r.kiri;
}

const LINGI_PAUS = 2 * 60e3;
const hiljuti = (r, ms) => !!r.kiri?.ok && Date.now() - Date.parse(r.kiri.aeg) < ms;

// Ainult e-postiga: olemasolev registreering või, kui aadress on mängijate nimekirjas, uus kutse.
async function uusLink(ctx, { etappId, email }) {
  const teade = ctx.kasitsi
    ? "Kui see aadress on meil kirjas, saadab korraldaja sulle uue lingi."
    : "Kui see aadress on meil kirjas, on link teel. Kui kirja pole, vaata rämpsposti.";
  const e = await ctx.repo.etapp(etappId);
  const aadress = tekst(email, 120).toLowerCase();
  if (!e || e.olek === "mustand" || !EPOST.test(aadress)) return { teade };
  const avatud = tegelikOlek(e, ctx.nyyd()) === "avatud";
  const regs = await ctx.repo.registreeringud(e.id);
  const read = regs.filter((x) => x.email === aadress && (avatud || x.olek === "osaleja"));
  if (avatud) {
    for (const m of await ctx.repo.mangijad())
      if (m.email === aadress && !regs.some((x) => samaNimi(x, m))) read.push(kutseReg(e, m));
  }
  const paarid = [];
  for (const r of read.slice(0, 5)) {
    if ((hiljuti(r, LINGI_PAUS) || (ctx.kasitsi && ootelKiri(r))) && !ctx.testreziim) continue;
    const link = ctx.kasitsi && !ctx.testreziim ? null : await lisaLink(ctx, r);
    paarid.push({ r, liik: "link", kiri: linkKiri(e, r, link) });
  }
  if (paarid.length) {
    await ctx.repo.salvestaRegid(paarid.map((p) => p.r));
    await saadaRegidele(ctx, paarid);
  }
  return { teade, ...(ctx.testreziim && paarid.length ? { link: paarid[0].kiri.link } : {}) };
}

const kutseReg = (e, m) => ({
  id: juhuslik(9), etappId: e.id, mangijaId: m.id, nimi: m.nimi, email: m.email, telefon: m.telefon || "", markus: "",
  varaseim: "", olek: "kutsutud", makstud: false, aeg: new Date().toISOString(),
});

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
      kutsutud: regs.filter((x) => x.olek === "kutsutud").length,
      kontroll: regs.filter((x) => x.olek === "kontroll").length,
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
    const vanad = (await ctx.repo.registreeringud(e.id)).filter((r) => r.email || r.telefon || r.markus);
    vanad.forEach(tyhjenda);
    if (vanad.length) await ctx.repo.salvestaRegid(vanad);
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
  const koik = await ctx.repo.registreeringud(e.id);
  const nimekiri = await ctx.repo.mangijad();
  return {
    osalejad: jarjestatud(koik).map(({ tokenRasi, vanadRasid, ...r }) => (ctx.kasitsi ? { ...r, ootel: ootelKiri(r) } : r)),
    kasitsi: !!ctx.kasitsi,
    kutsed: {
      nimekirjas: nimekiri.filter((m) => m.email && m.kutsed).length,
      uusi: kutsumata(nimekiri, koik).length,
      vastamata: vastamata(nimekiri, koik).length,
    },
  };
}

async function hLisaOsaleja(ctx, { id, nimi, email, telefon }) {
  const e = await laeEtapp(ctx, id);
  const n = tekst(nimi, 60);
  if (n.length < 3) throw new Viga("Nimi on puudu.");
  // Nimekirjas olija kontaktid tulevad nimekirjast, kui haldur neid ei kirjutanud.
  const m = (await ctx.repo.mangijad()).find((x) => norm(x.nimi) === norm(n));
  const aadress = tekst(email, 120).toLowerCase() || m?.email || "";
  if (aadress && !EPOST.test(aadress)) throw new Viga("E-posti aadress ei tundu õige.");
  const regs = await ctx.repo.registreeringud(e.id);
  const olemas = regs.find((x) => norm(x.nimi) === norm(n) && x.olek !== "loobunud") || regs.find((x) => norm(x.nimi) === norm(n));
  if (olemas && !["loobunud", "kutsutud"].includes(olemas.olek)) throw new Viga(`${n} on juba nimekirjas.`);
  const r = {
    id: juhuslik(9), etappId: e.id, markus: "", varaseim: "", makstud: false, ...(olemas || {}),
    nimi: m?.nimi || n, email: aadress || null, telefon: tekst(telefon, 30) || olemas?.telefon || m?.telefon || "",
    olek: "osaleja", aeg: new Date().toISOString(), lisasKorraldaja: true, kontrollitud: true,
  };
  if (m) r.mangijaId = m.id;
  const link = await lisaLink(ctx, r);
  await ctx.repo.salvestaReg(r);
  logi(ctx, e, `Lisas osaleja: ${r.nimi}`);
  await ctx.repo.salvestaEtapp(e);
  if (aadress) {
    await saadaRegidele(ctx, [{ r, liik: "lisatud", kiri: lisatudKiri(e, r, link) }]);
  }
  return hOsalejad(ctx, { id });
}

// Asendab nime kõikjal, kus see on täpne väärtus (loos, tulemused, hetktõmmised).
const asendaNimi = (x, vana, uus) =>
  x === vana ? uus
    : Array.isArray(x) ? x.map((y) => asendaNimi(y, vana, uus))
      : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, asendaNimi(y, vana, uus)]))
        : x;

// Vale aadressi saaja ei tohi vana lingiga enam ligi pääseda.
function uusAadress(r, email) {
  r.email = email;
  r.tokenRasi = null;
  delete r.vanadRasid;
  delete r.kiri;
}

async function hMuudaOsaleja(ctx, { regId, makstud, olek, nimi, email, telefon, nimekirja }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  const e = await laeEtapp(ctx, r.etappId);
  const regs = await ctx.repo.registreeringud(e.id);
  const teised = regs.filter((x) => x.id !== r.id);
  const muutused = [];
  let teata = false;
  if (tekst(email, 120) && !EPOST.test(tekst(email, 120))) throw new Viga("E-posti aadress ei tundu õige.");
  if (nimi !== undefined && tekst(nimi, 60) !== r.nimi) {
    const uus = tekst(nimi, 60);
    if (uus.length < 3) throw new Viga("Nimi on puudu.");
    if (e.lopetatud) throw new Viga("Etapp on lõpetatud, nime siin enam muuta ei saa.");
    if (teised.some((x) => norm(x.nimi) === norm(uus) && x.olek !== "loobunud")) throw new Viga(`${uus} on juba nimekirjas.`);
    if (e.loos?.asetus?.some((a) => a.nimi === uus)) throw new Viga(`${uus} on juba loosis.`);
    const vana = r.nimi;
    for (const v of ["loos", "avalik", "tulemused", "ajalugu"]) if (e[v]) e[v] = asendaNimi(e[v], vana, uus);
    const m = r.mangijaId ? (await ctx.repo.mangijad()).find((x) => x.id === r.mangijaId && x.nimi === vana) : null;
    if (m) await ctx.repo.salvestaMangijad([{ ...m, nimi: uus }]);
    r.nimi = uus;
    muutused.push(`Parandas nime: ${vana} → ${uus}`);
  }
  if (email !== undefined && (tekst(email, 120).toLowerCase() || null) !== r.email) {
    uusAadress(r, tekst(email, 120).toLowerCase() || null);
    muutused.push(`${r.nimi}: uus e-post`);
  }
  if (telefon !== undefined) r.telefon = tekst(telefon, 30);
  if (typeof makstud === "boolean") {
    r.makstud = makstud;
    muutused.push(`${r.nimi}: ${makstud ? "makstud" : "maksmata"}`);
  }
  if (olek && olek !== r.olek) {
    if (!["osaleja", "loobunud"].includes(olek)) throw new Viga("Tundmatu olek.");
    if (olek === "osaleja") {
      if (teised.some((x) => samaNimi(x, r) && x.olek === "osaleja")) throw new Viga(`${r.nimi} on juba osalejate hulgas. Eemalda enne teine kirje või paranda nimi.`);
      for (const x of teised) if (samaNimi(x, r) && ["kutsutud", "kinnitamata"].includes(x.olek)) await ctx.repo.kustutaReg(x.id);
      teata = r.olek === "kontroll" && !!r.email;
      r.kontrollitud = true;
      if (r.email && (nimekirja || (r.soovibKutseid && teata))) await lisaNimekirja(ctx, r, await ctx.repo.mangijad());
    }
    r.olek = olek;
    muutused.push(`${r.nimi}: ${olek}`);
  }
  const link = teata ? await lisaLink(ctx, r) : null;
  await ctx.repo.salvestaReg(r);
  if (muutused.length) {
    muutused.forEach((x) => logi(ctx, e, x));
    await ctx.repo.salvestaEtapp(e);
  }
  if (teata) await saadaRegidele(ctx, [{ r, liik: "kirjas", kiri: oledKirjasKiri(e, r, link) }]);
  return { ...(await hOsalejad(ctx, { id: e.id })), ...(await hEtapp(ctx, { id: e.id })) };
}

// ---------- mängijate nimekiri ja kutsed ----------

const mangijaVaade = ({ lahku: _, ...m }) => m;

async function hMangijad(ctx) {
  const list = (await ctx.repo.mangijad()).sort((a, b) => a.nimi.localeCompare(b.nimi, "et"));
  return { mangijad: list.map(mangijaVaade) };
}

async function hSalvestaMangija(ctx, { id, nimi, email, telefon, kutsed }) {
  const list = await ctx.repo.mangijad();
  const n = tekst(nimi, 60);
  const aadress = tekst(email, 120).toLowerCase();
  if (n.length < 3 || !n.includes(" ")) throw new Viga("Kirjuta ees- ja perekonnanimi.");
  if (aadress && !EPOST.test(aadress)) throw new Viga("E-posti aadress ei tundu õige.");
  if (list.some((x) => x.id !== id && norm(x.nimi) === norm(n))) throw new Viga(`${n} on juba nimekirjas.`);
  const m = id ? list.find((x) => x.id === id) : { id: juhuslik(9), lahku: juhuslik(12), lisatud: new Date().toISOString() };
  if (!m) throw new Viga("Mängijat ei leitud.", 404);
  if (m.loobusIse && (kutsed || aadress !== (m.email || "")))
    throw new Viga(`${m.nimi} loobus ise kutsetest. Tagasi saab ta tulla ainult ise, registreerumisvormi linnukesega.`);
  await ctx.repo.salvestaMangijad([Object.assign(m, { nimi: n, email: aadress || null, telefon: tekst(telefon, 30), kutsed: !!kutsed })]);
  return hMangijad(ctx);
}

async function hImpordiMangijad(ctx, { mangijad }) {
  const sisse = (Array.isArray(mangijad) ? mangijad : []).slice(0, 300);
  const list = await ctx.repo.mangijad();
  const muudetud = new Map();
  let lisatud = 0, uuendatud = 0;
  const vahele = [];
  for (const x of sisse) {
    const nimi = tekst(x?.nimi, 60), email = tekst(x?.email, 120).toLowerCase(), telefon = tekst(x?.telefon, 30);
    if (nimi.length < 3 || (email && !EPOST.test(email))) { vahele.push(nimi || email); continue; }
    let m = list.find((y) => norm(y.nimi) === norm(nimi));
    if (m?.loobusIse) { vahele.push(`${nimi} (loobus ise kutsetest)`); continue; }
    if (!m) {
      m = { id: juhuslik(9), lahku: juhuslik(12), nimi, email: email || null, telefon, kutsed: true, lisatud: new Date().toISOString() };
      list.push(m);
      lisatud++;
    } else if ((email && email !== m.email) || (telefon && telefon !== m.telefon)) {
      if (email) m.email = email;
      if (telefon) m.telefon = telefon;
      if (!muudetud.has(m.id)) uuendatud++;
    } else continue;
    muudetud.set(m.id, m);
  }
  if (muudetud.size) await ctx.repo.salvestaMangijad([...muudetud.values()]);
  return {
    ...(await hMangijad(ctx)),
    teade: `Lisatud ${lisatud}, uuendatud ${uuendatud}.${vahele.length ? ` Vahele jäi: ${vahele.slice(0, 10).join(", ")}.` : ""}`,
  };
}

async function hKustutaMangija(ctx, { id }) {
  await ctx.repo.kustutaMangija(id);
  return hMangijad(ctx);
}

const kutsumata = (nimekiri, regs) => nimekiri.filter((m) =>
  m.email && m.kutsed && !regs.some((r) => r.mangijaId === m.id || samaNimi(r, m)));
const vastamata = (nimekiri, regs) => regs.filter((r) => r.olek === "kutsutud" && r.email && !r.kiri?.ootel &&
  nimekiri.some((m) => m.id === r.mangijaId && m.kutsed));

function kutseKiri(ctx, e, r, m, link, meelde) {
  const rida = (k, v) => (v ? `${k}: ${v}\n` : "");
  return {
    kellele: r.email, link,
    teema: `${meelde ? "Meeldetuletus" : "Kutse"}: ${e.nimi}, ${kuupaevTekst(e.kuupaev)}`,
    tekst:
      `Tere, ${r.nimi}!\n\n${meelde ? "Me ei tea veel, kas tuled." : "Registreerimine on avatud."} Vasta siin, kas tuled või ei tule:\n${link}\n\n` +
      rida("Aeg", `${kuupaevTekst(e.kuupaev)} kell ${e.seaded.algus}`) + rida("Koht", e.koht) + rida("Osavõtutasu", e.tasu) +
      rida("Vasta hiljemalt", tahtaegTekst(e.tahtaeg)) + (e.info ? `\n${e.info}\n` : "") +
      `\nParooli pole vaja. Link on ainult sinu oma, ära jaga seda edasi.${allkiri(e)}` +
      (m ? `\n\nSaad selle kirja, sest oled VÜS mängijate nimekirjas. Kui sa kutseid ei soovi:\n${ctx.base}/vus/minu/?lahku=${m.lahku}` : ""),
  };
}

const KORRAGA = 100; // Resendi hulgikutse ja tasuta päevapiir
const MEELDE_PAUS = 60 * 60e3;

async function hKutsu(ctx, { id, kellele }) {
  const e = await laeEtapp(ctx, id);
  if (tegelikOlek(e, ctx.nyyd()) !== "avatud") throw new Viga("Ava enne registreerimine, siis saada kutsed.");
  const regs = await ctx.repo.registreeringud(e.id);
  if (kohadTais(e, regs)) throw new Viga("Kohad on täis, kutseid pole mõtet saata.");
  const nimekiri = await ctx.repo.mangijad();
  const meelde = kellele === "vastamata";
  const koik = meelde
    ? vastamata(nimekiri, regs).filter((r) => !hiljuti(r, MEELDE_PAUS))
    : kutsumata(nimekiri, regs).map((m) => kutseReg(e, m));
  if (!koik.length) throw new Viga(meelde ? "Meelde tuletada pole kellelegi (viimasest kirjast peab olema vähemalt tund)." : "Kõik nimekirjas olijad on juba kutsutud.");
  const paarid = [];
  for (const r of koik.slice(0, KORRAGA)) {
    const m = nimekiri.find((x) => x.id === r.mangijaId);
    if (m.email && m.email !== r.email) uusAadress(r, m.email);
    const link = ctx.kasitsi ? null : await lisaLink(ctx, r);
    paarid.push({ r, liik: meelde ? "meelde" : "kutse", kiri: kutseKiri(ctx, e, r, m, link, meelde) });
  }
  // Enne salvestus, siis kirjad: link peab töötama hetkel, kui kiri kohale jõuab.
  await ctx.repo.salvestaRegid(paarid.map((p) => p.r));
  const { ok, vead } = await saadaRegidele(ctx, paarid);
  if (ctx.kasitsi) {
    logi(ctx, e, `${meelde ? "Koostas meeldetuletused" : "Koostas kutsed"}: ${paarid.length}`);
    await ctx.repo.salvestaEtapp(e);
    return {
      ...(await hOsalejad(ctx, { id })), ...(await hEtapp(ctx, { id })),
      teade: `Kirju on valmis: ${paarid.length}. Vajuta „Saada kirjad“ ja saada need oma postkastist.`,
      saadetud: 0, ebaonnestus: 0,
    };
  }
  logi(ctx, e, `${meelde ? "Tuletas meelde" : "Saatis kutsed"}: ${ok}${vead.length ? `, ebaõnnestus ${vead.length}` : ""}`);
  await ctx.repo.salvestaEtapp(e);
  return {
    ...(await hOsalejad(ctx, { id })), ...(await hEtapp(ctx, { id })),
    teade: `Kirju saadeti: ${ok}.` +
      (vead.length ? ` Ebaõnnestus: ${vead.length} (${vead[0].kiri.viga}). Neile saad lingi kopeerida ja saata SMS-iga.` : "") +
      (koik.length > KORRAGA ? ` Ootab veel: ${koik.length - KORRAGA}, saada homme.` : ""),
    saadetud: ok, ebaonnestus: vead.length,
  };
}

// Haldur kopeerib isikliku lingi, et saata see SMS-i või Messengeriga.
async function hLink(ctx, { regId }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  const e = await laeEtapp(ctx, r.etappId);
  const link = await lisaLink(ctx, r);
  await ctx.repo.salvestaReg(r);
  logi(ctx, e, `Kopeeris isikliku lingi: ${r.nimi}`);
  await ctx.repo.salvestaEtapp(e);
  return { link };
}

const ajakavaTeema = (e, esimest) => `${esimest ? "Loos ja ajakava" : "Ajakava muutus"}: ${e.nimi}`;

function ajakavaKiri(e, r, esimest, link) {
  const read = mangijaMangud(e.avalik, r.nimi)
    .map((m) => `  ${m.kell} · ${m.valjak} · ${m.nimi}: vastane ${m.vastane}`)
    .join("\n");
  const grupp = (e.avalik.loos.grupid || []).find((g) => g.mangijad.includes(r.nimi));
  return {
    kellele: r.email, ...(link ? { link } : {}),
    teema: ajakavaTeema(e, esimest),
    tekst:
      `Tere, ${r.nimi}!\n\n${esimest ? "Loos ja ajakava on valmis." : "Ajakavas on muudatusi, allpool on sinu kehtivad ajad."}\n` +
      (grupp ? `Oled grupis ${grupp.id}: ${grupp.mangijad.join(", ")}.\n` : "") +
      `\nSinu mängud:\n${read || "  ajad selguvad tabeli edenedes"}\n\n` +
      (link ? `Loos, ajakava ja kalendrifail on sinu isiklikul lehel:\n${link}`
        : "Loos, ajakava ja kalendrifail on sinu isiklikul lehel (link registreerimise kirjas).") + allkiri(e),
  };
}

// Kiri korraldaja oma postkastist saatmiseks. Link tehakse siin, sest serveris on alles ainult selle räsi.
async function hKiri(ctx, { regId }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  if (!r.email) throw new Viga(`${r.nimi}: e-posti pole. Lisa aadress või kopeeri link.`);
  const e = await laeEtapp(ctx, r.etappId);
  const liik = ootelKiri(r) || (r.olek === "kutsutud" ? "kutse" : "link");
  const kutse = ["kutse", "meelde"].includes(liik);
  const m = kutse ? (await ctx.repo.mangijad()).find((x) => x.id === r.mangijaId) : null;
  if (m && !m.kutsed) throw new Viga(`${r.nimi} ei soovi kutseid.`);
  const link = await lisaLink(ctx, r);
  await ctx.repo.salvestaReg(r);
  const kiri = kutse ? kutseKiri(ctx, e, r, m, link, liik === "meelde")
    : liik === "lisatud" ? lisatudKiri(e, r, link)
      : liik === "kirjas" ? oledKirjasKiri(e, r, link)
        : ["ajakava", "muutus"].includes(liik) && e.avalik ? ajakavaKiri(e, r, liik === "ajakava", link)
          : linkKiri(e, r, link);
  return { kiri: { nimi: r.nimi, regIds: [r.id], kellele: kiri.kellele, teema: kiri.teema, tekst: kiri.tekst } };
}

const ajakavaOotel = (regs) => regs.filter((r) => ["ajakava", "muutus"].includes(ootelKiri(r)));

// Üks ajakava kiri kõigile pimekoopiaga: isiklikke linke sees pole.
async function hUhineKiri(ctx, { id }) {
  const e = await laeEtapp(ctx, id);
  const saajad = ajakavaOotel(await ctx.repo.registreeringud(e.id));
  if (!e.avalik || !saajad.length) throw new Viga("Ajakava kirju ootel pole.");
  const esimest = saajad.some((r) => ootelKiri(r) === "ajakava");
  return { kiri: {
    regIds: saajad.map((r) => r.id),
    pimekoopia: [...new Set(saajad.map((r) => r.email))],
    teema: ajakavaTeema(e, esimest),
    tekst: `Tere!\n\n${esimest ? "Loos ja ajakava on valmis." : "Ajakavas on muudatusi."} Vaata oma mänguaegu siit:\n` +
      `${ctx.base}/vus/?e=${encodeURIComponent(e.id)}\n\nKalendrifail on sinu isiklikul lehel (link kutses).${allkiri(e)}`,
  } };
}

async function hKiriSaadetud(ctx, { id, regIds }) {
  const e = await laeEtapp(ctx, id);
  const valitud = new Set(Array.isArray(regIds) ? regIds : []);
  const regs = (await ctx.repo.registreeringud(e.id)).filter((r) => valitud.has(r.id));
  if (!regs.length) throw new Viga("Osalejat ei leitud.", 404);
  const aeg = new Date().toISOString();
  for (const r of regs) r.kiri = { aeg, ok: true };
  await ctx.repo.salvestaRegid(regs);
  logi(ctx, e, `Saatis kirja: ${regs.length > 3 ? `${regs.length} osalejat` : regs.map((r) => r.nimi).join(", ")}`);
  await ctx.repo.salvestaEtapp(e);
  return hOsalejad(ctx, { id: e.id });
}

async function hSaadaUuesti(ctx, { regId }) {
  const r = await ctx.repo.registreering(regId);
  if (!r) throw new Viga("Osalejat ei leitud.", 404);
  if (!r.email) throw new Viga(`${r.nimi}: e-posti pole. Lisa aadress või kopeeri link.`);
  if (ctx.kasitsi) throw new Viga("Kirjad saadad oma postkastist: vali „Kirjuta kiri“.");
  const e = await laeEtapp(ctx, r.etappId);
  const link = await lisaLink(ctx, r);
  await ctx.repo.salvestaReg(r);
  const m = r.olek === "kutsutud" ? (await ctx.repo.mangijad()).find((x) => x.id === r.mangijaId) : null;
  if (m && !m.kutsed) throw new Viga(`${r.nimi} ei soovi kutseid.`);
  const { ok } = await saadaRegidele(ctx, [{ r, kiri: r.olek === "kutsutud" ? kutseKiri(ctx, e, r, m, link) : linkKiri(e, r, link) }]);
  if (!ok) throw new Viga(`Kiri ei läinud teele: ${r.kiri.viga}`, 502);
  return { ...(await hOsalejad(ctx, { id: e.id })), teade: `Kiri saadeti: ${r.nimi}.` };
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
  const paarid = [];
  for (const r of await ctx.repo.registreeringud(e.id)) {
    if (r.olek !== "osaleja" || !r.email) continue;
    // Saatmata esimene ajakava kiri jääb esimeseks ka siis, kui vahepeal avaldati muudatus.
    const liik = esimest || (ctx.kasitsi && ootelKiri(r) === "ajakava") ? "ajakava" : "muutus";
    paarid.push({ r, liik, kiri: ajakavaKiri(e, r, esimest) });
  }
  const { ok, vead } = await saadaRegidele(ctx, paarid);
  return {
    ...(await vasta(ctx, e)),
    teade: ctx.kasitsi ? `Avaldatud. Saatmist ootab kirju: ${paarid.length} (vaheleht „Osalejad“).` : `Avaldatud. Kirju saadeti: ${ok}.${vead.length ? ` Ebaõnnestus: ${vead.map((r) => r.nimi).join(", ")}.` : ""}`,
  };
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
  vasta: [vastaKutsele, 0],
  loobu: [loobu, 0],
  lahku: [lahku, 0],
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
  "h-mangijad": [hMangijad, 1],
  "h-salvesta-mangija": [hSalvestaMangija, 2],
  "h-impordi-mangijad": [hImpordiMangijad, 2],
  "h-kustuta-mangija": [hKustutaMangija, 2],
  "h-kutsu": [hKutsu, 2],
  "h-link": [hLink, 2],
  "h-kiri": [hKiri, 2],
  "h-uhine-kiri": [hUhineKiri, 2],
  "h-kiri-saadetud": [hKiriSaadetud, 2],
  "h-saada-uuesti": [hSaadaUuesti, 2],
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
