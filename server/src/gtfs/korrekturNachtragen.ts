import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VerkehrsmittelErgebnis, VerkehrsmittelId } from '@kursbuch/shared';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import type { Db } from './db.js';
import type { VerkehrsmittelKorrektur } from './korrekturen.js';
import { verkehrsmittelVon } from './verkehrsmittel.js';

/**
 * Bringt einen fertigen Bestand auf den Stand von `verkehrsmittel.json`, ohne Import: Jede Linie bekommt das
 * Verkehrsmittel, das ihre Routen laut Feed und Vorgaben haben (auch zurück zum Feed, wenn eine Vorgabe
 * entfallen ist), und nur die Vorlagen der geänderten Linien entstehen neu. In der Verwaltung bearbeitete
 * Vorlagen bleiben stehen; dort ändert sich allein das Verkehrsmittel.
 * Anders als der Import fasst das keine Linien neu zusammen und trennt keine: Gleichnamige Linien, die erst
 * durch eine Vorgabe dasselbe Verkehrsmittel haben, bleiben getrennte Einträge.
 * Ein zweiter Lauf ändert nichts mehr.
 */
export function trageKorrekturenNach(db: Db, vorlagenOrdner: string, korrektur: VerkehrsmittelKorrektur | null): VerkehrsmittelErgebnis {
  // Je Linie das Verkehrsmittel ihrer Routen, wie es der Import bestimmt.
  const routen = db
    .prepare(
      `SELECT r.route_id, r.linie_id, r.short_name, r.long_name, r.route_type, coalesce(a.name, '') AS unternehmen
       FROM routes r LEFT JOIN agency a USING (agency_id) WHERE r.linie_id IS NOT NULL`,
    )
    .all() as { route_id: string; linie_id: number; short_name: string | null; long_name: string | null; route_type: number; unternehmen: string }[];
  const jeLinie = new Map<number, { route: string; soll: VerkehrsmittelId }[]>();
  for (const r of routen) {
    const ausFeed = verkehrsmittelVon(r.route_type, r.short_name ?? '');
    const soll = korrektur?.(r.unternehmen, r.short_name || r.long_name || '', ausFeed) ?? ausFeed;
    const liste = jeLinie.get(r.linie_id);
    if (liste) liste.push({ route: r.route_id, soll });
    else jeLinie.set(r.linie_id, [{ route: r.route_id, soll }]);
  }
  const fahrten = db.prepare('SELECT count(*) FROM trips WHERE route_id = ?').pluck();
  const sollVon = (liste: { route: string; soll: VerkehrsmittelId }[]): VerkehrsmittelId => {
    if (liste.every((r) => r.soll === liste[0]!.soll)) return liste[0]!.soll;
    // Uneinige Routen: Es gilt die mit den meisten Fahrten, wie beim Import.
    let beste = liste[0]!;
    let meiste = -1;
    for (const r of liste) {
      const n = fahrten.get(r.route) as number;
      if (n > meiste) [beste, meiste] = [r, n];
    }
    return beste.soll;
  };

  const linien = db.prepare('SELECT linie_id, verkehrsmittel, name, unternehmen FROM linien').all() as
    { linie_id: number; verkehrsmittel: VerkehrsmittelId; name: string | null; unternehmen: string | null }[];
  const setze = db.prepare('UPDATE linien SET verkehrsmittel = ? WHERE linie_id = ?');
  const geaendert = new Map<number, { unternehmen: string; name: string; alt: VerkehrsmittelId; neu: VerkehrsmittelId }>();
  db.transaction(() => {
    for (const l of linien) {
      const liste = jeLinie.get(l.linie_id);
      if (!liste) continue;
      const neu = sollVon(liste);
      if (neu === l.verkehrsmittel) continue;
      setze.run(neu, l.linie_id);
      geaendert.set(l.linie_id, { unternehmen: l.unternehmen ?? '', name: l.name ?? '', alt: l.verkehrsmittel, neu });
    }
  })();
  if (geaendert.size === 0) return { linien: 0, erzeugt: 0, angepasst: 0 };

  return { linien: geaendert.size, ...zieheVorlagenNach(db, vorlagenOrdner, geaendert) };
}

/**
 * Nach einem Wechsel des Verkehrsmittels: Die Vorlagen der Linien entstehen neu; in der Verwaltung bearbeitete
 * bleiben stehen und bekommen nur das neue Verkehrsmittel.
 */
export function zieheVorlagenNach(
  db: Db, vorlagenOrdner: string, geaendert: ReadonlyMap<number, { unternehmen: string; name: string; alt: VerkehrsmittelId; neu: VerkehrsmittelId }>,
): { erzeugt: number; angepasst: number } {
  const erzeugt = erzeugeVorlagen(db, vorlagenOrdner, { force: true, linien: new Set(geaendert.keys()) }).geschrieben;

  // Was dabei stehen blieb (in der Verwaltung bearbeitet), bekommt nur das neue Verkehrsmittel.
  const wechsel = new Map([...geaendert.values()].map((g) => [`${g.unternehmen}\u0001${g.name}\u0001${g.alt}`, g.neu]));
  let angepasst = 0;
  const lauf = (ordner: string) => {
    for (const e of readdirSync(ordner, { withFileTypes: true })) {
      const pfad = join(ordner, e.name);
      if (e.isDirectory()) lauf(pfad);
      else if (e.name.endsWith('.json')) {
        try {
          const roh = JSON.parse(readFileSync(pfad, 'utf8')) as
            { timetable?: { identifier?: unknown }; kursbuch?: { verkehrsmittel?: unknown; unternehmen?: unknown; art?: unknown } } | null;
          const k = roh?.kursbuch;
          if (!k || typeof k.unternehmen !== 'string' || typeof k.verkehrsmittel !== 'string' || (k.art !== undefined && k.art !== 'linie')) continue;
          const linie = typeof roh.timetable?.identifier === 'string' ? roh.timetable.identifier : '';
          const neu = wechsel.get(`${k.unternehmen}\u0001${linie}\u0001${k.verkehrsmittel}`);
          if (!neu) continue;
          k.verkehrsmittel = neu;
          writeFileSync(pfad, JSON.stringify(roh, null, 1));
          angepasst++;
        } catch {
          // Unlesbare Vorlagen meldet der Server beim Start; hier bleiben sie, wie sie sind.
        }
      }
    }
  };
  if (existsSync(vorlagenOrdner)) lauf(vorlagenOrdner);
  return { erzeugt, angepasst };
}
