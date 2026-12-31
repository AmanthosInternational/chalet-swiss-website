/*
 * Chalet Swiss Internet Booking Engine (IBE)
 * Version 2.0 — Kurtaxe (city tax) is shown and charged online (brutto pricing).
 * Version 1.0 (city tax collected at check-in) is preserved on the `main` branch.
 */
(function () {
'use strict';

var IBE_VERSION = '2.0';
var API_BASE = window.CHALETSWISS_API_BASE || 'https://amanthos-website-api.onrender.com';
var PROPERTY_ID = 'HCSI';
// HCSI (Chalet Swiss): hoechste Belegung = 4 (Family Room 4 Bed, 1-4).
var MAX_GUESTS = 4;
// Microdata-Konstanten (K2). Die Zeiten stehen so auch im JSON-LD im <head>.
var HOTEL_NAME = 'Hotel Chalet Swiss Interlaken';
var CHECKIN_TIME = 'T15:00:00';
var CHECKOUT_TIME = 'T11:00:00';
try { console.info('Chalet Swiss IBE v' + IBE_VERSION + ' (city tax brutto)'); } catch (e) {}

// Warteschlange von gtag.js. Der GTM-Container ist weg; die Zeile bleibt, weil
// gtag.js denselben window.dataLayer benutzt und ihn vorfinden muss.
window.dataLayer = window.dataLayer || [];
// Plausible: dieselbe Event-Taxonomie wie GTM, aber ausschliesslich mit einer
// abschliessenden Merkmals-Whitelist. Keine IDs, keine Namen, keine E-Mail --
// booking_id, reservation_id, promo_code und error_message bleiben draussen.
function plausibleEvent(name, data) {
  try {
    window.plausible = window.plausible || function () {
      (window.plausible.q = window.plausible.q || []).push(arguments);
    };
    var props = {};
    ['location', 'nights', 'step'].forEach(function (k) {
      if (data && data[k] !== undefined) props[k] = data[k];
    });
    var opts = { props: props };
    // Kein Umsatz mehr im Browser, an keinem Ereignis (Bauplan kauf-nach-zahlung,
    // K1/K7): eine bestaetigte, aber nie bezahlte Buchung zaehlte hier bisher
    // schon als Erloes. Der bezahlte Betrag zaehlt jetzt ausschliesslich serverseitig,
    // erst nach der Zahlung, im Worker aus payment_conversions.py.
    window.plausible(name, opts);
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

// Buchungsquelle als Merkmal anhaengen (K4). Fehlt die Quelle, fehlt das
// Merkmal; die Parameterliste je Ereignis bleibt sonst abschliessend.
function withSource(params, d) {
  if (d && d.source) params.booking_source = d.source;
  return params;
}

// GA4: dieselbe Event-Taxonomie, uebersetzt auf die GA4-Standardnamen. Die
// Parameterliste je Ereignis ist abschliessend -- das data-Objekt wird NIE als
// Ganzes durchgereicht, sonst wandern check_in, promo_code oder error_message
// unbemerkt mit. Verboten bleiben Namen, E-Mail, Telefon, Reisedaten,
// Gutscheincodes, Fehlertexte und jeder Formularinhalt; einzige zulaessige
// Kennung ist transaction_id (die Buchungsnummer, damit ein Umsatz nicht
// doppelt gezaehlt wird).
function ga4Event(name, data) {
  try {
    if (typeof window.gtag !== 'function') return;
    var d = data || {};
    var waehrung = d.currency || 'CHF';
    switch (name) {
      case 'search_availability':
        // guests ist die Zahl der Erwachsenen, keine Personenangabe; children
        // und die Reisedaten bleiben bewusst draussen.
        window.gtag('event', 'search_availability', withSource({
          location: d.location,
          guests: d.guests
        }, d));
        break;
      case 'view_offers':
        window.gtag('event', 'view_item_list', withSource({
          item_list_name: d.location,
          offer_count: d.offer_count
        }, d));
        break;
      case 'select_offer':
        window.gtag('event', 'select_item', {
          currency: waehrung,
          items: [{
            item_name: d.rate_name,
            item_category: d.unit_type,
            item_variant: d.category,
            price: d.total_price,
            quantity: 1
          }]
        });
        break;
      case 'begin_checkout':
        window.gtag('event', 'begin_checkout', {
          currency: waehrung,
          value: (d.total_price || 0) + (d.extras_total || 0),
          items: [{ item_name: d.rate_name, quantity: 1 }]
        });
        break;
      case 'submit_booking':
        window.gtag('event', 'submit_booking', {
          location: d.location,
          rate_name: d.rate_name
        });
        break;
      case 'booking_confirmed':
        // Kein Kauf-Ereignis mehr hier (Bauplan kauf-nach-zahlung, K1/K7): eine
        // bestaetigte, aber unbezahlte Buchung ist kein Kauf. Eigener Ereignisname,
        // ohne Betrag; der Kauf zaehlt erst bei payment_completed.
        window.gtag('event', 'booking_confirmed', withSource({
          transaction_id: d.booking_id
        }, d));
        break;
      case 'deeplink_applied':
        window.gtag('event', 'deeplink_applied', withSource({}, d));
        break;
      case 'deeplink_price_mismatch':
        // delta = IBE minus Google, auf 0.05 gerundet. Kein Preis des Gastes,
        // nur die Abweichung zwischen zwei oeffentlichen Anzeigen.
        window.gtag('event', 'deeplink_price_mismatch', { delta: d.delta });
        break;
      case 'payment_initiated':
        window.gtag('event', 'payment_initiated', { transaction_id: d.booking_id });
        break;
      case 'payment_completed':
        // GA4 bleibt hier ohne Betrag (Bauplan kauf-nach-zahlung, K7): der
        // bezahlte Betrag zaehlt serverseitig im Worker, nicht doppelt im Browser.
        window.gtag('event', 'payment_completed', { transaction_id: d.booking_id });
        break;
      case 'booking_cancelled_no_payment':
        // reservation_id des Callsites bleibt draussen, nur die Buchungsnummer.
        window.gtag('event', 'booking_cancelled_no_payment', { transaction_id: d.booking_id });
        break;
      case 'booking_error':
        // Kein error_message: Freitext kann Eingaben des Gastes enthalten.
        window.gtag('event', 'booking_error', { step: d.step });
        break;
      case 'promo_code_applied':
        // Ohne Parameter: Gutscheincodes verlassen den Browser nicht.
        window.gtag('event', 'promo_code_applied');
        break;
      default:
        break;
    }
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

// Google Ads: eigene Kennung, eigener Transport, unabhaengig von GA4. Bis zum
// 29.08.2026 kamen die Kauf-Conversions dieser Seite als GA4-Import aus einer
// fremden Property (483757067), die nicht uns gehoert. Dieses Ereignis macht uns
// davon unabhaengig. Es haengt seit dem Bauplan kauf-nach-zahlung (K1/K7) an
// payment_completed statt an booking_confirmed: eine bestaetigte, aber nie
// bezahlte Buchung ist kein Kauf, 31 % der Buchungen storniert unbezahlt
// (Messung 18.08. bis 17.09.2026). Die Tag-Aktion hier bleibt sekundaer neben
// dem Klick-Conversion-Upload aus dem Worker (Segment 6 desselben Plans).
var ADS_CONVERSION_ID = 'AW-702540316';
var ADS_CONVERSION_LABEL = 'WUE8CKyJg4kcEJzU_84C';

function adsEvent(name, data) {
  try {
    if (typeof window.gtag !== 'function') return;
    if (name !== 'payment_completed') return;
    var d = data || {};
    window.gtag('event', 'conversion', {
      send_to: ADS_CONVERSION_ID + '/' + ADS_CONVERSION_LABEL,
      value: d.total_price || 0,
      currency: d.currency || 'CHF',
      transaction_id: d.booking_id || '',
      // Googles optionaler Hotel-Parameter (K4). Reisedaten bleiben draussen.
      id: PROPERTY_ID
    });
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

function gtmPush(event, data) {
  try { plausibleEvent(event, data); } catch (e) { /* nie die Buchung brechen */ }
  try { ga4Event(event, data); } catch (e) { /* nie die Buchung brechen */ }
  try { adsEvent(event, data); } catch (e) { /* nie die Buchung brechen */ }
  // dataLayer.push entfernt: gtag.js nutzt denselben dataLayer, ein
  // {event:...}-Push wuerde Ereignisse doppelt ausloesen (GTM ist weg, der
  // Transport ist tot).
  try { if (window.amMeta) window.amMeta.event(event, data); } catch (e) { /* nie die Buchung brechen */ }
}

var selectedOffer = null;
var currentOffers = [];
var searchParams = {};
var angebotsAntwort = null;   // letzte Antwort von /api/offers, sie sagt, ob in der Seite bezahlt wird
var wieder = null;            // Auswahl und Angaben der letzten Zahlung (js/zahlung-angaben.js)
var lande = window.location.search;  // Adresse, aus der Suche und Kampagne kommen

// Apaleo rate plan code → IBE display mapping for HCSI (Chalet Swiss)
// Codes come from Apaleo /booking/offers (offer.ratePlanCode / ratePlanId).
// Mapping handles: category fallback (if Apaleo doesn't classify), friendly
// display name, and optional discount badge.
var RATE_PLAN_MAP = {
  'NONREFBB_IBE': {
    category: 'Non-Refundable',
    displayKey: 'booking.rateplan_nonrefbb_ibe',
    displayFallback: 'Loyalty Rate — Non-Refundable',
    discountBadgeKey: 'booking.rateplan_loyalty_badge',
    discountBadgeFallback: '11% Loyalty Discount'
  },
  'STANDARDBB_IBE': {
    category: 'Refundable',
    displayKey: 'booking.rateplan_standardbb_ibe',
    displayFallback: 'Standard Rate — Free Cancellation',
    discountBadgeKey: 'booking.rateplan_loyalty_badge',
    discountBadgeFallback: '11% Loyalty Discount'
  }
};

function getRatePlanMapping(offer) {
  var code = (offer.ratePlanCode || offer.ratePlanId || '').toString().toUpperCase();
  // Tolerate property-prefixed codes ("HCSI-NONREFBB_IBE") or extra suffixes
  var direct = RATE_PLAN_MAP[code];
  if (direct) return direct;
  for (var key in RATE_PLAN_MAP) {
    if (RATE_PLAN_MAP.hasOwnProperty(key) && code.indexOf(key) !== -1) return RATE_PLAN_MAP[key];
  }
  return null;
}

// Apaleo unit group name → IBE display name mapping.
// Apaleo returns the raw unit group name (varies per property setup); we
// override it client-side so the availability cards match the room names
// used on the rest of the website. `match` tests run case-insensitive
// against the trimmed Apaleo name; first hit wins, so put more specific
// patterns first.
var UNIT_GROUP_NAME_MAP = [
  { match: ['superior twin balcony', 'superior twin balkon', 'superior zwillingszimmer', 'superior doppel oder twin', 'superior doppelzimmer mit balkon und bergblick', 'superior double or twin', 'superior double room with balcony'], nameKey: 'rooms.name_superior_twin', fallback: 'Superior Double or Twin with Mountain View' },
  { match: ['superior double', 'superior doppel', 'superior doppelzimmer', 'double with balcony', 'doppel mit balkon', 'doppelzimmer mit balkon'], nameKey: 'rooms.name_superior_double', fallback: 'Double with Balcony' },
  { match: ['standard double', 'standard doppel', 'doppelzimmer standard', 'standard double/twin', 'standard doppel/twin', 'standard double / twin', 'standard doppel / twin'], nameKey: 'rooms.name_standard_double', fallback: 'Standard Double / Twin' },
  { match: ['family room 4', 'familienzimmer 4', 'familienzimmer (4)', 'familienzimmer 4 bett', 'family room 4 bed'], nameKey: 'rooms.name_family_4', fallback: 'Family Room 4 Bed' },
  { match: ['family room 3', 'familienzimmer 3', 'familienzimmer (3)', 'familienzimmer 3 bett', 'family room 3 bed'], nameKey: 'rooms.name_family_3', fallback: 'Family Room 3 Bed' },
  { match: ['single room', 'einzelzimmer'], nameKey: 'rooms.name_single', fallback: 'Single Room' }
];

function getDisplayUnitGroupName(apaleoName) {
  var raw = (apaleoName || '').toString().trim().toLowerCase();
  if (!raw) return apaleoName || '';
  for (var i = 0; i < UNIT_GROUP_NAME_MAP.length; i++) {
    var entry = UNIT_GROUP_NAME_MAP[i];
    for (var j = 0; j < entry.match.length; j++) {
      if (raw.indexOf(entry.match[j]) !== -1) {
        var translated = window.t ? window.t(entry.nameKey) : entry.fallback;
        if (translated === entry.nameKey) translated = entry.fallback;
        return translated;
      }
    }
  }
  return apaleoName;
}

function normalizeOffer(offer) {
  if (!offer) return offer;
  var mapping = getRatePlanMapping(offer);
  if (mapping) {
    if (!offer.category) offer.category = mapping.category;
    offer._displayName = window.t ? window.t(mapping.displayKey) : mapping.displayFallback;
    if (offer._displayName === mapping.displayKey) offer._displayName = mapping.displayFallback;
    if (mapping.discountBadgeKey) {
      var badge = window.t ? window.t(mapping.discountBadgeKey) : mapping.discountBadgeFallback;
      if (badge === mapping.discountBadgeKey) badge = mapping.discountBadgeFallback;
      offer._discountBadge = badge;
    }
  } else if (!offer.category) {
    // Generic fallback when ratePlanCode is unknown
    var code2 = (offer.ratePlanCode || offer.ratePlanId || '').toString().toUpperCase();
    if (code2.indexOf('NONREF') !== -1) offer.category = 'Non-Refundable';
    else if (code2.indexOf('REF') !== -1 || code2.indexOf('STANDARD') !== -1) offer.category = 'Refundable';
  }
  offer._displayUnitGroupName = getDisplayUnitGroupName(offer.unitGroupName);
  return offer;
}

// Promo codes validated server-side
var PROMO_CODES = {};
var appliedPromo = null;

// Upsell add-ons configuration
var UPSELL_ITEMS = [
  { id: 'wine_red', icon: '\uD83C\uDF77', nameKey: 'booking.upsell_wine_red', descKey: 'booking.upsell_wine_red_desc', nameFallback: 'Rotwein (Flasche)', descFallback: 'Ausgewählter Schweizer Rotwein', price: 49.90 },
  { id: 'wine_white', icon: '\uD83E\uDD42', nameKey: 'booking.upsell_wine_white', descKey: 'booking.upsell_wine_white_desc', nameFallback: 'Weisswein (Flasche)', descFallback: 'Frischer Schweizer Weisswein', price: 49.90 },
  { id: 'beer', icon: '\uD83C\uDF7A', nameKey: 'booking.upsell_beer', descKey: 'booking.upsell_beer_desc', nameFallback: 'Bier (regional)', descFallback: 'Regionales Bier aus der Region', price: 6.90 },
  { id: 'roses_champagne', icon: '\uD83C\uDF39', nameKey: 'booking.upsell_roses_champagne', descKey: 'booking.upsell_roses_champagne_desc', nameFallback: 'Rosen & Champagner', descFallback: 'Rosenstrauss mit Champagner — bereit im Zimmer', price: 99.90 },
  { id: 'fondue_1', icon: '\uD83E\uDDC0', nameKey: 'booking.upsell_fondue_1', descKey: 'booking.upsell_fondue_1_desc', nameFallback: 'Fondue für 1', descFallback: 'Käsefondue für eine Person', price: 26.90 },
  { id: 'fondue_2', icon: '\uD83E\uDDC0', nameKey: 'booking.upsell_fondue_2', descKey: 'booking.upsell_fondue_2_desc', nameFallback: 'Fondue für 2', descFallback: 'Käsefondue für zwei Personen', price: 49.90 },
  { id: 'fondue_2_wine', icon: '\uD83C\uDF77', nameKey: 'booking.upsell_fondue_2_wine', descKey: 'booking.upsell_fondue_2_wine_desc', nameFallback: 'Fondue für 2 mit Wein', descFallback: 'Käsefondue für zwei inkl. Flasche Wein', price: 99.90 },
  { id: 'raclette_1', icon: '\uD83E\uDDC0', nameKey: 'booking.upsell_raclette_1', descKey: 'booking.upsell_raclette_1_desc', nameFallback: 'Raclette für 1', descFallback: 'Original Walliser Raclette für eine Person', price: 23.90 },
  { id: 'towels', icon: '\uD83D\uDEC1', nameKey: 'booking.upsell_towels', descKey: 'booking.upsell_towels_desc', nameFallback: 'Extra Handtücher', descFallback: 'Pro Nacht / Stück', price: 5, perDay: true },
  { id: 'blankets', icon: '\uD83D\uDECF\uFE0F', nameKey: 'booking.upsell_blankets', descKey: 'booking.upsell_blankets_desc', nameFallback: 'Extra Decke & Kissen', descFallback: 'Pro Nacht / Stück', price: 10, perDay: true },
  { id: 'locker', icon: '\uD83D\uDD12', nameKey: 'booking.upsell_locker', descKey: 'booking.upsell_locker_desc', nameFallback: 'Schliessfach', descFallback: 'Pro Tag', price: 5, perDay: true },
  { id: 'parking', icon: '\uD83C\uDD7F\uFE0F', nameKey: 'booking.upsell_parking', descKey: 'booking.upsell_parking_desc', nameFallback: 'Parkplatz', descFallback: 'Pro Tag', price: 5, perDay: true },
];
var selectedUpsells = {};

// Currency rounding — all CHF amounts go through this to avoid floating-point drift
function roundCHF(n) { return Math.round(n * 100) / 100; }

// City tax (Kurtaxe). The backend returns Apaleo's city tax for the searched
// adults only; scale it to all persons (incl. children) since every person pays
// the same per-night rate. Charged on top of the room, never discounted.
function getOfferCityTax(offer) {
  if (!offer || !offer.cityTax || !offer.cityTax.amount) return 0;
  var base = offer.cityTax.amount;
  var adults = parseInt(searchParams.adults) || 1;
  var children = parseInt(searchParams.children) || 0;
  if (adults <= 0) return roundCHF(base);
  return roundCHF(base * (adults + children) / adults);
}
function getCityTaxTotal() { return getOfferCityTax(selectedOffer); }

// Bruttobetrag eines Angebots: Zimmerpreis plus separat ausgewiesene Kurtaxe.
// Karte und Microdata rechnen ueber genau diese Funktion, damit Sichtbares und
// Auszeichnung nie auseinanderlaufen (K2: structured data matches the visuals).
function getOfferGross(offer) {
  var total = (offer && offer.totalGrossAmount && offer.totalGrossAmount.amount) || 0;
  return roundCHF(total + getOfferCityTax(offer));
}

// ===== MICRODATA (K2) =====
// Alles innerhalb von #offersGrid; das JSON-LD im <head> bleibt unberuehrt.
function microMeta(prop, value) {
  return '<meta itemprop="' + prop + '" content="' + escapeHtml(String(value)) + '" />';
}

function microHotelOpen() {
  return '<div itemscope itemtype="https://schema.org/Hotel" data-am-microdata="1">' +
    microMeta('name', HOTEL_NAME) + microMeta('identifier', PROPERTY_ID);
}

function microStay() {
  return microMeta('checkinTime', (searchParams.arrival || '') + CHECKIN_TIME) +
    microMeta('checkoutTime', (searchParams.departure || '') + CHECKOUT_TIME) +
    microMeta('numAdults', parseInt(searchParams.adults) || 1) +
    microMeta('numChildren', parseInt(searchParams.children) || 0);
}

// Genau eine Komponente, und nur fuer die separat ausgewiesene Kurtaxe. Fuer
// den Zimmerpreis kennt Google keinen Typ, also gibt es dort keine Komponente.
function microPriceSpec(offer) {
  var tax = getOfferCityTax(offer);
  var html = '<div itemprop="priceSpecification" itemscope itemtype="https://schema.org/CompoundPriceSpecification">' +
    microMeta('price', getOfferGross(offer).toFixed(2)) + microMeta('priceCurrency', 'CHF');
  if (tax > 0) {
    html += '<div itemprop="priceComponent" itemscope itemtype="https://schema.org/UnitPriceSpecification">' +
      microMeta('name', 'City tax') + microMeta('priceComponentType', 'GenericTax') +
      microMeta('price', tax.toFixed(2)) + microMeta('priceCurrency', 'CHF') + '</div>';
  }
  return html + '</div>';
}

// Keine Verfuegbarkeit: ein einziger Offer-Knoten, SoldOut, ohne Preis.
function microSoldOut(innerHtml) {
  return microHotelOpen() +
    '<div itemprop="makesOffer" itemscope itemtype="https://schema.org/Offer https://schema.org/LodgingReservation">' +
    microMeta('availability', 'https://schema.org/SoldOut') + microStay() + '</div>' +
    innerHtml + '</div>';
}

var searchBtn = document.getElementById('bookingSearchBtn');
var bookingSection = document.getElementById('booking');
var offersGrid = document.getElementById('offersGrid');
var offersLoading = document.getElementById('offersLoading');
var guestForm = document.getElementById('guestForm');
var confirmBtn = document.getElementById('confirmBookingBtn');
var cancelBtn = document.getElementById('cancelBookingBtn');
var bookingStatus = document.getElementById('bookingStatus');

// ========== CUSTOM CALENDAR ==========
var checkinEl = document.getElementById('bb-checkin');
var checkoutEl = document.getElementById('bb-checkout');
var nightsBadge = document.getElementById('nightsBadge');
var daterangeWrap = document.getElementById('daterangeWrap');
var daterangeLabel = document.getElementById('daterangeLabel');

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function epoch(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

function getLocaleTag() {
  var lang = (window.getLang && window.getLang()) || 'de';
  return lang === 'en' ? 'en-GB' : 'de-CH';
}
function getMonthFull(idx) {
  return new Date(2000, idx, 1).toLocaleString(getLocaleTag(), { month: 'long' });
}
function getMonthShort(idx) {
  return new Date(2000, idx, 1).toLocaleString(getLocaleTag(), { month: 'short' }).replace('.', '');
}
function getDaysHead() {
  // Mon..Sun (week starts on Monday)
  var out = [];
  for (var i = 1; i <= 7; i++) {
    var d = new Date(2024, 0, i); // 2024-01-01 was a Monday
    out.push(d.toLocaleString(getLocaleTag(), { weekday: 'short' }).replace('.', ''));
  }
  return out;
}
function getDayName(jsDayIdx) {
  // jsDayIdx: 0=Sunday..6=Saturday
  var ref = new Date(2024, 0, 7 + jsDayIdx); // 2024-01-07 was Sunday → idx 0
  return ref.toLocaleString(getLocaleTag(), { weekday: 'short' }).replace('.', '');
}

function fmtDate(d) {
  var lang = (window.getLang && window.getLang()) || 'de';
  if (lang === 'en') {
    return getDayName(d.getDay()) + ', ' + getMonthShort(d.getMonth()) + ' ' + d.getDate();
  }
  return getDayName(d.getDay()) + ', ' + d.getDate() + '. ' + getMonthShort(d.getMonth());
}

document.addEventListener('languageChanged', function () {
  try {
    if (typeof updateGuestsLabel === 'function' && document.getElementById('guestsLabel')) {
      updateGuestsLabel();
    }
    if (cal && cal.el) {
      var head = cal.el.querySelector('.cal-head');
      if (head) head.innerHTML = getDaysHead().map(function (d) { return '<span>' + d + '</span>'; }).join('');
      cal.el.querySelectorAll('[data-i18n]').forEach(function (el) {
        var key = el.getAttribute('data-i18n');
        var v = window.t ? window.t(key) : null;
        if (v && v !== key) el.textContent = v;
      });
      cal.el.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
        var key = el.getAttribute('data-i18n-aria');
        var v = window.t ? window.t(key) : null;
        if (v && v !== key) el.setAttribute('aria-label', v);
      });
      renderCal();
    }
    if (currentOffers && currentOffers.length) {
      currentOffers = currentOffers.map(normalizeOffer);
      if (offersGrid && offersGrid.querySelectorAll('.offer-card').length) {
        renderOffers({ offers: currentOffers, nights: getBookingNights(), adults: searchParams.adults, arrival: searchParams.arrival, departure: searchParams.departure });
      }
    }
    if (typeof syncInputs === 'function') syncInputs();
  } catch (e) {}
});

var cal = {
  checkin: null, checkout: null,
  selecting: null,
  month: new Date().getMonth(),
  year: new Date().getFullYear(),
  hoverDate: null,
  el: null
};

function tFallback(key, fb) {
  if (!window.t) return fb;
  var v = window.t(key);
  return (v && v !== key) ? v : fb;
}

function buildCalendar() {
  var div = document.createElement('div');
  div.id = 'calDropdown';
  div.className = 'cal-dropdown';
  div.innerHTML =
    '<div class="cal-picks">' +
      '<button class="cal-pick" data-pick="tonight" data-i18n="booking.cal_pick_tonight">' + tFallback('booking.cal_pick_tonight', 'Heute Nacht') + '</button>' +
      '<button class="cal-pick" data-pick="weekend" data-i18n="booking.cal_pick_weekend">' + tFallback('booking.cal_pick_weekend', 'Dieses WE') + '</button>' +
      '<button class="cal-pick" data-pick="next-weekend" data-i18n="booking.cal_pick_next_weekend">' + tFallback('booking.cal_pick_next_weekend', 'Nächstes WE') + '</button>' +
      '<button class="cal-pick" data-pick="week" data-i18n="booking.cal_pick_week">' + tFallback('booking.cal_pick_week', '1 Woche') + '</button>' +
    '</div>' +
    '<div class="cal-nav">' +
      '<button class="cal-nav-btn cal-prev" data-i18n-aria="booking.cal_prev_month" aria-label="' + tFallback('booking.cal_prev_month', 'Vorheriger Monat') + '">\u2039</button>' +
      '<span class="cal-title"></span>' +
      '<button class="cal-nav-btn cal-next" data-i18n-aria="booking.cal_next_month" aria-label="' + tFallback('booking.cal_next_month', 'Nächster Monat') + '">\u203A</button>' +
    '</div>' +
    '<div class="cal-head">' + getDaysHead().map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>' +
    '<div class="cal-body"></div>' +
    '<div class="cal-foot"><span class="cal-info"></span></div>';
  div.setAttribute('role', 'dialog');
  document.body.appendChild(div);
  cal.el = div;

  // Tastatur (Befund 9): Escape schliesst und gibt den Fokus an das Datumsfeld zurueck.
  div.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closeCal();
    if (daterangeWrap) daterangeWrap.focus();
  });

  div.querySelector('.cal-prev').addEventListener('click', function (e) {
    e.stopPropagation();
    cal.month--;
    if (cal.month < 0) { cal.month = 11; cal.year--; }
    renderCal();
  });
  div.querySelector('.cal-next').addEventListener('click', function (e) {
    e.stopPropagation();
    cal.month++;
    if (cal.month > 11) { cal.month = 0; cal.year++; }
    renderCal();
  });

  div.querySelectorAll('.cal-pick').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      quickPick(this.dataset.pick);
    });
  });

  div.querySelector('.cal-body').addEventListener('click', function (e) {
    var btn = e.target.closest('button.cal-day');
    if (!btn || btn.classList.contains('disabled') || btn.classList.contains('empty')) return;
    e.preventDefault();
    e.stopPropagation();
    var d = parseInt(btn.dataset.day);
    pickDate(new Date(cal.year, cal.month, d, 12, 0, 0));
  });

  div.querySelector('.cal-body').addEventListener('mouseover', function (e) {
    var btn = e.target.closest('button.cal-day');
    if (!btn || btn.classList.contains('disabled') || btn.classList.contains('empty')) return;
    if (cal.selecting !== 'checkout') return;
    var d = parseInt(btn.dataset.day);
    var hDate = new Date(cal.year, cal.month, d, 12, 0, 0);
    if (cal.checkin && epoch(hDate) <= epoch(cal.checkin)) return;
    if (cal.hoverDate && epoch(cal.hoverDate) === epoch(hDate)) return;
    cal.hoverDate = hDate;
    updateRangeHighlight();
  });
  div.querySelector('.cal-body').addEventListener('mouseleave', function () {
    if (cal.hoverDate) {
      cal.hoverDate = null;
      updateRangeHighlight();
    }
  });

  document.addEventListener('click', function (e) {
    if (!cal.el || !cal.el.classList.contains('open')) return;
    if (cal.el.contains(e.target)) return;
    if (daterangeWrap && (e.target === daterangeWrap || daterangeWrap.contains(e.target))) return;
    closeCal();
  });

  window.addEventListener('scroll', function () {
    if (cal.el && cal.el.classList.contains('open') && cal.selecting) positionCal(cal.selecting);
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (cal.el && cal.el.classList.contains('open') && cal.selecting) positionCal(cal.selecting);
  });
}

function positionCal(mode) {
  if (!cal.el) return;
  var wrap = daterangeWrap;
  if (!wrap) return;
  var rect = wrap.getBoundingClientRect();
  var calW = 320;
  var calH = cal.el.offsetHeight || 400;
  // Center under the dates field
  var left = rect.left + (rect.width / 2) - (calW / 2);
  var top = rect.bottom + 10;
  // Keep within viewport
  if (left + calW > window.innerWidth - 16) left = window.innerWidth - calW - 16;
  if (left < 16) left = 16;
  if (top + calH > window.innerHeight - 16) top = rect.top - calH - 10;
  cal.el.style.left = left + 'px';
  cal.el.style.top = top + 'px';
}

function openCal(mode) {
  if (!cal.el) buildCalendar();
  cal.selecting = mode;
  var ref = mode === 'checkin' ? cal.checkin : (cal.checkout || cal.checkin);
  if (ref) { cal.month = ref.getMonth(); cal.year = ref.getFullYear(); }
  cal.el.setAttribute('aria-label', tFallback('booking.cal_dialog', 'Reisedaten wählen'));
  renderCal();
  positionCal(mode);
  cal.el.classList.add('open');
  if (daterangeWrap) daterangeWrap.setAttribute('aria-expanded', 'true');
}

function closeCal() {
  var hatteFokus = cal.el && cal.el.contains(document.activeElement);
  if (cal.el) cal.el.classList.remove('open');
  cal.hoverDate = null;
  if (daterangeWrap) daterangeWrap.setAttribute('aria-expanded', 'false');
  if (hatteFokus && daterangeWrap) daterangeWrap.focus();
}

// Ein eben geoeffnetes Popup nimmt den Fokus in Chrome erst nach dem naechsten Bild an
// (gemessen 17.12.2026: sofort nein, zwei Bilder spaeter ja).
function spaeterFokus(fn) {
  if (window.requestAnimationFrame) window.requestAnimationFrame(function () { window.requestAnimationFrame(fn); });
  else setTimeout(fn, 50);
}

// Mit der Tastatur geoeffnet: Fokus auf den gewaehlten Tag, sonst heute, sonst den ersten freien.
function fokusInsKalender() {
  if (!cal.el || !cal.el.classList.contains('open')) return;
  var ziel = cal.el.querySelector('.cal-day.selected') || cal.el.querySelector('.cal-day.today:not(.disabled)') ||
    cal.el.querySelector('button.cal-day:not(.disabled)');
  if (ziel) ziel.focus();
}

function pickDate(date) {
  var today = new Date(); today.setHours(0, 0, 0, 0);
  if (date < today) return;

  if (cal.selecting === 'checkin') {
    // Set check-in, clear checkout if it's before the new checkin
    cal.checkin = date;
    if (cal.checkout && epoch(cal.checkout) <= epoch(date)) cal.checkout = null;
    cal.selecting = 'checkout';
    syncInputs();
    renderCal();
  } else {
    // Checkout mode
    if (!cal.checkin || epoch(date) <= epoch(cal.checkin)) {
      // Clicked on or before checkin → treat as new checkin
      cal.checkin = date;
      cal.checkout = null;
      cal.selecting = 'checkout';
      syncInputs();
      renderCal();
    } else {
      // Valid checkout date → set it and close
      cal.checkout = date;
      syncInputs();
      closeCal();
    }
  }
}

function quickPick(type) {
  var today = new Date(); today.setHours(12, 0, 0, 0);
  var dow = today.getDay();
  if (type === 'tonight') {
    cal.checkin = new Date(today);
    cal.checkout = new Date(today.getTime() + 86400000);
  } else if (type === 'weekend') {
    var d2f = (5 - dow + 7) % 7;
    if (d2f === 0 && dow === 5) d2f = 0; else if (d2f === 0) d2f = 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 2 * 86400000);
  } else if (type === 'next-weekend') {
    var d2f = (5 - dow + 7) % 7; if (d2f <= 0) d2f += 7; d2f += 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 2 * 86400000);
  } else if (type === 'week') {
    var d2f = (5 - dow + 7) % 7; if (d2f < 2) d2f += 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 7 * 86400000);
  }
  syncInputs();
  closeCal();
}

