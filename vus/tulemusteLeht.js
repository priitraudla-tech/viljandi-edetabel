// Tulemuste sisestamine etapi ajal: mängud aja järgi, üks puudutus võitjale,
// skoor, salvesta. Grupitabelid, viigireegli selgitus ja kahvel uuenevad kohe.

import { kutsu, BAAS } from "./pood.js";
import { kell } from "./core.js";
import { normSkoor, TYYBID } from "./tulemused.js";
import {
  $, el, asenda, teade, margis, demoRiba, laadimine, vigaKasti, silt,
  kuvaTabelid, kuvaLopp, kuvaKahvel, taidetudLoos, saabMuuta, onPeakorraldaja, kuupaevTekst,
} from "./ui.js";

const vaade = $("#vaade");
const olek = { e: null, tab: "mangud", filter: "ootel", ava: null, voitja: null, skoor: "", teade: null };
let info;
let muuta = false; // tulemuste sisestamine (haldur või volitatud sisestaja)
let haldur = false; // lõpetamine, tagasivõtmine, volitused
let peakorraldaja = false;

async function kutse(nimi, andmed, mang) {
  try {
    return await kutsu(nimi, andmed);
  } catch (err) {
    if (err.kood === 401 && info?.reziim === "live") {
      location.reload();
      return null;
    }
    olek.teade = { tekst: err.message, liik: "error", mang };
    kuva();
    if (!mang) $(".vus-main .admin-status")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return null;
  }
}

async function laadi(id) {
  const { etapp } = await kutsu("h-etapp", { id });
  olek.e = etapp;
}

function vastu(v, tekst) {
  if (!v) return;
  olek.e = v.etapp;
  olek.ava = null;
  olek.voitja = null;
  olek.skoor = "";
  olek.teade = null;
  kuva();
  if (tekst) toast(tekst);
}

