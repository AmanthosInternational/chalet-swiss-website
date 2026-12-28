// Die gezeigte Summe gegen die Summe des Servers: stimmen sie nicht auf den Rappen, lehnt der Server
// mit 409 betrag ab und der Gast muss neu suchen. Die Sollwerte hat die Rechnung des Servers erzeugt
// (Zimmer, Kurtaxe, Kinder, Extras, Rabatt), hier rechnen die echten Funktionen aus js/booking.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { quelle } from './zahlung-stub.mjs';

const SRC = quelle('js/booking.js');

// Fall, Zimmer, Kurtaxe der Erwachsenen, Abreise (Anreise 2027-02-14), Erwachsene, Kinder, Extras, Gutschein, Soll in Rappen
const FAELLE = [
  ["ohne Extra", 489.6, 14.0, "2027-02-16", 2, 0, [], null, 50360],
  ["Extras einmalig", 489.6, 14.0, "2027-02-16", 2, 0, ["wine_red", "beer"], null, 56040],
  ["Extras je Nacht", 624.95, 14.0, "2027-02-16", 2, 0, ["towels", "blankets", "locker", "parking"], null, 68895],
  ["eine Nacht, alle Extras", 289.05, 3.5, "2027-02-15", 1, 0, ["wine_red", "wine_white", "beer", "roses_champagne", "fondue_1", "fondue_2", "fondue_2_wine", "raclette_1", "towels", "blankets", "locker", "parking"], null, 72475],
  ["mit einem Kind", 489.6, 14.0, "2027-02-16", 2, 1, [], null, 51060],
  ["zwei Erwachsene, zwei Kinder, Parkplatz", 1033.35, 49.0, "2027-02-21", 2, 2, ["parking"], null, 116635],
  ["Gutschein 10 Prozent, nie auf die Kurtaxe", 489.6, 14.0, "2027-02-16", 2, 1, ["beer"], {"discount": 0.1}, 46785],
  ["Gutschein 15 Prozent auf halbem Rappen", 133.1, 3.5, "2027-02-15", 1, 0, [], {"discount": 0.15}, 11663],
  ["Gutschein 12.5 Prozent auf halbem Rappen", 100.6, 7.0, "2027-02-15", 2, 0, [], {"discount": 0.125}, 9502],
  ["Festpreis", 489.6, 14.0, "2027-02-16", 2, 2, ["roses_champagne"], {"discount": 0, "fixedPrice": 399.95}, 42795],
  ["Festpreis ueber dem Preis", 210.0, 7.0, "2027-02-15", 2, 0, [], {"discount": 0, "fixedPrice": 500.0}, 21700]
];

function funktion(name) {
  const a = SRC.indexOf('\nfunction ' + name + '(');
  assert.ok(a >= 0, name);
  const zeile = SRC.slice(a, SRC.indexOf('\n', a + 1));
  return zeile.trimEnd().endsWith('}') ? zeile : SRC.slice(a, SRC.indexOf('\n}', a) + 2);
}

function kontext() {
  const c = vm.createContext({ selectedOffer: null, searchParams: {}, selectedUpsells: {}, appliedPromo: null });
  const von = SRC.indexOf('var UPSELL_ITEMS = [');
  vm.runInContext(['getPriceBreakdown', 'getUpsellTotal', 'getCityTaxTotal', 'getOfferCityTax', 'getBookingNights', 'roundCHF'].map(funktion).join('\n') +
    '\n' + SRC.slice(von, SRC.indexOf('\n];', von) + 3), c);
  return c;
}

const angebot = (zimmer, kurtaxe) => ({ totalGrossAmount: { amount: zimmer, currency: 'CHF' }, cityTax: { amount: kurtaxe, currency: 'CHF', included: false } });

test('Startseite: gezeigte Summe gleich Summe des Servers, in ganzen Rappen', () => {
  const c = kontext();
  for (const [fall, zimmer, kurtaxe, abreise, erwachsene, kinder, extras, gutschein, soll] of FAELLE) {
    Object.assign(c, { selectedOffer: angebot(zimmer, kurtaxe), appliedPromo: gutschein,
      searchParams: { arrival: '2027-02-14', departure: abreise, adults: String(erwachsene), children: String(kinder) },
      selectedUpsells: Object.fromEntries(extras.map((id) => [id, c.UPSELL_ITEMS.find((u) => u.id === id)])) });
    assert.equal(c.getPriceBreakdown().totalCents, soll, fall);
  }
});

// Bei jedem Ansatz in ganzen Rappen je Person und Nacht geht der Kinderanteil ohne Rest auf.
test('Kurtaxe: Erwachsene plus Kinder ohne Rundungsrest, 3.50 und andere Ansaetze', () => {
  const c = kontext();
  for (const ansatz of [250, 300, 350, 455]) {
    for (let e = 1; e <= 4; e += 1) for (let k = 0; e + k <= 4; k += 1) for (let n = 1; n <= 30; n += 1) {
      c.searchParams = { adults: String(e), children: String(k) };
      const o = angebot(100, (ansatz * e * n) / 100);
      const soll = ansatz * (e + k) * n;
      assert.equal(Math.round(c.getOfferCityTax(o) * 100), soll, [ansatz, e, k, n].join());
    }
  }
});
