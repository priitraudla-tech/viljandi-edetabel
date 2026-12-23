# VÜS registreerimine, loos, ajakava ja tulemused

Mängija registreerub etapile ilma kontota (nimi ja e-post), kinnitab e-posti lingiga ja näeb samalt
isiklikult lingilt oma olekut, loosi ja mänguaegu. Korraldaja loob etapi, haldab osalejaid, loosib
edetabeli järgi, koostab ajakava ja avaldab selle. Ootenimekirja pole: kui kohad on täis, uusi
registreeringuid ei võeta (loobumise järel avaneb koht uuesti).

| Leht | Aadress | Kellele |
|---|---|---|
| Etapid ja registreerumine | `/vus/` (etapp: `/vus/?e=<id>`) | kõik |
| Minu registreering | `/vus/minu/?t=<isiklik võti>` | mängija, link tuleb e-postiga |
| Korraldaja töölaud | `/vus/haldus/` | haldur muudab, vaataja vaatab |
| Tulemuste sisestamine | `/vus/tulemused/?e=<id>` | haldur sisestab etapi ajal (telefonis) |

## Lukk ja rollid

Päris režiimis on **kogu `/vus/` parooli taga**, kuni `VUS_AVALIK=1` (testifaas). Lukk kaitseb ka
staatilisi faile (`functions/vus/_middleware.js`) ja kõiki API toiminguid.

| Roll | Õigus |
|---|---|
| `peakorraldaja` | kõik halduri õigused + etapi tüüp (tavaetapp / maakonna MV / Masters) ja punktide kordaja |
| `haldur` | etapid, osalejad, loos, ajakava, avaldamine, tulemused, etapi lõpetamine |
| `vaataja` | näeb kõike, sh osalejate kontakte; muuta ei saa (nupud peidus, server vastab 403) |
| sisestaja (volitus) | ainult ühe etapi tulemuste sisestamine ja parandamine lingiga, parooli pole (vt allpool) |

Kasutajad on saladuses `VUS_KASUTAJAD`, üks inimene rea kohta (parool vähemalt 8 märki, igaühel erinev;
paroolis võivad olla ka `;` ja `|`). Pane sama väärtus nii Production kui Preview keskkonda:

```
Priit Raudla | haldur | pikk-juhuslik-parool-1
Priit Pihl | peakorraldaja | pikk-juhuslik-parool-2
Kolmas Inimene | vaataja | pikk-juhuslik-parool-3
```

Sisselogimine kehtib 30 päeva (HttpOnly küpsis, allkirjastatud selle inimese parooliga). Parooli
vahetus logib välja ainult selle inimese. Rolli muutus (näiteks Pihl → `haldur`) kehtib kohe.
10 vale katset 15 minuti jooksul samalt IP-lt → 15 min paus.

Kui registreerimine avatakse kõigile, pane `VUS_AVALIK=1`: avalikud lehed lähevad lahti, haldus jääb
parooli taha ja pealehtede menüüsse ilmub „04 Etapid“. Enne seda proovi läbi kutse saatmine (vt „Kirjad korraldaja postkastist“).

### Volitus: tulemuste sisestaja

Haldur saab lasta tulemusi sisestada inimesel, kellel parooli pole (näiteks kohtunik või korraldaja
abiline). Tulemuste lehel → **Sisestajad** → nimi ja kehtivuse lõpp → **Loo link** → saada link.

- Link avab ainult selle etapi tulemuste sisestamise. Loosi, ajakava, osalejate kontakte, Exceli koondit,
  lõpetamist ega tagasivõtmist volitatu ei näe ega muuda (server kontrollib toimingut ja etappi).
- Vaikimisi kehtib etapi päev ja järgmine päev, kõige rohkem 30 päeva ette. Haldur saab volituse kohe
  tühistada; tühistatud või aegunud link annab vea.
- Link näidatakse ainult loomisel. Andmebaasis on ainult võtme SHA-256 räsi. Brauseris jääb volitus
  HttpOnly küpsisesse (`vus_vol`), link ise aadressiribale ei jää.
- Iga sisestus läheb logisse volitatu nimega.

## Kuidas mängija registreerub

Paroole ega kontosid mängijatel pole. Iga registreeringu juures on isiklik link (`/vus/minu/?t=…`).