function toast(tekst) {
  document.querySelector(".vus-toast")?.remove();
  const t = el("div", { class: "vus-toast", role: "status", text: tekst });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

// ---------- mängude nimekiri ----------

function mangudAjaga(e) {
  const kus = Object.fromEntries((e.ajakava || []).map((a) => [a.id, a]));
  return e.seis.mangud
    .map((m) => ({ ...m, kus: kus[m.id] || null }))
    .sort((a, b) => (a.kus?.slot ?? 1e6) - (b.kus?.slot ?? 1e6) || (a.kus?.valjak ?? 0) - (b.kus?.valjak ?? 0));
}

const kohal = (e, m) => (m.kus ? `${kell(e.seaded, m.kus.slot)} · ${e.seaded.valjakud[m.kus.valjak] || `Väljak ${m.kus.valjak + 1}`}` : "aeg määramata");

function salvesta(e, m) {
  return async () => {
    let skoor;
    try {
      skoor = normSkoor(olek.skoor);
    } catch (err) {
      olek.teade = { tekst: err.message, liik: "error", mang: m.id };
      kuva();
      return;
    }
    const kaotaja = olek.voitja === m.p1 ? m.p2 : m.p1;
    const v = await kutse("h-tulemus", { id: e.id, mangId: m.id, voitja: olek.voitja, skoor }, m.id);
    vastu(v, `Salvestatud: ${m.nimi} · ${olek.voitja} – ${kaotaja} ${skoor}`.trim());
  };
}

const fookus = (m) => $(`#skoor-${CSS.escape(m.id)}`)?.focus();

// Skoor on kaotaja vaatest (4-6): paku pööramist või teist võitjat.
function pooratud(skoor) {
  return skoor.replace(/(\d+)-(\d+)(\((\d+)\))?/g, (_, a, b, tb) => `${b}-${a}${tb || ""}`);
}

function toimetaja(e, m) {
  const valitud = olek.voitja;
  const mangija = (nimi) => el("button", {
    class: `vus-tk-mangija${valitud === nimi ? " valitud" : ""}`, type: "button", "aria-pressed": String(valitud === nimi),
    onclick: () => {
      olek.ava = m.id;
      olek.voitja = nimi;
      olek.teade = null;
      kuva();
      fookus(m);
    },
  }, el("span", { class: "vus-tk-nimi", text: nimi }), valitud === nimi ? el("span", { class: "vus-tk-voit", text: "võitja" }) : null);

  const osad = [el("div", { class: "vus-tk-paar" }, mangija(m.p1), mangija(m.p2))];
  if (olek.ava === m.id && valitud) {
    const sisend = el("input", {
      id: `skoor-${m.id}`, class: "vus-tk-skoor", type: "text", inputmode: "text", autocomplete: "off", spellcheck: "false",
      value: olek.skoor, placeholder: "6-4 6-3",
      "aria-label": `Skoor ${valitud} vaatest`,
      oninput: (ev) => { olek.skoor = ev.target.value; },
      onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); salvesta(e, m)(); } },
    });
    const lisa = (x) => el("button", {
      class: "vus-btn ghost small", type: "button", text: x,
      onclick: () => {
        olek.skoor = x === "w/o" ? "w/o" : `${olek.skoor.replace(/\s*ret\.?$/i, "")} ret.`.trim();
        kuva();
        fookus(m);
      },
    });
    const viga = olek.teade?.mang === m.id ? olek.teade.tekst : null;
    const vaatest = viga && /võitja vaatest/.test(viga);
    osad.push(
      el("label", { class: "vus-tk-silt", for: `skoor-${m.id}` }, "Skoor ", el("b", { text: valitud }), " vaatest"),
      el("div", { class: "vus-tk-sisend" }, sisend, lisa("w/o"), lisa("ret.")),
      el("p", { class: "vus-tk-abi", text: "Näited: 6-4 6-3 · 7-6(5) 6-4 · 6-4 3-6 10-8 · 4-1 ret. · tühjaks võib jätta" }),
      viga ? el("div", { class: "vus-viga" }, viga,
        vaatest ? el("div", { class: "vus-nupurida" },
          el("button", { class: "vus-btn small", type: "button", text: `Pööra: ${pooratud(olek.skoor.trim())}`, onclick: () => { olek.skoor = pooratud(olek.skoor.trim()); olek.teade = null; kuva(); fookus(m); } }),
          el("button", { class: "vus-btn ghost small", type: "button", text: `Võitis hoopis ${valitud === m.p1 ? m.p2 : m.p1}`, onclick: () => { olek.voitja = valitud === m.p1 ? m.p2 : m.p1; olek.teade = null; kuva(); fookus(m); } }))
          : null) : null,
      el("div", { class: "vus-nupurida" },
        el("button", { class: "vus-btn", type: "button", text: "Salvesta", onclick: salvesta(e, m) }),
        el("button", { class: "vus-btn ghost", type: "button", text: "Loobu", onclick: () => { olek.ava = null; olek.voitja = null; olek.skoor = ""; olek.teade = null; kuva(); } }),
        m.voitja ? el("button", {
          class: "vus-btn ohtlik", type: "button", text: "Kustuta tulemus",
          onclick: async () => {
            if (!confirm(`Kustutada tulemus: ${m.nimi}?`)) return;
            vastu(await kutse("h-tulemus", { id: e.id, mangId: m.id, voitja: null }, m.id), `Tulemus kustutatud: ${m.nimi}`);
          },
        }) : null));
  }
  return osad;
}

function mangKaart(e, m) {
  const teada = m.p1 && m.p2;
  const avatud = olek.ava === m.id;
  const pais = el("div", { class: "vus-tk-pais" },
    el("span", { class: "vus-tk-kus", text: kohal(e, m) }),
    el("span", { class: "vus-tk-mangunimi", text: m.nimi }));
  let sisu;
  if (!teada) {
    sisu = el("p", { class: "vus-tk-ootab" },
      el("i", { text: m.p1 || silt(m.s1) || "?" }), " – ", el("i", { text: m.p2 || silt(m.s2) || "?" }),
      el("span", { class: "muted small", text: " · osalised selguvad" }));
  } else if (m.voitja && !avatud) {
    sisu = el("div", { class: "vus-tk-tulemus" },
      el("span", {}, el("b", { text: m.voitja }), " võitis ", el("span", { text: m.kaotaja })),
      el("span", { class: "vus-tk-skoortekst", text: m.skoor || "" }),
      muuta && e.avalik ? el("button", {
        class: "vus-btn ghost small", type: "button", text: "Muuda",
        onclick: () => { olek.ava = m.id; olek.voitja = m.voitja; olek.skoor = m.skoor || ""; olek.teade = null; kuva(); },
      }) : null);
  } else if (muuta && e.avalik) {
    sisu = toimetaja(e, m);
  } else {
    sisu = el("p", {}, el("b", { text: m.p1 }), " – ", el("b", { text: m.p2 }));
  }
  return el("article", { class: `vus-tk${m.voitja ? " tehtud" : ""}${avatud ? " avatud" : ""}${!teada ? " ootab" : ""}`, id: `m-${m.id}` }, pais, sisu);
}

