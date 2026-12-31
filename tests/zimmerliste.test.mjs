// K-5231: die Zimmerliste steht je Gruppe aufsteigend nach Preis, das guenstigste Zimmer zuoberst,
// und ein Klick waehlt genau das angezeigte Zimmer (Zimmer, Tarif, Preis). Echter Code, Quelle und
// Buendel, fetch vorgetaeuscht, erfundene Angaben.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quelle, seite, ruhe, LINK, Knoten } from './zahlung-stub.mjs';

const VORLAGE = JSON.parse(quelle('tests/fixtures/offers-hcsi.json'));
const BUCHUNG = { success: true, confirmationId: 'TEST-0001', reservationId: 'TEST-0001-1', propertyId: 'HCSI', paymentRequired: true, paymentLink: LINK };

const angebot = (code, name, tarif, betrag) => ({
  ...VORLAGE.offers.find((o) => o.ratePlanCode === tarif),
  ratePlanId: `HCSI-${tarif}-${code}`, unitGroupId: `HCSI-${code}`, unitGroupName: name,
  totalGrossAmount: betrag === null ? undefined : { amount: betrag, currency: 'CHF' },
  averagePerNight: betrag === null ? undefined : { amount: betrag, currency: 'CHF' },
});
const NR = 'NONREFBB_IBE';
const FLEX = 'STANDARDBB_IBE';
// Reihenfolge wie vom Backend: Tarife gemischt, guenstigstes Zimmer weit unten. 98.5 gegen 248.45
// faengt einen Vergleich als Text, die zwei 215.9 den Gleichstand. Erfundene Namen, weil die Seite
// einige echte fuer die Anzeige uebersetzt.
const ANGEBOTE = [
  angebot('FAM', 'Zimmer Familie', NR, 248.45),
  angebot('FAM', 'Zimmer Familie', FLEX, 276.05),
  angebot('SUP', 'Zimmer Superior', NR, 215.9),
  angebot('BAL', 'Zimmer Balkon', NR, 215.9),
  angebot('BAL', 'Zimmer Balkon', FLEX, 213.2),
  angebot('DZST', 'Zimmer Standard', FLEX, 186.5),
  angebot('DZST', 'Zimmer Standard', NR, 98.5),
];
const ERWARTET = [
  [NR, 'DZST', 98.5], [NR, 'BAL', 215.9], [NR, 'SUP', 215.9], [NR, 'FAM', 248.45],
  [FLEX, 'DZST', 186.5], [FLEX, 'BAL', 213.2], [FLEX, 'FAM', 276.05],
];

async function liste(datei, { angebote = ANGEBOTE, zusatz = '' } = {}) {
  const s = seite({
    suche: `?arrival=2027-02-14&departure=2027-02-15&adults=2${zusatz}`,
    antwort: (pfad) => {
      if (pfad === '/api/offers') return { status: 200, daten: { ...VORLAGE, nights: 1, offers: angebote } };
      if (pfad === '/api/bookings') return { status: 201, daten: BUCHUNG };
      return { status: 200, daten: {} };
    },
  });
  s.fenster.gtag = () => {};
  s.fenster.plausible = () => {};
  s.fenster.amMeta = { event: () => {}, tracking: () => null };
  // Der Stub liest kein HTML: die Karten entstehen hier aus dem geschriebenen Text, in Anzeigereihenfolge.
  const raster = s.doc.getElementById('offersGrid');
  let stand = null;
  let karten = [];
  raster.querySelectorAll = (wahl) => {
    assert.equal(wahl, '.offer-card');
    if (raster.innerHTML !== stand) {
      stand = raster.innerHTML;
      karten = stand.split(/<div class="offer-card(?=[" ])/).slice(1).map((t) => {
        const k = new Knoten('div', s.doc);
        k.setAttribute('data-index', /data-index="(-?\d+)"/.exec(t)[1]);
        k.name = /aria-label="([^"]*)"/.exec(t)[1];
        k.gruppe = /offer-category refundable/.test(t) ? FLEX : NR;
        k.betrag = (/class="offer-total">CHF ([\d.]+)/.exec(t) || [])[1];
        k.classList.toggle = (name, an) => k.classList[an ? 'add' : 'remove'](name);
        return k;
      });
    }
    return karten;
  };
  s.laden('js/deeplink.js', 'js/zahlung.js', datei);
  await ruhe();
  return { s, karten: () => raster.querySelectorAll('.offer-card') };
}
const nameVon = (code) => ANGEBOTE.find((o) => o.unitGroupId === `HCSI-${code}`).unitGroupName;

for (const datei of ['js/booking.js', 'js/booking.min.js']) {
  test(`${datei}: beide Gruppen aufsteigend nach Preis, Gleichstand nach Zimmername`, async () => {
    const { karten } = await liste(datei);
    assert.deepEqual(karten().map((k) => [k.gruppe, k.name, k.betrag]),
      ERWARTET.map(([tarif, code, betrag]) => [tarif, nameVon(code), betrag.toFixed(2)]));
  });

  test(`${datei}: jede Karte bucht das angezeigte Zimmer zum angezeigten Preis`, async () => {
    for (let i = 0; i < ERWARTET.length; i += 1) {
      const [tarif, code, betrag] = ERWARTET[i];
      const { s, karten } = await liste(datei);
      karten()[i].click();
      assert.deepEqual(karten().map((k) => k.classList.contains('selected')), ERWARTET.map((_, j) => j === i));
      assert.ok(s.doc.getElementById('priceSummary').innerHTML.includes(betrag.toFixed(2)), `Preis ${betrag} fehlt`);
      for (const [id, wert] of [['guest-first', 'Test'], ['guest-last', 'Gast'], ['guest-email', 'gast@example.com'], ['guest-phone', '']]) {
        s.doc.getElementById(id).value = wert;
      }
      s.doc.getElementById('confirmBookingBtn').click();
      await ruhe();
      assert.deepEqual(s.spur.gefangen, []);
      assert.equal(s.spur.posts.length, 1);
      assert.equal(s.spur.posts[0].body.ratePlanId, `HCSI-${tarif}-${code}`);
    }
  });

  test(`${datei}: ein Direktlink markiert weiter sein eigenes Zimmer`, async () => {
    const { karten } = await liste(datei, { zusatz: `&room=HCSI-SUP&rate=${NR}` });
    assert.deepEqual(karten().filter((k) => k.classList.contains('selected')).map((k) => [k.name, k.gruppe]), [['Zimmer Superior', NR]]);
  });

  test(`${datei}: ein Angebot ohne Preis steht zuletzt, nicht zuoberst`, async () => {
    const { karten } = await liste(datei, { angebote: [angebot('X', 'Annex', NR, null), ...ANGEBOTE] });
    const namen = karten().filter((k) => k.gruppe === NR).map((k) => k.name);
    assert.deepEqual([namen[0], namen.at(-1)], ['Zimmer Standard', 'Annex']);
  });
}
