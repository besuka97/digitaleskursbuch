# Funktionsweise

## Mehrere Feeds

- Jeder Feed bekommt eine Kennung, die vor seinen IDs steht (`de-kvv:…`), aus
  dem Dateinamen oder als `kennung=quelle`. Ein einzelner Feed ohne Kennung
  behält seine IDs. Vorlagen gehören zu den IDs ihres Imports.
- Halte mit IFOPT-Kennung (`de:08212:90:…`) bilden über Feedgrenzen einen
  Bahnhof.
- Liefern zwei Feeds dieselbe Fahrt, entfällt die des größeren Feeds an den
  Tagen, an denen der kleinere sie führt. Alles andere bleibt aus beiden
  erhalten. Dieselbe Fahrt heißt: gleicher Linienname, gleich viele Halte mit
  denselben Zeiten, mindestens zwei davon am selben Bahnhof.
- Dieselbe Linie aus zwei Feeds (gleiches Verkehrsmittel, gleicher Name,
  mindestens die Hälfte der Bahnhöfe und wenigstens zwei gemeinsam) wird eine
  Linie.
- Eine Tabelle reicht nur so weit wie die Feeds ihrer Linien.

## Wie eine Tabelle entsteht

1. Tagesauswahl → Kalendertage. Der 24.12. und der 31.12. zählen zum Samstag.
   Tage mit weniger als der Hälfte der Regelfahrten gelten als Sondertage und
   stehen unter der Tabelle.
2. Fahrten der Linien der Vorlage, die mindestens zwei Zeilen in Reihenfolge
   bedienen.
3. Fahrten nach Mitternacht zählen zum Kalendertag (24:30 am Freitag steht
   samstags als 0:30 vorn).
4. Fahrten mit gleichen Zeiten werden eine Spalte; die Spalten werden
   topologisch sortiert.
5. Fährt eine Spalte nicht an allen gewählten Tagen, bekommt sie eine Fußnote.
6. Zeilen ohne Halt werden ausgeblendet.

Zusatzzeilen bei Bedarf: Gattung (nach den Regeln aus `gattungen.json`,
ohne eigene Angabe der Vorlage nur in Tabellen mit Fernverkehr), Zugnummer sowie „kommt von / weiter nach“ für Start
und Ziel außerhalb der Tabelle und für Durchbindungen (gleicher Umlauf; im
Fern- und Regionalverkehr und bei der S-Bahn auch gleiche Zugnummer am selben
Bahnhof).

## Anschlussleisten

Je Leiste sucht der Server die Fahrten, die ihr Linienfilter zulässt, an der
Anschlussstation halten (der Bezugsstation oder der abweichend gewählten
Station) und danach (Abbringer) bzw. davor (Zubringer) mindestens einen Halt
der Leiste bedienen. Je Spalte der Tabelle gilt dann:

- **Abbringer:** die früheste Abfahrt ab der Ankunft der Spalte an der
  Bezugsstation plus Übergangszeit, höchstens 60 Minuten danach.
- **Zubringer:** die späteste Ankunft bis zur Abfahrt der Spalte minus
  Übergangszeit, höchstens 60 Minuten davor.
- Die Anschlussfahrt muss an **allen** gezeigten Tagen der Spalte fahren.
  Fortlaufend steht jede Spalte für einen Tag; dort fällt deshalb kein
  Anschluss wegen abweichender Verkehrstage weg. In der Tabelle einer
  Tagesart (Mo–Fr) bleibt die Leiste leer, wenn der Anschluss nur an
  einigen dieser Tage besteht.
- Ein- und Ausstiegsverbote gelten auf beiden Seiten.
- Fährt die Spalte die Leiste selbst ab (dieselbe Fahrt oder ihre
  Durchbindung), geht das jedem Umstieg vor und braucht keine Übergangszeit.
  Endet die Fahrt dabei an einer Station der Leiste (bzw. beginnt sie dort),
  steht ihr Lauf schon da: „weiter nach“ (bzw. „kommt von“) bleibt dann leer.
- Hält die Spalte nicht an der Bezugsstation, bleibt die Leiste dort leer.

Anschlüsse über Mitternacht werden gefunden. Eine Spalte, die Fahrten im
Takt zusammenfasst („alle 10 Min.“), zeigt keine Anschlüsse; die erste und
die letzte Fahrt des Takts zeigen sie. Der Bildfahrplan zeichnet keine
Anschlüsse. Unter „Erweitert“ lassen sich die Leisten ausblenden.

## Bildfahrplan

Auf der Tabellenseite schaltet der Knopf neben der Gegenrichtung zum Bildfahrplan um (`ansicht=bild` in der Adresse).
Er zeichnet jede Fahrt als Linie über Zeit und Strecke, die gezeigte Tabelle und ihre Gegenrichtung in einem Bild.
Die Verkehrstage wählt man wie in der Tabelle; fortlaufend läuft die Zeit über Mitternacht weiter und lädt Tage nach.

