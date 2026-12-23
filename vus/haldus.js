// Korraldaja töölaud: etapid, osalejad, loos ja ajakava.

import { kutsu, edetabel, BAAS } from "./pood.js";
import { FORMAADID, vaikeFormaat, kell, osalised, norm } from "./core.js";
import { juhuslik } from "./teenus.js";
import { lahimNimi } from "./nimed.js";
import { mangijadLeht } from "./mangijadLeht.js";
import { kirjaAken } from "./kirjad.js";
import {
  $, el, asenda, OLEK, REG_OLEK, margis, teade, demoRiba, kuvaLoos, kuvaKahvel, kuvaAjakava, loosiLegend, laadimine, vigaKasti,
  kuupaevTekst, saabMuuta as rolliga,
} from "./ui.js";

const vaade = $("#vaade");
const olek = { etapid: [], etapp: null, osalejad: [], tab: "osalejad", valitud: null };
let info;
// Vaataja näeb kõike, aga muutmise nupud on peidus (server keelab niikuinii).
let saabMuuta = true;
const kuiMuuta = (...x) => (saabMuuta ? x : []);

const toiming = async (nimi, andmed, status) => {
  try {
    return await kutsu(nimi, andmed);
  } catch (err) {
    if (err.kood === 401 && info?.reziim === "live") {
      location.reload();
      throw err;
    }
    if (status) teade(status, err.message, "error");
    else alert(err.message);
    throw err;
  }
};

// Loosi ja ajakava muudatused: server kontrollib reegleid.
// 422 = muudatus tekitaks vea (keelatud), 409 = hoiatus, mille korraldaja võib teadlikult kinnitada.
async function muuda(nimi, andmed, status) {
  try {
    return await kutsu(nimi, andmed);
  } catch (err) {
    if (err.kood === 401 && info?.reziim === "live") {
      location.reload();
      return null;
    }
    const h = err.andmed?.kinnitaHoiatused;
    if (err.kood === 409 && h) {
      if (confirm(`See muudatus tekitab hoiatuse:\n\n${h.map((x) => `• ${x}`).join("\n")}\n\nKas teed muudatuse ikkagi?`))
        return muuda(nimi, { ...andmed, kinnita: true }, status);
      return null;
    }
    if (status) {
      teade(status, err.message, "error");
      status.scrollIntoView({ behavior: "smooth", block: "center" });
    } else alert(err.message);
    return null;
  }
}

// ---------- etappide nimekiri ----------

async function nimekiri() {
  history.replaceState(null, "", location.pathname + location.search.replace(/[?&]e=[^&]*/, ""));
  const { etapid } = await toiming("h-etapid");
  olek.etapid = etapid;
  asenda(vaade, 
    el("div", { class: "vus-nupurida" },
      kuiMuuta(el("button", { class: "vus-btn", type: "button", text: "Uus etapp", onclick: () => seadeVorm(null) })),
      el("button", { class: "vus-btn ghost", type: "button", text: "Mängijate nimekiri", onclick: mangijad }),
      el("a", { class: "vus-btn ghost", href: `${BAAS}/vus/`, text: "Avalik leht" })),
    etapid.length
      ? el("div", { class: "vus-cards" }, etapid.map((e) =>
        el("button", { class: "vus-card vus-etapp-kaart", type: "button", style: "text-align:left;cursor:pointer;font:inherit", onclick: () => ava(e.id) },
          el("div", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : e.olek === "mustand" ? "hoiatus" : ""),
            e.muudetud && e.avalik ? margis("Avaldamata muudatused", "hoiatus") : null),
          el("h3", { text: e.nimi }),
          el("p", { text: `${kuupaevTekst(e.kuupaev)} · ${e.koht || ""}` }),
          el("p", { class: "muted", text: `Osalejaid ${e.loendus.osalejaid}${e.max ? ` / ${e.max}` : ""} · vastamata ${e.loendus.kutsutud + e.loendus.kinnitamata}` }),
          e.loendus.kontroll ? margis(`Kinnita: ${e.loendus.kontroll}`, "hoiatus") : null)))
      : el("p", { class: "muted", text: "Etappe veel pole. Alusta nupust „Uus etapp“." }),
  );
}

const mangijad = () => mangijadLeht(vaade, { toiming, saabMuuta, tagasi: nimekiri });

// ---------- etapi vaade ----------

async function ava(id, tab) {
  const params = new URLSearchParams(location.search);
  params.set("e", id);
  history.replaceState(null, "", `${location.pathname}?${params}`);
  const [{ etapp }, { osalejad, kutsed, kasitsi }] = await Promise.all([toiming("h-etapp", { id }), toiming("h-osalejad", { id })]);
  olek.etapp = etapp;
  olek.osalejad = osalejad;
  olek.kutsed = kutsed;
  olek.kasitsi = kasitsi;
  if (tab) olek.tab = tab;
  kuvaEtapp();
}

function uuenda(v) {
  if (!v) return;
  olek.valitud = null;
  if (v.etapp) olek.etapp = v.etapp;
  if (v.osalejad) olek.osalejad = v.osalejad;
  if (v.kutsed) olek.kutsed = v.kutsed;
  if ("kasitsi" in v) olek.kasitsi = v.kasitsi;
  kuvaEtapp();
}

