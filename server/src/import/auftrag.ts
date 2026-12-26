import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AdminImport, ImportOptionen } from '@kursbuch/shared';
import type { FeedAngabe } from '../gtfs/quelle.js';

/** Was ein Importlauf braucht; geht als Nachricht an den Importprozess. */
export interface ImportAuftrag {
  feeds: FeedAngabe[];
  optionen: ImportOptionen;
  dbPfad: string;
  vorlagenOrdner: string;
}

/** Führt einen Import samt Vorlagen aus. `vorVorlagen` kommt, bevor Vorlagen geschrieben werden. */
export type ImportLauf = (auftrag: ImportAuftrag, melde: (t: string) => void, vorVorlagen: () => void) => Promise<void>;

/** Nachrichten des Importprozesses an den Server. */
export type ImportNachricht = { melde: string } | { phase: 'vorlagen' } | { fehler: string } | { fertig: true };

export class ImportLaeuft extends Error {
  constructor() {
    super('Es läuft schon ein Import.');
  }
}

const HOECHSTENS_MELDUNGEN = 400;

export interface ImportSteuerung {
  auftrag(): AdminImport['auftrag'];
  laeuft(): boolean;
  /** Startet den Import im Hintergrund; wirft ImportLaeuft, wenn schon einer läuft. */
  starte(auftrag: ImportAuftrag): void;
}

/**
 * Lässt höchstens einen Import zugleich laufen und merkt sich seinen Fortschritt.
 * `uebernimm` stellt den Server nach gelungenem Import auf die neuen Daten um.
 */
export function erstelleImportSteuerung(o: {
  lauf: ImportLauf;
  uebernimm: () => void | Promise<void>;
  /** Der Import beginnt, Vorlagen zu schreiben: Der Server soll den Vorlagenordner so lange nicht neu einlesen. */
  vorVorlagen?: () => void;
  melde: (t: string) => void;
  jetzt?: () => number;
}): ImportSteuerung {
  const jetzt = () => new Date((o.jetzt ?? Date.now)()).toISOString();
  let stand: NonNullable<AdminImport['auftrag']> | null = null;

  return {
    auftrag: () => (stand ? { ...stand, meldungen: [...stand.meldungen] } : null),
    laeuft: () => stand?.laeuft ?? false,
    starte(auftrag) {
      if (stand?.laeuft) throw new ImportLaeuft();
      const dieser: NonNullable<AdminImport['auftrag']> = { laeuft: true, gestartetAm: jetzt(), beendetAm: null, fehler: null, meldungen: [] };
      stand = dieser;
      const merke = (t: string) => {
        dieser.meldungen.push(t);
        if (dieser.meldungen.length > HOECHSTENS_MELDUNGEN) dieser.meldungen.shift();
      };
      // Nur herunterladen: Die Daten in Betrieb bleiben, wie sie sind.
      const nurLaden = auftrag.optionen.herunterladen === 'nur' && !auftrag.optionen.ohneEinlesen;
      o.melde(
        auftrag.optionen.ohneEinlesen ? 'Neuberechnung von Linien und Laufwegen gestartet'
          : `${nurLaden ? 'Herunterladen' : 'Import'} gestartet: ${auftrag.feeds.map((f) => f.kennung || 'Feed').join(', ')}`,
      );
      // Ab dem Schreiben der Vorlagen liegt die neue Datenbank schon an ihrem Platz.
      let dbErsetzt = false;
      o.lauf(auftrag, merke, () => {
        dbErsetzt = true;
        o.vorVorlagen?.();
      })
        .then(async () => {
          if (nurLaden) {
            merke('Fertig: Die Feeds sind heruntergeladen. In Betrieb gehen sie mit dem nächsten Import.');
            o.melde('Herunterladen abgeschlossen.');
            return;
          }
          merke('Stelle den Server auf die neuen Daten um …');
          await o.uebernimm();
          merke('Fertig: Die neuen Daten sind in Betrieb.');
          o.melde('Import abgeschlossen, neue Daten in Betrieb.');
        })
        .catch(async (fehler: unknown) => {
          dieser.fehler = fehler instanceof Error ? fehler.message : String(fehler);
          merke(`Fehlgeschlagen: ${dieser.fehler}`);
          o.melde(`Import fehlgeschlagen: ${dieser.fehler}`);
          if (!dbErsetzt) return;
          // Die Fahrplandaten sind neu, nur die Vorlagen fehlen (teilweise): mit den neuen Daten weiterarbeiten.
          try {
            await o.uebernimm();
            merke('Die neuen Fahrplandaten sind trotzdem in Betrieb; fehlende Vorlagen lassen sich unter „Vorlagen“ erzeugen.');
          } catch (f) {
            merke(`Die neuen Daten ließen sich nicht übernehmen: ${f instanceof Error ? f.message : f}`);
          }
        })
        .finally(() => {
          dieser.laeuft = false;
          dieser.beendetAm = jetzt();
        });
    },
  };
}

