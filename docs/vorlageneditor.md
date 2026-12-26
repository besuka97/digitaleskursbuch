# Handbuch: Vorlagen bearbeiten

Eine Vorlage beschreibt eine Tabelle: welche Halte in welcher Reihenfolge
untereinanderstehen und welche Linien als Spalten hineingehören. Die Zeiten
selbst stehen nicht in der Vorlage; sie kommen bei jedem Aufruf aus den
Fahrplandaten. Dieses Handbuch nennt jede Funktion des Editors und ihre
Wirkung auf die fertige Tabelle.

Der Editor ist derselbe für Vorlagen des Servers (Verwaltung, `/admin/vorlagen`)
und für eigene Tabellen der Fahrgäste (`/eigene`). Wo sich beide unterscheiden,
steht es dabei. Das Dateiformat beschreibt [vorlagen.md](vorlagen.md).

## Aufbau der Seite

Links das Formular, rechts die **Vorschau**: die Tabelle, wie sie mit dem
jetzigen Stand aussähe, auch vor dem Speichern. Sie rechnet kurz nach jeder
Änderung neu. Über der Vorschau wählt eine Liste die Verkehrstage, für die sie
rechnet. Auf schmalen Bildschirmen stehen Formular und Vorschau in zwei
Reitern. Die Vorschau erscheint, sobald die Vorlage zwei Halte hat.

## Kopfleiste

| Funktion | Wirkung |
|---|---|
| ← Vorlagen / Eigene Tabellen | Zurück zur Liste. Bei ungespeicherten Änderungen fragt der Editor nach. |
| Stern hinter dem Titel | Es gibt ungespeicherte Änderungen. |
| ⇄ Gegenrichtung bearbeiten | Öffnet die Vorlage der Gegenrichtung im Editor. Erscheint, wenn eine Gegenrichtung eingetragen ist und in derselben Ablage liegt. |
| ↶ ↷ (Strg+Z, Strg+Umschalt+Z) | Nimmt den letzten Schritt zurück oder stellt ihn wieder her. Zusammenhängendes Tippen in einem Feld ist ein Schritt. |
| JSON | Zeigt die Vorlage als Text: kopieren, als Datei speichern, Datei laden, eingefügten Text übernehmen. Übernommener Text wird erst geprüft und ersetzt dann die Vorlage im Editor; gespeichert ist er damit noch nicht. |
| Speichern | Schreibt die Vorlage. Die Tabelle ist für Fahrgäste sofort in der neuen Fassung da. Gesperrt, solange die Vorlage Fehler hat oder nichts geändert ist. |
| Speichern unter … | Legt den jetzigen Stand unter neuem Titel als neue Tabelle an und öffnet sie. Die geöffnete Vorlage bleibt, wie sie zuletzt gespeichert war. |
| Löschen | Löscht die geöffnete Vorlage nach Rückfrage. In der Verwaltung verschwindet die Tabelle für Fahrgäste sofort; eine eigene Tabelle ist nicht wiederherstellbar. Ungespeicherte Änderungen gehen mit. |
| Fertige Tabelle ansehen | Öffnet die gespeicherte Tabelle, wie Fahrgäste sie sehen. Erscheint nur ohne ungespeicherte Änderungen. |

Meldungen unter der Kopfleiste:

- **„So lässt sich die Vorlage nicht speichern“** nennt, was fehlt. Bis das
  behoben ist, bleibt Speichern gesperrt.
- **„Die Vorlage wurde inzwischen an anderer Stelle geändert“**: Jemand hat
  dieselbe Vorlage gespeichert, seit sie hier geöffnet wurde. „Neu laden“
  verwirft die eigenen Änderungen, „Überschreiben“ die fremden.

In der Verwaltung gespeicherte Vorlagen gelten als **bearbeitet**: Der Import
und „Neu erzeugen“ überschreiben sie nicht mehr, außer dort wird ausdrücklich
„auch bearbeitete überschreiben“ gewählt.

## Kopf