- Das Bild entsteht im Browser aus den Tabellen beider Richtungen (`web/src/bild.ts`); der Server kennt es nicht.
- Die Halte stehen in der Reihenfolge der gezeigten Tabelle. Ankunft und Abfahrt desselben Halts sind ein Halt.
- Die Halte der Gegenrichtung werden über ihren Namen zugeordnet, in umgekehrter Reihenfolge und je Fahrt: Steht
  ein Bahnhof mehrmals in der Tabelle (Äste, Schleifen), entscheidet der Laufweg, welcher gemeint ist. Halte, die
  nur die Gegenrichtung kennt, fehlen im Bild.
- Die Tabelle kennt keine Entfernungen: Der Abstand zweier Halte folgt der mittleren Fahrzeit zwischen ihnen.
  Fortlaufend steht er je Sprung fest, damit die Halte beim Nachladen nicht springen.
- Tagesgruppen gehören zu einer Tabelle; mit ihnen zeigt das Bild nur die gezeigte Richtung.
- Die Zeit läuft senkrecht (Vorgabe) oder waagrecht; die Wahl bleibt auf dem Gerät gespeichert, ebenso die
  beiden Maßstäbe für Zeit und Strecke (je 12,5 % bis 800 %).
- Gestrichelte Linien fahren nicht an allen gewählten Tagen. Ein Klick auf eine Linie zeigt die Fahrt.
- Jede Fahrt hat die Farbe ihrer Linie. Zeigt eine Spalte eine Durchbindung über mehrere Linien, hat jeder
  Abschnitt die Farbe seiner Linie (`zellenLinie` der Spalte); die Farbe wechselt am Halt des Übergangs.

## Karte

Die Seite `/karte` zeichnet das Liniennetz auf eine Karte (MapLibre, Kartenbild von OpenFreeMap). Gezeichnet sind gerade Bänder von Station zu Station, je Verkehrsmittel eines in dessen Farbe (Fernverkehr weiß mit rotem Rand, weil auch die Straßenbahn rot ist); die Bänder einer Strecke liegen nebeneinander. Auf den Bändern sitzen die Signets der Linien in ihrer Form aus der Linienfarben-Sammlung, entlang der Strecke gedreht. Alle Linien einer Strecke bilden eine Gruppe, auch über mehrere Bänder; sie steht zusammen, wo sie zwischen zwei Stationen Platz hat, sonst der Reihe nach auf die Strecken verteilt. Aufeinanderfolgende Strecken mit denselben Linien zählen als ein Stück, auf langen Stücken wiederholt sich die Gruppe. Überdeckten sich zwei Gruppen, bleibt die des wichtigeren Verkehrsmittels, die andere fehlt ganz. Der Klick auf eine Strecke nennt ihre beiden Stationen und listet ihre Linien, der auf eine Station die Linien der Strecken, die dort enden (bei dieser Zoomstufe gezeichnete). Über den Linien stehen die Gesamttabellen (Linienfamilien, Strecken), an denen sie beteiligt sind, zuerst die mit den meisten der gelisteten Linien. In der Liste hebt das Signet einer Linie deren Weg auf der Karte hervor; alle anderen Bänder und Signets werden dabei blass, ebenso die Stationen abseits des Wegs. Die Namen der Stationen am Weg haben dann Vorrang vor den übrigen. Die gewählte Linie bleibt auch beim Herauszoomen gezeichnet, wenn ihr Verkehrsmittel dort sonst nicht mehr erscheint (`/api/karte?…&linie=<Nummer>`). Die frühere Sicht ist eingefroren und abgeschaltet (`KARTEN_LINIENSICHT` in `shared/src/index.ts`): je Linie ein Strich in ihrer Linienfarbe (ab acht Linien rücken sie zusammen), dazu die Leiste der Zeitscheiben. Solange der Schalter aus ist, rechnet der Server keine Zeitscheiben.

Die Legende unten ist zugleich Schalter: Ein Klick auf ein Verkehrsmittel schaltet es ab oder an. Unter „Erweitert“ lässt sich je Verkehrsmittel die Zoomstufe wählen, ab der es erscheint. Beides merkt sich der Browser (`localStorage`, `kursbuch.karte`); der Server bekommt die Abweichungen mit (`/api/karte?…&ab=tram:9,fernverkehr:99`, 99 = abgeschaltet). Im Seitenkopf führt „Karte“ von den Listen zur Karte und „Liste“ zurück; die Liste bleibt die Startseite.

