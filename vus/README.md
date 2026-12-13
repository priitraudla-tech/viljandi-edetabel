# VÜS registreerimine, loos ja ajakava

Mängija registreerub etapile ilma kontota (nimi ja e-post), kinnitab e-posti lingiga ja näeb samalt
isiklikult lingilt oma olekut, loosi ja mänguaegu. Korraldaja loob etapi, haldab osalejaid, loosib
edetabeli järgi, koostab ajakava ja avaldab selle. Ootenimekirja pole: kui kohad on täis, uusi
registreeringuid ei võeta (loobumise järel avaneb koht uuesti).

| Leht | Aadress | Kellele |
|---|---|---|
| Etapid ja registreerumine | `/vus/` (etapp: `/vus/?e=<id>`) | kõik |
| Minu registreering | `/vus/minu/?t=<isiklik võti>` | mängija, link tuleb e-postiga |
| Korraldaja töölaud | `/vus/haldus/` | haldur muudab, vaataja vaatab |

## Lukk ja rollid

Päris režiimis on **kogu `/vus/` parooli taga**, kuni `VUS_AVALIK=1` (testifaas). Lukk kaitseb ka
staatilisi faile (`functions/vus/_middleware.js`) ja kõiki API toiminguid.

| Roll | Õigus |
|---|---|
| `haldur` | kõik: etapid, osalejad, loos, ajakava, avaldamine |
| `vaataja` | näeb kõike, sh osalejate kontakte; muuta ei saa (nupud peidus, server vastab 403) |

Kasutajad on saladuses `VUS_KASUTAJAD`, üks inimene rea kohta (parool vähemalt 8 märki, igaühel erinev;
paroolis võivad olla ka `;` ja `|`). Pane sama väärtus nii Production kui Preview keskkonda:

```
Priit Raudla | haldur | pikk-juhuslik-parool-1
Priit Pihl | vaataja | pikk-juhuslik-parool-2
```

Sisselogimine kehtib 30 päeva (HttpOnly küpsis, allkirjastatud selle inimese parooliga). Parooli
vahetus logib välja ainult selle inimese. Rolli muutus (näiteks Pihl → `haldur`) kehtib kohe.
10 vale katset 15 minuti jooksul samalt IP-lt → 15 min paus.

Kui registreerimine avatakse kõigile, pane `VUS_AVALIK=1`: avalikud lehed lähevad lahti, haldus jääb
parooli taha.

## Käsitsi muutmine ja reeglid

Loosi ja ajakava koostab süsteem automaatselt. Haldur saab seda käsitsi muuta, reeglid kehtivad edasi.

- **Loos:** lohista mängija teise mängija peale (vahetavad) või grupi pealkirjale (tõstab gruppi).
  Telefonis puuduta mängijat ja siis sihtkohta. KO-tabelis saab mängija tõsta ka vabale kohale.
- **Ajakava:** lohista mäng teise lahtrisse. Hõivatud lahtris vahetavad mängud kohad.
- **Lukud (🔒):** käsitsi liigutatud mängija või mäng lukustub. „Loosi uuesti“ (linnukesega) ja
  „Arvuta ülejäänu uuesti“ jätavad lukustatud paika ja paigutavad ülejäänu nende ümber.
- **Reeglid** (`reeglid()` failis `core.js`):
  - *Viga* = võimatu kava: muudatus keelatakse (422) ja vigadega kava ei saa avaldada.
    Näited: grupid erinevad rohkem kui 1 võrra, mängija kahes mängus korraga, kaks mängu ühes lahtris,
    kohamäng enne mängu, millest selle osalised selguvad, mäng ajakavast puudu.
  - *Hoiatus* = lubatud, aga haldur peab kinnitama (409 → kinnitusdialoog), kinnitus läheb logisse.
    Näited: puhkuseta järjestikused mängud, mängija soovitud varaseim aeg, mitu esiasetatut ühes grupis,
    1. ja 2. asetus samas tabelipooles, paaris kaks vaba pääsu.
- **Võta tagasi:** viimased 20 loosi/ajakava seisu. **Logi:** kes, mida ja millal (300 viimast).

## Kaks režiimi

- **Demo** (vaikimisi, kuni andmebaas puudub): kõik töötab brauseris, andmed on ainult selles brauseris
  (localStorage), kirjad lähevad lehe ülaosas olevasse demo-postkasti. Lukku pole. Sobib näitamiseks. Demo sundimiseks lisa aadressile `?demo=1`.
- **Päris** (kui Cloudflare Pagesil on D1 sidumine `VUS_DB`): andmed on D1 andmebaasis, kirjad lähevad
  Resendi kaudu, sisse logitakse parooliga (vt „Lukk ja rollid“).

Leht küsib `/api/vus/olek` ja valib režiimi ise.

## Failid

