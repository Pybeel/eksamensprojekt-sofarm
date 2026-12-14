// ==========================================================
// TEST AF REGLERNE (js/regler.js)
// Kør alle tests med:  npm test
// ==========================================================

const test = require("node:test");
const assert = require("node:assert");
const Regler = require("../js/regler.js");

// En lille test-farm, som hver test får sin egen kopi af
function lavFarm() {
  return {
    stalde: [
      { id: "gylte", navn: "Gyltestald", stier: [{ id: "G1", kapacitet: 2 }, { id: "G2", kapacitet: 2 }] },
      { id: "loebe", navn: "Løbestald", stier: [{ id: "L1", kapacitet: 1 }] },
      { id: "draegtighed", navn: "Drægtighedsstald", stier: [{ id: "D1", kapacitet: 2 }] },
      { id: "fare", navn: "Farestald", stier: [{ id: "F1", kapacitet: 1 }] }
    ],
    soeer: [
      { id: 1, navn: "Bella", alder: 7, sti: "G1" },
      { id: 2, navn: "Rosa", alder: 7, sti: "G1" },
      { id: 3, navn: "Frida", alder: 20, sti: "F1" },
      { id: 4, navn: "Ida", alder: 20, sti: "D1" }
    ],
    flytninger: [],
    afgange: [{ id: 99, navn: "Gammel", alder: 50, sti: "D1", aarsag: "død" }]
  };
}

test("en so må flyttes fra gyltestald til løbestald", () => {
  assert.strictEqual(Regler.tjekFlytning(lavFarm(), 1, "L1"), null);
});

test("en so må flyttes mellem to stier i samme stald", () => {
  assert.strictEqual(Regler.tjekFlytning(lavFarm(), 1, "G2"), null);
});

test("en so må IKKE flyttes direkte fra gyltestald til farestald", () => {
  const fejl = Regler.tjekFlytning(lavFarm(), 1, "F1");
  assert.match(fejl, /gyltestalden til farestalden/);
});

test("en so må IKKE flyttes direkte fra farestald til løbestald", () => {
  const fejl = Regler.tjekFlytning(lavFarm(), 3, "L1");
  assert.match(fejl, /farestalden til løbestalden/);
});

test("en sti må ikke overfyldes", () => {
  const farm = lavFarm();
  farm.soeer.push({ id: 5, navn: "", alder: 20, sti: "L1" }); // L1 er nu fuld (1/1)
  assert.match(Regler.tjekFlytning(farm, 1, "L1"), /fuld/);
});

test("ukendt so eller sti giver en fejl", () => {
  assert.match(Regler.tjekFlytning(lavFarm(), 12345, "G2"), /findes ikke/);
  assert.match(Regler.tjekFlytning(lavFarm(), 1, "X9"), /findes ikke/);
});

test("en so kan ikke flyttes til den sti, hun allerede står i", () => {
  assert.match(Regler.tjekFlytning(lavFarm(), 1, "G1"), /allerede/);
});

test("en so, der venter på at blive flyttet, kan ikke flyttes igen", () => {
  const farm = lavFarm();
  farm.soeer[0].sti = "G2";
  farm.flytninger.push({ soId: 1, fra: "G1", til: "G2" });
  assert.match(Regler.tjekFlytning(farm, 1, "L1"), /venter allerede/);
});

test("en so på vej ud af en sti optager stadig sin gamle plads", () => {
  const farm = lavFarm();
  // Bella er flyttet fra G1 til G2 i databasen, men står stadig fysisk i G1
  farm.soeer[0].sti = "G2";
  farm.flytninger.push({ soId: 1, fra: "G1", til: "G2" });

  assert.strictEqual(Regler.optagnePladser(farm, "G1"), 2); // Rosa + Bella (på vej ud)
  assert.strictEqual(Regler.optagnePladser(farm, "G2"), 1);
  assert.strictEqual(Regler.ledigePladser(farm, "G1"), 0);

  // Derfor kan en anden so ikke flyttes ind i G1 endnu
  farm.soeer.push({ id: 6, navn: "", alder: 7, sti: "G2" });
  assert.match(Regler.tjekFlytning(farm, 6, "G1"), /fuld/);
});

test("ny so: gyldige data godkendes", () => {
  const ny = { id: 50, navn: "Lotte", alder: 6, sti: "G2", bemaerkning: "" };
  assert.strictEqual(Regler.tjekNySo(lavFarm(), ny), null);
});

test("ny so: id-nummeret skal være unikt (også ift. afgåede søer)", () => {
  const basis = { navn: "", alder: 6, sti: "G2", bemaerkning: "" };
  assert.match(Regler.tjekNySo(lavFarm(), { ...basis, id: 1 }), /allerede/);
  assert.match(Regler.tjekNySo(lavFarm(), { ...basis, id: 99 }), /allerede/);
});

test("ny so: ugyldige data afvises", () => {
  const farm = lavFarm();
  const god = { id: 50, navn: "Lotte", alder: 6, sti: "G2", bemaerkning: "" };

  assert.ok(Regler.tjekNySo(farm, { ...god, id: 0 }));
  assert.ok(Regler.tjekNySo(farm, { ...god, id: 1.5 }));
  assert.ok(Regler.tjekNySo(farm, { ...god, id: "50" }));         // tekst i stedet for tal
  assert.ok(Regler.tjekNySo(farm, { ...god, alder: -1 }));
  assert.ok(Regler.tjekNySo(farm, { ...god, alder: null }));
  assert.ok(Regler.tjekNySo(farm, { ...god, navn: "x".repeat(31) }));
  assert.ok(Regler.tjekNySo(farm, { ...god, navn: 123 }));
  assert.ok(Regler.tjekNySo(farm, { ...god, bemaerkning: "x".repeat(201) }));
  assert.ok(Regler.tjekNySo(farm, { ...god, sti: "X9" }));
  assert.match(Regler.tjekNySo(farm, { ...god, sti: "F1" }), /fuld/);
});
