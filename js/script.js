// ==========================================================
// FARM-SIDEN
// ----------------------------------------------------------
// 1. Tjekker at brugeren er logget ind
// 2. Henter farmens aktuelle tilstand fra serveren
//    (først derefter kan man ændre noget)
// 3. Tegner stalde, stier og søer
// 4. Drag-and-drop af søer mellem stier (med reglerne fra regler.js)
// 5. Dialoger: ny so, info om en so, afgang
// 6. Flytteliste: bekræft, fortryd og udskriv
// ==========================================================

// Lille hjælper: lav et HTML-element med en klasse og en tekst.
// Vi bruger textContent (ikke innerHTML), så et navn som
// "<script>" bliver vist som tekst og ikke kørt som kode.
function lav(tag, klasse, tekst) {
  const element = document.createElement(tag);
  if (klasse) element.className = klasse;
  if (tekst !== undefined) element.textContent = tekst;
  return element;
}

// "2026-12-14T10:30:00Z" -> "14.12. kl. 11:30"
function visTid(isoTid) {
  const dato = new Date(isoTid);
  return dato.toLocaleDateString("da-DK", { day: "numeric", month: "numeric" }) +
    " kl. " + dato.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
}

// Alder nu = alder ved registrering + måneder siden registrering
function alderNu(so) {
  const maaneder = Math.floor((Date.now() - new Date(so.registreret).getTime()) / (30.44 * 24 * 60 * 60 * 1000));
  return so.alder + Math.max(0, maaneder);
}

function soTekst(so) {
  return "#" + so.id + (so.navn ? " " + so.navn : "");
}


class FarmApp {
  constructor() {
    this.farm = null;         // farmens tilstand fra serveren
    this.bruger = null;       // { brugernavn, rolle }
    this.traekSoId = null;    // id på den so, der trækkes lige nu
    this.valgtSoId = null;    // id på den so, der vises i info-dialogen
    this.beskedTimer = null;

    // Elementer vi bruger flere gange
    this.staldeBeholder = document.querySelector("#stalde");
    this.besked = document.querySelector("#besked");
    this.nySoKnap = document.querySelector("#ny-so-knap");
    this.nySoDialog = document.querySelector("#ny-so-dialog");
    this.nySoForm = document.querySelector("#ny-so-form");
    this.soDialog = document.querySelector("#so-dialog");
  }

  // ---------- START ----------

  async start() {
    // 1. Er brugeren logget ind?
    try {
      this.bruger = await api("GET", "/api/mig");
    } catch (fejl) {
      if (fejl.status === 401) {
        window.location.href = "index.html";
      } else {
        this.visBesked(fejl.message, "fejl", true);
      }
      return;
    }

    document.querySelector("#bruger-navn").textContent = this.bruger.brugernavn;
    document.querySelector("#bruger-rolle").textContent = "(" + (this.erLeder() ? "driftsleder" : "assistent") + ")";
    document.body.classList.toggle("er-assistent", !this.erLeder());

    if (!this.erLeder()) {
      document.querySelector("#hjaelp").textContent =
        "Du er logget ind som assistent: du kan se farmen og bekræfte flytninger på flyttelisten. Klik på en so for at se info om hende.";
    }

    this.lytTilKnapper();

    // 2. Hent farmen, FØR man kan ændre noget
    await this.hentFarm();

    if (this.farm && this.erLeder()) {
      this.nySoKnap.hidden = false;
    }

    // Hent farmen igen hvert 15. sekund, så man ser andres ændringer
    setInterval(() => this.opdaterIBaggrunden(), 15000);
  }

  erLeder() {
    return this.bruger && this.bruger.rolle === "leder";
  }

  async hentFarm() {
    try {
      this.farm = await api("GET", "/api/farm");
      this.tegn();
    } catch (fejl) {
      this.haandterFejl(fejl);
    }
  }

  // Opdater ikke midt i et træk, eller mens en dialog er åben
  opdaterIBaggrunden() {
    if (this.traekSoId !== null || this.nySoDialog.open || this.soDialog.open) return;
    this.hentFarm();
  }

  // ---------- BESKEDER ----------

