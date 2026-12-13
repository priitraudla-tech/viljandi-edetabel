// Testid: VÜS registreerimine, loos, ajakava ja API (ilma võrguta).
// Käivita:  node scripts/test_vus.mjs
// API test kasutab Node'i sisseehitatud SQLite'i D1 asemel.

import { DatabaseSync } from "node:sqlite";
import * as core from "../vus/core.js";
import { kaivita, tallinnaAeg, rasi } from "../vus/teenus.js";
import { onRequest } from "../functions/api/vus/[[path]].js";

let ok = 0, vigu = 0;
const kontroll = (tingimus, nimi) => {
  if (tingimus) { ok++; console.log(`  OK   ${nimi}`); }
  else { vigu++; console.log(`  VIGA ${nimi}`); }
};
const eeldaViga = async (f, nimi) => {
  try { await f(); kontroll(false, nimi); } catch (e) { kontroll(true, `${nimi} (${e.message})`); }
};

const nimed = Array.from({ length: 20 }, (_, i) => `Mängija ${String.fromCharCode(65 + i)}ev`);

console.log("core: asetus ja loos");
{
  const a = core.aseta(["Uus Tulija", nimed[3], nimed[0], nimed[1]], nimed, "s");
  kontroll(a.map((x) => x.nimi).join("|") === [nimed[0], nimed[1], nimed[3], "Uus Tulija"].join("|"), "edetabeli järjekord, uus viimaseks");
  kontroll(core.norm("Helmar  Mirka") === core.norm("Heimar Mirka"), "nimealias Helmar → Heimar");
  const l1 = core.loosi(core.aseta(nimed.slice(0, 9), nimed, "x"), "g3", "x");
  kontroll(l1.grupid.map((g) => g.mangijad.length).join() === "3,3,3", "9 osalejat → 3 × 3");
  kontroll(l1.grupid[0].mangijad[0] === nimed[0] && l1.grupid[1].mangijad[0] === nimed[1] && l1.grupid[2].mangijad[1] === nimed[3], "madu: 1→A, 2→B, 4→C");
  const l2 = core.loosi(core.aseta(nimed.slice(0, 9), nimed, "x"), "g3", "x");
  kontroll(JSON.stringify(l1) === JSON.stringify(l2), "sama seeme → sama loos");
  for (const n of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16]) {
    for (const f of core.sobivadFormaadid(n)) {
      const l = core.loosi(core.aseta(nimed.slice(0, n), nimed, "t"), f, "t");
      const aj = core.teeAjakava(l, { algus: "10:00", pikkus: 45, puhkus: 0, valjakud: ["1", "2"] });
      const h = core.kontrolli(l, aj);
      if (h.length || aj.length !== l.mangud.length) { kontroll(false, `${n} ${f}: ${h.join("; ")}`); }
    }
  }
  kontroll(true, "kõik formaadid 3–16 osalejale: ajakavas iga mäng, konflikte pole");
  const ko = core.loosi(core.aseta(nimed.slice(0, 6), nimed, "k"), "ko", "k");
  kontroll(ko.tabel.length === 8 && ko.tabel.filter((x) => x === null).length === 2, "6 tabelis → 8 kohta, 2 vaba pääsu");
  kontroll(ko.tabel[0] === nimed[0] && ko.tabel[7] === nimed[1], "1. ja 2. asetus eri otstes");
  kontroll(ko.mangud.some((m) => m.id === "K3"), "3. koha mäng olemas");
  const v = core.vaheta(core.loosi(core.aseta(nimed.slice(0, 6), nimed, "v"), "g2x", "v"), nimed[0], nimed[1], "test");
  kontroll(v.grupid[0].mangijad[0] === nimed[1] && v.logi.length === 1, "vahetus ja logi");
  const pr = core.loosi(core.aseta(nimed.slice(0, 5), nimed, "p"), "rr1", "p");
  const hiline = core.teeAjakava(pr, { algus: "10:00", pikkus: 45, puhkus: 0, valjakud: ["1", "2"] }, { [nimed[0]]: "11:30" });
  const esimene = Math.min(...hiline.filter((a) => { const m = pr.mangud.find((x) => x.id === a.id); return m.p1 === nimed[0] || m.p2 === nimed[0]; }).map((a) => a.slot));
  kontroll(esimene >= 2, "varaseim aeg 11:30 → esimene mäng ≥ 11:30");
  const puhanud = core.teeAjakava(pr, { algus: "10:00", pikkus: 45, puhkus: 1, valjakud: ["1", "2"] });
  kontroll(core.kontrolli(pr, puhanud).length === 0, "puhkusega ajakava kehtib");
}

