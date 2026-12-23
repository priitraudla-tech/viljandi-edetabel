// Mängija isiklik leht (link e-postist): olek, loos, mänguajad, loobumine.

import { kutsu, BAAS } from "./pood.js";
import { ics, minutid } from "./core.js";
import {
  $, el, asenda, REG_OLEK, margis, teade, demoRiba, kuvaLoos, kuvaAjakava, loosiLegend, etapiInfo, laadimine, vigaKasti, kuvaTulemused,
} from "./ui.js";

const vaade = $("#vaade");
const paring = new URLSearchParams(location.search);
const t = paring.get("t");

// Kutse: kaks nuppu. Vastust saab kuni tähtajani muuta.
function vastus(v, status) {
  const { reg: r, etapp: e } = v;
  const varaseim = el("input", { type: "time", step: "900", value: r.varaseim || "" });
  const markus = el("input", { maxlength: "300", value: r.markus || "" });
  const vasta = (tulen) => async (ev) => {
    ev.target.disabled = true;
    try {
      await kutsu("vasta", { t, tulen, varaseim: varaseim.value, markus: markus.value });
      await kuva();
      window.scrollTo({ top: 0 });
    } catch (err) {
      ev.target.disabled = false;
      teade(status, err.message, "error");
    }
  };
  return el("div", { class: "vus-vorm" },
    r.olek === "kutsutud" ? el("p", {}, el("b", { text: "Kas tuled mängima?" })) : null,
    v.saabTulla ? el("details", {}, el("summary", { text: "Lisa kellaaeg või märkus (valikuline)" }),
      el("label", { class: "admin-field" }, "Saan alustada kõige varem", varaseim),
      el("label", { class: "admin-field" }, "Märkus korraldajale", markus)) : null,
    v.saabTulla ? el("p", { class: "muted small", text: "Vajutades „Tulen“ on su nimi nähtav osalejate nimekirjas, loosis ja tulemustes." }) : null,
    el("div", { class: "vus-nupurida" },
      v.saabTulla ? el("button", { class: "vus-btn", type: "button", text: r.olek === "loobunud" ? "Tulen siiski" : "Tulen", onclick: vasta(true) }) : null,
      r.olek === "kutsutud" && v.saabLoobuda ? el("button", { class: "vus-btn ghost", type: "button", text: "Ei tule", onclick: vasta(false) }) : null),
    r.olek === "kutsutud" && !v.saabTulla
      ? el("p", { class: "vus-hoiatus", text: e.taid ? "Kohad on täis. Kui keegi loobub, saad siit uuesti proovida." : "Registreerimine on suletud. Kui tahad veel tulla, helista korraldajale." }) : null);
}

function lahkumine(k) {
  const status = el("p", { class: "admin-status", role: "status" });
  const nupud = el("div", { class: "vus-nupurida" });
  const nupp = (tekst, kustuta, liik) => el("button", {
    class: `vus-btn ${liik}`, type: "button", text: tekst,
    onclick: async () => {
      try { teade(status, (await kutsu("lahku", { k, kustuta })).teade, "ok"); nupud.remove(); } catch (err) { teade(status, err.message, "error"); }
    },
  });
  nupud.append(nupp("Ära saada enam kutseid", false, "ghost"), nupp("Kustuta minu kontaktid", true, "ohtlik"));
  asenda(vaade, el("section", { class: "vus-card" },
    el("h2", { style: "margin-top:0", text: "VÜS mängijate nimekiri" }),
    el("p", { text: "Oled nimekirjas, kuhu korraldaja saadab etappide kutsed. Siin saad kutsed lõpetada. Juba tehtud registreeringut see ei muuda." }),
    nupud, status));
}

function kalendrisse(e, mangud) {
  const read = mangud.filter((m) => m.kell).map((m) => ({
    id: m.id,
    algus: minutid(m.kell),
    pikkus: e.avalik.seaded.pikkus,
    pealkiri: `VÜS: ${m.nimi} – ${m.vastane}`,
    koht: `${e.koht}, ${m.valjak}`,
  }));
  const blob = new Blob([ics(e, read)], { type: "text/calendar" });
  return el("a", { class: "vus-btn small", href: URL.createObjectURL(blob), download: `${e.id}.ics`, text: "Lisa kalendrisse" });
}