  visBesked(tekst, type, bliv) {
    this.besked.textContent = tekst;
    this.besked.className = "besked besked--" + type;
    this.besked.setAttribute("role", type === "fejl" ? "alert" : "status");
    this.besked.hidden = false;

    clearTimeout(this.beskedTimer);
    if (!bliv) {
      this.beskedTimer = setTimeout(() => {
        this.besked.hidden = true;
      }, 7000);
    }
  }

  haandterFejl(fejl) {
    if (fejl.status === 401) {
      window.location.href = "index.html";
      return;
    }
    this.visBesked(fejl.message, "fejl");
  }

  // Send en ændring til serveren og tegn farmen igen med svaret
  async sendAendring(adresse, data) {
    try {
      const svar = await api("POST", adresse, data);
      this.farm = svar.farm;
      this.tegn();
      this.visBesked(svar.besked, "succes");
      return true;
    } catch (fejl) {
      this.haandterFejl(fejl);
      // Måske har en anden ændret farmen – hent den nyeste udgave
      await this.hentFarm();
      return false;
    }
  }

  // ---------- TEGN SIDEN ----------

  tegn() {
    this.tegnOverblik();
    this.tegnRegler();
    this.tegnFlytteliste();
    this.tegnStalde();
    this.tegnAfgange();
  }

  tegnOverblik() {
    let stier = 0;
    let ledige = 0;
    for (const stald of this.farm.stalde) {
      for (const sti of stald.stier) {
        stier++;
        ledige += Regler.ledigePladser(this.farm, sti.id);
      }
    }
    document.querySelector("#tal-stalde").textContent = this.farm.stalde.length;
    document.querySelector("#tal-stier").textContent = stier;
    document.querySelector("#tal-soeer").textContent = this.farm.soeer.length;
    document.querySelector("#tal-ledige").textContent = ledige;
    document.querySelector("#tal-flytninger").textContent = this.farm.flytninger.length;
  }

  staldNavn(staldId) {
    const stald = this.farm.stalde.find((s) => s.id === staldId);
    return stald ? stald.navn : staldId;
  }

  tegnRegler() {
    const liste = document.querySelector("#regler-liste");
    liste.replaceChildren();
    for (const stald of this.farm.stalde) {
      const tilladte = Regler.TILLADTE_FLYTNINGER[stald.id] || [];
      const navne = tilladte.map((id) => this.staldNavn(id).toLowerCase());
      liste.append(lav("li", null, stald.navn + " → " + (navne.length ? navne.join(", ") : "ingen andre stalde")));
    }
    liste.append(lav("li", null, "Flytning mellem stier i samme stald er altid tilladt."));
    liste.append(lav("li", null, "En sti må aldrig overfyldes. En so, der venter på at blive flyttet, optager stadig sin gamle plads."));
  }

  tegnStalde() {
    this.staldeBeholder.replaceChildren();

    for (const stald of this.farm.stalde) {
      const sektion = lav("section", "stald");
      sektion.dataset.stald = stald.id;

      const antalSoeer = this.farm.soeer.filter((so) => stald.stier.some((sti) => sti.id === so.sti)).length;
      const top = lav("div", "stald__top");
      top.append(
        lav("h2", null, stald.navn),
        lav("span", "stald__info", stald.stier.length + " stier · " + antalSoeer + (antalSoeer === 1 ? " so" : " søer"))
      );

      const stier = lav("div", "stald__stier");
      for (const sti of stald.stier) {
        stier.append(this.lavSti(sti));
      }

      sektion.append(top, stier);
      this.staldeBeholder.append(sektion);
    }
  }

