import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AdminZustand, KatalogFeed } from '@kursbuch/shared';
import type { Meldungen } from './admin/meldungen.js';
import type { Zugang } from './admin/zugang.js';
import { sammleZustand } from './admin/zustand.js';
import { leseImpressum } from './seite.js';
import { baueApp, type AppOptionen } from './api/app.js';
import { KARTENNETZ_DATEI } from './karte/netzAblage.js';
import type { EigeneTabellen } from './api/freieRouten.js';
import { feedMeta, oeffneDb } from './gtfs/db.js';
import { erstelleImportSteuerung, type ImportLauf } from './import/auftrag.js';
import { erstelleImportDienst } from './import/dienst.js';
import { heuteIso } from './kalender/datum.js';
import type { FeiertagsGebiet } from './kalender/feiertage.js';
import { oeffneRegeln } from './kalender/regeln.js';
import { oeffneSchulferien } from './kalender/schulferien.js';
import { erstelleTabellenDienst } from './tabelle/tabelleBauen.js';
import { erstelleAuskunft } from './vorlagen/auskunft.js';
import { erzeugbareKennungen, erzeugeNachAuftrag, erzeugeVorlagen } from './vorlagen/generator.js';
import { oeffneVerzeichnis } from './vorlagen/verzeichnis.js';
import { leseLinienfarben } from './linienfarben.js';
import { KEINE_SYSTEME, leseSysteme, zuordnungAus } from './systeme.js';
import { erstelleDatenDienst } from './admin/daten.js';
import { GATTUNGS_VORGABEN } from '@kursbuch/shared';
import { gattungsFinder, leseGattungen } from './gattungen.js';
import { leseQuellen } from './quellen.js';

/**
 * Stellvertreter für einen Dienst, der im Betrieb wechseln kann (nach einem Import aus der Verwaltung):
 * Jeder Zugriff geht an das Objekt, das `hole` gerade liefert. So halten die Routen eine feste Referenz
 * und arbeiten doch immer mit den aktuellen Daten.
 */
export function umschaltbar<T extends object>(hole: () => T): T {
  return new Proxy({} as T, {
    get(_ziel, name) {
      const aktuell = hole();
      const wert = Reflect.get(aktuell, name);
      return typeof wert === 'function' ? (wert as (...a: unknown[]) => unknown).bind(aktuell) : wert;
    },
  });
}

function hatVorlagen(ordner: string): boolean {
  if (!existsSync(ordner)) return false;
  return readdirSync(ordner, { recursive: true }).some((d) => String(d).endsWith('.json'));
}

export interface BetriebOptionen {
  /** Datenordner mit `gtfs.sqlite` (muss vorhanden sein), Vorlagen, Sperrliste, Feed-Liste und Regeln. */
  daten: string;
  feiertagsGebiet: FeiertagsGebiet;
  /** Ein festes Feiertags- und Ferienregime für alle Linien, auch wenn es einen Regelordner gibt. */
  regelnAus: boolean;
  meldungen: Meldungen;
  /** null = Verwaltung nicht eingerichtet. */
  zugang: Zugang | null;
  /** Führt einen Import aus der Verwaltung aus. */
  importLauf: ImportLauf;
  katalog: () => Promise<KatalogFeed[]>;
  einstellungen: AdminZustand['einstellungen'];
  version: string;
  gestartetAm: string;
  webOrdner?: string;
  protokoll?: boolean;
  proxyVertrauen?: boolean;
  eigeneTabellen?: EigeneTabellen;
  /** Datenquellen und Lizenzen für die öffentliche Seite; Vorgabe: `quellen.json` im Datenordner. */
  quellen?: AppOptionen['quellen'];
  heute?: () => string;
  /** Wie lange die abgelöste Datenbank für auslaufende Anfragen offen bleibt. */
  schonfristMs?: number;
  /** Das Liniennetz der Karte beim Start und nach jedem Import im Hintergrund bauen. */
  karteVorbereiten?: boolean;
}

export interface Betrieb {
  app: FastifyInstance;
  /** Für die Startmeldung. */
  betriebsart(): string;
  schliesse(): void;
}

/**
 * Der Server über einem Datenordner. Alles, was an der Datenbank hängt (Verzeichnis der Vorlagen, Kalenderregeln,
 * Tabellendienst, Auskunft), bildet einen Stand; nach einem Import aus der Verwaltung entsteht er neu und
 * löst den alten ab, ohne dass der Server neu startet.
 */
