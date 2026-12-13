// Etapi tulemuste salvestamine hoidlasse (ainult server).
// Kirjutab data/turniirid/<kuupäev>.json ja uuendab data/turniirid/index.json,
// nagu scripts/turniirid_index.py. Push käivitab lehe uue deploy.
//
// Lülitub sisse ainult siis, kui keskkonnas on GITHUB_TOKEN ja VUS_GITHUB_REF
// (nt "main"). Previewsse VUS_GITHUB_REF-i ei panda: eelvaate proov ei kirjuta
// päris andmetesse, vaid annab faili allalaadimiseks.

const b64 = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const unb64 = (s) => {
  const bin = atob(String(s).replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export function github(env, fetchFn = fetch) {
  if (!env.GITHUB_TOKEN || !env.VUS_GITHUB_REF) return null;
  const owner = env.GITHUB_OWNER || "priitraudla-tech";
  const repo = env.GITHUB_REPO || "viljandi-edetabel";
  const ref = env.VUS_GITHUB_REF;
  const api = (tee, init = {}) => fetchFn(`https://api.github.com/repos/${owner}/${repo}/contents/${tee}`, {
    ...init,
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "viljandi-vus",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
  const loe = async (tee) => {
    const r = await api(`${tee}?ref=${encodeURIComponent(ref)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHubi lugemine ebaõnnestus (${r.status}).`);
    const j = await r.json();
    return { sha: j.sha, sisu: unb64(j.content) };
  };
  const kirjuta = async (tee, sisu, sha, sonum) => {
    const r = await api(tee, {
      method: "PUT",
      body: JSON.stringify({ message: sonum, content: b64(sisu), branch: ref, ...(sha ? { sha } : {}) }),
    });
    if (!r.ok) throw new Error(`GitHubi kirjutamine ebaõnnestus (${r.status}).`);
    return (await r.json()).commit?.sha || null;
  };

  return {
    async salvestaTurniir(kuupaev, fail) {
      const tee = `data/turniirid/${kuupaev}.json`;
      const vana = await loe(tee);
      if (vana) {
        let t = {};
        try { t = JSON.parse(vana.sisu).turniir || {}; } catch (e) { /* vigane fail */ }
        // Käsitsi tehtud turniirifaili üle ei kirjutata.
        if (t.tarkvara !== "VÜS süsteem")
          throw Object.assign(new Error(`Fail ${tee} on juba olemas ja tehtud käsitsi. Muuda etapi kuupäeva või kustuta fail hoidlast.`), { kood: 409 });
      }
      const commit = await kirjuta(tee, `${JSON.stringify(fail, null, 2)}\n`, vana?.sha, `data: ${fail.turniir.nimi} tulemused (VÜS süsteem)`);

      const ix = await loe("data/turniirid/index.json");
      let kirjed = [];
      try { kirjed = ix ? JSON.parse(ix.sisu) : []; } catch (e) { kirjed = []; }
      const [y, m, p] = kuupaev.split("-");
      const t = fail.turniir;
      const kirje = {
        date: kuupaev,
        label: t.etapp ? `${t.etapp}. etapp ${p}.${m}.${y}` : t.nimi,
        nimi: t.nimi,
        etapp: t.etapp ?? null,
        osalejaid: (fail.loppjarjestus || []).length,
      };
      kirjed = [...kirjed.filter((k) => k.date !== kuupaev), kirje].sort((a, b) => a.date.localeCompare(b.date));
      await kirjuta("data/turniirid/index.json", `${JSON.stringify(kirjed, null, 2)}\n`, ix?.sha, `data: turniiride indeks (${kuupaev})`);
      return commit;
    },
  };
}
