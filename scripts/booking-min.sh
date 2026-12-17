#!/bin/bash
# Baut js/booking.min.js aus js/booking.js (Stresstest 17.12.2026, Befund 10; Vorlage Mulin:
# esbuild --minify --target=es2017). Ausgeliefert wird das Buendel, gepflegt wird die Quelle.
# Die Kopfzeile traegt den sha256 der Quelle: tests/booking-min.test.mjs wird rot, sobald
# js/booking.js sich aendert und dieses Skript nicht lief. Danach den Schluessel ?v= in
# index.html heben.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=0.28.2
HASH=$(shasum -a 256 js/booking.js | cut -c1-64)
KOERPER=$(npx --yes "esbuild@${VERSION}" js/booking.js --minify --target=es2017 --log-level=warning)
printf '/* aus js/booking.js sha256:%s, esbuild %s, neu bauen: bash scripts/booking-min.sh */\n%s\n' \
  "$HASH" "$VERSION" "$KOERPER" > js/booking.min.js
echo "js/booking.min.js: $(wc -c < js/booking.min.js | tr -d ' ') Bytes, Quelle $(wc -c < js/booking.js | tr -d ' ') Bytes"
