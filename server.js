// ==========================================================
// SERVER
// ----------------------------------------------------------
// Serverdelen af Sofarm. Skrevet uden eksterne biblioteker,
// kun med Nodes indbyggede moduler.
//
//  - Sender HTML, CSS og JS til browseren
//  - Gemmer databasen over søerne i data/farm.json
//  - Tjekker login, og at kun en driftsleder må ændre farmen
//  - Tjekker de samme regler som klienten (js/regler.js)
//  - Ruller flytninger tilbage, hvis de ikke bliver bekræftet
//    inden for fristen
//
// Start:  node server.js   ->   http://localhost:3000
// ==========================================================

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Regler = require("./js/regler.js");

// ---------- INDSTILLINGER ----------
// Kan ændres med miljøvariabler, fx: FRIST_MINUTTER=2 node server.js
const PORT = process.env.PORT !== undefined ? Number(process.env.PORT) : 3000;
const DATA_MAPPE = process.env.DATA_MAPPE || path.join(__dirname, "data");
const FRIST_MINUTTER = Number(process.env.FRIST_MINUTTER) || 60; // tid til at udføre en flytning
const SESSION_TIMER = 8;          // så længe man er logget ind
const MAX_FEJL_LOGIN = 5;         // forkerte forsøg før en bruger spærres kortvarigt
const SPAERRING_SEKUNDER = 60;
const MAX_BODY = 10000;           // max størrelse på data fra klienten (bytes)


// ==========================================================
// 1. DATABASE
// Hele farmen ligger i én JSON-fil. Den læses ind ved start og
// gemmes efter hver ændring.
// ==========================================================

class Database {
  constructor(mappe) {
    this.fil = path.join(mappe, "farm.json");

    // Første gang: lav databasen ud fra startdata
    if (!fs.existsSync(this.fil)) {
      fs.mkdirSync(mappe, { recursive: true });
      fs.copyFileSync(path.join(__dirname, "data", "start-farm.json"), this.fil);
      console.log("Ny database oprettet ud fra data/start-farm.json");
    }

    // Er filen ødelagt, stopper serveren hellere end at overskrive den
    try {
      this.farm = JSON.parse(fs.readFileSync(this.fil, "utf8"));
    } catch (fejl) {
      throw new Error("Kan ikke læse " + this.fil + ": " + fejl.message);
    }
  }

  // Gem først i en midlertidig fil og omdøb den bagefter.
  // Så bliver databasen aldrig halvt skrevet, hvis serveren går ned.
  gem() {
    const midlertidig = this.fil + ".tmp";
    fs.writeFileSync(midlertidig, JSON.stringify(this.farm, null, 2));
    fs.renameSync(midlertidig, this.fil);
  }
}

const db = new Database(DATA_MAPPE);
const brugere = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "brugere.json"), "utf8"));


// ==========================================================
// 2. LOGIN OG SESSIONER
// Adgangskoder gemmes som scrypt-hash med salt, aldrig i klartekst.
// Efter login får browseren en tilfældig nøgle (token) i en cookie.
// ==========================================================

const sessioner = new Map();  // token -> { brugernavn, rolle, udloeber }
const fejlLogins = new Map(); // brugernavn -> { antal, spaerretTil }

function hashKode(kode, salt) {
  return crypto.scryptSync(kode, salt, 64).toString("hex");
}

function kodeErRigtig(bruger, kode) {
  // Er brugeren ukendt, regner vi alligevel en hash ud,
  // så svaret tager lige lang tid (man kan ikke gætte brugernavne)
  const salt = bruger ? bruger.salt : "ukendt-bruger";
  const hash = Buffer.from(hashKode(kode, salt), "hex");
  if (!bruger) return false;
  const gemt = Buffer.from(bruger.hash, "hex");
  return hash.length === gemt.length && crypto.timingSafeEqual(hash, gemt);
}

function laesCookie(req, navn) {
  const cookies = req.headers.cookie || "";
  for (const del of cookies.split(";")) {
    const [noegle, ...vaerdi] = del.trim().split("=");
    if (noegle === navn) return vaerdi.join("=");
  }
  return null;
}

function hentSession(req) {
  const token = laesCookie(req, "sofarm_token");
  if (!token) return null;
  const session = sessioner.get(token);
  if (!session) return null;
  if (session.udloeber < Date.now()) {
    sessioner.delete(token);
    return null;
  }
  return session;
}

// Kun brugere med den rigtige rolle må ændre farmen
function kraevLeder(session) {
  if (session.rolle !== "leder") {
    throw new HttpFejl(403, "Kun en driftsleder må ændre farmen.");
  }
}

