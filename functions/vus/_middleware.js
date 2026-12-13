// Lukk /vus/* lehtedele (Cloudflare Pages Functions middleware).
// Kuni VUS_AVALIK=1, näeb lehti ainult sisseloginud kasutaja. Pärast seda on
// avalikud lehed lahti ja parooli küsitakse ainult /vus/haldus/ ja /vus/tulemused/ jaoks.
// Ilma D1 ja kasutajateta (näiteks eelvaates) on lehed lahti ja töötavad demona.

import { kasutaja, lukus, avalik, seadistamata, sisselogimisLeht, seadistamataLeht } from "../../vus/sessioon.js";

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
  const tee = new URL(request.url).pathname;
  const haldus = /^\/vus\/(haldus|tulemused)(\/|$)/.test(tee);
  const vajabLukku = lukus(env) || (avalik(env) && haldus && !!env.VUS_DB);
  if (!vajabLukku) return next();
  if (seadistamata(env)) return leht(seadistamataLeht(), 503);
  if (await kasutaja(request, env)) {
    const vastus = await next();
    const uus = new Response(vastus.body, vastus);
    uus.headers.set("cache-control", "no-store");
    uus.headers.set("x-robots-tag", "noindex, nofollow");
    return uus;
  }
  return leht(sisselogimisLeht(), 401);
}
