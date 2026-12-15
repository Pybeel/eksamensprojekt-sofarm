// ==========================================================
// OPRET BRUGER
// Tilføjer en bruger til data/brugere.json (eller skifter koden,
// hvis brugeren findes i forvejen).
//
// Brug:  node opret-bruger.js <brugernavn> <adgangskode> <leder|assistent>
//
//   leder      = må flytte søer, registrere tilgang/afgang og fortryde flytninger
//   assistent  = må se farmen og bekræfte, at en flytning er udført
//
// Genstart serveren bagefter.
// ==========================================================

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const [brugernavnInput, kode, rolle] = process.argv.slice(2);
const brugernavn = (brugernavnInput || "").trim().toLowerCase();

if (!brugernavn || !kode || !["leder", "assistent"].includes(rolle)) {
  console.log("Brug: node opret-bruger.js <brugernavn> <adgangskode> <leder|assistent>");
  process.exit(1);
}

if (kode.length < 8) {
  console.log("Adgangskoden skal være mindst 8 tegn.");
  process.exit(1);
}

const fil = path.join(__dirname, "data", "brugere.json");
const brugere = JSON.parse(fs.readFileSync(fil, "utf8"));

// Samme hash som i server.js: scrypt med et tilfældigt salt
const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.scryptSync(kode, salt, 64).toString("hex");

const andre = brugere.filter((b) => b.brugernavn !== brugernavn);
andre.push({ brugernavn, rolle, salt, hash });
fs.writeFileSync(fil, JSON.stringify(andre, null, 2) + "\n");

console.log("Brugeren '" + brugernavn + "' (" + rolle + ") er gemt. Genstart serveren.");
