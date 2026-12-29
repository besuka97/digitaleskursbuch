# Betrieb

Was über den ersten Start hinausgeht: Verwaltung, Feeds, Aktualisierung nach
Zeitplan, Sicherung, Proxy. Der Schnellstart und die Einstellungen stehen in
der [README](../README.md).

## Docker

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

### Import (`/admin/import`)

Liest alle Feeds der Liste ein und ersetzt die
Fahrplandaten, im Hintergrund und ohne Neustart; bis zum Ende bleiben die
bisherigen Daten in Betrieb. Herunterladen und Importieren sind getrennt:
Ein heruntergeladener Feed bleibt unter `data/feeds/` liegen, „Import
starten“ liest ihn von dort und holt nur, was noch fehlt. Neu geholt wird mit
„Neu herunterladen“ je Feed oder „Alle neu herunterladen“; in Betrieb geht
das erst mit dem nächsten Import. Die Dateien belegen dauerhaft Platz (der
Deutschland-Feed etwa 400 MB). Quellen sind der Katalog von Transitous, eine
http(s)-Adresse oder eine hochgeladene ZIP-Datei (bis 2 GiB). Mit
`ADMIN_PASSWORT` startet der Server auch ohne Daten; der erste Feed kommt dann
über diese Seite. Die Liste liegt in
`data/feeds.json` ([Aufbau](datenordner.md#feedsjson)).

Bei mehreren Ländern gelten Startseite, Listen und Suche für das rechts oben
gewählte Land.

### Daten (`/admin/daten`)

Eigene Farbe je Linie (gilt vor Feed und
Sammlung; im Vorlagenbaum führt „Farbe ändern“ dorthin), Vorgaben für falsch
eingeordnete Verkehrsmittel und die Angaben der Seite „Datenquellen und
Lizenzen“. Alles wirkt beim Speichern, ohne Import
([Dateien](datenordner.md)).

### Vorlagen

✎ öffnet den Editor, „Neue Vorlage“ legt eine leere an. Links
das Formular, rechts die Tabelle mit dem aktuellen Stand, auch vor dem
Speichern.

Was jede Funktion des Editors bewirkt, steht im Handbuch der App unter
`/handbuch`; der Editor verlinkt es in seiner Kopfleiste und an jedem Abschnitt.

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
npm run vorlagen:gegenrichtungen                              # zählt, was sich zusammenfassen ließe
npm run vorlagen:gegenrichtungen -- --schreiben               # fasst zusammen
```

Ist die Rückrichtung einer Linie das Spiegelbild der Hinrichtung (dieselben
Halte in umgekehrter Folge, dieselbe Teilung in Ankunft und Abfahrt, dieselben
Steige), entsteht nur eine Vorlage `<stamm>-h`, die für beide Richtungen gilt;
`--getrennt` schreibt weiter je Richtung eine. `vorlagen:gegenrichtungen` holt
das für schon erzeugte Vorlagen nach: Es setzt den Haken an der Hinrichtung und
löscht die Datei der Rückrichtung. In der Verwaltung bearbeitete und
ausgeblendete Vorlagen bleiben. Die frühere Adresse `/tabelle/<stamm>-r` leitet
der Server auf `/tabelle/<stamm>-h-gegen` weiter. Vorher die Vorlagen sichern
(`skripte/vorlagen-sichern.sh`).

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
unter [Funktionsweise](funktionsweise.md#mehrere-feeds).

## Automatisieren

Die Beispiele gehen von einem Aufbau aus, bei dem das Programm unter
`/opt/kursbuch/app` liegt, der Datenordner unter `/opt/kursbuch/data` und der
Dienst als Benutzer `kursbuch` läuft; die Pfade entsprechend anpassen.

### Fahrplandaten nach Zeitplan neu laden

`npm run import:starten` lädt am laufenden Server alle Feeds mit Adresse neu
herunter und stößt dann denselben Import an wie der Knopf unter
`/admin/import`: im Hintergrund, ohne Neustart, die bisherigen Daten bleiben
bis zum Ende in Betrieb. Mit `--ohne-herunterladen` gelten die Dateien, die
schon da sind. Der Befehl meldet sich mit `ADMIN_PASSWORT` aus der `.env` an,
wartet auf das Ende und meldet sich wieder ab.

```
# /etc/cron.d/kursbuch – jede Nacht um 3:30 Uhr, als Benutzer des Dienstes
30 3 * * * kursbuch cd /opt/kursbuch/app && npm run --silent import:starten -- --still
```

- `--still` gibt nur Fehler aus (cron verschickt jede Ausgabe als E-Mail).
  `--alle-vorlagen` überschreibt auch vorhandene Vorlagen außer den
  bearbeiteten, `--mit-gesamt` erzeugt auch Linienfamilien und Strecken,
  `--ohne-warten` kehrt gleich nach dem Start zurück, `--adresse=…` nennt
  einen anderen Server als `http://127.0.0.1:$PORT`.
- Rückgabewert: 0 = fertig, 1 = Import fehlgeschlagen (die bisherigen Daten
  gelten weiter), 2 = Server nicht erreichbar oder Anmeldung abgelehnt,
  3 = es läuft schon ein Import.
- Neu geladen wird, was in `feeds.json` mit einer http(s)-Adresse steht.
  Lokal abgelegte Dateien vorher selbst ersetzen.

### Vorlagen sichern

`skripte/vorlagen-sichern.sh` packt, was im Datenordner
von Hand entstanden ist, in eine ZIP-Datei mit Datum und Uhrzeit im Namen: die
Vorlagen (auch die bearbeiteten), die Sperrliste und die kleinen
Einstellungsdateien. Datenbank und Feeds gehören nicht dazu, die `.env` auch
nicht.

```
# täglich um 2:15 Uhr, die letzten 14 Sicherungen behalten
15 2 * * * kursbuch /opt/kursbuch/app/skripte/vorlagen-sichern.sh /opt/kursbuch/data /opt/kursbuch/sicherung 14 >/dev/null
```

Aufruf: `vorlagen-sichern.sh [Datenordner] [Zielordner] [Anzahl]`; ohne
Angaben `$DATA_DIR` oder `./data`, daneben der Ordner `sicherung`, 14
Sicherungen (0 = alle behalten). Das Skript braucht nur `python3`.
Zurückspielen: Server anhalten, die Datei im Datenordner entpacken
(`python3 -m zipfile -e <Datei> <Datenordner>`), Server starten. Gegen den
Ausfall der Platte hilft erst eine Kopie auf einen anderen Rechner.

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

Der Proxy sollte außerdem JavaScript, CSS und JSON komprimieren; das Programm
selbst packt nicht.
