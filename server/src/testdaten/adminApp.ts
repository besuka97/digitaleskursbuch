import type { ErzeugeAuftrag } from '@kursbuch/shared';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { erstelleMeldungen } from '../admin/meldungen.js';
import { erstelleZugang } from '../admin/zugang.js';
import { sammleZustand } from '../admin/zustand.js';
import { baueApp } from '../api/app.js';
import { oeffneRegeln } from '../kalender/regeln.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { erzeugbareKennungen, erzeugeNachAuftrag, erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis, type VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import { importiereMinifeed, tmpOrdner } from './minifeed.js';

export const ADMIN_TEST_PASSWORT = 'sehr-geheim-123';

export interface AdminAppOptionen {
  jetzt?: () => number;
  /** Wartezeit der Drossel; Vorgabe: gar nicht warten. */
  warte?: (ms: number) => Promise<void>;
  proxyVertrauen?: boolean;
  melde?: (t: string) => void;
  /** Wie eine Installation ohne ADMIN_PASSWORT. */
  ohnePasswort?: boolean;
  /** Wie `ADMIN_OFFEN=1`: Anfragen vom eigenen Rechner sind ohne Anmeldung in der Verwaltung. */
  offenFuerLokal?: boolean;
  eigeneTabellen?: { an: boolean; fahrtenGrenze: number; zeitGrenzeMs?: number };
  /** Kleine Seiten, um das Nachladen der Listen zu prüfen. */
  seitenGroesse?: number;
}

export type AdminAppFabrik = ((o?: AdminAppOptionen) => FastifyInstance) & {
  /** Temporäre Ablage der Vorlagen und der Sperrliste, von allen Apps der Fabrik geteilt. */
  vorlagenOrdner: string;
  sperrlistePfad: string;
  verzeichnis: Pick<VorlagenVerzeichnis, 'umgezogen'>;
};

/**
 * Importiert den Minifeed einmal und liefert eine Fabrik für Apps mit Verwaltung.
 * Jede App bekommt einen eigenen Zugang, damit sich Tests nicht gegenseitig ausbremsen.
 */
export async function bereiteAdminAppVor(): Promise<AdminAppFabrik> {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  // Je Richtung eine Datei: Hier geht es um Paare aus Hin- und Rückrichtung.
  erzeugeVorlagen(db, ordner, { force: false, getrennt: true });
  const sperrlistePfad = join(tmpOrdner(), 'vorlagen-gesperrt.json');
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {}, undefined, sperrlistePfad);
  const erzeuge = (auftrag?: ErzeugeAuftrag) => {
    const ergebnis = erzeugeNachAuftrag(db, ordner, auftrag, { gesamtVorhanden: true });
    verzeichnis.neuEinlesen();
    return ergebnis;
  };
  let erzeugbar: Set<string> | undefined;
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const schulferien = () => ({ stand: 0, quelle: null, tage: new Set<string>() });
  const regeln = oeffneRegeln({ ordner: null, feiertagsGebiet: 'DE', schulferien, feedVon: '2026-12-21', feedBis: '2027-12-31', protokoll: () => {} });
  const zustand = () =>
    sammleZustand({
      db, dbPfad: db.name, verzeichnis, regeln, schulferien, meldungen: erstelleMeldungen({ ausgabe: () => {} }),
      einstellungen: { feiertage: 'DE', kalenderregeln: 'aus', gtfsUrl: null, datenOrdner: ordner, port: 3000, proxyVertrauen: false },
      version: '0.0.0', gestartetAm: '2026-12-21T00:00:00.000Z',
    });
  const neueApp = (o: AdminAppOptionen = {}) =>
    baueApp({
      db, verzeichnis, dienst,
      proxyVertrauen: o.proxyVertrauen,
      eigeneTabellen: o.eigeneTabellen,
      seitenGroesse: o.seitenGroesse,
      admin: {
        zugang: o.ohnePasswort ? null : erstelleZugang({ passwort: ADMIN_TEST_PASSWORT, offenFuerLokal: o.offenFuerLokal, jetzt: o.jetzt, warte: o.warte ?? (async () => {}) }),
        melde: o.melde ?? (() => {}),
        zustand,
        verzeichnis,
        erzeuge,
        // Wie im Betrieb dieselbe Menge, solange die Fahrplandaten dieselben sind: Daran hängt der gemerkte Baum.
        erzeugbar: () => (erzeugbar ??= erzeugbareKennungen(db)),
      },
    });
  return Object.assign(neueApp, { vorlagenOrdner: ordner, sperrlistePfad, verzeichnis });
}
