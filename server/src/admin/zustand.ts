import { statSync } from 'node:fs';
import type { AdminZustand } from '@kursbuch/shared';
import { feedMeta, type Db } from '../gtfs/db.js';
import type { Kalenderregeln } from '../kalender/regeln.js';
import type { Schulferien } from '../kalender/schulferien.js';
import type { VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import type { Meldungen } from './meldungen.js';

export interface ZustandQuellen {
  db: Db;
  dbPfad: string;
  verzeichnis: VorlagenVerzeichnis;
  regeln: Kalenderregeln;
  schulferien: () => Schulferien;
  meldungen: Meldungen;
  einstellungen: AdminZustand['einstellungen'];
  version: string;
  gestartetAm: string;
}

function dateiGroesse(pfad: string): number | null {
  try {
    return statSync(pfad).size;
  } catch {
    return null;
  }
}

/** Zustand der Installation; `https` hängt von der Anfrage ab und kommt in der Route dazu. */
export function sammleZustand(q: ZustandQuellen): Omit<AdminZustand, 'https'> {
  const { herausgeber, version, von, bis, importiertAm, feeds } = feedMeta(q.db);
  const ferien = q.schulferien();
  return {
    feed: { herausgeber, version, von, bis, importiertAm, dbBytes: dateiGroesse(q.dbPfad),
      feeds: feeds.length > 1 ? feeds.map((f) => ({ kennung: f.kennung, bis: f.bis })) : [],
    },
    vorlagen: q.verzeichnis.zaehlung(),
    kalender: {
      betriebsart: q.regeln.betriebsart(),
      schulferien: ferien.quelle === null ? null : { quelle: ferien.quelle, tage: ferien.tage.size },
    },
    einstellungen: q.einstellungen,
    version: q.version,
    gestartetAm: q.gestartetAm,
    meldungen: q.meldungen.liste(),
  };
}