async function kuva() {
  const v = await kutsu("minu", { t });
  const { reg: r, etapp: e, mangud } = v;
  const status = el("p", { class: "admin-status", role: "status" });
  const liik = r.olek === "osaleja" ? "ok" : r.olek === "loobunud" ? "halb" : "";

  const olekuKaart = el("section", { class: "vus-card" },
    el("h2", { style: "margin-top:0", text: `Tere, ${r.nimi}!` }),
    v.kinnitati ? el("p", { class: "admin-status is-ok", text: "Registreering on kinnitatud." }) : null,
    r.olek === "kontroll" ? el("p", { class: "vus-hoiatus", text: "E-post on kinnitatud. Selle nimega mängija on meil kirjas teise aadressiga, seepärast vaatab korraldaja registreeringu üle. Kui ta selle kinnitab, saad kirja." }) : null,
    v.taid ? el("p", { class: "vus-hoiatus", text: "Kohad said enne kinnitamist täis või registreerimine on suletud. Kui koht vabaneb, ava see link uuesti." }) : null,
    el("p", {}, margis(REG_OLEK[r.olek] || r.olek, liik),
      r.makstud ? margis("Makstud", "ok") : null),
    el("dl", { class: "vus-info" },
      el("dt", { text: "E-post" }), el("dd", { text: r.email || "kustutatud" }),
      r.telefon ? [el("dt", { text: "Telefon" }), el("dd", { text: r.telefon })] : [],
      r.varaseim ? [el("dt", { text: "Kõige varem" }), el("dd", { text: r.varaseim })] : [],
      r.markus ? [el("dt", { text: "Märkus" }), el("dd", { text: r.markus })] : []),
    el("p", { class: "muted small", text: "Salvesta see leht järjehoidjaks: sama link näitab hiljem loosi ja sinu mänguaegu." }),
    ["kutsutud", "loobunud"].includes(r.olek) ? vastus(v, status) : null,
    el("div", { class: "vus-nupurida" },
      v.saabLoobuda && r.olek !== "kutsutud" ? el("button", {
        class: "vus-btn ghost", type: "button", text: "Loobun osalemisest",
        onclick: async () => {
          if (!confirm("Kindel, et loobud? Sinu koht vabaneb teistele.")) return;
          try { await kutsu("loobu", { t }); await kuva(); } catch (err) { teade(status, err.message, "error"); }
        },
      }) : null,
      r.email ? el("button", {
        class: "vus-btn ohtlik", type: "button", text: "Kustuta minu kontaktandmed",
        onclick: async () => {
          if (!confirm("Kustutame e-posti, telefoni ja märkuse, ka mängijate nimekirjast. See link lakkab töötamast. Jätkata?")) return;
          try {
            const k = await kutsu("kustuta-andmed", { t });
            asenda(vaade, el("div", { class: "vus-card" }, el("p", { text: k.teade }),
              el("a", { href: `${BAAS}/vus/?e=${encodeURIComponent(e.id)}`, text: "Etapi lehele" })));
          } catch (err) { teade(status, err.message, "error"); }
        },
      }) : null),
    status);

  const etapiKaart = el("section", { class: "vus-card" },
    el("h3", { text: e.nimi }), etapiInfo(e),
    el("p", {}, el("a", { href: `${BAAS}/vus/?e=${encodeURIComponent(e.id)}`, text: "Etapi avalik leht" })));

  asenda(vaade, el("div", { class: "vus-kaks" }, olekuKaart, etapiKaart));

  if (e.avalik && r.olek === "osaleja") {
    const tulemused = kuvaTulemused(e.avalik.loos, e.tulemused, { esile: r.nimi });
    vaade.append(
      el("h2", { text: "Minu mängud" }),
      mangud.length
        ? el("div", { class: "vus-card" },
          el("ol", { class: "vus-grupp" }, mangud.map((m) =>
            el("li", {}, el("b", { text: m.kell || "aeg selgub" }), ` · ${m.valjak || ""} · ${m.nimi} · vastane `, el("b", { text: m.vastane })))),
          el("div", { class: "vus-nupurida" }, kalendrisse(e, mangud)),
          el("p", { class: "muted small", text: "Väljamängude ajad selguvad gruppide järel; vaata etapi päeval ajakava." }))
        : el("p", { class: "muted", text: "Sinu mänge ajakavas pole." }),
      ...(tulemused ? [el("h2", { text: "Tulemused" }), tulemused] : []),
      el("h2", { text: "Loos" }), kuvaLoos(e.avalik.loos, { esile: r.nimi, ajakava: e.avalik.ajakava, seaded: e.avalik.seaded }),
      el("h2", { text: "Ajakava" }), kuvaAjakava(e.avalik.loos, e.avalik.ajakava, e.avalik.seaded, { esile: r.nimi }),
      loosiLegend());
  } else if (r.olek === "osaleja") {
    vaade.append(el("p", { class: "muted", text: "Loos ja ajakava ilmuvad siia pärast registreerimise sulgumist. Saadame ka kirja." }));
  }
}

(async () => {
  await demoRiba();
  if (paring.get("lahku")) return lahkumine(paring.get("lahku"));
  laadimine(vaade);
  if (!t) {
    vigaKasti(vaade, new Error("Link on puudulik. Ava link oma e-postist või küsi etapi lehelt uus."));
    return;
  }
  try {
    await kuva();
  } catch (err) {
    vigaKasti(vaade, err);
  }
})();
