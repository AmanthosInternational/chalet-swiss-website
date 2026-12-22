// Own terms and conditions: page, reference above the last button, footer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (p) => readFileSync(join(wurzel, p), 'utf8');

test('pages name the operating company, one per language, linked to each other', () => {
  const de = lies('agb.html'), en = lies('terms.html');
  for (const s of [de, en]) {
    assert.match(s, /Amanthos Hotel AG, Früemattli 1, 6404 Greppen/);
    assert.equal(s.match(/<h2>\d+\. /g).length, 11);
    assert.doesNotMatch(s, /Datum der Freigabe|\*\*|Wie Fassung/);
  }
  assert.match(de, /href="\.\/terms\.html" class="lang-switch"/);
  assert.match(en, /href="\.\/agb\.html" class="lang-switch"/);
  assert.ok(existsSync(join(wurzel, 'agb.html')));
});

test('reference above the last button opens a new tab, English visitors get the English page', () => {
  const s = lies('index.html');
  const i = s.indexOf('id="payTerms"'), knopf = s.indexOf('id="confirmBookingBtn"');
  assert.ok(i > 0 && i < knopf);
  assert.match(s.slice(i, knopf), /href="\.\/agb\.html" target="_blank" rel="noopener"/);
  assert.match(s, /'\.\/agb\.html': '\.\/terms\.html'/);
});

test('no text promises that the city tax is in the room price', () => {
  const alles = lies('index.html') + lies('locales/de.json') + lies('locales/en.json') + lies('llms.txt');
  assert.doesNotMatch(alles, /Servicegebühren, Taxen|service charges, taxes/);
  assert.match(alles, /Die Kurtaxe kommt dazu/);
});