// Kirjad, mille korraldaja saadab oma postkastist
const kirjaSaadetud = async (kiri) => uuenda(await kutsu("h-kiri-saadetud", { id: olek.etapp.id, regIds: kiri.regIds }));
const kirjutaKirjad = (regs) =>
  kirjaAken(regs.map((r) => ({ nimi: r.nimi, lae: async () => (await kutsu("h-kiri", { regId: r.id })).kiri })), kirjaSaadetud);

function kirjadKaart(e) {
  const ootel = olek.osalejad.filter((r) => r.ootel);
  if (!ootel.length) return null;
  const ajakava = ootel.filter((r) => ["ajakava", "muutus"].includes(r.ootel));
  return el("section", { class: "vus-card", style: "margin-bottom:14px" },
    el("h3", { text: `Kirju ootab saatmist: ${ootel.length}` }),
    el("p", { class: "muted small", text: `${ootel.map((r) => r.nimi).join(", ")}. Kirjad on valmis, saadad need oma postkastist.` }),
    el("div", { class: "vus-nupurida" },
      el("button", { class: "vus-btn", type: "button", text: `Saada kirjad (${ootel.length})`, onclick: () => kirjutaKirjad(ootel) }),
      ajakava.length > 1 ? el("button", {
        class: "vus-btn ghost", type: "button", text: `Ajakava ühe kirjaga kõigile (${ajakava.length})`,
        onclick: () => kirjaAken([{ nimi: "Ajakava", lae: async () => (await kutsu("h-uhine-kiri", { id: e.id })).kiri }], kirjaSaadetud),
      }) : null));
}

function kuvaEtapp() {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  const nupp = (tekst, nimi, andmed, liik = "", kinnitus) =>
    el("button", {
      class: `vus-btn ${liik}`, type: "button", text: tekst,
      onclick: async () => {
        if (kinnitus && !confirm(kinnitus)) return;
        const v = await muuda(nimi, { id: e.id, ...andmed }, status);
        if (!v) return;
        uuenda(v);
        if (v.teade) teade($(".vus-tegevus .admin-status"), v.teade, "ok");
      },
    });
  const tegevused = [];
  if (!saabMuuta) {
    // vaataja: tegevusnupud puuduvad
  } else if (e.olek === "mustand") tegevused.push(nupp("Ava registreerimine", "h-olek", { olek: "avatud" }));
  else if (e.olek === "avatud") tegevused.push(nupp("Sulge registreerimine", "h-olek", { olek: "suletud" }, "ghost", "Sulgeda registreerimine praegu?"));
  else if (e.olek === "suletud" && !e.loos) tegevused.push(nupp("Ava registreerimine uuesti", "h-olek", { olek: "avatud" }, "ghost"));
  if (saabMuuta && e.loos && (e.muudetud || !e.avalik)) {
    const avalda = nupp(e.avalik ? "Avalda muudatused" : "Avalda loos ja ajakava", "h-avalda", {}, "",
      `Avaldada loos ja ajakava? Kõik osalejad saavad kirja (${e.loendus.osalejaid}).`);
    if (e.reeglid?.vead?.length) {
      avalda.disabled = true;
      avalda.title = "Enne avaldamist paranda reeglite vead (vt Loos või Ajakava).";
    }
    tegevused.push(avalda);
  }
  if (saabMuuta && e.tagasi) tegevused.push(nupp(`↶ Võta tagasi: ${e.tagasi}`, "h-tagasi", {}, "ghost"));

  const tabid = [["osalejad", `Osalejad (${e.loendus.osalejaid})`], ["loos", "Loos"], ["ajakava", "Ajakava"], ["seaded", "Seaded"], ["logi", "Logi"]];
  const sisu = el("div");
  asenda(vaade, 
    el("p", {}, el("a", { href: "#", text: "← Kõik etapid", onclick: (ev) => { ev.preventDefault(); nimekiri(); } })),
    el("h2", { style: "margin-top:4px", text: e.nimi }),
    el("p", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : ""),
      " ", e.muudetud && e.avalik ? margis("Avaldamata muudatused", "hoiatus") : null,
      e.lopetatud ? margis("Lõpetatud", "ok") : null,
      el("span", { class: "muted", text: ` ${kuupaevTekst(e.kuupaev)} · ${e.koht || ""}` })),
    el("div", { class: "vus-tegevus" },
      el("div", { class: "vus-nupurida" }, tegevused,
        e.loos ? el("a", { class: "vus-btn", href: `${BAAS}/vus/tulemused/?e=${encodeURIComponent(e.id)}`, text: "Tulemused →" }) : null,
        el("a", { class: "vus-btn ghost", href: `${BAAS}/vus/?e=${encodeURIComponent(e.id)}`, target: "_blank", text: "Avalik leht ↗" })),
      status),
    el("div", { class: "vus-tabs" },
      el("div", { class: "tabs", role: "group", "aria-label": "Etapi vaade" }, tabid.map(([id, t]) =>
        el("button", {
          class: `tab${olek.tab === id ? " active" : ""}`, type: "button", "aria-pressed": String(olek.tab === id), text: t,
          onclick: () => { olek.tab = id; olek.valitud = null; kuvaEtapp(); },
        })))),
    sisu,
  );
  ({ osalejad: osalejadVaade, loos: loosVaade, ajakava: ajakavaVaade, seaded: () => seadeVorm(e, sisu), logi: logiVaade })[olek.tab](sisu);
}

