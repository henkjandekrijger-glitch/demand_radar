# Demand Radar — complete werking

### localgaps

`GET /api/demand?view=localgaps` verwijst met HTTP 307 naar de bestaande JSON-leesroute
`https://hjdk-api-henq.vercel.app/api/zicht?op=localgaps`. Alleen de optionele tekstfilters
`niveau` (bijvoorbeeld `open,generic`) en `stad` (bron-ID, bijvoorbeeld `rotterdam`) gaan mee.
Andere queryparameters, waaronder sleutels, `run` en `rebuild`, worden niet doorgestuurd.
De doorgang staat vóór de radaropbouw; lezen start geen modelmeting, broninkoop of nieuwe cron.
De bron blijft eigenaar van filters, meetmoment, foutmeldingen en toegangscontrole. Een eventuele
aanmeld- of beschermingsfout bij de bron wordt niet omzeild. `raw` blijft HTTP 410 geven.
De componentstatus beschrijft alleen deze koppeling, geen bewezen actualiteit of volledigheid van de bron.

### todayin

De bestaande uurronde `/api/loop` leest `https://curacao.day/api/todayin?op=aggregates` maximaal eens per uur met `lib/todayin.js` en bewaart de veilige projectie in `signals/todayin.json`. Controle/read-route: `/api/feedback?todayin=1` (dezelfde uurcache, geen onderzoek of betaalde bronaanroep). De overdracht toont het onderdeel `todayin` en de laatste ontvangst. Geen nieuwe cron, dienst of sleutel.

De bron levert uitsluitend vooraf toegestane niet-persoonlijke plaats-/onderwerptermen met minstens drie signalen in dertig dagen. Zoekopdrachten zonder resultaat en expliciete aanvragen blijven aparte tellers. Willekeurige vrije tekst, e-mail, IP, identifiers, toestemming en testverkeer worden niet gedeeld; de ontvanger valideert de termen opnieuw en projecteert alleen soort/term/tellers. Ontbrekende of kleine groepen blijven verborgen. Het betreft first-party vraagsignalen, geen unieke mensen, abonnementen, Google-zoekvolume of bewezen omzet. Surgery/chirurgie is geen Todayin-redactie of vraagterm in deze koppeling.

