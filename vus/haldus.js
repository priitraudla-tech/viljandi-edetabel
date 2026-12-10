// Korraldaja töölaud: etapid, osalejad, loos ja ajakava.

import { kutsu, edetabel, BAAS } from "./pood.js";
import { FORMAADID, vaikeFormaat, kell } from "./core.js";
import { juhuslik } from "./teenus.js";
import {
  $, el, asenda, OLEK, REG_OLEK, margis, teade, demoRiba, kuvaLoos, kuvaAjakava, loosiLegend, laadimine, vigaKasti,
  kuupaevTekst,
} from "./ui.js";

const vaade = $("#vaade");
const olek = { etapid: [], etapp: null, osalejad: [], tab: "osalejad" };
let info;

const toiming = async (nimi, andmed, status) => {
  try {
    return await kutsu(nimi, andmed);
  } catch (err) {
    if (err.kood === 401) {
      sessionStorage.removeItem("vus_parool");
      sisselogimine();
      throw err;
    }
    if (status) teade(status, err.message, "error");
    else alert(err.message);
    throw err;
  }
};

function sisselogimine() {
  const parool = el("input", { type: "password", required: true, autocomplete: "current-password" });
  const status = el("p", { class: "admin-status", role: "status" });
  const f = el("form", { class: "vus-vorm vus-card", style: "max-width:420px" },
    el("h2", { style: "margin-top:0", text: "Sisene" }),
    el("label", { class: "admin-field" }, "Korraldaja parool", parool),
    el("button", { class: "admin-submit", type: "submit", text: "Sisene" }), status);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    sessionStorage.setItem("vus_parool", parool.value);
    try {
      await kutsu("h-etapid");
      await nimekiri();
    } catch (err) {
      sessionStorage.removeItem("vus_parool");
      teade(status, err.kood === 401 ? "Vale parool." : err.message, "error");
    }
  });
  asenda(vaade, f);
}

// ---------- etappide nimekiri ----------

async function nimekiri() {
  history.replaceState(null, "", location.pathname + location.search.replace(/[?&]e=[^&]*/, ""));
  const { etapid } = await toiming("h-etapid");
  olek.etapid = etapid;
  asenda(vaade, 
    el("div", { class: "vus-nupurida" },
      el("button", { class: "vus-btn", type: "button", text: "Uus etapp", onclick: () => seadeVorm(null) }),
      el("a", { class: "vus-btn ghost", href: `${BAAS}/vus/`, text: "Avalik leht" })),
    etapid.length
      ? el("div", { class: "vus-cards" }, etapid.map((e) =>
        el("button", { class: "vus-card vus-etapp-kaart", type: "button", style: "text-align:left;cursor:pointer;font:inherit", onclick: () => ava(e.id) },
          el("div", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : e.olek === "mustand" ? "hoiatus" : ""),
            e.muudetud && e.avalik ? margis("Avaldamata muudatused", "hoiatus") : null),
          el("h3", { text: e.nimi }),
          el("p", { text: `${kuupaevTekst(e.kuupaev)} · ${e.koht || ""}` }),
          el("p", { class: "muted", text: `Osalejaid ${e.loendus.osalejaid}${e.max ? ` / ${e.max}` : ""} · ootel ${e.loendus.ootel} · kinnitamata ${e.loendus.kinnitamata}` }))))
      : el("p", { class: "muted", text: "Etappe veel pole. Alusta nupust „Uus etapp“." }),
  );
}

// ---------- etapi vaade ----------

async function ava(id, tab) {
  const params = new URLSearchParams(location.search);
  params.set("e", id);
  history.replaceState(null, "", `${location.pathname}?${params}`);
  const [{ etapp }, { osalejad }] = await Promise.all([toiming("h-etapp", { id }), toiming("h-osalejad", { id })]);
  olek.etapp = etapp;
  olek.osalejad = osalejad;
  if (tab) olek.tab = tab;
  kuvaEtapp();
}

