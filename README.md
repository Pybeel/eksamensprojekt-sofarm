# Sofarm – Eksamensprojekt

Webapp der holder styr på søernes placering i en sofarm (Opgave 1).
Webappen har en **serverdel** (Node.js, `server.js`) der gemmer databasen over søerne,
og en **klientdel** (HTML, CSS og JavaScript) hvor man kan se farmen og flytte søer med drag-and-drop.

Der bruges **ingen tredjepartsbiblioteker** – kun Nodes indbyggede moduler.

## Sådan startes webappen

Kræver Node.js 18 eller nyere.

```
node server.js
```

Åbn derefter <http://localhost:3000> i browseren.

> **Obs:** Åbn ikke `index.html` direkte ved at dobbeltklikke på filen (`file:///…`).
> Siderne henter data fra serveren, så browseren blokerer kaldene til `/api/…` (CORS-fejl),
> og login virker ikke. Start altid serveren og brug adressen ovenfor.

Første gang serveren starter, laves databasen `data/farm.json` ud fra startdataene i `data/start-farm.json`.
Vil man starte forfra med startdataene, sletter man bare `data/farm.json` og genstarter serveren.

### Demo-brugere

| Brugernavn | Adgangskode | Rolle | Må |
| --- | --- | --- | --- |
| `leder` | `Sofarm2026` | driftsleder | se farmen, flytte søer, registrere tilgang/afgang, bekræfte og fortryde flytninger |
| `assistent` | `Assistent2026` | assistent | se farmen og bekræfte, at en flytning er udført |

Nye brugere (eller ny adgangskode) laves med:

```
node opret-bruger.js <brugernavn> <adgangskode> <leder|assistent>
```

Adgangskoder gemmes som scrypt-hash med salt i `data/brugere.json` – aldrig i klartekst.
Demo-koderne står her i README'en, så de skal skiftes, hvis webappen skal bruges i virkeligheden.

### Indstillinger

| Miljøvariabel | Standard | Betydning |
| --- | --- | --- |
| `PORT` | `3000` | Porten serveren kører på |
| `FRIST_MINUTTER` | `60` | Hvor længe en flytning må vente på at blive bekræftet, før den rulles tilbage |
| `DATA_MAPPE` | `data` | Mappen hvor `farm.json` gemmes (bruges af testene) |

Til præsentationen kan fristen sættes ned, så man kan vise tilbagerulningen:
`FRIST_MINUTTER=1 node server.js` (PowerShell: `$env:FRIST_MINUTTER=1; node server.js`).

### Tests

```
npm test
```

Testene ligger i `test/` og bruger Nodes indbyggede testmodul (`node:test`).
`regler.test.js` tester reglerne, og `server.test.js` starter den rigtige server med en midlertidig database
og tester login, rettigheder, flytninger, tilgang, afgang, tilbagerulning og at data bliver gemt.

## Mappestruktur

```
server.js             Serverdelen: API, login, database og filer til browseren
opret-bruger.js       Lav en ny bruger / skift adgangskode
package.json          npm start / npm test
index.html            Login-side
farm.html             Oversigt over stalde, stier og søer + flytteliste og dialoger
designsystem.html     Oversigt over farver, typografi og komponenter
css/
  variabler.css       Design tokens: farver, fonte, afstande (ret her først!)
  base.css            Nulstilling, typografi og layout (container, sektion, gitter)
  komponenter.css     Header, knapper, formularer, beskeder, stald, sti, so, dialog, tabel
js/
  regler.js           Reglerne for flytning – bruges af BÅDE klienten og serveren
  api.js              Lille hjælpefunktion til at kalde serverens API
  login.js            Login-siden
  script.js           Farm-siden: henter farmen, tegner den, drag-and-drop, dialoger
data/
  start-farm.json     Startdata: stalde, stier og søer
  brugere.json        Brugere (med hashede adgangskoder)
  farm.json           Databasen (laves automatisk, ligger ikke i git)
test/
  regler.test.js      Test af reglerne
  server.test.js      Test af serveren og API'et
assets/
  images/             Billeder
  icons/              Ikoner
```

## Stalde og regler for flytning

Farmen har 5 stalde: gyltestald, løbestald, drægtighedsstald, farestald og (som udvidelse) en sygestald.
Hver stald har et antal stier med en kapacitet (fx 1 so pr. faresti).

Reglerne står **ét sted**, i `js/regler.js`, og bruges af både klienten og serveren:

| Fra | Må flyttes direkte til |
| --- | --- |
| Gyltestald | løbestald, sygestald |
| Løbestald | drægtighedsstald, sygestald |
| Drægtighedsstald | farestald, løbestald (hvis soen ikke blev drægtig), sygestald |
| Farestald | drægtighedsstald, sygestald (opgaven: **ikke** direkte til løbestald) |
| Sygestald | gyltestald, løbestald, drægtighedsstald, farestald |

- Flytning mellem to stier i **samme** stald er altid tilladt.
- En sti må aldrig overfyldes.
- Klienten tjekker reglerne for at give besked med det samme (stierne bliver grønne/røde, mens man trækker).
  Serveren tjekker dem **igen**, før databasen ændres, så ingen kan snyde ved at sende en forespørgsel uden om UI'et.

### Flytteliste, bekræftelse og tilbagerulning

En ændring i databasen er en **ønsket** flytning. Når en so flyttes i webappen:

1. Soen står i den nye sti i databasen, men kommer også på **flyttelisten**, som kan udskrives til assistenterne.
2. Indtil flytningen er udført, står soen stadig fysisk i sin gamle sti. Derfor **holdes hendes gamle plads fri**
   (den tæller med i stiens antal), og hun kan ikke flyttes igen.