/**
 * Der Import als eigener Prozess: Er rechnet minutenlang und braucht viel Speicher; im Server selbst
 * stünden so lange alle Anfragen. `speicherMb` begrenzt den Arbeitsspeicher des Importprozesses.
 */
export function prozessLauf(o: { speicherMb?: number } = {}): ImportLauf & { beende(): void } {
  // Aus src (tsx) wie aus dist: das Skript liegt neben diesem Ordner unter cli.
  const hier = import.meta.url;
  const skript = fileURLToPath(new URL(`../cli/importAuftrag${hier.endsWith('.ts') ? '.ts' : '.js'}`, hier));
  let kind: ReturnType<typeof fork> | null = null;
  const speicherMb = o.speicherMb ?? 4096;

  const lauf: ImportLauf = (auftrag, melde, vorVorlagen) =>
    new Promise<void>((ok, nichtOk) => {
      const prozess = fork(skript, [], {
        execArgv: [...process.execArgv, `--max-old-space-size=${speicherMb}`],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });
      kind = prozess;
      let fehler: string | null = null;
      let fertig = false;
      let letzteAusgabe = '';
      let speicherVoll = false;
      let dbErsetzt = false;
      // Was der Prozess außerhalb der Nachrichten ausgibt (etwa ein Absturz wegen Speichermangels).
      for (const strom of [prozess.stdout, prozess.stderr]) {
        strom?.setEncoding('utf8').on('data', (text: string) => {
          if (/heap out of memory|Allocation failed/i.test(letzteAusgabe.slice(-100) + text)) speicherVoll = true;
          letzteAusgabe = (letzteAusgabe + text).slice(-2000);
        });
      }
      prozess.on('message', (n: ImportNachricht) => {
        if ('melde' in n) melde(n.melde);
        else if ('phase' in n) {
          dbErsetzt = true;
          vorVorlagen();
        }
        else if ('fehler' in n) fehler = n.fehler;
        else if ('fertig' in n) fertig = true;
      });
      prozess.on('error', (f) => nichtOk(f));
      prozess.on('exit', (code, signal) => {
        kind = null;
        if (fertig && code === 0) return ok();
        // Ein abgebrochener Prozess räumt nicht selbst auf: die halbfertige Datenbank entfernen.
        if (!dbErsetzt) rmSync(`${auftrag.dbPfad}.neu`, { force: true });
        if (fehler) return nichtOk(new Error(fehler));
        if (speicherVoll) {
          return nichtOk(new Error(
            `Der Arbeitsspeicher des Importprozesses (${speicherMb} MB) hat nicht gereicht. Mit IMPORT_SPEICHER_MB mehr erlauben und den Server neu starten.`,
          ));
        }
        const ausgabe = letzteAusgabe.trim().split('\n').slice(-3).join(' ');
        nichtOk(new Error(`Der Importprozess endete unerwartet (${signal ?? `Code ${code}`})${ausgabe ? `: ${ausgabe}` : ''}`));
      });
      prozess.send(auftrag);
    });
  return Object.assign(lauf, { beende: () => void kind?.kill() });
}
