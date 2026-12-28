// js/zahlung-drin.js mit den Werten einer Website: Haeuser, Verweise, Kontakt und Texte aus
// einrichten(). Ohne Angaben gilt die Vorgabe, das belegen die uebrigen Tests des Moduls. Vor dem
// Umbau geschrieben und rot gefahren. Hauscodes und Seiten hier sind erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ruhe, lagerMit, speicher, ok, gebucht, BODY, KONTAKT, SITZUNG, VORGANG, SPEICHER, NUMMER, API, START_GUT } from './zahlung-drin-stub.mjs';

const EIGENE = ['AAAA', 'BBBB'];
const klaerung = ok({ ergebnis: 'klaerung' });
const pruefung = ok({ ergebnis: 'pruefung' });
const aus = { status: 409, daten: { grund: 'aus' } };

function website(angaben = {}, opts = {}) {
  const s = drin({ ...opts, einrichten: false });
  s.einrichten = (mehr) => s.drin.einrichten({ api: API, kontakt: KONTAKT, ...mehr });
  s.einrichten({ haeuser: EIGENE, ...angaben });
  return s;
}
const roh = (inhalt) => { const l = speicher(); l.m.set(SPEICHER, inhalt); return l; };
const links = (s) => s.dialogDrin.alle((k) => k.tagName === 'A').map((k) => [k.href, k.textContent, k.target]);
const absatz = (s) => s.dialogDrin.children[1].children[1].textContent;

test('gespeicherter Vorgang eines eigenen Hauses: sein Ausgang wird erfragt', async () => {
  for (const haus of EIGENE) {
    const s = website({}, { lager: lagerMit({ haus }) });
    await ruhe();
    assert.deepEqual([s.sicht, s.wege('stand').map((p) => p.body)], ['gebucht', [{ vorgang: VORGANG }]], haus);
  }
});

// MUBRIG ist die Vorgabe des Moduls: auf einer anderen Website ist auch das ein fremdes Haus.
for (const [name, lager] of [
  ['das Haus der Vorgabe', () => lagerMit({ haus: 'MUBRIG' })],
  ['ein anderes Haus', () => lagerMit({ haus: 'FREM' })],
  ['Feld fehlt', () => lagerMit({ haus: undefined })],
  ['Feld null', () => lagerMit({ haus: null })],
  ['Feld leer', () => lagerMit({ haus: '' })],
  ['Feld ist eine Liste', () => lagerMit({ haus: ['AAAA'] })],
  ['Feld ist eine Zahl', () => lagerMit({ haus: 0 })],
  ['Teil eines Codes', () => lagerMit({ haus: 'AAA' })],
  ['Kleinbuchstaben', () => lagerMit({ haus: 'aaaa' })],
  ['fremdes Haus mit weiterem Feld', () => lagerMit({ haus: 'FREM', mehr: 1 })],
  ['abgeschnitten', () => roh(lagerMit({ haus: 'MUBRIG' }).m.get(SPEICHER).slice(0, -9))],
  ['kein Objekt', () => roh('"AAAA"')],
  ['Liste statt Objekt', () => roh('["AAAA"]')],
]) {
  test(`gespeicherter Vorgang eines fremden Hauses wird verworfen: ${name}`, async () => {
    const s = website({}, { lager: lager() });
    await ruhe();
    assert.deepEqual([s.dialogDrin, s.spur.posts.length, s.lager.m.size], [null, 0, 0]);
    // Nichts davon wirkt nach: neue Sitzung, und der Zahlungslink ist nicht gesperrt.
    await s.starten({ body: { ...BODY(), propertyId: 'AAAA' } });
    assert.notEqual(s.wege('start')[0].body.sitzung, SITZUNG);
    assert.ok(s.knopfDrin('andere'));
  });
}

test('eine einzelne Angabe als Text gilt als ein Haus, ein Teil ihres Codes nicht', async () => {
  for (const [haus, erfragt] of [['AAAA', 1], ['AA', 0], ['A', 0], ['', 0]]) {
    const s = website({ haeuser: 'AAAA' }, { lager: lagerMit({ haus }) });
    await ruhe();
    assert.equal(s.wege('stand').length, erfragt, haus);
  }
  const s = website({ haeuser: 'AAAA' });
  await s.starten();
  assert.equal(s.stand.haus, 'AAAA');
});

test('gespeichert wird das Haus der Buchung, der naechste Besuch findet den Vorgang wieder', async () => {
  for (const [propertyId, haus] of [['AAAA', 'AAAA'], ['BBBB', 'BBBB'], ['FREM', 'AAAA'], [undefined, 'AAAA']]) {
    const s = website({}, { routen: { zahlen: 'offen' } });
    await s.starten({ body: { ...BODY(), propertyId } });
    assert.equal(s.stand.haus, haus);
    await s.zahlen();
    assert.deepEqual([s.stand.haus, s.stand.vorgang], [haus, VORGANG]);
    // Auch bei einem unbekannten Haus bleibt der Schutz vor einer zweiten Zahlung bestehen.
    const t = website({}, { lager: s.lager, routen: { stand: pruefung, start: aus } });
    await ruhe();
    t.knopfDrin('zu').click();
    await t.starten({ body: { ...BODY(), propertyId } });
    assert.deepEqual([t.sicht, t.wege('start').length, t.rueckfaelle.length], ['pruefung', 0, 0], String(propertyId));
  }
});

