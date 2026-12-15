// ==========================================================
// TEST AF SERVEREN (server.js)
// Starter den rigtige server med en midlertidig database,
// så de rigtige data i data/farm.json ikke bliver rørt.
// Kør alle tests med:  npm test
// ==========================================================

const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SERVER = path.join(__dirname, "..", "server.js");

// Starter serveren og venter, til den skriver sin adresse
function startServer(mappe, ekstraMiljoe = {}) {
  return new Promise((resolve, reject) => {
    const proces = spawn(process.execPath, [SERVER], {
      env: { ...process.env, PORT: "0", DATA_MAPPE: mappe, ...ekstraMiljoe },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let udskrift = "";
    proces.stdout.on("data", (del) => {
      udskrift += del;
      const match = udskrift.match(/http:\/\/localhost:(\d+)/);
      if (match) resolve({ proces, url: "http://localhost:" + match[1] });
    });
    proces.stderr.on("data", (del) => { udskrift += del; });
    proces.on("exit", (kode) => reject(new Error("Serveren stoppede (" + kode + "): " + udskrift)));
  });
}

function stopServer(server) {
  return new Promise((resolve) => {
    server.proces.removeAllListeners("exit");
    server.proces.on("exit", resolve);
    server.proces.kill();
  });
}

function nyMappe() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "sofarm-test-"));
}

// Sender en forespørgsel og giver { status, data, cookie } tilbage
async function kald(url, metode, adresse, data, cookie) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (metode === "POST") headers["Content-Type"] = "application/json";
  const svar = await fetch(url + adresse, {
    method: metode,
    headers,
    body: metode === "POST" ? JSON.stringify(data || {}) : undefined
  });
  const tekst = await svar.text();
  let json = null;
  try { json = JSON.parse(tekst); } catch { /* ikke JSON */ }
  const saetCookie = svar.headers.get("set-cookie");
  return { status: svar.status, data: json, tekst, cookie: saetCookie ? saetCookie.split(";")[0] : null };
}

async function logInd(url, brugernavn, adgangskode) {
  const svar = await kald(url, "POST", "/api/login", { brugernavn, adgangskode });
  assert.strictEqual(svar.status, 200, "login skulle lykkes");
  return svar.cookie;
}