// ---------- osalejad ----------

// Kutsed mängijate nimekirja järgi: esimene kutse ja meeldetuletus vastamata jätnutele.
function kutseteKaart(e, k, status) {
  const saada = (tekst, kellele, arv, liik, kusimus) => el("button", {
    class: `vus-btn ${liik}`, type: "button", text: `${tekst} (${arv})`, disabled: !arv || e.olek !== "avatud",
    onclick: async (ev) => {
      if (!confirm(kusimus)) return;
      ev.target.disabled = true;
      teade(status, olek.kasitsi ? "Koostan kirju…" : "Saadan kirju…");
      const v = await toiming("h-kutsu", { id: e.id, kellele }, status).catch(() => null);
      if (!v) { ev.target.disabled = false; return; }
      uuenda(v);
      teade($(".vus-tegevus .admin-status"), v.teade, v.ebaonnestus ? "error" : "ok");
      if (v.kasitsi) kirjutaKirjad(olek.osalejad.filter((r) => r.ootel === (kellele === "uued" ? "kutse" : "meelde")));
    },
  });
  return el("section", { class: "vus-card", style: "margin-bottom:14px" },
    el("h3", { text: "Kutsed" }),
    el("p", { class: "muted small", text: `Mängijate nimekirjas on e-postiga ${k.nimekirjas}. Kutsumata ${k.uusi}, kutsutud ja vastamata ${k.vastamata}.` +
      (e.olek === "avatud" ? "" : " Kutsuda saab siis, kui registreerimine on avatud.") }),
    el("div", { class: "vus-nupurida" },
      saada("Saada kutsed", "uued", k.uusi, "", olek.kasitsi ? `Koostan kutse ${k.uusi} mängijale. Saadad need järgmises aknas oma postkastist. Jätkan?` : `Saadan kutse ${k.uusi} mängijale. Jätkan?`),
      saada("Tuleta meelde", "vastamata", k.vastamata, "ghost", olek.kasitsi ? `Koostan meeldetuletuse ${k.vastamata} mängijale, kes pole vastanud. Jätkan?` : `Saadan meeldetuletuse ${k.vastamata} mängijale, kes pole vastanud. Jätkan?`),
      el("button", { class: "vus-btn ghost", type: "button", text: "Mängijate nimekiri", onclick: mangijad })));
}

function muutmisaken(r, e, muuda, nimed) {
  const dlg = el("dialog", { class: "vus-dialog", "aria-label": `Muuda: ${r.nimi}` });
  const nimi = el("input", { value: r.nimi, list: "h-nimed", required: true, maxlength: "60" });
  const email = el("input", { type: "email", value: r.email || "", maxlength: "120" });
  const telefon = el("input", { type: "tel", value: r.telefon || "", maxlength: "30" });
  const l = lahimNimi(r.nimi, nimed);
  const status = el("p", { class: "admin-status", role: "status" });
  const f = el("form", { class: "vus-vorm" },
    el("label", { class: "admin-field" }, "Nimi", nimi),
    l ? el("button", { class: "vus-btn ghost small", type: "button", text: `Edetabelis: ${l}`, onclick: () => { nimi.value = l; } }) : null,
    el("label", { class: "admin-field" }, "E-post", email),
    el("label", { class: "admin-field" }, "Telefon", telefon),
    el("p", { class: "muted small", text: "Uue e-posti korral lakkavad vanad lingid töötamast." + (e.loos ? " Loosis ja tulemustes vahetub nimi kohe, asetus ei muutu." : "") }),
    el("div", { class: "vus-nupurida" },
      el("button", { class: "vus-btn", type: "submit", text: "Salvesta" }),
      el("button", { class: "vus-btn ghost", type: "button", text: "Loobu", onclick: () => dlg.close() })),
    status);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await muuda(r, { nimi: nimi.value, email: email.value, telefon: telefon.value }, status);
      dlg.close();
    } catch (err) { /* viga on aknas kirjas */ }
  });
  dlg.append(el("div", { class: "vus-dialog-head" }, el("h2", { text: "Muuda osalejat" })), f);
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

