# Digitales Kursbuch

Fahrplantabellen, erzeugt aus GTFS-Feeds und aus Vorlagen. Eine Vorlage legt
fest, welche Halte als Zeilen erscheinen und welche Linien in die Tabelle
gehören. Im Browser wählt man eine Linie und die Verkehrstage (Mo–Fr, Sa,
So + Feiertag, ein Datum, einen Zeitraum, Tagesgruppen oder fortlaufend über
die Tagesgrenze).

## Starten

Voraussetzung: Node 20.

```bash
npm install
npm run import -- <URL, ZIP-Datei oder Ordner>
npm run vorlagen:erzeugen
npm run build
FEIERTAGE=BW npm start          # http://localhost:3000
```

Entwicklung mit automatischem Neuladen: `npm run dev` (Oberfläche auf Port
5173, Server auf 3000).

Mit Docker:

```bash
mkdir -p data                   # sonst legt Docker den Ordner als root an
GTFS_URL=<Adresse des Feeds> docker compose up --build
```

Der Container läuft mit der Benutzerkennung 1000 (sonst
`UID=$(id -u) GID=$(id -g) docker compose up --build`). Beim ersten Start
importiert er die Feeds aus `GTFS_URL` und erzeugt die Vorlagen; die Daten
bleiben in `./data`. Ohne `GTFS_URL` startet er nur mit `ADMIN_PASSWORT`
(Import in der Verwaltung) oder mit vorhandenen Daten. Der Port ist nur von
diesem Rechner aus erreichbar (`PORT_FREIGABE`, siehe `docker-compose.yml`).

## Verwaltung

Mit `ADMIN_PASSWORT` gibt es unter `/admin` die Verwaltung. Eine Sitzung endet
12 Stunden nach der letzten Anfrage, spätestens nach 7 Tagen und bei jedem
Neustart.