test("serveren", async (t) => {
  const mappe = nyMappe();
  const server = await startServer(mappe);
  const url = server.url;
  t.after(() => stopServer(server));

  let leder;
  let assistent;

  await t.test("sender login-siden og CSS/JS", async () => {
    const forside = await kald(url, "GET", "/");
    assert.strictEqual(forside.status, 200);
    assert.match(forside.tekst, /Log ind/);
    assert.strictEqual((await kald(url, "GET", "/css/base.css")).status, 200);
    assert.strictEqual((await kald(url, "GET", "/js/regler.js")).status, 200);
  });

  await t.test("hemmelige filer kan ikke hentes", async () => {
    for (const adresse of ["/data/brugere.json", "/data/farm.json", "/server.js", "/package.json",
      "/../server.js", "/%2e%2e/server.js", "/css/../data/brugere.json", "/test/server.test.js"]) {
      const svar = await kald(url, "GET", adresse);
      assert.strictEqual(svar.status, 404, adresse + " skulle give 404");
    }
  });

  await t.test("API'et kræver login", async () => {
    assert.strictEqual((await kald(url, "GET", "/api/farm")).status, 401);
    assert.strictEqual((await kald(url, "POST", "/api/flyt", { soId: 1001, tilSti: "L3" })).status, 401);
  });

  await t.test("forkert adgangskode afvises", async () => {
    const svar = await kald(url, "POST", "/api/login", { brugernavn: "leder", adgangskode: "forkert" });
    assert.strictEqual(svar.status, 401);
    assert.strictEqual(svar.cookie, null);
  });

  await t.test("login virker og giver en HttpOnly-cookie", async () => {
    const svar = await kald(url, "POST", "/api/login", { brugernavn: "leder", adgangskode: "Sofarm2026" });
    assert.strictEqual(svar.status, 200);
    assert.strictEqual(svar.data.rolle, "leder");
    leder = svar.cookie;
    assistent = await logInd(url, "assistent", "Assistent2026");

    const mig = await kald(url, "GET", "/api/mig", null, leder);
    assert.deepStrictEqual(mig.data, { brugernavn: "leder", rolle: "leder" });
  });

  await t.test("henter hele farmen: mindst 4 stalde med stier og søer", async () => {
    const svar = await kald(url, "GET", "/api/farm", null, leder);
    assert.strictEqual(svar.status, 200);
    const staldIds = svar.data.stalde.map((s) => s.id);
    for (const id of ["gylte", "loebe", "draegtighed", "fare"]) {
      assert.ok(staldIds.includes(id), "mangler stald " + id);
    }
    assert.ok(svar.data.soeer.length > 0);
  });

  await t.test("henter info om én so", async () => {
    const svar = await kald(url, "GET", "/api/soeer/1001", null, leder);
    assert.strictEqual(svar.status, 200);
    assert.strictEqual(svar.data.so.navn, "Bella");
    assert.strictEqual(svar.data.stald, "Gyltestald");
    assert.strictEqual((await kald(url, "GET", "/api/soeer/424242", null, leder)).status, 404);
  });

  await t.test("gyldig flytning gemmes og kommer på flyttelisten", async () => {
    const svar = await kald(url, "POST", "/api/flyt", { soId: 1001, tilSti: "L3" }, leder);
    assert.strictEqual(svar.status, 200);
    const so = svar.data.farm.soeer.find((s) => s.id === 1001);
    assert.strictEqual(so.sti, "L3");
    assert.strictEqual(svar.data.farm.flytninger.length, 1);
    assert.strictEqual(svar.data.farm.flytninger[0].fra, "G1");
  });

  await t.test("serveren afviser ugyldige flytninger, selv uden om UI'et", async () => {
    // Gylte -> fare
    let svar = await kald(url, "POST", "/api/flyt", { soId: 1002, tilSti: "F5" }, leder);
    assert.strictEqual(svar.status, 400);
    assert.match(svar.data.fejl, /gyltestalden til farestalden/);

    // Fare -> løbe
    svar = await kald(url, "POST", "/api/flyt", { soId: 1022, tilSti: "L3" }, leder);
    assert.strictEqual(svar.status, 400);
    assert.match(svar.data.fejl, /farestalden til løbestalden/);

    // Overfyldt sti: D1 er fuld (6/6)
    svar = await kald(url, "POST", "/api/flyt", { soId: 1007, tilSti: "D1" }, leder);
    assert.strictEqual(svar.status, 400);
    assert.match(svar.data.fejl, /fuld/);

    // Mærkelige data
    svar = await kald(url, "POST", "/api/flyt", { soId: "abc", tilSti: ["L3"] }, leder);
    assert.strictEqual(svar.status, 400);

    // Databasen er uændret: soen står stadig samme sted
    const farm = await kald(url, "GET", "/api/farm", null, leder);
    assert.strictEqual(farm.data.soeer.find((s) => s.id === 1002).sti, "G1");
    assert.strictEqual(farm.data.soeer.find((s) => s.id === 1022).sti, "F1");
  });

  await t.test("en assistent må ikke flytte søer, men må bekræfte en flytning", async () => {
    let svar = await kald(url, "POST", "/api/flyt", { soId: 1002, tilSti: "G2" }, assistent);
    assert.strictEqual(svar.status, 403);

    svar = await kald(url, "POST", "/api/flytninger/1001/fortryd", {}, assistent);
    assert.strictEqual(svar.status, 403);

    svar = await kald(url, "POST", "/api/flytninger/1001/bekraeft", {}, assistent);
    assert.strictEqual(svar.status, 200);
    assert.strictEqual(svar.data.farm.flytninger.length, 0);
    assert.strictEqual(svar.data.farm.soeer.find((s) => s.id === 1001).sti, "L3");
  });

  await t.test("en leder kan fortryde en flytning", async () => {
    await kald(url, "POST", "/api/flyt", { soId: 1002, tilSti: "G2" }, leder);
    const svar = await kald(url, "POST", "/api/flytninger/1002/fortryd", {}, leder);
    assert.strictEqual(svar.status, 200);
    assert.strictEqual(svar.data.farm.soeer.find((s) => s.id === 1002).sti, "G1");
    assert.strictEqual(svar.data.farm.flytninger.length, 0);
  });

  await t.test("tilgang: ny so registreres med data", async () => {
    const ny = { id: 2001, navn: "Nova", alder: 7, sti: "G2", bemaerkning: "Købt" };
    let svar = await kald(url, "POST", "/api/tilgang", ny, leder);
    assert.strictEqual(svar.status, 200);
    const so = svar.data.farm.soeer.find((s) => s.id === 2001);
    assert.strictEqual(so.navn, "Nova");
    assert.strictEqual(so.sti, "G2");

    // Samme id igen
    svar = await kald(url, "POST", "/api/tilgang", ny, leder);
    assert.strictEqual(svar.status, 400);

    // I en fuld sti
    svar = await kald(url, "POST", "/api/tilgang", { ...ny, id: 2002, sti: "D1" }, leder);
    assert.strictEqual(svar.status, 400);

    // Assistenter må ikke
    svar = await kald(url, "POST", "/api/tilgang", { ...ny, id: 2003 }, assistent);
    assert.strictEqual(svar.status, 403);
  });

  await t.test("afgang: soen fjernes og står på listen over afgange", async () => {
    let svar = await kald(url, "POST", "/api/afgang", { soId: 2001, aarsag: "død" }, leder);
    assert.strictEqual(svar.status, 200);
    assert.ok(!svar.data.farm.soeer.some((s) => s.id === 2001));
    assert.strictEqual(svar.data.farm.afgange.at(-1).id, 2001);

    svar = await kald(url, "POST", "/api/afgang", { soId: 1002, aarsag: "kedede sig" }, leder);
    assert.strictEqual(svar.status, 400);
  });

  await t.test("POST uden JSON og for store data afvises", async () => {
    let svar = await fetch(url + "/api/login", { method: "POST", body: "brugernavn=leder" });
    assert.strictEqual(svar.status, 415);

    svar = await kald(url, "POST", "/api/tilgang", { bemaerkning: "x".repeat(20000) }, leder);
    assert.strictEqual(svar.status, 413);
  });

  await t.test("efter 5 forkerte logins bliver brugeren spærret kortvarigt", async () => {
    for (let i = 0; i < 5; i++) {
      await kald(url, "POST", "/api/login", { brugernavn: "assistent", adgangskode: "forkert" + i });
    }
    const svar = await kald(url, "POST", "/api/login", { brugernavn: "assistent", adgangskode: "Assistent2026" });
    assert.strictEqual(svar.status, 429);
  });

  await t.test("log ud fjerner sessionen", async () => {
    await kald(url, "POST", "/api/logout", {}, leder);
    assert.strictEqual((await kald(url, "GET", "/api/farm", null, leder)).status, 401);
  });
});