async function osalejadVaade(sisu) {
  const e = olek.etapp;
  const { nimed } = await edetabel();
  const edetabelis = new Set(nimed.map(norm));
  const status = el("p", { class: "admin-status", role: "status" });
  const muuda = async (r, andmed, kuhu = status) => uuenda(await toiming("h-muuda-osaleja", { regId: r.id, ...andmed }, kuhu));
  const kopeeri = async (r) => {
    const { link } = await toiming("h-link", { regId: r.id }, status);
    try { await navigator.clipboard.writeText(link); teade(status, `${r.nimi}: isiklik link on lõikelaual. Saada see SMS-i või Messengeriga.`, "ok"); }
    catch (err) { prompt(`${r.nimi}, isiklik link:`, link); }
  };
  const saadaUuesti = async (r) => {
    const v = await toiming("h-saada-uuesti", { regId: r.id }, status);
    uuenda(v);
    teade($(".vus-tegevus .admin-status"), v.teade, "ok");
  };
  const kinnita = (r) => {
    if (r.olek === "kontroll" && r.email && !confirm(`${r.nimi}: selle nimega mängija on nimekirjas teise e-postiga või juba osaleja.\n\nKas see on sama inimene? Kiri läheb aadressile ${r.email}.`)) return;
    const nimekirja = r.olek === "kontroll" && confirm(`Kas kasutan aadressi ${r.email} ka edaspidi kutsete jaoks?\n\nOK = uuenda mängijate nimekirja, Loobu = ainult see etapp.`);
    muuda(r, { olek: "osaleja", nimekirja });
  };
  const nupp = (tekst, tegu, liik = "ghost") => el("button", { class: `vus-btn ${liik} small`, type: "button", text: tekst, onclick: tegu });

  const jarjekord = { kontroll: 0, osaleja: 1, kinnitamata: 2, kutsutud: 3, loobunud: 4 };
  let nr = 0;
  const read = olek.osalejad.slice().sort((a, b) => jarjekord[a.olek] - jarjekord[b.olek]).map((r) => {
    const valik = el("select", { "aria-label": `${r.nimi} olek`, onchange: (ev) => muuda(r, { olek: ev.target.value }) },
      ["osaleja", "loobunud"].map((o) => el("option", { value: o, text: REG_OLEK[o], selected: o === r.olek })));
    const lahtine = ["kinnitamata", "kontroll", "kutsutud"].includes(r.olek);
    const l = r.olek !== "loobunud" && lahimNimi(r.nimi, nimed);
    return el("tr", { class: r.olek === "loobunud" ? "loobunud" : "" },
      el("td", { class: "num", text: r.olek === "osaleja" ? String(++nr) : "" }),
      el("td", {}, el("b", { text: r.nimi }), r.lisasKorraldaja ? el("span", { class: "muted small", text: " (lisas korraldaja)" }) : null,
        l ? el("div", { class: "small" }, margis(`Edetabelis: ${l}?`, "hoiatus"))
          : !edetabelis.has(norm(r.nimi)) && r.olek !== "loobunud" ? el("div", { class: "muted small", text: "pole edetabelis, loosis viimaste seas" }) : null),
      el("td", {}, lahtine ? margis(REG_OLEK[r.olek], r.olek === "kutsutud" ? "" : "hoiatus") : saabMuuta ? valik : REG_OLEK[r.olek] || r.olek,
        lahtine && saabMuuta ? el("div", { style: "margin-top:6px" }, nupp(r.olek === "kutsutud" ? "Märgi: tuleb" : "Kinnita", () => kinnita(r))) : null),
      el("td", {}, r.olek === "osaleja" ? el("input", {
        type: "checkbox", checked: !!r.makstud, "aria-label": `${r.nimi} makstud`, disabled: !saabMuuta,
        onchange: (ev) => muuda(r, { makstud: ev.target.checked }),
      }) : null),
      el("td", {}, r.email ? el("a", { href: `mailto:${r.email}`, text: r.email }) : el("span", { class: "muted", text: "—" }),
        r.ootel ? el("div", { class: "small vus-kirjaviga", text: "Kiri ootab saatmist" })
          : !olek.kasitsi && r.kiri && !r.kiri.ok ? el("div", { class: "small vus-kirjaviga", text: `Kiri ei läinud: ${r.kiri.viga || "saatmata"}` }) : null),
      el("td", {}, r.telefon ? el("a", { href: `tel:${r.telefon.replace(/[^+\d]/g, "")}`, text: r.telefon }) : null),
      el("td", { text: [r.varaseim ? `alates ${r.varaseim}` : "", r.markus].filter(Boolean).join(" · ") }),
      el("td", {}, saabMuuta ? el("details", { class: "vus-rea-menuu" }, el("summary", { "aria-label": `${r.nimi} tegevused`, text: "Tegevused" }),
        el("div", {},
          nupp("Muuda andmeid", () => muutmisaken(r, e, muuda, nimed)),
          nupp("Kopeeri link", () => kopeeri(r)),
          !r.email || (olek.kasitsi && r.olek === "loobunud") ? null
            : olek.kasitsi ? nupp("Kirjuta kiri", () => kirjutaKirjad([r])) : nupp("Saada kiri uuesti", () => saadaUuesti(r)),
          nupp("Eemalda", async () => {
            if (!confirm(`Eemaldada ${r.nimi} nimekirjast jäädavalt?`)) return;
            uuenda({ ...(await toiming("h-eemalda", { regId: r.id }, status)) });
          }, "ohtlik"))) : null));
  });

  const uusNimi = el("input", { list: "h-nimed", required: true, placeholder: "Ees- ja perekonnanimi" });
  const uusEmail = el("input", { type: "email", placeholder: "valikuline" });
  const uusTel = el("input", { type: "tel", placeholder: "valikuline" });
  const lisa = el("form", { class: "vus-vali vus-card", style: "margin-top:14px" },
    el("datalist", { id: "h-nimed" }, nimed.map((n) => el("option", { value: n }))),
    el("label", { class: "admin-field" }, "Lisa osaleja (telefoni teel registreerunu)", uusNimi),
    el("label", { class: "admin-field" }, "E-post", uusEmail),
    el("label", { class: "admin-field" }, "Telefon", uusTel),
    el("button", { class: "vus-btn", type: "submit", text: "Lisa" }),
    el("p", { class: "muted small", style: "flex-basis:100%;margin:0", text: "Kui mängija on nimekirjas, tulevad e-post ja telefon sealt ise" + (olek.kasitsi ? ". Kiri jääb sinu saata." : " ja ta saab kirja.") }));
  lisa.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    await toiming("h-lisa-osaleja", { id: e.id, nimi: uusNimi.value, email: uusEmail.value, telefon: uusTel.value }, status);
    await ava(e.id);
  });

  const aadressid = olek.osalejad.filter((r) => r.olek === "osaleja" && r.email).map((r) => r.email);
  const kirjavigu = olek.kasitsi ? 0 : olek.osalejad.filter((r) => r.kiri && !r.kiri.ok && r.olek !== "loobunud").length;
  asenda(sisu,
    saabMuuta && olek.kasitsi ? kirjadKaart(e) : null,
    saabMuuta && !e.loos && olek.kutsed ? kutseteKaart(e, olek.kutsed, status) : null,
    kirjavigu ? el("p", { class: "vus-hoiatus", text: `Kiri ei läinud teele: ${kirjavigu}. Ava rea „Tegevused“: saada uuesti või kopeeri link ja saada see SMS-iga.` }) : null,
    saabMuuta && e.loos && !e.avalik ? el("p", { class: "vus-hoiatus", text: "Loos on tehtud. Pärast osalejate muutmist loosi uuesti." }) : null,
    status,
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
    kuiMuuta(lisa));
}

