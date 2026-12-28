// js/zahlung-angaben.js allein und mit js/zahlung-drin.js: nach Ablehnung durch die Bank, Zurueck und
// Neuladen gibt es die Angaben wieder, nach "Bezahlen" steht sofort ein Text. Echter Code auf echten
// Code; fetch, Drop-in und Bank sind gestellt, alle Angaben erfunden. Was die Buchungsseite damit
// macht (Formular fuellen, vor dem Bezahlen merken), prueft der Test des Einbaus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, lagerMit, quelle, ruhe, ok, gebucht, aktion, speicher, API, START, VORGANG, MINUTE } from './zahlung-drin-stub.mjs';

const DATEI = 'js/zahlung-angaben.js';
const SCHLUESSEL = 'amZahlungAngaben.v1';
const AUSWAHL = { suche: '?arrival=2027-02-14&departure=2027-02-17&adults=2', zimmer: 'TEST-DZ', extras: ['a', 'b'] };
const GAST = { 'guest-first': 'Testvorname', 'guest-email': 'gast@example.com' };
const PERSON = /Testvorname|gast@example/;
const abgelehnt = ok({ ergebnis: 'abgelehnt' });
const beiDerBank = ok({ ergebnis: 'pruefung', bank: true });
const klar = (x) => JSON.parse(JSON.stringify(x));

// tab: sessionStorage, lager: localStorage; beide gehen von Seitenaufruf zu Seitenaufruf mit.
function seite({ art = 'navigate', tab = speicher(), ...opts } = {}) {
  const s = drin({ einrichten: false, ...opts });
  s.tab = tab;
  Object.assign(s.fenster, { sessionStorage: tab, performance: { getEntriesByType: () => [{ type: art }] } });
  s.laden(DATEI);
  s.angaben = s.fenster.amZahlungAngaben;
  s.drin.einrichten({ api: API });
  return s;
}
const weiter = (s, mehr) => seite({ tab: s.tab, lager: s.lager, uhr: s.uhr, ...mehr });
function gemerkt(mehr) {
  const s = seite(mehr);
  s.angaben.merken('start', AUSWAHL, GAST);
  return s;
}

test('nach Neuladen und Zurueck kommt alles unveraendert wieder, bei einem neuen Aufruf ist es weg', () => {
  for (const art of ['reload', 'back_forward']) {
    const s = weiter(gemerkt(), { art });
    assert.deepEqual([s.angaben.da(), klar(s.angaben.holen('start'))], [true, { auswahl: AUSWAHL, gast: GAST }], art);
    assert.equal(s.angaben.holen('sofort'), null, 'die andere Seite hat eine andere Form');
  }
  const neu = weiter(gemerkt());
  assert.deepEqual([neu.angaben.holen('start'), neu.angaben.da(), neu.tab.m.size], [null, false, 0]);
  const ohne = weiter(gemerkt());
  delete ohne.fenster.performance;
  assert.equal(ohne.angaben.holen('start'), null);
});

test('solange ein Zahlversuch offen oder gebucht ist, kommt kein ausgefuelltes Formular', async () => {
  for (const gemeldet of [false, true]) {
    const s = weiter(gemerkt(), { art: 'reload', lager: lagerMit({ gemeldet }), routen: { stand: 'offen' } });
    assert.deepEqual([s.angaben.holen('start'), s.angaben.da()], [null, true], String(gemeldet));
  }
  const leer = weiter(gemerkt(), { art: 'reload', lager: lagerMit({ vorgang: '' }) });
  assert.ok(leer.angaben.holen('start'));
});

test('nach einer Stunde gibt es nichts mehr heraus, der offene Tab loescht von selbst', async () => {
  const s = gemerkt();
  await s.vor(59 * MINUTE);
  assert.equal(s.tab.m.has(SCHLUESSEL), true);
  await s.vor(2 * MINUTE);
  assert.equal(s.tab.m.has(SCHLUESSEL), false);
  // Nach dem Neuladen zaehlt weiter die Zeit des Merkens. Die Loeschung von selbst beginnt dagegen neu:
  // bis dahin liegt der Eintrag noch im Tab, und der erste Zugriff raeumt ihn weg.
  const erste = gemerkt();
  await erste.vor(59 * MINUTE);
  const t = weiter(erste, { art: 'reload' });
  assert.ok(t.angaben.holen('start'));
  await t.vor(2 * MINUTE);
  assert.deepEqual([t.angaben.holen('start'), t.tab.m.size], [null, 0]);
});

test('gesperrter oder verfaelschter Speicher: nichts gemerkt, kein Fehler', async () => {
  const zu = gemerkt({ tab: speicher(true), art: 'reload' });
  assert.deepEqual([zu.angaben.da(), zu.angaben.holen('start')], [false, null]);
  zu.angaben.vergessen();
  await zu.starten();
  assert.equal(zu.sicht, 'zahlen');
  const gut = { v: 1, zeit: START, seite: 'start', auswahl: {}, gast: {} };
  for (const inhalt of ['', '{', 'null', '[]', '{"v":1}', ...[{ v: 2 }, { zeit: START + 9e9 }, { zeit: 'x' }, { gast: null }, { auswahl: 'x' }].map((m) => JSON.stringify({ ...gut, ...m }))]) {
    const tab = speicher();
    tab.m.set(SCHLUESSEL, inhalt);
    const s = seite({ tab, art: 'reload' });
    assert.deepEqual([s.angaben.holen('start'), tab.m.size], [null, 0], inhalt);
  }
});

