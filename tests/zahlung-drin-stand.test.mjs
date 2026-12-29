// js/zahlung-drin.js und js/zahlung-angaben.js liegen in mehreren Website-Repos gleich, ohne Paket
// und ohne Bundler. Dieser Test haelt den Stand fest, damit keine Kopie unbemerkt auseinanderlaeuft.
//
// Quelle: github.com/AmanthosInternational/hotel-mulin-website, Commit bbfcc70 (dort 3848bcf4d976...
// und a7a2554fba77...). zahlung-angaben.js ist unveraendert; zahlung-drin.js nimmt seither Haeuser,
// Verweise und Texte aus einrichten(), mit den Werten der Quelle als Vorgabe.
//
// Rot heisst: eine der Dateien wurde geaendert. Hauswerte gehoeren nach js/zahlung-drin-<haus>.js. Muss
// der Baustein selbst sich aendern, dann in allen Repos gleich, und erst danach der Wert hier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { quelle } from './zahlung-stub.mjs';

const STAND = {
  'js/zahlung-drin.js': '02cc425c1d765c5caf751ca82897483a6ea1c61594f8afaf491e56e5c3e29e7a',
  'js/zahlung-angaben.js': 'a7a2554fba777f1422e94b3f1c2214382456eb52d19e7fcc402eb27ac240e1c2',
};

for (const [datei, soll] of Object.entries(STAND)) {
  test(`${datei} ist byte-gleich mit dem gemeinsamen Stand`, () => {
    assert.equal(createHash('sha256').update(quelle(datei)).digest('hex'), soll);
  });
}