// ---------- reeglid, valik ja lohistamine ----------

// Vead (punane) keelavad avaldamise, hoiatused (kollane) on teadlikud valikud.
function reegliPaneel(e) {
  const { vead, hoiatused } = e.reeglid || { vead: [], hoiatused: [] };
  if (!vead.length && !hoiatused.length)
    return el("p", { class: "vus-reeglid-ok", text: "✓ Reeglid on täidetud." });
  return el("div", {},
    vead.length ? el("div", { class: "vus-viga" }, el("b", { text: "Vead (enne avaldamist paranda):" }),
      el("ul", {}, vead.map((x) => el("li", { text: x.tekst })))) : null,
    hoiatused.length ? el("div", { class: "vus-hoiatus" }, el("b", { text: "Hoiatused:" }),
      el("ul", {}, hoiatused.map((x) => el("li", { text: x.tekst })))) : null);
}

const margitud = (e) => {
  const v = new Set(), h = new Set();
  for (const x of e.reeglid?.vead || []) x.mangud.forEach((id) => v.add(id));
  for (const x of e.reeglid?.hoiatused || []) x.mangud.forEach((id) => h.add(id));
  return { v, h };
};

// Lohistamine arvutis (HTML5 drag & drop); telefonis toimib sama asi kahe puudutusega.
function lohistatav(elem, andmed) {
  elem.draggable = true;
  elem.addEventListener("dragstart", (ev) => {
    ev.dataTransfer.setData("text/plain", JSON.stringify(andmed));
    ev.dataTransfer.effectAllowed = "move";
    elem.classList.add("lohisemas");
  });
  elem.addEventListener("dragend", () => elem.classList.remove("lohisemas"));
}
function sihtmark(elem, kukkus) {
  elem.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    elem.classList.add("vus-sihil");
  });
  elem.addEventListener("dragleave", () => elem.classList.remove("vus-sihil"));
  elem.addEventListener("drop", (ev) => {
    ev.preventDefault();
    elem.classList.remove("vus-sihil");
    try {
      kukkus(JSON.parse(ev.dataTransfer.getData("text/plain")));
    } catch (err) {
      // võõras lohistus
    }
  });
}

function valikuRiba(tekst, nupud) {
  return el("div", { class: "vus-valikuriba", role: "status" },
    el("span", {}, el("b", { text: "Valitud: " }), tekst),
    el("div", { class: "vus-nupurida", style: "margin:0" }, nupud,
      el("button", { class: "vus-btn ghost small", type: "button", text: "Tühista valik", onclick: () => { olek.valitud = null; kuvaEtapp(); } })));
}

// ---------- loos ----------