// ---------- teenus mälus ----------

function malurepo() {
  const d = { etapid: {}, regs: {} };
  const k = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  return {
    d,
    etapid: async () => Object.values(d.etapid).map(k),
    etapp: async (id) => k(d.etapid[id]) || null,
    salvestaEtapp: async (e) => { d.etapid[e.id] = k(e); },
    kustutaEtapp: async (id) => { delete d.etapid[id]; },
    registreeringud: async (id) => Object.values(d.regs).filter((r) => r.etappId === id).map(k),
    registreering: async (id) => k(d.regs[id]) || null,
    registreeringRasiga: async (h) => k(Object.values(d.regs).find((r) => r.tokenRasi === h)) || null,
    salvestaReg: async (r) => { d.regs[r.id] = k(r); },
    kustutaReg: async (id) => { delete d.regs[id]; },
  };
}

console.log("teenus: registreerimise voog");
{
  const postkast = [];
  const ctx = { repo: malurepo(), base: "https://x", nyyd: () => tallinnaAeg(), testreziim: true, saada: async (k) => postkast.push(k) };
  const h = (t, a) => kaivita(ctx, t, a, true);
  const m = (t, a) => kaivita(ctx, t, a, false);
  const { etapp: e } = await h("h-salvesta-etapp", { nimi: "Test", kuupaev: "2099-01-10", koht: "Kaalu 2", max: 3, valjakud: "V1\nV2", tahtaeg: "2099-01-08T20:00" });
  await eeldaViga(() => m("registreeru", { etappId: e.id, nimi: "Mari Maasikas", email: "m@x.ee", noustun: true }), "mustandile ei saa registreeruda");
  await h("h-olek", { id: e.id, olek: "avatud" });
  await eeldaViga(() => m("h-etapid"), "mängija ei saa haldustoimingut");
  await eeldaViga(() => m("registreeru", { etappId: e.id, nimi: "Mari Maasikas", email: "m@x.ee" }), "nõusolekuta ei saa");
  await eeldaViga(() => m("registreeru", { etappId: e.id, nimi: "Mari", email: "m@x.ee", noustun: true }), "ainult eesnimi ei sobi");
  const linkid = [];
  for (const [i, n] of ["Mari Maasikas", "Jaan Tamm", "Kati Karu", "Peeter Puu"].entries()) {
    const v = await m("registreeru", { etappId: e.id, nimi: n, email: `p${i}@x.ee`, noustun: true });
    linkid.push(new URL(v.link).searchParams.get("t"));
  }
  kontroll(postkast.length === 4 && postkast[0].teema.startsWith("Kinnita"), "4 kinnituskirja");
  const avalik0 = (await m("etapp", { id: e.id })).etapp;
  kontroll(avalik0.osalejad.length === 0, "kinnitamata ei ole avalikus nimekirjas");
  for (const t of linkid) await m("minu", { t });
  const minu4 = await m("minu", { t: linkid[3] });
  kontroll(minu4.reg.olek === "kinnitamata" && minu4.taid, "neljas ei mahu (max 3), ootenimekirja pole");
  kontroll((await m("etapp", { id: e.id })).etapp.taid, "avalik etapp näitab: täis");
  await eeldaViga(() => m("registreeru", { etappId: e.id, nimi: "Viies Mees", email: "v5@x.ee", noustun: true }), "täis etapile ei saa registreeruda");
  kontroll(!("email" in (await m("etapp", { id: e.id })).etapp) && JSON.stringify(await m("etapp", { id: e.id })).indexOf("@x.ee") === -1, "avalik vastus ei sisalda e-posti");
  await m("loobu", { t: linkid[1] });
  kontroll((await m("minu", { t: linkid[3] })).reg.olek === "osaleja", "loobumise järel saab vaba koha kinnitada");
  kontroll(!postkast.some((k) => /Vabanes|Ootenim/.test(k.teema)), "ootenimekirja kirju pole");
  const v = (t, a) => kaivita(ctx, t, a, "vaataja");
  kontroll((await v("h-etapid", {})).etapid.length >= 1 && (await v("h-osalejad", { id: e.id })).osalejad.length >= 3, "vaataja näeb etappe ja osalejaid");
  await eeldaViga(() => v("h-olek", { id: e.id, olek: "suletud" }), "vaataja ei saa muuta");
  const topelt = await m("registreeru", { etappId: e.id, nimi: "Mari Maasikas", email: "P0@x.ee", noustun: true });
  kontroll((await ctx.repo.registreeringud(e.id)).length === 4 && topelt.link, "sama e-post uuesti → uus link, uut kirjet ei teki");
  await eeldaViga(() => m("minu", { t: linkid[0] }), "vana link kehtetu pärast uut");
  await h("h-olek", { id: e.id, olek: "suletud" });
  await eeldaViga(() => m("registreeru", { etappId: e.id, nimi: "Hilja Tulija", email: "h@x.ee", noustun: true }), "suletud etapile ei saa");
  const lo = await h("h-loosi", { id: e.id, edetabel: ["Kati Karu"], seeme: "a" });
  kontroll(lo.etapp.loos.asetus[0].nimi === "Kati Karu" && lo.etapp.olek === "loositud", "loos: edetabelis olev esimeseks");
  kontroll((await m("etapp", { id: e.id })).etapp.avalik === null, "avaldamata loos pole avalik");
  const av = await h("h-avalda", { id: e.id });
  kontroll(/saadeti: 3/.test(av.teade), "avaldamisel kiri igale osalejale");
  const mm = await m("minu", { t: topelt.link.split("t=")[1] });
  kontroll(mm.mangud.length === 2 && mm.mangud.every((x) => x.kell), "mängija näeb oma mänge ja kellaaegu");
  await h("h-nihuta", { id: e.id, mangId: lo.etapp.loos.mangud[0].id, slot: 5, valjak: 1 });
  const peale = (await h("h-etapp", { id: e.id })).etapp;
  kontroll(peale.muudetud && (await m("etapp", { id: e.id })).etapp.avalik.ajakava[0].slot !== 5, "nihutus ei muuda avalikku enne avaldamist");
  await m("kustuta-andmed", { t: topelt.link.split("t=")[1] });
  const r0 = Object.values(ctx.repo.d.regs).find((r) => r.nimi === "Mari Maasikas");
  kontroll(r0.email === null && r0.olek === "osaleja", "kontaktide kustutamine pärast tähtaega: nimi jääb");
  const vana = await h("h-salvesta-etapp", { nimi: "Vana", kuupaev: "2000-01-01", valjakud: "V1" });
  ctx.repo.d.regs.vana = { id: "vana", etappId: vana.etapp.id, nimi: "Vana Mees", email: "v@x.ee", telefon: "5", olek: "osaleja", aeg: "x" };
  await h("h-etapid", {});
  kontroll(ctx.repo.d.regs.vana.email === null && ctx.repo.d.regs.vana.telefon === "", "kontaktid kustuvad 60 päeva pärast etappi");
}

