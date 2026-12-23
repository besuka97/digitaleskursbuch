import type Database from 'better-sqlite3';

/**
 * Gemeinden, deren Halte der Feed ohne Ort nennt („Hauptbahnhof“ statt „Stuttgart Hauptbahnhof“): Anfang der
 * Haltkennung (Land und Gemeindeschlüssel) und der Ort, der vor den Namen gehört.
 */
const ORT_JE_GEMEINDE: Record<string, string> = {
  'de:08111': 'Stuttgart',
};

/** Land und Gemeindeschlüssel einer Haltkennung, auch hinter einer Feed-Kennung oder dem „P“ eines Elternhalts. */
const GEMEINDE = /(?:^|[:P])([a-z]{2}:\d+):\d/i;

/**
 * Der Name eines Halts, um den Ort ergänzt, wenn die Gemeinde in `ORT_JE_GEMEINDE` steht und der Ort im Namen
 * fehlt. `kennung` ist die Kennung des Halts, seines Elternhalts oder seines Bahnhofs.
 */
export function nameMitOrt(kennung: string, name: string): string {
  const gemeinde = GEMEINDE.exec(kennung)?.[1].toLowerCase();
  const ort = gemeinde === undefined ? undefined : ORT_JE_GEMEINDE[gemeinde];
  if (ort === undefined || name.trim() === '' || name.toLowerCase().includes(ort.toLowerCase())) return name;
  return `${ort} ${name}`;
}

/** Zieht die Regel in einer vorhandenen Datenbank nach, ohne den Feed neu einzulesen. Liefert die Zahl geänderter Namen. */
export function ergaenzeOrtsnamen(db: Database.Database): number {
  let geaendert = 0;
  db.transaction(() => {
    for (const [tabelle, spalte] of [['stops', 'stop_id'], ['bahnhoefe', 'bahnhof_id']] as const) {
      const setze = db.prepare(`UPDATE ${tabelle} SET name = ? WHERE ${spalte} = ?`);
      for (const gemeinde of Object.keys(ORT_JE_GEMEINDE)) {
        const zeilen = db.prepare(`SELECT ${spalte} AS id, name FROM ${tabelle} WHERE ${spalte} LIKE ?`).all(`%${gemeinde}:%`) as { id: string; name: string | null }[];
        for (const z of zeilen) {
          const neu = nameMitOrt(z.id, z.name ?? '');
          if (neu !== (z.name ?? '')) {
            setze.run(neu, z.id);
            geaendert++;
          }
        }
      }
    }
  })();
  return geaendert;
}