Mit „Tabelle zusammenstellen“ (nur wo eigene Tabellen eingeschaltet sind) wird jede angeklickte Station zum Wegpunkt: Start, nach Bedarf Zwischenpunkte, Ziel. Der Server sucht von Wegpunkt zu Wegpunkt den günstigsten Weg durch das Netz (`/api/karte/weg?ueber=<Stationen>`): Die Bahn zählt weniger als Straßenbahn und Bus, und lange Sprünge kosten mehr als ihre Länge, damit der Weg der Strecke mit allen Halten folgt und nicht der des Fernzugs, der sie überspringt. Vorgeschlagen sind die Linien, die mindestens zwei Stationen des Wegs bedienen und zu dessen Verkehrsmitteln gehören (je Strecke zählt das wichtigste; die Eisenbahn gilt als eines); einzelne lassen sich abwählen. „Tabelle öffnen“ zeigt die Tabelle als Entwurf unter `/eigene/entwurf`, für beide Richtungen. Der Entwurf liegt nur in diesem Tab (`sessionStorage`), bis „Speichern“ ihn als eigene Tabelle im Browser ablegt.

Der Fahrweg einer Linie ist die Zeilenfolge ihrer Linientabellen: Gezeichnet wird von Zeile zu Zeile, wo ein Laufweg der Linie so fährt. Eine Fahrt, die Halte auslässt, bekommt keinen eigenen Strich, solange andere Fahrten der Linie die Zeilen dazwischen bedienen; ein Abzweig bleibt als Ast an der Station, an der er abgeht. Linien ohne Tabelle verbinden die Halte ihrer Laufwege der Reihe nach. Von jedem Laufweg zählt nur der Teil für Fahrgäste: Stücke am Anfang ohne Einstieg und am Ende ohne Ausstieg (in der Tabelle die Betriebsfahrt) stehen nicht auf der Karte. Ebenso zählt ein Halt mitten in der Fahrt nicht, an dem keine Fahrt des Laufwegs Ein- oder Ausstieg erlaubt (Betriebshalt): Die Linie führt dort ohne Halt vorbei. Hin- und Rückrichtung bilden eine Strecke. Kennt nur eine der Tabellen einer Linie einen Halt zwischen zwei Stationen (er wird nur in einer Richtung bedient), gilt der Weg über ihn. Der Server baut das Netz beim Start und nach jedem Import im Hintergrund, sonst beim ersten Abruf nach einer Änderung am Vorlagenverzeichnis. Das fertige Netz liegt als `karte-netz.cache` im Datenordner und wird beim nächsten Start von dort gelesen, solange Datenbank, Linientabellen und Woche dieselben sind. `/api/karte` liefert die Strecken eines Rechtecks für eine Zoomstufe. Ab welcher Stufe ein Verkehrsmittel erscheint, steht in `KARTEN_ZOOM` (`shared/src/index.ts`): Fernverkehr ab 5, Regionalverkehr ab 7, S-Bahn und Fähre ab 9, U-Bahn und Straßenbahn ab 11, Seilbahn ab 12, Bus und Rufbus ab 13. Stationen folgen eine Stufe später.

Fährt eine Linie auf einem Abschnitt weniger als ein Zehntel der Fahrten ihres stärksten Abschnitts, ist sie dort gestrichelt gezeichnet und in der Liste als „vereinzelt“ gekennzeichnet (`ANTEIL_VEREINZELT`). Fahrten, die Halte auslassen, zählen dabei auf den Abschnitten mit, die sie überfahren.

Nur mit `KARTEN_LINIENSICHT`: Über der Karte wählt eine Leiste die Zeit: alle Fahrten oder eine Zeitscheibe (`KARTEN_SCHEIBEN`: Mo–Fr 4–6, 6–9, 9–12, 12–17, 17–20, 20–2; Sa 4–8, 8–20, 20–2; So 4–9, 9–20, 20–2; die Nächte von 2 bis 4 Uhr auf Mo–Fr und auf Sa/So). Gezeichnet ist dann nur, was an einem üblichen Tag dieser Art in dem Zeitfenster fährt; „vereinzelt“ bezieht sich auf die gewählte Scheibe. Üblich heißt: Gezählt werden die Fahrten im Mittel je Tag dieser Art, von der laufenden Woche bis zum letzten Tag, an dem die Linie in ihrem Feed noch fährt. So ergänzen sich Fahrpläne, die in Zeiträume geteilt sind (bis zur Baustelle, danach), zu einem; eine Fahrt nur freitags zählt ein Fünftel. Eine Linie fährt in einer Scheibe, wenn dort im Mittel an jedem zweiten Tag eines Wochentags eine Fahrt liegt. Eine Fahrt steht auf jedem Abschnitt in der Scheibe, in der sie dort ist. Diese Zeit ist geschätzt: Die Spanne zwischen erster Abfahrt und letzter Ankunft verteilt sich gleichmäßig auf die Halte des Laufwegs, es zählt die Mitte des Abschnitts (ein Fernzug von 8 bis 14 Uhr steht vorn in 6–9, hinten in 12–17). Maßgeblich ist der Kalendertag, eine Fahrt um 26:30 liegt also in der Nacht des Folgetags. Feiertage zählen dabei als der Wochentag, auf den sie fallen.

Ein Klick auf eine Strecke nennt alle dort gezeichneten Linien mit Weg zur Tabelle, gleich an welcher Stelle der Strecke, ein Klick auf eine Station führt zur Abfahrtstafel. Die Adresse merkt sich den Ausschnitt.
