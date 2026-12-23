// Cloudflare Pages Function: VÜS registreerimine ja turniir.
// Route: /api/vus/<toiming>   (GET /api/vus/olek, ülejäänud POST JSON)
//
// Ilma D1 sidumiseta (VUS_DB) vastab ainult /olek → {mode:"demo"} ja lehed töötavad
// brauseri demona. Seadistus: vus/README.md.
//
// Sidumine:  VUS_DB (D1)
// Muutujad:  VUS_KASUTAJAD                kasutajad ja rollid (vt vus/sessioon.js), saladus
//            VUS_AVALIK=1                 ava avalikud lehed ja registreerimine kõigile
//            VUS_ACCESS_TEAM, VUS_ACCESS_AUD  Cloudflare Access (valikuline), VUS_ADMINS / VUS_VAATAJAD
//            RESEND_API_KEY, VUS_FROM     kirjade saatmine (Resend); VUS_REPLY_TO valikuline
//            TURNSTILE_SITEKEY, TURNSTILE_SECRET  robotitõrje registreerimisvormil
//            GITHUB_TOKEN + VUS_GITHUB_REF  etapi tulemused hoidlasse (ainult Production, vt vus/github.js)
//            VUS_TESTREZIIM=1             näita kinnituslinki vastuses ka siis, kui kirjad lähevad välja

import { github } from "../../../vus/github.js";
import { kaivita, tallinnaAeg } from "../../../vus/teenus.js";
import { kasutaja, lukus, avalik, leiaParooliga, looKypsis, kustutaKypsis, kustutaVolitus } from "../../../vus/sessioon.js";

const MAX_KEHA = 60000;
const SISENEMISE_AKEN = 15 * 60e3;
const SISENEMISE_PIIR = 10;

const vastus = (andmed, status = 200, lisa = {}) =>
  new Response(JSON.stringify(andmed), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...lisa },
  });

// ---------- D1 ----------

const SKEEMA = [
  "CREATE TABLE IF NOT EXISTS etapid (id TEXT PRIMARY KEY, kuupaev TEXT NOT NULL, andmed TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS registreeringud (id TEXT PRIMARY KEY, etapp_id TEXT NOT NULL, token_rasi TEXT, andmed TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS reg_etapp ON registreeringud (etapp_id)",
  "CREATE INDEX IF NOT EXISTS reg_token ON registreeringud (token_rasi)",
  "CREATE TABLE IF NOT EXISTS mangijad (id TEXT PRIMARY KEY, andmed TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sisenemised (ip TEXT NOT NULL, aeg INTEGER NOT NULL)",
];
const skeemOlemas = new WeakSet();

export class D1Repo {
  constructor(db) {
    this.db = db;
  }
  async valmis() {
    if (skeemOlemas.has(this.db)) return;
    await this.db.batch(SKEEMA.map((s) => this.db.prepare(s)));
    skeemOlemas.add(this.db);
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
    const r = (await this.db.prepare("SELECT andmed FROM registreeringud WHERE token_rasi = ?").bind(rasi).first())
      // Varem saadetud link: räsi on kirje sees (vanadRasid).
      || (await this.db.prepare("SELECT andmed FROM registreeringud WHERE instr(andmed, ?) > 0").bind(`"${rasi}"`).first());
    return r ? JSON.parse(r.andmed) : null;
  }
  async salvestaReg(r) {
    await this.db
      .prepare("INSERT INTO registreeringud (id, etapp_id, token_rasi, andmed) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET etapp_id = excluded.etapp_id, token_rasi = excluded.token_rasi, andmed = excluded.andmed")
      .bind(r.id, r.etappId, r.tokenRasi || null, JSON.stringify(r))
      .run();
  }
  // Mitu kirjet ühe päringuga: tasuta plaanil on 50 päringut käivituse kohta.
  async salvestaRegid(list) {
    await this.db
      .prepare("INSERT INTO registreeringud (id, etapp_id, token_rasi, andmed) SELECT json_extract(value, '$.id'), json_extract(value, '$.etappId'), json_extract(value, '$.tokenRasi'), value FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET etapp_id = excluded.etapp_id, token_rasi = excluded.token_rasi, andmed = excluded.andmed")
      .bind(JSON.stringify(list))
      .run();
  }
  async mangijad() {
    const { results } = await this.db.prepare("SELECT andmed FROM mangijad").all();
    return results.map((r) => JSON.parse(r.andmed));
  }
  async salvestaMangijad(list) {
    await this.db
      .prepare("INSERT INTO mangijad (id, andmed) SELECT json_extract(value, '$.id'), value FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET andmed = excluded.andmed")
      .bind(JSON.stringify(list))
      .run();
  }
  async kustutaMangija(id) {
    await this.db.prepare("DELETE FROM mangijad WHERE id = ?").bind(String(id || "")).run();
  }
  async kustutaReg(id) {
    await this.db.prepare("DELETE FROM registreeringud WHERE id = ?").bind(id).run();
  }
  // Ebaõnnestunud sisenemised IP kaupa (paroolide äraarvamise pidurdamiseks).
  async valesidLiiga(ip) {
    const piir = Date.now() - SISENEMISE_AKEN;
    await this.db.prepare("DELETE FROM sisenemised WHERE aeg < ?").bind(piir).run();
    const r = await this.db.prepare("SELECT COUNT(*) AS n FROM sisenemised WHERE ip = ?").bind(ip).first();
    return (r?.n || 0) >= SISENEMISE_PIIR;
  }
  async margiVale(ip) {
    await this.db.prepare("INSERT INTO sisenemised (ip, aeg) VALUES (?, ?)").bind(ip, Date.now()).run();
  }
}

