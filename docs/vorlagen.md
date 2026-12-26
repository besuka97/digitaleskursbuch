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
  `nurSchneller`, `schnellerToleranz`, `ring`, `anschluesse`.
- **Kategorien im Linienfilter (`filterVerkehrsmittel`):** Der Filter nach
  Liniennamen lässt nur Linien dieser Verkehrsmittel zu (`fernverkehr`,
  `regionalverkehr`, `sbahn`, `ubahn`, `tram`, `bus`, `rufbus`, `faehre`,
  `seilbahn`, `sonstige`; leer = alle). Gemeint ist die Kategorie des
  Kursbuchs, nicht der `route_type` des Feeds: Eine S-Bahn, die der Feed
  schlicht als Eisenbahn führt, ist `sbahn`. `includedRouteTypes` aus
  fremden Vorlagen gilt daneben weiter; der Editor ersetzt es beim Ändern
  des Filters durch die Kategorien. Die Leisten haben dasselbe als
  `verkehrsmittel`.
- **Anschlussleisten (`anschluesse`):** eine Liste, höchstens 8 Einträge, je
  mit `id`, `bezug` (die `rowId` einer Stationszeile), `richtung` (`von` =
  Zubringer, `nach` = Abbringer), dem eigenen Linienfilter
  (`lineFilterMode`, `linePrimaryText`, `lineHardExcludeText`,
  `verkehrsmittel`, wahlweise `routeIds`), `halte` (höchstens 12, je
  `{ "stopRef": …, "label": …, "stops": […] }`), wahlweise `umstieg`
  (Anschluss an anderer Station, `{ "stopRef": … }`) und `uebergang`
  (Minuten, 0 bis 30, ohne Angabe 3). `stops` fasst wie bei den Zeilen der
  Tabelle mehrere Stationen zu einer Zeile der Leiste zusammen (höchstens
  12, die erste ist `stopRef` und gibt den Namen); ohne `stops` gilt allein
  `stopRef`. Die Leiste steht in der Tabelle unmittelbar über bzw. unter
  ihrer Bezugsstation ([Auswahlregel](funktionsweise.md#anschlussleisten)).
- **Ringlinie (`ring: true`):** Die Zeilen nennen genau eine Runde, vom ersten
  Halt bis wieder zu ihm (derselbe Halt steht oben und unten). Eine Fahrt, die
  über das Ende hinaus weiterfährt, steht je Runde in einer eigenen Spalte; der
  Halt an der Naht erscheint unten als Ankunft und oben als Abfahrt. Der
  Generator setzt das nicht selbst: Zeilen kürzen und den Haken „Ringlinie“ im
  Editor setzen.

Eine Vorlage darf höchstens 256 KiB groß sein und 400 Zeilen in 40 Abschnitten
haben.
