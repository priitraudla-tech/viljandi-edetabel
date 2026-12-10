// Cloudflare Pages Function: VÜS registreerimine ja turniir.
// Route: /api/vus/<toiming>   (GET /api/vus/olek, ülejäänud POST JSON)
//
// Ilma D1 sidumiseta (VUS_DB) vastab ainult /olek → {mode:"demo"} ja lehed töötavad
// brauseri demona. Seadistus: vus/README.md.
//
// Sidumine:  VUS_DB (D1)
// Muutujad:  VUS_ADMIN_PASSWORD           korraldaja parool (kui Cloudflare Accessi pole)
//            VUS_ACCESS_TEAM, VUS_ACCESS_AUD  Cloudflare Access (e-posti kood), VUS_ADMINS = lubatud aadressid
//            RESEND_API_KEY, VUS_FROM     kirjade saatmine (Resend); VUS_REPLY_TO valikuline
//            TURNSTILE_SITEKEY, TURNSTILE_SECRET  robotitõrje registreerimisvormil
//            VUS_TESTREZIIM=1             näita kinnituslinki vastuses ka siis, kui kirjad lähevad välja

import { kaivita, tallinnaAeg } from "../../../vus/teenus.js";

const MAX_KEHA = 20000;

const vastus = (andmed, status = 200) =>
  new Response(JSON.stringify(andmed), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function safeEqual(a, b) {
  const ea = new TextEncoder().encode(String(a || ""));
  const eb = new TextEncoder().encode(String(b || ""));
  if (!ea.length || ea.length !== eb.length) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

// ---------- D1 ----------

const SKEEMA = [
  "CREATE TABLE IF NOT EXISTS etapid (id TEXT PRIMARY KEY, kuupaev TEXT NOT NULL, andmed TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS registreeringud (id TEXT PRIMARY KEY, etapp_id TEXT NOT NULL, token_rasi TEXT, andmed TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS reg_etapp ON registreeringud (etapp_id)",
  "CREATE INDEX IF NOT EXISTS reg_token ON registreeringud (token_rasi)",
];
let skeemOlemas = false;

export class D1Repo {
  constructor(db) {
    this.db = db;
  }
  async valmis() {
    if (skeemOlemas) return;
    await this.db.batch(SKEEMA.map((s) => this.db.prepare(s)));
    skeemOlemas = true;
  }
  async etapid() {
    const { results } = await this.db.prepare("SELECT andmed FROM etapid").all();
    return results.map((r) => JSON.parse(r.andmed));
  }
  async etapp(id) {
    const r = await this.db.prepare("SELECT andmed FROM etapid WHERE id = ?").bind(String(id || "")).first();
    return r ? JSON.parse(r.andmed) : null;
  }
  async salvestaEtapp(e) {
    await this.db
      .prepare("INSERT INTO etapid (id, kuupaev, andmed) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET kuupaev = excluded.kuupaev, andmed = excluded.andmed")
      .bind(e.id, e.kuupaev, JSON.stringify(e))
      .run();
  }
  async kustutaEtapp(id) {
    await this.db.prepare("DELETE FROM etapid WHERE id = ?").bind(id).run();
  }
  async registreeringud(etappId) {
    const { results } = await this.db.prepare("SELECT andmed FROM registreeringud WHERE etapp_id = ?").bind(etappId).all();
    return results.map((r) => JSON.parse(r.andmed));
  }
  async registreering(id) {
    const r = await this.db.prepare("SELECT andmed FROM registreeringud WHERE id = ?").bind(String(id || "")).first();
    return r ? JSON.parse(r.andmed) : null;
  }
  async registreeringRasiga(rasi) {
    const r = await this.db.prepare("SELECT andmed FROM registreeringud WHERE token_rasi = ?").bind(rasi).first();
    return r ? JSON.parse(r.andmed) : null;
  }
  async salvestaReg(r) {
    await this.db
      .prepare("INSERT INTO registreeringud (id, etapp_id, token_rasi, andmed) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET etapp_id = excluded.etapp_id, token_rasi = excluded.token_rasi, andmed = excluded.andmed")
      .bind(r.id, r.etappId, r.tokenRasi || null, JSON.stringify(r))
      .run();
  }
  async kustutaReg(id) {
    await this.db.prepare("DELETE FROM registreeringud WHERE id = ?").bind(id).run();
  }
}

// ---------- korraldaja tuvastamine ----------

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
let votmed = { aeg: 0, list: [] };

// Cloudflare Accessi JWT kontroll (Cf-Access-Jwt-Assertion): allkiri, aud ja aegumine.
async function accessEmail(request, env) {
  const jwt = request.headers.get("cf-access-jwt-assertion");
  if (!jwt || !env.VUS_ACCESS_TEAM || !env.VUS_ACCESS_AUD) return null;
  const [h, p, s] = jwt.split(".");
  if (!h || !p || !s) return null;
  const pais = JSON.parse(new TextDecoder().decode(b64url(h)));
  const sisu = JSON.parse(new TextDecoder().decode(b64url(p)));
  if (Date.now() - votmed.aeg > 3600e3) {
    const r = await fetch(`https://${env.VUS_ACCESS_TEAM}/cdn-cgi/access/certs`);
    votmed = { aeg: Date.now(), list: (await r.json()).keys || [] };
  }
  const jwk = votmed.list.find((k) => k.kid === pais.kid);
  if (!jwk) return null;
  const voti = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const oige = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", voti, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  const aud = Array.isArray(sisu.aud) ? sisu.aud : [sisu.aud];
  if (!oige || !aud.includes(env.VUS_ACCESS_AUD) || sisu.exp * 1000 < Date.now()) return null;
  return String(sisu.email || "").toLowerCase();
}

async function onHaldur(request, env) {
  const email = await accessEmail(request, env).catch(() => null);
  if (email) {
    const lubatud = String(env.VUS_ADMINS || "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
    if (!lubatud.length || lubatud.includes(email)) return true;
  }
  return !!env.VUS_ADMIN_PASSWORD && safeEqual(request.headers.get("x-vus-parool"), env.VUS_ADMIN_PASSWORD);
}

// ---------- kirjad ----------

function saatja(env) {
  if (!env.RESEND_API_KEY || !env.VUS_FROM) return { saada: async () => {}, testreziim: true };
  return {
    testreziim: env.VUS_TESTREZIIM === "1",
    saada: async (kiri) => {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: env.VUS_FROM,
          to: [kiri.kellele],
          subject: kiri.teema,
          text: kiri.tekst,
          ...(env.VUS_REPLY_TO ? { reply_to: env.VUS_REPLY_TO } : {}),
        }),
      });
      if (!r.ok) console.log("Resend viga", r.status, await r.text());
    },
  };
}

