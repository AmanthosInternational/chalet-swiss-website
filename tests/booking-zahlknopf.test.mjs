// V1 (Auftrag 16.12.2026 "chalet und living nachziehen", Vorlage hotel-mulin-website PR 66):
// Der letzte Knopf heisst "Weiter zur Zahlung" mit Betrag, darueber steht, dass jetzt der volle
// Betrag per Karte bezahlt wird, die Frist von 90 Minuten und bei erstattbarer Rate die
// kostenlose Stornofrist aus dem Angebot.
// Ohne Browser: die Funktionen werden aus js/booking.js geschnitten und in einem vm-Kontext
// mit gestellten Angeboten ausgefuehrt. Die Datei ist die Mulin-Datei; nur die Pruefung des
// Buendels entfaellt, weil diese Website js/booking.js ungebuendelt ausliefert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { seite as webseite, ruhe } from './zahlung-stub.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');
const SRC = lies('js/booking.js');
const LOCALES = { de: JSON.parse(lies('locales/de.json')), en: JSON.parse(lies('locales/en.json')) };
// zahlungDrin: payHintText fragt, ob in der Seite bezahlt wird.
const FUNKTIONEN = ['tFallback', 'formatPolicyDate', 'confirmBtnHtml', 'zahlungDrin', 'payHintText', 'updatePayHint'];

function schneide(name) {
  const start = SRC.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, 'function ' + name + ' fehlt in js/booking.js');
  let i = SRC.indexOf('{', start);
  let tiefe = 0;
  let quote = null;
  for (; i < SRC.length; i++) {
    const ch = SRC[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '{') tiefe++;
    else if (ch === '}' && --tiefe === 0) return SRC.slice(start + 1, i + 1);
  }
  throw new Error('Ende von ' + name + ' nicht gefunden');
}

const ICON_ZEILE = SRC.split('\n').find((z) => z.startsWith('var CONFIRM_ICON = '));

const REFUNDABLE = { category: 'Refundable', cancellationFee: { dueDateTime: '2027-01-20T15:00:00+01:00' } };
const NONREF = { category: 'Non-Refundable', cancellationFee: { dueDateTime: '2027-01-01T00:00:00+01:00' } };

function seite({ angebot = REFUNDABLE, cents = 47280, sprache = 'de', frist = 90, disabled = false } = {}) {
  const hint = { textContent: 'alt', hidden: true };
  const btn = { innerHTML: 'alt', disabled };
  const ctx = {
    selectedOffer: angebot,
    confirmBtn: btn,
    getPriceBreakdown: () => (cents === null ? null : { currency: 'CHF', totalCents: cents }),
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    document: { getElementById: (id) => (id === 'payHint' ? hint : null) },
    window: {
      t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), LOCALES[sprache]) || key,
      amZahlung: frist === null ? undefined : { FRIST_MIN: frist },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(ICON_ZEILE + '\n' + FUNKTIONEN.map(schneide).join('\n'), ctx);
  ctx.updatePayHint();
  return { hint, btn, ctx };
}

// Ohne ?lang oder Umschreiben der Adresse: die Zahlungsseite folgt der Browsersprache.
const SPRACHE = {
  de: 'Die Zahlungsseite erscheint in der Sprache Ihres Browsers, Sie können sie dort umstellen.',
  en: 'The payment page opens in your browser\'s language, you can change it there.',
};
const knopftext = (html) => html.replace(/<svg[\s\S]*<\/svg>\s*/, '');

// Abweichung von Mulin: der Knopf schreibt den Betrag wie die Preisuebersicht dieser Seite, mit
// geschuetztem Leerzeichen (U+00A0) zwischen Waehrung und Betrag und vor dem Punkt, damit er am
// Handy nur nach dem Punkt umbricht. Sonst gleiche Erwartung wie in hotel-mulin-website.
test('Knopf: "Weiter zur Zahlung" mit Gesamtbetrag, Deutsch und Englisch', () => {
  assert.equal(knopftext(seite().btn.innerHTML), 'Weiter zur Zahlung\u00a0· CHF\u00a0472.80');
  assert.equal(knopftext(seite({ sprache: 'en' }).btn.innerHTML), 'Continue to payment\u00a0· CHF\u00a0472.80');
  assert.match(seite().btn.innerHTML, /^<svg /);
});

test('Hinweis bei erstattbarer Rate: volle Zahlung per Karte, 90 Minuten, Stornofrist aus dem Angebot', () => {
  const { hint } = seite();
  assert.equal(hint.hidden, false);
  assert.equal(hint.textContent, 'Sie bezahlen jetzt den vollen Betrag per Karte. Ohne Zahlung verfällt die Reservierung nach 90 Minuten. Kostenlose Stornierung bis 20.01.2027. ' + SPRACHE.de);
  assert.equal(seite({ sprache: 'en' }).hint.textContent, 'You pay the full amount by card now. Without payment the reservation expires after 90 minutes. Free cancellation until 20.01.2027. ' + SPRACHE.en);
});

test('Hinweis bei nicht erstattbarer Rate oder ohne Frist im Angebot: keine Stornofrist', () => {
  assert.ok(!/Stornierung/.test(seite({ angebot: NONREF }).hint.textContent));
  assert.ok(!/Stornierung/.test(seite({ angebot: { category: 'Refundable' } }).hint.textContent));
  assert.match(seite({ angebot: NONREF }).hint.textContent, /90 Minuten\. Die Zahlungsseite [^.]+\.$/);
});

test('die Frist kommt aus js/zahlung.js, fehlt das Modul, gelten 90 Minuten', () => {
  assert.match(seite({ frist: 75 }).hint.textContent, /nach 75 Minuten/);
  assert.match(seite({ frist: null }).hint.textContent, /nach 90 Minuten/);
});