function mangudVaade(e, sisu) {
  const koik = mangudAjaga(e);
  const ootel = koik.filter((m) => !m.voitja && m.p1 && m.p2);
  const tulevad = koik.filter((m) => !m.voitja && !(m.p1 && m.p2));
  const tehtud = koik.filter((m) => m.voitja);
  const filtrid = [["ootel", `Mängida (${ootel.length})`], ["tehtud", `Mängitud (${tehtud.length})`], ["koik", `Kõik (${koik.length})`]];
  const nimekiri = olek.filter === "ootel" ? [...ootel, ...tulevad]
    : olek.filter === "tehtud" ? tehtud.slice().reverse()
      : koik;
  asenda(sisu,
    el("div", { class: "tabs vus-tk-filtrid", role: "group", "aria-label": "Mängude valik" }, filtrid.map(([id, t]) =>
      el("button", {
        class: `tab${olek.filter === id ? " active" : ""}`, type: "button", "aria-pressed": String(olek.filter === id), text: t,
        onclick: () => { olek.filter = id; olek.ava = null; olek.teade = null; kuva(); },
      }))),
    nimekiri.length
      ? el("div", { class: "vus-tk-list" }, nimekiri.map((m) => mangKaart(e, m)))
      : el("p", { class: "muted", text: olek.filter === "ootel" ? "Kõik mängud on mängitud. Vaata „Lõpp“." : "Mänge pole." }));
}

// ---------- tabelid ja lõpp ----------

function tabelidVaade(e, sisu) {
  const k = kuvaKahvel(taidetudLoos(e.loos, e.seis.mangud), { ajakava: e.ajakava, seaded: e.seaded });
  asenda(sisu,
    kuvaTabelid(e.seis) || el("p", { class: "muted", text: "Selles formaadis gruppe pole." }),
    el("p", { class: "footnote", text: "Viigireegel: võitude arv → kahe võrdse vahel omavaheline mäng → kolme ja enama vahel omavaheliste mängude võidud, siis omavaheliste mängude geimide vahe → asetus. Supertiebreak loeb ühe geimina." }),
    k);
}

function tyybiKaart(e) {
  const nimi = `${TYYBID[e.tyyp]?.nimi || e.tyyp}, punktid ×${e.kordaja}`;
  if (!peakorraldaja) {
    return el("section", { class: "vus-card" },
      el("h3", { text: "Etapi tüüp" }),
      el("p", { text: nimi }),
      el("p", { class: "muted small", text: "Tüüpi ja punkte muudab peakorraldaja." }));
  }
  const status = el("p", { class: "admin-status", role: "status" });
  const valik = el("select", { id: "tk-tyyp" }, Object.entries(TYYBID).map(([id, t]) =>
    el("option", { value: id, selected: id === e.tyyp, text: `${t.nimi} (×${t.kordaja})` })));
  const kordaja = el("input", { id: "tk-kordaja", type: "number", min: "0.5", max: "5", step: "0.5", value: String(e.kordaja) });
  valik.addEventListener("change", () => { kordaja.value = String(TYYBID[valik.value].kordaja); });
  return el("section", { class: "vus-card" },
    el("h3", { text: "Etapi tüüp ja punktid" }),
    el("p", { class: "muted small", text: `Praegu: ${nimi}. Tüüp valib kordaja eelvalikuna, kordajat saab muuta.` }),
    el("div", { class: "vus-vali" },
      el("label", { class: "admin-field" }, el("span", { text: "Tüüp" }), valik),
      el("label", { class: "admin-field", style: "max-width:140px" }, el("span", { text: "Kordaja" }), kordaja),
      el("button", {
        class: "vus-btn", type: "button", text: "Salvesta",
        onclick: async () => vastu(await kutse("h-tyyp", { id: e.id, tyyp: valik.value, kordaja: kordaja.value }), "Etapi tüüp salvestatud."),
      })),
    status);
}

