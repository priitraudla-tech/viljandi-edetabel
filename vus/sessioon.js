// VÜS sisselogimine ja rollid (ainult serveris: Pages Functions).
//
// Kasutajad on Cloudflare'i saladuses VUS_KASUTAJAD, üks inimene rea kohta:
//   Priit Raudla | haldur | pikk-parool-1
//   Priit Pihl   | vaataja | pikk-parool-2
// Rollid: haldur (muudab kõike), vaataja (näeb kõike, ei muuda).
// Sisselogimisel antakse 30 päevaks allkirjastatud küpsis. Inimese parooli
// muutmine või ta nimekirjast eemaldamine logib ta välja. Rolli muutus kehtib kohe.
//
// Lukk: kogu /vus/ on parooli taga, kuni VUS_AVALIK=1. Siis on avalikud lehed
// lahti ja parooli küsitakse ainult haldusele.
//
// Cloudflare Access (valikuline): VUS_ACCESS_TEAM + VUS_ACCESS_AUD, rollid
// e-posti järgi: VUS_PEAKORRALDAJAD, VUS_ADMINS (haldur), VUS_VAATAJAD (vaataja).

export const ROLLID = ["vaataja", "haldur", "peakorraldaja"];
const KYPSIS = "vus_sess";
const KESTUS_S = 30 * 86400;