function renderCal() {
  if (!cal.el) return;
  cal.el.querySelector('.cal-title').textContent = getMonthFull(cal.month) + ' ' + cal.year;
  var infoKey = cal.selecting === 'checkin' ? 'booking.calendar_select_checkin' : 'booking.calendar_select_checkout';
  var infoFallback = cal.selecting === 'checkin' ? 'Anreisedatum wählen' : 'Abreisedatum wählen';
  cal.el.querySelector('.cal-info').textContent = window.t ? window.t(infoKey) : infoFallback;

  var first = new Date(cal.year, cal.month, 1);
  var daysInMonth = new Date(cal.year, cal.month + 1, 0).getDate();
  var startDow = (first.getDay() + 6) % 7;
  var today = new Date(); today.setHours(0, 0, 0, 0);

  // Vorleser hoerten nur "1" bis "31" (Befund 9): jeder Tag traegt das volle Datum.
  var fokus = document.activeElement;
  var fokusTag = (fokus && fokus !== cal.el && cal.el.contains(fokus) && fokus.getAttribute) ? fokus.getAttribute('data-day') : null;
  var html = '';
  for (var i = 0; i < startDow; i++) html += '<span class="cal-day empty"></span>';

  for (var d = 1; d <= daysInMonth; d++) {
    var date = new Date(cal.year, cal.month, d, 12, 0, 0);
    var t = epoch(date);
    var cls = 'cal-day';
    // Only truly disable past dates — everything else is clickable
    if (date < today) {
      cls += ' disabled';
    }
    if (d === today.getDate() && cal.month === today.getMonth() && cal.year === today.getFullYear()) cls += ' today';
    if (cal.checkin && t === epoch(cal.checkin)) cls += ' selected';
    if (cal.checkout && t === epoch(cal.checkout)) cls += ' selected';
    var rangeEnd = cal.checkout || cal.hoverDate;
    if (cal.checkin && rangeEnd && t > epoch(cal.checkin) && t < epoch(rangeEnd)) cls += ' in-range';
    var name = date.toLocaleDateString(getLocaleTag(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    html += '<button type="button" class="' + cls + '" data-day="' + d + '" aria-label="' + name + '"' +
      (date < today ? ' aria-disabled="true"' : '') + (cls.indexOf(' selected') !== -1 ? ' aria-pressed="true"' : '') + '>' + d + '</button>';
  }
  cal.el.querySelector('.cal-body').innerHTML = html;
  if (fokusTag) {
    var wieder = cal.el.querySelector('button.cal-day[data-day="' + fokusTag + '"]');
    if (wieder) wieder.focus();
  }

  var prevBtn = cal.el.querySelector('.cal-prev');
  var now = new Date();
  prevBtn.style.opacity = (cal.year === now.getFullYear() && cal.month === now.getMonth()) ? '.2' : '';
  prevBtn.style.pointerEvents = (cal.year === now.getFullYear() && cal.month === now.getMonth()) ? 'none' : '';
}

function updateRangeHighlight() {
  if (!cal.el) return;
  var days = cal.el.querySelectorAll('.cal-day[data-day]');
  var rangeEnd = cal.checkout || cal.hoverDate;
  for (var i = 0; i < days.length; i++) {
    var d = parseInt(days[i].dataset.day);
    var t = epoch(new Date(cal.year, cal.month, d, 12, 0, 0));
    if (cal.checkin && rangeEnd && t > epoch(cal.checkin) && t < epoch(rangeEnd)) {
      days[i].classList.add('in-range');
    } else {
      days[i].classList.remove('in-range');
    }
  }
}

function syncInputs() {
  if (checkinEl) {
    checkinEl.dataset.date = cal.checkin ? toISO(cal.checkin) : '';
  }
  if (checkoutEl) {
    checkoutEl.dataset.date = cal.checkout ? toISO(cal.checkout) : '';
  }
  if (daterangeLabel) {
    if (cal.checkin && cal.checkout) {
      daterangeLabel.textContent = fmtDate(cal.checkin) + '  \u2192  ' + fmtDate(cal.checkout);
      daterangeLabel.classList.add('has-value');
    } else if (cal.checkin) {
      daterangeLabel.textContent = fmtDate(cal.checkin) + '  \u2192  ...';
      daterangeLabel.classList.add('has-value');
    } else {
      daterangeLabel.textContent = window.t ? window.t('booking_bar.set_dates') : 'Reisedaten festlegen';
      daterangeLabel.classList.remove('has-value');
    }
  }
  updateNightsBadge();
}

function updateNightsBadge() {
  if (!nightsBadge) return;
  if (cal.checkin && cal.checkout) {
    var nights = Math.round((epoch(cal.checkout) - epoch(cal.checkin)) / 86400000);
    if (nights > 0) {
      var nightLbl = nights === 1
        ? tFallback('booking.night', 'Nacht')
        : tFallback('booking.nights', 'Nächte');
      nightsBadge.textContent = nights + ' ' + nightLbl;
      nightsBadge.classList.add('visible');
      return;
    }
  }
  nightsBadge.classList.remove('visible');
}

// Attach date range click handler
if (daterangeWrap) {
  daterangeWrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (guestsDropdown && guestsDropdown.classList.contains('open')) guestsDropdown.classList.remove('open');
    if (cal.el && cal.el.classList.contains('open')) {
      closeCal();
      return;
    }
    // If only checkin is set, continue with checkout; otherwise start fresh with checkin
    var mode = (cal.checkin && !cal.checkout) ? 'checkout' : 'checkin';
    // If both dates are already set, reset and start fresh
    if (cal.checkin && cal.checkout) {
      cal.checkin = null;
      cal.checkout = null;
      syncInputs();
      mode = 'checkin';
    }
    openCal(mode);
  });
  // Tastatur (Befund 9): das Feld ist ein Knopf (index.html), Enter und Leertaste oeffnen.
  daterangeWrap.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    daterangeWrap.click();
    spaeterFokus(fokusInsKalender);
  });
}

