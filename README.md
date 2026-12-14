# Sofarm – Eksamensprojekt

Webapp der holder styr på søernes placering i en sofarm (Opgave 1).
Denne branch er **frontend-basen**: HTML, CSS og designsystem.

## Mappestruktur

```
index.html            Login-side
farm.html             Oversigt over stalde, stier og søer + dialog til ny so
designsystem.html     Oversigt over farver, typografi og komponenter
css/
  variabler.css       Design tokens: farver, fonte, afstande (ret her først!)
  base.css            Nulstilling, typografi og layout (container, sektion, gitter)
  komponenter.css     Header, knapper, formularer, beskeder, stald, sti, so, dialog
js/
  script.js           Åbner dialogen "Registrér tilgang" (her bygges resten af logikken)
assets/
  images/             Billeder
  icons/              Ikoner
```

## Sådan bruges designsystemet

1. **Ret værdierne i `css/variabler.css`** til farver, fonte og afstande fra Figma.
2. Brug altid variablerne i CSS, fx `color: var(--farve-primaer);`, i stedet for faste værdier.
3. Byg sider med de færdige klasser: `.stald`, `.sti`, `.so`, `.knap`, `.felt`, `.besked`.
4. Åbn `designsystem.html` for at se alle elementer samlet.

## Navngivning af klasser (BEM)

- `.sti`: komponenten
- `.sti__antal`: en del af komponenten (to understreger)
- `.sti--fuld`: en variant/tilstand (to bindestreger)

## Krav fra opgaven (Opgave 1)

| Krav | Status |
| --- | --- |
| Mindst 4 stalde (gylte, løbe, drægtighed, fare) med stier | Frontend klar |
| Info om hele farmen og om de enkelte søer | Overblik klar, detaljer om so mangler |
| Registrér tilgang (ny so med id, navn, alder) | Formular klar, gem mangler |
| Registrér afgang (so dør) | Knap-stil klar, funktion mangler |
| Drag-and-drop af søer mellem stier | Markup og CSS-tilstande klar, JS mangler |
| Regler: ugyldige flytninger og overfyldte stier (klient + server) | Mangler |
| Serverdel der gemmer databasen over søer | Mangler |
| Hent farmens tilstand fra serveren ved opstart | Mangler |
| Login, så kun bestemte personer kan flytte søer | Login-side klar, tjek mangler |
| Responsivt og brugervenligt UI med fejlhåndtering | Klar (beskeder til fejl/succes) |
| Design udarbejdet i Figma | Værdier skal overføres til `variabler.css` |
