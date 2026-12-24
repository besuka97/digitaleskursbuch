# Dateien im Datenordner

Der Datenordner (`DATA_DIR`, Vorgabe `./data`) enthält die Datenbank
`gtfs.sqlite`, den Ordner `vorlagen/` und die folgenden Dateien. Alle sind
freiwillig; die meisten schreibt die Verwaltung selbst.

## feeds.json

Die Feeds, die ein Import lädt. Die Verwaltung pflegt die Liste unter
`/admin/import`.

```json
[{ "kennung": "de-delfi", "quelle": "/pfad/delfi.zip", "land": "de",
   "url": "https://api.transitous.org/gtfs/de_DELFI.gtfs.zip" }]
```

`quelle` ist eine http(s)-Adresse oder eine Datei auf dem Server; `url` nennt
bei einer Datei nur die Herkunft. Das Land (`de`, `fr`, …) kommt ohne Angabe
aus der Kennung, wenn sie mit dem Kürzel beginnt.

## verkehrsmittel.json

`verkehrsmittel.json` stellt falsch eingeordnete Linien richtig:

```json
{ "korrekturen": [
  { "unternehmen": "BOGESTRA Bus", "verkehrsmittel": "bus" },
  { "unternehmen": "Stadtwerke Bonn", "linie": "66", "statt": "bus", "verkehrsmittel": "tram" }
] }
```

`unternehmen` ist der Name aus dem Feed, `linie` freiwillig; mit `statt` gilt
die Vorgabe nur für Routen, die der Feed unter diesem Verkehrsmittel führt.
Erlaubt: `fernverkehr`, `regionalverkehr`, `sbahn`, `ubahn`, `tram`, `bus`,
`rufbus`, `faehre`, `seilbahn`, `sonstige`. Die Datei wirkt beim Import.

Die Verwaltung pflegt sie unter `/admin/daten` und bringt den vorhandenen
Bestand beim Speichern gleich auf ihren Stand, ohne Import: Die betroffenen
Linien wechseln das Verkehrsmittel, und nur ihre Vorlagen entstehen neu (in
der Verwaltung bearbeitete bleiben und bekommen allein das neue
Verkehrsmittel). Eine entfernte Vorgabe stellt die Linie auf den Feed zurück.
Nach einer Änderung von Hand leistet dasselbe

```bash
npm run verkehrsmittel
```

und danach ein Neustart des Servers. Gleichnamige Linien, die erst durch die Korrektur dasselbe
Verkehrsmittel haben, fasst nur die vollständige Neuberechnung zusammen
(Server vorher anhalten):

```bash
npm run ableitungen
npm run vorlagen:erzeugen -- --force
```

## quellen.json

`quellen.json` füllt die öffentliche Seite `/lizenzen`; die Verwaltung pflegt
sie unter `/admin/daten`. Genannt wird nur, was hier steht:

```json
{
  "quellen": [
    { "herausgeber": "DELFI e.V.", "datensatz": "Deutschlandweite Sollfahrplandaten (GTFS)",
      "seite": "https://www.opendata-oepnv.de/", "lizenz": "CC-BY-4.0" }
  ],
  "hinweise": ["Die Daten wurden über Transitous (transitous.org) bezogen."]
}
```

`lizenz` ist eine SPDX-Kennung (`CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`,
`DL-DE-BY-2.0`, `ODbL-1.0`) oder ein freier Text mit `lizenzSeite`.

## linienfarben/