3. Når soen er flyttet, trykker en assistent eller leder på **Udført**.
4. En leder kan **fortryde** flytningen. Bliver den ikke bekræftet inden for fristen (`FRIST_MINUTTER`),
   ruller serveren den automatisk tilbage. Fordi den gamle plads blev holdt fri, er der altid plads til at rulle tilbage.

## API

Alle svar er JSON. Fejl har formen `{ "fejl": "besked til brugeren" }` og en passende statuskode
(400 ugyldige data / regel brudt, 401 ikke logget ind, 403 forkert rolle, 404 findes ikke, 413 for meget data,
415 ikke JSON, 429 for mange forkerte logins).

Alle `POST` skal sendes med `Content-Type: application/json`. Login sker med en `HttpOnly`-cookie, som browseren selv sender med.

| Metode | Adresse | Data | Hvem | Svar |
| --- | --- | --- | --- | --- |
| POST | `/api/login` | `{ brugernavn, adgangskode }` | alle | `{ brugernavn, rolle }` + cookie |
| POST | `/api/logout` | – | alle | `{ besked }` |
| GET | `/api/mig` | – | logget ind | `{ brugernavn, rolle }` |
| GET | `/api/farm` | – | logget ind | hele farmen (se nedenfor) |
| GET | `/api/soeer/:id` | – | logget ind | `{ so, stald, flytning }` |
| POST | `/api/flyt` | `{ soId, tilSti }` | leder | `{ besked, farm }` |
| POST | `/api/tilgang` | `{ id, navn, alder, sti, bemaerkning }` | leder | `{ besked, farm }` |
| POST | `/api/afgang` | `{ soId, aarsag }` (`død`, `solgt` eller `slagtet`) | leder | `{ besked, farm }` |
| POST | `/api/flytninger/:soId/bekraeft` | – | leder, assistent | `{ besked, farm }` |
| POST | `/api/flytninger/:soId/fortryd` | – | leder | `{ besked, farm }` |

`farm` ser sådan ud:

```json
{
  "stalde": [{ "id": "gylte", "navn": "Gyltestald", "stier": [{ "id": "G1", "kapacitet": 6 }] }],
  "soeer": [{ "id": 1001, "navn": "Bella", "alder": 7, "sti": "G1", "bemaerkning": "",
              "registreret": "2026-12-01T07:00:00.000Z", "historik": [{ "tid": "…", "tekst": "…", "af": "leder" }] }],
  "flytninger": [{ "soId": 1002, "fra": "G1", "til": "L3", "af": "leder", "tid": "…", "frist": "…" }],
  "afgange": [{ "id": 1026, "navn": "Grethe", "alder": 41, "sti": "S1", "aarsag": "død", "tid": "…", "af": "leder" }],
  "fristMinutter": 60
}
```

## Sikkerhed (kort)

- Adgangskoder hashes med scrypt + salt. Login-tokens er tilfældige (32 bytes) og ligger i en `HttpOnly`, `SameSite=Strict`-cookie.
- Efter 5 forkerte forsøg spærres brugernavnet i 1 minut.
- Kun HTML-filer i roden og filer i `css/`, `js/` og `assets/` kan hentes – fx ikke `data/brugere.json` eller `server.js`.
- Alle data fra klienten tjekkes på serveren (typer, længder, regler). Klienten viser navne med `textContent`, så HTML i et navn ikke bliver kørt.
- Databasen gemmes i en midlertidig fil, der omdøbes bagefter, så den aldrig bliver halvt skrevet. Er filen ødelagt, starter serveren ikke (så den ikke overskrives).

## Sådan bruges designsystemet

1. **Ret værdierne i `css/variabler.css`** til farver, fonte og afstande fra Figma.
2. Brug altid variablerne i CSS, fx `color: var(--farve-primaer);`, i stedet for faste værdier.
3. Byg sider med de færdige klasser: `.stald`, `.sti`, `.so`, `.knap`, `.felt`, `.besked`, `.tabel`.
4. Åbn `designsystem.html` for at se alle elementer samlet.

## Navngivning af klasser (BEM)

- `.sti`: komponenten
- `.sti__antal`: en del af komponenten (to understreger)
- `.sti--fuld`: en variant/tilstand (to bindestreger)

## Krav fra opgaven (Opgave 1)

| Krav | Status |
| --- | --- |
| Mindst 4 stalde (gylte, løbe, drægtighed, fare) med stier | Klar (+ sygestald) |
| Serverdel der gemmer databasen over søer | Klar (`server.js`, `data/farm.json`) |
| Hent farmens tilstand fra serveren ved opstart, før man kan ændre noget | Klar |
| Info om hele farmen og om de enkelte søer | Klar (overblik + dialog med data og historik) |
| Registrér tilgang (ny so med id, navn, alder m.m.) | Klar |
| Registrér afgang (so dør, sælges eller slagtes) | Klar |
| Drag-and-drop af søer mellem stier | Klar (+ "Flyt til" i dialogen, så det også virker på mobil) |
| Regler: ugyldige flytninger og overfyldte stier (klient + server) | Klar (`js/regler.js`) |
| Login, så kun bestemte personer kan flytte søer | Klar (roller: leder og assistent) |
| Flytteliste til assistenterne (valgfri) | Klar (kan udskrives) |
| Bekræft eller rul tilbage efter en frist (valgfri) | Klar |
| Responsivt og brugervenligt UI med fejlhåndtering | Klar (beskeder til fejl/succes) |
| Testet grundigt | `npm test` (32 tests) |
| Design udarbejdet i Figma | Klar (Figma-værdierne ligger i `css/variabler.css`) |