test('Verweise je Sprache, sonst Englisch, sonst die Vorgabe; Datenschutz nur, wo angegeben', async () => {
  const nurEn = { en: { agb: './a.html', datenschutz: './d.html' } };
  const beide = { de: { agb: './a-de.html', datenschutz: './d-de.html', impressum: './i-de.html' }, en: { agb: './a-en.html' }, fr: { agb: './a-fr.html' } };
  const texte = { fr: { agb: 'Conditions', locale: 'fr-FR' } };
  const AGB = 'Es gelten unsere Allgemeinen Geschäftsbedingungen (AGB).', TERMS = 'Our terms and conditions apply.';
  for (const [verweise, sprache, zahlen, kontakt] of [
    [undefined, 'de', [['./agb.html', AGB]], './impressum.html'],
    [undefined, 'en', [['./agb.html', TERMS]], './impressum.html'],
    [nurEn, 'de', [['./a.html', AGB], ['./d.html', 'Datenschutzerklärung']], './impressum.html'],
    [nurEn, 'en', [['./a.html', TERMS], ['./d.html', 'Privacy policy']], './impressum.html'],
    [beide, 'de', [['./a-de.html', AGB], ['./d-de.html', 'Datenschutzerklärung']], './i-de.html'],
    [beide, 'en', [['./a-en.html', TERMS]], './impressum.html'],
    [beide, 'fr', [['./a-fr.html', 'Conditions']], './impressum.html'],
    [beide, 'it', [['./a-en.html', TERMS]], './impressum.html'],
  ]) {
    const s = website({ verweise, texte, kontakt: null }, { routen: { zahlen: klaerung } });
    await s.starten({ sprache });
    assert.deepEqual(links(s), zahlen.map((z) => [...z, '_blank']), sprache);
    await s.zahlen();
    assert.deepEqual(links(s).map((l) => [l[0], l[2]]), [[kontakt, '_blank']], sprache);
  }
});

test('Texte: einzelne Stellen ersetzen, der Rest und die Vorgabe bleiben; eine neue Sprache beginnt mit Englisch', async () => {
  const vorher = JSON.stringify(drin().drin.TEXTE);
  const texte = { de: { gebucht: { 1: 'Eigener Text.' }, knopf: { zu: 'Fertig' } }, fr: { gebucht: ['Titre', 'Texte.'], knopf: { zu: 'Fermer' }, nummer: 'Numéro' } };
  for (const [sprache, titel, text, zu, nummer] of [
    ['de', 'Zahlung erfolgreich, Ihr Zimmer ist gebucht', 'Eigener Text.', 'Fertig', 'Buchungsnummer'],
    ['fr', 'Titre', 'Texte.', 'Fermer', 'Numéro'],
    ['en', 'Payment successful, your room is booked', 'Thank you. You will receive the confirmation by email.', 'Close', 'Booking number'],
  ]) {
    const s = website({ texte });
    await s.starten({ sprache });
    if (sprache === 'fr') assert.equal(absatz(s), s.drin.TEXTE.en.zahlen[1].replace('{betrag}', 'CHF 472.80'));
    await s.zahlen();
    const [h, p, n] = s.dialogDrin.children[1].children;
    assert.deepEqual([h.textContent, p.textContent, n.textContent, s.knopfDrin('zu').textContent], [titel, text, `${nummer} ${NUMMER}`, zu]);
    assert.equal(JSON.stringify(s.drin.TEXTE), vorher);
  }
});

test('ein zweites einrichten ersetzt die Werte ganz und nimmt keinen Vorgang nochmals auf', async () => {
  const s = website({ texte: { de: { zahlen: { 1: 'Zuerst {betrag}.' } } }, verweise: { en: { agb: './a.html' } } });
  s.einrichten({ haeuser: EIGENE, texte: { de: { nummer: 'Nummer' } } });
  assert.equal(s.spur.posts.length, 0);
  await s.starten();
  assert.equal(absatz(s), s.drin.TEXTE.de.zahlen[1].replace('{betrag}', 'CHF 472.80'));
  assert.deepEqual(links(s).map((l) => l[0]), ['./agb.html']);
});

test('Werte der Website stehen als Text da, nie als HTML', async () => {
  const s = website({ texte: { de: { zahlen: { 1: '<b>{betrag}</b>' } } }, kontakt: { postfach: '<i>x</i>', telefon: '<i>1</i>' } }, { routen: { start: ok({ ...START_GUT }), zahlen: klaerung } });
  await s.starten();
  assert.equal(absatz(s), '<b>CHF 472.80</b>');
  await s.zahlen();
  assert.deepEqual(links(s).map((l) => l[1]), ['<i>x</i>', '<i>1</i>']);
  assert.ok(s.dialogDrin.alle((k) => k.html).length === 0);
});

test('ohne Angaben: Haus der Vorgabe, auch nach gebuchter Zahlung', async () => {
  const s = drin({ routen: { zahlen: gebucht } });
  await s.starten({ body: { ...BODY(), propertyId: undefined } });
  await s.zahlen();
  assert.deepEqual([s.sicht, s.stand.haus, links(s).length], ['gebucht', 'MUBRIG', 0]);
});