function uuenda(v) {
  if (v.etapp) olek.etapp = v.etapp;
  if (v.osalejad) olek.osalejad = v.osalejad;
  kuvaEtapp();
}

function kuvaEtapp() {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  const nupp = (tekst, nimi, andmed, liik = "", kinnitus) =>
    el("button", {
      class: `vus-btn ${liik}`, type: "button", text: tekst,
      onclick: async () => {
        if (kinnitus && !confirm(kinnitus)) return;
        const v = await toiming(nimi, { id: e.id, ...andmed }, status);
        uuenda(v);
        if (v.teade) teade($(".vus-tegevus .admin-status"), v.teade, "ok");
      },
    });
  const tegevused = [];
  if (e.olek === "mustand") tegevused.push(nupp("Ava registreerimine", "h-olek", { olek: "avatud" }));
  if (e.olek === "avatud") tegevused.push(nupp("Sulge registreerimine", "h-olek", { olek: "suletud" }, "ghost", "Sulgeda registreerimine praegu?"));
  if (e.olek === "suletud" && !e.loos) tegevused.push(nupp("Ava registreerimine uuesti", "h-olek", { olek: "avatud" }, "ghost"));
  if (e.loos && (e.muudetud || !e.avalik))
    tegevused.push(nupp(e.avalik ? "Avalda muudatused" : "Avalda loos ja ajakava", "h-avalda", {}, "",
      `Avaldada loos ja ajakava? Kõik osalejad saavad kirja (${e.loendus.osalejaid}).`));

  const tabid = [["osalejad", `Osalejad (${e.loendus.osalejaid})`], ["loos", "Loos"], ["ajakava", "Ajakava"], ["seaded", "Seaded"]];
  const sisu = el("div");
  asenda(vaade, 
    el("p", {}, el("a", { href: "#", text: "← Kõik etapid", onclick: (ev) => { ev.preventDefault(); nimekiri(); } })),
    el("h2", { style: "margin-top:4px", text: e.nimi }),
    el("p", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : ""),
      " ", e.muudetud && e.avalik ? margis("Avaldamata muudatused", "hoiatus") : null,
      el("span", { class: "muted", text: ` ${kuupaevTekst(e.kuupaev)} · ${e.koht || ""}` })),
    el("div", { class: "vus-tegevus" },
      el("div", { class: "vus-nupurida" }, tegevused,
        el("a", { class: "vus-btn ghost", href: `${BAAS}/vus/?e=${encodeURIComponent(e.id)}`, target: "_blank", text: "Avalik leht ↗" })),
      status),
    el("div", { class: "vus-tabs" },
      el("div", { class: "tabs", role: "group", "aria-label": "Etapi vaade" }, tabid.map(([id, t]) =>
        el("button", {
          class: `tab${olek.tab === id ? " active" : ""}`, type: "button", "aria-pressed": String(olek.tab === id), text: t,
          onclick: () => { olek.tab = id; kuvaEtapp(); },
        })))),
    sisu,
  );
  ({ osalejad: osalejadVaade, loos: loosVaade, ajakava: ajakavaVaade, seaded: () => seadeVorm(e, sisu) })[olek.tab](sisu);
}

// ---------- osalejad ----------

