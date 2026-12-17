// Stresstest 17.12.2026, Befund 11 (Auftrag F2): Testschalter ?notrack, gleicher Kontrakt auf allen
// drei Websites. ?notrack=1 setzt localStorage.amNotrack = '1' und plausible_ignore = 'true',
// ?notrack=0 entfernt beide. Gesetzt geht kein Ereignis an Plausible, Google oder Meta.
// Geprueft wird der Code, der ausgeliefert wird: der Consent-Block und der gtag-Lader aus
// index.html (inline) und js/meta.js, in einem vm-Kontext mit vorgetaeuschtem Browser. Die drei
// Dienste sind Stubs: gezaehlt wird, welches Skript die Seite anhaengt.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { quelle } from './zahlung-stub.mjs';

const GA = 'G-XKDQLKRSJF';
const SEITEN = ['index.html', '404.html', 'datenschutz.html', 'impressum.html', 'imprint.html', 'privacy.html'];
const INDEX = quelle('index.html');
const CONSENT = /consent:inline:start[^\n]*\n {2}<script>([\s\S]*?)<\/script>\n {2}<!-- consent:inline:end/.exec(INDEX)[1];
const LADER = /<script>\s*window\.dataLayer = window\.dataLayer \|\| \[\];([\s\S]*?)<\/script>/.exec(INDEX)[0]
  .replace(/^<script>|<\/script>$/g, '');
const META = quelle('js/meta.js');

function browser({ suche = '', lager = {} } = {}) {
  const speicher = { ...lager };
  const angehaengt = [];
  const hoerer = {};
  const knoten = (tag) => ({ tagName: tag, setAttribute() {}, appendChild() {} });
  const doc = {
    readyState: 'complete',
    cookie: '',
    body: null, // ohne body zeigt consent.js keinen Hinweis; um ihn geht es hier nicht
    head: { appendChild: (k) => angehaengt.push(k) },
    documentElement: { getAttribute: () => 'de', appendChild: (k) => angehaengt.push(k) },
    getElementById: () => null,
    createElement: knoten,
    createTextNode: () => ({}),
    getElementsByTagName: () => [{ parentNode: { insertBefore: (k) => angehaengt.push(k) } }],
    addEventListener: (n, f) => { (hoerer[n] = hoerer[n] || []).push(f); },
    dispatchEvent: (e) => { (hoerer[e.type] || []).forEach((f) => f(e)); return true; },
  };
  const fenster = {
    document: doc,
    location: { search: suche, hostname: 'chalet-swiss.ch', pathname: '/' },
    localStorage: {
      getItem: (k) => (k in speicher ? speicher[k] : null),
      setItem: (k, v) => { speicher[k] = String(v); },
      removeItem: (k) => { delete speicher[k]; },
    },
    URLSearchParams,
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
    console,
  };
  fenster.window = fenster;
  vm.createContext(fenster);
  const lauf = (code) => vm.runInContext(code, fenster);
  lauf(CONSENT);
  lauf(LADER);
  return {
    fenster, speicher, lauf,
    google: () => angehaengt.filter((k) => /googletagmanager\.com\/gtag\/js/.test(k.src || '')).length,
    meta: () => angehaengt.filter((k) => /connect\.facebook\.net/.test(k.src || '')).length,
  };
}

test('?notrack=1 merkt das Geraet, Plausible ignoriert es und gtag.js kommt nicht', () => {
  const b = browser({ suche: '?arrival=2027-02-14&notrack=1' });
  assert.deepEqual([b.speicher.amNotrack, b.speicher.plausible_ignore], ['1', 'true']);
  assert.equal(b.fenster.amNotrack, true);
  assert.equal(b.fenster['ga-disable-' + GA], true);
  assert.equal(b.google(), 0);
  b.fenster.amConsent.set('granted'); // auch mit Zustimmung bleibt Google aus
  assert.equal(b.fenster['ga-disable-' + GA], true);
  assert.equal(b.google(), 0);
  assert.equal(b.speicher.am_consent_analytics, 'granted', 'die Einwilligung selbst bleibt, wie sie ist');
});

