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
