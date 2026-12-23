// Avalik leht: etappide nimekiri, etapi vaade ja registreerumise vorm.

import { kutsu, edetabel, BAAS } from "./pood.js";
import { lahimNimi } from "./nimed.js";
import {
  $, el, asenda, OLEK, margis, teade, demoRiba, kuvaLoos, kuvaAjakava, loosiLegend, etapiInfo, laadimine, vigaKasti, kuvaTulemused,
  kuupaevTekst,
} from "./ui.js";

const vaade = $("#vaade");
let info;

async function nimekiri() {
  const { etapid } = await kutsu("etapid");
  const tulevad = etapid.filter((e) => e.kuupaev >= new Date().toISOString().slice(0, 10));
  const kaardid = (list) => el("div", { class: "vus-cards" }, list.map((e) =>
    el("a", { class: "vus-card vus-etapp-kaart", href: `?e=${encodeURIComponent(e.id)}` },
      el("div", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : "")),
      el("h3", { text: e.nimi }),
      el("p", { text: `${kuupaevTekst(e.kuupaev)} · ${e.koht}` }),
      el("p", { class: "muted", text: `Osalejaid ${e.osalejad.length}${e.max ? ` / ${e.max}` : ""}${e.taid ? " · täis" : ""}` }))));
  asenda(vaade, 
    el("h2", { text: "Tulevased etapid" }),
    tulevad.length ? kaardid(tulevad) : el("p", { class: "muted", text: "Praegu pole ühtegi etappi avatud. Vaata hiljem uuesti." }),
  );
  const moodunud = etapid.filter((e) => !tulevad.includes(e));
  if (moodunud.length) vaade.append(el("h2", { text: "Möödunud" }), kaardid(moodunud.reverse()));
}

function vorm(e, nimed) {
  const status = el("p", { class: "admin-status", role: "status" });
  const tulemus = el("div");
  const valjad = {
    nimi: el("input", { name: "nimi", required: true, autocomplete: "name", list: "vus-nimed", minlength: "3", maxlength: "60" }),
    email: el("input", { name: "email", type: "email", required: true, autocomplete: "email", maxlength: "120" }),
    telefon: el("input", { name: "telefon", type: "tel", autocomplete: "tel", maxlength: "30" }),
    varaseim: el("input", { name: "varaseim", type: "time", step: "900" }),
    markus: el("textarea", { name: "markus", maxlength: "300", rows: "3" }),
    noustun: el("input", { name: "noustun", type: "checkbox", required: true }),
    kutsed: el("input", { name: "kutsed", type: "checkbox" }),
  };
  // Kirjaviga nimes: pakume edetabeli nimekuju, muidu läheks mängija loosis viimaseks.
  const vihje = el("span", { class: "small", role: "status" });
  valjad.nimi.addEventListener("change", () => {
    const l = lahimNimi(valjad.nimi.value, nimed);
    asenda(vihje, l ? ["Edetabelis on ", el("b", { text: l }), ". ",
      el("button", { class: "vus-btn ghost small", type: "button", text: "See olen mina", onclick: () => { valjad.nimi.value = l; asenda(vihje); } })] : null);
  });
  const turnstile = info.turnstile ? el("div", { class: "cf-turnstile", "data-sitekey": info.turnstile, "data-language": "et" }) : null;
  if (turnstile && !document.querySelector("script[data-turnstile]"))
    document.head.append(el("script", { src: "https://challenges.cloudflare.com/turnstile/v0/api.js", async: true, defer: true, "data-turnstile": "1" }));

  const f = el("form", { class: "vus-vorm", novalidate: true },
    el("datalist", { id: "vus-nimed" }, nimed.map((n) => el("option", { value: n }))),
    el("label", { class: "admin-field" }, "Ees- ja perekonnanimi", valjad.nimi,
      el("span", { class: "muted small", text: "Kui oled edetabelis, vali nimi nimekirjast." })),
    vihje,
    el("label", { class: "admin-field" }, "E-post", valjad.email),
    el("div", { class: "rida" },
      el("label", { class: "admin-field" }, "Telefon (valikuline)", valjad.telefon),
      el("label", { class: "admin-field" }, "Saan alustada kõige varem (valikuline)", valjad.varaseim)),
    el("label", { class: "admin-field" }, "Märkus korraldajale (valikuline)", valjad.markus),
    el("label", { class: "vus-noustun" }, valjad.noustun,
      el("span", { text: "Nõustun, et mu nimi on nähtav osalejate nimekirjas, loosis ja tulemustes. E-posti ja telefoni kasutatakse ainult selle etapi korraldamiseks ning need kustutatakse 60 päeva pärast etappi." })),
    el("label", { class: "vus-noustun" }, valjad.kutsed,
      el("span", { text: "Saada mulle kutse ka järgmistele etappidele (valikuline). Siis jäävad mu nimi, e-post ja telefon korraldaja mängijate nimekirja, kuni ma lahkun. Lahkumise link on iga kutse lõpus." })),
    turnstile,
    el("button", { class: "admin-submit", type: "submit", text: "Registreeru" }),
    status,
  );
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const nupp = f.querySelector("button[type=submit]");
    nupp.disabled = true;
    teade(status, "Saadan…");
    try {
      const andmed = Object.fromEntries(Object.entries(valjad).map(([k, v]) => [k, v.type === "checkbox" ? v.checked : v.value]));
      andmed.etappId = e.id;
      if (turnstile) andmed.turnstile = f.querySelector("[name=cf-turnstile-response]")?.value || "";
      const v = await kutsu("registreeru", andmed);
      f.replaceWith(el("div", { class: "vus-card" },
        el("h3", { text: v.kasitsi ? "Andmed on kirjas" : v.kiri || v.link ? "Peaaegu valmis" : "Kiri ei läinud teele" }),
        el("p", { text: v.teade }),
        v.link ? el("p", { class: "muted small" }, v.kasitsi ? "Näed linki siin, sest oled korraldajana sisse logitud. " : "Testrežiim: kiri läks demo-postkasti. ",
          el("a", { class: "vus-btn small", href: v.link, text: "Ava kinnituslink" })) : null));
    } catch (err) {
      teade(status, err.message, "error");
      nupp.disabled = false;
      if (window.turnstile) window.turnstile.reset();
    }
  });
  return el("div", {}, f, tulemus);
}

