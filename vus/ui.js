// Lehtede ühised osad: DOM-abid, demo-riba, loosi ja ajakava kuvamine.

import { reziim, postkast, lahtestaDemo, BAAS } from "./pood.js";
import { FORMAADID, kell, osalised } from "./core.js";
import { kuupaevTekst, tahtaegTekst } from "./teenus.js";

export { kuupaevTekst, tahtaegTekst };

export const $ = (s, r = document) => r.querySelector(s);

// replaceChildren, mis jätab tühjad (null, false) välja
export const asenda = (kast, ...lapsed) => kast.replaceChildren(...lapsed.flat().filter((x) => x != null && x !== false));

export function el(tag, attrs = {}, ...lapsed) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const l of lapsed.flat()) if (l != null && l !== false) e.append(l instanceof Node ? l : String(l));
  return e;
}

export const OLEK = {
  mustand: "Mustand (pole avalik)",
  avatud: "Registreerimine avatud",
  suletud: "Registreerimine suletud",
  loositud: "Loositud, avaldamata",
  avaldatud: "Loos ja ajakava avaldatud",
};
export const REG_OLEK = {
  kutsutud: "Kutsutud, vastamata",
  kinnitamata: "E-post kinnitamata",
  kontroll: "Ootab halduri kinnitust",
  osaleja: "Osaleja",
  loobunud: "Loobunud",
};

export function margis(tekst, liik = "") {
  return el("span", { class: `vus-badge ${liik}`, text: tekst });
}

export function teade(kast, tekst, liik = "") {
  kast.className = `admin-status ${liik ? `is-${liik}` : ""}`;
  kast.textContent = tekst;
}

const ROLL = {
  peakorraldaja: "peakorraldaja",
  haldur: "haldur",
  vaataja: "vaataja (saad vaadata, muuta ei saa)",
  sisestaja: "tulemuste sisestaja (volitus)",
};
export const saabMuuta = (info) => info.reziim !== "live" || ["haldur", "peakorraldaja"].includes(info.kasutaja?.roll);
export const onPeakorraldaja = (info) => info.reziim !== "live" || info.kasutaja?.roll === "peakorraldaja";