console.log("core: lukud ja reeglid");
{
  const S = { algus: "10:00", pikkus: 45, puhkus: 0, valjakud: ["1", "2"] };
  const as = core.aseta(nimed.slice(0, 9), nimed, "r");
  const l = core.loosi(as, "g3", "r");
  const lukud = { [nimed[8]]: "A" };
  const l2 = core.loosi(core.aseta(nimed.slice(0, 9), nimed, "teine"), "g3", "teine", lukud);
  kontroll(l2.grupid[0].mangijad.includes(nimed[8]) && l2.lukus.includes(nimed[8]), "lukustatud mängija jääb uues loosis oma gruppi");
  kontroll(l2.grupid.map((g) => g.mangijad.length).join() === "3,3,3", "lukuga loos: grupid ikka 3 × 3");
  const ko = core.loosi(core.aseta(nimed.slice(0, 6), nimed, "k"), "ko", "k", { [nimed[5]]: 0 });
  kontroll(ko.tabel[0] === nimed[5] && ko.tabel.filter(Boolean).length === 6, "KO lukk: mängija jääb tabelikohale 1");
  kontroll(JSON.stringify(core.loosiLukud(l2)) === JSON.stringify({ [nimed[8]]: "A" }), "loosiLukud loeb kohad");
  const aj = core.teeAjakava(l, S);
  kontroll(core.reeglid(l, aj, S).vead.length === 0, "automaatne ajakava: vigu pole");
  const m0 = aj[0].id;
  core.nihuta(aj, m0, 12, 0);
  kontroll(aj.find((a) => a.id === m0).lukk, "nihutatud mäng lukustub");
  const uus = core.teeAjakava(l, S, {}, aj);
  kontroll(uus.find((a) => a.id === m0).slot === 12 && uus.length === l.mangud.length, "uus ajakava: lukustatud mäng jääb paika, kõik mängud olemas");
  kontroll(uus.filter((a) => a.id.startsWith("T")).every((a) => a.slot > 12), "kohamängud lükkuvad lukustatud grupimängu järele");
  const vahetus = core.teeAjakava(l, S);
  core.nihuta(vahetus, vahetus[0].id, vahetus.at(-1).slot, vahetus.at(-1).valjak);
  kontroll(core.reeglid(l, vahetus, S).vead.some((x) => x.kood === "jarjekord"), "grupimängu vahetus viimase kohamänguga = järjekorra viga");
  kontroll(core.reeglid(l, uus, S).vead.length === 0, "lukkude ümber koostatud ajakava kehtib");
  const halb = uus.map((a) => ({ ...a }));
  halb[1].slot = halb[0].slot; halb[1].valjak = halb[0].valjak;
  kontroll(core.reeglid(l, halb, S).vead.some((x) => x.kood === "rakk"), "reegel: kaks mängu samas lahtris = viga");
  const pikk = l.mangud.filter((m) => m.p1 === nimed[0] || m.p2 === nimed[0]).map((m) => m.id);
  const kaks = uus.map((a) => ({ ...a }));
  const x1 = kaks.find((a) => a.id === pikk[0]), x2 = kaks.find((a) => a.id === pikk[1]);
  x2.slot = x1.slot; x2.valjak = 1 - x1.valjak;
  kontroll(core.reeglid(l, kaks, S).vead.some((x) => x.kood === "korraga"), "reegel: mängija kahes mängus korraga = viga");
  const tl = core.liiguta(core.loosi(as, "g3", "r"), nimed[0], { grupp: "B" });
  kontroll(core.reeglid(tl).vead.some((x) => x.kood === "grupid"), "reegel: grupid 2/4/3 = viga");
  const g2 = core.loosi(core.aseta(nimed.slice(0, 8), nimed, "g"), "g2x", "g");
  const ld = core.teeAjakava(g2, S);
  const pf = ld.find((a) => a.id === "PF1"), viimaneGrupis = Math.max(...ld.filter((a) => g2.mangud.find((m) => m.id === a.id).faas === "grupp").map((a) => a.slot));
  kontroll(pf.slot > viimaneGrupis, "poolfinaal on pärast gruppe");
  pf.slot = 0;
  kontroll(core.reeglid(g2, ld, S).vead.some((x) => x.kood === "jarjekord"), "reegel: poolfinaal enne grupimänge = viga");
  const pl = core.liiguta(core.loosi(core.aseta(nimed.slice(0, 8), nimed, "p"), "ko", "p"), nimed[1], { koht: 1 });
  kontroll(core.reeglid(pl).hoiatused.some((x) => x.kood === "asetus"), "reegel: 1. ja 2. asetus samas pooles = hoiatus");
  const vp = core.loosi(core.aseta(nimed.slice(0, 6), nimed, "v"), "ko", "v");
  const ue = vp.tabel.findIndex((x, i) => x && !vp.tabel[i ^ 1]);
  core.liiguta(vp, vp.tabel[ue], { koht: vp.tabel.findIndex((x, i) => !x && i !== (ue ^ 1)) });
  kontroll(core.reeglid(vp).hoiatused.some((x) => x.kood === "vabapaas"), "reegel: paaris kaks vaba pääsu = hoiatus");
}