// No smart defaults — start clean like chaletswiss.ch
buildCalendar();

// ========== GUESTS DROPDOWN (Adults + Children) ==========
var guestsWrap = document.getElementById('guestsWrap');
var guestsLabel = document.getElementById('guestsLabel');
var guestInput = document.getElementById('bb-guests');
var childInput = document.getElementById('bb-children');
var guestsDropdown = null;

function buildGuestsDropdown() {
  var div = document.createElement('div');
  div.id = 'guestsDropdown';
  div.className = 'guests-dropdown';
  div.setAttribute('role', 'dialog');
  div.innerHTML =
    '<div class="guests-row">' +
      '<span class="guests-row-label" data-i18n="booking_bar.adults">Erwachsene</span>' +
      '<div class="guests-stepper">' +
        '<button type="button" class="guests-step" id="adultMinus" data-i18n-aria="booking.guests_fewer_adults" aria-label="' + tFallback('booking.guests_fewer_adults', 'Weniger Erwachsene') + '">\u2212</button>' +
        '<span class="guests-count" id="adultCount" aria-live="polite">' + (parseInt(guestInput && guestInput.value) || 2) + '</span>' +
        '<button type="button" class="guests-step" id="adultPlus" data-i18n-aria="booking.guests_more_adults" aria-label="' + tFallback('booking.guests_more_adults', 'Mehr Erwachsene') + '">+</button>' +
      '</div>' +
    '</div>' +
    '<div class="guests-row">' +
      '<span class="guests-row-label" data-i18n="booking_bar.children">Kinder</span>' +
      '<div class="guests-stepper">' +
        '<button type="button" class="guests-step" id="childMinus" data-i18n-aria="booking.guests_fewer_children" aria-label="' + tFallback('booking.guests_fewer_children', 'Weniger Kinder') + '">\u2212</button>' +
        '<span class="guests-count" id="childCount" aria-live="polite">' + (parseInt(childInput && childInput.value) || 0) + '</span>' +
        '<button type="button" class="guests-step" id="childPlus" data-i18n-aria="booking.guests_more_children" aria-label="' + tFallback('booking.guests_more_children', 'Mehr Kinder') + '">+</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(div);
  guestsDropdown = div;

  // Apply translations to dropdown labels if loaded
  div.querySelectorAll('[data-i18n]').forEach(function (el) {
    var key = el.getAttribute('data-i18n');
    var val = window.t ? window.t(key) : null;
    if (val && val !== key) el.textContent = val;
  });

  // Update on language change
  document.addEventListener('languageChanged', function () {
    if (!guestsDropdown) return;
    guestsDropdown.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      var val = window.t ? window.t(key) : null;
      if (val && val !== key) el.textContent = val;
    });
    guestsDropdown.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-aria');
      var val = window.t ? window.t(key) : null;
      if (val && val !== key) el.setAttribute('aria-label', val);
    });
    updateGuestsLabel();
  });

  // Tastatur (Befund 9): Escape schliesst und gibt den Fokus an das Gaestefeld zurueck.
  div.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closeGuestsDropdown();
    if (guestsWrap) guestsWrap.focus();
  });

  div.querySelector('#adultMinus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('adults', -1); });
  div.querySelector('#adultPlus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('adults', 1); });
  div.querySelector('#childMinus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('children', -1); });
  div.querySelector('#childPlus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('children', 1); });

  document.addEventListener('click', function (e) {
    if (!guestsDropdown || !guestsDropdown.classList.contains('open')) return;
    if (guestsDropdown.contains(e.target)) return;
    if (guestsWrap && (e.target === guestsWrap || guestsWrap.contains(e.target))) return;
    closeGuestsDropdown();
  });

  window.addEventListener('scroll', function () {
    if (guestsDropdown && guestsDropdown.classList.contains('open')) positionGuestsDropdown();
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (guestsDropdown && guestsDropdown.classList.contains('open')) positionGuestsDropdown();
  });
}

// Immer mind. 1 Erwachsener; Kinder = Max - Erwachsene; Total <= Max.
function updateGuestCount(type, dir) {
  var MAX = MAX_GUESTS;
  var adults = parseInt(guestInput.value) || 1;
  var children = parseInt(childInput.value) || 0;
  if (type === 'adults') {
    var na = Math.max(1, Math.min(MAX, adults + dir));
    if (na + children > MAX) na = Math.max(1, MAX - children);
    guestInput.value = na;
    var el = document.getElementById('adultCount');
    if (el) el.textContent = na;
  } else {
    var nc = Math.max(0, Math.min(MAX - adults, children + dir));
    childInput.value = nc;
    var el = document.getElementById('childCount');
    if (el) el.textContent = nc;
  }
  updateGuestsLabel();
}

function updateGuestsLabel() {
  if (!guestsLabel) return;
  var adults = parseInt(guestInput.value) || 1;
  var children = parseInt(childInput.value) || 0;
  var label = adults + ' ' + (adults === 1 ? (window.t ? window.t('booking.adult_singular') : 'Erwachsener') : (window.t ? window.t('booking.adults_plural') : 'Erwachsene'));
  if (children > 0) {
    label += ', ' + children + ' ' + (children === 1 ? (window.t ? window.t('booking.child_singular') : 'Kind') : (window.t ? window.t('booking.children_plural') : 'Kinder'));
  }
  guestsLabel.textContent = label;
  guestsLabel.classList.add('has-value');
}

function positionGuestsDropdown() {
  if (!guestsDropdown || !guestsWrap) return;
  var rect = guestsWrap.getBoundingClientRect();
  var ddW = 260;
  var left = rect.left + (rect.width / 2) - (ddW / 2);
  var top = rect.bottom + 10;
  if (left + ddW > window.innerWidth - 16) left = window.innerWidth - ddW - 16;
  if (left < 16) left = 16;
  if (top + guestsDropdown.offsetHeight > window.innerHeight - 16) top = rect.top - guestsDropdown.offsetHeight - 10;
  guestsDropdown.style.left = left + 'px';
  guestsDropdown.style.top = top + 'px';
}

function openGuestsDropdown() {
  if (!guestsDropdown) buildGuestsDropdown();
  guestsDropdown.setAttribute('aria-label', tFallback('booking.guests_dialog', 'Gäste wählen'));
  positionGuestsDropdown();
  guestsDropdown.classList.add('open');
  if (guestsWrap) guestsWrap.setAttribute('aria-expanded', 'true');
}

function closeGuestsDropdown() {
  if (guestsDropdown) guestsDropdown.classList.remove('open');
  if (guestsWrap) guestsWrap.setAttribute('aria-expanded', 'false');
}

if (guestsWrap) {
  guestsWrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (cal.el && cal.el.classList.contains('open')) closeCal();
    if (guestsDropdown && guestsDropdown.classList.contains('open')) {
      closeGuestsDropdown();
    } else {
      openGuestsDropdown();
    }
  });
  guestsWrap.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    guestsWrap.click();
    spaeterFokus(function () {
      if (!guestsDropdown || !guestsDropdown.classList.contains('open')) return;
      var erster = guestsDropdown.querySelector('#adultMinus');
      if (erster) erster.focus();
    });
  });
}


