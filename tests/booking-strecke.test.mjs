// Auftrag E (17.12.2026): Befunde aus dem Stresstest der Buchungsstrecke
// (amanthos-platform docs/research/buchungsstrecke-stresstest-2026-12-17.md), Teil Chalet.
// Echter Code auf echten Code: js/deeplink.js, js/zahlung.js und js/booking.js laufen im
// vm-Kontext aus tests/zahlung-stub.mjs, die Angebote kommen aus der Fixture. Ohne i18n.js
// gelten die deutschen Ersatztexte aus js/booking.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { seite as webseite, ruhe, quelle, WURZEL } from './zahlung-stub.mjs';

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

test('Cache-Schluessel: booking kommt mit einem Schluessel nach diesem Auftrag', () => {
  // Geaendert mit Auftrag F2 (17.12.2026): ausgeliefert wird js/booking.min.js mit eigenem
  // Schluessel (geprueft in booking-min.test.mjs); hier bleibt, dass der Stand vor E nicht zurueckkommt.
  assert.match(INDEX, /<script src="\.\/js\/booking\.min\.js\?v=\d{8}[a-z]+" defer><\/script>/);
  assert.ok(!INDEX.includes('booking.js?v=20261216zahlknopf'));
});

// Verlauf des Browsers: Eintraege mit Zustand, Zurueck und Vor loesen popstate aus wie im Browser.
function verlauf(s) {
  const v = { eintraege: [null], pos: 0 };
  s.fenster.history.pushState = (zustand) => {
    v.eintraege = v.eintraege.slice(0, v.pos + 1);
    v.eintraege.push(structuredClone(zustand));
    v.pos += 1;
  };
  Object.defineProperty(s.fenster.history, 'state', { get: () => v.eintraege[v.pos], configurable: true });
  const springen = (um) => { v.pos += um; (s.fenster.hoerer.popstate || []).forEach((f) => f({ state: v.eintraege[v.pos] })); };
  v.zurueck = () => springen(-1);
  v.vor = () => springen(1);
  v.schritte = () => v.eintraege.map((z) => (z ? z.amBuchungSchritt : null));
  return v;
}

test('Befund 7: Zurueck fuehrt vom Formular zu den Angeboten und zur Suchleiste, Vor wieder zum Formular', async () => {
  let v;
  const s = await strecke({ rate: 'STANDARDBB_IBE', vorher: (seite) => { v = verlauf(seite); } });
  const form = s.doc.getElementById('guestForm');
  const nachOben = [];
  s.fenster.scrollTo = (ziel) => nachOben.push(ziel.top);
  assert.deepEqual(v.schritte(), [null, 'angebote', 'formular']);
  assert.equal(form.style.display, 'block');
  s.doc.getElementById('guest-first').value = 'Test';

  v.zurueck();
  assert.equal(form.style.display, 'none', 'Angebote statt Formular');
  v.zurueck();
  assert.equal(form.style.display, 'none');
  assert.deepEqual(nachOben, [0], 'zur Suchleiste oben');
  v.vor();
  v.vor();
  assert.equal(form.style.display, 'block', 'Vor zeigt das Formular wieder');
  assert.equal(s.doc.getElementById('guest-first').value, 'Test', 'Eingaben bleiben');
  assert.match(s.doc.getElementById('confirmBookingBtn').innerHTML, /Weiter zur Zahlung/);
});

test('Befund 7: eine zweite Suche legt keinen doppelten Eintrag an, eine laufende Buchung bleibt stehen', async () => {
  let v;
  const s = await strecke({ vorher: (seite) => { v = verlauf(seite); } });
  assert.deepEqual(v.schritte(), [null, 'angebote']);
  s.doc.getElementById('bookingSearchBtn').click();
  await ruhe();
  assert.deepEqual(v.schritte(), [null, 'angebote'], 'gleicher Schritt, kein neuer Eintrag');

  let w;
  const t = await strecke({ rate: 'NONREFBB_IBE', vorher: (seite) => { w = verlauf(seite); } });
  const form = t.doc.getElementById('guestForm');
  t.doc.getElementById('confirmBookingBtn').disabled = true;
  w.zurueck();
  assert.equal(form.style.display, 'block', 'waehrend die Buchung laeuft, bleibt das Formular');
});

// Kalender und Gaestewahl haengt booking.js an document.body; der Stub liefert fuer querySelector
// jedes Mal einen neuen Knoten. Hier behaelt jedes Teil seinen Knoten (auch fuer die Hoerer, die
// beim Bau angehaengt werden), damit der Test liest, was geschrieben wurde.
function teileFesthalten(seite) {
  const echt = seite.doc.createElement;
  seite.doc.createElement = (tag) => {
    const k = echt(tag);
    k.teile = {};
    k.querySelector = (wahl) => (k.teile[wahl] = k.teile[wahl] || echt(tag));
    return k;
  };
}
const taste = (knoten, key) => knoten.ausloesen('keydown', { key });
const tagKlick = (kal, tag) => kal.teile['.cal-body'].ausloesen('click', {
  target: { closest: () => ({ classList: { contains: () => false }, dataset: { day: String(tag) } }) },
});