console.log("teenus: käsitsi tööriistad");
{
  const ctx = { repo: malurepo(), base: "https://x", nyyd: () => tallinnaAeg(), testreziim: true, saada: async () => {}, kasutaja: { nimi: "Priit Pihl", roll: "haldur" } };
  const h = (t, a) => kaivita(ctx, t, a, true);
  const kood = async (f) => { try { await f(); return 200; } catch (e) { return e.kood; } };
  const { etapp: e } = await h("h-salvesta-etapp", { nimi: "Käsitsi", kuupaev: "2099-02-10", valjakud: "V1\nV2", max: 12 });
  for (const n of nimed.slice(0, 9)) await h("h-lisa-osaleja", { id: e.id, nimi: n });
  await h("h-olek", { id: e.id, olek: "suletud" });
  let x = (await h("h-loosi", { id: e.id, formaat: "g3", seeme: "s", edetabel: nimed })).etapp;
  kontroll(x.grupid === undefined && x.loos.grupid[0].mangijad[0] === nimed[0] && x.reeglid.vead.length === 0, "loos tehtud, reeglid korras");
  kontroll(!("ajalugu" in x) && x.tagasi && x.logi[0].kes === "Priit Pihl", "haldusvaade: tagasi-silt ja logi kes-väljaga, ajalugu peidus");
  kontroll(await kood(() => h("h-liiguta", { id: e.id, nimi: nimed[0], grupp: "B" })) === 422, "tõstmine, mis teeb grupid 2/4 → 422");
  kontroll((await h("h-etapp", { id: e.id })).etapp.loos.grupid[0].mangijad.includes(nimed[0]), "keelatud muudatus ei salvestunud");
  const B5 = x.loos.grupid[1].mangijad[1];
  kontroll(await kood(() => h("h-vaheta", { id: e.id, nimi1: nimed[0], nimi2: B5 })) === 409, "kaks esiasetatut ühte gruppi → 409 (kinnita)");
  x = (await h("h-vaheta", { id: e.id, nimi1: nimed[0], nimi2: B5, kinnita: true, pohjus: "test" })).etapp;
  kontroll(x.loos.grupid[1].mangijad.includes(nimed[0]) && x.loos.lukus.includes(nimed[0]) && x.loos.lukus.includes(B5), "kinnitatud vahetus tehtud, mõlemad lukus");
  kontroll(x.reeglid.hoiatused.some((r) => r.kood === "asetus") && /kinnitas hoiatuse: Grupis B/.test(x.logi[0].tekst), "hoiatus jääb nähtavaks ja logis on kinnitus");
  x = (await h("h-tagasi", { id: e.id })).etapp;
  kontroll(x.loos.grupid[0].mangijad.includes(nimed[0]) && !x.loos.lukus.length, "võta tagasi taastab eelmise loosi");
  x = (await h("h-vaheta", { id: e.id, nimi1: nimed[0], nimi2: B5, kinnita: true })).etapp;
  x = (await h("h-loosi", { id: e.id, formaat: "g3", seeme: "muu", edetabel: nimed, hoiaLukud: true })).etapp;
  kontroll(x.loos.grupid[1].mangijad.includes(nimed[0]) && x.loos.grupid[0].mangijad.includes(B5), "uus loos lukkudega: lukustatud jäävad paika");
  const mangX = x.loos.mangud.filter((m) => m.p1 === nimed[2] || m.p2 === nimed[2]).map((m) => x.ajakava.find((a) => a.id === m.id));
  const [esim, teine] = mangX.sort((a, b) => a.slot - b.slot);
  kontroll(await kood(() => h("h-nihuta", { id: e.id, mangId: teine.id, slot: esim.slot, valjak: 1 - esim.valjak })) === 422, "nihutus, mis paneb mängija korraga kahte mängu → 422");
  kontroll(await kood(() => h("h-nihuta", { id: e.id, mangId: esim.id, slot: 30, valjak: 0 })) === 422, "grupimäng kohamängude järele → 422");
  const lopp = x.ajakava.at(-1);
  const vaba = lopp.slot + 2;
  x = (await h("h-nihuta", { id: e.id, mangId: lopp.id, slot: vaba, valjak: 0, kinnita: true })).etapp;
  kontroll(x.ajakava.find((a) => a.id === lopp.id).lukk && x.ajakava.find((a) => a.id === lopp.id).slot === vaba, "nihutatud mäng uuel kohal ja lukus");
  x = (await h("h-uus-ajakava", { id: e.id })).etapp;
  kontroll(x.ajakava.find((a) => a.id === lopp.id).slot === vaba, "ajakava uuesti: lukustatud mäng jääb");
  x = (await h("h-lukk", { id: e.id, mangId: lopp.id, lukus: false })).etapp;
  x = (await h("h-uus-ajakava", { id: e.id })).etapp;
  kontroll(x.ajakava.find((a) => a.id === lopp.id).slot < vaba, "luku vabastamisel paigutatakse mäng uuesti");
  x = (await h("h-lukk", { id: e.id, koik: true })).etapp;
  kontroll(!x.loos.lukus.length && !x.ajakava.some((a) => a.lukk), "kõik lukud maha");
  const r = ctx.repo.d.etapid[e.id];
  r.ajakava[1].slot = r.ajakava[0].slot; r.ajakava[1].valjak = r.ajakava[0].valjak;
  kontroll((await h("h-etapp", { id: e.id })).etapp.reeglid.vead.length > 0, "rikutud ajakava: haldusvaates on viga");
  kontroll(await kood(() => h("h-avalda", { id: e.id })) === 422, "vigadega ei saa avaldada");
  await h("h-uus-ajakava", { id: e.id, lukudLahti: true });
  kontroll(/saadeti/.test((await h("h-avalda", { id: e.id })).teade), "pärast parandust avaldamine õnnestub");
  const lg = (await h("h-etapp", { id: e.id })).etapp.logi;
  kontroll(lg.length >= 10 && lg.some((l) => /Avaldas/.test(l.tekst)) && lg[0].aeg >= lg.at(-1).aeg, "logis on kõik muudatused, uuemad eespool");
  kontroll(ctx.repo.d.etapid[e.id].ajalugu.length <= 20, "ajalugu piiratud");
  const v = (t, a) => kaivita(ctx, t, a, "vaataja");
  kontroll(await kood(() => v("h-tagasi", { id: e.id })) === 403 && await kood(() => v("h-lukk", { id: e.id, koik: true })) === 403, "vaataja ei saa lukke ega tagasivõtmist");
}