function showValidation(el, msg) {
  if (!el) return;
  var existing = el.parentElement.querySelector('.validation-msg');
  if (existing) existing.remove();
  var span = document.createElement('span');
  span.className = 'validation-msg';
  span.textContent = msg;
  span.style.cssText = 'color:var(--color-error);font-size:.78rem;font-weight:500;margin-top:.25rem;display:block;';
  span.setAttribute('role', 'alert');
  el.parentElement.appendChild(span);
  el.style.borderColor = 'var(--color-error)';
  el.focus();
  el.addEventListener('input', function handler() {
    el.style.borderColor = '';
    var m = el.parentElement.querySelector('.validation-msg');
    if (m) m.remove();
    el.removeEventListener('input', handler);
  });
}

// Wake backend on idle
function wakeBackend() {
  fetch(API_BASE + '/health', { mode: 'cors' }).catch(function () {});
}
if ('requestIdleCallback' in window) {
  requestIdleCallback(wakeBackend);
} else {
  setTimeout(wakeBackend, 3000);
}

// Inline validation on blur
['guest-first', 'guest-last', 'guest-email'].forEach(function (id) {
  var field = document.getElementById(id);
  if (!field) return;
  field.addEventListener('blur', function () {
    var val = this.value.trim();
    var existing = this.parentElement.querySelector('.validation-msg');
    if (existing) existing.remove();
    this.style.borderColor = '';
    if (!val) {
      showValidation(this, window.t ? window.t('booking.validation_required') : 'Dieses Feld ist erforderlich.');
    } else if (id === 'guest-email' && !isValidEmail(val)) {
      showValidation(this, window.t ? window.t('booking.validation_valid_email') : 'Bitte geben Sie eine gültige E-Mail-Adresse ein.');
    } else {
      this.style.borderColor = 'var(--color-success)';
    }
  });
});

// Promo code
var applyPromoBtn = document.getElementById('applyPromoBtn');
if (applyPromoBtn) {
  applyPromoBtn.addEventListener('click', applyPromoCode);
}
var promoInput = document.getElementById('promoCodeInput');
if (promoInput) {
  promoInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); applyPromoCode(); }
  });
}

// Search button
if (searchBtn) {
  searchBtn.addEventListener('click', function () {
    var checkin = document.getElementById('bb-checkin');
    var checkout = document.getElementById('bb-checkout');
    var guests = document.getElementById('bb-guests');
    var childrenEl = document.getElementById('bb-children');
    var checkinVal = checkin ? (checkin.dataset.date || '') : '';
    var checkoutVal = checkout ? (checkout.dataset.date || '') : '';
    var guestsVal = guests ? guests.value : '2';
    var childrenVal = childrenEl ? childrenEl.value : '0';

    if (!checkinVal || !checkoutVal) {
      // Open calendar to let user pick dates
      if (daterangeWrap) daterangeWrap.click();
      return;
    }
    if (checkoutVal <= checkinVal) {
      cal.checkin = null; cal.checkout = null; syncInputs();
      if (daterangeWrap) daterangeWrap.click();
      return;
    }

    searchParams = {
      propertyId: PROPERTY_ID,
      arrival: checkinVal,
      departure: checkoutVal,
      adults: guestsVal,
      children: childrenVal,
    };
    gtmPush('search_availability', {
      location: 'Hotel Chalet Swiss',
      check_in: checkinVal,
      check_out: checkoutVal,
      guests: guestsVal,
      source: deepLink ? deepLink.source : null,
    });
    schrittMerken('angebote');
    fetchOffers();
  });
}

function showSkeletonCards() {
  if (!offersGrid) return;
  var html = '';
  for (var s = 0; s < 3; s++) {
    html += '<div class="skeleton-card" aria-hidden="true">';
    html += '<div class="skeleton skeleton-line w-40"></div>';
    html += '<div class="skeleton skeleton-line h-md w-60"></div>';
    html += '<div class="skeleton skeleton-line w-80"></div>';
    html += '<div class="skeleton skeleton-line h-lg w-40"></div>';
    html += '<div class="skeleton skeleton-line w-60"></div>';
    html += '<div class="skeleton skeleton-line h-btn w-100"></div>';
    html += '</div>';
  }
  offersGrid.innerHTML = html;
}

// Eine Suche zur Zeit (Befund 8, Stresstest 17.12.2026): ein Doppeltipp auf "Suchen" schickte
// zwei Abfragen, die der Server nacheinander abarbeitet; der Gast sah das Ergebnis spaeter.
// Solange eine Suche laeuft, ist der Knopf gesperrt, nach 20 s gibt ihn eine Sicherung frei.
// Kommt danach noch die Antwort einer aelteren Suche, wird sie verworfen.
var suchNr = 0;
var suchSperre = null;
function sucheSperren(an) {
  if (!searchBtn) return;
  clearTimeout(suchSperre);
  searchBtn.disabled = an;
  if (!an) { searchBtn.removeAttribute('aria-busy'); return; }
  searchBtn.setAttribute('aria-busy', 'true');
  suchSperre = setTimeout(function () { sucheSperren(false); }, 20000);
}

