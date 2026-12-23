// Kirja aken: süsteem koostab kirja, korraldaja saadab selle oma postkastist.
// Kasutusel siis, kui saatmisteenust (Resend) pole seadistatud.

import { el, asenda, teade } from "./ui.js";

const k = encodeURIComponent;
const read = (t) => k(String(t).replace(/\r?\n/g, "\r\n"));

export function mailto({ kellele, pimekoopia, teema, tekst }) {
  const bcc = pimekoopia?.length ? `bcc=${pimekoopia.map(k).join(",")}&` : "";
  return `mailto:${kellele ? k(kellele) : ""}?${bcc}subject=${k(teema)}&body=${read(tekst)}`;
}

// Outlook veebis kaotab aadressilt tulnud teksti reavahetused. Tekst läheb seepärast lõikelauale.
export const outlook = ({ kellele, teema }) =>
  `https://outlook.live.com/mail/deeplink/compose?${kellele ? `to=${k(kellele)}&` : ""}subject=${k(teema)}`;

const PIKK = 1900; // pikema mailto-lingi lõikab osa Windowsi meiliprogramme ära

// jarjekord: [{ lae: () => Promise<kiri>, nimi }]; saadetud(kiri) märgib kirja saadetuks.
export function kirjaAken(jarjekord, saadetud) {
  const dlg = el("dialog", { class: "vus-dialog vus-kirjaaken", "aria-labelledby": "ka-pealkiri" });
  const pealkiri = el("h2", { id: "ka-pealkiri" });
  const sisu = el("div");
  const status = el("p", { class: "admin-status", role: "status" });
  let saadeti = 0;

  const kopeeri = async (tekst, sonum) => {
    try { await navigator.clipboard.writeText(tekst); teade(status, sonum, "ok"); }
    catch (err) { prompt("Kopeeri:", tekst); }
  };

  const naita = async (i) => {
    if (i >= jarjekord.length) {
      pealkiri.textContent = "Kirjad on läbi";
      asenda(sisu, el("p", { text: `Saadetuks märgitud: ${saadeti} / ${jarjekord.length}.` }),
        el("button", { class: "vus-btn", type: "button", text: "Sulge", onclick: () => dlg.close() }));
      teade(status, "");
      return;
    }
    pealkiri.textContent = jarjekord.length > 1 ? `Kiri ${i + 1} / ${jarjekord.length}` : "Kiri";
    asenda(sisu, el("p", { class: "muted", text: "Koostan kirja…" }));
    let kiri;
    try {
      kiri = await jarjekord[i].lae();
    } catch (err) {
      teade(status, err.message, "error");
      asenda(sisu, el("p", { text: jarjekord[i].nimi }),
        el("button", { class: "vus-btn", type: "button", text: "Edasi", onclick: () => { teade(status, ""); naita(i + 1); } }));
      return;
    }
    const valmis = el("button", {
      class: "vus-btn ghost", type: "button", text: i + 1 < jarjekord.length ? "Saatsin ära, järgmine" : "Saatsin ära",
      onclick: async () => {
        valmis.disabled = true;
        try {
          await saadetud(kiri);
          saadeti++;
          teade(status, "");
          naita(i + 1);
        } catch (err) {
          valmis.disabled = false;
          teade(status, err.message, "error");
        }
      },
    });
    const avati = () => valmis.classList.remove("ghost");
    const aadressid = (kiri.pimekoopia || []).join("; ");
    const href = mailto(kiri);
    asenda(sisu,
      el("p", { class: "vus-kiri-meta" },
        el("b", { text: kiri.kellele ? `${kiri.nimi} · ${kiri.kellele}` : `Pimekoopia (Bcc): ${kiri.pimekoopia.length} aadressi` }),
        el("br"), kiri.teema),
      el("pre", { class: "vus-kiri-tekst", tabindex: "0", text: kiri.tekst }),
      el("div", { class: "vus-nupurida" },
        el("a", { class: "vus-btn", href, text: "Ava meiliprogrammis", onclick: avati }),
        el("a", {
          class: "vus-btn ghost", href: outlook(kiri), target: "_blank", rel: "noopener", text: "Ava Outlookis (veeb)",
          onclick: () => { avati(); kopeeri(kiri.tekst, "Kirja tekst on lõikelaual. Kleebi see Outlookis kirja sisse (Ctrl+V)."); },
        }),
        aadressid ? el("button", { class: "vus-btn ghost", type: "button", text: "Kopeeri aadressid", onclick: () => kopeeri(aadressid, "Aadressid on lõikelaual. Kleebi need väljale Bcc (pimekoopia).") }) : null,
        el("button", { class: "vus-btn ghost", type: "button", text: "Kopeeri tekst", onclick: () => { avati(); kopeeri(kiri.tekst, "Tekst on lõikelaual. Sobib ka SMS-i ja Messengeri jaoks."); } })),
      href.length > PIKK ? el("p", { class: "vus-hoiatus", text: "Kiri on pikk. Kui tekst jääb meiliprogrammis poolikuks, kasuta nuppu „Kopeeri tekst“." }) : null,
      el("p", { class: "muted small", text: "Kiri läheb sellelt aadressilt, kuhu oled meiliprogrammis sisse logitud. Vajuta seal „Saada“ ja tule siia tagasi." }),
      el("div", { class: "vus-nupurida" }, valmis,
        i + 1 < jarjekord.length ? el("button", { class: "vus-btn ghost", type: "button", text: "Jäta vahele", onclick: () => { teade(status, ""); naita(i + 1); } }) : null));
  };

  dlg.append(
    el("div", { class: "vus-dialog-head" }, pealkiri,
      el("button", { class: "vus-btn ghost small", type: "button", text: "Sulge", onclick: () => dlg.close() })),
    sisu, status);
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  naita(0);
}