async function login(req, res) {
  const data = await laesBody(req);
  const brugernavn = typeof data.brugernavn === "string" ? data.brugernavn.trim().toLowerCase() : "";
  const kode = typeof data.adgangskode === "string" ? data.adgangskode : "";

  // For mange forkerte forsøg? Så må brugeren vente lidt
  const forsoeg = fejlLogins.get(brugernavn);
  if (forsoeg && forsoeg.spaerretTil > Date.now()) {
    throw new HttpFejl(429, "For mange forkerte forsøg. Prøv igen om et minut.");
  }

  const bruger = brugere.find((b) => b.brugernavn === brugernavn);
  if (!kodeErRigtig(bruger, kode)) {
    const antal = (forsoeg ? forsoeg.antal : 0) + 1;
    const spaerretTil = antal >= MAX_FEJL_LOGIN ? Date.now() + SPAERRING_SEKUNDER * 1000 : 0;
    fejlLogins.set(brugernavn, { antal: antal >= MAX_FEJL_LOGIN ? 0 : antal, spaerretTil, sidst: Date.now() });
    throw new HttpFejl(401, "Forkert brugernavn eller adgangskode.");
  }

  fejlLogins.delete(brugernavn);
  const token = crypto.randomBytes(32).toString("hex");
  sessioner.set(token, {
    brugernavn: bruger.brugernavn,
    rolle: bruger.rolle,
    udloeber: Date.now() + SESSION_TIMER * 60 * 60 * 1000
  });

  // HttpOnly: JavaScript kan ikke læse cookien. SameSite=Strict: andre sider kan ikke bruge den.
  res.setHeader("Set-Cookie", "sofarm_token=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + SESSION_TIMER * 3600);
  sendJson(res, 200, { brugernavn: bruger.brugernavn, rolle: bruger.rolle });
}

function logout(req, res) {
  const token = laesCookie(req, "sofarm_token");
  if (token) sessioner.delete(token);
  res.setHeader("Set-Cookie", "sofarm_token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
  sendJson(res, 200, { besked: "Du er logget ud." });
}


// ==========================================================
// 3. HJÆLPEFUNKTIONER TIL SVAR OG FORESPØRGSLER
// ==========================================================

// En fejl med en HTTP-statuskode, fx 400 eller 404
class HttpFejl extends Error {
  constructor(status, besked) {
    super(besked);
    this.status = status;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

// Læs JSON-data fra klienten (fx en ny so)
function laesBody(req) {
  return new Promise((resolve, reject) => {
    let tekst = "";
    let forStor = false;

    req.on("data", (del) => {
      if (forStor) return;
      tekst += del;
      if (tekst.length > MAX_BODY) forStor = true;
    });

    req.on("end", () => {
      if (forStor) return reject(new HttpFejl(413, "For meget data."));
      if (tekst === "") return resolve({});
      try {
        const data = JSON.parse(tekst);
        if (data === null || typeof data !== "object" || Array.isArray(data)) {
          return reject(new HttpFejl(400, "Ugyldige data."));
        }
        resolve(data);
      } catch {
        reject(new HttpFejl(400, "Ugyldig JSON."));
      }
    });

    req.on("error", reject);
  });
}

function nu() {
  return new Date().toISOString();
}

// Skriv en linje i soens historik (nyeste først, max 50 linjer)
function tilfoejHistorik(so, tekst, af) {
  so.historik.unshift({ tid: nu(), tekst, af });
  so.historik = so.historik.slice(0, 50);
}

// Det, klienten får at se: hele farmen + fristen for flytninger
function farmTilKlient() {
  return {
    stalde: db.farm.stalde,
    soeer: db.farm.soeer,
    flytninger: db.farm.flytninger,
    afgange: db.farm.afgange.slice(-20),
    fristMinutter: FRIST_MINUTTER
  };
}


// ==========================================================
// 4. FLYTNINGER DER IKKE BLIVER BEKRÆFTET
// Ændringer i databasen er ØNSKEDE flytninger. Bliver de ikke
// bekræftet inden for fristen, rulles de tilbage.
// ==========================================================

function rulGamleFlytningerTilbage() {
  const tid = Date.now();
  const gamle = db.farm.flytninger.filter((flytning) => new Date(flytning.frist).getTime() <= tid);
  if (gamle.length === 0) return;

  for (const flytning of gamle) {
    const so = Regler.findSo(db.farm, flytning.soId);
    if (so) {
      so.sti = flytning.fra; // soens gamle plads var holdt fri, så der er altid plads
      tilfoejHistorik(so, "Flytning til sti " + flytning.til + " rullet tilbage: ikke bekræftet inden for fristen.", "system");
    }
  }

  db.farm.flytninger = db.farm.flytninger.filter((flytning) => !gamle.includes(flytning));
  db.gem();
  console.log(gamle.length + " flytning(er) rullet tilbage");
}

// Ryd op hvert 30. sekund: gamle flytninger, udløbne sessioner
// og gamle forkerte login-forsøg (så listerne ikke vokser for evigt)
setInterval(() => {
  rulGamleFlytningerTilbage();
  const tid = Date.now();
  for (const [token, session] of sessioner) {
    if (session.udloeber < tid) sessioner.delete(token);
  }
  for (const [brugernavn, forsoeg] of fejlLogins) {
    if (forsoeg.spaerretTil < tid && forsoeg.sidst < tid - 15 * 60 * 1000) fejlLogins.delete(brugernavn);
  }
}, 30 * 1000).unref();


// ==========================================================
// 5. API (data til og fra klienten)
// ==========================================================

async function haandterApi(req, res, adresse) {
  const metode = req.method;

  // Alle POST-forespørgsler skal sende JSON. Så kan en fremmed
  // hjemmeside ikke sende en almindelig formular til vores API.
  if (metode === "POST" && !(req.headers["content-type"] || "").startsWith("application/json")) {
    throw new HttpFejl(415, "Data skal sendes som JSON.");
  }

  // Sørg for at gamle flytninger er rullet tilbage, før vi svarer
  rulGamleFlytningerTilbage();

  if (metode === "POST" && adresse === "/api/login") return login(req, res);
  if (metode === "POST" && adresse === "/api/logout") return logout(req, res);

  // Alt herunder kræver login
  const session = hentSession(req);
  if (!session) {
    throw new HttpFejl(401, "Du er ikke logget ind.");
  }

  // Hvem er logget ind?
  if (metode === "GET" && adresse === "/api/mig") {
    return sendJson(res, 200, { brugernavn: session.brugernavn, rolle: session.rolle });
  }

  // Hele farmen: stalde, stier, søer og flytninger
  if (metode === "GET" && adresse === "/api/farm") {
    return sendJson(res, 200, farmTilKlient());
  }

  // Information om én so
  const soMatch = adresse.match(/^\/api\/soeer\/(\d{1,6})$/);
  if (metode === "GET" && soMatch) {
    const so = Regler.findSo(db.farm, Number(soMatch[1]));
    if (!so) throw new HttpFejl(404, "Soen findes ikke.");
    const fundet = Regler.findSti(db.farm, so.sti);
    return sendJson(res, 200, {
      so,
      stald: fundet ? fundet.stald.navn : "",
      flytning: Regler.findFlytning(db.farm, so.id)
    });
  }

  // Flyt en so til en anden sti
  if (metode === "POST" && adresse === "/api/flyt") {
    kraevLeder(session);
    const data = await laesBody(req);
    const soId = Number(data.soId);
    const tilSti = String(data.tilSti || "");

    const fejl = Regler.tjekFlytning(db.farm, soId, tilSti);
    if (fejl) throw new HttpFejl(400, fejl);

    const so = Regler.findSo(db.farm, soId);
    const fraSti = so.sti;
    so.sti = tilSti;
    db.farm.flytninger.push({
      soId,
      fra: fraSti,
      til: tilSti,
      af: session.brugernavn,
      tid: nu(),
      frist: new Date(Date.now() + FRIST_MINUTTER * 60 * 1000).toISOString()
    });
    tilfoejHistorik(so, "Skal flyttes fra sti " + fraSti + " til sti " + tilSti + ".", session.brugernavn);
    db.gem();

    return sendJson(res, 200, {
      besked: "#" + so.id + " skal flyttes fra sti " + fraSti + " til sti " + tilSti + ". Den står nu på flyttelisten.",
      farm: farmTilKlient()
    });
  }

  // Ny so udefra (tilgang)
  if (metode === "POST" && adresse === "/api/tilgang") {
    kraevLeder(session);
    const data = await laesBody(req);
    const ny = {
      id: data.id,
      navn: typeof data.navn === "string" ? data.navn.trim() : (data.navn === undefined ? "" : data.navn),
      alder: data.alder,
      sti: String(data.sti || ""),
      bemaerkning: typeof data.bemaerkning === "string" ? data.bemaerkning.trim() : (data.bemaerkning === undefined ? "" : data.bemaerkning)
    };

    const fejl = Regler.tjekNySo(db.farm, ny);
    if (fejl) throw new HttpFejl(400, fejl);

    const so = { ...ny, registreret: nu(), historik: [] };
    tilfoejHistorik(so, "Registreret som tilgang i sti " + so.sti + ".", session.brugernavn);
    db.farm.soeer.push(so);
    db.gem();

    return sendJson(res, 200, {
      besked: "#" + so.id + (so.navn ? " " + so.navn : "") + " er registreret i sti " + so.sti + ".",
      farm: farmTilKlient()
    });
  }

  // En so forlader farmen (afgang), fx fordi hun er død
  if (metode === "POST" && adresse === "/api/afgang") {
    kraevLeder(session);
    const data = await laesBody(req);
    const so = Regler.findSo(db.farm, Number(data.soId));
    if (!so) throw new HttpFejl(404, "Soen findes ikke.");
    if (!Regler.AARSAGER.includes(data.aarsag)) throw new HttpFejl(400, "Vælg en årsag til afgangen.");

    // Ventede hun på at blive flyttet, er den flytning ikke længere aktuel
    db.farm.flytninger = db.farm.flytninger.filter((flytning) => flytning.soId !== so.id);
    db.farm.soeer = db.farm.soeer.filter((s) => s.id !== so.id);
    db.farm.afgange.push({
      id: so.id,
      navn: so.navn,
      alder: so.alder,
      sti: so.sti,
      aarsag: data.aarsag,
      tid: nu(),
      af: session.brugernavn
    });
    db.gem();

    return sendJson(res, 200, {
      besked: "#" + so.id + (so.navn ? " " + so.navn : "") + " er registreret som afgået (" + data.aarsag + ").",
      farm: farmTilKlient()
    });
  }

  // Bekræft at en flytning er udført, eller fortryd den
  const flytMatch = adresse.match(/^\/api\/flytninger\/(\d{1,6})\/(bekraeft|fortryd)$/);
  if (metode === "POST" && flytMatch) {
    const handling = flytMatch[2];
    // Assistenter må bekræfte (de udfører flytningen), kun ledere må fortryde
    if (handling === "fortryd") kraevLeder(session);

    const soId = Number(flytMatch[1]);
    const flytning = Regler.findFlytning(db.farm, soId);
    if (!flytning) throw new HttpFejl(404, "Flytningen findes ikke (måske er den allerede bekræftet eller rullet tilbage).");

    const so = Regler.findSo(db.farm, soId);
    let besked;
    if (handling === "bekraeft") {
      tilfoejHistorik(so, "Flytning til sti " + flytning.til + " udført.", session.brugernavn);
      besked = "Flytningen af #" + soId + " til sti " + flytning.til + " er bekræftet.";
    } else {
      so.sti = flytning.fra;
      tilfoejHistorik(so, "Flytning til sti " + flytning.til + " fortrudt.", session.brugernavn);
      besked = "Flytningen af #" + soId + " er fortrudt. Soen står igen i sti " + flytning.fra + ".";
    }

    db.farm.flytninger = db.farm.flytninger.filter((f) => f !== flytning);
    db.gem();
    return sendJson(res, 200, { besked, farm: farmTilKlient() });
  }

  throw new HttpFejl(404, "Ukendt adresse.");
}


// ==========================================================
// 6. FILER TIL BROWSEREN (HTML, CSS, JS, billeder)
// Kun HTML-filer i roden og filer i css/, js/ og assets/ må hentes.
// Så kan ingen hente fx data/brugere.json eller server.js.
// ==========================================================

const FILTYPER = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const TILLADTE_MAPPER = ["css", "js", "assets"];

function sendFil(req, res, adresse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Metoden er ikke tilladt");
  }

  const ikkeFundet = () => {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Siden findes ikke");
  };

  let filnavn;
  try {
    filnavn = decodeURIComponent(adresse);
  } catch {
    return ikkeFundet();
  }
  if (filnavn === "/") filnavn = "/index.html";

  const fuldSti = path.join(__dirname, path.normalize(filnavn));
  const relativ = path.relative(__dirname, fuldSti);
  const dele = relativ.split(path.sep);
  const tilladt =
    !relativ.startsWith("..") &&
    FILTYPER[path.extname(fuldSti)] &&
    ((dele.length === 1 && relativ.endsWith(".html")) || TILLADTE_MAPPER.includes(dele[0]));

  if (!tilladt) return ikkeFundet();

  fs.readFile(fuldSti, (fejl, indhold) => {
    if (fejl) return ikkeFundet();
    res.writeHead(200, { "Content-Type": FILTYPER[path.extname(fuldSti)] });
    res.end(req.method === "HEAD" ? undefined : indhold);
  });
}


// ==========================================================
// 7. START SERVEREN
// ==========================================================

const server = http.createServer(async (req, res) => {
  // Lidt ekstra sikkerhed i alle svar
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");

  try {
    const adresse = new URL(req.url, "http://localhost").pathname;
    if (adresse.startsWith("/api/")) {
      await haandterApi(req, res, adresse);
    } else {
      sendFil(req, res, adresse);
    }
  } catch (fejl) {
    if (res.headersSent) return res.end();
    if (fejl instanceof HttpFejl) {
      sendJson(res, fejl.status, { fejl: fejl.message });
    } else {
      console.error(fejl);
      sendJson(res, 500, { fejl: "Der skete en fejl på serveren. Prøv igen." });
    }
  }
});

server.listen(PORT, () => {
  console.log("Sofarm kører på http://localhost:" + server.address().port);
});