function fetchOffers() {
  if (!bookingSection || !offersGrid || !offersLoading) return;
  var nr = ++suchNr;
  sucheSperren(true);
  bookingSection.style.display = 'block';
  offersGrid.innerHTML = '';
  if (guestForm) guestForm.style.display = 'none';
  if (bookingStatus) bookingStatus.style.display = 'none';
  selectedOffer = null;
  angebotsAntwort = null;
  showSkeletonCards();

  var wiederholt = !!wieder;
  setTimeout(function () {
    if (wiederholt && selectedOffer) return;  // die Angaben stehen schon wieder da, dort bleibt der Gast
    bookingSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 100);

  var query = '';
  var keys = Object.keys(searchParams);
  for (var i = 0; i < keys.length; i++) {
    if (i > 0) query += '&';
    query += encodeURIComponent(keys[i]) + '=' + encodeURIComponent(searchParams[keys[i]]);
  }

  fetch(API_BASE + '/api/offers?' + query, { mode: 'cors' })
  .then(function (res) {
    if (!res.ok) {
      return res.json().then(function (errData) {
        throw new Error(errData.error || 'Failed to fetch offers (HTTP ' + res.status + ')');
      }).catch(function () {
        throw new Error('Failed to fetch offers (HTTP ' + res.status + ')');
      });
    }
    return res.json();
  })
  .then(function (data) {
    if (nr !== suchNr) return;
    sucheSperren(false);
    offersLoading.style.display = 'none';
    currentOffers = (data.offers || []).map(normalizeOffer);
    angebotsAntwort = data;
    gtmPush('view_offers', {
      location: 'Hotel Chalet Swiss',
      offer_count: currentOffers.length,
      source: deepLink ? deepLink.source : null,
    });
    if (currentOffers.length === 0) {
      offersGrid.innerHTML = microSoldOut('<div class="no-offers"><p>' + (window.t ? window.t('booking.no_offers') : 'Keine Verfügbarkeit für die gewählten Daten. Bitte versuchen Sie andere Daten.') + '</p></div>');
      return;
    }
    renderOffers(data);
  })
  .catch(function (err) {
    if (nr !== suchNr) return;
    sucheSperren(false);
    offersLoading.style.display = 'none';
    gtmPush('booking_error', { error_message: err.message || 'Unknown error', step: 'fetch_offers' });
    var msg = window.t ? window.t('booking.unable_to_check') : 'Verfügbarkeit kann momentan nicht geprüft werden.';
    if (err.message && err.message.indexOf('Failed to fetch') !== -1) {
      msg = window.t ? window.t('booking.server_waking') : 'Unser Buchungsserver startet gerade (~30 Sekunden beim ersten Laden). Bitte klicken Sie gleich nochmal auf "Suchen".';
    }

    var noOffersDiv = document.createElement('div');
    noOffersDiv.className = 'no-offers';
    noOffersDiv.setAttribute('role', 'alert');

    var msgP = document.createElement('p');
    msgP.textContent = msg;
    msgP.style.cssText = 'font-size:.95rem;color:var(--color-text);margin-bottom:.5rem;font-weight:500;';
    noOffersDiv.appendChild(msgP);

    var helpP = document.createElement('p');
    helpP.style.cssText = 'font-size:.82rem;color:var(--color-text-muted);margin-bottom:1rem;';
    helpP.textContent = window.t ? window.t('booking.error_help') : 'Bitte versuchen Sie es erneut oder kontaktieren Sie uns unter chaletswiss@amanthos.com';
    noOffersDiv.appendChild(helpP);

    var retryBtn = document.createElement('button');
    retryBtn.className = 'btn btn-accent';
    retryBtn.style.marginTop = '.5rem';
    retryBtn.innerHTML = (window.t ? window.t('booking.try_again') : 'Erneut versuchen');
    retryBtn.addEventListener('click', function () {
      var sb = document.getElementById('bookingSearchBtn');
      if (sb) sb.click();
    });
    noOffersDiv.appendChild(retryBtn);

    offersGrid.innerHTML = '';
    offersGrid.appendChild(noOffersDiv);
    console.error('Offers error:', err);
  });
}

// Guenstigstes zuoberst, bei gleichem Preis nach Zimmername, ohne Preis zuletzt. Sortiert wird nur
// die Anzeige: currentOffers behaelt seine Reihenfolge, data-index der Karten zeigt dorthin.
function byPrice(a, b) {
  var pa = (a.totalGrossAmount && a.totalGrossAmount.amount) || Infinity;
  var pb = (b.totalGrossAmount && b.totalGrossAmount.amount) || Infinity;
  if (pa !== pb) return pa < pb ? -1 : 1;
  return (a._displayUnitGroupName || a.unitGroupName || '').localeCompare(b._displayUnitGroupName || b.unitGroupName || '');
}

function renderOffers(data) {
  var html = microHotelOpen();
  var nights = data.nights || 1;

  var nightLabel = nights === 1 ? (window.t ? window.t('booking.night') : 'Nacht') : (window.t ? window.t('booking.nights') : 'Nächte');
  var adultLabel = data.adults == 1 ? (window.t ? window.t('booking.adult_singular') : 'Erwachsener') : (window.t ? window.t('booking.adults_plural') : 'Erwachsene');
  var childrenCount = parseInt(searchParams.children) || 0;
  var guestSummary = data.adults + ' ' + adultLabel;
  if (childrenCount > 0) {
    var childLabel = childrenCount === 1 ? (window.t ? window.t('booking.child_singular') : 'Kind') : (window.t ? window.t('booking.children_plural') : 'Kinder');
    guestSummary += ', ' + childrenCount + ' ' + childLabel;
  }

  html += '<div class="offers-summary">';
  html += '<div class="offers-summary-dates">' + escapeHtml(data.arrival) + ' &mdash; ' + escapeHtml(data.departure) + '</div>';
  html += '<div class="offers-summary-detail">' + nights + ' ' + nightLabel + ' &middot; ' + guestSummary + '</div>';
  html += '</div>';

  var refundable = currentOffers.filter(function (o) { return o.category === 'Refundable'; }).sort(byPrice);
  var nonRefundable = currentOffers.filter(function (o) { return o.category === 'Non-Refundable'; }).sort(byPrice);

  if (nonRefundable.length > 0) {
    html += '<h4 class="offers-category-title">' + (window.t ? window.t('booking.best_price_label') : 'Bester Preis') + '</h4>';
    html += '<div class="offers-grid-wrap">';
    nonRefundable.forEach(function (offer) {
      html += renderOfferCard(offer, 'non-refundable', currentOffers.indexOf(offer), true);
    });
    html += '</div>';
  }
  if (refundable.length > 0) {
    html += '<h4 class="offers-category-title">' + (window.t ? window.t('booking.flexible_label') : 'Flexibel') + '</h4>';
    html += '<div class="offers-grid-wrap">';
    refundable.forEach(function (offer) {
      html += renderOfferCard(offer, 'refundable', currentOffers.indexOf(offer), false);
    });
    html += '</div>';
  }

  offersGrid.innerHTML = html + '</div>';
  offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
    card.addEventListener('click', function () {
      var idx = parseInt(this.getAttribute('data-index'));
      selectOffer(idx);
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        var idx = parseInt(this.getAttribute('data-index'));
        selectOffer(idx);
      }
    });
  });
  // Ein Sprachwechsel schreibt die Liste neu; ohne das hier verliert eine
  // bereits getroffene Auswahl still ihre Markierung.
  var selIdx = currentOffers.indexOf(selectedOffer);
  if (selIdx !== -1) markSelectedCard(selIdx);
  applyDeepLinkAfterRender();
}

function markSelectedCard(index) {
  offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
    card.classList.toggle('selected', parseInt(card.getAttribute('data-index')) === index);
  });
}

// Storno-Bedingung aus Apaleo cancellationFee + Kategorie in lesbaren Text uebersetzen.
// Frueher zeigte die Karte nur "Bester Preis"/"Flexibel"; der Gast soll die konkrete
// Bedingung (inkl. Frist) sehen.
function formatPolicyDate(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var day = ('0' + d.getDate()).slice(-2);
  var mon = ('0' + (d.getMonth() + 1)).slice(-2);
  return day + '.' + mon + '.' + d.getFullYear();
}
function getCancellationPolicy(offer) {
  if (!offer) return { free: false, text: '' };
  if (offer.category === 'Non-Refundable') {
    return { free: false, text: tFallback('booking.policy_nonref', 'Nicht erstattbar, keine kostenlose Stornierung') };
  }
  var fee = offer.cancellationFee || {};
  var due = fee.dueDateTime ? formatPolicyDate(fee.dueDateTime) : '';
  if (due) {
    return { free: true, text: tFallback('booking.policy_free_until', 'Kostenlose Stornierung bis') + ' ' + due };
  }
  return { free: true, text: tFallback('booking.policy_free', 'Kostenlose Stornierung') };
}
function cancellationPolicyHtml(offer) {
  var pol = getCancellationPolicy(offer);
  if (!pol.text) return '';
  var icon = pol.free
    ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>'
    : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  return '<div class="offer-cancel-policy" style="font-size:.78rem;color:var(--color-text-muted);margin:.1rem 0 .4rem;display:flex;align-items:center;gap:.35rem;line-height:1.3;">'
    + icon + '<span>' + escapeHtml(pol.text) + '</span></div>';
}

function renderOfferCard(offer, categoryClass, index, isBestPrice) {
  var total = offer.totalGrossAmount || {};
  var perNight = offer.averagePerNight || {};
  var currency = 'CHF';
  var totalAmount = total.amount ? (Math.round(total.amount * 100) / 100).toFixed(2) : '\u2014';
  var perNightAmount = perNight.amount ? (Math.round(perNight.amount * 100) / 100).toFixed(2) : '\u2014';

  var unitName = offer._displayUnitGroupName || offer.unitGroupName || '';
  var html = '<div class="offer-card' + (isBestPrice ? ' best-price' : '') + '" data-index="' + index + '" tabindex="0" role="button" aria-label="' + escapeHtml(unitName) + '"' +
    ' itemprop="makesOffer" itemscope itemtype="https://schema.org/Offer https://schema.org/LodgingReservation">';
  html += microMeta('availability', 'https://schema.org/InStock') + microStay() + microPriceSpec(offer);
  html += '<div class="offer-card-top">';
  html += '<div class="offer-unit">' + escapeHtml(unitName || (window.t ? window.t('booking.room') : 'Zimmer')) + '</div>';
  html += '<span class="offer-category ' + categoryClass + '">' + (categoryClass === 'refundable' ? (window.t ? window.t('booking.flexible') : 'Flexibel') : (window.t ? window.t('booking.best_price_tag') : 'Bester Preis')) + '</span>';
  html += '</div>';
  var rateLabel = offer._displayName || offer.ratePlanName || '';
  html += '<div class="offer-rate-name">' + escapeHtml(rateLabel) + '</div>';
  if (offer._discountBadge) {
    html += '<div class="offer-discount-badge">' + escapeHtml(offer._discountBadge) + '</div>';
  }
  html += cancellationPolicyHtml(offer);
  html += '<div class="offer-bottom">';
  html += '<div>';
  html += '<div class="offer-pricing">';
  html += '<div class="offer-price">CHF ' + perNightAmount + ' <small>' + (window.t ? window.t('booking.per_night') : '/ Nacht') + '</small></div>';
  html += '<div class="offer-total">CHF ' + totalAmount + ' ' + (window.t ? window.t('booking.total') : 'total') + '</div>';
  var cardCityTax = getOfferCityTax(offer);
  if (cardCityTax > 0 && total.amount) {
    var cardBrutto = getOfferGross(offer);
    html += '<div class="offer-citytax" style="font-size:.74rem;color:var(--color-text-muted);margin-top:.2rem;">+ CHF ' + cardCityTax.toFixed(2) + ' ' + tFallback('booking.citytax', 'Kurtaxe') + '</div>';
    html += '<div class="offer-brutto" style="font-size:.85rem;font-weight:700;color:var(--color-primary);margin-top:.1rem;">CHF ' + cardBrutto.toFixed(2) + ' ' + tFallback('booking.summary_total', 'Gesamt') + '</div>';
  }
  html += '</div>';
  html += '<div class="offer-trust">';
  html += '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> ';
  html += (window.t ? window.t('booking.best_rate_guaranteed') : 'Bestpreis-Garantie');
  html += '</div>';
  html += '</div>';
  html += '<div class="offer-select-btn">' + (window.t ? window.t('booking.select') : 'Auswählen') + '</div>';
  html += '</div>';
  html += '</div>';
  return html;
}

function selectOffer(index) {
  selectedOffer = currentOffers[index];
  if (!selectedOffer || !guestForm) return;

  gtmPush('select_offer', {
    rate_name: selectedOffer.ratePlanName || '',
    category: selectedOffer.category || '',
    total_price: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.amount : 0,
    currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
    unit_type: selectedOffer.unitGroupName || ''
  });

  markSelectedCard(index);

  guestForm.style.display = 'block';
  if (bookingStatus) bookingStatus.style.display = 'none';

  appliedPromo = null;
  selectedUpsells = {};
  var promoMsg = document.getElementById('promoMessage');
  if (promoMsg) promoMsg.textContent = '';
  var promoInp = document.getElementById('promoCodeInput');
  if (promoInp) promoInp.value = '';
  updatePriceDisplay();
  renderUpsells();

  gtmPush('begin_checkout', {
    rate_name: selectedOffer.ratePlanName || '',
    total_price: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.amount : 0,
    currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
    extras_total: getUpsellTotal()
  });

  guestForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  schrittMerken('formular');
}