| Olukord | Mida mängija teeb | Tulemus |
|---|---|---|
| On nimekirjas, sai kutse | avab lingi, vajutab „Tulen“ või „Ei tule“ | kirjas, nimi on kohe edetabeli kujul |
| On nimekirjas, kutse kadus | kirjutab etapi lehel ainult e-posti | saab uue lingi (ka siis, kui teda polnud veel kutsutud) |
| Uus mängija | täidab vormi, avab kinnituskirja lingi | kirjas; linnukesega läheb ka nimekirja |
| Nimekirjas, aga uus e-post | täidab vormi, avab lingi | olek „Ootab halduri kinnitust“ |

- **Nime sidumine:** nimi on võti edetabeliga. Sama e-post ja kuni ühetäheline erinevus nimes (täpitähed ja
  sõnade järjekord ei loe) → võetakse nimekirja nimekuju. Vorm ja haldus pakuvad lähima edetabeli nime
  (`nimed.js`). Ühel e-postil võib olla mitu pereliiget, igaühel on oma link.
- **Lingi avamine kutset ei kinnita,** selleks on nupp: meilifiltrid avavad linke ka ise.
- Varem saadetud lingid jäävad kehtima (viimased 8). Kui haldur parandab e-posti, vanad lingid tühistuvad.

### Mängijate nimekiri ja kutsed (haldus)

1. **Mängijate nimekiri** → „Lisa mängijaid“ → kleebi Exceli read või meiliprogrammi aadressirida → „Vaata üle“
   → „Salvesta“. Nimekiri on ainult D1-s (tabel `mangijad`), mitte GitHubis.
2. Ava etapi registreerimine → „Osalejad“ → **Saada kutsed**. Hiljem **Tuleta meelde** neile, kes pole vastanud
   (mitte sagedamini kui kord tunnis).
3. Iga kutse lõpus on lahkumise link. Lahkunut import tagasi ei too ja haldur tema kutseid sisse ei lülita;
   tagasi tuleb ta ise, registreerumisvormi linnukesega.

### Kirjad korraldaja postkastist (vaikimisi)

Kui `RESEND_API_KEY` või `VUS_FROM` puudub, siis süsteem ise kirju ei saada. Ta koostab iga kirja valmis ja
korraldaja saadab selle oma meiliprogrammist, näiteks Hotmailist. Domeeni ega välist teenust pole vaja.

1. **Saada kutsed** (või „Osalejad“ → **Saada kirjad**) avab akna, kus kirjad on järjest: saaja, teema, tekst, isiklik link.
2. **Ava meiliprogrammis** avab valmis kirja, vajuta seal „Saada“. **Ava Outlookis (veeb)** täidab saaja ja
   teema, tekst on lõikelaual (Ctrl+V): Outlooki veeb kaotab aadressilt tulnud teksti reavahetused.
3. Tagasi aknas vajuta **Saatsin ära, järgmine**. Alles siis läheb kiri saadetuks. Pooleli jäänud kirjad
   ootavad „Osalejad“ lehel edasi.
4. Pärast avaldamist saab ajakava saata ühe kirjaga kõigile (pimekoopia); isiklikke linke selles pole.

Avaliku vormi täitnu kinnituskiri ja kadunud lingi soov jäävad samuti ootele. Link tekib alles kirja koostamisel.

