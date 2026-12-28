/*
 * Werte des Hotel Chalet Swiss fuer die Zahlung in der eigenen Seite (window.amZahlungDrinHaus). Der
 * Baustein js/zahlung-drin.js liegt in mehreren Websites gleich, alles Eigene steht hier. Die Seite
 * ergaenzt api und ereignis und gibt das Ganze an amZahlungDrin.einrichten(); fehlt diese Datei,
 * richtet sie den Baustein nicht ein, und es bleibt beim Zahlungslink.
 *
 * texte nennt nur, was von der Vorgabe im Baustein abweicht, die Zahl ist die Stelle im Text einer
 * Ansicht. Zwei Dinge sind hier anders: Die Bestaetigung kommt nicht sofort, sondern innerhalb rund
 * einer Stunde, und die Texte versprechen keine bestimmte andere Zahlart. Stil: ES5, wie booking.js.
 */
window.amZahlungDrinHaus = {
  haeuser: ['HCSI'],
  kontakt: { postfach: 'chaletswiss@amanthos.com', telefon: '+41 41 562 76 60' },
  verweise: {
    de: { agb: './agb.html', datenschutz: './datenschutz.html', impressum: './impressum.html' },
    en: { agb: './terms.html', datenschutz: './privacy.html', impressum: './imprint.html' }
  },
  texte: {
    de: {
      pruefung: { 2: 'Die Prüfung dauert länger als üblich. Ist die Zahlung bestätigt, erhalten Sie die Bestätigung innerhalb rund einer Stunde per E-Mail. Bitte buchen Sie nicht erneut.' },
      gebucht: { 1: 'Vielen Dank. Die Bestätigung erhalten Sie innerhalb rund einer Stunde per E-Mail.' },
      knopf: { andere: 'Andere Zahlart' }
    },
    en: {
      pruefung: { 2: 'The check is taking longer than usual. Once the payment is confirmed, you will receive the confirmation by email within about an hour. Please do not book again.' },
      gebucht: { 1: 'Thank you. You will receive the confirmation by email within about an hour.' },
      knopf: { andere: 'Another way to pay' }
    }
  }
};