// Sisseloginud kasutaja riba (päris süsteemis)
function kasutajaRiba(k) {
  const riba = el("div", { class: "vus-demo vus-kasutaja", role: "note" },
    el("p", {},
      el("b", { text: k.nimi }),
      ` · ${ROLL[k.roll] || ROLL.vaataja}`),
    el("div", { class: "vus-demo-nupud" },
      el("button", {
        class: "vus-btn ghost small", type: "button", text: "Logi välja",
        onclick: async () => {
          await fetch(`${BAAS}/api/vus/valju`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
          location.reload();
        },
      })));
  $(".topbar").after(riba);
}

// Demo-riba ja demo-postkast
export async function demoRiba() {
  const r = await reziim();
  if (r.reziim !== "demo") {
    if (r.kasutaja) kasutajaRiba(r.kasutaja);
    return r;
  }
  const dlg = el("dialog", { class: "vus-dialog", "aria-labelledby": "pk-pealkiri" });
  const sisu = el("div", { class: "vus-postkast" });
  dlg.append(
    el("div", { class: "vus-dialog-head" },
      el("h2", { id: "pk-pealkiri", text: "Demo-postkast" }),
      el("button", { class: "vus-btn ghost", type: "button", text: "Sulge", onclick: () => dlg.close() })),
    el("p", { class: "muted small", text: "Kirjad, mis päris süsteem oleks saatnud. Lingid toimivad." }),
    sisu,
  );
  const ava = async () => {
    asenda(sisu);
    const kirjad = await postkast();
    if (!kirjad.length) sisu.append(el("p", { class: "muted", text: "Kirju veel pole. Registreeru mõnele etapile." }));
    for (const k of kirjad) {
      const tekst = el("pre", { class: "vus-kiri-tekst" });
      // Lingid klikitavaks, ülejäänu tekstina
      String(k.tekst).split(/(https?:\/\/\S+)/).forEach((osa) =>
        tekst.append(/^https?:\/\//.test(osa) ? el("a", { href: osa, text: osa }) : osa));
      sisu.append(el("article", { class: "vus-kiri" },
        el("p", { class: "vus-kiri-meta" },
          el("b", { text: k.teema }), el("br"),
          `${k.kellele} · ${new Date(k.aeg).toLocaleString("et-EE")}`),
        tekst));
    }
    dlg.showModal();
  };
  const riba = el("div", { class: "vus-demo", role: "note" },
    el("p", {},
      el("b", { text: "Testversioon." }),
      " Andmed on ainult selles brauseris ja kirju päriselt ei saadeta."),
    el("div", { class: "vus-demo-nupud" },
      el("button", { class: "vus-btn small", type: "button", text: "Demo-postkast", onclick: ava }),
      el("button", {
        class: "vus-btn ghost small", type: "button", text: "Alusta otsast",
        onclick: async () => {
          if (!confirm("Kustutada kõik demo andmed ja alustada algusest?")) return;
          await lahtestaDemo();
          location.href = `${BAAS}/vus/`;
        },
      })),
  );
  document.body.append(dlg);
  $(".topbar").after(riba);
  return r;
}

// ---------- loos ----------

export function loosiLegend() {
  return el("p", { class: "footnote", text: "A1 = grupi A 1. koht. „PF1 võitja“ = 1. poolfinaali võitja. Kohamängude paarid selguvad gruppide järel." });
}

// Kohatäite silt loetavaks: „A1“ → „Grupp A 1.“, „T1-PF1 võitja“ → „PF1 võitja“
export const silt = (s) => {
  const g = /^([A-D])(\d+)$/.exec(s || "");
  return g ? `Grupp ${g[1]} ${g[2]}.` : String(s || "").replace(/^T\d+-/, "").replace(/^K5-PF/, "5.–8. PF");
};

function kahvliMang(m, { esile, seemned, aeg, finaal, vaba }) {
  const rida = (nimi, kohatait) => {
    const seeme = nimi && seemned ? seemned[nimi] : null;
    const tulemus = m?.voitja && nimi ? (nimi === m.voitja ? " is-winner" : " is-loser") : "";
    return el("div", { class: `br-player${!nimi && !kohatait ? " is-bye" : ""}${tulemus}${nimi && nimi === esile ? " vus-esile" : ""}` },
      el("span", { class: "br-name" },
        nimi ? el("span", { text: nimi }) : el("i", { text: kohatait ? silt(kohatait) : "vaba pääs" }),
        seeme ? el("span", { class: "br-seed", text: ` ${seeme}` }) : null),
      tulemus === " is-winner" ? el("span", { class: "br-score", text: m.skoor || "✓" }) : null);
  };
  if (vaba) return el("div", { class: "br-match is-faded" }, rida(vaba), rida(null));
  return el("div", { class: `br-match${finaal ? " is-final" : ""}` },
    aeg && !m.voitja ? el("div", { class: "vus-br-aeg", text: aeg }) : null,
    rida(m.p1, m.s1), rida(m.p2, m.s2));
}

function kahvel(voorud, opts) {
  return el("div", { class: "br-wrap" },
    el("div", { class: "br-bracket", style: `min-width:${voorud.length * 200}px` }, voorud.map((v, i) =>
      el("div", { class: "br-round" },
        el("div", { class: "br-round-title", text: v.pealkiri }),
        el("div", { class: "br-matches" }, v.mangud.map((m) =>
          kahvliMang(m, { ...opts, finaal: i === voorud.length - 1 && !m.vaba, vaba: m.vaba, aeg: opts.aeg?.(m) })))))));
}

function uksik(m, opts) {
  return el("div", { class: "vus-uksik" }, el("p", { class: "br-round-title", text: m.nimi }), kahvliMang(m, { ...opts, aeg: opts.aeg?.(m) }));
}

// Väljalangemise osad kahvlina: põhitabel (ko) või gruppide järel tulevad poolfinaalid ja finaal.
export function kuvaKahvel(loos, { esile, ajakava, seaded } = {}) {
  const leia = (id) => loos.mangud.find((m) => m.id === id);
  const kus = Object.fromEntries((ajakava || []).map((a) => [a.id, a]));
  const opts = {
    esile,
    seemned: Object.fromEntries((loos.asetus || []).map((a) => [a.nimi, a.asetus])),
    aeg: seaded ? (m) => (kus[m.id] ? `${kell(seaded, kus[m.id].slot)} · ${seaded.valjakud[kus[m.id].valjak] || ""}` : "") : null,
  };
  const plokid = [];
  if (loos.formaat === "ko") {
    const voorud = [];
    const esimene = [];
    for (let i = 0; i < loos.tabel.length; i += 2) {
      const [a, b] = [loos.tabel[i], loos.tabel[i + 1]];
      esimene.push(a && b ? loos.mangud.find((m) => m.ring === 1 && m.p1 === a && m.p2 === b) : { vaba: a || b });
    }
    voorud.push({ pealkiri: loos.mangud.find((m) => m.ring === 1)?.nimi.replace(/ \d+$/, "") || "1. ring", mangud: esimene });
    const pohi = (m, r) => m.ring === r && !/^K/.test(m.id);
    for (let r = 2; loos.mangud.some((m) => pohi(m, r)); r++) {
      const mangud = loos.mangud.filter((m) => pohi(m, r));
      voorud.push({ pealkiri: mangud[0].nimi.replace(/ \d+$/, ""), mangud });
    }
    plokid.push(el("h3", { text: "Põhitabel" }), kahvel(voorud, opts));
    if (leia("K3")) plokid.push(uksik(leia("K3"), opts));
    // Kohad 5.–8.
    const pf58 = loos.mangud.filter((m) => /^K5-PF/.test(m.id));
    if (pf58.length || leia("K5")) {
      plokid.push(el("h3", { text: "Kohad 5.–8." }));
      if (pf58.length === 2 || (pf58.length && leia("K5"))) {
        plokid.push(kahvel([{ pealkiri: "Poolfinaal", mangud: pf58 }, { pealkiri: "5. koht", mangud: [leia("K5")] }], opts));
      } else plokid.push(el("div", { class: "vus-uksikud" }, [...pf58, leia("K5")].filter(Boolean).map((m) => uksik(m, opts))));
      if (leia("K7")) plokid.push(uksik(leia("K7"), opts));
    }
  } else if (loos.formaat === "g2x") {
    plokid.push(el("h3", { text: "Väljamängud" }),
      kahvel([{ pealkiri: "Poolfinaal", mangud: [leia("PF1"), leia("PF2")] }, { pealkiri: "Finaal", mangud: [leia("F")] }], opts));
    const kohad = loos.mangud.filter((m) => m.id === "K3" || /^K\d+$/.test(m.id));
    if (kohad.length) plokid.push(el("div", { class: "vus-uksikud" }, kohad.map((m) => uksik(m, opts))));
  } else if (loos.formaat === "g4") {
    for (let k = 1; leia(`T${k}-PF1`) || leia(`T${k}`); k++) {
      const pf = leia(`T${k}-PF1`);
      if (!pf) { plokid.push(uksik(leia(`T${k}`), opts)); continue; }
      plokid.push(el("h3", { text: leia(`T${k}-F`).nimi.replace(/–\d+$/, (x) => `–${Number(x.slice(1)) + 2}`) }),
        kahvel([{ pealkiri: "Poolfinaal", mangud: [pf, leia(`T${k}-PF2`)] }, { pealkiri: "Finaal", mangud: [leia(`T${k}-F`)] }], opts),
        uksik(leia(`T${k}-K`), opts));
    }
  }
  return plokid.length ? el("div", { class: "vus-kahvel" }, plokid) : null;
}

export function kuvaLoos(loos, { esile, ajakava, seaded } = {}) {
  const wrap = el("div", { class: "vus-loos" });
  const asetus = Object.fromEntries((loos.asetus || []).map((a) => [a.nimi, a]));
  const kirjeldus = FORMAADID[loos.formaat];
  wrap.append(el("p", { class: "muted small" },
    `${kirjeldus.nimi}. ${kirjeldus.kirjeldus} Loosi seeme: `, el("code", { text: loos.seeme || "—" })));
  if (loos.grupid) {
    const grid = el("div", { class: "vus-grupid" });
    for (const g of loos.grupid) {
      grid.append(el("section", { class: "vus-card" },
        el("h3", { text: loos.grupid.length === 1 ? "Osalejad" : `Grupp ${g.id}` }),
        el("ol", { class: "vus-grupp" }, g.mangijad.map((n) =>
          el("li", { class: n === esile ? "vus-esile" : "" },
            el("span", { text: n }),
            asetus[n] ? el("span", { class: "muted small", text: ` ${asetus[n].asetus}` }) : null)))));
    }
    wrap.append(grid);
  }
  const k = kuvaKahvel(loos, { esile, ajakava, seaded });
  if (k) wrap.append(k);
  if ((loos.logi || []).length)
    wrap.append(el("p", { class: "footnote" }, "Korraldaja muudatused: ",
      loos.logi.map((l) => {
        const mis = l.nimi2 ? `${l.nimi1} ↔ ${l.nimi2}` : l.grupp ? `${l.nimi1} → grupp ${l.grupp}` : `${l.nimi1} → koht ${l.koht}`;
        return `${mis}${l.pohjus ? ` (${l.pohjus})` : ""}`;
      }).join("; ")));
  return wrap;
}

// ---------- ajakava ----------

export function kuvaAjakava(loos, ajakava, seaded, { esile, valik } = {}) {
  const mangud = Object.fromEntries(loos.mangud.map((m) => [m.id, m]));
  const slotid = [...new Set(ajakava.map((a) => a.slot))].sort((a, b) => a - b);
  const wrap = el("div", { class: "vus-ajakava" });
  for (const s of slotid) {
    const read = ajakava.filter((a) => a.slot === s).sort((a, b) => a.valjak - b.valjak);
    wrap.append(el("section", { class: "vus-slot" },
      el("div", { class: "vus-kell", text: kell(seaded, s) }),
      el("div", { class: "vus-slot-read" }, read.map((a) => {
        const m = mangud[a.id];
        if (!m) return null;
        const [p1, p2] = osalised(m);
        const minu = esile && (m.p1 === esile || m.p2 === esile);
        const rida = el(valik ? "button" : "div", {
          class: `vus-mang${minu ? " vus-esile" : ""}${m.faas !== "grupp" ? " vus-valja" : ""}`,
          type: valik ? "button" : null,
          onclick: valik ? () => valik(m, a) : null,
        },
          el("span", { class: "vus-valjak", text: seaded.valjakud[a.valjak] || `Väljak ${a.valjak + 1}` }),
          el("span", { class: "vus-paar" },
            el(m.p1 ? "b" : "i", { text: p1 }), " – ", el(m.p2 ? "b" : "i", { text: p2 })),
          el("span", { class: "vus-mang-nimi", text: m.nimi }));
        return rida;
      }))));
  }
  const viimane = slotid.length ? slotid[slotid.length - 1] : 0;
  wrap.append(el("p", { class: "footnote", text: `Mänguaeg ${seaded.pikkus} min. Viimane mäng algab ${kell(seaded, viimane)}, lõpp umbes ${kell(seaded, viimane + 1)}.` }));
  return wrap;
}

// ---------- tulemused ----------

// Loos, kus mängude osalised ja tulemused on seisust täidetud (kahvli jaoks).
export function taidetudLoos(loos, mangud) {
  const t = Object.fromEntries((mangud || []).map((m) => [m.id, m]));
  return { ...loos, mangud: loos.mangud.map((m) => ({ ...m, ...(t[m.id] || {}) })) };
}

const kohtTekst = (r) => (r.kohtLopp > r.koht ? `${r.koht}.–${r.kohtLopp}.` : `${r.koht}.`);

function ringiTabel(g, { esile, valmisPealkiri } = {}) {
  return el("section", { class: "vus-card vus-ringtabel" },
    el("h3", {}, g.nimi, " ", g.valmis ? margis(valmisPealkiri || "Valmis", "ok") : null),
    el("div", { class: "vus-tabelid" },
      el("table", { class: "vus-tabel vus-seis" },
        el("thead", {}, el("tr", {},
          el("th", { text: "#" }), el("th", { text: "Mängija" }),
          el("th", { class: "nr", text: "M" }), el("th", { class: "nr", text: "V" }), el("th", { class: "nr", text: "K" }),
          el("th", { class: "nr", text: "Geimid" }))),
        el("tbody", {}, g.read.map((r) =>
          el("tr", { class: r.mangija === esile ? "vus-esile" : "" },
            el("td", { text: g.valmis ? String((g.algus || 1) + r.koht - 1) : "" }),
            el("td", { text: r.mangija }),
            el("td", { class: "nr", text: String(r.mangitud) }),
            el("td", { class: "nr", text: String(r.voidud) }),
            el("td", { class: "nr", text: String(r.kaotused) }),
            el("td", { class: "nr", text: `${r.geimidV}:${r.geimidK}` })))))),
    g.selgitus?.length
      ? el("ul", { class: "vus-selgitus" }, g.selgitus.map((x) => el("li", { text: x })))
      : null);
}

// Grupitabelid (ja kolmese kohagrupi tabelid) koos viigireegli selgitusega.
export function kuvaTabelid(s, { esile } = {}) {
  const tabelid = [...(s.grupid || []), ...(s.kohaGrupid || [])];
  if (!tabelid.length) return null;
  return el("div", { class: "vus-grupid vus-tabelgrid" }, tabelid.map((g) => ringiTabel(g, { esile })));
}

export function kuvaLopp(s, { esile, tyyp } = {}) {
  if (!s.lopp?.length) return null;
  return el("div", { class: "vus-card" },
    el("div", { class: "vus-tabelid" },
      el("table", { class: "vus-tabel vus-seis" },
        el("thead", {}, el("tr", {}, el("th", { text: "Koht" }), el("th", { text: "Mängija" }), el("th", { class: "nr", text: "Punktid" }))),
        el("tbody", {}, s.lopp.map((r) =>
          el("tr", { class: r.mangija === esile ? "vus-esile" : "" },
            el("td", { text: kohtTekst(r) }), el("td", { text: r.mangija }), el("td", { class: "nr", text: String(r.punktid) })))))),
    el("p", { class: "footnote", text: `${s.valmis ? "Lõplik järjestus." : "Selgunud kohad, etapp käib."}${tyyp ? ` ${tyyp}.` : ""} Jagatud koha punktid on kohtade punktide keskmine.` }));
}

// Avaliku lehe tulemuste plokk: lõppjärjestus, tabelid ja kahvel.
export function kuvaTulemused(loos, t, { esile } = {}) {
  if (!t || !t.mangud.some((m) => m.voitja)) return null;
  const tehtud = t.mangud.filter((m) => m.voitja).length;
  const k = kuvaKahvel(taidetudLoos(loos, t.mangud), { esile });
  return el("div", { class: "vus-tulemused" },
    el("p", { class: "muted", text: t.valmis ? "Kõik mängud on mängitud." : `Mängitud ${tehtud} / ${loos.mangud.length} mängu. Leht näitab seisu laadimise hetkel.` }),
    kuvaLopp(t, { esile }),
    kuvaTabelid(t, { esile }),
    k);
}

export function etapiInfo(e) {
  const rida = (k, v) => (v ? [el("dt", { text: k }), el("dd", {}, v)] : []);
  return el("dl", { class: "vus-info" },
    rida("Kuupäev", kuupaevTekst(e.kuupaev)),
    rida("Koht", e.koht),
    rida("Algus", e.avalik?.seaded?.algus || e.seaded?.algus),
    rida("Osavõtutasu", e.tasu),
    rida("Registreerimise tähtaeg", tahtaegTekst(e.tahtaeg)),
    rida("Osalejaid", e.osalejad ? `${e.osalejad.length}${e.max ? ` / ${e.max}` : ""}` : null));
}

export function laadimine(kast) {
  asenda(kast, el("p", { class: "muted", text: "Laen…" }));
}

export function vigaKasti(kast, e) {
  asenda(kast, el("div", { class: "vus-card" },
    el("p", { text: e.message || "Midagi läks valesti." }),
    el("a", { href: `${BAAS}/vus/`, text: "Etappide juurde" })));
}