async function osalejadVaade(sisu) {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  const muuda = async (r, andmed) => uuenda(await toiming("h-muuda-osaleja", { regId: r.id, ...andmed }, status));
  const read = olek.osalejad.map((r, i) => {
    const valik = el("select", { "aria-label": `${r.nimi} olek`, onchange: (ev) => muuda(r, { olek: ev.target.value }) },
      ["osaleja", "ootel", "loobunud", ...(r.olek === "kinnitamata" ? ["kinnitamata"] : [])].map((o) =>
        el("option", { value: o, text: REG_OLEK[o], selected: o === r.olek })));
    return el("tr", { class: r.olek === "loobunud" ? "loobunud" : "" },
      el("td", { class: "num", text: String(i + 1) }),
      el("td", {}, el("b", { text: r.nimi }), r.lisasKorraldaja ? el("span", { class: "muted small", text: " (lisas korraldaja)" }) : null),
      el("td", {}, r.olek === "kinnitamata" ? margis("Kinnitamata", "hoiatus") : valik),
      el("td", {}, el("input", {
        type: "checkbox", checked: !!r.makstud, "aria-label": `${r.nimi} makstud`,
        onchange: (ev) => muuda(r, { makstud: ev.target.checked }),
      })),
      el("td", {}, r.email ? el("a", { href: `mailto:${r.email}`, text: r.email }) : el("span", { class: "muted", text: "—" })),
      el("td", { text: r.telefon || "" }),
      el("td", { text: [r.varaseim ? `alates ${r.varaseim}` : "", r.markus].filter(Boolean).join(" · ") }),
      el("td", {}, el("button", {
        class: "vus-btn ohtlik small", type: "button", text: "Eemalda",
        onclick: async () => {
          if (!confirm(`Eemaldada ${r.nimi} nimekirjast jäädavalt?`)) return;
          uuenda(await toiming("h-eemalda", { regId: r.id }, status));
        },
      })));
  });

  const { nimed } = await edetabel();
  const uusNimi = el("input", { list: "h-nimed", required: true, placeholder: "Ees- ja perekonnanimi" });
  const uusEmail = el("input", { type: "email", placeholder: "valikuline" });
  const uusTel = el("input", { type: "tel", placeholder: "valikuline" });
  const lisa = el("form", { class: "vus-vali vus-card", style: "margin-top:14px" },
    el("datalist", { id: "h-nimed" }, nimed.map((n) => el("option", { value: n }))),
    el("label", { class: "admin-field" }, "Lisa osaleja (telefoni teel registreerunu)", uusNimi),
    el("label", { class: "admin-field" }, "E-post", uusEmail),
    el("label", { class: "admin-field" }, "Telefon", uusTel),
    el("button", { class: "vus-btn", type: "submit", text: "Lisa" }));
  lisa.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    uuenda(await toiming("h-lisa-osaleja", { id: e.id, nimi: uusNimi.value, email: uusEmail.value, telefon: uusTel.value }, status));
  });

  const aadressid = olek.osalejad.filter((r) => r.olek === "osaleja" && r.email).map((r) => r.email);
  asenda(sisu, 
    e.loos && !e.avalik ? el("p", { class: "vus-hoiatus", text: "Loos on tehtud. Pärast osalejate muutmist loosi uuesti." }) : null,
    el("div", { class: "table-wrap" }, el("table", { class: "vus-tabel" },
      el("thead", {}, el("tr", {}, ["#", "Nimi", "Olek", "Makstud", "E-post", "Telefon", "Märkus", ""].map((h) => el("th", { text: h })))),
      el("tbody", {}, read.length ? read : el("tr", {}, el("td", { colspan: "8", class: "muted", text: "Registreerunuid pole." }))))),
    el("div", { class: "vus-nupurida" },
      el("button", {
        class: "vus-btn ghost small", type: "button", text: `Kopeeri osalejate e-postid (${aadressid.length})`, disabled: !aadressid.length,
        onclick: async () => {
          try { await navigator.clipboard.writeText(aadressid.join(", ")); teade(status, "E-postid on lõikelaual.", "ok"); }
          catch (err) { prompt("Kopeeri:", aadressid.join(", ")); }
        },
      })),
    lisa, status);
}

// ---------- loos ----------

