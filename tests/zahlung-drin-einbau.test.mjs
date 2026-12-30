// Einbau der Zahlung in der Seite, echter Code auf echten Code: booking.js mit js/zahlung-drin.js, den
// Werten des Hauses und js/zahlung.js. fetch, Drop-in und Bank sind gestellt, alle Angaben erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, lagerMit as lagerVon, quelle, ruhe, ok, gebucht, speicher, API, START, VORGANG, NUMMER, START_GUT } from './zahlung-drin-stub.mjs';
import { LINK } from './zahlung-stub.mjs';

const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-hcsi.json'));
const ERSTES = ANGEBOTE.offers.find((o) => o.ratePlanCode === 'NONREFBB_IBE');
const SUCHE = `?arrival=2027-02-14&departure=2027-02-17&adults=2&room=${ERSTES.unitGroupId}&rate=${ERSTES.ratePlanCode}`;
const BUCHUNG = { success: true, confirmationId: 'TEST-0002', reservationId: 'TEST-0002-1', propertyId: 'HCSI', paymentRequired: true, paymentLink: LINK };
const GAST = { 'guest-first': 'Testvorname', 'guest-last': 'Testnachname', 'guest-email': 'gast@example.com', 'guest-phone': '' };
const lagerMit = () => lagerVon({ haus: 'HCSI' });
const SUMME = 50360;  // 489.60 Zimmer plus 14.00 Kurtaxe, wie auf der Seite
const ALT = JSON.stringify({ v: 1, res: 'TEST-0003-1', buchung: 'TEST-0003', haus: 'HCSI', link: LINK, betrag: 472.8, waehrung: 'CHF', zeit: START - 600000, sprache: 'de', gemeldet: false });

// Eine Seite mit beiden Modulen. zahlung: Wert des Feldes in der Angebotsantwort, undefined laesst es weg.
function seite({ zahlung, modul = true, werte = true, tab, art, routen = {}, ...opts } = {}) {
  const angebote = zahlung === undefined ? ANGEBOTE : { ...ANGEBOTE, zahlung };
  const s = drin({ einrichten: false, ...opts, routen: {
    start: (body) => ok({ ...START_GUT, betrag: body.anzeige }), '/api/offers': ok(angebote),
    '/api/bookings': { status: 201, daten: BUCHUNG }, '/api/check-payment': ok({ paid: false }), '/health': ok({}), ...routen } });
  if (tab) s.fenster.sessionStorage = tab;
  if (art) s.fenster.performance = { getEntriesByType: () => [{ type: art }] };
  s.laden('js/zahlung-angaben.js');
  if (werte) s.laden('js/zahlung-drin-chalet.js');
  if (!modul) delete s.fenster.amZahlungDrin;
  s.meta = []; s.plausible = []; s.gtag = [];
  Object.assign(s.fenster, { CHALETSWISS_API_BASE: API, plausible: (n, o) => s.plausible.push([n, structuredClone(o.props)]), gtag: (...a) => s.gtag.push(structuredClone(a)),
    amMeta: { event: (n, d) => s.meta.push([n, { ...d }]), tracking: () => null },
    MutationObserver: class {
      constructor(f) { this.f = f; }
      observe(ziel) {
        for (const n of ['appendChild', 'removeChild']) {
          const echt = ziel[n];
          ziel[n] = (k) => { const r = echt.call(ziel, k); queueMicrotask(() => this.f([])); return r; };
        }
      }
    } });
  s.doc.querySelector = (wahl) => (/^\.amzd?-grund$/.test(wahl) ? s.doc.body.alle((k) => k.className === wahl.slice(1))[0] || null : null);
  s.doc.createTextNode = (t) => { const k = s.doc.createElement('#text'); k.textContent = t; return k; };
  Object.defineProperty(s.location, 'href', { get: () => 'https://example.test/', set: (z) => s.spur.ziele.push(z) });
  s.bestellt = () => s.spur.posts.filter((p) => p.url === API + '/api/bookings').map((p) => p.body);
  s.zahlwege = () => s.spur.posts.filter((p) => p.url.includes('/api/zahlung/')).map((p) => p.url.split('/').pop());
  s.anzahl = (name) => s.meta.filter((e) => e[0] === name).length;
  s.sichtbar = () => ['amzd-grund', 'amz-grund'].filter((k) => s.doc.body.alle((x) => x.className === k && x.style.display !== 'none').length);
  s.fertig = async () => { await ruhe(); await ruhe(); await s.vor(1); };
  s.schliessen = async () => { s.dialogDrin.alle((k) => k.tagName === 'BUTTON' && /amzd-x/.test(k.className))[0].click(); await ruhe(); };
  return s;
}