// Upsell rendering
function renderUpsells() {
  var grid = document.getElementById('upsellGrid');
  if (!grid) return;
  var html = '';
  UPSELL_ITEMS.forEach(function (item) {
    var name = window.t ? window.t(item.nameKey) : item.nameFallback;
    var desc = window.t ? window.t(item.descKey) : item.descFallback;
    if (name === item.nameKey) name = item.nameFallback;
    if (desc === item.descKey) desc = item.descFallback;
    html += '<div class="upsell-card" data-upsell-id="' + item.id + '" tabindex="0" role="checkbox" aria-checked="false">';
    html += '<span class="upsell-card-icon">' + item.icon + '</span>';
    html += '<div class="upsell-card-info">';
    html += '<div class="upsell-card-name">' + escapeHtml(name) + '</div>';
    html += '<div class="upsell-card-desc">' + escapeHtml(desc) + '</div>';
    html += '</div>';
    var priceCents = Math.round(item.price * 100);
    var priceLabel = 'CHF ' + (priceCents / 100).toFixed(2);
    if (item.perDay) priceLabel += ' / ' + (window.t ? window.t('booking.per_day') : 'Tag');
    html += '<span class="upsell-card-price">' + priceLabel + '</span>';
    html += '<div class="upsell-card-check"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg></div>';
    html += '</div>';
  });
  grid.innerHTML = html;

  grid.querySelectorAll('.upsell-card').forEach(function (card) {
    card.addEventListener('click', function () {
      var id = this.dataset.upsellId;
      if (selectedUpsells[id]) {
        delete selectedUpsells[id];
        this.classList.remove('selected');
        this.setAttribute('aria-checked', 'false');
      } else {
        var item = UPSELL_ITEMS.find(function (u) { return u.id === id; });
        if (item) {
          selectedUpsells[id] = item;
          this.classList.add('selected');
          this.setAttribute('aria-checked', 'true');
        }
      }
      updatePriceDisplay();
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); }
    });
  });
}

function getBookingNights() {
  if (!searchParams.arrival || !searchParams.departure) return 1;
  var d1 = new Date(searchParams.arrival + 'T00:00:00');
  var d2 = new Date(searchParams.departure + 'T00:00:00');
  var nights = Math.round((d2 - d1) / 86400000);
  return nights > 0 ? nights : 1;
}

function getUpsellTotal() {
  var totalCents = 0;
  var nights = getBookingNights();
  Object.keys(selectedUpsells).forEach(function (id) {
    var item = selectedUpsells[id];
    var priceCents = Math.round(item.price * 100);
    totalCents += item.perDay ? priceCents * nights : priceCents;
  });
  return totalCents / 100;
}

function getUpsellComment() {
  var items = [];
  var nights = getBookingNights();
  Object.keys(selectedUpsells).forEach(function (id) {
    var item = selectedUpsells[id];
    var priceCents = Math.round(item.price * 100);
    if (item.perDay && nights > 1) {
      var totalCents = priceCents * nights;
      items.push(item.nameFallback + ' (CHF ' + (priceCents / 100).toFixed(2) + ' x ' + nights + ' = CHF ' + (totalCents / 100).toFixed(2) + ')');
    } else {
      items.push(item.nameFallback + ' (CHF ' + (priceCents / 100).toFixed(2) + ')');
    }
  });
  return items.length > 0 ? ' | Add-ons: ' + items.join(', ') : '';
}

// Promo code functions — validated server-side
function applyPromoCode() {
  var input = document.getElementById('promoCodeInput');
  var msg = document.getElementById('promoMessage');
  if (!input || !msg) return;
  var code = input.value.trim().toUpperCase();
  if (!code) { msg.textContent = window.t ? window.t('booking.promo_enter') : 'Bitte geben Sie einen Promo-Code ein.'; msg.style.color = 'var(--color-error)'; return; }
  msg.textContent = window.t ? window.t('booking.promo_checking') : 'Wird geprüft...';
  msg.style.color = 'var(--color-text-muted)';
  fetch(API_BASE + '/api/validate-promo', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code: code, propertyId: PROPERTY_ID}),
    mode: 'cors',
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    if (data.valid) {
      appliedPromo = {code: code, discount: data.discount, label: data.label};
      if (data.fixedPrice != null) appliedPromo.fixedPrice = data.fixedPrice;
      msg.textContent = (window.t ? window.t('booking.promo_applied') : 'Promo-Code eingelöst!') + ' -' + data.label;
      msg.style.color = '#059669';
      gtmPush('promo_code_applied', { promo_code: code, discount: data.label });
    } else {
      appliedPromo = null;
      msg.textContent = window.t ? window.t('booking.promo_invalid') : 'Ungültiger Promo-Code.';
      msg.style.color = 'var(--color-error)';
    }
    updatePriceDisplay();
  })
  .catch(function() {
    msg.textContent = window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.';
    msg.style.color = 'var(--color-error)';
  });
}

function getDiscountedTotal() {
  if (!selectedOffer || !selectedOffer.totalGrossAmount || !appliedPromo) return null;
  var totalCents;
  if (appliedPromo.fixedPrice != null) {
    totalCents = Math.round(appliedPromo.fixedPrice * 100);
  } else {
    totalCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
    totalCents = Math.round(totalCents * (1 - appliedPromo.discount));
  }
  return { amount: totalCents / 100, currency: selectedOffer.totalGrossAmount.currency };
}

// Compute the cents breakdown for the selected offer. Promo applies to
// room + add-ons only; the city tax (Kurtaxe) is a tax and is never discounted.
function getPriceBreakdown() {
  if (!selectedOffer || !selectedOffer.totalGrossAmount) return null;
  var roomCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
  var upsellCents = Math.round(getUpsellTotal() * 100);
  var cityTaxCents = Math.round(getCityTaxTotal() * 100);
  var promoCents = 0;
  if (appliedPromo) {
    if (appliedPromo.fixedPrice != null) {
      promoCents = (roomCents + upsellCents) - Math.round(appliedPromo.fixedPrice * 100);
    } else {
      promoCents = Math.round((roomCents + upsellCents) * appliedPromo.discount);
    }
    if (promoCents < 0) promoCents = 0;
  }
  var roomUpsellNet = (roomCents + upsellCents) - promoCents;
  return {
    currency: selectedOffer.totalGrossAmount.currency || 'CHF',
    roomCents: roomCents,
    upsellCents: upsellCents,
    cityTaxCents: cityTaxCents,
    promoCents: promoCents,
    roomUpsellNet: roomUpsellNet,         // what the room+add-ons cost after promo
    totalCents: roomUpsellNet + cityTaxCents,  // brutto grand total
  };
}

function updatePriceDisplay() {
  var box = document.getElementById('priceSummary');
  var b = getPriceBreakdown();
  if (!box || !b) { if (box) { box.style.display = 'none'; box.innerHTML = ''; } updatePayHint(); return; }
  var cur = b.currency;
  function line(label, cents, opts) {
    opts = opts || {};
    var color = opts.muted ? 'var(--color-text-muted)' : 'var(--color-text)';
    var weight = opts.big ? '700' : (opts.muted ? '400' : '500');
    var size = opts.big ? '1.05rem' : '.9rem';
    var sign = opts.negative ? '− ' : '';
    return '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:.18rem 0;color:' + color + ';font-size:' + size + ';font-weight:' + weight + ';">' +
      '<span>' + label + '</span><span>' + sign + cur + ' ' + (Math.abs(cents) / 100).toFixed(2) + '</span></div>';
  }
  var html = '';
  html += line(tFallback('booking.summary_room', 'Zimmer'), b.roomCents, {});
  if (b.upsellCents > 0) html += line(tFallback('booking.summary_addons', 'Add-ons'), b.upsellCents, { muted: true });
  if (b.promoCents > 0) html += line((appliedPromo && appliedPromo.label ? appliedPromo.label + ' ' : '') + tFallback('booking.summary_discount', 'Rabatt'), b.promoCents, { muted: true, negative: true });
  if (b.cityTaxCents > 0) html += line(tFallback('booking.citytax', 'Kurtaxe'), b.cityTaxCents, { muted: true });
  html += '<div style="border-top:1px solid var(--color-border,#e5e5e5);margin:.4rem 0;"></div>';
  html += line(tFallback('booking.summary_total', 'Gesamtbetrag'), b.totalCents, { big: true });
  if (b.cityTaxCents > 0) {
    html += '<div style="font-size:.72rem;color:var(--color-text-muted);margin-top:.3rem;">' + tFallback('booking.citytax_note', 'inkl. Kurtaxe, wird mit der Zahlung bezahlt') + '</div>';
  }
  box.innerHTML = html;
  box.style.display = 'block';
  updatePayHint();
}

// Letzter Knopf und Zeile darueber (V1, wie hotel-mulin-website PR 66): der Gast soll vor
// dem Klick wissen, dass jetzt die Zahlung folgt, was sie kostet (derselbe Gesamtbetrag wie
// in der Preisuebersicht, mit Kurtaxe) und wann die Reservierung ohne Zahlung verfaellt.
// Die Frist kommt aus js/zahlung.js, die Stornofrist aus dem Angebot.
var CONFIRM_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> ';
function confirmBtnHtml() {
  var b = getPriceBreakdown();
  if (!b || b.totalCents <= 0) return CONFIRM_ICON + escapeHtml(tFallback('booking.confirm_reservation', 'Reservierung bestätigen'));
  // Geschuetzte Leerzeichen (wie die Preisuebersicht): am Handy bricht der Knopf nach dem
  // Punkt um, nie zwischen Waehrung und Betrag.
  return CONFIRM_ICON + escapeHtml(tFallback('booking.pay_continue', 'Weiter zur Zahlung') + '\u00a0· ' + b.currency + '\u00a0' + (b.totalCents / 100).toFixed(2));
}
// Zahlung in der eigenen Seite (js/zahlung-drin.js): das Modul entscheidet allein, aus der
// Angebotsantwort. Fehlen das Modul, die Werte des Hauses oder das Feld, laeuft alles ueber
// den Zahlungslink.
function zahlungDrin() {
  return !!window.amZahlungDrin && !!window.amZahlungDrinHaus && window.amZahlungDrin.moeglich(angebotsAntwort);
}
function seitenSprache() {
  return String((window.getLang && window.getLang()) || document.documentElement.lang || '').slice(0, 2) === 'de' ? 'de' : 'en';
}
var PAY_HINT_DRIN = {
  de: 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ihre Buchung entsteht erst mit der erfolgreichen Zahlung.',
  en: 'You pay the full amount by card or Twint now. Your booking is only made once the payment has gone through.'
};
function payHintText() {
  var b = getPriceBreakdown();
  if (!b || b.totalCents <= 0) return '';
  var drin = zahlungDrin();
  var frist = (window.amZahlung && window.amZahlung.FRIST_MIN) || 90;
  var text = drin ? PAY_HINT_DRIN[seitenSprache()] : tFallback('booking.pay_hint', 'Sie bezahlen jetzt den vollen Betrag per Karte. Ohne Zahlung verfällt die Reservierung nach {frist} Minuten.').replace('{frist}', String(frist));
  var fee = selectedOffer.cancellationFee || {};
  var due = selectedOffer.category !== 'Non-Refundable' && fee.dueDateTime ? formatPolicyDate(fee.dueDateTime) : '';
  if (due) text += ' ' + tFallback('booking.pay_hint_free_until', 'Kostenlose Stornierung bis {datum}.').replace('{datum}', due);
  if (!drin) text += ' ' + tFallback('booking.pay_hint_language', 'Die Zahlungsseite erscheint in der Sprache Ihres Browsers, Sie können sie dort umstellen.');
  return text;
}
function updatePayHint() {
  var hint = document.getElementById('payHint');
  if (hint) {
    var text = payHintText();
    hint.textContent = text;
    hint.hidden = !text;
  }
  if (confirmBtn && !confirmBtn.disabled) confirmBtn.innerHTML = confirmBtnHtml();
}
document.addEventListener('languageChanged', function () {
  try { updatePayHint(); } catch (e) { /* nie die Seite brechen */ }
});

