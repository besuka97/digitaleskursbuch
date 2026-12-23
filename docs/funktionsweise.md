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

Zusatzzeilen bei Bedarf: Zugnummer sowie „kommt von / weiter nach“ für Start
und Ziel außerhalb der Tabelle und für Durchbindungen (gleicher Umlauf; im
Fern- und Regionalverkehr und bei der S-Bahn auch gleiche Zugnummer am selben
Bahnhof).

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