| Feld | Wirkung |
|---|---|
| Titel | Überschrift der Tabelle und ihr Name in Listen und Suche, üblich „Anfang – Ende“. |
| Richtung | Zielangabe der Tabelle; sie steht auf der Tabellenseite am Umschalter der Richtungen („→ Bad Herrenalb“). |
| Gehört zu | Art der Tabelle: **Tabelle einer Linie**, **Gesamttabelle einer Linienfamilie** oder **Gesamttabelle einer Strecke**. Linientabellen stehen bei ihrer Linie; Familien und Strecken auf der Seite „Mehrere Linien in einer Tabelle“. |
| Linie übernehmen | Nur bei Linientabellen. Die Suche übernimmt Bezeichnung, Verkehrsmittel, Unternehmen und Farbe einer Linie aus dem Fahrplan und ordnet die Tabelle dieser Linie zu. |
| Linienbezeichnung / Bezeichnung | Name im Signet, etwa „S1“. Wird er von Hand geändert, ordnet der Server die Tabelle beim Speichern neu einer Linie zu. |
| Verkehrsmittel | Unter welchem Verkehrsmittel die Tabelle einsortiert ist. „(aus der Linie)“ übernimmt es aus dem Fahrplan. |
| Unternehmen | Unter welchem Unternehmen die Tabelle steht. |
| Gegenrichtung | Die Tabelle, zu der der Umschalter „Gegenrichtung“ führt. × entfernt den Eintrag. Der Hinweis „nennt diese nicht als ihre Gegenrichtung“ heißt: Der Verweis zurück fehlt und muss in der anderen Vorlage eingetragen werden. |
| Gegenrichtung erzeugen | Legt eine neue Vorlage mit denselben Halten in umgekehrter Reihenfolge an und öffnet sie. Erst nach dem Speichern möglich. Nach dem Anlegen fragt der Editor, ob sie in der Ausgangsvorlage als Gegenrichtung eingetragen werden soll. |

Bei eigenen Tabellen bestimmen Bezeichnung, Verkehrsmittel und Unternehmen
nur Kopf und Farbe; einsortiert wird dort nichts.

### Schalter für die ganze Tabelle

| Schalter | Wirkung |
|---|---|
| Durchgebundene Fahrten ganz zeigen | Fährt ein Fahrzeug unter anderer Liniennummer weiter (oder kommt so an), steht die ganze Fahrt in einer Spalte, auch an Halten, die sie unter der anderen Nummer bedient. Ohne den Haken endet die Spalte am Wechsel. Bei Ringlinien ohne Wirkung. |
| Ringlinie | Die Zeilen nennen genau eine Runde, vom ersten Halt bis wieder zu ihm. Eine Fahrt, die über das Ende hinaus weiterfährt, steht je Runde in einer eigenen Spalte; der Halt an der Naht erscheint unten als Ankunft und oben als Abfahrt. |
| Taktverkehr zusammenfassen | Wiederholen sich Fahrten mit gleichem Laufweg in gleichem Abstand, stehen nur die erste und die letzte in der Tabelle, dazwischen „alle 10 Min.“. Ein Klick darauf zeigt alle Fahrten. Fahrgäste können das unter „Erweitert“ abschalten. |
| Flügelungen vermuten | Zwei Fahrten derselben Linie, die an gemeinsamen Halten dieselben Zeiten haben oder von denen eine an einem Halt der anderen zur selben Minute beginnt oder endet, sind als Flügelzug markiert. Jede behält ihre Spalte. |
| Zugnummern | „zeigen“ / „nicht zeigen“ für die Zeile der Zugnummern im Tabellenkopf. „nach Verkehrsmittel“ zeigt sie nur bei der Eisenbahn. |
| Führende Nullen der Zugnummern weglassen | Angehakt (Vorgabe) steht „510“ statt „000510“. Ohne Haken stehen die Nummern wie im Feed. |
| Gattungen | „zeigen“ / „nicht zeigen“ für die Zeile der Zuggattungen (ICE, IC, RE …) im Tabellenkopf. „nach Verkehrsmittel“ zeigt sie nur in Tabellen mit Fernverkehr. Welche Fahrt welche Gattung trägt, bestimmen die Regeln der Verwaltung (`gattungen.json`). |

## Linien

Bestimmt, welche Fahrten als Spalten in die Tabelle kommen. Es gibt zwei Arten
der Wahl; der Wechsel zwischen ihnen ersetzt die bisherige.

### Bestimmte Linien

