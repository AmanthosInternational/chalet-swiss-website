// Stresstest 17.12.2026, Befund 10 (Auftrag F2): ausgeliefert wird js/booking.min.js, gebaut mit
// scripts/booking-min.sh aus js/booking.js. Geprueft wird, dass das Buendel zur Quelle passt,
// dass die Seite es mit Schluessel laedt, und dass es sich wie die Quelle verhaelt (echter Code,
// gleiche Buchung mit beiden Dateien, fetch vorgetaeuscht, erfundene Angaben).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { quelle, seite, ruhe, LINK } from './zahlung-stub.mjs';

const SRC = quelle('js/booking.js');
const MIN = quelle('js/booking.min.js');
const INDEX = quelle('index.html');
const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-hcsi.json'));
const ERSTES = ANGEBOTE.offers[0];
const SUCHE = `?arrival=2027-02-14&departure=2027-02-17&adults=2&room=${ERSTES.unitGroupId}&rate=${ERSTES.ratePlanCode}`;
const BUCHUNG = { success: true, confirmationId: 'TEST-0001', reservationId: 'TEST-0001-1', propertyId: 'HCSI', paymentRequired: true, paymentLink: LINK };

test('booking.min.js ist aus dem aktuellen js/booking.js gebaut', () => {
  const kopf = MIN.slice(0, MIN.indexOf('\n'));
  const m = /sha256:([0-9a-f]{64})/.exec(kopf);
  assert.ok(m, 'Kopfzeile mit sha256 fehlt');
  assert.equal(m[1], createHash('sha256').update(SRC).digest('hex'),
    'js/booking.js geaendert, aber bash scripts/booking-min.sh nicht gelaufen');
});

test('index.html laedt das Buendel mit Schluessel und nicht mehr die Quelle', () => {
  assert.match(INDEX, /<script src="\.\/js\/booking\.min\.js\?v=20261222zahlseite" defer><\/script>/);
  assert.ok(!/js\/booking\.js["?]/.test(INDEX), 'js/booking.js darf nicht mehr eingebunden sein');
});

test('das Buendel ist deutlich kleiner als die Quelle', () => {
  assert.ok(MIN.length < SRC.length * 0.65, `${MIN.length} von ${SRC.length} Bytes`);
  assert.ok(gzipSync(MIN).length < gzipSync(SRC).length * 0.7);
});

async function buchen(datei) {
  const s = seite({
    suche: SUCHE,
    antwort: (pfad) => {
      if (pfad === '/api/offers') return { status: 200, daten: ANGEBOTE };
      if (pfad === '/api/bookings') return { status: 201, daten: BUCHUNG };
      return { status: 200, daten: {} };
    },
  });
  s.fenster.gtag = () => {};
  s.fenster.plausible = () => {};
  s.fenster.amMeta = { event: () => {}, tracking: () => null };
  s.laden('js/deeplink.js', 'js/zahlung.js', datei);
  await ruhe();
  const vorKlick = {
    preis: s.doc.getElementById('priceSummary').innerHTML,
    knopf: s.doc.getElementById('confirmBookingBtn').innerHTML,
    hinweis: s.doc.getElementById('payHint').textContent,
  };
  for (const [id, wert] of [['guest-first', 'Test'], ['guest-last', 'Gast'], ['guest-email', 'gast@example.com'], ['guest-phone', '']]) {
    s.doc.getElementById(id).value = wert;
  }
  s.doc.getElementById('confirmBookingBtn').click();
  await ruhe();
  return { s, vorKlick };
}

test('echter Code: das Buendel bucht per Deep Link genau wie die Quelle', async () => {
  const quelleLauf = await buchen('js/booking.js');
  const buendel = await buchen('js/booking.min.js');
  assert.deepEqual(buendel.s.spur.gefangen, []);
  assert.equal(buendel.s.spur.posts.length, 1);
  assert.equal(buendel.s.spur.posts[0].body.ratePlanId, ERSTES.ratePlanId);
  assert.deepEqual(buendel.s.spur.posts[0].body, quelleLauf.s.spur.posts[0].body);
  assert.deepEqual(buendel.vorKlick, quelleLauf.vorKlick);
  assert.match(buendel.vorKlick.preis, /inkl\. Kurtaxe, wird mit der Zahlung bezahlt/);
  assert.deepEqual([buendel.s.spur.ziele, buendel.s.ansicht], [[LINK], 'weiterleitung']);
});