test('Befund 9: Datum und Gaeste sind Knoepfe mit Tabulator, Popup-Angabe und Zustand', () => {
  for (const id of ['daterangeWrap', 'guestsWrap']) {
    const tag = new RegExp(`<div [^>]*id="${id}"[^>]*>`).exec(INDEX)[0];
    for (const attr of ['role="button"', 'tabindex="0"', 'aria-haspopup="dialog"', 'aria-expanded="false"']) assert.ok(tag.includes(attr), id + ' ' + attr);
  }
  assert.match(INDEX, /id="daterangeWrap"[^>]*aria-controls="calDropdown"/);
  assert.match(INDEX, /id="guestsWrap"[^>]*aria-controls="guestsDropdown"/);
});

test('Befund 9: Enter oeffnet den Kalender, jeder Tag traegt das volle Datum, Escape schliesst mit Fokus zurueck', async () => {
  const s = await strecke({ vorher: teileFesthalten });
  const wrap = s.doc.getElementById('daterangeWrap');
  const kal = s.doc.body.kinder.find((k) => k.id === 'calDropdown');
  assert.equal(kal.getAttribute('role'), 'dialog');
  taste(wrap, 'Tab');
  assert.equal(kal.classList.contains('open'), false, 'nur Enter und Leertaste');
  const ev = taste(wrap, 'Enter');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(kal.classList.contains('open'), true);
  assert.equal(wrap.getAttribute('aria-expanded'), 'true');
  assert.equal(kal.getAttribute('aria-label'), 'Reisedaten wählen');
  assert.equal(s.doc.activeElement, kal.teile['.cal-day.selected'], 'Fokus im Kalender');
  // Wie mit der Maus beginnt ein neuer Durchgang mit der Anreise im laufenden Monat (Stub: 11.01.2027).
  let tage = kal.teile['.cal-body'].innerHTML;
  assert.match(tage, /data-day="10" aria-label="Sonntag, 10\. Januar 2027" aria-disabled="true">10<\/button>/);
  assert.match(tage, /data-day="14" aria-label="Donnerstag, 14\. Januar 2027">14<\/button>/);
  tagKlick(kal, 20);
  tage = kal.teile['.cal-body'].innerHTML;
  assert.match(tage, /data-day="20" aria-label="Mittwoch, 20\. Januar 2027" aria-pressed="true">20<\/button>/);
  taste(kal, 'Escape');
  assert.equal(kal.classList.contains('open'), false);
  assert.equal(wrap.getAttribute('aria-expanded'), 'false');
  assert.equal(s.doc.activeElement, wrap);
});

test('Befund 9: Leertaste oeffnet die Gaestewahl, die Knoepfe sagen wofuer, Escape schliesst', async () => {
  const s = await strecke();
  const wrap = s.doc.getElementById('guestsWrap');
  taste(wrap, ' ');
  const wahl = s.doc.body.kinder.find((k) => k.id === 'guestsDropdown');
  assert.ok(wahl, 'Gaestewahl gebaut');
  assert.equal(wahl.classList.contains('open'), true);
  assert.equal(wahl.getAttribute('role'), 'dialog');
  assert.equal(wahl.getAttribute('aria-label'), 'Gäste wählen');
  assert.equal(wrap.getAttribute('aria-expanded'), 'true');
  for (const text of ['Weniger Erwachsene', 'Mehr Erwachsene', 'Weniger Kinder', 'Mehr Kinder']) assert.ok(wahl.innerHTML.includes(`aria-label="${text}"`), text);
  assert.ok(!/aria-label="(Weniger|Mehr)"/.test(wahl.innerHTML), 'kein "Weniger" ohne Bezug');
  taste(wahl, 'Escape');
  assert.equal(wahl.classList.contains('open'), false);
  assert.equal(s.doc.activeElement, wrap);
});

test('Befund 9: neue Texte in beiden Sprachen, Sprachknopf nennt den sichtbaren Text, Kontraste ab 4.5:1', () => {
  for (const lang of ['de', 'en']) {
    for (const k of ['cal_dialog', 'guests_dialog', 'guests_fewer_adults', 'guests_more_adults', 'guests_fewer_children', 'guests_more_children']) assert.ok(LOCALES[lang].booking[k], lang + ' ' + k);
  }
  const i18n = quelle('js/i18n.js');
  assert.ok(!i18n.includes('aria-label="Select language"'));
  assert.match(i18n, /return SUPPORTED_LANGS\[currentLang\]\.native \+ ', Sprache \/ Language';/);
  const css = quelle('css/style.css');
  const lum = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const mix = (fg, a) => [0, 2, 4].map((i) => Math.round(a * parseInt(fg.slice(i, i + 2), 16) + (1 - a) * 255).toString(16).padStart(2, '0')).join('');
  const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const farbe = (sel) => new RegExp(sel.replace(/\./g, '\\.') + ' \\{[^}]*color: #([0-9A-Fa-f]{6})').exec(css)[1];
  assert.ok(kontrast(farbe('.offer-category.non-refundable'), mix('8b6f47', 0.1)) >= 4.5);
  assert.ok(kontrast(farbe('.offer-category.refundable'), mix('059669', 0.1)) >= 4.5);
  assert.ok(kontrast(farbe('.section-alt .section-label'), 'F2EDE6') >= 4.5);
  assert.match(INDEX, /<script src="\.\/js\/i18n\.js\?v=20261217strecke" defer><\/script>/);
});

