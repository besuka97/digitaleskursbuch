import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { GATTUNGS_VORGABEN, type AdminDaten, type EigeneLinienfarbe, type GattungsRegel, type Quellenangaben, type VerkehrsmittelErgebnis } from '@kursbuch/shared';
import { GATTUNGEN_DATEI, leseGattungen, pruefeGattungen } from '../gattungen.js';
import { feedMeta } from '../gtfs/db.js';
import type { Db } from '../gtfs/db.js';
import { korrekturAus, KORREKTUR_DATEI, leseVorgaben, pruefeVorgaben } from '../gtfs/korrekturen.js';
import { trageKorrekturenNach } from '../gtfs/korrekturNachtragen.js';
import { EIGENE_FARBEN_DATEI, leseEigeneFarben, pruefeEigeneFarben } from '../linienfarben.js';
import { leseQuellen, ordneQuellen, QUELLEN_DATEI } from '../quellen.js';

/** Die Eingabe passt nicht; die Meldung geht an die Oberfläche. */
export class DatenFehlerhaft extends Error {}
/** Während eines Imports bleibt der Bestand unangetastet. */
export class BestandBelegt extends Error {}

/** Liest und schreibt, was die Seite „Daten“ der Verwaltung pflegt: Dateien im Datenordner. */
export interface DatenDienst {
  lies(): AdminDaten;
  /** Wirkt sofort: Die öffentliche Seite liest die Datei bei jedem Aufruf. */
  setzeQuellen(roh: unknown): Quellenangaben;
  setzeLinienfarben(roh: unknown): EigeneLinienfarbe[];
  /** Wirkt sofort: Die Gattung wird beim Rechnen der Tabelle bestimmt, nicht beim Import. */
  setzeGattungen(roh: unknown): GattungsRegel[];
  /** Schreibt die Vorgaben und bringt Linien und Vorlagen des Bestands auf ihren Stand. */
  setzeVerkehrsmittel(roh: unknown): VerkehrsmittelErgebnis;
}

export function erstelleDatenDienst(o: {
  daten: string;
  dbPfad: string;
  vorlagenOrdner: string;
  db: () => Db;
  importLaeuft: () => boolean;
  /** Stellt den Server auf den geänderten Bestand um (Verzeichnis, Tabellen, Farben). */
  erneuere: () => void;
}): DatenDienst {
  /** Erst vollständig schreiben, dann ersetzen. */
  const schreibe = (datei: string, inhalt: unknown) => {
    const pfad = join(o.daten, datei);
    writeFileSync(`${pfad}.neu`, `${JSON.stringify(inhalt, null, 2)}\n`);
    renameSync(`${pfad}.neu`, pfad);
  };
  const geprueft = <T>(pruefe: () => T): T => {
    try {
      return pruefe();
    } catch (fehler) {
      throw new DatenFehlerhaft(fehler instanceof Error ? fehler.message : String(fehler));
    }
  };
  /** Eine von Hand verdorbene Datei soll die Seite nicht sperren: Sie zeigt dann eine leere Liste. */
  const oderLeer = <T>(lies: () => T[]): T[] => {
    try {
      return lies();
    } catch {
      return [];
    }
  };
  const frei = () => {
    if (o.importLaeuft()) throw new BestandBelegt('Gerade läuft ein Import. Bitte danach noch einmal speichern.');
  };

  return {
    lies: () => ({
      verkehrsmittel: oderLeer(() => leseVorgaben(join(o.daten, KORREKTUR_DATEI))),
      quellen: leseQuellen(o.daten),
      linienfarben: oderLeer(() => leseEigeneFarben(o.daten)),
      gattungen: (() => {
        try {
          return leseGattungen(o.daten);
        } catch {
          return GATTUNGS_VORGABEN;
        }
      })(),
      feeds: feedMeta(o.db()).feeds.map((f) => f.kennung).filter((k): k is string => !!k),
      unternehmen: o.db().prepare("SELECT DISTINCT unternehmen FROM linien WHERE unternehmen IS NOT NULL AND unternehmen <> '' ORDER BY unternehmen").pluck().all() as string[],
    }),

    setzeQuellen: (roh) => {
      const liste = (roh as { quellen?: unknown } | null)?.quellen;
      const angaben = ordneQuellen(roh);
      // Was ordneQuellen stillschweigend wegließe, wäre hier eine verlorene Eingabe.
      if (!Array.isArray(liste) || angaben.quellen.length !== liste.length) {
        throw new DatenFehlerhaft('Jede Quelle braucht einen Herausgeber und eine Lizenz.');
      }
      schreibe(QUELLEN_DATEI, angaben);
      return angaben;
    },

    setzeLinienfarben: (roh) => {
      const linien = geprueft(() => pruefeEigeneFarben(roh));
      frei();
      schreibe(EIGENE_FARBEN_DATEI, { linien });
      o.erneuere();
      return linien;
    },

    setzeGattungen: (roh) => {
      const regeln = geprueft(() => pruefeGattungen(roh));
      frei();
      schreibe(GATTUNGEN_DATEI, { regeln });
      o.erneuere();
      return regeln;
    },

    setzeVerkehrsmittel: (roh) => {
      const vorgaben = geprueft(() => pruefeVorgaben(roh));
      frei();
      schreibe(KORREKTUR_DATEI, { korrekturen: vorgaben });
      // Der laufende Server liest nur; geschrieben wird über eine eigene Verbindung.
      const db = new Database(o.dbPfad, { fileMustExist: true });
      let ergebnis: VerkehrsmittelErgebnis;
      try {
        ergebnis = trageKorrekturenNach(db, o.vorlagenOrdner, korrekturAus(vorgaben));
      } finally {
        db.close();
      }
      if (ergebnis.linien > 0) o.erneuere();
      return ergebnis;
    },
  };
}
