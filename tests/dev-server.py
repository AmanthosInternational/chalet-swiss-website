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

Zahlung in der eigenen Seite, ohne Zahlungsdienst und ohne echte Zahlung: drin=<modus> am
Seitenaufruf von /, ohne Angabe ist der Weg aus und alles wie zuvor. Mit drin traegt
GET /api/offers zuoberst zahlung: 'drin', und /api/zahlung/start|zahlen|details|stand antworten:
  drin=ok             zahlen bucht sofort
  drin=aktion         zahlen schickt auf eine Bankseite des Harness, von dort zurueck auf die
                      Seite mit ?zahlung=<vorgang>&redirectResult=...; "ohne Ergebnis" laesst
                      redirectResult weg. Bis dahin sagt stand pruefung mit bank: true, mit
                      abbrechen: true und der Sitzung abgelehnt
  drin=bank_doch      wie aktion, beim Abbruch ist die Zahlung doch durch: gebucht
  drin=bank_klemmt    wie aktion, der erste Abbruch endet mit 429, erst der zweite gelingt
  drin=abgelehnt | nicht_verfuegbar | klaerung   dieses Ergebnis aus zahlen
  drin=pruefung       zahlen bleibt offen, die dritte Abfrage von stand ist gebucht
  drin=aus | betrag   start lehnt mit 409 und diesem Grund ab
  drin=stumm          start antwortet erst nach 12 Sekunden