async function loosVaade(sisu) {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  const n = e.loendus.osalejaid;
  const blokk = [];
  if (e.olek === "avatud" || e.olek === "mustand")
    blokk.push(el("p", { class: "vus-hoiatus", text: "Registreerimine on veel avatud. Sulge registreerimine enne loosimist." }));

  const formaat = el("select", {}, e.sobivad.map((id) =>
    el("option", { value: id, text: `${FORMAADID[id].nimi}${id === vaikeFormaat(n) ? " (soovitus)" : ""}`, selected: id === (e.loos?.formaat || vaikeFormaat(n)) })));
  const kirjeldus = el("p", { class: "muted small" });
  const naitaKirjeldus = () => { kirjeldus.textContent = FORMAADID[formaat.value]?.kirjeldus || ""; };
  formaat.addEventListener("change", naitaKirjeldus);
  naitaKirjeldus();
  const seeme = el("input", { value: juhuslik(4), maxlength: "40" });
  const loosiNupp = el("button", {
    class: "vus-btn", type: "button", text: e.loos ? "Loosi uuesti" : "Loosi",
    disabled: !e.sobivad.length || ["avatud", "mustand"].includes(e.olek),
    onclick: async () => {
      if (e.loos && !confirm("Uus loos asendab praeguse loosi ja ajakava. Jätkata?")) return;
      const et = await edetabel();
      uuenda(await toiming("h-loosi", { id: e.id, formaat: formaat.value, seeme: seeme.value, edetabel: et.nimed, kohad: et.kohad }, status));
      olek.tab = "loos";
    },
  });
  blokk.push(el("section", { class: "vus-card vus-vorm" },
    el("p", { style: "margin:0", text: `Osalejaid ${n}. Asetus tuleb VÜS edetabelist loosimise hetkel; edetabelist puuduvad loositakse viimasteks.` }),
    e.sobivad.length
      ? el("div", { class: "vus-vali" },
        el("label", { class: "admin-field" }, "Formaat", formaat),
        el("label", { class: "admin-field" }, "Loosi seeme (avalik, loosi saab sellega korrata)", seeme),
        loosiNupp)
      : el("p", { class: "vus-hoiatus", text: "Loosimiseks on vaja vähemalt 3 osalejat." }),
    kirjeldus));

  if (e.loos) {
    const nimed = (e.loos.asetus || []).map((a) => a.nimi);
    const v1 = el("select", {}, nimed.map((x) => el("option", { value: x, text: x })));
    const v2 = el("select", {}, nimed.map((x, i) => el("option", { value: x, text: x, selected: i === 1 })));
    const pohjus = el("input", { placeholder: "nt sama perekond", maxlength: "120" });
    blokk.push(
      el("h2", { text: "Loosi tulemus" }), kuvaLoos(e.loos, { ajakava: e.ajakava, seaded: e.seaded }),
      el("h3", { style: "margin-top:20px", text: "Vaheta kaks mängijat" }),
      el("div", { class: "vus-vali vus-card" },
        el("label", { class: "admin-field" }, "Mängija", v1),
        el("label", { class: "admin-field" }, "Mängija", v2),
        el("label", { class: "admin-field" }, "Põhjus (näha avalikult)", pohjus),
        el("button", {
          class: "vus-btn ghost", type: "button", text: "Vaheta",
          onclick: async () => uuenda(await toiming("h-vaheta", { id: e.id, nimi1: v1.value, nimi2: v2.value, pohjus: pohjus.value }, status)),
        })),
      !e.avalik ? el("div", { class: "vus-nupurida" }, el("button", {
        class: "vus-btn ohtlik small", type: "button", text: "Tühista loos",
        onclick: async () => {
          if (!confirm("Tühistada loos ja ajakava?")) return;
          uuenda(await toiming("h-tuhista-loos", { id: e.id }, status));
        },
      })) : null,
      loosiLegend());
  }
  asenda(sisu, ...blokk, status);
}

// ---------- ajakava ----------

