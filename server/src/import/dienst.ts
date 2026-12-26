import type { AdminFeed, AdminImport, ImportOptionen, KatalogFeed } from '@kursbuch/shared';
import type { FeedMeta } from '../gtfs/db.js';
import { landVon, type FeedAngabe } from '../gtfs/quelle.js';
import { ablageVon, heruntergeladenAm } from './ablage.js';
import type { ImportSteuerung } from './auftrag.js';
import { FeedlisteFehlerhaft, leseFeedliste, pruefeFeedliste, schreibeFeedliste, zeigeFeed } from './feedliste.js';

export interface ImportDienst {
  datenOrdner: string;
  /** Größte Datei, die sich hochladen lässt. */
  uploadHoechstensBytes: number;
  zustand(): AdminImport;
  /** Prüft und speichert die Feed-Liste; wirft FeedlisteFehlerhaft. */
  setzeFeeds(roh: unknown): AdminFeed[];
  /** Wirft FeedlisteFehlerhaft (keine Feeds, bei `ohneEinlesen` keine geladenen Daten) oder ImportLaeuft. */
  starte(optionen: ImportOptionen): void;
  laeuft(): boolean;
  katalog(): Promise<KatalogFeed[]>;
}

/** Vorgabe für hochgeladene Feeds: 2 GiB (der Deutschland-Feed hat etwa 400 MB). */
export const UPLOAD_VORGABE_BYTES = 2 * 1024 ** 3;

export function erstelleImportDienst(o: {
  datenOrdner: string;
  dbPfad: string;
  vorlagenOrdner: string;
  /** Angaben der laufenden Datenbank. */
  meta: () => FeedMeta;
  steuerung: ImportSteuerung;
  katalog: () => Promise<KatalogFeed[]>;
  uploadHoechstensBytes?: number;
}): ImportDienst {
  /** Ohne gespeicherte Liste gilt, was die laufende Datenbank enthält (aus einem Import von der Kommandozeile). */
  const feeds = (): FeedAngabe[] =>
    leseFeedliste(o.datenOrdner) ??
    o.meta().feeds.filter((f) => f.quelle).map((f) => ({ kennung: f.kennung, quelle: f.quelle!, land: landVon(f) }));

  const zeige = (f: FeedAngabe) => zeigeFeed(f, heruntergeladenAm(f, o.datenOrdner));

  return {
    datenOrdner: o.datenOrdner,
    uploadHoechstensBytes: o.uploadHoechstensBytes ?? UPLOAD_VORGABE_BYTES,
    zustand: () => {
      const meta = o.meta();
      return {
        feeds: feeds().map(zeige),
        geladen: meta.feeds.map((f) => ({ kennung: f.kennung, land: landVon(f), von: f.von, bis: f.bis })),
        importiertAm: meta.importiertAm,
        auftrag: o.steuerung.auftrag(),
      };
    },
    setzeFeeds: (roh) => {
      const neu = pruefeFeedliste(roh, feeds(), o.datenOrdner);
      schreibeFeedliste(o.datenOrdner, neu);
      return neu.map(zeige);
    },
    starte: (optionen) => {
      if (optionen.ohneEinlesen) {
        if (o.meta().feeds.length === 0) throw new FeedlisteFehlerhaft('Es sind noch keine Daten geladen. Bitte zuerst importieren.');
        // Die Feeds werden nicht gelesen; ihre Liste nennt nur den Stichtag, der jetzt gilt.
        o.steuerung.starte({ feeds: feeds(), optionen, dbPfad: o.dbPfad, vorlagenOrdner: o.vorlagenOrdner });
        return;
      }
      const liste = feeds();
      if (liste.length === 0) throw new FeedlisteFehlerhaft('Die Feed-Liste ist leer. Bitte zuerst einen Feed hinzufügen.');
      if (optionen.herunterladen === 'nur') {
        const gemeint = liste.filter((f) => optionen.nurFeed === undefined || f.kennung === optionen.nurFeed);
        if (!gemeint.some((f) => ablageVon(f, o.datenOrdner).adresse)) {
          throw new FeedlisteFehlerhaft(optionen.nurFeed === undefined ? 'Kein Feed der Liste hat eine Adresse zum Herunterladen.' : `Der Feed „${optionen.nurFeed}“ hat keine Adresse zum Herunterladen.`);
        }
      }
      o.steuerung.starte({ feeds: liste, optionen, dbPfad: o.dbPfad, vorlagenOrdner: o.vorlagenOrdner });
    },
    laeuft: () => o.steuerung.laeuft(),
    katalog: o.katalog,
  };
}