Der Modus gilt nach der Rueckkehr von der Bank weiter, ein Vorgang behaelt seinen.
js/zahlung-drin.js holt das Drop-in von gleicher Origin, dort liegt
tests/zahlung-drin-adyen-double.js (nur im Speicher umgeschrieben, samt Pruefsummen).
GET /__mock/log zeigt die Aufrufe der vier Routen, Gast und Zahlungsdaten nur als Schluessel;
/__mock/log?reset=1 leert es.
"""
import base64
import hashlib
import json
import re
import sys
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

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

DRIN_MODI = ("ok", "aktion", "abgelehnt", "nicht_verfuegbar", "klaerung", "pruefung", "aus",
             "betrag", "stumm", "bank_doch", "bank_klemmt")
DRIN_DOUBLE = ROOT / "tests" / "zahlung-drin-adyen-double.js"
DRIN_STIL = ".double-zahlen{width:100%;min-height:48px;font:inherit}\n"
DRIN_SDK = re.compile(r"^/checkoutshopper/sdk/[0-9.]+/adyen\.(js|css)$")
DRIN_DATEN = {"paymentMethod", "browserInfo", "riskData", "origin"}
DRIN_STUMM_S = 12
DRIN_VORGAENGE = {}
DRIN_LOG = []
LOCK = threading.Lock()
UUID4 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


def drin_js():
    # Host auf gleiche Origin, Pruefsummen auf die des Doubles: der Browser prueft sie wirklich.
    js = (ROOT / "js" / "zahlung-drin.js").read_text(encoding="utf-8")
    js = js.replace("https://checkoutshopper-{umgebung}.cdn.adyen.com/", "/")
    for name, inhalt in (("SRI_JS", DRIN_DOUBLE.read_bytes()), ("SRI_CSS", DRIN_STIL.encode())):
        summe = base64.b64encode(hashlib.sha384(inhalt).digest()).decode("ascii")
        js = re.sub(r"var %s = '[^']*';" % name, "var %s = 'sha384-%s';" % (name, summe), js)
    return js


def drin_start(body, modus):
    upsells = body.get("upsells", [])
    if (not UUID4.match(str(body.get("sitzung"))) or body.get("seite") != "start"
            or type(body.get("anzeige")) is not int or not isinstance(body.get("booker"), dict)
            or not isinstance(upsells, list) or not all(isinstance(u, str) for u in upsells)):
        return 400, {"error": "form"}
    if modus in ("aus", "betrag"):
        return 409, {"grund": modus}
    vorgang = str(uuid.uuid4())
    DRIN_VORGAENGE[vorgang] = {"sitzung": body["sitzung"], "modus": modus,
                               "ergebnis": "abgelehnt", "gefragt": 0, "abbrueche": 0}
    return 200, {"vorgang": vorgang, "betrag": body["anzeige"], "waehrung": "CHF",
                 "umgebung": "test", "clientKey": "test_HARNESS",
                 "methoden": {"paymentMethods": [{"type": "scheme", "name": "Cards"}]}}


def drin_antwort(weg, body, modus, origin):
    # (Status, Antwort) einer Route; ein unberuehrter Vorgang heisst bei stand abgelehnt.
    if weg == "start":
        return drin_start(body, modus) if modus else (404, {})
    v = DRIN_VORGAENGE.get(body.get("vorgang"))
    if v is None:
        return 404, {"error": "vorgang"}
    if weg == "zahlen":
        daten = body.get("daten")
        if not isinstance(daten, dict) or "paymentMethod" not in daten or set(daten) - DRIN_DATEN:
            return 400, {"error": "form"}
        if body.get("sitzung") != v["sitzung"]:
            return 403, {"error": "sitzung"}
        v["ergebnis"] = {"ok": "gebucht", "stumm": "gebucht", "bank_doch": "aktion",
                         "bank_klemmt": "aktion"}.get(v["modus"], v["modus"])
        if v["ergebnis"] == "aktion":
            return 200, {"ergebnis": "aktion", "action": {
                "type": "redirect", "method": "GET", "paymentMethodType": "scheme",
                "url": origin + "/__mock/bank?vorgang=" + body["vorgang"]}}
    elif weg == "details":
        ergebnis = (body.get("details") or {}).get("redirectResult")
        if not ergebnis:
            return 400, {"error": "form"}
        if v["ergebnis"] == "aktion":
            v["ergebnis"] = "gebucht" if ergebnis == "HARNESS+ok" else "abgelehnt"
    elif v["ergebnis"] == "aktion":  # stand, liegt bei der Bank
        if body.get("abbrechen") is not True or body.get("sitzung") != v["sitzung"]:
            return 200, {"ergebnis": "pruefung", "bank": True}
        v["abbrueche"] += 1
        if v["modus"] == "bank_klemmt" and v["abbrueche"] == 1:
            return 429, {"error": "limit"}
        v["ergebnis"] = "gebucht" if v["modus"] == "bank_doch" else "abgelehnt"
    elif v["ergebnis"] == "pruefung":
        v["gefragt"] += 1
        if v["gefragt"] >= 3:
            v["ergebnis"] = "gebucht"
    if v["ergebnis"] == "gebucht":
        return 200, {"ergebnis": "gebucht", "buchung": "TEST-0001"}
    return 200, {"ergebnis": v["ergebnis"]}


def drin_bank(vorgang):
    ziel = "/?zahlung=" + vorgang
    wege = (("ja", "&redirectResult=" + quote("HARNESS+ok", safe=""), "Freigeben"),
            ("nein", "&redirectResult=" + quote("HARNESS+nein", safe=""), "Ablehnen"),
            ("ohne", "", "Zurueck ohne Ergebnis"))
    return ("<!doctype html><meta charset=utf-8><title>Bank (Harness)</title><h1>Bank (Harness)</h1>"
            + "".join('<p><a id="%s" href="%s%s">%s</a></p>' % (n, ziel, q, t) for n, q, t in wege))


def drin_protokoll(body):
    # Gast und Zahlungsdaten nur als Schluessel, Freitext gar nicht.
    sicher = dict(body)
    for name in ("booker", "daten", "details"):
        if isinstance(sicher.get(name), dict):
            sicher[name] = sorted(sicher[name])
    if sicher.get("comment"):
        sicher["comment"] = "<redacted>"
    return sicher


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
            angebote = FIXTURE.read_text(encoding="utf-8")
            if Harness.drin:
                angebote = json.dumps(dict(json.loads(angebote), zahlung="drin"))
            return self._send(angebote, "application/json")
        if path in ("/", "/index.html"):
            stand = parse_qs(parts.query).get("zahlung", [""])[0]
            if stand in self.ZAHLUNG:
                Harness.zahlung = stand
            # Zurueck von der Bank traegt die Adresse den Vorgang, nicht den Modus: der bleibt.
            if not UUID4.match(stand):
                drin = parse_qs(parts.query).get("drin", [""])[0]
                Harness.drin = drin if drin in DRIN_MODI else ""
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
        if path == "/js/zahlung-drin.js":
            return self._send(drin_js(), "application/javascript; charset=utf-8")
        if DRIN_SDK.match(path):
            if path.endswith(".css"):
                return self._send(DRIN_STIL, "text/css")
            return self._send(DRIN_DOUBLE.read_bytes(), "application/javascript; charset=utf-8")
        if path == "/__mock/bank":
            vorgang = parse_qs(parts.query).get("vorgang", [""])[0]
            if vorgang not in DRIN_VORGAENGE:
                return self._send("Vorgang unbekannt\n", "text/plain; charset=utf-8", 404)
            return self._send(drin_bank(vorgang), "text/html; charset=utf-8")
        if path == "/__mock/log":
            with LOCK:
                if parse_qs(parts.query).get("reset", [""])[0] == "1":
                    del DRIN_LOG[:]
                return self._send(json.dumps({"zahlungen": DRIN_LOG}), "application/json")
        return super().do_GET()

    # Modus der Zahlung in der eigenen Seite, gesetzt am Seitenaufruf; leer heisst aus.
    drin = ""

    def zahlung_drin(self, weg, raw):
        try:
            body = json.loads(raw)
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return self._send("{}", "application/json", 400)
        if weg not in ("start", "zahlen", "details", "stand"):
            return self._send("{}", "application/json", 404)
        if weg == "start" and Harness.drin == "stumm":
            time.sleep(DRIN_STUMM_S)
        with LOCK:
            origin = "http://" + (self.headers.get("Host") or "localhost")
            status, antwort = drin_antwort(weg, body, Harness.drin, origin)
            DRIN_LOG.append({"nr": len(DRIN_LOG) + 1, "weg": weg, "status": status,
                             "ergebnis": antwort.get("ergebnis") or antwort.get("grund") or "",
                             "body": drin_protokoll(body)})
        return self._send(json.dumps(antwort), "application/json", status)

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
        if path.startswith("/api/zahlung/"):
            return self.zahlung_drin(path[len("/api/zahlung/"):], raw)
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