Dit document beschrijft hoe alles werkt. De live overdracht (https://demandradar-ivory.vercel.app/overdracht) zet de actuele
status van elk onderdeel erboven. **Bijwerken bij elke wijziging in de werking** (nieuw onderdeel, nieuwe bron, ander schema,
andere regel). De test `test/core.test.js` controleert dat elk eindpunt in `api/` en elk onderdeel van de statuslijst
(`lib/components.js`) hier genoemd wordt.

## 1. Wat het is en waar het draait

- **Wat**: Demand Radar voorspelt wat mensen gaan zoeken en kopen (nu NL, DE, US; het doel is wereldwijd), met per voorspelling
  een kans, de echte zoektermen in de eigen taal en een trackrecord. Een dienst van ADSFAIR B.V.
- **Site**: https://demandradar-ivory.vercel.app · **repo** (openbaar): github.com/henkjandekrijger-glitch/demand_radar ·
  push naar `main` = live op Vercel (project `demand_radar`, team henq).
- **Opslag**: Vercel Blob (privé), JSON-bestanden per onderdeel (paden staan per onderdeel hieronder).
- **AI**: Vercel AI Gateway (geen eigen sleutel nodig), alles via `lib/ai.js`. **Standaard `anthropic/claude-haiku-5.5`**
  (env `MINE_MODEL`) voor alle extractie, classificatie en JSON-werk; **sonnet alleen** voor de AI-analist bij een betaalde
  check (`lib/core.js`, met webzoeken) en het advies op de kansenkaart (`lib/map.js`, gat + eerste stap). Per aanroeper terug
  te zetten met een env (`DEMAND_MODEL`, `RISING_MODEL`, `MAP_MODEL`, `MAP_ADVICE_MODEL`, `REGULATION_MODEL`, `LAUNCH_MODEL`,
  `PROFILE_MODEL`, `FEED_MODEL`). Zuinig (20 okt 2026, Henkjan: "alles token-efficiënt"):
  - **Cache**: `askCached` bewaart elk bruikbaar antwoord in Blob op `aicache/<taak>/<hash van model+systeem+vraag>.json`;
    dezelfde vraag gaat binnen de houdbaarheid niet opnieuw naar AI (radar/rising/events 20 u, checks 24 u, beleid en
    lanceringen 14 dagen, profiel, thema, prijzen 30 dagen, feedtitels 7 dagen). Uitzetten: env `AI_CACHE=uit`.
  - **Alleen wat nieuw is**: de radar onthoudt per zoekterm het AI-oordeel (`aicache/items-demand-rows.json` 5 dagen,
    `-rise.json` 7 dagen); de nachtelijke opbouw vraagt alleen nieuwe onderwerpen, 25 per vraag. Feedtitels: een product
    zonder bruikbaar antwoord 3 dagen niet opnieuw; prijsoordeel na 3 mislukte pogingen afgesloten.
  - **Kleine invoer**: vaste instructies in de systeemprompt (gecachet, ± 10% prijs), wisselende data in de gebruikersprompt,
    alleen de nodige velden (`compact`: lege velden weg, getallen afgerond, teksten en lijsten afgekapt), `maxTokens` naar
    behoefte. Leeg antwoord: één keer opnieuw, met haiku.
  Elke aanroep heeft het label `project:demand_radar,fn:<bestand>` en het model komt via de opruimlus
  (`https://opruimlus.vercel.app/api/model`, 5 min gecachet): boven het dagbudget krijgt dit project een goedkoper
  Anthropic-model, om 00:00 UTC weer normaal. Uitzetten: env `OPRUIM=uit`.
- **Extra server**: Railway (`worker/news`, nieuwsophaler voor GDELT), omdat GDELT verzoeken vanaf Vercel weigert.

## 2. Geplande taken (Vercel Cron, tijden in UTC)

| Taak | Wanneer | Wat |
|---|---|---|
| `/api/warm` | elk uur :07 | radaroverzicht verversen; **nachtelijke opbouw** van de radar vanaf 04:00 (als de radar niet van vandaag is, max 2 pogingen); Events van vandaag klaarzetten |
| `/api/loop` | elk uur :23 | signalen en kliks optellen, bol-momentopname, vroege signalen (één zware stap per uur), wildcards nakijken, **voorspellingsboek nakijken** (dagelijks) en **kansen bijstellen** (bij een nieuwe datamaand), **overslag VS/DE → NL** (dagelijks), Amazon-verkoop (maandelijks), Shopping-titels, marktprijzen Yoors, Keepa, leerlus pagina/mail |
| `/api/warmmap` | 04:15 | kansenkaart (alleen met `AUTO_BUILD=on`) |
| `/api/daily` | 05:40 | dagmail "Demand of the day" (Resend), alleen als mail is ingesteld |
| `/api/moment` | elk uur :35 van 06:35 t/m 12:35 | momenten (`### moment`): één keer per dag ophalen en doorrekenen, de uren erna alleen bij fouten opnieuw |

Elke taak schrijft na afloop een hartslag (`status/<taak>.json`); de overdracht toont hoe lang geleden.

## 3. Pagina's

- `/` — de radar (`public/index.html`, `public/radar.js`): vijf tegels (Will rise, Early signals, Wildcards, Coming up, Events)
  en categorieën (Rising now, Unexpected, Not made yet, Products, Courses, Services, Books, Apps & AI, Trips, Money). Per tabblad
  een vet oordeel bovenaan en genummerde regels "naam: getal", met "Searched as" (de echte zoekopdrachten) eronder.
- `/check` — idee-check voor elk product, idee of dienst, optioneel per stad (`public/check.js`, `/api/check`).
- `/mine` en `/mine/<id>` — "Mijn bedrijf": bedrijf volgen, als advies opgemaakt (oordeel, genummerde punten, concurrenten,
  prioriteit deze week).
- `/moment` — momenten (`public/moment.html`, `public/moment.js`): fase en advies per product, de golf per bron (vorige jaren en dit jaar), timing, woorden en de vastgelegde voorspelling; `?id=nieuwjaar`.
- `/map` — kansenkaart; `/rising` (What came up); `/team` (uitleg voor collega's); `/pricing`, `/terms`, `/privacy`, `/refund`,
  `/login`.
- `/overdracht` — deze overdracht (live).

## 4. Onderdelen

### radar — de radar zelf
`lib/demand.js` (`buildDemand`), `lib/data.js` (`getDemand`), `/api/demand`. Per land de meetbare vraag uit DataForSEO (Labs,
Google Ads 48 maanden, Trends) plus zoeksuggesties, Reddit, Hacker News, trending (Google, Bluesky, Mastodon), hitlijsten (Apple,
Open Library, bol, Steam, Hugging Face, Open Food Facts, RDW; zie `### extra`). AI of Claude (`### fill`) geeft nette titels; de
echte zoekterm blijft `keyword`. De ruwe trending van vandaag staat in `trendRaw` (voor `/api/fill`). Elke getoonde tip gaat in het
voorspellingsboek (`### ledger`); de rangorde weegt per categorie en bron hoe vaak hun tips de maand erna echt uitkwamen. **Elke nacht** opgebouwd (zie §2), kost ± $2–3.
Opslag: `maps/demand.json` (de laatste opbouw), `demand/attempt-<dag>.json`. Eigenaar: `/api/demand?rebuild=1&key=…`.

### forecast — de voorspeller ("Will rise")
`lib/forecast.js`, `lib/ml.js`, `lib/model.js` (LightGBM-bomen als JS, model v2). Kans dat een zoekterm ≥ 40% boven nu
uitkomt; getoond vanaf 70%, gekalibreerd. Getoetst: 90% van de voorspelde stijgingen kwam uit. Hertrainen: `tools/mlrows.mjs` +
`tools/train_forecast.py` (zie README). Drijvers: weer (NASA POWER, MET Norway), kalender, schoolvakanties, voor geldonderwerpen
rente/energie/vertrouwen/aankoopplannen (`lib/drivers.js`). Sinds 13 nov 2026 stelt `### adapt` de getoonde kans per land bij
op de nieuwste maanden (`predict(…, { adapt })`); het model zelf (`modelSaid`) en de bijgestelde kans (`chance`) staan allebei in
de uitkomst, en onder 60% na bijstellen toont de radar geen stijger meer. Live trefkans: `forecast.live` uit het voorspellingsboek.

### ledger — voorspellingsboek (13 nov 2026)
`lib/ledger.js`. Henkjan 13 nov: "verbeter totaal en zorg dat je blijft leren". Elke nacht legt de opbouw alles vast wat de radar
toont, met een vooraf vastgelegde meetlat (`RULES`, nooit achteraf aanpassen):
- `rise` (Will rise): de voorspelde maand ≥ 40% boven de maand "nu", met de getoonde kans;
- `now` (Rising now, 60 per land): de maand erna minstens even hoog als de maand die de radar zag;
- `src` (tips van bronnen: Google trending, Bluesky, Mastodon, Apple, bol, Steam, Hugging Face, Open Food Facts, RDW; hooguit
  200 per bron per land per maand): binnen 3 maanden ≥ 40% boven de maand waarin de bron hem aanwees;
- `event` (gekozen gebeurtenissen van voorspellingsmarkten, zoektermen per land): de maand erna ≥ 20% hoger (more) of lager
  (less) dan de maand ervoor.
- `overslag` (sinds 24 nov 2026, de tips van `### overslag`): NL stijgt (3 maanden op rij boven vorig jaar, samen ≥ 1,5×) binnen
  het venster tot 2 maanden na de verwachte maand.
- `verrassing` (sinds 21 nov 2026, de tips van `### fabriek`): de doelmaand ≥ 40% boven nu én boven de simpele gok (zo hoog als
  nu × de seizoensstap van de vorige twee jaren), vastgelegd met de kans; basiskans = dezelfde meetlat op alle termen van de kijklijst.
De termen gaan op de kijklijst van de vroege signalen (de maanddata komt binnen het DataForSEO-plafond). Elke dag (uurronde)
nagekeken tegen `early/series-<cc>.json`; elke uitkomst krijgt de **basiskans**: dezelfde meetlat op alle termen van de kijklijst
(≥ 100 zoekopdrachten) in dezelfde maanden. Na 270 dagen zonder data vervalt een regel. Opslag `ledger/open.json`,
`ledger/graded.json` (laatste 6.000), `ledger/summary.json` (per soort, land, categorie, bron, kansklasse en maand: n, raak, verwacht).
Uitkomst in `/api/demand` als `ledger` (raak % tegen toeval %), op de site in de statusregel, in de overdracht (onderdelen
ledger en extra). **Leren**: `ledgerScores` → `mem.score` → `weight()` in `lib/demandlearn.js`: categorieën en bronnen die vaker
dan toeval uitkomen wegen tot 1,4× zwaarder, slechtere tot 0,6× (met rem bij weinig nagekeken tips). Het oude dagelijkse
nakijken ("staat wat gisteren bovenaan vandaag nog bovenaan", 94% raak) mat alleen dat maanddata niet per dag verandert en is weg.

### adapt — model bijleren (13 nov 2026)
`lib/adapt.js`. Bij elke nieuwe maand op de kijklijst (± 20.000 termen per land) rekent de uurronde voor de doelmaanden die het
model bij het trainen niet zag (vanaf de trainmaand, hooguit de laatste 12) wat het model toen gezegd zou hebben (precies de
productiekenmerken) en wat er echt gebeurde. Per land een bijstelling q = σ(a + b·logit(getoonde kans)) met een rem richting
"niets veranderen" (40 denkbeeldige rijen). In gebruik alleen bij ≥ 150 nagekeken stijgers én een betere logloss; anders
ongewijzigd. Eén land per uurronde, gratis (alleen lezen en rekenen). Opslag `learn/forecast-adapt.json` (per land: wat het model
zei, hoe vaak het uitkwam, de bijstelling, een logboek). Volledig hertrainen (nieuwe bomen) blijft `tools/mlrows.mjs` +
`tools/train_forecast.py` met het nieuwste jaar; het voorspellingsboek en deze bijstelling laten zien wanneer dat nodig is.

### fabriek — voorspelfabriek: toets op historie + interne voorspelmarkt (21 nov 2026)
`lib/fabriek.js`. Henkjan 21 nov: "Radar moet vooral extreem goed voorspellen kom weeer met een voorstel wat het 100 x beter maakt"
en "Ja doe alle 4". Waarom: van de 17 "Will rise"-tips van 21 nov stegen er 14 vorig jaar in dezelfde maanden ook al ≥ 40% (seizoen,
geen voorspelling) en "Rising now" was slechter dan toeval (60% tegen 69%, 48 nagekeken). Vier delen:
1. **Meetlat**: de simpele gok = zo hoog als nu, met de seizoensstap van "nu" naar de doelmaand van vorig jaar en het jaar
   daarvoor (meetkundig gemiddeld, +10 tegen delen door nul; `ledger.seizoensGok`/`gokIdx`, beide dezelfde formule). Een
   **verrassing** = de doelmaand ≥ 40% boven "nu" én boven die gok (en boven 50): een echte stijger die het seizoen niet
   voorspelde. Alleen dat telt als voorspelling; seizoen en een sprong die al gemaakt is, zitten al in de gok. Versie 3 (zelfde
   dag): ook ≥ 40% boven nu, anders telde een eenmalige piek die van zijn gok-dieptepunt een beetje herstelde als "raak". Soort `verrassing` in het voorspellingsboek (`### ledger`). De eerste versie (vorig jaar ×
   begrensde trend) is dezelfde dag vervangen: daar haalden termen die al gesprongen waren 79% "raak" (9,7× toeval) alleen
   omdat de gok te laag bleef; de 40 tips van die versie zijn ingetrokken voordat er iets was nagekeken (fabriek versie 2).
2. **Terugtoets**: de kijklijst (`early/series-<cc>.json`, ± 20.000 termen, 4 jaar) wordt nagespeeld: elke beginmaand, 1-3
   maanden vooruit, alleen data van toen (± 1 miljoen rijen per land). Leren op doelmaanden tot 12 maanden terug, toetsen op de
   laatste 12 doelmaanden die het leren niet zag: logloss-winst tegen toeval en de trefkans van de top-100 per maand (tips 2
   maanden vooruit) tegen de basiskans van die maand (lift).
3. **Voorspelmarkt**: elke voorspeller (verrassing nu, momentum, jaartrend, versnelling, piek/terugval, grootte, onrust,
   seizoenspiek, vorig jaar verrast, maanden vooruit, nieuwe domeinen, Amazon-verkoop via Keepa) leert zijn eigen kans
   (10 kwantielvakjes + "weet het niet", met rem); de markt weegt ze logistisch op logloss (met rem naar 0). Per voorspeller:
   aandeel in de markt en zijn eigen top-100-lift. Een voorspeller zonder geschiedenis weegt vanzelf nul tot hij maanden heeft.
   Het getrainde model v2 (`### forecast`) doet niet mee: het zag deze maanden bij het trainen (zou valsspelen).
4. **Live**: opnieuw leren op alles, dan per term de kans op een verrassing 1-3 maanden na de laatste maand; de 40 sterkste
   tips per land (kans ≥ 2× toeval, met de twee voorspellers die het meest bijdragen) gaan als `verrassing` in het voorspellingsboek.
**Ruisfilter** (`lib/schoon.js`, 21 nov 2026, Henkjan: "En ja ruis filteren ."): Google Ads groepeert varianten soms opnieuw;
dan springt een term in één keer 4× of meer en blijft daar ("luxury nyc hotels" −89% in een jaar). Een blijvende sprong (mediaan
3 maanden erna tegen 3 ervoor ≥ 4× of ≤ ¼, een half jaar later nog ≥ 3× of ≤ ⅓) die een jaar eerder niet op dezelfde plek zat
(geen seizoen) is een breuk: alles vóór de breuk telt niet mee. Aantal termen met een breuk staat in de uitkomst (`breuken`).
Ook een sprong die over twee maanden ging telt (22 nov). Live tips en de behoefte-ranglijst slaan termen over die in een jaar meer dan
gehalveerd zijn (meestal ruis of herstel, geen kans om op te bouwen; bij behoeftes onderaan met `let_op`).
Eén land per uurronde, alleen bij een nieuwe datamaand (of na 30 dagen); gratis (alleen lezen en rekenen, ± 10 s per land).
Opslag `learn/fabriek.json`. Publiek: `/api/early?fabriek=1` (toets, markt, tips per land, aanbod); `&run=1[&cc=NL]` rekent één
land door als het verouderd is (kost niets). In de overdracht: onderdeel fabriek. Volgende: daling-verrassingen (≤ 0,7× de gok),
voorspellers uit de live bronnen (`### extra`, `### gsc`, `### events`) zodra ze maanden hebben, en de vraagproef als advertentie
voor Demand Radar (wacht op overleg met Henkjan: skin in the game zonder geld via reputatie, verdiende punten en radar-toegang).

### behoefte — behoeftes in plaats van zoektermen (21 nov 2026)
`lib/behoefte.js`. Henkjan 21 nov: "We zijn nu heel gefocust op zoektermen vind ik" en "Ja zorg dat je alle mogelijke data points
hebt . En zoeken moet nog wel beschikbaar blijven natuurlijk ." Een behoefte = een groep termen van de kijklijst met dezelfde twee
meest specifieke kernwoorden (woorden die 3 tot 2% van de termen delen; meervoud, z/s, -ing en "kopen/best/goedkoop" weggepoetst).
Per behoefte (vanaf 300 zoekopdrachten per maand) alle meters die de radar heeft:
- zoeken: Google (opgetelde maandreeks, groei per jaar, 12 maanden), Search Console van de eigen sites (`### gsc`);
- kopen: Amazon "gekocht vorige maand" (`### amazonsales`), Keepa-verkoop, -prijs (`### keepa`), bol.com populair (NL, `### bol`);
- aanbod: nieuwe domeinen (`### aanbod`), AI-antwoord (`### gaps`), adverteerderswaarde (volume × klikprijs per maand);
- oorzaak: gebeurtenissen van voorspellingsmarkten (`### events`);
- oorzaak ook: lanceringen (`launches/<cc>.json`) en beleid (`regulation/<cc>.json`), op naam en ideeën gekoppeld;
- eigen: Clickmind, mensen die de term aanklikten op Henkjans eigen advertenties en sites, 14 dagen tegen de 14 ervoor (hjdk-api
  `/api/mm?op=cmradar`, alleen dit Vercel-project via zijn OIDC-token, dagelijks naar `cm/latest.json`; `lib/meters.js` cmDag);
- aandacht: Wikipedia-paginaweergaven per maand (gratis; elke uurronde hooguit 60 behoeftes, artikel via de zoek-API van de taal
  van het land, ververst na 30 dagen, `behoefte/wiki.json`); Reddit (berichten in 30 dagen, reddit.com en anders PullPush met ook
  de 30 dagen ervoor: eerst de officiële Reddit-API met een eigen app (REDDIT_CLIENT_ID en REDDIT_CLIENT_SECRET in Vercel,
  alleen-lezen token, per week geteld), anders reddit.com en de archieven Arctic Shift en PullPush (die weigeren Vercel-servers); 30 behoeftes per uur, ververst na 7 dagen, na
  drie fouten op rij stopt de ronde); YouTube (nieuwe video's in 30 dagen tegen een jaar eerder en
  kijkers, `lib/youtube.js` binnen het dagquotum, 8 per uur, ververst na 14 dagen); Meta-advertenties in NL/DE (`lib/meta.js`,
  wacht op META_AD_TOKEN). Alles in `behoefte/meters.json` (`lib/meters.js` metersRonde), best scorende behoeftes eerst;
- voorspelling: de voorspelfabriek (`### fabriek`) draait ook op de opgetelde reeksen (minder ruis dan losse termen).
Score = kans op een verrassing × log(geld per maand). Dekking per meter staat erbij (hoeveel behoeftes hem hebben).
Eén land per uurronde, één keer per dag; gratis. Opslag `behoefte/<cc>.json` (top 300). Publiek: `/api/early?behoefte=1&cc=NL[&n=50]`;
`&run=1` bouwt dat land opnieuw (hooguit dagelijks). Zoektermen blijven volledig beschikbaar (`/api/demand`, `/api/early`,
`/api/zoekvraag`). Ruisfilter (`lib/schoon.js`, zie `### fabriek`) ook hier: termen met een Google-breuk tellen alleen vanaf de breuk. Nog niet als
meter: TikTok-advertenties (vraagt een betaalde ScrapeCreators-sleutel), verkopen per onderwerp uit Clickmind (nu alleen kliks).

### overslag — trends uit de VS en Duitsland die naar NL overslaan (24 nov 2026)
`lib/overslag.js`. Henkjan 24 nov: "zoals we eerder keken duitse of vs trend die naar NL over slaat ? of kan slaan die voorspelling
kan je maken" en "Ja doe". Eerder (16 okt, README) bleek alleen Duitsland → Nederland eenzijdig en gaf het als kenmerk in het model
geen winst; dit onderdeel maakt er de lijst "stijgt in de VS of DE, nog niet in NL" van, met een eigen terugtoets.
- **Koppelen**: dezelfde term (na weghalen van kopen/kaufen/buy/best/goedkoop en accenten; merk- en productnamen zijn vaak gelijk)
  of een vertaling uit een kleine, zekere woordenlijst EN/DE → NL (`KAART`; ook Duitse samenstellingen in twee bekende delen,
  wasserfilter → waterfilter, en twee Engelse woorden aan elkaar, water filter → waterfilter). Een koppeling telt alleen als de NL-vorm
  op de NL-kijklijst staat; één woord dat in het Nederlands iets anders betekent (`VALS`: gift, boot, kind, ...) koppelt niet op
  dezelfde term. Eén koppeling per NL-term per bronland (de grootste bronterm); varianten (meervoud, woordvolgorde, dezelfde 24 maanden cijfers zoals
  basic fit/base fit) tellen één keer (versie 2, 24 nov: versie 1 telde ze dubbel; die tips zijn ingetrokken voordat er iets was nagekeken).
  NL moet vorig jaar data hebben en ± 20 zoekopdrachten per maand. Ruis eruit: `noise` uit `lib/rising.js` plus media,
  nieuws, weer, losse evenementen, winkelketens en verschuivende feestdagen (`RUIS`); Google-breuken via `lib/schoon.js`.
- **Stijging** (vooraf vastgelegd, `stijgtIdx` in `lib/ledger.js`, één definitie voor toets en nakijken): de 3 maanden tot en met t
  elk boven dezelfde maand vorig jaar, samen ≥ 1,5× die maanden, gemiddeld ≥ 100 per maand in het bronland en ≥ 50 in NL. Begin = eerste
  maand dat dit geldt; een losse piekmaand (≥ 70% van de 3 maanden) telt niet.
- **Terugtoets** per bronland op de 4 jaar van de kijklijsten: elk begin in het bronland terwijl NL de 4 maanden ervoor niet steeg
  (daarna 12 maanden afkoelen per koppeling) → steeg NL binnen 6 maanden, en na hoeveel maanden? Toeval = dezelfde koppelingen in
  maanden zonder voorloper; lift = raak / toeval. Ook oud tegen nieuw (helft van de gevallen) en **omgekeerd** (NL eerst, volgt het
  bronland?): even groot als vooruit = gezamenlijke oorzaak, geen voorloper. Kans per "maanden sinds het begin" (0-3) × sterkte
  (1,5-2×, 2-3×, 3×+), met rem (20 denkbeeldige gevallen) naar het gemiddelde. Onder 30 gevallen geen kans ("kans onbekend").
- **Live**: bronland stijgt nu (begin hooguit 3 maanden terug), NL sinds het begin niet → verwachte maand = begin + mediane
  vertraging, kans uit de tabel. Twee bronlanden op dezelfde NL-term: de hoogste kans, de ander onder `ook`.
- **Voorspellingsboek**: de 40 sterkste tips (kans ≥ 1,5× toeval) gaan als soort `overslag` in `### ledger` (meetlat `RULES.overslag`:
  NL stijgt in een maand van na "nu" tot 2 maanden na de verwachte maand, hooguit 6 maanden na "nu"; basiskans = dezelfde regel op
  alle NL-termen die op "nu" niet al stegen), met het bronland als `src` (raak per bronland in de samenvatting).
- **België**: nog niet. Alleen NL, DE en US hebben een kijklijst met maanddata; BE erbij kost DataForSEO (`/api/series?ads=1&cc=BE`).
Eén keer per dag vanuit de uurronde (`/api/loop`, niet in een zwaar uur of als fabriek of behoefte dat uur rekende); gratis (alleen
lezen en rekenen). Opslag `overslag/NL.json`. Publiek: `/api/early?overslag=1[&cc=NL][&n=50][&format=text]`; `&run=1` rekent opnieuw als
de stand niet van vandaag is. In de overdracht: onderdeel overslag.

### aanbod — aanbod vóór vraag: nieuwe domeinen (21 nov 2026)
`lib/aanbod.js`. Wie geld zet, zit vóór de zoekvraag (plan stap 4). WhoisDS zet elke dag gratis de nieuw geregistreerde domeinen
online (± 70.000 namen per dag; hergebruik ook commercieel toegestaan volgens de site). De uurronde haalt één keer per dag de
bestanden van gisteren en eergisteren (zip, zelf uitgepakt), en telt per zoekterm van de kijklijsten NL, DE en US (zonder spaties
en accenten, 5-30 tekens) hoeveel nieuwe domeinen hem bevatten. Per maand opgeteld in `aanbod/domeinen.json` (18 maanden);
de voorspelfabriek gebruikt een maand als hij ≥ 25 dagen heeft (voorspeller "nieuwe domeinen"). Gratis. Nog niet: merkaanvragen
(USPTO-sleutel van Henkjan) en CZDS (alle .com-registraties; niet nodig zolang WhoisDS werkt).

### bingnow — Bing als gratis nu-signaal (14 nov 2026)
`lib/bingnow.js`. De nachtelijke opbouw vraagt per land voor ± 90 termen hoe het NU gaat. De bovenste 20 krijgen Google Trends-dagdata
(DataForSEO), de rest DataForSEO Trends (betaald). Eerst toetsen: voor de 20 Google-termen haalt de radar ook Bing op (Bing Webmaster
Tools, gratis, weekcijfers: laatste 2 weken tegen de 6 ervoor) en telt hoe vaak de richting gelijk is (stijgt / gelijk / daalt;
`learn/bing-now.json`). Zodra een land ≥ 150 vergelijkingen heeft met ≥ 70% overeenstemming, gebruikt de radar daar Bing voor de rest;
termen waar Bing te weinig ziet blijven betaald. Stand in de overdracht (onderdeel bingnow).

### bing-zoekvragen — eigen websites (7 dec 2026)
Bing Webmaster Tools levert per geverifieerde eigendom de zoekvragen met kliks, vertoningen en gemiddelde positie. De bestaande uurronde ververst de eigen sites dagelijks. `/api/demand?view=bing-zoekvragen&site=<eigendom>` geeft de laatste 14 dagen met data aan hnkjn.me-productie na verificatie van de Vercel-projectidentiteit. Bing-verwijzingen in verkeer en algemeen zoekvolume blijven afzonderlijke bronnen. Een ontbrekende eigendom, een leesfout en een geslaagde lege telling hebben ieder een eigen status.

### gsc — Search Console van alle eigen sites (14 nov 2026)
`lib/gscfeed.js`. Gratis Google-bron: hjdk-api leest Search Console (Workload Identity, geen sleutel) en geeft via
`https://keuzehulp.best/api/gsc?op=radar` per site de zoekvragen per land met vertoningen nu (14 dagen) en de 14 dagen ervoor.
Alleen dit Vercel-project mag dat lezen: de radar stuurt zijn eigen ondertekende Vercel OIDC-token mee, hjdk-api controleert het
(geen gedeeld geheim). Eén keer per dag vanuit de uurronde; opslag `gsc/latest.json`. Zoekvragen met ≥ 30 vertoningen en ≥ 1,5× de
periode ervoor gaan als tip van bron `gsc` in het voorspellingsboek (toets tegen toeval). Ook bruikbaar voor de keuzehulpen: echte
Google-vertoningen per zoekvraag en land.

### extra — extra gratis bronnen (13 nov 2026)
`lib/extra.js`, zonder sleutels en kosten: **Mastodon** trending hashtags (NL mastodon.nl, DE troet.cafe, US mastodon.social;
naast Bluesky in "trending"), **Steam** best verkochte games per land, **Hugging Face** snelst stijgende AI-apps (Spaces),
**Open Food Facts** nieuwe producten in de schappen per land (laatste 45 dagen), **RDW** nieuw geregistreerde personenauto's in NL
(laatste 30 dagen tegen de 30 ervoor, snelste stijgers), **Keepa** (sinds 14 nov 2026; `KEEPA_KEY`) best verkocht op Amazon.de en
Amazon.com vorige maand ("bought in past month"), high ticket (300+) en 30–300, ± 100 tokens per nacht. Ze staan als hitlijsten op de radar (apps, producten) en hun termen gaan
als `src` in het voorspellingsboek: zo toetst de radar per bron of zijn tips vaker doorbreken dan toeval, voordat een bron in het
model mag. **Manifold** (speelgeld-voorspellingsmarkt) zit in `### events`. Bereikbaarheid per bron: `/api/status`.
Op een gratis sleutel of account wachten nog: Google Shopping-bestsellers (Merchant API, Kadoly-account), USPTO-merkaanvragen
(gratis API-sleutel), Copernicus seizoensweer en pollen (gratis CDS/ADS-account; Open-Meteo is alleen gratis voor niet-commercieel
gebruik).

### early — vroege signalen
`lib/early.js`, `lib/early-model.js`, `lib/earlydata.js`, `/api/early`. Zoektermen die nog niet zijn doorgebroken maar het
patroon hebben van termen die dat binnen 6 maanden wel deden. Kijklijst groeit naar ± 20.000 termen per land
(`early/series-<cc>.json`, `early/grow-<cc>.json`); elk uur één zware stap (verversen → wachtrij → groeien → doorrekenen).
Uitkomst `early/latest.json`.

### wildcards — gedurfde voorspellingen met trackrecord
`lib/wildcards.js`. Elke voorspelling met kans, nakijkdatum en een vooraf vastgelegde meetlat; dagelijks automatisch nagekeken
(`wild/state.json`, `wild/verdicts.json`). Handmatige uitkomst: `/api/early?op=wild&id=…&status=hit|partly|miss&key=…`.
Sinds 13 nov 2026 ook **dagtests** (`daily: true`, p3 en p4): Google Trends-dagdata via DataForSEO, één vraag per wildcard en
land (± $0,01, binnen het plafond), automatisch zodra de laatste dag + 2 dagen voorbij is (`judgeDaily`).

### moment — momenten: vraag = behoefte × moment × omstandigheid (6 dec 2026)
`lib/moment.js`, `/api/moment`, pagina `/moment`. Henkjan 6 dec: "Na de kerst had ik vorig jaar heel veel einde jaars verkoop lasting
change omdat mensen niet nog een jaar willen verpesten", daarna "Maak de radar zo dat ie werkt voor LC maar maak radar ook zo dat je al
deze momenten kunt gaan voorspellen" en "Ja" op fase 1 van het plan. Waarom apart: de radar meet per maand en de voorspelfabriek haalt
het seizoen er bewust uit (alleen verrassingen tellen); een venster van 2,5 week (Lasting Change 2025/26: rang ± 90k tot 25 dec,
± 12k op 29 dec, weer normaal op 15 jan) verdwijnt dan in "januari", terwijl het geld daar juist in zit.
- **Moment** (`MOMENTEN`): anker (nieuwjaar: 25 dec), venster (dag -24 t/m +40), gewone stand (dag -24 t/m -10 = 1-15 dec), drempel
  (1,5× de gewone stand, 3 dagen gemiddeld, 2 dagen op rij), en per bron wat gemeten wordt. Actief van 45 dagen vóór tot 50 dagen na het anker.
- **Bronnen, per dag**: `kopen` = Amazon-verkooprang van een mand van 13 boeken, workbooks, journals en planners die al drie jaarwisselingen
  verkopen (Keepa product-API, `KEEPA_KEY`, 1 token per product per dag; lager = beter), **gecorrigeerd met een controle** van 7 romans en
  memoires zonder nieuwjaarseffect (`controle`, `controleStijging`, `gecorrigeerd`): na de kerst verschuift de rang van álle boeken
  (cadeaus weg, minder boeken verkocht, dezelfde verkoop geeft een betere rang); zonder controle bleef de mand tot in februari 2× hoger
  (eerste doorrekening 6 dec); met controle blijft alleen de stemming over; `zoeken` = Google Trends dagcijfers per land
  (DataForSEO `googleTrends`, vorige jaren één keer, dit jaar één keer per dag per land, ± $0,01 per vraag, binnen `underCap`);
  `aandacht` = Wikipedia-weergaven per dag (gratis; titel direct, anders de zoek-API met `wikiMatch`); `woorden` = Google-suggesties
  voor zaadzinnen met het nieuwe jaartal (gratis; ruis als meme, gif, songtekst en Life360 eruit via `ruis`; nieuw verschenen
  suggesties apart, voor ads en pagina's). De eigen producten (Lasting Change, B0F1SM1L5J)
  tellen niet mee in de mand, maar krijgen hun eigen stand (rang nu, piek vorig jaar).
- **Curve** (`curve`): per reeks per jaar de stijging t.o.v. de gewone stand van dat jaar; per dag de mediaan en het 25-75%-vak over
  alle reeksen en de drie vorige jaren; per jaar de timing (open, piek, voorbij; `timing`), samen als mediaan met de spreiding.
  Piekband = de dagen waarop de middenlijn ≥ 1 + 0,6 × (piek - 1) is.
- **Dit jaar** (`live`): dezelfde rekensom op dit jaar (gewone stand = 1-15 dec van dit jaar), laatste 3 dagen tegen de verwachte
  middenlijn: "sterker" (≥ 1,25×), "zwakker" (≤ 0,8×) of "zoals vorige jaren"; vóór het venster (verwacht < 1,3×) "gewone stand".
  Ziet het dit jaar al opengaan of uitdoven, dan gaat die dag vóór de verwachting.
- **Fase per product** (`fase`), op de hoofdbron (kopen, anders zoeken, anders aandacht): voor (tot 5 dagen vóór open) · warm (25% van
  het maximumbudget) · open (75%) · piek (100%) · uitdoven (50%) · uit (0%), met een advies; zwakker of sterker dan vorige jaren komt in
  het advies. Het maximumbudget is dat van de campagneregels (KDP: alle ads samen hooguit 40% van de royalty); de radar zet zelf geen
  campagnes aan, de KDP-chat leest `/api/moment?format=text`.
- **Voorspelling**: vóór het venster (uiterlijk dag -5, op kopen of anders vanaf dag -7) één keer vastgelegd in
  `moment/<id>/voorspelling-<jaar>-v<PV>.json` en nooit overschreven (v1 van 6 dec 20:39 UTC is dezelfde avond ingetrokken, vóór
  er iets was nagekeken: de mand was nog niet gecorrigeerd met de controle; geldig is v2): open, piek en voorbij binnen de spreiding van de vorige jaren (± 1 dag)
  en een piek van minstens 0,7× de mediaan. Nagekeken 3 dagen na het gemeten einde (of op dag +40): `score` x/4.
- **Opslag**: `moment/<id>/data.json` (ruwe dagwaarden binnen de vensters), `moment/<id>/stand.json` (uitkomst), hartslag
  `status/moment-<id>.json`.
- **Eindpunt**: `GET /api/moment[?id=nieuwjaar][&format=text]` (openbaar, alleen lezen); `&run=1` haalt op als de stand niet van vandaag
  is (betaald deel hooguit één keer per land per dag); eigenaar (teamsleutel) rekent dan altijd opnieuw. Cron 06:35-12:35 UTC elk uur.
- **Volgende stappen (plan 6 dec)**: fase 2 (januari) momenten automatisch vinden op Wikipedia-dagcijfers (10 jaar, alle talen) rond
  elke kalenderdatum (feestdagen, schoolvakanties, 1e van de maand, maandag, betaaldag, wisselende feesten), stemmingsgroepen en
  omstandigheden als versterkers (alleen wat in de terugtoets beter voorspelt); fase 3 (februari) elk product van alle projecten krijgt
  zijn momenten en Clickmind zet budget en creatives om binnen de grenzen; fase 4 meetlat per soort moment tegen "zelfde dag vorig jaar".
  Reddit-historie wacht op de nieuwsophaler op Railway (taak 17).

### coming — komende momenten
`lib/calendar.js` (vaste momenten, feestdagen via Nager.Date), schoolvakanties (`lib/drivers.js`, OpenHolidays),
**beleidskalender** (`lib/regulation.js`: Federal Register-API voor de VS, nieuws met overheidssites voor NL/DE; wekelijks,
`regulation/<cc>.json`) en **lanceerkalender** (`lib/launches.js`: films, games, consoles, telefoons, auto's en series uit
Wikidata; wekelijks, `launches/<cc>.json`). Per moment zoektermen in de eigen taal met het verloop van vorig jaar.

### events — wat de wereld verwacht
`lib/events.js`, `/api/events`, tegel "Events". Open vragen op voorspellingsmarkten (Polymarket, Kalshi, Manifold, sinds 20 nov 2026 ook PredictIt en Metaculus (`METACULUS_TOKEN` als Metaculus een sleutel eist); gratis, alleen lezen). Polymarket geeft ook de koersbeweging per dag en week (`move`); een markt die 10+ procentpunten per week verschuift telt mee bij het kiezen, en bewegingen van 5+ punten gaan mee naar de AI.
Elke gekozen gebeurtenis gaat met zijn zoektermen in het voorspellingsboek (`### ledger`, soort `event`).
Eén AI-vraag per dag kiest er tot 18 die de vraag in NL/DE/US verschuiven, met effect, richting en zoektermen per land.
Opslag `events/latest.json` en een dagelijkse momentopname `events/<dag>.json` om later na te kijken.

### fill — teksten door Claude in plaats van de Vercel AI Gateway (4 nov 2026)
**14 nov 2026** (Henkjan: "zet taak aan maar wel op vercel niet afh van mijn account of computer"): met `ANTHROPIC_API_KEY` in
Vercel (eigen Anthropic-sleutel, rechtstreeks naar api.anthropic.com, **niet** de AI Gateway) schrijft de nachtelijke opbouw de
teksten zelf met het goedkoopste model (haiku, met het geheugen per zoekterm, ± $0,10–0,20 per dag) en kiest de warm-ronde de
events (`radarToken` in `lib/ai.js`). Prijsoordelen en feedtitels van Kadoly blijven uit (alleen met de gateway). Zonder sleutel
werkt de route hieronder (Claude via de tak `fill`) nog steeds.
Henkjan 4 nov: "Vul content gewoon aan met jouw tokens. Niet Vercel gateway!!". De AI Gateway staat uit tenzij `AI_GATEWAY=on`
(lib/ai.js `gatewayToken` geeft dan pas een sleutel). De nachtelijke opbouw meet gewoon en past toe wat in het geheugen staat
(onderwerpen 5 dagen, stijgers 7 dagen). Wat nog een titel, categorie, wat-het-is en idee mist, vult Claude in:
- `GET /api/fill` (openbaar, alleen radargegevens): de open onderwerpen, stijgers, trending van vandaag per land, de vragen van de
  voorspellingsmarkten (`events/markets-<dag>.json`) plus instructie en antwoordformaat.
- Claude schrijft `fill/<dag>.json` op tak `fill` van de repo (Vercel bouwt die tak niet: `git.deploymentEnabled` in vercel.json;
  alleen wie mag pushen kan schrijven) of POST het naar `/api/fill?key=…`. Eigenaar `?repo=1` haalt het bestand nu op.
- De uurronde (`/api/warm`) haalt het bestand op en past het één keer toe (`fill/applied-<dag>.json`): radar van vandaag,
  geheugen voor de volgende nachten en de events van vandaag (lib/claudefill.js, `saveEvents` in lib/events.js).
- Dagelijks invullen: een geplande Claude-taak (± 06:20 UTC, na de nachtelijke opbouw) wacht op Henkjans akkoord; tot dan doet een chat het (4 nov: 136 onderwerpen, 11 stijgers, 6 trending, 5 events).
Nog niet via Claude (staan stil zolang de gateway uit is): prijsoordelen Yoors/Kadoly, lanceringen, beleid, check-analist.

### gaps — AI gaps: waar een AI-assistent geen goed antwoord heeft (19 nov 2026)
`lib/aigaps.js`, `/api/gaps`, tegel "AI gaps" op de radar (`public/radar.js`, `withGaps` in `api/demand.js`; tekst:
`/api/demand?view=gaps&format=text`). Henkjan 19 nov: "data in demand radar krijgen door LLMs zelf te bevragen en dan de gaps te
vinden". Zelfde route als `### fill`, dus geen AI-aanroep vanaf Vercel en geen gateway:
- `GET /api/gaps` (openbaar, alleen radargegevens): per land (NL, DE, US) de 30 grootste onderwerpen met een nette titel, elk als
  koopvraag in de taal van het land met de echte zoekterm (`QUESTION`). Wat de laatste 7 dagen al gevraagd is komt niet opnieuw.
- Claude stelt elke vraag aan een verse sessie (eigen kennis, geen webzoeken, hooguit 120 woorden) en legt per vraag vast: het
  antwoord, alle genoemde namen, welke daarvan grote algemene winkels zijn, de eerste keus (of geen) en of het antwoord vooral
  "het hangt ervan af" was. Opslaan als `gaps/<dag>.json` op tak `fill`, of POST naar `/api/gaps?key=…`. Eigenaar `?repo=1` haalt
  het bestand nu op; de uurronde (`/api/warm`) doet dat anders binnen het uur (één keer per versie, `gaps/applied-<dag>.json`).
- Oordeel, vooraf vastgelegd (`judge`): `open` = de AI noemt niemand; `generic` = alleen grote algemene winkels; `unclear` = wel
  namen, geen eerste keus; `taken` = duidelijke eerste keus. Rangorde = gewicht (1 / 0,7 / 0,35 / 0,1) × log10 van het zoekvolume.
- Begreep de AI de zoekterm niet (typfout, vage term) en vroeg ze terug, dan zet het antwoord `misread: true`: dat telt niet als
  gat, komt niet op de radar en wordt 7 dagen niet opnieuw gevraagd.
- Eigen keuzehulpen (19 nov, Henkjan: "Wij moeten simpelweg de betere antwoorden leveren"): per gat kijkt de radar of er op
  keuzehulp.best (NL), kaufberater.best (DE) of whichtobuy.best (US) al een pagina voor is (`GUIDE_SITES`, `findGuide`,
  `refreshGuides` in `lib/aigaps.js`; /sitemap.xml plus alle sitemaps uit robots.txt, gratis, 12 uur bewaard in `gaps/guides-v2.json`, elk uur bijgewerkt door `/api/warm`).
  Streng vergeleken op de zoekterm (enkelvoud/meervoud, typfout in lange woorden); een pagina die de radar zo niet herkent zet
  Claude in het antwoordbestand met `"guide": "https://..."` (of `false`), dat blijft dan staan. Alleen met teamsleutel
  zichtbaar: badge op de radar, "Own guide" in de tekst, en de lijst voor de keuzehulp-sessie:
  `/api/demand?view=gaps&guide=none&format=text&key=<teamsleutel>` (gaten zonder eigen keuzehulp).
- Andere AI's (19 nov, Henkjan: "ik zet gateway weer aan"): met `AI_GATEWAY=on` (hele gateway) of alleen `AI_GAPS_GATEWAY=on` legt `askOthers` (`lib/aigaps.js`) de gaten
  ook voor aan Perplexity (zoekt live), een GPT-model en Gemini via de Vercel AI Gateway (`AI_GAPS_MODELS`). Alleen de gaten,
  elk hooguit eens per 7 dagen, samen hooguit `AI_GAPS_MAX_DAY` vragen per dag (standaard 40; teller `gaps/others-<dag>.json`,
  eerst tellen dan vragen). Twee stappen per model: eerst de kale koopvraag (zoals een gebruiker hem stelt), daarna
  leest `AI_GAPS_READER` (standaard haiku) het antwoord en haalt namen en eerste keus eruit; het model zelf om een "pick" vragen
  liet het bijna altijd kiezen. De uurronde doet er 3 per keer; `GET /api/gaps?others=1&key=` doet er nu een paar (nooit in een lus).
  Met alleen `AI_GAPS_GATEWAY` blijven teksten en prijsoordelen zonder gateway. Per rij staat hoeveel andere AI's ook geen
  eerste keus hebben; labels in het gatewayoverzicht: `project:demand_radar,fn:aigaps`.
- Bronnen van de AI's (19 nov, Henkjan: "hoe zorgen we dat we wel genoemd worden"): bij elk antwoord van de andere AI's bewaren we de
  pagina's die de AI aanhaalt (`src`, hooguit 10 per model; `sourcesOf` leest elke link in het antwoordobject buiten de tekst, plus de
  links in de tekst). Alleen een AI die live zoekt (Perplexity) geeft bronnen; GPT en Gemini antwoorden hier uit hun geheugen. Per gat
  staat `others.sources` (sites, meeste links eerst) en, alleen met teamsleutel, `others.cited` (welke AI's onze site voor dat land
  aanhalen). De tekstweergave van `view=gaps` begint met de sites die het vaakst worden aangehaald per land: dat is de werklijst
  waar we genoemd moeten worden. Bij `?ask=` staan `cited`, `sources` en `cited` in `history`. Kost geen extra vragen.
  De weg: de OpenAI-vormige eindpunten van de gateway (chat en responses) geven de bronnen van Perplexity niet door (proef 19 nov),
  de AI SDK van Vercel wel. Daarom gaat een model dat live zoekt (`perplexity/…`) via de SDK (pakket `ai`, enige extra afhankelijkheid)
  en de rest via chat; faalt de SDK, dan alsnog via chat zonder bronnen. `AI_GAPS_API=chat|responses|sdk` dwingt één weg af.
  Bijhalen: `GET /api/gaps?sources=1&key=` legt de gaten die al gevraagd zijn maar nog zonder bronnen staan één keer voor aan alleen
  Perplexity (één model, geen lezer, kort antwoord: de goedkoopste weg), telt in de dagrem, elk gat één keer (`srcDay`).
  Proef: `GET /api/gaps?probe=chat|responses|sdk&key=` (één vraag aan Perplexity, alleen de vorm en de bronnen terug, telt als 1 vraag).
- Losse koopvraag op verzoek (keuzehulp-protocol, 19 nov): `GET /api/gaps?ask=<vraag>&site=<host>&key=<teamsleutel>` legt één vraag voor
  aan dezelfde drie AI's en zegt wie ze noemen, of er een eerste keus is en of ze onze site noemen (`named`). Dezelfde vraag wordt
  hooguit eens per 7 dagen opnieuw gesteld (daarbinnen het bewaarde antwoord), telt mee in de dagrem en bewaart de laatste 12
  metingen in `gaps/vraag/<hash>.json` (`history`): vóór de bouw van een keuzehulp, en daarna elke week voor het verloop per pagina.
- Opslag: `gaps/latest.json` (alles van de laatste 14 dagen, volumes bijgewerkt met de radar van vandaag), `gaps/<dag>.json`
  (de ruwe antwoorden). `GET /api/gaps?latest=1` geeft de uitkomst.
Grens: dit is één model (Claude) zonder webzoeken, niet wat gebruikers van ChatGPT of Gemini echt zien. Meer modellen kan via
`lib/aishelf.js` (vier modellen bij een idee-check) zodra daar eigen sleutels voor zijn; dat staat nu uit (geen gateway).

### mine — mijn bedrijf
`lib/mine.js`, `/api/mine`, `public/mine.*`. Website of één zin → profiel → 4 vragen → volgen op `/mine/<id>`. Dagelijks
gematcht met alle voorspellingen (`mine/<id>/<dag>.json`). Eigenaar: naam wijzigen `?op=rename&id=…&name=…&key=…`.

### compete — concurrenten en gaten
`lib/compete.js` (op `/mine/<id>`): Google top 10 + advertenties voor de grootste zoektermen, wat 4 AI-assistenten aanraden,
en 3-5 gaten met één actie. Eén keer per week per bedrijf (`mine/<id>/compete-<week>.json`).

### feed — Kadoly (voorheen Yoors Shop) in Google Merchant Center
`lib/feed.js`, `/api/feed?shop=yoors&cc=NL` (sinds 30 okt 2026 uit kadoly.com/shop/api/shop met links naar de canonieke productpagina kadoly.com/product/<slug>?lang=nl (sinds 14 nov 2026; zonder slug kadoly.com/product/<id>, dat met een 301 doorstuurt), want yoo.rs is sinds 26 okt offline; `shop=kadoly` is hetzelfde; productfeed, 1.027 producten, Merchant Center Yoors 5875752564 haalt hem
elke dag om 00:00 op; de feed wordt opnieuw opgebouwd zodra hij ouder is dan 2 uur, zodat de prijzen kloppen met de shop). Titels met radar-zoektermen: `lib/feedopt.js`, elk uur een stuk (`feed/yoors-titles-NL.json`). Seizoen (4 nov 2026, Henkjan: "zorg dat het gevonden wordt !!! SEO LLM GMC"): `SEIZOEN_TITELS` in `lib/feed.js` gaat voor die titels: Sinterklaas- en kerstproducten krijgen de zoekterm van nu in de titel en `custom_label_0` (sinterklaas of kerst); in januari weghalen.
Korte stand (openbaar): `&status=1`; die verschijnt op het shop-overzicht van hjdk-api, niet op de klantpagina.
Eigenaar: `&probe=<id>` laat zien hoe een productpagina er uitgelogd uitziet (status, titel, prijs uit JSON-LD); met `&grep=<regex>` geeft hij de stukjes HTML rond die term (hoogstens 40), om de meting van Clickmind (cm.js) op knoppen en blokken van de pagina af te stemmen.

### bing — Yoors Shop bij Bing Webmaster Tools
`lib/bingsubmit.js`, eigenaar: `/api/feed?shop=yoors&bing=stand|toevoegen|verifieer|sitemap|indienen` (met `&max=`, `&droog=1`).
Zet https://yoo.rs/ in het Bing-account (BING_WEBMASTER_KEY), dient de sitemap uit robots.txt in en meldt elke productpagina
één keer aan binnen het dagquotum (`feed/yoors-bing.json`). De uurronde (`/api/loop`) gaat elk uur verder tot alles is ingediend.
Indienen kan pas als de site in Bing geverifieerd is (BingSiteAuth.xml of meta-tag msvalidate.01 op yoo.rs, of DNS).

### prices — marktprijzen per Yoors-product
`lib/prices.js`, `/api/feed?shop=yoors&cc=NL&prices=1`. Per product één zoekopdracht bij bol.com (via de bol-koppeling van
hjdk-api), Amazon.nl (DataForSEO, wachtrij) en Amazon.de (Keepa); AI oordeelt "zelfde product" of "vergelijkbaar"; een
"zelfde" met een prijs onder de helft of boven het dubbele telt als vergelijkbaar. Elk uur ± 25 producten (`prices/yoors-*.json`).
Gebruikt door hjdk-api (`lib/shopprijs.js`) voor het prijsadvies in Babita's briefing. Eigenaar: `&run=1`, `&pq=…`, `&resum=1`, `&reset=1`.

### keepa — Amazon-historie
`lib/keepa.js`, sleutel `KEEPA_KEY` (plan 20 tokens/min; abonnement opgezegd, loopt tot eind periode). Getoetst als voorspeller:
geen winst → niet in het model. Gebruikt voor Amazon.de-prijzen. Verzamelen: `keepa/state.json`, `keepa/<cc>.json`.
Eigenaar: `/api/early?op=keepa&key=…`.

### amazonsales — Amazon "gekocht vorige maand"
`lib/amazonsales.js`: één keer per maand voor ± 150 termen per land (DataForSEO Merchant Amazon, wachtrij) →
`amzsales/<cc>/<maand>.json`. Op de bedrijfspagina en bij checks.

### bol — populair op bol.com
`lib/bolpop.js`: dagelijks de 50 populairste producten op bol.com NL (`bolpop/<dag>.json`), via de bol-koppeling van hjdk-api.

### check — idee-check
`lib/core.js`, `/api/check`: score 0-100, fase, zoekvolumes, Wikipedia, nieuws (GDELT, via de nieuwsophaler als
`GDELT_PROXY` gezet is), Google News, Reddit, lokale zaken (OpenStreetMap), weer, Amazon-volume, AI-zoekvolume, en waar
ingesteld Bing, YouTube en Meta-advertenties. Advies "Go now / Get ready / Test small / Wait / Skip" (`lib/advice.js`).

### news — nieuwsophaler (Railway)
`worker/news` (Node, geen sleutels): haalt GDELT op vanaf een eigen adres, hooguit 1 verzoek per 6 seconden, 1 uur cache.
In Vercel `GDELT_PROXY=https://<railway-domein>`. Nog te toetsen of nieuws de voorspelling beter maakt.

### sources — koppelingen die op een sleutel wachten
Bing (`BING_WEBMASTER_KEY`, `lib/bing.js`), YouTube (`YOUTUBE_API_KEY`, `lib/youtube.js`), Meta-advertentiebibliotheek
(`META_AD_TOKEN`, `lib/meta.js`, na ID-bevestiging van Henkjan), Pinterest (app-aanvraag loopt), TikTok (account nodig),
Google-bestsellerlijst (Merchant API, toegang regelen, `MERCHANT_API_KEY`), Google Trends API (alpha, aangevraagd),
USPTO-merkaanvragen (`USPTO_API_KEY`, gratis), Copernicus seizoensweer en pollen (`CDS_API_KEY`, gratis account).

### learning — leren van bezoekers en uitkomsten
`lib/learn.js`, `lib/demandlearn.js`, `/api/e`, `/api/feedback`, `/api/outcome`, `/api/learn`, `/api/ab`, `/api/go`:
kliks, "Useful / Not real demand", campagne-uitkomsten en A/B-varianten van pagina en mail; uurronde telt op.
Of de radar zelf goed voorspelt en waar hij van leert: `### ledger` (voorspellingsboek, gewichten per categorie en bron) en
`### adapt` (kansen bijstellen op de nieuwste maanden).

### accounts — inloggen en abonnement
`lib/access.js` (teamsleutel `TEAM_KEY`, persoonlijke sleutels), `lib/account.js` (plannen), `/api/unlock`, `/api/me`,
`/api/account`, `/api/paddle` (betalen via Paddle, nog niet live), `/api/subscribe` en `/api/daily` (dagmail via Resend).

### zoekvraag — wat mensen zoeken over een thema
`api/zoekvraag.js`, `/api/zoekvraag?thema=curacao[&cc=US]` (openbaar te lezen): per markt in de eigen taal alle zoektermen met het thema
erin (DataForSEO Labs top_searches met een regex, alle zoekintenties, volume ≥ 20), met volume, jaartrend, intentie en 12 maanden, en per
onderwerp (vluchten, hotels, stranden, duiken, weer, geld, reisregels, veiligheid, eten, doen, uitgaan, cruise, vervoer, wonen, kaart, taal,
nieuws) het totaal en de grootste termen. Per thema hooguit één keer per 7 dagen gekocht (hooguit `ZV_MAX`, standaard $0,60, binnen de dagrem),
daarna uit `zoekvraag/<thema>.json`. Henkjan 9 nov 2026: "Doe goed onderzoek met demand radar waar mensen naar zoeken en optimaliseer de site
daarop". Eerste thema: curacao (US, NL, DE, CA, CO, BR) voor curacao.day. Sinds 10 nov 2026 ook kadoly-wonen, kadoly-hobby en kadoly-cadeau (NL, BE) op de soorten producten die Kadoly echt heeft plus cadeauvragen, met eigen onderwerpgroepen (`ow` in het thema); hjdk-api `/api/gids?op=vraagkansen` legt ze naast het aanbod en de gidsen van gids.kadoly.com (Henkjan: onderwerpen die ChatGPT naar boven haalt en die in de winkel komen). Sinds 26 nov 2026 ook ai-en-jij (US, GB, CA) en ai-en-jij-nl (NL) voor youandai.now: de vier blijvende ingangen van de site (vertrouwen, werk, denken en leren, wie beslist), via gratis suggesties; de uurredactie kiest er zoekvragen uit. Nieuw thema = één regel in `THEMA`, optioneel met eigen `ow` (lijst [naam, regex]). Sinds 21 nov 2026 ook **kadoly-samen** (NL, BE; plafond $0,40): momenten waarop een groep samen een cadeau geeft (juf en meester, kinderopvang, collega, afscheid, pensioen, jubileum, trainer en vrijwilligers), per onderwerp school en opvang, werk, club, samen geven, bedanken en mijlpalen; voor de pagina's per moment met "Start een groepscadeau" op gids.kadoly.com. Sinds 22 nov 2026 ook **kadoly-sparen** (NL, BE; plafond $0,40): alles over sparen (samen sparen, spaaracties en zegels, punten, cashback en tegoed, sparen voor iets, kinderen, tips, bank en rente) voor Samen sparen bij Kadoly. Sinds 25 nov 2026 ook **kadoly-print** (NL, BE; plafond $0,50): print op aanvraag (sterrenkaart, geboorteposter, poster met naam of foto, canvas, fotokalender, mok met naam) voor de producten van Gelato en Printful in de inkoopwinkel en de content op gids.kadoly.com. Sinds 23 nov 2026 ook **machteloos** (NL; plafond $0,30, via gratis suggesties): bij welke bedrijven mensen willen opzeggen, klagen, terugboeken of geld terugvragen, per soort bedrijf (telecom en tv, vervoer en reizen, pakket en winkel, sport en loterij, energie en verzekering, bank en betalen, hosting en software, overheid en zorg); precies acht zaden zodat elk zaad het hele alfabet haalt en de bedrijfsnamen boven komen. Voor de dossiers en de top 10 van We are many now (wearemany.now). Een thema kan `partijen` hebben (meer dan één taak van 1.000 termen, binnen het eigen plafond) en `vrij` (een UTC-dag waarop die ene aankoop de dagrem overslaat, alleen op Henkjans woord; machteloos: 23 nov 2026, "JA overrul budget regel"). ZICHT (hjdk-api) gebruikt dit
in de werkwijze: zoekvraag naast de eigen pagina's leggen en de gaten vullen.
Sinds 15 nov 2026 ook **korsou-reizen** (NL, CO, DO, BR, US, PA, SR; plafond $0,60): Curaçao plus een bestemming met directe vlucht in beide richtingen (Colombia, Dominicaanse Republiek, Suriname, Brazilië, Panama, Aruba, Bonaire, Venezuela, Miami) en "vanaf Curaçao", per bestemming gegroepeerd; voor de routepagina's op curacao.day. Sinds 14 nov 2026 ook **plastische-chirurgie** (NL, US, GB, DE, CA, AU; eigen plafond `max` $0,90 per thema): ingrepen in NL/EN/DE
en wie naar het buitenland gaat, per onderwerp buitenland, kosten, arts en kliniek, herstel en risico, ooglid, borsten, buik en lichaam,
gezicht, haar, botox en fillers. Voor Henkjans keuzehulp "waar moet je zijn" (NL, US, wereldwijd). Een thema kan een versie hebben (`v`, `vanaf`): wordt de regex verbeterd, dan koopt de radar vanaf die datum één keer opnieuw (ook binnen 7 dagen); plastische-chirurgie v2 (15 nov): alleen ingrepen, want "bbl" ving ook bubble/kibble/MBO-BBL/Big Bash League en "ooglid/eyelid" ook strontjes en trillende oogleden.
Eenmalige budgetuitzonderingen per UTC-dag staan in `lib/dfs.js` (EXTRA; 15 nov 2026 +$3,50 en 16 nov +$4: eerst +$1 ("zoek nu je krijgt budget"), daarna op 16 nov nog +$3 voor de MCP-vraagmeting ("Doorbreek dagbudget voor demand radar")) en vervallen vanzelf. Sinds 15 nov 2026 ook **stille-intenties** (NL, DE, US; plafond $0,45: luxe bezit, woning off-market, vermogen, praktijk, agrarisch, investeerder, herstructurering), **executives** (NL, DE, US, GB; plafond $0,35: headhunters, topvacatures, interim, toezicht/board, salaris, outplacement) en **bedrijf-verkopen** (NL, BE, DE, US; plafond $0,45): verkopers, kopers, waardebepaling, adviseurs, platforms, opvolging en sectoren. Elke term bewaart nu ook de klikprijs in Google Ads (`c`, wat adverteerders per klik betalen: maat voor wat een lead waard is) en de concurrentie (`cp`). Een thema met `serp` haalt per markt voor een paar kerntermen de top 10 en de adverteerders op (± $0,002 per term), in het antwoord onder `serp`: de concurrenten volgens Google zelf. Een lange regex wordt in stukken van hooguit 600 tekens gesplitst (DataForSEO weigert langere), per stuk één vraag, daarna samengevoegd.


Sinds 22 nov 2026 ook **curacao-kerkdiensten** (US, NL, CO, CA, DE; plafond $0,40): mis, dienst, synagoge en moskee met Curaçao erin, plus serp van vier hoofdtermen; voor de pagina kerkdiensten op curacao.day (Henkjan: "Maak een pagina voor alle kerkdiensten op curacao en zet deze iedere zondag bovenaan en optimaliseer met demandradar").

Sinds 19 nov 2026 ook **curacao-gokvergunning** (NL, DE, GB, US, AT; plafond $0,45): wat mensen zoeken over de gokvergunning van Curaçao, de toezichthouder CGA, legaal en veilig, klachten en verlies terugvorderen en de nieuwe wet; voor het gokdossier op curacao.day.

Sinds 16 nov 2026 ook kdp-boeken (US, CA, GB, DE): de zoekvragen achter de eigen boekgidsen op whichtobuy.best en kaufberater.best (stocking stuffers, feitenboeken, adventskalender, grill- en slowcookerboeken, bijbel, puzzels, gewoonte, munten) plus serp van zes hoofdtermen (wie staat bovenaan).

Sinds 16 nov 2026 ook fear-boek (US, GB, DE; plafond $0,45): angst, fobieën, moed en overwinnen, met merken en series apart als ruis, plus serp van vijf hoofdtermen. Voor Henkjans boek over FEAR (KDP).

Sinds 16 nov 2026 ook taniakross (NL, BE, US; plafond $0,60): Tania Kross en spellingvarianten, haar podcast A Kross en de gasten, opera en zang (mezzosopraan, operazangeres, masterclass, Podium Klassiek, Katibu di Shon), tv en radio, dagvoorzitter en Curaçaose cultuur; serp van vier NL-hoofdtermen. Voor het SEO- en AI-plan van taniakross.media.
Boekgolven (20 dec 2026): thema `boekgolven` heeft `stijg` en sorteert op groei in een jaar in plaats van op volume (VS en VK, 300 tot 60.000 zoekopdrachten per maand, minstens +100%). Doel: een boek waar ineens veel naar gezocht wordt zien voordat Amazon vol staat. KDP leest het dagelijks via hjdk-api `lib/buiten.js`.

Nichescan (15 nov 2026): `/api/zoekvraag?niche=NL` (ook US, DE). Koop- en vergelijkvragen met een situatiewoord (voor, zonder, met, onder; for, without; für, ohne) uit DataForSEO top_searches, eens per 7 dagen, met keyword difficulty. Per aanroep hooguit 40 nieuwe top-10-controles (± $0,002 per zoekterm): hoeveel echte vergelijkpagina's er staan. Kans = vaste maandvraag x zwakte (1 = geen vergelijkpagina). Opslag `zoekvraag/niche-<cc>.json`, hooguit NICHE_MAX ($0,35) per aanroep binnen de dagrem. Voor hjdk-api: welke productkeuzehulpen weinig concurrentie hebben.
Sinds 17 nov 2026 ook **zorgverzekering** (NL, plafond $2,50) voor keuzehulp.best/zorgverzekering en **ai-keuze** (US, GB, NL, plafond $2,50) voor de AI-keuzehulp op nexy.help (Henkjan 17 nov: "je krijgt data for SEO budget bij deze"; EXTRA op 17 nov naar $13,50).
Sinds 19 nov 2026 ook **huiskopen** (NL, plafond $0,60): makelaars (ook per plaats), huis kopen, bieden, taxatie en bouwkundige keuring, kosten koper en overdrachtsbelasting, starters, hypotheek en NHG; voor de keuzehulp huis kopen en de makelaars per plaats op keuzehulp.best. De `regex` van een thema mag sindsdien ook een lijst zijn: elk deel een eigen vraag van hooguit 700 termen, zodat een groot onderwerp (hypotheek) een kleiner (makelaar per plaats) niet wegdrukt.
Sinds 19 nov 2026 ook **energie** (NL, plafond $0,40): energieleverancier en energiecontract vergelijken, stroom en gas, vast, variabel en dynamisch contract, terugleverkosten en de leveranciers zelf (twee vragen: begrippen en merknamen); voor keuzehulp.best/energieleverancier-vergelijken.
Sinds 19 nov 2026 ook **stemcoach** (US, GB, NL, ES, MX; plafond $0,60): zangles, stemtraining, spreken en presenteren in het Engels, Spaans en Nederlands; om de vraag naar een online stem- en spreekcoach met Tania Kross te meten.

### connector — gebruik vanuit andere chats
`/api/mcp` (`/mcp?key=<teamsleutel>`): tools `check_demand`, `opportunity_map`, `demand_radar`, `report_outcome`,
`handover`, `handover_note`, `live_signals`.

### handover — deze overdracht
`lib/handover.js`, `lib/components.js`, `/api/handover` (`/overdracht`). Live status per onderdeel, budgetten, open taken,
logboek, codewijzigingen en dit document. Bijwerken: `?op=note|todo|done&key=…`.

### tools — onderzoek en toetsen (eigenaar)
`/api/series` (alleen met teamsleutel; telt sinds 16 dec 2026 als eigen vraag: niet onder de dagrem, wel onder de noodrem ownCap; zoekreeksen en drijvers voor toetsen; met `ads=1` ook voor extra landen GB, BE, CA, CO, BR, SE, FR, gebruikt door de Curaçao-trends van keuzehulp.best/curacao.day, sinds 9 nov 2026 met CA, CO en BR), `/api/collect` (historie uit gratis bronnen), `/api/probe` (t=gmb: Google-bedrijfsprofielen met score en aantal reviews voor max 25 namen per keer, voor de Curaçao-keuzehulpen van hjdk-api; één bron
testen), `/api/status` (gezondheid van de bronnen), `/api/map` en `/api/warmmap` (kansenkaart), `/api/rising` (What came up),
`/api/radar` (oud overzicht), `/api/reviews` (reviews via DataForSEO voor de reviewplek, max 10 taken per dag; op=listings: alle bedrijven op Curaçao via DataForSEO Business Listings ($0,01 per verzoek plus $0,0003 per bedrijf), pagina's van 1000 in de opslag (cw/listings/page-<n>.json), hervat met offset_token, max $3 per dag (CW_LISTINGS_USD), read=<n> leest een pagina gratis; op=catagg&plaats=cw|rotterdam|amsterdam|aruba: aantal bedrijven per soort in die plaats (categories_aggregation), bewaard in cw/catagg/<plaats>.json, hooguit eens per 30 dagen opnieuw (vers=1), max 6 verzoeken per dag, om te zien welke soorten bedrijven op Curaçao ontbreken; op=plaatscat&plaats=rotterdam&cat=<Google-soort, bv. dentist>: alle bedrijven van die soort in die plaats met score, aantal reviews, telefoon, site, adres en tijden (Business Listings), bewaard in plaats/<plaats>/<cat>.json voor 30 dagen, max 14 nieuwe verzoeken per dag, voor de dienstengidsen van keuzehulp.best; op=zaakserp&q=<naam>&plaats=Rotterdam&m=NL[&site=<eigen domein>]: reviewscores van één zaak buiten Google Maps (Trustpilot, Zorgkaart Nederland, Werkspot, Klantenvertellen, Treatwell, Facebook en meer, uit de rich snippets van één Google-zoekopdracht) plus vermeldingen op Reddit, fora en nieuwssites met een ruwe toon (pos, neg, neutraal), ca. $0,002 per zaak, 30 dagen bewaard in zaakserp/, max 200 nieuwe per dag (ZAAKSERP_DAG_MAX); op=gmb: Google-bedrijfsprofielen met score, aantal, site, telefoon, adres, coördinaten, openingstijden en place_id; max 700 opvragingen en $2,50 per dag (GMB_DAY_MAX, GMB_DAY_USD), binnen de DFS-dagrem; 30 dagen cache; &v=2 haalt oude cache zonder telefoon opnieuw op; markten NL, BE, US, DE en CW = Willemstad/Curaçao, die laatste gebruikt de keuzehulp autohuur Curaçao op hjdk-api voor 2 verhuurders per ronde).
Scripts in `tools/` (toetsen van bronnen en het model).

## 5. Geld en grenzen

- **DataForSEO, sinds 24 nov 2026** (Henkjan: "wordt nu gek van de beperking geef me oplossing", daarna "Ok maak dit"): de gewone
  plafonds zijn `DFS_TOTAL_MAX` = $6 (alles samen per UTC-dag) en `DFS_DAILY_MAX` = $5 (alles behalve de opbouw); de potjes van de
  opbouw hieronder blijven gelijk. **Eigen vragen vallen niet meer onder de dagrem**: een check met teamsleutel of teamcookie en
  MCP `check_demand` met teamsleutel lopen via `alsEigen()` (lib/dfs.js) en stoppen pas bij de noodrem `DFS_OWN_MAX` = $15 per
  UTC-dag voor het hele account (tegen een lus die op hol slaat). Bezoekers en automatische rondes houden de gewone rem. Eén melding
  per dag via Telegram zodra het dagtotaal boven `DFS_ALERT` = $4 komt (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`; zonder die twee
  staat het alleen in `dfs/alert-<dag>.json`). Een check zonder gemeten cijfers omdat de rem dicht zat wordt niet meer 6 uur bewaard.
  Wat hieronder over $1,50 en $1 staat is de stand van 7 tot 24 nov.
- **DataForSEO** (7 nov, Henkjan: "zorg dat mn saldo daar niet zo snel opgaat"): alles samen hooguit `DFS_TOTAL_MAX` = $1,50 per
  UTC-dag (hele account, volgens de eigen teller van DataForSEO); daarbinnen de nachtelijke opbouw hooguit `DFS_BUILD_MAX` = $0,75
  en al het andere hooguit `DFS_DAILY_MAX` = $1 (was $4 + $3). Twijfel over de teller = niet betalen. Sinds 16 nov 2026 blijft het
  budget van de opbouw (`DFS_BUILD_MAX`) gereserveerd tot de opbouw van die dag betaald heeft of tot 08:00 UTC, zodat losse aankopen
  (zoekvraag-thema's, checks) vóór 04:00 UTC de nachtelijke opbouw niet meer kunnen verdringen (gebeurde 15 en 16 nov). Sinds
  18 nov 2026 gaat de opbouw voor (hij mislukte ook op 18 nov: de reserve remt alleen de radar zelf, niet MyLevel en hjdk-api op
  hetzelfde account): de opbouw mag zijn eigen `DFS_BUILD_MAX` altijd uitgeven, ook als de rest het dagtotaal al op heeft.
  Sinds 19 nov twee potjes voor de opbouw: de Labs-toplijsten (`DFS_BUILD_LISTS_MAX` = $1,50, alleen op de nacht dat hun geheugen
  verloopt; ze kosten dan ± $1,15) en de rest (`DFS_BUILD_MAX` = $0,75 per dag: zoekvolumes en dagdata). Onder één grens bleef er
  op zo'n nacht niets over voor de zoekvolumes en stond "Will rise" leeg (19 nov). Harde grens voor het hele account:
  `DFS_TOTAL_MAX` + `DFS_BUILD_MAX` + `DFS_BUILD_LISTS_MAX`. Voor al het andere blijven de grenzen gelijk. Zuinig: Google Trends-dagdata
  in de opbouw alleen voor de bovenste 4 groepen per land (`NOW_GOOGLE_CHUNKS`, rest goedkopere DataForSEO Trends), wachtlijst van
  de vroege signalen pas na 3 dagen of bij 900+ termen, verse maanddata in stukken van $0,45 per dag. Kasboek per proces:
  `dfs/ledger/<dag>/<proces>.json`.
- **DataForSEO-geheugen** (4 nov): maanddata (Google Ads-zoekvolumes, Labs-toplijsten) worden `DFS_CACHE_DAYS` (standaard 5)
  dagen bewaard in `dfscache/`; die veranderen één keer per maand maar werden elke nacht opnieuw gekocht. Kasboek per onderdeel
  per dag: `dfs/ledger-<dag>.json` (eigenaar: `/api/probe?t=ledger&days=7`). Stand 4 nov: $151 ingelegd sinds 12 okt, $128 op.
- **Snelheidsgrenzen DataForSEO** (7 nov, mail DataForSEO en foutenlijst): Google Trends live 250 per minuut, Google Ads live
  (zoekvolumes) 12 per minuut, voor het hele account (fout 40202). lib/dfs.js laat per proces hooguit `TRENDS_PER_MIN` (90) /
  `TRENDS_CONC` (6) en `ADS_PER_MIN` (10) / `ADS_CONC` (2) door en wacht bij 40202 tot de volgende minuut (hooguit 2 keer
  opnieuw). Vroege signalen stoppen na 150 s met nieuwe stukken; de rest volgt de volgende ronde. Foutenlijst van DataForSEO (gratis, laatste 7 dagen): `/api/probe?t=errors&api=keywords_data&key=…`.
- **Keepa**: 20 tokens per minuut; marktprijzen gaan voor op het verzamelen.
- **AI Gateway**: dagbudget per project in de opruimlus (standaard $5, env `OPRUIM_BUDGET` in project opruimlus); daarboven een
  goedkoper model (sonnet-5.5 → haiku-5.5). Henkjan 20 okt: te duur = goedkoper model, niet stoppen. Verwacht na 20 okt:
  ± $0,15–0,40 per dag (nachtelijke opbouw ± $0,10 met haiku en geheugen per zoekterm, uurronde feedtitels/prijzen een paar
  cent, events één haiku-vraag per dag); sonnet alleen nog bij een check met AI (± $0,02 per check) en het kansenkaart-advies.
  Gemeten (AI Gateway, project demand_radar): 13-14 okt twee opbouwen met sonnet ± $11,70 (± 510 aanroepen, ± 1.600 in- en
  ± 1.000 uitvoertokens per aanroep; de uitvoer is het duurste deel), 18-20 okt ± $0,60 sonnet per nacht plus ± $0,50 haiku per
  dag (uurronde vroeg elk uur dezelfde feedtitels en prijsoordelen opnieuw). Een nieuwe
  aanroeper gebruikt `askCached` met een `task` en standaard `CHEAP()` (haiku); sonnet alleen voor echt redeneerwerk.
- Nooit een eindpunt dat geld of quotum kost in een lus aanroepen (checks, `op=yt`, `op=refresh`, `prices&run=1`).

## 6. Vaste regels (Henkjan)

- Nederlands, kort, één stap tegelijk vragen; zuinig met tokens.
- Repo is openbaar: nooit sleutels in code, commits of chat; alleen in Vercel (Henkjan plakt ze zelf).
- Alleen opnemen in het model wat in een eerlijke toets aantoonbaar beter voorspelt.
- Echte zoektermen in de eigen taal altijd zichtbaar ("Searched as").
- Alles moet in de cloud blijven draaien, ook als Henkjans computer uit staat.

## 7. Getoetst en afgevallen

Wikipedia-bezoeken, griep, vacatures, VS als voorloper, energieprijzen, Keepa-verkoophistorie: geen winst in de toets (als kenmerk in het
model; VS/DE als voorloper staat sinds 24 nov 2026 wel als eigen lijst met eigen terugtoets in `### overslag`).
Energy-Charts (stroomprijs) mag niet doorgegeven worden. Amazon-bestsellerpagina's, Pinterest- en TikTok-websites, eBay/Etsy:
geblokkeerd vanaf de server.



### surgery-zoekvraag

Surgery-keuzemenu en schone vraagdata (15 november 2026)

Het bestaande thema plastische-chirurgie ondersteunt nu ook ooglaseren, lenzen, staar, tandheelkunde en aanvullende keuze-ingrepen. Versie 3 koopt pas vanaf 16 november, binnen dezelfde thema- en dagrem; geen force refresh. De bestaande cache wordt bij lezen met de strikte ingreep-regex gefilterd en opnieuw ingedeeld. quality meldt bronversie, verwijderde termen en ontbrekende dekking. Ontbrekend volume is onbekend, geen nul. Keywordvolumes zijn overlappende zoekschattingen, geen unieke personen. todayin surgery koppelt alleen ingrepen met aantoonbare aanbiedersbronnen aan publieke dossiers; dunne selecties worden niet geïndexeerd.

## 8. PLAN 16 nov 2026: radar onafhankelijk van DataForSEO (Henkjan: "Ja", uitvoeren)

21 nov 2026, nieuw voorstel (Henkjan: "Radar moet vooral extreem goed voorspellen ... 100 x beter", "Ja doe alle 4"): meetlat tegen de simpele gok, terugtoets op de historie, interne voorspelmarkt (`### fabriek`) en aanbod vóór vraag (`### aanbod`). De vraagproef met eigen advertenties wacht op overleg (wordt meteen een advertentie voor Demand Radar).

Henkjan 16 nov: "Maak Radar extreem onafhankelijk van DataForSEO, ik vind ze duur" en daarna "Ja" op fase 1 plus de top 3 bronnen.
Doel: DataForSEO van ± $45–60 per maand (plus uitzonderingen) naar ± $5 per maand, zonder slechter te voorspellen. Regel blijft:
een gratis bron vervangt een betaalde pas na een eerlijke toets (≥ 150 vergelijkingen, ≥ 70% dezelfde richting, zoals `### bingnow`).

### Stand bij overdracht (16 nov, 12:30 UTC)
- Gedaan: 692533f budget van de nachtelijke opbouw gereserveerd tot hij betaald heeft of 08:00 UTC (losse aankopen verdrongen de
  opbouw op 15 en 16 nov; laatste geslaagde opbouw 14 nov). 0915af7 thema `fear-boek` (US, GB, DE) voor Henkjans KDP-boek over FEAR:
  nog niet gekocht (dagbudget 16 nov op). Haal op na de opbouw van 17 nov: één keer `/api/zoekvraag?thema=fear-boek`, groep `ruis`
  negeren, en geef Henkjan de grootste angsten per markt, stijgers, echte vragen en of de hook klopt (zie hieronder).
- Assessment 16 nov (cijfers 1-10): voorspellen 7,5 (live okt: NL zei 89% kwam 88%, US 93%/89%, DE 89%/81%); onderzoek voor eigen
  projecten 8; kwaliteit metingen 5 (plastische chirurgie v1 vervuild, te lange regex, te krappe themaplafonds → GB/CA/AU leeg);
  betrouwbaarheid 4 (opbouw faalde, tegoed twee keer op, voorpagina zonder teksten sinds 4 nov); kosten 6; leren 4 (0 uitkomsten
  uit kliks/feedback in 29 dagen, voorspellingsboek 0 nagekeken); product 1 (geen domein, Paddle niet live, 0 klanten);
  veiligheid: oude teamsleutel staat in de geschiedenis van de openbare repo (taak 4).

### Fase 1 (eerst, deze week): zelfde data, ± 70% goedkoper
**Uitgevoerd 20 nov 2026 (Henkjan "JA"):** punt 1 (maanddata geldig tot de volgende datamaand, de 16e, hooguit 35 dagen: `nogGeldig` in
lib/dfs.js) en punt 3 (zoekvraag `?bron=suggest`: gratis suggesties van Google en Bing plus één partij Google Ads-volumes; eerst
`&bron=suggest&droog=1` per thema toetsen tegen de bestaande Labs-top-200, gratis; een thema gaat over met veld `bron: 'suggest'` in
THEMA). Punt 2 (wachtrij) en 4 nog open.
1. Maanddata één keer per maand: `DFS_CACHE_DAYS` standaard 5 → 35 (lib/dfs.js `cacheDays`); Google Ads-volumes en Labs-lijsten
   veranderen maandelijks.
2. Wachtrij in plaats van live voor alles wat niet direct hoeft (Google Ads search_volume via task_post/task_get, zoals Amazon in
   lib/amazonsales.js): goedkoper per taak, tot 1.000 termen per taak.
3. Zoekvraag-thema's (api/zoekvraag.js) zonder Labs top_searches ($0,30–0,90 per thema): termen verzamelen via gratis suggesties
   (Google `https://suggestqueries.google.com/complete/search?client=firefox&hl=<taal>&gl=<cc>&q=<zaad + a..z>`, Bing
   `https://api.bing.com/osjson.aspx?query=`, YouTube `client=firefox&ds=yt`), daarna één partij volumes (search_volume, ≤ 1.000
   termen per taak). Eerst toetsen op een bestaand thema (curacao, al in opslag): hoeveel van de top-200 termen vindt de gratis route?
4. Bedrijvenlijsten Curaçao (api/reviews op=listings/gmb, CW_LISTINGS_USD $3/dag, GMB_DAY_USD $2,50/dag) voor hjdk-api: eenmaal
   compleet, daarna hooguit maandelijks verversen.
5. Kasboek: `/api/probe?t=ledger&days=30` (teamsleutel) vóór en na, per proces; MyLevel-vraagradar (repo mylevel) gebruikt hetzelfde
   DataForSEO-account.

### Top 3 bronnen erbij (gratis)
1. Eigen archief van zoeksuggesties: elke dag per land (NL, DE, US, later wereldwijd) de suggesties voor de kijklijst-zaden
   (Google, Bing, YouTube) vastleggen in Blob `suggest/<cc>/<dag>.json`; nieuw verschenen suggestie = tip van bron `suggest` in het
   voorspellingsboek (`### ledger`). Na 90 dagen eigen dagreeksen.
2. Bing-zoekwoorden (Bing Webmaster API, sleutel `BING_WEBMASTER_KEY` staat al in Vercel): volumes per land per week; verhouding
   Google/Bing per land en categorie leren op de termen die al beide hebben; daarna Google schatten uit Bing. Uitbreiding van `### bingnow`.
3. Vraagmeter via Clickmind (hjdk-api): één vaste PropellerAds-campagne, $1–2 per dag, CPA 0,01, 8 advertenties met elk een
   onderwerp per land; klikratio en gedrag op de landingspagina = vraagindex per onderwerp per land. Starten kost een slot: alleen
   met Henkjans akkoord, binnen de budgetregels (campagne-skill). Eerst ijken tegen zoekvolumes.
Daarna: Wikipedia-paginaweergaven (wereldwijd, elke taal, gratis), Companies House (VK, gratis sleutel van Henkjan) en CBS StatLine
(oprichtingen per sector), crt.sh (nieuwe sites met trefwoord), merkaanvragen (USPTO/EUIPO), Apple Podcasts-hitlijsten, YouTube Data
API, Ticketmaster (account Henkjan), Curaçao Tourist Board en luchthaven (bezoekers per land: ground truth voor Curaçao).
Niet: vacatures, energie, Keepa-historie, VS als voorloper (getoetst, geen winst); Google Trends zelf uitlezen, Reddit en OpenSky
commercieel (juridisch grijs); Amazon-bestsellers, Pinterest, TikTok, eBay/Etsy (geblokkeerd).

### Fase 3: DataForSEO alleen als maandelijks ijkpunt
Eén partij per maand (± $2–5) om de gratis schattingen bij te stellen en het voorspellingsboek na te kijken.

### Voorspellingen Curaçao (16 nov, nakijken februari 2027; bron: thema curacao, opgeslagen 10 nov, okt 2025–sep 2026)
1. Geen WK-halo voor reizen: VS-reistermen januari 2027 ± 11,3 mln (± 10%), niet hoger (juni 2026 was 31,7 mln door het WK).
2. Nederland krimpt: januari 2027 ± 3,8 mln (jan 2026 4,6 mln, mediaan −18%); januari blijft boekpiek (vluchten 3× december).
3. Canada groeit: hotelzoekopdrachten februari 2027 ± 14% boven februari 2026.
4. Duitsland: december 2026 ± 1,0 mln (dec 2025 0,93 mln).
5. Colombia piekt juni-juli (hotels juli), niet in de winter; Brazilië −19%.

### Alleen Henkjan
Teamsleutel vervangen (taak 4) · ANTHROPIC_API_KEY in Vercel voor de radarteksten · akkoord op de vraagmeter-campagne ·
gratis sleutel Companies House · Ticketmaster-account · CZDS-aanvraag (.com-zonebestand) als we domeinregistraties willen.



### Sealed Intent vraagonderzoek (16 november 2026)
Op expliciet verzoek: twee 7-daagse gecachete thema's in api/zoekvraag.js. sealed-beslismomenten meet NL/DE/US/GB/CA/AU (max $0,95); sealed-talen FR/ES/IT (max $0,55). De eenmalige extra dagruimte stijgt vandaag met $2; morgen vervalt die automatisch. API geeft aankoopkosten, bronfouten en ontbrekende markten terug. Dit zijn overlappende zoektermramingen, geen unieke mensen of volledige marktvraag. Geen herhaalde refresh of betaalde advertenties.

Sinds 18 nov 2026 ook batterij (NL, DE, US; plafond $0,60): stekker- en balkonbatterij, thuisbatterij en batteriespeicher, powerbank, powerstation en solargenerator, met merken (EcoFlow, Jackery, Bluetti, Anker, Zendure, Marstek) en groepen kosten en vragen. Voor de batterij-keuzehulpen op keuzehulp.best, whichtobuy.best en kaufberater.best (Henkjan: "Check de battery keuzehulpen met demandradar en doe een totale update").

Sinds 18 nov 2026 ook hanglamp (NL, BE; plafond $0,50) en wellness (NL, BE, DE; plafond $0,80): barrel-, buiten- en infraroodsauna, saunakachels, hottub en jacuzzi, ijsbad en massagestoel, met groepen kosten en stroom, plaatsen en vergunning, gezondheid, winkel en merk, en serp van vijf hoofdtermen. Voor de high-ticket-keuzehulpen op keuzehulp.best en de gidsen op gids.kadoly.com (Henkjan: "Ok we doen eerst europa ... Kijk goed naar demand radar . En zet de goede content erbij").

Sinds 21 nov 2026 ook voorspelspel (NL, US; plafond $0,30; via gratis suggesties, alleen het zoekvolume betaald): voorspellen, gelijk krijgen, wedden, witte kerst en benzineprijs, om de domeinnaam van het voorspelspel zonder geld ("Zei ik toch" / "Called it") op echte zoekvraag te kiezen.
Sinds 24 nov 2026 ook **muziek-medicijn** (NL, BE, US, GB; plafond $0,45; via gratis suggesties; vrij op 24 nov op Henkjans woord "Demandradar kun je nu inzetten"): muziek en gezondheid (dementie, pijn en operatie, slaap, stress en angst, hersenen en Parkinson, zingen, therapie, baby en kind, klank en frequentie) voor het dossier Muziek als medicijn op taniakross.media in NL en EN.
Sinds 21 nov 2026 ook meubels (NL, BE; plafond $0,50): eettafel, dressoir en ladekast, tv-meubel, console- en salontafel, bed, kamado, met groepen materiaal, vorm en maat, stijl. Voor de keuring van Droppery-producten (hjdk-api lib/dpkeur.js: vraag is een van de vier punten) en de meubelgidsen op gids.kadoly.com (Henkjan: "Zet alles van droppery in de winkel. En maak er de juiste content bij ... doe alles met demandradar").

Sinds 21 nov 2026 ook sieraden (NL, BE; plafond $0,50): ketting, armband, oorbellen, ring, horloge, naam en gepersonaliseerd, materiaal, voor wie, cadeaumoment. Voor de sieradenmerken van Orderchamp in Kadoly en een sieradengids op gids.kadoly.com (Henkjan: "ik wil daarvoor gaan met de kerst").

