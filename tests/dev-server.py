#!/usr/bin/env python3
"""Test-Harness fuer den Deep Link (Kontrakt K7).

Serviert das Repo-Verzeichnis, schreibt beim Ausliefern nur im Speicher um und
legt niemals eine Datei an. Kein Produktivcode, keine Dependency, stdlib pur.

  python3 tests/dev-server.py [port]     # Standard 8080

Umgeschrieben wird beim Ausliefern:
  index.html          gtag-Stub und der Script-Tag fuer js/deeplink.js vor booking.min.js
  js/booking.min.js   API-Host auf leer, damit alles an die gleiche Origin geht (ausgeliefert
                      wird das Buendel; js/booking.js ebenso, fuer aeltere Staende)

Beantwortet wird zusaetzlich: GET /health, GET /api/offers (aus der Fixture,
mit ?fixture=empty leer), POST /api/bookings (synthetischer Erfolg mit
Zahlungslink, der Body geht auf stdout), /api/check-payment und
/api/cancel-booking (Stand schaltbar mit ?zahlung=, siehe do_POST). Durch den
Harness laufen ausschliesslich Testdaten.
"""
import json
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "offers-hcsi.json"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
LIVE_API = "'https://amanthos-website-api.onrender.com'"
LIVE_API_MIN = '"https://amanthos-website-api.onrender.com"'
# Mit oder ohne Cache-Schluessel (?v=...), wie index.html ihn gerade traegt.
BOOKING_TAG = re.compile(r'<script src="\./js/booking(?:\.min)?\.js(?:\?v=[^"]*)?" defer></script>')
INJECT = (
    "<script>window.dataLayer=window.dataLayer||[];window.__gtagCalls=[];"
    "window.gtag=function(){window.__gtagCalls.push("
    "Array.prototype.slice.call(arguments));};</script>\n"
    '  <script src="./js/deeplink.js" defer></script>\n  '
)


class Harness(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def _send(self, body, ctype, status=200):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parts = urlsplit(self.path)
        path = parts.path
        if path == "/health":
            return self._send('{"status":"ok"}', "application/json")
        if path == "/api/offers":
            # fixture=empty gilt am Endpunkt selbst und an der aufrufenden
            # Seite, damit sich der leere Fall auch im Browser aufrufen laesst.
            referer = self.headers.get("Referer") or ""
            if "empty" in parse_qs(parts.query).get("fixture", []) or "fixture=empty" in referer:
                return self._send('{"offers": []}', "application/json")
            return self._send(FIXTURE.read_text(encoding="utf-8"), "application/json")
        if path in ("/", "/index.html"):
            stand = parse_qs(parts.query).get("zahlung", [""])[0]
            if stand in self.ZAHLUNG:
                Harness.zahlung = stand
            html = (ROOT / "index.html").read_text(encoding="utf-8")
            tag = BOOKING_TAG.search(html)
            if not tag:
                raise RuntimeError("Script-Tag fuer booking.js nicht gefunden")
            html = html[:tag.start()] + INJECT + html[tag.start():]
            return self._send(html, "text/html; charset=utf-8")
        if path == "/js/booking.js":
            js = (ROOT / "js" / "booking.js").read_text(encoding="utf-8")
            return self._send(js.replace(LIVE_API, "''", 1),
                              "application/javascript; charset=utf-8")
        if path == "/js/booking.min.js":
            js = (ROOT / "js" / "booking.min.js").read_text(encoding="utf-8")
            if LIVE_API_MIN not in js:
                raise RuntimeError("API-Host in booking.min.js nicht gefunden")
            return self._send(js.replace(LIVE_API_MIN, '""', 1),
                              "application/javascript; charset=utf-8")
        return super().do_GET()

    # Zahlungsstand fuer js/zahlung.js, schaltbar am Aufruf der Seite:
    #   /?zahlung=offen | bezahlt | storniert | fehler   (Vorgabe offen)
    # Der Stand gilt ab dann fuer alle Abfragen; es entsteht nie eine echte Buchung.
    zahlung = "offen"
    ZAHLUNG = {
        "offen": (200, {"paid": False, "balance": -489.6}),
        "bezahlt": (200, {"paid": True, "balance": 0}),
        "storniert": (200, {"paid": False, "reason": "cancelled"}),
        "fehler": (200, {"paid": False, "error": "folio_lookup_failed"}),
    }

    def do_POST(self):
        path = urlsplit(self.path).path
        size = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(size).decode("utf-8", "replace")
        if path == "/api/check-payment":
            status, antwort = self.ZAHLUNG[Harness.zahlung]
            return self._send(json.dumps(antwort), "application/json", status)
        if path == "/api/cancel-booking":
            paid = Harness.zahlung == "bezahlt"
            return self._send(json.dumps({"cancelled": not paid, "reason": "paid" if paid else ""}), "application/json")
        if path != "/api/bookings":
            return self._send('{"error": "not found"}', "application/json", 404)
        print("BOOKING-BODY " + raw, flush=True)
        return self._send(json.dumps({
            "success": True,
            "confirmationId": "TEST-0001",
            "reservationId": "TEST-0001-1",
            "paymentRequired": True,
            "paymentLink": "https://eu.adyen.link/PLTESTMOCK",
        }), "application/json")


if __name__ == "__main__":
    print("Harness auf http://localhost:%d aus %s" % (PORT, ROOT), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Harness).serve_forever()