const SEITEN = {
  start: {
    async oeffnen(opts) {
      const s = seite({ suche: SUCHE, ...opts }).laden('js/deeplink.js', 'js/zahlung.js', 'js/booking.js');
      await ruhe();
      s.knopfSeite = s.doc.getElementById('confirmBookingBtn');
      s.hinweis = () => s.doc.getElementById('payHint').textContent;
      s.aufschrift = () => s.knopfSeite.innerHTML.replace(/<svg[\s\S]*<\/svg>\s*/, '');
      s.absenden = async () => {
        for (const [id, wert] of Object.entries(GAST)) s.doc.getElementById(id).value = wert;
        s.knopfSeite.click();
        await s.fertig();
      };
      return s;
    },
  },
};

const spur = (s) => ({ posts: s.spur.posts, ziele: s.spur.ziele, meta: s.meta, plausible: s.plausible, gtag: s.gtag, aufschrift: s.aufschrift(),
  hinweis: s.hinweis(), ansicht: s.ansicht, gemerkt: s.gemerkt, gefangen: s.spur.gefangen, kopf: s.kopf.length });

for (const [name, { oeffnen }] of Object.entries(SEITEN)) {
  test(`${name}: ohne das Feld zahlung laeuft alles wie ohne das Modul`, async () => {
    const heute = await oeffnen({ modul: false });
    await heute.absenden();
    assert.equal(heute.bestellt().length, 1);
    assert.deepEqual(heute.spur.ziele, [LINK]);
    for (const zahlung of [undefined, '', 'an', 'DRIN', true, null]) {
      const s = await oeffnen({ zahlung });
      const vorher = [s.aufschrift(), s.hinweis()];
      await s.absenden();
      assert.deepEqual(spur(s), spur(heute), String(zahlung));
      assert.match(vorher[1], /90 Minuten/, String(zahlung));
      assert.deepEqual([s.zahlwege(), s.stand], [[], null], String(zahlung));
    }
  });

  test(`${name}: fehlt das Modul trotz Feld, bleibt der heutige Weg`, async () => {
    const s = await oeffnen({ zahlung: 'drin', modul: false });
    assert.match(s.hinweis(), /90 Minuten/);
    await s.absenden();
    assert.deepEqual([s.bestellt().length, s.spur.ziele], [1, [LINK]]);
  });

  test(`${name}: fehlen die Werte des Hauses, bleibt der heutige Weg und das Modul uneingerichtet`, async () => {
    const lager = lagerMit();
    const s = await oeffnen({ zahlung: 'drin', werte: false, lager });
    assert.match(s.hinweis(), /90 Minuten/);
    await s.absenden();
    assert.deepEqual([s.bestellt().length, s.zahlwege(), s.dialogDrin], [1, [], null]);
  });

  test(`${name}: mit dem Feld zahlt der Gast in der Seite, mit genau der gezeigten Summe`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    assert.equal(s.aufschrift(), 'Weiter zur Zahlung\u00a0· CHF\u00a0503.60');
    assert.ok(!/90 Minuten|Zahlungsseite|Reservierung/.test(s.hinweis()), s.hinweis());
    assert.match(s.hinweis(), /erst mit der erfolgreichen Zahlung/);
    await s.absenden();
    assert.deepEqual([s.sicht, s.zahlwege(), s.bestellt()], ['zahlen', ['start'], []]);
    const body = s.wege('start')[0].body;
    assert.deepEqual([body.anzeige, body.seite, body.ratePlanId, body.booker.email], [SUMME, name, ERSTES.ratePlanId, 'gast@example.com']);
    await s.zahlen();
    assert.deepEqual([s.sicht, s.zahlwege(), s.bestellt(), s.spur.ziele], ['gebucht', ['start', 'zahlen'], [], []]);
    assert.deepEqual(['booking_confirmed', 'payment_completed'].map(s.anzahl), [1, 1]);
    assert.deepEqual(s.meta.find((e) => e[0] === 'payment_completed')[1], { booking_id: NUMMER, total_price: 503.6, currency: 'CHF' });
    assert.deepEqual(s.plausible.filter((e) => /^zahlung_drin_/.test(e[0])).map((e) => e[0]), ['zahlung_drin_gezeigt', 'zahlung_drin_gesendet', 'zahlung_drin_ok']);
    assert.ok(!JSON.stringify([s.plausible, s.gtag, s.meta]).match(/gast@|Testvorname|Testnachname/));
  });

  test(`${name}: nach der Buchung fuehrt ein zweiter Klick zu keiner zweiten`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    await s.absenden();
    await s.zahlen();
    await s.schliessen();
    await s.absenden();
    assert.deepEqual([s.zahlwege(), s.bestellt(), s.sicht], [['start', 'zahlen'], [], null]);
  });

  test(`${name}: Rueckfall bucht genau einmal, mit demselben Body und denselben Ereignissen wie heute`, async () => {
    const heute = await oeffnen({ modul: false });
    await heute.absenden();
    const s = await oeffnen({ zahlung: 'drin', routen: { start: { status: 409, daten: { grund: 'sonderfall' } } } });
    await s.absenden();
    assert.deepEqual(s.bestellt(), heute.bestellt());
    assert.deepEqual([s.spur.ziele, s.dialogDrin], [[LINK], null]);
    assert.deepEqual(s.meta.filter((e) => !/^zahlung_drin_/.test(e[0])), heute.meta);
    assert.deepEqual(s.plausible.filter((e) => !/^zahlung_drin_/.test(e[0])), heute.plausible);
    assert.deepEqual(s.plausible.filter((e) => /^zahlung_drin_/.test(e[0])).map((e) => [e[0], e[1].step]), [['zahlung_drin_rueckfall', 'sonderfall']]);
  });

  test(`${name}: ein neuer Preis fuehrt zu "neu suchen", nie in den alten Weg`, async () => {
    for (const grund of ['betrag', 'angebot']) {
      const s = await oeffnen({ zahlung: 'drin', routen: { start: { status: 409, daten: { grund } } } });
      await s.absenden();
      assert.deepEqual([s.sicht, s.bestellt(), s.spur.ziele], ['geaendert', [], []], grund);
    }
  });

  test(`${name}: schliesst der Gast den Dialog, ist der Knopf frei und nichts gebucht`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    await s.absenden();
    await s.schliessen();
    assert.deepEqual([s.sicht, s.knopfSeite.disabled, s.aufschrift(), s.bestellt()], [null, false, 'Weiter zur Zahlung\u00a0· CHF\u00a0503.60', []]);
    await s.absenden();
    assert.equal(s.sicht, 'zahlen');
  });

  // Aus beiden Wegen etwas offen: erst die Zahlung in der Seite, dann der alte Stand, nie beide.
  const beide = () => { const l = lagerMit(); l.m.set('amZahlung.v1', ALT); return l; };

  test(`${name}: aus beiden Wegen offen, beim Laden zuerst das neue Modul, nie zwei Dialoge`, async () => {
    const s = await oeffnen({ lager: beide(), suche: '', routen: { stand: ok({ ergebnis: 'klaerung' }) } });
    await s.fertig();
    assert.deepEqual([s.sicht, s.sichtbar()], ['klaerung', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual([s.sichtbar(), s.ansicht], [['amz-grund'], 'offen']);
  });

  test(`${name}: aus beiden Wegen offen, nach der Zurueck-Taste ebenso`, async () => {
    const s = await oeffnen({ suche: '', routen: { stand: ok({ ergebnis: 'klaerung' }) } });
    assert.deepEqual(s.sichtbar(), []);
    for (const [k, v] of beide().m) s.lager.m.set(k, v);
    await s.zurueckAusSpeicher();
    await s.fertig();
    assert.deepEqual([s.sicht, s.sichtbar()], ['klaerung', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
  });

  test(`${name}: der Stand des alten Wegs kommt erst waehrend der neuen Zahlung an und wartet`, async () => {
    const lager = speicher();
    lager.m.set('amZahlung.v1', ALT);
    let spaet;
    const s = await oeffnen({ zahlung: 'drin', lager });
    const alt = s.doc.body.alle((k) => k.className === 'amz-grund')[0];
    assert.ok(alt, 'der alte Dialog steht allein');
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
    s.doc.body.removeChild(alt);
    await s.absenden();
    s.doc.body.appendChild(alt);
    await ruhe();
    spaet = s.sichtbar();
    assert.deepEqual([s.sicht, spaet], ['zahlen', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
  });

  test(`${name}: Rueckkehr von der Bank, Kauf genau einmal, auch wenn das Feld inzwischen fehlt`, async () => {
    const lager = lagerMit();
    const erste = await oeffnen({ lager, suche: `?zahlung=${VORGANG}&redirectResult=abc` });
    await erste.fertig();
    const zweite = await oeffnen({ lager, suche: `?zahlung=${VORGANG}` });
    await zweite.fertig();
    assert.deepEqual([erste.sicht, erste.zahlwege(), zweite.sicht], ['gebucht', ['details'], 'gebucht']);
    assert.equal(erste.anzahl('payment_completed') + zweite.anzahl('payment_completed'), 1);
    assert.equal(erste.anzahl('booking_confirmed') + zweite.anzahl('booking_confirmed'), 1);
  });
}

test('start: eine Buchung aus einem frueheren Besuch laesst die vorausgewaehlte Suche stehen', async () => {
  // Die Angebote stehen schon, wenn die Buchung bestaetigt wird: erst die zweite Abfrage sagt gebucht.
  const s = await SEITEN.start.oeffnen({ zahlung: 'drin', lager: lagerMit(), routen: { stand: (body, nr) => (nr < 2 ? ok({ ergebnis: 'pruefung' }) : gebucht) } });
  assert.equal(s.sicht, 'pruefung');
  await s.vor(5000);
  assert.equal(s.sicht, 'gebucht');
  assert.ok(s.doc.getElementById('offersGrid').innerHTML.length > 100);
  assert.equal(s.aufschrift(), 'Weiter zur Zahlung\u00a0· CHF\u00a0503.60');
});

test('start: booking_confirmed traegt die Quelle aus dem Deep Link wie auf dem heutigen Weg', async () => {
  const quellen = [];
  for (const zahlung of [undefined, 'drin']) {
    const s = await SEITEN.start.oeffnen({ zahlung, suche: SUCHE + '&utm_source=google&utm_medium=organic&utm_campaign=hotel-test' });
    await s.absenden();
    if (zahlung) await s.zahlen();
    const e = s.gtag.filter((a) => a[1] === 'booking_confirmed');
    assert.equal(e.length, 1);
    quellen.push(e[0][2].booking_source);
  }
  assert.ok(quellen[0]);
  assert.equal(quellen[1], quellen[0]);
});

test('start: der Hinweis folgt der Sprache, die Stornofrist bleibt', async () => {
  const s = await SEITEN.start.oeffnen({ zahlung: 'drin', sprache: 'en', suche: SUCHE.replace(/&rate=[^&]*/, '') });
  s.fenster.getLang = () => 'en';
  s.doc.hoerer.languageChanged.forEach((f) => f());
  assert.match(s.hinweis(), /^You pay the full amount by card or Twint now\. Your booking is only made once the payment has gone through\./);
});

// Eine zweite Seite im selben Tab, nach Neuladen (Lager und Tab-Speicher bleiben).
async function nochmals(erste, art, opts = {}) {
  return SEITEN.start.oeffnen({ zahlung: 'drin', suche: '', lager: erste.lager, tab: erste.fenster.sessionStorage, art, ...opts });
}
const felder = (s) => Object.keys(GAST).map((id) => s.doc.getElementById(id).value || '');

test('start: nach Ablehnung und Neuladen stehen Suche, Zimmer und Angaben wieder da, mit frischem Preis', async () => {
  const erste = await SEITEN.start.oeffnen({ zahlung: 'drin', tab: speicher(), routen: { zahlen: ok({ ergebnis: 'abgelehnt' }) } });
  await erste.absenden();
  await erste.zahlen();
  assert.equal(erste.sicht, 'abgelehnt');
  await erste.schliessen();
  const zweite = await nochmals(erste, 'reload');
  assert.deepEqual(felder(zweite), Object.values(GAST));
  assert.equal(zweite.aufschrift(), 'Weiter zur Zahlung\u00a0· CHF\u00a0503.60');
  assert.equal(zweite.spur.gets.filter((g) => g.url.includes('/api/offers')).length, 1);
  assert.equal(zweite.anzahl('deeplink_applied'), 0);
});

test('start: neu aufgerufen statt neu geladen, oder nach der Buchung, bleibt das Formular leer', async () => {
  const erste = await SEITEN.start.oeffnen({ zahlung: 'drin', tab: speicher(), routen: { zahlen: ok({ ergebnis: 'abgelehnt' }) } });
  await erste.absenden();
  await erste.zahlen();
  assert.deepEqual(felder(await nochmals(erste, 'navigate')), ['', '', '', '']);
  const gebuchte = await SEITEN.start.oeffnen({ zahlung: 'drin', tab: speicher() });
  await gebuchte.absenden();
  await gebuchte.zahlen();
  assert.deepEqual(felder(await nochmals(gebuchte, 'reload')), ['', '', '', '']);
});

test('die Seite laedt Modul und Hauswerte vor js/zahlung.js und dem Buendel, mit Versionszaehler', () => {
  const namen = [...quelle('index.html').matchAll(/<script src="\.\/js\/([\w.-]+)\?v=\w+" defer>/g)].map((m) => m[1]);
  assert.deepEqual(namen.slice(-5), ['zahlung-angaben.js', 'zahlung-drin.js', 'zahlung-drin-chalet.js', 'zahlung.js', 'booking.min.js']);
  const min = quelle('js/booking.min.js');
  for (const wort of ['amZahlungDrinHaus', 'amzd-grund', 'erst mit der erfolgreichen Zahlung']) assert.ok(min.includes(wort), wort);
});

test('CSP: genau die Live-Hosts des Drop-ins, kein Testhost, kein Platzhalter', () => {
  const CDN = 'https://checkoutshopper-live.cdn.adyen.com', SHOPPER = 'https://checkoutshopper-live.adyen.com', MESSUNG = 'https://checkoutanalytics-live.adyen.com';
  const soll = { 'script-src': [CDN], 'style-src': [CDN], 'connect-src': [MESSUNG, SHOPPER, CDN], 'frame-src': [SHOPPER] };
  for (const datei of ['index.html']) {
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(quelle(datei))[1];
    const ist = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([n, ...q]) => [n, q.filter((x) => /checkout(shopper|analytics)/.test(x)).sort()]));
    for (const [n, q] of Object.entries(soll)) assert.deepEqual(ist[n], q, datei + ' ' + n);
    assert.ok(!/adyen[^ ;]*test|test[^ ;]*adyen|\*\.adyen|\*\.cdn/.test(csp), datei);
  }
});