const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uDec = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function sha256hex(s) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(String(s)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a, b) {
  const ea = enc.encode(String(a || ""));
  const eb = enc.encode(String(b || ""));
  if (!ea.length || ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

// "Nimi | roll | parool" read → [{nimi, roll, parool}]
export function kasutajad(env) {
  return String(env.VUS_KASUTAJAD || "")
    .split(/\r?\n/)
    .map((rida) => rida.split("|").map((x) => x.trim()))
    .filter((o) => o.length >= 3 && o[0] && ROLLID.includes(o[1].toLowerCase()) && o.slice(2).join("|").length >= 8)
    .map((o) => ({ nimi: o[0], roll: o[1].toLowerCase(), parool: o.slice(2).join("|") }));
}

export const avalik = (env) => env.VUS_AVALIK === "1";
// Lukk on peal, kui päris süsteem on seadistatud (D1 või kasutajad) ja avalikuks pole tehtud.
export const lukus = (env) => !avalik(env) && !!(env.VUS_DB || env.VUS_KASUTAJAD);
export const seadistamata = (env) => !kasutajad(env).length && !env.VUS_ACCESS_TEAM;

// Küpsis allkirjastatakse selle inimese parooliga: tema parooli vahetus
// tühistab ainult tema sisselogimised, teised jäävad sisse.
async function allkiri(k, sisu) {
  const salajane = await sha256hex(`vus-sessioon|${k.nimi}|${k.parool}`);
  const voti = await crypto.subtle.importKey("raw", enc.encode(salajane), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", voti, enc.encode(sisu))));
}

export async function looKypsis(env, k, url) {
  const sisu = b64u(enc.encode(JSON.stringify({ n: k.nimi, exp: Math.floor(Date.now() / 1000) + KESTUS_S })));
  const turvaline = new URL(url).protocol === "https:" ? "; Secure" : "";
  return `${KYPSIS}=${sisu}.${await allkiri(k, sisu)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${KESTUS_S}${turvaline}`;
}

export const kustutaKypsis = (url) =>
  `${KYPSIS}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${new URL(url).protocol === "https:" ? "; Secure" : ""}`;

function loeKypsis(request) {
  const rida = request.headers.get("cookie") || "";
  const m = rida.match(new RegExp(`(?:^|;\\s*)${KYPSIS}=([^;]+)`));
  return m ? m[1] : null;
}

async function kypsiseKasutaja(request, env) {
  const v = loeKypsis(request);
  if (!v || !v.includes(".")) return null;
  const [sisu, sig] = v.split(".");
  let d;
  try {
    d = JSON.parse(new TextDecoder().decode(b64uDec(sisu)));
  } catch (e) {
    return null;
  }
  if (!d || typeof d.exp !== "number" || d.exp * 1000 < Date.now()) return null;
  const k = kasutajad(env).find((x) => x.nimi === d.n);
  if (!k || !safeEqual(sig, await allkiri(k, sisu))) return null;
  return { nimi: k.nimi, roll: k.roll };
}

// ---------- Cloudflare Access ----------

let votmed = { aeg: 0, list: [] };

async function accessEmail(request, env) {
  const jwt = request.headers.get("cf-access-jwt-assertion");
  if (!jwt || !env.VUS_ACCESS_TEAM || !env.VUS_ACCESS_AUD) return null;
  const [h, p, s] = jwt.split(".");
  if (!h || !p || !s) return null;
  const pais = JSON.parse(new TextDecoder().decode(b64uDec(h)));
  const sisu = JSON.parse(new TextDecoder().decode(b64uDec(p)));
  if (Date.now() - votmed.aeg > 3600e3) {
    const r = await fetch(`https://${env.VUS_ACCESS_TEAM}/cdn-cgi/access/certs`);
    votmed = { aeg: Date.now(), list: (await r.json()).keys || [] };
  }
  const jwk = votmed.list.find((k) => k.kid === pais.kid);
  if (!jwk) return null;
  const voti = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const oige = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", voti, b64uDec(s), enc.encode(`${h}.${p}`));
  const aud = Array.isArray(sisu.aud) ? sisu.aud : [sisu.aud];
  if (!oige || !aud.includes(env.VUS_ACCESS_AUD) || sisu.exp * 1000 < Date.now()) return null;
  return String(sisu.email || "").toLowerCase();
}

const loend = (s) => String(s || "").toLowerCase().split(/[\s,;]+/).filter(Boolean);

async function accessKasutaja(request, env) {
  const email = await accessEmail(request, env).catch(() => null);
  if (!email) return null;
  if (loend(env.VUS_PEAKORRALDAJAD).includes(email)) return { nimi: email, roll: "peakorraldaja" };
  if (loend(env.VUS_ADMINS).includes(email)) return { nimi: email, roll: "haldur" };
  if (loend(env.VUS_VAATAJAD).includes(email)) return { nimi: email, roll: "vaataja" };
  return null;
}

// ---------- volitus: tulemuste sisestaja ----------
// Haldur loob etapile volituslingi (/vus/tulemused/?e=<id>&v=<võti>). Esimesel avamisel
// vahetab middleware võtme küpsise vastu. Võtmest hoitakse D1-s ainult räsi; volitus kehtib
// kuni `kuni` kuupäevani (Tallinna aja järgi) või tühistamiseni.
const VOLITUS = "vus_vol";
const tallinnaPaev = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Tallinn" }).format(new Date());

export async function kontrolliVolitus(env, etappId, voti) {
  if (!env.VUS_DB || !etappId || !voti) return null;
  const r = await env.VUS_DB.prepare("SELECT andmed FROM etapid WHERE id = ?").bind(String(etappId)).first().catch(() => null);
  if (!r) return null;
  const e = JSON.parse(r.andmed);
  const rasi = await sha256hex(voti);
  const v = (e.volitused || []).find((x) => !x.tuhistatud && safeEqual(x.rasi, rasi));
  if (!v || v.kuni < tallinnaPaev()) return null;
  return { nimi: v.nimi, roll: "sisestaja", etapp: e.id, kuni: v.kuni };
}

export function volitusKypsis(etappId, voti, url) {
  const turvaline = new URL(url).protocol === "https:" ? "; Secure" : "";
  return `${VOLITUS}=${encodeURIComponent(etappId)}.${voti}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${31 * 86400}${turvaline}`;
}
export const kustutaVolitus = (url) =>
  `${VOLITUS}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${new URL(url).protocol === "https:" ? "; Secure" : ""}`;

async function volitatu(request, env) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${VOLITUS}=([^;]+)`));
  if (!m) return null;
  const i = m[1].lastIndexOf(".");
  if (i < 1) return null;
  return kontrolliVolitus(env, decodeURIComponent(m[1].slice(0, i)), m[1].slice(i + 1));
}

// Sisseloginud kasutaja {nimi, roll} või null (sisestaja puhul ka etapp).
export async function kasutaja(request, env) {
  return (await kypsiseKasutaja(request, env)) || (await accessKasutaja(request, env)) || (await volitatu(request, env));
}

export function leiaParooliga(env, parool) {
  return kasutajad(env).find((k) => safeEqual(k.parool, parool)) || null;
}

// ---------- sisselogimise leht ----------

const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function sisselogimisLeht({ teade = "" } = {}) {
  return `<!doctype html>
<html lang="et"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sisene · VÜS registreerimine</title>
<link rel="stylesheet" href="/style.css">
<style>
  .sisene { max-width: 420px; margin: 12vh auto 0; padding: 0 16px; }
  .sisene h1 { font-size: 2rem; margin: 6px 0 12px; }
  .sisene form { display: grid; gap: 12px; margin-top: 18px; }
  .sisene input { font: inherit; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border, #3d4136); background: var(--surface, #1b1e18); color: inherit; }
  .sisene button { font: inherit; font-weight: 600; padding: 12px 18px; border: 0; border-radius: 999px; background: var(--accent, #d3fc67); color: var(--on-accent, #1c2510); cursor: pointer; }
  .sisene .viga { color: #ff8a7a; min-height: 1.4em; margin: 0; }
  .sisene .silt { font-family: "JetBrains Mono", monospace; font-size: .8rem; letter-spacing: .06em; text-transform: uppercase; color: var(--accent, #d3fc67); }
</style>
</head><body>
<main class="sisene">
  <p class="silt">VÜS · etapile registreerimine</p>
  <h1>Sisene</h1>
  <p>Süsteem on testimisel ja ainult kutsutud inimestele.</p>
  <form id="f">
    <label for="p">Parool</label>
    <input id="p" type="password" autocomplete="current-password" required autofocus>
    <button type="submit">Sisene</button>
    <p class="viga" id="v" role="status">${html(teade)}</p>
  </form>
</main>
<script>
document.getElementById("f").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const v = document.getElementById("v");
  v.textContent = "";
  try {
    const r = await fetch("/api/vus/sisene", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ parool: document.getElementById("p").value }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) location.reload();
    else v.textContent = j.viga || "Sisenemine ebaõnnestus.";
  } catch (e) { v.textContent = "Võrguviga. Proovi uuesti."; }
});
</script>
</body></html>`;
}

export function seadistamataLeht() {
  return `<!doctype html><html lang="et"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>VÜS · seadistamata</title><link rel="stylesheet" href="/style.css"></head>
<body><main style="max-width:560px;margin:12vh auto 0;padding:0 16px"><h1>Seadistus pooleli</h1>
<p>Andmebaas on ühendatud, aga kasutajaid pole. Lisa Cloudflare'is saladus <code>VUS_KASUTAJAD</code> (vt vus/README.md).</p></main></body></html>`;
}