async function loosVaade(sisu) {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  const n = e.loendus.osalejaid;
  const blokk = [];
  if (saabMuuta && (e.olek === "avatud" || e.olek === "mustand"))
    blokk.push(el("p", { class: "vus-hoiatus", text: "Registreerimine on veel avatud. Sulge registreerimine enne loosimist." }));
  if (!saabMuuta && !e.loos) blokk.push(el("p", { class: "muted", text: "Loos on veel tegemata." }));
  // Tulemuste järel on loos lukus (server keelab niikuinii).
  const tulemusi = Object.keys(e.tulemused || {}).length;
  const muudaLoosi = saabMuuta && !tulemusi;
  if (saabMuuta && tulemusi)
    blokk.push(el("p", { class: "vus-hoiatus" }, `Tulemusi on sisestatud (${tulemusi}), loos on lukus. Seisu näed `,
      el("a", { href: `${BAAS}/vus/tulemused/?e=${encodeURIComponent(e.id)}`, text: "tulemuste lehel" }), "."));

  const formaat = el("select", {}, e.sobivad.map((id) =>
    el("option", { value: id, text: `${FORMAADID[id].nimi}${id === vaikeFormaat(n) ? " (soovitus)" : ""}`, selected: id === (e.loos?.formaat || vaikeFormaat(n)) })));
  const kirjeldus = el("p", { class: "muted small" });
  const naitaKirjeldus = () => { kirjeldus.textContent = FORMAADID[formaat.value]?.kirjeldus || ""; };
  formaat.addEventListener("change", naitaKirjeldus);
  naitaKirjeldus();
  const seeme = el("input", { value: juhuslik(4), maxlength: "40" });
  const lukke = e.loos?.lukus?.length || 0;
  const kohamangud = el("input", { type: "checkbox", checked: e.loos?.formaat === "ko" ? !!e.loos.kohamangud : true });
  const kohamangudRida = el("label", { class: "vus-noustun" }, kohamangud,
    el("span", { text: "Veerandfinaalide kaotajad mängivad kohtadele 5.–8. (kuni 4 mängu juurde)" }));
  const naitaKohamangud = () => { kohamangudRida.hidden = formaat.value !== "ko"; };
  formaat.addEventListener("change", naitaKohamangud);
  naitaKohamangud();
  const hoia = el("input", { type: "checkbox", checked: lukke > 0 });
  const loosiNupp = el("button", {
    class: "vus-btn", type: "button", text: e.loos ? "Loosi uuesti" : "Loosi",
    disabled: !e.sobivad.length || ["avatud", "mustand"].includes(e.olek),
    onclick: async () => {
      if (e.loos && !confirm(hoia.checked && lukke ? "Uus loos: lukustatud mängijad jäävad paika, ülejäänud loositakse uuesti. Jätkata?" : "Uus loos asendab praeguse loosi ja ajakava. Jätkata?")) return;
      const et = await edetabel();
      uuenda(await muuda("h-loosi", {
        id: e.id, formaat: formaat.value, seeme: seeme.value, edetabel: et.nimed, kohad: et.kohad, hoiaLukud: hoia.checked,
        kohamangud: kohamangud.checked,
      }, status));
    },
  });
  if (muudaLoosi) blokk.push(el("section", { class: "vus-card vus-vorm" },
    el("p", { style: "margin:0", text: `Osalejaid ${n}. Asetus tuleb VÜS edetabelist loosimise hetkel; edetabelist puuduvad loositakse viimasteks.` }),
    e.sobivad.length
      ? el("div", { class: "vus-vali" },
        el("label", { class: "admin-field" }, "Formaat", formaat),
        el("label", { class: "admin-field" }, "Loosi seeme (avalik, loosi saab sellega korrata)", seeme),
        loosiNupp)
      : el("p", { class: "vus-hoiatus", text: "Loosimiseks on vaja vähemalt 3 osalejat." }),
    kohamangudRida,
    lukke ? el("label", { class: "vus-noustun" }, hoia, el("span", { text: `Jäta lukustatud mängijad (${lukke}) uues loosis paika` })) : null,
    kirjeldus));

  if (e.loos) {
    blokk.push(el("h2", { text: "Loosi tulemus" }), reegliPaneel(e));
    if (muudaLoosi) {
      blokk.push(el("p", { class: "muted small", text: e.loos.formaat === "ko"
        ? "Tõsta mängijat: lohista ta teisele kohale või puuduta mängijat ja siis sihtkohta. Kohal olev mängija vahetab koha. 🔒 = jääb uues loosis paika."
        : "Tõsta mängijat: lohista ta teise mängija peale (vahetavad) või grupi pealkirjale (tõstab gruppi). Telefonis puuduta mängijat ja siis sihtkohta. 🔒 = jääb uues loosis paika." }));
      blokk.push(loosiRedaktor(e, status));
      const k = kuvaKahvel(e.loos, { ajakava: e.ajakava, seaded: e.seaded });
      if (k) blokk.push(k);
    } else {
      blokk.push(kuvaLoos(e.loos, { ajakava: e.ajakava, seaded: e.seaded }));
    }
    if (saabMuuta && !e.avalik)
      blokk.push(el("div", { class: "vus-nupurida" }, el("button", {
        class: "vus-btn ohtlik small", type: "button", text: "Tühista loos",
        onclick: async () => {
          if (!confirm("Tühistada loos ja ajakava?")) return;
          uuenda(await muuda("h-tuhista-loos", { id: e.id }, status));
        },
      })));
    blokk.push(loosiLegend());
  }
  asenda(sisu, ...blokk, status);
}