test("data gemmes, så de overlever en genstart", async () => {
  const mappe = nyMappe();
  let server = await startServer(mappe);
  let cookie = await logInd(server.url, "leder", "Sofarm2026");
  await kald(server.url, "POST", "/api/tilgang", { id: 3001, navn: "Gemt", alder: 6, sti: "G2", bemaerkning: "" }, cookie);
  await stopServer(server);

  server = await startServer(mappe);
  cookie = await logInd(server.url, "leder", "Sofarm2026");
  const farm = await kald(server.url, "GET", "/api/farm", null, cookie);
  assert.ok(farm.data.soeer.some((s) => s.id === 3001));
  await stopServer(server);
});


test("en ødelagt database bliver ikke overskrevet", async () => {
  const mappe = nyMappe();
  fs.writeFileSync(path.join(mappe, "farm.json"), "{ ødelagt");
  await assert.rejects(startServer(mappe), /Kan ikke læse/);
  assert.strictEqual(fs.readFileSync(path.join(mappe, "farm.json"), "utf8"), "{ ødelagt");
});


test("flytninger, der ikke bekræftes inden fristen, rulles tilbage", async () => {
  const mappe = nyMappe();
  // Frist på 0,02 minut = 1,2 sekunder
  const server = await startServer(mappe, { FRIST_MINUTTER: "0.02" });
  const cookie = await logInd(server.url, "leder", "Sofarm2026");

  const flyt = await kald(server.url, "POST", "/api/flyt", { soId: 1001, tilSti: "L3" }, cookie);
  assert.strictEqual(flyt.data.farm.soeer.find((s) => s.id === 1001).sti, "L3");

  await new Promise((resolve) => setTimeout(resolve, 1500));

  const farm = await kald(server.url, "GET", "/api/farm", null, cookie);
  const so = farm.data.soeer.find((s) => s.id === 1001);
  assert.strictEqual(so.sti, "G1");
  assert.strictEqual(farm.data.flytninger.length, 0);
  assert.match(so.historik[0].tekst, /rullet tilbage/);
  await stopServer(server);
});