test('gemerkt gilt der Schalter auch ohne Parameter beim naechsten Aufruf', () => {
  const b = browser({ lager: { amNotrack: '1', plausible_ignore: 'true', am_consent_analytics: 'granted' } });
  assert.equal(b.fenster.amNotrack, true);
  assert.equal(b.fenster['ga-disable-' + GA], true);
  assert.equal(b.google(), 0);
});

test('?notrack=0 vergisst das Geraet, danach misst die Seite wie zuvor', () => {
  const b = browser({ suche: '?notrack=0', lager: { amNotrack: '1', plausible_ignore: 'true' } });
  assert.ok(!('amNotrack' in b.speicher) && !('plausible_ignore' in b.speicher));
  assert.equal(b.fenster.amNotrack, false);
  assert.equal(b.google(), 1);
});

test('ohne Schalter unveraendert: gtag.js ohne Wahl, nicht nach Ablehnen, nach Zustimmung', () => {
  const ohne = browser();
  assert.equal(ohne.fenster.amNotrack, false);
  assert.equal(ohne.google(), 1);
  assert.equal(ohne.fenster['ga-disable-' + GA], undefined);
  const abgelehnt = browser({ lager: { am_consent_analytics: 'denied' } });
  assert.equal(abgelehnt.google(), 0);
  assert.equal(abgelehnt.fenster['ga-disable-' + GA], true);
  abgelehnt.fenster.amConsent.set('granted');
  assert.equal(abgelehnt.google(), 1);
  assert.equal(abgelehnt.fenster['ga-disable-' + GA], false);
  assert.ok(!('plausible_ignore' in abgelehnt.speicher));
});

test('Meta: mit Schalter kein Pixel, auch mit Einwilligung; ohne Schalter mit Einwilligung das Pixel', () => {
  const test = browser({ suche: '?notrack=1', lager: { am_consent_analytics: 'granted' } });
  test.lauf(META);
  test.fenster.amConsent.set('granted');
  assert.equal(test.meta(), 0);
  assert.equal(test.fenster.fbq, undefined);
  test.fenster.amMeta.event('begin_checkout', { value: 1, currency: 'CHF' });
  assert.equal(test.fenster.fbq, undefined);

  const gast = browser({ lager: { am_consent_analytics: 'granted' } });
  gast.lauf(META);
  assert.equal(gast.meta(), 1);
  assert.equal(typeof gast.fenster.fbq, 'function');
});

test('alle sechs Seiten tragen denselben Schalter wie js/consent.js', () => {
  const src = quelle('js/consent.js');
  const block = src.slice(src.indexOf('// Testschalter (Stresstest'), src.indexOf("if (NOTRACK) { window['ga-disable-' + GA4_ID] = true; }"));
  assert.ok(block.length > 500);
  for (const name of SEITEN) {
    const html = quelle(name);
    const inline = /consent:inline:start[^\n]*\n {2}<script>([\s\S]*?)<\/script>\n {2}<!-- consent:inline:end/.exec(html)[1];
    assert.ok(inline.includes(block), name + ': Schalter im Consent-Block');
    assert.match(html, /if \(geholt \|\| window\.amNotrack\) return;/, name + ': gtag-Lader');
    assert.match(html, /<script defer src="\.?\/js\/meta\.js\?v=20261217notrack"><\/script>/, name + ': meta.js mit Schluessel');
    // Inline gleich js/consent.js bis auf die zwei sichtbaren Bannertexte: der Text mit Google Ads
    // (consent.js seit 24.09.2026) ist nie live gegangen; der Kontrakt laesst Texte unveraendert,
    // die Entscheidung liegt beim Inhaber (Merge-Karte zu Auftrag F2).
    const a = inline.split('\n');
    const q = src.split('\n');
    assert.equal(a.length, q.length, name);
    const anders = a.filter((z, i) => z !== q[i]).map((z) => z.trim().slice(0, 6));
    assert.ok(anders.length <= 2 && anders.every((z) => z === "text: "), name + ': ' + anders.join());
  }
});