`linienfarben/` ergänzt Farbe und Form der Liniensignets, wo der Feed keine
nennt. Fehlt der Ordner, lädt der Server beim Start die Sammlung
[Traewelling/line-colors](https://github.com/Traewelling/line-colors) (CC0);
ein leerer Ordner stellt das ab. `npm run linienfarben` lädt sie neu, etwa
um sie zu aktualisieren. Eigene `.csv` mit denselben Spalten dürfen dazu.
Nach Änderungen den Server neu starten.

## linienfarben.json

`linienfarben.json` legt die Farbe einzelner Linien fest. Sie gilt vor der
Farbe aus dem Feed und vor der Sammlung. Die Verwaltung pflegt die Datei
unter `/admin/daten`; dort wirkt eine Änderung sofort, von Hand geändert
nach einem Neustart.

```json
{ "linien": [
  { "unternehmen": "Albtal-Verkehrs-Gesellschaft mbH", "linie": "S1",
    "farbe": "00a76d", "textfarbe": "ffffff", "rand": null, "form": "pille" }
] }
```

`textfarbe`, `rand` und `form` sind freiwillig; ohne `form` bleibt die der
Sammlung. Erlaubt: `rechteck`, `abgerundet`, `pille`, `kreis`, `sechseck`,
`trapez`.

## schulferien.json

`schulferien.json` (oder `schulferien.ics`) macht aus Datumslisten kurze
Fußnoten („nicht in den Schulferien“). Wirkt ohne Neustart.

```json
{ "zeitraeume": [
  { "name": "Weihnachtsferien", "von": "2026-12-23", "bis": "2027-01-09" },
  { "name": "Brückentag", "von": "2027-05-07" }
] }
```

## regeln/

`regeln/` ordnet Feiertage und Schulferien je Linie zu, wenn der Bestand
durch mehrere Länder oder Ferienräume fährt. Beispiele liegen in
`docs/beispiele/regeln/`.

```
regeln/feiertage/<kennung>.json
regeln/schulferien/<kennung>.json    (oder .ics)
regeln/zuordnung.json
```

```json
{ "name": "Augsburg", "grundlage": "BY", "zusaetzlich": ["08-08", "ostern-48"], "ohne": ["11-01"] }
```

```json
{
  "vorgabe": { "feiertage": "bw", "schulferien": "bw" },
  "ausnahmen": [
    { "verkehrsmittel": "fernverkehr", "feiertage": "de" },
    { "unternehmen": "Verkehrsgesellschaft Rastatt mbH", "schulferien": "rastatt" },
    { "linie": "S5", "feiertage": "bw" }
  ]
}
```

Es gilt je Tabelle: die genaueste Ausnahme (Linie vor Unternehmen vor
Verkehrsmittel), dann die Regel, in deren `"gebiet"` (GeoJSON) die meisten
Halte liegen, dann die Vorgabe, dann das feste Regime. `npm run regeln` zeigt,
welche Linie welche Regel bekommt.

## vorlagen-gesperrt.json

Welche Vorlagen ausgeblendet sind; die Verwaltung schreibt die Datei.

```json
{ "gesperrt": ["<kennung>"], "freigegeben": ["<kennung>"], "erstNachFreigabe": ["strecke"] }
```

Änderungen von Hand wirken ohne Neustart.

## impressum.md

`impressum.md` enthält das Impressum des Betreibers als schlichten Text; die
Seite `/impressum` zeigt ihn mit seinen Zeilenumbrüchen, gefolgt vom Abschnitt
zum Datenschutz, der zur Anwendung gehört. Die Datei liegt bewusst im
Datenordner und nicht im Repository: Name und Anschrift gehören zum Betrieb
einer Seite, nicht zum Programm.

Die erste E-Mail-Adresse im Text ist zugleich die Adresse für „Fehler melden“
an Tabellen und Abfahrtstafeln: Der Link öffnet eine E-Mail, in der die Seite
schon steht. Die Adresse liest er erst beim Klick aus dem Impressum; sie steht
sonst nirgends. Ohne Adresse im Text führt er zum Impressum, ohne Impressum
fehlt er.

Der Abschnitt zum Datenschutz steht im Programm
(`web/src/seiten/Impressum.tsx`). Er beschreibt das Zugriffsprotokoll des
Webservers im üblichen Format und eine Löschung nach 14 Tagen, die Vorgabe von
Ubuntu für nginx. Wer anders protokolliert oder länger aufbewahrt, passt den
Text dort an.

```
Erika Mustermann
Musterweg 1
12345 Musterstadt

E-Mail: kontakt@beispiel.example
```

Der Server liest die Datei bei jedem Abruf; ein Neustart ist nicht nötig. Fehlt
sie, sagt die Seite, dass kein Impressum hinterlegt ist.
