# Digitales Kursbuch

**<https://digitales-kursbuch.de>**

![Gesamttabelle Karlsruhe – Durlach – Turmberg / Berghausen mit Straßenbahn, S-Bahn und Bus, fortlaufend über die Tagesgrenze](docs/bilder/tabelle.png)

Fahrpläne von Bahn, Bus und Tram als klassische Kursbuchtabelle: alle Fahrten
einer Linie nebeneinander, die Halte untereinander. Die Tabellen entstehen aus
GTFS-Feeds und aus Vorlagen. Eine Vorlage legt fest, welche Halte als Zeilen
erscheinen und welche Linien in die Tabelle gehören; die Zeiten kommen bei
jedem Aufruf aus den Fahrplandaten.

Die Hauptansicht ist die **fortlaufende Tabelle**: Sie beginnt bei der
aktuellen Uhrzeit und läuft Tag für Tag weiter, über Mitternacht und über den
Wechsel von Werktag zu Wochenende hinweg. Man blättert nicht zwischen
Fahrplänen, sondern scrollt durch die Zeit; weitere Tage lädt die Seite nach.
Jede Spalte ist eine Fahrt an genau ihrem Tag, ohne Fußnoten zu Verkehrstagen.

Was die Seite kann:

- **Tabellen** je Linie und Richtung, dazu Gesamttabellen für Linienfamilien
  und Strecken, in der Regel fortlaufend. Wer den Fahrplan einer Tagesart
  sucht, wählt stattdessen Mo–Fr, Sa, So + Feiertag, ein Datum, einen
  Zeitraum oder Tagesgruppen.
- **Anschlussleisten:** Zubringer und Abbringer anderer Linien stehen kursiv
  unmittelbar an ihrer Station, auch mit Fußweg zu einer Nachbarstation.
- **Bildfahrplan** zu jeder Tabelle: jede Fahrt als Linie über Zeit und
  Strecke, mit Gegenrichtung, ebenfalls fortlaufend.
- **Abfahrtstafel** je Station, als Liste nach Zeit oder Richtung oder als
  Belegung der Steige im Bild.
- **Zugdetails** zu jeder Fahrt und ein **Reiseplan**, der Einstieg und
  Ausstieg über mehrere Tabellen sammelt.
- **Eigene Tabellen:** Fahrgäste stellen Tabellen selbst zusammen; sie liegen
  nur im eigenen Browser.
- **Verwaltung** für Import, Vorlagen und Daten, mit einem Editor für die
  Vorlagen.

| Bildfahrplan | Belegung der Steige |
|---|---|
| ![Bildfahrplan derselben Strecke, jede Linie in ihrer Farbe](docs/bilder/bildfahrplan.png) | ![Belegung der Steige am Karlsruher Hauptbahnhof (Vorplatz)](docs/bilder/belegung.png) |

Dieses Repository enthält das Programm: ein Server in TypeScript (Fastify,
SQLite) und eine Oberfläche in React. Wer es selbst betreibt, braucht nur
Node und einen GTFS-Feed.

## Starten

Voraussetzung: Node 20 oder neuer.

```bash
git clone https://github.com/besuka97/digitaleskursbuch.git
cd digitaleskursbuch
npm install
npm run import -- https://api.transitous.org/gtfs/de_KVV.gtfs.zip   # Beispiel: Karlsruher Verkehrsverbund
npm run vorlagen:erzeugen
npm run build
FEIERTAGE=BW npm start          # http://localhost:3000
```

