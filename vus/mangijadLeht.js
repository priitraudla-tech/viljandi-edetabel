// Mängijate nimekiri (haldus): kellele kutsed lähevad. Kontaktid on ainult andmebaasis.

import { edetabel } from "./pood.js";
import { norm } from "./core.js";
import { lahimNimi, loeMangijad } from "./nimed.js";
import { $, el, asenda, margis, teade, laadimine } from "./ui.js";

export async function mangijadLeht(vaade, { toiming, saabMuuta, tagasi }) {
  laadimine(vaade);
  const [{ mangijad }, { nimed }] = await Promise.all([toiming("h-mangijad"), edetabel()]);
  kuva(mangijad);

  function kuva(list, tekst) {
    const status = el("p", { class: "admin-status", role: "status" });
    if (tekst) teade(status, tekst, "ok");
    const olemas = new Set(list.map((m) => norm(m.nimi)));
    const edetabelis = new Set(nimed.map(norm));
    const puudu = nimed.filter((n) => !olemas.has(norm(n)));
    const meilita = list.filter((m) => !m.email && !m.loobusIse).length;

    const rida = (m) => {
      const v = {
        nimi: el("input", { value: m.nimi, maxlength: "60", list: "m-nimed", "aria-label": "Nimi", disabled: !saabMuuta }),
        email: el("input", { type: "email", value: m.email || "", maxlength: "120", placeholder: m.loobusIse ? "" : "puudub", "aria-label": `${m.nimi} e-post`, disabled: !saabMuuta || m.loobusIse }),
        telefon: el("input", { type: "tel", value: m.telefon || "", maxlength: "30", "aria-label": `${m.nimi} telefon`, disabled: !saabMuuta }),
        kutsed: el("input", { type: "checkbox", checked: !!m.kutsed, "aria-label": `${m.nimi} saab kutseid`, disabled: !saabMuuta || m.loobusIse }),
      };
      const salvesta = async () => {
        const r = await toiming("h-salvesta-mangija", {
          id: m.id, nimi: v.nimi.value, email: v.email.value, telefon: v.telefon.value, kutsed: v.kutsed.checked,
        }, status).catch(() => null);
        if (r) kuva(r.mangijad, `${v.nimi.value}: salvestatud.`);
      };
      Object.values(v).forEach((x) => x.addEventListener("change", salvesta));
      const l = lahimNimi(m.nimi, nimed);
      return el("tr", {},
        el("td", {}, v.nimi,
          l ? el("div", { class: "small", style: "margin-top:4px" }, margis(`Edetabelis: ${l}?`, "hoiatus"),
            saabMuuta ? el("button", { class: "vus-btn ghost small", type: "button", text: "Paranda", onclick: () => { v.nimi.value = l; salvesta(); } }) : null)
            : !edetabelis.has(norm(m.nimi)) ? el("div", { class: "muted small", text: "pole edetabelis" }) : null),
        el("td", {}, v.email),
        el("td", {}, v.telefon),
        el("td", {}, v.kutsed, m.loobusIse ? el("div", { class: "muted small", text: "loobus ise" }) : null),
        el("td", {}, saabMuuta ? el("button", {
          class: "vus-btn ohtlik small", type: "button", text: "Kustuta", "aria-label": `Kustuta ${m.nimi}`,
          onclick: async () => {
            if (!confirm(`Kustutada ${m.nimi} mängijate nimekirjast? Registreeringuid see ei muuda.`)) return;
            kuva((await toiming("h-kustuta-mangija", { id: m.id }, status)).mangijad, `${m.nimi} on kustutatud.`);
          },
        }) : null));
    };

    asenda(vaade,
      el("p", {}, el("a", { href: "#", text: "← Kõik etapid", onclick: (ev) => { ev.preventDefault(); tagasi(); } })),
      el("h2", { style: "margin-top:4px", text: `Mängijate nimekiri (${list.length})` }),
      el("p", { class: "muted", text: "Siin olijad saavad etapi kutse, kui vajutad etapi juures „Saada kutsed“. Nimi peab olema sama mis edetabelis. Aadressid on ainult andmebaasis, avalikul lehel ega GitHubis neid pole." }),
      meilita ? el("p", { class: "vus-hoiatus", text: `E-post puudub: ${meilita}. Nemad kutset ei saa.` }) : null,
      status,
      saabMuuta ? kleebiKaart(puudu, status) : null,
      el("datalist", { id: "m-nimed" }, nimed.map((n) => el("option", { value: n }))),
      list.length ? el("div", { class: "table-wrap", style: "margin-top:14px" }, el("table", { class: "vus-tabel vus-mangijad" },
        el("thead", {}, el("tr", {}, ["Nimi", "E-post", "Telefon", "Kutsed", ""].map((h) => el("th", { text: h })))),
        el("tbody", {}, list.map(rida)))) : null);
  }

  function kleebiKaart(puudu, status) {
    const ala = el("textarea", { class: "vus-kleebi", "aria-label": "Mängijad, üks reas", placeholder: "Mart Kask; mart@naide.ee; 5551234\nMari Maasikas <mari@naide.ee>" });
    const eelvaade = el("div", {});
    const vaata = () => {
      const { mangijad: uued, vead } = loeMangijad(ala.value);
      const paranda = uued.map((m) => ({ ...m, l: lahimNimi(m.nimi, nimed) }));
      const kast = new Map();
      asenda(eelvaade,
        el("p", {}, el("b", { text: `Leidsin ${uued.length} mängijat, e-postiga ${uued.filter((m) => m.email).length}.` })),
        vead.length ? el("p", { class: "vus-hoiatus", text: `Ei saanud aru (nimi puudu): ${vead.join(" · ")}` }) : null,
        paranda.some((m) => m.l) ? el("div", { class: "vus-hoiatus" }, el("b", { text: "Kas need on samad inimesed?" }),
          paranda.filter((m) => m.l).map((m) => {
            const c = el("input", { type: "checkbox", checked: true });
            kast.set(m, c);
            return el("label", { style: "display:block;margin-top:6px" }, c, ` ${m.nimi} → ${m.l} (edetabelis)`);
          })) : null,
        uued.length ? el("button", {
          class: "vus-btn", type: "button", text: `Salvesta ${uued.length}`,
          onclick: async () => {
            const read = paranda.map((m) => ({ nimi: m.l && kast.get(m).checked ? m.l : m.nimi, email: m.email, telefon: m.telefon }));
            const v = await toiming("h-impordi-mangijad", { mangijad: read }, status).catch(() => null);
            if (v) { kuva(v.mangijad, v.teade); $("#vaade").scrollIntoView({ block: "start" }); }
          },
        }) : null);
    };
    return el("details", { class: "vus-card", open: !!puudu.length && puudu.length === nimed.length },
      el("summary", { text: "Lisa mängijaid" }),
      el("p", { class: "muted small", text: "Kleebi siia Exceli read, meiliprogrammi aadressirida või kirjuta ise, üks mängija reas. Olemasolevatel uueneb e-post ja telefon." }),
      ala,
      el("div", { class: "vus-nupurida" },
        el("button", { class: "vus-btn", type: "button", text: "Vaata üle", onclick: vaata }),
        puudu.length ? el("button", {
          class: "vus-btn ghost", type: "button", text: `Lisa puuduvad edetabeli nimed (${puudu.length})`,
          onclick: () => { ala.value = [ala.value.trim(), ...puudu.map((n) => `${n}; `)].filter(Boolean).join("\n"); ala.focus(); },
        }) : null),
      eelvaade);
  }
}
