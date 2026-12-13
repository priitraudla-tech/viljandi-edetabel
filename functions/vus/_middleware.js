// Lukk /vus/* lehtedele (Cloudflare Pages Functions middleware).
// Kuni VUS_AVALIK=1, näeb lehti ainult sisseloginud kasutaja. Pärast seda on
// avalikud lehed lahti ja parooli küsitakse ainult /vus/haldus/ ja /vus/tulemused/ jaoks.
// Ilma D1 ja kasutajateta (näiteks eelvaates) on lehed lahti ja töötavad demona.

import {
  kasutaja, lukus, avalik, seadistamata, sisselogimisLeht, seadistamataLeht, kontrolliVolitus, volitusKypsis,
} from "../../vus/sessioon.js";

const leht = (sisu, status) =>
  new Response(sisu, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const tee = url.pathname;
  // Volituslink: võti vahetatakse küpsise vastu ja aadressilt eemaldatakse.
  if (/^\/vus\/tulemused(\/|$)/.test(tee) && url.searchParams.get("v") && env.VUS_DB) {
    const id = url.searchParams.get("e"), voti = url.searchParams.get("v");
    if (!(await kontrolliVolitus(env, id, voti)))
      return leht(sisselogimisLeht({ teade: "Volituslink on aegunud või tühistatud. Küsi haldurilt uus." }), 403);
    url.searchParams.delete("v");
    return new Response(null, { status: 303, headers: { location: url.pathname + url.search, "set-cookie": volitusKypsis(id, voti, request.url), "cache-control": "no-store" } });
  }
  const haldus = /^\/vus\/(haldus|tulemused)(\/|$)/.test(tee);
  const vajabLukku = lukus(env) || (avalik(env) && haldus && !!env.VUS_DB);
  if (!vajabLukku) return next();
  if (seadistamata(env)) return leht(seadistamataLeht(), 503);
  const k = await kasutaja(request, env);
  // Volitatud sisestaja pääseb ainult tulemuste lehele (ja selle failidele).
  const sobib = k && !(k.roll === "sisestaja" && /^\/vus\/(haldus|minu)(\/|$)/.test(tee));
  if (sobib) {
    const vastus = await next();
    const uus = new Response(vastus.body, vastus);
    uus.headers.set("cache-control", "no-store");
    uus.headers.set("x-robots-tag", "noindex, nofollow");
    return uus;
  }
  return leht(sisselogimisLeht(), 401);
}