function ajakavaVaade(sisu) {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  if (!e.loos) {
    asenda(sisu, el("p", { class: "muted", text: "Ajakava tekib pärast loosimist." }));
    return;
  }
  const paneel = el("div");
  const valik = (m, a) => {
    const viimane = Math.max(...e.ajakava.map((x) => x.slot)) + 3;
    const aeg = el("select", {}, Array.from({ length: viimane + 1 }, (_, s) =>
      el("option", { value: String(s), text: kell(e.seaded, s), selected: s === a.slot })));
    const valjak = el("select", {}, e.seaded.valjakud.map((v, i) => el("option", { value: String(i), text: v, selected: i === a.valjak })));
    asenda(paneel, el("div", { class: "vus-card vus-vali", style: "margin:12px 0" },
      el("p", { style: "flex-basis:100%;margin:0" }, el("b", { text: m.nimi }), `: ${m.p1 || m.s1} – ${m.p2 || m.s2}`),
      el("label", { class: "admin-field" }, "Uus aeg", aeg),
      el("label", { class: "admin-field" }, "Väljak", valjak),
      el("button", {
        class: "vus-btn", type: "button", text: "Nihuta",
        onclick: async () => uuenda(await toiming("h-nihuta", { id: e.id, mangId: m.id, slot: Number(aeg.value), valjak: Number(valjak.value) }, status)),
      }),
      el("button", { class: "vus-btn ghost", type: "button", text: "Loobu", onclick: () => asenda(paneel) }),
      el("p", { class: "muted small", style: "flex-basis:100%;margin:0", text: "Kui valitud ajal ja väljakul on teine mäng, vahetavad need kohad." })));
    paneel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  asenda(sisu, 
    el("p", { class: "muted", text: `Algus ${e.seaded.algus}, mänguaeg ${e.seaded.pikkus} min, puhkus ${e.seaded.puhkus} mänguaega, väljakud: ${e.seaded.valjakud.join(", ")}. Muuda neid vahekaardil „Seaded“.` }),
    e.hoiatused.length ? el("div", { class: "vus-hoiatus" }, "Kontrolli ajakava:", el("ul", {}, e.hoiatused.map((h) => el("li", { text: h })))) : null,
    el("div", { class: "vus-nupurida" },
      el("button", {
        class: "vus-btn ghost", type: "button", text: "Koosta ajakava uuesti",
        onclick: async () => {
          if (!confirm("Koostada ajakava uuesti? Käsitsi nihutused kaovad.")) return;
          uuenda(await toiming("h-uus-ajakava", { id: e.id }, status));
        },
      })),
    status,
    el("p", { class: "muted small", text: "Mängu nihutamiseks klõpsa sellel." }),
    paneel,
    kuvaAjakava(e.loos, e.ajakava, e.seaded, { valik }),
    loosiLegend());
}

// ---------- seaded / uus etapp ----------

function seadeVorm(e, kast = vaade) {
  const eelmine = olek.etapid[0];
  const alg = e || {
    nimi: "", kuupaev: "", koht: eelmine?.koht || "Kaalu 2 sisehall", tasu: eelmine?.tasu || "", info: eelmine?.info || "",
    tahtaeg: "", max: eelmine?.max || 9, seaded: eelmine?.seaded || { algus: "10:00", pikkus: 45, puhkus: 0, valjakud: ["Kaalu 2 · väljak 1", "Kaalu 2 · väljak 2"] },
  };
  const v = {
    nimi: el("input", { required: true, value: alg.nimi, maxlength: "80", placeholder: "nt VÜS 2027 1. etapp" }),
    kuupaev: el("input", { type: "date", required: true, value: alg.kuupaev }),
    koht: el("input", { value: alg.koht || "", maxlength: "80" }),
    tasu: el("input", { value: alg.tasu || "", maxlength: "60", placeholder: "nt 10 € kohapeal" }),
    tahtaeg: el("input", { type: "datetime-local", value: alg.tahtaeg || "" }),
    max: el("input", { type: "number", min: "2", max: "64", value: alg.max ?? "" }),
    algus: el("input", { type: "time", value: alg.seaded.algus, step: "900" }),
    pikkus: el("input", { type: "number", min: "20", max: "120", step: "5", value: String(alg.seaded.pikkus) }),
    puhkus: el("select", {}, [["0", "ei ole kohustuslik"], ["1", "vähemalt 1 mänguaeg"]].map(([x, t]) =>
      el("option", { value: x, text: t, selected: String(alg.seaded.puhkus) === x }))),
    valjakud: el("textarea", { rows: "3", maxlength: "400" }),
    info: el("textarea", { rows: "3", maxlength: "500" }),
  };
  v.valjakud.value = alg.seaded.valjakud.join("\n");
  v.info.value = alg.info || "";
  // Tähtaeg vaikimisi: kaks päeva enne etappi kell 20
  v.kuupaev.addEventListener("change", () => {
    if (v.tahtaeg.value || !v.kuupaev.value) return;
    const d = new Date(Date.parse(v.kuupaev.value) - 2 * 864e5).toISOString().slice(0, 10);
    v.tahtaeg.value = `${d}T20:00`;
  });
  const status = el("p", { class: "admin-status", role: "status" });
  const f = el("form", { class: "vus-vorm vus-card", style: "max-width:720px" },
    e ? null : el("h2", { style: "margin-top:0", text: "Uus etapp" }),
    el("label", { class: "admin-field" }, "Nimi", v.nimi),
    el("div", { class: "rida" },
      el("label", { class: "admin-field" }, "Kuupäev", v.kuupaev),
      el("label", { class: "admin-field" }, "Koht", v.koht)),
    el("div", { class: "rida" },
      el("label", { class: "admin-field" }, "Registreerimise tähtaeg", v.tahtaeg),
      el("label", { class: "admin-field" }, "Osalejate ülempiir (tühi = piirita)", v.max)),
    el("label", { class: "admin-field" }, "Osavõtutasu", v.tasu),
    el("label", { class: "admin-field" }, "Info mängijatele", v.info),
    el("div", { class: "rida" },
      el("label", { class: "admin-field" }, "Esimese mängu algus", v.algus),
      el("label", { class: "admin-field" }, "Mänguaeg minutites", v.pikkus)),
    el("div", { class: "rida" },
      el("label", { class: "admin-field" }, "Puhkus mängude vahel", v.puhkus),
      el("label", { class: "admin-field" }, "Väljakud (üks real)", v.valjakud)),
    el("div", { class: "vus-nupurida" },
      el("button", { class: "admin-submit", type: "submit", text: e ? "Salvesta" : "Loo etapp" }),
      e ? el("button", {
        class: "vus-btn ohtlik", type: "button", text: "Kustuta etapp",
        onclick: async () => {
          if (!confirm(`Kustutada „${e.nimi}“ koos kõigi registreeringutega? Seda ei saa tagasi võtta.`)) return;
          await toiming("h-kustuta-etapp", { id: e.id }, status);
          await nimekiri();
        },
      }) : el("button", { class: "vus-btn ghost", type: "button", text: "Loobu", onclick: () => nimekiri() })),
    e ? el("p", { class: "muted small", text: "Kui loos on tehtud, koostatakse ajakava uute seadetega uuesti." }) : null,
    status);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const andmed = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.value]));
    const vastus = await toiming("h-salvesta-etapp", { ...andmed, id: e?.id }, status);
    if (e) {
      uuenda(vastus);
      teade($(".vus-tegevus .admin-status"), "Salvestatud.", "ok");
    } else {
      olek.tab = "osalejad";
      await ava(vastus.etapp.id);
      teade($(".vus-tegevus .admin-status"), "Etapp on loodud mustandina. Kui kõik on õige, ava registreerimine.", "ok");
    }
  });
  asenda(kast, f);
}

(async () => {
  info = await demoRiba();
  laadimine(vaade);
  try {
    if (info.reziim === "live" && info.haldus === "parool" && !sessionStorage.getItem("vus_parool")) {
      sisselogimine();
      return;
    }
    const id = new URLSearchParams(location.search).get("e");
    if (id) {
      const { etapid } = await toiming("h-etapid");
      olek.etapid = etapid;
      await ava(id);
    } else {
      await nimekiri();
    }
  } catch (err) {
    if (err.kood !== 401) vigaKasti(vaade, err);
  }
})();