export function baueBetrieb(o: BetriebOptionen): Betrieb {
  const { melde } = o.meldungen;
  const heute = o.heute ?? heuteIso;
  const dbPfad = join(o.daten, 'gtfs.sqlite');
  const vorlagenOrdner = join(o.daten, 'vorlagen');
  const sperrlistePfad = join(o.daten, 'vorlagen-gesperrt.json');
  const regelOrdner = join(o.daten, 'regeln');
  const schulferien = oeffneSchulferien(o.daten, melde);
  schulferien();

  const oeffneStand = () => {
    const db = oeffneDb(dbPfad);
    // Eine von Hand verdorbene systeme.json soll den Server nicht anhalten: Dann gliedern die Listen nach Unternehmen.
    let systeme = KEINE_SYSTEME;
    try {
      systeme = zuordnungAus(leseSysteme(o.daten));
    } catch (fehler) {
      melde(`Systeme nicht lesbar, die Listen gliedern nach Unternehmen: ${fehler instanceof Error ? fehler.message : fehler}`);
    }
    const verzeichnis = oeffneVerzeichnis(vorlagenOrdner, db, melde, heute, sperrlistePfad, leseLinienfarben(o.daten, melde), systeme);
    const meta = feedMeta(db);
    const regeln = oeffneRegeln({
      ordner: o.regelnAus ? null : regelOrdner, feiertagsGebiet: o.feiertagsGebiet, schulferien, feedVon: meta.von, feedBis: meta.bis, protokoll: melde,
    });
    regeln.stand();
    // Eine von Hand verdorbene Regeldatei soll den Server nicht anhalten: Dann gelten die Vorgaben.
    let gattungen = GATTUNGS_VORGABEN;
    try {
      gattungen = leseGattungen(o.daten);
    } catch (fehler) {
      melde(`Gattungsregeln nicht lesbar, es gelten die Vorgaben: ${fehler instanceof Error ? fehler.message : fehler}`);
    }
    const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: o.feiertagsGebiet, heute, protokoll: melde, schulferien, regeln, gattungen: gattungsFinder(gattungen) });
    return { db, verzeichnis, regeln, dienst, auskunft: erstelleAuskunft(db, verzeichnis) };
  };

  {
    const db = oeffneDb(dbPfad);
    try {
      if (!hatVorlagen(vorlagenOrdner)) {
        melde('Keine Vorlagen vorhanden, erzeuge sie aus den Linienverläufen …');
        const e = erzeugeVorlagen(db, vorlagenOrdner, { force: false, nurLinien: true, fortschritt: melde });
        melde(`Vorlagen geschrieben: ${e.geschrieben}`);
      }
      if (!o.regelnAus && existsSync(regelOrdner) && db.prepare("SELECT 1 FROM pragma_table_info('bahnhoefe') WHERE name = 'lat'").get() === undefined) {
        melde('Hinweis: Die Datenbank enthält keine Koordinaten der Halte. Für die Zuordnung der Kalenderregeln nach Lage den Feed neu importieren.');
      }
    } finally {
      db.close();
    }
  }

  let stand = oeffneStand();
  const verzeichnis = umschaltbar(() => stand.verzeichnis);
  const schliessende = new Set<NodeJS.Timeout>();

  /** Löst den Stand durch einen frisch gelesenen ab: nach einem Import und nach Änderungen der Seite „Daten“. */
  const erneuere = () => {
    const alt = stand;
    stand = oeffneStand();
    alt.verzeichnis.schliessen();
    // Anfragen, die noch mit dem alten Stand rechnen, laufen aus, bevor seine Datenbank schließt.
    const wecker = setTimeout(() => {
      schliessende.delete(wecker);
      alt.db.close();
    }, o.schonfristMs ?? 10_000);
    wecker.unref();
    schliessende.add(wecker);
    bereiteKarteVor();
  };
  /** Baut das Liniennetz der Karte im Hintergrund, damit nicht der erste Besucher der Karte darauf wartet. */
  let bereiteKarteVor = (): void => {};

  const steuerung = erstelleImportSteuerung({
    lauf: o.importLauf,
    melde,
    // Solange der Import Vorlagen schreibt, liest der alte Stand den Ordner nicht bei jeder Datei neu ein.
    vorVorlagen: () => stand.verzeichnis.schliessen(),
    uebernimm: () => erneuere(),
  });

  /** Je Datenbank die Kennungen, die der Generator anlegen würde: Maß dafür, welche Vorlagen verwaist sind. */
  const erzeugbarJeDb = new WeakMap<object, ReadonlySet<string>>();

  const app = baueApp({
    db: () => stand.db,
    verzeichnis,
    dienst: umschaltbar(() => stand.dienst),
    auskunft: umschaltbar(() => stand.auskunft),
    webOrdner: o.webOrdner, protokoll: o.protokoll, proxyVertrauen: o.proxyVertrauen, eigeneTabellen: o.eigeneTabellen, quellen: o.quellen ?? (() => leseQuellen(o.daten)),
    impressum: () => leseImpressum(o.daten),
    kartenAblage: join(o.daten, KARTENNETZ_DATEI),
    heute: o.heute,
    admin: {
      zugang: o.zugang,
      melde,
      zustand: () =>
        sammleZustand({
          db: stand.db, dbPfad, verzeichnis: stand.verzeichnis, regeln: stand.regeln, schulferien, meldungen: o.meldungen,
          einstellungen: o.einstellungen, version: o.version, gestartetAm: o.gestartetAm,
        }),
      verzeichnis,
      erzeuge: (auftrag) => {
        // Linienfamilien und Strecken nur ergänzen, wo es sie schon gibt: Von selbst entstehen sie nicht.
        const ergebnis = erzeugeNachAuftrag(stand.db, vorlagenOrdner, auftrag, { gesamtVorhanden: hatVorlagen(join(vorlagenOrdner, 'gesamt')), fortschritt: melde });
        stand.verzeichnis.neuEinlesen();
        return ergebnis;
      },
      erzeugbar: () => {
        let kennungen = erzeugbarJeDb.get(stand.db);
        if (!kennungen) erzeugbarJeDb.set(stand.db, (kennungen = erzeugbareKennungen(stand.db)));
        return kennungen;
      },
      daten: erstelleDatenDienst({ daten: o.daten, dbPfad, vorlagenOrdner, db: () => stand.db, importLaeuft: () => steuerung.laeuft(), linien: () => stand.verzeichnis.systemLinien(), erneuere }),
      import: erstelleImportDienst({ datenOrdner: o.daten, dbPfad, vorlagenOrdner, meta: () => feedMeta(stand.db), steuerung, katalog: o.katalog }),
    },
  });
  if (o.karteVorbereiten) {
    bereiteKarteVor = () => void app.inject('/api/karte/rahmen').catch(() => {});
    bereiteKarteVor();
  }

  return {
    app,
    betriebsart: () => stand.regeln.betriebsart(),
    schliesse: () => {
      for (const w of schliessende) clearTimeout(w);
      stand.verzeichnis.schliessen();
    },
  };
}