| Fail | Mis |
|---|---|
| `core.js` | asetus, formaadid, loos, ajakava, kontroll, kalendrifail (ühine brauserile ja serverile) |
| `teenus.js` | toimingud: registreerimine, kinnitus, loobumine, korraldaja toimingud, kirjade tekstid |
| `pood.js` | režiimi valik, demo andmed ja demo-postkast |
| `sessioon.js` | serveri pool: kasutajad, rollid, sisselogimise küpsis, sisselogimise leht |
| `ui.js`, `avalik.js`, `minu.js`, `haldus.js` | lehed |
| `vus.css` | lisastiil (põhistiil `../style.css`) |
| `../functions/api/vus/[[path]].js` | Cloudflare Pages Function: D1, Resend, Turnstile, sisselogimine, õigused |
| `../functions/vus/_middleware.js` | lukk `/vus/*` lehtedele |
| `../scripts/test_vus.mjs` | testid: `node scripts/test_vus.mjs` (API test kasutab Node'i SQLite'i) |

Isikuandmed: e-post, telefon ja märkus on ainult D1-s, mitte avalikus GitHubi hoidlas. Isikliku lingi
võtmest hoitakse ainult SHA-256 räsi. Kontaktandmed kustuvad 60 päeva pärast etappi (töölaua avamisel).

## Päris režiimi seadistus (Cloudflare'i töölaual, ühekordne)

1. **Andmebaas.** Storage & Databases → D1 → Create database, nimi näiteks `vus`.
   Tabelid luuakse esimesel päringul ise.
2. **Sidumine.** Workers & Pages → `viljandi-edetabel` → Settings → Bindings → Add → D1 database:
   muutuja nimi `VUS_DB`, andmebaas `vus`. Tee seda nii Production kui Preview keskkonnale.
3. **Kasutajad.** Settings → Variables and Secrets → Add → tüüp **Secret**, nimi `VUS_KASUTAJAD`,
   väärtus nagu ülal („Lukk ja rollid“). Samuti nii Production kui Preview keskkonnale.
4. **Uus deploy** (või push), et sidumine jõustuks. Nüüd töötab päris režiim; kirju veel ei saadeta,
   kinnituslink näidatakse pärast registreerumist ekraanil (testrežiim).

Valikulised sammud:

5. **E-post (Resend).** Loo konto resend.com-is, lisa saatja domeen (näiteks `vus.fellinrackets.ee`) ja
   lisa domeeni DNS-i Resendi antud kirjed. Seejärel muutujad `RESEND_API_KEY` (Secret) ja
   `VUS_FROM` (näiteks `VÜS <vus@vus.fellinrackets.ee>`), soovi korral `VUS_REPLY_TO`.
   Kui ka pärast seda on vaja linki ekraanil näha, pane `VUS_TESTREZIIM=1`.
6. **Robotitõrje (Turnstile).** Turnstile → Add widget, hostiks `viljandi-edetabel.pages.dev`.
   Muutujad `TURNSTILE_SITEKEY` ja `TURNSTILE_SECRET` (Secret).
7. **Sisselogimine e-posti koodiga (Cloudflare Access)** paroolide kõrvale. Zero Trust → Access →
   Applications → Self-hosted: rakendus teedele `/vus*` ja `/api/vus*`, poliitika „Emails“.
   Muutujad `VUS_ACCESS_TEAM` (näiteks `nimi.cloudflareaccess.com`), `VUS_ACCESS_AUD` (rakenduse
   Application Audience tag), `VUS_ADMINS` (halduri aadressid) ja `VUS_VAATAJAD` (vaatajate aadressid).
   Server kontrollib Accessi allkirja, nii et võltsitud päis õigust ei anna.

Kohalik proov päris režiimis: pane `VUS_KASUTAJAD` faili `.dev.vars` (ei lähe gitti) ja
käivita `npx wrangler pages dev . --d1 VUS_DB`.

## Formaadid

Süsteem pakub formaadi osalejate arvu järgi, korraldaja võib valida teise sobiva.

| Osalejaid | Vaikimisi | Mujal valitav |
|---|---|---|
| 3–5 | üks grupp | väljalangemine (4+), 2 gruppi (5) |
| 6–7 | 2 gruppi + ristpoolfinaalid | üks grupp (6), 3 gruppi (7), väljalangemine |
| 8–9 | 3 gruppi + kohamängud | 2 või 4 gruppi, väljalangemine |
| 10–12 | 4 gruppi + kohamängud | 2 gruppi (10), 3 gruppi, väljalangemine |
| 13+ | väljalangemine (põhitabel, 3. koha mäng) | 3 gruppi (≤ 15), 4 gruppi (≤ 20) |

Asetus tuleb edetabelist loosimise hetkel, gruppidesse „maona“ (1→A, 2→B, 3→C, 4→C …), uued mängijad
viimaseks seemnega loosi järgi. Sama seemnega loos on alati sama.
