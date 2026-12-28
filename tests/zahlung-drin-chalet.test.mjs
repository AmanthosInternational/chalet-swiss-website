// js/zahlung-drin-chalet.js mit js/zahlung-drin.js, echter Code auf echten Code: jede Ansicht in de und
// en, Verweise und Kontakt gegen die Seiten dieses Repos, und die Schutzregeln der Zahlung mit den
// Werten dieses Hauses. fetch, Drop-in und Bank sind gestellt, alle Angaben zum Gast erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ruhe, quelle, lagerMit, speicher, ok, gebucht, aktion, BODY, API, SITZUNG, VORGANG, NUMMER, MINUTE } from './zahlung-drin-stub.mjs';

const DATEI = 'js/zahlung-drin-chalet.js';
const HAUS = /var PROPERTY_ID = '([A-Z]+)';/.exec(quelle('js/booking.js'))[1];
const ergebnis = (e, mehr = {}) => ok({ ergebnis: e, ...mehr });
const beiDerBank = ergebnis('pruefung', { bank: true });
const aus = { status: 409, daten: { grund: 'aus' } };
const LAGEN = {
  zahlen: {}, pruefung: { zahlen: ergebnis('pruefung'), stand: ergebnis('pruefung') }, gebucht: {},
  abgelehnt: { zahlen: ergebnis('abgelehnt') }, nicht_verfuegbar: { zahlen: ergebnis('nicht_verfuegbar') },
  klaerung: { zahlen: ergebnis('klaerung') }, geaendert: { start: { status: 409, daten: { grund: 'betrag' } } },
  fehler: { zahlen: { status: 400, daten: {} } }, bank: { zahlen: 'bricht', stand: beiDerBank },
  abgebrochen: { zahlen: 'bricht', stand: (b) => (b.abbrechen ? ergebnis('abgelehnt') : beiDerBank) },
};

function chalet(opts = {}) {
  const s = drin({ ...opts, einrichten: false }).laden(DATEI);
  s.haus = s.fenster.amZahlungDrinHaus;
  s.drin.einrichten({ api: API, ...s.haus });
  s.buchen = (mehr) => s.starten({ body: { ...BODY(), propertyId: HAUS }, ...mehr });
  return s;
}
async function inAnsicht(name, sprache) {
  const s = chalet({ routen: LAGEN[name] });
  await s.buchen({ sprache });
  if (!['zahlen', 'geaendert'].includes(name)) await s.zahlen();
  if (['bank', 'abgebrochen'].includes(name)) await s.vor(2500);
  if (name === 'abgebrochen') { s.knopfDrin('abbrechen').click(); await ruhe(); }
  assert.equal(s.sicht, name);
  return s;
}
const links = (s) => s.dialogDrin.alle((k) => k.tagName === 'A').map((k) => k.href);
const absatz = (s) => s.dialogDrin.children[1].children[1].textContent;

const RECHT = { de: ['./agb.html', './datenschutz.html'], en: ['./terms.html', './privacy.html'] };
const POST = 'chaletswiss@amanthos.com', TELEFON = '+41 41 562 76 60';