**Import (`/admin/import`).** Lädt alle Feeds der Liste neu und ersetzt die
Fahrplandaten, im Hintergrund und ohne Neustart; bis zum Ende bleiben die
bisherigen Daten in Betrieb. Quellen sind der Katalog von Transitous, eine
http(s)-Adresse oder eine hochgeladene ZIP-Datei (bis 2 GiB). Mit
`ADMIN_PASSWORT` startet der Server auch ohne Daten; der erste Feed kommt dann
über diese Seite. Die Liste liegt in
`data/feeds.json` ([Aufbau](docs/datenordner.md#feedsjson)).

Bei mehreren Ländern gelten Startseite, Listen und Suche für das rechts oben
gewählte Land.

**Daten (`/admin/daten`).** Eigene Farbe je Linie (gilt vor Feed und
Sammlung; im Vorlagenbaum führt „Farbe ändern“ dorthin), Vorgaben für falsch
eingeordnete Verkehrsmittel und die Angaben der Seite „Datenquellen und
Lizenzen“. Alles wirkt beim Speichern, ohne Import
([Dateien](docs/datenordner.md)).

**Vorlagen.** ✎ öffnet den Editor, „Neue Vorlage“ legt eine leere an. Links
das Formular, rechts die Tabelle mit dem aktuellen Stand, auch vor dem
Speichern.

- Halte kommen über die Suche dazu, auch einzelne Steige, oder als Haltfolge
  einer vorhandenen Tabelle. Derselbe Halt darf mehrmals stehen.
- Je Zeile unter ⋮: Name in der Tabelle, die Halte der Zeile (auch mehrere
  Bahnhöfe oder Steige) und der Grundsteig.
- Je Linie im Filter: „nur wo schneller“ zeigt Fahrten nur in den Abschnitten,
  in denen kein anderer Zug der Tabelle schneller ist, mit einstellbarer
  Toleranz.
- „Gegenrichtung erzeugen“, „JSON“ (kopieren, einfügen, sichern), Strg+Z.
- Gespeicherte Vorlagen tragen `kursbuch.bearbeitet: true`; der Generator
  überschreibt sie nicht.
- Ausblenden wirkt immer samt Gegenrichtung. Familien und Strecken lassen sich
  auf „erst nach Freigabe“ stellen.

## Eigene Tabellen

Nutzer können Tabellen selbst zusammenstellen: auf einer Tabelle „Bearbeiten“
wählen oder unter `/eigene` neu beginnen. Der Editor ist derselbe wie in der
Verwaltung.

- Die Vorlagen liegen nur im Browser (`localStorage`); zum Sichern und
  Weitergeben dient die JSON-Ansicht.
- Der Server rechnet, speichert aber nichts. Eine eigene Tabelle darf
  höchstens `EIGENE_TABELLEN_FAHRTEN` Fahrten ansehen und vier Sekunden
  rechnen.
- `EIGENE_TABELLEN=0` schaltet das ab.

## Feeds

```bash
npm run import -- <URL, ZIP-Datei oder Ordner> [weitere Feeds]
npm run import -- stadt=/pfad/stadt.zip land=/pfad/land.zip   # Kennungen selbst vergeben
npm run vorlagen:erzeugen -- --force                          # überschreibt vorhandene Vorlagen
npm run vorlagen:erzeugen -- --force --verkehrsmittel=fernverkehr   # nur die Linien eines Verkehrsmittels
```

Der Import schreibt in eine neue Datei und tauscht sie am Ende aus; danach den
Server neu starten. Linienfamilien und Strecken entstehen nur mit `--gesamt`.
Große Feeds brauchen mehr Speicher:
`NODE_OPTIONS=--max-old-space-size=2048 npm run import -- …`. Im Container:
`docker compose run --rm kursbuch node server/dist/cli/import.js /data/delfi.zip`.

[Transitous](https://transitous.org) legt aufbereitete Feeds unter
<https://api.transitous.org/gtfs/> ab (`de_DELFI.gtfs.zip`, `de_VBB.gtfs.zip`, …). Die Dateien sind aufeinander abgestimmt: Was eine
genauere Quelle liefert, fehlt meist in der größeren. Es gilt die Lizenz der
jeweiligen Quelle (<https://transitous.org/sources/>). Die Dateien nicht öfter
abrufen als nötig.

Was beim Laden mehrerer Feeds mit doppelten Fahrten und Linien geschieht, steht
unter [Funktionsweise](docs/funktionsweise.md#mehrere-feeds).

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
Projektordner, wenn es sie gibt.

Feiertage zählen zu „So + Feiertag“. Im Fernverkehr gelten immer die
bundeseinheitlichen.

## HTTPS und Proxy

Empfohlen, sonst geht das Passwort im Klartext über das Netz.
Einen Proxy davorstellen und `PROXY_VERTRAUEN=1` setzen. Er muss `Host`
weitergeben und `X-Forwarded-Proto` setzen:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Befehle

| Befehl | Zweck |
|--------|-------|
| `npm test`, `npm run typecheck` | Tests und Typprüfung |
| `npm run import` | Feeds importieren |
| `npm run vorlagen:erzeugen` | Vorlagen aus den Linien erzeugen |
| `npm run ableitungen` | Linien und Laufwege neu berechnen |
| `npm run ortsnamen` | fehlende Orte in Haltnamen ergänzen |
| `npm run linienfarben` | Farben und Formen der Liniensignets neu laden (der erste Start holt sie selbst) |
| `npm run verkehrsmittel` | Bestand auf den Stand von `verkehrsmittel.json` bringen, ohne Import |
| `npm run regeln` | Zuordnung der Kalenderregeln zeigen |
| `npm run pruefen` | alle Tabellen bauen, Dauer und Auffälligkeiten melden |

## Weiterführend

- [Dateien im Datenordner](docs/datenordner.md): Feed-Liste, Korrekturen der
  Verkehrsmittel, Lizenzangaben, Liniensignets, Schulferien, Kalenderregeln
- [Format der Vorlagen](docs/vorlagen.md)
- [Funktionsweise](docs/funktionsweise.md): mehrere Feeds, Aufbau einer Tabelle

## Lizenz

Der Code steht unter der [MIT-Lizenz](LICENSE). Für die Fahrplandaten gelten
die Lizenzen ihrer Herausgeber; sie stehen auf der Seite `/lizenzen`.