// ---------- API + SQLite ----------

function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
    _exec: () => (args.length ? db.prepare(sql).run(...args) : db.exec(sql)),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => list.map((s) => s._exec()) };
}

console.log("API: Pages Function + SQLite");
{
  const db = d1(new DatabaseSync(":memory:"));
  const env = { VUS_DB: db, VUS_KASUTAJAD: "Priit Raudla | haldur | haldur-parool-1\nPriit Pihl | vaataja | vaataja-parool-2" };
  const kutsu = async (toiming, andmed, paised = {}, envX = env) => {
    const req = new Request(`https://vus.test/api/vus/${toiming}`, {
      method: toiming === "olek" ? "GET" : "POST",
      headers: { "content-type": "application/json", ...paised },
      body: toiming === "olek" ? undefined : JSON.stringify(andmed || {}),
    });
    const r = await onRequest({ request: req, env: envX, params: { path: [toiming] } });
    return { status: r.status, j: await r.json(), kypsis: r.headers.get("set-cookie") };
  };
  kontroll((await kutsu("olek", null, {}, {})).j.mode === "demo", "ilma D1-ta: demo");
  const ol = (await kutsu("olek")).j;
  kontroll(ol.mode === "live" && ol.kasutaja === null && ol.avalik === false, "D1-ga: live, keegi pole sees");
  kontroll((await kutsu("etapid", {})).status === 401, "lukus: sisselogimata 401 ka avalikule toimingule");
  kontroll((await kutsu("sisene", { parool: "vale-parool" })).status === 401, "vale parool 401");
  kontroll((await kutsu("h-etapid", {}, { "cf-access-authenticated-user-email": "kes@x.ee" })).status === 401, "võltsitud Accessi päis ei anna õigust");
  kontroll((await kutsu("sisene", { parool: "haldur-parool-1" }, { origin: "https://kuri.example" })).status === 403, "võõra päritoluga POST keelatud");
  const sH = await kutsu("sisene", { parool: "haldur-parool-1" });
  kontroll(sH.status === 200 && /HttpOnly/.test(sH.kypsis) && /Secure/.test(sH.kypsis) && sH.j.kasutaja.roll === "haldur", "haldur siseneb, küpsis HttpOnly+Secure");
  const P = { cookie: sH.kypsis.split(";")[0] };
  const sV = await kutsu("sisene", { parool: "vaataja-parool-2" });
  const V = { cookie: sV.kypsis.split(";")[0] };
  kontroll((await kutsu("olek", null, V)).j.kasutaja.nimi === "Priit Pihl", "olek näitab sisseloginud vaatajat");
  const voltsitud = P.cookie.replace(/\.[^.]+$/, ".AAAA");
  kontroll((await kutsu("h-etapid", {}, { cookie: voltsitud })).status === 401, "võltsitud küpsis 401");
  const loodud = await kutsu("h-salvesta-etapp", { nimi: "API etapp", kuupaev: "2099-02-02", valjakud: ["V1", "V2"] }, P);
  kontroll(loodud.status === 200 && loodud.j.etapp.id === "2099-02-02", "haldur loob etapi");
  kontroll((await kutsu("h-etapid", {}, V)).status === 200, "vaataja näeb haldust");
  kontroll((await kutsu("h-olek", { id: "2099-02-02", olek: "avatud" }, V)).status === 403, "vaataja ei saa muuta (403)");
  await kutsu("h-olek", { id: "2099-02-02", olek: "avatud" }, P);
  const envUus = { ...env, VUS_KASUTAJAD: "Priit Raudla | haldur | uus-parool-123\nPriit Pihl | vaataja | vaataja-parool-2" };
  kontroll((await kutsu("h-etapid", {}, P, envUus)).status === 401 && (await kutsu("h-etapid", {}, V, envUus)).status === 200,
    "parooli vahetus logib välja ainult selle inimese");
  const envH = { ...env, VUS_KASUTAJAD: "Priit Raudla | haldur | haldur-parool-1\nPriit Pihl | haldur | vaataja-parool-2" };
  kontroll((await kutsu("h-olek", { id: "2099-02-02", olek: "avatud" }, V, envH)).status === 200, "rolli muutus kehtib kohe");
  for (let i = 0; i < 10; i++) await kutsu("sisene", { parool: "arvan-" + i }, { "cf-connecting-ip": "1.2.3.4" });
  kontroll((await kutsu("sisene", { parool: "haldur-parool-1" }, { "cf-connecting-ip": "1.2.3.4" })).status === 429, "10 vale katset → 429");
  const avalikEnv = { ...env, VUS_AVALIK: "1" };
  kontroll((await kutsu("etapid", {}, {}, avalikEnv)).status === 200 && (await kutsu("h-etapid", {}, {}, avalikEnv)).status === 401,
    "VUS_AVALIK=1: avalik lahti, haldus suletud");
  const reg = await kutsu("registreeru", { etappId: "2099-02-02", nimi: "Ants Antsu", email: "a@x.ee", noustun: true }, P);
  kontroll(reg.status === 200 && reg.j.link.startsWith("https://vus.test/vus/minu/?t="), "registreerumine, testrežiimis link");
  const t = reg.j.link.split("t=")[1];
  const minu = await kutsu("minu", { t }, P);
  kontroll(minu.j.reg.olek === "osaleja" && minu.j.kinnitati, "kinnitus lingiga");
  kontroll((await kutsu("minu", { t: "x".repeat(24) }, P)).status === 404, "tundmatu link → 404");
  const rida = db.prepare("SELECT token_rasi FROM registreeringud").first;
  kontroll((await rida()).token_rasi === (await rasi(t)), "andmebaasis on ainult lingi räsi");
  kontroll((await kutsu("registreeru", { etappId: "2099-02-02", nimi: "x", email: "y" }, P)).status === 400, "vigane sisend → 400");
  const pikk = await onRequest({
    request: new Request("https://vus.test/api/vus/registreeru", { method: "POST", body: "x".repeat(30000) }),
    env, params: { path: ["registreeru"] },
  });
  kontroll(pikk.status === 413, "liiga suur päring → 413");
}