Statt der Adresse geht auch eine ZIP-Datei oder ein Ordner, auch mehrere Feeds
hintereinander. [Transitous](https://transitous.org) legt aufbereitete Feeds
unter <https://api.transitous.org/gtfs/> ab; es gilt die Lizenz der jeweiligen
Quelle. Die Dateien nicht öfter abrufen als nötig.

Mit Docker: `GTFS_URL=<Adresse des Feeds> docker compose up --build`
([Einzelheiten](docs/betrieb.md#docker)).

Entwicklung mit automatischem Neuladen: `npm run dev` (Oberfläche auf Port
5173, Server auf 3000).

## Einstellungen

| Variable | Vorgabe | Bedeutung |
|----------|---------|-----------|
| `DATA_DIR` | `./data` | Datenordner: `gtfs.sqlite`, `vorlagen/` und weitere Dateien ([Übersicht](docs/datenordner.md)) |
| `PORT` | `3000` | Port des Servers |
| `GTFS_URL` | – | Feeds für den ersten Start, durch Leerzeichen getrennt |
| `FEIERTAGE` | `DE` | `DE` = bundeseinheitliche Feiertage, sonst ein Bundesland (`BW`, `BY`, …) |
| `KALENDERREGELN` | – | `aus` = festes Regime, auch wenn es `data/regeln/` gibt |
| `ADMIN_PASSWORT` | – | schaltet die Verwaltung ein, mindestens 12 Zeichen |
| `ADMIN_OFFEN` | – | `1`: nur für die Entwicklung – Anfragen vom eigenen Rechner (localhost) sind ohne Anmeldung und ohne Ablauf in der Verwaltung; alle anderen melden sich weiter an. Nicht zusammen mit `PROXY_VERTRAUEN=1`, nicht im Docker-Container oder hinter einem Proxy verwenden |
| `PROXY_VERTRAUEN` | – | `1` = hinter einem Proxy `X-Forwarded-Proto` und `-Host` auswerten; nötig, damit Link-Vorschau, `robots.txt` und Sitemap die öffentliche Adresse (`https://…`) nennen |
| `EIGENE_TABELLEN` | an | `0` = Nutzer können keine eigenen Tabellen anlegen |
| `EIGENE_TABELLEN_FAHRTEN` | `120000` | Höchstzahl an Fahrten, die eine eigene Tabelle ansehen darf |
| `IMPORT_SPEICHER_MB` | `4096` | Speichergrenze des Importprozesses der Verwaltung |
| `WEB_DIR` | `web/dist` | Ordner der gebauten Oberfläche |

`npm start`, `npm run dev` und Docker Compose lesen eine Datei `.env` im
Projektordner, wenn es sie gibt; [`.env.example`](.env.example) ist eine Vorlage
dafür.

Feiertage zählen zu „So + Feiertag“. Im Fernverkehr gelten immer die
bundeseinheitlichen.

Mit `ADMIN_PASSWORT` gibt es unter `/admin` die Verwaltung: Feeds laden,
Vorlagen bearbeiten, Farben und Quellenangaben pflegen
([Betrieb](docs/betrieb.md#verwaltung)).

## Befehle

| Befehl | Zweck |
|--------|-------|
| `npm test`, `npm run typecheck` | Tests und Typprüfung |
| `npm run import` | Feeds importieren |
| `npm run import:starten` | Import am laufenden Server anstoßen, für cron ([Betrieb](docs/betrieb.md#automatisieren)) |
| `skripte/vorlagen-sichern.sh` | Vorlagen und Einstellungen des Datenordners in eine ZIP-Datei sichern ([Betrieb](docs/betrieb.md#automatisieren)) |
| `npm run vorlagen:erzeugen` | Vorlagen aus den Linien erzeugen |
| `npm run vorlagen:gegenrichtungen` | erzeugte Vorlagen mit spiegelbildlicher Rückrichtung zu einer für beide Richtungen zusammenfassen ([Betrieb](docs/betrieb.md#feeds)) |
| `npm run ableitungen` | Linien und Laufwege neu berechnen |
| `npm run ortsnamen` | fehlende Orte in Haltnamen ergänzen |
| `npm run linienfarben` | Farben und Formen der Liniensignets neu laden (der erste Start holt sie selbst) |
| `npm run verkehrsmittel` | Bestand auf den Stand von `verkehrsmittel.json` bringen, ohne Import |
| `npm run regeln` | Zuordnung der Kalenderregeln zeigen |
| `npm run pruefen` | alle Tabellen bauen, Dauer und Auffälligkeiten melden |
| `npm run feedvergleich -- <Feed A> <Feed B>` | zwei Feeds des Bestands Fahrt für Fahrt abgleichen: was nur einer von beiden liefert |

## Mitmachen

Fehler und Wünsche bitte als
[Issue](https://github.com/besuka97/digitaleskursbuch/issues) melden; bei
einer falschen Tabelle hilft die Adresse der Seite. Vor einem Pull Request
`npm test` und `npm run typecheck` laufen lassen.

## Weiterführend

- [Betrieb](docs/betrieb.md): Docker, Verwaltung, Feeds, Import nach Zeitplan,
  Sicherung, HTTPS und Proxy
- [Dateien im Datenordner](docs/datenordner.md): Feed-Liste, Korrekturen der
  Verkehrsmittel, Lizenzangaben, Liniensignets, Schulferien, Kalenderregeln
- Handbuch für den Tabelleneditor: in der laufenden App unter `/handbuch`
  (Quelle: `web/src/handbuch/Handbuch.tsx`), jede Funktion des Editors und
  ihre Wirkung
- [Format der Vorlagen](docs/vorlagen.md)
- [Funktionsweise](docs/funktionsweise.md): mehrere Feeds, Aufbau einer Tabelle

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Für die Fahrplandaten gelten
die Lizenzen ihrer Herausgeber; sie stehen auf der Seite `/lizenzen`.
