// ==========================================================
// API
// Lille hjælpefunktion til at snakke med serveren.
// Bruges af både login-siden og farm-siden.
// ==========================================================

// Sender en forespørgsel til serveren og giver svaret tilbage som et objekt.
// Går det galt, kastes en fejl med en besked, der kan vises til brugeren.
async function api(metode, adresse, data) {
  const indstillinger = { method: metode, headers: {} };

  // POST sender altid JSON (serveren afviser alt andet)
  if (metode === "POST") {
    indstillinger.headers["Content-Type"] = "application/json";
    indstillinger.body = JSON.stringify(data || {});
  }

  let svar;
  try {
    svar = await fetch(adresse, indstillinger);
  } catch {
    const fejl = new Error("Kunne ikke få forbindelse til serveren. Tjek din internetforbindelse.");
    fejl.status = 0;
    throw fejl;
  }

  let indhold = {};
  try {
    indhold = await svar.json();
  } catch {
    // Svaret var ikke JSON – så bruger vi bare et tomt objekt
  }

  if (!svar.ok) {
    const fejl = new Error(indhold.fejl || "Der skete en fejl (" + svar.status + ").");
    fejl.status = svar.status;
    throw fejl;
  }

  return indhold;
}
