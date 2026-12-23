# Format der Vorlagen

JSON-Dateien in `data/vorlagen/`, je Unternehmen ein Unterordner. Der Dateiname
ohne `.json` ist die Kennung in der Adresse (`/tabelle/<kennung>`). Der Server
liest den Ordner beim Start und nach jeder Änderung neu.

- **Erzeugt:** je Linie und Richtung eine Vorlage aus dem längsten Laufweg,
  Halte anderer Laufwege einsortiert. Das ist ein Ausgangspunkt, keine
  redaktionell gepflegte Tabelle. Die Kennung ist `<linie>.<kürzel>-h` bzw.
  `-r`; das Kürzel stammt aus der ersten `route_id` der Linie.
- **Von Hand:** `{ "schemaVersion": 1, "timetable": { … } }` mit Zeilen,
  Linienfilter, Verkehrsmitteln und Bedienungsgruppen. Am einfachsten eine
  Vorlage im Editor anlegen und unter „JSON“ ansehen.
- **Zusatzblock `kursbuch`:** `verkehrsmittel`, `unternehmen`, `linienFarbe`,
  `linienTextfarbe`, `routeIds`, `gegenrichtungId`, `linie`, `bearbeitet`,
  `nurSchneller`, `schnellerToleranz`, `ring`.
- **Ringlinie (`ring: true`):** Die Zeilen nennen genau eine Runde, vom ersten
  Halt bis wieder zu ihm (derselbe Halt steht oben und unten). Eine Fahrt, die
  über das Ende hinaus weiterfährt, steht je Runde in einer eigenen Spalte; der
  Halt an der Naht erscheint unten als Ankunft und oben als Abfahrt. Der
  Generator setzt das nicht selbst: Zeilen kürzen und den Haken „Ringlinie“ im
  Editor setzen.

Eine Vorlage darf höchstens 256 KiB groß sein und 400 Zeilen in 40 Abschnitten
haben.