| Funktion | Wirkung |
|---|---|
| Gewählte Linien (Signets) | Nur Fahrten dieser Linien kommen in die Tabelle. × nimmt eine Linie heraus. |
| „nur wo schneller“ (Haken an der Linie) | Die Fahrten dieser Linie erscheinen nur in den Abschnitten, in denen kein anderer Zug der Tabelle schneller ist. Gedacht für langsame Linien in einer Streckentabelle. |
| Toleranz in Minuten | Gehört zu „nur wo schneller“: So viel früher darf ein anderer Zug abfahren und so viel später ankommen und gilt doch als gleich schnell. |
| Linien an den Halten der Vorlage | Vorschläge: Linien, die Halte der Vorlage bedienen. Zuerst stehen die Verkehrsmittel der schon gewählten Linien, darin die Linie mit den meisten Fahrten über mindestens zwei Halte der Vorlage (die Zahl steht im Tooltip); Linien ohne solche Fahrten stehen am Schluss. Ein Klick nimmt die Linie dazu. |
| Linien neu zuordnen | Erscheint mit der Warnung „gewählte Routen gibt es im Fahrplan nicht mehr“, typisch nach einem Import mit neuen Kennungen. Ersetzt die verschwundenen Routen durch die gleichnamigen Linien an den Halten der Vorlage. |

### Nach Liniennamen

| Funktion | Wirkung |
|---|---|
| nur diese Linien / alle außer diesen | Ob die Namensliste ein- oder ausschließt. |
| Liniennamen, mit Komma getrennt | Die Namen, auf die der Filter wirkt, etwa „S1, S11“. |
| Immer ausschließen | Namen, die nie in die Tabelle kommen, etwa „SEV“. |
| Nur diese Verkehrsmittel | Schränkt zusätzlich auf Kategorien des Kursbuchs ein (Fernverkehr, Regionalverkehr, S-Bahn, U-Bahn/Stadtbahn, Straßenbahn, Bus …); nichts gewählt = alle. |

In beiden Fällen gilt: In die Tabelle kommen nur Linien, die mindestens einen
Halt der Vorlage bedienen. Der Namensfilter folgt dem Fahrplan von selbst
(eine neue Linie gleichen Namens ist sofort dabei); bestimmte Linien bleiben,
wie sie gewählt wurden.

## Signets

Welche Liniensignets in der Titelleiste der Tabelle und in den Listen stehen.

| Funktion | Wirkung |
|---|---|
| die der Linien | Vorgabe: Eine Linientabelle zeigt das Signet ihrer Linie, eine Familie oder Strecke die Signets aller ihrer Linien. |
| eigene Auswahl | Nur die gewählten Signets, in der gewählten Reihenfolge. ← → ordnet, × entfernt, „Weitere Linien“ nimmt dazu. |

Die Legende der Tabelle nennt weiterhin alle Linien, die fahren. Wird eine
Linie unter „Linien“ abgewählt, geht auch ihr Signet.

## Abschnitte und Zeilen

Die Zeilen der Tabelle stehen in Abschnitten. Ein Abschnitt ist ein Stück der
Haltfolge, etwa ein Streckenast.

### Abschnitt

| Funktion | Wirkung |
|---|---|
| Name | Bezeichnung des Abschnitts im Editor und in der Datei. |
| Einrückung (0–3) | Rückt die Haltenamen des Abschnitts in der Tabelle ein, etwa für einen abzweigenden Ast. |
| ↑ ↓ | Verschiebt den ganzen Abschnitt. |
| Mit nächstem verbinden | Hängt die Zeilen des folgenden Abschnitts an diesen an. |
| Abschnitt löschen | Löscht den Abschnitt samt Zeilen. |
| + Abschnitt | Legt unten einen leeren Abschnitt an. |

### Halte hinzufügen

| Funktion | Wirkung |
|---|---|
| Halt suchen und hinzufügen | Hängt den Treffer als neue Zeile ans Ende des Abschnitts. Ein Treffer steht für den ganzen Bahnhof; bei mehreren Steigen gibt es zusätzlich jeden Steig einzeln. |
| + zwischen den Zeilen („Hier einfügen“) | Merkt die Stelle: Der nächste gesuchte Halt landet dort statt am Ende, weitere folgen dahinter. |
| Halte einer vorhandenen Tabelle übernehmen | Wählt eine Tabelle und daraus ein zusammenhängendes Stück („von“ – „bis“), auf Wunsch in umgekehrter Reihenfolge, und fügt es als Zeilen ein. |

