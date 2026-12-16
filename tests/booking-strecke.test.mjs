// Auftrag E (17.12.2026): Befunde aus dem Stresstest der Buchungsstrecke
// (amanthos-platform docs/research/buchungsstrecke-stresstest-2026-12-17.md), Teil Chalet.
// Echter Code auf echten Code: js/deeplink.js, js/zahlung.js und js/booking.js laufen im
// vm-Kontext aus tests/zahlung-stub.mjs, die Angebote kommen aus der Fixture. Ohne i18n.js
// gelten die deutschen Ersatztexte aus js/booking.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seite as webseite, ruhe, quelle } from './zahlung-stub.mjs';

const SRC = quelle('js/booking.js');
const INDEX = quelle('index.html');
const LOCALES = { de: JSON.parse(quelle('locales/de.json')), en: JSON.parse(quelle('locales/en.json')) };
const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-hcsi.json'));

// Seite mit Deep Link: sucht sofort, waehlt das Angebot mit `rate`, wenn angegeben.
async function strecke({ rate, antwort, vorher } = {}) {
  const o = rate ? ANGEBOTE.offers.find((x) => x.ratePlanCode === rate) : null;
  const suche = '?arrival=2027-02-14&departure=2027-02-17&adults=2&children=0' + (o ? `&room=${o.unitGroupId}&rate=${o.ratePlanCode}` : '');
  const s = webseite({
    suche,
    antwort: antwort || ((pfad) => (pfad === '/api/offers' ? { status: 200, daten: ANGEBOTE } : { status: 201, daten: { success: false } })),
  });
  if (vorher) vorher(s);
  s.laden('js/deeplink.js', 'js/zahlung.js', 'js/booking.js');
  await ruhe();
  return s;
}

test('Befund 4: die Kurtaxe wird mit der Zahlung bezahlt, kein Text sagt "vor Ort"', () => {
  const erwartet = { de: /^inkl\. Kurtaxe, wird mit der Zahlung bezahlt$/, en: /^incl\. city tax, charged with your payment$/ };
  for (const lang of ['de', 'en']) {
    const satz = LOCALES[lang].booking.citytax_note;
    assert.match(satz, erwartet[lang], lang);
    assert.ok(!/vor ort|on site/i.test(JSON.stringify(LOCALES[lang])), lang + ': keine Kurtaxe vor Ort');
  }
});

test('Befund 4, Verdrahtung: die Preisuebersicht nennt die Kurtaxe im Gesamtbetrag und sagt, dass sie mitbezahlt wird', async () => {
  const s = await strecke({ rate: 'STANDARDBB_IBE' });
  const html = s.doc.getElementById('priceSummary').innerHTML;
  assert.match(html, /<span>Kurtaxe<\/span>/);
  assert.ok(html.includes('inkl. Kurtaxe, wird mit der Zahlung bezahlt'), 'Hinweis unter dem Gesamtbetrag');
});

const angebotsAbfragen = (s) => s.spur.gets.filter((g) => g.url.includes('/api/offers'));

test('Befund 8: ein zweiter Tipp auf Suchen, solange die Abfrage laeuft, schickt keine zweite', async () => {
  const s = await strecke({ antwort: (pfad) => (pfad === '/api/offers' ? 'offen' : { status: 200, daten: {} }) });
  const knopf = s.doc.getElementById('bookingSearchBtn');
  assert.equal(angebotsAbfragen(s).length, 1, 'der Deep Link sucht einmal');
  assert.equal(knopf.disabled, true);
  assert.equal(knopf.getAttribute('aria-busy'), 'true');
  knopf.click();
  knopf.click();
  await ruhe();
  assert.equal(angebotsAbfragen(s).length, 1, 'Doppeltipp waehrend der Abfrage');
  // Haengt der Server, gibt die Sicherung den Knopf nach 20 s frei.
  await s.vor(20000);
  assert.equal(knopf.disabled, false);
  knopf.click();
  await ruhe();
  assert.equal(angebotsAbfragen(s).length, 2);
});

test('Befund 8: nach der Antwort ist der Knopf wieder frei, eine verspaetete alte Antwort ueberschreibt nichts', async () => {
  let alteAntwort;
  const s = await strecke({
    vorher: (seite) => {
      const echt = seite.fenster.fetch;
      let n = 0;
      seite.fenster.fetch = (url, init) => {
        if (String(url).includes('/api/offers') && ++n === 1) {
          echt(url, init);
          return new Promise((r) => { alteAntwort = () => r({ ok: true, status: 200, json: () => Promise.resolve({ offers: [] }) }); });
        }
        return echt(url, init);
      };
    },
  });
  const knopf = s.doc.getElementById('bookingSearchBtn');
  await s.vor(20000);
  knopf.click();
  await ruhe();
  assert.equal(knopf.disabled, false, 'frei nach der Antwort');
  const grid = s.doc.getElementById('offersGrid').innerHTML;
  assert.match(grid, /offer-card/);
  alteAntwort();
  await ruhe();
  assert.equal(s.doc.getElementById('offersGrid').innerHTML, grid, 'die alte, leere Antwort wird verworfen');
});

test('Cache-Schluessel: js/booking.js kommt mit dem Schluessel dieses Auftrags', () => {
  assert.match(INDEX, /<script src="\.\/js\/booking\.js\?v=20261217strecke" defer><\/script>/);
});