  lavSti(sti) {
    const optaget = Regler.optagnePladser(this.farm, sti.id);
    const element = lav("div", "sti");
    element.dataset.sti = sti.id;
    if (optaget >= sti.kapacitet) element.classList.add("sti--fuld");

    const top = lav("div", "sti__top");
    top.append(lav("span", null, "Sti " + sti.id), lav("span", "sti__antal", optaget + "/" + sti.kapacitet));

    const soeer = lav("div", "sti__soeer");

    // Søerne i stien
    for (const so of this.farm.soeer.filter((s) => s.sti === sti.id)) {
      soeer.append(this.lavSo(so));
    }

    // Søer, der skal flyttes UD af stien, men stadig står der fysisk
    for (const flytning of this.farm.flytninger.filter((f) => f.fra === sti.id)) {
      const so = Regler.findSo(this.farm, flytning.soId);
      const skygge = lav("span", "so so--skygge", "#" + flytning.soId + " → " + flytning.til);
      skygge.title = (so ? soTekst(so) : "#" + flytning.soId) + " står her stadig, indtil flytningen til sti " + flytning.til + " er udført";
      soeer.append(skygge);
    }

    // Drag-and-drop: stien er en "drop-zone"
    element.addEventListener("dragover", (event) => {
      if (this.traekSoId !== null) event.preventDefault(); // tillad drop
    });
    element.addEventListener("drop", (event) => {
      event.preventDefault();
      const soId = this.traekSoId;
      this.stopTraek();
      if (soId !== null) this.flyt(soId, sti.id);
    });

    element.append(top, soeer);
    return element;
  }

  lavSo(so) {
    const afventer = Regler.findFlytning(this.farm, so.id);
    const knap = lav("button", "so", soTekst(so));
    knap.type = "button";
    knap.dataset.soId = so.id;

    if (afventer) {
      knap.classList.add("so--afventer");
      knap.title = "Venter på at blive flyttet hertil fra sti " + afventer.fra;
    }

    // Kun driftsledere kan trække, og ikke en so der allerede venter på flytning
    if (this.erLeder() && !afventer) {
      knap.draggable = true;
      knap.addEventListener("dragstart", (event) => {
        this.traekSoId = so.id;
        event.dataTransfer.setData("text/plain", String(so.id));
        event.dataTransfer.effectAllowed = "move";
        knap.classList.add("so--traekkes");
        this.markerStier(so.id);
      });
      knap.addEventListener("dragend", () => this.stopTraek());
    } else {
      knap.classList.add("so--laast");
    }

    knap.addEventListener("click", () => this.visSo(so.id));
    return knap;
  }

  // Farv stierne grønne/røde, mens en so trækkes (samme regler som serveren)
  markerStier(soId) {
    const so = Regler.findSo(this.farm, soId);
    for (const element of document.querySelectorAll(".sti")) {
      if (element.dataset.sti === so.sti) continue;
      const fejl = Regler.tjekFlytning(this.farm, soId, element.dataset.sti);
      element.classList.add(fejl ? "sti--ugyldig" : "sti--gyldig");
      element.title = fejl || "Slip for at flytte hertil";
    }
  }

  stopTraek() {
    this.traekSoId = null;
    for (const element of document.querySelectorAll(".sti")) {
      element.classList.remove("sti--gyldig", "sti--ugyldig");
      element.removeAttribute("title");
    }
    for (const element of document.querySelectorAll(".so--traekkes")) {
      element.classList.remove("so--traekkes");
    }
  }

  tegnAfgange() {
    const liste = document.querySelector("#afgange-liste");
    liste.replaceChildren();
    const afgange = [...this.farm.afgange].reverse();
    document.querySelector("#afgange-tom").hidden = afgange.length > 0;
    for (const afgang of afgange) {
      liste.append(lav("li", null,
        visTid(afgang.tid) + ": " + soTekst(afgang) + " fra sti " + afgang.sti + " – " + afgang.aarsag + " (" + afgang.af + ")"));
    }
  }

  // ---------- FLYTTELISTE ----------

