// ==========================================================
// REGLER FOR FLYTNING AF SØER
// ----------------------------------------------------------
// Denne fil bruges BÅDE i browseren (farm.html) og på serveren
// (server.js). Så står reglerne ét sted, og klienten og serveren
// tjekker præcis det samme.
//
// Klienten tjekker reglerne for at give brugeren besked med det
// samme. Serveren tjekker dem IGEN, før databasen ændres, så ingen
// kan snyde ved at sende en forespørgsel uden om UI'et.
// ==========================================================

// Hvilke stalde må en so flyttes direkte TIL fra hver stald?
// En flytning mellem to stier i SAMME stald er altid tilladt.
// Vil gruppen ændre reglerne, skal det kun gøres her.
const TILLADTE_FLYTNINGER = {
  gylte: ["loebe", "syge"],                    // gylten skal insemineres i løbestalden
  loebe: ["draegtighed", "syge"],              // insemineret -> drægtighedsstalden
  draegtighed: ["fare", "loebe", "syge"],      // til faring, eller tilbage hvis hun ikke blev drægtig
  fare: ["draegtighed", "syge"],               // opgaven: IKKE direkte fra fare til løbe
  syge: ["gylte", "loebe", "draegtighed", "fare"] // rask igen -> tilbage i produktionen
};

// Grænser for data om en ny so
const MAX_ID = 999999;
const MAX_ALDER = 240;           // måneder (20 år)
const MAX_NAVN = 30;             // tegn
const MAX_BEMAERKNING = 200;     // tegn
const AARSAGER = ["død", "solgt", "slagtet"]; // mulige årsager til afgang


// Find en sti ud fra dens id. Giver både stien og den stald, den ligger i.
function findSti(farm, stiId) {
  for (const stald of farm.stalde) {
    for (const sti of stald.stier) {
      if (sti.id === stiId) {
        return { stald, sti };
      }
    }
  }
  return null;
}

// Find en so ud fra hendes id-nummer
function findSo(farm, soId) {
  return farm.soeer.find((so) => so.id === soId) || null;
}

// Find en flytning, der venter på at blive udført fysisk
function findFlytning(farm, soId) {
  return farm.flytninger.find((flytning) => flytning.soId === soId) || null;
}

// Hvor mange pladser er optaget i en sti?
// En so, der venter på at blive flyttet UD af stien, står der stadig
// fysisk. Derfor optager hun sin gamle plads, indtil flytningen er
// bekræftet (eller rullet tilbage).
function optagnePladser(farm, stiId) {
  const iStien = farm.soeer.filter((so) => so.sti === stiId).length;
  const paaVejUd = farm.flytninger.filter((flytning) => flytning.fra === stiId).length;
  return iStien + paaVejUd;
}

function ledigePladser(farm, stiId) {
  const fundet = findSti(farm, stiId);
  if (!fundet) return 0;
  return Math.max(0, fundet.sti.kapacitet - optagnePladser(farm, stiId));
}

// Må en so flyttes fra den ene stald til den anden?
function maaFlyttesMellem(fraStaldId, tilStaldId) {
  if (fraStaldId === tilStaldId) return true;
  const tilladte = TILLADTE_FLYTNINGER[fraStaldId] || [];
  return tilladte.includes(tilStaldId);
}

// "Gyltestald" -> "gyltestalden" (bruges i fejlbeskeder)
function bestemtForm(staldNavn) {
  return staldNavn.toLowerCase() + "en";
}

// Tjekker en flytning.
// Returnerer null, hvis flytningen er gyldig, ellers en fejltekst til brugeren.
function tjekFlytning(farm, soId, tilStiId) {
  const so = findSo(farm, soId);
  if (!so) {
    return "Soen findes ikke.";
  }

  if (findFlytning(farm, soId)) {
    return "Soen venter allerede på at blive flyttet. Bekræft eller fortryd den flytning først.";
  }

  const til = findSti(farm, tilStiId);
  if (!til) {
    return "Stien findes ikke.";
  }

  if (so.sti === tilStiId) {
    return "Soen står allerede i sti " + tilStiId + ".";
  }

  const fra = findSti(farm, so.sti);
  if (fra && !maaFlyttesMellem(fra.stald.id, til.stald.id)) {
    return "Ugyldig flytning: en so må ikke flyttes direkte fra " +
      bestemtForm(fra.stald.navn) + " til " + bestemtForm(til.stald.navn) + ".";
  }

  if (optagnePladser(farm, tilStiId) >= til.sti.kapacitet) {
    return "Sti " + tilStiId + " er fuld (" + til.sti.kapacitet + "/" + til.sti.kapacitet + ").";
  }

  return null;
}

// Tjekker data om en ny so (tilgang).
// Returnerer null, hvis alt er i orden, ellers en fejltekst.
function tjekNySo(farm, data) {
  if (!Number.isInteger(data.id) || data.id < 1 || data.id > MAX_ID) {
    return "ID-nummeret skal være et helt tal mellem 1 og " + MAX_ID + ".";
  }

  // Et id-nummer (øremærke) må kun bruges én gang, også efter soen er afgået
  const brugt = findSo(farm, data.id) || farm.afgange.some((so) => so.id === data.id);
  if (brugt) {
    return "Der findes allerede en so med ID-nummer " + data.id + ".";
  }

  if (typeof data.navn !== "string" || data.navn.trim().length > MAX_NAVN) {
    return "Navnet må højst være " + MAX_NAVN + " tegn.";
  }

  if (!Number.isInteger(data.alder) || data.alder < 0 || data.alder > MAX_ALDER) {
    return "Alderen skal være et helt antal måneder mellem 0 og " + MAX_ALDER + ".";
  }

  if (typeof data.bemaerkning !== "string" || data.bemaerkning.length > MAX_BEMAERKNING) {
    return "Bemærkningen må højst være " + MAX_BEMAERKNING + " tegn.";
  }

  const fundet = findSti(farm, data.sti);
  if (!fundet) {
    return "Vælg en sti til soen.";
  }

  if (optagnePladser(farm, data.sti) >= fundet.sti.kapacitet) {
    return "Sti " + data.sti + " er fuld. Vælg en anden sti.";
  }

  return null;
}


// Samlet objekt med alle regler.
// I browseren er "Regler" tilgængelig for de andre scripts.
// På serveren hentes det med require("./js/regler.js").
const Regler = {
  TILLADTE_FLYTNINGER,
  AARSAGER,
  MAX_NAVN,
  MAX_ALDER,
  MAX_BEMAERKNING,
  findSti,
  findSo,
  findFlytning,
  optagnePladser,
  ledigePladser,
  maaFlyttesMellem,
  bestemtForm,
  tjekFlytning,
  tjekNySo
};

if (typeof module !== "undefined") {
  module.exports = Regler;
}