test('Kampagne: nur die Werte der Kampagne aus der Adresse, in ihrer Reihenfolge', () => {
  const { kampagne } = seite().angaben;
  assert.equal(kampagne('?utm_source=meta&arrival=2027-02-14&utm_campaign=test&kampagne=x&zahlung=1'), 'utm_source=meta&utm_campaign=test&kampagne=x');
  assert.deepEqual(['', '?', undefined, null, '?xutm_source=a&utm_=b'].map((x) => kampagne(x)), ['', '', '', '', '']);
});

test('Ablehnung der Bank: der Dialog sagt, dass die Angaben noch da sind, der Knopf laedt die Seite, dann gibt es sie', async () => {
  const erste = gemerkt({ routen: { zahlen: aktion } });
  await erste.starten();
  await erste.zahlen();
  assert.deepEqual(erste.spur.ziele, ['https://bank.example.test/3ds']);
  for (const weg of ['wieder', 'zu']) {
    const s = weiter(erste, { suche: `?zahlung=${VORGANG}&redirectResult=abc`, lager: lagerMit({ zeit: erste.stand.zeit }), routen: { details: abgelehnt } });
    assert.equal(s.angaben.holen('start'), null, 'auf der Rueckkehr von der Bank nie');
    await ruhe();
    assert.deepEqual([s.sicht, !!s.knopfDrin('neu')], ['abgelehnt', false]);
    assert.match(s.dialogDrin.textContent, /Ihre Angaben sind noch da/);
    s.knopfDrin(weg).click();
    assert.equal(s.neuGeladen, 1, weg);
    assert.deepEqual(klar(weiter(s, { art: 'reload' }).angaben.holen('start')), { auswahl: AUSWAHL, gast: GAST }, weg);
  }
});

test('nach Buchung, Klaerung und auf dem Weg zum Zahlungslink ist alles vergessen, nach einer Ablehnung nicht', async () => {
  for (const [name, zahlen, bleibt] of [['gebucht', gebucht, false], ['klaerung', ok({ ergebnis: 'klaerung' }), false], ['abgelehnt', abgelehnt, true]]) {
    const s = gemerkt({ routen: { zahlen } });
    await s.starten();
    await s.zahlen();
    assert.deepEqual([s.sicht, s.angaben.da()], [name, bleibt]);
  }
  const s = gemerkt({ routen: { start: { status: 409, daten: { grund: 'aus' } } } });
  await s.starten();
  assert.deepEqual([s.rueckfaelle.length, s.angaben.da()], [1, false]);
});

test('Angaben zur Person liegen nur im Tab, nie im dauerhaften Speicher und in keinem Ereignis', async () => {
  const s = gemerkt({ routen: { zahlen: aktion } });
  await s.starten();
  await s.zahlen();
  assert.match(s.tab.m.get(SCHLUESSEL), PERSON);
  assert.doesNotMatch(JSON.stringify([[...s.lager.m], s.ereignisse]), PERSON);
});

test('nach "Bezahlen" steht sofort "Wir pruefen Ihre Zahlung", in beiden Sprachen; eine Ablehnung zeichnet neu', async () => {
  for (const sprache of ['de', 'en']) {
    const s = drin({ routen: { zahlen: 'offen' } });
    await s.starten({ sprache });
    s.dialogDrin.scrollTop = 300;
    s.zahlknopf().click();
    const [h, p] = s.dialogDrin.children[1].children;
    assert.deepEqual([h.textContent, p.textContent], [...s.drin.TEXTE[sprache].pruefung.slice(0, 2)]);
    assert.deepEqual([s.dialogDrin.scrollTop, s.sicht, !!s.zahlknopf()], [0, 'zahlen', true], 'das Drop-in bleibt fuer die Weiterleitung stehen');
  }
  const s = drin({ routen: { zahlen: abgelehnt } });
  await s.starten();
  await s.zahlen();
  assert.equal(s.sicht, 'abgelehnt');
  s.knopfDrin('nochmals').click();
  await s.vor(1);
  assert.equal(s.dialogDrin.children[1].children[0].textContent, s.drin.TEXTE.de.zahlen[0]);
});

test('beim Abbrechen steht sofort derselbe Text; bleibt es ungewiss, kommt der alte zurueck', async () => {
  let los;
  const s = drin({ routen: { zahlen: 'bricht', stand: beiDerBank } });
  await s.starten();
  await s.zahlen();
  await s.vor(2500);
  assert.equal(s.sicht, 'bank');
  const echt = s.fenster.fetch;
  s.fenster.fetch = (u, i) => echt(u, i).then((r) => new Promise((gut) => { los = () => gut(r); }));
  const titel = () => s.dialogDrin.children[1].children[0].textContent;
  s.knopfDrin('abbrechen').click();
  assert.equal(titel(), s.drin.TEXTE.de.pruefung[0]);
  await ruhe();
  los();
  await ruhe();
  assert.deepEqual([s.sicht, titel()], ['bank', s.drin.TEXTE.de.bank[0]]);
});

test('Datei: ES5, nur ihr Speicherschluessel und der des Vorgangs', () => {
  const code = quelle(DATEI);
  assert.equal(/innerHTML|console\.|=>|\b(let|const) |fetch|\u2014|\u00df/.exec(code), null);
  assert.deepEqual([...new Set(code.match(/am[A-Z]\w+\.v\d/g))], [SCHLUESSEL, 'amZahlungDrin.v1']);
  assert.ok(!/localStorage\.(set|remove)Item/.test(code));
});