test('ohne Betrag (kein Angebot oder Gratisbuchung): alter Knopftext, kein Hinweis', () => {
  for (const cents of [null, 0]) {
    const { hint, btn } = seite({ cents });
    assert.equal(hint.hidden, true, String(cents));
    assert.equal(hint.textContent, '');
    assert.equal(knopftext(btn.innerHTML), 'Reservierung bestätigen');
  }
});

test('waehrend die Buchung laeuft, bleibt der Fortschrittstext auf dem Knopf', () => {
  assert.equal(seite({ disabled: true }).btn.innerHTML, 'alt');
});

test('keine Aussage, die der Code nicht kennt: keine weiteren Zahlarten in den Texten', () => {
  for (const lang of ['de', 'en']) {
    const b = LOCALES[lang].booking;
    for (const key of ['pay_continue', 'pay_hint', 'pay_hint_free_until', 'pay_hint_language']) assert.ok(b[key], lang + ' ' + key);
    assert.ok(!/twint|paypal|apple|google pay|rechnung|invoice/i.test(b.pay_hint), lang);
    assert.ok(b.pay_hint.includes('{frist}') && b.pay_hint_free_until.includes('{datum}'), lang);
  }
});

test('Verdrahtung: Zeile vor dem Knopf, Knopf auf pay_continue, alle Ruecksetzungen ueber confirmBtnHtml', () => {
  const index = lies('index.html');
  const zeile = index.indexOf('id="payHint"');
  const knopf = index.indexOf('id="confirmBookingBtn"');
  assert.ok(zeile > 0 && zeile < knopf);
  assert.match(index.slice(knopf, knopf + 400), /data-i18n="booking\.pay_continue"/);
  assert.equal((SRC.match(/confirmBtn\.innerHTML = confirmBtnHtml\(\);/g) || []).length, 3);
  assert.ok(!/confirmBtn\.innerHTML = '<svg/.test(SRC));
  assert.match(SRC, /box\.style\.display = 'block';\n  updatePayHint\(\);/);
  // Ausgeliefert wird seit Auftrag F2 (17.12.2026) js/booking.min.js, gebaut aus js/booking.js,
  // mit Cache-Schluessel wie js/zahlung.js. Der Wert wechselt mit jeder Aenderung (geprueft in
  // booking-min.test.mjs, dort auch, dass das Buendel zur Quelle passt).
  assert.match(index, /js\/booking\.min\.js\?v=\d{8}[a-z]+"/);
});

// Nur auf dieser Website: echter Code auf echten Code. js/deeplink.js waehlt ein Angebot aus der
// Fixture, js/booking.js rechnet die Preisuebersicht (Zimmer plus Kurtaxe fuer alle Personen).
// Der Betrag auf dem Knopf muss genau der angezeigte Gesamtbetrag sein und gleich dem, was die
// Seite beim Klick als totalAmount plus cityTax an den Server schickt.
const ANGEBOTE = JSON.parse(lies('tests/fixtures/offers-hcsi.json'));

async function gewaehlt(code, kinder) {
  const o = ANGEBOTE.offers.find((x) => x.ratePlanCode === code);
  const suche = `?arrival=2027-02-14&departure=2027-02-17&adults=2&children=${kinder}&room=${o.unitGroupId}&rate=${o.ratePlanCode}`;
  const s = webseite({
    suche,
    antwort: (pfad) => (pfad === '/api/offers' ? { status: 200, daten: ANGEBOTE } : { status: 201, daten: { success: false } }),
  }).laden('js/deeplink.js', 'js/zahlung.js', 'js/booking.js');
  await ruhe();
  const zeile = /<span>Gesamtbetrag<\/span><span>([^<]+)<\/span>/.exec(s.doc.getElementById('priceSummary').innerHTML);
  assert.ok(zeile, 'Gesamtbetrag fehlt in der Preisuebersicht');
  return { s, gesamt: zeile[1], knopf: knopftext(s.doc.getElementById('confirmBookingBtn').innerHTML), hint: s.doc.getElementById('payHint') };
}

for (const [code, kinder] of [['NONREFBB_IBE', 0], ['STANDARDBB_IBE', 0], ['STANDARDBB_IBE', 1]]) {
  test(`Verdrahtung ${code}, ${kinder} Kind: Knopf traegt den angezeigten Gesamtbetrag mit Kurtaxe`, async () => {
    const { s, gesamt, knopf, hint } = await gewaehlt(code, kinder);
    assert.match(gesamt, /^CHF\u00a0\d+\.\d\d$/);
    assert.equal(knopf, 'Weiter zur Zahlung\u00a0· ' + gesamt);
    assert.equal(hint.hidden, false);
    assert.match(hint.textContent, /nach 90 Minuten\./);
    assert.equal(/Kostenlose Stornierung bis \d\d\.\d\d\.\d{4}\. Die Zahlungsseite /.test(hint.textContent), code === 'STANDARDBB_IBE');
    for (const [id, wert] of [['guest-first', 'Test'], ['guest-last', 'Gast'], ['guest-email', 'gast@example.com'], ['guest-phone', '']]) {
      s.doc.getElementById(id).value = wert;
    }
    s.doc.getElementById('confirmBookingBtn').click();
    await ruhe();
    const body = s.spur.posts.find((p) => p.url.endsWith('/api/bookings')).body;
    assert.equal('CHF\u00a0' + (Math.round(body.totalAmount * 100 + body.cityTax * 100) / 100).toFixed(2), gesamt);
    assert.equal(knopftext(s.doc.getElementById('confirmBookingBtn').innerHTML), knopf, 'nach der Antwort wieder derselbe Knopf');
  });
}