// Confirm booking
if (confirmBtn) {
  confirmBtn.addEventListener('click', function () {
    if (!selectedOffer) return;
    var firstName = document.getElementById('guest-first').value.trim();
    var lastName = document.getElementById('guest-last').value.trim();
    var email = document.getElementById('guest-email').value.trim();
    var phone = document.getElementById('guest-phone').value.trim();

    if (!firstName || !lastName || !email) {
      showStatus('error', window.t ? window.t('booking.validation_fill_required') : 'Bitte füllen Sie alle Pflichtfelder aus (Vorname, Nachname, E-Mail).');
      return;
    }
    if (!isValidEmail(email)) {
      showStatus('error', window.t ? window.t('booking.validation_valid_email') : 'Bitte geben Sie eine gültige E-Mail-Adresse ein.');
      return;
    }

    gtmPush('submit_booking', {
      location: 'Hotel Chalet Swiss',
      rate_name: selectedOffer.ratePlanName || '',
      promo_code: appliedPromo ? appliedPromo.code : '',
    });

    var roomCents = selectedOffer.totalGrossAmount ? Math.round(selectedOffer.totalGrossAmount.amount * 100) : 0;

    var commentParts = ['Booked via chaletswiss.ch'];
    if (appliedPromo) commentParts.push('Promo: ' + appliedPromo.code + ' (' + appliedPromo.label + ' off)');
    commentParts.push(getUpsellComment());

    // Build structured upsell list for folio charges
    var upsellsList = [];
    var bookingNights = getBookingNights();
    Object.keys(selectedUpsells).forEach(function (id) {
      var item = selectedUpsells[id];
      var priceCents = Math.round(item.price * 100);
      var totalCents = item.perDay ? priceCents * bookingNights : priceCents;
      upsellsList.push({ id: item.id, name: item.nameFallback, price: totalCents / 100, unitPrice: item.price, perDay: !!item.perDay, nights: item.perDay ? bookingNights : 1 });
    });

    var upsellCents = Math.round(getUpsellTotal() * 100);
    var fullCents = roomCents + upsellCents;
    if (appliedPromo) {
      if (appliedPromo.fixedPrice != null) {
        fullCents = Math.round(appliedPromo.fixedPrice * 100);
      } else {
        fullCents = Math.round(fullCents * (1 - appliedPromo.discount));
      }
    }

    var payload = {
      propertyId: PROPERTY_ID,
      ratePlanId: selectedOffer.ratePlanId,
      arrival: searchParams.arrival,
      departure: searchParams.departure,
      adults: parseInt(searchParams.adults),
      children: parseInt(searchParams.children) || 0,
      totalAmount: fullCents / 100,
      cityTax: getCityTaxTotal(),
      upsells: upsellsList,
      currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
      booker: {
        firstName: firstName,
        lastName: lastName,
        email: email,
        phone: phone,
      },
      comment: commentParts.join(' | ').replace(/\| $/,'').trim(),
    };

    // Quelle und Kampagne aus dem Deep Link (K3): Kampagnenbezeichner ohne
    // Personenbezug, gehen ohne Consent mit. Ohne Deep Link fehlen beide.
    if (deepLink && deepLink.source) payload.bookingSource = deepLink.source;
    if (deepLink && deepLink.campaign) payload.campaign = deepLink.campaign;

    // Klick-IDs mitschicken, damit der Server die Buchung der Anzeige

    // zuordnen kann. Ohne Einwilligung liefert tracking() null und das

    // Feld entfaellt — der Server sieht dann nichts und tut nichts.

    try {

      var klickIds = window.amMeta && window.amMeta.tracking();

      if (klickIds) { payload.tracking = klickIds; }

    } catch (e) { /* nie die Buchung brechen */ }


    // Der Weg ueber den Zahlungslink: erst reservieren, dann zur Zahlungsseite.
    function buchen() {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = '<span class="spinner-inline"></span> ' + (window.t ? window.t('booking.processing') : 'Wird verarbeitet...');
      // Show progress updates
      var progressMsgs = [
        window.t ? window.t('booking.processing') : 'Reservierung wird erstellt...',
        'Zahlungslink wird generiert...',
        'Fast fertig...'
      ];
      var progressIdx = 0;
      var progressTimer = setInterval(function () {
        progressIdx++;
        if (progressIdx < progressMsgs.length) {
          confirmBtn.innerHTML = '<span class="spinner-inline"></span> ' + progressMsgs[progressIdx];
        }
      }, 5000);

      fetch(API_BASE + '/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
      })
      .then(function (res) {
        return res.json().then(function (data) {
          if (data && typeof data === 'object' && !res.ok) data.httpStatus = res.status;
          return data;
        });
      })
      .then(function (data) {
        clearInterval(progressTimer);
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = confirmBtnHtml();

        if (data.success) {
          var finalTotal = fullCents / 100;
          // Aus den bestaetigten Daten (Bauplan kauf-nach-zahlung, K7): total_price
          // und currency werden hier auf data gemerkt, damit payment_completed
          // spaeter denselben Betrag traegt, ohne ihn neu zu berechnen.
          data.total_price = finalTotal;
          data.currency = selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF';
          data.gebucht_am = new Date().getTime();
          gtmPush('booking_confirmed', {
            booking_id: data.confirmationId || '',
            reservation_id: data.reservationId || '',
            total_price: finalTotal,
            currency: data.currency,
            promo_code: appliedPromo ? appliedPromo.code : '',
            source: deepLink ? deepLink.source : null,
          });

          guestForm.querySelector('.form-grid').style.display = 'none';
          guestForm.querySelector('.form-actions').style.display = 'none';
          var promoSection = guestForm.querySelector('.promo-code-section');
          if (promoSection) promoSection.style.display = 'none';

          if (data.paymentRequired === false) {
            showFreeBookingConfirmation(data.confirmationId, email);
          } else if (data.paymentLink) {
            goToPayment(data.paymentLink, email, data);
          } else {
            showPaymentRetry(data.confirmationId, email, data);
          }
        } else {
          gtmPush('booking_error', { error_message: data.error || 'Booking failed', step: 'confirm_booking' });
          showStatus('error', buchungsFehlerText(data));
        }
      })
      .catch(function (err) {
        clearInterval(progressTimer);
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = confirmBtnHtml();
        showStatus('error', window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.');
        console.error('Booking error:', err);
      });
    }

    if (!zahlungDrin()) { buchen(); return; }
    // In der Seite bezahlen: gebucht wird erst nach der Zahlung, der Server vergleicht die
    // gezeigte Summe mit seiner eigenen. buchen() kommt hoechstens einmal und nur, solange
    // kein Zahlversuch hinausging.
    drinGestartet = true;
    angabenMerken([firstName, lastName, email, phone]);
    window.amZahlungDrin.starten({
      behaelter: document.body, body: payload, anzeige: getPriceBreakdown().totalCents,
      sprache: seitenSprache(), seite: 'start', rueckfall: buchen
    });
  });
}

// Zurueck-Taste (Befund 7, Stresstest 17.12.2026): ohne Eintrag im Verlauf fuehrte "Zurueck"
// nach der Angebotswahl von der Seite weg, "Vor" lud sie neu, Daten und Auswahl waren weg.
// Suche und Angebotswahl legen je einen Eintrag an (gleiche Adresse, nur der Zustand).
// "Zurueck" fuehrt vom Formular zu den Angeboten und von dort zur Suchleiste, "Vor" wieder
// hin; das Formular wird dabei nur ein- und ausgeblendet, Eingaben und Extras bleiben.
var SCHRITT = 'amBuchungSchritt';

function schrittMerken(schritt) {
  try {
    var jetzt = window.history.state;
    if (jetzt && jetzt[SCHRITT] === schritt) return;
    var zustand = {};
    zustand[SCHRITT] = schritt;
    window.history.pushState(zustand, '');
  } catch (e) {}
}

// Laeuft die Buchung oder ist sie angelegt (Formular weg, Zahlschritt sichtbar), bleibt alles stehen.
function buchungUnterwegs() {
  if (confirmBtn && confirmBtn.disabled) return true;
  var aktionen = guestForm && guestForm.querySelector('.form-actions');
  return !!(aktionen && aktionen.style.display === 'none');
}

