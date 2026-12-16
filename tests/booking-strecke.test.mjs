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