function loosiRedaktor(e, status) {
  const loos = e.loos;
  const seemned = Object.fromEntries((loos.asetus || []).map((a) => [a.nimi, a.asetus]));
  const lukus = new Set(loos.lukus || []);
  const valitud = olek.valitud?.tyyp === "mangija" ? olek.valitud.nimi : null;
  const pohjus = el("input", { placeholder: "nt sama klubi", maxlength: "120" });

  const vaheta = async (a, b) => uuenda(await muuda("h-vaheta", { id: e.id, nimi1: a, nimi2: b, pohjus: pohjus.value }, status));
  const tosta = async (nimi, siht) => uuenda(await muuda("h-liiguta", { id: e.id, nimi, ...siht, pohjus: pohjus.value }, status));
  const lukk = async (nimi, kas) => uuenda(await muuda("h-lukk", { id: e.id, nimi, lukus: kas }, status));

  const chip = (nimi, sihtKoht) => {
    const b = el("button", {
      class: `vus-chip${nimi === valitud ? " valitud" : ""}`, type: "button",
      "aria-pressed": String(nimi === valitud),
      onclick: () => {
        if (!valitud) { olek.valitud = { tyyp: "mangija", nimi }; kuvaEtapp(); return; }
        if (valitud === nimi) { olek.valitud = null; kuvaEtapp(); return; }
        if (sihtKoht !== undefined) tosta(valitud, { koht: sihtKoht });
        else vaheta(valitud, nimi);
      },
    },
      lukus.has(nimi) ? el("span", { class: "vus-lukk", title: "Lukustatud", text: "🔒" }) : null,
      el("span", { text: nimi }),
      seemned[nimi] ? el("span", { class: "br-seed", text: ` ${seemned[nimi]}` }) : null);
    lohistatav(b, { nimi });
    sihtmark(b, (d) => {
      if (!d.nimi || d.nimi === nimi) return;
      if (sihtKoht !== undefined) tosta(d.nimi, { koht: sihtKoht });
      else vaheta(d.nimi, nimi);
    });
    return b;
  };

  let sisu;
  if (loos.formaat === "ko") {
    const paarid = [];
    for (let i = 0; i < loos.tabel.length; i += 2) {
      const koht = (j) => {
        const nimi = loos.tabel[j];
        if (nimi) return chip(nimi, j);
        const tyhi = el("button", {
          class: "vus-chip tyhi", type: "button", text: "vaba pääs",
          onclick: () => { if (valitud) tosta(valitud, { koht: j }); },
        });
        sihtmark(tyhi, (d) => d.nimi && tosta(d.nimi, { koht: j }));
        return tyhi;
      };
      paarid.push(el("div", { class: "vus-paarikaart" },
        el("span", { class: "vus-paari-nr", text: String(i / 2 + 1) }), koht(i), el("span", { class: "muted", text: "–" }), koht(i + 1)));
    }
    sisu = el("div", { class: "vus-paarid" }, paarid);
  } else {
    sisu = el("div", { class: "vus-grupid" }, loos.grupid.map((g) => {
      const pealkiri = el("button", {
        class: "vus-grupi-pealkiri", type: "button", text: loos.grupid.length === 1 ? "Osalejad" : `Grupp ${g.id}`,
        onclick: () => { if (valitud && !g.mangijad.includes(valitud)) tosta(valitud, { grupp: g.id }); },
      });
      const kaart = el("section", { class: `vus-card${valitud && !g.mangijad.includes(valitud) ? " vus-siht" : ""}` },
        pealkiri,
        el("div", { class: "vus-chipid" }, g.mangijad.map((nimi) => chip(nimi))));
      sihtmark(pealkiri, (d) => d.nimi && !g.mangijad.includes(d.nimi) && tosta(d.nimi, { grupp: g.id }));
      return kaart;
    }));
  }
  return el("div", {},
    valitud ? valikuRiba(valitud, [
      el("button", { class: "vus-btn ghost small", type: "button", text: lukus.has(valitud) ? "Vabasta lukk" : "🔒 Lukusta", onclick: () => lukk(valitud, !lukus.has(valitud)) }),
    ]) : null,
    sisu,
    el("div", { class: "vus-vali", style: "margin-top:10px" },
      el("label", { class: "admin-field vus-pohjus" }, "Muudatuse põhjus (valikuline, näha avalikult)", pohjus),
      lukus.size ? el("button", {
        class: "vus-btn ghost small", type: "button", text: `Vabasta kõik lukud (${lukus.size + (e.ajakava || []).filter((a) => a.lukk).length})`,
        onclick: async () => uuenda(await muuda("h-lukk", { id: e.id, koik: true }, status)),
      }) : null));
}

// ---------- ajakava ----------

function ajakavaVaade(sisu) {
  const e = olek.etapp;
  const status = el("p", { class: "admin-status", role: "status" });
  if (!e.loos) {
    asenda(sisu, el("p", { class: "muted", text: "Ajakava tekib pärast loosimist." }));
    return;
  }
  const info = el("p", { class: "muted", text: `Algus ${e.seaded.algus}, mänguaeg ${e.seaded.pikkus} min, puhkus ${e.seaded.puhkus} mänguaega, väljakud: ${e.seaded.valjakud.join(", ")}.${saabMuuta ? " Muuda neid vahekaardil „Seaded“." : ""}` });
  if (!saabMuuta) {
    asenda(sisu, info, reegliPaneel(e), kuvaAjakava(e.loos, e.ajakava, e.seaded), loosiLegend());
    return;
  }
  const lukke = e.ajakava.filter((a) => a.lukk).length;
  asenda(sisu,
    info,
    reegliPaneel(e),
    el("div", { class: "vus-nupurida" },
      el("button", {
        class: "vus-btn ghost", type: "button", text: lukke ? `Arvuta ülejäänu uuesti (🔒 ${lukke} jäävad)` : "Koosta ajakava uuesti",
        onclick: async () => uuenda(await muuda("h-uus-ajakava", { id: e.id }, status)),
      }),
      lukke ? el("button", {
        class: "vus-btn ghost", type: "button", text: "Algusest, lukud maha",
        onclick: async () => {
          if (!confirm("Koostada ajakava algusest? Kõik käsitsi paigutused kaovad.")) return;
          uuenda(await muuda("h-uus-ajakava", { id: e.id, lukudLahti: true }, status));
        },
      }) : null),
    status,
    el("p", { class: "muted small", text: "Lohista mäng teise lahtrisse või puuduta mängu ja siis sihtlahtrit. Hõivatud lahtris vahetavad mängud kohad. Käsitsi liigutatud mäng lukustub (🔒) ja jääb uuesti arvutamisel paika." }),
    ajakavaRedaktor(e, status),
    loosiLegend());
}