console.log("Kasutajate nimekiri");
{
  const { kasutajad } = await import("../vus/sessioon.js");
  const k = kasutajad({ VUS_KASUTAJAD: "Priit Raudla | haldur | pa;rool|1234\r\nPriit Pihl | Vaataja | lühike\nVale | boss | pikkparool123" });
  kontroll(k.length === 1 && k[0].parool === "pa;rool|1234" && k[0].roll === "haldur", "parool võib sisaldada ; ja |, lühike parool ja tundmatu roll jäävad välja");
}

console.log("Lukk: /vus/* middleware");
{
  const { onRequest: lukk } = await import("../functions/vus/_middleware.js");
  const { onRequest: api } = await import("../functions/api/vus/[[path]].js");
  const env = { VUS_DB: d1(new DatabaseSync(":memory:")), VUS_KASUTAJAD: "Priit Pihl | vaataja | vaataja-parool-2" };
  const next = async () => new Response("<h1>leht</h1>", { headers: { "content-type": "text/html" } });
  const leht = async (tee, envX = env, paised = {}) => {
    const r = await lukk({ request: new Request(`https://vus.test${tee}`, { headers: paised }), env: envX, next });
    return { status: r.status, tekst: await r.text() };
  };
  kontroll((await leht("/vus/", {})).tekst === "<h1>leht</h1>", "seadistamata (demo): leht lahti");
  const kinni = await leht("/vus/haldus/");
  kontroll(kinni.status === 401 && kinni.tekst.includes("Sisene"), "lukus: sisselogimise vorm");
  kontroll((await leht("/vus/", { VUS_DB: env.VUS_DB })).status === 503, "D1 olemas, kasutajaid pole: 503 seadistamata");
  const s = await api({
    request: new Request("https://vus.test/api/vus/sisene", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ parool: "vaataja-parool-2" }) }),
    env, params: { path: ["sisene"] },
  });
  const cookie = s.headers.get("set-cookie").split(";")[0];
  kontroll((await leht("/vus/minu/", env, { cookie })).tekst === "<h1>leht</h1>", "sisseloginul leht avaneb");
  const av = { ...env, VUS_AVALIK: "1" };
  kontroll((await leht("/vus/", av)).status === 200 && (await leht("/vus/haldus/", av)).status === 401, "avalikuks tehtuna: haldus jääb lukku");
}

console.log(`\n${ok} OK, ${vigu} viga`);
process.exit(vigu ? 1 : 0);