Microsoft Graphi kaudu Hotmailist automaatselt ei saadeta: alates 16.11.2026 võtab see erakontode kirjad vastu,
aga ei toimeta neid kohale (https://learn.microsoft.com/en-us/answers/questions/6097999/).

Kui Resend on seadistatud, lähevad kirjad ise, hulgikutsega (kuni 100 korraga). Tasuta plaani piir on 100 kirja päevas.

### Kui midagi ei tööta

| Rike | Varuvariant |
|---|---|
| Meiliprogramm ei avane | „Ava Outlookis (veeb)“ või „Kopeeri tekst“ ja saada SMS-i või Messengeriga |
| Kiri ei läinud teele (Resend) | osaleja real on viga kirjas; „Saada kiri uuesti“ või „Kopeeri link“ ja saada SMS-iga |
| Kiri läks, aga mängija ei leia | rämpspost; etapi lehel e-postiga uus link; „Kopeeri link“ |
| Mängija ei saa netti | haldur lisab ta telefoni teel („Lisa osaleja“) või vajutab „Märgi: tuleb“ |
| Vale nimi või e-post | „Muuda andmeid“; nimi vahetub ka loosis ja tulemustes |
| Loobub pärast tähtaega | helistab, haldur muudab oleku „Loobunud“ |
| Leht ei tööta etapi päeval | eelmisel õhtul alla laaditud Exceli koond |
| Andmed läksid katki | D1 Time Travel: taastamine 7 päeva (tasuta plaan) või 30 päeva tagant |

Süsteem näeb, kas Resend võttis kirja vastu. Seda, kas kiri jõudis postkasti, ta ei näe (vt Resendi töölaud).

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

## Tulemused ja etapi lõpetamine

- **Sisestamine** (`/vus/tulemused/`): mängud on kellaaja ja väljaku järjekorras. Puuduta võitjat,
  kirjuta skoor võitja vaatest (`6-4 6-3`, `7-6(5) 6-4`, `6-4 3-6 10-8`, `w/o`, `4-1 ret.`), Enter.
  Kaotaja vaatest skoori puhul pakub leht pööramist või teist võitjat. Tulemusi saab sisestada ainult
  avaldatud loosile; pärast esimest tulemust loosi enam muuta ei saa (ajakava saab).
- **Kahvel täitub ise:** grupikohad („A1“) ja väljamängude osalised selguvad tulemuste järgi. Kui
  muudatus muudaks juba mängitud järgmise mängu osalisi, keelatakse see (409): kustuta enne see tulemus.
- **Viigireegel grupis** (`tulemused.js`, `jarjesta`): võidud → kahe võrdse vahel omavaheline mäng →
  kolme ja enama vahel omavaheliste mängude võidud, siis omavaheliste mängude geimide vahe → asetus.
  Tiebreak'i punkte sulgudes ei loeta, otsustav supertiebreak (10-8) loeb ühe geimina. Tabeli all on
  kirjas, mis järjestuse otsustas.
- **Punktid:** 100, 70, 50, 40, 30, 26, 23, 21, 19, 17, 16, 15, 14, 13, 12, edasi 1 võrra vähem.
  Jagatud koht saab kohtade keskmise, ümardatud üles (5.–6. → 28). Kordaja tuleb etapi tüübist
  (maakonna MV ×2), peakorraldaja saab seda muuta.
- **Lõpetamine:** kui kõik mängud on mängitud, kirjutab „Lõpeta etapp“ faili
  `data/turniirid/<kuupäev>.json` (sama vorming mis käsitsi tehtud turniiridel) ja uuendab
  `data/turniirid/index.json`. Leht kuvab etapi turniiritabelis. Käsitsi tehtud faili üle ei kirjutata.
  Selleks on Production keskkonnas vaja `GITHUB_TOKEN` (kirjutusõigusega hoidlasse) ja
  `VUS_GITHUB_REF=main`. Ilma nendeta (näiteks Preview) annab lõpetamine faili allalaadimiseks.
- **Exceli koond** (vahekaart „Lõpp ja punktid“): kodulehe kujundusega .xlsx lehtedega Kokkuvõte
  (etapi andmed, lõppjärjestus, punktid), Mängud (kell, väljak, skoor, kes ja millal sisestas),
  Grupid (tabelid ja viigireegli selgitus), Osalejad (kontaktid, makse, olek) ja Logi. Fail tehakse
  brauseris (`excel.js` + `vendor/exceljs.min.js`, ExcelJS 4.4.0, MIT); teek laetakse alles nupuvajutusel.
  Trükkimisel on värvid välja lülitatud (must-valge), lehed mahuvad laiuselt lehele.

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
| `nimed.js` | nimede võrdlus, lähim edetabeli nimi, kleebitud nimekirja lugemine |
| `kirjad.js` | kirja aken: valmis kiri korraldaja meiliprogrammi |
| `mangijadLeht.js` | halduse mängijate nimekiri |
| `../etapid-link.js` | menüüpunkt „Etapid“ pealehtedel, ilmub kui `VUS_AVALIK=1` |
| `pood.js` | režiimi valik, demo andmed ja demo-postkast |
| `sessioon.js` | serveri pool: kasutajad, rollid, sisselogimise küpsis, sisselogimise leht |
| `tulemused.js` | skoor, viigireegel, grupitabelid, lõppjärjestus, punktid, turniirifail |
| `github.js` | etapi turniirifaili kirjutamine hoidlasse (ainult server) |
| `excel.js`, `vendor/exceljs.min.js` | Exceli koond (brauseris) |
| `ui.js`, `avalik.js`, `minu.js`, `haldus.js`, `tulemusteLeht.js` | lehed |
| `vus.css` | lisastiil (põhistiil `../style.css`) |
| `../functions/api/vus/[[path]].js` | Cloudflare Pages Function: D1, Resend, Turnstile, sisselogimine, õigused |
| `../functions/vus/_middleware.js` | lukk `/vus/*` lehtedele |
| `../scripts/test_vus.mjs` | testid: `node scripts/test_vus.mjs` (API test kasutab Node'i SQLite'i) |

Isikuandmed: e-post, telefon ja märkus on ainult D1-s, mitte avalikus GitHubi hoidlas. Isikliku lingi
võtmest hoitakse ainult SHA-256 räsi. Registreeringu kontaktandmed kustuvad 60 päeva pärast etappi (töölaua avamisel). Mängijate nimekirja
kontaktid püsivad, kuni mängija lahkub või haldur ta kustutab.

## Päris režiimi seadistus (Cloudflare'i töölaual, ühekordne)

1. **Andmebaas.** Storage & Databases → D1 → Create database, nimi näiteks `vus`.
   Tabelid luuakse esimesel päringul ise.
2. **Sidumine.** Workers & Pages → `viljandi-edetabel` → Settings → Bindings → Add → D1 database:
   muutuja nimi `VUS_DB`, andmebaas `vus`. Tee seda nii Production kui Preview keskkonnale.
3. **Kasutajad.** Settings → Variables and Secrets → Add → tüüp **Secret**, nimi `VUS_KASUTAJAD`,
   väärtus nagu ülal („Lukk ja rollid“). Samuti nii Production kui Preview keskkonnale.
4. **Uus deploy** (või push), et sidumine jõustuks. Nüüd töötab päris režiim; kirjad saadab
   korraldaja oma postkastist, kinnituslink näidatakse sisseloginud kasutajale ka ekraanil. Avalikule külastajale linki ekraanil ei näidata.

Valikulised sammud:

5. **Automaatsed kirjad (Resend).** Ainult siis, kui on oma domeen. Loo konto resend.com-is, lisa saatja domeen (näiteks `kiri.sinudomeen.ee`; domeen peab olema oma, `pages.dev` ei sobi) ja
   lisa domeeni DNS-i Resendi antud kirjed. Seejärel muutujad `RESEND_API_KEY` (Secret) ja
   `VUS_FROM` (näiteks `VÜS <vus@kiri.sinudomeen.ee>`), soovi korral `VUS_REPLY_TO`.
   Kui ka pärast seda on vaja linki ekraanil näha, pane `VUS_TESTREZIIM=1`.
6. **Robotitõrje (Turnstile).** Turnstile → Add widget, hostiks `viljandi-edetabel.pages.dev`.
   Muutujad `TURNSTILE_SITEKEY` ja `TURNSTILE_SECRET` (Secret).
7. **Sisselogimine e-posti koodiga (Cloudflare Access)** paroolide kõrvale. Zero Trust → Access →
   Applications → Self-hosted: rakendus teedele `/vus*` ja `/api/vus*`, poliitika „Emails“.
   Muutujad `VUS_ACCESS_TEAM` (näiteks `nimi.cloudflareaccess.com`), `VUS_ACCESS_AUD` (rakenduse
   Application Audience tag), `VUS_PEAKORRALDAJAD`, `VUS_ADMINS` (halduri aadressid) ja `VUS_VAATAJAD`
   (vaatajate aadressid).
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

Väljalangemisel mängivad veerandfinaalide kaotajad vaikimisi kohtadele 5.–8. (poolfinaalid, 5. ja 7. koha
mäng, kuni 4 mängu). Loosimisel saab selle linnukesega välja lülitada: siis jagavad nad 5.–8. kohta (25 p).
Varasemate ringide kaotajad jagavad kohti alati (näiteks 9.–13. → 16 p).

Asetus tuleb edetabelist loosimise hetkel, gruppidesse „maona“ (1→A, 2→B, 3→C, 4→C …), uued mängijad
viimaseks seemnega loosi järgi. Sama seemnega loos on alati sama.