function laadiAlla(fail, kuupaev) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(fail, null, 2)], { type: "application/json" }));
  const a = el("a", { href: url, download: `${kuupaev}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ExcelJS (~950 kB) laetakse alles nupuvajutusel.
let excelJs = null;
function laeExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  excelJs ||= new Promise((ok, viga) => {
    const s = el("script", { src: new URL("./vendor/exceljs.min.js", import.meta.url).href });
    s.onload = () => ok(window.ExcelJS);
    s.onerror = () => { excelJs = null; viga(new Error("Exceli teeki ei õnnestunud laadida.")); };
    document.head.append(s);
  });
  return excelJs;
}

async function laadiExcel(e, nupp, status) {
  nupp.disabled = true;
  status.textContent = "Koostan faili…";
  try {
    const [ExcelJS, { teeKoond, koondiNimi }, v] = await Promise.all([
      laeExcelJS(), import("./excel.js"), kutsu("h-osalejad", { id: e.id }),
    ]);
    const wb = teeKoond(ExcelJS, e, v.osalejad);
    const blob = new Blob([await wb.xlsx.writeBuffer()],
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: koondiNimi(e) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = "";
  } catch (err) {
    status.textContent = err.message;
  } finally {
    nupp.disabled = false;
  }
}

function koondiKaart(e) {
  const status = el("p", { class: "admin-status", role: "status" });
  const nupp = el("button", { class: "vus-btn ghost", type: "button", text: "Laadi Exceli koond alla" });
  nupp.addEventListener("click", () => laadiExcel(e, nupp, status));
  return el("section", { class: "vus-card" },
    el("h3", { text: "Exceli koond" }),
    el("p", { class: "muted small", text: "Kokkuvõte ja lõppjärjestus, kõik mängud ajakavaga (kes ja millal sisestas), grupitabelid, osalejad kontaktidega ja muudatuste logi. Fail sisaldab osalejate e-posti ja telefone." }),
    el("div", { class: "vus-nupurida" }, nupp),
    status);
}

function loppVaade(e, sisu) {
  const s = e.seis;
  const puudu = s.mangud.filter((m) => !m.voitja).length;
  const lopetatud = e.lopetatud;
  const plokid = [kuvaLopp(s, { tyyp: `${TYYBID[e.tyyp]?.nimi || ""}, punktid ×${e.kordaja}` })
    || el("p", { class: "muted", text: "Kohti pole veel selgunud." })];
  if (lopetatud) {
    plokid.push(el("p", {},
      margis(lopetatud.muudetud ? "Muudetud pärast lõpetamist" : "Lõpetatud", lopetatud.muudetud ? "hoiatus" : "ok"),
      el("span", { class: "muted", text: ` ${new Date(lopetatud.aeg).toLocaleString("et-EE")}${lopetatud.kes ? ` · ${lopetatud.kes}` : ""}` })));
  }
  if (haldur) {
    const nupp = el("button", {
      class: "vus-btn", type: "button",
      text: lopetatud ? "Salvesta tulemused uuesti" : "Lõpeta etapp ja salvesta tulemused",
      disabled: !s.valmis,
      onclick: async () => {
        if (!confirm("Lõppjärjestus ja punktid lähevad lehe turniirifaili ja edetabelisse. Jätkata?")) return;
        const v = await kutse("h-lopeta", { id: e.id });
        if (!v) return;
        olek.fail = v.fail;
        vastu(v, v.teade);
      },
    });
    plokid.push(el("section", { class: "vus-card" },
      el("h3", { text: "Etapi lõpetamine" }),
      el("p", { class: "muted small", text: s.valmis
        ? "Kõik mängud on mängitud. Lõpetamisel salvestatakse turniirifail (loos, mängud, lõppjärjestus ja punktid) lehe andmetesse."
        : `Puudu ${puudu} ${puudu === 1 ? "tulemus" : "tulemust"}. Lõpetada saab, kui kõik mängud on sisestatud.` }),
      el("div", { class: "vus-nupurida" }, nupp,
        olek.fail ? el("button", { class: "vus-btn ghost", type: "button", text: "Laadi turniirifail alla (JSON)", onclick: () => laadiAlla(olek.fail, e.kuupaev) }) : null)));
  }
  if (info?.kasutaja?.roll !== "sisestaja") plokid.push(koondiKaart(e));
  plokid.push(tyybiKaart(e));
  asenda(sisu, plokid);
}

// ---------- volitused ----------

const kpTekst = (kp) => { const [y, m, d] = kp.split("-"); return `${Number(d)}.${Number(m)}.${y}`; };
const lisaPaev = (kp, n) => new Date(Date.parse(`${kp}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function sisestajadVaade(e, sisu) {
  const status = el("p", { class: "admin-status", role: "status" });
  const nimi = el("input", { id: "vol-nimi", type: "text", autocomplete: "off", placeholder: "nt Eneli Pihl", maxlength: "60" });
  const kuni = el("input", { id: "vol-kuni", type: "date", value: lisaPaev(e.kuupaev, 1) });
  const tulemus = el("div");
  const naitaLinki = (link, kellele) => {
    const valja = el("input", { class: "vus-tk-skoor vus-vol-link", type: "text", readonly: true, value: link, onfocus: (ev) => ev.target.select() });
    asenda(tulemus, el("div", { class: "vus-card vus-vol-uus" },
      el("h3", { text: `Link: ${kellele}` }),
      valja,
      el("div", { class: "vus-nupurida" },
        el("button", {
          class: "vus-btn", type: "button", text: "Kopeeri link",
          onclick: async () => {
            try { await navigator.clipboard.writeText(link); teade(status, "Link on kopeeritud.", "ok"); } catch (err) { valja.select(); }
          },
        }),
        navigator.share ? el("button", {
          class: "vus-btn ghost", type: "button", text: "Jaga…",
          onclick: () => navigator.share({ title: `Tulemuste sisestamine: ${e.nimi}`, url: link }).catch(() => {}),
        }) : null),
      el("p", { class: "muted small", text: "Saada link volitatule (SMS, Messenger, e-post). Linki näidatakse ainult praegu; kui see läheb kaduma, tühista volitus ja tee uus." })));
  };
  const read = (e.volitused || []).map((v) => el("li", { class: "vus-vol-rida" },
    el("span", {}, el("b", { text: v.nimi }), el("span", { class: "muted small", text: ` · kehtib kuni ${kpTekst(v.kuni)} · volitas ${v.kes}` })),
    el("button", {
      class: "vus-btn ohtlik small", type: "button", text: "Tühista",
      onclick: async () => {
        if (!confirm(`Tühistada ${v.nimi} volitus? Link lakkab kohe töötamast.`)) return;
        vastu(await kutse("h-volitus-tuhista", { id: e.id, volitusId: v.id }), `Volitus tühistatud: ${v.nimi}`);
        olek.tab = "sisestajad";
      },
    })));
  asenda(sisu,
    el("section", { class: "vus-card vus-vorm" },
      el("h3", { text: "Volita tulemusi sisestama" }),
      el("p", { class: "muted small", style: "margin:0", text: "Volitatu saab lingiga ilma paroolita sisestada ja parandada ainult selle etapi tulemusi. Loosi, ajakava, osalejate kontakte ega lõpetamist ta ei näe ega muuda. Kõik tema sisestused on logis tema nimega." }),
      el("div", { class: "vus-vali" },
        el("label", { class: "admin-field", for: "vol-nimi" }, "Nimi", nimi),
        el("label", { class: "admin-field", for: "vol-kuni", style: "max-width:180px" }, "Kehtib kuni (k.a)", kuni),
        el("button", {
          class: "vus-btn", type: "button", text: "Loo link",
          onclick: async () => {
            const v = await kutse("h-volita", { id: e.id, nimi: nimi.value, kuni: kuni.value });
            if (!v) return;
            const kellele = nimi.value.trim();
            vastu(v, `Volitus loodud: ${kellele}`);
            olek.tab = "sisestajad";
            kuva();
            naitaVolitusLink(v.link, kellele);
          },
        })),
      status),
    tulemus,
    el("h3", { style: "margin-top:20px", text: "Kehtivad volitused" }),
    read.length ? el("ul", { class: "vus-vol-list" }, read) : el("p", { class: "muted", text: "Volitusi pole." }));
  naitaVolitusLink = naitaLinki;
}
let naitaVolitusLink = () => {};

// ---------- leht ----------

function kuva() {
  const e = olek.e;
  const tagasiHaldus = haldur
    ? el("a", { href: `${BAAS}/vus/haldus/?e=${encodeURIComponent(e.id)}`, text: "← Korraldaja töölaud" })
    : el("a", { href: `${BAAS}/vus/?e=${encodeURIComponent(e.id)}`, text: "← Etapi avalik leht" });
  if (!e.loos || !e.seis) {
    asenda(vaade, el("p", {}, tagasiHaldus), el("h2", { text: e.nimi }), el("p", { class: "muted", text: "Loos on tegemata." }));
    return;
  }
  const tehtud = e.seis.mangud.filter((m) => m.voitja).length;
  const kokku = e.seis.mangud.length;
  const status = el("p", { class: "admin-status", role: "status" });
  if (olek.teade && !olek.teade.mang) teade(status, olek.teade.tekst, olek.teade.liik);
  const tabid = [["mangud", "Mängud"], ["tabelid", "Tabelid"], ["lopp", "Lõpp ja punktid"], ...(haldur ? [["sisestajad", "Sisestajad"]] : [])];
  const sisu = el("div");
  asenda(vaade,
    el("p", {}, tagasiHaldus),
    el("h2", { style: "margin-top:4px", text: e.nimi }),
    el("p", { class: "muted", text: `${kuupaevTekst(e.kuupaev)} · ${TYYBID[e.tyyp]?.nimi || e.tyyp}${e.kordaja !== 1 ? ` ×${e.kordaja}` : ""}` }),
    !e.avalik ? el("div", { class: "vus-hoiatus", text: "Loos ja ajakava on avaldamata. Tulemusi saab sisestada pärast avaldamist (korraldaja töölaud → Avalda)." }) : null,
    el("div", { class: "vus-tk-edenemine" },
      el("div", { class: "vus-tk-riba", "aria-hidden": "true" }, el("span", { style: `width:${kokku ? (100 * tehtud) / kokku : 0}%` })),
      el("span", { text: `Mängitud ${tehtud} / ${kokku}` })),
    haldur && e.tagasi && /^(Tulemus|Muutis tulemust|Kustutas tulemuse)/.test(e.tagasi)
      ? el("div", { class: "vus-nupurida" }, el("button", {
        class: "vus-btn ghost small", type: "button", text: `↶ Võta tagasi: ${e.tagasi}`,
        onclick: async () => vastu(await kutse("h-tagasi", { id: e.id }), "Võetud tagasi."),
      }))
      : null,
    status,
    el("div", { class: "vus-tabs" },
      el("div", { class: "tabs", role: "group", "aria-label": "Tulemuste vaade" }, tabid.map(([id, t]) =>
        el("button", {
          class: `tab${olek.tab === id ? " active" : ""}`, type: "button", "aria-pressed": String(olek.tab === id), text: t,
          onclick: () => { olek.tab = id; olek.ava = null; olek.teade = null; kuva(); },
        })))),
    sisu);
  ({ mangud: mangudVaade, tabelid: tabelidVaade, lopp: loppVaade, sisestajad: sisestajadVaade })[olek.tab](e, sisu);
}

// Teised korraldajad sisestavad samal ajal: värskenda, kui keegi midagi ei kirjuta.
function varskendaAeg() {
  setInterval(async () => {
    if (document.visibilityState !== "visible" || olek.ava || !olek.e) return;
    try {
      const enne = JSON.stringify(olek.e.tulemused || {});
      await laadi(olek.e.id);
      if (JSON.stringify(olek.e.tulemused || {}) !== enne) kuva();
    } catch (err) {
      // võrguviga: proovib järgmisel korral
    }
  }, 30000);
}

async function valiEtapp() {
  const { etapid } = await kutsu("h-etapid");
  const sobivad = etapid.filter((e) => e.olek === "avaldatud" || e.olek === "loositud");
  asenda(vaade,
    el("h2", { text: "Vali etapp" }),
    sobivad.length
      ? el("div", { class: "vus-cards" }, sobivad.map((e) =>
        el("a", { class: "vus-card vus-etapp-kaart", href: `?e=${encodeURIComponent(e.id)}` },
          el("div", {}, e.olek === "avaldatud" ? margis("Avaldatud", "ok") : margis("Avaldamata", "hoiatus")),
          el("h3", { text: e.nimi }), el("p", { text: kuupaevTekst(e.kuupaev) }))))
      : el("p", { class: "muted", text: "Loositud etappe pole." }));
}

(async () => {
  info = await demoRiba();
  haldur = saabMuuta(info);
  muuta = haldur || info.kasutaja?.roll === "sisestaja";
  peakorraldaja = onPeakorraldaja(info);
  laadimine(vaade);
  try {
    const id = new URLSearchParams(location.search).get("e") || info.kasutaja?.etapp;
    if (!id) return await valiEtapp();
    await laadi(id);
    document.title = `Tulemused: ${olek.e.nimi} — VÜS`;
    kuva();
    varskendaAeg();
  } catch (err) {
    if (err.kood !== 401) vigaKasti(vaade, err);
  }
})();