Derselbe Halt darf mehrmals stehen (Schleifen, Stichfahrten).

### Zeile

| Funktion | Wirkung |
|---|---|
| Griff ⠿ | Ziehen verschiebt die Zeile, auch in einen anderen Abschnitt. Mit den Pfeiltasten auf dem Griff geht es ebenso; Esc bricht das Ziehen ab. Markierte Zeilen wandern gemeinsam. |
| ↑ ↓ | Verschiebt um eine Zeile. |
| Markieren (Kästchen) | Klick markiert die Zeile, Umschalt-Klick den Bereich bis hierher. Für markierte Zeilen erscheint oben eine Leiste (siehe unten). |
| Zeiten | **eine Zeile:** der Halt steht in einer Zeile mit einer Zeit je Fahrt. **nur Ankunft** / **nur Abfahrt:** die Zeile zeigt nur diese Zeit. **An und Ab getrennt:** zwei Zeilen für den Halt, oben Ankunft, unten Abfahrt – für Halte mit längerem Aufenthalt. |
| Linie | Zieht eine Trennlinie unter dieser Zeile. |
| A, B, … (Bedienungsgruppen) | Siehe unten. |
| × (Entf) | Löscht die Zeile ohne Rückfrage. An ihrer Stelle bleibt ein Hinweis mit „Rückgängig“, solange nichts weiter geändert wird. |

Unter **⋮** je Zeile:

| Funktion | Wirkung |
|---|---|
| Name in der Tabelle | Ersetzt den Namen aus dem Fahrplan in der Haltespalte. Leer = Name aus dem Fahrplan. |
| Grundsteig | Steht an der Zeile. Hält eine Fahrt an einem anderen Steig, steht der an ihrer Zeit. „keiner“ = keine Steigangabe an der Zeile. |
| Halte dieser Zeile | Eine Zeile kann mehrere Halte zusammenfassen: mehrere Steige oder benachbarte Bahnhöfe, die als ein Halt gelten sollen. × nimmt einen heraus, die Suche nimmt einen dazu. Eine Fahrt steht in der Zeile, wenn sie an einem dieser Halte hält. |
| zählt für die Reihenfolge der Spalten | Die Spalten sind nach den Zeiten geordnet. Ohne den Haken bleibt diese Zeile dabei außer Acht – sinnvoll für Halte, an denen die Reihenfolge der Züge täuscht, etwa auf einem Ast. |
| Halt darunter einfügen | Wie das + unter der Zeile. |
| Duplizieren (Strg+D) | Setzt eine Kopie der Zeile darunter. |
| Halt ersetzen | Tauscht den Halt der Zeile gegen einen gesuchten; Einstellungen der Zeile bleiben. |
| Abschnitt hier teilen | Macht aus dieser und den folgenden Zeilen einen neuen Abschnitt. |

Tasten in einer Zeile: Alt+↑/↓ verschiebt, Strg+D dupliziert, Entf löscht.

Zeilen, die keinen Halt nennen, sondern eine Eigenschaft der Fahrt (Zugnummer,
Zuggattung, Zugname, Liniennummer, Verkehrstage, Fahrzeuge, Bemerkungen,
„kommt von“, „weiter nach“), heißen im Editor **Eigenschaftszeile**. Sie lassen
sich verschieben und löschen wie jede Zeile.

### Leiste für markierte Zeilen

| Funktion | Wirkung |
|---|---|
| Zeiten setzen … | Setzt die Zeiten-Einstellung aller markierten Zeilen. |
| A, B, … | Schaltet die Bedienungsgruppe für alle markierten Zeilen. |
| Markierte löschen | Löscht alle markierten Zeilen; „Rückgängig“ am Hinweis holt sie zurück. |
| Auswahl aufheben | Hebt die Markierung auf. |

### Bedienungsgruppen

Sie entscheiden, welche Fahrten überhaupt eine Spalte bekommen.

- **Ohne Gruppen** erscheint jede Fahrt der gewählten Linien, die mindestens
  zwei Halte der Vorlage bedient.
- **Mit Gruppen** erscheint eine Fahrt, wenn sie alle Halte mindestens einer
  Gruppe bedient. Eine Zeile kann zu mehreren Gruppen gehören.