function kadunudLink(e) {
  const avatud = e.olek === "avatud";
  const status = el("p", { class: "admin-status", role: "status" });
  const email = el("input", { type: "email", required: true, autocomplete: "email" });
  const f = el("form", { class: "vus-vorm" },
    el("p", { class: "muted small", text: avatud
      ? "Kui oled korraldaja mängijate nimekirjas või juba registreerunud, piisab e-postist. Saad lingi, kus vastad ühe nupuga. Parooli pole."
      : "Saad uue lingi loosi ja oma mänguaegadega." }),
    el("label", { class: "admin-field" }, "E-post", email),
    el("button", { class: `vus-btn${avatud ? "" : " ghost"}`, type: "submit", text: "Küsi link" }), status);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      const v = await kutsu("uus-link", { etappId: e.id, email: email.value });
      teade(status, v.teade, "ok");
      if (v.link) status.append(" ", el("a", { href: v.link, text: "Ava link (testrežiim)" }));
    } catch (err) {
      teade(status, err.message, "error");
    }
  });
  return el("section", { class: "vus-card" }, el("h3", { text: avatud ? "Oled varem mänginud või link kadunud?" : "Registreerusid ja link on kadunud?" }), f);
}

async function etapp(id) {
  const [{ etapp: e }, et] = await Promise.all([kutsu("etapp", { id }), edetabel()]);
  document.title = `${e.nimi} — VÜS`;
  const vasak = el("div", {},
    el("p", {}, el("a", { href: "./", text: "← Kõik etapid" })),
    el("h2", { text: e.nimi }),
    el("p", {}, margis(OLEK[e.olek] || e.olek, e.olek === "avatud" ? "ok" : "")),
    etapiInfo(e),
    e.info ? el("p", { class: "muted", text: e.info }) : null,
    el("h3", { style: "margin-top:20px", text: `Osalejad (${e.osalejad.length})` }),
    e.osalejad.length
      ? el("ol", { class: "vus-nimekiri" }, e.osalejad.map((n) => el("li", { text: n })))
      : el("p", { class: "muted", text: "Veel pole kedagi." }),
  );
  const parem = el("div", {});
  if (e.olek === "avatud") parem.append(kadunudLink(e));
  if (e.olek === "avatud" && e.taid) {
    parem.append(el("section", { class: "vus-card" },
      el("h3", { text: "Kohad on täis" }),
      el("p", { class: "muted", text: "Kui keegi loobub, avaneb vorm siin uuesti." })));
  } else if (e.olek === "avatud") {
    parem.append(el("section", { class: "vus-card" },
      el("h3", { text: "Uus mängija või uus e-post" }),
      vorm(e, et.nimed)));
  } else {
    parem.append(el("section", { class: "vus-card" },
      el("h3", { text: "Registreerimine on suletud" }),
      el("p", { class: "muted", text: e.avalik ? "Loos ja ajakava on allpool." : "Loos ja ajakava avaldatakse siin ja saadetakse osalejatele e-postiga." })));
  }
  if (e.olek !== "avatud") parem.append(kadunudLink(e));
  asenda(vaade, el("div", { class: "vus-kaks" }, vasak, parem));

  if (e.avalik) {
    const t = kuvaTulemused(e.avalik.loos, e.tulemused);
    if (t) vaade.append(el("h2", { text: e.tulemused.valmis ? "Tulemused" : "Tulemused (etapp käib)" }), t);
    vaade.append(
      el("h2", { text: "Loos" }), kuvaLoos(e.avalik.loos, { ajakava: e.avalik.ajakava, seaded: e.avalik.seaded }),
      el("h2", { text: "Ajakava" }), kuvaAjakava(e.avalik.loos, e.avalik.ajakava, e.avalik.seaded), loosiLegend());
  }
}

(async () => {
  info = await demoRiba();
  laadimine(vaade);
  const id = new URLSearchParams(location.search).get("e");
  try {
    if (id) await etapp(id);
    else await nimekiri();
  } catch (err) {
    vigaKasti(vaade, err);
  }
})();

export { BAAS };