for (const name of Object.keys(LAGEN)) {
  test(`Ansicht ${name}: vollstaendig in de und en, ohne Twint, mit den Verweisen dieses Hauses`, async () => {
    const gesehen = [];
    for (const sprache of ['de', 'en']) {
      const s = await inAnsicht(name, sprache);
      const alles = s.dialogDrin.children[1].textContent;
      assert.doesNotMatch(alles, /twint|undefined|null|\{|mulin|\u00df|\u2014/i, sprache);
      assert.ok(s.dialogDrin.children[1].children.slice(0, 2).every((k) => k.textContent.length > 5));
      assert.ok(s.dialogDrin.alle((k) => k.tagName === 'BUTTON' && k.getAttribute('data-knopf')).every((k) => k.textContent));
      const kontakt = ['abgelehnt', 'nicht_verfuegbar', 'klaerung', 'fehler'].includes(name);
      assert.deepEqual(links(s), name === 'zahlen' ? RECHT[sprache] : kontakt ? [`mailto:${POST}`, `tel:${TELEFON.replace(/ /g, '')}`] : []);
      gesehen.push(alles);
    }
    assert.notEqual(gesehen[0], gesehen[1]);
  });
}

test('gebucht und die lange Pruefung sagen, dass die Bestaetigung bis rund eine Stunde braucht', async () => {
  for (const [sprache, buchung, warten] of [
    ['de', 'Vielen Dank. Die Bestätigung erhalten Sie innerhalb rund einer Stunde per E-Mail.', /innerhalb rund einer Stunde per E-Mail\. Bitte buchen Sie nicht erneut\.$/],
    ['en', 'Thank you. You will receive the confirmation by email within about an hour.', /by email within about an hour\. Please do not book again\.$/],
  ]) {
    const s = await inAnsicht('gebucht', sprache);
    assert.equal(absatz(s), buchung);
    assert.ok(s.dialogDrin.textContent.includes(NUMMER));
    const p = await inAnsicht('pruefung', sprache);
    await p.vor(10 * MINUTE);
    assert.match(absatz(p), warten);
  }
});

test('der Knopf zum Zahlungslink nennt keine Zahlart', async () => {
  for (const [sprache, text] of [['de', 'Andere Zahlart'], ['en', 'Another way to pay']]) {
    assert.equal((await inAnsicht('zahlen', sprache)).knopfDrin('andere').textContent, text);
  }
});

test('kein Text beider Sprachen nennt Twint, auch keiner, den keine Ansicht oben zeigt', () => {
  const s = chalet();
  const flach = (vorgabe, eigen = {}) => Object.keys(vorgabe).map((k) => (typeof vorgabe[k] === 'object' ? flach(vorgabe[k], eigen[k]) : eigen[k] || vorgabe[k])).join('\n');
  for (const sprache of ['de', 'en']) assert.doesNotMatch(flach(s.drin.TEXTE[sprache], s.haus.texte[sprache]), /twint/i);
});

test('jede eigene Angabe trifft eine Stelle der Vorgabe, de und en ersetzen dieselben', () => {
  const s = chalet();
  const stellen = (eigen, vorgabe) => Object.keys(eigen).flatMap((k) => {
    assert.equal(typeof eigen[k], typeof vorgabe[k], k);
    return typeof eigen[k] === 'object' ? stellen(eigen[k], vorgabe[k]).map((x) => `${k}.${x}`) : [k];
  });
  const [de, en] = ['de', 'en'].map((sprache) => stellen(s.haus.texte[sprache], s.drin.TEXTE[sprache]));
  assert.deepEqual(de, ['pruefung.2', 'gebucht.1', 'knopf.andere']);
  assert.deepEqual(en, de);
  assert.deepEqual(Object.keys(s.haus.texte), ['de', 'en']);
});

test('Verweise: die Seiten gibt es, je in der richtigen Sprache; Kontakt wie auf der Website', () => {
  const { haus } = chalet();
  for (const sprache of ['de', 'en']) {
    assert.deepEqual(Object.keys(haus.verweise[sprache]), ['agb', 'datenschutz', 'impressum']);
    for (const seite of Object.values(haus.verweise[sprache])) assert.match(quelle(seite), new RegExp(`<html lang="${sprache}`), seite);
  }
  assert.deepEqual({ ...haus.kontakt }, { postfach: POST, telefon: TELEFON });
  for (const seite of ['index.html', 'impressum.html', 'imprint.html']) {
    assert.ok(quelle(seite).includes(`<a href="mailto:${POST}">${POST}</a>`), seite);
    assert.ok(quelle(seite).includes(`<a href="tel:${TELEFON.replace(/ /g, '')}">${TELEFON}</a>`), seite);
  }
});

test('nur Vorgaenge dieses Hauses: der eigene wird erfragt, ein fremder oder beschaedigter verworfen', async () => {
  const eigen = chalet({ lager: lagerMit({ haus: HAUS }) });
  await ruhe();
  assert.deepEqual([[...eigen.haus.haeuser], eigen.sicht, eigen.wege('stand').length], [[HAUS], 'gebucht', 1]);
  for (const haus of ['MUBRIG', undefined, null, '', HAUS.slice(0, 3), HAUS.toLowerCase(), [HAUS]]) {
    const s = chalet({ lager: lagerMit({ haus }) });
    await ruhe();
    assert.deepEqual([s.dialogDrin, s.spur.posts.length, s.lager.m.size], [null, 0, 0], String(haus));
    await s.buchen();
    assert.notEqual(s.wege('start')[0].body.sitzung, SITZUNG, String(haus));
    assert.equal(s.stand.haus, HAUS);
  }
});

test('Zahlungslink als Rueckfall: vor dem ersten Zahlversuch, und dann genau einmal', async () => {
  for (const [name, opts] of [
    ['aus', { routen: { start: aus } }], ['Netzfehler', { routen: { start: 'bricht' } }], ['stumm', { routen: { start: 'offen' } }],
    ['Drop-in laedt nicht', { sdk: 'bricht' }], ['Kartenfelder bleiben aus', { sdk: 'felder' }], ['Speicher gesperrt', { lager: speicher(true) }], ['Wunsch des Gasts', {}],
  ]) {
    const s = chalet(opts);
    await s.buchen();
    if (name === 'Wunsch des Gasts') { s.knopfDrin('andere').click(); assert.equal(s.dialogDrin, null); }
    await s.vor(30 * MINUTE);
    assert.deepEqual([s.rueckfaelle.length, s.dialogDrin, s.wege('zahlen').length], [1, null, 0], name);
  }
});

test('nach einem Zahlversuch fuehrt nichts mehr auf den Zahlungslink, auch nicht nach dem Neuladen', async () => {
  const ungewiss = { stand: ergebnis('pruefung') };
  for (const [name, routen] of [['Netzfehler', { zahlen: 'bricht' }], ['stumm', { zahlen: 'offen' }], ['Serverfehler', { zahlen: { status: 500, daten: null } }], ['bei der Bank', { zahlen: aktion }], ['Pruefung', { zahlen: ergebnis('pruefung') }]]) {
    const s = chalet({ routen: { ...ungewiss, ...routen } });
    await s.buchen();
    await s.zahlen();
    await s.vor(30 * MINUTE);
    assert.equal(s.knopfDrin('andere'), undefined, name);
    // Derselbe Browser, die Seite neu geladen, der neue Weg ist inzwischen aus: es bleibt beim offenen Vorgang.
    const t = chalet({ lager: s.lager, uhr: s.uhr, routen: { ...ungewiss, start: aus } });
    await ruhe();
    assert.equal(t.sicht, 'pruefung', name);
    t.knopfDrin('zu').click();
    await t.buchen();
    await t.vor(30 * MINUTE);
    assert.deepEqual([s.rueckfaelle.length, t.rueckfaelle.length, t.wege('start').length, t.stand.vorgang], [0, 0, 0, VORGANG], name);
  }
});

test('nach drei Ablehnungen kein Rueckfall aus dem laufenden Vorgang', async () => {
  const s = chalet({ routen: { zahlen: ergebnis('abgelehnt') } });
  await s.buchen();
  for (let i = 0; i < 3; i += 1) {
    await s.zahlen();
    assert.deepEqual([s.sicht, s.knopfDrin('andere')], ['abgelehnt', undefined]);
    if (s.knopfDrin('nochmals')) { s.knopfDrin('nochmals').click(); await ruhe(); await ruhe(); assert.equal(s.knopfDrin('andere'), undefined); }
  }
  assert.deepEqual([s.rueckfaelle.length, s.wege('zahlen').length], [0, 3]);
});

test('faellt nach einem Versuch etwas aus, kommt der Fehlertext und nie der Zahlungslink', async () => {
  // Zweite Karte nach einer Ablehnung, die Kartenfelder bleiben diesmal aus.
  const s = chalet({ routen: { zahlen: ergebnis('abgelehnt') } });
  await s.buchen();
  await s.zahlen();
  s.fenster.__adyenDoubleStumm = true;
  s.knopfDrin('nochmals').click();
  await ruhe();
  await s.vor(MINUTE);
  assert.deepEqual([s.sicht, s.rueckfaelle.length, s.wege('zahlen').length], ['fehler', 0, 1]);
  // Bei der Bank abgebrochen, dann neu geladen und gebucht: der neue Weg faellt aus, der alte Versuch koennte noch gelten.
  for (const start of [aus, 'bricht', 'offen']) {
    const t = await inAnsicht('abgebrochen', 'de');
    const spaeter = chalet({ lager: t.lager, uhr: t.uhr, routen: { start } });
    await spaeter.buchen();
    await spaeter.vor(MINUTE);
    assert.deepEqual([spaeter.sicht, spaeter.rueckfaelle.length], ['fehler', 0], JSON.stringify(start));
  }
});

test('eine ganze Zahlung: gebucht, gemeldet genau einmal, im Speicher nichts zur Person', async () => {
  const s = chalet({ routen: { zahlen: gebucht } });
  await s.buchen({ sprache: 'en' });
  await s.zahlen();
  assert.deepEqual(s.namen().filter((n) => n === 'payment_completed').length, 1);
  assert.deepEqual([s.stand.haus, s.stand.gemeldet, s.rueckfaelle.length], [HAUS, true, 0]);
  assert.doesNotMatch(JSON.stringify([...s.lager.m]), /Testvorname|Testnachname|gast@example/);
});

test('Datei: nur Werte, ES5, kein Zugriff auf Seite, Speicher oder Netz', () => {
  const code = quelle(DATEI);
  assert.equal(/innerHTML|console\.|=>|\b(let|const|function|document|fetch|localStorage|sessionStorage)\b|\u2014|\u00df/.exec(code.replace(/^\/\*[\s\S]*?\*\//, '')), null);
  assert.deepEqual(Object.keys(chalet().haus), ['haeuser', 'kontakt', 'verweise', 'texte']);
});