  tegnFlytteliste() {
    const tabel = document.querySelector("#flytteliste-tabel");
    const tbody = tabel.querySelector("tbody");
    const flytninger = this.farm.flytninger;

    document.querySelector("#flytteliste-info").textContent =
      "Søer, der skal flyttes fysisk. Bekræft, når flytningen er udført. " +
      "Flytninger, der ikke er bekræftet inden for " + this.farm.fristMinutter + " minutter, rulles tilbage.";
    document.querySelector("#flytteliste-tom").hidden = flytninger.length > 0;
    document.querySelector("#udskriv-knap").disabled = flytninger.length === 0;
    tabel.hidden = flytninger.length === 0;
    tbody.replaceChildren();

    for (const flytning of flytninger) {
      const so = Regler.findSo(this.farm, flytning.soId);
      const fra = Regler.findSti(this.farm, flytning.fra);
      const til = Regler.findSti(this.farm, flytning.til);
      const minutterTilbage = Math.max(0, Math.round((new Date(flytning.frist).getTime() - Date.now()) / 60000));

      const raekke = lav("tr");
      raekke.append(
        lav("td", null, so ? soTekst(so) : "#" + flytning.soId),
        lav("td", null, (fra ? fra.stald.navn + ", " : "") + "sti " + flytning.fra),
        lav("td", null, (til ? til.stald.navn + ", " : "") + "sti " + flytning.til),
        lav("td", null, flytning.af),
        lav("td", null, visTid(flytning.frist) + " (" + minutterTilbage + " min)")
      );

      const handlinger = lav("td", "skjul-print");
      const bekraeft = lav("button", "knap knap--lille", "Udført");
      bekraeft.type = "button";
      bekraeft.addEventListener("click", () => {
        this.sendAendring("/api/flytninger/" + flytning.soId + "/bekraeft");
      });
      handlinger.append(bekraeft);

      if (this.erLeder()) {
        const fortryd = lav("button", "knap knap--sekundaer knap--lille", "Fortryd");
        fortryd.type = "button";
        fortryd.addEventListener("click", () => {
          this.sendAendring("/api/flytninger/" + flytning.soId + "/fortryd");
        });
        handlinger.append(" ", fortryd);
      }

      raekke.append(handlinger);
      tbody.append(raekke);
    }
  }

  // ---------- HANDLINGER ----------

  async flyt(soId, tilSti) {
    const so = Regler.findSo(this.farm, soId);
    if (!so || so.sti === tilSti) return; // sluppet i samme sti: gør ingenting

    // Tjek reglerne her i browseren først, så brugeren får besked med det samme
    const fejl = Regler.tjekFlytning(this.farm, soId, tilSti);
    if (fejl) {
      this.visBesked(fejl, "fejl");
      return;
    }

    // Serveren tjekker reglerne igen, før databasen ændres
    return this.sendAendring("/api/flyt", { soId, tilSti });
  }

  // ---------- DIALOG: INFO OM EN SO ----------

  async visSo(soId) {
    let svar;
    try {
      svar = await api("GET", "/api/soeer/" + soId);
    } catch (fejl) {
      this.haandterFejl(fejl);
      return;
    }

    const { so, stald, flytning } = svar;
    this.valgtSoId = so.id;
    document.querySelector("#so-titel").textContent = soTekst(so);
    document.querySelector("#so-fejl").hidden = true;

    // Data om soen
    const info = document.querySelector("#so-info");
    info.replaceChildren();
    const felter = [
      ["ID-nummer", "#" + so.id],
      ["Navn", so.navn || "–"],
      ["Alder", alderNu(so) + " måneder"],
      ["Placering", stald + ", sti " + so.sti],
      ["Registreret", visTid(so.registreret)],
      ["Bemærkning", so.bemaerkning || "–"]
    ];
    if (flytning) {
      felter.push(["Status", "Venter på at blive flyttet hertil fra sti " + flytning.fra + " (frist " + visTid(flytning.frist) + ")"]);
    }
    for (const [navn, vaerdi] of felter) {
      info.append(lav("dt", null, navn), lav("dd", null, vaerdi));
    }

    // Historik
    const historik = document.querySelector("#so-historik");
    historik.replaceChildren();
    for (const linje of so.historik) {
      historik.append(lav("li", null, visTid(linje.tid) + ": " + linje.tekst + " (" + linje.af + ")"));
    }

    // "Flyt til": kun de stier, soen MÅ flyttes til
    const flytForm = document.querySelector("#flyt-form");
    const vaelger = document.querySelector("#flyt-til");
    vaelger.replaceChildren();
    for (const s of this.farm.stalde) {
      const gruppe = lav("optgroup");
      gruppe.label = s.navn;
      for (const sti of s.stier) {
        if (!Regler.tjekFlytning(this.farm, so.id, sti.id)) {
          const valg = lav("option", null, "Sti " + sti.id + " (" + Regler.ledigePladser(this.farm, sti.id) + " ledige)");
          valg.value = sti.id;
          gruppe.append(valg);
        }
      }
      if (gruppe.children.length > 0) vaelger.append(gruppe);
    }
    flytForm.hidden = !this.erLeder() || Boolean(flytning) || vaelger.options.length === 0;
    document.querySelector("#afgang-form").hidden = !this.erLeder();

    this.soDialog.showModal();
  }