Beispiel: Gruppe A an den Halten des Stammabschnitts lässt nur Fahrten zu, die
den ganzen Stammabschnitt befahren; Kurzläufer, die nur zwei Randhalte
berühren, fallen heraus. Eine zweite Gruppe B an den Halten eines Asts holt
zusätzlich die Fahrten, die diesen Ast ganz befahren. Zur Wahl steht immer ein
Buchstabe mehr, als schon verwendet ist.

## Anschlüsse

Eine Anschlussleiste zeigt an einer Station der Tabelle, womit man dort
ankommt oder weiterfährt: je Spalte die Zeiten der Anschlussfahrt an einigen
weiteren Stationen, darüber ihr Liniensignet. In der Tabelle steht die Leiste
kursiv und hinterlegt unmittelbar an der Station – der Zubringer über ihr,
der Abbringer unter ihr.

„Anschluss hinzufügen“ legt eine Leiste an der letzten Station an. Je Leiste:

- **Bezugsstation:** die Station der Tabelle, an der umgestiegen wird. Wird
  ihre Zeile gelöscht, bleibt die Leiste mit dem Hinweis „Ohne
  Bezugsstation“ stehen, bis eine andere gewählt ist; die Tabelle zeigt sie
  so lange nicht.
- **Richtung:** Zubringer (kommt hier an) oder Abbringer (fährt hier ab).
- **Übergangszeit:** So viele Minuten müssen mindestens zwischen Ankunft und
  Abfahrt liegen (0 bis 30, Vorgabe 3).
- **Anschluss an anderer Station:** wenn der Anschluss nicht an der
  Bezugsstation selbst fährt, sondern einen Fußweg entfernt (Ankunft
  Durlach Bahnhof, Anschluss ab Auer Straße). Die Station steht dann als
  eigene Zeile in der Leiste, neben der Bezugsstation. Die Übergangszeit
  muss den Weg einschließen.
- **Linien des Anschlusses:** ein eigener Filter je Leiste, unabhängig von
  den Linien der Tabelle – bestimmte Linien aus der Suche oder Liniennamen
  mit „nur diese“ oder „alle außer diesen“, Ausschlüssen und Verkehrsmitteln.
- **Halte der Leiste:** die Stationen, die die Leiste zeigt, in Fahrtrichtung
  des Anschlusses; höchstens 12. Ohne Halt zeigt die Tabelle die Leiste
  nicht. „＋“ an einem Halt nimmt eine weitere Station dazu: Die Zeile zeigt
  dann, wer an einer von ihnen hält – etwa wenn Stadtbahn und Bus desselben
  Platzes im Fahrplan getrennte Haltestellen haben. Sie heißt nach der
  ersten Station.

Die Pfeile neben dem Titel ordnen Leisten, die an derselben Stelle stehen.
Eine Tabelle kann höchstens 8 Leisten haben. Welche Fahrt als Anschluss
gilt, steht unter [Funktionsweise](funktionsweise.md#anschlussleisten).

## Grenzen

Eine Vorlage darf höchstens 256 KiB groß sein und 400 Zeilen in 40
Abschnitten haben.

## Vorlagenliste der Verwaltung

Was dort mit Vorlagen geschieht, wirkt mit dem Editor zusammen:

| Funktion | Wirkung |
|---|---|
| ✎ | Öffnet die Vorlage im Editor. |
| Neue Vorlage | Legt eine leere an; als Kopie einer vorhandenen über „Speichern unter …“ im Editor. |
| Fehlende erzeugen | Legt für Linien ohne Vorlage die erzeugte Fassung an. Vorhandenes bleibt. |
| Neu erzeugen … | Überschreibt die gewählten Vorlagen mit der erzeugten Fassung. Bearbeitete bleiben stehen, außer „auch bearbeitete überschreiben“ ist gewählt. |
| Ausblenden / Einblenden | Nimmt die Tabelle aus Listen, Suche und Aufruf, ohne die Datei zu löschen; wirkt immer samt Gegenrichtung. |
| Löschen | Entfernt die Dateien; die Tabellen verschwinden für Fahrgäste sofort. „Fehlende erzeugen“ holt die erzeugte Fassung zurück, nicht die Bearbeitung. |
| Filter „nur bearbeitete“ | Zeigt die Vorlagen, die der Import nicht überschreibt. |
| Filter „nur verwaiste“ | Zeigt erzeugte Vorlagen, deren Linie es in den Fahrplandaten nicht mehr gibt. |
