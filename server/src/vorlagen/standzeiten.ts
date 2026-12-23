import type { Db } from '../gtfs/db.js';

/**
 * Im Fernverkehr sind zwei Minuten Halt die Regel; eine eigene Ankunfts- und Abfahrtszeile lohnt erst darüber.
 * Der Import zählt lange Halte für alle Linien ab zwei Minuten (`laufwege.lange_halte`).
 */
export const REGELHALT_FERNVERKEHR = 120;

/**
 * Zählt für die Laufwege einer Linie neu, an wie vielen Fahrten ein Halt länger als `mehrAls` Sekunden dauert.
 * Liefert je `laufweg_id` die Zahlen in der Reihenfolge der Bahnhöfe des Laufwegs. Laufwege, deren Fahrten sich
 * nicht zuordnen lassen (ältere Datenbank ohne `trips.laufweg_id`), fehlen: Dann gilt die Zählung des Imports.
 */
export function zaehleLangeHalte(db: Db, linieId: number, mehrAls: number): Map<number, number[]> {
  const ergebnis = new Map<number, number[]>();
  if ((db.prepare("SELECT 1 FROM pragma_table_info('trips') WHERE name = 'laufweg_id'").get() as unknown) === undefined) return ergebnis;
  const laenge = new Map(
    (db.prepare('SELECT laufweg_id, bahnhoefe FROM laufwege WHERE linie_id = ?').all(linieId) as { laufweg_id: number; bahnhoefe: string }[]).map((w) => [
      w.laufweg_id,
      (JSON.parse(w.bahnhoefe) as string[]).length,
    ]),
  );
  const fahrten = db.prepare('SELECT t.trip_id, t.laufweg_id FROM trips t JOIN routes r ON r.route_id = t.route_id WHERE r.linie_id = ? AND t.laufweg_id IS NOT NULL');
  const halte = db.prepare('SELECT s.bahnhof_id AS bahnhof, st.an, st.ab FROM stop_times st JOIN stops s ON s.stop_id = st.stop_id WHERE st.trip_id = ? ORDER BY st.seq');
  for (const f of fahrten.iterate(linieId) as Iterable<{ trip_id: string; laufweg_id: number }>) {
    const soll = laenge.get(f.laufweg_id);
    if (soll === undefined) continue;
    const folge = halte.all(f.trip_id) as { bahnhof: string; an: number | null; ab: number | null }[];
    // Wie der Import: Mehrere Steige desselben Bahnhofs am Anfang oder Ende der Fahrt sind ein Halt.
    while (folge.length > 1 && folge[0].bahnhof === folge[1].bahnhof) folge.splice(0, 2, { ...folge[1], an: folge[0].an });
    while (folge.length > 1 && folge[folge.length - 1].bahnhof === folge[folge.length - 2].bahnhof) {
      const letzter = folge.pop()!;
      folge[folge.length - 1] = { ...folge[folge.length - 1], ab: letzter.ab };
    }
    if (folge.length !== soll) continue;
    let zahlen = ergebnis.get(f.laufweg_id);
    if (!zahlen) ergebnis.set(f.laufweg_id, (zahlen = folge.map(() => 0)));
    folge.forEach((h, i) => {
      if (h.an !== null && h.ab !== null && h.ab - h.an > mehrAls) zahlen![i]++;
    });
  }
  return ergebnis;
}