function ajakavaRedaktor(e, status) {
  const mang = Object.fromEntries(e.loos.mangud.map((m) => [m.id, m]));
  const C = e.seaded.valjakud.length;
  const viimane = Math.max(0, ...e.ajakava.map((a) => a.slot));
  const rakk = Object.fromEntries(e.ajakava.map((a) => [`${a.slot}|${a.valjak}`, a]));
  const valitud = olek.valitud?.tyyp === "mang" ? olek.valitud.id : null;
  const { v, h } = margitud(e);
  const nihuta = async (mangId, slot, valjak) =>
    uuenda(await muuda("h-nihuta", { id: e.id, mangId, slot, valjak }, status));
  const lukk = async (mangId, kas) => uuenda(await muuda("h-lukk", { id: e.id, mangId, lukus: kas }, status));

  const read = [];
  for (let s = 0; s <= viimane + 2; s++) {
    const lahtrid = [];
    for (let k = 0; k < C; k++) {
      const a = rakk[`${s}|${k}`];
      const siht = () => { if (valitud && (!a || a.id !== valitud)) nihuta(valitud, s, k); };
      let sisu;
      if (a && mang[a.id]) {
        const m = mang[a.id];
        const [p1, p2] = osalised(m);
        sisu = el("button", {
          class: `vus-kavamang${m.faas !== "grupp" ? " vus-valja" : ""}${a.id === valitud ? " valitud" : ""}${v.has(a.id) ? " on-viga" : h.has(a.id) ? " on-hoiatus" : ""}`,
          type: "button", "aria-pressed": String(a.id === valitud),
          onclick: () => {
            if (!valitud) { olek.valitud = { tyyp: "mang", id: a.id }; kuvaEtapp(); return; }
            if (valitud === a.id) { olek.valitud = null; kuvaEtapp(); return; }
            siht();
          },
        },
          el("span", { class: "vus-mang-nimi" }, a.lukk ? el("span", { class: "vus-lukk", text: "🔒 " }) : null, m.nimi),
          el("span", { class: "vus-paar" }, el(m.p1 ? "b" : "i", { text: p1 }), " – ", el(m.p2 ? "b" : "i", { text: p2 })));
        lohistatav(sisu, { mangId: a.id });
      } else {
        sisu = el("button", { class: `vus-kavatyhi${valitud ? " vus-siht" : ""}`, type: "button", "aria-label": `Tühi: ${kell(e.seaded, s)}, ${e.seaded.valjakud[k]}`, onclick: siht }, valitud ? "Tõsta siia" : "");
      }
      const td = el("td", {}, sisu);
      sihtmark(td, (d) => d.mangId && (!a || a.id !== d.mangId) && nihuta(d.mangId, s, k));
      lahtrid.push(td);
    }
    read.push(el("tr", {}, el("th", { class: "vus-kava-kell", scope: "row", text: kell(e.seaded, s) }), lahtrid));
  }
  const valitudMang = valitud && mang[valitud];
  const valitudKirje = valitud && e.ajakava.find((a) => a.id === valitud);
  return el("div", {},
    valitudMang ? valikuRiba(`${valitudMang.nimi} (${osalised(valitudMang).join(" – ")})`, [
      el("button", {
        class: "vus-btn ghost small", type: "button", text: valitudKirje?.lukk ? "Vabasta lukk" : "🔒 Lukusta",
        onclick: () => lukk(valitud, !valitudKirje?.lukk),
      }),
    ]) : null,
    el("div", { class: "table-wrap vus-kava-wrap" }, el("table", { class: "vus-kava" },
      el("thead", {}, el("tr", {}, el("th", { text: "Kell" }), e.seaded.valjakud.map((x) => el("th", { text: x })))),
      el("tbody", {}, read))));
}

// ---------- logi ----------

function logiVaade(sisu) {
  const e = olek.etapp;
  const read = e.logi || [];
  asenda(sisu,
    el("p", { class: "muted small", text: "Kõik muudatused uuemad eespool: kes, mida ja millal. Viimase loosi või ajakava muudatuse saab tagasi võtta nupuga „Võta tagasi“." }),
    read.length
      ? el("div", { class: "table-wrap" }, el("table", { class: "vus-tabel" },
        el("thead", {}, el("tr", {}, ["Aeg", "Kes", "Mida"].map((x) => el("th", { text: x })))),
        el("tbody", {}, read.map((l) => el("tr", {},
          el("td", { text: new Date(l.aeg).toLocaleString("et-EE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) }),
          el("td", { text: l.kes }),
          el("td", { text: l.tekst }))))))
      : el("p", { class: "muted", text: "Muudatusi veel pole." }));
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
  if (!saabMuuta) {
    Object.values(v).forEach((x) => { x.disabled = true; });
    f.querySelectorAll(".vus-nupurida, .admin-submit").forEach((x) => x.remove());
  }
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
    saabMuuta = rolliga(info);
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
