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
bei einer Datei die Herkunft, von der sie sich in der Verwaltung neu
herunterladen lässt. Feeds mit Adresse liegen nach dem Herunterladen unter
`feeds/<Kennung>.download.zip`. Das Land (`de`, `fr`, …) kommt ohne Angabe
aus der Kennung, wenn sie mit dem Kürzel beginnt.

Liefern zwei Feeds dasselbe und lassen sich ihre Bahnhöfe nicht
zusammenführen (ein Feed ohne IFOPT-Kennungen), stünden die Linien doppelt
da. Dann nimmt `ohneVerkehrsmittel` einem Feed ganze Verkehrsmittel:

```json
{ "kennung": "de-vbn", "quelle": "/pfad/vbn.zip", "land": "de",
  "ohneVerkehrsmittel": ["fernverkehr", "regionalverkehr", "sbahn"] }
```

Der Import übergeht die Routen dieser Verkehrsmittel samt ihren Fahrten;
maßgeblich ist die Einstufung im Kursbuch, also nach `verkehrsmittel.json`.
In der Verwaltung steht es je Feed unter „Auslassen“ als Reihe von Häkchen.
Es wirkt beim nächsten Import. Was zwei
Feeds gemeinsam haben, zeigt `npm run feedvergleich -- <Feed A> <Feed B>`.

Enthält ein Feed noch den alten Fahrplan, entstünden auch für Linien und
Laufwege Tabellen, die es nach dem Fahrplanwechsel nicht mehr gibt. Ein
Stichtag je Feed lässt sie weg:

```json
{ "kennung": "de-delfi", "quelle": "/pfad/delfi.zip", "land": "de",
  "tabellenAb": "2026-12-13" }
```

Fahrten, die ab diesem Tag nicht mehr verkehren, bilden keine Linien und
Laufwege und damit keine Vorlagen. Die Fahrten selbst bleiben in den Daten:
Eine Tabelle zeigt sie weiter, wenn man einen Tag vor dem Stichtag wählt und
ihre Linie fortbesteht. Die Verwaltung setzt das Feld auf der Seite „Import“ in der Zeile des Feeds
(„Tabellen ab“). Es wirkt beim nächsten
Import und ebenso bei „Linien und Laufwege neu berechnen“ in der Verwaltung,
also ohne die Feeds neu einzulesen. Schon erzeugte Vorlagen entfallener
Linien bleiben als Dateien liegen.

## gattungen.json

`gattungen.json` legt fest, welche Fahrt welche Zuggattung trägt (ICE, IC, RE,
Eilzug …). Die Tabelle zeigt sie in der Zeile „Gattung“, die Einzelheiten
einer Fahrt nennen sie ebenfalls.

```json
{ "regeln": [
  { "unternehmen": "Albtal-Verkehrs-Gesellschaft mbH", "zugnummern": ["85012", "85100-85199"], "gattung": "E" },
  { "verkehrsmittel": "fernverkehr", "feld": "linie", "muster": "^([A-Za-z]+)", "gattung": "$1" },
  { "typ": [101], "gattung": "ICE" },
  { "feed": "jp-tokyo-rail", "feld": "ziel", "muster": "^\\(特急", "gattung": "LEX" },
  { "feed": "jp-tokyo-rail", "feld": "ziel", "muster": "^\\(([^) ]+)", "gattung": "$1" }
] }
```

Die Regeln gelten von oben nach unten; die erste, deren Bedingungen alle
zutreffen, entscheidet. Jede Bedingung ist freiwillig:

| Feld | Bedeutung |
|---|---|
| `feed` | Kennung des Feeds aus `feeds.json` |
| `unternehmen` | Name aus dem Feed |
| `verkehrsmittel` | Verkehrsmittel der Linie im Kursbuch |
| `typ` | `route_type` des Feeds, einer aus der Liste |
| `zugnummern` | einzelne Nummern oder Bereiche (`85100-85199`); führende Nullen zählen nicht |
| `muster`, `feld` | regulärer Ausdruck, der im Feld vorkommen muss: `linie` (Linienname, Vorgabe), `langname`, `ziel` (Fahrtziel des Feeds), `zugnummer` |

`gattung` ist der Text der Gattung; `$1` bis `$9` stehen für die Klammern des
Musters. Eine Regel mit leerer `gattung` nimmt ihre Fahrten aus. Mit `farbe`
(sechs Hex-Ziffern) steht die Gattung in der Tabelle als Signet; `textfarbe`,
`rand` und `form` (`rechteck`, `abgerundet`, `pille`, `kreis`, `sechseck`,
`trapez`) sind freiwillig, etwa
`{ "typ": [101], "gattung": "ICE", "farbe": "ec0016" }`. Die Gattung
hängt an der Fahrt, nicht an der Linie: Fährt eine Linie teils als ICE, teils
als IC, steht das spaltenweise richtig.