test('Befund 10: das Heldenbild kommt als WebP mit Vorladen, das JPG bleibt als Rueckfall', () => {
  const bild = 'assets/images/exterior/Interlaken_Dengler_Matthias_893';
  assert.match(INDEX, new RegExp(`<link rel="preload" href="\\./${bild}\\.webp" as="image" type="image/webp" fetchpriority="high">`));
  assert.match(INDEX, new RegExp(`<picture>\\s*<source type="image/webp" srcset="\\./${bild}\\.webp">\\s*<img src="\\./${bild}\\.jpg"[^>]*fetchpriority="high"`));
  const groesse = (endung) => statSync(join(WURZEL, bild + endung)).size;
  assert.ok(groesse('.webp') < groesse('.jpg') * 0.6, 'WebP hoechstens 60 % des JPG');
  assert.match(INDEX, /\.hero-bg picture \{ display: block; width: 100%; height: 100%; \}/);
});

test('Befund 10: i18n.js fordert Rueckfall- und aktive Sprache gleichzeitig an', () => {
  const s = webseite({ suche: '?lang=en', sprache: 'en' });
  const anfragen = [];
  s.fenster.XMLHttpRequest = class {
    open(methode, url) { this.url = url; }
    send() { anfragen.push(this); }
  };
  const gemeldet = [];
  s.fenster.CustomEvent = class { constructor(typ, init) { this.type = typ; this.detail = init.detail; } };
  s.doc.dispatchEvent = (ev) => gemeldet.push(ev.detail.lang);
  s.laden('js/i18n.js');
  assert.deepEqual(anfragen.map((a) => a.url.replace(/^.*locales\//, '')), ['de.json', 'en.json'], 'beide, bevor eine antwortet');
  const antworten = (a, text) => { a.readyState = 4; a.status = 200; a.responseText = text; a.onreadystatechange(); };
  antworten(anfragen[1], quelle('locales/en.json'));
  assert.deepEqual(gemeldet, [], 'erst wenn beide da sind');
  antworten(anfragen[0], quelle('locales/de.json'));
  assert.deepEqual(gemeldet, ['en']);
  assert.equal(s.fenster.t('booking.citytax_note'), 'incl. city tax, charged with your payment');
});

async function buchungMitAntwort(status, daten) {
  const s = await strecke({
    rate: 'NONREFBB_IBE',
    antwort: (pfad) => (pfad === '/api/offers' ? { status: 200, daten: ANGEBOTE } : pfad === '/api/bookings' ? { status, daten } : { status: 200, daten: {} }),
  });
  for (const [id, wert] of [['guest-first', 'Test'], ['guest-last', 'Gast'], ['guest-email', 'gast@example.com'], ['guest-phone', '']]) s.doc.getElementById(id).value = wert;
  s.doc.getElementById('confirmBookingBtn').click();
  await ruhe();
  return s.doc.getElementById('bookingStatus').textContent;
}

test('Befund 12: Fehler des Servers erscheinen uebersetzt, nicht im englischen Wortlaut', async () => {
  const englisch = /rate is not available|Too many requests|Booking could not be created|Missing booker/;
  const f409 = await buchungMitAntwort(409, { error: 'This rate is not available for online booking. Please search again or contact x.' });
  assert.match(f409, /^Dieses Angebot ist online nicht mehr buchbar\./);
  const f429 = await buchungMitAntwort(429, { error: 'Too many requests. Please try again later.' });
  assert.match(f429, /^Online-Buchung ist gerade nicht möglich\./);
  for (const [status, text] of [[502, 'Booking could not be created. Please try again or contact x.'], [400, 'Missing booker field: email']]) {
    const f = await buchungMitAntwort(status, { error: text });
    assert.match(f, /^Buchung fehlgeschlagen\./, String(status));
  }
  for (const f of [f409, f429]) assert.ok(!englisch.test(f));
  for (const lang of ['de', 'en']) for (const k of ['error_rate_gone', 'error_busy']) assert.ok(LOCALES[lang].booking[k].includes('chaletswiss@amanthos.com'), lang + ' ' + k);
});

test('Befund 12: die CSP erlaubt Sentry-Abrufe (Sourcemaps), nichts sonst neu', () => {
  const connect = /connect-src ([^;]+);/.exec(INDEX)[1].split(' ');
  assert.ok(connect.includes('https://browser.sentry-cdn.com'));
  // Seither dazu: die drei Adressen des Bezahlfelds in der Seite (zahlung-drin-einbau.test.mjs).
  const uebrige = connect.filter((q) => !/^https:\/\/checkout(shopper|analytics)-live\./.test(q));
  assert.equal(uebrige.length, 22, 'vorher 21 Eintraege (main 2daeb78), genau einer mehr');
});
