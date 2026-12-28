---
thema: zahlung-living-chalet
datum: 2026-12-28
status: aktiv
repo: ~/Projects/chalet-swiss-website
art: Gate-Auszug, der vollständige Plan liegt im internen Repo
---

# Bauplan (Auszug): Zahlung in der eigenen Seite

Auszug für die Prüfungen in diesem Repo. Hier wird nur Segment 3 gebaut, der Einbau in die Seiten folgt in der Verdrahtung. Für Gäste bleibt alles ausgeschaltet, bis das Backend das Feld `zahlung` in der Angebotsantwort liefert.

## Kontrakt

- **K17 Website.** `einrichten({api, ereignis, kontakt, haeuser, verweise, texte})` mit den bisherigen Werten der Quelle als Vorgabe; gespeicherte Vorgänge gelten nur für Codes aus `haeuser`. Die Hauswerte liegen in `js/zahlung-drin-chalet.js`. Texte: «Andere Zahlart» ohne Twint-Zusage; Bestätigung «innerhalb rund einer Stunde». Ein Test pinnt den sha256 von `js/zahlung-drin.js` und `js/zahlung-angaben.js` und nennt Repo und Commit der Quelle.

## Segmente

- **Segment 3: Chalet-Website** (`3-chalet-website`). **Auftrag:** Commit 1 kopiert Baustein und Angaben byte-gleich aus hotel-mulin-website bbfcc70; Commit 2 zieht die Hauswerte nach aussen (höchstens rund 60 Zeilen im Baustein); Commit 3 bringt `js/zahlung-drin-chalet.js` (de, en) und die Stub-Routen im Dev-Server. Die kopierten Zeilen sind per Hash belegt, geprüft werden Commit 2 und 3. **Out-of-Scope:** Einbau, CSP, Rechtstexte, jede Änderung am Quell-Repo.
  ```bauplan-scope segment=3
  js/zahlung-drin*.js
  js/zahlung-angaben.js
  tests/zahlung-drin*
  tests/zahlung-angaben.test.mjs
  tests/dev-server.py
  ```
  ```bauplan-kriterien segment=3
  - [ ] die Tests des Bausteins aus dem Quell-Repo (ohne die Einbau-Datei) laufen mit den Vorgabewerten unverändert grün: gleiches Verhalten belegt, Zahl zitiert
  - [ ] rot zuerst: gespeicherter Vorgang eines fremden Hauses wird verworfen; Rückfall höchstens einmal und nie nach einem Zahlversuch; veränderter Baustein macht den Hash-Test rot
  - [ ] jede Ansicht in de und en, keine Twint-Zusage, kein innerHTML mit Serverdaten; js/zahlung.js unverändert
  - [ ] node --test Exit 0 mit Basiszahl plus neuen; Grep auf interne Kennungen, Testwerte und Codes leer
  ```

## Sammelstellen (nur die Verdrahtung fasst sie an)

  ```bauplan-scope sammelstellen
  *.html
  js/booking.js
  js/booking.min.js
  js/zahlung.js
  .github/workflows/quality.yml
  ```