// ---------- kirjad ----------

// Vastus on iga kirja kohta {} või { viga }. Haldur näeb viga osaleja real.
function saatja(env) {
  if (!env.RESEND_API_KEY || !env.VUS_FROM) {
    const pole = { viga: "kirjade saatmine pole seadistatud" };
    return { saada: async () => pole, saadaKoik: async (kirjad) => kirjad.map(() => pole), testreziim: true };
  }
  const sisu = (kiri) => ({
    from: env.VUS_FROM,
    to: [kiri.kellele],
    subject: kiri.teema,
    text: kiri.tekst,
    ...(env.VUS_REPLY_TO ? { reply_to: env.VUS_REPLY_TO } : {}),
  });
  const postita = async (tee, keha) => {
    try {
      const r = await fetch(`https://api.resend.com/${tee}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify(keha),
      });
      if (r.ok) return {};
      const j = await r.json().catch(() => ({}));
      console.log("Resend viga", r.status, j.name || "");
      return { status: r.status, viga: r.status === 429 ? "kirjade päeva- või kuupiir on täis" : `Resend ${r.status}: ${j.message || "tundmatu viga"}` };
    } catch (e) {
      return { status: 0, viga: "Resend ei vastanud" };
    }
  };
  // Üks vigane aadress lükkab tagasi terve hulgikutse. Siis poolitatakse, kuni vigane jääb üksi.
  let katseid = 0;
  const hulk = async (kirjad) => {
    katseid++;
    const v = await postita("emails/batch", kirjad.map(sisu));
    if (!v.viga || kirjad.length === 1 || ![400, 422].includes(v.status) || katseid > 20) return kirjad.map(() => v);
    const pool = Math.ceil(kirjad.length / 2);
    return [...(await hulk(kirjad.slice(0, pool))), ...(await hulk(kirjad.slice(pool)))];
  };
  return {
    testreziim: env.VUS_TESTREZIIM === "1",
    saada: (kiri) => postita("emails", sisu(kiri)),
    saadaKoik: async (kirjad) => {
      const valja = [];
      for (let i = 0; i < kirjad.length; i += 100) valja.push(...(await hulk(kirjad.slice(i, i + 100))));
      return valja;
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

async function sisene(request, env, andmed) {
  const ip = request.headers.get("cf-connecting-ip") || "tundmatu";
  const repo = env.VUS_DB ? new D1Repo(env.VUS_DB) : null;
  if (repo) {
    await repo.valmis();
    if (await repo.valesidLiiga(ip)) return vastus({ viga: "Liiga palju katseid. Proovi 15 minuti pärast." }, 429);
  }
  const k = leiaParooliga(env, andmed.parool);
  if (!k) {
    if (repo) await repo.margiVale(ip);
    await new Promise((r) => setTimeout(r, 400));
    return vastus({ viga: "Vale parool." }, 401);
  }
  return vastus({ ok: true, kasutaja: { nimi: k.nimi, roll: k.roll } }, 200, {
    "set-cookie": await looKypsis(env, k, request.url),
  });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const toiming = [].concat(params.path || [])[0] || "";
  const keegi = await kasutaja(request, env).catch(() => null);

  if (toiming === "olek") {
    if (!env.VUS_DB) return vastus({ mode: "demo" });
    return vastus({
      mode: "live",
      turnstile: env.TURNSTILE_SITEKEY || null,
      avalik: avalik(env),
      kasutaja: keegi,
    });
  }
  if (request.method !== "POST") return vastus({ viga: "Kasuta POST-päringut." }, 405);
  const paritolu = request.headers.get("origin");
  if (paritolu && paritolu !== new URL(request.url).origin) return vastus({ viga: "Keelatud päritolu." }, 403);

  const toores = await request.text();
  if (toores.length > MAX_KEHA) return vastus({ viga: "Päring on liiga suur." }, 413);
  let andmed;
  try {
    andmed = toores ? JSON.parse(toores) : {};
  } catch (e) {
    return vastus({ viga: "Vigane JSON." }, 400);
  }

  if (toiming === "sisene") return sisene(request, env, andmed);
  if (toiming === "valju") {
    const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    h.append("set-cookie", kustutaKypsis(request.url));
    h.append("set-cookie", kustutaVolitus(request.url));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
  }

  if (!env.VUS_DB) return vastus({ viga: "Registreerimise andmebaas pole seadistatud.", mode: "demo" }, 503);
  if (lukus(env) && !keegi) return vastus({ viga: "Logi sisse." }, 401);

  if (toiming === "registreeru" && !(await turnstileKorras(env, andmed.turnstile, request.headers.get("cf-connecting-ip"))))
    return vastus({ viga: "Robotikontroll ebaõnnestus. Proovi uuesti." }, 400);

  const repo = new D1Repo(env.VUS_DB);
  await repo.valmis();
  const kirjad = saatja(env);
  const ctx = {
    repo,
    base: new URL(request.url).origin,
    nyyd: () => tallinnaAeg(),
    // Isiklik link ekraanil ainult sisseloginud testijale, mitte avalikule külastajale.
    testreziim: kirjad.testreziim && !!keegi && keegi.roll !== "sisestaja",
    saada: kirjad.saada,
    saadaKoik: kirjad.saadaKoik,
    kasutaja: keegi,
    github: github(env),
  };
  try {
    return vastus(await kaivita(ctx, toiming, andmed, keegi?.roll || null));
  } catch (e) {
    if (e.kood) return vastus({ viga: e.message, ...(e.andmed || {}) }, e.kood);
    console.log("VÜS viga", toiming, e && e.stack);
    return vastus({ viga: "Serveri viga. Proovi hetke pärast uuesti." }, 500);
  }
}