Ohne Datei gelten Vorgaben: im Fernverkehr die Buchstaben am Anfang des
Liniennamens, sonst der Typ des Feeds (101 ICE, 102 IC, 103 IR); im
Regionalverkehr und bei der S-Bahn die Buchstaben vor der Liniennummer (RE,
RB, S); für den Feed `jp-tokyo-rail` die japanische Bezeichnung in Klammern vor dem
Fahrtziel („特急“ aus „(特急 Limited Express) 新宿 Shinjuku“). Übersetzt wird
sie mit eigenen Regeln darüber, je Bezeichnung eine, wie im Beispiel oben.
Die Verwaltung pflegt die Regeln unter `/admin/daten`; sie wirken beim
Speichern sofort, ein Import ist nicht nötig. Nach einer Änderung von Hand
den Server neu starten.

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

Einzelne solche Linien führt auch die Verwaltung zusammen, ohne Neuberechnung:
Unter „Linien von Hand“ (`/admin/daten/verkehrsmittel`) lassen sich Linien
des Bestands suchen, ankreuzen und umstufen oder zu einer zusammenführen. Beim
Zusammenführen gehen die übrigen in der gewählten Linie auf, ihre erzeugten
Vorlagen verschwinden, die der bleibenden entstehen neu (in der Verwaltung
bearbeitete bleiben stehen). Beides gilt nur für den jetzigen Bestand: Ein
Import bildet die Linien neu, und das Speichern der Vorgaben stuft wieder
nach ihnen ein.

## systeme.json

`systeme.json` gliedert die Linienlisten nach dem, was Fahrgäste kennen: die
S-Bahn RheinNeckar statt „DB Regio AG Mitte Region Südwest“. Ein System kann
auch ein Netz, eine Strecke oder ein Verbund sein.

```json
{ "systeme": [
  { "name": "S-Bahn RheinNeckar",
    "auswahl": [
      { "unternehmen": "DB Regio AG Mitte Region Südwest", "verkehrsmittel": "sbahn",
        "linien": ["S1", "S2", "S3", "S33", "S4"] }
    ] },
  { "name": "S-Bahn Berlin",
    "auswahl": [ { "unternehmen": "S-Bahn Berlin GmbH" } ] }
] }
```

Eine Linie gehört zu einem System, wenn eine seiner Auswahlen zutrifft. In
einer Auswahl müssen alle genannten Bedingungen zutreffen; jede ist
freiwillig, mindestens eine außer `ohne` muss da sein:

| Feld | Bedeutung |
|---|---|
| `feed` | Kennung des Feeds aus `feeds.json` |
| `unternehmen` | Name aus dem Feed |
| `verkehrsmittel` | Verkehrsmittel der Linie im Kursbuch |
| `linien` | Liniennamen, einer davon |
| `muster` | regulärer Ausdruck, der im Liniennamen vorkommen muss |
| `ohne` | Liniennamen, die trotzdem nicht dazugehören |
| `halt` | Name eines Halts, den die Linie bedient |

`halt` trennt Linien, die bei gleichem Unternehmen und Verkehrsmittel gleich
heißen, etwa die „S1“ zweier Netze von DB Regio Südost. Bei Unternehmen,
Linien und Halt zählen Groß- und Kleinschreibung nicht. In einem Bestand mit
nur einem Feed ohne Kennung trifft eine Auswahl mit `feed` nichts.

Ein System kann neben `name` und `auswahl` ein `verkehrsmittel` tragen: seine
Kategorie. In der Gliederung nach System stehen dann alle seine Linien unter
dieser Kategorie, auch ein RE7 in einer S-Bahn. In der Gliederung nach
Unternehmen und in den Tabellen bleibt die Linie, was sie ist.

Die Reihenfolge der Systeme spielt keine Rolle: Trifft eine Linie mehrere
(S-Bahn Rheinland und S-Bahn Rhein-Ruhr), steht sie unter jedem. Linien ohne
System stehen unter ihrem Unternehmen. Jedes System hat eine eigene Seite
unter `/s/<Name>`; auf der Startseite lässt sich zwischen der Gliederung nach
System und der nach Unternehmen wählen.

Die Verwaltung pflegt die Systeme unter `/admin/daten` und schlägt dort
Gruppen vor: aus dem Kürzel der Linienfarben-Sammlung, aus Netzen eines
Unternehmens, die sich nirgends berühren, und aus Unternehmensnamen, die das
System schon nennen. Ein Vorschlag wirkt erst, wenn er übernommen und
gespeichert ist. Speichern wirkt sofort, ein Import ist nicht nötig. Nach
einer Änderung von Hand den Server neu starten. Ist die Datei fehlerhaft,
meldet der Server das und gliedert nach Unternehmen. Die Verwaltung
überschreibt eine fehlerhafte Datei nicht: Erst reparieren oder entfernen.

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

## karte-netz.cache

Das gebaute Liniennetz der Seite `/karte`, vom Server selbst geschrieben. Die
Datei darf jederzeit gelöscht werden; der Server baut das Netz dann neu
([Karte](funktionsweise.md#karte)).