function schrittZeigen(schritt) {
  if (!guestForm || buchungUnterwegs()) return;
  if (schritt === 'formular' && selectedOffer && currentOffers.indexOf(selectedOffer) !== -1) {
    guestForm.style.display = 'block';
    guestForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (schritt === 'angebote' || schritt === 'formular') {
    guestForm.style.display = 'none';
    if (bookingSection && bookingSection.style.display === 'block') bookingSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  // Eintrag von vor der ersten Suche: zur Suchleiste oben, die Angebote bleiben darunter stehen.
  if (window.location.hash) return;
  guestForm.style.display = 'none';
  // Der Kopf (#hero) ist sticky, scrollIntoView hielte ihn fuer sichtbar und taete nichts.
  if (window.scrollTo) window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.addEventListener('popstate', function (e) {
  schrittZeigen(e && e.state ? e.state[SCHRITT] : null);
});

// Cancel button
if (cancelBtn) {
  cancelBtn.addEventListener('click', function () {
    if (guestForm) guestForm.style.display = 'none';
    selectedOffer = null;
    if (offersGrid) {
      offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
        card.classList.remove('selected');
      });
    }
  });
}

// Der Server antwortet englisch und ohne Fehlercode (Befund 12): auf einer deutschen Seite stand
// dann Englisch. Gezeigt wird ein uebersetzter Text nach HTTP-Status; der Wortlaut des Servers
// geht weiter nur in die Messung (booking_error).
function buchungsFehlerText(data) {
  var status = data && data.httpStatus;
  if (status === 409) return tFallback('booking.error_rate_gone', 'Dieses Angebot ist online nicht mehr buchbar. Bitte suchen Sie erneut oder kontaktieren Sie uns unter chaletswiss@amanthos.com.');
  if (status === 429) return tFallback('booking.error_busy', 'Online-Buchung ist gerade nicht möglich. Bitte versuchen Sie es in einigen Minuten erneut oder kontaktieren Sie uns unter chaletswiss@amanthos.com.');
  return tFallback('booking.error_booking_failed', 'Buchung fehlgeschlagen. Bitte versuchen Sie es erneut oder kontaktieren Sie uns.');
}

function showStatus(type, message) {
  if (!bookingStatus) return;
  bookingStatus.className = 'booking-status ' + type;
  bookingStatus.textContent = message;
  bookingStatus.style.display = 'block';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeHtml(str) {
  if (!str) return '';
  var div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function getOrCreatePaymentSection() {
  var paymentSection = document.getElementById('paymentStep');
  if (!paymentSection) {
    paymentSection = document.createElement('div');
    paymentSection.id = 'paymentStep';
    paymentSection.className = 'payment-step';
    guestForm.appendChild(paymentSection);
  }
  return paymentSection;
}

function showFreeBookingConfirmation(confirmationId, email) {
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentSection = getOrCreatePaymentSection();
  var html = '';
  html += '<div class="payment-step-success" style="border-left:4px solid #059669;background:#ECFDF5;">';
  html += '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
  html += '<div>';
  html += '<h4 style="color:#065F46;">' + (window.t ? window.t('booking.confirmed_title') : 'Buchung bestätigt') + ' — ' + escapeHtml(confirmationId) + '</h4>';
  html += '<p style="font-size:.82rem;color:#059669;margin-top:.25rem;">' + escapeHtml(email) + '</p>';
  html += '</div>';
  html += '</div>';
  html += '<div class="payment-step-action" style="text-align:center;padding:1.5rem;">';
  html += '<p style="font-weight:500;color:var(--color-text);margin-bottom:.75rem;">' + (window.t ? window.t('booking.promo_covers_full') : 'Ihr Promo-Code deckt den vollen Betrag. Ihre Reservierung ist bestätigt!') + '</p>';
  html += '<p style="font-size:.85rem;color:var(--color-text-muted);">' + (window.t ? window.t('booking.confirmation_email') : 'Eine Bestätigungsmail wird an') + ' <strong>' + escapeHtml(email) + '</strong> ' + (window.t ? window.t('booking.sent') : 'gesendet.') + '</p>';
  html += '</div>';
  paymentSection.innerHTML = html;
  paymentSection.style.display = 'block';
  paymentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetBookingFlow() {
  selectedOffer = null;
  currentOffers = [];
  appliedPromo = null;
  selectedUpsells = {};
  if (guestForm) guestForm.style.display = 'none';
  if (offersGrid) offersGrid.innerHTML = '';
  if (bookingSection) bookingSection.style.display = 'none';
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentStep = document.getElementById('paymentStep');
  if (paymentStep) paymentStep.remove();
  if (guestForm) {
    var formGrid = guestForm.querySelector('.form-grid');
    if (formGrid) formGrid.style.display = '';
    var formActions = guestForm.querySelector('.form-actions');
    if (formActions) formActions.style.display = '';
    var promoSec = guestForm.querySelector('.promo-code-section');
    if (promoSec) promoSec.style.display = '';
  }
  var formFields = guestForm ? guestForm.querySelectorAll('input, select, textarea') : [];
  for (var i = 0; i < formFields.length; i++) {
    if (formFields[i].type === 'checkbox') formFields[i].checked = false;
    else formFields[i].value = '';
  }
  var bb = document.getElementById('bookingBar');
  if (bb) bb.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

var zurZahlung = false;   // diese Seite hat gebucht, die Maske liegt halb ausgefuellt da

// Nach dem Schliessen des Standes. Wer erst gerade auf die Seite kam, etwa ueber den Link der
// Stornomail mit vorausgewaehlten Daten, behaelt seine Suche.
function nachZahlung() {
  if (!zurZahlung) return;
  zurZahlung = false;
  resetBookingFlow();
}

// Direkt zur Zahlung, im selben Tab (js/zahlung.js). Ohne brauchbaren Link bleibt der
// Knopf, der einen neuen Link anfordert.
function goToPayment(paymentLink, email, bookingData) {
  gtmPush('payment_initiated', { booking_id: bookingData.confirmationId });
  zurZahlung = true;
  // Fehlt das Modul (nicht geladen, alte Seite im Zwischenspeicher), geht die Zahlung vor.
  if (!window.amZahlung && /^https:\/\//.test(paymentLink || '')) {
    window.location.assign(paymentLink);
    return;
  }
  var gestartet = window.amZahlung && window.amZahlung.starten({
    res: bookingData.reservationId || '',
    buchung: bookingData.confirmationId || '',
    haus: PROPERTY_ID,
    link: paymentLink,
    betrag: bookingData.total_price,
    waehrung: bookingData.currency,
    zeit: bookingData.gebucht_am
  });
  if (!gestartet) showPaymentRetry(bookingData.confirmationId, email, bookingData);
}

function showPaymentRetry(confirmationId, email, bookingData) {
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentSection = getOrCreatePaymentSection();

  var totalText = '';
  var pb = getPriceBreakdown();
  if (pb) {
    totalText = pb.currency + ' ' + (pb.totalCents / 100).toFixed(2);
  }

  var html = '';
  html += '<div class="payment-step-success" style="border-left:4px solid #F59E0B;background:#FFFBEB;">';
  html += '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  html += '<div>';
  html += '<h4 style="color:#92400E;">' + (window.t ? window.t('booking.reservation_created') : 'Reservierung erstellt') + ' — ' + escapeHtml(confirmationId) + '</h4>';
  html += '<p style="font-size:.82rem;color:#DC2626;font-weight:600;margin-top:.25rem;">' + (window.t ? window.t('booking.payment_link_expired') : 'Zahlungslink konnte nicht erstellt werden. Bitte versuchen Sie es erneut.') + '</p>';
  html += '</div>';
  html += '</div>';

  html += '<div class="payment-step-action">';
  html += '<p style="font-weight:500;color:var(--color-text);margin-bottom:.75rem;">' + (window.t ? window.t('booking.payment_instruction') : 'Die Zahlung ist erforderlich, um Ihre Reservierung zu bestätigen.') + '</p>';
  if (totalText) {
    html += '<p style="font-size:1.8rem;font-weight:800;color:var(--color-primary);font-family:var(--font-heading);margin:.75rem 0;">' + escapeHtml(totalText) + '</p>';
  }
  html += '<button id="retryPaymentBtn" class="btn btn-accent btn-lg payment-btn">' + (window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen') + '</button>';
  html += '<p style="font-size:.8rem;color:var(--color-text-muted);margin-top:1rem;">' + (window.t ? window.t('booking.or_contact') : 'Oder kontaktieren Sie uns:') + ' <a href="mailto:chaletswiss@amanthos.com" style="color:var(--color-accent);">chaletswiss@amanthos.com</a></p>';
  html += '</div>';

  paymentSection.innerHTML = html;
  paymentSection.style.display = 'block';
  paymentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });

  var retryBtn = document.getElementById('retryPaymentBtn');
  if (retryBtn) {
    retryBtn.addEventListener('click', function () {
      retryBtn.disabled = true;
      retryBtn.textContent = window.t ? window.t('booking.processing') : 'Wird verarbeitet...';

      var retryPayload = {
        bookingId: bookingData.confirmationId,
        reservationId: bookingData.reservationId || '',
        propertyId: PROPERTY_ID,
        email: email,
        totalAmount: (function () {
          if (!selectedOffer || !selectedOffer.totalGrossAmount) return 0;
          var roomCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
          var upsellCents = Math.round(getUpsellTotal() * 100);
          var fullCents = roomCents + upsellCents;
          if (appliedPromo) {
            if (appliedPromo.fixedPrice != null) { fullCents = Math.round(appliedPromo.fixedPrice * 100); }
            else { fullCents = Math.round(fullCents * (1 - appliedPromo.discount)); }
          }
          return fullCents / 100;
        })(),
        currency: selectedOffer && selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
      };

      fetch(API_BASE + '/api/payment-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retryPayload),
        mode: 'cors',
      })
      .then(function (res) { return res.json(); })
      .then(function (linkData) {
        if (linkData.paymentLink) {
          goToPayment(linkData.paymentLink, email, bookingData);
        } else {
          retryBtn.disabled = false;
          retryBtn.textContent = window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen';
          showStatus('error', linkData.error || (window.t ? window.t('booking.payment_link_expired') : 'Zahlungslink konnte nicht erstellt werden.'));
        }
      })
      .catch(function () {
        retryBtn.disabled = false;
        retryBtn.textContent = window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen';
        showStatus('error', window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.');
      });
    });
  }
}

// ===== DEEP LINK (K1b) =====
// Ohne js/deeplink.js ist das hier inert: window.amDeepLink fehlt, das Ereignis
// kommt nie. Den Script-Tag setzt erst die Verdrahtung.
var deepLink = null;
var deepLinkPreselectDone = false;
var deepLinkMismatchDone = false;

function deepLinkConfig() {
  var props = {};
  props[PROPERTY_ID] = MAX_GUESTS;
  return { today: new Date(), properties: props, langs: ['de', 'en'], defaultProperty: PROPERTY_ID };
}

function isoToDate(iso) {
  var p = (iso || '').split('-');
  return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
}

// Vergleich von room und rate: case-insensitiv, mit oder ohne Property-Praefix.
function stripPropertyPrefix(v) {
  var s = (v === null || v === undefined) ? '' : v.toString().trim().toUpperCase();
  var prefix = PROPERTY_ID + '-';
  return s.indexOf(prefix) === 0 ? s.slice(prefix.length) : s;
}
function codeMatches(want, value) {
  return !!value && stripPropertyPrefix(want) === stripPropertyPrefix(value);
}

function findPreselectIndex(pre) {
  for (var i = 0; i < currentOffers.length; i++) {
    var o = currentOffers[i];
    if (pre.room && !codeMatches(pre.room, o.unitGroupId)) continue;
    if (pre.rate && !codeMatches(pre.rate, o.ratePlanCode) && !codeMatches(pre.rate, o.ratePlanId)) continue;
    return i;
  }
  return -1;
}

var GAST_FELDER = ['guest-first', 'guest-last', 'guest-email', 'guest-phone'];

function angabenMerken(gast) {
  try {
    var felder = {};
    GAST_FELDER.forEach(function (id, i) { felder[id] = gast[i]; });
    var suche = ['arrival', 'departure', 'adults', 'children'].map(function (k) { return k + '=' + encodeURIComponent(searchParams[k]); });
    suche.push('room=' + encodeURIComponent(selectedOffer.unitGroupId), 'rate=' + encodeURIComponent(selectedOffer.ratePlanId));
    window.amZahlungAngaben.merken('start', {
      suche: '?' + suche.concat(window.amZahlungAngaben.kampagne(lande) || []).join('&'),
      extras: Object.keys(selectedUpsells), code: appliedPromo ? appliedPromo.code : ''
    }, felder);
  } catch (e) { /* ohne Merken zahlen */ }
}

// Einmal je Seitenaufruf. Der Promo-Code wird neu geprueft.
function angabenEinsetzen() {
  var a = wieder.auswahl, gast = wieder.gast;
  wieder = null;
  GAST_FELDER.forEach(function (id) {
    var feld = document.getElementById(id);
    if (feld && typeof gast[id] === 'string') feld.value = gast[id];
  });
  if (!selectedOffer) return;
  UPSELL_ITEMS.forEach(function (u) { if ((a.extras || []).indexOf(u.id) >= 0) selectedUpsells[u.id] = u; });
  renderUpsells();
  updatePriceDisplay();
  var promo = document.getElementById('promoCodeInput');
  if (a.code && promo) { promo.value = a.code; applyPromoCode(); }
  (guestForm.querySelector('.form-grid') || guestForm).scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Abweichung zwischen Googles angezeigtem Gesamtpreis und dem Brutto des
// vorausgewaehlten (sonst guenstigsten) Angebots. Nur Messung, keine Korrektur.
function reportPriceMismatch() {
  var offer = selectedOffer;
  if (!offer) {
    for (var i = 0; i < currentOffers.length; i++) {
      if (!offer || getOfferGross(currentOffers[i]) < getOfferGross(offer)) offer = currentOffers[i];
    }
  }
  var shown = parseFloat(deepLink.google.gtotal);
  if (!offer || isNaN(shown)) return;
  var delta = getOfferGross(offer) - shown;
  if (Math.abs(delta) <= 0.05) return;
  gtmPush('deeplink_price_mismatch', { step: 'deeplink', delta: roundCHF(Math.round(delta / 0.05) * 0.05) });
}

function applyDeepLinkAfterRender() {
  if (!deepLink) return;
  if (deepLink.preselect && !deepLinkPreselectDone) {
    deepLinkPreselectDone = true;
    var idx = findPreselectIndex(deepLink.preselect);
    if (idx !== -1) selectOffer(idx);
    if (wieder) angabenEinsetzen();
  }
  if (deepLink.google && deepLink.google.gtotal && !deepLinkMismatchDone) {
    deepLinkMismatchDone = true;
    reportPriceMismatch();
  }
}

function applyDeepLink() {
  try {
    // Nach Ablehnung, Zurueck oder Neuladen laeuft die Auswahl der letzten Zahlung wie ein
    // Direktlink: frische Angebote und Preise, danach stehen die Angaben wieder im Formular.
    try { wieder = window.amZahlungAngaben.holen('start'); } catch (e) { wieder = null; }
    if (wieder && wieder.auswahl.suche) lande = String(wieder.auswahl.suche); else wieder = null;
    deepLink = window.amDeepLink.parse(lande, deepLinkConfig());
  } catch (e) { deepLink = null; return; }
  // Ungueltige Daten: stille Rueckkehr zur normalen Startseite. Keine
  // Autosuche, kein Dialog, kein Fehler in der Konsole.
  if (!deepLink.search) return;
  var s = deepLink.search;
  cal.checkin = isoToDate(s.arrival);
  cal.checkout = isoToDate(s.departure);
  cal.selecting = null;
  syncInputs();
  if (guestInput) guestInput.value = s.adults;
  if (childInput) childInput.value = s.children;
  updateGuestsLabel();
  // Die Sprache setzt i18n.js ueber den bestehenden ?lang=-Pfad.
  if (searchBtn) searchBtn.click();
  if (!wieder) gtmPush('deeplink_applied', { step: 'deeplink', source: deepLink.source });
}

// ========== ZAHLUNG IN DER SEITE ==========
var drinGestartet = false;   // dieser Seitenaufruf hat die Zahlung geoeffnet

// Das Modul meldet booking_confirmed und payment_completed selbst, je genau einmal. Hat dieser
// Besuch gebucht, wird die Maske geleert: ein zweiter Klick soll nicht nochmals buchen.
function drinEreignis(name, daten) {
  if (name === 'booking_confirmed') daten.source = deepLink ? deepLink.source : null;
  gtmPush(name, daten);
  if (name === 'booking_confirmed' && drinGestartet) resetBookingFlow();
}

// Nie zwei Dialoge: ist aus beiden Wegen etwas offen, wartet der Stand des Zahlungslinks
// (js/zahlung.js) verborgen, bis der Dialog der neuen Zahlung zu ist.
function einDialog() {
  var alt = document.querySelector('.amz-grund'), neu = document.querySelector('.amzd-grund');
  if (!alt || (alt.style.display === 'none') === !!neu) return;
  alt.style.display = neu ? 'none' : '';
  if (!neu && alt.firstChild) alt.firstChild.focus();
}

try {
  var haus = window.amZahlungDrinHaus;   // Werte dieses Hotels, js/zahlung-drin-chalet.js
  if (window.amZahlungDrin && haus) {
    new MutationObserver(einDialog).observe(document.body, { childList: true });
    haus.api = API_BASE;
    haus.ereignis = drinEreignis;
    window.amZahlungDrin.einrichten(haus);
  }
} catch (e) { /* der Zahlungslink laeuft auch ohne die Zahlung in der Seite */ }

// Stand einer offenen Zahlung nach der Rueckkehr oder beim naechsten Besuch (js/zahlung.js).
if (window.amZahlung) window.amZahlung.einrichten({ api: API_BASE, ereignis: gtmPush, zurueck: nachZahlung });

if (window.amDeepLink) applyDeepLink();
else document.addEventListener('am:deeplink-ready', applyDeepLink, { once: true });

})();