async function turnstileKorras(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", String(token || ""));
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  return !!(await r.json()).success;
}

// ---------- päring ----------

export async function onRequest(context) {
  const { request, env, params } = context;
  const toiming = [].concat(params.path || [])[0] || "";

  if (toiming === "olek") {
    if (!env.VUS_DB) return vastus({ mode: "demo" });
    return vastus({
      mode: "live",
      turnstile: env.TURNSTILE_SITEKEY || null,
      haldus: env.VUS_ACCESS_TEAM ? "access" : env.VUS_ADMIN_PASSWORD ? "parool" : null,
    });
  }
  if (!env.VUS_DB) return vastus({ viga: "Registreerimise andmebaas pole seadistatud.", mode: "demo" }, 503);
  if (request.method !== "POST") return vastus({ viga: "Kasuta POST-päringut." }, 405);

  const toores = await request.text();
  if (toores.length > MAX_KEHA) return vastus({ viga: "Päring on liiga suur." }, 413);
  let andmed;
  try {
    andmed = toores ? JSON.parse(toores) : {};
  } catch (e) {
    return vastus({ viga: "Vigane JSON." }, 400);
  }

  if (toiming === "registreeru" && !(await turnstileKorras(env, andmed.turnstile, request.headers.get("cf-connecting-ip"))))
    return vastus({ viga: "Robotikontroll ebaõnnestus. Proovi uuesti." }, 400);

  const repo = new D1Repo(env.VUS_DB);
  await repo.valmis();
  const kirjad = saatja(env);
  const ctx = {
    repo,
    base: new URL(request.url).origin,
    nyyd: () => tallinnaAeg(),
    testreziim: kirjad.testreziim,
    saada: kirjad.saada,
  };
  try {
    const haldur = toiming.startsWith("h-") ? await onHaldur(request, env) : false;
    return vastus(await kaivita(ctx, toiming, andmed, haldur));
  } catch (e) {
    if (e.kood) return vastus({ viga: e.message }, e.kood);
    console.log("VÜS viga", toiming, e && e.stack);
    return vastus({ viga: "Serveri viga. Proovi hetke pärast uuesti." }, 500);
  }
}