  // ---------- DIALOG: NY SO ----------

  aabnNySo() {
    const vaelger = document.querySelector("#so-sti");
    vaelger.replaceChildren();

    // Kun stier med ledige pladser kan vælges
    for (const stald of this.farm.stalde) {
      const gruppe = lav("optgroup");
      gruppe.label = stald.navn;
      for (const sti of stald.stier) {
        const ledige = Regler.ledigePladser(this.farm, sti.id);
        if (ledige > 0) {
          const valg = lav("option", null, "Sti " + sti.id + " (" + ledige + " ledige)");
          valg.value = sti.id;
          gruppe.append(valg);
        }
      }
      if (gruppe.children.length > 0) vaelger.append(gruppe);
    }

    if (vaelger.options.length === 0) {
      this.visBesked("Der er ingen ledige pladser på farmen.", "fejl");
      return;
    }

    this.nySoForm.reset();
    document.querySelector("#ny-so-fejl").hidden = true;
    this.nySoDialog.showModal();
  }

  async gemNySo() {
    const form = this.nySoForm;
    const data = {
      id: Number(form.id.value),
      navn: form.navn.value.trim(),
      alder: form.alder.value === "" ? null : Number(form.alder.value),
      sti: form.sti.value,
      bemaerkning: form.bemaerkning.value.trim()
    };

    const fejlFelt = document.querySelector("#ny-so-fejl");
    const fejl = Regler.tjekNySo(this.farm, data);
    if (fejl) {
      fejlFelt.textContent = fejl;
      fejlFelt.hidden = false;
      return;
    }

    try {
      const svar = await api("POST", "/api/tilgang", data);
      this.farm = svar.farm;
      this.tegn();
      this.nySoDialog.close();
      this.visBesked(svar.besked, "succes");
    } catch (fejlen) {
      if (fejlen.status === 401) return this.haandterFejl(fejlen);
      // Fejlen vises i dialogen, så brugeren ikke mister det indtastede
      fejlFelt.textContent = fejlen.message;
      fejlFelt.hidden = false;
      await this.hentFarm();
    }
  }

  // ---------- KNAPPER OG FORMULARER ----------

  lytTilKnapper() {
    this.nySoKnap.addEventListener("click", () => this.aabnNySo());

    this.nySoForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (event.submitter && event.submitter.value === "annuller") {
        this.nySoDialog.close();
      } else {
        this.gemNySo();
      }
    });

    document.querySelector("#flyt-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const tilSti = document.querySelector("#flyt-til").value;
      const lykkedes = await this.flyt(this.valgtSoId, tilSti);
      if (lykkedes) this.soDialog.close();
    });

    document.querySelector("#afgang-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const so = Regler.findSo(this.farm, this.valgtSoId);
      const aarsag = document.querySelector("#afgang-aarsag").value;
      if (!so || !confirm("Er du sikker på, at " + soTekst(so) + " skal registreres som afgået (" + aarsag + ")?")) return;
      const lykkedes = await this.sendAendring("/api/afgang", { soId: so.id, aarsag });
      if (lykkedes) this.soDialog.close();
    });

    document.querySelector("#so-luk").addEventListener("click", () => this.soDialog.close());

    document.querySelector("#udskriv-knap").addEventListener("click", () => {
      document.querySelector("#udskrevet-tid").textContent = "Udskrevet " + visTid(new Date().toISOString());
      window.print();
    });

    document.querySelector("#log-ud-knap").addEventListener("click", async () => {
      try {
        await api("POST", "/api/logout");
      } finally {
        window.location.href = "index.html";
      }
    });
  }
}

const app = new FarmApp();
app.start();
