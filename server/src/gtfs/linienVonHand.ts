import { existsSync, rmSync } from 'node:fs';
import type { AdminLinie, LinienErgebnis, VerkehrsmittelId } from '@kursbuch/shared';
import { istBearbeitet } from '../vorlagen/datei.js';
import { erzeugeVorlagen, vorlagenDateien } from '../vorlagen/generator.js';
import { verbindeLinien } from './ableitungen.js';
import type { Db } from './db.js';
import { zieheVorlagenNach } from './korrekturNachtragen.js';

/**
 * Linien von Hand aus der Verwaltung umstufen und zusammenführen. Beides gilt für den Bestand, wie er ist: Ein
 * Import bildet die Linien neu, und das Speichern der Vorgaben stuft wieder nach ihnen ein. Dauerhaft wird eine
 * Einstufung erst als Vorgabe in `verkehrsmittel.json`.
 */

/** So viele Linien nennt die Suche höchstens. */
const HOECHSTENS = 100;

/**
 * Linien zur Auswahl: Jedes Wort der Suche ist der Name der Linie oder steht im Unternehmen („16 Köln“). Mit den
 * Enden des meistbefahrenen Laufwegs, damit sich gleichnamige Linien unterscheiden lassen.
 */
export function sucheLinien(db: Db, suche: string): AdminLinie[] {
  const worte = suche.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (worte.length === 0) return [];
  const zeilen = db
    .prepare(
      `SELECT l.linie_id AS id, coalesce(l.name, '') AS name, l.verkehrsmittel, coalesce(l.unternehmen, '') AS unternehmen, l.fahrten,
              (SELECT count(*) FROM routes r WHERE r.linie_id = l.linie_id) AS routen,
              (SELECT bahnhoefe FROM laufwege w WHERE w.linie_id = l.linie_id ORDER BY w.fahrten DESC, w.laufweg_id LIMIT 1) AS weg
       FROM linien l WHERE ${worte.map(() => "(l.name = ? COLLATE NOCASE OR l.unternehmen LIKE '%' || ? || '%')").join(' AND ')}
       ORDER BY l.name COLLATE NOCASE, l.unternehmen, l.linie_id LIMIT ${HOECHSTENS}`,
    )
    .all(...worte.flatMap((w) => [w, w])) as (Omit<AdminLinie, 'von' | 'nach'> & { weg: string | null })[];
  const name = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();
  return zeilen.map(({ weg, ...l }) => {
    const bahnhoefe = weg ? (JSON.parse(weg) as string[]) : [];
    const von = bahnhoefe.length > 0 ? ((name.get(bahnhoefe[0]) as string | undefined) ?? '') : '';
    const nach = bahnhoefe.length > 0 ? ((name.get(bahnhoefe[bahnhoefe.length - 1]) as string | undefined) ?? '') : '';
    return { ...l, von, nach };
  });
}

/** Die Eingabe passt nicht zum Bestand; die Meldung geht an die Oberfläche. */
export class LinienwahlFehlerhaft extends Error {}

function vorhandene(db: Db, ids: number[]): { linie_id: number; name: string | null; unternehmen: string | null; verkehrsmittel: VerkehrsmittelId }[] {
  const lies = db.prepare('SELECT linie_id, name, unternehmen, verkehrsmittel FROM linien WHERE linie_id = ?');
  return [...new Set(ids)].map((id) => {
    const l = lies.get(id) as ReturnType<typeof vorhandene>[number] | undefined;
    if (!l) throw new LinienwahlFehlerhaft('Eine der gewählten Linien gibt es im Bestand nicht mehr. Bitte neu suchen.');
    return l;
  });
}

/** Die gewählten Linien bekommen dieses Verkehrsmittel; ihre Vorlagen entstehen neu. */
export function stufeLinienUm(db: Db, vorlagenOrdner: string, ids: number[], verkehrsmittel: VerkehrsmittelId): LinienErgebnis {
  const geaendert = new Map(
    vorhandene(db, ids).filter((l) => l.verkehrsmittel !== verkehrsmittel)
      .map((l) => [l.linie_id, { unternehmen: l.unternehmen ?? '', name: l.name ?? '', alt: l.verkehrsmittel, neu: verkehrsmittel }]),
  );
  if (geaendert.size === 0) return { linien: 0, erzeugt: 0, entfernt: 0 };
  const setze = db.prepare('UPDATE linien SET verkehrsmittel = ? WHERE linie_id = ?');
  db.transaction(() => {
    for (const id of geaendert.keys()) setze.run(verkehrsmittel, id);
  })();
  const { erzeugt, angepasst } = zieheVorlagenNach(db, vorlagenOrdner, geaendert);
  return { linien: geaendert.size, erzeugt: erzeugt + angepasst, entfernt: 0 };
}

/**
 * Die Linien `andere` gehen in `bleibt` auf. Ihre erzeugten Vorlagen verschwinden, die der bleibenden Linie
 * entstehen neu; in der Verwaltung bearbeitete Vorlagen bleiben stehen.
 */
export function fuehreLinienZusammen(db: Db, vorlagenOrdner: string, bleibt: number, andere: number[]): LinienErgebnis {
  const weg = [...new Set(andere)].filter((id) => id !== bleibt);
  if (weg.length === 0) throw new LinienwahlFehlerhaft('Zum Zusammenführen braucht es mindestens zwei Linien.');
  vorhandene(db, [bleibt, ...weg]);
  const alt = vorlagenDateien(db, vorlagenOrdner, new Set([bleibt, ...weg]));
  verbindeLinien(db, bleibt, weg);
  let entfernt = 0;
  for (const pfad of alt) {
    if (!existsSync(pfad) || istBearbeitet(pfad)) continue;
    rmSync(pfad);
    entfernt++;
  }
  const erzeugt = erzeugeVorlagen(db, vorlagenOrdner, { force: true, linien: new Set([bleibt]) }).geschrieben;
  return { linien: weg.length, erzeugt, entfernt };
}
